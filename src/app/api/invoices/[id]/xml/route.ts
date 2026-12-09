import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

/** Download do XML oficial da NFS-e (ou do evento de cancelamento com ?type=cancel). */
export async function GET(req: NextRequest, { params }: { params: { id: string } }) {
  const supabase = createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
  }

  const type = new URL(req.url).searchParams.get("type");
  const { data: invoice } = await supabase
    .from("nfse_invoices")
    .select("id, number, access_key, nfse_xml, cancel_event_xml")
    .eq("id", params.id)
    .single();

  const xml = type === "cancel" ? invoice?.cancel_event_xml : invoice?.nfse_xml;
  if (!invoice || !xml) {
    return NextResponse.json({ error: "XML oficial não disponível para esta nota." }, { status: 404 });
  }

  const name = `${type === "cancel" ? "Cancelamento_" : ""}NFS-e_${invoice.number || invoice.access_key || invoice.id}.xml`;
  return new NextResponse(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Content-Disposition": `attachment; filename="${name}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
