"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { getWhiteLabelConfig } from "@/lib/whitelabel";
import CompanySwitcher from "@/components/CompanySwitcher";
import { useCompany } from "@/contexts/CompanyContext";
import { createClient } from "@/lib/supabase/client";
import { PRO_NAV_ITEMS } from "@/lib/beauty/proRoutes";

const SIDEBAR_STORAGE_KEY = "oeco.sidebar.collapsed";

export default function Navigation({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const wl = getWhiteLabelConfig();
  const supabase = createClient();
  const { selectedCompany, isModuleAccessible, isMaster, impersonatedUser, stopImpersonating } =
    useCompany();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [needsPasswordSet, setNeedsPasswordSet] = useState(false);

  async function handleLogout() {
    await supabase.auth.signOut();
    window.location.href = "/login";
  }

  // Barra lateral do desktop: expandida (ícones + nomes) ou recolhida (só ícones).
  // A escolha fica salva neste navegador.
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [sidebarReady, setSidebarReady] = useState(false);

  useEffect(() => {
    try {
      setIsCollapsed(window.localStorage.getItem(SIDEBAR_STORAGE_KEY) === "1");
    } catch {
      // localStorage indisponível (modo privado restrito): fica expandida
    }
    // Só liga a animação depois de aplicar a preferência salva (evita "piscar" ao carregar)
    const t = window.setTimeout(() => setSidebarReady(true), 50);
    return () => window.clearTimeout(t);
  }, []);

  function toggleSidebar() {
    setIsCollapsed((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignora
      }
      return next;
    });
  }

  function isActiveRoute(href: string) {
    return pathname === href || pathname.startsWith(href + "/");
  }

  // Verifica se o usuário atual precisa cadastrar sua senha (ex: usuário recém convidado)
  useEffect(() => {
    async function checkPasswordStatus() {
      try {
        const {
          data: { user },
        } = await supabase.auth.getUser();
        if (user?.user_metadata?.must_set_password) {
          setNeedsPasswordSet(true);
        } else {
          setNeedsPasswordSet(false);
        }
      } catch (e) {
        // Ignora silenciosamente
      }
    }
    checkPasswordStatus();
  }, [supabase, pathname]);

  const isObrasOnly = selectedCompany?.segment === "obras_only";

  // Se a empresa ativa for estritamente "Obras Only", bloqueia e redireciona qualquer tentativa de acessar o financeiro geral
  useEffect(() => {
    if (isObrasOnly && !pathname.startsWith("/obras")) {
      router.replace("/obras");
    }
  }, [isObrasOnly, pathname, router]);

  // Fecha o menu mobile automaticamente ao trocar de rota
  useEffect(() => {
    setIsMobileMenuOpen(false);
  }, [pathname]);

  // O papel vale por empresa: ao trocar para outra empresa dele, o menu completo volta
  const isProfessional = selectedCompany?.role === "professional";

  const fullNavItems = [
    { href: "/dashboard", label: "Dashboard", icon: "📊" },
    ...(isModuleAccessible("transactions")
      ? [{ href: "/transactions", label: "Transações", icon: "📋" }]
      : []),
    ...(isModuleAccessible("payables")
      ? [{ href: "/payables", label: "A Pagar", icon: "💸" }]
      : []),
    ...(isModuleAccessible("receivables")
      ? [{ href: "/receivables", label: "Recebíveis", icon: "💰" }]
      : []),
    ...(isModuleAccessible("invoices")
      ? [{ href: "/invoices", label: "Notas Fiscais", icon: "🧾" }]
      : []),
    ...(isModuleAccessible("cards")
      ? [{ href: "/cards", label: "Cartões", icon: "💳" }]
      : []),
    ...(isModuleAccessible("inventory")
      ? [{ href: "/inventory", label: "Estoque", icon: "📦" }]
      : []),
    ...(isModuleAccessible("beauty")
      ? [
          { href: "/beauty/agenda", label: "Agenda Salão", icon: "✂️" },
          { href: "/beauty/comandas", label: "Comandas", icon: "📝" },
          { href: "/beauty/comissoes", label: "Comissões", icon: "💈" },
          { href: "/beauty/crm", label: "CRM Clientes", icon: "📇" },
          { href: "/beauty/calculadora", label: "Precificação", icon: "🧮" },
        ]
      : []),
    ...(isModuleAccessible("obras")
      ? [{ href: "/obras", label: "Obras", icon: "🏗️" }]
      : []),
    ...(isModuleAccessible("legal_cases")
      ? [{ href: "/legal-cases", label: "Processos", icon: "⚖️" }]
      : []),
    ...(isModuleAccessible("reports")
      ? [{ href: "/reports", label: "Relatórios", icon: "📑" }]
      : []),
    ...(isModuleAccessible("kpis")
      ? [{ href: "/kpis", label: "KPIs", icon: "🎯" }]
      : []),
    { href: "/settings", label: "Configurações", icon: "⚙️" },
  ];

  // Profissional parceiro vê só a própria área
  const navItems = isProfessional ? PRO_NAV_ITEMS : fullNavItems;

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      {/* BANNER DE PERSONIFICAÇÃO DE USUÁRIO (IMPERSONATE) */}
      {impersonatedUser && (
        <div className="sticky top-0 z-50 bg-gradient-to-r from-amber-600 via-amber-700 to-amber-800 text-white px-4 py-2.5 shadow-md flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2 font-medium">
            <span className="text-base animate-pulse">👁️</span>
            <span>
              <strong>Modo de Visualização Ativo:</strong> Você está vendo o sistema como{" "}
              <span className="font-bold underline decoration-white/50">{impersonatedUser.email}</span> (
              {impersonatedUser.role === "admin"
                ? "Administrador"
                : impersonatedUser.role === "operator"
                ? "Operador Financeiro"
                : impersonatedUser.role === "professional"
                ? "Profissional parceiro"
                : "Visualizador (Leitura)"}
              )
            </span>
          </div>
          <button
            type="button"
            onClick={stopImpersonating}
            className="px-3.5 py-1.5 bg-white text-amber-900 hover:bg-amber-50 font-bold rounded-xl shadow-xs transition-all text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            <span>✕</span> Sair da Visualização (Voltar para Master)
          </button>
        </div>
      )}

      {/* BANNER DE AVISO: SENHA NÃO DEFINIDA (USUÁRIO CONVIDADO) */}
      {needsPasswordSet && (
        <div className="sticky top-0 z-50 bg-gradient-to-r from-amber-500 to-amber-600 text-white px-4 py-2.5 shadow-sm flex flex-col sm:flex-row items-center justify-between gap-2.5 text-xs">
          <div className="flex items-center gap-2 font-medium">
            <span className="text-base">🔑</span>
            <span>
              <strong>Atenção:</strong> Você ainda não criou sua senha de acesso. Defina-a para poder entrar novamente no futuro sem depender do link de convite.
            </span>
          </div>
          <Link
            href="/auth/reset-password?type=invite"
            className="px-3.5 py-1.5 bg-white text-amber-900 hover:bg-amber-50 font-bold rounded-xl shadow-xs transition-all text-xs flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
          >
            Criar Minha Senha Agora →
          </Link>
        </div>
      )}
      {/* TOP BAR NO MOBILE COM BOTÃO HAMBÚRGUER */}
      <header className="md:hidden sticky top-0 left-0 right-0 bg-white border-b border-gray-200 px-3 py-2.5 flex items-center justify-between gap-2.5 z-40 print:hidden shadow-xs">
        <div className="flex items-center gap-2">
          {/* Botão Hambúrguer para abrir a Gaveta Lateral */}
          <button
            type="button"
            onClick={() => setIsMobileMenuOpen(true)}
            aria-label="Abrir menu de navegação"
            className="w-9 h-9 rounded-xl flex items-center justify-center text-gray-700 bg-slate-100 hover:bg-slate-200 active:scale-95 transition-all text-lg cursor-pointer"
          >
            ☰
          </button>

          {wl.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={wl.logoUrl} alt={wl.appName} className="h-6 object-contain" />
          ) : (
            <span className="text-base font-bold text-primary truncate max-w-[110px]">{wl.appName}</span>
          )}
        </div>

        <div className="w-48 max-w-[55%]">
          <CompanySwitcher />
        </div>
      </header>

      {/* DRAWER / BARRA LATERAL DESLIZANTE NO MOBILE */}
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-50 backdrop-blur-xs md:hidden animate-in fade-in duration-200"
          onClick={() => setIsMobileMenuOpen(false)}
        >
          <div
            className="fixed inset-y-0 left-0 w-72 max-w-[82vw] bg-white z-50 flex flex-col shadow-2xl animate-in slide-in-from-left duration-250"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Topo do Drawer */}
            <div className="p-4 border-b border-gray-100 flex items-center justify-between bg-slate-50/70">
              <div className="flex items-center gap-2">
                {wl.logoUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={wl.logoUrl} alt={wl.appName} className="h-7 object-contain" />
                ) : (
                  <span className="text-lg font-bold text-primary">{wl.appName}</span>
                )}
              </div>

              <button
                type="button"
                onClick={() => setIsMobileMenuOpen(false)}
                className="w-8 h-8 rounded-lg flex items-center justify-center text-gray-500 hover:text-gray-900 bg-white border border-gray-200 font-bold text-sm cursor-pointer"
                aria-label="Fechar menu"
              >
                ✕
              </button>
            </div>

            {/* Empresa Ativa no Topo da Gaveta */}
            <div className="p-3 border-b border-gray-100 bg-slate-50/40">
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block mb-1">
                Empresa Ativa
              </span>
              <div className="text-xs font-bold text-gray-800 truncate">
                🏢 {selectedCompany?.name || "Nenhuma empresa"}
              </div>
            </div>

            {/* Lista Vertical com Todos os Módulos Habilitados */}
            <nav className="flex-1 overflow-y-auto p-3 space-y-1 overscroll-contain">
              <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 px-3 py-1.5 block">
                Módulos do Sistema
              </span>

              {navItems.map((item) => {
                const isActive = isActiveRoute(item.href);
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    onClick={() => setIsMobileMenuOpen(false)}
                    className={`flex items-center gap-3 px-3.5 py-3 rounded-xl text-sm font-semibold transition-all ${
                      isActive
                        ? "bg-primary text-white shadow-xs"
                        : "text-gray-700 hover:bg-slate-100"
                    }`}
                  >
                    <span className="text-xl">{item.icon}</span>
                    <span className="flex-1">{item.label}</span>
                    {isActive && <span className="text-xs">●</span>}
                  </Link>
                );
              })}
            </nav>

            <div className="px-3 pb-3">
              <button
                type="button"
                onClick={handleLogout}
                className="w-full flex items-center gap-3 px-3.5 py-3 min-h-[44px] rounded-xl text-sm font-semibold text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
              >
                <span className="text-xl">🚪</span>
                <span className="flex-1 text-left">Sair da conta</span>
              </button>
            </div>

            {/* Rodapé da Gaveta */}
            <div className="p-3.5 border-t border-gray-100 bg-slate-50/80 flex items-center justify-between text-xs text-gray-500">
              <span className="text-[11px]">OECO Sistema Financeiro</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                v1.2 Online
              </span>
            </div>
          </div>
        </div>
      )}

      {/* SIDEBAR DESKTOP — expandida (ícones + nomes) ou recolhida (só ícones) */}
      <aside
        className={`hidden md:flex fixed left-0 top-0 h-full bg-white border-r border-gray-200 flex-col z-40 print:hidden ${
          sidebarReady ? "transition-[width] duration-200" : ""
        } ${isCollapsed ? "w-16" : "w-64"}`}
      >
        {/* Botão flutuante na borda: cada clique expande ou recolhe a barra */}
        <button
          type="button"
          onClick={toggleSidebar}
          aria-label={isCollapsed ? "Expandir menu" : "Recolher menu"}
          title={isCollapsed ? "Expandir menu" : "Recolher menu (deixar só os ícones)"}
          className="absolute -right-3.5 top-[50px] z-50 w-7 h-7 rounded-full bg-white border border-gray-300 shadow-sm text-gray-600 hover:text-white hover:bg-primary hover:border-primary flex items-center justify-center text-sm font-bold cursor-pointer transition-colors"
        >
          {isCollapsed ? "»" : "«"}
        </button>

        {/* Logo / Nome no topo da sidebar */}
        <div
          className={`h-16 flex items-center border-b border-gray-200 ${
            isCollapsed ? "justify-center px-2" : "px-6"
          }`}
        >
          {isCollapsed ? (
            <span
              className="w-9 h-9 rounded-xl bg-primary text-white flex items-center justify-center text-sm font-black"
              title={wl.appName}
            >
              {wl.appName.charAt(0).toUpperCase()}
            </span>
          ) : wl.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={wl.logoUrl}
              alt={wl.appName}
              className="h-8 object-contain"
            />
          ) : (
            <span className="text-lg font-bold text-primary truncate">{wl.appName}</span>
          )}
        </div>

        {/* Seletor de Empresa (Multi-Tenancy) — recolhida, vira um ícone que expande a barra */}
        {isCollapsed ? (
          <div className="p-2 border-b border-gray-100 bg-slate-50/50 flex justify-center">
            <button
              type="button"
              onClick={toggleSidebar}
              title={`Empresa ativa: ${selectedCompany?.name || "nenhuma"} — clique para trocar`}
              aria-label="Trocar empresa ativa"
              className="w-10 h-10 rounded-xl hover:bg-slate-100 flex items-center justify-center text-lg cursor-pointer"
            >
              🏢
            </button>
          </div>
        ) : (
          <div className="p-3 border-b border-gray-100 bg-slate-50/50">
            <CompanySwitcher />
          </div>
        )}

        <nav className="flex-1 py-3 overflow-y-auto overflow-x-hidden">
          {navItems.map((item) => {
            const isActive = isActiveRoute(item.href);
            return (
              <Link
                key={item.href}
                href={item.href}
                title={isCollapsed ? item.label : undefined}
                aria-label={item.label}
                className={`relative flex items-center mx-2 py-2.5 rounded-xl text-sm transition-all duration-150 ${
                  isCollapsed ? "justify-center" : "gap-3 px-5"
                } ${
                  isActive
                    ? "text-primary font-bold bg-[#2C1810]/[0.12]"
                    : "text-gray-500 font-medium hover:text-[#2C1810] hover:bg-[#2C1810]/[0.06]"
                }`}
              >
                {/* Barra lateral ativa */}
                {isActive && (
                  <span className="absolute left-0 top-1/2 -translate-y-1/2 w-1 h-6 bg-primary rounded-r-full" />
                )}
                <span className={`transition-all duration-150 ${isActive ? "text-xl" : "text-lg opacity-70"}`}>
                  {item.icon}
                </span>
                {!isCollapsed && <span className="truncate">{item.label}</span>}
                {/* Ponto indicador direito */}
                {!isCollapsed && isActive && (
                  <span className="ml-auto w-1.5 h-1.5 rounded-full bg-primary/50" />
                )}
              </Link>
            );
          })}
        </nav>

        <div className="p-2 border-t border-gray-100">
          <button
            type="button"
            onClick={handleLogout}
            title={isCollapsed ? "Sair da conta" : undefined}
            aria-label="Sair da conta"
            className={`w-full flex items-center py-2.5 rounded-xl text-sm font-medium text-red-600 hover:bg-red-50 transition-colors cursor-pointer ${
              isCollapsed ? "justify-center" : "gap-3 px-5"
            }`}
          >
            <span className="text-lg">🚪</span>
            {!isCollapsed && <span className="truncate">Sair da conta</span>}
          </button>
        </div>
      </aside>

      {/* Conteúdo Principal */}
      <main
        className={`pb-20 md:pb-8 min-h-screen print:ml-0 print:pb-0 print:min-h-0 ${
          sidebarReady ? "md:transition-[margin] md:duration-200" : ""
        } ${isCollapsed ? "md:ml-16" : "md:ml-64"}`}
      >
        {children}
      </main>

      {/* BOTTOM NAVIGATION NO MOBILE: Dashboard • Módulos (abre a gaveta) • Configurações */}
      <nav className="md:hidden fixed bottom-0 left-0 right-0 bg-white border-t border-gray-200 flex justify-around items-center h-16 z-30 print:hidden shadow-lg">
        {isProfessional ? (
          PRO_NAV_ITEMS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center gap-0.5 flex-1 h-full transition-all ${
                isActiveRoute(item.href) ? "text-primary font-bold" : "text-gray-400 hover:text-gray-600"
              }`}
            >
              <span className="text-xl">{item.icon}</span>
              <span className="text-[10px]">{item.label}</span>
            </Link>
          ))
        ) : (
          <>
        {/* 1. Dashboard */}
        <Link
          href="/dashboard"
          className={`flex flex-col items-center justify-center gap-0.5 flex-1 h-full transition-all ${
            isActiveRoute("/dashboard") ? "text-primary font-bold" : "text-gray-400 hover:text-gray-600"
          }`}
        >
          <span className="text-xl">📊</span>
          <span className="text-[10px]">Dashboard</span>
        </Link>

        {/* 2. Módulos — abre a gaveta com todos os módulos habilitados */}
        <button
          type="button"
          onClick={() => setIsMobileMenuOpen(true)}
          aria-label="Abrir lista de módulos"
          className={`flex flex-col items-center justify-center gap-0.5 flex-1 h-full transition-all cursor-pointer ${
            isMobileMenuOpen ? "text-primary font-bold" : "text-gray-500 hover:text-gray-700"
          }`}
        >
          <span className="w-10 h-7 rounded-full bg-primary/10 text-primary flex items-center justify-center text-lg">
            ☰
          </span>
          <span className="text-[10px] font-semibold">Módulos</span>
        </button>

        {/* 3. Configurações */}
        <Link
          href="/settings"
          className={`flex flex-col items-center justify-center gap-0.5 flex-1 h-full transition-all ${
            isActiveRoute("/settings") ? "text-primary font-bold" : "text-gray-400 hover:text-gray-600"
          }`}
        >
          <span className="text-xl">⚙️</span>
          <span className="text-[10px]">Configurações</span>
        </Link>
          </>
        )}
      </nav>
    </div>
  );
}

