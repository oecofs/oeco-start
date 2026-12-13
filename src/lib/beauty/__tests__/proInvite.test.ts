import { describe, it, expect } from "vitest";
import { validateProfessionalInvite, validateMembershipChange } from "../proInvite";

const base = {
  beautyEnabled: true,
  companyId: "c1",
  professional: { company_id: "c1", user_id: null, is_active: true },
};

describe("validateProfessionalInvite", () => {
  it("recusa quando o módulo Salão está desligado", () => {
    expect(validateProfessionalInvite({ ...base, beautyEnabled: false })).toBe(
      "O módulo Salão não está habilitado nesta empresa."
    );
  });

  it("recusa quando o cadastro não existe", () => {
    expect(validateProfessionalInvite({ ...base, professional: null })).toBe(
      "Escolha o cadastro do profissional."
    );
  });

  it("trata cadastro de outra empresa como inválido", () => {
    expect(
      validateProfessionalInvite({
        ...base,
        professional: { company_id: "outra", user_id: null, is_active: true },
      })
    ).toBe("Escolha o cadastro do profissional.");
  });

  it("recusa cadastro que já tem acesso", () => {
    expect(
      validateProfessionalInvite({
        ...base,
        professional: { company_id: "c1", user_id: "u1", is_active: true },
      })
    ).toBe("Este profissional já tem acesso ao app.");
  });

  it("recusa cadastro inativo", () => {
    expect(
      validateProfessionalInvite({
        ...base,
        professional: { company_id: "c1", user_id: null, is_active: false },
      })
    ).toBe("Este profissional está inativo.");
  });

  it("aceita cadastro válido", () => {
    expect(validateProfessionalInvite(base)).toBeNull();
  });
});

describe("validateMembershipChange", () => {
  it("libera quem não é da equipe", () => {
    expect(validateMembershipChange(null, "professional")).toBeNull();
    expect(validateMembershipChange(null, "operator")).toBeNull();
  });

  it("recusa virar profissional quem já é da equipe", () => {
    expect(validateMembershipChange("operator", "professional")).toMatch(/já faz parte da equipe/);
  });

  it("recusa mudar o papel de quem já é profissional", () => {
    expect(validateMembershipChange("professional", "admin")).toMatch(/já faz parte da equipe/);
    expect(validateMembershipChange("professional", "professional")).toMatch(/já faz parte da equipe/);
  });

  it("não mexe nas outras trocas de papel", () => {
    expect(validateMembershipChange("viewer", "operator")).toBeNull();
  });
});
