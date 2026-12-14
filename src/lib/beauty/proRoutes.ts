// Rotas do profissional parceiro: ele só enxerga a própria área em /beauty/pro.

export const PRO_HOME = "/beauty/pro/agenda";

export const PRO_NAV_ITEMS: { href: string; label: string; icon: string }[] = [
  { href: "/beauty/pro/agenda", label: "Minha agenda", icon: "📅" },
  { href: "/beauty/pro/comandas", label: "Minhas comandas", icon: "📝" },
  { href: "/beauty/pro/extrato", label: "Meu extrato", icon: "💈" },
];

function isSameOrChild(pathname: string, base: string) {
  return pathname === base || pathname.startsWith(base + "/");
}

export function isProAllowedPath(pathname: string): boolean {
  return (
    isSameOrChild(pathname, "/beauty/pro") ||
    pathname === "/login" ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/agendar/")
  );
}
