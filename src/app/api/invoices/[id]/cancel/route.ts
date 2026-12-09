import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { cancelNfse, loadEmitterContext, NfseError } from "@/lib/fiscal/nfseNacional/service";
import { CancelReasonCode, CANCEL_REASONS, validateCancelInput } from "@/lib/fiscal/nfseNacional/events";
import { CertificateError } from "@/lib/fiscal/nfseNacional/certificate";

export const runtime = "nodejs";

/** Registra o evento de cancelamento (e101101) na Sefin Nacional. */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();
    if (authError || !user) {
      return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const reasonCode = String(body.reason_code || "1") as CancelReasonCode;
    const reasonText = String(body.reason || "").trim();

    const { data: invoice } = await supabase.from("nfse_invoices").select("*").eq("id", params.id).single();
    if (!invoice) {
      return NextResponse.json({ error: "Nota fiscal não encontrada." }, { status: 404 });
    }
    if (invoice.status === "cancelled") {
      return NextResponse.json({ error: "Esta nota já está cancelada." }, { status: 400 });
    }
    if (invoice.status !== "authorized" || !invoice.access_key) {
      return NextResponse.json(
        { error: "Só é possível cancelar notas autorizadas pela Sefin Nacional (com chave de acesso)." },
        { status: 400 }
      );
    }

    const ctx = await loadEmitterContext(supabase, invoice.company_id);
    const input = { accessKey: invoice.access_key, reasonCode, reasonText };
    const errors = validateCancelInput({ ...input, tpAmb: ctx.config.tpAmb, authorCnpj: ctx.cnpj });
    if (errors.length > 0) {
      return NextResponse.json({ error: errors.join(" ") }, { status: 400 });
    }

    const result = await cancelNfse(ctx, input);
    if (!result.ok) {
      return NextResponse.json(
        {
          error: result.transient
            ? `Sem confirmação da Sefin Nacional (${result.message}). Tente novamente em instantes.`
            : result.message,
        },
        { status: result.transient ? 502 : 422 }
      );
    }

    const { data: updated, error: updErr } = await supabase
      .from("nfse_invoices")
      .update({
        status: "cancelled",
        status_message: `Cancelada: ${CANCEL_REASONS[reasonCode]} — ${reasonText}`,
        cancel_reason: reasonText,
        cancel_event_xml: result.eventXml || result.requestXml,
        updated_at: new Date().toISOString(),
      })
      .eq("id", invoice.id)
      .select("*, template:service_templates(name)")
      .single();
    if (updErr) {
      return NextResponse.json({ error: updErr.message }, { status: 500 });
    }

    if (invoice.receivable_id) {
      // Libera a conta para uma nova nota (a cancelada continua no histórico do módulo fiscal)
      await supabase
        .from("receivables")
        .update({ nf_status: "cancelada", nfse_invoice_id: null, nf_number: null })
        .eq("id", invoice.receivable_id);
    }

    return NextResponse.json({ success: true, invoice: updated, message: result.message });
  } catch (error: any) {
    if (error instanceof NfseError || error instanceof CertificateError) {
      return NextResponse.json({ error: error.message }, { status: (error as NfseError).status || 400 });
    }
    return NextResponse.json({ error: error.message || "Erro ao solicitar cancelamento da NFS-e." }, { status: 500 });
  }
}
