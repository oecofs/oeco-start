"use client";

import React, { useEffect, useMemo, useState } from "react";
import Modal from "@/components/ui/Modal";
import { createClient } from "@/lib/supabase/client";
import { parseMoney, ruleConfidence, ruleMatches, type BankRule, type RuleCategory } from "@/lib/bankRules";

type Props = {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  initial?: Partial<BankRule> | null;
  categories: RuleCategory[];
  costCenters: { id: string; name: string }[];
  pendingTransactions: { description: string; amount: number }[];
  onSaved: () => void;
};

const inputCls =
  "w-full text-base sm:text-sm px-3.5 py-2.5 sm:py-2 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-primary focus:border-transparent outline-none";
const labelCls = "block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1";

function moneyToInput(n: number | null | undefined): string {
  return n === null || n === undefined ? "" : String(n).replace(".", ",");
}

function translateError(message: string): string {
  if (message.includes("CATEGORIA_DE_OUTRA_EMPRESA")) return "Essa categoria não pertence a esta empresa. Escolha outra.";
  if (message.includes("bank_rules_amount_check")) return "Os valores da regra não são válidos. Confira o valor ou a faixa.";
  if (message.includes("bank_rules_text_check") || message.includes("length(trim(text))"))
    return "O texto da regra precisa ter pelo menos 3 letras.";
  if (message.includes("check constraint")) return "Algum campo da regra está inválido. Confira os dados e tente de novo.";
  return "Não foi possível salvar a regra. Tente novamente.";
}

