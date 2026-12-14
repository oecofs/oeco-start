"use client";

import React, { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useCompany } from "@/contexts/CompanyContext";
import { createClient } from "@/lib/supabase/client";
import { BeautyOrder, BeautyProfessional, BeautyService } from "@/types/beauty";
import NewOrderModal from "@/components/beauty/NewOrderModal";
import ComandaDetailsModal from "@/components/beauty/ComandaDetailsModal";
import { paymentLabel } from "@/lib/beauty/commission";

export default function ComandasPage() {
  const { selectedCompany, isModuleAccessible } = useCompany();
  const supabase = createClient();

  const [orders, setOrders] = useState<BeautyOrder[]>([]);
  const [professionals, setProfessionals] = useState<BeautyProfessional[]>([]);
  const [services, setServices] = useState<BeautyService[]>([]);
  const [loading, setLoading] = useState(true);

  // Navegação por Abas
  const [activeTab, setActiveTab] = useState<"open" | "history">("open");
  const [searchTerm, setSearchTerm] = useState("");

  // Modais
  const [isNewModalOpen, setIsNewModalOpen] = useState(false);
  const [selectedOrderForDetails, setSelectedOrderForDetails] = useState<BeautyOrder | null>(null);
  const [isDetailsModalOpen, setIsDetailsModalOpen] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // 1. Carrega todas as comandas da empresa e auxiliares
  const fetchOrders = useCallback(async () => {
    if (!selectedCompany) {
      setOrders([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      // Comandas
      const { data, error } = await supabase
        .from("beauty_orders")
        .select(`
          *,
          items:beauty_order_items(*)
        `)
        .eq("company_id", selectedCompany.id)
        .order("created_at", { ascending: false });

      if (error) throw error;
      setOrders((data as any) || []);

      // Profissionais
      const { data: profs } = await supabase
        .from("beauty_professionals")
        .select("*")
        .eq("company_id", selectedCompany.id)
        .eq("is_active", true)
        .order("name");
      setProfessionals(profs || []);

      // Serviços
      const { data: servs } = await supabase
        .from("beauty_services")
        .select("*")
        .eq("company_id", selectedCompany.id)
        .eq("is_active", true)
        .order("name");
      setServices(servs || []);
    } catch (err: any) {
      console.error("Erro ao carregar comandas:", err);
      setFeedback({ type: "error", message: "Erro ao buscar comandas: " + err.message });
    } finally {
      setLoading(false);
    }
  }, [selectedCompany, supabase]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  // Criação de Nova Comanda
  async function handleCreateOrder(data: {
    customer_id?: string | null;
    customer_name: string;
    customer_phone?: string | null;
    notes?: string | null;
  }) {
    if (!selectedCompany) return;

    try {
      const { data: newOrder, error } = await supabase
        .from("beauty_orders")
        .insert({
          company_id: selectedCompany.id,
          customer_id: data.customer_id || null,
          customer_name: data.customer_name,
          customer_phone: data.customer_phone || null,
          notes: data.notes || null,
          status: "open",
        })
        .select()
        .single();

      if (error) throw error;

      setFeedback({
        type: "success",
        message: `Comanda #${String(newOrder.order_number).padStart(4, "0")} aberta com sucesso para ${data.customer_name}!`,
      });
      fetchOrders();
    } catch (err: any) {
      console.error(err);
      throw new Error(err.message || "Falha ao gravar comanda no banco.");
    }
  }

  // Cancelar Comanda
  async function handleCancelOrder(order: BeautyOrder) {
    if (!selectedCompany) return;
    const num = String(order.order_number).padStart(4, "0");
    if (!confirm(`Deseja realmente cancelar a Comanda #${num} de ${order.customer_name}?`)) {
      return;
    }

    try {
      const { error } = await supabase
        .from("beauty_orders")
        .update({ status: "canceled" })
        .eq("id", order.id)
        .eq("company_id", selectedCompany.id);

      if (error) throw error;

      setFeedback({
        type: "success",
        message: `Comanda #${num} cancelada.`,
      });
      fetchOrders();
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: "Erro ao cancelar comanda: " + err.message,
      });
    }
  }

  // Separação de Comandas por Status
  const openOrders = useMemo(
    () => orders.filter((o) => o.status === "open"),
    [orders]
  );

  const closedOrders = useMemo(
    () => orders.filter((o) => o.status !== "open"),
    [orders]
  );

  // Filtragem no Histórico
  const filteredHistory = useMemo(() => {
    if (!searchTerm.trim()) return closedOrders;
    const term = searchTerm.toLowerCase();
    return closedOrders.filter(
      (o) =>
        o.customer_name.toLowerCase().includes(term) ||
        (o.customer_phone && o.customer_phone.includes(term)) ||
        String(o.order_number).includes(term)
    );
  }, [closedOrders, searchTerm]);

  // Cálculos dos KPIs
  const kpis = useMemo(() => {
    const todayStr = new Date().toISOString().split("T")[0];
    const closedToday = orders.filter(
      (o) => o.status === "closed" && o.closed_at && o.closed_at.startsWith(todayStr)
    );

    const todayRevenue = closedToday.reduce((acc, o) => acc + Number(o.total_amount || 0), 0);
    const avgTicket = closedToday.length > 0 ? todayRevenue / closedToday.length : 0;

    return {
      openCount: openOrders.length,
      todayRevenue,
      avgTicket,
      closedTodayCount: closedToday.length,
    };
  }, [orders, openOrders]);

  // Validação de Permissão
  const hasAccess = isModuleAccessible("beauty");

  if (!selectedCompany) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl text-xs font-semibold">
          Selecione uma empresa ativa para acessar o gerenciamento de comandas.
        </div>
      </div>
    );
  }

  if (!hasAccess) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto shadow-2xs">
          <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center text-2xl mx-auto mb-3">
            🔒
          </div>
          <h2 className="text-base font-bold text-gray-900">Módulo Não Habilitado</h2>
          <p className="text-xs text-gray-500 mt-1">
            O módulo <strong>Salão de Beleza & Estética</strong> não está ativado para a empresa{" "}
            <strong>{selectedCompany.name}</strong>.
          </p>
        </div>
      </div>
    );
  }

  // Formatação de Tempo Decorrido
  function formatElapsedTime(isoString: string) {
    const start = new Date(isoString).getTime();
    const now = Date.now();
    const diffMinutes = Math.floor((now - start) / 60000);

    if (diffMinutes < 1) return "Agora mesmo";
    if (diffMinutes < 60) return `Há ${diffMinutes} min`;
    const hours = Math.floor(diffMinutes / 60);
    const mins = diffMinutes % 60;
    return `Há ${hours}h ${mins}m`;
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <span>🧾 Comandas & Atendimento</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold">
              {openOrders.length} aberta(s)
            </span>
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Gerenciamento de atendimentos presenciais e caixa balcão de{" "}
            <strong>{selectedCompany.name}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Link para Precificação */}
          <Link
            href="/beauty/calculadora"
            className="border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
            title="Abrir Calculadora de Precificação de Serviços"
          >
            <span>🧮</span>
            <span>Precificação</span>
          </Link>

          {/* Link para Agenda */}
          <Link
            href="/beauty/agenda"
            className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer bg-white"
          >
            <span>✂️</span>
            <span>Ver Agenda</span>
          </Link>

          {/* Link para Acerto de Comissões */}
          <Link
            href="/beauty/comissoes"
            className="border border-purple-300 bg-purple-50 hover:bg-purple-100 text-purple-900 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <span>💈</span>
            <span>Comissões</span>
          </Link>

          {/* Botão Nova Comanda */}
          <button
            type="button"
            onClick={() => setIsNewModalOpen(true)}
            className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer"
          >
            <span>➕</span>
            <span>Nova Comanda</span>
          </button>
        </div>
      </div>

      {/* Alerta de Feedback */}
      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between animate-in fade-in duration-150 ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            <span>{feedback.type === "success" ? "✓" : "⚠️"}</span>
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold opacity-60 hover:opacity-100 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Cards de Métricas / KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs">
          <div className="flex items-center justify-between text-gray-500 text-xs mb-1">
            <span className="font-semibold">Comandas Abertas</span>
            <span className="text-base">⏳</span>
          </div>
          <div className="text-xl font-extrabold text-purple-700">
            {kpis.openCount}
          </div>
          <span className="text-[10px] text-gray-400">Em atendimento agora</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs">
          <div className="flex items-center justify-between text-gray-500 text-xs mb-1">
            <span className="font-semibold">Faturamento Hoje</span>
            <span className="text-base">💰</span>
          </div>
          <div className="text-xl font-extrabold text-emerald-600">
            R$ {kpis.todayRevenue.toFixed(2)}
          </div>
          <span className="text-[10px] text-gray-400">
            {kpis.closedTodayCount} comanda(s) fechada(s)
          </span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs">
          <div className="flex items-center justify-between text-gray-500 text-xs mb-1">
            <span className="font-semibold">Ticket Médio Hoje</span>
            <span className="text-base">🎯</span>
          </div>
          <div className="text-xl font-extrabold text-gray-900">
            R$ {kpis.avgTicket.toFixed(2)}
          </div>
          <span className="text-[10px] text-gray-400">Por cliente atendido</span>
        </div>

        <div className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs">
          <div className="flex items-center justify-between text-gray-500 text-xs mb-1">
            <span className="font-semibold">Total de Registros</span>
            <span className="text-base">📋</span>
          </div>
          <div className="text-xl font-extrabold text-gray-700">
            {orders.length}
          </div>
          <span className="text-[10px] text-gray-400">Abertas + Histórico</span>
        </div>
      </div>

      {/* Navegação por Abas */}
      <div className="flex items-center gap-2 border-b border-gray-200">
        <button
          type="button"
          onClick={() => setActiveTab("open")}
          className={`pb-3 px-3 text-xs font-bold transition-all relative flex items-center gap-2 cursor-pointer ${
            activeTab === "open"
              ? "text-primary border-b-2 border-primary"
              : "text-gray-400 hover:text-gray-700"
          }`}
        >
          <span>🟢 Em Atendimento</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-purple-100 text-purple-800">
            {openOrders.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("history")}
          className={`pb-3 px-3 text-xs font-bold transition-all relative flex items-center gap-2 cursor-pointer ${
            activeTab === "history"
              ? "text-primary border-b-2 border-primary"
              : "text-gray-400 hover:text-gray-700"
          }`}
        >
          <span>📁 Histórico de Comandas</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-gray-100 text-gray-600">
            {closedOrders.length}
          </span>
        </button>
      </div>

      {/* ======================================================= */}
      {/* ABA 1: COMANDAS ABERTAS / EM ATENDIMENTO                 */}
      {/* ======================================================= */}
      {activeTab === "open" && (
        <div className="space-y-4">
          {loading ? (
            <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center">
              <div className="w-8 h-8 border-3 border-primary/20 border-t-primary rounded-full animate-spin mx-auto mb-2" />
              <p className="text-xs text-gray-400 font-semibold">Carregando comandas ativas...</p>
            </div>
          ) : openOrders.length === 0 ? (
            <div className="bg-white rounded-3xl border border-dashed border-gray-300 p-12 text-center max-w-lg mx-auto space-y-4">
              <div className="w-14 h-14 bg-purple-50 text-purple-700 rounded-2xl flex items-center justify-center text-2xl mx-auto shadow-2xs">
                🧾
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900">
                  Nenhuma comanda aberta no momento
                </h3>
                <p className="text-xs text-gray-500 mt-1 max-w-sm mx-auto">
                  Inicie o atendimento de um cliente avulso no balcão ou abra uma comanda a partir de um agendamento da agenda.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsNewModalOpen(true)}
                className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs transition-all inline-flex items-center gap-2 cursor-pointer"
              >
                <span>➕</span>
                <span>Nova Comanda Balcão</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {openOrders.map((order) => {
                const orderNum = String(order.order_number).padStart(4, "0");
                const itemsCount = order.items?.length || 0;

                return (
                  <div
                    key={order.id}
                    className="bg-white rounded-2xl border border-gray-200/90 shadow-2xs hover:shadow-sm transition-all p-4 flex flex-col justify-between space-y-3"
                  >
                    {/* Top Card */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold bg-purple-50 text-purple-700 px-2 py-0.5 rounded-lg border border-purple-200/60">
                          #{orderNum}
                        </span>
                        <span className="text-[11px] font-semibold text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200/60 flex items-center gap-1">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                          <span>Em Atendimento</span>
                        </span>
                      </div>

                      <span className="text-[10px] text-gray-400 font-medium">
                        {formatElapsedTime(order.opened_at)}
                      </span>
                    </div>

                    {/* Dados do Cliente */}
                    <div>
                      <strong className="text-sm font-bold text-gray-900 block truncate">
                        {order.customer_name}
                      </strong>
                      {order.customer_phone ? (
                        <span className="text-[11px] text-gray-400 font-mono">
                          {order.customer_phone}
                        </span>
                      ) : (
                        <span className="text-[11px] text-gray-400 italic">
                          Cliente Avulso
                        </span>
                      )}
                    </div>

                    {/* Resumo de Itens na Comanda */}
                    <div className="p-2.5 bg-slate-50 border border-gray-100 rounded-xl space-y-1 text-xs">
                      <div className="flex items-center justify-between text-[11px] text-gray-500">
                        <span>Itens lançados:</span>
                        <span className="font-semibold text-gray-700">
                          {itemsCount} item(ns)
                        </span>
                      </div>

                      {order.notes && (
                        <p className="text-[11px] text-gray-500 italic truncate pt-1 border-t border-gray-200/60">
                          Obs: {order.notes}
                        </p>
                      )}
                    </div>

                    {/* Total Acumulado */}
                    <div className="flex items-center justify-between pt-2 border-t border-gray-100">
                      <div>
                        <span className="text-[10px] text-gray-400 block uppercase font-bold">
                          Subtotal Acumulado
                        </span>
                        <strong className="text-base font-extrabold text-gray-900">
                          R$ {Number(order.total_amount || 0).toFixed(2)}
                        </strong>
                      </div>

                      {/* Botões de Ação */}
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedOrderForDetails(order);
                            setIsDetailsModalOpen(true);
                          }}
                          className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-3.5 py-1.5 rounded-xl shadow-2xs transition-all cursor-pointer flex items-center gap-1"
                        >
                          <span>Itens & Fechar</span>
                          <span>→</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleCancelOrder(order)}
                          className="p-2 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer text-xs"
                          title="Cancelar Comanda"
                        >
                          🗑️
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ======================================================= */}
      {/* ABA 2: HISTÓRICO DE COMANDAS FECHADAS                    */}
      {/* ======================================================= */}
      {activeTab === "history" && (
        <div className="space-y-4">
          {/* Barra de Pesquisa */}
          <div className="flex items-center gap-2 max-w-sm">
            <input
              type="text"
              placeholder="Buscar por cliente, número ou telefone..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full px-3.5 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
            />
          </div>

          {/* Tabela de Histórico */}
          <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-gray-200 text-gray-600 font-bold text-[11px] uppercase tracking-wider">
                    <th className="py-3 px-4">Comanda</th>
                    <th className="py-3 px-4">Cliente</th>
                    <th className="py-3 px-4">Abertura</th>
                    <th className="py-3 px-4">Fechamento</th>
                    <th className="py-3 px-4 text-right">Serviços</th>
                    <th className="py-3 px-4 text-right">Produtos</th>
                    <th className="py-3 px-4 text-right">Total Final</th>
                    <th className="py-3 px-4 text-center">Pagamento</th>
                    <th className="py-3 px-4 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filteredHistory.length === 0 ? (
                    <tr>
                      <td colSpan={9} className="py-8 text-center text-xs text-gray-400">
                        Nenhuma comanda encontrada no histórico.
                      </td>
                    </tr>
                  ) : (
                    filteredHistory.map((order) => {
                      const num = String(order.order_number).padStart(4, "0");
                      const isClosed = order.status === "closed";

                      return (
                        <tr
                          key={order.id}
                          className="hover:bg-slate-50/50 transition-colors cursor-pointer"
                          onClick={() => {
                            setSelectedOrderForDetails(order);
                            setIsDetailsModalOpen(true);
                          }}
                        >
                          <td className="py-3 px-4 font-mono font-bold text-purple-700">
                            #{num}
                          </td>
                          <td className="py-3 px-4">
                            <strong className="block font-semibold text-gray-900">
                              {order.customer_name}
                            </strong>
                            {order.customer_phone && (
                              <span className="text-[11px] text-gray-400 font-mono">
                                {order.customer_phone}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-gray-500 text-[11px]">
                            {new Date(order.opened_at).toLocaleDateString("pt-BR")}{" "}
                            {new Date(order.opened_at).toLocaleTimeString("pt-BR", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </td>
                          <td className="py-3 px-4 text-gray-500 text-[11px]">
                            {order.closed_at ? (
                              <>
                                {new Date(order.closed_at).toLocaleDateString("pt-BR")}{" "}
                                {new Date(order.closed_at).toLocaleTimeString("pt-BR", {
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </>
                            ) : (
                              <span className="text-gray-400 italic">-</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-medium text-gray-700">
                            R$ {Number(order.total_services || 0).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right font-medium text-gray-700">
                            R$ {Number(order.total_products || 0).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-right font-bold text-gray-900">
                            R$ {Number(order.total_amount || 0).toFixed(2)}
                          </td>
                          <td className="py-3 px-4 text-center">
                            {order.payment_method ? (
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 uppercase">
                                {paymentLabel(order.payment_method, order.installments)}
                              </span>
                            ) : (
                              <span className="text-gray-400 italic text-[11px]">-</span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                isClosed
                                  ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                  : "bg-rose-50 text-rose-700 border border-rose-200"
                              }`}
                            >
                              {isClosed ? "Fechada" : "Cancelada"}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Abertura de Nova Comanda */}
      <NewOrderModal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
        companyId={selectedCompany.id}
        onSave={handleCreateOrder}
      />

      {/* Modal: Detalhes e Fechamento da Comanda */}
      <ComandaDetailsModal
        isOpen={isDetailsModalOpen}
        onClose={() => {
          setIsDetailsModalOpen(false);
          setSelectedOrderForDetails(null);
        }}
        order={selectedOrderForDetails}
        companyId={selectedCompany.id}
        professionals={professionals}
        services={services}
        onOrderUpdated={() => {
          fetchOrders();
          setFeedback({ type: "success", message: "Comanda atualizada com sucesso!" });
        }}
      />
    </div>
  );
}

