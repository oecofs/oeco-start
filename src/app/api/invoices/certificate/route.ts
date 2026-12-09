import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CertificateError, encryptSecret, parsePfx } from "@/lib/fiscal/nfseNacional/certificate";
import { resolveIbgeByName } from "@/lib/fiscal/nfseNacional/ibge";

export const runtime = "nodejs";

// Colunas expostas ao navegador (nunca inclui segredos)
const PUBLIC_COLUMNS =
  "id, company_id, provider, cnpj, municipal_inscription, tax_regime, environment, has_certificate_a1, certificate_expiry, certificate_subject, certificate_cnpj, city_ibge_code, city_name, city_state, simples_nacional_rate, dps_series, dps_next_number, updated_at";

export async function GET(req: NextRequest) {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    const companyId = new URL(req.url).searchParams.get("company_id");
    if (!companyId) {
      return NextResponse.json({ error: "O parâmetro company_id é obrigatório." }, { status: 400 });
    }

    const { data: settings } = await supabase
      .from("company_fiscal_settings")
      .select(PUBLIC_COLUMNS)
      .eq("company_id", companyId)
      .maybeSingle();

    return NextResponse.json({
      settings: settings || {
        company_id: companyId,
        tax_regime: "simples_nacional",
        environment: "sandbox",
        has_certificate_a1: false,
        municipal_inscription: "",
        dps_series: "1",
        dps_next_number: 1,
      },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || "Erro ao buscar dados fiscais da empresa." }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    const formData = await req.formData();
    const field = (k: string) => ((formData.get(k) as string) || "").trim();
    const companyId = field("company_id");
    const certificateFile = formData.get("certificate") as File | null;
    const password = (formData.get("password") as string) || "";

    if (!companyId) {
      return NextResponse.json({ error: "ID da empresa é obrigatório." }, { status: 400 });
    }

    // RLS de companies garante que o usuário tem acesso à empresa
    const { data: company } = await supabase.from("companies").select("id, cnpj").eq("id", companyId).single();
    if (!company) {
      return NextResponse.json({ error: "Empresa não encontrada ou sem acesso." }, { status: 403 });
    }

    const { data: current } = await supabase
      .from("company_fiscal_settings")
      .select(PUBLIC_COLUMNS)
      .eq("company_id", companyId)
      .maybeSingle();

    const payload: Record<string, any> = {
      company_id: companyId,
      provider: "nacional",
      municipal_inscription: field("municipal_inscription") || null,
      tax_regime: field("tax_regime") === "mei" ? "mei" : "simples_nacional",
      environment: field("environment") === "production" ? "production" : "sandbox",
      updated_at: new Date().toISOString(),
    };

    // Município do prestador (cLocEmi)
    let ibge = field("city_ibge_code").replace(/\D/g, "");
    const cityName = field("city_name");
    const cityState = field("city_state").toUpperCase();
    if (!ibge && cityName && cityState) ibge = (await resolveIbgeByName(cityName, cityState)) || "";
    if (ibge && !/^\d{7}$/.test(ibge)) {
      return NextResponse.json({ error: "O código IBGE do município deve ter 7 dígitos." }, { status: 400 });
    }
    payload.city_ibge_code = ibge || null;
    payload.city_name = cityName || null;
    payload.city_state = cityState || null;

    const rate = field("simples_nacional_rate").replace(",", ".");
    payload.simples_nacional_rate = rate ? Number(rate) : null;
    if (payload.simples_nacional_rate !== null && !(payload.simples_nacional_rate >= 0 && payload.simples_nacional_rate <= 100)) {
      return NextResponse.json({ error: "Alíquota do Simples Nacional inválida." }, { status: 400 });
    }

    const series = field("dps_series").replace(/\D/g, "");
    if (series) {
      if (series.length > 5) return NextResponse.json({ error: "A série da DPS tem no máximo 5 dígitos." }, { status: 400 });
      payload.dps_series = series;
    }

    // Próximo número só pode avançar (evita reutilizar número de DPS já enviado)
    const nextNumber = Number(field("dps_next_number"));
    if (nextNumber) {
      const currentNext = Number(current?.dps_next_number || 1);
      if (!Number.isInteger(nextNumber) || nextNumber < currentNext) {
        return NextResponse.json(
          { error: `O próximo número da DPS não pode ser menor que ${currentNext} (números já usados).` },
          { status: 400 }
        );
      }
      payload.dps_next_number = nextNumber;
    }

    let message = "Configurações fiscais salvas com sucesso.";

    // Certificado A1: valida localmente, criptografa e guarda fora do alcance do navegador
    if (certificateFile && certificateFile.size > 0) {
      const fileName = certificateFile.name.toLowerCase();
      if (!fileName.endsWith(".pfx") && !fileName.endsWith(".p12")) {
        return NextResponse.json({ error: "O certificado deve ser no formato .pfx ou .p12 (modelo A1)." }, { status: 400 });
      }
      if (!password) {
        return NextResponse.json({ error: "A senha do certificado digital é obrigatória." }, { status: 400 });
      }

      const pfx = Buffer.from(await certificateFile.arrayBuffer());
      let parsed;
      try {
        parsed = parsePfx(pfx, password);
      } catch (e: any) {
        return NextResponse.json({ error: e.message }, { status: 400 });
      }

      if (parsed.notAfter.getTime() < Date.now()) {
        return NextResponse.json(
          { error: `Este certificado venceu em ${parsed.notAfter.toLocaleDateString("pt-BR")}.` },
          { status: 400 }
        );
      }
      if (!parsed.cnpj) {
        return NextResponse.json(
          { error: "O certificado não é um e-CNPJ. A emissão pela API nacional exige o certificado A1 da empresa." },
          { status: 400 }
        );
      }
      const companyCnpj = (company.cnpj || "").replace(/\D/g, "");
      if (companyCnpj.length === 14 && companyCnpj.slice(0, 8) !== parsed.cnpj.slice(0, 8)) {
        return NextResponse.json(
          { error: `O certificado pertence ao CNPJ ${parsed.cnpj}, diferente do CNPJ cadastrado da empresa.` },
          { status: 400 }
        );
      }

      let pfxEncrypted: string;
      let passwordEncrypted: string;
      try {
        pfxEncrypted = encryptSecret(pfx);
        passwordEncrypted = encryptSecret(password);
      } catch (e: any) {
        const msg = e instanceof CertificateError ? e.message : "Falha ao proteger o certificado.";
        return NextResponse.json({ error: msg }, { status: 500 });
      }

      const admin = createAdminClient();
      const { error: certErr } = await admin.from("company_fiscal_certificates").upsert(
        {
          company_id: companyId,
          pfx_encrypted: pfxEncrypted,
          password_encrypted: passwordEncrypted,
          subject: parsed.subject,
          cnpj: parsed.cnpj,
          not_after: parsed.notAfter.toISOString(),
          updated_at: new Date().toISOString(),
        },
        { onConflict: "company_id" }
      );
      if (certErr) {
        return NextResponse.json(
          { error: `Não foi possível salvar o certificado (${certErr.message}). Verifique a SUPABASE_SERVICE_ROLE_KEY.` },
          { status: 500 }
        );
      }

      Object.assign(payload, {
        has_certificate_a1: true,
        certificate_expiry: parsed.notAfter.toISOString(),
        certificate_subject: parsed.subject,
        certificate_cnpj: parsed.cnpj,
        cnpj: parsed.cnpj,
      });
      message = `Certificado de ${parsed.subject} validado (vence em ${parsed.notAfter.toLocaleDateString("pt-BR")}).`;
    }

    const { data: upserted, error: dbError } = await supabase
      .from("company_fiscal_settings")
      .upsert(payload, { onConflict: "company_id" })
      .select(PUBLIC_COLUMNS)
      .single();

    if (dbError) {
      return NextResponse.json({ error: dbError.message }, { status: 500 });
    }

    return NextResponse.json({ success: true, message, settings: upserted });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || "Erro ao processar certificado digital." }, { status: 500 });
  }
}
