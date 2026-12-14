"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useCompany } from "@/contexts/CompanyContext";
import { createClient } from "@/lib/supabase/client";
import {
  BeautyCommissionSettlement,
  BeautyOrder,
  BeautyOrderItem,
  BeautyProfessional,
} from "@/types/beauty";
import {
  CommissionLine,
  CommissionSettingsValues,
  DEFAULT_COMMISSION_SETTINGS,
  PERIOD_PRESET_LABELS,
  PeriodPreset,
  computeCommissionLine,
  formatBRL,
  formatDateBR,
  paymentLabel,
  periodFromPreset,
  periodToUtcRange,
  sumCommissionLines,
  todayLocal,
  translateRpcError,
} from "@/lib/beauty/commission";
import CommissionSettingsModal from "@/components/beauty/CommissionSettingsModal";
import SettlementDetailsModal, {
  settlementPaymentBadge,
} from "@/components/beauty/SettlementDetailsModal";

type PendingItem = BeautyOrderItem & { order: BeautyOrder };

interface PendingRow {
  item: PendingItem;
  line: CommissionLine;
}

interface AdjustmentRow {
  key: string;
  kind: "discount" | "credit";
  description: string;
  amount: string;
}

const SETTLEMENT_SELECT =
  "*, professional:beauty_professionals(id, name, pix_key, cpf_cnpj, color), payable:payables(id, status, amount, due_date, paid_at)";

const SETUP_ERROR =
  "As tabelas de comissão ainda não existem no banco. Rode a migration 044 no Supabase (SQL Editor) e recarregue a página.";

function newKey() {
  return Math.random().toString(36).slice(2, 10);
}

