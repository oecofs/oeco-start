// Regras do convite de profissional parceiro: o login precisa ser ligado a um
// cadastro (beauty_professionals) da própria empresa, ativo e ainda sem acesso.

export function validateProfessionalInvite(input: {
  beautyEnabled: boolean;
  professional: { company_id: string; user_id: string | null; is_active: boolean } | null;
  companyId: string;
}): string | null {
  if (!input.beautyEnabled) return "O módulo Salão não está habilitado nesta empresa.";
  const pro = input.professional;
  if (!pro || pro.company_id !== input.companyId) return "Escolha o cadastro do profissional.";
  if (pro.user_id) return "Este profissional já tem acesso ao app.";
  if (!pro.is_active) return "Este profissional está inativo.";
  return null;
}

// Quem já é da equipe não troca de/para "professional" pelo convite:
// para mudar, remove da equipe e convida de novo (senão fica ficha ligada com papel errado).
export function validateMembershipChange(
  existingRole: string | null,
  requestedRole: string
): string | null {
  if (!existingRole) return null;
  if (existingRole === "professional" || requestedRole === "professional") {
    return "Esta pessoa já faz parte da equipe. Para mudar o acesso dela, remova-a da equipe e convide de novo.";
  }
  return null;
}
