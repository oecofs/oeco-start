import { describe, it, expect } from "vitest";
import { isProAllowedPath, PRO_HOME, PRO_NAV_ITEMS } from "../proRoutes";

describe("isProAllowedPath", () => {
  it("libera a área do profissional", () => {
    expect(isProAllowedPath("/beauty/pro/agenda")).toBe(true);
    expect(isProAllowedPath("/beauty/pro")).toBe(true);
  });
  it("libera rotas públicas e de login", () => {
    expect(isProAllowedPath("/agendar/abc")).toBe(true);
    expect(isProAllowedPath("/login")).toBe(true);
    expect(isProAllowedPath("/auth/reset-password")).toBe(true);
  });
  it("bloqueia o resto do sistema", () => {
    expect(isProAllowedPath("/beauty/agenda")).toBe(false);
    expect(isProAllowedPath("/dashboard")).toBe(false);
    expect(isProAllowedPath("/receivables")).toBe(false);
  });
  it("não confunde prefixos parecidos", () => {
    expect(isProAllowedPath("/beauty/profissionais")).toBe(false);
    expect(isProAllowedPath("/beauty/pro-x")).toBe(false);
    expect(isProAllowedPath("/loginx")).toBe(false);
    expect(isProAllowedPath("/agendar")).toBe(false);
  });
  it("a página inicial e o menu apontam para a área do profissional", () => {
    expect(PRO_HOME).toBe("/beauty/pro/agenda");
    expect(PRO_NAV_ITEMS.map((i) => i.href)).toEqual([
      "/beauty/pro/agenda",
      "/beauty/pro/comandas",
      "/beauty/pro/extrato",
    ]);
  });
});
