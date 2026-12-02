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

  // Joins
  professional?: BeautyProfessional | null;
  service?: BeautyService | null;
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


