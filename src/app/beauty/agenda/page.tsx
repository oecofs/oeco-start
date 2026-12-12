"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import FullCalendar from "@fullcalendar/react";
import timeGridPlugin from "@fullcalendar/timegrid";
import dayGridPlugin from "@fullcalendar/daygrid";
import interactionPlugin from "@fullcalendar/interaction";
import { useCompany } from "@/contexts/CompanyContext";
import { createClient } from "@/lib/supabase/client";
import {
  BeautyAppointment,
  BeautyProfessional,
  BeautyScheduleBlock,
  BeautyService,
} from "@/types/beauty";
import ProfessionalModal from "@/components/beauty/ProfessionalModal";
import ServiceModal from "@/components/beauty/ServiceModal";
import ScheduleBlockModal from "@/components/beauty/ScheduleBlockModal";
import AppointmentDetailsModal from "@/components/beauty/AppointmentDetailsModal";
import ScheduleSettingsModal from "@/components/beauty/ScheduleSettingsModal";
import CatalogListModal from "@/components/beauty/CatalogListModal";
import { copyServiceMaterialsToOrderItem } from "@/lib/beauty/materials";
import { round2, resolveCommissionPct } from "@/lib/beauty/commission";

export default function BeautyAgendaPage() {
  const { selectedCompany, isModuleAccessible, isMaster } = useCompany();
  const supabase = createClient();

  const [professionals, setProfessionals] = useState<BeautyProfessional[]>([]);
  const [services, setServices] = useState<BeautyService[]>([]);
  const [appointments, setAppointments] = useState<BeautyAppointment[]>([]);
  const [blocks, setBlocks] = useState<BeautyScheduleBlock[]>([]);
  const [loading, setLoading] = useState(true);

  // Filtro de profissional ativo na agenda ("all" ou ID do profissional)
  const [selectedProfessionalFilter, setSelectedProfessionalFilter] = useState<string>("all");

  // Modais
  const [isProfModalOpen, setIsProfModalOpen] = useState(false);
  const [editingProf, setEditingProf] = useState<BeautyProfessional | null>(null);

  const [isServiceModalOpen, setIsServiceModalOpen] = useState(false);
  const [editingService, setEditingService] = useState<BeautyService | null>(null);

  const [isBlockModalOpen, setIsBlockModalOpen] = useState(false);
  const [blockStartTime, setBlockStartTime] = useState<string | undefined>();
  const [blockEndTime, setBlockEndTime] = useState<string | undefined>();

  const [selectedAppointment, setSelectedAppointment] = useState<BeautyAppointment | null>(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);

  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

  // Listas de cadastro (para editar serviços e profissionais existentes)
  const [catalogOpen, setCatalogOpen] = useState<"services" | "professionals" | null>(null);

  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // 1. Carregar dados da empresa
  const fetchData = useCallback(async () => {
    if (!selectedCompany) return;
    setLoading(true);

    try {
      // Profissionais
      const { data: profsData, error: profsErr } = await supabase
        .from("beauty_professionals")
        .select("*")
        .eq("company_id", selectedCompany.id)
        .eq("is_active", true)
        .order("name");

      if (profsErr) throw profsErr;
      setProfessionals(profsData || []);

      // Serviços
      const { data: srvsData, error: srvsErr } = await supabase
        .from("beauty_services")
        .select("*")
        .eq("company_id", selectedCompany.id)
        .eq("is_active", true)
        .order("name");

      if (srvsErr) throw srvsErr;
      setServices(srvsData || []);

      // Agendamentos
      const { data: apptsData, error: apptsErr } = await supabase
        .from("beauty_appointments")
        .select("*, professional:beauty_professionals(*), service:beauty_services(*)")
        .eq("company_id", selectedCompany.id)
        .order("start_time");

      if (apptsErr) throw apptsErr;
      setAppointments(apptsData || []);

      // Bloqueios
      const { data: blocksData, error: blocksErr } = await supabase
        .from("beauty_schedule_blocks")
        .select("*, professional:beauty_professionals(*)")
        .eq("company_id", selectedCompany.id);

      if (blocksErr) throw blocksErr;
      setBlocks(blocksData || []);
    } catch (err: any) {
      console.error("Erro ao carregar dados da agenda:", err);
      setFeedback({ type: "error", message: err.message || "Erro ao carregar agenda." });
    } finally {
      setLoading(false);
    }
  }, [selectedCompany, supabase]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Salvar Profissional
  async function handleSaveProfessional(data: Partial<BeautyProfessional>) {
    if (!selectedCompany) return;
    try {
      if (editingProf) {
        const { error } = await supabase
          .from("beauty_professionals")
          .update({ ...data, updated_at: new Date().toISOString() })
          .eq("id", editingProf.id);
        if (error) throw error;
        setFeedback({ type: "success", message: `Profissional "${data.name}" atualizado!` });
      } else {
        const { error } = await supabase
          .from("beauty_professionals")
          .insert({ ...data, company_id: selectedCompany.id });
        if (error) throw error;
        setFeedback({ type: "success", message: `Profissional "${data.name}" cadastrado com sucesso!` });
      }
      // editingProf é limpo no onClose do modal
      fetchData();
    } catch (err: any) {
      throw err;
    }
  }

  // Salvar Procedimento / Serviço — devolve o id para o modal gravar a ficha técnica
  async function handleSaveService(data: Partial<BeautyService>): Promise<string | void> {
    if (!selectedCompany) return;
    try {
      return await saveServiceRow(data);
    } catch (err: any) {
      // Sem a migration 049 o banco não tem os campos de retorno: salva o resto e avisa
      if (/return_(mode|cycle_days)/.test(err?.message || "")) {
        const { return_mode, return_cycle_days, ...rest } = data;
        const id = await saveServiceRow(rest);
        setFeedback({
          type: "error",
          message: `Serviço "${data.name}" salvo, mas sem o ciclo de retorno: rode a migration 049 no Supabase.`,
        });
        return id;
      }
      throw err;
    }
  }

  async function saveServiceRow(data: Partial<BeautyService>): Promise<string | void> {
    if (!selectedCompany) return;
    let savedId: string;
    if (editingService) {
      const { error } = await supabase
        .from("beauty_services")
        .update({ ...data, updated_at: new Date().toISOString() })
        .eq("id", editingService.id);
      if (error) throw error;
      savedId = editingService.id;
      setFeedback({ type: "success", message: `Serviço "${data.name}" atualizado!` });
    } else {
      const { data: created, error } = await supabase
        .from("beauty_services")
        .insert({ ...data, company_id: selectedCompany.id })
        .select("id")
        .single();
      if (error) throw error;
      savedId = created.id;
      setFeedback({ type: "success", message: `Serviço "${data.name}" cadastrado com sucesso!` });
    }
    // editingService é limpo no onClose do modal (limpar aqui remontaria o modal no meio do salvamento)
    fetchData();
    return savedId;
  }

  // Salvar Bloqueio de Horário
  async function handleSaveBlock(data: {
    professionalId: string;
    title: string;
    startTime: string;
    endTime: string;
    notes?: string;
  }) {
    if (!selectedCompany) return;
    try {
      const { error } = await supabase.from("beauty_schedule_blocks").insert({
        company_id: selectedCompany.id,
        professional_id: data.professionalId,
        title: data.title,
        start_time: data.startTime,
        end_time: data.endTime,
        notes: data.notes || null,
      });

      if (error) throw error;

      setFeedback({ type: "success", message: "Bloqueio registrado na agenda com sucesso!" });
      fetchData();
    } catch (err: any) {
      throw err;
    }
  }

  // Atualizar Status do Agendamento
  async function handleUpdateAppointmentStatus(
    appointmentId: string,
    newStatus: "confirmed" | "in_progress" | "completed" | "canceled" | "no_show"
  ) {
    try {
      const { error } = await supabase
        .from("beauty_appointments")
        .update({
          status: newStatus,
          updated_at: new Date().toISOString(),
        })
        .eq("id", appointmentId);

      if (error) throw error;

      // Se cancelado ou no-show, e tinha recebível vinculado, atualiza status para cancelado
      if (newStatus === "canceled" || newStatus === "no_show") {
        const appt = appointments.find((a) => a.id === appointmentId);
        if (appt?.receivable_id) {
          await supabase
            .from("receivables")
            .update({ is_active: false })
            .eq("id", appt.receivable_id);
        }
      }

      setFeedback({ type: "success", message: "Status do agendamento atualizado!" });
      fetchData();
    } catch (err: any) {
      console.error("Erro ao atualizar status:", err);
      setFeedback({ type: "error", message: "Falha ao atualizar status." });
    }
  }

  // Abrir Comanda a partir de um Agendamento
  async function handleOpenOrderFromAppointment(appt: BeautyAppointment) {
    if (!selectedCompany) return;

    try {
      // 1. Cria a comanda aberta
      const { data: newOrder, error: orderErr } = await supabase
        .from("beauty_orders")
        .insert({
          company_id: selectedCompany.id,
          customer_id: appt.customer_id || null,
          customer_name: appt.customer_name,
          customer_phone: appt.customer_phone || null,
          notes: `Convertido do Agendamento`,
          status: "open",
        })
        .select()
        .single();

      if (orderErr) throw orderErr;

      // 2. Se o agendamento tem serviço, já insere como item da comanda
      if (appt.service_id) {
        const servPrice = Number(appt.service?.price || 0);
        const commPct = resolveCommissionPct(
          appt.service?.default_commission_pct,
          appt.professional?.default_commission_pct
        );
        const profAmount = round2((servPrice * commPct) / 100);
        const salonAmount = round2(servPrice - profAmount);

        const { data: newItem, error: itemErr } = await supabase
          .from("beauty_order_items")
          .insert({
            company_id: selectedCompany.id,
            order_id: newOrder.id,
            item_type: "service",
            service_id: appt.service_id,
            professional_id: appt.professional_id,
            item_name: appt.service?.name || "Procedimento",
            quantity: 1,
            unit_price: servPrice,
            subtotal: servPrice,
            commission_pct: commPct,
            professional_amount: profAmount,
            salon_amount: salonAmount,
            settlement_status: "pending",
          })
          .select("id")
          .single();

        if (itemErr) throw itemErr;

        // Copia a ficha técnica (insumos) do serviço para o item da comanda
        try {
          await copyServiceMaterialsToOrderItem(
            supabase,
            selectedCompany.id,
            newItem.id,
            appt.service_id
          );
        } catch (matErr) {
          console.error("Erro ao copiar ficha técnica do serviço:", matErr);
        }

        // Atualiza totais da comanda
        await supabase
          .from("beauty_orders")
          .update({
            total_services: servPrice,
            total_amount: servPrice,
          })
          .eq("id", newOrder.id);
      }

      // 3. Vincula order_id ao agendamento e muda status para em atendimento
      await supabase
        .from("beauty_appointments")
        .update({ order_id: newOrder.id, status: "in_progress" })
        .eq("id", appt.id);

      setFeedback({
        type: "success",
        message: `Comanda #${String(newOrder.order_number).padStart(4, "0")} aberta com sucesso para ${appt.customer_name}!`,
      });

      setIsDetailsModalOpen(false);
      fetchData();
    } catch (err: any) {
      console.error(err);
      setFeedback({
        type: "error",
        message: "Erro ao abrir comanda: " + err.message,
      });
    }
  }

  // Formatação dos Eventos para o FullCalendar
  const calendarEvents = useMemo(() => {
    const list: any[] = [];

    // 1. Agendamentos
    appointments
      .filter((a) => a.status !== "canceled")
      .filter((a) =>
        selectedProfessionalFilter === "all"
          ? true
          : a.professional_id === selectedProfessionalFilter
      )
      .forEach((a) => {
        const profColor = a.professional?.color || "#4f46e5";
        list.push({
          id: `appt_${a.id}`,
          title: `${a.customer_name} • ${a.service?.name || "Serviço"}`,
          start: a.start_time,
          end: a.end_time,
          backgroundColor: profColor,
          borderColor: profColor,
          textColor: "#ffffff",
          extendedProps: {
            type: "appointment",
            data: a,
          },
        });
      });

    // 2. Bloqueios de Grade
    blocks
      .filter((b) =>
        selectedProfessionalFilter === "all"
          ? true
          : b.professional_id === selectedProfessionalFilter
      )
      .forEach((b) => {
        const profColor = b.professional?.color || "#f59e0b";
        list.push({
          id: `block_${b.id}`,
          title: `🚫 ${b.title} (${b.professional?.name || "Profissional"})`,
          start: b.start_time,
          end: b.end_time,
          backgroundColor: `${profColor}25`, // 15% de opacidade com a cor do próprio profissional
          borderColor: profColor,
          textColor: profColor,
          display: "block",
          extendedProps: {
            type: "block",
            data: b,
          },
        });
      });

    return list;
  }, [appointments, blocks, selectedProfessionalFilter]);

  // Validação de Permissão
  const hasAccess = isModuleAccessible("beauty");

  if (!selectedCompany) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl text-xs font-semibold">
          Selecione uma empresa ativa para acessar a agenda do salão.
        </div>
      </div>
    );
  }

  if (!hasAccess) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto shadow-2xs">
          <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center text-2xl mx-auto mb-3">
            ✂️
          </div>
          <h2 className="text-base font-bold text-gray-900">Módulo Não Habilitado</h2>
          <p className="text-xs text-gray-500 mt-1">
            O módulo <strong>Salão de Beleza & Estética</strong> não está ativado para{" "}
            <strong>{selectedCompany.name}</strong>. Ative-o em Configurações.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <span>✂️ Agenda & Salão de Beleza</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-bold">
              {appointments.filter((a) => a.status !== "canceled").length} agendamento(s)
            </span>
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Grade horária, profissionais parceiros e serviços de{" "}
            <strong>{selectedCompany.name}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Botão Calculadora de Precificação */}
          <a
            href="/beauty/calculadora"
            className="border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
            title="Abrir Calculadora de Precificação de Serviços"
          >
            <span>🧮</span>
            <span>Precificação</span>
          </a>

          {/* Botão Ver Comandas */}
          <a
            href="/beauty/comandas"
            className="border border-purple-300 bg-purple-50 hover:bg-purple-100 text-purple-900 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
            title="Ir para a Central de Comandas Balcão"
          >
            <span>🧾</span>
            <span>Comandas</span>
          </a>

          {/* Botão Acerto de Comissões */}
          <a
            href="/beauty/comissoes"
            className="border border-purple-300 bg-purple-50 hover:bg-purple-100 text-purple-900 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
            title="Acerto de comissões dos profissionais parceiros"
          >
            <span>💈</span>
            <span>Comissões</span>
          </a>

          {/* Botão Liberar & Compartilhar Agenda */}
          <button
            type="button"
            onClick={() => setIsSettingsModalOpen(true)}
            className="border border-indigo-300 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
            title="Liberar horários e gerar links/mensagens para WhatsApp e Instagram"
          >
            <span>📢</span>
            <span>Liberar & Compartilhar</span>
          </button>

          {/* Botão Ver Página Pública / Link de Agendamento */}
          <a
            href={`/agendar/${selectedCompany.id}`}
            target="_blank"
            rel="noopener noreferrer"
            className="border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
            title="Abrir página pública de auto-agendamento do cliente"
          >
            <span>📱</span>
            <span>Link de Agendamento</span>
            <span className="text-[10px] bg-emerald-200/70 text-emerald-900 px-1.5 py-0.5 rounded font-mono">↗</span>
          </a>

          {/* Botão Bloquear Horário */}
          <button
            type="button"
            onClick={() => {
              setBlockStartTime(undefined);
              setBlockEndTime(undefined);
              setIsBlockModalOpen(true);
            }}
            className="border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <span>🚫</span>
            <span>Bloquear Horário</span>
          </button>

          {/* Botão Serviços */}
          <button
            type="button"
            onClick={() => setCatalogOpen("services")}
            className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer bg-white"
          >
            <span>✨</span>
            <span>Procedimentos ({services.length})</span>
          </button>

          {/* Botão Profissionais */}
          <button
            type="button"
            onClick={() => setCatalogOpen("professionals")}
            className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer"
          >
            <span>👥</span>
            <span>Profissionais ({professionals.length})</span>
          </button>
        </div>
      </div>

      {/* Alerta de Feedback */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between animate-in fade-in duration-150 ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            <span>{feedback.type === "success" ? "✓" : "⚠️"}</span>
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold opacity-60 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {/* Seletor de Profissionais (Filtro da Grade) */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3 sm:p-4 shadow-2xs flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="text-xs font-bold text-gray-700 uppercase tracking-wider">
            Filtrar Cadeiras:
          </span>
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setSelectedProfessionalFilter("all")}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                selectedProfessionalFilter === "all"
                  ? "bg-gray-900 text-white shadow-2xs"
                  : "bg-gray-100 text-gray-600 hover:bg-gray-200"
              }`}
            >
              👥 Todos ({professionals.length})
            </button>

            {professionals.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setSelectedProfessionalFilter(p.id)}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                  selectedProfessionalFilter === p.id
                    ? "text-white shadow-2xs"
                    : "bg-gray-50 text-gray-700 hover:bg-gray-100 border border-gray-200"
                }`}
                style={{
                  backgroundColor:
                    selectedProfessionalFilter === p.id ? p.color : undefined,
                }}
              >
                <span
                  className="w-2 h-2 rounded-full"
                  style={{
                    backgroundColor:
                      selectedProfessionalFilter === p.id ? "#ffffff" : p.color,
                  }}
                />
                <span>{p.name}</span>
              </button>
            ))}
          </div>
        </div>

        {professionals.length === 0 && !loading && (
          <div className="text-xs text-amber-700 font-semibold flex items-center gap-1.5">
            <span>⚠️</span>
            <span>Cadastre seu primeiro profissional para habilitar a agenda!</span>
          </div>
        )}
      </div>

      {/* Painel do FullCalendar */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs p-3 sm:p-5 overflow-hidden">
        <style jsx global>{`
          .fc {
            font-family: inherit;
            --fc-border-color: #f1f5f9;
            --fc-page-bg-color: #ffffff;
            --fc-today-bg-color: #f8fafc;
            --fc-now-indicator-color: #ef4444;
          }
          .fc-header-toolbar {
            margin-bottom: 1.25rem !important;
            flex-wrap: wrap;
            gap: 0.5rem;
          }
          .fc-toolbar-title {
            font-size: 1rem !important;
            font-weight: 700 !important;
            color: #0f172a;
          }
          .fc-button-primary {
            background-color: #f8fafc !important;
            border-color: #e2e8f0 !important;
            color: #334155 !important;
            font-size: 0.75rem !important;
            font-weight: 600 !important;
            border-radius: 0.75rem !important;
            padding: 0.4rem 0.75rem !important;
            box-shadow: 0 1px 2px 0 rgba(0, 0, 0, 0.05);
            text-transform: capitalize;
          }
          .fc-button-primary:hover {
            background-color: #f1f5f9 !important;
            color: #0f172a !important;
          }
          .fc-button-active {
            background-color: #4f46e5 !important;
            border-color: #4f46e5 !important;
            color: #ffffff !important;
          }
          .fc-timegrid-slot {
            height: 2.25rem !important;
          }
          .fc-event {
            border-radius: 0.5rem !important;
            padding: 2px 4px !important;
            font-size: 0.7rem !important;
            font-weight: 600 !important;
            cursor: pointer;
            box-shadow: 0 1px 2px rgba(0, 0, 0, 0.05);
          }
        `}</style>

        <FullCalendar
          plugins={[timeGridPlugin, dayGridPlugin, interactionPlugin]}
          initialView="timeGridWeek"
          headerToolbar={{
            left: "prev,next today",
            center: "title",
            right: "timeGridDay,timeGridWeek,dayGridMonth",
          }}
          locale="pt-br"
          buttonText={{
            today: "Hoje",
            month: "Mês",
            week: "Semana",
            day: "Dia",
          }}
          slotMinTime="07:00:00"
          slotMaxTime="22:00:00"
          allDaySlot={false}
          nowIndicator={true}
          selectable={true}
          selectMirror={true}
          events={calendarEvents}
          eventClick={(info) => {
            const props = info.event.extendedProps;
            if (props.type === "appointment") {
              setSelectedAppointment(props.data);
              setIsDetailsModalOpen(true);
            } else if (props.type === "block") {
              alert(`Bloqueio de grade: "${info.event.title}"`);
            }
          }}
          select={(info) => {
            setBlockStartTime(info.startStr);
            setBlockEndTime(info.endStr);
            setIsBlockModalOpen(true);
          }}
          height="auto"
        />
      </div>

      {/* Listas de Procedimentos / Profissionais (Novo + Editar) */}
      <CatalogListModal
        kind={catalogOpen}
        onClose={() => setCatalogOpen(null)}
        services={services}
        professionals={professionals}
        onNew={(kind) => {
          setCatalogOpen(null);
          if (kind === "services") {
            setEditingService(null);
            setIsServiceModalOpen(true);
          } else {
            setEditingProf(null);
            setIsProfModalOpen(true);
          }
        }}
        onEditService={(s) => {
          setCatalogOpen(null);
          setEditingService(s);
          setIsServiceModalOpen(true);
        }}
        onEditProfessional={(p) => {
          setCatalogOpen(null);
          setEditingProf(p);
          setIsProfModalOpen(true);
        }}
      />

      {/* Modal de Cadastro de Profissional */}
      <ProfessionalModal
        key={`prof-${editingProf?.id ?? "new"}-${isProfModalOpen}`}
        isOpen={isProfModalOpen}
        onClose={() => {
          setIsProfModalOpen(false);
          setEditingProf(null);
        }}
        onSave={handleSaveProfessional}
        professionalToEdit={editingProf}
        companyId={selectedCompany.id}
      />

      {/* Modal de Cadastro de Serviços */}
      <ServiceModal
        key={`svc-${editingService?.id ?? "new"}-${isServiceModalOpen}`}
        isOpen={isServiceModalOpen}
        onClose={() => {
          setIsServiceModalOpen(false);
          setEditingService(null);
        }}
        onSave={handleSaveService}
        serviceToEdit={editingService}
        companyId={selectedCompany.id}
      />

      {/* Modal de Bloqueio de Horário */}
      <ScheduleBlockModal
        isOpen={isBlockModalOpen}
        onClose={() => {
          setIsBlockModalOpen(false);
          setBlockStartTime(undefined);
          setBlockEndTime(undefined);
        }}
        onSave={handleSaveBlock}
        professionals={professionals}
        preselectedProfessionalId={
          selectedProfessionalFilter !== "all"
            ? selectedProfessionalFilter
            : undefined
        }
        initialStartTime={blockStartTime}
        initialEndTime={blockEndTime}
        companyId={selectedCompany.id}
      />

      {/* Modal de Detalhes do Agendamento */}
      <AppointmentDetailsModal
        isOpen={isDetailsModalOpen}
        onClose={() => {
          setIsDetailsModalOpen(false);
          setSelectedAppointment(null);
        }}
        appointment={selectedAppointment}
        onUpdateStatus={handleUpdateAppointmentStatus}
        onOpenOrder={handleOpenOrderFromAppointment}
      />

      {/* Modal de Liberação & Compartilhamento da Agenda */}
      <ScheduleSettingsModal
        isOpen={isSettingsModalOpen}
        onClose={() => setIsSettingsModalOpen(false)}
        companyId={selectedCompany.id}
        companyName={selectedCompany.name}
        professionals={professionals}
        onSettingsSaved={() => {
          setFeedback({
            type: "success",
            message: "Configurações de abertura da agenda atualizadas com sucesso!",
          });
        }}
      />
    </div>
  );
}