export default function BankRuleModal({
  isOpen,
  onClose,
  companyId,
  initial,
  categories,
  costCenters,
  pendingTransactions,
  onSaved,
}: Props) {
  const supabase = useMemo(() => createClient(), []);

  const [direction, setDirection] = useState<"income" | "expense">("expense");
  const [textMode, setTextMode] = useState<"exact" | "contains">("contains");
  const [text, setText] = useState("");
  const [amountMode, setAmountMode] = useState<"any" | "exact" | "range">("any");
  const [minStr, setMinStr] = useState("");
  const [maxStr, setMaxStr] = useState("");
  const [parentId, setParentId] = useState("");
  const [subId, setSubId] = useState("");
  const [costCenter, setCostCenter] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const cat = initial?.category_id ? categories.find((c) => c.id === initial.category_id) : undefined;
    setDirection(initial?.direction ?? "expense");
    setTextMode(initial?.text_mode ?? "contains");
    setText(initial?.text ?? "");
    setAmountMode(initial?.amount_mode ?? "any");
    setMinStr(moneyToInput(initial?.amount_min));
    setMaxStr(moneyToInput(initial?.amount_mode === "range" ? initial?.amount_max : null));
    setParentId(cat ? (cat.parent_id ?? cat.id) : "");
    setSubId(cat?.parent_id ? cat.id : "");
    setCostCenter(initial?.cost_center ?? "");
    setError(null);
    setSaving(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, initial]);

  const parents = categories.filter((c) => c.type === direction && !c.parent_id);
  const children = parentId ? categories.filter((c) => c.parent_id === parentId) : [];

  const minP = parseMoney(minStr);
  const maxP = parseMoney(maxStr);
  const min = minP ?? NaN;
  const max = maxP ?? NaN;

  const preview = useMemo(() => {
    const rule: BankRule = {
      id: "",
      direction,
      text_mode: textMode,
      text: text.trim(),
      amount_mode: amountMode,
      amount_min: amountMode === "any" ? null : Number.isNaN(min) ? null : min,
      amount_max: amountMode === "any" ? null : amountMode === "exact" ? (Number.isNaN(min) ? null : min) : Number.isNaN(max) ? null : max,
      category_id: "",
      cost_center: null,
      status: "active",
      created_at: "",
    };
    const n = rule.text.length >= 3 ? pendingTransactions.filter((t) => ruleMatches(rule, t)).length : 0;
    return { n, confidence: ruleConfidence(rule) };
  }, [direction, textMode, text, amountMode, min, max, pendingTransactions]);

  function validate(): string | null {
    if (text.trim().length < 3) return "Escreva pelo menos 3 letras no texto do extrato.";
    if (amountMode !== "any" && minStr.trim() && minP === null) return "Valor inválido. Ex.: 1.234,56";
    if (amountMode === "range" && maxStr.trim() && maxP === null) return "Valor inválido. Ex.: 1.234,56";
    if (amountMode === "exact" && !(min > 0)) return "Informe um valor maior que zero.";
    if (amountMode === "range") {
      if (!(min > 0) || !(max > 0)) return "Informe os valores mínimo e máximo, maiores que zero.";
      if (min > max) return "O valor mínimo não pode ser maior que o máximo.";
    }
    if (!parentId) return "Escolha uma categoria.";
    if (children.length > 0 && !subId) return "Escolha uma subcategoria.";
    return null;
  }

  async function handleSave() {
    const problem = validate();
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    setSaving(true);

    const payload = {
      direction,
      text_mode: textMode,
      text: text.trim(),
      amount_mode: amountMode,
      amount_min: amountMode === "any" ? null : min,
      amount_max: amountMode === "any" ? null : amountMode === "exact" ? min : max,
      category_id: subId || parentId,
      cost_center: costCenter || null,
    };

    const { error: dbError } = initial?.id
      ? await supabase.from("bank_rules").update(payload).eq("id", initial.id).eq("company_id", companyId)
      : await supabase.from("bank_rules").insert({ ...payload, company_id: companyId });

    setSaving(false);
    if (dbError) {
      setError(translateError(dbError.message || ""));
      return;
    }
    onSaved();
    onClose();
  }

  const segBtn = (active: boolean) =>
    `flex-1 px-3 py-2.5 sm:py-2 text-sm font-semibold rounded-lg border transition-colors ${
      active ? "bg-primary text-white border-primary" : "bg-white text-gray-700 border-gray-300 hover:bg-gray-50"
    }`;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={initial?.id ? "Editar regra" : "Nova regra"}
      subtitle="Quando o extrato tiver este texto, sugerimos a categoria escolhida"
      icon="📐"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-3 sm:py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-5 py-3 sm:py-2 text-xs font-bold text-white bg-primary rounded-lg shadow-sm hover:opacity-90 transition-opacity disabled:opacity-50"
          >
            {saving ? "Salvando..." : "Salvar regra"}
          </button>
        </>
      }
    >
      <div>
        <label className={labelCls}>Tipo do lançamento</label>
        <div className="flex gap-2">
          <button
            type="button"
            className={segBtn(direction === "income")}
            onClick={() => {
              setDirection("income");
              setParentId("");
              setSubId("");
            }}
          >
            Entrada
          </button>
          <button
            type="button"
            className={segBtn(direction === "expense")}
            onClick={() => {
              setDirection("expense");
              setParentId("");
              setSubId("");
            }}
          >
            Saída
          </button>
        </div>
      </div>

      <div>
        <label className={labelCls}>Texto do extrato</label>
        <div className="flex gap-2 mb-2">
          <button type="button" className={segBtn(textMode === "contains")} onClick={() => setTextMode("contains")}>
            Contém
          </button>
          <button type="button" className={segBtn(textMode === "exact")} onClick={() => setTextMode("exact")}>
            É exatamente
          </button>
        </div>
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Ex.: cemig"
          className={inputCls}
        />
        <p className="text-[11px] text-gray-500 mt-1">Não faz diferença entre maiúsculas, minúsculas e acentos.</p>
      </div>

      <div>
        <label className={labelCls}>Valor</label>
        <div className="flex gap-2 mb-2">
          <button type="button" className={segBtn(amountMode === "any")} onClick={() => setAmountMode("any")}>
            Qualquer
          </button>
          <button type="button" className={segBtn(amountMode === "exact")} onClick={() => setAmountMode("exact")}>
            Exato
          </button>
          <button type="button" className={segBtn(amountMode === "range")} onClick={() => setAmountMode("range")}>
            Faixa
          </button>
        </div>
        {amountMode === "exact" && (
          <input
            type="text"
            inputMode="decimal"
            value={minStr}
            onChange={(e) => setMinStr(e.target.value)}
            placeholder="Valor em R$ (ex.: 350,00)"
            className={inputCls}
          />
        )}
        {amountMode === "range" && (
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="decimal"
              value={minStr}
              onChange={(e) => setMinStr(e.target.value)}
              placeholder="De R$"
              className={inputCls}
            />
            <input
              type="text"
              inputMode="decimal"
              value={maxStr}
              onChange={(e) => setMaxStr(e.target.value)}
              placeholder="Até R$"
              className={inputCls}
            />
          </div>
        )}
      </div>

      <div>
        <label className={labelCls}>Categoria</label>
        <select
          value={parentId}
          onChange={(e) => {
            setParentId(e.target.value);
            setSubId("");
          }}
          className={inputCls}
        >
          <option value="">Escolha...</option>
          {parents.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {children.length > 0 && (
        <div>
          <label className={labelCls}>Subcategoria</label>
          <select value={subId} onChange={(e) => setSubId(e.target.value)} className={inputCls}>
            <option value="">Escolha...</option>
            {children.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <div>
        <label className={labelCls}>Centro de custo (opcional)</label>
        <select value={costCenter} onChange={(e) => setCostCenter(e.target.value)} className={inputCls}>
          <option value="">—</option>
          {costCenters.map((cc) => (
            <option key={cc.id} value={cc.name}>
              {cc.name}
            </option>
          ))}
        </select>
      </div>

      <div className="rounded-xl bg-blue-50 border border-blue-200/80 px-3.5 py-2.5 text-xs text-blue-900">
        Essa regra serve para <strong>{preview.n}</strong> {preview.n === 1 ? "transação pendente" : "transações pendentes"}{" "}
        deste mês · confiança {preview.confidence}%
      </div>

      {error && (
        <div role="alert" className="rounded-xl bg-red-50 border border-red-200 px-3.5 py-2.5 text-xs font-semibold text-red-700">
          {error}
        </div>
      )}
    </Modal>
  );
}
