"use client";

import React, { useState, useEffect } from "react";
import {
  InventoryItem,
  InventoryTransactionType,
  InventoryLossReason,
  InventoryLot,
} from "@/types/inventory";
import { suggestLot } from "@/lib/inventory/lots";

// Data local em YYYY-MM-DD (toISOString usaria UTC e viraria o dia à noite no Brasil)
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

interface MovementModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: InventoryItem[];
  lots?: InventoryLot[];
  preselectedItem?: InventoryItem | null;
  initialQuantity?: number | null;
  onSaveMovement: (data: {
    itemId: string;
    type: InventoryTransactionType;
    quantity: number;
    unitCost: number;
    notes?: string;
    documentRef?: string;
    lossReason?: InventoryLossReason | null;
    serviceVariation?: "small" | "medium" | "large" | "custom" | null;
    createPayable?: boolean;
    dueDate?: string;
    lotId?: string;
    lotNumber?: string;
    expirationDate?: string;
  }) => Promise<void>;
}

export default function MovementModal({
  isOpen,
  onClose,
  items,
  lots = [],
  preselectedItem,
  initialQuantity,
  onSaveMovement,
}: MovementModalProps) {
  const [selectedItemId, setSelectedItemId] = useState("");
  const [type, setType] = useState<"in_purchase" | "out_consumption" | "out_loss">("in_purchase");
  const [quantity, setQuantity] = useState("");
  const [unitCost, setUnitCost] = useState("");
  const [documentRef, setDocumentRef] = useState("");
  const [notes, setNotes] = useState("");
  const [lossReason, setLossReason] = useState<InventoryLossReason>("waste");
  const [serviceVariation, setServiceVariation] = useState<"small" | "medium" | "large" | "custom">("medium");

  // Integração com Contas a Pagar
  const [createPayable, setCreatePayable] = useState(false);
  const [dueDate, setDueDate] = useState("");

  // Controle de lote
  const [lotId, setLotId] = useState("");
  const [lotNumber, setLotNumber] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [expiryAutofilled, setExpiryAutofilled] = useState(false);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Item ativo
  const activeItem = items.find((i) => i.id === selectedItemId) || preselectedItem || null;

  useEffect(() => {
    if (preselectedItem) {
      setSelectedItemId(preselectedItem.id);
      setUnitCost(String(preselectedItem.last_purchase_cost || preselectedItem.average_cost || 0));
    } else if (items.length > 0 && !selectedItemId) {
      setSelectedItemId(items[0].id);
      setUnitCost(String(items[0].last_purchase_cost || items[0].average_cost || 0));
    }

    if (initialQuantity && initialQuantity > 0) {
      setQuantity(String(initialQuantity));
      setType("in_purchase");
    }
  }, [preselectedItem, items, isOpen, initialQuantity]);

  const trackLots = !!activeItem?.track_lots;
  const itemLots = activeItem ? lots.filter((l) => l.item_id === activeItem.id) : [];
  const today = localToday();
  const suggestedLot = trackLots && type !== "in_purchase"
    ? suggestLot(itemLots, today, { includeExpired: type === "out_loss" })
    : null;
  const exitLots = itemLots
    .filter((l) => Number(l.quantity) > 0)
    .sort((a, b) => a.expiration_date.localeCompare(b.expiration_date));
  const chosenLot = exitLots.find((l) => l.id === lotId) || null;

  // Pré-seleciona o lote que vence primeiro ao trocar de item ou tipo
  useEffect(() => {
    if (!trackLots || type === "in_purchase") {
      setLotId("");
      return;
    }
    setLotId(suggestedLot?.id ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedItemId, type, trackLots, lots, isOpen]);

  // Lote e validade da entrada não passam de um item/tipo para outro,
  // nem ficam guardados depois de fechar ou cancelar
  useEffect(() => {
    setLotNumber("");
    setExpirationDate("");
    setExpiryAutofilled(false);
  }, [isOpen, selectedItemId, type]);

  // Preenche a validade só quando o número bate com UM lote existente;
  // se deixar de bater (ou houver várias validades), limpa o que foi preenchido
  function handleLotNumberChange(value: string) {
    setLotNumber(value);
    const matches = itemLots.filter((l) => l.lot_number === value.trim());
    if (matches.length === 1) {
      setExpirationDate(matches[0].expiration_date);
      setExpiryAutofilled(true);
    } else if (expiryAutofilled) {
      setExpirationDate("");
      setExpiryAutofilled(false);
    }
  }

  // Ao trocar de item selecionado, ajusta o custo unitário padrão
  function handleItemChange(newId: string) {
    setSelectedItemId(newId);
    const it = items.find((i) => i.id === newId);
    if (it) {
      setUnitCost(String(it.last_purchase_cost || it.average_cost || 0));
    }
  }

  // Previsões de Saldo e Custo Médio
  const currentStock = Number(activeItem?.current_stock) || 0;
  const currentAverageCost = Number(activeItem?.average_cost) || 0;
  const numQty = parseFloat(quantity) || 0;
  const numUnitCost = parseFloat(unitCost) || 0;

  let projectedStock = currentStock;
  let projectedAverageCost = currentAverageCost;

  if (type === "in_purchase") {
    projectedStock = currentStock + numQty;
    if (projectedStock > 0 && numQty > 0) {
      // Fórmula do CMP: ((Estoque Atual * CMP Antigo) + (Qtd Nova * Custo Novo)) / (Estoque Atual + Qtd Nova)
      const currentTotalValue = currentStock * currentAverageCost;
      const newPurchaseTotal = numQty * numUnitCost;
      projectedAverageCost = (currentTotalValue + newPurchaseTotal) / projectedStock;
    }
  } else {
    projectedStock = Math.max(0, currentStock - numQty);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedItemId) {
      setError("Selecione um produto.");
      return;
    }
    if (numQty <= 0) {
      setError("Informe uma quantidade válida maior que zero.");
      return;
    }
    if (trackLots) {
      if (type === "in_purchase") {
        if (!lotNumber.trim() || !expirationDate) {
          setError("Informe o lote e a validade.");
          return;
        }
      } else {
        if (!chosenLot) {
          setError("Escolha o lote.");
          return;
        }
        if (numQty > Number(chosenLot.quantity)) {
          setError(`O lote ${chosenLot.lot_number} só tem ${Number(chosenLot.quantity).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${activeItem?.unit}.`);
          return;
        }
      }
    } else if (type !== "in_purchase" && numQty > currentStock) {
      if (!confirm(`A quantidade informada (${numQty}) é maior que o saldo em estoque (${currentStock}). Deseja continuar mesmo assim?`)) {
        return;
      }
    }

    setSaving(true);
    setError(null);

    try {
      await onSaveMovement({
        itemId: selectedItemId,
        type,
        quantity: numQty,
        unitCost: type === "in_purchase" ? numUnitCost : currentAverageCost,
        documentRef: documentRef.trim() || undefined,
        notes: notes.trim() || undefined,
        lossReason: type === "out_loss" ? lossReason : null,
        serviceVariation: type === "out_consumption" ? serviceVariation : null,
        createPayable: type === "in_purchase" && createPayable,
        dueDate: dueDate || undefined,
        ...(trackLots
          ? type === "in_purchase"
            ? { lotNumber: lotNumber.trim(), expirationDate }
            : { lotId: chosenLot!.id }
          : {}),
      });

      // Limpar campos
      setQuantity("");
      setDocumentRef("");
      setNotes("");
      setLotNumber("");
      setExpirationDate("");
      setCreatePayable(false);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Erro ao registrar movimentação.");
    } finally {
      setSaving(false);
    }
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-xl w-full shadow-2xl border border-gray-100 flex flex-col my-auto max-h-[92vh] animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center text-xl ${
                type === "in_purchase"
                  ? "bg-emerald-50 text-emerald-600"
                  : type === "out_consumption"
                  ? "bg-blue-50 text-blue-600"
                  : "bg-rose-50 text-rose-600"
              }`}
            >
              {type === "in_purchase" ? "📥" : type === "out_consumption" ? "📤" : "🛑"}
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                {type === "in_purchase"
                  ? "Registrar Entrada de Compra"
                  : type === "out_consumption"
                  ? "Registrar Saída por Consumo"
                  : "Registrar Perda ou Descarte"}
              </h2>
              <p className="text-xs text-gray-500">
                Atualize o saldo físico e recalcule os custos no Kardex
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-lg font-bold p-1 rounded-lg cursor-pointer"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
            <span>⚠️</span>
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-4 sm:p-5 space-y-4 overflow-y-auto overscroll-contain flex-1">
            {/* 1. Tipo de Movimentação */}
            <div>
              <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                Tipo de Operação *
              </label>
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setType("in_purchase")}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer ${
                    type === "in_purchase"
                      ? "border-emerald-500 bg-emerald-50 text-emerald-800 shadow-2xs"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <span className="text-base">📥</span>
                  <span>Entrada Compra</span>
                </button>

                <button
                  type="button"
                  onClick={() => setType("out_consumption")}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer ${
                    type === "out_consumption"
                      ? "border-blue-500 bg-blue-50 text-blue-800 shadow-2xs"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <span className="text-base">📤</span>
                  <span>Consumo / Uso</span>
                </button>

                <button
                  type="button"
                  onClick={() => setType("out_loss")}
                  className={`py-2 px-2.5 rounded-xl border text-xs font-bold flex flex-col items-center gap-1 transition-all cursor-pointer ${
                    type === "out_loss"
                      ? "border-rose-500 bg-rose-50 text-rose-800 shadow-2xs"
                      : "border-gray-200 text-gray-600 hover:bg-gray-50"
                  }`}
                >
                  <span className="text-base">🛑</span>
                  <span>Perda / Avaria</span>
                </button>
              </div>
            </div>

            {/* 2. Seleção do Produto */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Item / Produto *
              </label>
              <select
                value={selectedItemId}
                onChange={(e) => handleItemChange(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white font-medium"
              >
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} {it.brand ? `(${it.brand})` : ""} — Saldo Atual:{" "}
                    {Number(it.current_stock).toLocaleString("pt-BR")} {it.unit}
                  </option>
                ))}
              </select>
            </div>

            {/* Lote e validade (só para itens com controle de lote) */}
            {trackLots && type === "in_purchase" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Lote *</label>
                  <input
                    type="text"
                    list="movement-lot-numbers"
                    required
                    value={lotNumber}
                    onChange={(e) => handleLotNumberChange(e.target.value)}
                    placeholder="Ex: L2"
                    className="w-full px-3 py-2.5 sm:py-2 text-base sm:text-sm border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
                  />
                  <datalist id="movement-lot-numbers">
                    {Array.from(new Set(itemLots.map((l) => l.lot_number))).map((n) => (
                      <option key={n} value={n} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">Validade *</label>
                  <input
                    type="date"
                    required
                    value={expirationDate}
                    onChange={(e) => {
                      setExpirationDate(e.target.value);
                      setExpiryAutofilled(false);
                    }}
                    className="w-full px-3 py-2.5 sm:py-2 text-base sm:text-sm border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
                  />
                </div>
              </div>
            )}

            {trackLots && type !== "in_purchase" && (
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">Lote *</label>
                <select
                  required
                  value={lotId}
                  onChange={(e) => setLotId(e.target.value)}
                  className="w-full px-3 py-2.5 sm:py-2 text-base sm:text-sm border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white font-medium"
                >
                  <option value="">Selecione o lote</option>
                  {exitLots.map((l) => (
                    <option key={l.id} value={l.id}>
                      {l.lot_number} — vence {formatDateBR(l.expiration_date)}
                      {l.expiration_date < today ? " (VENCIDO)" : ""} — saldo{" "}
                      {Number(l.quantity).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} {activeItem?.unit}
                    </option>
                  ))}
                </select>
                {!suggestedLot && (
                  <p className="mt-1 text-xs text-amber-700">
                    Nenhum lote dentro da validade com saldo. Escolha o lote manualmente.
                  </p>
                )}
                {chosenLot && numQty > Number(chosenLot.quantity) && (
                  <p className="mt-1 text-xs text-red-600 font-semibold">
                    O lote {chosenLot.lot_number} só tem{" "}
                    {Number(chosenLot.quantity).toLocaleString("pt-BR", { maximumFractionDigits: 3 })} {activeItem?.unit}.
                  </p>
                )}
              </div>
            )}

            {/* 3. Quantidade e Unidade */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-gray-700 mb-1">
                  Quantidade a {type === "in_purchase" ? "Adicionar" : "Baixar"} *
                </label>
                <div className="flex">
                  <input
                    type="number"
                    step="0.001"
                    min="0.001"
                    required
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    placeholder="Ex: 5 ou 0.500"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-l-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-bold text-gray-900"
                  />
                  <span className="px-3 py-2 text-xs border border-l-0 border-gray-300 rounded-r-xl bg-gray-50 text-gray-600 font-semibold flex items-center">
                    {activeItem?.unit || "un"}
                  </span>
                </div>
              </div>

              {type === "in_purchase" ? (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Custo Unitário da Compra (R$) *
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    required
                    value={unitCost}
                    onChange={(e) => setUnitCost(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white font-mono font-bold text-gray-900"
                  />
                </div>
              ) : type === "out_loss" ? (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Motivo da Perda *
                  </label>
                  <select
                    value={lossReason}
                    onChange={(e) => setLossReason(e.target.value as InventoryLossReason)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white font-medium"
                  >
                    <option value="waste">Desperdício / Sobra de serviço</option>
                    <option value="breakage">Quebra / Avaria física do frasco</option>
                    <option value="expired">Validade vencida (Anvisa)</option>
                    <option value="theft">Extravio / Furto</option>
                    <option value="other">Outro motivo operacional</option>
                  </select>
                </div>
              ) : (
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Variação de Atendimento
                  </label>
                  <select
                    value={serviceVariation}
                    onChange={(e) => setServiceVariation(e.target.value as any)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
                  >
                    <option value="small">Cabelo / Procedimento Pequeno (P)</option>
                    <option value="medium">Cabelo / Procedimento Médio (M)</option>
                    <option value="large">Cabelo / Procedimento Grande (G)</option>
                    <option value="custom">Uso personalizado / Geral</option>
                  </select>
                </div>
              )}
            </div>

            {/* Painel de Impacto Matemático (Projeção do CMP e Saldo) */}
            <div className="bg-slate-50 border border-gray-200/90 rounded-xl p-3 text-xs space-y-1.5">
              <div className="flex items-center justify-between text-gray-600">
                <span>Saldo Físico:</span>
                <span className="font-mono">
                  {currentStock.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}{" "}
                  {activeItem?.unit} →{" "}
                  <strong
                    className={
                      projectedStock < Number(activeItem?.min_stock)
                        ? "text-amber-600 font-bold"
                        : "text-gray-900 font-bold"
                    }
                  >
                    {projectedStock.toLocaleString("pt-BR", { maximumFractionDigits: 3 })}{" "}
                    {activeItem?.unit}
                  </strong>
                </span>
              </div>

              {type === "in_purchase" && (
                <>
                  <div className="flex items-center justify-between text-gray-600">
                    <span>Custo Médio Ponderado (CMP):</span>
                    <span className="font-mono">
                      R$ {currentAverageCost.toFixed(2)} →{" "}
                      <strong className="text-emerald-700 font-bold">
                        R$ {projectedAverageCost.toFixed(2)}
                      </strong>
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-gray-600 pt-1 border-t border-gray-200">
                    <span>Total da Entrada:</span>
                    <span className="font-mono font-bold text-gray-900">
                      R$ {(numQty * numUnitCost).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* Opção de Gerar Contas a Pagar na Compra */}
            {type === "in_purchase" && (
              <div className="p-3 bg-emerald-50/60 border border-emerald-200/70 rounded-xl space-y-2">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={createPayable}
                    onChange={(e) => setCreatePayable(e.target.checked)}
                    className="rounded text-emerald-600 focus:ring-emerald-500"
                  />
                  <span className="text-xs font-bold text-emerald-950">
                    💸 Gerar lançamento no Contas a Pagar
                  </span>
                </label>

                {createPayable && (
                  <div className="pt-2 border-t border-emerald-200/60 grid grid-cols-1 sm:grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-emerald-900 mb-0.5">
                        Data de Vencimento do Boleto *
                      </label>
                      <input
                        type="date"
                        required={createPayable}
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        className="w-full px-2.5 py-1.5 text-xs border border-emerald-300 rounded-lg bg-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-emerald-900 mb-0.5">
                        Nº Nota / Fatura / Pedido
                      </label>
                      <input
                        type="text"
                        value={documentRef}
                        onChange={(e) => setDocumentRef(e.target.value)}
                        placeholder="Ex: NF-e 12489"
                        className="w-full px-2.5 py-1.5 text-xs border border-emerald-300 rounded-lg bg-white focus:outline-none"
                      />
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Observações */}
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Observações / Detalhes (opcional)
              </label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Ex: Usado na coloração da cliente Mariana ou Compra distribuidor direto"
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
              />
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2 p-4 border-t border-gray-100 bg-gray-50/90 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 border border-gray-200 sm:border-transparent rounded-xl cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className={`w-full sm:w-auto px-5 py-2 text-white text-xs font-bold rounded-xl shadow-xs transition-all disabled:opacity-50 cursor-pointer ${
                type === "in_purchase"
                  ? "bg-emerald-600 hover:bg-emerald-700"
                  : type === "out_consumption"
                  ? "bg-blue-600 hover:bg-blue-700"
                  : "bg-rose-600 hover:bg-rose-700"
              }`}
            >
              {saving ? "Processando..." : "Confirmar Movimentação"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

