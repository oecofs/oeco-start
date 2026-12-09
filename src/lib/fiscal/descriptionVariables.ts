/**
 * Variáveis aceitas no texto padrão da discriminação dos serviços.
 *
 * "Competência" é o mês em que o serviço foi prestado (data de competência da
 * nota). "Emissão" é o dia em que a nota está sendo emitida (hoje).
 */

export type CompetenceMode = "current" | "previous";

export interface DescriptionContext {
  /** Data de competência no formato YYYY-MM-DD. */
  competenceDate: string;
  /** Data de emissão; padrão: hoje. */
  issueDate?: Date;
  customerName?: string;
  amount?: number;
}

export interface DescriptionVariable {
  token: string;
  label: string;
  group: "Competência" | "Emissão" | "Nota";
  render: (ctx: Required<Pick<DescriptionContext, "competenceDate">> & DescriptionContext) => string;
}

const MONTHS = [
  "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
  "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro",
];

const pad = (n: number) => String(n).padStart(2, "0");

function parseIsoDate(value: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(value || "");
  if (!m) return null;
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}

const monthYear = (d: Date) => `${MONTHS[d.getMonth()]}/${d.getFullYear()}`;
const ddmmyyyy = (d: Date) => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`;
const shiftMonth = (d: Date, delta: number) => new Date(d.getFullYear(), d.getMonth() + delta, 1);
const lastDayOfMonth = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0);

export function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * Data de competência padrão de um modelo. Serviço do mês anterior usa o último
 * dia do mês anterior, que nunca é posterior à data de emissão.
 */
export function defaultCompetenceDate(mode: CompetenceMode | null | undefined, today = new Date()): string {
  if (mode === "previous") return toIsoDate(lastDayOfMonth(shiftMonth(today, -1)));
  return toIsoDate(today);
}

/**
 * Competência para uma conta a receber do mês `monthRef` (YYYY-MM):
 * - "previous": último dia do mês anterior ao da conta;
 * - "current": hoje, se a conta é deste mês; último dia do mês dela, se é de um mês passado.
 * Nunca depois de hoje, porque a Sefin recusa competência posterior à emissão.
 */
export function competenceForMonth(
  mode: CompetenceMode | null | undefined,
  monthRef: string | null | undefined,
  today = new Date()
): string {
  const m = /^(\d{4})-(\d{2})/.exec(monthRef || "");
  if (!m) return defaultCompetenceDate(mode, today);
  const ref = new Date(Number(m[1]), Number(m[2]) - 1, 1);
  let date: Date;
  if (mode === "previous") {
    date = lastDayOfMonth(shiftMonth(ref, -1));
  } else if (ref.getFullYear() === today.getFullYear() && ref.getMonth() === today.getMonth()) {
    date = today;
  } else {
    date = lastDayOfMonth(ref);
  }
  return toIsoDate(date > today ? today : date);
}

const competence = (ctx: DescriptionContext) => parseIsoDate(ctx.competenceDate) ?? new Date();
const issue = (ctx: DescriptionContext) => ctx.issueDate ?? new Date();

export const DESCRIPTION_VARIABLES: DescriptionVariable[] = [
  { token: "MES_REFERENCIA", label: "Mês/ano da competência", group: "Competência", render: (c) => monthYear(competence(c)) },
  { token: "MES", label: "Mês da competência", group: "Competência", render: (c) => MONTHS[competence(c).getMonth()] },
  { token: "ANO", label: "Ano da competência", group: "Competência", render: (c) => String(competence(c).getFullYear()) },
  { token: "MES_ANO_NUMERICO", label: "Mês/ano em números", group: "Competência", render: (c) => `${pad(competence(c).getMonth() + 1)}/${competence(c).getFullYear()}` },
  { token: "DATA_COMPETENCIA", label: "Data de competência", group: "Competência", render: (c) => ddmmyyyy(competence(c)) },
  {
    token: "PERIODO",
    label: "Primeiro ao último dia do mês da competência",
    group: "Competência",
    render: (c) => {
      const d = competence(c);
      return `${ddmmyyyy(new Date(d.getFullYear(), d.getMonth(), 1))} a ${ddmmyyyy(lastDayOfMonth(d))}`;
    },
  },
  { token: "MES_ANTERIOR", label: "Mês anterior à emissão", group: "Emissão", render: (c) => monthYear(shiftMonth(issue(c), -1)) },
  { token: "MES_ATUAL", label: "Mês da emissão", group: "Emissão", render: (c) => monthYear(issue(c)) },
  { token: "MES_SEGUINTE", label: "Mês seguinte à emissão", group: "Emissão", render: (c) => monthYear(shiftMonth(issue(c), 1)) },
  { token: "DATA_EMISSAO", label: "Data de emissão", group: "Emissão", render: (c) => ddmmyyyy(issue(c)) },
  { token: "TOMADOR", label: "Nome do cliente", group: "Nota", render: (c) => c.customerName?.trim() || "" },
  {
    token: "VALOR",
    label: "Valor do serviço",
    group: "Nota",
    render: (c) =>
      c.amount && c.amount > 0
        ? c.amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })
        : "",
  },
];

/** Apelidos antigos, mantidos para modelos já salvos. */
const ALIASES: Record<string, string> = { COMPETENCIA: "MES_REFERENCIA" };

const BY_TOKEN = new Map(DESCRIPTION_VARIABLES.map((v) => [v.token, v]));

/**
 * Troca as variáveis pelo valor. Uma variável sem valor ainda (cliente ou valor
 * não preenchidos) fica como está, para aparecer na tela; desconhecidas também.
 */
export function renderServiceDescription(text: string, ctx: DescriptionContext): string {
  return (text || "").replace(/\{([A-Z_]+)\}/g, (match, raw: string) => {
    const variable = BY_TOKEN.get(ALIASES[raw] ?? raw);
    if (!variable) return match;
    const value = variable.render(ctx);
    return value || match;
  });
}

/** Variáveis ainda não resolvidas no texto (para avisar antes de emitir). */
export function unresolvedVariables(text: string): string[] {
  const found = new Set<string>();
  for (const m of (text || "").matchAll(/\{([A-Z_]+)\}/g)) found.add(`{${m[1]}}`);
  return [...found];
}
