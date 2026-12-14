import { describe, it, expect } from "vitest";
import {
  periodStateFromRow,
  periodActions,
  isPeriodLockedError,
  finalizeLookup,
  splitByLockedMonths,
  PERIOD_LOCKED_MESSAGE,
  RECORD_LOCKED_MESSAGE,
  type PeriodStatusRow,
} from "../ledger/periodLock";

const row = (over: Partial<PeriodStatusRow>): PeriodStatusRow => ({
  status: null,
  finalized_at: null,
  finalized_by_email: null,
  locked_at: null,
  locked_by_email: null,
  changed_after_finalize_at: null,
  ...over,
});

const finalizado = periodStateFromRow(
  row({ status: "sent_to_cfo", finalized_at: "2026-10-01T10:00:00Z", finalized_by_email: "a@b.com" })
);
const bloqueado = periodStateFromRow(
  row({ status: "sent_to_cfo", locked_at: "2026-10-02T10:00:00Z", locked_by_email: "m@b.com" })
);
const aberto = periodStateFromRow(null);

describe("periodStateFromRow", () => {
  it("estado vazio e aberto", () => {
    expect(aberto.kind).toBe("open");
    expect(periodStateFromRow(row({ status: "in_progress" })).kind).toBe("open");
  });

  it("sent_to_cfo e finalizado", () => {
    expect(finalizado.kind).toBe("finalized");
    expect(finalizado.finalizedBy).toBe("a@b.com");
    expect(finalizado.finalizedAt).toBe("2026-10-01T10:00:00Z");
  });

  it("locked_at vence status", () => {
    expect(bloqueado.kind).toBe("locked");
    expect(bloqueado.lockedBy).toBe("m@b.com");
    expect(periodStateFromRow(row({ status: "in_progress", locked_at: "2026-10-02T10:00:00Z" })).kind).toBe("locked");
  });
});

describe("periodActions", () => {
  const base = { isMaster: false, allReconciled: true, isPeriodMode: false };

  it("master ve Bloquear so com finalizado", () => {
    expect(periodActions(finalizado, { ...base, isMaster: true }).showLock).toBe(true);
    expect(periodActions(aberto, { ...base, isMaster: true }).showLock).toBe(false);
    expect(periodActions(bloqueado, { ...base, isMaster: true }).showLock).toBe(false);
    expect(periodActions(bloqueado, { ...base, isMaster: true }).showUnlock).toBe(true);
  });

  it("cliente nunca ve Bloquear nem Desbloquear", () => {
    for (const s of [aberto, finalizado, bloqueado]) {
      const a = periodActions(s, base);
      expect(a.showLock).toBe(false);
      expect(a.showUnlock).toBe(false);
    }
  });

  it("mes bloqueado nao e editavel e nao mostra Finalizar", () => {
    const a = periodActions(bloqueado, { ...base, isMaster: true });
    expect(a.editable).toBe(false);
    expect(a.showFinalize).toBe(false);
    expect(periodActions(finalizado, base).editable).toBe(true);
    expect(periodActions(finalizado, base).showFinalize).toBe(true);
    expect(periodActions(aberto, { ...base, allReconciled: false }).showFinalize).toBe(false);
  });

  it("modo periodo esconde os tres botoes", () => {
    for (const s of [aberto, finalizado, bloqueado]) {
      const a = periodActions(s, { isMaster: true, allReconciled: true, isPeriodMode: true });
      expect(a.showFinalize).toBe(false);
      expect(a.showLock).toBe(false);
      expect(a.showUnlock).toBe(false);
    }
  });
});

describe("isPeriodLockedError", () => {
  it("isPeriodLockedError reconhece a mensagem do banco", () => {
    expect(isPeriodLockedError({ message: "PERIODO_BLOQUEADO" })).toBe(true);
    expect(isPeriodLockedError({ message: "outra coisa" })).toBe(false);
    expect(isPeriodLockedError(null)).toBe(false);
    expect(isPeriodLockedError(undefined)).toBe(false);
  });
});

describe("mensagens", () => {
  it("textos exatos", () => {
    expect(PERIOD_LOCKED_MESSAGE).toBe("Este mês está bloqueado pela Oeco. Peça ao master para desbloquear.");
    expect(RECORD_LOCKED_MESSAGE).toBe("Este cadastro é usado num mês bloqueado pela Oeco. Peça ao master para desbloquear.");
  });
});

describe("finalizeLookup", () => {
  it("finalizeLookup filtra por empresa", () => {
    expect(finalizeLookup("c1", "2026-07")).toEqual({ company_id: "c1", month_ref: "2026-07" });
  });
});

describe("splitByLockedMonths", () => {
  it("splitByLockedMonths separa os meses bloqueados", () => {
    const rows = [
      { month_ref: "2026-06", id: "a" },
      { month_ref: "2026-07", id: "b" },
      { month_ref: "2026-06", id: "c" },
    ];
    const { allowed, blocked } = splitByLockedMonths(rows, new Set(["2026-06"]));
    expect(allowed.map((r) => r.id)).toEqual(["b"]);
    expect(blocked.map((r) => r.id)).toEqual(["a", "c"]);
  });
});
