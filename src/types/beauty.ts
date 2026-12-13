import type { InventoryItem } from "./inventory";

export interface BeautyWorkingHoursDay {
  active: boolean;
  start: string; // "09:00"
  end: string;   // "19:00"
}

export type BeautyWeeklyWorkingHours = Record<string, BeautyWorkingHoursDay>; // "0" a "6"

export interface BeautyBreakTimes {
  active: boolean;
  start: string; // "12:00"
  end: string;   // "13:00"
}

export interface BeautyProfessional {
  id: string;
  company_id: string;
  user_id?: string | null;
  can_view_client_phone?: boolean;
  name: string;
  cpf_cnpj?: string | null;
  phone?: string | null;
  pix_key?: string | null;
  color: string;
  default_commission_pct: number;
  deduct_card_fee: boolean;
  deduct_product_cost: boolean;
  working_hours: BeautyWeeklyWorkingHours;
  break_times: BeautyBreakTimes;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface BeautyScheduleBlock {
  id: string;
  company_id: string;
  professional_id: string;
  title: string;
  start_time: string;
  end_time: string;
  notes?: string | null;
  created_at: string;
  professional?: BeautyProfessional | null;
}

export interface BeautyService {
  id: string;
  company_id: string;
  name: string;
  category?: string | null;
  price: number;
  default_commission_pct?: number | null;
  duration_minutes: number;
  buffer_minutes?: number | null;
  description?: string | null;
  /** Retorno previsto (migration 049): auto | fixed | off */
  return_mode?: "auto" | "fixed" | "off" | null;
  return_cycle_days?: number | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export type BeautyAppointmentStatus =
  | "confirmed"
  | "in_progress"
  | "completed"
  | "canceled"
  | "no_show";

export interface BeautyAppointment {
  id: string;
  company_id: string;
  customer_id?: string | null;
  professional_id: string;
  service_id: string;
  start_time: string;
  end_time: string;
  status: BeautyAppointmentStatus;
  source: "online" | "whatsapp" | "reception";
  customer_name: string;
  customer_phone: string;
  notes?: string | null;
  receivable_id?: string | null;
  order_id?: string | null;
  created_at: string;
  updated_at: string;
  
  // Joins
  professional?: BeautyProfessional | null;
  service?: BeautyService | null;
}

// -------------------------------------------------------------
// COMANDAS DIGITAIS & ITENS MULTIPROFISSIONAIS (MIGRATION 042)
// -------------------------------------------------------------

export type BeautyOrderStatus = "open" | "closed" | "canceled";

export interface BeautyOrder {
  id: string;
  company_id: string;
  order_number: number;
  customer_id?: string | null;
  customer_name: string;
  customer_phone?: string | null;
  status: BeautyOrderStatus;
  total_services: number;
  total_products: number;
  total_discount: number;
  total_amount: number;
  payment_method?: string | null;
  installments?: number | null; // Migration 044
  receivable_id?: string | null;
  notes?: string | null;
  opened_at: string;
  closed_at?: string | null;
  created_at: string;
  updated_at: string;

  // Joins opcionais
  items?: BeautyOrderItem[];
}

export type BeautyOrderItemType = "service" | "product";
export type BeautySettlementStatus = "pending" | "settled" | "canceled";

export interface BeautyOrderItem {
  id: string;
  company_id: string;
  order_id: string;
  item_type: BeautyOrderItemType;
  service_id?: string | null;
  material_id?: string | null;
  professional_id?: string | null;
  item_name: string;
  quantity: number;
  unit_price: number;
  discount: number;
  subtotal: number;
  commission_pct: number;
  salon_amount: number;
  professional_amount: number;
  settlement_status: BeautySettlementStatus;
  settlement_id?: string | null;
  created_at: string;

  // Migration 044: custo de insumos (gravado no fechamento) e "foto" do acerto
  material_cost?: number | null;
  settled_discount_share?: number | null;
  settled_card_fee?: number | null;
  settled_material_cost?: number | null;
  settled_net_amount?: number | null;

  // Joins
  professional?: BeautyProfessional | null;
  service?: BeautyService | null;
  materials?: BeautyOrderItemMaterial[];
  order?: BeautyOrder | null;
}

// -------------------------------------------------------------
// FICHA TÉCNICA & INSUMOS DA COMANDA (MIGRATION 044)
// -------------------------------------------------------------

export interface BeautyServiceMaterial {
  id: string;
  company_id: string;
  service_id: string;
  inventory_item_id: string;
  quantity: number;
  created_at: string;

