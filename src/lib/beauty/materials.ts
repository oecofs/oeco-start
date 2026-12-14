// =========================================================================
// Ficha técnica → insumos da comanda → baixa no estoque (migration 044)
// =========================================================================

import type { createClient } from "@/lib/supabase/client";
import type { BeautyOrderItem, BeautyOrderItemMaterial } from "@/types/beauty";
import { round2 } from "./commission";

type SupabaseBrowserClient = ReturnType<typeof createClient>;

/**
 * Copia a ficha técnica do serviço para o item recém-lançado na comanda.
 * Retorna as linhas criadas (vazio se o serviço não tem ficha).
 */
export async function copyServiceMaterialsToOrderItem(
  supabase: SupabaseBrowserClient,
  companyId: string,
  orderItemId: string,
  serviceId: string
): Promise<BeautyOrderItemMaterial[]> {
  const { data: ficha, error } = await supabase
    .from("beauty_service_materials")
    .select("inventory_item_id, quantity, inventory_item:inventory_items(id, name, unit, is_active)")
    .eq("service_id", serviceId);

  if (error) throw error;

  const rows = (ficha || [])
    .filter((f: any) => f.inventory_item && f.inventory_item.is_active !== false)
    .map((f: any) => ({
      company_id: companyId,
      order_item_id: orderItemId,
      inventory_item_id: f.inventory_item_id,
      item_name: f.inventory_item.name,
      unit: f.inventory_item.unit || "un",
      quantity: Number(f.quantity) || 0,
    }));

  if (rows.length === 0) return [];

  const { data, error: insErr } = await supabase
    .from("beauty_order_item_materials")
    .insert(rows)
    .select("*");

  if (insErr) throw insErr;
  return (data as BeautyOrderItemMaterial[]) || [];
}

/**
 * No fechamento da comanda: baixa os insumos de cada serviço no estoque (saída de consumo no Kardex),
 * grava o custo médio de cada insumo e o custo total no item (beauty_order_items.material_cost).
 *
 * Linhas que já têm inventory_transaction_id são puladas (não baixa duas vezes se o fechamento
 * for repetido depois de uma falha), mas o custo delas continua somando no item.
 */
export async function consumeOrderMaterials(
  supabase: SupabaseBrowserClient,
  companyId: string,
  serviceItems: BeautyOrderItem[],
  documentRef: string,
  customerName: string
): Promise<{ errors: string[] }> {
  const errors: string[] = [];

  for (const item of serviceItems) {
    const { data: materials, error: matErr } = await supabase
      .from("beauty_order_item_materials")
      .select("*")
      .eq("order_item_id", item.id);

    if (matErr) {
      errors.push(`${item.item_name}: ${matErr.message}`);
      continue;
    }

    let itemCost = 0;

    for (const mat of (materials as BeautyOrderItemMaterial[]) || []) {
      const qty = Number(mat.quantity) || 0;

      if (mat.inventory_transaction_id) {
        itemCost += Number(mat.total_cost) || 0;
        continue;
      }
      if (!mat.inventory_item_id || qty <= 0) continue;

      try {
        const { data: inv, error: invErr } = await supabase
          .from("inventory_items")
          .select("current_stock, average_cost")
          .eq("id", mat.inventory_item_id)
          .single();
        if (invErr) throw invErr;

        const unitCost = Number(inv?.average_cost) || 0;
        const totalCost = round2(unitCost * qty);
        const stockBefore = Number(inv?.current_stock) || 0;
        const stockAfter = Math.max(0, stockBefore - qty);

        const { data: tx, error: txErr } = await supabase
          .from("inventory_transactions")
          .insert({
            company_id: companyId,
            item_id: mat.inventory_item_id,
            type: "out_consumption",
            quantity: qty,
            unit_cost: unitCost,
            total_cost: totalCost,
            stock_before: stockBefore,
            stock_after: stockAfter,
            document_ref: documentRef,
            notes: `Insumo do serviço "${item.item_name}" — ${customerName}`,
          })
          .select("id")
          .single();
        if (txErr) throw txErr;

        const { error: stockErr } = await supabase
          .from("inventory_items")
          .update({ current_stock: stockAfter, updated_at: new Date().toISOString() })
          .eq("id", mat.inventory_item_id);
        if (stockErr) throw stockErr;

        const { error: matUpdErr } = await supabase
          .from("beauty_order_item_materials")
          .update({
            unit_cost: unitCost,
            total_cost: totalCost,
            inventory_transaction_id: tx?.id ?? null,
          })
          .eq("id", mat.id);
        if (matUpdErr) throw matUpdErr;

        itemCost += totalCost;
      } catch (err: any) {
        errors.push(`${mat.item_name}: ${err?.message || err}`);
      }
    }

    const { error: costErr } = await supabase
      .from("beauty_order_items")
      .update({ material_cost: round2(itemCost) })
      .eq("id", item.id);
    if (costErr) errors.push(`${item.item_name}: ${costErr.message}`);
  }

  return { errors };
}
