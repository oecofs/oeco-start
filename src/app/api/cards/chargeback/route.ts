import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { userHasCompanyAccess } from "@/lib/supabase/company-access";

export async function POST(req: NextRequest) {
  try {
    // Cliente do usuário logado: o RLS do banco só deixa ver/gravar dados das empresas dele.
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    const body = await req.json();
    const { company_id, sale_id, action, reason, date } = body;

    if (!company_id || !sale_id || !action) {
      return NextResponse.json(
        { error: "Parâmetros obrigatórios ausentes (empresa, venda ou ação)." },
        { status: 400 }
      );
    }

    if (!(await userHasCompanyAccess(supabase, user.id, company_id))) {
      return NextResponse.json({ error: "Sem acesso a esta empresa." }, { status: 403 });
    }

    const nowIso = new Date().toISOString();
    const targetStatus = action === "chargeback" ? "chargeback" : "cancelled";

    // 1. Atualizar a venda (só se ela for desta empresa)
    const { data: updatedSales, error: saleError } = await supabase
      .from("card_sales")
      .update({
        status: targetStatus,
        audit_status: targetStatus,
        cancelled_at: nowIso,
        cancellation_reason: reason || null,
        chargeback_date: date || nowIso.split("T")[0],
        chargeback_notes: reason || null,
      })
      .eq("id", sale_id)
      .eq("company_id", company_id)
      .select("id");

    if (saleError) {
      return NextResponse.json({ error: "Erro ao atualizar status da venda: " + saleError.message }, { status: 500 });
    }

    if (!updatedSales || updatedSales.length === 0) {
      return NextResponse.json({ error: "Venda não encontrada nesta empresa." }, { status: 404 });
    }

    // 2. Atualizar parcelas agendadas para canceladas/chargeback
    const { error: instError } = await supabase
      .from("card_installments")
      .update({
        status: targetStatus,
      })
      .eq("sale_id", sale_id)
      .eq("company_id", company_id)
      .eq("status", "scheduled");

    if (instError) {
      console.error("Erro ao cancelar parcelas futuras:", instError);
    }

    return NextResponse.json({
      success: true,
      message: action === "chargeback" ? "Chargeback registrado com sucesso." : "Venda cancelada com sucesso.",
    });
  } catch (err: any) {
    console.error("Erro na rota de chargeback:", err);
    return NextResponse.json({ error: err.message || "Erro interno do servidor." }, { status: 500 });
  }
}