export default function ComissoesPage() {
  const { selectedCompany, isModuleAccessible } = useCompany();
  const supabase = useMemo(() => createClient(), []);
  const companyId = selectedCompany?.id;

  const initialPeriod = useMemo(() => periodFromPreset("previous_half"), []);

  const [activeTab, setActiveTab] = useState<"pending" | "history">("pending");
  const [preset, setPreset] = useState<PeriodPreset>("previous_half");
  const [periodStart, setPeriodStart] = useState(initialPeriod.start);
  const [periodEnd, setPeriodEnd] = useState(initialPeriod.end);
  const [selectedProfId, setSelectedProfId] = useState<string>("");

  const [professionals, setProfessionals] = useState<BeautyProfessional[]>([]);
  const [settings, setSettings] = useState<CommissionSettingsValues>(DEFAULT_COMMISSION_SETTINGS);
  const [settingsSaved, setSettingsSaved] = useState(true);
  const [pendingItems, setPendingItems] = useState<PendingItem[]>([]);
  const [olderPendingCount, setOlderPendingCount] = useState(0);
  const [settlements, setSettlements] = useState<BeautyCommissionSettlement[]>([]);

  const [loading, setLoading] = useState(true);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [setupError, setSetupError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const [adjustments, setAdjustments] = useState<AdjustmentRow[]>([]);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [dueDate, setDueDate] = useState(todayLocal());
  const [notes, setNotes] = useState("");
  const [closing, setClosing] = useState(false);

  const [settingsOpen, setSettingsOpen] = useState(false);
  const [detailSettlement, setDetailSettlement] = useState<BeautyCommissionSettlement | null>(null);

  // ---------------------------------------------------------------
  // Carregamento
  // ---------------------------------------------------------------

  const loadBase = useCallback(async () => {
    if (!companyId) return;

    const { data: profs, error: profErr } = await supabase
      .from("beauty_professionals")
      .select("*")
      .eq("company_id", companyId)
      .order("name");
    if (profErr) {
      setFeedback({ type: "error", message: "Erro ao carregar profissionais: " + profErr.message });
    }
    setProfessionals(profs || []);

    const { data: cfg, error: cfgErr } = await supabase
      .from("beauty_commission_settings")
      .select("*")
      .eq("company_id", companyId)
      .maybeSingle();

    if (cfgErr) {
      setSetupError(SETUP_ERROR);
      return;
    }
    setSetupError(null);

    if (cfg) {
      setSettings({
        debit_fee_pct: Number(cfg.debit_fee_pct) || 0,
        credit_fee_pct: Number(cfg.credit_fee_pct) || 0,
        credit_installment_fee_pct: Number(cfg.credit_installment_fee_pct) || 0,
        pix_fee_pct: Number(cfg.pix_fee_pct) || 0,
        discount_policy: cfg.discount_policy,
        card_fee_policy: cfg.card_fee_policy,
        material_cost_policy: cfg.material_cost_policy,
      });
      setSettingsSaved(true);
    } else {
      setSettings(DEFAULT_COMMISSION_SETTINGS);
      setSettingsSaved(false);
    }
  }, [companyId, supabase]);

  const loadPending = useCallback(async () => {
    if (!companyId) return;
    if (!periodStart || !periodEnd || periodEnd < periodStart) {
      setPendingItems([]);
      setOlderPendingCount(0);
      setLoading(false);
      return;
    }

    setLoading(true);
    const { startIso, endExclusiveIso } = periodToUtcRange(periodStart, periodEnd);

    // Só serviços de comandas FECHADAS, filtrados pela data de fechamento da comanda
    const { data, error } = await supabase
      .from("beauty_order_items")
      .select(
        "id, company_id, order_id, item_type, item_name, quantity, unit_price, discount, subtotal, commission_pct, salon_amount, professional_amount, material_cost, professional_id, settlement_status, created_at, " +
          "order:beauty_orders!inner(id, order_number, customer_name, status, closed_at, payment_method, installments, total_services, total_products, total_discount)"
      )
      .eq("company_id", companyId)
      .eq("item_type", "service")
      .eq("settlement_status", "pending")
      .not("professional_id", "is", null)
      .eq("order.status", "closed")
      .gte("order.closed_at", startIso)
      .lt("order.closed_at", endExclusiveIso);

    if (error) {
      if (error.message.includes("material_cost") || error.message.includes("installments")) {
        setSetupError(SETUP_ERROR);
      } else {
        setFeedback({ type: "error", message: "Erro ao carregar serviços pendentes: " + error.message });
      }
      setPendingItems([]);
      setLoading(false);
      return;
    }

    const rows = ((data as unknown as PendingItem[]) || []).sort((a, b) =>
      (a.order.closed_at || "").localeCompare(b.order.closed_at || "")
    );
    setPendingItems(rows);

    // Serviços pendentes de antes do período (para não serem esquecidos)
    const { count } = await supabase
      .from("beauty_order_items")
      .select("id, order:beauty_orders!inner(id)", { count: "exact", head: true })
      .eq("company_id", companyId)
      .eq("item_type", "service")
      .eq("settlement_status", "pending")
      .not("professional_id", "is", null)
      .eq("order.status", "closed")
      .lt("order.closed_at", startIso);
    setOlderPendingCount(count || 0);

    setLoading(false);
  }, [companyId, periodStart, periodEnd, supabase]);

  const loadHistory = useCallback(async () => {
    if (!companyId) return;
    setHistoryLoading(true);
    const { data, error } = await supabase
      .from("beauty_commission_settlements")
      .select(SETTLEMENT_SELECT)
      .eq("company_id", companyId)
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) {
      setFeedback({ type: "error", message: translateRpcError(error.message) });
    } else {
      setSettlements((data as BeautyCommissionSettlement[]) || []);
    }
    setHistoryLoading(false);
  }, [companyId, supabase]);

  useEffect(() => {
    loadBase();
  }, [loadBase]);

  useEffect(() => {
    loadPending();
  }, [loadPending]);

  useEffect(() => {
    if (activeTab === "history") loadHistory();
  }, [activeTab, loadHistory]);

  // Ajustes e confirmação valem para um profissional + período específicos
  useEffect(() => {
    setAdjustments([]);
    setConfirmOpen(false);
    setNotes("");
  }, [selectedProfId, periodStart, periodEnd]);

  // ---------------------------------------------------------------
  // Cálculos — todos ANTES dos returns condicionais (Regra dos Hooks)
  // ---------------------------------------------------------------

  const profById = useMemo(
    () => new Map(professionals.map((p) => [p.id, p])),
    [professionals]
  );

  const rowsByProf = useMemo(() => {
    const map = new Map<string, PendingRow[]>();
    for (const item of pendingItems) {
      const prof = item.professional_id ? profById.get(item.professional_id) : undefined;
      if (!prof) continue;
      const line = computeCommissionLine(item, item.order, prof, settings);
      const list = map.get(prof.id) || [];
      list.push({ item, line });
      map.set(prof.id, list);
    }
    return map;
  }, [pendingItems, profById, settings]);

  const overview = useMemo(() => {
    return Array.from(rowsByProf.entries())
      .map(([profId, rows]) => ({
        prof: profById.get(profId)!,
        totals: sumCommissionLines(rows.map((r) => r.line)),
      }))
      .sort((a, b) => a.prof.name.localeCompare(b.prof.name, "pt-BR"));
  }, [rowsByProf, profById]);

  const overviewTotals = useMemo(
    () => sumCommissionLines(Array.from(rowsByProf.values()).flat().map((r) => r.line)),
    [rowsByProf]
  );

  const selectableProfessionals = useMemo(
    () => professionals.filter((p) => p.is_active || rowsByProf.has(p.id)),
    [professionals, rowsByProf]
  );

  const selectedProf = selectedProfId ? profById.get(selectedProfId) : undefined;
  const selectedRows = useMemo(
    () => (selectedProfId ? rowsByProf.get(selectedProfId) || [] : []),
    [rowsByProf, selectedProfId]
  );

  const parsedAdjustments = useMemo(
    () =>
      adjustments.map((a) => {
        const v = parseFloat(a.amount.replace(",", "."));
        const abs = isNaN(v) ? 0 : Math.abs(v);
        return {
          description: a.description.trim(),
          amount: a.kind === "discount" ? -abs : abs,
        };
      }),
    [adjustments]
  );

  const selectedTotals = useMemo(
    () =>
      sumCommissionLines(
        selectedRows.map((r) => r.line),
        parsedAdjustments.filter((a) => a.amount !== 0)
      ),
    [selectedRows, parsedAdjustments]
  );

  const visibleSettlements = useMemo(
    () =>
      selectedProfId ? settlements.filter((s) => s.professional_id === selectedProfId) : settlements,
    [settlements, selectedProfId]
  );

  // ---------------------------------------------------------------
  // Ações
  // ---------------------------------------------------------------

  function applyPreset(p: PeriodPreset) {
    setPreset(p);
    if (p !== "custom") {
      const range = periodFromPreset(p);
      setPeriodStart(range.start);
      setPeriodEnd(range.end);
    }
  }

  async function handleSaveSettings(values: CommissionSettingsValues) {
    if (!companyId) return;
    const { error } = await supabase
      .from("beauty_commission_settings")
      .upsert(
        { company_id: companyId, ...values, updated_at: new Date().toISOString() },
        { onConflict: "company_id" }
      );
    if (error) throw new Error(translateRpcError(error.message));
    setSettings(values);
    setSettingsSaved(true);
    setFeedback({ type: "success", message: "Configurações de comissão salvas." });
  }

  async function handleCloseSettlement() {
    if (!companyId || !selectedProf) return;

    const incomplete = parsedAdjustments.find((a) => a.amount !== 0 && !a.description);
    if (incomplete) {
      setFeedback({ type: "error", message: "Todo ajuste manual com valor precisa de uma descrição." });
      return;
    }
    if (selectedRows.length === 0) {
      setFeedback({ type: "error", message: "Não há serviços pendentes para acertar neste período." });
      return;
    }
    if (selectedTotals.net < 0) {
      setFeedback({ type: "error", message: "O valor a repassar ficou negativo. Revise os ajustes." });
      return;
    }

    setClosing(true);
    setFeedback(null);

    const { data, error } = await supabase.rpc("close_commission_settlement", {
      p_company_id: companyId,
      p_professional_id: selectedProf.id,
      p_period_start: periodStart,
      p_period_end: periodEnd,
      p_items: selectedRows.map((r) => ({
        id: r.item.id,
        discount_share: r.line.discountShare,
        card_fee: r.line.cardFee,
        material_cost: r.line.materialCost,
      })),
      p_adjustments: parsedAdjustments.filter((a) => a.amount !== 0),
      p_policies: {
        ...settings,
        deduct_card_fee: selectedProf.deduct_card_fee,
        deduct_product_cost: selectedProf.deduct_product_cost,
      },
      p_due_date: dueDate,
      p_notes: notes.trim() || null,
    });

    setClosing(false);

    if (error) {
      setFeedback({ type: "error", message: translateRpcError(error.message) });
      return;
    }

    const result = data as { settlement_id: string; payable_id: string | null; total_net: number };
    setConfirmOpen(false);
    setAdjustments([]);
    setNotes("");
    setFeedback({
      type: "success",
      message: result.payable_id
        ? `Acerto de ${selectedProf.name} fechado: ${formatBRL(Number(result.total_net))} lançado em Contas a Pagar.`
        : `Acerto de ${selectedProf.name} fechado sem valor a repassar.`,
    });

    await loadPending();
    loadHistory();

    const { data: created } = await supabase
      .from("beauty_commission_settlements")
      .select(SETTLEMENT_SELECT)
      .eq("id", result.settlement_id)
      .single();
    if (created) setDetailSettlement(created as BeautyCommissionSettlement);
  }

  // ---------------------------------------------------------------
  // Guardas
  // ---------------------------------------------------------------

  const hasAccess = isModuleAccessible("beauty");

  if (!selectedCompany) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl text-xs font-semibold">
          Selecione uma empresa ativa para acessar o acerto de comissões.
        </div>
      </div>
    );
  }

  if (!hasAccess) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto shadow-2xs">
          <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center text-2xl mx-auto mb-3">
            🔒
          </div>
          <h2 className="text-base font-bold text-gray-900">Módulo Não Habilitado</h2>
          <p className="text-xs text-gray-500 mt-1">
            O módulo <strong>Salão de Beleza & Estética</strong> não está ativado para a empresa{" "}
            <strong>{selectedCompany.name}</strong>.
          </p>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <span>💈 Acerto de Comissões</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold">
              Lei 13.352
            </span>
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Repasse aos profissionais parceiros de <strong>{selectedCompany.name}</strong>, com taxas,
            descontos e insumos.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/beauty/comandas"
            className="border border-purple-300 bg-purple-50 hover:bg-purple-100 text-purple-900 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5"
          >
            <span>🧾</span>
            <span>Comandas</span>
          </Link>
          <Link
            href="/beauty/agenda"
            className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 bg-white"
          >
            <span>✂️</span>
            <span>Agenda</span>
          </Link>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            disabled={!!setupError}
            className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <span>⚙️</span>
            <span>Taxas & Regras</span>
          </button>
        </div>
      </div>

      {setupError && (
        <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-xs text-amber-900 font-semibold">
          ⚠️ {setupError}
        </div>
      )}

      {!setupError && !settingsSaved && (
        <div className="p-3.5 rounded-xl border border-amber-200 bg-amber-50 text-xs text-amber-900 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <span>
            <strong>Taxas da maquininha ainda não configuradas.</strong> Por enquanto nenhuma taxa de cartão é
            descontada e as regras de rateio estão no padrão (proporcional).
          </span>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="shrink-0 text-xs font-bold text-amber-900 border border-amber-300 bg-white hover:bg-amber-100 px-3 py-1.5 rounded-lg cursor-pointer"
          >
            Configurar agora
          </button>
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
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
            className="text-xs font-bold opacity-60 hover:opacity-100 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Abas */}
      <div className="flex items-center gap-2 border-b border-gray-200">
        {[
          { id: "pending" as const, label: "🟣 A Acertar" },
          { id: "history" as const, label: "📁 Histórico de Acertos" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setActiveTab(t.id)}
            className={`pb-3 px-3 text-xs font-bold transition-all cursor-pointer ${
              activeTab === t.id
                ? "text-primary border-b-2 border-primary"
                : "text-gray-400 hover:text-gray-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Filtros */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3 sm:p-4 shadow-2xs flex flex-col lg:flex-row lg:items-end gap-3">
        <div className="lg:w-64">
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Profissional</label>
          <select
            value={selectedProfId}
            onChange={(e) => setSelectedProfId(e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-xs font-semibold text-gray-900"
          >
            <option value="">👥 Todos (resumo)</option>
            {selectableProfessionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {!p.is_active ? " (inativo)" : ""}
              </option>
            ))}
          </select>
        </div>

        {activeTab === "pending" && (
          <div className="flex-1 flex flex-col sm:flex-row sm:items-end gap-3">
            <div>
              <label className="block text-[11px] font-semibold text-gray-600 mb-1">Período</label>
              <div className="flex flex-wrap gap-1.5">
                {(Object.keys(PERIOD_PRESET_LABELS) as PeriodPreset[]).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => applyPreset(p)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all cursor-pointer ${
                      preset === p
                        ? "bg-gray-900 text-white"
                        : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    {PERIOD_PRESET_LABELS[p]}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex items-end gap-2">
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">De</label>
                <input
                  type="date"
                  value={periodStart}
                  onChange={(e) => {
                    setPreset("custom");
                    setPeriodStart(e.target.value);
                  }}
                  className="px-2.5 py-1.5 border border-gray-300 rounded-xl text-xs"
                />
              </div>
              <div>
                <label className="block text-[11px] font-semibold text-gray-600 mb-1">Até</label>
                <input
                  type="date"
                  value={periodEnd}
                  onChange={(e) => {
                    setPreset("custom");
                    setPeriodEnd(e.target.value);
                  }}
                  className="px-2.5 py-1.5 border border-gray-300 rounded-xl text-xs"
                />
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ======================================================= */}
      {/* ABA 1: A ACERTAR                                         */}
      {/* ======================================================= */}
      {activeTab === "pending" && !setupError && (
        <div className="space-y-4">
          {periodEnd < periodStart && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 font-semibold">
              A data final do período é anterior à inicial.
            </div>
          )}

          {olderPendingCount > 0 && (
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-xs text-amber-900">
              ⏳ Há <strong>{olderPendingCount}</strong> serviço(s) pendente(s) de comandas fechadas{" "}
              <strong>antes de {formatDateBR(periodStart)}</strong>. Amplie o período para incluí-los.
            </div>
          )}

          {loading ? (
            <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center">
              <div className="w-8 h-8 border-3 border-primary/20 border-t-primary rounded-full animate-spin mx-auto mb-2" />
              <p className="text-xs text-gray-400 font-semibold">Calculando comissões...</p>
            </div>
          ) : !selectedProf ? (
            /* ---------- RESUMO POR PROFISSIONAL ---------- */
            overview.length === 0 ? (
              <div className="bg-white rounded-3xl border border-dashed border-gray-300 p-12 text-center max-w-lg mx-auto space-y-2">
                <div className="text-3xl">✅</div>
                <h3 className="text-sm font-bold text-gray-900">Nada a acertar neste período</h3>
                <p className="text-xs text-gray-500">
                  Não há serviços de comandas fechadas entre {formatDateBR(periodStart)} e{" "}
                  {formatDateBR(periodEnd)} aguardando acerto.
                </p>
              </div>
            ) : (
              <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-gray-200 text-gray-600 font-bold text-[11px] uppercase tracking-wider">
                        <th className="py-3 px-4">Profissional</th>
                        <th className="py-3 px-4 text-center">Serviços</th>
                        <th className="py-3 px-4 text-right">Faturado</th>
                        <th className="py-3 px-4 text-right">Comissão Bruta</th>
                        <th className="py-3 px-4 text-right">Descontos</th>
                        <th className="py-3 px-4 text-right">A Repassar</th>
                        <th className="py-3 px-4"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {overview.map(({ prof, totals }) => (
                        <tr
                          key={prof.id}
                          className="hover:bg-slate-50/50 cursor-pointer"
                          onClick={() => setSelectedProfId(prof.id)}
                        >
                          <td className="py-3 px-4">
                            <div className="flex items-center gap-2">
                              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: prof.color }} />
                              <strong className="font-semibold text-gray-900">{prof.name}</strong>
                            </div>
                          </td>
                          <td className="py-3 px-4 text-center">{totals.count}</td>
                          <td className="py-3 px-4 text-right">{formatBRL(totals.serviceAmount)}</td>
                          <td className="py-3 px-4 text-right">{formatBRL(totals.gross)}</td>
                          <td className="py-3 px-4 text-right text-rose-600">
                            {totals.deductions > 0 ? formatBRL(-totals.deductions) : "-"}
                          </td>
                          <td className="py-3 px-4 text-right font-extrabold text-emerald-700">
                            {formatBRL(totals.net)}
                          </td>
                          <td className="py-3 px-4 text-right text-primary font-bold">Acertar →</td>
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr className="bg-slate-50 border-t border-gray-200 font-bold text-gray-900">
                        <td className="py-3 px-4">Total</td>
                        <td className="py-3 px-4 text-center">{overviewTotals.count}</td>
                        <td className="py-3 px-4 text-right">{formatBRL(overviewTotals.serviceAmount)}</td>
                        <td className="py-3 px-4 text-right">{formatBRL(overviewTotals.gross)}</td>
                        <td className="py-3 px-4 text-right text-rose-600">
                          {overviewTotals.deductions > 0 ? formatBRL(-overviewTotals.deductions) : "-"}
                        </td>
                        <td className="py-3 px-4 text-right text-emerald-700">{formatBRL(overviewTotals.net)}</td>
                        <td />
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>
            )
          ) : (
            /* ---------- DETALHE DE UM PROFISSIONAL ---------- */
            <div className="space-y-4">
              <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <span
                    className="w-10 h-10 rounded-xl flex items-center justify-center text-white text-lg shadow-xs"
                    style={{ backgroundColor: selectedProf.color }}
                  >
                    ✂️
                  </span>
                  <div>
                    <strong className="block text-sm font-bold text-gray-900">{selectedProf.name}</strong>
                    <span className="text-[11px] text-gray-500">
                      Comissão padrão {Number(selectedProf.default_commission_pct)}% •{" "}
                      {selectedProf.pix_key ? (
                        <>
                          Pix: <span className="font-mono">{selectedProf.pix_key}</span>
                        </>
                      ) : (
                        <span className="text-amber-700 font-semibold">sem chave Pix cadastrada</span>
                      )}
                    </span>
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5 text-[10px] font-bold">
                  <span
                    className={`px-2 py-0.5 rounded-full border ${
                      selectedProf.deduct_card_fee
                        ? "bg-purple-50 text-purple-700 border-purple-200"
                        : "bg-gray-50 text-gray-500 border-gray-200"
                    }`}
                  >
                    {selectedProf.deduct_card_fee ? "Desconta taxa de cartão" : "Não desconta taxa"}
                  </span>
                  <span
                    className={`px-2 py-0.5 rounded-full border ${
                      selectedProf.deduct_product_cost
                        ? "bg-purple-50 text-purple-700 border-purple-200"
                        : "bg-gray-50 text-gray-500 border-gray-200"
                    }`}
                  >
                    {selectedProf.deduct_product_cost ? "Desconta insumos" : "Não desconta insumos"}
                  </span>
                </div>
              </div>

              {/* Tabela de serviços */}
              <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-gray-200 text-gray-600 font-bold text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3">Data</th>
                        <th className="py-2.5 px-3">Comanda</th>
                        <th className="py-2.5 px-3">Cliente / Serviço</th>
                        <th className="py-2.5 px-3">Pagto</th>
                        <th className="py-2.5 px-3 text-right">Valor</th>
                        <th className="py-2.5 px-3 text-right">Comissão</th>
                        <th className="py-2.5 px-3 text-right">Desc.</th>
                        <th className="py-2.5 px-3 text-right">Taxa</th>
                        <th className="py-2.5 px-3 text-right">Insumos</th>
                        <th className="py-2.5 px-3 text-right">Líquido</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {selectedRows.length === 0 ? (
                        <tr>
                          <td colSpan={10} className="py-8 text-center text-gray-400">
                            Nenhum serviço pendente de {selectedProf.name} neste período.
                          </td>
                        </tr>
                      ) : (
                        selectedRows.map(({ item, line }) => (
                          <tr key={item.id}>
                            <td className="py-2 px-3 text-gray-500">
                              {item.order.closed_at
                                ? new Date(item.order.closed_at).toLocaleDateString("pt-BR")
                                : "-"}
                            </td>
                            <td className="py-2 px-3 font-mono text-purple-700 font-bold">
                              #{String(item.order.order_number).padStart(4, "0")}
                            </td>
                            <td className="py-2 px-3">
                              <span className="block font-semibold text-gray-900">{item.order.customer_name}</span>
                              <span className="text-[11px] text-gray-500">{item.item_name}</span>
                            </td>
                            <td className="py-2 px-3 text-gray-600">
                              {paymentLabel(item.order.payment_method, item.order.installments)}
                            </td>
                            <td className="py-2 px-3 text-right">{formatBRL(line.serviceAmount)}</td>
                            <td className="py-2 px-3 text-right">
                              {formatBRL(line.gross)}
                              <span className="block text-[10px] text-gray-400">{Number(item.commission_pct)}%</span>
                            </td>
                            <td className="py-2 px-3 text-right text-rose-600">
                              {line.discountShare > 0 ? formatBRL(-line.discountShare) : "-"}
                            </td>
                            <td className="py-2 px-3 text-right text-rose-600">
                              {line.cardFee > 0 ? (
                                <>
                                  {formatBRL(-line.cardFee)}
                                  <span className="block text-[10px] text-gray-400">{line.feePct}%</span>
                                </>
                              ) : (
                                "-"
                              )}
                            </td>
                            <td className="py-2 px-3 text-right text-rose-600">
                              {line.materialCost > 0 ? (
                                formatBRL(-line.materialCost)
                              ) : line.materialCostTotal > 0 ? (
                                <span className="text-gray-400" title="Profissional não desconta insumos">
                                  ({formatBRL(line.materialCostTotal)})
                                </span>
                              ) : (
                                "-"
                              )}
                            </td>
                            <td className="py-2 px-3 text-right font-bold text-gray-900">{formatBRL(line.net)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Ajustes manuais */}
                <div className="bg-white rounded-2xl border border-gray-200 p-4 shadow-2xs space-y-3">
                  <div>
                    <span className="block text-xs font-extrabold uppercase tracking-wider text-gray-700">
                      Ajustes manuais
                    </span>
                    <span className="text-[11px] text-gray-500">
                      Vale/adiantamento, produto retirado, bônus... entram só neste acerto.
                    </span>
                  </div>

                  {adjustments.map((a) => (
                    <div key={a.key} className="flex items-center gap-1.5">
                      <select
                        value={a.kind}
                        onChange={(e) =>
                          setAdjustments((prev) =>
                            prev.map((x) =>
                              x.key === a.key ? { ...x, kind: e.target.value as AdjustmentRow["kind"] } : x
                            )
                          )
                        }
                        className="px-2 py-1.5 border border-gray-300 rounded-lg bg-white text-[11px] font-semibold"
                      >
                        <option value="discount">− Desconto</option>
                        <option value="credit">+ Acréscimo</option>
                      </select>
                      <input
                        type="text"
                        value={a.description}
                        onChange={(e) =>
                          setAdjustments((prev) =>
                            prev.map((x) => (x.key === a.key ? { ...x, description: e.target.value } : x))
                          )
                        }
                        placeholder="Descrição (ex.: Vale 10/11)"
                        className="flex-1 min-w-0 px-2 py-1.5 border border-gray-300 rounded-lg text-[11px]"
                      />
                      <input
                        type="text"
                        inputMode="decimal"
                        value={a.amount}
                        onChange={(e) =>
                          setAdjustments((prev) =>
                            prev.map((x) => (x.key === a.key ? { ...x, amount: e.target.value } : x))
                          )
                        }
                        placeholder="0,00"
                        className="w-24 px-2 py-1.5 border border-gray-300 rounded-lg text-[11px] text-right font-bold"
                      />
                      <button
                        type="button"
                        onClick={() => setAdjustments((prev) => prev.filter((x) => x.key !== a.key))}
                        className="text-gray-300 hover:text-rose-600 px-1 cursor-pointer"
                        title="Remover ajuste"
                      >
                        ✕
                      </button>
                    </div>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      setAdjustments((prev) => [
                        ...prev,
                        { key: newKey(), kind: "discount", description: "", amount: "" },
                      ])
                    }
                    className="text-[11px] font-bold text-primary hover:text-primary-dark cursor-pointer"
                  >
                    + Adicionar ajuste
                  </button>
                </div>

                {/* Totalizadores + Fechar */}
                <div className="bg-gradient-to-br from-white to-slate-50 rounded-2xl border border-gray-200 p-4 shadow-2xs space-y-1.5 text-xs">
                  {(
                    [
                      ["Faturado nos serviços", selectedTotals.serviceAmount, ""],
                      ["Comissão bruta", selectedTotals.gross, ""],
                      ["(−) Rateio de descontos", -selectedTotals.discountShare, "text-rose-600"],
                      ["(−) Taxas de cartão", -selectedTotals.cardFee, "text-rose-600"],
                      ["(−) Custo de insumos", -selectedTotals.materialCost, "text-rose-600"],
                      ["(±) Ajustes manuais", selectedTotals.adjustments, ""],
                    ] as [string, number, string][]
                  ).map(([label, value, cls]) => (
                    <div key={label} className="flex justify-between">
                      <span className="text-gray-600">{label}</span>
                      <span className={`font-semibold ${cls || "text-gray-900"}`}>{formatBRL(value)}</span>
                    </div>
                  ))}
                  <div className="flex justify-between items-center pt-2 border-t border-gray-200">
                    <span className="text-sm font-extrabold text-gray-900 uppercase">A repassar</span>
                    <span
                      className={`text-xl font-black ${
                        selectedTotals.net < 0 ? "text-rose-600" : "text-emerald-600"
                      }`}
                    >
                      {formatBRL(selectedTotals.net)}
                    </span>
                  </div>

                  {!confirmOpen ? (
                    <button
                      type="button"
                      onClick={() => {
                        setDueDate(todayLocal());
                        setConfirmOpen(true);
                      }}
                      disabled={selectedRows.length === 0 || selectedTotals.net < 0}
                      className="w-full mt-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold px-6 py-3 rounded-2xl shadow-md transition-all cursor-pointer disabled:opacity-50"
                    >
                      ✓ Fechar Acerto
                    </button>
                  ) : (
                    <div className="mt-2 p-3 bg-white border border-emerald-200 rounded-xl space-y-2.5">
                      <strong className="block text-xs text-gray-900">
                        Confirmar acerto de {selectedProf.name} ({formatDateBR(periodStart)} a{" "}
                        {formatDateBR(periodEnd)})
                      </strong>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                            Vencimento do repasse
                          </label>
                          <input
                            type="date"
                            value={dueDate}
                            onChange={(e) => setDueDate(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-semibold text-gray-600 mb-1">
                            Observações (opcional)
                          </label>
                          <input
                            type="text"
                            value={notes}
                            onChange={(e) => setNotes(e.target.value)}
                            className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg text-xs"
                          />
                        </div>
                      </div>
                      {!selectedProf.pix_key && (
                        <p className="text-[11px] text-amber-700">
                          ⚠️ Profissional sem chave Pix: a conta a pagar será criada sem ela.
                        </p>
                      )}
                      <p className="text-[11px] text-gray-500">
                        {selectedTotals.net > 0
                          ? `Será criada uma conta a pagar de ${formatBRL(selectedTotals.net)} e os ${selectedRows.length} serviço(s) ficam marcados como acertados.`
                          : `Sem valor a repassar: os ${selectedRows.length} serviço(s) ficam marcados como acertados, sem conta a pagar.`}
                      </p>
                      <div className="flex gap-2 justify-end">
                        <button
                          type="button"
                          onClick={() => setConfirmOpen(false)}
                          disabled={closing}
                          className="px-3 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 cursor-pointer"
                        >
                          Voltar
                        </button>
                        <button
                          type="button"
                          onClick={handleCloseSettlement}
                          disabled={closing || !dueDate}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-extrabold px-4 py-2 rounded-xl cursor-pointer disabled:opacity-50"
                        >
                          {closing ? "Fechando..." : "Confirmar e lançar repasse"}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ======================================================= */}
      {/* ABA 2: HISTÓRICO                                         */}
      {/* ======================================================= */}
      {activeTab === "history" && !setupError && (
        <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-2xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-gray-200 text-gray-600 font-bold text-[11px] uppercase tracking-wider">
                  <th className="py-3 px-4">Fechado em</th>
                  <th className="py-3 px-4">Profissional</th>
                  <th className="py-3 px-4">Período</th>
                  <th className="py-3 px-4 text-center">Serviços</th>
                  <th className="py-3 px-4 text-right">Comissão Bruta</th>
                  <th className="py-3 px-4 text-right">Descontos / Ajustes</th>
                  <th className="py-3 px-4 text-right">Repasse</th>
                  <th className="py-3 px-4 text-center">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {historyLoading ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-gray-400">
                      Carregando acertos...
                    </td>
                  </tr>
                ) : visibleSettlements.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-gray-400">
                      Nenhum acerto fechado ainda.
                    </td>
                  </tr>
                ) : (
                  visibleSettlements.map((s) => {
                    const badge = settlementPaymentBadge(s);
                    const deductionsAndAdj =
                      Number(s.total_adjustments) -
                      Number(s.total_discount_share) -
                      Number(s.total_card_fees) -
                      Number(s.total_material_costs);
                    return (
                      <tr
                        key={s.id}
                        className={`hover:bg-slate-50/50 cursor-pointer ${s.status === "canceled" ? "opacity-60" : ""}`}
                        onClick={() => setDetailSettlement(s)}
                      >
                        <td className="py-3 px-4 text-gray-500">
                          {new Date(s.created_at).toLocaleDateString("pt-BR")}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex items-center gap-2">
                            <span
                              className="w-2.5 h-2.5 rounded-full"
                              style={{ backgroundColor: s.professional?.color || "#4f46e5" }}
                            />
                            <strong className="font-semibold text-gray-900">{s.professional?.name}</strong>
                          </div>
                        </td>
                        <td className="py-3 px-4 text-gray-600">
                          {formatDateBR(s.period_start)} a {formatDateBR(s.period_end)}
                        </td>
                        <td className="py-3 px-4 text-center">{s.items_count}</td>
                        <td className="py-3 px-4 text-right">{formatBRL(Number(s.total_gross))}</td>
                        <td
                          className={`py-3 px-4 text-right ${deductionsAndAdj < 0 ? "text-rose-600" : "text-gray-700"}`}
                        >
                          {deductionsAndAdj !== 0 ? formatBRL(deductionsAndAdj) : "-"}
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold text-gray-900">
                          {formatBRL(Number(s.total_net))}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badge.className}`}>
                            {badge.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Modais */}
      {settingsOpen && (
        <CommissionSettingsModal
          isOpen={settingsOpen}
          onClose={() => setSettingsOpen(false)}
          initial={settings}
          onSave={handleSaveSettings}
        />
      )}

      <SettlementDetailsModal
        settlement={detailSettlement}
        companyName={selectedCompany.name}
        onClose={() => setDetailSettlement(null)}
        onCanceled={() => {
          setDetailSettlement(null);
          setFeedback({
            type: "success",
            message: "Acerto estornado: a conta a pagar foi cancelada e os serviços voltaram para pendentes.",
          });
          loadPending();
          loadHistory();
        }}
      />
    </div>
  );
}
