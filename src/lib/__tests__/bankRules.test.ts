import { describe, it, expect } from "vitest";
import {
  normalizeRuleText,
  ruleConfidence,
  ruleMatches,
  buildRuleSuggestions,
  suggestRulesFromHistory,
  parseMoney,
  type HistoryRow,
  type BankRule,
  type RuleCategory,
} from "../bankRules";

const rule = (o: Partial<BankRule> = {}): BankRule => ({
  id: "r1",
  direction: "expense",
  text_mode: "contains",
  text: "cemig",
  amount_mode: "any",
  amount_min: null,
  amount_max: null,
  category_id: "s",
  cost_center: null,
  status: "active",
  created_at: "2026-01-01T00:00:00Z",
  ...o,
});

const cats: RuleCategory[] = [
  { id: "a", parent_id: null, name: "Aluguel", type: "expense", cost_center: "Matriz" },
  { id: "s", parent_id: "a", name: "Sala", type: "expense" },
  { id: "b", parent_id: null, name: "Energia", type: "expense" },
  { id: "bs", parent_id: "b", name: "Cemig", type: "expense" },
  { id: "c", parent_id: null, name: "Taxas", type: "expense", cost_center: "Matriz" },
];

const trx = (o: Record<string, unknown> = {}) => ({
  id: "t1",
  description: "CEMIG DISTRIBUICAO",
  amount: -100,
  category_id: null as string | null,
  is_reconciled: false,
  is_internal_transfer: false,
  ...o,
});

describe("ruleConfidence", () => {
  it("retorna os 6 valores da tabela", () => {
    expect(ruleConfidence({ text_mode: "exact", amount_mode: "exact" })).toBe(95);
    expect(ruleConfidence({ text_mode: "exact", amount_mode: "range" })).toBe(90);
    expect(ruleConfidence({ text_mode: "exact", amount_mode: "any" })).toBe(85);
    expect(ruleConfidence({ text_mode: "contains", amount_mode: "exact" })).toBe(80);
    expect(ruleConfidence({ text_mode: "contains", amount_mode: "range" })).toBe(75);
    expect(ruleConfidence({ text_mode: "contains", amount_mode: "any" })).toBe(70);
  });
});

describe("normalizeRuleText", () => {
  it("minuscula, sem acento, espacos colapsados", () => {
    expect(normalizeRuleText("  Cemig   Distribuição ")).toBe("cemig distribuicao");
  });
});

describe("ruleMatches", () => {
  it("exato casa ignorando caixa, acento e espacos", () => {
    const r = rule({ text_mode: "exact", text: "CEMIG DISTRIBUICAO" });
    expect(ruleMatches(r, { description: "cemig  distribuição", amount: -10 })).toBe(true);
    expect(ruleMatches(r, { description: "CEMIG DISTRIBUICAO SA", amount: -10 })).toBe(false);
  });
  it("contem casa trecho da descricao", () => {
    const r = rule({ text: "ifood" });
    expect(ruleMatches(r, { description: "PIX IFOOD.COM 1234", amount: -10 })).toBe(true);
  });
  it("respeita a direcao e nao casa valor zero", () => {
    expect(ruleMatches(rule(), { description: "cemig", amount: 50 })).toBe(false);
    expect(ruleMatches(rule({ direction: "income" }), { description: "cemig", amount: -50 })).toBe(false);
    expect(ruleMatches(rule({ direction: "income" }), { description: "cemig", amount: 50 })).toBe(true);
    expect(ruleMatches(rule(), { description: "cemig", amount: 0 })).toBe(false);
    expect(ruleMatches(rule({ direction: "income" }), { description: "cemig", amount: 0 })).toBe(false);
  });
  it("valor exato", () => {
    const r = rule({ amount_mode: "exact", amount_min: 1500, amount_max: 1500 });
    expect(ruleMatches(r, { description: "cemig", amount: -1500.0 })).toBe(true);
    expect(ruleMatches(r, { description: "cemig", amount: -1500.02 })).toBe(false);
  });
  it("faixa de valor inclui as pontas", () => {
    const r = rule({ amount_mode: "range", amount_min: 100, amount_max: 200 });
    expect(ruleMatches(r, { description: "cemig", amount: -100 })).toBe(true);
    expect(ruleMatches(r, { description: "cemig", amount: -200 })).toBe(true);
    expect(ruleMatches(r, { description: "cemig", amount: -200.01 })).toBe(false);
  });
});

