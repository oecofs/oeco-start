"use client";

import React from "react";
import { InventoryItem } from "@/types/inventory";

interface InventoryKPIsProps {
  items: InventoryItem[];
  loading?: boolean;
}

export default function InventoryKPIs({ items, loading }: InventoryKPIsProps) {
  // 1. Total em Estoque (Valor Patrimonial contábil)
  const totalStockValue = items.reduce(
    (acc, item) => acc + (Number(item.current_stock) || 0) * (Number(item.average_cost) || 0),
    0
  );

  // 2. Itens no Ponto de Pedido (Críticos: current_stock <= min_stock)
  const criticalItems = items.filter(
    (item) => Number(item.min_stock) > 0 && Number(item.current_stock) <= Number(item.min_stock)
  );

  // 3. Itens Zerados
  const zeroStockItems = items.filter((item) => Number(item.current_stock) <= 0);

  // 4. Lotes Próximos do Vencimento (próximos 30 dias)
  const today = new Date();
  const in30Days = new Date();
  in30Days.setDate(today.getDate() + 30);

  const expiringItems = items.filter((item) => {
    if (!item.expiration_date) return false;
    const exp = new Date(item.expiration_date);
    return exp >= today && exp <= in30Days;
  });

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
      {/* Card 1: Valor em Estoque */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-5 shadow-2xs hover:shadow-xs transition-shadow">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Valor em Estoque
          </span>
          <div className="w-9 h-9 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-lg">
            💰
          </div>
        </div>
        <div className="mt-3">
          <div className="text-2xl font-bold text-gray-900 tracking-tight">
            {loading ? (
              <span className="inline-block w-24 h-7 bg-gray-200 rounded animate-pulse" />
            ) : (
              `R$ ${totalStockValue.toLocaleString("pt-BR", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}`
            )}
          </div>
          <p className="text-xs text-gray-500 mt-1 flex items-center gap-1">
            <span>Avaliado pelo Custo Médio (CMP)</span>
          </p>
        </div>
      </div>

      {/* Card 2: Ponto de Pedido */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-5 shadow-2xs hover:shadow-xs transition-shadow">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Ponto de Pedido
          </span>
          <div className="w-9 h-9 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center text-lg">
            ⚠️
          </div>
        </div>
        <div className="mt-3">
          <div className="text-2xl font-bold text-gray-900 tracking-tight">
            {loading ? (
              <span className="inline-block w-12 h-7 bg-gray-200 rounded animate-pulse" />
            ) : (
              criticalItems.length
            )}
          </div>
          <p className="text-xs text-amber-700 mt-1 font-medium">
            {criticalItems.length === 0
              ? "Nenhum item abaixo do mínimo"
              : `${criticalItems.length} item(ns) precisam de reposição`}
          </p>
        </div>
      </div>

      {/* Card 3: Itens com Estoque Zerado */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-5 shadow-2xs hover:shadow-xs transition-shadow">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Estoque Zerado
          </span>
          <div className="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center text-lg">
            🛑
          </div>
        </div>
        <div className="mt-3">
          <div className="text-2xl font-bold text-gray-900 tracking-tight">
            {loading ? (
              <span className="inline-block w-12 h-7 bg-gray-200 rounded animate-pulse" />
            ) : (
              zeroStockItems.length
            )}
          </div>
          <p className="text-xs text-rose-600 mt-1 font-medium">
            {zeroStockItems.length === 0
              ? "Sem rupturas de estoque"
              : `${zeroStockItems.length} produto(s) sem saldo físico`}
          </p>
        </div>
      </div>

      {/* Card 4: Alerta de Validade */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-5 shadow-2xs hover:shadow-xs transition-shadow">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-500">
            Vencimentos (30 dias)
          </span>
          <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center text-lg">
            ⏳
          </div>
        </div>
        <div className="mt-3">
          <div className="text-2xl font-bold text-gray-900 tracking-tight">
            {loading ? (
              <span className="inline-block w-12 h-7 bg-gray-200 rounded animate-pulse" />
            ) : (
              expiringItems.length
            )}
          </div>
          <p className="text-xs text-indigo-700 mt-1 font-medium">
            {expiringItems.length === 0
              ? "Lotes e validades em dia"
              : `${expiringItems.length} lote(s) vencendo em breve`}
          </p>
        </div>
      </div>
    </div>
  );
}

