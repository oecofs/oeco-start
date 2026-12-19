"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useCompany } from "@/contexts/CompanyContext";
import { createClient } from "@/lib/supabase/client";
import { InventoryCategory, InventoryItem, InventoryLot } from "@/types/inventory";
import InventoryKPIs from "@/components/inventory/InventoryKPIs";
import ExpiryPanel from "@/components/inventory/ExpiryPanel";
import InventoryItemsTable from "@/components/inventory/InventoryItemsTable";
import RestockTable from "@/components/inventory/RestockTable";
import ItemModal from "@/components/inventory/ItemModal";
import MovementModal from "@/components/inventory/MovementModal";
import KardexDrawer from "@/components/inventory/KardexDrawer";
import CategoryManagerModal from "@/components/inventory/CategoryManagerModal";
import { InventoryTransactionType, InventoryLossReason } from "@/types/inventory";

// Data local em YYYY-MM-DD (toISOString usaria UTC e viraria o dia à noite no Brasil)
function localTodayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

export default function InventoryPage() {
  const { selectedCompany, isModuleAccessible } = useCompany();
  const supabase = createClient();

  // Aba ativa: "catalog" ou "restock"
  const [activeTab, setActiveTab] = useState<"catalog" | "restock">("catalog");

  const [items, setItems] = useState<InventoryItem[]>([]);
  const [categories, setCategories] = useState<InventoryCategory[]>([]);
  const [lots, setLots] = useState<InventoryLot[]>([]);
  const [loading, setLoading] = useState(true);

  // Modais e Estados de UI
  const [isItemModalOpen, setIsItemModalOpen] = useState(false);
  const [itemToEdit, setItemToEdit] = useState<InventoryItem | null>(null);

  const [isMovementModalOpen, setIsMovementModalOpen] = useState(false);
  const [itemForMovement, setItemForMovement] = useState<InventoryItem | null>(null);
  const [suggestedMovementQty, setSuggestedMovementQty] = useState<number | null>(null);

  const [isKardexOpen, setIsKardexOpen] = useState(false);
  const [itemForKardex, setItemForKardex] = useState<InventoryItem | null>(null);

  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);

  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  // 1. Carregar Itens e Categorias do Estoque
  const fetchData = useCallback(async () => {
    if (!selectedCompany) {
      setItems([]);
      setCategories([]);
      setLots([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    try {
      // Busca categorias
      const { data: catData, error: catError } = await supabase
        .from("inventory_categories")
        .select("*")
        .eq("company_id", selectedCompany.id)
        .order("name");

      if (catError) {
        console.error("Erro ao buscar categorias:", catError);
      } else {
        setCategories(catData || []);
      }

      // Busca itens de estoque
      const { data: itemData, error: itemError } = await supabase
        .from("inventory_items")
        .select("*")
        .eq("company_id", selectedCompany.id)
        .eq("is_active", true)
        .order("name");

      if (itemError) {
        console.error("Erro ao buscar itens de estoque:", itemError);
        setFeedback({
          type: "error",
          message: "Erro ao carregar itens do estoque: " + itemError.message,
        });
      } else {
        setItems(itemData || []);
      }

      // Busca lotes (inclui lotes zerados: o modal usa os números deles na entrada)
      const { data: lotData, error: lotError } = await supabase
        .from("inventory_lots")
        .select("*")
        .eq("company_id", selectedCompany.id);

      if (lotError) {
        console.error("Erro ao buscar lotes:", lotError);
      } else {
        setLots(lotData || []);
      }
    } catch (err: any) {
      console.error("Erro inesperado:", err);
    } finally {
      setLoading(false);
    }
  }, [selectedCompany, supabase]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  // Salvar Item (Criar ou Atualizar)
  async function handleSaveItem(
    itemData: Partial<InventoryItem>,
    opts?: { enableLots?: { lotNumber: string | null; expirationDate: string | null } }
  ) {
    if (!selectedCompany) return;

    try {
      let savedItemId: string | undefined = itemToEdit?.id;

      if (itemToEdit) {
        // Atualizar
        const { error } = await supabase
          .from("inventory_items")
          .update({
            ...itemData,
            updated_at: new Date().toISOString(),
          })
          .eq("id", itemToEdit.id)
          .eq("company_id", selectedCompany.id);

        if (error) throw error;

        setFeedback({
          type: "success",
          message: `Item "${itemData.name}" atualizado com sucesso!`,
        });
      } else {
        // Criar
        const { data: insertedItem, error } = await supabase
          .from("inventory_items")
          .insert({
            ...itemData,
            company_id: selectedCompany.id,
          })
          .select()
          .single();

        if (error) throw error;
        savedItemId = insertedItem?.id;

        // Se o saldo inicial for > 0, grava a primeira movimentação no Kardex
        if (itemData.current_stock && itemData.current_stock > 0 && insertedItem) {
          await supabase.from("inventory_transactions").insert({
            company_id: selectedCompany.id,
            item_id: insertedItem.id,
            type: "in_adjustment",
            quantity: itemData.current_stock,
            unit_cost: itemData.average_cost || 0,
            total_cost: (itemData.current_stock || 0) * (itemData.average_cost || 0),
            stock_before: 0,
            stock_after: itemData.current_stock,
            notes: "Saldo inicial registrado no cadastro do produto",
          });
        }

        setFeedback({
          type: "success",
          message: `Item "${itemData.name}" cadastrado com sucesso no catálogo!`,
        });
      }

      // Liga o controle de lote depois de salvar (o banco não aceita gravar direto)
      if (opts?.enableLots && savedItemId) {
        const { error: lotsError } = await supabase.rpc("inventory_enable_lots", {
          p_item_id: savedItemId,
          p_lot_number: opts.enableLots.lotNumber,
          p_expiration_date: opts.enableLots.expirationDate,
        });
        if (lotsError) {
          setFeedback({
            type: "error",
            message: `Item salvo, mas não foi possível ligar o controle de lote: ${lotsError.message}`,
          });
        }
      }

      setItemToEdit(null);
      fetchData();
    } catch (err: any) {
      console.error("Erro ao salvar item:", err);
      throw new Error(err.message || "Falha ao gravar item no banco.");
    }
  }

  // Registrar Movimentação (Entrada / Saída / Perda com recálculo de CMP)
  async function handleSaveMovement(data: {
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
  }) {
    if (!selectedCompany) return;

    const targetItem = items.find((i) => i.id === data.itemId);
    if (!targetItem) throw new Error("Item não encontrado.");

    // Item com controle de lote: o banco atualiza saldo, custo médio e lote.
    if (targetItem.track_lots) {
      try {
        let payableId: string | null = null;
        if (data.type === "in_purchase" && data.createPayable) {
          const now = new Date();
          const localToday = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
          const { data: payableData, error: payableError } = await supabase
            .from("payables")
            .insert({
              company_id: selectedCompany.id,
              description: `Compra Estoque: ${targetItem.name} (${data.quantity} ${targetItem.unit})`,
              amount: data.quantity * data.unitCost,
              due_date: data.dueDate || localToday,
              status: "open",
              notes: data.documentRef ? `Ref Doc/NF: ${data.documentRef}` : undefined,
            })
            .select("id")
            .single();
          if (!payableError && payableData?.id) payableId = payableData.id;
        }

        const { error: rpcError } = await supabase.rpc("inventory_lot_movement", {
          p_item_id: targetItem.id,
          p_type: data.type,
          p_quantity: data.quantity,
          p_unit_cost: data.unitCost,
          p_lot_id: data.lotId ?? null,
          p_lot_number: data.lotNumber ?? null,
          p_expiration_date: data.expirationDate ?? null,
          p_document_ref: data.documentRef || null,
          p_notes: data.notes || null,
          p_loss_reason: data.lossReason || null,
          p_payable_id: payableId,
        });
        if (rpcError) throw rpcError;

        const label =
          data.type === "in_purchase"
            ? "Entrada de compra"
            : data.type === "out_consumption"
            ? "Saída por consumo"
            : "Baixa por perda/avaria";
        setFeedback({
          type: "success",
          message: `${label} de ${data.quantity} ${targetItem.unit} registrada com sucesso para "${targetItem.name}"!`,
        });
        setItemForMovement(null);
        fetchData();
        return;
      } catch (err: any) {
        console.error("Erro ao registrar movimentação por lote:", err);
        throw new Error(err.message || "Erro ao salvar movimentação no banco.");
      }
    }

    const currentStock = Number(targetItem.current_stock) || 0;
    const currentAverageCost = Number(targetItem.average_cost) || 0;
    const numQty = data.quantity;
    const numUnitCost = data.unitCost;

    let stockAfter = currentStock;
    let newAverageCost = currentAverageCost;
    let newLastPurchaseCost = targetItem.last_purchase_cost;

    if (data.type === "in_purchase") {
      stockAfter = currentStock + numQty;
      newLastPurchaseCost = numUnitCost;
      if (stockAfter > 0) {
        // Fórmula do CMP: ((Estoque Atual * CMP Antigo) + (Qtd Nova * Custo Novo)) / (Estoque Atual + Qtd Nova)
        const currentTotal = currentStock * currentAverageCost;
        const newTotal = numQty * numUnitCost;
        newAverageCost = (currentTotal + newTotal) / stockAfter;
      }
    } else {
      stockAfter = Math.max(0, currentStock - numQty);
    }

    try {
      let createdPayableId: string | null = null;

      // 1. Opcional: Gerar lançamento no Contas a Pagar (payables) se for compra
      if (data.type === "in_purchase" && data.createPayable) {
        const totalAmount = numQty * numUnitCost;
        const dueDate = data.dueDate || new Date().toISOString().split("T")[0];

        const { data: payableData, error: payableError } = await supabase
          .from("payables")
          .insert({
            company_id: selectedCompany.id,
            description: `Compra Estoque: ${targetItem.name} (${numQty} ${targetItem.unit})`,
            amount: totalAmount,
            due_date: dueDate,
            status: "open",
            notes: data.documentRef ? `Ref Doc/NF: ${data.documentRef}` : undefined,
          })
          .select("id")
          .single();

        if (!payableError && payableData?.id) {
          createdPayableId = payableData.id;
        }
      }

      // 2. Gravar no Ledger / Kardex (inventory_transactions)
      const { error: txError } = await supabase.from("inventory_transactions").insert({
        company_id: selectedCompany.id,
        item_id: targetItem.id,
        type: data.type,
        quantity: numQty,
        unit_cost: numUnitCost,
        total_cost: numQty * numUnitCost,
        stock_before: currentStock,
        stock_after: stockAfter,
        payable_id: createdPayableId,
        document_ref: data.documentRef || null,
        loss_reason: data.lossReason || null,
        service_variation: data.serviceVariation || null,
        notes: data.notes || null,
      });

      if (txError) throw txError;

      // 3. Atualizar o item com novo saldo e CMP
      const { error: itemUpdateError } = await supabase
        .from("inventory_items")
        .update({
          current_stock: stockAfter,
          average_cost: newAverageCost,
          last_purchase_cost: newLastPurchaseCost,
          updated_at: new Date().toISOString(),
        })
        .eq("id", targetItem.id)
        .eq("company_id", selectedCompany.id);

      if (itemUpdateError) throw itemUpdateError;

      const typeLabel =
        data.type === "in_purchase"
          ? "Entrada de compra"
          : data.type === "out_consumption"
          ? "Saída por consumo"
          : "Baixa por perda/avaria";

      setFeedback({
        type: "success",
        message: `${typeLabel} de ${numQty} ${targetItem.unit} registrada com sucesso para "${targetItem.name}"! Saldo atual: ${stockAfter.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} ${targetItem.unit}.`,
      });

      setItemForMovement(null);
      fetchData();
    } catch (err: any) {
      console.error("Erro ao registrar movimentação:", err);
      throw new Error(err.message || "Erro ao salvar movimentação no banco.");
    }
  }

  // Deletar (Soft Delete desativando o item)
  async function handleDeleteItem(item: InventoryItem) {
    if (!selectedCompany) return;
    if (!confirm(`Deseja realmente desativar o item "${item.name}" do estoque?`)) {
      return;
    }

    try {
      const { error } = await supabase
        .from("inventory_items")
        .update({ is_active: false })
        .eq("id", item.id)
        .eq("company_id", selectedCompany.id);

      if (error) throw error;

      setFeedback({
        type: "success",
        message: `Item "${item.name}" desativado do estoque.`,
      });
      fetchData();
    } catch (err: any) {
      setFeedback({
        type: "error",
        message: "Erro ao desativar item: " + err.message,
      });
    }
  }

  // Validação de Permissão do Módulo
  const hasAccess = isModuleAccessible("inventory");

  if (!selectedCompany) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl text-xs font-semibold">
          Selecione uma empresa ativa para gerenciar o estoque.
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
            O módulo <strong>Materiais & Estoque</strong> não está ativado para a empresa{" "}
            <strong>{selectedCompany.name}</strong> ou seu usuário não possui permissão de acesso.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <span>📦 Materiais & Estoque</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-primary/10 text-primary font-bold">
              {items.length} item(ns)
            </span>
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Catálogo de insumos internos e produtos para revenda de{" "}
            <strong>{selectedCompany.name}</strong>.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setIsCategoryModalOpen(true)}
            className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs transition-all flex items-center gap-1.5 cursor-pointer bg-white"
          >
            <span>🏷️</span>
            <span>Categorias</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setItemForMovement(null);
              setIsMovementModalOpen(true);
            }}
            className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer"
          >
            <span>⚡</span>
            <span>Nova Movimentação</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setItemToEdit(null);
              setIsItemModalOpen(true);
            }}
            className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer"
          >
            <span>➕</span>
            <span>Novo Item</span>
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
            className="text-xs font-bold opacity-60 hover:opacity-100"
          >
            ✕
          </button>
        </div>
      )}

      {/* Cards de Métricas (KPIs) */}
      <InventoryKPIs items={items} lots={lots} today={localTodayStr()} loading={loading} />

      <ExpiryPanel lots={lots} items={items} today={localTodayStr()} />

      {/* Navegação por Abas (Catálogo Geral vs Reposição de Estoque) */}
      <div className="flex items-center gap-2 border-b border-gray-200">
        <button
          type="button"
          onClick={() => setActiveTab("catalog")}
          className={`pb-3 px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === "catalog"
              ? "border-primary text-primary"
              : "border-transparent text-gray-500 hover:text-gray-800"
          }`}
        >
          <span>📋 Catálogo Geral</span>
          <span className="text-[11px] px-2 py-0.2 rounded-full bg-gray-100 text-gray-600 font-semibold">
            {items.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab("restock")}
          className={`pb-3 px-3 text-xs font-bold border-b-2 transition-all flex items-center gap-2 cursor-pointer ${
            activeTab === "restock"
              ? "border-amber-600 text-amber-600"
              : "border-transparent text-gray-500 hover:text-gray-800"
          }`}
        >
          <span>⚠️ Reposição & Compras</span>
          {items.filter(
            (i) => Number(i.min_stock) > 0 && Number(i.current_stock) <= Number(i.min_stock)
          ).length > 0 && (
            <span className="text-[11px] px-2 py-0.2 rounded-full bg-amber-100 text-amber-800 font-bold">
              {
                items.filter(
                  (i) => Number(i.min_stock) > 0 && Number(i.current_stock) <= Number(i.min_stock)
                ).length
              }
            </span>
          )}
        </button>
      </div>

      {/* Conteúdo da Aba Selecionada */}
      {activeTab === "catalog" ? (
        <InventoryItemsTable
          items={items}
          lots={lots}
          categories={categories}
          loading={loading}
          onMovement={(item) => {
            setItemForMovement(item);
            setSuggestedMovementQty(null);
            setIsMovementModalOpen(true);
          }}
          onKardex={(item) => {
            setItemForKardex(item);
            setIsKardexOpen(true);
          }}
          onEdit={(item) => {
            setItemToEdit(item);
            setIsItemModalOpen(true);
          }}
          onDelete={handleDeleteItem}
        />
      ) : (
        <RestockTable
          items={items}
          categories={categories}
          loading={loading}
          onRestock={(item, suggestedQty) => {
            setItemForMovement(item);
            setSuggestedMovementQty(suggestedQty);
            setIsMovementModalOpen(true);
          }}
        />
      )}

      {/* Modal de Item (Novo / Edição) */}
      <ItemModal
        isOpen={isItemModalOpen}
        onClose={() => {
          setIsItemModalOpen(false);
          setItemToEdit(null);
        }}
        onSave={handleSaveItem}
        itemToEdit={itemToEdit}
        categories={categories}
        companyId={selectedCompany.id}
        onOpenCategoryManager={() => setIsCategoryModalOpen(true)}
      />

      {/* Modal de Movimentação Rápida (Entrada / Saída / Perda) */}
      <MovementModal
        isOpen={isMovementModalOpen}
        onClose={() => {
          setIsMovementModalOpen(false);
          setItemForMovement(null);
          setSuggestedMovementQty(null);
        }}
        items={items}
        lots={lots}
        preselectedItem={itemForMovement}
        initialQuantity={suggestedMovementQty}
        onSaveMovement={handleSaveMovement}
      />

      {/* Drawer do Extrato Kardex */}
      <KardexDrawer
        isOpen={isKardexOpen}
        onClose={() => {
          setIsKardexOpen(false);
          setItemForKardex(null);
        }}
        item={itemForKardex}
        companyId={selectedCompany.id}
      />

      {/* Modal de Gerenciamento de Categorias */}
      <CategoryManagerModal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
        categories={categories}
        companyId={selectedCompany.id}
        onCategorySaved={fetchData}
      />
    </div>
  );
}

