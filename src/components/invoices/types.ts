export interface ServiceTemplate {
  id: string;
  company_id?: string;
  name: string; // Ex: "Consultoria & Assessoria Mensal"
  description: string; // Texto padrão da discriminação
  cnae: string; // Ex: "7020-4/00"
  service_code_lc116: string; // Ex: "17.01"
  municipal_service_code?: string; // Desdobro municipal (cTribMun, 3 dígitos), quando o município exigir
  national_tax_code?: string; // cTribNac (6 dígitos). Ex: "170101". Vazio = derivado do item LC 116
  nbs_code?: string; // cNBS (9 dígitos), Nomenclatura Brasileira de Serviços
  ibscbs_operation_code?: string; // cIndOp (IBS/CBS), sugerido pelo Anexo VIII
  ibscbs_class_code?: string; // cClassTrib (IBS/CBS), sugerido pelo Anexo VIII
  default_iss_rate: number; // Ex: 2.0 (2%)
  iss_retained_default: boolean; // false para Simples
  competence_mode?: "current" | "previous"; // competência padrão: mês da emissão ou mês anterior
  is_favorite?: boolean;
}

export interface InvoiceCustomer {
  id: string;
  name: string;
  trade_name?: string;
  document: string; // CNPJ ou CPF
  email?: string;
  phone?: string;
  street?: string;
  number?: string;
  complement?: string;
  neighborhood?: string;
  city?: string;
  state?: string;
  zip_code?: string;
  municipal_inscription?: string;
}

export interface NfseInvoice {
  id: string;
  number?: string; // Ex: "000421"
  series?: string; // Ex: "1" ou "E"
  verification_code?: string; // Ex: "A89F-23KC"
  company_id: string;
  customer_id?: string;
  template_id?: string;
  customer_name: string;
  customer_document: string;
  customer_email?: string;
  customer_city: string;
  template_name?: string;
  service_description: string;
  cnae: string;
  service_code_lc116: string;
  competence_month: string; // "2026-10"
  issue_date: string; // "2026-10-18T14:30:00"
  amount: number; // Ex: 8500.00
  iss_rate: number; // Ex: 2.0 (%)
  iss_amount: number; // Ex: 170.00
  iss_retained: boolean; // false
  tax_regime: "simples_nacional" | "mei";
  status: "draft" | "processing" | "authorized" | "rejected" | "cancelled";
  status_message?: string;
  danfse_url?: string;
  xml_url?: string;
  receivable_id?: string;
  // Padrão Nacional (Sefin Nacional)
  provider?: "nacional" | "legado"; // legado = emitida pelo provedor anterior
  environment?: "sandbox" | "production";
  access_key?: string; // Chave de acesso da NFS-e (50 dígitos)
  dps_id?: string;
  dps_number?: number;
  national_tax_code?: string;
  nbs_code?: string;
  municipal_service_code?: string;
  competence_date?: string; // "2026-10-31"
  replaces_invoice_id?: string; // esta nota substitui outra
  replaced_by_invoice_id?: string; // esta nota foi substituída por outra
  has_xml?: boolean;
}

export interface CompanyFiscalSettings {
  id?: string;
  company_id: string;
  provider?: "nacional";
  cnpj?: string;
  municipal_inscription?: string;
  tax_regime: "mei" | "simples_nacional";
  environment: "sandbox" | "production";
  has_certificate_a1: boolean;
  certificate_expiry?: string;
  certificate_subject?: string;
  certificate_cnpj?: string;
  city_ibge_code?: string;
  city_name?: string;
  city_state?: string;
  simples_nacional_rate?: number;
  dps_series?: string;
  dps_next_number?: number;
}

/** Converte uma linha de nfse_invoices (API) no formato usado pela tela. */
export function mapInvoiceRow(row: any): NfseInvoice {
  return {
    id: row.id,
    number: row.number || undefined,
    series: row.series || row.dps_series || undefined,
    verification_code: row.verification_code || undefined,
    company_id: row.company_id,
    customer_id: row.customer_id || undefined,
    template_id: row.template_id || undefined,
    customer_name: row.customer_name,
    customer_document: row.customer_document,
    customer_email: row.customer_email || undefined,
    customer_city: [row.customer_city, row.customer_state].filter(Boolean).join(" - "),
    template_name: row.template?.name || row.template_name || undefined,
    service_description: row.service_description,
    cnae: row.cnae || "",
    service_code_lc116: row.service_code_lc116,
    competence_month: String(row.competence_date || row.competence_month || "").substring(0, 7),
    issue_date: row.issue_date || row.created_at,
    amount: Number(row.amount),
    iss_rate: Number(row.iss_rate || 0),
    iss_amount: Number(row.iss_amount || 0),
    iss_retained: Boolean(row.iss_retained),
    tax_regime: row.tax_regime || "simples_nacional",
    status: row.status,
    status_message: row.status_message || undefined,
    receivable_id: row.receivable_id || undefined,
    provider: row.provider === "nacional" ? "nacional" : "legado",
    environment: row.environment || undefined,
    access_key: row.access_key || undefined,
    dps_id: row.dps_id || undefined,
    dps_number: row.dps_number ? Number(row.dps_number) : undefined,
    national_tax_code: row.national_tax_code || undefined,
    nbs_code: row.nbs_code || undefined,
    municipal_service_code: row.municipal_service_code || undefined,
    competence_date: row.competence_date ? String(row.competence_date).slice(0, 10) : undefined,
    replaces_invoice_id: row.replaces_invoice_id || undefined,
    replaced_by_invoice_id: row.replaced_by_invoice_id || undefined,
    has_xml: Boolean(row.has_xml ?? row.nfse_xml),
  };
}
