import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const companyId = searchParams.get("companyId");
    const professionalId = searchParams.get("professionalId");
    const date = searchParams.get("date");
    const durationMinutes = parseInt(searchParams.get("duration") || "30", 10);

    if (!companyId || !professionalId || !date) {
      return NextResponse.json({ error: "Parâmetros obrigatórios ausentes" }, { status: 400 });
    }

    const admin = createAdminClient();

    // Busca configurações de antecedência mínima
    const { data: scheduleSettings } = await admin
      .from("beauty_schedule_settings")
      .select("min_notice_hours")
      .eq("company_id", companyId)
      .maybeSingle();

    const minNoticeHours = scheduleSettings?.min_notice_hours ?? 1;

    // 1. Tenta a nova RPC get_public_salon_day_agenda (grade visual completa com status de cada slot)
    const { data: dayAgenda, error: agendaErr } = await admin.rpc(
      "get_public_salon_day_agenda",
      {
        p_company_id: companyId,
        p_professional_id: professionalId,
        p_date: date,
        p_duration_minutes: durationMinutes,
      }
    );

    // 2. Tenta também a RPC get_available_appointment_slots (da 040)
    const { data: legacySlots } = await admin.rpc("get_available_appointment_slots", {
      p_company_id: companyId,
      p_professional_id: professionalId,
      p_date: date,
      p_duration_minutes: durationMinutes,
    });

    let rawSlots: string[] = legacySlots || [];
    if (!rawSlots.length && dayAgenda?.slots) {
      rawSlots = dayAgenda.slots.filter((s: any) => s.canFit).map((s: any) => s.time);
    }

    // Filtra horários que violam a antecedência mínima para o dia de hoje
    const now = new Date();
    // Obtém data de hoje em YYYY-MM-DD no fuso de Brasília/local
    const todayStr = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);

    let filteredSlots = rawSlots;
    if (date === todayStr) {
      // Hora atual em minutos desde 00:00 no fuso de SP
      const formatter = new Intl.DateTimeFormat("pt-BR", {
        timeZone: "America/Sao_Paulo",
        hour: "numeric",
        minute: "numeric",
        hour12: false,
      });
      const parts = formatter.formatToParts(now);
      const curHour = parseInt(parts.find((p) => p.type === "hour")?.value || "0", 10);
      const curMinute = parseInt(parts.find((p) => p.type === "minute")?.value || "0", 10);
      const minAllowedMinutes = curHour * 60 + curMinute + minNoticeHours * 60;

      filteredSlots = rawSlots.filter((slotTime) => {
        const [h, m] = slotTime.split(":").map(Number);
        const slotMinutes = h * 60 + m;
        return slotMinutes >= minAllowedMinutes;
      });
    }

    if (!agendaErr && dayAgenda) {
      return NextResponse.json({
        dayAgenda,
        slots: filteredSlots,
      });
    }

    // Se a 041 ainda não foi executada, retorna ao menos os filteredSlots
    return NextResponse.json({
      dayAgenda: null,
      slots: filteredSlots,
    });
  } catch (err: any) {
    console.error("Erro ao buscar slots disponíveis:", err);
    return NextResponse.json({ error: err.message || "Erro ao consultar horários" }, { status: 500 });
  }
}
