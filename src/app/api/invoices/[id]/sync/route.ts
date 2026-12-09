import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { loadEmitterContext, markInvoiceReplaced, NfseError, parseNfseXml, resolveByDps } from "@/lib/fiscal/nfseNacional/service";
import { readNfseFromResponse } from "@/lib/fiscal/nfseNacional/client";
import { CertificateError } from "@/lib/fiscal/nfseNacional/certificate";

export const runtime = "nodejs";

/** Consulta a Sefin Nacional e atualiza a nota local (pela chave ou pelo Id da DPS). */
export async function POST(_req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    const { data: invoice } = await supabase.from("nfse_invoices").select("*").eq("id", params.id).single();
    if (!invoice) {
      return NextResponse.json({ error: "Nota fiscal não encontrada." }, { status: 404 });
    }
    if (invoice.provider !== "nacional" || !invoice.dps_id) {
      return NextResponse.json(
        { error: "Esta nota foi emitida pelo provedor anterior e não pode ser consultada na Sefin Nacional." },
        { status: 400 }
      );
    }

    const ctx = await loadEmitterContext(supabase, invoice.company_id);
    const update: Record<string, any> = { updated_at: new Date().toISOString() };

    if (invoice.access_key) {
      const res = await ctx.client.getNfse(invoice.access_key);
      const { nfseXml } = readNfseFromResponse(res.body);
      if (!nfseXml) {
        return NextResponse.json({ error: "A Sefin não retornou o XML desta nota no momento." }, { status: 502 });
      }
      const parsed = parseNfseXml(nfseXml);
      Object.assign(update, {
        nfse_xml: nfseXml,
        number: parsed.number || invoice.number,
        status: invoice.status === "cancelled" ? "cancelled" : "authorized",
      });
    } else {
      const result = await resolveByDps(ctx, invoice.dps_id);
      if (result.status === "authorized") {
        const parsed = parseNfseXml(result.nfseXml);
        Object.assign(update, {
          status: "authorized",
          status_message: "NFS-e autorizada pela Sefin Nacional.",
          access_key: result.accessKey,
          nfse_xml: result.nfseXml || null,
          number: parsed.number || null,
          issue_date: parsed.processedAt || invoice.issue_date,
        });
      } else if (result.status === "not_found") {
        Object.assign(update, {
          status: "rejected",
          status_message: "A Sefin Nacional não gerou NFS-e para esta DPS. Corrija os dados e emita novamente.",
        });
      } else {
        return NextResponse.json({ error: result.message || "Falha ao consultar a Sefin Nacional." }, { status: 502 });
      }
    }

    const { data: updated, error: updErr } = await supabase
      .from("nfse_invoices")
      .update(update)
      .eq("id", invoice.id)
      .select("*, template:service_templates(name)")
      .single();
    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }

    // Substituta que saiu do processamento como autorizada: marca a original
    if (invoice.replaces_invoice_id && update.status === "authorized" && invoice.status !== "authorized") {
      await markInvoiceReplaced(supabase, invoice.replaces_invoice_id, {
        id: invoice.id,
        number: update.number,
        substitution_reason: invoice.substitution_reason,
      });
    }

    if (invoice.receivable_id && update.status) {
      await supabase
        .from("receivables")
        .update({
          nfse_invoice_id: update.status === "rejected" ? null : invoice.id,
          nf_status: update.status === "authorized" ? "emitida" : update.status === "rejected" ? null : "em_processamento",
        })
        .eq("id", invoice.receivable_id);
      if (update.status === "authorized" && update.number) {
        await supabase
          .from("receivables")
          .update({ nf_number: String(update.number) })
          .eq("id", invoice.receivable_id);
      }
    }

    return NextResponse.json({ success: true, invoice: updated });
  } catch (error: any) {
    if (error instanceof NfseError || error instanceof CertificateError) {
      return NextResponse.json({ error: error.message }, { status: (error as NfseError).status || 400 });
    }
    return NextResponse.json({ error: error.message || "Erro ao sincronizar status da NFS-e." }, { status: 500 });
  }
}
