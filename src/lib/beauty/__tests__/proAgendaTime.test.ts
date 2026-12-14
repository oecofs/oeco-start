import { describe, it, expect } from "vitest";
import { addDaysYmd, dayRangeIso, saoPauloParts, saoPauloToday, spToIso } from "../proAgendaTime";

describe("proAgendaTime", () => {
  it("hoje em São Paulo não vira o dia antes da hora (02:00 UTC ainda é ontem)", () => {
    expect(saoPauloToday(new Date("2026-12-12T02:00:00Z"))).toBe("2026-12-11");
    expect(saoPauloToday(new Date("2026-12-12T03:00:00Z"))).toBe("2026-12-12");
  });
  it("soma dias atravessando mês e ano", () => {
    expect(addDaysYmd("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDaysYmd("2026-03-01", -1)).toBe("2026-02-28");
  });
  it("o dia vai de 00:00 a 00:00 do dia seguinte, em UTC-3", () => {
    expect(dayRangeIso("2026-12-31")).toEqual({
      from: "2026-12-31T00:00:00-03:00",
      to: "2027-01-01T00:00:00-03:00",
    });
  });
  it("ida e volta entre data/hora de São Paulo e o horário ISO", () => {
    const iso = spToIso("2026-12-11", "09:30");
    expect(new Date(iso).toISOString()).toBe("2026-12-11T12:30:00.000Z");
    expect(saoPauloParts(iso)).toEqual({ date: "2026-12-11", time: "09:30" });
  });
  it("meia-noite aparece como 00:00, não 24:00", () => {
    expect(saoPauloParts("2026-12-11T03:00:00Z")).toEqual({ date: "2026-12-11", time: "00:00" });
  });
});
