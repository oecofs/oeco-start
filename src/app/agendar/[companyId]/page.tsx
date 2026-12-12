"use client";

import React, { useState, useEffect, useMemo } from "react";
import { BeautyProfessional, BeautyService, BeautyScheduleSettings } from "@/types/beauty";

interface PublicBookingPageProps {
  params: { companyId: string };
}

type WizardStep = "phone" | "service" | "professional" | "datetime" | "review" | "success";

export default function PublicBookingPage({ params }: PublicBookingPageProps) {
  const { companyId } = params;

  // Estados Globais de Dados da Empresa
  const [company, setCompany] = useState<{ id: string; name: string; logo_url?: string } | null>(null);
  const [services, setServices] = useState<BeautyService[]>([]);
  const [professionals, setProfessionals] = useState<BeautyProfessional[]>([]);
  const [scheduleSettings, setScheduleSettings] = useState<BeautyScheduleSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Etapa Atual do Wizard
  const [step, setStep] = useState<WizardStep>("phone");

  // ETAPA 1: Identificação (WhatsApp & Nome)
  const [phone, setPhone] = useState("");
  const [customerName, setCustomerName] = useState("");
  const [hasRememberedPhone, setHasRememberedPhone] = useState(false);
  const [isNewCustomer, setIsNewCustomer] = useState(false);
  // Modo balcão: aberto pela equipe (CRM) já com o cliente preenchido; não grava a memória do navegador
  const [assisted, setAssisted] = useState(false);
  const [smartSuggestion, setSmartSuggestion] = useState<any>(null);

  // ETAPA 2: Procedimento / Serviço
  const [selectedServiceId, setSelectedServiceId] = useState<string>("");

  // ETAPA 3: Profissional
  const [selectedProfessionalId, setSelectedProfessionalId] = useState<string>("");

  // ETAPA 4: Data e Horário
  const [selectedDate, setSelectedDate] = useState<string>(() => {
    return new Date().toISOString().split("T")[0];
  });
  const [selectedTime, setSelectedTime] = useState<string>("");
  const [availableSlots, setAvailableSlots] = useState<string[]>([]);
  const [loadingSlots, setLoadingSlots] = useState(false);
  const [isDayOff, setIsDayOff] = useState(false);

  // ETAPA 5 & Sucesso: Confirmação
  const [submitting, setSubmitting] = useState(false);
  const [confirmationData, setConfirmationData] = useState<any>(null);

  // 1. CARREGAMENTO INICIAL: Empresa e Memória Local
  useEffect(() => {
    async function loadInitialData() {
      try {
        setLoading(true);
        setError(null);

        // Modo balcão (?balcao=1&tel=...&nome=...): a equipe agenda para o cliente
        const urlParams = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
        const qTel = (urlParams?.get("tel") || "").replace(/\D/g, "");
        const isAssisted = urlParams?.get("balcao") === "1";
        setAssisted(isAssisted);

        // Verifica memória local no navegador (ignorada no modo balcão)
        let localPhone =
          typeof window !== "undefined" && !isAssisted ? localStorage.getItem("oeco_beauty_client_phone") || "" : "";
        let localName =
          typeof window !== "undefined" && !isAssisted ? localStorage.getItem("oeco_beauty_client_name") || "" : "";

        if (isAssisted) {
          localPhone = qTel ? formatPhone(qTel) : "";
          localName = urlParams?.get("nome") || "";
          setPhone(localPhone);
          setCustomerName(localName);
          setHasRememberedPhone(false);
          if (localName) setIsNewCustomer(true); // mostra o nome já preenchido no 1º passo
        } else if (localPhone) {
          setPhone(localPhone);
          setCustomerName(localName);
          setHasRememberedPhone(true);
        }

        // Busca dados públicos do salão
        const url = localPhone
          ? `/api/public/schedule/${companyId}?phone=${encodeURIComponent(localPhone)}`
          : `/api/public/schedule/${companyId}`;

        const res = await fetch(url);
        const data = await res.json();

        if (data.error && data.error !== "EMPRESA_NAO_ENCONTRADA") {
          throw new Error(data.error);
        }

        setCompany(data.company || null);
        const activeServs = data.services || [];
        const activeProfs = data.professionals || [];

        setServices(activeServs);
        setProfessionals(activeProfs);
        if (data.scheduleSettings) {
          setScheduleSettings(data.scheduleSettings);
        }

        // Lê parâmetros da URL para pré-seleção direta (ex: links compartilhados no WhatsApp/Instagram)
        if (typeof window !== "undefined") {
          const params = new URLSearchParams(window.location.search);
          const qDate = params.get("data") || params.get("date");
          const qProf = params.get("prof") || params.get("profissional");
          const qServ = params.get("serv") || params.get("servico");

          if (qDate) setSelectedDate(qDate);
          if (qProf && activeProfs.some((p: any) => p.id === qProf)) {
            setSelectedProfessionalId(qProf);
          }
          if (qServ && activeServs.some((s: any) => s.id === qServ)) {
            setSelectedServiceId(qServ);
          }
        }

        if (data.customer) {
          setCustomerName(data.customer.name);
          if (typeof window !== "undefined" && !isAssisted) {
            localStorage.setItem("oeco_beauty_client_name", data.customer.name);
          }
        }

        if (data.smartSuggestion) {
          setSmartSuggestion(data.smartSuggestion);
        }

        // Pré-seleciona primeiro serviço e profissional se houver apenas um e não tiver sido setado via URL
        if (activeServs.length === 1) {
          setSelectedServiceId((prev) => prev || activeServs[0].id);
        }
        if (activeProfs.length === 1) {
          setSelectedProfessionalId((prev) => prev || activeProfs[0].id);
        }
      } catch (err: any) {
        console.error("Erro ao carregar dados do salão:", err);
        setError("Não foi possível carregar as informações do salão.");
      } finally {
        setLoading(false);
      }
    }

    loadInitialData();
  }, [companyId]);

  // Formatação de Telefone (99) 99999-9999
  function formatPhone(val: string) {
    const raw = val.replace(/\D/g, "").slice(0, 11);
    if (raw.length <= 2) return raw;
    if (raw.length <= 7) return `(${raw.slice(0, 2)}) ${raw.slice(2)}`;
    return `(${raw.slice(0, 2)}) ${raw.slice(2, 7)}-${raw.slice(7)}`;
  }

  // SUBMETER ETAPA 1 (WhatsApp)
  async function handlePhoneSubmit(e: React.FormEvent) {
    e.preventDefault();
    const cleanPhone = phone.replace(/\D/g, "");
    if (cleanPhone.length < 10) {
      alert("Por favor, informe um número de WhatsApp válido com DDD.");
      return;
    }

    // Se já informou o nome (caso seja novo cliente) ou já tem na memória
    if (isNewCustomer && !customerName.trim()) {
      alert("Por favor, digite seu nome completo.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetch(`/api/public/schedule/${companyId}?phone=${encodeURIComponent(phone)}`);
      const data = await res.json();

      if (data.customer) {
        setCustomerName(data.customer.name);
        if (typeof window !== "undefined" && !assisted) {
          localStorage.setItem("oeco_beauty_client_phone", phone);
          localStorage.setItem("oeco_beauty_client_name", data.customer.name);
        }
        if (data.smartSuggestion) {
          setSmartSuggestion(data.smartSuggestion);
        }
        setStep("service");
      } else {
        // Cliente ainda não cadastrado no banco: se já digitou o nome, avança
        if (customerName.trim()) {
          if (typeof window !== "undefined" && !assisted) {
            localStorage.setItem("oeco_beauty_client_phone", phone);
            localStorage.setItem("oeco_beauty_client_name", customerName.trim());
          }
          setStep("service");
        } else {
          // Solicita o nome
          setIsNewCustomer(true);
        }
      }
    } catch (err) {
      // Avança mesmo com erro de rede na identificação
      setStep("service");
    } finally {
      setLoading(false);
    }
  }

  // Continuar com o número salvo na memória
  function handleContinueWithSavedPhone() {
    if (typeof window !== "undefined" && !assisted) {
      localStorage.setItem("oeco_beauty_client_phone", phone);
      localStorage.setItem("oeco_beauty_client_name", customerName);
    }
    setStep("service");
  }

  // Trocar de número (Limpar memória)
  function handleUseAnotherPhone() {
    if (typeof window !== "undefined") {
      localStorage.removeItem("oeco_beauty_client_phone");
      localStorage.removeItem("oeco_beauty_client_name");
    }
    setPhone("");
    setCustomerName("");
    setHasRememberedPhone(false);
    setIsNewCustomer(false);
    setSmartSuggestion(null);
  }

  // Itens Selecionados Ativos
  const activeService = useMemo(
    () => services.find((s) => s.id === selectedServiceId) || null,
    [services, selectedServiceId]
  );

  const activeProf = useMemo(
    () => professionals.find((p) => p.id === selectedProfessionalId) || null,
    [professionals, selectedProfessionalId]
  );

  // Carrossel de Datas Dinâmico Conforme Modo de Abertura da Agenda
  const dateOptions = useMemo(() => {
    const list: { iso: string; label: string; sub: string }[] = [];
    const today = new Date();
    
    // Data de hoje em YYYY-MM-DD
    const yToday = today.getFullYear();
    const mToday = String(today.getMonth() + 1).padStart(2, "0");
    const dToday = String(today.getDate()).padStart(2, "0");
    const todayIso = `${yToday}-${mToday}-${dToday}`;

    const mode = scheduleSettings?.availability_mode || "unlimited";

    // MODO 1: Datas Pontuais / Específicas
    if (mode === "specific_dates") {
      const allowed = (scheduleSettings?.allowed_specific_dates || [])
        .filter((d) => d >= todayIso)
        .sort();

      allowed.forEach((dateStr) => {
        const [y, m, d] = dateStr.split("-").map(Number);
        const dateObj = new Date(y, m - 1, d);
        const isToday = dateStr === todayIso;

        const tomorrow = new Date(today);
        tomorrow.setDate(today.getDate() + 1);
        const isTomorrow =
          dateObj.getDate() === tomorrow.getDate() &&
          dateObj.getMonth() === tomorrow.getMonth() &&
          dateObj.getFullYear() === tomorrow.getFullYear();

        const dayOfWeek = dateObj.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
        const dayNum = dateObj.getDate();
        const monthStr = dateObj.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");

        list.push({
          iso: dateStr,
          label: isToday ? "Hoje" : isTomorrow ? "Amanhã" : dayOfWeek,
          sub: `${dayNum} ${monthStr}`,
        });
      });

      return list;
    }

    // MODO 2: Outros Modos Contínuos
    let totalDays = 14;
    if (mode === "today_only") {
      totalDays = 1;
    } else if (mode === "current_week") {
      // De hoje até o Domingo da semana atual
      const dayOfWeekNum = today.getDay(); // 0 = Domingo, 1 = Segunda ... 6 = Sábado
      totalDays = dayOfWeekNum === 0 ? 1 : 7 - dayOfWeekNum + 1;
    } else if (mode === "custom_days") {
      totalDays = Math.max(1, scheduleSettings?.max_days_ahead || 7);
    } else {
      totalDays = Math.max(1, scheduleSettings?.max_days_ahead || 14);
    }

    for (let i = 0; i < totalDays; i++) {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      const y = d.getFullYear();
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      const iso = `${y}-${m}-${day}`;
      const dayOfWeek = d.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
      const dayNum = d.getDate();
      const monthStr = d.toLocaleDateString("pt-BR", { month: "short" }).replace(".", "");

      list.push({
        iso,
        label: i === 0 ? "Hoje" : i === 1 ? "Amanhã" : dayOfWeek,
        sub: `${dayNum} ${monthStr}`,
      });
    }

    return list;
  }, [scheduleSettings]);

  // Se a data selecionada anteriormente não estiver mais nas opções válidas, ajusta para a primeira
  useEffect(() => {
    if (dateOptions.length > 0) {
      const isSelectedValid = dateOptions.some((d) => d.iso === selectedDate);
      if (!isSelectedValid) {
        setSelectedDate(dateOptions[0].iso);
      }
    }
  }, [dateOptions, selectedDate]);

  // 2. CONSULTA DE SLOTS DA ETAPA 4 (Ao trocar data ou profissional)
  useEffect(() => {
    async function fetchSlots() {
      // Só busca na etapa de data/horário. Na revisão NÃO busca de novo: isso apagava o horário escolhido
      // e a confirmação chegava sem horário ("Todos os campos obrigatórios devem ser preenchidos").
      if (step !== "datetime") return;
      if (!companyId || !selectedProfessionalId || !selectedDate || !activeService) return;

      setLoadingSlots(true);
      setIsDayOff(false);

      try {
        const duration = activeService.duration_minutes || 30;
        const res = await fetch(
          `/api/public/schedule/slots?companyId=${companyId}&professionalId=${selectedProfessionalId}&date=${selectedDate}&duration=${duration}`
        );
        const data = await res.json();

        if (data.dayAgenda && !data.dayAgenda.isOpen) {
          setIsDayOff(true);
          setAvailableSlots([]);
          setSelectedTime("");
        } else {
          const slots: string[] = data.slots || [];
          setAvailableSlots(slots);
          // Mantém o horário escolhido se ele continua livre (ex.: voltou da revisão); senão limpa
          setSelectedTime((prev) => (prev && slots.includes(prev) ? prev : ""));
        }
      } catch (err) {
        console.error("Erro ao buscar slots:", err);
        setAvailableSlots([]);
        setSelectedTime("");
      } finally {
        setLoadingSlots(false);
      }
    }

    fetchSlots();
  }, [step, companyId, selectedProfessionalId, selectedDate, activeService]);

  // Agrupamento dos Horários Livres por Turnos (Manhã / Tarde / Noite)
  const groupedSlots = useMemo(() => {
    const morning: string[] = [];
    const afternoon: string[] = [];
    const evening: string[] = [];

    availableSlots.forEach((timeStr) => {
      const hour = parseInt(timeStr.split(":")[0], 10);
      if (hour < 12) {
        morning.push(timeStr);
      } else if (hour < 18) {
        afternoon.push(timeStr);
      } else {
        evening.push(timeStr);
      }
    });

    return { morning, afternoon, evening };
  }, [availableSlots]);

  // Cálculo da Hora Prevista de Término
  const calculatedEndTime = useMemo(() => {
    if (!selectedTime || !activeService) return "";
    const [h, m] = selectedTime.split(":").map(Number);
    const dateObj = new Date();
    dateObj.setHours(h, m + (activeService.duration_minutes || 30), 0);
    return dateObj.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
  }, [selectedTime, activeService]);

  // 3. CONFIRMAÇÃO DO AGENDAMENTO (RPC Atômica)
  async function handleConfirmBooking() {
    setSubmitting(true);
    setError(null);

    try {
      const res = await fetch("/api/public/schedule/confirm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          companyId,
          professionalId: selectedProfessionalId,
          serviceId: selectedServiceId,
          date: selectedDate,
          time: selectedTime,
          customerName: customerName.trim(),
          customerPhone: phone.trim(),
        }),
      });

      const data = await res.json();
      if (!res.ok || data.error) {
        throw new Error(data.error || "Falha ao gravar agendamento.");
      }

      setConfirmationData(data);
      setStep("success");
    } catch (err: any) {
      console.error("Erro na confirmação:", err);
      alert(err.message || "Erro ao processar agendamento. Tente outro horário.");
    } finally {
      setSubmitting(false);
    }
  }

  // ========================================================
  // RENDERIZAÇÃO: LOADING / ERRO INICIAL
  // ========================================================
  if (loading && !company) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-4">
        <div className="w-10 h-10 border-4 border-primary/20 border-t-primary rounded-full animate-spin mb-3" />
        <p className="text-xs font-bold text-gray-500">Abrindo agendamento online...</p>
      </div>
    );
  }

  if (error && !company) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="bg-white p-8 rounded-3xl shadow-sm border border-gray-200 text-center max-w-sm">
          <div className="text-4xl mb-3">⚠️</div>
          <h2 className="text-sm font-bold text-gray-900 mb-1">Salão Não Encontrado</h2>
          <p className="text-xs text-gray-500">{error}</p>
        </div>
      </div>
    );
  }

  // ========================================================
  // RENDERIZAÇÃO: SUCESSO FINAL
  // ========================================================
  if (step === "success" && confirmationData) {
    return (
      <div className="min-h-screen bg-slate-50 py-10 px-4 flex flex-col items-center justify-center">
        <div className="bg-white rounded-3xl shadow-xl border border-gray-200/80 p-6 sm:p-8 max-w-md w-full text-center space-y-6">
          <div className="w-16 h-16 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center text-3xl mx-auto shadow-inner">
            ✓
          </div>

          <div>
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 bg-emerald-50 px-3 py-1 rounded-full">
              Agendamento Confirmado!
            </span>
            <h1 className="text-xl font-extrabold text-gray-900 mt-2">
              Tudo pronto, {customerName.split(" ")[0]}!
            </h1>
            <p className="text-xs text-gray-500 mt-1">
              Seu horário foi reservado com sucesso no <strong>{company?.name}</strong>.
            </p>
          </div>

          {/* Ticket de Resumo */}
          <div className="bg-slate-50 border border-gray-200/80 rounded-2xl p-4 text-xs text-left space-y-2.5">
            <div className="flex justify-between items-center pb-2 border-b border-gray-200">
              <span className="text-gray-500">Procedimento:</span>
              <strong className="text-gray-900 font-bold">
                {confirmationData.service_name || activeService?.name}
              </strong>
            </div>

            <div className="flex justify-between items-center pb-2 border-b border-gray-200">
              <span className="text-gray-500">Profissional:</span>
              <span className="font-semibold text-gray-900 flex items-center gap-1.5">
                <span
                  className="w-2.5 h-2.5 rounded-full inline-block"
                  style={{ backgroundColor: activeProf?.color || "#4f46e5" }}
                />
                {activeProf?.name}
              </span>
            </div>

            <div className="flex justify-between items-center pb-2 border-b border-gray-200">
              <span className="text-gray-500">Data e Horário:</span>
              <span className="font-bold text-emerald-700 font-mono">
                {new Date(selectedDate + "T00:00:00").toLocaleDateString("pt-BR")} às {selectedTime}{" "}
                {calculatedEndTime && `(até ${calculatedEndTime})`}
              </span>
            </div>

            <div className="flex justify-between items-center pt-1 text-gray-900">
              <span className="font-semibold text-gray-500">Valor Estimado:</span>
              <strong className="text-sm font-extrabold text-gray-900">
                R$ {Number(confirmationData.price || activeService?.price || 0).toFixed(2)}
              </strong>
            </div>
          </div>

          {/* Botão de WhatsApp */}
          <a
            href={`https://wa.me/?text=${encodeURIComponent(
              `Olá! Confirmei meu agendamento no ${company?.name}:\n\n` +
                `👤 Nome: ${customerName}\n` +
                `✨ Procedimento: ${activeService?.name}\n` +
                `✂️ Profissional: ${activeProf?.name}\n` +
                `📅 Data: ${new Date(selectedDate + "T00:00:00").toLocaleDateString("pt-BR")} às ${selectedTime}\n\n` +
                `Nos vemos lá!`
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="w-full py-3.5 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-2xl shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
          >
            <span>💬</span>
            <span>Enviar Confirmação no WhatsApp</span>
          </a>

          <button
            type="button"
            onClick={() => {
              setStep("service");
              setSelectedTime("");
            }}
            className="text-xs font-semibold text-gray-500 hover:text-gray-800 underline block mx-auto cursor-pointer"
          >
            Fazer outro agendamento
          </button>
        </div>
      </div>
    );
  }

  // ========================================================
  // WIZARD PASSO A PASSO
  // ========================================================
  return (
    <div className="min-h-screen bg-slate-50 text-gray-900 flex flex-col">
      {/* 1. TOPO COM NOME DO SALÃO E BARRA DE PROGRESSO */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-30 shadow-2xs">
        <div className="max-w-md mx-auto px-4 py-3 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            {company?.logo_url ? (
              <img
                src={company.logo_url}
                alt={company.name}
                className="w-9 h-9 rounded-xl object-cover border border-gray-200"
              />
            ) : (
              <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary font-black flex items-center justify-center text-sm">
                ✂️
              </div>
            )}
            <div>
              <h1 className="text-sm font-bold text-gray-900 leading-tight">
                {company?.name || "Salão de Beleza"}
              </h1>
              <p className="text-[11px] text-gray-400">Agendamento Online</p>
            </div>
          </div>

          {step !== "phone" && customerName && (
            <div className="text-right">
              <span className="text-[11px] font-bold text-gray-700 block truncate max-w-[130px]">
                👤 {customerName.split(" ")[0]}
              </span>
              <button
                type="button"
                onClick={handleUseAnotherPhone}
                className="text-[10px] text-primary hover:underline cursor-pointer"
              >
                Trocar número
              </button>
            </div>
          )}
        </div>

        {/* Indicador de Passos */}
        {step !== "phone" && step !== "success" && (
          <div className="max-w-md mx-auto px-4 pb-2.5 flex items-center justify-between gap-1 text-[11px] text-gray-400 font-semibold">
            <div className={`h-1 flex-1 rounded-full ${step === "service" || step === "professional" || step === "datetime" || step === "review" ? "bg-primary" : "bg-gray-200"}`} />
            <div className={`h-1 flex-1 rounded-full ${step === "professional" || step === "datetime" || step === "review" ? "bg-primary" : "bg-gray-200"}`} />
            <div className={`h-1 flex-1 rounded-full ${step === "datetime" || step === "review" ? "bg-primary" : "bg-gray-200"}`} />
            <div className={`h-1 flex-1 rounded-full ${step === "review" ? "bg-primary" : "bg-gray-200"}`} />
          </div>
        )}
      </header>

      {/* 2. CORPO DO PASSO ATIVO */}
      <main className="max-w-md w-full mx-auto px-4 py-6 flex-1 flex flex-col justify-between">
        {/* ============================================================ */}
        {/* PASSO 1: IDENTIFICAÇÃO POR WHATSAPP                          */}
        {/* ============================================================ */}
        {step === "phone" && (
          <div className="space-y-6 animate-in fade-in">
            {hasRememberedPhone && customerName ? (
              /* CARD DE CLIENTE RECONHECIDO PELA MEMÓRIA LOCAL */
              <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm text-center space-y-4">
                <div className="w-14 h-14 bg-primary/10 text-primary rounded-2xl flex items-center justify-center text-2xl mx-auto">
                  👋
                </div>
                <div>
                  <h2 className="text-base font-extrabold text-gray-900">
                    Que bom te ver de novo!
                  </h2>
                  <p className="text-xs text-gray-500 mt-1">
                    Deseja agendar usando seus dados salvos?
                  </p>
                </div>

                <div className="bg-slate-50 border border-gray-200 rounded-2xl p-3 text-xs">
                  <strong className="block text-gray-900 text-sm font-bold">
                    {customerName}
                  </strong>
                  <span className="text-gray-500 font-mono">{phone}</span>
                </div>

                {/* Sugestão Inteligente (One-Click) se houver */}
                {smartSuggestion && (
                  <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-left">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-800 bg-emerald-200/60 px-2 py-0.5 rounded-full inline-block mb-1">
                      ⚡ Seu Procedimento Habitual
                    </span>
                    <p className="text-xs font-bold text-gray-900">
                      {smartSuggestion.serviceName} com {smartSuggestion.professionalName}
                    </p>
                  </div>
                )}

                <button
                  type="button"
                  onClick={handleContinueWithSavedPhone}
                  className="w-full py-3.5 bg-primary hover:bg-primary-dark text-white font-bold text-xs rounded-2xl shadow-xs transition-all cursor-pointer flex items-center justify-center gap-2"
                >
                  <span>Continuar como {customerName.split(" ")[0]}</span>
                  <span>→</span>
                </button>

                <button
                  type="button"
                  onClick={handleUseAnotherPhone}
                  className="text-xs font-semibold text-gray-400 hover:text-gray-700 underline block mx-auto cursor-pointer"
                >
                  Entrar com outro número
                </button>
              </div>
            ) : (
              /* FORMULÁRIO DE ENTRADA DO WHATSAPP */
              <div className="bg-white rounded-3xl p-6 sm:p-7 border border-gray-200 shadow-sm space-y-5">
                <div className="text-center">
                  <div className="w-12 h-12 bg-emerald-50 text-emerald-600 rounded-2xl flex items-center justify-center text-2xl mx-auto mb-2 shadow-2xs">
                    📱
                  </div>
                  <h2 className="text-base font-extrabold text-gray-900">
                    Informe seu WhatsApp
                  </h2>
                  <p className="text-xs text-gray-500 mt-1">
                    Para identificarmos você e confirmarmos seu agendamento.
                  </p>
                </div>

                <form onSubmit={handlePhoneSubmit} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold text-gray-700 mb-1">
                      Número do WhatsApp *
                    </label>
                    <input
                      type="tel"
                      required
                      autoFocus
                      placeholder="(99) 99999-9999"
                      value={phone}
                      onChange={(e) => setPhone(formatPhone(e.target.value))}
                      className="w-full px-4 py-3 text-sm border border-gray-300 rounded-2xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-mono font-bold text-center text-gray-900"
                    />
                  </div>

                  {isNewCustomer && (
                    <div className="animate-in fade-in">
                      <label className="block text-xs font-bold text-gray-700 mb-1">
                        Seu Nome Completo *
                      </label>
                      <input
                        type="text"
                        required
                        placeholder="Ex: Matheus Marques"
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        className="w-full px-4 py-3 text-sm border border-gray-300 rounded-2xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-semibold text-gray-900"
                      />
                      <span className="text-[10px] text-gray-400 mt-1 block">
                        Primeira vez aqui? Guardaremos na memória para suas próximas visitas!
                      </span>
                    </div>
                  )}

                  <button
                    type="submit"
                    className="w-full py-3.5 bg-primary hover:bg-primary-dark text-white font-bold text-xs rounded-2xl shadow-xs transition-all cursor-pointer flex items-center justify-center gap-2"
                  >
                    <span>{isNewCustomer ? "Continuar para Serviços" : "Avançar"}</span>
                    <span>→</span>
                  </button>
                </form>
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* PASSO 2: ESCOLHA DO PROCEDIMENTO / SERVIÇO                   */}
        {/* ============================================================ */}
        {step === "service" && (
          <div className="space-y-4 animate-in fade-in">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                  Etapa 1 de 3
                </span>
                <h2 className="text-base font-extrabold text-gray-900">
                  O que você deseja fazer?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setStep("phone")}
                className="text-xs text-gray-400 hover:text-gray-700 underline font-semibold cursor-pointer"
              >
                Voltar
              </button>
            </div>

            <div className="space-y-2.5">
              {services.map((service) => {
                const isSelected = selectedServiceId === service.id;
                return (
                  <button
                    key={service.id}
                    type="button"
                    onClick={() => {
                      setSelectedServiceId(service.id);
                      setStep("professional");
                    }}
                    className={`w-full text-left p-4 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                      isSelected
                        ? "bg-primary/5 border-primary ring-2 ring-primary/20 shadow-xs"
                        : "bg-white border-gray-200 hover:border-gray-300 shadow-2xs"
                    }`}
                  >
                    <div className="space-y-0.5">
                      <strong className="text-sm font-bold text-gray-900 block">
                        {service.name}
                      </strong>
                      <div className="flex items-center gap-2 text-[11px] text-gray-500">
                        <span>⏱️ {service.duration_minutes} min</span>
                        {service.category && (
                          <>
                            <span>•</span>
                            <span className="text-gray-400">{service.category}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <strong className="text-sm font-extrabold text-gray-900 block">
                        R$ {Number(service.price).toFixed(2)}
                      </strong>
                      <span className="text-[10px] font-bold text-primary">
                        Escolher →
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* PASSO 3: ESCOLHA DO PROFISSIONAL                             */}
        {/* ============================================================ */}
        {step === "professional" && (
          <div className="space-y-4 animate-in fade-in">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                  Etapa 2 de 3
                </span>
                <h2 className="text-base font-extrabold text-gray-900">
                  Com quem prefere ser atendido?
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setStep("service")}
                className="text-xs text-gray-400 hover:text-gray-700 underline font-semibold cursor-pointer"
              >
                Voltar
              </button>
            </div>

            <div className="space-y-2.5">
              {professionals.map((prof) => {
                const isSelected = selectedProfessionalId === prof.id;
                const profColor = prof.color || "#4f46e5";
                return (
                  <button
                    key={prof.id}
                    type="button"
                    onClick={() => {
                      setSelectedProfessionalId(prof.id);
                      setStep("datetime");
                    }}
                    className={`w-full text-left p-3.5 rounded-2xl border transition-all cursor-pointer flex items-center justify-between gap-3 ${
                      isSelected
                        ? "bg-primary/5 border-primary ring-2 ring-primary/20 shadow-xs"
                        : "bg-white border-gray-200 hover:border-gray-300 shadow-2xs"
                    }`}
                  >
                    <div className="flex items-center gap-3">
                      <div
                        className="w-10 h-10 rounded-2xl text-white flex items-center justify-center text-xs font-extrabold shrink-0 shadow-2xs"
                        style={{ backgroundColor: profColor }}
                      >
                        {prof.name.slice(0, 2).toUpperCase()}
                      </div>
                      <div>
                        <strong className="text-sm font-bold text-gray-900 block">
                          {prof.name}
                        </strong>
                        <span className="text-[11px] text-gray-400">Profissional Parceiro</span>
                      </div>
                    </div>

                    <span className="text-[11px] font-bold text-primary">
                      Escolher →
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* ============================================================ */}
        {/* PASSO 4: ESCOLHA DE DATA E HORÁRIO (TURNOS INTUITIVOS)       */}
        {/* ============================================================ */}
        {step === "datetime" && (
          <div className="space-y-5 animate-in fade-in pb-16">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                  Etapa 3 de 3
                </span>
                <h2 className="text-base font-extrabold text-gray-900">
                  Escolha o Dia e Horário
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setStep("professional")}
                className="text-xs text-gray-400 hover:text-gray-700 underline font-semibold cursor-pointer"
              >
                Voltar
              </button>
            </div>

            {/* Banner de Modo de Abertura da Agenda */}
            {scheduleSettings?.availability_mode === "today_only" && (
              <div className="bg-amber-500/10 border border-amber-500/30 text-amber-900 px-3.5 py-2 rounded-xl text-xs flex items-center gap-2">
                <span className="text-base">⚡</span>
                <div>
                  <strong className="font-bold">Agenda Relâmpago:</strong> Apenas horários de hoje liberados!
                </div>
              </div>
            )}
            {scheduleSettings?.availability_mode === "current_week" && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 text-emerald-900 px-3.5 py-2 rounded-xl text-xs flex items-center gap-2">
                <span className="text-base">📅</span>
                <div>
                  <strong className="font-bold">Agenda da Semana:</strong> Vagas abertas até o fim desta semana.
                </div>
              </div>
            )}
            {scheduleSettings?.availability_mode === "specific_dates" && (
              <div className="bg-purple-500/10 border border-purple-500/30 text-purple-900 px-3.5 py-2 rounded-xl text-xs flex items-center gap-2">
                <span className="text-base">⭐</span>
                <div>
                  <strong className="font-bold">Datas Exclusivas:</strong> Apenas datas especiais liberadas pela equipe.
                </div>
              </div>
            )}

            {/* 1. Carrossel de Dias */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500 block">
                1. Selecione o Dia:
              </span>
              {dateOptions.length === 0 ? (
                <div className="bg-gray-50 border border-gray-200 rounded-2xl p-6 text-center text-xs text-gray-600 space-y-2">
                  <span className="text-2xl block">🔒</span>
                  <strong className="text-gray-900 font-bold block">
                    Nenhuma data disponível no momento
                  </strong>
                  <p className="text-[11px] text-gray-500">
                    Novas datas e horários de agendamento serão liberados em breve. Fique atento às nossas redes ou entre em contato direto pelo WhatsApp!
                  </p>
                </div>
              ) : (
                <div className="flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
                  {dateOptions.map((item) => {
                    const isSelected = selectedDate === item.iso;
                    return (
                      <button
                        key={item.iso}
                        type="button"
                        onClick={() => setSelectedDate(item.iso)}
                        className={`shrink-0 w-18 py-2.5 px-2 rounded-2xl border text-center transition-all cursor-pointer flex flex-col items-center justify-center ${
                          isSelected
                            ? "bg-primary text-white border-primary shadow-sm scale-102 font-bold"
                            : "bg-white text-gray-700 border-gray-200 hover:border-gray-300 shadow-2xs"
                        }`}
                      >
                        <span className={`text-[10px] uppercase font-bold ${isSelected ? "text-white/80" : "text-gray-400"}`}>
                          {item.label}
                        </span>
                        <span className="text-sm font-extrabold mt-0.5">
                          {item.sub.split(" ")[0]}
                        </span>
                        <span className={`text-[9px] uppercase font-semibold ${isSelected ? "text-white/80" : "text-gray-500"}`}>
                          {item.sub.split(" ")[1]}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* 2. Horários Livres Organizados por Períodos (Manhã / Tarde / Noite) */}
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-gray-500">
                  2. Horários Livres com {activeProf?.name?.split(" ")[0]}:
                </span>
                {activeService && (
                  <span className="text-[10px] font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                    Tempo: {activeService.duration_minutes} min
                  </span>
                )}
              </div>

              {loadingSlots ? (
                <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center">
                  <div className="w-6 h-6 border-3 border-primary/20 border-t-primary rounded-full animate-spin mx-auto mb-2" />
                  <p className="text-xs text-gray-400 font-semibold">Consultando horários livres...</p>
                </div>
              ) : isDayOff ? (
                <div className="bg-amber-50 border border-amber-200 rounded-2xl p-6 text-center text-xs text-amber-900">
                  <span className="text-2xl mb-1 block">🌴</span>
                  <strong>Profissional de Folga</strong>
                  <p className="text-[11px] text-amber-700 mt-1">
                    {activeProf?.name} não tem expediente neste dia. Escolha outra data no carrossel acima!
                  </p>
                </div>
              ) : availableSlots.length === 0 ? (
                <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-6 text-center text-xs text-amber-900">
                  <span className="text-xl mb-1 block">📅</span>
                  <strong>Nenhum horário livre nesta data.</strong>
                  <p className="text-[11px] text-amber-700 mt-1">
                    A agenda já está lotada neste dia. Escolha outra data acima!
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {/* Período da Manhã */}
                  {groupedSlots.morning.length > 0 && (
                    <div className="bg-white rounded-2xl p-3.5 border border-gray-200/80 shadow-2xs space-y-2">
                      <span className="text-[11px] font-bold text-amber-700 flex items-center gap-1.5">
                        <span>🌅</span>
                        <span>Manhã (até 12:00)</span>
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        {groupedSlots.morning.map((t) => {
                          const isSelected = selectedTime === t;
                          return (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setSelectedTime(t)}
                              className={`py-2 px-3 rounded-xl border text-xs font-mono font-bold transition-all cursor-pointer text-center ${
                                isSelected
                                  ? "bg-emerald-600 text-white border-emerald-600 shadow-md ring-2 ring-emerald-300 scale-102"
                                  : "bg-slate-50 text-gray-800 border-gray-200 hover:border-emerald-400 hover:bg-emerald-50/40"
                              }`}
                            >
                              {t}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Período da Tarde */}
                  {groupedSlots.afternoon.length > 0 && (
                    <div className="bg-white rounded-2xl p-3.5 border border-gray-200/80 shadow-2xs space-y-2">
                      <span className="text-[11px] font-bold text-orange-700 flex items-center gap-1.5">
                        <span>☀️</span>
                        <span>Tarde (12:00 às 18:00)</span>
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        {groupedSlots.afternoon.map((t) => {
                          const isSelected = selectedTime === t;
                          return (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setSelectedTime(t)}
                              className={`py-2 px-3 rounded-xl border text-xs font-mono font-bold transition-all cursor-pointer text-center ${
                                isSelected
                                  ? "bg-emerald-600 text-white border-emerald-600 shadow-md ring-2 ring-emerald-300 scale-102"
                                  : "bg-slate-50 text-gray-800 border-gray-200 hover:border-emerald-400 hover:bg-emerald-50/40"
                              }`}
                            >
                              {t}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Período da Noite */}
                  {groupedSlots.evening.length > 0 && (
                    <div className="bg-white rounded-2xl p-3.5 border border-gray-200/80 shadow-2xs space-y-2">
                      <span className="text-[11px] font-bold text-indigo-700 flex items-center gap-1.5">
                        <span>🌙</span>
                        <span>Noite (após 18:00)</span>
                      </span>
                      <div className="grid grid-cols-3 gap-2">
                        {groupedSlots.evening.map((t) => {
                          const isSelected = selectedTime === t;
                          return (
                            <button
                              key={t}
                              type="button"
                              onClick={() => setSelectedTime(t)}
                              className={`py-2 px-3 rounded-xl border text-xs font-mono font-bold transition-all cursor-pointer text-center ${
                                isSelected
                                  ? "bg-emerald-600 text-white border-emerald-600 shadow-md ring-2 ring-emerald-300 scale-102"
                                  : "bg-slate-50 text-gray-800 border-gray-200 hover:border-emerald-400 hover:bg-emerald-50/40"
                              }`}
                            >
                              {t}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Aviso transparente de término do procedimento */}
            {selectedTime && calculatedEndTime && (
              <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-3 text-xs text-emerald-900 flex items-center justify-between">
                <span>⏱️ Atendimento: <strong>{selectedTime} às {calculatedEndTime}</strong></span>
                <span className="text-[11px] font-bold text-emerald-700">✓ Confirmado</span>
              </div>
            )}

            {/* Botão Avançar para Resumo */}
            {selectedTime && (
              <div className="fixed bottom-0 left-0 right-0 bg-white/95 backdrop-blur-md border-t border-gray-200 p-3.5 z-40 shadow-lg">
                <div className="max-w-md mx-auto flex items-center justify-between gap-3">
                  <div>
                    <span className="text-[11px] text-gray-400 block">{activeService?.name}</span>
                    <strong className="text-xs text-gray-900 font-extrabold">
                      {selectedTime} às {calculatedEndTime}
                    </strong>
                  </div>
                  <button
                    type="button"
                    onClick={() => setStep("review")}
                    className="px-5 py-3 bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs rounded-xl shadow-xs transition-all flex items-center gap-2 cursor-pointer"
                  >
                    <span>Avançar</span>
                    <span>→</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================ */}
        {/* PASSO 5: REVISÃO & CONFIRMAÇÃO (TICKET RESUMO)               */}
        {/* ============================================================ */}
        {step === "review" && (
          <div className="space-y-6 animate-in fade-in pb-10">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-primary">
                  Confirmação
                </span>
                <h2 className="text-base font-extrabold text-gray-900">
                  Revise seu Agendamento
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setStep("datetime")}
                className="text-xs text-gray-400 hover:text-gray-700 underline font-semibold cursor-pointer"
              >
                Voltar
              </button>
            </div>

            {/* Card Estilo Ticket */}
            <div className="bg-white rounded-3xl p-6 border border-gray-200 shadow-sm space-y-4">
              <div className="flex justify-between items-start pb-3 border-b border-gray-100">
                <div>
                  <span className="text-[11px] text-gray-400 font-medium">Cliente</span>
                  <strong className="block text-sm font-bold text-gray-900">{customerName}</strong>
                  <span className="text-xs text-gray-500 font-mono">{phone}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStep("phone")}
                  className="text-[11px] text-primary hover:underline font-bold"
                >
                  Alterar
                </button>
              </div>

              <div className="flex justify-between items-start pb-3 border-b border-gray-100">
                <div>
                  <span className="text-[11px] text-gray-400 font-medium">Procedimento</span>
                  <strong className="block text-sm font-bold text-gray-900">{activeService?.name}</strong>
                  <span className="text-xs text-gray-500">⏱️ Duração: {activeService?.duration_minutes} min</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStep("service")}
                  className="text-[11px] text-primary hover:underline font-bold"
                >
                  Alterar
                </button>
              </div>

              <div className="flex justify-between items-start pb-3 border-b border-gray-100">
                <div>
                  <span className="text-[11px] text-gray-400 font-medium">Profissional</span>
                  <strong className="block text-sm font-bold text-gray-900 flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full inline-block"
                      style={{ backgroundColor: activeProf?.color || "#4f46e5" }}
                    />
                    {activeProf?.name}
                  </strong>
                </div>
                <button
                  type="button"
                  onClick={() => setStep("professional")}
                  className="text-[11px] text-primary hover:underline font-bold"
                >
                  Alterar
                </button>
              </div>

              <div className="flex justify-between items-start pb-3 border-b border-gray-100">
                <div>
                  <span className="text-[11px] text-gray-400 font-medium">Data e Horário</span>
                  <strong className="block text-sm font-bold text-emerald-700 font-mono">
                    {new Date(selectedDate + "T00:00:00").toLocaleDateString("pt-BR")} às {selectedTime}
                  </strong>
                  <span className="text-xs text-gray-500">Término previsto: às {calculatedEndTime}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setStep("datetime")}
                  className="text-[11px] text-primary hover:underline font-bold"
                >
                  Alterar
                </button>
              </div>

              <div className="flex justify-between items-center pt-1">
                <span className="text-xs font-bold text-gray-500">Total a Pagar no Salão:</span>
                <strong className="text-base font-extrabold text-gray-900">
                  R$ {Number(activeService?.price || 0).toFixed(2)}
                </strong>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting}
              onClick={handleConfirmBooking}
              className={`w-full py-4 rounded-2xl font-bold text-xs transition-all flex items-center justify-center gap-2 cursor-pointer shadow-md ${
                submitting
                  ? "bg-gray-300 text-gray-500 cursor-not-allowed"
                  : "bg-emerald-600 hover:bg-emerald-700 text-white scale-102"
              }`}
            >
              {submitting ? (
                <>
                  <span className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
                  <span>Confirmando seu horário...</span>
                </>
              ) : (
                <>
                  <span>Confirmar Agendamento</span>
                  <span>✓</span>
                </>
              )}
            </button>
          </div>
        )}
      </main>

      {/* RODAPÉ DISCRETO */}
      <footer className="text-center text-[10px] text-gray-400 py-3 border-t border-gray-100 bg-white">
        <span>Agendamento powered by </span>
        <strong className="text-gray-600">Oeco Start</strong>
      </footer>
    </div>
  );
}
