/**
 * Oeco Start — Regras de conciliação bancária
 *
 * Regras criadas pela empresa (texto exato/contém + valor + direção)
 * que sugerem uma categoria para lançamentos do extrato.
 */
import type { CategoryNode } from "./reconciliation";

export type RuleCategory = CategoryNode & {
  name: string;
  type: "income" | "expense";
  cost_center?: string | null;
};

export type BankRule = {
  id: string;
  direction: "income" | "expense";
  text_mode: "exact" | "contains";
  text: string;
  amount_mode: "any" | "exact" | "range";
  amount_min: number | null;
  amount_max: number | null;
  category_id: string;
  cost_center: string | null;
  status: "active" | "paused" | "ignored";
  created_at: string;
};

export type SuggestionResult = {
  transactionId: string;
  categoryId: string;
  categoryName: string;
  subcategoryId?: string | null;
  subcategoryName?: string | null;
  costCenter?: string | null;
  confidence: number;
  reason: string;
  ruleId: string;
};

const TOLERANCE = 0.005;

export function normalizeRuleText(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function ruleConfidence(r: Pick<BankRule, "text_mode" | "amount_mode">): number {
  const base = r.text_mode === "exact" ? 85 : 70;
  const bonus = r.amount_mode === "exact" ? 10 : r.amount_mode === "range" ? 5 : 0;
  return Math.min(99, base + bonus);
}

export function ruleMatches(r: BankRule, trx: { description: string; amount: number }): boolean {
  if (trx.amount === 0) return false;
  if ((trx.amount > 0 ? "income" : "expense") !== r.direction) return false;

  const desc = normalizeRuleText(trx.description);
  const text = normalizeRuleText(r.text);
  if (r.text_mode === "exact" ? desc !== text : !desc.includes(text)) return false;

  const abs = Math.abs(trx.amount);
  if (r.amount_mode === "exact") {
    return r.amount_min !== null && Math.abs(abs - r.amount_min) <= TOLERANCE;
  }
  if (r.amount_mode === "range") {
    if (r.amount_min === null || r.amount_max === null) return false;
    return abs >= r.amount_min - TOLERANCE && abs <= r.amount_max + TOLERANCE;
  }
  return true;
}

export function buildRuleSuggestions(
  trxs: Array<{
    id: string;
    description: string;
    amount: number;
    category_id: string | null;
    is_reconciled: boolean;
    is_internal_transfer: boolean;
  }>,
  rules: BankRule[],
  categories: RuleCategory[]
): Map<string, SuggestionResult> {
  const byId = new Map(categories.map((c) => [c.id, c]));
  const active = rules.filter((r) => r.status === "active" && byId.has(r.category_id));
  const result = new Map<string, SuggestionResult>();

  for (const t of trxs) {
    if (t.is_reconciled || t.is_internal_transfer) continue;

    // Só completa, nunca troca: lançamento com categoria-pai só aceita regra de filha dela;
    // se já está numa subcategoria (ou numa categoria desconhecida), não há sugestão.
    if (t.category_id) {
      const own = byId.get(t.category_id);
      if (!own || own.parent_id) continue;
    }

    let best: BankRule | null = null;
    for (const r of active) {
      if (!ruleMatches(r, t)) continue;
      if (t.category_id && byId.get(r.category_id)!.parent_id !== t.category_id) continue;
      if (
        !best ||
        ruleConfidence(r) > ruleConfidence(best) ||
        (ruleConfidence(r) === ruleConfidence(best) && r.created_at > best.created_at)
      ) {
        best = r;
      }
    }
    if (!best) continue;

    const cat = byId.get(best.category_id)!;
    const parent = cat.parent_id ? byId.get(cat.parent_id) : undefined;
    const confidence = ruleConfidence(best);
    result.set(t.id, {
      transactionId: t.id,
      categoryId: cat.id,
      categoryName: parent ? parent.name : cat.name,
      subcategoryId: parent ? cat.id : null,
      subcategoryName: parent ? cat.name : null,
      costCenter: best.cost_center ?? cat.cost_center ?? null,
      confidence,
      reason: `Regra: ${best.text_mode === "exact" ? "exato" : "contém"} "${best.text}" · ${confidence}%`,
      ruleId: best.id,
    });
  }
  return result;
}
