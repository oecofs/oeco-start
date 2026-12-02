import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(
  request: Request,
  { params }: { params: { companyId: string } }
) {
  try {
    const { companyId } = params;
    const { searchParams } = new URL(request.url);
    const phone = searchParams.get("phone");

    const admin = createAdminClient();

    // Busca configurações de abertura de agenda da empresa
    const { data: scheduleSettingsData } = await admin
      .from("beauty_schedule_settings")
      .select("*")
      .eq("company_id", companyId)
      .maybeSingle();

    const scheduleSettings = scheduleSettingsData || {
      company_id: companyId,
      availability_mode: "unlimited",
      max_days_ahead: 14,
      allowed_specific_dates: [],
      min_notice_hours: 1,
      share_text_template: null,
    };

    // 1. Tenta via RPC get_public_salon_catalog (com SECURITY DEFINER)
    const { data: catalogRpc, error: rpcErr } = await admin.rpc(
      "get_public_salon_catalog",
      {
        p_company_id: companyId,
        p_phone: phone || null,
      }
    );

    if (!rpcErr && catalogRpc && !catalogRpc.error) {
      return NextResponse.json({
        ...catalogRpc,
        scheduleSettings,
      });
    }

    // 2. Fallback caso a migration 041 ainda não tenha sido executada: consulta direta
    const { data: company, error: compErr } = await admin
      .from("companies")
      .select("id, name, logo_url")
      .eq("id", companyId)
      .maybeSingle();

    if (compErr || !company) {
      return NextResponse.json({ error: "Empresa não encontrada" }, { status: 404 });
    }

    const { data: professionals } = await admin
      .from("beauty_professionals")
      .select("id, name, color, working_hours, break_times")
      .eq("company_id", companyId)
      .eq("is_active", true)
      .order("name");

    const { data: services } = await admin
      .from("beauty_services")
      .select("id, name, category, price, duration_minutes, buffer_minutes, description")
      .eq("company_id", companyId)
      .eq("is_active", true)
      .order("name");

    let customer = null;
    let smartSuggestion = null;

    if (phone) {
      const cleanPhone = phone.replace(/\D/g, "");
      const { data: custData } = await admin
        .from("customers")
        .select("id, name, phone")
        .eq("company_id", companyId)
        .ilike("phone", `%${cleanPhone.slice(-8)}%`)
        .limit(1)
        .maybeSingle();

      if (custData) {
        customer = custData;
      }
    }

    return NextResponse.json({
      company,
      professionals: professionals || [],
      services: services || [],
      customer,
      smartSuggestion,
      scheduleSettings,
    });
  } catch (err: any) {
    console.error("Erro na rota pública de agendamento:", err);
    return NextResponse.json({ error: err.message || "Erro interno" }, { status: 500 });
  }
}
