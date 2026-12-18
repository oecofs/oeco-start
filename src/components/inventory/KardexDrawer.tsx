"use client";

import React, { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { InventoryItem, InventoryTransaction } from "@/types/inventory";

interface KardexDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  item: InventoryItem | null;
  companyId: string;
}

export default function KardexDrawer({
  isOpen,
  onClose,
  item,
  companyId,
}: KardexDrawerProps) {
  const supabase = createClient();
  const [transactions, setTransactions] = useState<InventoryTransaction[]>([]);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    async function fetchTransactions() {
      if (!item || !isOpen) {
        setTransactions([]);
        return;
      }
      setLoading(true);
      try {
        const { data, error } = await supabase
          .from("inventory_transactions")
          .select("*, lot:inventory_lots(lot_number, expiration_date)")
          .eq("company_id", companyId)
          .eq("item_id", item.id)
          .order("created_at", { ascending: false });

        if (error) {
          console.error("Erro ao carregar movimentações do Kardex:", error);
        } else {
          setTransactions(data || []);
        }
      } catch (err) {
        console.error("Erro inesperado no Kardex:", err);
      } finally {
        setLoading(false);
      }
    }

    fetchTransactions();
  }, [item, isOpen, companyId, supabase]);

  if (!isOpen || !item) return null;

  function renderTypeBadge(type: string, lossReason?: string | null) {
    switch (type) {
      case "in_purchase":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
            <span>📥</span>
            <span>Entrada Compra</span>
          </span>
        );
      case "in_adjustment":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-gray-700 border border-gray-200">
            <span>⚖️</span>
            <span>Ajuste Inicial</span>
          </span>
        );
      case "in_return":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-cyan-50 text-cyan-700 border border-cyan-200">
            <span>↩️</span>
            <span>Devolução</span>
          </span>
        );
      case "out_consumption":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
            <span>📤</span>
            <span>Consumo / Uso</span>
          </span>
        );
      case "out_sale":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
            <span>🛍️</span>
            <span>Venda Balcão</span>
          </span>
        );
      case "out_loss":
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
            <span>🛑</span>
            <span>
              Perda (
              {lossReason === "expired"
                ? "Vencido"
                : lossReason === "breakage"
                ? "Avaria"
                : lossReason === "theft"
                ? "Extravio"
                : "Desperdício"}
              )
            </span>
          </span>
        );
      case "out_adjustment":
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-gray-100 text-gray-700 border border-gray-200">
            <span>⚖️</span>
            <span>Ajuste Saída</span>
          </span>
        );
    }
  }

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-black/50 backdrop-blur-xs flex justify-end animate-in fade-in duration-150">
      <div className="w-full max-w-xl bg-white h-full shadow-2xl flex flex-col animate-in slide-in-from-right duration-200">
        {/* Header do Drawer */}
        <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between bg-slate-50/80">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl">📜</span>
              <h2 className="text-base font-bold text-gray-900">Extrato Kardex</h2>
              <span className="text-xs px-2 py-0.5 rounded-md bg-primary/10 text-primary font-bold">
                {transactions.length} registros
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-0.5">
              Histórico de auditoria física e financeira deste item
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-lg font-bold p-1 rounded-lg cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Resumo do Produto */}
        <div className="p-4 sm:p-5 border-b border-gray-100 bg-white">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-gray-900">{item.name}</h3>
              <div className="flex items-center gap-2 text-xs text-gray-500 mt-0.5">
                {item.brand && (
                  <span className="font-semibold text-gray-700 px-1.5 py-0.2 bg-gray-100 rounded">
                    {item.brand}
                  </span>
                )}
                {item.sku && <span>SKU: {item.sku}</span>}
              </div>
            </div>

            <div className="flex items-center gap-4 bg-slate-50 p-2.5 rounded-xl border border-gray-100">
              <div className="text-right">
                <span className="text-[10px] text-gray-400 font-bold uppercase block">
                  Saldo Físico Atual
                </span>
                <span className="text-sm font-bold font-mono text-gray-900">
                  {Number(item.current_stock).toLocaleString("pt-BR", {
                    maximumFractionDigits: 3,
                  })}{" "}
                  {item.unit}
                </span>
              </div>
              <div className="w-px h-7 bg-gray-200" />
              <div className="text-right">
                <span className="text-[10px] text-gray-400 font-bold uppercase block">
                  Custo Médio (CMP)
                </span>
                <span className="text-sm font-bold font-mono text-emerald-700">
                  R$ {Number(item.average_cost).toFixed(2)}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Timeline do Kardex */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-3">
          {loading ? (
            <div className="py-16 text-center text-gray-400">
              <div className="inline-block w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin mb-2" />
              <p className="text-xs">Carregando movimentações do Kardex...</p>
            </div>
          ) : transactions.length === 0 ? (
            <div className="py-16 text-center text-gray-400">
              <p className="text-3xl mb-1">📜</p>
              <p className="text-xs font-semibold text-gray-600">
                Nenhuma movimentação registrada ainda.
              </p>
              <p className="text-[11px] text-gray-400 mt-1">
                Todas as entradas, saídas e perdas deste produto serão auditadas aqui.
              </p>
            </div>
          ) : (
            transactions.map((tx) => {
              const isIncome =
                tx.type === "in_purchase" ||
                tx.type === "in_adjustment" ||
                tx.type === "in_return";

              return (
                <div
                  key={tx.id}
                  className="bg-white rounded-xl border border-gray-200/80 p-3.5 shadow-2xs hover:border-gray-300 transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      {renderTypeBadge(tx.type, tx.loss_reason)}
                      {tx.lot && (
                        <span className="text-[10px] font-mono bg-amber-50 text-amber-800 px-1.5 py-0.5 rounded">
                          Lote {tx.lot.lot_number} (val.{" "}
                          {tx.lot.expiration_date.split("-").reverse().join("/")})
                        </span>
                      )}
                      {tx.document_ref && (
                        <span className="text-[10px] font-mono bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded">
                          Doc: {tx.document_ref}
                        </span>
                      )}
                    </div>
                    <span className="text-[11px] text-gray-400 font-mono">
                      {new Date(tx.created_at).toLocaleString("pt-BR", {
                        day: "2-digit",
                        month: "2-digit",
                        year: "2-digit",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </span>
                  </div>

                  {/* Detalhe da Movimentação */}
                  <div className="grid grid-cols-3 gap-2 bg-slate-50/70 p-2.5 rounded-lg text-xs">
                    <div>
                      <span className="text-[10px] text-gray-400 block font-semibold">
                        Movimentado
                      </span>
                      <span
                        className={`font-mono font-bold ${
                          isIncome ? "text-emerald-600" : "text-rose-600"
                        }`}
                      >
                        {isIncome ? "+" : "-"}
                        {Number(tx.quantity).toLocaleString("pt-BR", {
                          maximumFractionDigits: 3,
                        })}{" "}
                        {item.unit}
                      </span>
                    </div>

                    <div>
                      <span className="text-[10px] text-gray-400 block font-semibold">
                        Custo Unitário
                      </span>
                      <span className="font-mono text-gray-800">
                        R$ {Number(tx.unit_cost).toFixed(2)}
                      </span>
                    </div>

                    <div className="text-right">
                      <span className="text-[10px] text-gray-400 block font-semibold">
                        Saldo Posterior
                      </span>
                      <span className="font-mono font-bold text-gray-900">
                        {Number(tx.stock_after).toLocaleString("pt-BR", {
                          maximumFractionDigits: 3,
                        })}{" "}
                        {item.unit}
                      </span>
                    </div>
                  </div>

                  {/* Observações ou Variação */}
                  {(tx.notes || tx.service_variation) && (
                    <div className="text-[11px] text-gray-500 flex items-center gap-2 pt-1 border-t border-gray-100">
                      {tx.service_variation && (
                        <span className="px-1.5 py-0.2 bg-blue-50 text-blue-700 font-semibold rounded text-[10px]">
                          Variação: {tx.service_variation.toUpperCase()}
                        </span>
                      )}
                      {tx.notes && <span>{tx.notes}</span>}
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>

        {/* Footer do Drawer */}
        <div className="p-3.5 border-t border-gray-100 bg-gray-50/90 text-right shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 border border-gray-200 rounded-xl cursor-pointer"
          >
            Fechar Extrato
          </button>
        </div>
      </div>
    </div>
  );
}

