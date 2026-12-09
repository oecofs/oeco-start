"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { ServiceTemplate, InvoiceCustomer, NfseInvoice, mapInvoiceRow } from "./types";
import { searchCnaeServices, ServiceCnaeDefinition, COMMON_SERVICE_CNAES } from "@/lib/fiscal/cnaeServiceDatabase";
import { lookupCnpj, lookupCep, BRAZIL_UFS } from "@/lib/fiscal/cnpjLookup";
import { SUBSTITUTION_REASONS } from "@/lib/fiscal/nfseNacional/substitution";
import {
  competenceForMonth,
  defaultCompetenceDate,
  renderServiceDescription,
  unresolvedVariables,
} from "@/lib/fiscal/descriptionVariables";

/** Dados vindos de uma conta a receber para pré-preencher a emissão. */
export interface EmitInitialData {
  receivableId?: string;
  customerId?: string;
  customerName?: string;
  amount?: number;
  /** Mês da conta (YYYY-MM): base da competência. */
  monthRef?: string;
  dueDate?: string;
  description?: string;
  /** Modelo usado na última nota deste cliente. */
  preferredTemplateId?: string;
  /** Data de competência exata (substituição usa a da nota original). */
  competenceDate?: string;
  /** Códigos fiscais da nota original, usados quando o modelo dela não existe mais. */
  serviceCodes?: {
    cnae?: string;
    lc116?: string;
    issRate?: number;
    issRetained?: boolean;
    nationalTaxCode?: string;
    nbsCode?: string;
    municipalTaxCode?: string;
  };
  /** Emissão de nota substituta da nota informada. */
  substitution?: { invoiceId: string; number?: string; accessKey: string };
}

interface EmitNfseDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  templates: ServiceTemplate[];
  customers: InvoiceCustomer[];
  companyId?: string;
  initialData?: EmitInitialData | null;
  onSuccess: (invoice: NfseInvoice) => void;
  onSaveNewTemplate: (template: Omit<ServiceTemplate, "id">) => void;
  onUpdateCustomer?: (customer: InvoiceCustomer) => void;
  onDownloadDanfse?: (invoice: NfseInvoice) => void;
  onDownloadXml?: (invoice: NfseInvoice) => void;
}

