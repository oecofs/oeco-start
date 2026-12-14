"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useCompany } from "@/contexts/CompanyContext";
import { createClient } from "@/lib/supabase/client";
import {
  PERIOD_PRESET_LABELS,
  PeriodPreset,
  formatBRL,
  formatDateBR,
  periodFromPreset,
  translateRpcError,
} from "@/lib/beauty/commission";
import { saoPauloParts } from "@/lib/beauty/proAgendaTime";
import ProAddServiceModal from "@/components/beauty/pro/ProAddServiceModal";
import type { ProService } from "@/components/beauty/pro/ProAppointmentModal";

interface OpenOrder {
  order_id: string;
  order_number: number;
  customer_name: string;
  opened_at: string;
  is_mine: boolean;
}

interface OrderItemRow {
  order_id: string;
  order_number: number;
  status: string;
  customer_name: string;
  opened_at: string;
  closed_at: string | null;
  item_id: string;
  service_name: string;
  unit_price: number;
  quantity: number;
  subtotal: number;
  commission_pct: number;
  professional_amount: number;
  settlement_status: string;
}

interface OrderGroup {
  order_id: string;
  order_number: number;
  status: string;
  customer_name: string;
  opened_at: string;
  items: OrderItemRow[];
}

type Tab = "today" | "mine";
type PresetKey = Exclude<PeriodPreset, "custom">;

const PRESETS: PresetKey[] = ["current_half", "previous_half", "current_month", "previous_month"];

const ORDER_STATUS_LABEL: Record<string, string> = {
  open: "Aberta",
  closed: "Fechada",
  canceled: "Cancelada",
};

const ORDER_STATUS_BADGE: Record<string, string> = {
  open: "bg-amber-50 text-amber-700 border-amber-200",
  closed: "bg-green-50 text-green-700 border-green-200",
  canceled: "bg-gray-100 text-gray-500 border-gray-200",
};

const BTN =
  "min-h-[44px] px-3 py-2 text-sm font-semibold rounded-lg border transition-colors cursor-pointer disabled:opacity-50";

function groupByOrder(rows: OrderItemRow[]): OrderGroup[] {
  const groups = new Map<string, OrderGroup>();
  for (const r of rows) {
    let g = groups.get(r.order_id);
    if (!g) {
      g = {
        order_id: r.order_id,
        order_number: r.order_number,
        status: r.status,
        customer_name: r.customer_name,
        opened_at: r.opened_at,
        items: [],
      };
      groups.set(r.order_id, g);
    }
    g.items.push(r);
  }
  return Array.from(groups.values());
}

