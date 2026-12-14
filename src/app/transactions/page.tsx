"use client";

export const dynamic = "force-dynamic";

import { Fragment, useState, useEffect, useCallback, useMemo, useRef, Suspense } from "react";
import { createLatestRequest } from "@/lib/latestRequest";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useCompany } from "@/contexts/CompanyContext";
import Navigation from "@/components/Navigation";
import MonthSelector from "@/components/MonthSelector";
import PeriodPicker from "@/components/PeriodPicker";
import {
  Period,
  monthPeriod,
  parsePeriodParams,
  monthsInRange,
  fetchAllTransactionsInRange,
  computePeriodBalances,
} from "@/lib/ledger/periodBalance";
import PeriodBalanceCards from "@/components/PeriodBalanceCards";
import FinalizeReconciliationModal from "@/components/FinalizeReconciliationModal";
import PeriodStatusBar from "@/components/PeriodStatusBar";
import {
  periodStateFromRow,
  periodActions,
  isPeriodLockedError,
  PERIOD_LOCKED_MESSAGE,
  type PeriodStatusRow,
} from "@/lib/ledger/periodLock";
import { isReconciled } from "@/lib/reconciliation";
import { buildRuleSuggestions, BankRule, HistoryRow } from "@/lib/bankRules";
import BankRulesTab from "@/components/BankRulesTab";
import {
  PayablePayment,
  computePayableBalance,
  groupPaymentsByPayable,
} from "@/lib/finance/payablePayments";

type Category = {
  id: string;
  name: string;
  type: "income" | "expense";
  parent_id: string | null;
  cost_center: string | null;
};

type Transaction = {
  id: string;
  date: string;
  description: string;
  amount: number;
  category_id: string | null;
  cost_center: string | null;
  is_reconciled: boolean;
  is_internal_transfer: boolean;
  receivable_id: string | null;
  payable_id?: string | null;
  bank_account_id: string | null;
  month_ref: string;
  is_refundable_cost?: boolean;
  legal_case_id?: string | null;
  refund_status?: string | null;
};

type PayableMin = {
  id: string;
  supplier_name: string;
  description: string;
  amount: number;
  due_date: string;
  status: string;
  paid_amount?: number | null;
  is_manual_paid?: boolean | null;
  category_id: string | null;
  cost_center: string | null;
  installment_number?: number | null;
  total_installments?: number | null;
  is_refundable_cost?: boolean;
  legal_case_id?: string | null;
  refund_status?: string | null;
};

