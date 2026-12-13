/**
 * Oeco Start — Regras de conciliação bancária
 *
 * Regras criadas pela empresa (texto exato/contém + valor + direção)
 * que sugerem uma categoria para lançamentos do extrato.
 */
import type { CategoryNode } from "./reconciliation";
import { cleanBankDescription } from "./categorizer";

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

function textMatches(r: Pick<BankRule, "text_mode" | "text">, description: string): boolean {
  const desc = normalizeRuleText(description);
  const text = normalizeRuleText(r.text);
  return r.text_mode === "exact" ? desc === text : desc.includes(text);
}

export function ruleMatches(r: BankRule, trx: { description: string; amount: number }): boolean {
  if (trx.amount === 0) return false;
  if ((trx.amount > 0 ? "income" : "expense") !== r.direction) return false;
  if (!textMatches(r, trx.description)) return false;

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
  // Categoria-pai que ganhou subcategorias depois da regra: aceitar deixaria o lançamento Pendente.
  const parentIds = new Set(categories.map((c) => c.parent_id).filter(Boolean));
  const active = rules.filter((r) => r.status === "active" && byId.has(r.category_id) && !parentIds.has(r.category_id));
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

export type HistoryRow = {
  description: string;
  amount: number;
  category_id: string | null;
  cost_center: string | null;
  is_reconciled: boolean;
  is_internal_transfer?: boolean | null;
};

export type SuggestedRule = Omit<BankRule, "id" | "status" | "created_at"> & {
  occurrences: number;
  key: string;
};

const MIN_OCCURRENCES = 3;
const MIN_TEXT_LENGTH = 4;

const round2 = (n: number) => Math.round(n * 100) / 100;

function longestCommonSubstring(strs: string[]): string {
  const base = strs.reduce((a, b) => (b.length < a.length ? b : a));
  for (let len = base.length; len > 0; len--) {
    for (let i = 0; i + len <= base.length; i++) {
      const sub = base.slice(i, i + len);
      if (sub.trim().length < MIN_TEXT_LENGTH) continue;
      if (strs.every((s) => s.includes(sub))) return sub.trim();
    }
  }
  return "";
}

// Da parte comum, fica a maior sequência de palavras inteiras só com letras (sem números/datas
// que coincidiram por acaso nem palavras cortadas nas pontas). Como a sequência é contínua,
// ela continua contida em todas as descrições.
function cleanCommonText(common: string, firstDesc: string): string {
  const words = new Set(firstDesc.split(" "));
  const tokens = common.split(" ");
  let best = "";
  let run: string[] = [];
  const flush = () => {
    const text = run.join(" ");
    if (text.length > best.length) best = text;
    run = [];
  };
  tokens.forEach((t, i) => {
    const edge = i === 0 || i === tokens.length - 1;
    if (/^[a-z]+$/.test(t) && (!edge || words.has(t))) run.push(t);
    else flush();
  });
  flush();
  return best;
}

export function suggestRulesFromHistory(history: HistoryRow[], rules: BankRule[]): SuggestedRule[] {
  const groups = new Map<string, { direction: "income" | "expense"; category_id: string; rows: HistoryRow[] }>();
  for (const h of history) {
    if (!h.is_reconciled || h.is_internal_transfer || !h.category_id || h.amount === 0) continue;
    const direction = h.amount > 0 ? "income" : "expense";
    const key = `${direction}|${h.category_id}|${cleanBankDescription(h.description)}`;
    const g = groups.get(key);
    if (g) g.rows.push(h);
    else groups.set(key, { direction, category_id: h.category_id, rows: [h] });
  }

  const out: SuggestedRule[] = [];

  for (const [key, g] of groups) {
    if (g.rows.length < MIN_OCCURRENCES) continue;

    const descs = g.rows.map((r) => normalizeRuleText(r.description));
    const allEqual = descs.every((d) => d === descs[0]);
    const text = allEqual ? descs[0] : cleanCommonText(longestCommonSubstring(descs), descs[0]);
    if (text.length < MIN_TEXT_LENGTH) continue;
    // Já coberto: qualquer regra (de qualquer status) da mesma direção que case todas as descrições.
    if (rules.some((r) => r.direction === g.direction && descs.every((d) => textMatches(r, d)))) continue;

    const abs = g.rows.map((r) => Math.abs(r.amount));
    const min = Math.min(...abs);
    const max = Math.max(...abs);
    let amount_mode: BankRule["amount_mode"] = "any";
    let amount_min: number | null = null;
    let amount_max: number | null = null;
    if (round2(max - min) === 0) {
      amount_mode = "exact";
      amount_min = amount_max = min;
    } else if (max / min <= 1.5) {
      amount_mode = "range";
      amount_min = Math.max(0.01, Math.floor(round2(min * 0.9)));
      amount_max = Math.ceil(round2(max * 1.1));
    }

    const counts = new Map<string, number>();
    for (const r of g.rows) if (r.cost_center) counts.set(r.cost_center, (counts.get(r.cost_center) ?? 0) + 1);
    let cost_center: string | null = null;
    let best = 0;
    for (const [cc, n] of counts) {
      if (n > best) {
        best = n;
        cost_center = cc;
      }
    }

    out.push({
      direction: g.direction,
      text_mode: allEqual ? "exact" : "contains",
      text,
      amount_mode,
      amount_min,
      amount_max,
      category_id: g.category_id,
      cost_center,
      occurrences: g.rows.length,
      key,
    });
  }
  return out.sort((a, b) => b.occurrences - a.occurrences);
}

/** Lê um valor digitado em R$ (aceita "1.234,56", "350.50", "2500"). Devolve null se for inválido. */
export function parseMoney(input: string): number | null {
  let s = input.trim();
  if (s.includes(",")) {
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (s.includes(".")) {
    const last = s.lastIndexOf(".");
    const after = s.length - last - 1;
    if (after === 1 || after === 2) {
      s = s.slice(0, last).replace(/\./g, "") + "." + s.slice(last + 1);
    } else {
      s = s.replace(/\./g, "");
    }
  }
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  return parseFloat(s);
}
