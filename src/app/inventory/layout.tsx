import Navigation from "@/components/Navigation";

// Módulo de Estoque usa o menu lateral padrão do sistema.
export default function InventoryLayout({ children }: { children: React.ReactNode }) {
  return <Navigation>{children}</Navigation>;
}