export default function ProComandasPage() {
  const { selectedCompany } = useCompany();
  const supabase = useMemo(() => createClient(), []);
  const companyId = selectedCompany?.id;

  const [tab, setTab] = useState<Tab>("today");
  const [preset, setPreset] = useState<PresetKey>("current_half");

  const [openOrders, setOpenOrders] = useState<OpenOrder[]>([]);
  const [loadingToday, setLoadingToday] = useState(true);
  const [groups, setGroups] = useState<OrderGroup[]>([]);
  const [loadingMine, setLoadingMine] = useState(true);
  const [services, setServices] = useState<ProService[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const [modal, setModal] = useState<{ open: boolean; order: { id: string; label: string } | null }>({
    open: false,
    order: null,
  });

  const todaySeq = useRef(0);
  const mineSeq = useRef(0);

  // Não mexe no erro quando dá certo: assim o erro de uma ação continua na tela
  // depois de recarregar as listas.
  const loadToday = useCallback(async () => {
    if (!companyId) return;
    const seq = ++todaySeq.current;
    const { data, error: rpcError } = await supabase.rpc("pro_open_orders_today", { p_company_id: companyId });
    if (seq !== todaySeq.current) return;
    if (rpcError) {
      setError(translateRpcError(rpcError.message));
      setOpenOrders([]);
    } else {
      setOpenOrders((data || []) as OpenOrder[]);
    }
    setLoadingToday(false);
  }, [companyId, supabase]);

  const loadMine = useCallback(async () => {
    if (!companyId) return;
    const seq = ++mineSeq.current;
    const { start, end } = periodFromPreset(preset);
    const { data, error: rpcError } = await supabase.rpc("pro_my_orders", {
      p_company_id: companyId,
      p_from: start,
      p_to: end,
    });
    if (seq !== mineSeq.current) return; // resposta de um período que já não é o da tela
    if (rpcError) {
      setError(translateRpcError(rpcError.message));
      setGroups([]);
    } else {
      setGroups(groupByOrder((data || []) as OrderItemRow[]));
    }
    setLoadingMine(false);
  }, [companyId, preset, supabase]);

  useEffect(() => {
    setLoadingToday(true);
    setError(null);
    loadToday();
  }, [loadToday]);

  useEffect(() => {
    setLoadingMine(true);
    setError(null);
    loadMine();
  }, [loadMine]);

  useEffect(() => {
    if (!companyId) return;
    supabase.rpc("pro_my_services", { p_company_id: companyId }).then(({ data, error: rpcError }) => {
      if (rpcError) setError(translateRpcError(rpcError.message));
      else setServices((data || []) as ProService[]);
    });
  }, [companyId, supabase]);

  function changeTab(next: Tab) {
    setTab(next);
    setError(null);
  }

  async function reloadAll(warning?: string) {
    setError(null);
    await Promise.all([loadToday(), loadMine()]);
    // O aviso entra depois do recarregamento para não ser apagado por ele
    if (warning) setError(warning);
  }

  async function removeItem(item: OrderItemRow) {
    if (!companyId) return;
    if (!window.confirm(`Remover "${item.service_name}" desta comanda?`)) return;
    setBusyItemId(item.item_id);
    setError(null);
    const { error: rpcError } = await supabase.rpc("pro_remove_item", {
      p_company_id: companyId,
      p_item_id: item.item_id,
    });
    if (rpcError) setError(translateRpcError(rpcError.message));
    await Promise.all([loadToday(), loadMine()]);
    setBusyItemId(null);
  }

  if (!companyId) {
    return <div className="p-6 text-sm text-gray-500">Carregando...</div>;
  }

  return (
    <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-4">
      <h1 className="text-xl font-bold text-gray-900">Minhas comandas</h1>

      <button
        type="button"
        onClick={() => setModal({ open: true, order: null })}
        className="w-full min-h-[44px] px-3 py-2 text-sm font-bold text-white bg-primary rounded-lg shadow-sm hover:opacity-90 cursor-pointer"
      >
        + Nova comanda
      </button>

      <div className="grid grid-cols-2 gap-1 p-1 bg-gray-100 rounded-xl" role="tablist">
        {(
          [
            { key: "today", label: "Abertas hoje" },
            { key: "mine", label: "Meus atendimentos" },
          ] as { key: Tab; label: string }[]
        ).map((t) => (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={tab === t.key}
            onClick={() => changeTab(t.key)}
            className={`min-h-[44px] px-2 text-sm font-semibold rounded-lg cursor-pointer ${
              tab === t.key ? "bg-white text-gray-900 shadow-sm" : "text-gray-600"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
      )}

      {tab === "today" &&
        (loadingToday ? (
          <p className="text-sm text-gray-500">Carregando comandas...</p>
        ) : openOrders.length === 0 ? (
          <div className="p-6 text-center text-sm text-gray-500 bg-white border border-gray-200 rounded-xl">
            Nenhuma comanda aberta hoje.
          </div>
        ) : (
          <ul className="space-y-3">
            {openOrders.map((o) => (
              <li key={o.order_id} className="p-4 bg-white border border-gray-200 rounded-xl shadow-sm space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-base font-bold text-gray-900">Comanda nº {o.order_number}</p>
                    <p className="text-sm text-gray-700 truncate">{o.customer_name}</p>
                    <p className="text-xs text-gray-500">
                      Aberta às {saoPauloParts(o.opened_at).time}
                      {o.is_mine ? " · aberta por você" : ""}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    setModal({
                      open: true,
                      order: { id: o.order_id, label: `Comanda nº ${o.order_number} — ${o.customer_name}` },
                    })
                  }
                  className={`${BTN} w-full text-white bg-primary border-transparent hover:opacity-90`}
                >
                  Lançar meu serviço
                </button>
              </li>
            ))}
          </ul>
        ))}

      {tab === "mine" && (
        <>
          <select
            value={preset}
            onChange={(e) => setPreset(e.target.value as PresetKey)}
            className="w-full min-h-[44px] text-base sm:text-sm px-3 border border-gray-300 rounded-lg bg-white outline-none focus:ring-2 focus:ring-primary"
            aria-label="Período"
          >
            {PRESETS.map((p) => (
              <option key={p} value={p}>
                {PERIOD_PRESET_LABELS[p]}
              </option>
            ))}
          </select>

          {loadingMine ? (
            <p className="text-sm text-gray-500">Carregando atendimentos...</p>
          ) : groups.length === 0 ? (
            <div className="p-6 text-center text-sm text-gray-500 bg-white border border-gray-200 rounded-xl">
              Nenhum atendimento seu neste período.
            </div>
          ) : (
            <ul className="space-y-3">
              {groups.map((g) => {
                const mySubtotal = g.items.reduce((sum, i) => sum + Number(i.subtotal), 0);
                const myCommission = g.items.reduce((sum, i) => sum + Number(i.professional_amount), 0);
                return (
                  <li key={g.order_id} className="p-4 bg-white border border-gray-200 rounded-xl shadow-sm space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-base font-bold text-gray-900">Comanda nº {g.order_number}</p>
                        <p className="text-sm text-gray-700 truncate">{g.customer_name}</p>
                        <p className="text-xs text-gray-500">{formatDateBR(saoPauloParts(g.opened_at).date)}</p>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-1 text-xs font-bold border rounded-full ${
                          ORDER_STATUS_BADGE[g.status] || "bg-gray-100 text-gray-600 border-gray-200"
                        }`}
                      >
                        {ORDER_STATUS_LABEL[g.status] || g.status}
                      </span>
                    </div>

                    <ul className="divide-y divide-gray-100 border border-gray-100 rounded-lg">
                      {g.items.map((i) => (
                        <li key={i.item_id} className="p-3 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-gray-800">{i.service_name}</p>
                            <p className="text-xs text-gray-500">
                              {formatBRL(Number(i.subtotal))} · comissão {Number(i.commission_pct)}% ={" "}
                              <span className="font-semibold text-gray-700">
                                {formatBRL(Number(i.professional_amount))}
                              </span>
                            </p>
                          </div>
                          {g.status === "open" && i.settlement_status === "pending" && (
                            <button
                              type="button"
                              disabled={busyItemId === i.item_id}
                              onClick={() => removeItem(i)}
                              className={`${BTN} shrink-0 text-red-700 bg-white border-red-200 hover:bg-red-50`}
                            >
                              Remover
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>

                    <div className="flex items-center justify-between text-sm">
                      <span className="text-gray-600">
                        Meu subtotal: <span className="font-semibold text-gray-800">{formatBRL(mySubtotal)}</span>
                      </span>
                      <span className="text-gray-600">
                        Minha comissão: <span className="font-bold text-gray-900">{formatBRL(myCommission)}</span>
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}

      <ProAddServiceModal
        isOpen={modal.open}
        onClose={() => setModal({ open: false, order: null })}
        onSaved={reloadAll}
        companyId={companyId}
        services={services}
        order={modal.order}
      />
    </div>
  );
}
