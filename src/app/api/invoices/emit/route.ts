import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { buildDpsId, DpsInput, toNationalTaxCode, validateDpsInput } from "@/lib/fiscal/nfseNacional/dps";
import { resolveIbgeByCep, resolveIbgeByName } from "@/lib/fiscal/nfseNacional/ibge";
import { loadEmitterContext, markInvoiceReplaced, NfseError, parseNfseXml, transmitDps } from "@/lib/fiscal/nfseNacional/service";
import { SUBSTITUTION_REASONS } from "@/lib/fiscal/nfseNacional/substitution";
import { CertificateError } from "@/lib/fiscal/nfseNacional/certificate";
import { findNbs, findService, loadNfseCatalog, servicesForLc116 } from "@/lib/fiscal/nfseCatalog";

export const runtime = "nodejs";
export const maxDuration = 90;

export async function POST(req: NextRequest) {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Sessão expirada ou não autorizado." }, { status: 401 });
    }

    const body = await req.json();
    const {
      company_id,
      customer_id,
      customer_data,
      service_data,
      service_location,
      template_id,
      receivable_id,
      substitution,
      save_customer = true,
    } = body;

    if (!company_id) {
      return NextResponse.json({ error: "O ID da empresa é obrigatório." }, { status: 400 });
    }
    if (!customer_data?.name || !customer_data?.document) {
      return NextResponse.json({ error: "Razão Social / Nome e CPF/CNPJ do tomador são obrigatórios." }, { status: 400 });
    }
    const amount = Number(service_data?.amount);
    if (!(amount > 0)) {
      return NextResponse.json({ error: "O valor do serviço deve ser maior que zero." }, { status: 400 });
    }
    if (!service_data?.description?.trim()) {
      return NextResponse.json({ error: "A discriminação do serviço não pode ficar em branco." }, { status: 400 });
    }

    // 1. Emitente: configurações + certificado A1
    const ctx = await loadEmitterContext(supabase, company_id);
    const settings = ctx.settings;
    const regime = settings.tax_regime === "mei" ? "mei" : "simples_nacional";

    // 2. Tomador: município (IBGE) pelo CEP, com fallback pelo nome da cidade
    const zip = (customer_data.zip_code || "").replace(/\D/g, "");
    let takerIbge: string | null = null;
    let takerCity = customer_data.city?.trim() || "";
    let takerState = (customer_data.state || "").trim().toUpperCase();
    if (zip.length === 8) {
      const viaCep = await resolveIbgeByCep(zip);
      if (viaCep) {
        takerIbge = viaCep.ibge;
        takerCity = takerCity || viaCep.city;
        takerState = takerState || viaCep.uf;
      }
    }
    if (!takerIbge && zip.length === 8) takerIbge = await resolveIbgeByName(takerCity, takerState);

    // 3. Local da prestação
    let locationIbge: string | null = settings.city_ibge_code || null;
    if (service_location?.service_location_type === "other_city") {
      locationIbge =
        (service_location.service_location_ibge || "").replace(/\D/g, "") ||
        (await resolveIbgeByName(service_location.service_location_city, service_location.service_location_state));
    }

    const issRetained = Boolean(service_data.iss_retained);
    const issRate = Number(service_data.iss_rate || 0);
    const lc116 = service_data.service_code_lc116 || "17.01";
    const nationalTaxCode = toNationalTaxCode(lc116, service_data.national_tax_code);

    // Confere o código na Lista de Serviços Nacional oficial antes de assinar e enviar
    const catalog = await loadNfseCatalog();
    if (!findService(catalog, nationalTaxCode)) {
      const options = servicesForLc116(catalog, lc116);
      return NextResponse.json(
        {
          error:
            options.length > 1
              ? `O item ${lc116} da LC 116 tem ${options.length} opções na lista nacional. Escolha a correta no modelo de serviço.`
              : `O código de tributação ${nationalTaxCode} não existe na Lista de Serviços Nacional. Revise o modelo de serviço.`,
        },
        { status: 400 }
      );
    }
    if (service_data.nbs_code && !findNbs(catalog, String(service_data.nbs_code).replace(/\D/g, ""))) {
      return NextResponse.json({ error: "O código NBS do modelo não existe na lista oficial. Revise o modelo." }, { status: 400 });
    }

    const competenceDate = service_data.competence_date || new Date().toISOString().slice(0, 10);

    // Nota substituta: confere a nota original (autorizada, da mesma empresa e ambiente)
    let original: any = null;
    if (substitution?.invoice_id) {
      const { data: orig } = await supabase
        .from("nfse_invoices")
        .select("id, number, status, provider, environment, access_key, receivable_id, replaced_by_invoice_id")
        .eq("id", substitution.invoice_id)
        .eq("company_id", company_id)
        .maybeSingle();
      if (!orig || orig.provider !== "nacional" || !orig.access_key) {
        return NextResponse.json({ error: "Nota a ser substituída não encontrada ou sem chave de acesso." }, { status: 400 });
      }
      if (orig.status !== "authorized") {
        return NextResponse.json({ error: "Só é possível substituir uma nota autorizada (não cancelada)." }, { status: 400 });
      }
      if (orig.replaced_by_invoice_id) {
        return NextResponse.json({ error: "Esta nota já tem uma nota substituta." }, { status: 400 });
      }
      if (orig.environment !== ctx.environment) {
        return NextResponse.json(
          { error: "A nota original foi emitida em outro ambiente (produção x teste). Ajuste o ambiente nas configurações fiscais." },
          { status: 400 }
        );
      }
      original = orig;
    }
    const substitutionReasonCode = String(substitution?.reason_code || "");
    const substitutionReasonText = String(substitution?.reason || "").trim();

    const dpsInput: DpsInput = {
      tpAmb: ctx.config.tpAmb,
      layout: ctx.config.layout,
      series: settings.dps_series || "1",
      number: 1, // substituído pelo número reservado após a validação
      emittedAt: new Date(Date.now() - 60_000), // margem contra relógio adiantado (dhEmi no futuro é rejeitado)
      competenceDate,
      provider: {
        cnpj: ctx.cnpj,
        municipalInscription: settings.municipal_inscription,
        cityIbge: settings.city_ibge_code || "",
        regime,
        simplesNacionalRate: settings.simples_nacional_rate,
      },
      taker: {
        document: customer_data.document,
        name: customer_data.name,
        email: customer_data.email,
        phone: customer_data.phone,
        address:
          zip.length === 8
            ? {
                cityIbge: takerIbge || "",
                zipCode: zip,
                street: customer_data.street || "",
                number: customer_data.number || "S/N",
                complement: customer_data.complement,
                district: customer_data.neighborhood || "",
              }
            : null,
      },
      service: {
        locationIbge: locationIbge || "",
        nationalTaxCode,
        municipalTaxCode: service_data.municipal_service_code,
        description: service_data.description,
        nbsCode: service_data.nbs_code,
      },
      values: { amount, issRetained, issRate },
      // Grupo IBS/CBS: obrigatório para Simples/MEI só em 2027. Liga com NFSE_ENVIAR_IBSCBS=true.
      // CST = 3 primeiros dígitos do cClassTrib.
      ibscbs:
        process.env.NFSE_ENVIAR_IBSCBS === "true" &&
        /^\d{6}$/.test(service_data.ibscbs_operation_code || "") &&
        /^\d{6}$/.test(service_data.ibscbs_class_code || "")
          ? {
              operationCode: service_data.ibscbs_operation_code,
              cst: service_data.ibscbs_class_code.slice(0, 3),
              classCode: service_data.ibscbs_class_code,
            }
          : null,
      substitution: original
        ? { accessKey: original.access_key, reasonCode: substitutionReasonCode, reason: substitutionReasonText || null }
        : null,
    };

    const validation = validateDpsInput(dpsInput);
    if (validation.length > 0) {
      return NextResponse.json({ error: validation.join(" "), validation_errors: validation }, { status: 400 });
    }

    // 4. Salva/atualiza o cliente
    let finalCustomerId = customer_id && !String(customer_id).startsWith("cust-") ? customer_id : null;
    if (save_customer) {
      const customerPayload = {
        company_id,
        name: customer_data.name.trim(),
        document: customer_data.document.replace(/\D/g, ""),
        email: customer_data.email?.trim() || null,
        phone: customer_data.phone?.trim() || null,
        street: customer_data.street?.trim() || null,
        number: customer_data.number?.trim() || null,
        complement: customer_data.complement?.trim() || null,
        neighborhood: customer_data.neighborhood?.trim() || null,
        city: takerCity || null,
        state: takerState || null,
        zip_code: zip || null,
        updated_at: new Date().toISOString(),
      };
      if (finalCustomerId) {
        await supabase.from("customers").update(customerPayload).eq("id", finalCustomerId).eq("company_id", company_id);
      } else {
        const { data: newCust } = await supabase.from("customers").insert(customerPayload).select("id").single();
        if (newCust) finalCustomerId = newCust.id;
      }
    }

    // 5. Reserva o número da DPS (atômico; nunca reutilizado)
    const { data: reserved, error: reserveErr } = await supabase.rpc("nfse_reserve_dps_number", {
      p_company_id: company_id,
    });
    const reservedRow = Array.isArray(reserved) ? reserved[0] : reserved;
    if (reserveErr || !reservedRow?.number) {
      return NextResponse.json(
        { error: `Não foi possível reservar o número da DPS: ${reserveErr?.message || "configuração fiscal ausente"}.` },
        { status: 500 }
      );
    }
    dpsInput.series = String(reservedRow.series || dpsInput.series);
    dpsInput.number = Number(reservedRow.number);

    // 6. Registro local antes do envio (permite reconciliar se a resposta se perder)
    const dpsId = buildDpsId(dpsInput.provider.cityIbge, ctx.cnpj, dpsInput.series, dpsInput.number);
    const issAmount = issRetained || regime === "simples_nacional" ? (amount * issRate) / 100 : 0;

    const { data: created, error: insertErr } = await supabase
      .from("nfse_invoices")
      .insert({
        company_id,
        customer_id: finalCustomerId,
        template_id: template_id && !String(template_id).startsWith("tpl-") ? template_id : null,
        receivable_id: receivable_id || original?.receivable_id || null,
        provider: "nacional",
        replaces_invoice_id: original?.id || null,
        substitution_reason: original
          ? `${SUBSTITUTION_REASONS.find((r) => r.code === substitutionReasonCode)?.label || substitutionReasonCode}${substitutionReasonText ? `: ${substitutionReasonText}` : ""}`
          : null,
        environment: ctx.environment,
        dps_id: dpsId,
        dps_series: dpsInput.series,
        dps_number: dpsInput.number,
        series: dpsInput.series,
        customer_name: customer_data.name.trim(),
        customer_document: customer_data.document.trim(),
        customer_email: customer_data.email?.trim() || null,
        customer_phone: customer_data.phone?.trim() || null,
        customer_city: takerCity || "Não informado",
        customer_state: takerState || "--",
        customer_address: {
          street: customer_data.street || "",
          number: customer_data.number || "",
          complement: customer_data.complement || "",
          neighborhood: customer_data.neighborhood || "",
          zip_code: zip,
          ibge: takerIbge || "",
        },
        competence_date: competenceDate,
        amount,
        cnae: service_data.cnae || "",
        service_code_lc116: lc116,
        national_tax_code: nationalTaxCode,
        nbs_code: service_data.nbs_code || null,
        municipal_service_code: service_data.municipal_service_code || null,
        service_description: service_data.description.trim(),
        service_location_type: service_location?.service_location_type || "own_city",
        service_location_city: service_location?.service_location_city || settings.city_name || null,
        service_location_state: service_location?.service_location_state || settings.city_state || null,
        service_location_ibge: locationIbge,
        iss_rate: issRate,
        iss_amount: Math.round(issAmount * 100) / 100,
        iss_retained: issRetained,
        tax_regime: regime,
        status: "processing",
        status_message: "Transmitindo DPS para a Sefin Nacional...",
      })
      .select("*")
      .single();

    if (insertErr || !created) {
      return NextResponse.json(
        { error: `Não foi possível registrar a nota antes do envio: ${insertErr?.message || "erro desconhecido"}.` },
        { status: 500 }
      );
    }

    // 7. Assina e transmite
    const outcome = await transmitDps(ctx, dpsInput);

    const update: Record<string, any> = {
      dps_xml: outcome.dpsXml,
      raw_response: outcome.raw || null,
      updated_at: new Date().toISOString(),
    };
    if (outcome.status === "authorized") {
      const parsed = parseNfseXml(outcome.nfseXml);
      Object.assign(update, {
        status: "authorized",
        status_message:
          outcome.alerts.length > 0
            ? `Autorizada com alertas: ${outcome.alerts.map((a) => a.description).join("; ")}`
            : "NFS-e autorizada pela Sefin Nacional.",
        access_key: outcome.accessKey,
        nfse_xml: outcome.nfseXml || null,
        number: parsed.number || null,
        verification_code: parsed.verificationCode || null,
        issue_date: parsed.processedAt || new Date().toISOString(),
      });
    } else {
      Object.assign(update, { status: outcome.status, status_message: outcome.message });
    }

    const { data: updated } = await supabase
      .from("nfse_invoices")
      .update(update)
      .eq("id", created.id)
      .select("*, template:service_templates(name)")
      .single();

    // Substituta autorizada: a Sefin cancela a original; registra isso na original
    if (original && outcome.status === "authorized") {
      await markInvoiceReplaced(supabase, original.id, {
        id: created.id,
        number: update.number,
        substitution_reason: created.substitution_reason,
      });
    }

    const linkedReceivable = created.receivable_id;
    if (linkedReceivable && outcome.status !== "rejected") {
      await supabase
        .from("receivables")
        .update({
          nfse_invoice_id: created.id,
          nf_status: outcome.status === "authorized" ? "emitida" : "em_processamento",
        })
        .eq("id", linkedReceivable)
        .eq("company_id", company_id);
      // Número da NFS-e na conta a receber (coluna usada na listagem)
      if (outcome.status === "authorized" && update.number) {
        await supabase
          .from("receivables")
          .update({ nf_number: String(update.number) })
          .eq("id", linkedReceivable)
          .eq("company_id", company_id);
      }
    }

    const invoice = updated || { ...created, ...update };
    if (outcome.status === "rejected") {
      return NextResponse.json({ success: false, error: outcome.message, invoice }, { status: 422 });
    }
    return NextResponse.json({ success: true, invoice });
  } catch (error: any) {
    if (error instanceof NfseError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    if (error instanceof CertificateError) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    return NextResponse.json({ error: error.message || "Erro inesperado ao emitir nota fiscal." }, { status: 500 });
  }
}
