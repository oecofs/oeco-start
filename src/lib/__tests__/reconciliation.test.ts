import { describe, it, expect } from "vitest";
import { isReconciled, type CategoryNode } from "../reconciliation";

const cats: CategoryNode[] = [
  { id: "a", parent_id: null }, // Aluguel (categoria-pai)
  { id: "s", parent_id: "a" }, // Sala (subcategoria de Aluguel)
  { id: "t", parent_id: null }, // Tarifas (sem filhas)
];

describe("isReconciled", () => {
  it("sem categoria → pendente", () => expect(isReconciled({ category_id: null }, cats)).toBe(false));
  it("categoria-pai com filhas → pendente", () => expect(isReconciled({ category_id: "a" }, cats)).toBe(false));
  it("subcategoria → conciliada", () => expect(isReconciled({ category_id: "s" }, cats)).toBe(true));
  it("categoria sem filhas → conciliada", () => expect(isReconciled({ category_id: "t" }, cats)).toBe(true));
  it("transferência sem categoria → conciliada", () =>
    expect(isReconciled({ category_id: null, is_internal_transfer: true }, cats)).toBe(true));
  it("categoria desconhecida → pendente", () => expect(isReconciled({ category_id: "zz" }, cats)).toBe(false));
});
