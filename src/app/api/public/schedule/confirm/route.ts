import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const {
      companyId,
      professionalId,
      serviceId,
      date,
      time,
      customerName,
      customerPhone,
      notes,
    } = body;

    if (!companyId || !professionalId || !serviceId || !date || !time || !customerName || !customerPhone) {
      return NextResponse.json({ error: "Todos os campos obrigatórios devem ser preenchidos." }, { status: 400 });
    }

    const admin = createAdminClient();

    // Monta o timestamp ISO do início do agendamento
    const startIso = `${date}T${time}:00-03:00`; // Fuso Brasil

    // Executa a Stored Procedure atômica (confirm_appointment_atomic)
    const { data: rpcResult, error: rpcError } = await admin.rpc("confirm_appointment_atomic", {
      p_company_id: companyId,
      p_professional_id: professionalId,
      p_service_id: serviceId,
      p_start_time: new Date(startIso).toISOString(),
      p_customer_name: customerName.trim(),
      p_customer_phone: customerPhone.trim(),
      p_notes: notes ? notes.trim() : null,
    });

    if (rpcError) {
      if (rpcError.message.includes("HORARIO_INDISPONIVEL")) {
        return NextResponse.json(
          { error: "Esse horário acabou de ser reservado ou já está ocupado. Por favor, escolha outro slot." },
          { status: 409 }
        );
      }
      if (rpcError.message.includes("HORARIO_BLOQUEADO")) {
        return NextResponse.json(
          { error: "O profissional possui um bloqueio de agenda neste horário. Por favor, escolha outro slot." },
          { status: 409 }
        );
      }
      if (
        rpcError.message.includes("SERVICO_NAO_ENCONTRADO") ||
        rpcError.message.includes("PROFISSIONAL_NAO_ENCONTRADO")
      ) {
        return NextResponse.json(
          { error: "Serviço ou profissional indisponível no momento. Atualize a página e tente novamente." },
          { status: 409 }
        );
      }
      throw rpcError;
    }

    return NextResponse.json(rpcResult);
  } catch (err: any) {
    console.error("Erro ao confirmar agendamento:", err);
    return NextResponse.json({ error: err.message || "Erro ao processar agendamento." }, { status: 500 });
  }
}

