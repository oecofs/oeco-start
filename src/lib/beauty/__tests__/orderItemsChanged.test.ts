import { describe, it, expect } from "vitest";
import { orderItemsChanged } from "../orderItemsChanged";

const a = { id: "a", subtotal: 100 };
const b = { id: "b", subtotal: 30 };

describe("orderItemsChanged", () => {
  it("mesmos itens (em outra ordem) não é mudança", () => {
    expect(orderItemsChanged([a, b], [b, a])).toBe(false);
  });
  it("valor vindo como texto do banco não é mudança", () => {
    expect(orderItemsChanged([a], [{ id: "a", subtotal: "100.00" }])).toBe(false);
  });
  it("item novo lançado por outra pessoa é mudança", () => {
    expect(orderItemsChanged([a], [a, b])).toBe(true);
  });
  it("item removido por outra pessoa é mudança", () => {
    expect(orderItemsChanged([a, b], [a])).toBe(true);
  });
  it("item trocado (mesma quantidade) é mudança", () => {
    expect(orderItemsChanged([a], [{ id: "c", subtotal: 100 }])).toBe(true);
  });
  it("valor alterado é mudança", () => {
    expect(orderItemsChanged([a], [{ id: "a", subtotal: 120 }])).toBe(true);
  });
});
