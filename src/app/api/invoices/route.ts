import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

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

    const { searchParams } = new URL(req.url);
    const companyId = searchParams.get("company_id");
    const status = searchParams.get("status");
    const competenceMonth = searchParams.get("month"); // "YYYY-MM"

    if (!companyId) {
      return NextResponse.json({ error: "O parâmetro company_id é obrigatório." }, { status: 400 });
    }

    let query = supabase
      .from("nfse_invoices")
      // Lista sem os XMLs (podem ser grandes); o download usa /api/invoices/[id]/xml
      .select(
        "id, company_id, customer_id, template_id, receivable_id, number, series, verification_code, customer_name, customer_document, customer_email, customer_city, customer_state, competence_date, issue_date, amount, cnae, service_code_lc116, service_description, iss_rate, iss_amount, iss_retained, tax_regime, status, status_message, created_at, provider, environment, access_key, dps_id, dps_number, national_tax_code, nbs_code, municipal_service_code, replaces_invoice_id, replaced_by_invoice_id, template:service_templates(name)"
      )
      .eq("company_id", companyId)
      .order("created_at", { ascending: false });

    if (status && status !== "all") {
      query = query.eq("status", status);
    }

    if (competenceMonth) {
      const [y, m] = competenceMonth.split("-").map(Number);
      const next = m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
      query = query.gte("competence_date", `${competenceMonth}-01`).lt("competence_date", next);
    }

    const { data: invoices, error } = await query;

    if (error) {
      // Se a tabela ainda não foi criada no banco remoto, retorna array vazio sem quebrar o app
      if (error.code === "42P01" || error.message?.includes("does not exist")) {
        return NextResponse.json({ invoices: [], pending_migration: true });
      }
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    return NextResponse.json({
      invoices: (invoices || []).map((inv: any) => ({ ...inv, has_xml: Boolean(inv.access_key) })),
    });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || "Erro ao buscar notas fiscais." }, { status: 500 });
  }
}
