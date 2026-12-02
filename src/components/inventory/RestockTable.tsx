"use client";

import React, { useMemo } from "react";
import { InventoryCategory, InventoryItem } from "@/types/inventory";

interface RestockTableProps {
  items: InventoryItem[];
  categories: InventoryCategory[];
  loading?: boolean;
  onRestock: (item: InventoryItem, suggestedQty: number) => void;
}

export default function RestockTable({
  items,
  categories,
  loading,
  onRestock,
}: RestockTableProps) {
  // Mapeamento de categorias
  const categoryMap = useMemo(() => {
    const map: Record<string, string> = {};
    categories.forEach((cat) => {
      map[cat.id] = cat.name;
    });
    return map;
  }, [categories]);

  // Itens críticos (saldo atual <= estoque mínimo e mínimo > 0)
  const restockItems = useMemo(() => {
    return items
      .filter((item) => Number(item.min_stock) > 0 && Number(item.current_stock) <= Number(item.min_stock))
      .map((item) => {
        const cur = Number(item.current_stock) || 0;
        const min = Number(item.min_stock) || 0;
        const max = Number(item.max_stock) || min * 2;
        // Sugestão de compra: preencher até o máximo (ou no mínimo repor o dobro do mínimo)
        const suggestedQty = Math.max(1, max - cur);
        const estimatedCost = suggestedQty * (Number(item.last_purchase_cost) || Number(item.average_cost) || 0);

        return {
          ...item,
          suggestedQty,
          estimatedCost,
        };
      });
  }, [items]);

  // Total de investimento previsto para repor tudo
  const totalInvestment = restockItems.reduce((acc, it) => acc + it.estimatedCost, 0);

  return (
    <div className="space-y-4">
      {/* Banner Resumo de Reposição */}
      <div className="bg-amber-50/70 border border-amber-200/80 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center text-xl">
            ⚠️
          </div>
          <div>
            <h3 className="text-sm font-bold text-amber-950">
              {restockItems.length === 0
                ? "Estoque em Nível Seguro"
                : `${restockItems.length} produto(s) atingiram o ponto de pedido!`}
            </h3>
            <p className="text-xs text-amber-800/80 mt-0.5">
              {restockItems.length === 0
                ? "Todos os itens do seu catálogo estão operando com saldo acima do mínimo estabelecido."
                : "Os itens abaixo precisam de reposição para evitar rupturas e atrasos no atendimento."}
            </p>
          </div>
        </div>

        {restockItems.length > 0 && (
          <div className="bg-white/80 border border-amber-200 rounded-xl px-4 py-2 text-right shrink-0">
            <span className="text-[10px] text-gray-500 font-bold uppercase block">
              Previsão de Compra
            </span>
            <span className="text-sm font-bold font-mono text-gray-900">
              R${" "}
              {totalInvestment.toLocaleString("pt-BR", {
                minimumFractionDigits: 2,
                maximumFractionDigits: 2,
              })}
            </span>
          </div>
        )}
      </div>

      {/* Tabela de Sugestão de Compras */}
      <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50/80 border-b border-gray-100 text-gray-500 font-bold uppercase tracking-wider text-[11px]">
                <th className="py-3 px-4">Item & Marca</th>
                <th className="py-3 px-4">Categoria</th>
                <th className="py-3 px-4 text-right">Saldo Atual</th>
                <th className="py-3 px-4 text-right">Ponto de Pedido (Mín)</th>
                <th className="py-3 px-4 text-right">Qtd Sugerida</th>
                <th className="py-3 px-4 text-right">Último Custo</th>
                <th className="py-3 px-4 text-right">Investimento Est.</th>
                <th className="py-3 px-4 text-center">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-gray-700">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-gray-400">
                    <div className="inline-block w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mb-2" />
                    <p>Calculando necessidades de reposição...</p>
                  </td>
                </tr>
              ) : restockItems.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-gray-400">
                    <p className="text-2xl mb-1">🎉</p>
                    <p className="font-semibold text-gray-600">Nenhum item em nível crítico!</p>
                    <p className="text-[11px] text-gray-400 mt-0.5">
                      Seu estoque está saudável e sem risco de desabastecimento.
                    </p>
                  </td>
                </tr>
              ) : (
                restockItems.map((item) => {
                  const isZero = Number(item.current_stock) <= 0;

                  return (
                    <tr
                      key={item.id}
                      className="hover:bg-slate-50/70 transition-colors group"
                    >
                      {/* Item & Marca */}
                      <td className="py-3 px-4">
                        <div className="flex flex-col">
                          <span className="font-bold text-gray-900 group-hover:text-primary transition-colors">
                            {item.name}
                          </span>
                          <div className="flex items-center gap-1.5 mt-0.5 text-[11px] text-gray-500">
                            {item.brand && (
                              <span className="font-semibold px-1.5 py-0.2 bg-gray-100 rounded text-gray-700">
                                {item.brand}
                              </span>
                            )}
                            {item.sku && <span>SKU: {item.sku}</span>}
                          </div>
                        </div>
                      </td>

                      {/* Categoria */}
                      <td className="py-3 px-4 text-gray-600">
                        {item.category_id && categoryMap[item.category_id] ? (
                          <span className="px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 font-medium text-[11px]">
                            {categoryMap[item.category_id]}
                          </span>
                        ) : (
                          <span className="text-gray-400 italic">Sem categoria</span>
                        )}
                      </td>

                      {/* Saldo Atual */}
                      <td className="py-3 px-4 text-right">
                        <span
                          className={`font-mono font-bold ${
                            isZero ? "text-rose-600 font-black" : "text-amber-600"
                          }`}
                        >
                          {Number(item.current_stock).toLocaleString("pt-BR", {
                            maximumFractionDigits: 3,
                          })}{" "}
                          <span className="text-[11px] text-gray-500 font-normal">
                            {item.unit}
                          </span>
                        </span>
                      </td>

                      {/* Ponto de Pedido */}
                      <td className="py-3 px-4 text-right font-mono text-gray-700">
                        {Number(item.min_stock).toLocaleString("pt-BR", {
                          maximumFractionDigits: 3,
                        })}{" "}
                        {item.unit}
                      </td>

                      {/* Qtd Sugerida */}
                      <td className="py-3 px-4 text-right">
                        <span className="inline-block px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 font-mono font-bold border border-emerald-200">
                          +{Number(item.suggestedQty).toLocaleString("pt-BR", {
                            maximumFractionDigits: 3,
                          })}{" "}
                          {item.unit}
                        </span>
                      </td>

                      {/* Último Custo */}
                      <td className="py-3 px-4 text-right font-mono text-gray-700">
                        R$ {Number(item.last_purchase_cost || item.average_cost).toFixed(2)}
                      </td>

                      {/* Investimento Estimado */}
                      <td className="py-3 px-4 text-right font-mono font-bold text-gray-900">
                        R${" "}
                        {item.estimatedCost.toLocaleString("pt-BR", {
                          minimumFractionDigits: 2,
                          maximumFractionDigits: 2,
                        })}
                      </td>

                      {/* Ação: Entrada Rápida de Compra */}
                      <td className="py-3 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => onRestock(item, item.suggestedQty)}
                          className="px-3 py-1.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] rounded-lg shadow-2xs transition-all flex items-center gap-1.5 mx-auto cursor-pointer"
                        >
                          <span>📥</span>
                          <span>Comprar / Repor</span>
                        </button>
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
  );
}

