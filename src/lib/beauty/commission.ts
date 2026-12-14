// =========================================================================
// Cálculo do Acerto de Comissões (Lei 13.352) — funções puras, sem Supabase
// =========================================================================

import type {
  BeautyCommissionSettings,
  BeautyOrder,
  BeautyOrderItem,
  BeautyProfessional,
} from "@/types/beauty";

export type CommissionSettingsValues = Omit<
  BeautyCommissionSettings,
  "id" | "company_id" | "created_at" | "updated_at"
>;

export const DEFAULT_COMMISSION_SETTINGS: CommissionSettingsValues = {
  debit_fee_pct: 0,
  credit_fee_pct: 0,
  credit_installment_fee_pct: 0,
  pix_fee_pct: 0,
  discount_policy: "proportional",
  card_fee_policy: "proportional",
  material_cost_policy: "proportional",
};

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

/** % de comissão do serviço: a do serviço (0 conta como preenchido) > a do profissional > 50. */
export function resolveCommissionPct(
  servicePct: number | null | undefined,
  professionalPct: number | null | undefined
): number {
  return Number(servicePct ?? professionalPct ?? 50);
}

export function formatBRL(n: number): string {
  return (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export const PAYMENT_METHOD_LABELS: Record<string, string> = {
  pix: "Pix",
  credit_card: "Crédito",
  debit_card: "Débito",
  cash: "Dinheiro",
};

export function paymentLabel(method?: string | null, installments?: number | null): string {
  if (!method) return "-";
  const base = PAYMENT_METHOD_LABELS[method] || method;
  if (method === "credit_card" && (installments ?? 1) > 1) return `${base} ${installments}x`;
  return base;
}

/** % da maquininha aplicável à forma de pagamento da comanda. */
export function cardFeePctFor(
  order: Pick<BeautyOrder, "payment_method" | "installments">,
  settings: CommissionSettingsValues
): number {
  switch (order.payment_method) {
    case "debit_card":
      return Number(settings.debit_fee_pct) || 0;
    case "credit_card":
      return (order.installments ?? 1) > 1
        ? Number(settings.credit_installment_fee_pct) || 0
        : Number(settings.credit_fee_pct) || 0;
    case "pix":
      return Number(settings.pix_fee_pct) || 0;
    default:
      return 0; // dinheiro e outros
  }
}

export interface CommissionLine {
  itemId: string;
  serviceAmount: number;    // valor do serviço (subtotal do item)
  gross: number;            // comissão bruta (professional_amount)
  share: number;            // cota do profissional (0..1)
  itemDiscount: number;     // parte do desconto da comanda que cai neste item
  discountShare: number;    // quanto desse desconto sai da comissão
  feePct: number;           // % da maquininha aplicada (0 se não desconta)
  cardFee: number;
  materialCostTotal: number; // custo total dos insumos do serviço
  materialCost: number;      // quanto do custo sai da comissão
  net: number;
}

type OrderForCalc = Pick<
  BeautyOrder,
  "payment_method" | "installments" | "total_services" | "total_products" | "total_discount"
>;

type ProfessionalForCalc = Pick<BeautyProfessional, "deduct_card_fee" | "deduct_product_cost">;

type ItemForCalc = Pick<BeautyOrderItem, "id" | "subtotal" | "professional_amount" | "material_cost">;

/**
 * Comissão líquida de um serviço.
 *
 *   Comissão bruta   = professional_amount
 * − Rateio desconto  = desconto da comanda × (valor do item / total da comanda) × cota   [se proporcional]
 * − Taxa do cartão   = % MDR × (cota × valor cobrado)          [proporcional]
 *                      % MDR × valor cobrado do serviço        [integral]     (só se deduct_card_fee)
 * − Custo insumos    = custo × cota [proporcional] | custo [integral]       (só se deduct_product_cost)
 * = Comissão líquida
 */
export function computeCommissionLine(
  item: ItemForCalc,
  order: OrderForCalc,
  professional: ProfessionalForCalc,
  settings: CommissionSettingsValues
): CommissionLine {
  const serviceAmount = Number(item.subtotal) || 0;
  const gross = Number(item.professional_amount) || 0;
  const share = serviceAmount > 0 ? gross / serviceAmount : 0;

  const orderGross = (Number(order.total_services) || 0) + (Number(order.total_products) || 0);
  const orderDiscount = Number(order.total_discount) || 0;
  const itemDiscount =
    orderGross > 0 ? round2((orderDiscount * serviceAmount) / orderGross) : 0;

  const discountShare =
    settings.discount_policy === "proportional" ? round2(itemDiscount * share) : 0;

  const chargedAmount = Math.max(0, serviceAmount - itemDiscount);
  const feePct = professional.deduct_card_fee ? cardFeePctFor(order, settings) : 0;
  const feeBase = settings.card_fee_policy === "full" ? chargedAmount : chargedAmount * share;
  const cardFee = round2((feeBase * feePct) / 100);

  const materialCostTotal = Number(item.material_cost) || 0;
  const materialCost = professional.deduct_product_cost
    ? round2(
        settings.material_cost_policy === "full" ? materialCostTotal : materialCostTotal * share
      )
    : 0;

  const net = round2(gross - discountShare - cardFee - materialCost);

  return {
    itemId: item.id,
    serviceAmount,
    gross,
    share,
    itemDiscount,
    discountShare,
    feePct,
    cardFee,
    materialCostTotal,
    materialCost,
    net,
  };
}

export interface CommissionTotals {
  count: number;
  serviceAmount: number;
  gross: number;
  discountShare: number;
  cardFee: number;
  materialCost: number;
  deductions: number;
  adjustments: number;
  net: number;
}

export function sumCommissionLines(
  lines: CommissionLine[],
  adjustments: { amount: number }[] = []
): CommissionTotals {
  const t = lines.reduce(
    (acc, l) => {
      acc.serviceAmount += l.serviceAmount;
      acc.gross += l.gross;
      acc.discountShare += l.discountShare;
      acc.cardFee += l.cardFee;
      acc.materialCost += l.materialCost;
      return acc;
    },
    { serviceAmount: 0, gross: 0, discountShare: 0, cardFee: 0, materialCost: 0 }
  );
  const adj = adjustments.reduce((s, a) => s + round2(Number(a.amount) || 0), 0);
  const deductions = round2(t.discountShare + t.cardFee + t.materialCost);
  return {
    count: lines.length,
    serviceAmount: round2(t.serviceAmount),
    gross: round2(t.gross),
    discountShare: round2(t.discountShare),
    cardFee: round2(t.cardFee),
    materialCost: round2(t.materialCost),
    deductions,
    adjustments: round2(adj),
    net: round2(t.gross - deductions + adj),
  };
}

// -------------------------------------------------------------
// Períodos (datas locais no formato YYYY-MM-DD)
// -------------------------------------------------------------

export type PeriodPreset =
  | "current_half"
  | "previous_half"
  | "current_month"
  | "previous_month"
  | "custom";

export const PERIOD_PRESET_LABELS: Record<PeriodPreset, string> = {
  current_half: "Quinzena atual",
  previous_half: "Quinzena anterior",
  current_month: "Mês atual",
  previous_month: "Mês anterior",
  custom: "Personalizado",
};

function ymd(y: number, m: number, d: number): string {
  // m é 0-based; Date normaliza overflow (ex.: m = -1 → dezembro do ano anterior)
  const dt = new Date(y, m, d);
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${dt.getFullYear()}-${mm}-${dd}`;
}

function lastDay(y: number, m: number): number {
  return new Date(y, m + 1, 0).getDate();
}

export function periodFromPreset(
  preset: Exclude<PeriodPreset, "custom">,
  ref: Date = new Date()
): { start: string; end: string } {
  const y = ref.getFullYear();
  const m = ref.getMonth();
  const day = ref.getDate();

  switch (preset) {
    case "current_half":
      return day <= 15
        ? { start: ymd(y, m, 1), end: ymd(y, m, 15) }
        : { start: ymd(y, m, 16), end: ymd(y, m, lastDay(y, m)) };
    case "previous_half": {
      if (day > 15) return { start: ymd(y, m, 1), end: ymd(y, m, 15) };
      const pm = new Date(y, m - 1, 1);
      return {
        start: ymd(pm.getFullYear(), pm.getMonth(), 16),
        end: ymd(pm.getFullYear(), pm.getMonth(), lastDay(pm.getFullYear(), pm.getMonth())),
      };
    }
    case "current_month":
      return { start: ymd(y, m, 1), end: ymd(y, m, lastDay(y, m)) };
    case "previous_month": {
      const pm = new Date(y, m - 1, 1);
      return {
        start: ymd(pm.getFullYear(), pm.getMonth(), 1),
        end: ymd(pm.getFullYear(), pm.getMonth(), lastDay(pm.getFullYear(), pm.getMonth())),
      };
    }
  }
}

/** Converte o período local (dias inteiros) em limites UTC para filtrar timestamps: [startIso, endExclusiveIso). */
export function periodToUtcRange(start: string, end: string): { startIso: string; endExclusiveIso: string } {
  const [sy, sm, sd] = start.split("-").map(Number);
  const [ey, em, ed] = end.split("-").map(Number);
  return {
    startIso: new Date(sy, sm - 1, sd, 0, 0, 0, 0).toISOString(),
    endExclusiveIso: new Date(ey, em - 1, ed + 1, 0, 0, 0, 0).toISOString(),
  };
}

export function formatDateBR(isoDate: string): string {
  // Aceita YYYY-MM-DD (sem fuso) ou timestamp ISO completo
  if (/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const [y, m, d] = isoDate.split("-");
    return `${d}/${m}/${y}`;
  }
  return new Date(isoDate).toLocaleDateString("pt-BR");
}

export function todayLocal(): string {
  const now = new Date();
  return ymd(now.getFullYear(), now.getMonth(), now.getDate());
}

// -------------------------------------------------------------
// Mensagens de erro das RPCs (migration 044)
// -------------------------------------------------------------

const RPC_ERRORS: Record<string, string> = {
  SEM_ACESSO_EMPRESA: "Você não tem acesso a esta empresa.",
  PERIODO_INVALIDO: "O fim não pode ser antes do início.",
  PROFISSIONAL_NAO_ENCONTRADO: "Profissional não encontrado.",
  NENHUM_ITEM_SELECIONADO: "Não há serviços pendentes para acertar neste período.",
  ITENS_DUPLICADOS: "Há serviços repetidos no acerto. Recarregue a página e tente de novo.",
  DESCONTOS_INVALIDOS: "Os descontos calculados são inválidos. Recarregue a página e tente de novo.",
  ITENS_INVALIDOS_OU_JA_ACERTADOS:
    "Alguns serviços já foram acertados ou mudaram desde que a tela foi carregada. Recarregue e confira.",
  VALOR_LIQUIDO_NEGATIVO:
    "O valor a repassar ficou negativo. Revise os ajustes manuais antes de fechar.",
  ACERTO_NAO_ENCONTRADO: "Acerto não encontrado.",
  ACERTO_JA_ESTORNADO: "Este acerto já foi estornado.",
  REPASSE_JA_PAGO:
    "O repasse deste acerto já foi pago (total ou parcialmente) em Contas a Pagar. Estorne o pagamento lá antes.",
  // Área do profissional parceiro (migrations 060 e 062)
  NAO_E_PROFISSIONAL: "Seu acesso não está ligado a um cadastro de profissional ativo. Fale com o salão.",
  HORARIO_INDISPONIVEL: "Você já tem outro atendimento nesse horário. Escolha outro horário.",
  HORARIO_BLOQUEADO: "Esse horário está bloqueado na sua agenda. Escolha outro horário.",
  HORARIO_OBRIGATORIO: "Informe a data e a hora.",
  AGENDAMENTO_NAO_ENCONTRADO: "Agendamento não encontrado. Recarregue a página.",
  AGENDAMENTO_JA_TEM_COMANDA:
    "Este agendamento já tem comanda aberta, então o serviço e o cliente não podem mudar.",
  AGENDAMENTO_INVALIDO: "Este agendamento foi cancelado ou marcado como falta, então não dá para abrir comanda.",
  STATUS_INVALIDO: "Situação inválida para o agendamento.",
  SERVICO_NAO_ENCONTRADO: "Serviço não encontrado. Escolha outro serviço.",
  COMANDA_NAO_DISPONIVEL: "Esta comanda não está disponível para você.",
  ITEM_NAO_ENCONTRADO: "Serviço da comanda não encontrado.",
  ITEM_JA_ACERTADO: "Este serviço já foi acertado e não pode mais ser removido.",
  CLIENTE_NAO_ENCONTRADO: "Cliente não encontrado. Busque de novo ou digite nome e telefone.",
  CLIENTE_OBRIGATORIO: "Informe o nome do cliente.",
  TELEFONE_OBRIGATORIO: "Informe o telefone do cliente.",
  TITULO_OBRIGATORIO: "Informe o motivo do bloqueio.",
  BLOQUEIO_NAO_ENCONTRADO: "Bloqueio não encontrado. Recarregue a página.",
};

export function translateRpcError(message?: string | null): string {
  if (!message) return "Erro desconhecido.";
  for (const [code, text] of Object.entries(RPC_ERRORS)) {
    if (message.includes(code)) return text;
  }
  if (message.includes("Could not find the function") || message.includes("does not exist")) {
    return "As tabelas de comissão ainda não existem no banco. Rode a migration 044 no Supabase.";
  }
  return message;
}
