import { describe, it, expect } from "vitest";
import { resolveCommissionPct } from "../commission";

describe("resolveCommissionPct", () => {
  it("usa a % do serviço quando preenchida", () => expect(resolveCommissionPct(30, 60)).toBe(30));
  it("zero no serviço conta como preenchido", () => expect(resolveCommissionPct(0, 60)).toBe(0));
  it("sem % no serviço usa a do profissional", () => expect(resolveCommissionPct(null, 60)).toBe(60));
  it("sem nenhuma usa 50", () => expect(resolveCommissionPct(undefined, null)).toBe(50));
});
