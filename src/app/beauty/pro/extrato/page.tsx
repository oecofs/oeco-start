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

interface Adjustment {
  description: string;
  amount: number;
}

interface Settlement {
  id: string;
  period_start: string;
  period_end: string;
  items_count: number;
  total_services_amount: number;
  total_gross: number;
  total_discount_share: number;
  total_card_fees: number;
  total_material_costs: number;
  total_adjustments: number;
  adjustments: Adjustment[] | null;
  total_net: number;
  status: string;
  paid: boolean;
}

interface StatementItem {
  item_id: string;
  professional_amount: number;
  settlement_status: string;
}

interface Statement {
  settlements: Settlement[];
  items: StatementItem[];
}

type PresetKey = Exclude<PeriodPreset, "custom">;
const PRESETS: PresetKey[] = ["current_half", "previous_half", "current_month", "previous_month"];

function DetailLine({ label, value, sign }: { label: string; value: number; sign?: "minus" | "plus" }) {
  if (!value) return null;
  const shown = sign === "minus" ? -Math.abs(value) : value;
  return (
    <div className="flex items-center justify-between gap-3 text-sm">
      <span className="text-gray-600">{label}</span>
      <span className={shown < 0 ? "text-red-700" : "text-gray-800"}>{formatBRL(shown)}</span>
    </div>
  );
}

export default function ProExtratoPage() {
  const { selectedCompany } = useCompany();
  const supabase = useMemo(() => createClient(), []);
  const companyId = selectedCompany?.id;

  const [preset, setPreset] = useState<PresetKey>("current_half");
  const [statement, setStatement] = useState<Statement | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadSeq = useRef(0);

  const load = useCallback(async () => {
    if (!companyId) return;
    const seq = ++loadSeq.current;
    const { start, end } = periodFromPreset(preset);
    const { data, error: rpcError } = await supabase.rpc("pro_my_statement", {
      p_company_id: companyId,
      p_from: start,
      p_to: end,
    });
    if (seq !== loadSeq.current) return; // resposta de um período que já não é o da tela
    if (rpcError) {
      setError(translateRpcError(rpcError.message));
      setStatement(null);
    } else {
      setStatement(data as Statement);
    }
    setLoading(false);
  }, [companyId, preset, supabase]);

  useEffect(() => {
    setLoading(true);
    setError(null);
    load();
  }, [load]);

  if (!companyId) {
    return <div className="p-6 text-sm text-gray-500">Carregando...</div>;
  }

  const items = statement?.items ?? [];
  const pending = items.filter((i) => i.settlement_status === "pending");
  const toSettle = pending.reduce((sum, i) => sum + Number(i.professional_amount), 0);
  const settlements = (statement?.settlements ?? []).filter((s) => s.status !== "canceled");

  return (
    <div className="max-w-2xl mx-auto p-4 sm:p-6 space-y-4">
      <h1 className="text-xl font-bold text-gray-900">Meu extrato</h1>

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

      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm text-red-700">{error}</div>
      )}

      {loading ? (
        <p className="text-sm text-gray-500">Carregando extrato...</p>
      ) : (
        statement && (
          <>
            <div className="p-4 bg-white border border-gray-200 rounded-xl shadow-sm">
              <p className="text-xs font-bold text-gray-500 uppercase tracking-wider">A acertar</p>
              <p className="text-2xl font-bold text-gray-900">{formatBRL(toSettle)}</p>
              <p className="text-xs text-gray-500 mt-1">
                {pending.length === 0
                  ? "Nenhum serviço de comanda fechada esperando acerto neste período."
                  : `${pending.length} ${pending.length === 1 ? "serviço" : "serviços"} de comandas já fechadas, ainda sem acerto. O valor final sai do acerto feito pelo salão, com os descontos.`}
              </p>
            </div>

            <h2 className="text-sm font-bold text-gray-700 uppercase tracking-wider pt-2">Acertos</h2>
            {settlements.length === 0 ? (
              <div className="p-6 text-center text-sm text-gray-500 bg-white border border-gray-200 rounded-xl">
                Nenhum acerto neste período.
              </div>
            ) : (
              <ul className="space-y-3">
                {settlements.map((s) => (
                  <li key={s.id} className="p-4 bg-white border border-gray-200 rounded-xl shadow-sm space-y-3">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-gray-900">
                          {formatDateBR(s.period_start)} a {formatDateBR(s.period_end)}
                        </p>
                        <p className="text-xs text-gray-500">
                          {s.items_count} {Number(s.items_count) === 1 ? "serviço" : "serviços"}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 px-2 py-1 text-xs font-bold border rounded-full ${
                          s.paid
                            ? "bg-green-50 text-green-700 border-green-200"
                            : "bg-amber-50 text-amber-700 border-amber-200"
                        }`}
                      >
                        {s.paid ? "Pago" : "A pagar"}
                      </span>
                    </div>

                    <div className="space-y-1.5 border-t border-gray-100 pt-3">
                      <DetailLine label="Comissão dos serviços" value={Number(s.total_gross)} />
                      <DetailLine label="Parte dos descontos dados" value={Number(s.total_discount_share)} sign="minus" />
                      <DetailLine label="Taxas de cartão" value={Number(s.total_card_fees)} sign="minus" />
                      <DetailLine label="Custo de material" value={Number(s.total_material_costs)} sign="minus" />
                      {(s.adjustments || [])
                        .filter((a) => Number(a.amount) !== 0)
                        .map((a, idx) => (
                          <DetailLine key={idx} label={a.description || "Ajuste"} value={Number(a.amount)} />
                        ))}
                      <div className="flex items-center justify-between gap-3 pt-2 border-t border-gray-100">
                        <span className="text-sm font-bold text-gray-800">Total a receber</span>
                        <span className="text-base font-bold text-gray-900">{formatBRL(Number(s.total_net))}</span>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        )
      )}
    </div>
  );
}