  // Joins
  inventory_item?: InventoryItem | null;
}

export interface BeautyOrderItemMaterial {
  id: string;
  company_id: string;
  order_item_id: string;
  inventory_item_id?: string | null;
  item_name: string;
  unit: string;
  quantity: number;
  unit_cost: number;
  total_cost: number;
  inventory_transaction_id?: string | null;
  created_at: string;
}

// -------------------------------------------------------------
// ACERTO DE COMISSÕES — LEI 13.352 (MIGRATION 044)
// -------------------------------------------------------------

export type BeautyDiscountPolicy = "proportional" | "salon_absorbs";
export type BeautySplitPolicy = "proportional" | "full";

export interface BeautyCommissionSettings {
  id?: string;
  company_id: string;
  debit_fee_pct: number;
  credit_fee_pct: number;
  credit_installment_fee_pct: number;
  pix_fee_pct: number;
  discount_policy: BeautyDiscountPolicy;
  card_fee_policy: BeautySplitPolicy;
  material_cost_policy: BeautySplitPolicy;
  created_at?: string;
  updated_at?: string;
}

export interface BeautyCommissionAdjustment {
  description: string;
  amount: number; // negativo = desconto, positivo = acréscimo
}

export type BeautyCommissionSettlementStatus = "closed" | "canceled";

export interface BeautyCommissionSettlement {
  id: string;
  company_id: string;
  professional_id: string;
  period_start: string; // YYYY-MM-DD
  period_end: string;   // YYYY-MM-DD
  items_count: number;
  total_services_amount: number;
  total_gross: number;
  total_discount_share: number;
  total_card_fees: number;
  total_material_costs: number;
  total_adjustments: number;
  total_net: number;
  adjustments: BeautyCommissionAdjustment[];
  policies: Partial<BeautyCommissionSettings>;
  payable_id?: string | null;
  status: BeautyCommissionSettlementStatus;
  notes?: string | null;
  created_by?: string | null;
  canceled_at?: string | null;
  created_at: string;
  updated_at: string;

  // Joins
  professional?: Pick<BeautyProfessional, "id" | "name" | "pix_key" | "cpf_cnpj" | "color"> | null;
  payable?: {
    id: string;
    status: string;
    amount: number;
    due_date: string;
    paid_at?: string | null;
  } | null;
}

// -------------------------------------------------------------
// CONFIGURAÇÕES DE JANELA & ABERTURA DE AGENDA (MIGRATION 043)
// -------------------------------------------------------------

export type BeautyAvailabilityMode =
  | "unlimited"
  | "current_week"
  | "today_only"
  | "custom_days"
  | "specific_dates";

export interface BeautyScheduleSettings {
  id?: string;
  company_id: string;
  availability_mode: BeautyAvailabilityMode;
  max_days_ahead: number;
  allowed_specific_dates: string[]; // ['YYYY-MM-DD', ...]
  min_notice_hours: number;
  share_text_template?: string | null;
  created_at?: string;
  updated_at?: string;
}



// -------------------------------------------------------------
// PROFISSIONAL PARCEIRO — RETORNOS DAS FUNÇÕES pro_* (MIGRATION 060)
// -------------------------------------------------------------

export interface ProService {
  id: string;
  name: string;
  category: string | null;
  price: number;
  duration_minutes: number;
  buffer_minutes: number;
}

export interface ProAgendaEntry {
  kind: "appointment" | "block";
  id: string;
  start_time: string;
  end_time: string;
  title: string; // nome do serviço (agendamento) ou título do bloqueio
  service_id: string | null;
  customer_id: string | null;
  customer_name: string | null;
  customer_phone: string | null; // null quando ele não pode ver o telefone
  status: BeautyAppointmentStatus | null;
  notes: string | null;
  order_id: string | null;
}

export interface ProCustomerHit {
  customer_id: string;
  name: string;
  phone: string | null; // null quando ele não pode ver o telefone
}

export interface ProOpenOrder {
  order_id: string;
  order_number: number;
  customer_name: string;
  opened_at: string;
  is_mine: boolean;
}

export interface ProOrderItemRow {
  order_id: string;
  order_number: number;
  status: BeautyOrderStatus;
  customer_name: string;
  opened_at: string;
  closed_at: string | null;
  item_id: string;
  service_name: string;
  unit_price: number;
  quantity: number;
  subtotal: number;
  commission_pct: number | null;
  professional_amount: number;
}

export interface ProStatementSettlement {
  id: string;
  period_start: string; // YYYY-MM-DD
  period_end: string;   // YYYY-MM-DD
  items_count: number;
  total_services_amount: number;
  total_gross: number;
  total_discount_share: number;
  total_card_fees: number;
  total_material_costs: number;
  total_adjustments: number;
  adjustments: BeautyCommissionAdjustment[];
  total_net: number;
  status: BeautyCommissionSettlementStatus;
  paid: boolean;
  created_at: string;
}

export interface ProStatementItem {
  item_id: string;
  order_number: number;
  closed_at: string | null;
  service_name: string;
  subtotal: number;
  commission_pct: number | null;
  professional_amount: number;
  settled_discount_share: number | null;
  settled_card_fee: number | null;
  settled_material_cost: number | null;
  settled_net_amount: number | null;
  settlement_status: BeautySettlementStatus;
  settlement_id: string | null;
}

export interface ProStatement {
  settlements: ProStatementSettlement[];
  items: ProStatementItem[];
}
