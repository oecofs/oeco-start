"use client";

import type { AccountBalance } from "@/lib/ledger/periodBalance";

const brl = (n: number) => new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(n);

function Card({ title, b, highlight }: { title: string; b: AccountBalance; highlight?: boolean }) {
  return (
    <div className={`rounded-xl border p-3 shadow-xs ${highlight ? "bg-slate-50 border-slate-300" : "bg-white border-gray-200"}`}>
      <p className="text-xs font-bold text-gray-800 truncate mb-2" title={title}>
        {highlight ? "Σ " : "🏦 "}
        {title}
      </p>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
        <dt className="text-gray-500">Saldo inicial</dt>
        <dd className="text-right font-semibold text-gray-800">{brl(b.opening)}</dd>
        <dt className="text-gray-500">Entradas</dt>
        <dd className="text-right font-semibold text-green-600">{brl(b.income)}</dd>
        <dt className="text-gray-500">Saídas</dt>
        <dd className="text-right font-semibold text-red-600">{brl(b.expense)}</dd>
        <dt className="text-gray-700 font-bold border-t border-gray-100 pt-1">Saldo final</dt>
        <dd className={`text-right font-extrabold border-t border-gray-100 pt-1 ${b.closing < 0 ? "text-red-600" : "text-gray-900"}`}>
          {brl(b.closing)}
        </dd>
      </dl>
    </div>
  );
}

// Quadros de saldo do período por conta marcada (+ Total quando há mais de uma).
export default function PeriodBalanceCards({
  accounts,
  byAccount,
  total,
}: {
  accounts: { id: string; name: string }[];
  byAccount: Record<string, AccountBalance> | null; // null = não foi possível calcular
  total: AccountBalance | null;
}) {
  if (!byAccount) {
    return (
      <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-800">
        Não foi possível calcular o saldo agora. Recarregue a página para tentar de novo.
      </div>
    );
  }
  const shown = accounts.filter((a) => byAccount[a.id]);
  if (shown.length === 0) return null;
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {shown.map((a) => (
        <Card key={a.id} title={a.name} b={byAccount[a.id]} />
      ))}
      {total && <Card title="Total das contas" b={total} highlight />}
    </div>
  );
}
