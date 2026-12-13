"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useCompany } from "@/contexts/CompanyContext";
import { createClient } from "@/lib/supabase/client";
import { translateRpcError } from "@/lib/beauty/commission";
import { addDaysYmd, dayRangeIso, saoPauloParts, saoPauloToday } from "@/lib/beauty/proAgendaTime";
import ProAppointmentModal, { ProAppointment, ProService } from "@/components/beauty/pro/ProAppointmentModal";
import ProBlockModal, { ProBlock } from "@/components/beauty/pro/ProBlockModal";

type AgendaRow =
  | ({ kind: "appointment" } & ProAppointment)
  | ({ kind: "block" } & ProBlock);

const STATUS_LABEL: Record<string, string> = {
  confirmed: "Confirmado",
  in_progress: "Em atendimento",
  completed: "Concluído",
  canceled: "Cancelado",
  no_show: "Faltou",
};

const STATUS_BADGE: Record<string, string> = {
  confirmed: "bg-blue-50 text-blue-700 border-blue-200",
  in_progress: "bg-amber-50 text-amber-700 border-amber-200",
  completed: "bg-green-50 text-green-700 border-green-200",
  canceled: "bg-gray-100 text-gray-500 border-gray-200",
  no_show: "bg-red-50 text-red-700 border-red-200",
};

// Botões de mudança de situação (o da situação atual não aparece)
const STATUS_ACTIONS: { status: string; label: string }[] = [
  { status: "in_progress", label: "Iniciar" },
  { status: "completed", label: "Concluir" },
  { status: "no_show", label: "Faltou" },
  { status: "canceled", label: "Cancelar" },
];

const BTN =
  "min-h-[44px] px-3 py-2 text-sm font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-50";

