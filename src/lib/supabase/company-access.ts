import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Confere, no banco, se o usuário logado pode mexer nos dados da empresa.
 * Usa a mesma regra do RLS (has_company_access): membro da empresa ou Master;
 * profissional parceiro ('professional') NÃO tem acesso.
 * Em qualquer erro, responde "não" (falha fechada).
 */
export async function userHasCompanyAccess(
  supabase: SupabaseClient,
  userId: string,
  companyId: unknown
): Promise<boolean> {
  if (typeof companyId !== "string" || companyId.trim() === "") return false;

  const { data, error } = await supabase.rpc("has_company_access", {
    p_user_id: userId,
    p_company_id: companyId,
  });

  if (error) {
    console.error("Erro ao conferir acesso à empresa:", error.message);
    return false;
  }
  return data === true;
}
