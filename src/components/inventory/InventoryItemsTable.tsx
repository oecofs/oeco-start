"use client";

import React, { useState, useMemo } from "react";
import { InventoryCategory, InventoryItem, InventoryLot, InventoryPurpose } from "@/types/inventory";

interface InventoryItemsTableProps {
  items: InventoryItem[];
  lots?: InventoryLot[];
  categories: InventoryCategory[];
  loading?: boolean;
  onMovement: (item: InventoryItem) => void;
  onKardex: (item: InventoryItem) => void;
  onEdit: (item: InventoryItem) => void;
  onDelete: (item: InventoryItem) => void;
}

export default function InventoryItemsTable({
  items,
  lots = [],
  categories,
  loading,
  onMovement,
  onKardex,
  onEdit,
  onDelete,
}: InventoryItemsTableProps) {
  const [searchTerm, setSearchTerm] = useState("");
  const [selectedCategory, setSelectedCategory] = useState<string>("all");
  const [selectedPurpose, setSelectedPurpose] = useState<string>("all");
  const [filterCriticalOnly, setFilterCriticalOnly] = useState(false);

  // Mapeamento de categorias { id: name }
  const categoryMap = useMemo(() => {
    const map: Record<string, string> = {};
    categories.forEach((cat) => {
      map[cat.id] = cat.name;
    });
    return map;
  }, [categories]);

  // Filtragem dos itens
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      // 1. Busca por nome, marca, SKU ou código de barras
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const matchesName = item.name.toLowerCase().includes(term);
        const matchesBrand = (item.brand || "").toLowerCase().includes(term);
        const matchesSku = (item.sku || "").toLowerCase().includes(term);
        const matchesBarcode = (item.barcode || "").toLowerCase().includes(term);
        if (!matchesName && !matchesBrand && !matchesSku && !matchesBarcode) {
          return false;
        }
      }

      // 2. Categoria
      if (selectedCategory !== "all" && item.category_id !== selectedCategory) {
        return false;
      }

      // 3. Finalidade
      if (selectedPurpose !== "all" && item.purpose !== selectedPurpose) {
        return false;
      }

      // 4. Apenas Críticos
      if (filterCriticalOnly) {
        const isCritical =
          Number(item.min_stock) > 0 && Number(item.current_stock) <= Number(item.min_stock);
        if (!isCritical) return false;
      }

      return true;
    });
  }, [items, searchTerm, selectedCategory, selectedPurpose, filterCriticalOnly]);

  function renderPurposeBadge(purpose: InventoryPurpose) {
    switch (purpose) {
      case "internal_consumption":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-blue-50 text-blue-700 border border-blue-200/60">
            <span>🔵</span>
            <span>Consumo</span>
          </span>
        );
      case "resale":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-purple-50 text-purple-700 border border-purple-200/60">
            <span>🟣</span>
            <span>Revenda</span>
          </span>
        );
      case "hybrid":
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700 border border-amber-200/60">
            <span>🟠</span>
            <span>Híbrido</span>
          </span>
        );
    }
  }

  return (
    <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
      {/* Barra de Filtros e Busca */}
      <div className="p-4 sm:p-5 border-b border-gray-100 flex flex-col md:flex-row md:items-center justify-between gap-3">
        {/* Input de Busca */}
        <div className="flex-1 max-w-md relative">
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400 text-xs">
            🔍
          </span>
          <input
            type="text"
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            placeholder="Buscar por nome, marca, SKU ou código de barras..."
            className="w-full pl-9 pr-3.5 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
          />
        </div>

        {/* Filtros em Linha */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Categoria */}
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
          >
            <option value="all">Todas as Categorias</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          {/* Finalidade */}
          <select
            value={selectedPurpose}
            onChange={(e) => setSelectedPurpose(e.target.value)}
            className="px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
          >
            <option value="all">Todas as Finalidades</option>
            <option value="internal_consumption">Consumo Interno</option>
            <option value="resale">Revenda Balcão</option>
            <option value="hybrid">Híbrido (Misto)</option>
          </select>

          {/* Checkbox Apenas Críticos */}
          <label className="flex items-center gap-1.5 px-3 py-2 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 cursor-pointer hover:bg-gray-50 transition-colors">
            <input
              type="checkbox"
              checked={filterCriticalOnly}
              onChange={(e) => setFilterCriticalOnly(e.target.checked)}
              className="rounded text-amber-600 focus:ring-amber-500"
            />
            <span>⚠️ Abaixo do Mínimo</span>
          </label>
        </div>
      </div>

      {/* Tabela de Produtos */}
      <div className="overflow-x-auto">
        <table className="w-full text-left border-collapse text-xs">
          <thead>
            <tr className="bg-slate-50/80 border-b border-gray-100 text-gray-500 font-bold uppercase tracking-wider text-[11px]">
              <th className="py-3 px-4">Item & Marca</th>
              <th className="py-3 px-4">Categoria</th>
              <th className="py-3 px-4">Finalidade</th>
              <th className="py-3 px-4 text-right">Saldo Físico</th>
              <th className="py-3 px-4 text-right">Custo Médio (CMP)</th>
              <th className="py-3 px-4 text-right">Preço Balcão</th>
              <th className="py-3 px-4">Lote / Validade</th>
              <th className="py-3 px-4 text-center">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 text-gray-700">
            {loading ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-gray-400">
                  <div className="inline-block w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mb-2" />
                  <p>Carregando itens do estoque...</p>
                </td>
              </tr>
            ) : filteredItems.length === 0 ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-gray-400">
                  <p className="text-2xl mb-1">📦</p>
                  <p className="font-semibold text-gray-600">Nenhum item encontrado.</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">
                    {searchTerm || selectedCategory !== "all" || selectedPurpose !== "all"
                      ? "Tente ajustar os filtros de busca."
                      : "Clique no botão '+ Novo Item' para cadastrar seu primeiro produto ou insumo."}
                  </p>
                </td>
              </tr>
            ) : (
              filteredItems.map((item) => {
                const isCritical =
                  Number(item.min_stock) > 0 &&
                  Number(item.current_stock) <= Number(item.min_stock);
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
                          {item.net_content && (
                            <span>
                              • {item.net_content} {item.net_unit || item.unit}
                            </span>
                          )}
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

                    {/* Finalidade */}
                    <td className="py-3 px-4">{renderPurposeBadge(item.purpose)}</td>

                    {/* Saldo Físico */}
                    <td className="py-3 px-4 text-right">
                      <div className="flex flex-col items-end">
                        <span
                          className={`font-mono font-bold ${
                            isZero
                              ? "text-rose-600 font-black"
                              : isCritical
                              ? "text-amber-600"
                              : "text-gray-900"
                          }`}
                        >
                          {Number(item.current_stock).toLocaleString("pt-BR", {
                            minimumFractionDigits: Number.isInteger(Number(item.current_stock))
                              ? 0
                              : 3,
                            maximumFractionDigits: 3,
                          })}{" "}
                          <span className="text-[11px] text-gray-500 font-normal">
                            {item.unit}
                          </span>
                        </span>

                        {isCritical && (
                          <span className="text-[10px] font-bold text-amber-600 mt-0.5">
                            ⚠️ Mín: {item.min_stock}
                          </span>
                        )}
                      </div>
                    </td>

                    {/* Custo Médio (CMP) */}
                    <td className="py-3 px-4 text-right font-mono font-medium text-gray-800">
                      R${" "}
                      {Number(item.average_cost).toLocaleString("pt-BR", {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </td>

                    {/* Preço Balcão */}
                    <td className="py-3 px-4 text-right">
                      {item.purpose !== "internal_consumption" && Number(item.sale_price) > 0 ? (
                        <div className="flex flex-col items-end">
                          <span className="font-mono font-bold text-emerald-700">
                            R${" "}
                            {Number(item.sale_price).toLocaleString("pt-BR", {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })}
                          </span>
                          {Number(item.markup_pct) > 0 && (
                            <span className="text-[10px] text-gray-400">
                              +{Number(item.markup_pct).toFixed(0)}% markup
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-gray-400 italic text-[11px]">—</span>
                      )}
                    </td>

                    {/* Lote / Validade */}
                    <td className="py-3 px-4">
                      {item.track_lots ? (
                        (() => {
                          const active = lots.filter(
                            (l) => l.item_id === item.id && Number(l.quantity) > 0
                          );
                          if (active.length === 0) {
                            return (
                              <span className="text-gray-400 italic text-[11px]">Sem lotes</span>
                            );
                          }
                          const next = active
                            .map((l) => l.expiration_date)
                            .sort()[0]
                            .split("-")
                            .reverse()
                            .join("/");
                          return (
                            <span className="text-[11px] font-medium text-gray-700">
                              {active.length} {active.length === 1 ? "lote" : "lotes"} · próx. venc.{" "}
                              {next}
                            </span>
                          );
                        })()
                      ) : item.expiration_date || item.batch_number ? (
                        <div className="flex flex-col text-[11px]">
                          {item.expiration_date && (
                            <span className="font-medium text-gray-700">
                              Val:{" "}
                              {new Date(item.expiration_date).toLocaleDateString("pt-BR", {
                                timeZone: "UTC",
                              })}
                            </span>
                          )}
                          {item.batch_number && (
                            <span className="text-gray-400 font-mono">
                              Lote: {item.batch_number}
                            </span>
                          )}
                        </div>
                      ) : (
                        <span className="text-gray-400 italic text-[11px]">Não inf.</span>
                      )}
                    </td>

                    {/* Ações */}
                    <td className="py-3 px-4 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => onMovement(item)}
                          className="px-2 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors cursor-pointer border border-emerald-200/60"
                          title="Registrar Entrada ou Saída"
                        >
                          ⚡ Movimentar
                        </button>
                        <button
                          type="button"
                          onClick={() => onKardex(item)}
                          className="px-2 py-1 text-[11px] font-semibold text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg transition-colors cursor-pointer"
                          title="Ver Extrato de Movimentações"
                        >
                          📜 Kardex
                        </button>
                        <button
                          type="button"
                          onClick={() => onEdit(item)}
                          className="px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10 rounded-lg transition-colors cursor-pointer"
                        >
                          ✏️
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(item)}
                          className="px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                        >
                          🗑️
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Footer com contagem */}
      {!loading && filteredItems.length > 0 && (
        <div className="p-3 bg-slate-50/80 border-t border-gray-100 text-[11px] text-gray-500 flex items-center justify-between">
          <span>
            Mostrando <strong>{filteredItems.length}</strong> de{" "}
            <strong>{items.length}</strong> item(ns)
          </span>
          <span className="text-gray-400">Oeco Start • Materiais & Estoque</span>
        </div>
      )}
    </div>
  );
}

