"use client";

import React, { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  ruleConfidence,
  suggestRulesFromHistory,
  type BankRule,
  type HistoryRow,
  type RuleCategory,
  type SuggestedRule,
} from "@/lib/bankRules";
import BankRuleModal from "@/components/BankRuleModal";

type Props = {
  companyId: string;
  rules: BankRule[];
  categories: RuleCategory[];
  costCenters: { id: string; name: string }[];
  history: HistoryRow[];
  pendingTransactions: { description: string; amount: number }[];
  onChanged: () => void;
};

const brl = (n: number) => n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

function valueLabel(r: Pick<BankRule, "amount_mode" | "amount_min" | "amount_max">): string {
  if (r.amount_mode === "exact" && r.amount_min !== null) return brl(r.amount_min);
  if (r.amount_mode === "range" && r.amount_min !== null && r.amount_max !== null)
    return `${brl(r.amount_min)} a ${brl(r.amount_max)}`;
  return "Qualquer valor";
}

export default function BankRulesTab({
  companyId,
  rules,
  categories,
  costCenters,
  history,
  pendingTransactions,
  onChanged,
}: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Partial<BankRule> | null>(null);
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const byId = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);
  const suggestions = useMemo(() => suggestRulesFromHistory(history, rules), [history, rules]);
  const myRules = useMemo(() => rules.filter((r) => r.status !== "ignored"), [rules]);

  function categoryLabel(id: string): string {
    const c = byId.get(id);
    if (!c) return "Categoria removida";
    const p = c.parent_id ? byId.get(c.parent_id) : undefined;
    return p ? `${p.name} / ${c.name}` : c.name;
  }

  function openNew() {
    setEditing(null);
    setModalOpen(true);
  }

  function openEdit(r: BankRule) {
    setEditing(r);
    setModalOpen(true);
    setOpenMenu(null);
  }

  function openFromSuggestion(s: SuggestedRule) {
    const { occurrences: _o, key: _k, ...rule } = s;
    setEditing(rule);
    setModalOpen(true);
  }

  async function ignoreSuggestion(s: SuggestedRule) {
    setBusy(s.key);
    setMessage(null);
    const { error } = await supabase.from("bank_rules").insert({
      company_id: companyId,
      direction: s.direction,
      text_mode: s.text_mode,
      text: s.text,
      amount_mode: s.amount_mode,
      amount_min: s.amount_min,
      amount_max: s.amount_max,
      category_id: s.category_id,
      cost_center: s.cost_center,
      status: "ignored",
    });
    setBusy(null);
    if (error) {
      setMessage("Não foi possível ignorar a sugestão. Tente novamente.");
      return;
    }
    onChanged();
  }

  async function toggleStatus(r: BankRule) {
    setOpenMenu(null);
    setBusy(r.id);
    setMessage(null);
    const { error } = await supabase
      .from("bank_rules")
      .update({ status: r.status === "active" ? "paused" : "active" })
      .eq("id", r.id)
      .eq("company_id", companyId);
    setBusy(null);
    if (error) {
      setMessage("Não foi possível alterar a regra. Tente novamente.");
      return;
    }
    onChanged();
  }

  async function remove(r: BankRule) {
    setOpenMenu(null);
    if (!confirm(`Excluir a regra "${r.text}"? Essa ação não pode ser desfeita.`)) return;
    setBusy(r.id);
    setMessage(null);
    const { error } = await supabase.from("bank_rules").delete().eq("id", r.id).eq("company_id", companyId);
    setBusy(null);
    if (error) {
      setMessage("Não foi possível excluir a regra. Tente novamente.");
      return;
    }
    onChanged();
  }

  const directionBadge = (d: BankRule["direction"]) => (
    <span
      className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
        d === "income" ? "bg-green-100 text-green-800" : "bg-red-100 text-red-800"
      }`}
    >
      {d === "income" ? "Entrada" : "Saída"}
    </span>
  );

  const statusBadge = (s: BankRule["status"]) => (
    <span
      className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
        s === "active" ? "bg-emerald-100 text-emerald-800" : "bg-gray-100 text-gray-600"
      }`}
    >
      {s === "active" ? "Ativa" : "Pausada"}
    </span>
  );

  const menu = (r: BankRule) => (
    <div className="relative inline-block text-left">
      <button
        type="button"
        onClick={() => setOpenMenu(openMenu === r.id ? null : r.id)}
        disabled={busy === r.id}
        className="p-2 min-w-[44px] min-h-[44px] sm:min-w-0 sm:min-h-0 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg disabled:opacity-50"
        aria-label="Ações da regra"
      >
        ⋯
      </button>
      {openMenu === r.id && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setOpenMenu(null)} />
          <div className="absolute right-0 z-20 mt-1 w-40 bg-white border border-gray-200 rounded-xl shadow-lg py-1">
            <button type="button" onClick={() => openEdit(r)} className="w-full text-left px-3 py-2.5 text-sm hover:bg-gray-50">
              Editar
            </button>
            <button type="button" onClick={() => toggleStatus(r)} className="w-full text-left px-3 py-2.5 text-sm hover:bg-gray-50">
              {r.status === "active" ? "Pausar" : "Reativar"}
            </button>
            <button type="button" onClick={() => remove(r)} className="w-full text-left px-3 py-2.5 text-sm text-red-600 hover:bg-red-50">
              Excluir
            </button>
          </div>
        </>
      )}
    </div>
  );

  return (
    <div className="space-y-6">
      {message && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
          {message}
        </div>
      )}

      {/* Regras sugeridas */}
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-bold text-gray-900">Regras sugeridas ({suggestions.length})</h3>
          <p className="text-xs text-gray-500">
            Encontramos padrões no seu histórico. Nada é aplicado sem você criar a regra.
          </p>
        </div>
        {suggestions.length === 0 ? (
          <p className="text-xs text-gray-500 bg-white border border-gray-200 rounded-2xl p-4">
            Nenhuma sugestão no momento. Elas aparecem quando um mesmo tipo de lançamento se repete 3 vezes ou mais.
          </p>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {suggestions.map((s) => (
              <div
                key={s.key}
                className="bg-gradient-to-r from-blue-50 via-indigo-50/70 to-blue-50/40 border border-blue-200/80 rounded-2xl p-4 shadow-xs flex flex-col gap-3"
              >
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 flex-wrap">
                    {directionBadge(s.direction)}
                    <span className="text-sm font-bold text-gray-900 break-all">
                      {s.text_mode === "exact" ? "é" : "contém"} “{s.text}”
                    </span>
                  </div>
                  <p className="text-xs text-gray-600">{valueLabel(s)}</p>
                  <p className="text-xs font-semibold text-gray-800">→ {categoryLabel(s.category_id)}</p>
                  <p className="text-[11px] text-gray-500">
                    Confiança {ruleConfidence(s)}% · visto {s.occurrences}x
                  </p>
                </div>
                <div className="flex flex-col-reverse sm:flex-row gap-2 sm:justify-end">
                  <button
                    type="button"
                    onClick={() => ignoreSuggestion(s)}
                    disabled={busy === s.key}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold disabled:opacity-50"
                  >
                    Ignorar
                  </button>
                  <button
                    type="button"
                    onClick={() => openFromSuggestion(s)}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 bg-primary hover:bg-primary-dark text-white rounded-xl text-xs font-bold shadow-sm"
                  >
                    Criar regra
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Minhas regras */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-bold text-gray-900">Minhas regras ({myRules.length})</h3>
          <button
            type="button"
            onClick={openNew}
            className="min-h-[44px] sm:min-h-0 px-4 py-2 bg-primary hover:bg-primary-dark text-white rounded-xl text-xs font-bold shadow-sm"
          >
            + Nova regra
          </button>
        </div>

        {myRules.length === 0 ? (
          <p className="text-xs text-gray-500 bg-white border border-gray-200 rounded-2xl p-4">
            Você ainda não tem regras. Crie uma para o sistema sugerir categorias sozinho.
          </p>
        ) : (
          <>
            {/* Tabela (md+) */}
            <div className="hidden md:block bg-white border border-gray-200 rounded-2xl overflow-visible">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] uppercase tracking-wider text-gray-500 border-b border-gray-100">
                    <th className="px-4 py-2.5 font-bold">Tipo</th>
                    <th className="px-4 py-2.5 font-bold">Texto</th>
                    <th className="px-4 py-2.5 font-bold">Valor</th>
                    <th className="px-4 py-2.5 font-bold">Categoria</th>
                    <th className="px-4 py-2.5 font-bold">Confiança</th>
                    <th className="px-4 py-2.5 font-bold">Situação</th>
                    <th className="px-2 py-2.5" />
                  </tr>
                </thead>
                <tbody>
                  {myRules.map((r) => (
                    <tr key={r.id} className={`border-b border-gray-50 last:border-0 ${r.status === "paused" ? "opacity-60" : ""}`}>
                      <td className="px-4 py-2.5">{directionBadge(r.direction)}</td>
                      <td className="px-4 py-2.5">
                        <span className="text-xs text-gray-500">{r.text_mode === "exact" ? "é" : "contém"} </span>
                        <span className="font-semibold text-gray-900">“{r.text}”</span>
                      </td>
                      <td className="px-4 py-2.5 text-xs text-gray-700">{valueLabel(r)}</td>
                      <td className="px-4 py-2.5 text-xs text-gray-800">{categoryLabel(r.category_id)}</td>
                      <td className="px-4 py-2.5 text-xs text-gray-700">{ruleConfidence(r)}%</td>
                      <td className="px-4 py-2.5">{statusBadge(r.status)}</td>
                      <td className="px-2 py-2.5 text-right">{menu(r)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Cards (abaixo de md) */}
            <div className="md:hidden space-y-3">
              {myRules.map((r) => (
                <div
                  key={r.id}
                  className={`bg-white border border-gray-200 rounded-2xl p-4 shadow-xs ${r.status === "paused" ? "opacity-60" : ""}`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        {directionBadge(r.direction)}
                        {statusBadge(r.status)}
                      </div>
                      <p className="text-sm font-bold text-gray-900 break-all">
                        {r.text_mode === "exact" ? "é" : "contém"} “{r.text}”
                      </p>
                      <p className="text-xs text-gray-600">{valueLabel(r)}</p>
                      <p className="text-xs font-semibold text-gray-800">→ {categoryLabel(r.category_id)}</p>
                      <p className="text-[11px] text-gray-500">Confiança {ruleConfidence(r)}%</p>
                    </div>
                    {menu(r)}
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
      </section>

      <BankRuleModal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        companyId={companyId}
        initial={editing}
        categories={categories}
        costCenters={costCenters}
        pendingTransactions={pendingTransactions}
        onSaved={onChanged}
      />
    </div>
  );
}
