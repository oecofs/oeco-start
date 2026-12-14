// Período (um dia, um intervalo ou um mês) e saldo por conta na tela de Transações.
// Funções puras: o saldo inicial vem do banco (account_balances_before) e o
// resto é somado a partir das transações carregadas.

export type Period = { from: string; to: string }; // YYYY-MM-DD, inclusivo

export type BalanceTrx = { date: string; amount: number; bank_account_id: string | null };

export type AccountBalance = { opening: number; income: number; expense: number; closing: number };

const round = (x: number) => Math.round(x * 100) / 100;

function isValidDate(s: string | null): s is string {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function monthPeriod(monthRef: string): Period {
  const [y, m] = monthRef.split("-").map(Number);
  const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${monthRef}-01`, to: `${monthRef}-${String(lastDay).padStart(2, "0")}` };
}

export function parsePeriodParams(de: string | null, ate: string | null): Period | null {
  if (!isValidDate(de) || !isValidDate(ate) || de > ate) return null;
  return { from: de, to: ate };
}

export function monthsInRange(p: Period): string[] {
  const months: string[] = [];
  let [y, m] = p.from.slice(0, 7).split("-").map(Number);
  const end = p.to.slice(0, 7);
  for (;;) {
    const ref = `${y}-${String(m).padStart(2, "0")}`;
    months.push(ref);
    if (ref >= end) break;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months;
}

export function computePeriodBalances(
  openings: Record<string, number>,
  trxs: BalanceTrx[]
): {
  byAccount: Record<string, AccountBalance>;
  total: AccountBalance;
  endOfDay: Record<string, Record<string, number>>;
} {
  const byAccount: Record<string, AccountBalance> = {};
  const endOfDay: Record<string, Record<string, number>> = {};
  for (const [id, opening] of Object.entries(openings)) {
    byAccount[id] = { opening: round(opening), income: 0, expense: 0, closing: round(opening) };
    endOfDay[id] = {};
  }

  const sorted = [...trxs].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  for (const t of sorted) {
    const acc = t.bank_account_id ? byAccount[t.bank_account_id] : undefined;
    if (!acc) continue;
    const amount = Number(t.amount || 0);
    if (amount >= 0) acc.income = round(acc.income + amount);
    else acc.expense = round(acc.expense + amount);
    acc.closing = round(acc.closing + amount);
    endOfDay[t.bank_account_id as string][t.date] = acc.closing;
  }

  const total: AccountBalance = { opening: 0, income: 0, expense: 0, closing: 0 };
  for (const acc of Object.values(byAccount)) {
    total.opening = round(total.opening + acc.opening);
    total.income = round(total.income + acc.income);
    total.expense = round(total.expense + acc.expense);
    total.closing = round(total.closing + acc.closing);
  }

  return { byAccount, total, endOfDay };
}

// Busca em páginas até vir uma página incompleta (o Supabase entrega no máximo 1.000 linhas por vez).
export async function fetchAllTransactionsInRange<T>(
  fetchPage: (from: number, to: number) => Promise<T[]>,
  pageSize = 1000
): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += pageSize) {
    const page = await fetchPage(from, from + pageSize - 1);
    all.push(...page);
    if (page.length < pageSize) return all;
  }
}
