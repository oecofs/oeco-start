"use client";

import React, { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { BeautyAvailabilityMode, BeautyProfessional, BeautyScheduleSettings } from "@/types/beauty";

interface ScheduleSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  companyName: string;
  professionals: BeautyProfessional[];
  onSettingsSaved?: () => void;
}

export default function ScheduleSettingsModal({
  isOpen,
  onClose,
  companyId,
  companyName,
  professionals,
  onSettingsSaved,
}: ScheduleSettingsModalProps) {
  const supabase = createClient();

  // Abas do Modal: 'settings' (Configurar Abertura) ou 'share' (Divulgar e Copiar Links)
  const [activeTab, setActiveTab] = useState<"settings" | "share">("settings");

  // Configurações
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [availabilityMode, setAvailabilityMode] = useState<BeautyAvailabilityMode>("current_week");
  const [maxDaysAhead, setMaxDaysAhead] = useState<number>(7);
  const [allowedDates, setAllowedDates] = useState<string[]>([]);
  const [newDateInput, setNewDateInput] = useState<string>("");
  const [minNoticeHours, setMinNoticeHours] = useState<number>(1);

  // Parâmetros do Link para Divulgação
  const [shareDate, setShareDate] = useState<string>("");
  const [shareProfId, setShareProfId] = useState<string>("");
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedMessage, setCopiedMessage] = useState(false);

  // 1. Carrega as configurações atuais da empresa
  useEffect(() => {
    if (!isOpen || !companyId) return;

    async function loadSettings() {
      try {
        setLoading(true);
        setFeedback(null);
        setCopiedLink(false);
        setCopiedMessage(false);

        const { data, error } = await supabase
          .from("beauty_schedule_settings")
          .select("*")
          .eq("company_id", companyId)
          .maybeSingle();

        if (error && error.code !== "PGRST116") {
          console.error("Erro ao carregar configurações:", error);
        }

        if (data) {
          setAvailabilityMode(data.availability_mode || "current_week");
          setMaxDaysAhead(data.max_days_ahead || 7);
          setAllowedDates(data.allowed_specific_dates || []);
          setMinNoticeHours(data.min_notice_hours ?? 1);
        } else {
          // Defaults sugeridos
          setAvailabilityMode("current_week");
          setMaxDaysAhead(7);
          setAllowedDates([]);
          setMinNoticeHours(1);
        }
      } catch (err: any) {
        console.error("Falha ao buscar configurações:", err);
      } finally {
        setLoading(false);
      }
    }

    loadSettings();
  }, [isOpen, companyId, supabase]);

  if (!isOpen) return null;

  // Base URL
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const baseBookingUrl = `${origin}/agendar/${companyId}`;

  // Monta link customizado
  const queryParams = new URLSearchParams();
  if (shareDate) queryParams.set("data", shareDate);
  if (shareProfId) queryParams.set("prof", shareProfId);
  const customShareUrl = queryParams.toString()
    ? `${baseBookingUrl}?${queryParams.toString()}`
    : baseBookingUrl;

  // Gerador de mensagem formatada para WhatsApp / Instagram
  function getShareMessage(): string {
    const prof = professionals.find((p) => p.id === shareProfId);
    const profMention = prof ? ` com *${prof.name}*` : "";

    if (availabilityMode === "today_only" || shareDate === new Date().toISOString().split("T")[0]) {
      return `⚡ *VAGAS DE HOJE LIBERADAS!* ⚡\n\nOlá! Temos horários abertos para atendimento hoje${profMention} no *${companyName}*.\n\n👉 *Escolha seu procedimento e agende online em 1 minuto:*\n${customShareUrl}\n\nCorra para garantir sua vaga! 🏃‍♀️✨`;
    }

    if (availabilityMode === "current_week") {
      return `✨ *AGENDA DA SEMANA ABERTA!* ✨\n\nOs horários para esta semana${profMention} no *${companyName}* já estão disponíveis para reserva!\n\n👉 *Acesse o link e agende seu horário online:*\n${customShareUrl}\n\nEsperamos por você! 💖`;
    }

    if (availabilityMode === "specific_dates" && allowedDates.length > 0) {
      const datesFormatted = allowedDates
        .slice(0, 3)
        .map((d) => {
          const [y, m, day] = d.split("-");
          return `${day}/${m}`;
        })
        .join(", ");
      return `📅 *DATAS ESPECIAIS LIBERADAS!* 📅\n\nLiberamos horários exclusivos para os dias *${datesFormatted}*${profMention} no *${companyName}*.\n\n👉 *Garanta sua vaga diretamente pelo link:*\n${customShareUrl}\n\nVagas limitadas! ✨`;
    }

    return `🗓️ *AGENDAMENTO ONLINE - ${companyName.toUpperCase()}* 🗓️\n\nAgora você pode conferir nossos horários e agendar seu atendimento${profMention} de forma rápida e prática:\n\n👉 *Toque no link abaixo:*\n${customShareUrl}\n\nTe esperamos! ✨`;
  }

  // Ações de cópia
  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(customShareUrl);
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2500);
    } catch {
      alert("Não foi possível copiar automaticamente. Copie manualmente o texto.");
    }
  }

  async function handleCopyMessage() {
    try {
      await navigator.clipboard.writeText(getShareMessage());
      setCopiedMessage(true);
      setTimeout(() => setCopiedMessage(false), 2500);
    } catch {
      alert("Não foi possível copiar automaticamente. Copie manualmente o texto.");
    }
  }

  function handleShareWhatsApp() {
    const text = encodeURIComponent(getShareMessage());
    window.open(`https://wa.me/?text=${text}`, "_blank");
  }

  // Manipulação de Datas Específicas
  function handleAddDate() {
    if (!newDateInput) return;
    if (allowedDates.includes(newDateInput)) {
      setNewDateInput("");
      return;
    }
    const updated = [...allowedDates, newDateInput].sort();
    setAllowedDates(updated);
    setNewDateInput("");
  }

  function handleRemoveDate(d: string) {
    setAllowedDates(allowedDates.filter((x) => x !== d));
  }

  // Salvar Configurações
  async function handleSaveSettings() {
    try {
      setSaving(true);
      setFeedback(null);

      const payload = {
        company_id: companyId,
        availability_mode: availabilityMode,
        max_days_ahead: maxDaysAhead,
        allowed_specific_dates: allowedDates,
        min_notice_hours: minNoticeHours,
        updated_at: new Date().toISOString(),
      };

      const { error } = await supabase
        .from("beauty_schedule_settings")
        .upsert(payload, { onConflict: "company_id" });

      if (error) throw error;

      setFeedback({ type: "success", text: "Configurações de agenda salvas com sucesso!" });
      if (onSettingsSaved) onSettingsSaved();
    } catch (err: any) {
      console.error("Erro ao salvar configurações:", err);
      setFeedback({ type: "error", text: err.message || "Erro ao salvar configurações." });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 animate-in fade-in">
      <div className="bg-white rounded-3xl max-w-2xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-gray-100 overflow-hidden">
        {/* Cabeçalho */}
        <div className="p-5 sm:p-6 border-b border-gray-100 flex items-start justify-between gap-4 bg-gradient-to-r from-primary/5 via-white to-purple-50/50">
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xl">📢</span>
              <h2 className="text-base sm:text-lg font-extrabold text-gray-900 tracking-tight">
                Liberar & Compartilhar Agenda
              </h2>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Defina como seus clientes enxergam a agenda pública e gere links para WhatsApp e Stories.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center text-sm font-bold transition-colors cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        {/* Barra de Abas */}
        <div className="flex border-b border-gray-100 px-6 bg-gray-50/60">
          <button
            type="button"
            onClick={() => setActiveTab("settings")}
            className={`py-3 px-4 text-xs font-bold border-b-2 transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === "settings"
                ? "border-primary text-primary"
                : "border-transparent text-gray-500 hover:text-gray-900"
            }`}
          >
            <span>⚙️</span>
            <span>Como a Agenda Abre</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab("share")}
            className={`py-3 px-4 text-xs font-bold border-b-2 transition-all cursor-pointer flex items-center gap-1.5 ${
              activeTab === "share"
                ? "border-primary text-primary"
                : "border-transparent text-gray-500 hover:text-gray-900"
            }`}
          >
            <span>🚀</span>
            <span>Compartilhar & WhatsApp</span>
          </button>
        </div>

        {/* Conteúdo com Scroll */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-6 flex-1">
          {feedback && (
            <div
              className={`p-3.5 rounded-2xl text-xs font-semibold flex items-center gap-2 ${
                feedback.type === "success"
                  ? "bg-emerald-50 border border-emerald-200 text-emerald-800"
                  : "bg-red-50 border border-red-200 text-red-800"
              }`}
            >
              <span>{feedback.type === "success" ? "✅" : "⚠️"}</span>
              <span>{feedback.text}</span>
            </div>
          )}

          {/* ============================================================ */}
          {/* ABA 1: CONFIGURAÇÕES DE DISPONIBILIDADE                      */}
          {/* ============================================================ */}
          {activeTab === "settings" && (
            <div className="space-y-6">
              {/* Seletor de Modo de Abertura */}
              <div className="space-y-2.5">
                <label className="text-xs font-extrabold uppercase tracking-wider text-gray-600 block">
                  1. Janela de Disponibilidade Pública
                </label>
                <p className="text-[11px] text-gray-500">
                  Escolha quanto tempo à frente seus clientes podem visualizar e agendar horários online:
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  {/* Opção 1: Semana Atual */}
                  <button
                    type="button"
                    onClick={() => setAvailabilityMode("current_week")}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                      availabilityMode === "current_week"
                        ? "bg-primary/5 border-primary ring-2 ring-primary/20 shadow-xs"
                        : "bg-white border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                        <span>📅</span> Semana Atual
                      </span>
                      {availabilityMode === "current_week" && (
                        <span className="text-[10px] bg-primary text-white font-extrabold px-2 py-0.5 rounded-full">
                          Ativo
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-2">
                      Abre apenas até o Domingo desta semana. Semanas seguintes ficam bloqueadas.
                    </p>
                  </button>

                  {/* Opção 2: Agenda Relâmpago / Hoje */}
                  <button
                    type="button"
                    onClick={() => setAvailabilityMode("today_only")}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                      availabilityMode === "today_only"
                        ? "bg-amber-500/10 border-amber-500 ring-2 ring-amber-500/20 shadow-xs"
                        : "bg-white border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                        <span>⚡</span> Apenas Hoje (Relâmpago)
                      </span>
                      {availabilityMode === "today_only" && (
                        <span className="text-[10px] bg-amber-600 text-white font-extrabold px-2 py-0.5 rounded-full">
                          Ativo
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-2">
                      Libera apenas horários de hoje. Perfeito para preencher buracos do dia via Stories/Status.
                    </p>
                  </button>

                  {/* Opção 3: Próximos X Dias Corridos */}
                  <button
                    type="button"
                    onClick={() => setAvailabilityMode("custom_days")}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                      availabilityMode === "custom_days"
                        ? "bg-blue-500/10 border-blue-500 ring-2 ring-blue-500/20 shadow-xs"
                        : "bg-white border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                        <span>🔢</span> Próximos X Dias
                      </span>
                      {availabilityMode === "custom_days" && (
                        <span className="text-[10px] bg-blue-600 text-white font-extrabold px-2 py-0.5 rounded-full">
                          Ativo
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-2">
                      Janela móvel dos próximos {maxDaysAhead} dias a partir da data de acesso.
                    </p>
                  </button>

                  {/* Opção 4: Datas Específicas / Avulsas */}
                  <button
                    type="button"
                    onClick={() => setAvailabilityMode("specific_dates")}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between ${
                      availabilityMode === "specific_dates"
                        ? "bg-purple-500/10 border-purple-500 ring-2 ring-purple-500/20 shadow-xs"
                        : "bg-white border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                        <span>⭐</span> Datas Específicas
                      </span>
                      {availabilityMode === "specific_dates" && (
                        <span className="text-[10px] bg-purple-600 text-white font-extrabold px-2 py-0.5 rounded-full">
                          Ativo
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-2">
                      Você escolhe a dedo quais dias exatos estarão abertos para clientes.
                    </p>
                  </button>

                  {/* Opção 5: Sem Restrição / Padrão */}
                  <button
                    type="button"
                    onClick={() => setAvailabilityMode("unlimited")}
                    className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer flex flex-col justify-between sm:col-span-2 ${
                      availabilityMode === "unlimited"
                        ? "bg-gray-100 border-gray-400 ring-2 ring-gray-300 shadow-xs"
                        : "bg-white border-gray-200 hover:border-gray-300"
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-gray-900 flex items-center gap-1.5">
                        <span>♾️</span> Sem Limitações (Padrão 14 a 30 dias)
                      </span>
                      {availabilityMode === "unlimited" && (
                        <span className="text-[10px] bg-gray-700 text-white font-extrabold px-2 py-0.5 rounded-full">
                          Ativo
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1">
                      Agenda aberta continuamente conforme a grade semanal padrão de cada profissional.
                    </p>
                  </button>
                </div>
              </div>

              {/* Ajuste fino se for Custom Days */}
              {availabilityMode === "custom_days" && (
                <div className="bg-blue-50/60 border border-blue-200 p-4 rounded-2xl space-y-3">
                  <label className="text-xs font-bold text-blue-900 block">
                    Quantos dias à frente deseja liberar?
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="number"
                      min={1}
                      max={60}
                      value={maxDaysAhead}
                      onChange={(e) => setMaxDaysAhead(parseInt(e.target.value || "1", 10))}
                      className="w-24 px-3 py-2 border border-blue-300 rounded-xl bg-white text-sm font-bold text-gray-900 text-center"
                    />
                    <span className="text-xs text-blue-800">
                      dias corridos a partir da data de hoje.
                    </span>
                  </div>
                </div>
              )}

              {/* Ajuste fino se for Datas Específicas */}
              {availabilityMode === "specific_dates" && (
                <div className="bg-purple-50/60 border border-purple-200 p-4 rounded-2xl space-y-3">
                  <label className="text-xs font-bold text-purple-900 block">
                    Adicionar Datas Permitidas para Agendamento:
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={newDateInput}
                      onChange={(e) => setNewDateInput(e.target.value)}
                      className="px-3 py-2 border border-purple-300 rounded-xl bg-white text-xs font-bold text-gray-900"
                    />
                    <button
                      type="button"
                      onClick={handleAddDate}
                      className="bg-purple-600 hover:bg-purple-700 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer"
                    >
                      + Incluir Data
                    </button>
                  </div>

                  {/* Lista de Datas Selecionadas */}
                  <div className="space-y-1.5 pt-1">
                    <span className="text-[11px] font-semibold text-purple-800 block">
                      Datas liberadas ({allowedDates.length}):
                    </span>
                    {allowedDates.length === 0 ? (
                      <p className="text-[11px] text-purple-600 italic">
                        Nenhuma data selecionada ainda. Adicione ao menos uma data acima.
                      </p>
                    ) : (
                      <div className="flex flex-wrap gap-2">
                        {allowedDates.map((d) => (
                          <span
                            key={d}
                            className="inline-flex items-center gap-1.5 bg-white border border-purple-300 text-purple-900 px-3 py-1 rounded-xl text-xs font-bold shadow-2xs"
                          >
                            <span>📅 {d.split("-").reverse().join("/")}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveDate(d)}
                              className="text-purple-400 hover:text-red-600 font-extrabold text-xs cursor-pointer ml-1"
                              title="Remover data"
                            >
                              ✕
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* 2. Antecedência Mínima */}
              <div className="space-y-2 pt-2 border-t border-gray-100">
                <label className="text-xs font-extrabold uppercase tracking-wider text-gray-600 block">
                  2. Antecedência Mínima de Agendamento
                </label>
                <p className="text-[11px] text-gray-500">
                  Com quanto tempo de antecedência o cliente precisa agendar para evitar surpresas de última hora?
                </p>

                <div className="flex flex-wrap gap-2 pt-1">
                  {[
                    { label: "Sem limite (imediato)", val: 0 },
                    { label: "1 hora antes", val: 1 },
                    { label: "2 horas antes", val: 2 },
                    { label: "4 horas antes", val: 4 },
                    { label: "24 horas antes (1 dia)", val: 24 },
                  ].map((opt) => (
                    <button
                      key={opt.val}
                      type="button"
                      onClick={() => setMinNoticeHours(opt.val)}
                      className={`px-3 py-2 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                        minNoticeHours === opt.val
                          ? "bg-gray-900 text-white border-gray-900 shadow-xs"
                          : "bg-white text-gray-700 border-gray-200 hover:border-gray-300"
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Botão de Salvar */}
              <div className="pt-4 flex justify-end">
                <button
                  type="button"
                  onClick={handleSaveSettings}
                  disabled={saving}
                  className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-6 py-3 rounded-2xl shadow-md transition-all cursor-pointer disabled:opacity-50 flex items-center gap-2"
                >
                  {saving ? (
                    <>
                      <div className="w-3.5 h-3.5 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                      <span>Salvando...</span>
                    </>
                  ) : (
                    <>
                      <span>💾</span>
                      <span>Salvar Configurações de Agenda</span>
                    </>
                  )}
                </button>
              </div>
            </div>
          )}

          {/* ============================================================ */}
          {/* ABA 2: COMPARTILHAR & COPIAR LINKS                           */}
          {/* ============================================================ */}
          {activeTab === "share" && (
            <div className="space-y-6">
              {/* Filtros Opcionais de Divulgação */}
              <div className="bg-gray-50 border border-gray-200 p-4 rounded-2xl space-y-3">
                <span className="text-xs font-bold text-gray-800 block">
                  🎯 Personalizar o Link (Opcional):
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                      Focar em uma Data Específica:
                    </label>
                    <input
                      type="date"
                      value={shareDate}
                      onChange={(e) => setShareDate(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white text-xs font-semibold text-gray-800"
                    />
                  </div>

                  <div>
                    <label className="text-[11px] font-semibold text-gray-600 block mb-1">
                      Focar em um Profissional:
                    </label>
                    <select
                      value={shareProfId}
                      onChange={(e) => setShareProfId(e.target.value)}
                      className="w-full px-3 py-2 border border-gray-200 rounded-xl bg-white text-xs font-semibold text-gray-800"
                    >
                      <option value="">Todos os profissionais</option>
                      {professionals.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Link Direto */}
              <div className="space-y-2">
                <label className="text-xs font-extrabold uppercase tracking-wider text-gray-600 block">
                  Link Direto de Agendamento
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    readOnly
                    value={customShareUrl}
                    className="flex-1 px-3 py-2.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-mono text-gray-700 select-all"
                  />
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shrink-0 ${
                      copiedLink
                        ? "bg-emerald-600 text-white"
                        : "bg-gray-900 hover:bg-black text-white"
                    }`}
                  >
                    <span>{copiedLink ? "✓ Copiado!" : "📋 Copiar Link"}</span>
                  </button>
                </div>
                <p className="text-[11px] text-gray-400">
                  Ideal para colar na <strong>Bio do Instagram</strong> ou no <strong>Adesivo de Link dos Stories</strong>.
                </p>
              </div>

              {/* Card de Mensagem Pronta para WhatsApp */}
              <div className="space-y-2.5 pt-2 border-t border-gray-100">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-extrabold uppercase tracking-wider text-gray-600 block">
                    Mensagem Pronta para WhatsApp / Status
                  </label>
                  <span className="text-[10px] text-emerald-700 bg-emerald-50 px-2 py-0.5 rounded-full font-bold">
                    Formato WhatsApp
                  </span>
                </div>

                <div className="bg-slate-50 border border-gray-200 rounded-2xl p-4 font-sans text-xs text-gray-800 whitespace-pre-wrap leading-relaxed shadow-inner">
                  {getShareMessage()}
                </div>

                <div className="flex flex-wrap gap-2 justify-end pt-1">
                  <button
                    type="button"
                    onClick={handleCopyMessage}
                    className={`px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 ${
                      copiedMessage
                        ? "bg-emerald-600 text-white"
                        : "bg-white border border-gray-300 hover:bg-gray-50 text-gray-800"
                    }`}
                  >
                    <span>{copiedMessage ? "✓ Mensagem Copiada!" : "📋 Copiar Texto Completo"}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleShareWhatsApp}
                    className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 shadow-sm"
                  >
                    <span>💬</span>
                    <span>Disparar no WhatsApp</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
