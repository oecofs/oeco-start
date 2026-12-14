"use client";

export const dynamic = "force-dynamic";

import { useState, useEffect, useCallback, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useCompany } from "@/contexts/CompanyContext";
import { isPeriodLockedError, RECORD_LOCKED_MESSAGE } from "@/lib/ledger/periodLock";
import Navigation from "@/components/Navigation";
import MonthSelector from "@/components/MonthSelector";
import SuppliersManager from "@/components/SuppliersManager";
import SupplierFinancialProfileDrawer from "@/components/SupplierFinancialProfileDrawer";
import { uploadFinancialDocument } from "@/lib/storage/attachments";
import { useSignedStorageUrl } from "@/lib/storage/signedUrl";
import AudioTransactionModal from "@/components/AudioTransactionModal";
import ListFilterBar from "@/components/finance/ListFilterBar";
import { matchesSearch, parseSearchAmount, useUrlFilters } from "@/lib/finance/listSearch";
import {
  PayablePayment,
  PayableBalance,
  PAYMENT_KIND_LABEL,
  computePayableBalance,
  groupPaymentsByPayable,
} from "@/lib/finance/payablePayments";

type LinkedTrx = { id: string; amount: number; date: string; description: string; month_ref: string };

export type Supplier = {
  id: string;
  name: string;
  cnpj?: string | null;
  default_category_id?: string | null;
  default_cost_center?: string | null;
  default_pix_or_barcode?: string | null;
};

export type Payable = {
  id: string;
  company_id: string;
  supplier_name: string;
  supplier_id?: string | null;
  description: string;
  amount: number;
  due_date: string;
  month_ref: string;
  status: "open" | "paid" | "partial" | "overdue" | "cancelled";
  category_id: string | null;
  cost_center: string | null;
  barcode_or_pix: string | null;
  attachment_url: string | null;
  attachment_type: "file" | "external_link";
  paid_amount: number;
  paid_at: string | null;
  is_manual_paid: boolean;
  notes: string | null;
  installment_number: number | null;
  total_installments: number | null;
  parent_payable_id: string | null;
  is_active: boolean;
  created_at: string;
  isOverdueFromPast?: boolean;
  isPastDue?: boolean; // vencida com saldo em aberto (vale também para parcial)
  balance?: PayableBalance;
  is_refundable_cost?: boolean;
  legal_case_id?: string | null;
  refund_status?: "pending" | "invoiced" | "refunded" | "non_refundable" | null;
  refunded_at?: string | null;
  refund_notes?: string | null;
};

type Category = {
  id: string;
  name: string;
  parent_id: string | null;
};

type CostCenter = {
  id: string;
  name: string;
};