function TransactionsContent() {
  const supabase = createClient();
  const searchParams = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const { selectedCompany, isMaster } = useCompany();
  const activeTab: "transacoes" | "regras" = searchParams.get("aba") === "regras" ? "regras" : "transacoes";

  function switchTab(tab: "transacoes" | "regras") {
    const params = new URLSearchParams(searchParams.toString());
    if (tab === "regras") params.set("aba", "regras");
    else params.delete("aba");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  // Período (dia ou intervalo) vindo da URL: ?de=AAAA-MM-DD&ate=AAAA-MM-DD. Sem ele, vale o mês.
  const deParam = searchParams.get("de");
  const ateParam = searchParams.get("ate");
  const customPeriod = useMemo(() => parsePeriodParams(deParam, ateParam), [deParam, ateParam]);
  const isPeriodMode = customPeriod !== null;

  function setCustomPeriod(p: Period | null) {
    const params = new URLSearchParams(searchParams.toString());
    if (p) {
      params.set("de", p.from);
      params.set("ate", p.to);
    } else {
      params.delete("de");
      params.delete("ate");
    }
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  // Mês inicial vindo da URL ou atual
  const [selectedMonth, setSelectedMonth] = useState(() => {
    const urlMonth = searchParams.get("month");
    if (urlMonth && /^\d{4}-\d{2}$/.test(urlMonth)) return urlMonth;
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });

  // Intervalo efetivamente mostrado: o período escolhido ou o mês inteiro
  const activePeriod: Period = customPeriod ?? monthPeriod(selectedMonth);

  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [historicalTransactions, setHistoricalTransactions] = useState<HistoryRow[]>([]);
  const [rules, setRules] = useState<BankRule[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [costCenters, setCostCenters] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showFinalizeModal, setShowFinalizeModal] = useState(false);
  // Estado de cada mês do período (finalizado / bloqueado), vindo de reconciliation_status
  const [periodRows, setPeriodRows] = useState<(PeriodStatusRow & { month_ref: string })[]>([]);
  const [receivables, setReceivables] = useState<any[]>([]);
  const [editDescription, setEditDescription] = useState("");
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [deleteConfirmId, setDeleteConfirmId] = useState<string | null>(null);
  const [transferMenuId, setTransferMenuId] = useState<string | null>(null);
  const [linkMenuId, setLinkMenuId] = useState<string | null>(null);
  const [allReceivables, setAllReceivables] = useState<any[]>([]);
  const [contractsList, setContractsList] = useState<{ id: string; client_name: string; title: string }[]>([]);
  const [bankAccounts, setBankAccounts] = useState<{ id: string; name: string }[]>([]);
  const [openings, setOpenings] = useState<Record<string, number> | null>(null);
  const latestFetch = useRef(createLatestRequest());
  const [selectedAccountIds, setSelectedAccountIds] = useState<string[]>([]);
  const [showAccountFilter, setShowAccountFilter] = useState(false);

  // Modal de Vinculação de Recebíveis / Contratos
  const [linkingModalTrx, setLinkingModalTrx] = useState<Transaction | null>(null);
  const [linkingSearch, setLinkingSearch] = useState("");

  // Contas a Pagar (Payables)
  const [allPayables, setAllPayables] = useState<PayableMin[]>([]);
  const [linkingPayableTrx, setLinkingPayableTrx] = useState<Transaction | null>(null);
  const [linkingPayableSearch, setLinkingPayableSearch] = useState("");
  const [payablePayments, setPayablePayments] = useState<PayablePayment[]>([]);
  // Confirmação quando o valor da transação não bate com o saldo da conta
  const [pendingPayLink, setPendingPayLink] = useState<{
    trx: Transaction;
    payable: PayableMin;
    trxVal: number;
    remaining: number;
    diff: number; // trxVal - remaining (negativo = pagou a menos)
    replacesCash: number; // baixa em espécie que será substituída
  } | null>(null);
  const [linkingBusy, setLinkingBusy] = useState(false);

  // Filtro de Status de Conciliação
  const [filterStatus, setFilterStatus] = useState<"all" | "pending" | "reconciled">("all");

  // Filtro por recebível ou conta a pagar específico vindo da URL
  const [filterReceivableId, setFilterReceivableId] = useState<string | null>(() => {
    return searchParams.get("receivable_id") || null;
  });
  const [filterPayableId, setFilterPayableId] = useState<string | null>(() => {
    return searchParams.get("payable_id") || null;
  });

  // Estados do Motor de Sugestões Inteligentes
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [selectedSuggestionIds, setSelectedSuggestionIds] = useState<string[]>([]);
  const [applyingBulk, setApplyingBulk] = useState(false);

  // Filtros Rápidos em Cascata (Pills)
  const [filterLevel1, setFilterLevel1] = useState<"all" | "income" | "expense" | "transfer">(() => {
    const urlType = searchParams.get("type");
    if (urlType === "income" || urlType === "expense" || urlType === "transfer") return urlType;
    return "all";
  });

  const [filterLevel2ParentId, setFilterLevel2ParentId] = useState<string | null>(() => {
    return searchParams.get("category_id") || null;
  });

  const [filterLevel3SubId, setFilterLevel3SubId] = useState<string | null>(() => {
    return searchParams.get("subcategory_id") || null;
  });

  const fetchCategories = useCallback(async () => {
    if (!selectedCompany) {
      setCategories([]);
      setCostCenters([]);
      setBankAccounts([]);
      return;
    }

    const { data } = await supabase
      .from("categories")
      .select("*")
      .eq("company_id", selectedCompany.id)
      .order("name");
    setCategories(data || []);

    const { data: ccData } = await supabase
      .from("cost_centers")
      .select("id, name")
      .eq("company_id", selectedCompany.id)
      .order("name");
    setCostCenters(ccData || []);

    const { data: accData } = await supabase
      .from("bank_accounts")
      .select("id, name")
      .eq("company_id", selectedCompany.id)
      .eq("is_active", true)
      .order("name");
    setBankAccounts(accData || []);
    if (accData && accData.length > 0 && selectedAccountIds.length === 0) {
      setSelectedAccountIds(accData.map((a: { id: string }) => a.id));
    }
  }, [supabase, selectedCompany, selectedAccountIds.length]);

  const fetchTransactions = useCallback(async () => {
    if (!selectedCompany) {
      latestFetch.current.next();
      setTransactions([]);
      setHistoricalTransactions([]);
      setRules([]);
      setReceivables([]);
      setAllReceivables([]);
      setLoading(false);
      return;
    }

    const requestId = latestFetch.current.next();
    setLoading(true);
    // 1. Transações do mês ou do período escolhido (em páginas de 1.000) + saldo de abertura,
    //    buscados juntos para nunca misturar a lista de um período com o saldo de outro.
    const transactionsPromise = fetchAllTransactionsInRange<Transaction>(async (from, to) => {
      const { data: page, error } = await supabase
        .from("transactions")
        .select("*")
        .eq("company_id", selectedCompany.id)
        .gte("date", activePeriod.from)
        .lte("date", activePeriod.to)
        .order("date", { ascending: false })
        .order("id", { ascending: true })
        .range(from, to);
      if (error) throw error;
      return page || [];
    }).catch(() => null);
    // Saldo de cada conta no início do período (sem saldo confiável → null, a tela avisa)
    const balancePromise = supabase.rpc("account_balances_before", {
      p_company_id: selectedCompany.id,
      p_date: activePeriod.from,
    });
    // Estado dos meses do período (finalizado / bloqueado)
    const statusPromise = supabase
      .from("reconciliation_status")
      .select("month_ref, status, finalized_at, finalized_by_email, locked_at, locked_by_email, changed_after_finalize_at")
      .eq("company_id", selectedCompany.id)
      .in("month_ref", monthsInRange(activePeriod));
    const [data, { data: balData, error: balError }, { data: statusData }] = await Promise.all([
      transactionsPromise,
      balancePromise,
      statusPromise,
    ]);
    // Uma busca mais nova (outro mês/período) já começou: descarta esta resposta
    if (!latestFetch.current.isLatest(requestId)) return;
    setTransactions(data || []);
    setPeriodRows((statusData as (PeriodStatusRow & { month_ref: string })[]) || []);
    setOpenings(
      data && !balError && balData
        ? Object.fromEntries(
            (balData as { bank_account_id: string; balance: number }[]).map((r) => [r.bank_account_id, Number(r.balance)])
          )
        : null
    );

    // 2. Histórico de transações conciliadas da empresa (base para sugerir novas regras)
    const { data: histData } = await supabase
      .from("transactions")
      .select("id, description, amount, category_id, cost_center, is_reconciled, is_internal_transfer")
      .eq("company_id", selectedCompany.id)
      .eq("is_reconciled", true)
      .order("date", { ascending: false })
      .limit(2000);
    setHistoricalTransactions(histData || []);

    await fetchRules();

    const { data: recData } = await supabase
      .from("receivables")
      .select("*")
      .eq("company_id", selectedCompany.id)
      .in("month_ref", monthsInRange(activePeriod))
      .eq("is_active", true);
    setReceivables(recData || []);

    const { data: allRecData } = await supabase
      .from("receivables")
      .select("*")
      .eq("company_id", selectedCompany.id)
      .eq("is_active", true)
      .order("due_date", { ascending: true });
    setAllReceivables(allRecData || []);

    const { data: cData } = await supabase
      .from("contracts")
      .select("id, client_name, title")
      .eq("company_id", selectedCompany.id);
    setContractsList(cData || []);

    await loadPayablesData();

    if (latestFetch.current.isLatest(requestId)) setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [supabase, activePeriod.from, activePeriod.to, selectedCompany]);

  // Regras de conciliação da empresa (todas, inclusive pausadas e ignoradas)
  async function fetchRules() {
    if (!selectedCompany) return;
    const { data } = await supabase.from("bank_rules").select("*").eq("company_id", selectedCompany.id);
    setRules((data as BankRule[]) || []);
  }

  // Contas a pagar da empresa + baixas (espécie / desconto / juros)
  async function loadPayablesData() {
    if (!selectedCompany) return;
    const [{ data: payData }, { data: ppData, error: ppErr }] = await Promise.all([
      supabase
        .from("payables")
        .select("id, supplier_name, description, amount, due_date, status, paid_amount, is_manual_paid, category_id, cost_center, installment_number, total_installments, is_refundable_cost, legal_case_id, refund_status")
        .eq("company_id", selectedCompany.id)
        .eq("is_active", true)
        .order("due_date", { ascending: true }),
      supabase
        .from("payable_payments")
        .select("id, payable_id, kind, amount, paid_at, transaction_id, notes")
        .eq("company_id", selectedCompany.id),
    ]);
    if (ppErr) console.error("Erro ao buscar baixas (rodou a migration 053?):", ppErr);
    setAllPayables(payData || []);
    setPayablePayments((ppData as PayablePayment[]) || []);
  }

  useEffect(() => {
    fetchCategories();
  }, [fetchCategories]);

  useEffect(() => {
    fetchTransactions();
  }, [fetchTransactions]);

  // Sugestões de categoria vindas das regras da empresa
  const suggestionsMap = useMemo(() => {
    return buildRuleSuggestions(transactions, rules, categories);
  }, [transactions, rules, categories]);

  // Sincroniza os IDs selecionados quando abrir o modal de revisão
  useEffect(() => {
    if (showReviewModal) {
      setSelectedSuggestionIds(Array.from(suggestionsMap.keys()));
    }
  }, [showReviewModal, suggestionsMap]);

  // Se veio receivable_id na URL, busca a transação correspondente para garantir que o mês selecionado seja exatamente o da transação bancária
  useEffect(() => {
    const urlRecId = searchParams.get("receivable_id");
    if (!urlRecId || !selectedCompany) return;

    async function syncMonthForReceivable() {
      // 1. Procura em transactions por receivable_id
      const { data: trxData } = await supabase
        .from("transactions")
        .select("month_ref")
        .eq("company_id", selectedCompany!.id)
        .eq("receivable_id", urlRecId)
        .maybeSingle();

      if (trxData?.month_ref) {
        setSelectedMonth(trxData.month_ref);
        return;
      }

      // 2. Procura em receivables pelo linked_transaction_id ou received_at
      const { data: recData } = await supabase
        .from("receivables")
        .select("received_at, linked_transaction_id")
        .eq("id", urlRecId)
        .maybeSingle();

      if (recData?.linked_transaction_id) {
        const { data: linkedTrx } = await supabase
          .from("transactions")
          .select("month_ref")
          .eq("id", recData.linked_transaction_id)
          .maybeSingle();

        if (linkedTrx?.month_ref) {
          setSelectedMonth(linkedTrx.month_ref);
          return;
        }
      }

      if (recData?.received_at) {
        setSelectedMonth(recData.received_at.substring(0, 7));
      }
    }

    syncMonthForReceivable();
  }, [searchParams, selectedCompany, supabase]);

  // Contadores para o filtro de status
  const statusCounts = useMemo(() => {
    const total = transactions.length;
    const pending = transactions.filter((t) => !t.is_reconciled && !t.is_internal_transfer).length;
    const reconciled = transactions.filter((t) => t.is_reconciled || t.is_internal_transfer).length;
    return { total, pending, reconciled };
  }, [transactions]);

  // Lista de Categorias Pai disponíveis para o Nível 2
  const availableParentCategories = useMemo(() => {
    if (filterLevel1 === "income") {
      return categories.filter((c) => c.type === "income" && c.parent_id === null);
    }
    if (filterLevel1 === "expense") {
      return categories.filter((c) => c.type === "expense" && c.parent_id === null);
    }
    if (filterLevel1 === "all") {
      return categories.filter((c) => c.parent_id === null);
    }
    return [];
  }, [filterLevel1, categories]);

  // Lista de Subcategorias disponíveis para o Nível 3
  const availableSubcategories = useMemo(() => {
    if (!filterLevel2ParentId) return [];
    return categories.filter((c) => c.parent_id === filterLevel2ParentId);
  }, [filterLevel2ParentId, categories]);

  // Handlers para os Filtros em Cascata
  function handleSelectLevel1(level: "all" | "income" | "expense" | "transfer") {
    setFilterLevel1(level);
    setFilterLevel2ParentId(null);
    setFilterLevel3SubId(null);
  }

  function handleSelectLevel2(parentId: string) {
    if (filterLevel2ParentId === parentId) {
      setFilterLevel2ParentId(null);
      setFilterLevel3SubId(null);
    } else {
      setFilterLevel2ParentId(parentId);
      setFilterLevel3SubId(null);
    }
  }

  function handleSelectLevel3(subId: string) {
    if (filterLevel3SubId === subId) {
      setFilterLevel3SubId(null);
    } else {
      setFilterLevel3SubId(subId);
    }
  }

  // Filtragem composta
  const filteredTransactions = useMemo(() => {
    return transactions.filter((t) => {
      // 0. Filtro por recebível ou conta a pagar específica vinda de link externo
      if (filterReceivableId && t.receivable_id !== filterReceivableId) {
        return false;
      }
      if (filterPayableId && t.payable_id !== filterPayableId) {
        return false;
      }

      // 1. Filtro de Status de Conciliação
      if (filterStatus === "pending" && (t.is_reconciled || t.is_internal_transfer)) {
        return false;
      }
      if (filterStatus === "reconciled" && !t.is_reconciled && !t.is_internal_transfer) {
        return false;
      }

      // 2. Busca textual
      const matchesSearch = t.description.toLowerCase().includes(searchTerm.toLowerCase());
      if (!matchesSearch) return false;

      // 3. Filtro de Contas Bancárias
      const matchesAccount =
        selectedAccountIds.length === 0 || selectedAccountIds.includes(t.bank_account_id || "");
      if (!matchesAccount) return false;

      // 4. Nível 1: Tipo
      if (filterLevel1 === "transfer") {
        return t.is_internal_transfer;
      }
      if (t.is_internal_transfer) {
        return filterLevel1 === "all";
      }
      if (filterLevel1 === "income" && t.amount < 0) return false;
      if (filterLevel1 === "expense" && t.amount >= 0) return false;

      // 5. Nível 3: Subcategoria específica
      if (filterLevel3SubId) {
        return t.category_id === filterLevel3SubId;
      }

      // 6. Nível 2: Categoria Pai ou qualquer uma de suas subcategorias
      if (filterLevel2ParentId) {
        if (!t.category_id) return false;
        if (t.category_id === filterLevel2ParentId) return true;
        const subCatIds = categories
          .filter((c) => c.parent_id === filterLevel2ParentId)
          .map((c) => c.id);
        return subCatIds.includes(t.category_id);
      }

      return true;
    });
  }, [
    transactions,
    filterStatus,
    searchTerm,
    selectedAccountIds,
    filterLevel1,
    filterLevel2ParentId,
    filterLevel3SubId,
    categories,
  ]);

  // Saldo do período por conta marcada. Usa TODAS as transações carregadas
  // (os filtros de status/tipo/categoria só escondem linhas; o saldo é o do extrato).
  const balanceAccountIds = useMemo(
    () => (selectedAccountIds.length > 0 ? selectedAccountIds : bankAccounts.map((a) => a.id)),
    [selectedAccountIds, bankAccounts]
  );
  const periodBalances = useMemo(() => {
    if (!openings) return null;
    const selected = Object.fromEntries(
      balanceAccountIds.filter((id) => id in openings).map((id) => [id, openings[id]])
    );
    return computePeriodBalances(selected, transactions);
  }, [openings, balanceAccountIds, transactions]);
  // Linha "Saldo ao fim do dia" só faz sentido com uma conta (é como o extrato do banco)
  const dailyBalanceAccountId = balanceAccountIds.length === 1 ? balanceAccountIds[0] : null;

  const allReconciled =
    transactions.length > 0 && transactions.every((t) => t.is_reconciled || t.is_internal_transfer);

  // Bloqueio de período (a trava de verdade é no banco; aqui só a tela)
  const lockedMonths = useMemo(
    () => new Set(periodRows.filter((r) => r.locked_at).map((r) => r.month_ref)),
    [periodRows]
  );
  const isRowEditable = (trx: { month_ref: string }) => !lockedMonths.has(trx.month_ref);
  const periodState = useMemo(
    () => periodStateFromRow(isPeriodMode ? null : periodRows.find((r) => r.month_ref === selectedMonth) ?? null),
    [periodRows, isPeriodMode, selectedMonth]
  );
  const periodButtons = periodActions(periodState, { isMaster, allReconciled, isPeriodMode });

  // Confere a resposta de uma escrita. Se o banco recusou, avisa e recarrega
  // (desfaz a mudança otimista). Devolve true quando falhou.
  function writeFailed(error: { message?: string } | null | undefined): boolean {
    if (!error) return false;
    alert(isPeriodLockedError(error) ? PERIOD_LOCKED_MESSAGE : `Não foi possível salvar: ${error.message ?? "tente novamente."}`);
    fetchTransactions();
    return true;
  }

  // Ações que mexem em outra tabela antes da transação: conferir o bloqueio antes de começar
  function blockedBeforeStart(trx: { month_ref: string } | undefined): boolean {
    if (trx && !isRowEditable(trx)) {
      alert(PERIOD_LOCKED_MESSAGE);
      return true;
    }
    return false;
  }

  async function handleLockPeriod() {
    if (!selectedCompany) return;
    const { error } = await supabase.rpc("lock_period", { p_company_id: selectedCompany.id, p_month_ref: selectedMonth });
    if (error) alert(`Não foi possível bloquear: ${error.message}`);
    await fetchTransactions();
  }

  async function handleUnlockPeriod() {
    if (!selectedCompany) return;
    const { error } = await supabase.rpc("unlock_period", { p_company_id: selectedCompany.id, p_month_ref: selectedMonth });
    if (error) alert(`Não foi possível desbloquear: ${error.message}`);
    await fetchTransactions();
  }

  function getCategoriesByType(type: "income" | "expense"): Category[] {
    return categories.filter((c) => c.type === type && c.parent_id === null);
  }
  function getSubcategories(parentId: string): Category[] {
    return categories.filter((c) => c.parent_id === parentId);
  }
  function isSubcategory(categoryId: string | null): boolean {
    if (!categoryId) return false;
    const cat = categories.find((c) => c.id === categoryId);
    return !!cat?.parent_id;
  }
  function getParentCategoryId(categoryId: string | null): string | null {
    if (!categoryId) return null;
    const cat = categories.find((c) => c.id === categoryId);
    if (!cat) return null;
    return cat.parent_id ? cat.parent_id : cat.id;
  }

  // Ação: Aceitar sugestão individual
  async function handleAcceptSingleSuggestion(trxId: string) {
    const sugg = suggestionsMap.get(trxId);
    if (!sugg) return;

    // Atualização otimista
    setTransactions((prev) =>
      prev.map((t) => {
        if (t.id !== trxId) return t;
        const next = { ...t, category_id: sugg.categoryId, cost_center: sugg.costCenter || null };
        return { ...next, is_reconciled: isReconciled(next, categories) };
      })
    );

    const { error } = await supabase
      .from("transactions")
      .update({
        category_id: sugg.categoryId,
        cost_center: sugg.costCenter || null,
      })
      .eq("id", trxId);
    writeFailed(error);
  }

  // Ação: Aplicar sugestões selecionadas em lote
  async function handleApplySelectedSuggestions(idsToApply: string[]) {
    if (idsToApply.length === 0) return;
    setApplyingBulk(true);

    try {
      const updates = idsToApply
        .map((id) => {
          const sugg = suggestionsMap.get(id);
          if (!sugg) return null;
          return {
            id,
            category_id: sugg.categoryId,
            cost_center: sugg.costCenter || null,
          };
        })
        .filter(Boolean) as Array<{ id: string; category_id: string; cost_center: string | null }>;

      // Atualização otimista
      setTransactions((prev) =>
        prev.map((t) => {
          const upd = updates.find((u) => u.id === t.id);
          if (!upd) return t;
          const next = { ...t, ...upd };
          return { ...next, is_reconciled: isReconciled(next, categories) };
        })
      );

      // Persiste no Supabase
      const results = await Promise.all(
        updates.map((u) =>
          supabase
            .from("transactions")
            .update({
              category_id: u.category_id,
              cost_center: u.cost_center,
            })
            .eq("id", u.id)
        )
      );
      if (writeFailed(results.find((r) => r.error)?.error)) return;

      setShowReviewModal(false);
    } catch (err) {
      console.error("Erro ao aplicar sugestões em lote:", err);
    } finally {
      setApplyingBulk(false);
    }
  }

  async function handleCategoryChange(transactionId: string, categoryId: string | null) {
    let costCenterToSet: string | null | undefined = undefined;
    if (categoryId) {
      const selectedCat = categories.find((c) => c.id === categoryId);
      if (selectedCat?.cost_center) {
        costCenterToSet = selectedCat.cost_center;
      }
    }

    setTransactions((prev) =>
      prev.map((t) => {
        if (t.id === transactionId) {
          const next = {
            ...t,
            category_id: categoryId,
            cost_center: costCenterToSet !== undefined ? costCenterToSet : t.cost_center,
          };
          return { ...next, is_reconciled: isReconciled(next, categories) };
        }
        return t;
      })
    );

    const updatePayload: {
      category_id: string | null;
      cost_center?: string | null;
    } = {
      category_id: categoryId,
    };
    if (costCenterToSet !== undefined) {
      updatePayload.cost_center = costCenterToSet;
    }

    const { error } = await supabase.from("transactions").update(updatePayload).eq("id", transactionId);
    writeFailed(error);
  }

  async function handleCostCenterChange(transactionId: string, costCenter: string | null) {
    setTransactions((prev) =>
      prev.map((t) => (t.id === transactionId ? { ...t, cost_center: costCenter } : t))
    );
    const { error } = await supabase.from("transactions").update({ cost_center: costCenter }).eq("id", transactionId);
    writeFailed(error);
  }

  async function handleToggleTransfer(transactionId: string, isTransfer: boolean) {
    setTransferMenuId(null);
    setTransactions((prev) =>
      prev.map((t) => {
        if (t.id !== transactionId) return t;
        const next = {
          ...t,
          is_internal_transfer: isTransfer,
          category_id: isTransfer ? null : t.category_id,
          cost_center: isTransfer ? null : t.cost_center,
        };
        return { ...next, is_reconciled: isReconciled(next, categories) };
      })
    );

    const { error } = await supabase
      .from("transactions")
      .update({
        is_internal_transfer: isTransfer,
        category_id: isTransfer ? null : undefined,
        cost_center: isTransfer ? null : undefined,
      })
      .eq("id", transactionId);
    writeFailed(error);
  }

  async function handleLinkReceivable(transactionId: string, receivableId: string) {
    setLinkMenuId(null);
    const trx = transactions.find((t) => t.id === transactionId);
    const rec = allReceivables.find((r) => r.id === receivableId);
    if (!trx || !rec) return;
    if (blockedBeforeStart(trx)) return;

    const trxVal = Math.abs(Number(trx.amount));
    const isFullyPaid = trxVal >= Number(rec.amount);
    const newStatus: "received" | "partial" = isFullyPaid ? "received" : "partial";

    // 1. Atualiza o recebível com o valor real e exato da transação bancária
    const { error: recErr } = await supabase
      .from("receivables")
      .update({
        received_amount: trxVal,
        status: newStatus,
        received_at: trx.date,
        linked_transaction_id: transactionId,
      })
      .eq("id", receivableId);

    if (recErr) console.error("Erro ao atualizar recebível:", recErr);

    // 2. Atualiza a transação bancária
    const updateData: any = {
      receivable_id: receivableId,
    };
    if (rec.category_id) {
      updateData.category_id = rec.category_id;
    }

    const { error: trxErr } = await supabase
      .from("transactions")
      .update(updateData)
      .eq("id", transactionId);

    if (trxErr) console.error("Erro ao atualizar transação:", trxErr);
    if (writeFailed(trxErr)) return;

    setTransactions((prev) =>
      prev.map((t) => {
        if (t.id !== transactionId) return t;
        const next = { ...t, ...updateData };
        return { ...next, is_reconciled: isReconciled(next, categories) };
      })
    );

    setAllReceivables((prev) =>
      prev.map((r) =>
        r.id === receivableId
          ? {
              ...r,
              received_amount: trxVal,
              status: newStatus,
              received_at: trx.date,
              linked_transaction_id: transactionId,
            }
          : r
      )
    );
  }

  async function handleUnlinkReceivable(transactionId: string) {
    const trx = transactions.find((t) => t.id === transactionId);
    if (!trx || !trx.receivable_id) return;
    if (blockedBeforeStart(trx)) return;

    const rec = allReceivables.find((r) => r.id === trx.receivable_id);
    if (rec) {
      await supabase
        .from("receivables")
        .update({
          received_amount: 0,
          status: "open",
          received_at: null,
          linked_transaction_id: null,
        })
        .eq("id", rec.id);

      setAllReceivables((prev) =>
        prev.map((r) =>
          r.id === rec.id
            ? {
                ...r,
                received_amount: 0,
                status: "open",
                received_at: null,
                linked_transaction_id: null,
              }
            : r
        )
      );
    }

    const { error: trxErr } = await supabase
      .from("transactions")
      .update({ receivable_id: null })
      .eq("id", transactionId);
    if (writeFailed(trxErr)) return;

    setTransactions((prev) =>
      prev.map((t) => (t.id === transactionId ? { ...t, receivable_id: null } : t))
    );
  }

  const paymentsByPayable = useMemo(() => groupPaymentsByPayable(payablePayments), [payablePayments]);

  function getPayableBalance(p: PayableMin) {
    return computePayableBalance(Number(p.amount), Number(p.paid_amount || 0), paymentsByPayable.get(p.id));
  }

  // Passo 1: escolheu a conta → confere se o valor bate com o saldo
  function handleLinkPayable(transactionId: string, payableId: string) {
    const trx = transactions.find((t) => t.id === transactionId);
    if (!trx) return;

    const pay = allPayables.find((p) => p.id === payableId);
    if (!pay) return;

    const trxVal = Math.round(Math.abs(Number(trx.amount)) * 100) / 100;
    const bal = getPayableBalance(pay);
    // Conta quitada em espécie: a baixa manual será trocada por esta transação
    const replacesCash = pay.status === "paid" && bal.cash > 0 ? bal.cash : 0;
    const remaining = Math.round((bal.remaining + replacesCash) * 100) / 100;
    const diff = Math.round((trxVal - remaining) * 100) / 100;

    if (Math.abs(diff) < 0.01 && replacesCash === 0) {
      void confirmLinkPayable({ trx, payable: pay, trxVal, remaining, diff: 0, replacesCash: 0 }, "exact");
      return;
    }

    setPendingPayLink({ trx, payable: pay, trxVal, remaining, diff, replacesCash });
  }

  // Passo 2: grava o vínculo (+ desconto/juros quando escolhido).
  // O banco recalcula status / valor pago da conta (trigger da migration 053).
  async function confirmLinkPayable(
    link: NonNullable<typeof pendingPayLink>,
    mode: "exact" | "keep_open" | "discount" | "interest"
  ) {
    const { trx, payable: pay } = link;
    if (blockedBeforeStart(trx)) return;
    setLinkingBusy(true);
    try {
      // 1. Troca a baixa em espécie pela bancária
      if (link.replacesCash > 0) {
        const { error } = await supabase
          .from("payable_payments")
          .delete()
          .eq("payable_id", pay.id)
          .eq("kind", "cash");
        if (error) throw error;
      }

      // 2. Vincula a transação
      const updateData: any = {
        payable_id: pay.id,
      };
      if (pay.category_id) updateData.category_id = pay.category_id;
      if (pay.cost_center) updateData.cost_center = pay.cost_center;
      if (pay.is_refundable_cost) {
        updateData.is_refundable_cost = true;
        updateData.legal_case_id = pay.legal_case_id || null;
        updateData.refund_status = pay.refund_status || "pending";
      }

      const { error: trxErr } = await supabase
        .from("transactions")
        .update(updateData)
        .eq("id", trx.id);
      if (trxErr) throw trxErr;

      setTransactions((prev) =>
        prev.map((t) => {
          if (t.id !== trx.id) return t;
          const next = { ...t, ...updateData };
          return { ...next, is_reconciled: isReconciled(next, categories) };
        })
      );

      // 3. Ajuste da diferença, preso à transação (sai junto se desvincular)
      const adjust = Math.abs(link.diff);
      if ((mode === "discount" || mode === "interest") && adjust >= 0.01) {
        const { error: adjErr } = await supabase.from("payable_payments").insert({
          company_id: selectedCompany!.id,
          payable_id: pay.id,
          kind: mode,
          amount: adjust,
          paid_at: trx.date,
          transaction_id: trx.id,
          notes: mode === "discount" ? "Desconto na conciliação" : "Juros/multa na conciliação",
        });
        if (adjErr) throw adjErr;
      }

      setPendingPayLink(null);
      setLinkingPayableTrx(null);
    } catch (err: any) {
      console.error("Erro ao vincular conta a pagar:", err);
      alert(isPeriodLockedError(err) ? PERIOD_LOCKED_MESSAGE : `Erro ao vincular: ${err.message || "tente novamente."}`);
    } finally {
      setLinkingBusy(false);
      await loadPayablesData();
    }
  }

  async function handleUnlinkPayable(transactionId: string) {
    const trx = transactions.find((t) => t.id === transactionId);
    if (!trx || !trx.payable_id) return;

    // O banco remove desconto/juros desta transação e recalcula a conta
    const { error } = await supabase
      .from("transactions")
      .update({
        payable_id: null,
        is_refundable_cost: false,
        legal_case_id: null,
        refund_status: null,
      })
      .eq("id", transactionId);

    if (error) {
      alert(isPeriodLockedError(error) ? PERIOD_LOCKED_MESSAGE : `Erro ao desvincular: ${error.message}`);
      return;
    }

    setTransactions((prev) =>
      prev.map((t) =>
        t.id === transactionId
          ? {
              ...t,
              payable_id: null,
              is_refundable_cost: false,
              legal_case_id: null,
              refund_status: null,
            }
          : t
      )
    );
    await loadPayablesData();
  }

  async function handleSaveDescription(transactionId: string) {
    if (!editDescription.trim()) return;
    setTransactions((prev) =>
      prev.map((t) => (t.id === transactionId ? { ...t, description: editDescription.trim() } : t))
    );
    const { error } = await supabase
      .from("transactions")
      .update({ description: editDescription.trim() })
      .eq("id", transactionId);
    setEditingId(null);
    writeFailed(error);
  }

  async function handleDeleteTransaction(transactionId: string) {
    setDeleteConfirmId(null);
    setTransactions((prev) => prev.filter((t) => t.id !== transactionId));
    const { error } = await supabase.from("transactions").delete().eq("id", transactionId);
    writeFailed(error);
  }

  function handleExportReconciled() {
    const reconciled = transactions.filter((t) => t.is_reconciled);
    if (reconciled.length === 0) return;

    const headers = ["Data", "Descrição", "Valor", "Categoria", "Subcategoria", "Centro de Custo", "Conta"];
    const rows = reconciled.map((t) => {
      const parentId = getParentCategoryId(t.category_id);
      const parentCat = categories.find((c) => c.id === parentId);
      const subCat = isSubcategory(t.category_id) ? categories.find((c) => c.id === t.category_id) : null;
      const acc = bankAccounts.find((a) => a.id === t.bank_account_id);

      return [
        t.date,
        `"${t.description.replace(/"/g, '""')}"`,
        t.amount.toFixed(2).replace(".", ","),
        parentCat ? `"${parentCat.name}"` : "",
        subCat ? `"${subCat.name}"` : "",
        t.cost_center ? `"${t.cost_center}"` : "",
        acc ? `"${acc.name}"` : "",
      ];
    });

    const csvContent = "\uFEFF" + [headers.join(";"), ...rows.map((r) => r.join(";"))].join("\n");
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = isPeriodMode
      ? `transacoes_conciliadas_${activePeriod.from}_a_${activePeriod.to}.csv`
      : `transacoes_conciliadas_${selectedMonth}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function formatCurrency(amount: number): string {
    return new Intl.NumberFormat("pt-BR", {
      style: "currency",
      currency: "BRL",
    }).format(amount);
  }

  function formatDate(dateStr: string): string {
    const [, month, day] = dateStr.split("-");
    return `${day}/${month}`;
  }

  const openReceivables = useMemo(() => {
    return allReceivables.filter((r) => r.status !== "received" && r.status !== "paid");
  }, [allReceivables]);

  const filteredOpenReceivables = useMemo(() => {
    if (!linkingSearch.trim()) return openReceivables;
    const term = linkingSearch.toLowerCase();
    return openReceivables.filter((r) => {
      const contract = contractsList.find((c) => c.id === r.contract_id);
      const title = contract ? `${contract.client_name} ${contract.title}` : `${r.client_name} ${r.description}`;
      const nf = r.nf_number || "";
      return title.toLowerCase().includes(term) || nf.toLowerCase().includes(term);
    });
  }, [openReceivables, contractsList, linkingSearch]);

  // Em aberto/parciais + quitadas só em espécie (podem ser trocadas pelo extrato)
  const openPayables = useMemo(() => {
    return allPayables.filter((p) => {
      if (p.status === "cancelled") return false;
      if (p.status !== "paid") return true;
      const bal = getPayableBalance(p);
      return bal.cash > 0 && bal.bank === 0;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allPayables, paymentsByPayable]);

  const filteredOpenPayables = useMemo(() => {
    const term = linkingPayableSearch.trim().toLowerCase();
    const list = term
      ? openPayables.filter((p) => `${p.supplier_name} ${p.description}`.toLowerCase().includes(term))
      : openPayables;
    // Quitadas em espécie vão para o fim da lista
    return [...list].sort((a, b) => Number(a.status === "paid") - Number(b.status === "paid"));
  }, [openPayables, linkingPayableSearch]);

  function toggleAccount(accountId: string) {
    setSelectedAccountIds((prev) =>
      prev.includes(accountId) ? prev.filter((id) => id !== accountId) : [...prev, accountId]
    );
  }

  function selectAllAccounts() {
    setSelectedAccountIds(bankAccounts.map((a) => a.id));
  }

  function clearAccountFilter() {
    setSelectedAccountIds([]);
  }

  function getAccountName(accountId: string | null): string {
    if (!accountId) return "—";
    const acc = bankAccounts.find((a) => a.id === accountId);
    return acc ? acc.name : "—";
  }

  const totalSuggestionsAvailable = suggestionsMap.size;

  return (
    <Navigation>
      <div className="p-4 md:p-8 space-y-4">
        {/* Top Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-gray-800">Transações</h1>
            <p className="text-xs text-gray-500">Conciliação, classificação e auditoria financeira</p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2 flex-wrap items-center">
            {!isPeriodMode && <MonthSelector value={selectedMonth} onChange={setSelectedMonth} />}
            <PeriodPicker value={customPeriod} onChange={setCustomPeriod} defaultPeriod={activePeriod} />
            {bankAccounts.length > 1 && (
              <div className="relative">
                <button
                  onClick={() => setShowAccountFilter(!showAccountFilter)}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent whitespace-nowrap flex items-center gap-1"
                >
                  🏦 Contas
                  {selectedAccountIds.length < bankAccounts.length && (
                    <span className="text-xs text-gray-400">
                      ({selectedAccountIds.length}/{bankAccounts.length})
                    </span>
                  )}
                </button>
                {showAccountFilter && (
                  <>
                    <div className="fixed inset-0 z-10" onClick={() => setShowAccountFilter(false)} />
                    <div className="absolute right-0 top-full mt-1 z-20 bg-white border border-gray-200 rounded-lg shadow-lg py-1 min-w-[220px]">
                      {bankAccounts.map((acc) => (
                        <label
                          key={acc.id}
                          className="flex items-center gap-2 px-3 py-2 text-sm text-gray-600 hover:bg-gray-50 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={selectedAccountIds.includes(acc.id)}
                            onChange={() => toggleAccount(acc.id)}
                            className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
                          />
                          {acc.name}
                        </label>
                      ))}
                      <div className="border-t border-gray-100 mt-1 pt-1 flex gap-1 px-3 py-1">
                        <button
                          onClick={selectAllAccounts}
                          className="text-xs text-primary hover:bg-primary/10 px-2 py-1 rounded"
                        >
                          Selecionar todas
                        </button>
                        <button
                          onClick={clearAccountFilter}
                          className="text-xs text-gray-400 hover:bg-gray-100 px-2 py-1 rounded"
                        >
                          Limpar
                        </button>
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar descrição..."
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent"
            />
            <button
              onClick={handleExportReconciled}
              disabled={transactions.filter((t) => t.is_reconciled).length === 0}
              className="px-3 py-2 border border-gray-300 rounded-lg text-sm font-medium text-gray-700 bg-white hover:bg-gray-50 focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
              title="Exportar transações conciliadas"
            >
              📥 Exportar
            </button>
          </div>
        </div>

        {/* Abas: Transações / Regras */}
        <div className="flex items-center gap-2 border-b border-gray-200 pb-2">
          {([
            ["transacoes", "💳", "Transações"],
            ["regras", "⚙️", "Regras"],
          ] as const).map(([tab, icon, label]) => (
            <button
              key={tab}
              type="button"
              onClick={() => switchTab(tab)}
              className={`px-4 py-2 min-h-[44px] sm:min-h-0 rounded-xl text-xs font-bold transition-all flex items-center gap-2 ${
                activeTab === tab
                  ? "bg-primary text-white shadow-sm"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200"
              }`}
            >
              <span>{icon}</span>
              <span>{label}</span>
            </button>
          ))}
        </div>

        {activeTab === "regras" && selectedCompany ? (
          <BankRulesTab
            companyId={selectedCompany.id}
            rules={rules}
            categories={categories}
            costCenters={costCenters}
            history={historicalTransactions}
            pendingTransactions={transactions.filter((t) => !t.is_reconciled && !t.is_internal_transfer)}
            onChanged={fetchRules}
          />
        ) : (
        <>
        {/* Mês bloqueado: a faixa vai para o topo */}
        {!isPeriodMode && periodState.kind === "locked" && (
          <PeriodStatusBar
            state={periodState}
            actions={periodButtons}
            onFinalize={() => setShowFinalizeModal(true)}
            onLock={handleLockPeriod}
            onUnlock={handleUnlockPeriod}
          />
        )}

        {/* Saldo do período por conta (para conferir com o extrato) */}
        {!loading && selectedCompany && (
          <PeriodBalanceCards
            accounts={bankAccounts.filter((a) => balanceAccountIds.includes(a.id))}
            byAccount={periodBalances ? periodBalances.byAccount : null}
            total={periodBalances && balanceAccountIds.length > 1 ? periodBalances.total : null}
          />
        )}

        {/* Banner de Filtro de Recebível Vinculado (vindo de Contratos) */}
        {filterReceivableId && (
          <div className="bg-indigo-50 border border-indigo-200 rounded-xl p-3 flex items-center justify-between gap-3 text-xs text-indigo-900 font-semibold shadow-xs">
            <div className="flex items-center gap-2">
              <span>🔗</span>
              <span>Filtrando pela transação bancária vinculada ao recebível selecionado no contrato.</span>
            </div>
            <button
              type="button"
              onClick={() => setFilterReceivableId(null)}
              className="px-2.5 py-1 bg-white hover:bg-indigo-100 border border-indigo-300 rounded-lg text-indigo-800 text-xs font-bold transition-colors shadow-2xs"
            >
              Limpar Filtro ✕
            </button>
          </div>
        )}

        {/* ========================================================================= */}
        {/* BANNER INTELIGENTE DE AUTO-CATEGORIZAÇÃO                                   */}
        {/* ========================================================================= */}
        {totalSuggestionsAvailable > 0 && statusCounts.pending > 0 && (
          <div className="bg-gradient-to-r from-blue-50 via-indigo-50/70 to-blue-50/40 border border-blue-200/80 rounded-2xl p-4 flex flex-col md:flex-row items-start md:items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-primary text-white flex items-center justify-center text-lg shadow-sm flex-shrink-0">
                🪄
              </div>
              <div>
                <h3 className="font-bold text-sm text-gray-900 flex items-center gap-2">
                  <span>{totalSuggestionsAvailable} sugestões automáticas prontas</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">
                    Alta Confiança
                  </span>
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Categorias e centros de custo sugeridos pelas suas regras.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap w-full md:w-auto justify-end">
              <button
                type="button"
                onClick={() => setShowReviewModal(true)}
                className="flex-1 sm:flex-initial px-3.5 py-2 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 rounded-xl text-xs font-bold transition-all shadow-xs"
              >
                👁️ Revisar Seleção
              </button>
              <button
                type="button"
                onClick={() => handleApplySelectedSuggestions(Array.from(suggestionsMap.keys()))}
                disabled={applyingBulk}
                className="flex-1 sm:flex-initial px-4 py-2 bg-primary hover:bg-primary-dark text-white rounded-xl text-xs font-bold transition-all shadow-sm flex items-center justify-center gap-1.5 disabled:opacity-50"
              >
                <span>⚡</span>
                <span>{applyingBulk ? "Aplicando..." : `Aplicar Todas (${totalSuggestionsAvailable})`}</span>
              </button>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* FILTROS RÁPIDOS EM CASCATA & STATUS DE CONCILIAÇÃO                        */}
        {/* ========================================================================= */}
        <div className="bg-white border border-gray-200 rounded-xl p-3.5 space-y-2.5 shadow-sm">
          {/* Linha 0: Filtro de Status de Conciliação */}
          <div className="flex items-center gap-2 flex-wrap pb-2 border-b border-gray-100">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider min-w-[50px]">
              Status:
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: "all", label: "Todas", count: statusCounts.total },
                { id: "pending", label: "⏳ Pendentes", count: statusCounts.pending, color: "text-amber-700" },
                { id: "reconciled", label: "✓ Conciliadas", count: statusCounts.reconciled, color: "text-emerald-700" },
              ].map((st) => (
                <button
                  key={st.id}
                  onClick={() => setFilterStatus(st.id as any)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                    filterStatus === st.id
                      ? "bg-primary text-white shadow-sm"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`}
                >
                  <span>{st.label}</span>
                  <span
                    className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                      filterStatus === st.id ? "bg-white/20 text-white" : "bg-white text-gray-600"
                    }`}
                  >
                    {st.count}
                  </span>
                </button>
              ))}
            </div>
          </div>

          {/* Nível 1: Tipo */}
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs font-bold text-gray-500 uppercase tracking-wider min-w-[50px]">
              Tipo:
            </span>
            <div className="flex items-center gap-1.5 flex-wrap">
              {[
                { id: "all", label: "Todas" },
                { id: "income", label: "Receitas", badge: "↑" },
                { id: "expense", label: "Despesas", badge: "↓" },
                { id: "transfer", label: "Entre Contas", badge: "⇄" },
              ].map((item) => (
                <button
                  key={item.id}
                  onClick={() => handleSelectLevel1(item.id as any)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold transition-colors flex items-center gap-1.5 ${
                    filterLevel1 === item.id
                      ? "bg-primary text-white shadow-sm"
                      : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                  }`}
                >
                  {item.badge && <span className="opacity-80">{item.badge}</span>}
                  <span>{item.label}</span>
                </button>
              ))}
            </div>
          </div>

          {/* Nível 2 (Dinâmico): Categorias Pai */}
          {filterLevel1 !== "transfer" && availableParentCategories.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-gray-100">
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider min-w-[50px]">
                Categoria:
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {availableParentCategories.map((parent) => (
                  <button
                    key={parent.id}
                    onClick={() => handleSelectLevel2(parent.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      filterLevel2ParentId === parent.id
                        ? "bg-primary text-white shadow-sm"
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    {parent.name}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Nível 3 (Dinâmico): Subcategorias */}
          {filterLevel1 !== "transfer" && availableSubcategories.length > 0 && (
            <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-gray-100">
              <span className="text-xs font-bold text-gray-500 uppercase tracking-wider min-w-[50px]">
                Subcat:
              </span>
              <div className="flex items-center gap-1.5 flex-wrap">
                {availableSubcategories.map((sub) => (
                  <button
                    key={sub.id}
                    onClick={() => handleSelectLevel3(sub.id)}
                    className={`px-3 py-1 rounded-lg text-xs font-semibold transition-colors ${
                      filterLevel3SubId === sub.id
                        ? "bg-primary text-white shadow-sm"
                        : "bg-gray-100 text-gray-700 hover:bg-gray-200"
                    }`}
                  >
                    {sub.name}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        {!isPeriodMode && periodState.kind !== "locked" && (
          <PeriodStatusBar
            state={periodState}
            actions={periodButtons}
            onFinalize={() => setShowFinalizeModal(true)}
            onLock={handleLockPeriod}
            onUnlock={handleUnlockPeriod}
          />
        )}

        {loading && (
          <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
            <p className="text-gray-400">Carregando transações...</p>
          </div>
        )}

        {!loading && filteredTransactions.length === 0 && (
          <div className="bg-white rounded-xl border border-gray-200 p-8 text-center">
            <p className="text-gray-400 mb-2">Nenhuma transação encontrada com os filtros selecionados.</p>
            {filterStatus !== "all" && (
              <button
                type="button"
                onClick={() => setFilterStatus("all")}
                className="text-xs text-primary font-bold hover:underline"
              >
                Limpar filtro de status
              </button>
            )}
          </div>
        )}

        {!loading && filteredTransactions.length > 0 && (
          <div className="bg-white rounded-xl border border-gray-200 overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-200 text-left text-gray-500">
                    <th className="py-3 px-2 md:px-3 font-medium whitespace-nowrap text-center w-10">Tipo</th>
                    <th className="py-3 px-2 md:px-3 font-medium whitespace-nowrap">Data</th>
                    <th className="py-3 px-2 md:px-3 font-medium">Descrição</th>
                    <th className="py-3 px-2 md:px-3 font-medium text-right whitespace-nowrap">Valor</th>
                    <th className="py-3 px-2 md:px-3 font-medium whitespace-nowrap">Categoria</th>
                    <th className="py-3 px-2 md:px-3 font-medium whitespace-nowrap">Subcategoria</th>
                    <th className="py-3 px-2 md:px-3 font-medium whitespace-nowrap">C. Custo</th>
                    <th className="py-3 px-2 md:px-3 font-medium whitespace-nowrap">Status</th>
                    <th className="py-3 px-2 md:px-3 font-medium whitespace-nowrap">Conta</th>
                    <th className="py-3 px-2 md:px-3 font-medium whitespace-nowrap">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredTransactions.map((trx, index) => {
                    const isNearBottom = index >= filteredTransactions.length - 3;
                    const dropdownPos = isNearBottom ? "bottom-full mb-1" : "top-full mt-1";
                    const type = trx.amount >= 0 ? "income" : "expense";
                    const cats = getCategoriesByType(type);
                    const parentId = getParentCategoryId(trx.category_id);
                    const subIsSelected = isSubcategory(trx.category_id);
                    const subs = parentId ? getSubcategories(parentId) : [];
                    const suggestion = suggestionsMap.get(trx.id);
                    const locked = !isRowEditable(trx);
                    // Lista do mais novo para o mais antigo: o saldo do fim do dia vai no topo do grupo do dia
                    const dayEndBalance =
                      dailyBalanceAccountId &&
                      periodBalances &&
                      (index === 0 || filteredTransactions[index - 1].date !== trx.date)
                        ? periodBalances.endOfDay[dailyBalanceAccountId]?.[trx.date]
                        : undefined;

                    return (
                      <Fragment key={trx.id}>
                      {dayEndBalance !== undefined && (
                        <tr className="bg-slate-50 border-b border-slate-200">
                          <td colSpan={11} className="py-2 px-2 md:px-3">
                            <div className="sticky left-0 flex items-center justify-between gap-3 w-[calc(100vw-3rem)] md:w-auto text-xs">
                              <span className="font-semibold text-slate-600">
                                Saldo ao fim de {trx.date.split("-").reverse().slice(0, 2).join("/")}
                              </span>
                              <span className={`font-extrabold ${dayEndBalance < 0 ? "text-red-600" : "text-slate-900"}`}>
                                {formatCurrency(dayEndBalance)}
                              </span>
                            </div>
                          </td>
                        </tr>
                      )}
                      <tr className="border-b border-gray-50 hover:bg-gray-50/50">
                        <td className="py-2 px-2 md:px-3 text-center whitespace-nowrap relative">
                          <button
                            onClick={() => setTransferMenuId(transferMenuId === trx.id ? null : trx.id)}
                            disabled={locked}
                            className="inline-flex items-center justify-center w-6 h-6 rounded-full hover:opacity-80 disabled:cursor-not-allowed"
                            style={{
                              backgroundColor: trx.is_internal_transfer ? "#9ca3af" : trx.amount >= 0 ? "#22c55e" : "#ef4444",
                            }}
                            title={
                              trx.is_internal_transfer
                                ? "Transferência entre contas"
                                : trx.amount >= 0
                                ? "Recebimento"
                                : "Pagamento"
                            }
                          >
                            {trx.is_internal_transfer ? (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M7 7h10M7 17h10M7 7l-3 3M7 7l3 3M17 17l3-3M17 17l-3-3" />
                              </svg>
                            ) : trx.amount >= 0 ? (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 19V5M5 12l7-7 7 7" />
                              </svg>
                            ) : (
                              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M12 5v14M19 12l-7 7-7-7" />
                              </svg>
                            )}
                          </button>
                          {transferMenuId === trx.id && (
                            <>
                              <div className="fixed inset-0 z-10" onClick={() => setTransferMenuId(null)} />
                              <div className={`absolute left-0 ${dropdownPos} z-20 bg-white border border-gray-200 rounded-lg shadow-lg py-1 min-w-[190px]`}>
                                {!trx.is_internal_transfer && (
                                  <button
                                    onClick={() => handleToggleTransfer(trx.id, true)}
                                    className="w-full text-left px-3 py-2 text-sm text-gray-600 hover:bg-gray-50 flex items-center gap-2"
                                  >
                                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full" style={{ backgroundColor: "#9ca3af" }}>
                                      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                        <path d="M7 7h10M7 17h10M7 7l-3 3M7 7l3 3M17 17l3-3M17 17l-3-3" />
                                      </svg>
                                    </span>
                                    Transferência entre contas
                                  </button>
                                )}
                                {trx.is_internal_transfer && (
                                  <button
                                    onClick={() => handleToggleTransfer(trx.id, false)}
                                    className="w-full text-left px-3 py-2 text-sm text-gray-600 hover:bg-gray-50 flex items-center gap-2"
                                  >
                                    <span className="inline-flex items-center justify-center w-5 h-5 rounded-full" style={{ backgroundColor: trx.amount >= 0 ? "#22c55e" : "#ef4444" }}>
                                      {trx.amount >= 0 ? (
                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                          <path d="M12 19V5M5 12l7-7 7 7" />
                                        </svg>
                                      ) : (
                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                          <path d="M12 5v14M19 12l-7 7-7-7" />
                                        </svg>
                                      )}
                                    </span>
                                    {trx.amount >= 0 ? "Recebimento" : "Pagamento"}
                                  </button>
                                )}
                              </div>
                            </>
                          )}
                        </td>
                        <td className="py-2 px-2 md:px-3 text-gray-600 whitespace-nowrap">{formatDate(trx.date)}</td>
                        <td className="py-2 px-2 md:px-3 text-gray-700 relative">
                          {editingId === trx.id ? (
                            <div className="flex gap-1">
                              <input
                                type="text"
                                value={editDescription}
                                onChange={(e) => setEditDescription(e.target.value)}
                                className="w-full px-2 py-1 border border-gray-300 rounded text-sm focus:outline-none focus:ring-1 focus:ring-primary"
                                autoFocus
                                onKeyDown={(e) => {
                                  if (e.key === "Enter") handleSaveDescription(trx.id);
                                  if (e.key === "Escape") setEditingId(null);
                                }}
                              />
                              <button onClick={() => handleSaveDescription(trx.id)} className="text-xs text-primary hover:bg-primary/10 px-1.5 py-0.5 rounded">
                                ✓
                              </button>
                            </div>
                          ) : (
                            <div className="flex items-center gap-1">
                              <span
                                className="cursor-text hover:bg-gray-100 px-1 py-0.5 rounded"
                                onClick={() => {
                                  if (locked) return;
                                  setEditingId(trx.id);
                                  setEditDescription(trx.description);
                                }}
                              >
                                {trx.description}
                              </span>
                              {(() => {
                                const linkedRec = trx.receivable_id
                                  ? allReceivables.find((r) => r.id === trx.receivable_id)
                                  : null;

                                if (trx.receivable_id && linkedRec) {
                                  const contract = contractsList.find((c) => c.id === linkedRec.contract_id);
                                  const badgeLabel = contract
                                    ? `${contract.client_name} (${linkedRec.installment_number === 0 ? "Entrada" : `Parc. ${linkedRec.installment_number}`})`
                                    : linkedRec.nf_number
                                    ? `NF ${linkedRec.nf_number}`
                                    : linkedRec.client_name;

                                  return (
                                    <button
                                      onClick={() => handleUnlinkReceivable(trx.id)}
                                      disabled={locked}
                                      className="text-xs px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 hover:bg-indigo-200 flex items-center gap-1 whitespace-nowrap font-bold shadow-2xs"
                                      title="Clique para desvincular deste recebível"
                                    >
                                      <span>🔗 {badgeLabel}</span>
                                      <span className="text-red-500 font-bold ml-0.5">✕</span>
                                    </button>
                                  );
                                }

                                if (trx.amount > 0 && !trx.is_internal_transfer && !locked) {
                                  return (
                                    <div className="flex items-center gap-1">
                                      {trx.receivable_id && !linkedRec && (
                                        <button
                                          onClick={() => handleUnlinkReceivable(trx.id)}
                                          className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 hover:bg-amber-200 flex items-center gap-1 font-semibold"
                                          title="Limpar vínculo antigo inexistente"
                                        >
                                          ⚠️ Limpar Vínculo ✕
                                        </button>
                                      )}
                                      <button
                                        onClick={() => {
                                          setLinkingModalTrx(trx);
                                          setLinkingSearch("");
                                        }}
                                        className="text-xs text-indigo-600 hover:text-indigo-800 hover:bg-indigo-50 px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-colors border border-indigo-200 shadow-2xs"
                                        title="Vincular a um contrato ou recebível"
                                      >
                                        <span>🔗</span>
                                        <span className="text-[11px]">Vincular</span>
                                      </button>
                                    </div>
                                  );
                                }

                                return null;
                              })()}

                              {/* Vínculo com Contas a Pagar (Saídas / Despesas) */}
                              {(() => {
                                const linkedPay = trx.payable_id
                                  ? allPayables.find((p) => p.id === trx.payable_id)
                                  : null;

                                if (trx.payable_id && linkedPay) {
                                  const installmentLabel =
                                    linkedPay.installment_number && linkedPay.total_installments
                                      ? ` (${linkedPay.installment_number}/${linkedPay.total_installments})`
                                      : "";
                                  return (
                                    <div className="inline-flex items-center gap-1 flex-wrap">
                                      <button
                                        onClick={() => handleUnlinkPayable(trx.id)}
                                        disabled={locked}
                                        className="text-xs px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 hover:bg-rose-200 flex items-center gap-1 whitespace-nowrap font-bold shadow-2xs"
                                        title="Clique para desvincular desta conta a pagar"
                                      >
                                        <span>🔗 {linkedPay.supplier_name}{installmentLabel}</span>
                                        <span className="text-red-500 font-bold ml-0.5">✕</span>
                                      </button>
                                      {linkedPay.is_refundable_cost && (
                                        <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold whitespace-nowrap border border-amber-200/80" title="Custa Processual Reembolsável">
                                          ⚖️ Custa Judicial
                                        </span>
                                      )}
                                    </div>
                                  );
                                }

                                if (trx.amount < 0 && !trx.is_internal_transfer && !locked) {
                                  return (
                                    <div className="flex items-center gap-1">
                                      {trx.payable_id && !linkedPay && (
                                        <button
                                          onClick={() => handleUnlinkPayable(trx.id)}
                                          className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 hover:bg-amber-200 flex items-center gap-1 font-semibold"
                                          title="Limpar vínculo antigo inexistente"
                                        >
                                          ⚠️ Limpar Vínculo ✕
                                        </button>
                                      )}
                                      <button
                                        onClick={() => {
                                          setLinkingPayableTrx(trx);
                                          setLinkingPayableSearch("");
                                        }}
                                        className="text-xs text-rose-600 hover:text-rose-800 hover:bg-rose-50 px-2 py-1 rounded-lg font-bold flex items-center gap-1 transition-colors border border-rose-200 shadow-2xs"
                                        title="Vincular a uma Conta a Pagar"
                                      >
                                        <span>🔗</span>
                                        <span className="text-[11px]">Vincular a Pagar</span>
                                      </button>
                                    </div>
                                  );
                                }

                                return null;
                              })()}
                            </div>
                          )}
                        </td>
                        <td className={`py-2 px-2 md:px-3 text-right font-medium whitespace-nowrap ${trx.amount >= 0 ? "text-green-600" : "text-red-600"}`}>
                          {formatCurrency(trx.amount)}
                        </td>
                        <td className="py-2 px-2 md:px-3">
                          <select
                            value={parentId || ""}
                            onChange={(e) => handleCategoryChange(trx.id, e.target.value || null)}
                            disabled={trx.is_internal_transfer || locked}
                            className={`text-xs px-2 py-1 border rounded focus:outline-none focus:ring-1 focus:ring-primary bg-white max-w-[140px] ${
                              suggestion && !trx.category_id && !trx.is_internal_transfer
                                ? "border-blue-300 bg-blue-50/30"
                                : "border-gray-300"
                            } ${trx.is_internal_transfer ? "opacity-30 cursor-not-allowed" : ""}`}
                          >
                            <option value="">—</option>
                            {cats.map((cat) => (
                              <option key={cat.id} value={cat.id}>
                                {cat.name}
                              </option>
                            ))}
                          </select>

                          {/* Sugestão de Categoria */}
                          {suggestion && !trx.category_id && !trx.is_internal_transfer && !locked && (
                            <span
                              className="text-[10px] text-blue-700 font-semibold block truncate mt-0.5 cursor-pointer hover:underline"
                              title={`Sugerido: ${suggestion.categoryName} (${suggestion.reason})`}
                              onClick={() => handleCategoryChange(trx.id, suggestion.categoryId)}
                            >
                              💡 {suggestion.categoryName}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 md:px-3">
                          {subs.length > 0 ? (
                            <select
                              value={subIsSelected ? trx.category_id ?? "" : ""}
                              onChange={(e) => handleCategoryChange(trx.id, e.target.value || null)}
                              disabled={trx.is_internal_transfer || locked}
                              className={`text-xs px-2 py-1 border rounded focus:outline-none focus:ring-1 focus:ring-primary bg-white max-w-[120px] ${
                                suggestion && !trx.category_id && !trx.is_internal_transfer && suggestion.subcategoryName
                                  ? "border-blue-300 bg-blue-50/30"
                                  : "border-gray-300"
                              } ${trx.is_internal_transfer ? "opacity-30 cursor-not-allowed" : ""}`}
                            >
                              <option value="">—</option>
                              {subs.map((sub) => (
                                <option key={sub.id} value={sub.id}>
                                  {sub.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="text-gray-300 text-xs">—</span>
                          )}

                          {/* Sugestão de Subcategoria */}
                          {suggestion && !trx.category_id && !trx.is_internal_transfer && suggestion.subcategoryName && (
                            <span
                              className="text-[10px] text-blue-700 font-semibold block truncate mt-0.5"
                              title={`Subcategoria sugerida: ${suggestion.subcategoryName}`}
                            >
                              💡 {suggestion.subcategoryName}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 md:px-3">
                          <select
                            value={trx.cost_center || ""}
                            onChange={(e) => handleCostCenterChange(trx.id, e.target.value || null)}
                            disabled={trx.is_internal_transfer || locked}
                            className={`text-xs px-2 py-1 border rounded focus:outline-none focus:ring-1 focus:ring-primary bg-white max-w-[110px] ${
                              suggestion && !trx.cost_center && suggestion.costCenter && !trx.is_internal_transfer
                                ? "border-blue-300 bg-blue-50/30"
                                : "border-gray-300"
                            } ${trx.is_internal_transfer ? "opacity-30 cursor-not-allowed" : ""}`}
                          >
                            <option value="">—</option>
                            {costCenters.map((cc) => (
                              <option key={cc.id} value={cc.name}>
                                {cc.name}
                              </option>
                            ))}
                          </select>

                          {/* Sugestão de Centro de Custo */}
                          {suggestion && !trx.cost_center && suggestion.costCenter && !trx.is_internal_transfer && (
                            <span
                              className="text-[10px] text-blue-700 font-semibold block truncate mt-0.5"
                              title={`Centro de custo sugerido: ${suggestion.costCenter}`}
                            >
                              💡 {suggestion.costCenter}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-2 md:px-3">
                          <div>
                            <span
                              className={`text-xs px-2 py-0.5 rounded-full whitespace-nowrap inline-block ${
                                trx.is_reconciled ? "bg-green-100 text-green-700 font-semibold" : "bg-yellow-100 text-yellow-700"
                              }`}
                            >
                              {trx.is_reconciled ? "Conciliada" : "Pendente"}
                            </span>

                            {/* Botão para Aprovar Tudo de uma vez nesta linha */}
                            {suggestion && !trx.is_reconciled && !trx.is_internal_transfer && !locked && (
                              <button
                                type="button"
                                onClick={() => handleAcceptSingleSuggestion(trx.id)}
                                className="mt-1 w-full bg-blue-600 hover:bg-blue-700 text-white text-[10px] font-bold py-1 px-2 rounded-lg flex items-center justify-center gap-1 shadow-xs transition-all whitespace-nowrap"
                                title={`Aprovar: ${suggestion.categoryName} › ${suggestion.subcategoryName || ""} (${suggestion.costCenter || ""})`}
                              >
                                <span>✓ Aprovar Tudo</span>
                                <span className="text-[9px] opacity-85">({suggestion.confidence}%)</span>
                              </button>
                            )}
                          </div>
                        </td>
                        <td className="py-2 px-2 md:px-3 text-xs text-gray-500 whitespace-nowrap">
                          {getAccountName(trx.bank_account_id)}
                        </td>
                        <td className="py-2 px-2 md:px-3 relative">
                          {locked ? (
                            <span className="text-sm p-1" title="Mês bloqueado pela Oeco">🔒</span>
                          ) : (
                          <button
                            onClick={() => setOpenMenuId(openMenuId === trx.id ? null : trx.id)}
                            className="text-gray-400 hover:text-gray-600 p-1 rounded hover:bg-gray-100"
                            title="Mais opções"
                          >
                            ⋮
                          </button>
                          )}
                          {openMenuId === trx.id && !locked && (
                            <>
                              <div className="fixed inset-0 z-10" onClick={() => setOpenMenuId(null)} />
                              <div className={`absolute right-0 ${dropdownPos} z-20 bg-white border border-gray-200 rounded-lg shadow-lg py-1 min-w-[160px]`}>
                                <button
                                  onClick={() => {
                                    setDeleteConfirmId(trx.id);
                                    setOpenMenuId(null);
                                  }}
                                  className="w-full text-left px-3 py-2 text-sm text-red-600 hover:bg-red-50"
                                >
                                  🗑 Deletar transação
                                </button>
                              </div>
                            </>
                          )}
                        </td>
                      </tr>
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}
        </>
        )}

        {/* ========================================================================= */}
        {/* MODAL DE REVISÃO E SELEÇÃO EM LOTE DAS SUGESTÕES                          */}
        {/* ========================================================================= */}
        {showReviewModal && (
          <div 
            onClick={(e) => { if (e.target === e.currentTarget) setShowReviewModal(false); }}
            className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden backdrop-blur-xs animate-in fade-in duration-150"
          >
            <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-2xl w-full max-h-[92dvh] sm:max-h-[85vh] flex flex-col shadow-2xl overflow-hidden border border-gray-150 animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-0 duration-200">
              {/* Topo do Modal */}
              <div className="px-5 py-4 border-b border-gray-100 bg-white shrink-0 flex items-center justify-between">
                <div>
                  <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                    <span>🪄 Revisar Sugestões Inteligentes</span>
                    <span className="text-xs px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-semibold">
                      {suggestionsMap.size} identificadas
                    </span>
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    Selecione quais sugestões deseja aprovar para aplicar em lote instantaneamente.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowReviewModal(false)}
                  className="text-gray-400 hover:text-gray-600 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-gray-100 transition-colors text-lg font-bold"
                >
                  ✕
                </button>
              </div>

              {/* Ações Rápidas de Seleção */}
              <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center justify-between text-xs shrink-0">
                <label className="flex items-center gap-2 cursor-pointer font-semibold text-slate-700">
                  <input
                    type="checkbox"
                    checked={selectedSuggestionIds.length === suggestionsMap.size && suggestionsMap.size > 0}
                    onChange={(e) => {
                      if (e.target.checked) {
                        setSelectedSuggestionIds(Array.from(suggestionsMap.keys()));
                      } else {
                        setSelectedSuggestionIds([]);
                      }
                    }}
                    className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary"
                  />
                  <span>Selecionar Todas ({suggestionsMap.size})</span>
                </label>

                <span className="text-slate-500 font-medium">
                  {selectedSuggestionIds.length} selecionada(s)
                </span>
              </div>

              {/* Lista de Transações com Sugestão */}
              <div className="p-4 overflow-y-auto overscroll-contain flex-1 space-y-2">
                {Array.from(suggestionsMap.entries()).map(([trxId, sugg]) => {
                  const trx = transactions.find((t) => t.id === trxId);
                  if (!trx) return null;
                  const isChecked = selectedSuggestionIds.includes(trxId);

                  return (
                    <div
                      key={trxId}
                      onClick={() => {
                        setSelectedSuggestionIds((prev) =>
                          prev.includes(trxId) ? prev.filter((id) => id !== trxId) : [...prev, trxId]
                        );
                      }}
                      className={`p-3 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                        isChecked
                          ? "bg-blue-50/60 border-blue-300 shadow-xs"
                          : "bg-white border-gray-200 hover:border-gray-300 opacity-60"
                      }`}
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <input
                          type="checkbox"
                          checked={isChecked}
                          onChange={() => {}} // tratado no onClick do container
                          className="w-4 h-4 rounded border-gray-300 text-primary focus:ring-primary flex-shrink-0"
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-gray-900 truncate">
                              {trx.description}
                            </span>
                            <span
                              className={`text-xs font-bold whitespace-nowrap ${
                                trx.amount >= 0 ? "text-green-600" : "text-red-600"
                              }`}
                            >
                              {formatCurrency(trx.amount)}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 mt-1 text-xs flex-wrap">
                            <span className="font-semibold text-blue-900">
                              💡 {sugg.categoryName}
                              {sugg.subcategoryName ? ` › ${sugg.subcategoryName}` : ""}
                            </span>
                            {sugg.costCenter && (
                              <span className="text-[10px] bg-white px-1.5 py-0.2 rounded border border-blue-200 text-blue-700">
                                🏷️ {sugg.costCenter}
                              </span>
                            )}
                            <span className="text-[10px] text-gray-400">{sugg.reason}</span>
                          </div>
                        </div>
                      </div>

                      <div className="text-right flex-shrink-0">
                        <span className="text-xs font-extrabold px-2 py-0.5 rounded-full bg-blue-100 text-blue-800">
                          {sugg.confidence}%
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Rodapé do Modal */}
              <div className="p-3.5 sm:p-4 border-t border-gray-100 bg-slate-50 shrink-0 flex flex-col-reverse sm:flex-row items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowReviewModal(false)}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-xs font-bold text-gray-600 hover:text-gray-900 transition-colors min-h-[44px] flex items-center justify-center rounded-xl hover:bg-gray-100"
                >
                  Cancelar
                </button>

                <button
                  type="button"
                  onClick={() => handleApplySelectedSuggestions(selectedSuggestionIds)}
                  disabled={selectedSuggestionIds.length === 0 || applyingBulk}
                  className="w-full sm:w-auto px-5 py-2.5 sm:py-2 bg-primary hover:bg-primary-dark text-white text-xs font-bold rounded-xl transition-all shadow-sm disabled:opacity-50 min-h-[44px] flex items-center justify-center gap-1.5"
                >
                  <span>⚡</span>
                  <span>
                    {applyingBulk
                      ? "Aplicando..."
                      : `Aplicar ${selectedSuggestionIds.length} Sugestão(ões)`}
                  </span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal de confirmação de exclusão */}
        {deleteConfirmId && (
          <div 
            onClick={(e) => { if (e.target === e.currentTarget) setDeleteConfirmId(null); }}
            className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden backdrop-blur-xs animate-in fade-in duration-150"
          >
            <div className="bg-white rounded-t-2xl sm:rounded-xl max-w-md w-full p-5 sm:p-6 space-y-4 shadow-2xl border border-gray-150 animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-0 duration-200">
              <h3 className="text-lg font-bold text-gray-900">Deletar Transação</h3>
              <p className="text-sm text-gray-600">
                Tem certeza que deseja deletar esta transação? Esta ação não pode ser desfeita.
              </p>
              <div className="flex flex-col-reverse sm:flex-row justify-end gap-2 pt-2">
                <button
                  onClick={() => setDeleteConfirmId(null)}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-sm font-medium text-gray-700 bg-gray-100 rounded-xl hover:bg-gray-200 min-h-[44px] flex items-center justify-center transition-colors"
                >
                  Cancelar
                </button>
                <button
                  onClick={() => handleDeleteTransaction(deleteConfirmId)}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 text-sm font-medium text-white bg-red-600 rounded-xl hover:bg-red-700 min-h-[44px] flex items-center justify-center transition-colors"
                >
                  Deletar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Modal de finalização */}
        {showFinalizeModal && (
          <FinalizeReconciliationModal
            open={showFinalizeModal}
            onClose={() => {
              setShowFinalizeModal(false);
              fetchTransactions();
            }}
            monthRef={selectedMonth}
            transactions={transactions}
            categories={categories}
            receivables={receivables}
            bankAccounts={bankAccounts}
          />
        )}

        {/* ========================================================================= */}
        {/* MODAL DE VINCULAÇÃO DE RECEBIMENTO AO CONTRATO OU TÍTULO                  */}
        {/* ========================================================================= */}
        {linkingModalTrx && (
          <div 
            onClick={(e) => { if (e.target === e.currentTarget) setLinkingModalTrx(null); }}
            className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden backdrop-blur-xs animate-in fade-in duration-150"
          >
            <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-xl w-full max-h-[92dvh] sm:max-h-[85vh] flex flex-col shadow-2xl overflow-hidden border border-gray-150 animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-0 duration-200">
              {/* Header do Modal */}
              <div className="p-4 sm:p-5 border-b border-gray-100 bg-slate-50 shrink-0 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-extrabold text-gray-900 flex items-center gap-2">
                    <span>🔗 Vincular Recebimento</span>
                  </h3>
                  <div className="mt-2 bg-white border border-gray-200 rounded-xl p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-gray-500 font-medium">Transação Bancária:</span>
                      <span className="font-extrabold text-emerald-700 text-sm">
                        {formatCurrency(Math.abs(linkingModalTrx.amount))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-gray-600">
                      <span className="truncate max-w-[280px] font-semibold">{linkingModalTrx.description}</span>
                      <span>{formatDate(linkingModalTrx.date)}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setLinkingModalTrx(null)}
                  className="text-gray-400 hover:text-gray-600 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-gray-100 transition-colors text-lg font-bold"
                >
                  ✕
                </button>
              </div>

              {/* Busca e Lista */}
              <div className="p-4 space-y-3 flex-1 overflow-hidden flex flex-col min-h-0">
                <input
                  type="text"
                  value={linkingSearch}
                  onChange={(e) => setLinkingSearch(e.target.value)}
                  placeholder="🔍 Buscar por cliente, contrato ou NF..."
                  className="w-full px-3 py-2.5 sm:py-2 border border-gray-300 rounded-xl text-sm sm:text-xs focus:ring-2 focus:ring-primary focus:outline-none"
                  autoFocus
                />

                <div className="flex-1 overflow-y-auto overscroll-contain space-y-2 pr-1">
                  {filteredOpenReceivables.length === 0 ? (
                    <div className="p-8 text-center text-gray-400 text-xs">
                      {openReceivables.length === 0
                        ? "Nenhum recebível em aberto disponível no momento."
                        : "Nenhum resultado encontrado para a busca."}
                    </div>
                  ) : (
                    filteredOpenReceivables.map((r) => {
                      const contract = contractsList.find((c) => c.id === r.contract_id);
                      const titleHeader = contract
                        ? `${contract.client_name} — ${contract.title}`
                        : `${r.client_name} — ${r.description}`;

                      const installmentBadge =
                        r.installment_number !== null && r.total_installments
                          ? r.installment_number === 0
                            ? "Entrada"
                            : `Parcela ${r.installment_number}/${r.total_installments}`
                          : null;

                      const remaining = Math.max(0, Number(r.amount) - Number(r.received_amount || 0));

                      return (
                        <div
                          key={r.id}
                          onClick={() => {
                            handleLinkReceivable(linkingModalTrx.id, r.id);
                            setLinkingModalTrx(null);
                          }}
                          className="p-3 rounded-xl border border-gray-200 hover:border-primary/60 hover:bg-indigo-50/40 cursor-pointer transition-all flex items-center justify-between gap-3 group"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-xs text-gray-900 group-hover:text-primary transition-colors truncate">
                                {titleHeader}
                              </span>
                            </div>

                            <div className="flex items-center gap-1.5 text-[11px] text-gray-500 flex-wrap">
                              {installmentBadge ? (
                                <span className="px-1.5 py-0.5 bg-indigo-100 text-indigo-800 rounded font-bold text-[10px]">
                                  📁 {installmentBadge}
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 bg-slate-100 text-slate-700 rounded font-bold text-[10px]">
                                  📋 Título Avulso
                                </span>
                              )}
                              {r.nf_number && (
                                <span className="px-1.5 py-0.5 bg-gray-100 text-gray-700 rounded font-semibold text-[10px]">
                                  NF {r.nf_number}
                                </span>
                              )}
                              <span>• Vencimento: {formatDate(r.due_date)}</span>
                            </div>
                          </div>

                          <div className="text-right flex-shrink-0">
                            <span className="text-xs font-extrabold text-gray-900 block">
                              {formatCurrency(Number(r.amount))}
                            </span>
                            {r.status === "partial" && (
                              <span className="text-[10px] text-amber-600 font-bold block">
                                Restam: {formatCurrency(remaining)}
                              </span>
                            )}
                            <span className="text-[10px] text-primary font-bold group-hover:underline block mt-0.5">
                              Vincular →
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Rodapé */}
              <div className="p-3.5 bg-slate-50 border-t border-gray-100 shrink-0 flex justify-end">
                <button
                  type="button"
                  onClick={() => setLinkingModalTrx(null)}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl transition-colors min-h-[44px] flex items-center justify-center"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* MODAL DE VINCULAÇÃO DE PAGAMENTO À CONTA A PAGAR                          */}
        {/* ========================================================================= */}
        {linkingPayableTrx && (
          <div 
            onClick={(e) => { if (e.target === e.currentTarget) setLinkingPayableTrx(null); }}
            className="fixed inset-0 bg-black/50 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 overflow-hidden backdrop-blur-xs animate-in fade-in duration-150"
          >
            <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-xl w-full max-h-[92dvh] sm:max-h-[85vh] flex flex-col shadow-2xl border border-gray-150 overflow-hidden animate-in slide-in-from-bottom-6 sm:slide-in-from-bottom-0 duration-200">
              {/* Header do Modal */}
              <div className="p-4 sm:p-5 border-b border-gray-100 bg-slate-50 shrink-0 flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <h3 className="text-base font-extrabold text-gray-900 flex items-center gap-2">
                    <span>💳 Vincular à Conta a Pagar</span>
                  </h3>
                  <div className="mt-2 bg-white border border-gray-200 rounded-xl p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-gray-500 font-medium">Saída do Extrato:</span>
                      <span className="font-extrabold text-rose-600 text-sm">
                        {formatCurrency(Math.abs(linkingPayableTrx.amount))}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-gray-600">
                      <span className="truncate max-w-[280px] font-semibold">{linkingPayableTrx.description}</span>
                      <span>{formatDate(linkingPayableTrx.date)}</span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setLinkingPayableTrx(null)}
                  className="text-gray-400 hover:text-gray-600 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-gray-100 transition-colors text-lg font-bold"
                >
                  ✕
                </button>
              </div>

              {/* Busca e Lista de Contas a Pagar em Aberto */}
              <div className="p-4 space-y-3 flex-1 overflow-hidden flex flex-col min-h-0">
                <input
                  type="text"
                  value={linkingPayableSearch}
                  onChange={(e) => setLinkingPayableSearch(e.target.value)}
                  placeholder="🔍 Buscar por fornecedor ou descrição da conta..."
                  className="w-full px-3 py-2.5 sm:py-2 border border-gray-300 rounded-xl text-sm sm:text-xs focus:ring-2 focus:ring-primary focus:outline-none"
                  autoFocus
                />

                <div className="flex-1 overflow-y-auto overscroll-contain space-y-2 pr-1">
                  {filteredOpenPayables.length === 0 ? (
                    <div className="p-8 text-center text-gray-400 text-xs">
                      {openPayables.length === 0
                        ? "Nenhuma conta a pagar em aberto cadastrada."
                        : "Nenhum resultado encontrado para a busca."}
                    </div>
                  ) : (
                    filteredOpenPayables.map((p) => {
                      const installmentBadge =
                        p.installment_number && p.total_installments
                          ? `Parc. ${p.installment_number}/${p.total_installments}`
                          : null;
                      const bal = getPayableBalance(p);
                      const isCashPaid = p.status === "paid";
                      const hasPartial = !isCashPaid && bal.paid + bal.discount > 0;

                      return (
                        <div
                          key={p.id}
                          onClick={() => {
                            if (linkingBusy) return;
                            handleLinkPayable(linkingPayableTrx.id, p.id);
                          }}
                          className="p-3 rounded-xl border border-gray-200 hover:border-rose-300 hover:bg-rose-50/40 cursor-pointer transition-all flex items-center justify-between gap-3 group"
                        >
                          <div className="min-w-0 space-y-1">
                            <div className="flex items-center gap-2">
                              <span className="font-bold text-xs text-gray-900 group-hover:text-rose-700 transition-colors truncate">
                                {p.supplier_name}
                              </span>
                              {installmentBadge && (
                                <span className="px-1.5 py-0.5 bg-gray-100 text-gray-700 rounded font-bold text-[10px]">
                                  {installmentBadge}
                                </span>
                              )}
                              {isCashPaid && (
                                <span
                                  className="px-1.5 py-0.5 bg-amber-100 text-amber-800 rounded font-bold text-[10px] whitespace-nowrap"
                                  title="Quitada em espécie. Ao vincular, a baixa manual é trocada por esta transação."
                                >
                                  💵 quitada em espécie
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-1.5 text-[11px] text-gray-500 flex-wrap">
                              <span>{p.description}</span>
                              <span>• Vencimento: {formatDate(p.due_date)}</span>
                            </div>
                          </div>

                          <div className="text-right flex-shrink-0">
                            <span className="text-xs font-extrabold text-gray-900 block">
                              {formatCurrency(Number(p.amount))}
                            </span>
                            {hasPartial && (
                              <span className="text-[10px] text-blue-700 font-bold block">
                                Falta {formatCurrency(bal.remaining)}
                              </span>
                            )}
                            <span className="text-[10px] text-rose-600 font-bold group-hover:underline block mt-0.5">
                              {isCashPaid ? "Trocar pelo extrato →" : "Dar Baixa →"}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              {/* Rodapé */}
              <div className="p-3.5 bg-slate-50 border-t border-gray-100 shrink-0 flex justify-end">
                <button
                  type="button"
                  onClick={() => setLinkingPayableTrx(null)}
                  className="w-full sm:w-auto px-4 py-2.5 sm:py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl transition-colors min-h-[44px] flex items-center justify-center"
                >
                  Fechar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* CONFIRMAÇÃO: VALOR DA TRANSAÇÃO DIFERENTE DO SALDO DA CONTA              */}
        {/* ========================================================================= */}
        {pendingPayLink && (() => {
          const l = pendingPayLink;
          const under = l.diff <= -0.01;
          const over = l.diff >= 0.01;
          const gap = Math.abs(l.diff);
          return (
            <div
              onClick={(e) => { if (e.target === e.currentTarget && !linkingBusy) setPendingPayLink(null); }}
              className="fixed inset-0 bg-black/50 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4 backdrop-blur-xs animate-in fade-in duration-150"
            >
              <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl border border-gray-150 overflow-hidden">
                <div className="p-4 sm:p-5 border-b border-gray-100 bg-slate-50">
                  <h3 className="text-base font-extrabold text-gray-900">
                    {under ? "Pagamento menor que o saldo" : over ? "Pagamento maior que o saldo" : "Confirmar vínculo"}
                  </h3>
                  <p className="text-xs text-gray-500 mt-0.5">
                    {l.payable.supplier_name} — {l.payable.description}
                  </p>
                </div>

                <div className="p-4 sm:p-5 space-y-3 text-sm">
                  <div className="bg-white border border-gray-200 rounded-xl p-3 text-xs space-y-1.5">
                    <div className="flex justify-between">
                      <span className="text-gray-500">Saldo da conta</span>
                      <span className="font-bold text-gray-900">{formatCurrency(l.remaining)}</span>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-gray-500">Saída do extrato ({formatDate(l.trx.date)})</span>
                      <span className="font-bold text-rose-600">{formatCurrency(l.trxVal)}</span>
                    </div>
                    {(under || over) && (
                      <div className="flex justify-between border-t border-gray-100 pt-1.5">
                        <span className="text-gray-500">{under ? "Faltam" : "Diferença a mais"}</span>
                        <span className={`font-extrabold ${under ? "text-blue-700" : "text-amber-700"}`}>
                          {formatCurrency(gap)}
                        </span>
                      </div>
                    )}
                  </div>

                  {l.replacesCash > 0 && (
                    <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl p-3">
                      💵 Esta conta estava quitada em espécie ({formatCurrency(l.replacesCash)}). Ao vincular, a baixa
                      manual será substituída por este pagamento do extrato.
                    </div>
                  )}

                  {under && (
                    <p className="text-xs text-gray-600">
                      Escolha como tratar os {formatCurrency(gap)} que faltam:
                    </p>
                  )}
                  {over && (
                    <p className="text-xs text-gray-600">
                      O pagamento foi {formatCurrency(gap)} acima do saldo. Normalmente é juros ou multa por atraso.
                    </p>
                  )}
                </div>

                <div className="p-3.5 sm:p-4 bg-slate-50 border-t border-gray-100 flex flex-col gap-2">
                  {under && (
                    <>
                      <button
                        type="button"
                        disabled={linkingBusy}
                        onClick={() => confirmLinkPayable(l, "keep_open")}
                        className="w-full px-4 py-2.5 bg-primary text-white text-xs font-bold rounded-xl min-h-[44px] disabled:opacity-50"
                      >
                        Manter {formatCurrency(gap)} em aberto (parcial)
                      </button>
                      <button
                        type="button"
                        disabled={linkingBusy}
                        onClick={() => confirmLinkPayable(l, "discount")}
                        className="w-full px-4 py-2.5 bg-white border border-gray-300 text-gray-800 text-xs font-bold rounded-xl min-h-[44px] hover:bg-gray-50 disabled:opacity-50"
                      >
                        Quitar com desconto de {formatCurrency(gap)}
                      </button>
                    </>
                  )}
                  {over && (
                    <button
                      type="button"
                      disabled={linkingBusy}
                      onClick={() => confirmLinkPayable(l, "interest")}
                      className="w-full px-4 py-2.5 bg-primary text-white text-xs font-bold rounded-xl min-h-[44px] disabled:opacity-50"
                    >
                      Registrar {formatCurrency(gap)} como juros/multa
                    </button>
                  )}
                  {over && (
                    <button
                      type="button"
                      disabled={linkingBusy}
                      onClick={() => confirmLinkPayable(l, "keep_open")}
                      className="w-full px-4 py-2.5 bg-white border border-gray-300 text-gray-800 text-xs font-bold rounded-xl min-h-[44px] hover:bg-gray-50 disabled:opacity-50"
                    >
                      Vincular sem registrar a diferença
                    </button>
                  )}
                  {!under && !over && (
                    <button
                      type="button"
                      disabled={linkingBusy}
                      onClick={() => confirmLinkPayable(l, "exact")}
                      className="w-full px-4 py-2.5 bg-primary text-white text-xs font-bold rounded-xl min-h-[44px] disabled:opacity-50"
                    >
                      Vincular ao extrato
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={linkingBusy}
                    onClick={() => setPendingPayLink(null)}
                    className="w-full px-4 py-2 text-gray-600 hover:bg-gray-100 text-xs font-medium rounded-xl min-h-[40px]"
                  >
                    Cancelar
                  </button>
                </div>
              </div>
            </div>
          );
        })()}
      </div>
    </Navigation>
  );
}

export default function TransactionsPage() {
  return (
    <Suspense
      fallback={
        <Navigation>
          <div className="p-8 text-center text-gray-400">Carregando...</div>
        </Navigation>
      }
    >
      <TransactionsContent />
    </Suspense>
  );
}
