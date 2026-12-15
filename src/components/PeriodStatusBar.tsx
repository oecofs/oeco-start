"use client";

import { useState } from "react";
import type { PeriodState, periodActions } from "@/lib/ledger/periodLock";

type Props = {
  state: PeriodState;
  actions: ReturnType<typeof periodActions>;
  onFinalize: () => void;
  onLock: () => Promise<void>;
  onUnlock: () => Promise<void>;
};

function formatDay(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("pt-BR");
}

// Faixa com o estado do mês: aberto, finalizado (com aviso de alteração) ou bloqueado.
export default function PeriodStatusBar({ state, actions, onFinalize, onLock, onUnlock }: Props) {
  const [busy, setBusy] = useState(false);

  async function run(question: string, action: () => Promise<void>) {
    if (!confirm(question)) return;
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  }

  const buttonClass =
    "w-full sm:w-auto px-4 py-2.5 sm:py-2 min-h-[44px] sm:min-h-0 font-medium rounded-lg transition-colors text-sm whitespace-nowrap disabled:opacity-50";

  if (state.kind === "locked") {
    return (
      <div className="bg-slate-100 border border-slate-300 rounded-lg p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <p className="text-sm text-slate-800 font-semibold">
          🔒 Período bloqueado pela Oeco em {formatDay(state.lockedAt)}
          <span className="block text-xs font-normal text-slate-600">
            Nenhuma transação deste mês pode ser alterada.
          </span>
        </p>
        {actions.showUnlock && (
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              run("Desbloquear este mês? As transações dele voltam a poder ser alteradas.", onUnlock)
            }
            className={`${buttonClass} bg-white border border-slate-400 text-slate-800 hover:bg-slate-50`}
          >
            Desbloquear
          </button>
        )}
      </div>
    );
  }

  if (state.kind === "finalized") {
    return (
      <div className="bg-green-50 border border-green-200 rounded-lg p-4 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="text-sm text-green-800 font-medium min-w-0">
          <p className="break-words">
            ✅ Finalizado{state.finalizedBy ? ` por ${state.finalizedBy}` : ""} em {formatDay(state.finalizedAt)}
          </p>
          {state.changedAfterFinalizeAt && (
            <p className="text-xs text-amber-700 font-semibold mt-1">
              ⚠️ alterado depois de finalizado em {formatDay(state.changedAfterFinalizeAt)}
            </p>
          )}
        </div>
        <div className="flex flex-col sm:flex-row gap-2 w-full sm:w-auto">
          {actions.showFinalize && (
            <button
              type="button"
              onClick={onFinalize}
              className={`${buttonClass} bg-white border border-green-300 text-green-800 hover:bg-green-100`}
            >
              Finalizar de novo
            </button>
          )}
          {actions.showLock && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(
                  "Bloquear este mês? Ninguém (nem você) poderá alterar as transações dele até desbloquear.",
                  onLock
                )
              }
              className={`${buttonClass} bg-slate-800 text-white hover:bg-slate-900`}
            >
              🔒 Bloquear período
            </button>
          )}
        </div>
      </div>
    );
  }

  if (!actions.showFinalize) return null;

  return (
    <div className="bg-green-50 border border-green-200 rounded-lg p-4 flex flex-col sm:flex-row items-center justify-between gap-3">
      <p className="text-sm text-green-700 font-medium">✅ Todas as transações foram conciliadas!</p>
      <button
        type="button"
        onClick={onFinalize}
        className="px-4 py-2 bg-primary text-white font-medium rounded-lg hover:bg-primary-dark transition-colors text-sm whitespace-nowrap"
      >
        Finalizar conciliação
      </button>
    </div>
  );
}