export default function PayablesPage() {
  const supabase = createClient();
  const router = useRouter();
  const { selectedCompany } = useCompany();

  const [selectedMonth, setSelectedMonth] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });

  const [payables, setPayables] = useState<Payable[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [costCenters, setCostCenters] = useState<CostCenter[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);

  // Mapeamento de transações bancárias vinculadas às contas a pagar
  const [linkedTransactionsMap, setLinkedTransactionsMap] = useState<Map<string, LinkedTrx[]>>(new Map());
  // Baixas em espécie / desconto / juros (migration 053)
  const [paymentsMap, setPaymentsMap] = useState<Map<string, PayablePayment[]>>(new Map());
  // Seleção para estorno em lote
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [historyPayableId, setHistoryPayableId] = useState<string | null>(null);
  const [reversing, setReversing] = useState(false);

  // Filtro e pesquisa (guardados na URL)
  const { filters, setFilter, resetFilters, isFiltered } = useUrlFilters({
    q: "",
    status: "all",
    origin: "all",
    cat: "",
    cc: "",
    from: "",
    to: "",
    all: "",
  });
  const searchAllMonths = filters.all === "1" && filters.q.trim().length > 0;

  // Estado do Modal de Cadastro
  const [showModal, setShowModal] = useState(false);
  const [showVoiceModal, setShowVoiceModal] = useState(false);
  const [showSuppliersModal, setShowSuppliersModal] = useState(false);
  const [saving, setSaving] = useState(false);
  const [editingPayable, setEditingPayable] = useState<Payable | null>(null);

  // Formulário
  const [supplierName, setSupplierName] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [parentCategoryId, setParentCategoryId] = useState("");
  const [subCategoryId, setSubCategoryId] = useState("");
  const [costCenter, setCostCenter] = useState("");
  
  // Forma de Cobrança / Pagamento (Pix vs Boleto vs Outro)
  const [paymentMethod, setPaymentMethod] = useState<"pix" | "boleto" | "other">("pix");
  const [pixKey, setPixKey] = useState("");
  const [barcode, setBarcode] = useState("");
  const [notes, setNotes] = useState("");

  // Módulo Jurídico: Custas Reembolsáveis
  const [legalCases, setLegalCases] = useState<{ id: string; case_number: string; client_name: string }[]>([]);
  const [isRefundableCost, setIsRefundableCost] = useState(false);
  const [selectedCaseId, setSelectedCaseId] = useState("");
  
  // Parcelamento
  const [isInstallment, setIsInstallment] = useState(false);
  const [installmentsCount, setInstallmentsCount] = useState("2");

  // Anexo
  const [attachmentMode, setAttachmentMode] = useState<"file" | "link">("file");
  const [externalLink, setExternalLink] = useState("");
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);

  // Modal de Quitação Manual
  const [manualPayPayable, setManualPayPayable] = useState<Payable | null>(null);
  const [manualPayDate, setManualPayDate] = useState(() => new Date().toISOString().split("T")[0]);
  const [manualPayAmount, setManualPayAmount] = useState("");

  // Modal de Visualização de Anexo
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  // Link temporário do anexo (a pasta do Storage é privada)
  const previewSrc = useSignedStorageUrl(previewUrl) ?? undefined;

  // Perfil 360° do Fornecedor
  const [profileDrawerSupplier, setProfileDrawerSupplier] = useState<Supplier | null>(null);
  const [showProfileDrawer, setShowProfileDrawer] = useState(false);

  const handleOpenSupplierProfile = (name: string) => {
    const existing = suppliers.find(
      (s) => s.name.trim().toLowerCase() === name.trim().toLowerCase()
    ) || {
      id: "",
      name: name,
    };
    setProfileDrawerSupplier(existing);
    setShowProfileDrawer(true);
  };

  // Helper para identificar boleto bancário por quantidade de dígitos
  const isLikelyBoleto = (val: string | null | undefined): boolean => {
    if (!val) return false;
    const digitsOnly = val.replace(/\D/g, "");
    return digitsOnly.length >= 40;
  };

  // Busca Categorias, Centros de Custo, Fornecedores e Processos (se jurídico)
  const loadAuxData = useCallback(async () => {
    if (!selectedCompany) return;
    const currentCompId = selectedCompany.id;
    const isLegal = selectedCompany.segment === "legal";

    const [catsRes, ccRes, supRes] = await Promise.all([
      supabase
        .from("categories")
        .select("id, name, parent_id")
        .eq("company_id", currentCompId)
        .eq("type", "expense")
        .order("sort_order", { ascending: true }),
      supabase
        .from("cost_centers")
        .select("id, name")
        .eq("company_id", currentCompId)
        .order("name", { ascending: true }),
      supabase
        .from("suppliers")
        .select("*")
        .eq("company_id", currentCompId)
        .eq("is_active", true)
        .order("name", { ascending: true }),
    ]);

    if (catsRes.data) setCategories(catsRes.data);
    if (ccRes.data) setCostCenters(ccRes.data);
    if (supRes.data) setSuppliers(supRes.data);

    if (isLegal) {
      const { data: legalData } = await supabase
        .from("legal_cases")
        .select("id, case_number, client_name")
        .eq("company_id", currentCompId)
        .eq("status", "active")
        .order("created_at", { ascending: false });
      setLegalCases(legalData || []);
    } else {
      setLegalCases([]);
    }
  }, [selectedCompany, supabase]);

  useEffect(() => {
    loadAuxData();
  }, [loadAuxData]);

  // Separação de Categorias Principais (Pai) e Subcategorias
  const parentCategories = useMemo(() => {
    return categories.filter((c) => !c.parent_id);
  }, [categories]);

  const availableSubcategories = useMemo(() => {
    if (!parentCategoryId) return [];
    return categories.filter((c) => c.parent_id === parentCategoryId);
  }, [categories, parentCategoryId]);

  // Ao alterar o fornecedor digitado ou selecionado no datalist
  const handleSupplierChange = (name: string) => {
    setSupplierName(name);

    // Tenta encontrar um fornecedor já cadastrado
    const matched = suppliers.find(
      (s) => s.name.trim().toLowerCase() === name.trim().toLowerCase()
    );

    if (matched) {
      if (matched.default_category_id) {
        const cat = categories.find((c) => c.id === matched.default_category_id);
        if (cat) {
          if (cat.parent_id) {
            setParentCategoryId(cat.parent_id);
            setSubCategoryId(cat.id);
          } else {
            setParentCategoryId(cat.id);
            setSubCategoryId("");
          }
        }
      }

      if (matched.default_cost_center) {
        setCostCenter(matched.default_cost_center);
      }

      // Se o fornecedor tem chave Pix fixa cadastrada, carrega automaticamente!
      if (matched.default_pix_or_barcode) {
        setPixKey(matched.default_pix_or_barcode);
        if (paymentMethod !== "boleto") {
          setPaymentMethod("pix");
        }
      }
    }
  };

  // Carrega Contas a Pagar do Mês + Pendências Passadas
  const loadPayables = useCallback(async () => {
    if (!selectedCompany) return;
    setLoading(true);

    try {
      let monthData: any[] | null = null;
      let pastOverdueData: any[] | null = null;

      if (searchAllMonths) {
        // Busca em todos os meses (no banco, por fornecedor / descrição / observações / valor)
        const safe = filters.q.replace(/[,()%*\\]/g, " ").trim();
        const ors = [
          `supplier_name.ilike.%${safe}%`,
          `description.ilike.%${safe}%`,
          `notes.ilike.%${safe}%`,
        ];
        const amountTerm = parseSearchAmount(filters.q);
        if (amountTerm !== null) ors.push(`amount.eq.${amountTerm}`);

        const { data, error } = await supabase
          .from("payables")
          .select("*")
          .eq("company_id", selectedCompany.id)
          .eq("is_active", true)
          .or(ors.join(","))
          .order("due_date", { ascending: false })
          .limit(500);
        if (error) console.error("Erro na busca em todos os meses:", error);
        monthData = data;
        pastOverdueData = [];
      } else {
        // 1. Contas a pagar do mês selecionado
        const { data, error: mErr } = await supabase
          .from("payables")
          .select("*")
          .eq("company_id", selectedCompany.id)
          .eq("month_ref", selectedMonth)
          .eq("is_active", true)
          .order("due_date", { ascending: true });
        if (mErr) console.error("Erro ao buscar contas do mês:", mErr);
        monthData = data;

        // 2. Contas de meses anteriores não pagas (Rolagem de atrasados)
        const { data: past, error: pErr } = await supabase
          .from("payables")
          .select("*")
          .eq("company_id", selectedCompany.id)
          .lt("month_ref", selectedMonth)
          .eq("is_active", true)
          .neq("status", "paid")
          .order("due_date", { ascending: true });
        if (pErr) console.error("Erro ao buscar contas anteriores:", pErr);
        pastOverdueData = past;
      }

      // 3. Transações bancárias vinculadas + baixas manuais das contas carregadas
      const allIds = [...(monthData || []), ...(pastOverdueData || [])].map((p) => p.id);
      const [trxRes, ppRes] = allIds.length
        ? await Promise.all([
            supabase
              .from("transactions")
              .select("id, payable_id, amount, date, description, month_ref")
              .eq("company_id", selectedCompany.id)
              .in("payable_id", allIds)
              .order("date", { ascending: true }),
            supabase
              .from("payable_payments")
              .select("id, payable_id, kind, amount, paid_at, transaction_id, notes, created_at")
              .in("payable_id", allIds)
              .order("paid_at", { ascending: true }),
          ])
        : [{ data: [], error: null }, { data: [], error: null }];

      if (trxRes.error) console.error("Erro ao buscar transações vinculadas:", trxRes.error);
      if (ppRes.error) console.error("Erro ao buscar baixas (rodou a migration 053?):", ppRes.error);

      const trxMap = new Map<string, LinkedTrx[]>();
      (trxRes.data || []).forEach((t: any) => {
        if (!t.payable_id) return;
        const item = {
          id: t.id,
          amount: Math.abs(Number(t.amount)),
          date: t.date,
          description: t.description,
          month_ref: t.month_ref,
        };
        const list = trxMap.get(t.payable_id);
        if (list) list.push(item);
        else trxMap.set(t.payable_id, [item]);
      });
      setLinkedTransactionsMap(trxMap);

      const payMap = groupPaymentsByPayable((ppRes.data as PayablePayment[]) || []);
      setPaymentsMap(payMap);

      const today = new Date().toISOString().split("T")[0];

      // Status e valor pago vêm calculados do banco (trigger recalc_payable).
      // Aqui só marcamos atraso, que depende da data de hoje.
      function enrichPayable(p: any, isPastOverdue: boolean): Payable {
        const balance = computePayableBalance(Number(p.amount), Number(p.paid_amount || 0), payMap.get(p.id));
        const isPastDue = p.status !== "paid" && p.status !== "cancelled" && p.due_date < today;
        const finalStatus: Payable["status"] =
          p.status === "open" && isPastDue ? "overdue" : p.status;

        return {
          ...p,
          amount: Number(p.amount),
          paid_amount: Number(p.paid_amount || 0),
          status: finalStatus,
          isOverdueFromPast: isPastOverdue,
          isPastDue,
          balance,
        };
      }

      const listMonth = (monthData || []).map((p) => enrichPayable(p, false));
      const listPast = (pastOverdueData || []).map((p) => enrichPayable(p, true));

      setPayables([...listPast, ...listMonth]);
      setSelectedIds(new Set());
    } catch (err) {
      console.error("Erro geral ao carregar payables:", err);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCompany, selectedMonth, supabase, searchAllMonths, searchAllMonths ? filters.q : ""]);

  useEffect(() => {
    loadPayables();
  }, [loadPayables]);

  // Cálculos dos KPIs
  // Lista após filtros e pesquisa
  const filteredPayables = useMemo(() => {
    const catIds = filters.cat
      ? new Set([filters.cat, ...categories.filter((c) => c.parent_id === filters.cat).map((c) => c.id)])
      : null;

    return payables.filter((p) => {
      // "overdue" = aberta e vencida (calculado em enrichPayable), por isso não entra em "Em aberto"
      if (filters.status === "open" && p.status !== "open") return false;
      if (filters.status === "partial" && p.status !== "partial") return false;
      if (filters.status === "overdue" && !p.isPastDue) return false;
      if (filters.status === "paid" && p.status !== "paid") return false;

      const hasBank = (linkedTransactionsMap.get(p.id) || []).length > 0;
      const hasCash = (p.balance?.cash || 0) > 0;
      if (filters.origin === "bank" && !hasBank) return false;
      if (filters.origin === "cash" && !hasCash) return false;
      if (filters.origin === "none" && (hasBank || hasCash)) return false;

      if (catIds && !(p.category_id && catIds.has(p.category_id))) return false;
      if (filters.cc && p.cost_center !== filters.cc) return false;
      if (filters.from && p.due_date < filters.from) return false;
      if (filters.to && p.due_date > filters.to) return false;

      return matchesSearch(
        filters.q,
        [p.supplier_name, p.description, p.notes],
        [p.amount, p.balance?.remaining ?? p.amount]
      );
    });
  }, [payables, filters, categories, linkedTransactionsMap]);

  const statusCounts = useMemo(() => {
    return {
      all: payables.length,
      open: payables.filter((p) => p.status === "open").length,
      partial: payables.filter((p) => p.status === "partial").length,
      overdue: payables.filter((p) => p.isPastDue).length,
      paid: payables.filter((p) => p.status === "paid").length,
    };
  }, [payables]);

  const moreFiltersActive = [filters.origin !== "all", filters.cat, filters.cc, filters.from, filters.to].filter(
    Boolean
  ).length;

  const kpis = useMemo(() => {
    let totalScheduled = 0;
    let totalPaid = 0;
    let totalOpen = 0;
    let totalOverdue = 0;

    filteredPayables.forEach((p) => {
      const amt = p.amount;
      const pd = p.paid_amount;

      if (p.status === "paid") {
        totalPaid += pd || amt;
      } else if (p.status === "partial") {
        totalPaid += pd;
        const rest = p.balance ? p.balance.remaining : amt - pd;
        if (p.isPastDue) totalOverdue += rest;
        else totalOpen += rest;
      } else if (p.status === "overdue") {
        totalOverdue += amt;
      } else {
        totalOpen += amt;
      }

      totalScheduled += amt;
    });

    return { totalScheduled, totalPaid, totalOpen, totalOverdue };
  }, [filteredPayables]);

  // Abre Modal de Novo/Editar
  const handleOpenModal = (payable?: Payable) => {
    if (payable) {
      setEditingPayable(payable);
      setSupplierName(payable.supplier_name);
      setDescription(payable.description);
      setAmount(String(payable.amount));
      setDueDate(payable.due_date);

      // Reconhece se a categoria salva é categoria pai ou subcategoria
      if (payable.category_id) {
        const cat = categories.find((c) => c.id === payable.category_id);
        if (cat) {
          if (cat.parent_id) {
            setParentCategoryId(cat.parent_id);
            setSubCategoryId(cat.id);
          } else {
            setParentCategoryId(cat.id);
            setSubCategoryId("");
          }
        } else {
          setParentCategoryId(payable.category_id);
          setSubCategoryId("");
        }
      } else {
        setParentCategoryId("");
        setSubCategoryId("");
      }

      setCostCenter(payable.cost_center || "");

      // Identifica se o código salvo é Boleto ou Pix
      const rawCode = payable.barcode_or_pix || "";
      const matchedSup = suppliers.find(
        (s) => s.name.trim().toLowerCase() === payable.supplier_name.trim().toLowerCase()
      );

      if (isLikelyBoleto(rawCode)) {
        setPaymentMethod("boleto");
        setBarcode(rawCode);
        setPixKey(matchedSup?.default_pix_or_barcode || "");
      } else if (rawCode) {
        setPaymentMethod("pix");
        setPixKey(rawCode);
        setBarcode("");
      } else {
        setPaymentMethod("pix");
        setPixKey(matchedSup?.default_pix_or_barcode || "");
        setBarcode("");
      }

      // Módulo Jurídico: Custas Reembolsáveis
      setIsRefundableCost(payable.is_refundable_cost || false);
      setSelectedCaseId(payable.legal_case_id || "");

      setNotes(payable.notes || "");
      setIsInstallment(false);
      setAttachmentMode(payable.attachment_type === "external_link" ? "link" : "file");
      setExternalLink(payable.attachment_type === "external_link" ? payable.attachment_url || "" : "");
      setSelectedFile(null);
    } else {
      setEditingPayable(null);
      setSupplierName("");
      setDescription("");
      setAmount("");
      setDueDate(`${selectedMonth}-10`);
      setParentCategoryId("");
      setSubCategoryId("");
      setCostCenter("");
      setPaymentMethod("pix");
      setPixKey("");
      setBarcode("");
      setIsRefundableCost(false);
      setSelectedCaseId("");
      setNotes("");
      setIsInstallment(false);
      setInstallmentsCount("2");
      setAttachmentMode("file");
      setExternalLink("");
      setSelectedFile(null);
    }
    setShowModal(true);
  };

  // Salvar Conta a Pagar
  const handleSavePayable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCompany) return;

    const numAmount = parseFloat(amount.replace(",", "."));
    if (!supplierName.trim() || isNaN(numAmount) || numAmount <= 0 || !dueDate) {
      alert("Preencha o fornecedor, valor válido e a data de vencimento.");
      return;
    }

    setSaving(true);
    setUploadingAttachment(true);

    try {
      let attachmentUrl = editingPayable?.attachment_url || null;
      let finalAttachmentType: "file" | "external_link" = attachmentMode === "link" ? "external_link" : "file";

      if (attachmentMode === "link" && externalLink.trim()) {
        attachmentUrl = externalLink.trim();
      } else if (attachmentMode === "file" && selectedFile) {
        const uploadRes = await uploadFinancialDocument(supabase, selectedFile, selectedCompany.id, "payables");
        attachmentUrl = uploadRes.url;
        finalAttachmentType = "file";
      }

      const baseMonth = dueDate.slice(0, 7);
      const effectiveCategoryId = subCategoryId || parentCategoryId || null;

      // Código efetivo a ser gravado nesta conta a pagar específica
      const effectiveBarcodeOrPix =
        paymentMethod === "pix"
          ? pixKey.trim() || null
          : paymentMethod === "boleto"
          ? barcode.trim() || null
          : null;

      // Cadastra ou atualiza o fornecedor de forma transparente na tabela suppliers
      let targetSupplierId: string | null = null;
      try {
        const cleanSupplierName = supplierName.trim();
        const existing = suppliers.find(
          (s) => s.name.trim().toLowerCase() === cleanSupplierName.toLowerCase()
        );

        if (existing) {
          targetSupplierId = existing.id;

          // Se a forma for PIX e foi preenchido, ou se faltava categoria/centro de custo, atualiza o fornecedor no banco!
          const shouldUpdatePix =
            paymentMethod === "pix" &&
            pixKey.trim().length > 0 &&
            pixKey.trim() !== (existing.default_pix_or_barcode || "");
          const shouldUpdateCategory = !existing.default_category_id && effectiveCategoryId;
          const shouldUpdateCostCenter = !existing.default_cost_center && costCenter;

          if (shouldUpdatePix || shouldUpdateCategory || shouldUpdateCostCenter) {
            const updates: any = {};
            if (shouldUpdatePix) updates.default_pix_or_barcode = pixKey.trim();
            if (shouldUpdateCategory) updates.default_category_id = effectiveCategoryId;
            if (shouldUpdateCostCenter) updates.default_cost_center = costCenter;

            await supabase.from("suppliers").update(updates).eq("id", existing.id);

            // Atualiza estado local de fornecedores para refletir imediatamente
            setSuppliers((prev) =>
              prev.map((s) =>
                s.id === existing.id
                  ? {
                      ...s,
                      default_pix_or_barcode: updates.default_pix_or_barcode ?? s.default_pix_or_barcode,
                      default_category_id: updates.default_category_id ?? s.default_category_id,
                      default_cost_center: updates.default_cost_center ?? s.default_cost_center,
                    }
                  : s
              )
            );
          }
        } else {
          // Cria novo registro de fornecedor
          // NOTA: Se o pagamento for Pix, salva o Pix como fixo no fornecedor.
          // Se for Boleto, NÃO salva o código de barras no fornecedor (pois boletos são variáveis de cada mês).
          const supplierPix = paymentMethod === "pix" ? pixKey.trim() || null : null;

          const { data: newSup } = await supabase
            .from("suppliers")
            .insert({
              company_id: selectedCompany.id,
              name: cleanSupplierName,
              default_category_id: effectiveCategoryId,
              default_cost_center: costCenter || null,
              default_pix_or_barcode: supplierPix,
            })
            .select("id")
            .maybeSingle();

          if (newSup) {
            targetSupplierId = newSup.id;
            setSuppliers((prev) => [
              ...prev,
              {
                id: newSup.id,
                name: cleanSupplierName,
                default_category_id: effectiveCategoryId,
                default_cost_center: costCenter || null,
                default_pix_or_barcode: supplierPix,
              },
            ]);
          }
        }
      } catch (sErr) {
        console.warn("Nota: Registro de supplier transparente ignorado:", sErr);
      }

      const isLegal = selectedCompany.segment === "legal";
      const refundable = isLegal && isRefundableCost;
      const targetCaseId = refundable && selectedCaseId ? selectedCaseId : null;
      const targetRefundStatus = refundable ? (editingPayable?.refund_status || "pending") : null;

      if (editingPayable) {
        // Atualização de registro existente
        const { error } = await supabase
          .from("payables")
          .update({
            supplier_name: supplierName.trim(),
            supplier_id: targetSupplierId,
            description: description.trim() || supplierName.trim(),
            amount: numAmount,
            due_date: dueDate,
            month_ref: baseMonth,
            category_id: effectiveCategoryId,
            cost_center: costCenter || null,
            barcode_or_pix: effectiveBarcodeOrPix,
            notes: notes.trim() || null,
            attachment_url: attachmentUrl,
            attachment_type: finalAttachmentType,
            is_refundable_cost: refundable,
            legal_case_id: targetCaseId,
            refund_status: targetRefundStatus,
          })
          .eq("id", editingPayable.id);

        if (error) throw error;
      } else if (isInstallment && parseInt(installmentsCount) > 1) {
        // Lançamento Parcelado
        const count = parseInt(installmentsCount);
        const installmentAmount = Math.round((numAmount / count) * 100) / 100;
        const firstDue = new Date(`${dueDate}T12:00:00`);
        const rowsToInsert = [];

        for (let i = 1; i <= count; i++) {
          const currentDue = new Date(firstDue);
          currentDue.setMonth(currentDue.getMonth() + (i - 1));
          const dueStr = currentDue.toISOString().split("T")[0];
          const mRef = dueStr.slice(0, 7);

          rowsToInsert.push({
            company_id: selectedCompany.id,
            supplier_name: supplierName.trim(),
            supplier_id: targetSupplierId,
            description: `${description.trim() || supplierName.trim()} (${i}/${count})`,
            amount: installmentAmount,
            due_date: dueStr,
            month_ref: mRef,
            status: "open",
            category_id: effectiveCategoryId,
            cost_center: costCenter || null,
            barcode_or_pix: effectiveBarcodeOrPix,
            notes: notes.trim() || null,
            attachment_url: attachmentUrl,
            attachment_type: finalAttachmentType,
            installment_number: i,
            total_installments: count,
            is_refundable_cost: refundable,
            legal_case_id: targetCaseId,
            refund_status: targetRefundStatus,
          });
        }

        const { error } = await supabase.from("payables").insert(rowsToInsert);
        if (error) throw error;
      } else {
        // Lançamento Único
        const { error } = await supabase.from("payables").insert({
          company_id: selectedCompany.id,
          supplier_name: supplierName.trim(),
          supplier_id: targetSupplierId,
          description: description.trim() || supplierName.trim(),
          amount: numAmount,
          due_date: dueDate,
          month_ref: baseMonth,
          status: "open",
          category_id: effectiveCategoryId,
          cost_center: costCenter || null,
          barcode_or_pix: effectiveBarcodeOrPix,
          notes: notes.trim() || null,
          attachment_url: attachmentUrl,
          attachment_type: finalAttachmentType,
          is_refundable_cost: refundable,
          legal_case_id: targetCaseId,
          refund_status: targetRefundStatus,
        });

        if (error) throw error;
      }

      setShowModal(false);
      await loadPayables();
    } catch (err: any) {
      console.error("Erro ao salvar conta a pagar:", err);
      alert(`Erro ao salvar: ${err.message || "Tente novamente."}`);
    } finally {
      setSaving(false);
      setUploadingAttachment(false);
    }
  };

  // Pagamento em espécie / fora do extrato → nova baixa (o banco recalcula a conta)
  const openManualPayment = (item: Payable) => {
    const rest = item.balance ? item.balance.remaining : item.amount - (item.paid_amount || 0);
    setManualPayPayable(item);
    setManualPayAmount(String(Math.max(0, Math.round(rest * 100) / 100)).replace(".", ","));
    setManualPayDate(new Date().toISOString().split("T")[0]);
  };

  const handleSaveManualPayment = async () => {
    if (!manualPayPayable || !selectedCompany) return;
    const pdAmount = Math.round(parseFloat(manualPayAmount.replace(/\./g, "").replace(",", ".")) * 100) / 100;
    if (isNaN(pdAmount) || pdAmount <= 0) {
      alert("Informe um valor pago válido.");
      return;
    }

    const rest = manualPayPayable.balance
      ? manualPayPayable.balance.remaining
      : manualPayPayable.amount - (manualPayPayable.paid_amount || 0);
    const over = Math.round((pdAmount - rest) * 100) / 100;

    let registerInterest = false;
    if (over >= 0.01) {
      registerInterest = confirm(
        `O valor informado é ${formatCurrency(over)} maior que o saldo da conta (${formatCurrency(rest)}).\n\n` +
          `OK = registrar a diferença como juros/multa\nCancelar = lançar sem registrar a diferença`
      );
    }

    try {
      const rows: any[] = [
        {
          company_id: selectedCompany.id,
          payable_id: manualPayPayable.id,
          kind: "cash",
          amount: pdAmount,
          paid_at: manualPayDate,
        },
      ];
      if (registerInterest) {
        rows.push({
          company_id: selectedCompany.id,
          payable_id: manualPayPayable.id,
          kind: "interest",
          amount: over,
          paid_at: manualPayDate,
          notes: "Juros/multa no pagamento em espécie",
        });
      }
      const { error } = await supabase.from("payable_payments").insert(rows);
      if (error) throw error;

      setManualPayPayable(null);
      await loadPayables();
    } catch (err: any) {
      alert(`Erro no pagamento em espécie: ${err.message}`);
    }
  };

  // Estorna uma baixa manual (espécie / desconto / juros lançados fora do extrato)
  const handleReversePayment = async (payment: PayablePayment) => {
    if (
      !confirm(
        `Estornar ${PAYMENT_KIND_LABEL[payment.kind].toLowerCase()} de ${formatCurrency(Number(payment.amount))} ` +
          `(${formatDate(payment.paid_at)})?\n\nO saldo volta a ficar em aberto.`
      )
    )
      return;
    const { error } = await supabase.from("payable_payments").delete().eq("id", payment.id);
    if (error) {
      alert(`Erro ao estornar: ${error.message}`);
      return;
    }
    await loadPayables();
  };

  // Estorno em lote: remove todas as baixas manuais (não mexe no que veio do extrato)
  const handleBulkReverse = async () => {
    const ids = Array.from(selectedIds).filter((id) => (paymentsMap.get(id) || []).some((pp) => !pp.transaction_id));
    if (ids.length === 0) {
      alert("Nenhuma das contas selecionadas tem baixa em espécie para estornar.");
      return;
    }
    if (
      !confirm(
        `Estornar as baixas em espécie de ${ids.length} conta(s)?\n\n` +
          `Elas voltam para "Aberto" (ou "Parcial", se tiverem pagamento pelo extrato) e passam a aparecer na conciliação.`
      )
    )
      return;

    setReversing(true);
    try {
      const { error } = await supabase
        .from("payable_payments")
        .delete()
        .in("payable_id", ids)
        .is("transaction_id", null);
      if (error) throw error;
      await loadPayables();
    } catch (err: any) {
      alert(`Erro no estorno: ${err.message}`);
    } finally {
      setReversing(false);
    }
  };

  const toggleSelected = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  // Excluir Conta a Pagar
  const handleDeletePayable = async (id: string) => {
    if (!confirm("Tem certeza que deseja excluir esta conta a pagar?")) return;

    try {
      // 1. Desvincula qualquer transação bancária vinculada
      const { error: unlinkError } = await supabase
        .from("transactions")
        .update({ payable_id: null })
        .eq("payable_id", id);
      if (unlinkError) throw unlinkError;

      // 2. Remove o registro
      const { error } = await supabase.from("payables").delete().eq("id", id);
      if (error) throw error;

      await loadPayables();
    } catch (err: any) {
      alert(isPeriodLockedError(err) ? RECORD_LOCKED_MESSAGE : `Erro ao excluir: ${err.message}`);
    }
  };

  // Copiar Chave Pix / Código de Barras
  const handleCopyBarcode = (code: string, isBoleto?: boolean) => {
    navigator.clipboard.writeText(code);
    alert(isBoleto ? "📄 Código de barras copiado!" : "⚡ Chave Pix copiada!");
  };

  const formatCurrency = (val: number) =>
    new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(val);

  const formatDate = (dateStr: string) => {
    if (!dateStr) return "—";
    const [y, m, d] = dateStr.split("-");
    return `${d}/${m}/${y}`;
  };

  return (
    <Navigation>
      <div className="p-4 md:p-8 space-y-6">
        {/* Cabeçalho e Controles */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-2">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
              <span>💳 Contas a Pagar</span>
            </h1>
            <p className="text-sm text-gray-500 mt-1">
              Controle seus compromissos, anexe boletos e concilie automaticamente com o extrato bancário.
            </p>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 flex-wrap">
            <MonthSelector value={selectedMonth} onChange={setSelectedMonth} />
            <button
              type="button"
              onClick={() => setShowVoiceModal(true)}
              className="bg-primary hover:bg-primary-dark text-white text-sm font-semibold px-3.5 py-2.5 rounded-xl shadow-sm transition-all active:scale-95 flex items-center gap-2 cursor-pointer"
              title="Lançamento rápido por voz com inteligência artificial"
            >
              <span className="text-base leading-none">🎙️</span>
              <span className="text-white">Lançar por Voz</span>
              <span className="text-[10px] px-1.5 py-0.5 rounded-md bg-amber-500/30 text-amber-200 border border-amber-400/30 uppercase font-black tracking-wide">
                IA
              </span>
            </button>
            <button
              onClick={() => setShowSuppliersModal(true)}
              className="bg-white hover:bg-gray-50 border border-gray-200 text-gray-700 text-sm font-semibold px-3.5 py-2.5 rounded-xl shadow-2xs transition-colors flex items-center gap-1.5"
              title="Gerenciar cadastro de fornecedores"
            >
              <span>👥</span>
              <span className="hidden sm:inline">Fornecedores</span>
            </button>
            <button
              onClick={() => handleOpenModal()}
              className="bg-primary hover:bg-primary-hover text-white text-sm font-semibold px-4 py-2.5 rounded-xl shadow-xs transition-colors flex items-center gap-1.5"
            >
              <span>+</span>
              <span>Nova Conta a Pagar</span>
            </button>
          </div>
        </div>

        <AudioTransactionModal
          isOpen={showVoiceModal}
          onClose={() => setShowVoiceModal(false)}
          targetTypeHint="payable"
          onSuccess={() => {
            loadPayables();
          }}
        />

        {/* 4 Cards de Resumo Executivo */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
          <div className="bg-white rounded-xl border border-gray-200 p-5 shadow-2xs">
            <p className="text-xs font-semibold text-gray-500 uppercase tracking-wider">Previsto no Mês</p>
            <p className="text-2xl font-bold text-gray-900 mt-1">{formatCurrency(kpis.totalScheduled)}</p>
            <p className="text-xs text-gray-400 mt-1">Total de contas com vencimento no mês</p>
          </div>

          <div className="bg-white rounded-xl border border-emerald-100 bg-emerald-50/20 p-5 shadow-2xs">
            <p className="text-xs font-semibold text-emerald-700 uppercase tracking-wider">Pago / Liquidado</p>
            <p className="text-2xl font-bold text-emerald-600 mt-1">{formatCurrency(kpis.totalPaid)}</p>
            <p className="text-xs text-emerald-600/80 mt-1">Extrato bancário + pagamentos em espécie</p>
          </div>

          <div className="bg-white rounded-xl border border-blue-100 bg-blue-50/20 p-5 shadow-2xs">
            <p className="text-xs font-semibold text-blue-700 uppercase tracking-wider">A Pagar (Em Aberto)</p>
            <p className="text-2xl font-bold text-blue-600 mt-1">{formatCurrency(kpis.totalOpen)}</p>
            <p className="text-xs text-blue-600/80 mt-1">Aguardando vencimento ou quitação</p>
          </div>

          <div className="bg-white rounded-xl border border-rose-100 bg-rose-50/20 p-5 shadow-2xs">
            <p className="text-xs font-semibold text-rose-700 uppercase tracking-wider">Atrasado / Vencido</p>
            <p className="text-2xl font-bold text-rose-600 mt-1">{formatCurrency(kpis.totalOverdue)}</p>
            <p className="text-xs text-rose-600/80 mt-1">Vencimento anterior sem confirmação</p>
          </div>
        </div>

        {/* Filtro e Pesquisa */}
        <ListFilterBar
          search={filters.q}
          onSearchChange={(v) => setFilter("q", v)}
          searchPlaceholder="Buscar por fornecedor, descrição, observação ou valor (ex.: 1.500)"
          status={filters.status}
          onStatusChange={(v) => setFilter("status", v)}
          statusOptions={[
            { id: "all", label: "Todos", count: statusCounts.all },
            { id: "open", label: "⏳ Em aberto", count: statusCounts.open },
            { id: "partial", label: "◐ Parciais", count: statusCounts.partial },
            { id: "overdue", label: "🚨 Atrasados", count: statusCounts.overdue },
            { id: "paid", label: "✓ Pagos", count: statusCounts.paid },
          ]}
          extra={
            <label className="flex items-center gap-1.5 text-xs font-semibold text-gray-600 cursor-pointer select-none px-1">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-gray-300"
                checked={filters.all === "1"}
                onChange={(e) => setFilter("all", e.target.checked ? "1" : "")}
              />
              Buscar em todos os meses
            </label>
          }
          moreFiltersActive={moreFiltersActive}
          moreFilters={
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
              <label className="space-y-1">
                <span className="block font-semibold text-gray-600">Origem do pagamento</span>
                <select
                  value={filters.origin}
                  onChange={(e) => setFilter("origin", e.target.value)}
                  className="w-full px-2.5 py-2 border border-gray-300 rounded-lg bg-white"
                >
                  <option value="all">Todas</option>
                  <option value="bank">Conciliadas no extrato</option>
                  <option value="cash">Pagas em espécie</option>
                  <option value="none">Sem vínculo</option>
                </select>
              </label>
              <label className="space-y-1">
                <span className="block font-semibold text-gray-600">Categoria</span>
                <select
                  value={filters.cat}
                  onChange={(e) => setFilter("cat", e.target.value)}
                  className="w-full px-2.5 py-2 border border-gray-300 rounded-lg bg-white"
                >
                  <option value="">Todas</option>
                  {parentCategories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="space-y-1">
                <span className="block font-semibold text-gray-600">Centro de custo</span>
                <select
                  value={filters.cc}
                  onChange={(e) => setFilter("cc", e.target.value)}
                  className="w-full px-2.5 py-2 border border-gray-300 rounded-lg bg-white"
                >
                  <option value="">Todos</option>
                  {costCenters.map((c) => (
                    <option key={c.id} value={c.name}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <div className="space-y-1">
                <span className="block font-semibold text-gray-600">Vencimento entre</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="date"
                    value={filters.from}
                    onChange={(e) => setFilter("from", e.target.value)}
                    className="w-full px-2 py-1.5 border border-gray-300 rounded-lg"
                  />
                  <span className="text-gray-400">e</span>
                  <input
                    type="date"
                    value={filters.to}
                    onChange={(e) => setFilter("to", e.target.value)}
                    className="w-full px-2 py-1.5 border border-gray-300 rounded-lg"
                  />
                </div>
              </div>
            </div>
          }
        />

        {searchAllMonths && (
          <p className="text-xs text-indigo-700 bg-indigo-50 border border-indigo-100 rounded-lg px-3 py-2 -mt-3">
            Mostrando resultados de todos os meses para “{filters.q}”. Desmarque “Buscar em todos os meses” para voltar ao mês selecionado.
          </p>
        )}

        {/* Tabela de Contas a Pagar */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-3 flex-wrap">
            <h2 className="text-base font-semibold text-gray-800">Compromissos Financeiros</h2>
            <div className="flex items-center gap-2">
              {selectedIds.size > 0 && (
                <>
                  <span className="text-xs text-gray-600 font-semibold">{selectedIds.size} selecionada(s)</span>
                  <button
                    type="button"
                    disabled={reversing}
                    onClick={handleBulkReverse}
                    className="text-xs font-bold px-3 py-1.5 rounded-lg bg-amber-100 text-amber-900 hover:bg-amber-200 border border-amber-200 disabled:opacity-50"
                    title="Remove as baixas em espécie das contas selecionadas"
                  >
                    {reversing ? "Estornando..." : "↩️ Estornar baixas em espécie"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedIds(new Set())}
                    className="text-xs text-gray-500 hover:text-gray-800 px-2 py-1.5"
                  >
                    Limpar seleção
                  </button>
                </>
              )}
              <span className="text-xs text-gray-500 font-medium">
                {isFiltered ? `${filteredPayables.length} de ${payables.length}` : payables.length} registros
              </span>
            </div>
          </div>

          {loading ? (
            <div className="p-12 text-center text-gray-400">Carregando contas a pagar...</div>
          ) : payables.length > 0 && filteredPayables.length === 0 ? (
            <div className="p-12 text-center text-gray-400">
              <p className="mb-2 text-3xl">🔎</p>
              <p className="font-medium text-gray-600">Nenhuma conta encontrada com esses filtros.</p>
              <button
                type="button"
                onClick={resetFilters}
                className="mt-3 text-xs font-bold text-primary hover:underline"
              >
                Limpar filtros
              </button>
            </div>
          ) : payables.length === 0 ? (
            <div className="p-12 text-center text-gray-400">
              <p className="mb-2 text-3xl">📭</p>
              <p className="font-medium text-gray-600">Nenhuma conta a pagar encontrada neste mês.</p>
              <p className="text-xs mt-1">Clique em "+ Nova Conta a Pagar" para lançar seu primeiro compromisso.</p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-gray-50/80 text-gray-500 text-xs font-semibold uppercase tracking-wider border-b border-gray-100">
                  <tr>
                    <th className="py-3.5 pl-4 pr-0 w-8">
                      <input
                        type="checkbox"
                        aria-label="Selecionar todas"
                        className="h-4 w-4 rounded border-gray-300 cursor-pointer"
                        checked={filteredPayables.length > 0 && filteredPayables.every((p) => selectedIds.has(p.id))}
                        onChange={(e) =>
                          setSelectedIds(e.target.checked ? new Set(filteredPayables.map((p) => p.id)) : new Set())
                        }
                      />
                    </th>
                    <th className="py-3.5 px-4">Vencimento</th>
                    <th className="py-3.5 px-4">Favorecido / Descrição</th>
                    <th className="py-3.5 px-4">Categoria / C. Custo</th>
                    <th className="py-3.5 px-4 text-right">Valor Previsto</th>
                    <th className="py-3.5 px-4 text-center">Status</th>
                    <th className="py-3.5 px-4">Vínculo Bancário</th>
                    <th className="py-3.5 px-4 text-right">Ações</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 text-gray-700">
                  {filteredPayables.map((item) => {
                    const linkedList = linkedTransactionsMap.get(item.id) || [];
                    const linked = linkedList[0];
                    const bal = item.balance;
                    const categoryObj = categories.find((c) => c.id === item.category_id);

                    return (
                      <tr
                        key={item.id}
                        className={`hover:bg-gray-50/70 transition-colors ${
                          item.isOverdueFromPast ? "bg-amber-50/30" : ""
                        }`}
                      >
                        <td className="py-3 pl-4 pr-0">
                          <input
                            type="checkbox"
                            aria-label={`Selecionar ${item.supplier_name}`}
                            className="h-4 w-4 rounded border-gray-300 cursor-pointer"
                            checked={selectedIds.has(item.id)}
                            onChange={() => toggleSelected(item.id)}
                          />
                        </td>

                        {/* Vencimento */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-medium text-gray-900">{formatDate(item.due_date)}</div>
                          {item.isOverdueFromPast && (
                            <span className="text-[10px] font-bold text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded">
                              Mês Anterior
                            </span>
                          )}
                        </td>

                        {/* Fornecedor / Descrição */}
                        <td className="py-3 px-4">
                          <div className="font-semibold text-gray-900 flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenSupplierProfile(item.supplier_name)}
                              className="text-left font-semibold text-gray-900 hover:text-primary hover:underline transition-colors cursor-pointer flex items-center gap-1 group"
                              title="Ver Perfil Financeiro 360° do Fornecedor"
                            >
                              <span>{item.supplier_name}</span>
                              <span className="text-[10px] text-gray-400 group-hover:text-primary opacity-0 group-hover:opacity-100 transition-all">
                                📊
                              </span>
                            </button>
                            {item.installment_number && item.total_installments && (
                              <span className="text-[10px] font-bold bg-gray-100 text-gray-600 px-1.5 py-0.5 rounded-full">
                                {item.installment_number}/{item.total_installments}
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-gray-500 truncate max-w-xs">{item.description}</div>
                          {item.is_refundable_cost && (
                            <div className="mt-1 flex items-center gap-1">
                              <span className="text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200/80 px-1.5 py-0.2 rounded-full inline-flex items-center gap-0.5">
                                <span>⚖️ Custa</span>
                              </span>
                              {item.refund_status === "refunded" ? (
                                <span className="text-[9px] font-semibold text-emerald-700 bg-emerald-50 px-1 rounded">
                                  ✓ Reembolsado
                                </span>
                              ) : item.refund_status === "invoiced" ? (
                                <span className="text-[9px] font-semibold text-blue-700 bg-blue-50 px-1 rounded">
                                  Cobrado
                                </span>
                              ) : (
                                <span className="text-[9px] font-semibold text-amber-700 bg-amber-50 px-1 rounded">
                                  A Cobrar
                                </span>
                              )}
                            </div>
                          )}
                        </td>

                        {/* Categoria */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="text-xs text-gray-700 font-medium">
                            {categoryObj ? categoryObj.name : "—"}
                          </div>
                          {item.cost_center && (
                            <div className="text-[11px] text-gray-400">🏷️ {item.cost_center}</div>
                          )}
                        </td>

                        {/* Valor */}
                        <td className="py-3 px-4 text-right whitespace-nowrap font-medium text-gray-900">
                          {formatCurrency(item.amount)}
                          {item.status === "partial" && bal && (
                            <div className="text-[10px] font-semibold">
                              <span className="text-emerald-600">Pago {formatCurrency(bal.paid)}</span>
                              <span className="text-gray-400"> · </span>
                              <span className={item.isPastDue ? "text-rose-600" : "text-blue-700"}>
                                falta {formatCurrency(bal.remaining)}
                              </span>
                            </div>
                          )}
                          {item.status === "paid" && bal && (bal.discount > 0 || bal.interest > 0) && (
                            <div className="text-[10px] text-gray-500">
                              {bal.discount > 0 && <>desconto {formatCurrency(bal.discount)}</>}
                              {bal.discount > 0 && bal.interest > 0 && " · "}
                              {bal.interest > 0 && <>juros {formatCurrency(bal.interest)}</>}
                            </div>
                          )}
                        </td>

                        {/* Status */}
                        <td className="py-3 px-4 text-center whitespace-nowrap">
                          {item.status === "paid" ? (
                            <span className="text-xs px-2.5 py-1 rounded-full font-semibold bg-emerald-100 text-emerald-800">
                              ✓ Pago
                            </span>
                          ) : item.status === "partial" ? (
                            <span
                              className={`text-xs px-2.5 py-1 rounded-full font-semibold ${
                                item.isPastDue ? "bg-rose-100 text-rose-800" : "bg-blue-100 text-blue-800"
                              }`}
                            >
                              {item.isPastDue ? "Parcial · atrasado" : "Parcial"}
                            </span>
                          ) : item.status === "overdue" ? (
                            <span className="text-xs px-2.5 py-1 rounded-full font-semibold bg-rose-100 text-rose-800">
                              Atrasado
                            </span>
                          ) : (
                            <span className="text-xs px-2.5 py-1 rounded-full font-semibold bg-gray-100 text-gray-700">
                              Aberto
                            </span>
                          )}
                        </td>

                        {/* Vínculo Bancário */}
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="flex flex-col items-start gap-1">
                            {linked && (
                              <Link
                                href={`/transactions?month=${linked.month_ref}&payable_id=${item.id}`}
                                className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-indigo-50 text-indigo-700 border border-indigo-200 font-semibold hover:bg-indigo-100 transition-colors"
                                title="Ver transação no extrato"
                              >
                                <span>🔗</span>
                                <span>Extrato ({formatDate(linked.date)})</span>
                                {linkedList.length > 1 && (
                                  <span className="text-[10px] bg-indigo-100 px-1 rounded">+{linkedList.length - 1}</span>
                                )}
                              </Link>
                            )}
                            {bal && bal.cash > 0 && (
                              <span className="text-[11px] text-gray-600 font-medium bg-gray-100 px-2 py-0.5 rounded">
                                💵 Espécie {formatCurrency(bal.cash)}
                              </span>
                            )}
                            {!linked && !(bal && bal.cash > 0) && (
                              <span className="text-xs text-gray-400">Pendente no extrato</span>
                            )}
                          </div>
                        </td>

                        {/* Ações */}
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="flex items-center justify-end gap-1.5">
                            {/* Anexo / Link */}
                            {item.attachment_url && (
                              <button
                                onClick={() => {
                                  if (item.attachment_type === "external_link") {
                                    window.open(item.attachment_url!, "_blank");
                                  } else {
                                    setPreviewUrl(item.attachment_url);
                                  }
                                }}
                                className="p-1.5 text-gray-500 hover:text-primary hover:bg-primary/10 rounded-lg transition-colors"
                                title={item.attachment_type === "external_link" ? "Abrir Link do Drive" : "Ver Comprovante / Boleto"}
                              >
                                {item.attachment_type === "external_link" ? "☁️" : "📎"}
                              </button>
                            )}

                            {/* Copiar Pix / Boleto */}
                            {item.barcode_or_pix && (
                              <button
                                onClick={() =>
                                  handleCopyBarcode(
                                    item.barcode_or_pix!,
                                    isLikelyBoleto(item.barcode_or_pix)
                                  )
                                }
                                className={`p-1.5 rounded-lg transition-colors flex items-center gap-1 text-xs font-semibold ${
                                  isLikelyBoleto(item.barcode_or_pix)
                                    ? "text-blue-600 hover:bg-blue-50"
                                    : "text-emerald-700 hover:bg-emerald-50"
                                }`}
                                title={
                                  isLikelyBoleto(item.barcode_or_pix)
                                    ? "Copiar Código de Barras do Boleto"
                                    : `Copiar Chave Pix: ${item.barcode_or_pix}`
                                }
                              >
                                <span>{isLikelyBoleto(item.barcode_or_pix) ? "📄" : "⚡"}</span>
                                <span className="hidden md:inline text-[11px] font-mono">
                                  {isLikelyBoleto(item.barcode_or_pix) ? "Boleto" : "Pix"}
                                </span>
                              </button>
                            )}

                            {/* Pagamento em espécie (se ainda houver saldo) */}
                            {item.status !== "paid" && item.status !== "cancelled" && (
                              <button
                                onClick={() => openManualPayment(item)}
                                className="text-xs text-emerald-700 hover:bg-emerald-50 px-2 py-1 rounded font-semibold transition-colors whitespace-nowrap"
                                title="Pagamento em dinheiro / caixa, fora do banco. Pagou pelo banco? Vincule pelo Extrato."
                              >
                                💵 Pagar em espécie
                              </button>
                            )}

                            {/* Histórico de pagamentos */}
                            {(linkedList.length > 0 || (paymentsMap.get(item.id) || []).length > 0) && (
                              <button
                                onClick={() => setHistoryPayableId(item.id)}
                                className="p-1.5 text-gray-500 hover:text-gray-800 hover:bg-gray-100 rounded-lg"
                                title="Pagamentos desta conta (estornar / desvincular)"
                              >
                                🧾
                              </button>
                            )}

                            {/* Editar */}
                            <button
                              onClick={() => handleOpenModal(item)}
                              className="p-1.5 text-gray-400 hover:text-gray-700 hover:bg-gray-100 rounded-lg"
                              title="Editar"
                            >
                              ✏️
                            </button>

                            {/* Excluir */}
                            <button
                              onClick={() => handleDeletePayable(item.id)}
                              className="p-1.5 text-gray-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg"
                              title="Excluir"
                            >
                              🗑️
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* MODAL DE CADASTRO / EDIÇÃO */}
      {showModal && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setShowModal(false); }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden animate-in fade-in duration-150"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[92dvh] sm:max-h-[88vh] flex flex-col shadow-2xl overflow-hidden border border-gray-150 animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-0 duration-200">
            {/* Header Fixo */}
            <div className="px-5 py-4 border-b border-gray-100 bg-white shrink-0 flex items-center justify-between">
              <h3 className="text-base sm:text-lg font-bold text-gray-900">
                {editingPayable ? "Editar Conta a Pagar" : "Nova Conta a Pagar"}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-gray-400 hover:text-gray-600 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-gray-100 transition-colors text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSavePayable} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              {/* Corpo com Scroll */}
              <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain flex-1 space-y-4 text-sm">
              {/* Fornecedor com Auto-complete e Histórico */}
              <div>
                <label className="block font-medium text-gray-700 mb-1 flex items-center justify-between">
                  <span>Fornecedor / Favorecido *</span>
                  {suppliers.length > 0 && (
                    <span className="text-[10px] text-gray-400 font-normal">
                      💡 {suppliers.length} fornecedores salvos
                    </span>
                  )}
                </label>
                <input
                  type="text"
                  required
                  list="suppliers-datalist"
                  placeholder="Ex: Imobiliária Central, OAB-SP, Google..."
                  value={supplierName}
                  onChange={(e) => handleSupplierChange(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                />
                <datalist id="suppliers-datalist">
                  {suppliers.map((s) => (
                    <option key={s.id} value={s.name}>
                      {s.cnpj ? `CNPJ: ${s.cnpj}` : ""}
                    </option>
                  ))}
                </datalist>
              </div>

              {/* Descrição */}
              <div>
                <label className="block font-medium text-gray-700 mb-1">Descrição</label>
                <input
                  type="text"
                  placeholder="Ex: Aluguel da sala, Anuidade, Guia DARE..."
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                />
              </div>

              {/* Valor e Vencimento */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-gray-700 mb-1">Valor (R$) *</label>
                  <input
                    type="text"
                    required
                    placeholder="0,00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                  />
                </div>
                <div>
                  <label className="block font-medium text-gray-700 mb-1">Vencimento *</label>
                  <input
                    type="date"
                    required
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none"
                  />
                </div>
              </div>

              {/* Categorização Contábil (Categoria Pai e Subcategoria em Cascata) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-gray-700 mb-1">Categoria Principal</label>
                  <select
                    value={parentCategoryId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setParentCategoryId(val);
                      setSubCategoryId("");
                    }}
                    className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-white text-xs"
                  >
                    <option value="">Selecione... (Opcional)</option>
                    {parentCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-medium text-gray-700 mb-1">Subcategoria</label>
                  <select
                    value={subCategoryId}
                    onChange={(e) => setSubCategoryId(e.target.value)}
                    disabled={!parentCategoryId || availableSubcategories.length === 0}
                    className={`w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-white text-xs ${
                      !parentCategoryId || availableSubcategories.length === 0
                        ? "opacity-50 cursor-not-allowed bg-gray-50"
                        : ""
                    }`}
                  >
                    <option value="">
                      {!parentCategoryId
                        ? "Selecione a principal primeiro"
                        : availableSubcategories.length === 0
                        ? "Sem subcategorias"
                        : "Selecione... (Opcional)"}
                    </option>
                    {availableSubcategories.map((sub) => (
                      <option key={sub.id} value={sub.id}>
                        {sub.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Centro de Custo */}
              <div>
                <label className="block font-medium text-gray-700 mb-1">Centro de Custo</label>
                <select
                  value={costCenter}
                  onChange={(e) => setCostCenter(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary outline-none bg-white text-xs"
                >
                  <option value="">Selecione... (Opcional)</option>
                  {costCenters.map((cc) => (
                    <option key={cc.id} value={cc.name}>
                      {cc.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Parcelamento (somente ao criar novo) */}
              {!editingPayable && (
                <div className="bg-gray-50 border border-gray-200 rounded-xl p-3">
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-gray-700">
                    <input
                      type="checkbox"
                      checked={isInstallment}
                      onChange={(e) => setIsInstallment(e.target.checked)}
                      className="rounded text-primary focus:ring-primary w-4 h-4"
                    />
                    <span>Parcelar este compromisso em várias vezes?</span>
                  </label>

                  {isInstallment && (
                    <div className="mt-2.5 flex items-center gap-3 pt-2 border-t border-gray-200/60">
                      <span className="text-xs text-gray-600">Número de parcelas:</span>
                      <select
                        value={installmentsCount}
                        onChange={(e) => setInstallmentsCount(e.target.value)}
                        className="px-3 py-1.5 border border-gray-300 rounded-lg text-sm bg-white outline-none"
                      >
                        {[2, 3, 4, 5, 6, 10, 12, 24, 36].map((n) => (
                          <option key={n} value={n}>
                            {n}x mensais
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              {/* Forma de Cobrança / Pagamento (Pix Fixo vs Boleto Variável) */}
              <div className="space-y-2">
                <label className="block font-medium text-gray-700 text-xs">
                  Forma de Cobrança / Pagamento
                </label>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("pix")}
                    className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      paymentMethod === "pix"
                        ? "border-emerald-500 bg-emerald-50 text-emerald-800 shadow-2xs font-bold"
                        : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    <span>⚡</span>
                    <span>PIX (Fixo)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("boleto")}
                    className={`flex-1 py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      paymentMethod === "boleto"
                        ? "border-blue-500 bg-blue-50 text-blue-800 shadow-2xs font-bold"
                        : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    <span>📄</span>
                    <span>Boleto (Variável)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod("other")}
                    className={`py-2 px-3 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                      paymentMethod === "other"
                        ? "border-gray-500 bg-gray-100 text-gray-800 shadow-2xs font-bold"
                        : "border-gray-200 bg-white text-gray-600 hover:bg-gray-50"
                    }`}
                  >
                    <span>Outro</span>
                  </button>
                </div>

                {paymentMethod === "pix" && (
                  <div className="p-3 bg-emerald-50/60 border border-emerald-200/70 rounded-xl space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-emerald-900 flex items-center gap-1">
                        <span>⚡ Chave Pix do Fornecedor</span>
                      </label>
                      <span className="text-[10px] text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-full font-medium">
                        Salva no cadastro para os próximos meses
                      </span>
                    </div>
                    <input
                      type="text"
                      placeholder="CPF, CNPJ, E-mail, Celular ou Chave Aleatória..."
                      value={pixKey}
                      onChange={(e) => setPixKey(e.target.value)}
                      className="w-full px-3 py-2 border border-emerald-300 rounded-lg text-xs bg-white focus:ring-2 focus:ring-emerald-400 focus:border-emerald-500 outline-none font-mono"
                    />
                    <p className="text-[11px] text-emerald-700">
                      💡 Esta chave fica gravada no registro do fornecedor. Se alterada aqui, atualiza o cadastro automaticamente.
                    </p>
                  </div>
                )}

                {paymentMethod === "boleto" && (
                  <div className="p-3 bg-blue-50/60 border border-blue-200/70 rounded-xl space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-blue-900 flex items-center gap-1">
                        <span>📄 Linha Digitável / Código de Barras</span>
                      </label>
                      <span className="text-[10px] text-blue-700 bg-blue-100/80 px-2 py-0.5 rounded-full font-medium">
                        Exclusivo deste mês
                      </span>
                    </div>
                    <input
                      type="text"
                      placeholder="Cole a linha digitável do boleto deste mês..."
                      value={barcode}
                      onChange={(e) => setBarcode(e.target.value)}
                      className="w-full px-3 py-2 border border-blue-300 rounded-lg text-xs bg-white focus:ring-2 focus:ring-blue-400 focus:border-blue-500 outline-none font-mono"
                    />
                    <p className="text-[11px] text-blue-700">
                      💡 O código de barras é específico deste mês e não sobrescreve a chave Pix cadastral do fornecedor.
                    </p>
                  </div>
                )}
              </div>

              {/* Seção Jurídica: Custa Processual Reembolsável */}
              {selectedCompany?.segment === "legal" && (
                <div className="bg-amber-50/50 border border-amber-200/80 rounded-xl p-3 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer text-xs font-semibold text-amber-900">
                    <input
                      type="checkbox"
                      checked={isRefundableCost}
                      onChange={(e) => setIsRefundableCost(e.target.checked)}
                      className="rounded text-amber-600 focus:ring-amber-500 w-4 h-4"
                    />
                    <span>⚖️ Esta despesa é uma Custa Processual Reembolsável pelo cliente?</span>
                  </label>

                  {isRefundableCost && (
                    <div className="pt-2 border-t border-amber-200/60 space-y-1">
                      <label className="block text-[11px] font-semibold text-amber-800">
                        Vincular ao Processo / Cliente:
                      </label>
                      <select
                        value={selectedCaseId}
                        onChange={(e) => setSelectedCaseId(e.target.value)}
                        className="w-full px-3 py-1.5 border border-amber-300 rounded-lg text-xs bg-white outline-none"
                      >
                        <option value="">Selecione o processo...</option>
                        {legalCases.map((lc) => (
                          <option key={lc.id} value={lc.id}>
                            Proc: {lc.case_number} — {lc.client_name}
                          </option>
                        ))}
                      </select>
                      <p className="text-[10px] text-amber-700">
                        💡 Ficará disponível para prestação de contas com 1 clique no menu Processos.
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* Anexo Seguro / Link do Google Drive */}
              <div className="bg-gray-50 border border-gray-200 rounded-xl p-3.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-gray-700 text-xs uppercase tracking-wider">
                    Comprovante ou Boleto (Opcional)
                  </span>
                  <div className="flex gap-2 text-xs">
                    <button
                      type="button"
                      onClick={() => setAttachmentMode("file")}
                      className={`px-2 py-0.5 rounded-lg font-medium transition-colors ${
                        attachmentMode === "file"
                          ? "bg-primary text-white"
                          : "text-gray-500 hover:text-gray-800"
                      }`}
                    >
                      Upload Direto
                    </button>
                    <button
                      type="button"
                      onClick={() => setAttachmentMode("link")}
                      className={`px-2 py-0.5 rounded-lg font-medium transition-colors ${
                        attachmentMode === "link"
                          ? "bg-primary text-white"
                          : "text-gray-500 hover:text-gray-800"
                      }`}
                    >
                      Link do Drive
                    </button>
                  </div>
                </div>

                {attachmentMode === "file" ? (
                  <div>
                    <input
                      type="file"
                      accept="application/pdf,image/*"
                      onChange={(e) => setSelectedFile(e.target.files?.[0] || null)}
                      className="w-full text-xs text-gray-500 file:mr-3 file:py-1.5 file:px-3 file:rounded-lg file:border-0 file:text-xs file:font-semibold file:bg-primary/10 file:text-primary hover:file:bg-primary/20"
                    />
                    <p className="text-[11px] text-gray-400 mt-1">
                      Aceita PDF ou fotos (comprimidas automaticamente para economizar espaço).
                    </p>
                  </div>
                ) : (
                  <div>
                    <input
                      type="url"
                      placeholder="https://drive.google.com/file/d/..."
                      value={externalLink}
                      onChange={(e) => setExternalLink(e.target.value)}
                      className="w-full px-3 py-1.5 border border-gray-300 rounded-lg text-xs outline-none bg-white"
                    />
                    <p className="text-[11px] text-gray-400 mt-1">
                      Custo zero: armazene no seu próprio Google Drive/OneDrive e cole o link de compartilhamento.
                    </p>
                  </div>
                )}
              </div>
              </div>

              {/* Footer Fixo */}
              <div className="p-3.5 sm:p-4 border-t border-gray-100 bg-gray-50/90 shrink-0 flex flex-col-reverse sm:flex-row items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-gray-600 hover:bg-gray-100 rounded-xl font-medium min-h-[44px] flex items-center justify-center text-sm sm:text-xs transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingAttachment}
                  className="w-full sm:w-auto bg-primary hover:bg-primary-hover text-white px-5 py-2.5 sm:py-2 rounded-xl font-semibold shadow-xs disabled:opacity-50 min-h-[44px] flex items-center justify-center gap-2 text-sm sm:text-xs transition-colors"
                >
                  {saving && <span className="animate-spin text-xs">⏳</span>}
                  <span>{saving ? "Salvando..." : "Salvar Compromisso"}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL DE QUITAÇÃO MANUAL */}
      {manualPayPayable && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setManualPayPayable(null); }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden animate-in fade-in duration-150"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-sm w-full max-h-[92dvh] sm:max-h-[88vh] flex flex-col shadow-2xl overflow-hidden border border-gray-150 animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-0 duration-200">
            {/* Header Fixo */}
            <div className="px-5 py-4 border-b border-gray-100 bg-white shrink-0 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-gray-900">💵 Pagamento em Espécie</h3>
                <p className="text-xs text-gray-500">Dinheiro, caixa ou outro pagamento fora do banco</p>
              </div>
              <button
                type="button"
                onClick={() => setManualPayPayable(null)}
                className="text-gray-400 hover:text-gray-600 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-gray-100 transition-colors text-lg font-bold"
              >
                ✕
              </button>
            </div>

            {/* Corpo com Scroll */}
            <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain flex-1 space-y-3.5 text-sm">
              <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3 leading-relaxed">
                <strong>Pagou pelo banco (Pix, boleto, TED)?</strong> Não use esta opção: vincule a conta à saída
                no extrato, assim ela fica conciliada.{" "}
                <Link
                  href={`/transactions?month=${manualPayPayable.due_date.slice(0, 7)}`}
                  className="font-bold underline hover:text-amber-700"
                >
                  Ir para o Extrato →
                </Link>
              </div>

              {manualPayPayable.balance && manualPayPayable.balance.paid + manualPayPayable.balance.discount > 0 && (
                <div className="text-xs text-gray-600 bg-gray-50 border border-gray-150 rounded-xl p-2.5">
                  Já pago {formatCurrency(manualPayPayable.balance.paid)} de {formatCurrency(manualPayPayable.balance.due)} ·
                  falta <strong>{formatCurrency(manualPayPayable.balance.remaining)}</strong>
                </div>
              )}

              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Favorecido</label>
                <p className="font-semibold text-gray-800 bg-gray-50 p-2.5 rounded-xl border border-gray-150">{manualPayPayable.supplier_name}</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Data do Pagamento</label>
                <input
                  type="date"
                  value={manualPayDate}
                  onChange={(e) => setManualPayDate(e.target.value)}
                  className="w-full px-3 py-2.5 sm:py-2 border border-gray-300 rounded-xl outline-none text-sm sm:text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-gray-600 mb-1">Valor Pago (R$)</label>
                <input
                  type="text"
                  value={manualPayAmount}
                  onChange={(e) => setManualPayAmount(e.target.value)}
                  className="w-full px-3 py-2.5 sm:py-2 border border-gray-300 rounded-xl outline-none text-sm sm:text-xs"
                />
              </div>
            </div>

            {/* Footer Fixo */}
            <div className="p-3.5 sm:p-4 border-t border-gray-100 bg-gray-50/90 shrink-0 flex flex-col-reverse sm:flex-row items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setManualPayPayable(null)}
                className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-gray-600 hover:bg-gray-100 rounded-xl text-sm sm:text-xs font-medium min-h-[44px] flex items-center justify-center transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={handleSaveManualPayment}
                className="w-full sm:w-auto bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 sm:py-2 rounded-xl text-sm sm:text-xs font-semibold min-h-[44px] flex items-center justify-center transition-colors"
              >
                Confirmar Pagamento em Espécie
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE HISTÓRICO DE PAGAMENTOS */}
      {historyPayableId && (() => {
        const item = payables.find((p) => p.id === historyPayableId);
        if (!item) return null;
        const trxs = linkedTransactionsMap.get(item.id) || [];
        const pays = paymentsMap.get(item.id) || [];
        const bal = item.balance;
        type Row =
          | { key: string; date: string; kind: "bank"; amount: number; label: string; trx: LinkedTrx }
          | { key: string; date: string; kind: "pay"; amount: number; label: string; pay: PayablePayment };
        const rows: Row[] = [
          ...trxs.map((t) => ({
            key: `t-${t.id}`,
            date: t.date,
            kind: "bank" as const,
            amount: t.amount,
            label: `Extrato: ${t.description}`,
            trx: t,
          })),
          ...pays.map((pp) => ({
            key: `p-${pp.id}`,
            date: pp.paid_at,
            kind: "pay" as const,
            amount: Number(pp.amount),
            label: PAYMENT_KIND_LABEL[pp.kind] + (pp.notes ? ` · ${pp.notes}` : ""),
            pay: pp,
          })),
        ].sort((a, b) => a.date.localeCompare(b.date));

        return (
          <div
            onClick={(e) => { if (e.target === e.currentTarget) setHistoryPayableId(null); }}
            className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden animate-in fade-in duration-150"
          >
            <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-lg w-full max-h-[92dvh] sm:max-h-[85vh] flex flex-col shadow-2xl overflow-hidden border border-gray-150">
              <div className="px-5 py-4 border-b border-gray-100 shrink-0 flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <h3 className="text-base font-bold text-gray-900">🧾 Pagamentos da conta</h3>
                  <p className="text-xs text-gray-500 truncate">
                    {item.supplier_name} — {item.description}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHistoryPayableId(null)}
                  className="text-gray-400 hover:text-gray-600 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-gray-100 text-lg font-bold"
                >
                  ✕
                </button>
              </div>

              <div className="p-4 sm:p-5 overflow-y-auto overscroll-contain flex-1 space-y-3 text-sm">
                {bal && (
                  <div className="grid grid-cols-3 gap-2 text-center text-xs">
                    <div className="bg-gray-50 rounded-xl p-2">
                      <div className="text-gray-500">Valor{bal.interest > 0 ? " + juros" : ""}</div>
                      <div className="font-bold text-gray-900">{formatCurrency(bal.due)}</div>
                    </div>
                    <div className="bg-emerald-50 rounded-xl p-2">
                      <div className="text-emerald-700">Pago{bal.discount > 0 ? " + desc." : ""}</div>
                      <div className="font-bold text-emerald-700">{formatCurrency(bal.paid + bal.discount)}</div>
                    </div>
                    <div className="bg-blue-50 rounded-xl p-2">
                      <div className="text-blue-700">Falta</div>
                      <div className="font-bold text-blue-700">{formatCurrency(bal.remaining)}</div>
                    </div>
                  </div>
                )}

                <ul className="divide-y divide-gray-100 border border-gray-150 rounded-xl">
                  {rows.length === 0 && <li className="p-4 text-center text-xs text-gray-400">Nenhum pagamento.</li>}
                  {rows.map((r) => (
                    <li key={r.key} className="p-3 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-gray-800 truncate">{r.label}</div>
                        <div className="text-[11px] text-gray-500">{formatDate(r.date)}</div>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <span
                          className={`text-xs font-bold ${
                            r.kind === "pay" && r.pay.kind === "interest"
                              ? "text-amber-700"
                              : r.kind === "pay" && r.pay.kind === "discount"
                              ? "text-blue-700"
                              : "text-emerald-700"
                          }`}
                        >
                          {r.kind === "pay" && r.pay.kind === "interest" ? "+" : ""}
                          {formatCurrency(r.amount)}
                        </span>
                        {r.kind === "bank" ? (
                          <Link
                            href={`/transactions?month=${r.trx.month_ref}&payable_id=${item.id}`}
                            className="text-[11px] font-semibold text-indigo-700 hover:underline"
                            title="Para desfazer, desvincule a transação no Extrato"
                          >
                            Ver no extrato
                          </Link>
                        ) : r.pay.transaction_id ? (
                          <span className="text-[10px] text-gray-400" title="Sai junto ao desvincular a transação no Extrato">
                            via extrato
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => handleReversePayment(r.pay)}
                            className="text-[11px] font-semibold text-rose-600 hover:bg-rose-50 px-2 py-1 rounded"
                          >
                            Estornar
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        );
      })()}

      {/* MODAL DE PREVIEW DE COMPROVANTE */}
      {previewUrl && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) setPreviewUrl(null); }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden animate-in fade-in duration-150"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-2xl w-full max-h-[92dvh] sm:max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-0 duration-200">
            {/* Header Fixo */}
            <div className="px-5 py-3.5 border-b border-gray-100 bg-white shrink-0 flex items-center justify-between">
              <h4 className="font-bold text-gray-800 text-sm sm:text-base">Visualizador de Comprovante</h4>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="text-gray-400 hover:text-gray-700 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-gray-100 font-bold transition-colors"
              >
                ✕
              </button>
            </div>

            {/* Corpo com Scroll */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-2 sm:p-4 flex items-center justify-center bg-gray-50">
              {previewUrl.endsWith(".pdf") ? (
                <iframe src={previewSrc} className="w-full h-[60vh] rounded-lg border border-gray-200 bg-white" />
              ) : (
                <img
                  src={previewSrc}
                  alt="Comprovante"
                  className="max-h-[60vh] max-w-full object-contain rounded-lg shadow-sm"
                />
              )}
            </div>

            {/* Footer Fixo */}
            <div className="p-3.5 sm:p-4 border-t border-gray-100 bg-gray-50/90 shrink-0 flex items-center justify-end gap-2">
              <a
                href={previewSrc}
                target="_blank"
                rel="noreferrer"
                className="text-xs bg-gray-100 hover:bg-gray-200 text-gray-700 font-semibold px-4 py-2 rounded-xl min-h-[44px] flex items-center justify-center"
              >
                Abrir em Nova Aba ↗
              </a>
              <button
                type="button"
                onClick={() => setPreviewUrl(null)}
                className="text-xs bg-primary text-white hover:bg-primary-hover font-semibold px-4 py-2 rounded-xl min-h-[44px] flex items-center justify-center"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE FORNECEDORES */}
      {showSuppliersModal && (
        <div 
          onClick={(e) => { if (e.target === e.currentTarget) { setShowSuppliersModal(false); loadAuxData(); } }}
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden animate-in fade-in duration-150"
        >
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-4xl w-full max-h-[92dvh] sm:max-h-[88vh] flex flex-col shadow-2xl border border-gray-150 overflow-hidden animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-0 duration-200">
            {/* Header Fixo */}
            <div className="px-5 py-4 border-b border-gray-100 bg-white shrink-0 flex items-center justify-between">
              <div>
                <h3 className="text-base sm:text-lg font-bold text-gray-900 flex items-center gap-2">
                  <span>👥 Banco de Fornecedores</span>
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Edite chaves Pix fixas, centros de custo e categorias padrão de cada parceiro.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowSuppliersModal(false);
                  loadAuxData();
                }}
                className="text-gray-400 hover:text-gray-600 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-gray-100 transition-colors text-lg font-bold"
              >
                ✕
              </button>
            </div>

            {/* Corpo com Scroll */}
            <div className="p-4 sm:p-6 overflow-y-auto overscroll-contain flex-1">
              <SuppliersManager
                onUpdated={() => {
                  loadAuxData();
                }}
              />
            </div>
          </div>
        </div>
      )}

      {/* Drawer Perfil Financeiro 360° do Fornecedor */}
      <SupplierFinancialProfileDrawer
        isOpen={showProfileDrawer}
        onClose={() => setShowProfileDrawer(false)}
        supplier={profileDrawerSupplier}
        companyId={selectedCompany?.id || ""}
        companyName={selectedCompany?.name || "Empresa"}
      />
    </Navigation>
  );
}
