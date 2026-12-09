/**
 * Substituição de NFS-e (grupo "subst" da DPS). A nova nota aponta para a chave
 * da nota errada; quando ela é autorizada, a Sefin cancela a original.
 * Sem dependências de servidor: usado também na tela de emissão.
 */

export const SUBSTITUTION_REASONS: { code: string; label: string }[] = [
  { code: "99", label: "Outros (erro na emissão, dados incorretos...)" },
  { code: "01", label: "Desenquadramento de NFS-e do Simples Nacional" },
  { code: "02", label: "Enquadramento de NFS-e no Simples Nacional" },
  { code: "03", label: "Inclusão retroativa de imunidade/isenção" },
  { code: "04", label: "Exclusão retroativa de imunidade/isenção" },
  { code: "05", label: "Rejeição da NFS-e pelo tomador ou intermediário" },
];

export interface SubstitutionInput {
  /** Chave de acesso (50 dígitos) da NFS-e substituída. */
  accessKey: string;
  /** cMotivo: 01 a 05 ou 99. */
  reasonCode: string;
  /** xMotivo: 15 a 255 caracteres; obrigatório com o motivo 99. */
  reason?: string | null;
}

export function validateSubstitution(input: SubstitutionInput): string[] {
  const errors: string[] = [];
  if (!/^\d{50}$/.test(input.accessKey || "")) errors.push("Chave de acesso da nota substituída inválida.");
  if (!SUBSTITUTION_REASONS.some((r) => r.code === input.reasonCode)) errors.push("Motivo da substituição inválido.");
  const reason = (input.reason || "").trim();
  if (input.reasonCode === "99" && reason.length < 15) {
    errors.push("Descreva o motivo da substituição (mínimo de 15 caracteres).");
  } else if (reason && (reason.length < 15 || reason.length > 255)) {
    errors.push("A descrição do motivo deve ter entre 15 e 255 caracteres.");
  }
  return errors;
}
