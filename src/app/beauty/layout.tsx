import Navigation from "@/components/Navigation";

// Todas as páginas do módulo Salão (agenda, comandas, comissões, precificação, CRM...)
// usam o menu lateral padrão do sistema.
export default function BeautyLayout({ children }: { children: React.ReactNode }) {
  return <Navigation>{children}</Navigation>;
}