function formatDayLabel(ymd: string, today: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString("pt-BR", {
    weekday: "long",
    timeZone: "UTC",
  });
  const label = `${weekday}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
  if (ymd === today) return `Hoje — ${label}`;
  if (ymd === addDaysYmd(today, 1)) return `Amanhã — ${label}`;
  if (ymd === addDaysYmd(today, -1)) return `Ontem — ${label}`;
  return label;
}

export default function ProAgendaPage() {
  const { selectedCompany } = useCompany();
  const supabase = useMemo(() => createClient(), []);
  const companyId = selectedCompany?.id;

  const today = saoPauloToday();
  const [day, setDay] = useState(today);
  const [rows, setRows] = useState<AgendaRow[]>([]);
  const [services, setServices] = useState<ProService[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [apptModal, setApptModal] = useState<{ open: boolean; appointment: ProAppointment | null }>({
    open: false,
    appointment: null,
  });
  const [blockModal, setBlockModal] = useState<{ open: boolean; block: ProBlock | null }>({
    open: false,
    block: null,
  });

  const loadSeq = useRef(0);

  // Não mexe no erro quando dá certo: assim o erro de uma ação (ex.: Reativar)
  // continua na tela depois de recarregar a lista.
  const loadAgenda = useCallback(async () => {
    if (!companyId) return;
    const seq = ++loadSeq.current;
    const { from, to } = dayRangeIso(day);
    const { data, error: rpcError } = await supabase.rpc("pro_my_agenda", {
      p_company_id: companyId,
      p_from: from,
      p_to: to,
    });
    if (seq !== loadSeq.current) return; // resposta de um dia que já não é o da tela
    if (rpcError) {
      setError(translateRpcError(rpcError.message));
      setRows([]);
    } else {
      setRows((data || []) as AgendaRow[]);
    }
    setLoading(false);
  }, [companyId, day, supabase]);

  useEffect(() => {
    setLoading(true);
    setError(null);
    loadAgenda();
  }, [loadAgenda]);

  useEffect(() => {
    if (!companyId) return;
    supabase.rpc("pro_my_services", { p_company_id: companyId }).then(({ data, error: rpcError }) => {
      if (rpcError) setError(translateRpcError(rpcError.message));
      else setServices((data || []) as ProService[]);
    });
  }, [companyId, supabase]);

  async function changeStatus(a: ProAppointment, status: string) {
    if (!companyId) return;
    setBusyId(a.id);
    setError(null);
    const { error: rpcError } = await supabase.rpc("pro_set_appointment_status", {
      p_company_id: companyId,
      p_appointment_id: a.id,
      p_status: status,
    });
    if (rpcError) setError(translateRpcError(rpcError.message));
    await loadAgenda();
    setBusyId(null);
  }

  async function openOrder(a: ProAppointment) {
    if (!companyId) return;
    setBusyId(a.id);
    setError(null);
    // Com agendamento, o banco usa o cliente e o serviço do próprio agendamento
    const { error: rpcError } = await supabase.rpc("pro_open_order", {
      p_company_id: companyId,
      p_customer_id: null,
      p_customer_name: null,
      p_customer_phone: null,
      p_appointment_id: a.id,
    });
    if (rpcError) setError(translateRpcError(rpcError.message));
    await loadAgenda();
    setBusyId(null);
  }

  if (!companyId) {
    return <div className="p-6 text-sm text-gray-500">Carregando...</div>;
  }

  return (
    <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-4">
      <h1 className="text-xl font-bold text-gray-900">Minha agenda</h1>

      {/* Navegação de dias */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => setDay(addDaysYmd(day, -1))}
          className="min-h-[44px] min-w-[44px] text-lg font-bold bg-white border border-gray-300 rounded-lg hover:bg-gray-50 cursor-pointer"
          aria-label="Dia anterior"
        >
          ‹
        </button>
        <input
          type="date"
          value={day}
          onChange={(e) => e.target.value && setDay(e.target.value)}
          className="flex-1 min-w-0 min-h-[44px] text-base sm:text-sm px-3 border border-gray-300 rounded-lg outline-none focus:ring-2 focus:ring-primary"
          aria-label="Escolher o dia"
        />
        <button
          type="button"
          onClick={() => setDay(addDaysYmd(day, 1))}
          className="min-h-[44px] min-w-[44px] text-lg font-bold bg-white border border-gray-300 rounded-lg hover:bg-gray-50 cursor-pointer"
          aria-label="Próximo dia"
        >
          ›
        </button>
        {day !== today && (
          <button
            type="button"
            onClick={() => setDay(today)}
            className="min-h-[44px] px-3 text-sm font-semibold text-primary bg-white border border-gray-300 rounded-lg hover:bg-gray-50 cursor-pointer"
          >
            Hoje
          </button>
        )}
      </div>
      <p className="text-sm font-semibold text-gray-700 capitalize">{formatDayLabel(day, today)}</p>

      {/* Ações */}
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setApptModal({ open: true, appointment: null })}
          className="min-h-[44px] px-3 py-2 text-sm font-bold text-white bg-primary rounded-lg shadow-sm hover:opacity-90 cursor-pointer"
        >
          + Novo agendamento
        </button>
        <button
          type="button"
          onClick={() => setBlockModal({ open: true, block: null })}
          className="min-h-[44px] px-3 py-2 text-sm font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 cursor-pointer"
        >
          🚫 Bloquear horário
        </button>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
      )}

      {/* Lista do dia */}
      {loading ? (
        <p className="text-sm text-gray-500">Carregando agenda...</p>
      ) : rows.length === 0 ? (
        <div className="p-6 text-center text-sm text-gray-500 bg-white border border-gray-200 rounded-xl">
          Nada marcado para este dia.
        </div>
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => {
            const start = saoPauloParts(row.start_time).time;
            const end = saoPauloParts(row.end_time).time;

            if (row.kind === "block") {
              return (
                <li key={`b-${row.id}`} className="p-4 bg-gray-50 border border-dashed border-gray-300 rounded-xl">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-gray-700">
                        {start} – {end}
                      </p>
                      <p className="text-sm text-gray-600">🚫 {row.title}</p>
                      {row.notes && <p className="text-xs text-gray-500 mt-1">{row.notes}</p>}
                    </div>
                    <button
                      type="button"
                      onClick={() => setBlockModal({ open: true, block: row })}
                      className={`${BTN} shrink-0 text-gray-700 bg-white border-gray-300 hover:bg-gray-50`}
                    >
                      Editar
                    </button>
                  </div>
                </li>
              );
            }

            const busy = busyId === row.id;
            const canOpenOrder = row.status !== "canceled" && row.status !== "no_show";
            return (
              <li
                key={`a-${row.id}`}
                className={`p-4 bg-white border border-gray-200 rounded-xl shadow-sm space-y-3 ${
                  row.status === "canceled" ? "opacity-70" : ""
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-base font-bold text-gray-900">
                      {start} – {end}
                    </p>
                    <p className="text-sm font-semibold text-gray-800 truncate">{row.customer_name}</p>
                    <p className="text-sm text-gray-600 truncate">{row.title}</p>
                    {row.customer_phone && (
                      <a href={`tel:${row.customer_phone}`} className="text-sm text-primary hover:underline">
                        {row.customer_phone}
                      </a>
                    )}
                    {row.notes && <p className="text-xs text-gray-500 mt-1">{row.notes}</p>}
                  </div>
                  <span
                    className={`shrink-0 px-2 py-1 text-xs font-bold border rounded-full ${
                      STATUS_BADGE[row.status] || "bg-gray-100 text-gray-600 border-gray-200"
                    }`}
                  >
                    {STATUS_LABEL[row.status] || row.status}
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  {row.status === "canceled" ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => changeStatus(row, "confirmed")}
                      className={`${BTN} text-blue-700 bg-white border-blue-200 hover:bg-blue-50`}
                    >
                      Reativar
                    </button>
                  ) : (
                    STATUS_ACTIONS.filter((a) => a.status !== row.status).map((a) => (
                      <button
                        key={a.status}
                        type="button"
                        disabled={busy}
                        onClick={() => changeStatus(row, a.status)}
                        className={`${BTN} ${
                          a.status === "canceled" || a.status === "no_show"
                            ? "text-red-700 bg-white border-red-200 hover:bg-red-50"
                            : "text-gray-700 bg-white border-gray-300 hover:bg-gray-50"
                        }`}
                      >
                        {a.label}
                      </button>
                    ))
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setApptModal({ open: true, appointment: row })}
                    className={`${BTN} text-gray-700 bg-white border-gray-300 hover:bg-gray-50`}
                  >
                    Editar
                  </button>
                  {row.order_id ? (
                    <Link
                      href="/beauty/pro/comandas"
                      className={`${BTN} inline-flex items-center text-white bg-primary border-transparent hover:opacity-90`}
                    >
                      Ver comanda
                    </Link>
                  ) : (
                    canOpenOrder && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openOrder(row)}
                        className={`${BTN} text-white bg-primary border-transparent hover:opacity-90`}
                      >
                        Abrir comanda
                      </button>
                    )
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <ProAppointmentModal
        isOpen={apptModal.open}
        onClose={() => setApptModal({ open: false, appointment: null })}
        onSaved={loadAgenda}
        companyId={companyId}
        services={services}
        appointment={apptModal.appointment}
        defaultDate={day}
      />
      <ProBlockModal
        isOpen={blockModal.open}
        onClose={() => setBlockModal({ open: false, block: null })}
        onSaved={loadAgenda}
        companyId={companyId}
        block={blockModal.block}
        defaultDate={day}
      />
    </div>
  );
}