describe("buildRuleSuggestions", () => {
  it("regra pausada ou ignorada nao sugere", () => {
    for (const status of ["paused", "ignored"] as const) {
      expect(buildRuleSuggestions([trx()], [rule({ status })], cats).size).toBe(0);
    }
  });
  it("transferencia ou conciliada nao recebe sugestao", () => {
    expect(buildRuleSuggestions([trx({ is_internal_transfer: true })], [rule()], cats).size).toBe(0);
    expect(buildRuleSuggestions([trx({ is_reconciled: true })], [rule()], cats).size).toBe(0);
  });
  it("maior confianca vence; empate vence a mais nova", () => {
    const high = rule({ id: "hi", text_mode: "exact", text: "cemig distribuicao", category_id: "s" });
    const low = rule({ id: "lo", category_id: "bs" });
    expect(buildRuleSuggestions([trx()], [low, high], cats).get("t1")?.ruleId).toBe("hi");
    const old = rule({ id: "old", created_at: "2026-01-01T00:00:00Z" });
    const recent = rule({ id: "new", created_at: "2026-03-01T00:00:00Z" });
    expect(buildRuleSuggestions([trx()], [old, recent], cats).get("t1")?.ruleId).toBe("new");
    expect(buildRuleSuggestions([trx()], [recent, old], cats).get("t1")?.ruleId).toBe("new");
  });
  it("trx com categoria-pai so aceita regra de filha dela", () => {
    const t = trx({ category_id: "a" });
    expect(buildRuleSuggestions([t], [rule({ category_id: "s" })], cats).get("t1")?.categoryId).toBe("s");
    expect(buildRuleSuggestions([t], [rule({ category_id: "bs" })], cats).size).toBe(0);
  });
  it("so completa, nunca troca", () => {
    const t = trx({ category_id: "a" });
    expect(buildRuleSuggestions([t], [rule({ category_id: "a" })], cats).size).toBe(0);
    expect(buildRuleSuggestions([trx({ category_id: "s" })], [rule({ category_id: "s" })], cats).size).toBe(0);
    expect(buildRuleSuggestions([trx({ category_id: "zzz" })], [rule()], cats).size).toBe(0);
    const noop = rule({ id: "pai", text_mode: "exact", text: "cemig distribuicao", category_id: "a" });
    const filha = rule({ id: "filha", category_id: "s" });
    expect(buildRuleSuggestions([t], [noop, filha], cats).get("t1")?.ruleId).toBe("filha");
  });
  it("regra em subcategoria monta nomes pai/filha", () => {
    const s = buildRuleSuggestions([trx()], [rule()], cats).get("t1")!;
    expect(s.categoryId).toBe("s");
    expect(s.categoryName).toBe("Aluguel");
    expect(s.subcategoryId).toBe("s");
    expect(s.subcategoryName).toBe("Sala");
    expect(s.costCenter).toBeNull();
  });
  it("regra em categoria sem pai e centro de custo", () => {
    const s = buildRuleSuggestions([trx()], [rule({ category_id: "c" })], cats).get("t1")!;
    expect(s.categoryId).toBe("c");
    expect(s.categoryName).toBe("Taxas");
    expect(s.subcategoryId).toBeNull();
    expect(s.subcategoryName).toBeNull();
    expect(s.costCenter).toBe("Matriz");
    const s2 = buildRuleSuggestions([trx()], [rule({ category_id: "c", cost_center: "Filial" })], cats).get("t1")!;
    expect(s2.costCenter).toBe("Filial");
  });
  it("regra em categoria que ganhou subcategorias depois nao sugere", () => {
    expect(buildRuleSuggestions([trx()], [rule({ category_id: "a" })], cats).size).toBe(0);
  });
  it("reason mostra o texto como guardado", () => {
    expect(buildRuleSuggestions([trx()], [rule()], cats).get("t1")?.reason).toBe('Regra: contém "cemig" · 70%');
    const ex = rule({ text_mode: "exact", text: "CEMIG DISTRIBUICAO" });
    expect(buildRuleSuggestions([trx()], [ex], cats).get("t1")?.reason).toBe('Regra: exato "CEMIG DISTRIBUICAO" · 85%');
  });
});

