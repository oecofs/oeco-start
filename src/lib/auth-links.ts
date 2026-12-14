// Regras puras dos links de convite e de recuperação de senha.

export type LinkType = "invite" | "recovery";

// Só aceitamos links de convite e de recuperação de senha.
export function isLinkType(type: unknown): type is LinkType {
  return type === "invite" || type === "recovery";
}

// Link do próprio app (não o do Supabase): abre /auth/confirm, que valida o
// token no navegador. Funciona em qualquer aparelho, sem depender de cookie.
export function buildConfirmLink(appUrl: string, hashedToken: string, type: LinkType): string {
  const base = appUrl.replace(/\/$/, "");
  return `${base}/auth/confirm?token_hash=${encodeURIComponent(hashedToken)}&type=${type}`;
}

// Para onde ir depois que o link for validado.
export function confirmDestination(type: string): string {
  if (type === "invite" || type === "recovery") {
    return `/auth/reset-password?type=${type}`;
  }
  return "/dashboard";
}

const ROLES = ["master", "admin", "operator", "viewer", "professional"];

// Quem convida só pode dar papéis conhecidos; "master" só quem já é master.
export function canGrantRole(role: unknown, inviterIsMaster: boolean): boolean {
  if (typeof role !== "string" || !ROLES.includes(role)) return false;
  if (role === "master") return inviterIsMaster;
  return true;
}

// Links antigos do Supabase chegam com a sessão no "#" da URL.
export function parseHashSession(
  hash: string
): { access_token: string; refresh_token: string; type: string | null } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ""));
  const access_token = params.get("access_token");
  const refresh_token = params.get("refresh_token");
  if (!access_token || !refresh_token) return null;
  return { access_token, refresh_token, type: params.get("type") };
}