export default function EmitNfseDrawer({
  isOpen,
  onClose,
  templates,
  customers,
  companyId,
  initialData,
  onSuccess,
  onSaveNewTemplate,
  onUpdateCustomer,
  onDownloadDanfse,
  onDownloadXml,
}: EmitNfseDrawerProps) {
  // 1. Estados do Cliente (Tomador)
  const [selectedCustomerId, setSelectedCustomerId] = useState<string>("");
  const [isEditingCustomer, setIsEditingCustomer] = useState<boolean>(false);
  const [customerName, setCustomerName] = useState<string>("");
  const [customerDoc, setCustomerDoc] = useState<string>("");
  const [customerEmail, setCustomerEmail] = useState<string>("");
  const [customerPhone, setCustomerPhone] = useState<string>("");
  const [customerCity, setCustomerCity] = useState<string>("");
  const [customerState, setCustomerState] = useState<string>("");
  const [customerStreet, setCustomerStreet] = useState<string>("");
  const [customerNumber, setCustomerNumber] = useState<string>("");
  const [customerComplement, setCustomerComplement] = useState<string>("");
  const [customerNeighborhood, setCustomerNeighborhood] = useState<string>("");
  const [customerZip, setCustomerZip] = useState<string>("");
  const [saveCustomerUpdates, setSaveCustomerUpdates] = useState<boolean>(true);
  
  // Loading estado busca CNPJ / CEP
  const [isSearchingCnpj, setIsSearchingCnpj] = useState<boolean>(false);
  const [cnpjFeedback, setCnpjFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  // 2. Modelo de Serviço (ou Sem Modelo / Avulso)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>("");
  const [serviceSearchTerm, setServiceSearchTerm] = useState<string>("");
  const [showServiceDropdown, setShowServiceDropdown] = useState<boolean>(false);
  const [selectedServiceDef, setSelectedServiceDef] = useState<ServiceCnaeDefinition | null>(COMMON_SERVICE_CNAES[0]);
  const dropdownRef = useRef<HTMLDivElement>(null);

  // 3. Competência (Data Completa)
  const [competenceDate, setCompetenceDate] = useState<string>(() => {
    const d = new Date();
    return d.toISOString().split("T")[0]; // YYYY-MM-DD
  });

  const [amountStr, setAmountStr] = useState<string>("");
  const [issRetained, setIssRetained] = useState<boolean>(false);
  const [issRate, setIssRate] = useState<number>(2.0);
  const [cnae, setCnae] = useState<string>("7020-4/00");
  const [lc116, setLc116] = useState<string>("17.01");

  // Descrição livre e editável
  const [serviceDescription, setServiceDescription] = useState<string>("");
  const [isDescriptionModified, setIsDescriptionModified] = useState<boolean>(false);
  // Texto do modelo com as variáveis ({MES_REFERENCIA}, {TOMADOR}...), antes de preencher
  const [templateText, setTemplateText] = useState<string>("");

  // Substituição de nota (motivo cMotivo + descrição xMotivo)
  const [substReasonCode, setSubstReasonCode] = useState<string>("99");
  const [substReason, setSubstReason] = useState<string>("");

  // Opção de salvar como novo modelo
  const [saveAsTemplate, setSaveAsTemplate] = useState<boolean>(false);
  const [newTemplateName, setNewTemplateName] = useState<string>("");

  // Local da Prestação do Serviço
  const [serviceLocationType, setServiceLocationType] = useState<"own_city" | "other_city">("own_city");
  const [sameAsCustomerCity, setSameAsCustomerCity] = useState<boolean>(true);
  const [otherCity, setOtherCity] = useState<string>("");
  const [otherState, setOtherState] = useState<string>("RJ");

  // Estado de Transmissão / Loading
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [transmissionStep, setTransmissionStep] = useState<string>("");
  const [successInvoice, setSuccessInvoice] = useState<NfseInvoice | null>(null);
  const [errorMessage, setErrorMessage] = useState<string>("");

  // Fechar dropdown de serviço ao clicar fora
  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowServiceDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  // Formata data completa (ex: "19/10/2026") e mês (ex: "Outubro/2026")
  const formatDateLabels = (dateStr: string) => {
    if (!dateStr || !dateStr.includes("-")) return { fullDate: "", monthName: "" };
    const [y, m, d] = dateStr.split("-");
    const months = [
      "Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho",
      "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"
    ];
    const monthName = months[parseInt(m, 10) - 1] || m;
    return {
      fullDate: `${d}/${m}/${y}`,
      monthName: `${monthName}/${y}`,
    };
  };

  // Quando seleciona um cliente no dropdown
  const handleSelectCustomer = (customerId: string) => {
    setSelectedCustomerId(customerId);
    setCnpjFeedback(null);
    const found = customers.find((c) => c.id === customerId);
    if (found) {
      setCustomerName(found.name || "");
      setCustomerDoc(found.document || "");
      setCustomerEmail(found.email || "");
      setCustomerPhone(found.phone || "");
      setCustomerCity(found.city || "");
      setCustomerState(found.state || "");
      setCustomerStreet(found.street || "");
      setCustomerNumber(found.number || "");
      setCustomerComplement(found.complement || "");
      setCustomerNeighborhood(found.neighborhood || "");
      setCustomerZip(found.zip_code || "");
    }
  };

  // Consulta CNPJ na Receita Federal
  const handleLookupCnpj = async () => {
    setCnpjFeedback(null);
    if (!customerDoc || customerDoc.replace(/\D/g, "").length !== 14) {
      setCnpjFeedback({ type: "error", text: "Informe um CNPJ válido com 14 dígitos para consultar." });
      return;
    }

    setIsSearchingCnpj(true);
    try {
      const data = await lookupCnpj(customerDoc);
      setCustomerName(data.razao_social || data.nome_fantasia || customerName);
      if (data.cep) setCustomerZip(data.cep);
      if (data.logradouro) setCustomerStreet(data.logradouro);
      if (data.numero) setCustomerNumber(data.numero);
      if (data.complemento) setCustomerComplement(data.complemento);
      if (data.bairro) setCustomerNeighborhood(data.bairro);
      if (data.municipio) setCustomerCity(data.municipio);
      if (data.uf) setCustomerState(data.uf);
      if (data.email && !customerEmail) setCustomerEmail(data.email.toLowerCase());
      if (data.telefone && !customerPhone) setCustomerPhone(data.telefone);

      setCnpjFeedback({
        type: "success",
        text: `✓ Dados de "${data.razao_social}" carregados da Receita Federal com sucesso!`,
      });
    } catch (err: any) {
      setCnpjFeedback({ type: "error", text: err.message || "Erro ao consultar CNPJ." });
    } finally {
      setIsSearchingCnpj(false);
    }
  };

  // Consulta CEP
  const handleLookupCep = async (cepValue: string) => {
    const clean = cepValue.replace(/\D/g, "");
    if (clean.length === 8) {
      try {
        const data = await lookupCep(clean);
        if (data.logradouro) setCustomerStreet(data.logradouro);
        if (data.complemento) setCustomerComplement(data.complemento);
        if (data.bairro) setCustomerNeighborhood(data.bairro);
        if (data.localidade) setCustomerCity(data.localidade);
        if (data.uf) setCustomerState(data.uf);
      } catch {}
    }
  };

  // Inicialização
  useEffect(() => {
    if (!isOpen) {
      setSuccessInvoice(null);
      setIsSubmitting(false);
      setErrorMessage("");
      setIsEditingCustomer(false);
      setCnpjFeedback(null);
      return;
    }

    if (initialData) {
      if (initialData.amount) {
        setAmountStr(initialData.amount.toFixed(2).replace(".", ","));
      }
      if (initialData.customerId || initialData.customerName) {
        const found =
          customers.find((c) => initialData.customerId && c.id === initialData.customerId) ||
          customers.find((c) => c.name.toLowerCase() === initialData.customerName?.toLowerCase());
        if (found) {
          handleSelectCustomer(found.id);
        } else {
          setCustomerName(initialData.customerName || "");
          setSelectedCustomerId("");
          setIsEditingCustomer(true);
        }
      }
    } else if (customers.length > 0 && !selectedCustomerId) {
      handleSelectCustomer(customers[0].id);
    }

    if (templates.length > 0 && (initialData || !selectedTemplateId)) {
      // Vindo de uma conta a receber: o modelo da última nota do cliente, se houver
      const preferred = templates.find((t) => t.id === initialData?.preferredTemplateId);
      selectTemplate(preferred || templates[0]);
    } else if (templates.length === 0 && (initialData || !serviceDescription)) {
      setSelectedTemplateId("");
      const date = initialData?.monthRef ? competenceForMonth("current", initialData.monthRef) : competenceDate;
      setCompetenceDate(date);
      const { monthName } = formatDateLabels(date);
      setServiceDescription(
        initialData?.description?.trim() || `Prestação de serviços referente ao mês de ${monthName}.`
      );
    }

    // Substituição: parte exatamente dos dados da nota original
    if (initialData?.substitution) {
      const codes = initialData.serviceCodes || {};
      if (!templates.some((t) => t.id === initialData.preferredTemplateId)) {
        setSelectedTemplateId("");
        setTemplateText("");
        if (codes.cnae) setCnae(codes.cnae);
        if (codes.lc116) setLc116(codes.lc116);
      }
      if (codes.issRate !== undefined) setIssRate(codes.issRate);
      if (codes.issRetained !== undefined) setIssRetained(codes.issRetained);
      if (initialData.competenceDate) setCompetenceDate(initialData.competenceDate);
      setServiceDescription(initialData.description || "");
      setIsDescriptionModified(true);
      setSubstReasonCode("99");
      setSubstReason("");
    }
  }, [isOpen, initialData, customers, templates]);

  // Função que aplica os dados de um template
  const applyTemplate = (tpl: ServiceTemplate, dateStr: string) => {
    setSelectedTemplateId(tpl.id);
    setCnae(tpl.cnae);
    setLc116(tpl.service_code_lc116);
    setIssRate(tpl.default_iss_rate);
    setIssRetained(tpl.iss_retained_default);

    const matchDef = COMMON_SERVICE_CNAES.find((s) => s.cnae === tpl.cnae);
    if (matchDef) setSelectedServiceDef(matchDef);

    setTemplateText(tpl.description);
    setServiceDescription(
      renderServiceDescription(tpl.description, {
        competenceDate: dateStr,
        customerName,
        amount: parsedAmount,
      })
    );
    setIsDescriptionModified(false);
  };

  // Escolher um modelo também define a competência padrão dele (mês atual ou anterior)
  const selectTemplate = (tpl: ServiceTemplate) => {
    const date = initialData?.monthRef
      ? competenceForMonth(tpl.competence_mode, initialData.monthRef)
      : defaultCompetenceDate(tpl.competence_mode);
    setCompetenceDate(date);
    applyTemplate(tpl, date);
  };

  const handleTemplateChange = (tplId: string) => {
    setSelectedTemplateId(tplId);
    if (!tplId) {
      setIsDescriptionModified(true);
      if (!serviceDescription) {
        const { monthName } = formatDateLabels(competenceDate);
        setServiceDescription(`Prestação de serviços referente ao mês de ${monthName}.`);
      }
      return;
    }

    const tpl = templates.find((t) => t.id === tplId);
    if (tpl) {
      selectTemplate(tpl);
    }
  };

  // Quando escolhe um serviço no autocomplete
  const handleSelectServiceDefinition = (def: ServiceCnaeDefinition) => {
    setSelectedServiceDef(def);
    setCnae(def.cnae);
    setLc116(def.lc116);
    setIssRate(def.default_iss);
    setShowServiceDropdown(false);
    setServiceSearchTerm("");
  };

  // Filtragem flexível de serviços
  const filteredServiceDefs = useMemo(() => {
    return searchCnaeServices(serviceSearchTerm);
  }, [serviceSearchTerm]);

  // Restaurar texto original
  const handleRestoreTemplateText = () => {
    if (selectedTemplateId) {
      const tpl = templates.find((t) => t.id === selectedTemplateId);
      if (tpl) applyTemplate(tpl, competenceDate);
    } else {
      const { monthName } = formatDateLabels(competenceDate);
      setServiceDescription(`Prestação de serviços referente ao mês de ${monthName}.`);
      setIsDescriptionModified(false);
    }
  };

  // Cálculos Financeiros
  const parsedAmount = useMemo(() => {
    if (!amountStr) return 0;
    const clean = amountStr.replace(/\./g, "").replace(",", ".");
    const val = parseFloat(clean);
    return isNaN(val) ? 0 : val;
  }, [amountStr]);

  // Enquanto o texto não for editado à mão, acompanha cliente, valor e competência
  useEffect(() => {
    if (isDescriptionModified || !selectedTemplateId || !templateText) return;
    setServiceDescription(
      renderServiceDescription(templateText, { competenceDate, customerName, amount: parsedAmount })
    );
  }, [templateText, competenceDate, customerName, parsedAmount, isDescriptionModified, selectedTemplateId]);

  const issValue = useMemo(() => {
    return (parsedAmount * issRate) / 100;
  }, [parsedAmount, issRate]);

  const netAmount = useMemo(() => {
    return issRetained ? parsedAmount - issValue : parsedAmount;
  }, [parsedAmount, issValue, issRetained]);

  // Transmissão
  const handleTransmit = async () => {
    if (!customerName.trim()) {
      setErrorMessage("Por favor, informe a Razão Social ou Nome do cliente tomador.");
      return;
    }

    if (!customerDoc.trim()) {
      setErrorMessage("O CPF ou CNPJ do cliente é obrigatório para emissão de nota fiscal.");
      return;
    }

    if (parsedAmount <= 0) {
      setErrorMessage("O valor do serviço deve ser maior que R$ 0,00.");
      return;
    }

    if (!serviceDescription.trim()) {
      setErrorMessage("A discriminação dos serviços não pode ficar em branco.");
      return;
    }

    const finalDescription = renderServiceDescription(serviceDescription, {
      competenceDate,
      customerName,
      amount: parsedAmount,
    });
    if (initialData?.substitution) {
      const reason = substReason.trim();
      if (substReasonCode === "99" && reason.length < 15) {
        setErrorMessage("Descreva o motivo da substituição (mínimo de 15 caracteres). Ex.: valor do serviço informado errado.");
        return;
      }
      if (reason && (reason.length < 15 || reason.length > 255)) {
        setErrorMessage("A descrição do motivo da substituição deve ter entre 15 e 255 caracteres.");
        return;
      }
    }

    const pending = unresolvedVariables(finalDescription);
    if (pending.length > 0) {
      setErrorMessage(
        `A discriminação ainda tem variáveis sem valor: ${pending.join(", ")}. Preencha o cliente e o valor ou ajuste o texto.`
      );
      return;
    }

    setErrorMessage("");
    setIsSubmitting(true);

    try {
      if (saveCustomerUpdates && onUpdateCustomer) {
        onUpdateCustomer({
          id: selectedCustomerId || `cust-${Date.now()}`,
          name: customerName.trim(),
          document: customerDoc.trim(),
          email: customerEmail.trim(),
          phone: customerPhone.trim(),
          city: customerCity.trim(),
          state: customerState.trim(),
          street: customerStreet.trim(),
          number: customerNumber.trim(),
          complement: customerComplement.trim(),
          neighborhood: customerNeighborhood.trim(),
          zip_code: customerZip.trim(),
        });
      }

      // 1. Prepara payload completo da emissão
      const selectedTemplate = templates.find((t) => t.id === selectedTemplateId);
      const apiPayload = {
        company_id: companyId,
        customer_id: selectedCustomerId || undefined,
        customer_data: {
          name: customerName.trim(),
          document: customerDoc.trim(),
          email: customerEmail.trim() || undefined,
          phone: customerPhone.trim() || undefined,
          city: customerCity.trim(),
          state: customerState.trim(),
          street: customerStreet.trim() || undefined,
          number: customerNumber.trim() || "S/N",
          complement: customerComplement.trim() || undefined,
          neighborhood: customerNeighborhood.trim() || undefined,
          zip_code: customerZip.trim() || undefined,
        },
        service_data: {
          description: finalDescription,
          cnae,
          service_code_lc116: lc116,
          competence_date: competenceDate,
          amount: parsedAmount,
          iss_rate: issRate,
          iss_retained: issRetained,
          // Códigos da NFS-e nacional vindos do modelo selecionado (cTribNac, NBS, cTribMun)
          national_tax_code:
            selectedTemplate?.national_tax_code || (!selectedTemplate ? initialData?.serviceCodes?.nationalTaxCode : undefined) || undefined,
          nbs_code: selectedTemplate?.nbs_code || (!selectedTemplate ? initialData?.serviceCodes?.nbsCode : undefined) || undefined,
          municipal_service_code:
            selectedTemplate?.municipal_service_code ||
            (!selectedTemplate ? initialData?.serviceCodes?.municipalTaxCode : undefined) ||
            undefined,
          ibscbs_operation_code: selectedTemplate?.ibscbs_operation_code || undefined,
          ibscbs_class_code: selectedTemplate?.ibscbs_class_code || undefined,
        },
        service_location: {
          service_location_type: serviceLocationType,
          service_location_city: serviceLocationType === "other_city" ? (sameAsCustomerCity ? customerCity : otherCity) : customerCity,
          service_location_state: serviceLocationType === "other_city" ? (sameAsCustomerCity ? customerState : otherState) : customerState,
        },
        template_id: selectedTemplateId || undefined,
        receivable_id: initialData?.receivableId || undefined,
        substitution: initialData?.substitution
          ? { invoice_id: initialData.substitution.invoiceId, reason_code: substReasonCode, reason: substReason.trim() || undefined }
          : undefined,
        save_customer: saveCustomerUpdates,
      };

      if (!companyId) {
        throw new Error("Selecione a empresa emissora antes de emitir.");
      }

      setTransmissionStep("1/2 Validando dados e assinando a DPS com o certificado A1...");
      await new Promise((r) => setTimeout(r, 300));
      setTransmissionStep("2/2 Transmitindo para a Sefin Nacional...");

      const res = await fetch("/api/invoices/emit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(apiPayload),
      });
      const data = await res.json().catch(() => ({}));

      // Nota registrada mas rejeitada: aparece na lista com o motivo, e o usuário corrige aqui mesmo
      if (data.invoice && data.invoice.status === "rejected") {
        onSuccess(mapInvoiceRow({ ...data.invoice, template_name: selectedTemplate?.name }));
      }
      if (!res.ok || !data.invoice) {
        throw new Error(data.error || "A Sefin Nacional não confirmou a emissão. Nenhuma nota foi gerada.");
      }

      const finalInvoice = mapInvoiceRow({
        ...data.invoice,
        template_name: selectedTemplate?.name || "Emissão Avulsa",
      });

      if (saveAsTemplate && newTemplateName.trim()) {
        onSaveNewTemplate({
          name: newTemplateName.trim(),
          description: serviceDescription,
          cnae,
          service_code_lc116: lc116,
          default_iss_rate: issRate,
          iss_retained_default: issRetained,
        });
      }

      setSuccessInvoice(finalInvoice);
      onSuccess(finalInvoice);
    } catch (err: any) {
      setErrorMessage(err.message || "Erro ao transmitir a nota fiscal para a Sefin Nacional.");
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-hidden bg-slate-900/60 backdrop-blur-xs flex justify-end animate-in fade-in duration-200">
      <div className="w-full max-w-2xl bg-white h-full shadow-2xl flex flex-col justify-between overflow-y-auto animate-in slide-in-from-right duration-250">
        
        {/* TOPO DA GAVETA */}
        <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-6 py-4 flex items-center justify-between shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center text-xl font-bold border border-emerald-100">
              🧾
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900 flex items-center gap-2">
                {initialData?.substitution
                  ? `Substituir NFS-e nº ${initialData.substitution.number || ""}`
                  : "Emitir Nota Fiscal de Serviço (NFS-e)"}
                <span className="text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                  Simples Nacional
                </span>
              </h2>
              <p className="text-xs text-slate-500">
                Preenchimento rápido • Emissão direta na API Nacional da NFS-e
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl border border-slate-200 hover:bg-slate-100 flex items-center justify-center text-slate-500 text-sm font-bold transition-all cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* CORPO DO FORMULÁRIO OU ESTADO DE SUCESSO */}
        <div className="p-6 space-y-6 flex-1">
          {successInvoice ? (
            /* TELA DE SUCESSO */
            <div className="py-8 px-4 text-center space-y-6 animate-in zoom-in-95 duration-200">
              {successInvoice.status === "authorized" ? (
                <>
                  <div className="w-16 h-16 rounded-full bg-emerald-100 text-emerald-600 flex items-center justify-center mx-auto text-3xl shadow-xs">
                    ✓
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs font-bold text-emerald-700 uppercase tracking-wider bg-emerald-50 px-3 py-1 rounded-full border border-emerald-200">
                      NFS-e Autorizada!
                    </span>
                    <h3 className="text-2xl font-black text-slate-900 pt-2">
                      Nota Fiscal Nº {successInvoice.number || "—"}
                    </h3>
                    {successInvoice.environment !== "production" && (
                      <p className="text-[11px] font-bold text-amber-700">Produção restrita: nota de teste, sem valor fiscal</p>
                    )}
                    <p className="text-[11px] text-slate-500 break-all">
                      Chave de acesso: <strong className="font-mono text-slate-700">{successInvoice.access_key}</strong>
                    </p>
                  </div>
                </>
              ) : (
                <>
                  <div className="w-16 h-16 rounded-full bg-amber-100 text-amber-600 flex items-center justify-center mx-auto text-3xl shadow-xs">
                    ⏳
                  </div>
                  <div className="space-y-1">
                    <span className="text-xs font-bold text-amber-700 uppercase tracking-wider bg-amber-50 px-3 py-1 rounded-full border border-amber-200">
                      Aguardando confirmação da Sefin
                    </span>
                    <p className="text-xs text-slate-600 pt-2 max-w-md mx-auto">
                      {successInvoice.status_message ||
                        "A DPS foi enviada, mas a confirmação não chegou. Use “Sincronizar” na lista de notas."}
                    </p>
                  </div>
                </>
              )}

              <div className="bg-slate-50 border border-slate-200 rounded-2xl p-4 text-left space-y-2 text-xs max-w-md mx-auto">
                <div className="flex justify-between">
                  <span className="text-slate-500">Cliente (Tomador):</span>
                  <span className="font-bold text-slate-800">{successInvoice.customer_name}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Data de Competência:</span>
                  <span className="font-medium text-slate-800">{formatDateLabels(competenceDate).fullDate}</span>
                </div>
                <div className="flex justify-between border-t border-slate-200 pt-2 text-sm">
                  <span className="font-bold text-slate-700">Valor Bruto:</span>
                  <span className="font-black text-emerald-600">
                    R$ {successInvoice.amount.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 justify-center max-w-md mx-auto pt-2">
                <button
                  type="button"
                  disabled={successInvoice.status !== "authorized"}
                  onClick={() => onDownloadDanfse?.(successInvoice)}
                  className="disabled:opacity-40 px-4 py-2.5 bg-slate-900 text-white rounded-xl text-xs font-bold hover:bg-slate-800 flex items-center justify-center gap-2 shadow-xs cursor-pointer"
                >
                  📄 Baixar DANFSE (PDF)
                </button>
                <button
                  type="button"
                  disabled={successInvoice.status !== "authorized"}
                  onClick={() => onDownloadXml?.(successInvoice)}
                  className="disabled:opacity-40 px-4 py-2.5 bg-white border border-slate-300 text-slate-700 rounded-xl text-xs font-bold hover:bg-slate-50 flex items-center justify-center gap-2 shadow-2xs cursor-pointer"
                >
                  💾 Baixar XML
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const msg = encodeURIComponent(
                      `Olá ${successInvoice.customer_name}! Segue a sua Nota Fiscal nº ${successInvoice.number} referente aos serviços prestados em ${formatDateLabels(competenceDate).fullDate}. Valor: R$ ${successInvoice.amount.toFixed(2)}.${successInvoice.access_key ? ` Chave de acesso: ${successInvoice.access_key}` : ""}`
                    );
                    window.open(`https://wa.me/?text=${msg}`, "_blank");
                  }}
                  className="px-4 py-2.5 bg-emerald-600 text-white rounded-xl text-xs font-bold hover:bg-emerald-700 flex items-center justify-center gap-2 shadow-xs"
                >
                  💬 Enviar WhatsApp
                </button>
              </div>

              <div className="pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="text-xs text-slate-500 hover:text-slate-900 underline font-medium cursor-pointer"
                >
                  Voltar para a listagem de notas
                </button>
              </div>
            </div>
          ) : (
            /* FORMULÁRIO DE EMISSÃO */
            <>
              {errorMessage && (
                <div className="p-3.5 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl text-xs flex items-center gap-2">
                  <span>⚠️</span>
                  <span>{errorMessage}</span>
                </div>
              )}

              {initialData?.substitution && (
                <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 space-y-2.5">
                  <div className="flex items-start gap-2">
                    <span>🔁</span>
                    <div>
                      <strong className="block">Nota substituta da NFS-e nº {initialData.substitution.number}</strong>
                      <span className="text-amber-800">
                        Os dados da nota original já estão preenchidos. Corrija o que estiver errado e emita: quando a nova
                        nota for autorizada, o governo cancela a original automaticamente.
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-1 gap-2">
                    <label className="block">
                      <span className="text-[11px] font-bold block mb-1">Motivo da substituição *</span>
                      <select
                        value={substReasonCode}
                        onChange={(e) => setSubstReasonCode(e.target.value)}
                        className="w-full text-xs bg-white border border-amber-200 rounded-lg px-2 py-1.5"
                      >
                        {SUBSTITUTION_REASONS.map((r) => (
                          <option key={r.code} value={r.code}>
                            {r.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="block">
                      <span className="text-[11px] font-bold block mb-1">
                        Descreva o motivo {substReasonCode === "99" ? "*" : "(opcional)"}
                      </span>
                      <input
                        type="text"
                        maxLength={255}
                        value={substReason}
                        onChange={(e) => setSubstReason(e.target.value)}
                        placeholder="Ex.: valor do serviço informado errado na nota original"
                        className="w-full text-xs bg-white border border-amber-200 rounded-lg px-2 py-1.5"
                      />
                      <span className="text-[10px] text-amber-700">{substReason.trim().length}/255 (mínimo 15)</span>
                    </label>
                  </div>
                </div>
              )}

              {initialData?.receivableId && !initialData?.substitution && (
                <div className="p-3 bg-sky-50 border border-sky-200 rounded-xl text-xs text-sky-900 flex items-start gap-2">
                  <span>🔗</span>
                  <div>
                    <strong className="block">Nota vinculada a uma conta a receber</strong>
                    <span className="text-sky-800">
                      {initialData.description || "Conta a receber"}
                      {initialData.amount
                        ? ` • ${initialData.amount.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}`
                        : ""}
                      {initialData.dueDate
                        ? ` • vence ${initialData.dueDate.split("-").reverse().join("/")}`
                        : ""}
                    </span>
                    <span className="block text-[10px] text-sky-700 mt-0.5">
                      Cliente, valor, modelo e competência já vieram preenchidos. Confira e emita; a conta será marcada com o número da nota.
                    </span>
                  </div>
                </div>
              )}

              {/* SEÇÃO 1: TOMADOR / CLIENTE COM BUSCA DE CNPJ E CEP */}
              <div className="space-y-3 bg-slate-50/70 p-4 rounded-2xl border border-slate-200/80">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
                    <span>👤</span> 1. Cliente (Tomador do Serviço)
                  </label>
                  
                  <button
                    type="button"
                    onClick={() => setIsEditingCustomer(!isEditingCustomer)}
                    className="text-[11px] font-bold text-emerald-700 hover:text-emerald-800 hover:underline flex items-center gap-1 cursor-pointer"
                  >
                    <span>{isEditingCustomer ? "✕ Fechar edição" : "✏️ Editar / Ajustar dados do cliente"}</span>
                  </button>
                </div>

                {/* Dropdown de seleção rápida de cliente */}
                <div>
                  <select
                    value={selectedCustomerId}
                    onChange={(e) => {
                      if (e.target.value === "new") {
                        setSelectedCustomerId("");
                        setCustomerName("");
                        setCustomerDoc("");
                        setCustomerEmail("");
                        setCustomerPhone("");
                        setCustomerZip("");
                        setCustomerStreet("");
                        setCustomerNumber("");
                        setCustomerNeighborhood("");
                        setCustomerCity("");
                        setCustomerState("");
                        setIsEditingCustomer(true);
                      } else {
                        handleSelectCustomer(e.target.value);
                      }
                    }}
                    className="w-full text-xs font-medium text-slate-800 bg-white border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs"
                  >
                    <option value="">Selecione um cliente já cadastrado...</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} {c.document ? `(${c.document})` : ""}
                      </option>
                    ))}
                    <option value="new">+ Cadastrar Novo Cliente com busca por CNPJ...</option>
                  </select>
                </div>

                {/* Resumo quando NÃO está em modo de edição aberta */}
                {!isEditingCustomer && customerName && (
                  <div className="bg-white p-3 rounded-xl border border-slate-200 text-xs space-y-1">
                    <div className="flex justify-between items-start">
                      <strong className="text-slate-900">{customerName}</strong>
                      <span className="text-[10px] font-mono bg-slate-100 text-slate-600 px-2 py-0.5 rounded font-bold">
                        {customerDoc || "Sem CPF/CNPJ"}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-500 flex flex-wrap gap-x-4">
                      <span>
                        📍{" "}
                        {customerCity
                          ? `${customerCity}${customerState ? ` - ${customerState}` : ""}${customerZip ? ` (CEP ${customerZip})` : ""}`
                          : "Endereço não informado (opcional)"}
                      </span>
                      {customerEmail && <span>✉️ {customerEmail}</span>}
                      {customerPhone && <span>📱 {customerPhone}</span>}
                    </div>
                  </div>
                )}

                {/* CAMPOS DE EDIÇÃO EM TEMPO REAL DO CLIENTE COM BUSCA CNPJ */}
                {isEditingCustomer && (
                  <div className="p-3.5 bg-white rounded-xl border border-emerald-200/80 space-y-3 animate-in fade-in duration-150">
                    <div className="flex items-center justify-between pb-1 border-b border-slate-100">
                      <span className="text-[11px] font-bold text-slate-700 uppercase tracking-wider">
                        Dados Cadastrais do Tomador
                      </span>
                      <span className="text-[10px] text-slate-400">
                        Preenchimento automático via Receita Federal
                      </span>
                    </div>

                    {/* CAMPO DE CNPJ COM BOTÃO DE BUSCA AUTOMÁTICA */}
                    <div>
                      <label className="text-[10px] font-bold text-slate-700 block mb-1">
                        CNPJ ou CPF do Cliente *
                      </label>
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={customerDoc}
                          onChange={(e) => setCustomerDoc(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              handleLookupCnpj();
                            }
                          }}
                          placeholder="Digite ou cole o CNPJ (14 dígitos)"
                          className="flex-1 text-xs font-mono font-bold text-slate-900 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-2 focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                        />
                        <button
                          type="button"
                          onClick={handleLookupCnpj}
                          disabled={isSearchingCnpj}
                          className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg text-xs font-bold transition-all shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                        >
                          {isSearchingCnpj ? (
                            <span>Consultando...</span>
                          ) : (
                            <>
                              <span>🔍</span>
                              <span>Buscar CNPJ</span>
                            </>
                          )}
                        </button>
                      </div>

                      {cnpjFeedback && (
                        <p
                          className={`text-[10px] mt-1 font-bold ${
                            cnpjFeedback.type === "success" ? "text-emerald-700" : "text-rose-600"
                          }`}
                        >
                          {cnpjFeedback.text}
                        </p>
                      )}
                    </div>

                    {/* RAZÃO SOCIAL */}
                    <div>
                      <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                        Razão Social / Nome Completo *
                      </label>
                      <input
                        type="text"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Nome do cliente ou empresa"
                        className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                      />
                    </div>

                    {/* ENDEREÇO & CEP */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          CEP
                        </label>
                        <input
                          type="text"
                          value={customerZip}
                          onChange={(e) => {
                            setCustomerZip(e.target.value);
                            handleLookupCep(e.target.value);
                          }}
                          placeholder="00000-000"
                          className="w-full text-xs font-mono text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          Logradouro (Rua, Av.)
                        </label>
                        <input
                          type="text"
                          value={customerStreet}
                          onChange={(e) => setCustomerStreet(e.target.value)}
                          placeholder="Ex: Av. Paulista"
                          className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          Número
                        </label>
                        <input
                          type="text"
                          value={customerNumber}
                          onChange={(e) => setCustomerNumber(e.target.value)}
                          placeholder="1000"
                          className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          Complemento (Opcional)
                        </label>
                        <input
                          type="text"
                          value={customerComplement}
                          onChange={(e) => setCustomerComplement(e.target.value)}
                          placeholder="Sala 204, Bloco B"
                          className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          Bairro
                        </label>
                        <input
                          type="text"
                          value={customerNeighborhood}
                          onChange={(e) => setCustomerNeighborhood(e.target.value)}
                          placeholder="Bela Vista"
                          className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      {/* CIDADE ESTRUTURADA */}
                      <div className="sm:col-span-2">
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          Cidade do Tomador
                        </label>
                        <input
                          type="text"
                          value={customerCity}
                          onChange={(e) => setCustomerCity(e.target.value)}
                          placeholder="São Paulo"
                          className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>

                      {/* UF COM SELECT PADRÃO BRASIL (EVITA ERROS DE DIGITAÇÃO) */}
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          UF (Estado)
                        </label>
                        <select
                          value={customerState}
                          onChange={(e) => setCustomerState(e.target.value)}
                          className="w-full text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        >
                          <option value="">—</option>
                          {BRAZIL_UFS.map((u) => (
                            <option key={u.uf} value={u.uf}>
                              {u.uf} - {u.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          E-mail (Para envio automático da NFS-e)
                        </label>
                        <input
                          type="email"
                          value={customerEmail}
                          onChange={(e) => setCustomerEmail(e.target.value)}
                          placeholder="financeiro@cliente.com.br"
                          className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>

                      <div>
                        <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                          Telefone / WhatsApp
                        </label>
                        <input
                          type="text"
                          value={customerPhone}
                          onChange={(e) => setCustomerPhone(e.target.value)}
                          placeholder="(11) 99999-9999"
                          className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                        />
                      </div>
                    </div>

                    <label className="flex items-center gap-2 cursor-pointer pt-1 select-none text-[11px] text-slate-700">
                      <input
                        type="checkbox"
                        checked={saveCustomerUpdates}
                        onChange={(e) => setSaveCustomerUpdates(e.target.checked)}
                        className="w-3.5 h-3.5 text-emerald-600 rounded border-slate-300"
                      />
                      <span>Salvar estas informações no cadastro deste cliente</span>
                    </label>
                  </div>
                )}
              </div>

              {/* SEÇÃO 2: ATIVIDADE & TRIBUTAÇÃO COM DROPDOWN COM FECHAMENTO AUTOMÁTICO */}
              <div className="space-y-3 bg-slate-50/70 p-4 rounded-2xl border border-slate-200/80">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
                    <span>⚡</span> 2. Atividade & Tributação
                  </label>
                  
                  {selectedTemplateId ? (
                    <span className="text-[10px] font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded border border-amber-200">
                      Modelo ativo
                    </span>
                  ) : (
                    <span className="text-[10px] font-bold text-slate-600 bg-slate-200/60 px-2 py-0.5 rounded">
                      Emissão Avulsa (Sem modelo)
                    </span>
                  )}
                </div>

                {/* Seleção do Template OU "Sem Modelo" */}
                <div>
                  <select
                    value={selectedTemplateId}
                    onChange={(e) => handleTemplateChange(e.target.value)}
                    className="w-full text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs"
                  >
                    <option value="">Nenhum modelo (Preenchimento Avulso)</option>
                    {templates.map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} (ISS: {tpl.default_iss_rate}%)
                      </option>
                    ))}
                  </select>
                </div>

                {/* BUSCA AMPLA DE SERVIÇOS (COM FECHAMENTO AO CLICAR FORA) */}
                {(!selectedTemplateId || showServiceDropdown) && (
                  <div ref={dropdownRef} className="space-y-1.5 pt-1 relative">
                    <div className="flex items-center justify-between">
                      <label className="text-[11px] font-bold text-slate-700 block">
                        Pesquisar Serviço ou CNAE
                      </label>
                      {showServiceDropdown && (
                        <button
                          type="button"
                          onClick={() => setShowServiceDropdown(false)}
                          className="text-[10px] text-slate-500 hover:text-slate-800 underline"
                        >
                          ✕ Fechar busca
                        </button>
                      )}
                    </div>

                    <div className="relative">
                      <input
                        type="text"
                        placeholder="Digite o serviço... Ex: consultoria, obra, pintura, motoboy, marcenaria, elétrica..."
                        value={serviceSearchTerm}
                        onChange={(e) => {
                          setServiceSearchTerm(e.target.value);
                          setShowServiceDropdown(true);
                        }}
                        onFocus={() => setShowServiceDropdown(true)}
                        className="w-full text-xs text-slate-900 bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                      />

                      {showServiceDropdown && (
                        <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl z-30 max-h-60 overflow-y-auto divide-y divide-slate-100 p-1">
                          {filteredServiceDefs.length === 0 ? (
                            <div className="p-3 text-xs text-slate-400 text-center">
                              Nenhum serviço encontrado com esse termo.
                            </div>
                          ) : (
                            filteredServiceDefs.map((def) => (
                              <button
                                key={def.cnae}
                                type="button"
                                onClick={() => handleSelectServiceDefinition(def)}
                                className="w-full text-left p-2.5 hover:bg-slate-50 rounded-xl transition-all flex flex-col gap-0.5 cursor-pointer"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-xs font-bold text-slate-800">{def.description}</span>
                                  <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded bg-slate-100 text-slate-500 whitespace-nowrap">
                                    {def.category}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 text-[10px] text-slate-500">
                                  <span className="font-mono font-bold text-slate-700">CNAE {def.cnae}</span>
                                  <span>• ISS sugerido: {def.default_iss}%</span>
                                </div>
                              </button>
                            ))
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* Resumo da atividade selecionada */}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-white p-3 rounded-xl border border-slate-200 text-slate-700">
                  <div className="space-y-0.5">
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Atividade Econômica</span>
                    <strong className="text-xs text-slate-900 block">
                      {selectedServiceDef?.description || "Atividade de Serviços"}
                    </strong>
                    <span className="text-[10px] text-slate-500 font-mono">
                      CNAE: {cnae} • Regime: Simples Nacional
                    </span>
                  </div>

                  {!showServiceDropdown && (
                    <button
                      type="button"
                      onClick={() => setShowServiceDropdown(true)}
                      className="text-[10px] font-bold text-slate-500 hover:text-slate-800 underline cursor-pointer"
                    >
                      Alterar atividade
                    </button>
                  )}
                </div>

                {/* DATA DE COMPETÊNCIA (COMPLETA COM DIA, MÊS E ANO) E VALOR */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Data de Competência do Serviço *
                    </label>
                    <input
                      type="date"
                      value={competenceDate}
                      onChange={(e) => {
                        setCompetenceDate(e.target.value);
                        if (!isDescriptionModified && selectedTemplateId) {
                          const tpl = templates.find((t) => t.id === selectedTemplateId);
                          if (tpl) applyTemplate(tpl, e.target.value);
                        }
                      }}
                      className="w-full text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                    />
                    <span className="text-[10px] text-slate-400 block mt-0.5">
                      Competência oficial: {formatDateLabels(competenceDate).fullDate}
                    </span>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-700 block mb-1">
                      Valor do Serviço (R$) *
                    </label>
                    <div className="relative">
                      <span className="absolute left-3 top-2 text-xs font-bold text-slate-400">R$</span>
                      <input
                        type="text"
                        placeholder="0,00"
                        value={amountStr}
                        onChange={(e) => setAmountStr(e.target.value)}
                        className="w-full text-xs font-black text-slate-900 bg-white border border-slate-200 rounded-xl pl-9 pr-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                      />
                    </div>
                  </div>
                </div>

                {/* LOCAL DA PRESTAÇÃO DO SERVIÇO */}
                <div className="pt-2 border-t border-slate-200/80 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 block">Local da Prestação do Serviço</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setServiceLocationType("own_city")}
                      className={`p-2.5 rounded-xl border text-xs font-bold text-left transition-all cursor-pointer ${
                        serviceLocationType === "own_city"
                          ? "bg-emerald-50/80 border-emerald-300 text-emerald-900 shadow-2xs"
                          : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                          serviceLocationType === "own_city" ? "border-emerald-600 bg-emerald-600" : "border-slate-300"
                        }`}>
                          {serviceLocationType === "own_city" && <span className="w-1.5 h-1.5 bg-white rounded-full" />}
                        </span>
                        <span>No município da empresa emissora</span>
                      </div>
                    </button>

                    <button
                      type="button"
                      onClick={() => setServiceLocationType("other_city")}
                      className={`p-2.5 rounded-xl border text-xs font-bold text-left transition-all cursor-pointer ${
                        serviceLocationType === "other_city"
                          ? "bg-emerald-50/80 border-emerald-300 text-emerald-900 shadow-2xs"
                          : "bg-white border-slate-200 text-slate-600 hover:bg-slate-50"
                      }`}
                    >
                      <div className="flex items-center gap-1.5">
                        <span className={`w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                          serviceLocationType === "other_city" ? "border-emerald-600 bg-emerald-600" : "border-slate-300"
                        }`}>
                          {serviceLocationType === "other_city" && <span className="w-1.5 h-1.5 bg-white rounded-full" />}
                        </span>
                        <span>Em outro município</span>
                      </div>
                    </button>
                  </div>

                  {serviceLocationType === "other_city" && (
                    <div className="p-3 bg-white rounded-xl border border-emerald-200/80 space-y-2.5 animate-in fade-in duration-150">
                      {customerCity && (
                        <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 select-none">
                          <input
                            type="checkbox"
                            checked={sameAsCustomerCity}
                            onChange={(e) => {
                              setSameAsCustomerCity(e.target.checked);
                              if (e.target.checked) {
                                setOtherCity(customerCity);
                                setOtherState(customerState);
                              }
                            }}
                            className="w-3.5 h-3.5 text-emerald-600 rounded border-slate-300"
                          />
                          <span>Mesma cidade do cliente tomador{customerCity ? ` (${customerCity} - ${customerState})` : ""}</span>
                        </label>
                      )}

                      {!sameAsCustomerCity && (
                        <div className="grid grid-cols-3 gap-2 pt-1">
                          <div className="col-span-2">
                            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                              Cidade da Prestação
                            </label>
                            <input
                              type="text"
                              value={otherCity}
                              onChange={(e) => setOtherCity(e.target.value)}
                              placeholder="Ex: Macaé"
                              className="w-full text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                            />
                          </div>

                          <div>
                            <label className="text-[10px] font-bold text-slate-600 block mb-0.5">
                              UF (Estado)
                            </label>
                            <select
                              value={otherState}
                              onChange={(e) => setOtherState(e.target.value)}
                              className="w-full text-xs font-bold text-slate-800 bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5 focus:bg-white focus:outline-none focus:ring-1 focus:ring-emerald-500"
                            >
                              {BRAZIL_UFS.map((u) => (
                                <option key={u.uf} value={u.uf}>
                                  {u.uf}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* TOGGLE ISS RETIDO */}
                <div className="pt-2 border-t border-slate-200/80">
                  <div className="flex items-center justify-between text-xs">
                    <div>
                      <span className="font-bold text-slate-700 block">ISS Retido na Fonte pelo Tomador?</span>
                      <span className="text-[10px] text-slate-400">
                        Padrão do Simples Nacional: "Não" (imposto recolhido no DAS mensal).
                      </span>
                    </div>

                    <div className="flex items-center gap-1 bg-slate-200/60 p-0.5 rounded-xl">
                      <button
                        type="button"
                        onClick={() => setIssRetained(false)}
                        className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                          !issRetained ? "bg-white text-slate-900 shadow-2xs" : "text-slate-500 hover:text-slate-700"
                        }`}
                      >
                        Não
                      </button>
                      <button
                        type="button"
                        onClick={() => setIssRetained(true)}
                        className={`px-3 py-1 text-xs font-bold rounded-lg transition-all ${
                          issRetained ? "bg-amber-600 text-white shadow-2xs" : "text-slate-500 hover:text-slate-700"
                        }`}
                      >
                        Sim (Retido)
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* SEÇÃO 3: DISCRIMINAÇÃO DOS SERVIÇOS */}
              <div className="space-y-2 bg-slate-50/70 p-4 rounded-2xl border border-slate-200/80">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-800 flex items-center gap-1.5 uppercase tracking-wider">
                    <span>📝</span> 3. Discriminação dos Serviços (Texto Livre)
                  </label>
                  {isDescriptionModified && (
                    <button
                      type="button"
                      onClick={handleRestoreTemplateText}
                      className="text-[10px] font-bold text-emerald-700 hover:underline flex items-center gap-1 cursor-pointer"
                    >
                      ↺ Restaurar texto padrão
                    </button>
                  )}
                </div>

                <div className="relative">
                  <textarea
                    rows={4}
                    value={serviceDescription}
                    onChange={(e) => {
                      setServiceDescription(e.target.value);
                      setIsDescriptionModified(true);
                    }}
                    placeholder="Descreva com clareza os serviços prestados, detalhes contratuais, datas ou medições..."
                    className="w-full text-xs text-slate-800 bg-white border border-slate-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500 shadow-2xs font-sans leading-relaxed resize-y"
                  />
                  <div className="text-[10px] text-slate-400 text-right pr-1">
                    {serviceDescription.length} caracteres
                  </div>
                </div>

                {/* CHECKBOX: SALVAR COMO NOVO MODELO */}
                <div className="pt-2 border-t border-slate-200/80 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700 select-none">
                    <input
                      type="checkbox"
                      checked={saveAsTemplate}
                      onChange={(e) => setSaveAsTemplate(e.target.checked)}
                      className="w-4 h-4 text-emerald-600 rounded border-slate-300 focus:ring-emerald-500"
                    />
                    <span className="font-semibold">Salvar esta configuração como um novo modelo para emissões futuras</span>
                  </label>

                  {saveAsTemplate && (
                    <div className="pl-6 pt-1 animate-in fade-in duration-150">
                      <input
                        type="text"
                        placeholder="Ex: Consultoria Mensal, Medição de Reforma..."
                        value={newTemplateName}
                        onChange={(e) => setNewTemplateName(e.target.value)}
                        className="w-full text-xs text-slate-800 bg-white border border-emerald-300 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-emerald-500/20"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* CARD DE RESUMO FINANCEIRO */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 text-white shadow-md space-y-3">
                <div className="flex items-center justify-between border-b border-white/10 pb-2">
                  <span className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    Resumo Tributário & Líquido
                  </span>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    Sem Retenções Federais (Simples Nacional)
                  </span>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                  <div>
                    <span className="text-[10px] text-slate-400 block">Valor Bruto da Nota</span>
                    <strong className="text-sm font-black text-white">
                      R$ {parsedAmount.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                    </strong>
                  </div>

                  <div>
                    <span className="text-[10px] text-slate-400 block">ISS no Simples ({issRate}%)</span>
                    <strong className="text-sm font-bold text-slate-200">
                      R$ {issValue.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                    </strong>
                    <span className="text-[9px] text-slate-400 block">
                      {issRetained ? "Retido pelo cliente" : "Devido no DAS"}
                    </span>
                  </div>

                  <div>
                    <span className="text-[10px] text-slate-400 block">PIS/COFINS/CSLL/IRRF</span>
                    <strong className="text-sm font-bold text-emerald-400">R$ 0,00</strong>
                    <span className="text-[9px] text-slate-400 block">Dispensado</span>
                  </div>

                  <div className="bg-white/10 p-2 rounded-xl text-right">
                    <span className="text-[10px] text-emerald-300 font-bold block uppercase tracking-wider">
                      Valor Líquido a Receber
                    </span>
                    <strong className="text-base font-black text-emerald-300">
                      R$ {netAmount.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
                    </strong>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>

        {/* RODAPÉ COM AÇÕES */}
        {!successInvoice && (
          <div className="sticky bottom-0 bg-white border-t border-slate-200 p-4 px-6 flex items-center justify-between gap-3 shadow-lg">
            <button
              type="button"
              onClick={onClose}
              disabled={isSubmitting}
              className="px-4 py-2.5 rounded-xl border border-slate-200 text-slate-600 text-xs font-bold hover:bg-slate-50 transition-all cursor-pointer"
            >
              Cancelar
            </button>

            <button
              type="button"
              onClick={handleTransmit}
              disabled={isSubmitting}
              className="px-6 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:scale-95 text-white text-xs font-bold shadow-md shadow-emerald-600/20 transition-all flex items-center gap-2 cursor-pointer disabled:opacity-50"
            >
              {isSubmitting ? (
                <>
                  <span className="animate-spin text-sm">⏳</span>
                  <span>{transmissionStep || "Transmitindo para a Sefin Nacional..."}</span>
                </>
              ) : (
                <>
                  <span>🚀</span>
                  <span>{initialData?.substitution ? "Emitir nota substituta" : "Emitir NFS-e"}</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