describe("suggestRulesFromHistory", () => {
  const h = (description: string, amount = -100, o: Partial<HistoryRow> = {}): HistoryRow => ({
    description,
    amount,
    category_id: "s",
    cost_center: null,
    is_reconciled: true,
    is_internal_transfer: false,
    ...o,
  });
  const three = (d: string, amounts: number[], o: Partial<HistoryRow> = {}) => amounts.map((a) => h(d, a, o));

  it("sugere 'contém' com o trecho comum quando as descrições variam", () => {
    const res = suggestRulesFromHistory(
      [h("PIX JOAO 12/03"), h("PIX JOAO 15/04"), h("PIX JOAO 20/05")],
      []
    );
    expect(res).toHaveLength(1);
    expect(res[0]).toMatchObject({ text_mode: "contains", text: "pix joao", occurrences: 3, direction: "expense", category_id: "s" });
    expect(res[0].key).toBeTruthy();
  });

  it("sugere 'exact' quando todas as descrições são iguais", () => {
    const res = suggestRulesFromHistory(three("ALUGUEL SALA", [-100, -100, -100]), []);
    expect(res[0].text_mode).toBe("exact");
  });

  it("não sugere com menos de 3 ocorrências", () => {
    expect(suggestRulesFromHistory(three("ALUGUEL SALA", [-100, -100]), [])).toEqual([]);
  });

  it("ignora não conciliados e transferências", () => {
    const rows = [
      h("ALUGUEL SALA"),
      h("ALUGUEL SALA"),
      h("ALUGUEL SALA", -100, { is_reconciled: false }),
      h("ALUGUEL SALA", -100, { is_internal_transfer: true }),
    ];
    expect(suggestRulesFromHistory(rows, [])).toEqual([]);
  });

  it("valor igual vira exact", () => {
    const [s] = suggestRulesFromHistory(three("ALUGUEL SALA", [-2500, -2500, -2500]), []);
    expect(s).toMatchObject({ amount_mode: "exact", amount_min: 2500, amount_max: 2500 });
  });

  it("valores próximos viram faixa arredondada", () => {
    const [s] = suggestRulesFromHistory(three("ALUGUEL SALA", [-180, -250, -260]), []);
    expect(s).toMatchObject({ amount_mode: "range", amount_min: 162, amount_max: 286 });
  });

  it("valores muito diferentes viram any", () => {
    const [s] = suggestRulesFromHistory(three("ALUGUEL SALA", [-100, -400, -200]), []);
    expect(s).toMatchObject({ amount_mode: "any", amount_min: null, amount_max: null });
  });

  it("não sugere se já existe regra (qualquer status) com mesmo texto e direção", () => {
    const rows = three("ALUGUEL SALA", [-100, -100, -100]);
    expect(suggestRulesFromHistory(rows, [rule({ text: "Aluguel  Sala", status: "ignored" })])).toHaveLength(0);
    expect(suggestRulesFromHistory(rows, [rule({ text: "aluguel sala", direction: "income" })])).toHaveLength(1);
  });

  it("não sugere quando o trecho comum tem menos de 4 caracteres", () => {
    const rows = [h("abc xyz"), h("abc qwe"), h("abc rty")];
    expect(suggestRulesFromHistory(rows, [])).toEqual([]);
  });

  it("centro de custo é o mais frequente entre os não nulos", () => {
    const rows = [
      h("ALUGUEL SALA", -100, { cost_center: "A" }),
      h("ALUGUEL SALA", -100, { cost_center: "B" }),
      h("ALUGUEL SALA", -100, { cost_center: "B" }),
      h("ALUGUEL SALA", -100, { cost_center: null }),
    ];
    expect(suggestRulesFromHistory(rows, [])[0].cost_center).toBe("B");
  });

  it("ordena por ocorrências desc", () => {
    const rows = [...three("ALUGUEL SALA", [-1, -1, -1]), ...three("ENERGIA CEMIG", [-1, -1, -1, -1].slice(0, 3)), h("ENERGIA CEMIG")];
    expect(suggestRulesFromHistory(rows, []).map((s) => s.occurrences)).toEqual([4, 3]);
  });

  it("não deixa números/datas que coincidem por acaso no texto", () => {
    const [a] = suggestRulesFromHistory([h("PIX JOAO 12/03"), h("PIX JOAO 15/04"), h("PIX JOAO 18/05")], []);
    expect(a.text).toBe("pix joao");
    const [b] = suggestRulesFromHistory([h("ALUGUEL 10/03"), h("ALUGUEL 10/04"), h("ALUGUEL 10/05")], []);
    expect(b).toMatchObject({ text_mode: "contains", text: "aluguel" });
  });

  it("o texto sugerido sempre está contido em todas as descrições", () => {
    const rows = [h("REF 123 LOJA 12/03"), h("REF 123 LOJA 15/04"), h("REF 123 LOJA 18/05")];
    const res = suggestRulesFromHistory(rows, []);
    expect(res).toHaveLength(1);
    for (const s of res) {
      expect(s.text).not.toBe("ref loja");
      for (const r of rows) expect(normalizeRuleText(r.description).includes(s.text)).toBe(true);
    }
  });

  it("regra existente 'contém' que já cobre o grupo suprime a sugestão", () => {
    const rows = three("CEMIG DISTRIBUICAO", [-100, -100, -100]);
    expect(suggestRulesFromHistory(rows, [rule({ text: "cemig" })])).toHaveLength(0);
    expect(suggestRulesFromHistory(rows, [rule({ text: "cemig", status: "paused" })])).toHaveLength(0);
  });

  it("regra de outra direção não suprime", () => {
    const rows = three("CEMIG DISTRIBUICAO", [-100, -100, -100]);
    expect(suggestRulesFromHistory(rows, [rule({ text: "cemig", direction: "income" })])).toHaveLength(1);
  });

  it("regra exata 'cemig' não cobre 'CEMIG DISTRIBUICAO'", () => {
    const rows = three("CEMIG DISTRIBUICAO", [-100, -100, -100]);
    expect(suggestRulesFromHistory(rows, [rule({ text: "cemig", text_mode: "exact" })])).toHaveLength(1);
  });

  it("limite de 1,5x entre menor e maior valor", () => {
    expect(suggestRulesFromHistory(three("ALUGUEL SALA", [-100, -150, -100]), [])[0].amount_mode).toBe("range");
    expect(suggestRulesFromHistory(three("ALUGUEL SALA", [-100, -151, -100]), [])[0].amount_mode).toBe("any");
  });
});

describe("range mínimo", () => {
  it("nunca fica abaixo de 0,01", () => {
    const [a] = suggestRulesFromHistory([-1, -1.2, -1.4].map((a) => ({ description: "TARIFA BANCO", amount: a, category_id: "c1", cost_center: null, is_reconciled: true })), []);
    expect(a).toMatchObject({ amount_mode: "range", amount_min: 0.01 });
  });
});

describe("parseMoney", () => {
  it.each([
    ["1.234,56", 1234.56],
    ["350,5", 350.5],
    ["350.50", 350.5],
    ["2500.00", 2500],
    ["1.500", 1500],
    ["1500", 1500],
    ["12abc", null],
    ["", null],
    ["-5", null],
  ])("%s", (input, out) => {
    expect(parseMoney(input)).toBe(out);
  });
});
