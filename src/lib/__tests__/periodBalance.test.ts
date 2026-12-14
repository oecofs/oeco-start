import { describe, it, expect } from "vitest";
import {
  monthPeriod,
  parsePeriodParams,
  monthsInRange,
  computePeriodBalances,
  fetchAllTransactionsInRange,
} from "../ledger/periodBalance";

describe("monthPeriod", () => {
  it("monthPeriod handles February and leap years", () => {
    expect(monthPeriod("2026-02")).toEqual({ from: "2026-02-01", to: "2026-02-28" });
    expect(monthPeriod("2028-02")).toEqual({ from: "2028-02-01", to: "2028-02-29" });
    expect(monthPeriod("2026-12")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
  });
});

describe("parsePeriodParams", () => {
  it("parsePeriodParams accepts one day", () => {
    expect(parsePeriodParams("2026-12-03", "2026-12-03")).toEqual({ from: "2026-12-03", to: "2026-12-03" });
  });

  it("parsePeriodParams rejects inverted or invalid dates", () => {
    expect(parsePeriodParams("2026-12-10", "2026-12-01")).toBeNull();
    expect(parsePeriodParams("2026-13-01", "2026-12-01")).toBeNull();
    expect(parsePeriodParams("2026-02-30", "2026-03-01")).toBeNull();
    expect(parsePeriodParams(null, "2026-12-01")).toBeNull();
    expect(parsePeriodParams("2026-12-01", null)).toBeNull();
    expect(parsePeriodParams("ontem", "hoje")).toBeNull();
  });
});

describe("monthsInRange", () => {
  it("monthsInRange spans months and years", () => {
    expect(monthsInRange({ from: "2026-11-25", to: "2027-01-05" })).toEqual(["2026-11", "2026-12", "2027-01"]);
    expect(monthsInRange({ from: "2026-12-03", to: "2026-12-03" })).toEqual(["2026-12"]);
  });
});

describe("computePeriodBalances", () => {
  it("computes opening, income, expense and closing per account and total", () => {
    const r = computePeriodBalances({ A: 1000, B: 50 }, [
      { date: "2026-12-01", amount: 500, bank_account_id: "A" },
      { date: "2026-12-02", amount: -200, bank_account_id: "A" },
    ]);
    expect(r.byAccount.A).toEqual({ opening: 1000, income: 500, expense: -200, closing: 1300 });
    expect(r.byAccount.B).toEqual({ opening: 50, income: 0, expense: 0, closing: 50 });
    expect(r.total).toEqual({ opening: 1050, income: 500, expense: -200, closing: 1350 });
  });

  it("endOfDay accumulates across days in date order regardless of input order", () => {
    const r = computePeriodBalances({ A: 100 }, [
      { date: "2026-12-03", amount: -30, bank_account_id: "A" },
      { date: "2026-12-01", amount: 10, bank_account_id: "A" },
      { date: "2026-12-01", amount: 5, bank_account_id: "A" },
    ]);
    expect(r.endOfDay.A).toEqual({ "2026-12-01": 115, "2026-12-03": 85 });
  });

  it("skips days without movement", () => {
    const r = computePeriodBalances({ A: 0 }, [
      { date: "2026-12-01", amount: 1, bank_account_id: "A" },
      { date: "2026-12-03", amount: 1, bank_account_id: "A" },
    ]);
    expect(Object.keys(r.endOfDay.A)).toEqual(["2026-12-01", "2026-12-03"]);
  });

  it("internal transfers count like any amount", () => {
    const r = computePeriodBalances({ A: 1000, B: 0 }, [
      { date: "2026-12-01", amount: -400, bank_account_id: "A" },
      { date: "2026-12-01", amount: 400, bank_account_id: "B" },
    ]);
    expect(r.byAccount.A.closing).toBe(600);
    expect(r.byAccount.B.closing).toBe(400);
    expect(r.total.closing).toBe(1000);
  });

  it("ignores transactions of accounts not in openings and avoids float drift", () => {
    const r = computePeriodBalances({ A: 0.1 }, [
      { date: "2026-12-01", amount: 0.2, bank_account_id: "A" },
      { date: "2026-12-01", amount: 999, bank_account_id: "X" },
      { date: "2026-12-01", amount: 999, bank_account_id: null },
    ]);
    expect(r.byAccount.A.closing).toBe(0.3);
    expect(r.byAccount.X).toBeUndefined();
    expect(r.total.closing).toBe(0.3);
  });
});

describe("fetchAllTransactionsInRange", () => {
  it("fetchAllTransactionsInRange pages until a short page", async () => {
    const calls: Array<[number, number]> = [];
    const sizes = [1000, 1000, 3];
    const rows = await fetchAllTransactionsInRange(async (from, to) => {
      calls.push([from, to]);
      return Array(sizes[calls.length - 1]).fill(0);
    });
    expect(rows).toHaveLength(2003);
    expect(calls).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
});
