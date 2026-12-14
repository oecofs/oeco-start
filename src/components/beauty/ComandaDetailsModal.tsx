"use client";

import React, { useState, useEffect, useMemo } from "react";
import { createClient } from "@/lib/supabase/client";
import {
  BeautyOrder,
  BeautyOrderItem,
  BeautyOrderItemMaterial,
  BeautyProfessional,
  BeautyService,
} from "@/types/beauty";
import { InventoryItem } from "@/types/inventory";
import { copyServiceMaterialsToOrderItem, consumeOrderMaterials } from "@/lib/beauty/materials";
import { paymentLabel, resolveCommissionPct } from "@/lib/beauty/commission";
import { orderItemsChanged } from "@/lib/beauty/orderItemsChanged";

interface ComandaDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  order: BeautyOrder | null;
  companyId: string;
  professionals: BeautyProfessional[];
  services: BeautyService[];
  onOrderUpdated: () => void;
}

type PaymentMethodType = "pix" | "credit_card" | "debit_card" | "cash";

export default function ComandaDetailsModal({
  isOpen,
  onClose,
  order,
  companyId,
  professionals,
  services,
  onOrderUpdated,
}: ComandaDetailsModalProps) {
  const supabase = createClient();

  const [items, setItems] = useState<BeautyOrderItem[]>([]);
  const [loadingItems, setLoadingItems] = useState(false);
  const [inventoryProducts, setInventoryProducts] = useState<InventoryItem[]>([]);
  const [loadingProducts, setLoadingProducts] = useState(false);

  // Insumos (consumo interno) para a ficha de cada serviço lançado
  const [consumptionItems, setConsumptionItems] = useState<InventoryItem[]>([]);
  const [addingMaterialFor, setAddingMaterialFor] = useState<string | null>(null);
  const [newMaterialId, setNewMaterialId] = useState("");
  const [newMaterialQty, setNewMaterialQty] = useState("");

  // Aba de adição de item: 'service' ou 'product'
  const [itemTypeTab, setItemTypeTab] = useState<"service" | "product">("service");

  // Formulário: Adicionar Procedimento
  const [selectedServiceId, setSelectedServiceId] = useState("");
  const [selectedProfId, setSelectedProfId] = useState("");
  const [servicePrice, setServicePrice] = useState<string>("");
  const [serviceCommissionPct, setServiceCommissionPct] = useState<string>("");

  // Formulário: Adicionar Produto de Estoque
  const [selectedProductId, setSelectedProductId] = useState("");
  const [productQty, setProductQty] = useState<number>(1);
  const [productUnitPrice, setProductUnitPrice] = useState<string>("");

  // Seção de Fechamento / Checkout
  const [discountAmount, setDiscountAmount] = useState<number>(0);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethodType>("pix");
  const [creditInstallments, setCreditInstallments] = useState<number>(1);
  const [submittingCheckout, setSubmittingCheckout] = useState(false);
  const [submittingItem, setSubmittingItem] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // 1. Carrega itens da comanda e lista de produtos disponíveis em estoque
  useEffect(() => {
    if (!isOpen || !order?.id || !companyId) return;

    // Captura local para evitar perda de narrowing dentro de closures async
    const currentOrder = order;

    setFeedback(null);
    setDiscountAmount(Number(currentOrder.total_discount || 0));
    if (currentOrder.payment_method) {
      setPaymentMethod(currentOrder.payment_method as PaymentMethodType);
    }
    setCreditInstallments(Number(currentOrder.installments) || 1);
    setAddingMaterialFor(null);

    async function loadData() {
      setLoadingItems(true);
      setLoadingProducts(true);

      try {
        // Carrega itens da comanda (com os insumos de cada serviço)
        const { data: itemsData, error: itemsErr } = await supabase
          .from("beauty_order_items")
          .select(`
            *,
            professional:beauty_professionals(*),
            service:beauty_services(*),
            materials:beauty_order_item_materials(*)
          `)
          .eq("order_id", currentOrder.id)
          .order("created_at", { ascending: true });

        if (itemsErr) throw itemsErr;
        setItems(itemsData || []);

        // Carrega produtos de estoque para revenda balcão
        const { data: prodsData, error: prodsErr } = await supabase
          .from("inventory_items")
          .select("*")
          .eq("company_id", companyId)
          .eq("is_active", true)
          .in("purpose", ["resale", "hybrid"])
          .order("name");

        if (prodsErr) throw prodsErr;
        setInventoryProducts(prodsData || []);

        // Carrega insumos de consumo interno (para ajustar a ficha de cada serviço)
        const { data: consData, error: consErr } = await supabase
          .from("inventory_items")
          .select("*")
          .eq("company_id", companyId)
          .eq("is_active", true)
          .in("purpose", ["internal_consumption", "hybrid"])
          .order("name");

        if (consErr) throw consErr;
        setConsumptionItems(consData || []);
      } catch (err: any) {
        console.error("Erro ao carregar dados da comanda:", err);
        setFeedback({ type: "error", text: "Erro ao buscar dados: " + err.message });
      } finally {
        setLoadingItems(false);
        setLoadingProducts(false);
      }
    }

    loadData();
  }, [isOpen, order?.id, companyId, supabase]);

  // Atualiza preço e comissão ao escolher serviço ou profissional
  useEffect(() => {
    if (!selectedServiceId) return;
    const serv = services.find((s) => s.id === selectedServiceId);
    if (serv) {
      setServicePrice(String(serv.price || 0));
      // Regra única: % do serviço > % do profissional > 50
      const prof = professionals.find((p) => p.id === selectedProfId);
      const comm = resolveCommissionPct(serv.default_commission_pct, prof?.default_commission_pct);
      setServiceCommissionPct(String(comm));
    }
  }, [selectedServiceId, selectedProfId, services, professionals]);

  // Cálculos de Totais em Tempo Real — useMemo ANTES do return condicional (Regra dos Hooks)
  const subtotalServices = useMemo(() => {
    return items
      .filter((i) => i.item_type === "service")
      .reduce((sum, i) => sum + Number(i.subtotal || 0), 0);
  }, [items]);

  const subtotalProducts = useMemo(() => {
    return items
      .filter((i) => i.item_type === "product")
      .reduce((sum, i) => sum + Number(i.subtotal || 0), 0);
  }, [items]);

  // Atualiza preço ao escolher produto
  useEffect(() => {
    if (!selectedProductId) return;
    const prod = inventoryProducts.find((p) => p.id === selectedProductId);
    if (prod) {
      setProductUnitPrice(String(prod.sale_price || 0));
    }
  }, [selectedProductId, inventoryProducts]);

  if (!isOpen || !order) return null;

  // Alias com tipo não-nulo para uso seguro nos handlers assíncronos
  const safeOrder = order;

  const isClosed = safeOrder.status === "closed";
  const isCanceled = safeOrder.status === "canceled";
  const isEditable = !isClosed && !isCanceled;

  const grossTotal = subtotalServices + subtotalProducts;
  const netTotal = Math.max(0, grossTotal - (discountAmount || 0));

  // 2. Adicionar Procedimento
  async function handleAddServiceItem(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedServiceId || !selectedProfId) {
      alert("Selecione o serviço e o profissional responsável.");
      return;
    }

    const serv = services.find((s) => s.id === selectedServiceId);
    const prof = professionals.find((p) => p.id === selectedProfId);
    if (!serv || !prof) return;

    const price = parseFloat(servicePrice.replace(",", ".")) || 0;
    const commPct = parseFloat(serviceCommissionPct.replace(",", ".")) || 0;
    const profAmount = Number(((price * commPct) / 100).toFixed(2));
    const salonAmount = Number((price - profAmount).toFixed(2));

    setSubmittingItem(true);
    setFeedback(null);

    try {
      const { data: newItem, error: insertErr } = await supabase
        .from("beauty_order_items")
        .insert({
          company_id: companyId,
          order_id: safeOrder.id,
          item_type: "service",
          service_id: serv.id,
          professional_id: prof.id,
          item_name: serv.name,
          quantity: 1,
          unit_price: price,
          discount: 0,
          subtotal: price,
          commission_pct: commPct,
          professional_amount: profAmount,
          salon_amount: salonAmount,
          settlement_status: "pending",
        })
        .select(`
          *,
          professional:beauty_professionals(*),
          service:beauty_services(*)
        `)
        .single();

      if (insertErr) throw insertErr;

      // Copia a ficha técnica do serviço (insumos) para o item lançado
      let materialsWarning = "";
      try {
        newItem.materials = await copyServiceMaterialsToOrderItem(
          supabase,
          companyId,
          newItem.id,
          serv.id
        );
      } catch (matErr: any) {
        console.error("Erro ao copiar ficha técnica:", matErr);
        newItem.materials = [];
        materialsWarning = " (atenção: não foi possível carregar os insumos da ficha técnica)";
      }

      const updatedList = [...items, newItem];
      setItems(updatedList);

      // Recalcula totais da comanda
      const newTotalServices = updatedList
        .filter((i) => i.item_type === "service")
        .reduce((sum, i) => sum + Number(i.subtotal || 0), 0);
      const newGross = newTotalServices + subtotalProducts;
      const newNet = Math.max(0, newGross - discountAmount);

      await supabase
        .from("beauty_orders")
        .update({
          total_services: newTotalServices,
          total_amount: newNet,
          updated_at: new Date().toISOString(),
        })
        .eq("id", safeOrder.id);

      setSelectedServiceId("");
      setServicePrice("");
      setFeedback({
        type: materialsWarning ? "error" : "success",
        text: `Procedimento "${serv.name}" adicionado!${materialsWarning}`,
      });
      onOrderUpdated();
    } catch (err: any) {
      console.error(err);
      setFeedback({ type: "error", text: "Erro ao adicionar procedimento: " + err.message });
    } finally {
      setSubmittingItem(false);
    }
  }

  // 3. Adicionar Produto do Estoque
  async function handleAddProductItem(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedProductId) {
      alert("Selecione o produto de estoque.");
      return;
    }

    const prod = inventoryProducts.find((p) => p.id === selectedProductId);
    if (!prod) return;

    if (productQty > prod.current_stock) {
      if (!confirm(`Atenção: O estoque atual deste produto é de apenas ${prod.current_stock} un. Deseja vender mesmo assim?`)) {
        return;
      }
    }

    const unitPrice = parseFloat(productUnitPrice.replace(",", ".")) || 0;
    const subtotal = Number((unitPrice * productQty).toFixed(2));

    setSubmittingItem(true);
    setFeedback(null);

    try {
      const { data: newItem, error: insertErr } = await supabase
        .from("beauty_order_items")
        .insert({
          company_id: companyId,
          order_id: safeOrder.id,
          item_type: "product",
          material_id: prod.id,
          item_name: prod.name,
          quantity: productQty,
          unit_price: unitPrice,
          discount: 0,
          subtotal: subtotal,
          commission_pct: 0,
          professional_amount: 0,
          salon_amount: subtotal,
          settlement_status: "pending",
        })
        .select(`
          *,
          professional:beauty_professionals(*),
          service:beauty_services(*)
        `)
        .single();

      if (insertErr) throw insertErr;

      const updatedList = [...items, newItem];
      setItems(updatedList);

      // Recalcula totais da comanda
      const newTotalProducts = updatedList
        .filter((i) => i.item_type === "product")
        .reduce((sum, i) => sum + Number(i.subtotal || 0), 0);
      const newGross = subtotalServices + newTotalProducts;
      const newNet = Math.max(0, newGross - discountAmount);

      await supabase
        .from("beauty_orders")
        .update({
          total_products: newTotalProducts,
          total_amount: newNet,
          updated_at: new Date().toISOString(),
        })
        .eq("id", safeOrder.id);

      setSelectedProductId("");
      setProductQty(1);
      setProductUnitPrice("");
      setFeedback({ type: "success", text: `Produto "${prod.name}" adicionado!` });
      onOrderUpdated();
    } catch (err: any) {
      console.error(err);
      setFeedback({ type: "error", text: "Erro ao adicionar produto: " + err.message });
    } finally {
      setSubmittingItem(false);
    }
  }

  // 4. Remover Item da Comanda
  async function handleRemoveItem(itemId: string) {
    if (!isEditable) return;
    if (!confirm("Deseja remover este item da comanda?")) return;

    try {
      const { error: delErr } = await supabase
        .from("beauty_order_items")
        .delete()
        .eq("id", itemId);

      if (delErr) throw delErr;

      const updatedList = items.filter((i) => i.id !== itemId);
      setItems(updatedList);

      const newTotalServices = updatedList
        .filter((i) => i.item_type === "service")
        .reduce((sum, i) => sum + Number(i.subtotal || 0), 0);
      const newTotalProducts = updatedList
        .filter((i) => i.item_type === "product")
        .reduce((sum, i) => sum + Number(i.subtotal || 0), 0);
      const newGross = newTotalServices + newTotalProducts;
      const newNet = Math.max(0, newGross - discountAmount);

      await supabase
        .from("beauty_orders")
        .update({
          total_services: newTotalServices,
          total_products: newTotalProducts,
          total_amount: newNet,
          updated_at: new Date().toISOString(),
        })
        .eq("id", safeOrder.id);

      setFeedback({ type: "success", text: "Item removido da comanda." });
      onOrderUpdated();
    } catch (err: any) {
      console.error(err);
      setFeedback({ type: "error", text: "Erro ao remover item: " + err.message });
    }
  }

  // 4b. Insumos do serviço (ficha técnica da comanda) — editáveis enquanto a comanda está aberta
  function replaceItemMaterials(
    orderItemId: string,
    updater: (list: BeautyOrderItemMaterial[]) => BeautyOrderItemMaterial[]
  ) {
    setItems((prev) =>
      prev.map((it) =>
        it.id === orderItemId ? { ...it, materials: updater(it.materials || []) } : it
      )
    );
  }

  async function handleUpdateMaterialQty(orderItemId: string, mat: BeautyOrderItemMaterial, rawQty: string) {
    if (!isEditable) return;
    const qty = parseFloat(rawQty.replace(",", "."));
    if (isNaN(qty) || qty < 0 || qty === Number(mat.quantity)) return;

    const { error } = await supabase
      .from("beauty_order_item_materials")
      .update({ quantity: qty })
      .eq("id", mat.id);

    if (error) {
      setFeedback({ type: "error", text: "Erro ao atualizar insumo: " + error.message });
      return;
    }
    replaceItemMaterials(orderItemId, (list) =>
      list.map((m) => (m.id === mat.id ? { ...m, quantity: qty } : m))
    );
  }

  async function handleRemoveMaterial(orderItemId: string, matId: string) {
    if (!isEditable) return;
    const { error } = await supabase.from("beauty_order_item_materials").delete().eq("id", matId);
    if (error) {
      setFeedback({ type: "error", text: "Erro ao remover insumo: " + error.message });
      return;
    }
    replaceItemMaterials(orderItemId, (list) => list.filter((m) => m.id !== matId));
  }

  async function handleAddMaterial(orderItemId: string) {
    if (!isEditable) return;
    const inv = consumptionItems.find((c) => c.id === newMaterialId);
    const qty = parseFloat(newMaterialQty.replace(",", "."));
    if (!inv || isNaN(qty) || qty <= 0) {
      alert("Selecione o insumo e informe a quantidade gasta.");
      return;
    }

    const { data, error } = await supabase
      .from("beauty_order_item_materials")
      .insert({
        company_id: companyId,
        order_item_id: orderItemId,
        inventory_item_id: inv.id,
        item_name: inv.name,
        unit: inv.unit || "un",
        quantity: qty,
      })
      .select("*")
      .single();

    if (error) {
      setFeedback({ type: "error", text: "Erro ao adicionar insumo: " + error.message });
      return;
    }
    replaceItemMaterials(orderItemId, (list) => [...list, data as BeautyOrderItemMaterial]);
    setAddingMaterialFor(null);
    setNewMaterialId("");
    setNewMaterialQty("");
  }

  // 5. Checkout & Fechamento da Comanda
  async function handleCheckoutOrder() {
    if (!isEditable) return;
    if (items.length === 0) {
      alert("A comanda não possui itens. Adicione ao menos um procedimento ou produto antes de fechar.");
      return;
    }

    const numStr = String(safeOrder.order_number).padStart(4, "0");
    if (!confirm(`Confirmar o fechamento da Comanda #${numStr} no valor total de R$ ${netTotal.toFixed(2)} via ${paymentMethod.toUpperCase()}?`)) {
      return;
    }

    setSubmittingCheckout(true);
    setFeedback(null);

    try {
      // Confere no banco se a comanda mudou desde que a tela foi aberta
      // (o profissional pode lançar ou remover serviço dele a qualquer momento)
      const { data: freshOrder, error: freshOrderErr } = await supabase
        .from("beauty_orders")
        .select("status")
        .eq("id", safeOrder.id)
        .single();
      if (freshOrderErr) throw freshOrderErr;
      if (freshOrder.status !== "open") {
        setFeedback({ type: "error", text: "Esta comanda não está mais aberta. Feche esta janela e confira a lista." });
        onOrderUpdated();
        return;
      }

      const { data: freshItems, error: freshItemsErr } = await supabase
        .from("beauty_order_items")
        .select(`
          *,
          professional:beauty_professionals(*),
          service:beauty_services(*),
          materials:beauty_order_item_materials(*)
        `)
        .eq("order_id", safeOrder.id)
        .order("created_at", { ascending: true });
      if (freshItemsErr) throw freshItemsErr;
      if (orderItemsChanged(items, freshItems || [])) {
        setItems(freshItems || []);
        setFeedback({ type: "error", text: "A comanda mudou enquanto você fechava. Confira os itens e feche de novo." });
        return;
      }

      const nowIso = new Date().toISOString();
      const todayStr = nowIso.split("T")[0];
      const monthRefStr = todayStr.slice(0, 7);

      // A. Gera lançamento no Contas a Receber (receivables) já liquidado
      let receivableId: string | null = null;
      try {
        const { data: recData, error: recErr } = await supabase
          .from("receivables")
          .insert({
            company_id: companyId,
            customer_id: safeOrder.customer_id || null,
            client_name: safeOrder.customer_name,
            description: `Comanda #${numStr} - ${safeOrder.customer_name}`,
            amount: netTotal,
            received_amount: netTotal,
            due_date: todayStr,
            status: "received",
            received_at: nowIso,
            month_ref: monthRefStr,
            is_active: true,
          })
          .select("id")
          .single();

        if (!recErr && recData) {
          receivableId = recData.id;
        }
      } catch (e) {
        console.warn("Não foi possível gerar receivable automático:", e);
      }

      // B. Baixa Automática no Estoque (para produtos vendidos)
      for (const it of items) {
        if (it.item_type === "product" && it.material_id) {
          try {
            // Busca saldo atual do item
            const { data: currentItem } = await supabase
              .from("inventory_items")
              .select("current_stock, last_purchase_cost, average_cost")
              .eq("id", it.material_id)
              .single();

            const curStock = Number(currentItem?.current_stock || 0);
            const soldQty = Number(it.quantity || 1);
            const newStock = Math.max(0, curStock - soldQty);

            // Grava transação no kardex de estoque
            await supabase.from("inventory_transactions").insert({
              company_id: companyId,
              item_id: it.material_id,
              type: "out_sale",
              quantity: soldQty,
              unit_cost: currentItem?.average_cost || 0,
              total_cost: (currentItem?.average_cost || 0) * soldQty,
              stock_before: curStock,
              stock_after: newStock,
              document_ref: `Comanda #${numStr}`,
              notes: `Venda balcão para ${safeOrder.customer_name}`,
            });

            // Atualiza saldo na tabela de itens
            await supabase
              .from("inventory_items")
              .update({
                current_stock: newStock,
                updated_at: nowIso,
              })
              .eq("id", it.material_id);
          } catch (stkErr) {
            console.error(`Erro ao baixar estoque do item ${it.material_id}:`, stkErr);
          }
        }
      }

      // B2. Baixa dos insumos usados nos serviços + custo para o acerto de comissões
      const { errors: materialErrors } = await consumeOrderMaterials(
        supabase,
        companyId,
        items.filter((it) => it.item_type === "service"),
        `Comanda #${numStr}`,
        safeOrder.customer_name
      );
      if (materialErrors.length > 0) {
        console.error("Erros na baixa de insumos:", materialErrors);
      }

      // C. Atualiza status de agendamento vinculado para "completed"
      await supabase
        .from("beauty_appointments")
        .update({ status: "completed" })
        .eq("order_id", safeOrder.id);

      // D. Fecha a Comanda
      const { error: closeErr } = await supabase
        .from("beauty_orders")
        .update({
          status: "closed",
          payment_method: paymentMethod,
          installments: paymentMethod === "credit_card" ? creditInstallments : 1,
          total_services: subtotalServices,
          total_products: subtotalProducts,
          total_discount: discountAmount,
          total_amount: netTotal,
          receivable_id: receivableId,
          closed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("id", safeOrder.id);

      if (closeErr) throw closeErr;

      if (materialErrors.length > 0) {
        setFeedback({
          type: "error",
          text: `Comanda #${numStr} fechada, mas a baixa de alguns insumos falhou (${materialErrors.join("; ")}). Confira o Estoque.`,
        });
        onOrderUpdated();
        return;
      }

      setFeedback({
        type: "success",
        text: `Comanda #${numStr} finalizada com sucesso! Recebível gerado e estoque atualizado.`,
      });

      onOrderUpdated();
      setTimeout(() => {
        onClose();
      }, 1500);
    } catch (err: any) {
      console.error(err);
      setFeedback({ type: "error", text: "Erro ao fechar comanda: " + err.message });
    } finally {
      setSubmittingCheckout(false);
    }
  }

  const orderNum = String(safeOrder.order_number).padStart(4, "0");

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in">
      <div className="bg-white rounded-3xl max-w-4xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-gray-100 overflow-hidden">
        {/* Cabeçalho */}
        <div className="p-5 sm:p-6 border-b border-gray-100 flex items-start justify-between gap-4 bg-gradient-to-r from-purple-50/60 via-white to-primary/5">
          <div>
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm font-extrabold bg-purple-100 text-purple-800 px-2.5 py-1 rounded-xl border border-purple-200">
                #{orderNum}
              </span>
              <h2 className="text-base sm:text-lg font-extrabold text-gray-900 tracking-tight">
                {safeOrder.customer_name}
              </h2>
              {isClosed ? (
                <span className="text-[10px] bg-emerald-100 text-emerald-800 font-extrabold px-2 py-0.5 rounded-full border border-emerald-200">
                  Fechada
                </span>
              ) : isCanceled ? (
                <span className="text-[10px] bg-rose-100 text-rose-800 font-extrabold px-2 py-0.5 rounded-full border border-rose-200">
                  Cancelada
                </span>
              ) : (
                <span className="text-[10px] bg-purple-100 text-purple-800 font-extrabold px-2 py-0.5 rounded-full border border-purple-200 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-purple-600 animate-pulse" />
                  <span>Em Atendimento</span>
                </span>
              )}
            </div>

            <div className="flex items-center gap-3 text-xs text-gray-500 mt-1.5">
              {order.customer_phone && (
                <span className="font-mono">📱 {order.customer_phone}</span>
              )}
              <span>•</span>
              <span>
                Aberta em{" "}
                {new Date(order.opened_at).toLocaleDateString("pt-BR")}{" "}
                às {new Date(order.opened_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
              </span>
              {order.closed_at && (
                <>
                  <span>•</span>
                  <span>
                    Fechada às{" "}
                    {new Date(order.closed_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}
                  </span>
                </>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center text-sm font-bold transition-colors cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Mensagem de Feedback */}
        {feedback && (
          <div className="px-6 pt-4">
            <div
              className={`p-3.5 rounded-2xl text-xs font-semibold flex items-center gap-2 ${
                feedback.type === "success"
                  ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                  : "bg-red-50 border border-red-200 text-red-800"
              }`}
            >
              <span>{feedback.type === "success" ? "✓" : "⚠️"}</span>
              <span>{feedback.text}</span>
            </div>
          </div>
        )}

        {/* Conteúdo com Scroll */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-6 flex-1">
          {/* ============================================================ */}
          {/* TABELA DE ITENS LANÇADOS                                     */}
          {/* ============================================================ */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-700 flex items-center gap-1.5">
                <span>📋</span>
                <span>Itens da Comanda ({items.length})</span>
              </h3>
              <span className="text-[11px] font-semibold text-gray-400">
                Procedimentos + Produtos de Balcão
              </span>
            </div>

            {loadingItems ? (
              <div className="p-8 text-center text-xs text-gray-400 bg-gray-50 rounded-2xl">
                Carregando itens...
              </div>
            ) : items.length === 0 ? (
              <div className="p-6 text-center text-xs text-gray-500 bg-gray-50 border border-dashed border-gray-200 rounded-2xl space-y-1">
                <span className="text-xl block">🛒</span>
                <strong className="block text-gray-700">Nenhum item lançado ainda.</strong>
                <p className="text-[11px] text-gray-400">
                  Adicione procedimentos realizados ou produtos de revenda abaixo.
                </p>
              </div>
            ) : (
              <div className="border border-gray-200 rounded-2xl overflow-hidden bg-white shadow-2xs divide-y divide-gray-100">
                {items.map((it) => {
                  const isService = it.item_type === "service";
                  const profName = it.professional?.name || "Salão";

                  const itemMaterials = it.materials || [];
                  const showMaterials = isService && (isEditable || itemMaterials.length > 0);

                  return (
                    <div key={it.id} className="hover:bg-slate-50/60 transition-colors">
                    <div className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                      <div className="flex items-center gap-3">
                        <span className="text-base p-2 bg-gray-100 rounded-xl">
                          {isService ? "✂️" : "📦"}
                        </span>
                        <div>
                          <strong className="text-xs font-bold text-gray-900 block">
                            {it.item_name}
                          </strong>
                          <div className="flex items-center gap-2 text-[11px] text-gray-500 mt-0.5">
                            {isService ? (
                              <span className="text-primary font-medium">
                                Profissional: <strong>{profName}</strong> (Comissão: {it.commission_pct}%)
                              </span>
                            ) : (
                              <span className="text-gray-500">
                                Produto de Revenda ({it.quantity} un)
                              </span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                        <div className="text-right">
                          <span className="text-[10px] text-gray-400 block font-semibold">
                            {it.quantity > 1 ? `${it.quantity}x R$ ${Number(it.unit_price).toFixed(2)}` : "Valor"}
                          </span>
                          <strong className="text-xs font-extrabold text-gray-900">
                            R$ {Number(it.subtotal).toFixed(2)}
                          </strong>
                        </div>

                        {isEditable && (
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(it.id)}
                            className="p-1.5 text-gray-300 hover:text-rose-600 rounded-lg transition-colors cursor-pointer"
                            title="Remover item"
                          >
                            🗑️
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Insumos gastos no serviço (ficha técnica da comanda) */}
                    {showMaterials && (
                      <div className="px-3.5 pb-3 -mt-1 sm:pl-14">
                        <div className="bg-amber-50/50 border border-amber-100 rounded-xl p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-amber-900">
                            <span>
                              🧪 Insumos gastos
                              {itemMaterials.length === 0 && (
                                <span className="font-normal text-amber-700/80"> — nenhum (serviço sem ficha técnica)</span>
                              )}
                            </span>
                            {!isEditable && Number(it.material_cost) > 0 && (
                              <span>Custo: R$ {Number(it.material_cost).toFixed(2)}</span>
                            )}
                          </div>

                          {itemMaterials.map((m) => (
                            <div key={m.id} className="flex items-center justify-between gap-2 text-[11px] text-gray-700">
                              <span className="truncate">{m.item_name}</span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                {isEditable ? (
                                  <>
                                    <input
                                      type="number"
                                      min={0}
                                      step="0.001"
                                      defaultValue={Number(m.quantity)}
                                      onBlur={(e) => handleUpdateMaterialQty(it.id, m, e.target.value)}
                                      className="w-20 px-2 py-0.5 border border-amber-200 rounded-lg text-right text-[11px] font-bold bg-white"
                                      title="Quantidade gasta neste atendimento"
                                    />
                                    <span className="text-gray-500 w-6">{m.unit}</span>
                                    <button
                                      type="button"
                                      onClick={() => handleRemoveMaterial(it.id, m.id)}
                                      className="text-gray-300 hover:text-rose-600 cursor-pointer px-1"
                                      title="Remover insumo"
                                    >
                                      ✕
                                    </button>
                                  </>
                                ) : (
                                  <span className="font-mono">
                                    {Number(m.quantity)} {m.unit}
                                    {Number(m.total_cost) > 0 && ` · R$ ${Number(m.total_cost).toFixed(2)}`}
                                  </span>
                                )}
                              </div>
                            </div>
                          ))}

                          {isEditable &&
                            (addingMaterialFor === it.id ? (
                              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                <select
                                  value={newMaterialId}
                                  onChange={(e) => setNewMaterialId(e.target.value)}
                                  className="flex-1 min-w-[140px] px-2 py-1 border border-amber-200 rounded-lg bg-white text-[11px]"
                                >
                                  <option value="">Selecione o insumo...</option>
                                  {consumptionItems.map((c) => (
                                    <option key={c.id} value={c.id}>
                                      {c.name}
                                      {c.brand ? ` (${c.brand})` : ""} [{c.unit}]
                                    </option>
                                  ))}
                                </select>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  value={newMaterialQty}
                                  onChange={(e) => setNewMaterialQty(e.target.value)}
                                  placeholder="Qtd"
                                  className="w-20 px-2 py-1 border border-amber-200 rounded-lg bg-white text-[11px] text-right font-bold"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleAddMaterial(it.id)}
                                  className="bg-amber-600 hover:bg-amber-700 text-white text-[11px] font-bold px-2.5 py-1 rounded-lg cursor-pointer"
                                >
                                  Adicionar
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setAddingMaterialFor(null)}
                                  className="text-[11px] font-semibold text-gray-500 hover:text-gray-800 px-1 cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setAddingMaterialFor(it.id);
                                  setNewMaterialId("");
                                  setNewMaterialQty("");
                                }}
                                className="text-[11px] font-bold text-amber-800 hover:text-amber-950 cursor-pointer"
                              >
                                + Adicionar insumo
                              </button>
                            ))}
                        </div>
                      </div>
                    )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* ============================================================ */}
          {/* ADICIONAR NOVOS ITENS (APENAS SE COMANDA ESTIVER ABERTA)      */}
          {/* ============================================================ */}
          {isEditable && (
            <div className="bg-slate-50 border border-gray-200/80 rounded-2xl p-4 sm:p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-gray-200 pb-3">
                <span className="text-xs font-bold text-gray-800">
                  + Adicionar Item à Comanda
                </span>

                {/* Alternância de Tipo */}
                <div className="flex bg-white p-0.5 rounded-xl border border-gray-200 text-xs font-bold">
                  <button
                    type="button"
                    onClick={() => setItemTypeTab("service")}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                      itemTypeTab === "service"
                        ? "bg-primary text-white shadow-2xs"
                        : "text-gray-500 hover:text-gray-900"
                    }`}
                  >
                    <span>✂️ Procedimento</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setItemTypeTab("product")}
                    className={`px-3 py-1.5 rounded-lg transition-all cursor-pointer flex items-center gap-1.5 ${
                      itemTypeTab === "product"
                        ? "bg-primary text-white shadow-2xs"
                        : "text-gray-500 hover:text-gray-900"
                    }`}
                  >
                    <span>📦 Produto Balcão</span>
                  </button>
                </div>
              </div>

              {/* Form 1: Adicionar Procedimento */}
              {itemTypeTab === "service" && (
                <form onSubmit={handleAddServiceItem} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                      Procedimento / Serviço *
                    </label>
                    <select
                      value={selectedServiceId}
                      onChange={(e) => setSelectedServiceId(e.target.value)}
                      required
                      className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-xs font-semibold text-gray-900"
                    >
                      <option value="">Selecione o procedimento...</option>
                      {services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} — R$ {Number(s.price).toFixed(2)}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                      Profissional Executor *
                    </label>
                    <select
                      value={selectedProfId}
                      onChange={(e) => setSelectedProfId(e.target.value)}
                      required
                      className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-xs font-semibold text-gray-900"
                    >
                      <option value="">Selecione...</option>
                      {professionals.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                      Valor (R$) *
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={servicePrice}
                        onChange={(e) => setServicePrice(e.target.value)}
                        required
                        className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-xs font-bold text-gray-900"
                        placeholder="0,00"
                      />
                      <button
                        type="submit"
                        disabled={submittingItem}
                        className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-4 py-2 rounded-xl transition-all cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        {submittingItem ? "..." : "+"}
                      </button>
                    </div>
                  </div>
                </form>
              )}

              {/* Form 2: Adicionar Produto */}
              {itemTypeTab === "product" && (
                <form onSubmit={handleAddProductItem} className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                      Produto de Revenda (Estoque) *
                    </label>
                    <select
                      value={selectedProductId}
                      onChange={(e) => setSelectedProductId(e.target.value)}
                      required
                      className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-xs font-semibold text-gray-900"
                    >
                      <option value="">Selecione o produto...</option>
                      {inventoryProducts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} {p.brand ? `(${p.brand})` : ""} — R$ {Number(p.sale_price).toFixed(2)} [Estoque: {p.current_stock}]
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                      Quantidade
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={999}
                      value={productQty}
                      onChange={(e) => setProductQty(parseInt(e.target.value || "1", 10))}
                      required
                      className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-xs font-bold text-gray-900"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                      Preço Unit. (R$) *
                    </label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={productUnitPrice}
                        onChange={(e) => setProductUnitPrice(e.target.value)}
                        required
                        className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-xs font-bold text-gray-900"
                        placeholder="0,00"
                      />
                      <button
                        type="submit"
                        disabled={submittingItem}
                        className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-4 py-2 rounded-xl transition-all cursor-pointer shrink-0 disabled:opacity-50"
                      >
                        {submittingItem ? "..." : "+"}
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          )}

          {/* ============================================================ */}
          {/* SEÇÃO DE CHECKOUT & FECHAMENTO                               */}
          {/* ============================================================ */}
          <div className="bg-gradient-to-br from-white to-slate-50 border border-gray-200 rounded-3xl p-5 sm:p-6 space-y-5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-gray-800 flex items-center gap-1.5">
              <span>💳</span>
              <span>Resumo & Pagamento</span>
            </h3>

            {/* Linhas de Valores */}
            <div className="space-y-2 text-xs text-gray-600">
              <div className="flex justify-between">
                <span>Subtotal Serviços:</span>
                <span className="font-semibold text-gray-900">R$ {subtotalServices.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Subtotal Produtos:</span>
                <span className="font-semibold text-gray-900">R$ {subtotalProducts.toFixed(2)}</span>
              </div>

              {isEditable ? (
                <div className="flex items-center justify-between pt-1 border-t border-gray-100">
                  <span className="font-medium text-gray-600">Desconto Especial (R$):</span>
                  <input
                    type="number"
                    min={0}
                    step="0.50"
                    value={discountAmount || ""}
                    onChange={(e) => setDiscountAmount(parseFloat(e.target.value || "0"))}
                    placeholder="0,00"
                    className="w-24 px-2 py-1 border border-gray-300 rounded-lg text-right text-xs font-bold text-rose-600 bg-white"
                  />
                </div>
              ) : (
                order.total_discount > 0 && (
                  <div className="flex justify-between text-rose-600 font-semibold pt-1 border-t border-gray-100">
                    <span>Desconto Concedido:</span>
                    <span>- R$ {Number(order.total_discount).toFixed(2)}</span>
                  </div>
                )
              )}

              <div className="flex items-center justify-between pt-2 border-t border-gray-200">
                <span className="text-sm font-extrabold text-gray-900 uppercase tracking-tight">
                  Total Final a Pagar:
                </span>
                <span className="text-xl sm:text-2xl font-black text-emerald-600">
                  R$ {netTotal.toFixed(2)}
                </span>
              </div>
            </div>

            {/* Seletor de Forma de Pagamento */}
            {isEditable && (
              <div className="space-y-3 pt-3 border-t border-gray-100">
                <label className="text-xs font-extrabold uppercase tracking-wider text-gray-700 block">
                  Forma de Pagamento Balcão:
                </label>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {[
                    { id: "pix", label: "Pix", icon: "📱" },
                    { id: "credit_card", label: "Cartão de Crédito", icon: "💳" },
                    { id: "debit_card", label: "Cartão de Débito", icon: "💳" },
                    { id: "cash", label: "Dinheiro", icon: "💵" },
                  ].map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setPaymentMethod(m.id as PaymentMethodType)}
                      className={`p-3 rounded-2xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center gap-1 ${
                        paymentMethod === m.id
                          ? "bg-emerald-600 text-white border-emerald-600 shadow-sm font-bold scale-102"
                          : "bg-white text-gray-700 border-gray-200 hover:border-gray-300"
                      }`}
                    >
                      <span className="text-base">{m.icon}</span>
                      <span className="text-xs">{m.label}</span>
                    </button>
                  ))}
                </div>

                {paymentMethod === "credit_card" && (
                  <div className="bg-emerald-50/50 border border-emerald-200 p-3 rounded-2xl flex items-center justify-between text-xs">
                    <span className="font-semibold text-emerald-900">Número de Parcelas:</span>
                    <select
                      value={creditInstallments}
                      onChange={(e) => setCreditInstallments(parseInt(e.target.value, 10))}
                      className="px-3 py-1.5 border border-emerald-300 rounded-xl bg-white text-xs font-bold text-emerald-900"
                    >
                      {[1, 2, 3, 4, 5, 6, 10, 12].map((n) => (
                        <option key={n} value={n}>
                          {n}x de R$ {(netTotal / n).toFixed(2)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Botão de Finalizar & Fechar Comanda */}
                <div className="pt-2 flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={handleCheckoutOrder}
                    disabled={submittingCheckout || items.length === 0}
                    className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold px-8 py-3.5 rounded-2xl shadow-md transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2"
                  >
                    {submittingCheckout ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                        <span>Processando Fechamento...</span>
                      </>
                    ) : (
                      <>
                        <span>✓</span>
                        <span>Fechar Comanda & Liquidar (R$ {netTotal.toFixed(2)})</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {isClosed && (
              <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-2xl text-xs text-emerald-900 flex items-center justify-between">
                <div>
                  <strong className="block font-bold">Comanda Finalizada e Liquidada!</strong>
                  <span className="text-[11px] text-emerald-700">
                    Forma de Pagamento: <strong>{paymentLabel(safeOrder.payment_method, safeOrder.installments)}</strong> • Lançamento gerado no Contas a Receber.
                  </span>
                </div>
                <span className="text-xl">✅</span>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
