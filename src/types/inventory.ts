export type InventoryPurpose = "internal_consumption" | "resale" | "hybrid";

export type InventoryUnit = "un" | "cx" | "pct" | "kg" | "g" | "l" | "ml" | "m" | "cm";

export interface InventoryCategory {
  id: string;
  company_id: string;
  name: string;
  description?: string | null;
  created_at: string;
}

export interface InventoryItem {
  id: string;
  company_id: string;
  category_id?: string | null;
  preferred_supplier_id?: string | null;
  sku?: string | null;
  barcode?: string | null;
  name: string;
  brand?: string | null;
  description?: string | null;
  purpose: InventoryPurpose;
  unit: InventoryUnit;
  
  // Granularidade e Conteúdo Líquido por Frasco
  net_content?: number | null;
  net_unit?: string | null;
  conversion_factor?: number | null;
  
  // Controle de Lote e Validade
  batch_number?: string | null;
  expiration_date?: string | null;
  track_lots: boolean;

  // Fiscal
  ncm?: string | null;
  
  // Saldos e Ponto de Pedido
  min_stock: number;
  max_stock?: number | null;
  current_stock: number;
  
  // Custos e Precificação
  last_purchase_cost: number;
  average_cost: number;
  sale_price: number;
  markup_pct?: number | null;
  
  location?: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  
  // Relações em joins
  category?: InventoryCategory | null;
}

export type InventoryTransactionType =
  | "in_purchase"
  | "in_adjustment"
  | "in_return"
  | "out_consumption"
  | "out_sale"
  | "out_loss"
  | "out_adjustment";

export type InventoryLossReason = "expired" | "breakage" | "waste" | "theft" | "other";

export interface InventoryLot {
  id: string;
  company_id: string;
  item_id: string;
  lot_number: string;
  expiration_date: string; // YYYY-MM-DD
  quantity: number;
  unit_cost: number;
  created_at: string;
  updated_at: string;
}

export interface InventoryTransaction {
  id: string;
  company_id: string;
  item_id: string;
  type: InventoryTransactionType;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  stock_before: number;
  stock_after: number;
  transaction_id?: string | null;
  payable_id?: string | null;
  supplier_id?: string | null;
  cost_center?: string | null;
  document_ref?: string | null;
  loss_reason?: InventoryLossReason | null;
  service_variation?: "small" | "medium" | "large" | "custom" | null;
  notes?: string | null;
  created_by?: string | null;
  lot_id?: string | null;
  created_at: string;

  // Joins
  item?: InventoryItem | null;
  lot?: InventoryLot | null;
}

