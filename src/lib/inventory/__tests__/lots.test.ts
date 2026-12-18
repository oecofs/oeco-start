import { test, expect } from "vitest";
import { suggestLot, expiryBucket, groupLotsByExpiry } from "../lots";

const lot = (lot_number: string, expiration_date: string, quantity: number) =>
  ({ id: lot_number, company_id: "c", item_id: "i", lot_number, expiration_date, quantity, unit_cost: 1, created_at: "", updated_at: "" });

test("suggestLot picks earliest expiry with stock, skipping expired", () => {
  const lots = [lot("A", "2027-05-01", 5), lot("B", "2026-12-01", 5), lot("C", "2027-01-10", 0), lot("D", "2027-02-01", 2)];
  expect(suggestLot(lots, "2026-12-18")?.lot_number).toBe("D");
});
test("suggestLot includes expired lots when includeExpired", () => {
  const lots = [lot("A", "2027-05-01", 5), lot("B", "2026-12-01", 5)];
  expect(suggestLot(lots, "2026-12-18", { includeExpired: true })?.lot_number).toBe("B");
});
test("suggestLot returns null when every lot is expired or empty", () => {
  expect(suggestLot([lot("B", "2026-12-01", 5), lot("C", "2027-01-10", 0)], "2026-12-18")).toBeNull();
});
test("a lot expiring today is not expired", () => {
  expect(expiryBucket("2026-12-18", "2026-12-18")).toBe("d30");
});
test("expiryBucket boundaries", () => {
  expect(expiryBucket("2026-12-17", "2026-12-18")).toBe("expired");
  expect(expiryBucket("2027-01-17", "2026-12-18")).toBe("d30");   // +30 days
  expect(expiryBucket("2027-01-18", "2026-12-18")).toBe("d60");   // +31
  expect(expiryBucket("2027-02-16", "2026-12-18")).toBe("d60");   // +60
  expect(expiryBucket("2027-03-18", "2026-12-18")).toBe("d90");   // +90
  expect(expiryBucket("2027-03-19", "2026-12-18")).toBeNull();    // +91
});
test("groupLotsByExpiry ignores empty lots and sorts", () => {
  const g = groupLotsByExpiry([lot("X", "2027-01-05", 1), lot("Y", "2026-12-20", 3), lot("Z", "2026-12-25", 0)], "2026-12-18");
  expect(g.d30.map((l) => l.lot_number)).toEqual(["Y", "X"]);
  expect(g.expired).toEqual([]);
});
