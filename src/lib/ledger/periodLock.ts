// Estado do mês (aberto, finalizado, bloqueado) e quais botões aparecem.
// O bloqueio de verdade fica no banco (migration 067); aqui é só a tela.

export const PERIOD_LOCKED_MESSAGE =
  "Este mês está bloqueado pela Oeco. Peça ao master para desbloquear.";
export const RECORD_LOCKED_MESSAGE =
  "Este cadastro é usado num mês bloqueado pela Oeco. Peça ao master para desbloquear.";

export type PeriodStatusRow = {
  status: string | null;
  finalized_at: string | null;
  finalized_by_email: string | null;
  locked_at: string | null;
  locked_by_email: string | null;
  changed_after_finalize_at: string | null;
};

export type PeriodState = {
  kind: "open" | "finalized" | "locked";
  finalizedAt: string | null;
  finalizedBy: string | null;
  lockedAt: string | null;
  lockedBy: string | null;
  changedAfterFinalizeAt: string | null;
};

export function periodStateFromRow(row: PeriodStatusRow | null): PeriodState {
  const kind: PeriodState["kind"] = row?.locked_at
    ? "locked"
    : row?.status === "sent_to_cfo"
      ? "finalized"
      : "open";
  return {
    kind,
    finalizedAt: row?.finalized_at ?? null,
    finalizedBy: row?.finalized_by_email ?? null,
    lockedAt: row?.locked_at ?? null,
    lockedBy: row?.locked_by_email ?? null,
    changedAfterFinalizeAt: row?.changed_after_finalize_at ?? null,
  };
}

export function periodActions(
  state: PeriodState,
  opts: { isMaster: boolean; allReconciled: boolean; isPeriodMode: boolean }
): { showFinalize: boolean; showLock: boolean; showUnlock: boolean; editable: boolean } {
  const monthMode = !opts.isPeriodMode;
  return {
    showFinalize: state.kind !== "locked" && opts.allReconciled && monthMode,
    showLock: opts.isMaster && state.kind === "finalized" && monthMode,
    showUnlock: opts.isMaster && state.kind === "locked" && monthMode,
    editable: state.kind !== "locked",
  };
}

export function isPeriodLockedError(err: { message?: string } | null | undefined): boolean {
  return !!err?.message?.includes("PERIODO_BLOQUEADO");
}

// Filtro único do registro do mês: sempre empresa + mês (o master vê várias empresas).
export function finalizeLookup(companyId: string, monthRef: string): { company_id: string; month_ref: string } {
  return { company_id: companyId, month_ref: monthRef };
}

// Separa as linhas que caem em mês bloqueado (não podem ser gravadas) das demais.
export function splitByLockedMonths<T extends { month_ref: string }>(
  rows: T[],
  locked: Set<string>
): { allowed: T[]; blocked: T[] } {
  const allowed: T[] = [];
  const blocked: T[] = [];
  for (const r of rows) (locked.has(r.month_ref) ? blocked : allowed).push(r);
  return { allowed, blocked };
}
