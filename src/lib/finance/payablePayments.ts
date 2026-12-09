// Baixas de contas a pagar (migration 053).
// O banco recalcula payables.status / paid_amount / is_manual_paid sozinho
// (trigger recalc_payable); aqui só montamos o saldo para exibir na tela.

export type PayablePaymentKind = "cash" | "discount" | "interest";

export type PayablePayment = {
  id: string;
  payable_id: string;
  kind: PayablePaymentKind;
  amount: number;
  paid_at: string;
  transaction_id: string | null;
  notes: string | null;
  created_at?: string;
};

export const PAYMENT_KIND_LABEL: Record<PayablePaymentKind, string> = {
  cash: "Espécie / fora do extrato",
  discount: "Desconto obtido",
  interest: "Juros / multa",
};

export type PayableBalance = {
  bank: number; // soma das transações do extrato vinculadas
  cash: number; // baixas em espécie
  discount: number;
  interest: number;
  paid: number; // bank + cash
  due: number; // valor da conta + juros
  remaining: number; // due - paid - discount (nunca negativo)
};

const round2 = (n: number) => Math.round(n * 100) / 100;

export function groupPaymentsByPayable(payments: PayablePayment[]): Map<string, PayablePayment[]> {
  const map = new Map<string, PayablePayment[]>();
  for (const p of payments) {
    const list = map.get(p.payable_id);
    if (list) list.push(p);
    else map.set(p.payable_id, [p]);
  }
  return map;
}

/**
 * @param amount   valor original da conta
 * @param paidAmount payables.paid_amount (já calculado pelo banco = banco + espécie)
 * @param payments baixas da conta em payable_payments
 */
export function computePayableBalance(
  amount: number,
  paidAmount: number,
  payments: PayablePayment[] = []
): PayableBalance {
  let cash = 0;
  let discount = 0;
  let interest = 0;
  for (const p of payments) {
    const v = Number(p.amount) || 0;
    if (p.kind === "cash") cash += v;
    else if (p.kind === "discount") discount += v;
    else if (p.kind === "interest") interest += v;
  }
  const paid = Number(paidAmount) || 0;
  const bank = Math.max(0, paid - cash);
  const due = Number(amount) + interest;
  return {
    bank: round2(bank),
    cash: round2(cash),
    discount: round2(discount),
    interest: round2(interest),
    paid: round2(paid),
    due: round2(due),
    remaining: round2(Math.max(0, due - paid - discount)),
  };
}
