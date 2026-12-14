import { describe, it, expect } from "vitest";
import {
  buildConfirmLink,
  confirmDestination,
  canGrantRole,
  parseHashSession,
  isLinkType,
} from "../auth-links";

describe("isLinkType", () => {
  it("aceita só convite e recuperação", () => {
    expect(isLinkType("invite")).toBe(true);
    expect(isLinkType("recovery")).toBe(true);
    expect(isLinkType("magiclink")).toBe(false);
    expect(isLinkType("signup")).toBe(false);
    expect(isLinkType(null)).toBe(false);
  });
});

describe("buildConfirmLink", () => {
  it("monta o link do próprio app com token_hash e tipo", () => {
    expect(buildConfirmLink("https://app.oecofs.com/", "abc123", "invite")).toBe(
      "https://app.oecofs.com/auth/confirm?token_hash=abc123&type=invite"
    );
  });

  it("codifica o token", () => {
    expect(buildConfirmLink("https://x.com", "a+b/c", "recovery")).toBe(
      "https://x.com/auth/confirm?token_hash=a%2Bb%2Fc&type=recovery"
    );
  });
});

describe("confirmDestination", () => {
  it("convite e recuperação vão para a tela de criar senha", () => {
    expect(confirmDestination("invite")).toBe("/auth/reset-password?type=invite");
    expect(confirmDestination("recovery")).toBe("/auth/reset-password?type=recovery");
  });

  it("outros tipos vão para o dashboard", () => {
    expect(confirmDestination("signup")).toBe("/dashboard");
    expect(confirmDestination("email")).toBe("/dashboard");
  });
});

describe("canGrantRole", () => {
  it("admin pode convidar admin, operador e leitor", () => {
    expect(canGrantRole("admin", false)).toBe(true);
    expect(canGrantRole("operator", false)).toBe(true);
    expect(canGrantRole("viewer", false)).toBe(true);
  });

  it("só master pode convidar master", () => {
    expect(canGrantRole("master", false)).toBe(false);
    expect(canGrantRole("master", true)).toBe(true);
  });

  it("recusa papéis desconhecidos", () => {
    expect(canGrantRole("superuser", true)).toBe(false);
    expect(canGrantRole("", true)).toBe(false);
  });

  it("recusa cargo que não é texto (ex.: lista ['admin'])", () => {
    expect(canGrantRole(["admin"], true)).toBe(false);
    expect(canGrantRole(undefined, true)).toBe(false);
  });
});

describe("parseHashSession", () => {
  it("lê tokens de links antigos (#access_token=...)", () => {
    expect(
      parseHashSession("#access_token=AT&expires_in=3600&refresh_token=RT&token_type=bearer&type=invite")
    ).toEqual({ access_token: "AT", refresh_token: "RT", type: "invite" });
  });

  it("retorna null quando não há tokens", () => {
    expect(parseHashSession("")).toBeNull();
    expect(parseHashSession("#error=access_denied")).toBeNull();
    expect(parseHashSession("#access_token=AT")).toBeNull();
  });
});
