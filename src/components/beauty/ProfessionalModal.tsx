"use client";

import React, { useState } from "react";
import {
  BeautyProfessional,
  BeautyWeeklyWorkingHours,
  BeautyBreakTimes,
} from "@/types/beauty";

interface ProfessionalModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: Partial<BeautyProfessional>) => Promise<void>;
  professionalToEdit?: BeautyProfessional | null;
  companyId: string;
}

const DEFAULT_WORKING_HOURS: BeautyWeeklyWorkingHours = {
  "0": { active: false, start: "09:00", end: "18:00" }, // Dom
  "1": { active: true, start: "09:00", end: "19:00" },  // Seg
  "2": { active: true, start: "09:00", end: "19:00" },  // Ter
  "3": { active: true, start: "09:00", end: "19:00" },  // Qua
  "4": { active: true, start: "09:00", end: "19:00" },  // Qui
  "5": { active: true, start: "09:00", end: "19:00" },  // Sex
  "6": { active: true, start: "09:00", end: "18:00" },  // Sab
};

const DEFAULT_BREAK_TIMES: BeautyBreakTimes = {
  active: true,
  start: "12:00",
  end: "13:00",
};

const DOW_LABELS: Record<string, string> = {
  "1": "Segunda-feira",
  "2": "Terça-feira",
  "3": "Quarta-feira",
  "4": "Quinta-feira",
  "5": "Sexta-feira",
  "6": "Sábado",
  "0": "Domingo",
};

// Paleta de Cores Estilo Excel: 8 Famílias com Tons (Claro, Base, Escuro)
const EXCEL_COLOR_THEMES = [
  { name: "Azul", shades: ["#93c5fd", "#3b82f6", "#1d4ed8", "#1e3a8a"] },
  { name: "Esmeralda", shades: ["#a7f3d0", "#10b981", "#047857", "#064e3b"] },
  { name: "Índigo", shades: ["#c7d2fe", "#6366f1", "#4338ca", "#312e81"] },
  { name: "Roxo", shades: ["#e9d5ff", "#a855f7", "#7e22ce", "#581c87"] },
  { name: "Rosa / Magenta", shades: ["#fbcfe8", "#ec4899", "#be185d", "#831843"] },
  { name: "Rubi / Vermelho", shades: ["#fecdd3", "#f43f5e", "#be123c", "#881337"] },
  { name: "Âmbar / Laranja", shades: ["#fde68a", "#f59e0b", "#b45309", "#78350f"] },
  { name: "Teal / Ciano", shades: ["#99f6e4", "#14b8a6", "#0f766e", "#134e4a"] },
  { name: "Grafite / Slate", shades: ["#cbd5e1", "#64748b", "#334155", "#0f172a"] },
];

const DEFAULT_COLOR = "#4f46e5";

export default function ProfessionalModal({
  isOpen,
  onClose,
  onSave,
  professionalToEdit,
  companyId,
}: ProfessionalModalProps) {
  const [name, setName] = useState(professionalToEdit?.name || "");
  const [phone, setPhone] = useState(professionalToEdit?.phone || "");
  const [cpfCnpj, setCpfCnpj] = useState(professionalToEdit?.cpf_cnpj || "");
  const [pixKey, setPixKey] = useState(professionalToEdit?.pix_key || "");
  const [color, setColor] = useState(professionalToEdit?.color || DEFAULT_COLOR);
  const [commissionPct, setCommissionPct] = useState(
    String(professionalToEdit?.default_commission_pct ?? 50)
  );
  const [deductCardFee, setDeductCardFee] = useState(
    professionalToEdit?.deduct_card_fee ?? true
  );
  const [deductProductCost, setDeductProductCost] = useState(
    professionalToEdit?.deduct_product_cost ?? false
  );

  const [canViewClientPhone, setCanViewClientPhone] = useState(
    professionalToEdit?.can_view_client_phone ?? false
  );

  const [workingHours, setWorkingHours] = useState<BeautyWeeklyWorkingHours>(
    professionalToEdit?.working_hours || DEFAULT_WORKING_HOURS
  );
  const [breakTimes, setBreakTimes] = useState<BeautyBreakTimes>(
    professionalToEdit?.break_times || DEFAULT_BREAK_TIMES
  );

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  function handleDayToggle(dow: string) {
    setWorkingHours((prev) => ({
      ...prev,
      [dow]: {
        ...prev[dow],
        active: !prev[dow]?.active,
      },
    }));
  }

  function handleDayHourChange(dow: string, field: "start" | "end", value: string) {
    setWorkingHours((prev) => ({
      ...prev,
      [dow]: {
        ...prev[dow],
        [field]: value,
      },
    }));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("O nome do profissional é obrigatório.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        company_id: companyId,
        name: name.trim(),
        phone: phone.trim() || null,
        cpf_cnpj: cpfCnpj.trim() || null,
        pix_key: pixKey.trim() || null,
        color,
        default_commission_pct: parseFloat(commissionPct) || 50,
        deduct_card_fee: deductCardFee,
        deduct_product_cost: deductProductCost,
        can_view_client_phone: canViewClientPhone,
        working_hours: workingHours,
        break_times: breakTimes,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || "Erro ao salvar profissional.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-gray-100 flex flex-col my-auto max-h-[92vh] animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white text-lg font-bold shadow-xs"
              style={{ backgroundColor: color }}
            >
              ✂️
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                {professionalToEdit ? "Editar Profissional Parceiro" : "Novo Profissional Parceiro"}
              </h2>
              <p className="text-xs text-gray-500">
                Configuração da cadeira, comissão e grade semanal de expediente
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-lg font-bold p-1 rounded-lg cursor-pointer"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-4 sm:p-5 space-y-5 overflow-y-auto overscroll-contain flex-1">
            {/* 1. Dados Cadastrais */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-3 flex items-center gap-2">
                <span>1. Dados do Profissional</span>
                <span className="h-px bg-gray-200 flex-1" />
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Nome Completo *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Lucas Barbeiro, Mariana Hairstylist, Dra. Beatriz"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    WhatsApp / Telefone
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="(11) 98765-4321"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Chave Pix (para Repasses)
                  </label>
                  <input
                    type="text"
                    value={pixKey}
                    onChange={(e) => setPixKey(e.target.value)}
                    placeholder="CPF, E-mail ou Telefone Pix"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Comissão Padrão do Parceiro (%)
                  </label>
                  <input
                    type="number"
                    step="0.5"
                    min="0"
                    max="100"
                    required
                    value={commissionPct}
                    onChange={(e) => setCommissionPct(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-bold text-primary"
                  />
                </div>

                <div className="sm:col-span-2 bg-slate-50 border border-gray-200/80 rounded-xl p-3 space-y-2">
                  <span className="block text-xs font-bold text-gray-800">
                    Descontos no Acerto de Comissões (Lei 13.352)
                  </span>
                  <label className="flex items-start gap-2 text-xs text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deductCardFee}
                      onChange={(e) => setDeductCardFee(e.target.checked)}
                      className="mt-0.5 rounded border-gray-300 text-primary focus:ring-primary/20"
                    />
                    <span>
                      <strong>Descontar taxa da maquininha</strong>
                      <span className="block text-[11px] text-gray-500">
                        Débito, crédito e Pix conforme as taxas configuradas em Comissões.
                      </span>
                    </span>
                  </label>
                  <label className="flex items-start gap-2 text-xs text-gray-700 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={deductProductCost}
                      onChange={(e) => setDeductProductCost(e.target.checked)}
                      className="mt-0.5 rounded border-gray-300 text-primary focus:ring-primary/20"
                    />
                    <span>
                      <strong>Descontar custo dos insumos</strong>
                      <span className="block text-[11px] text-gray-500">
                        Custo dos insumos da ficha técnica gastos nos serviços dele.
                      </span>
                    </span>
                  </label>
                </div>

                {professionalToEdit && (
                  <div className="sm:col-span-2 bg-slate-50 border border-gray-200/80 rounded-xl p-3 space-y-2">
                    <span className="block text-xs font-bold text-gray-800">
                      Acesso ao app:{" "}
                      <span
                        className={professionalToEdit.user_id ? "text-emerald-700" : "text-gray-500"}
                      >
                        {professionalToEdit.user_id ? "Com acesso ao app" : "Sem acesso ao app"}
                      </span>
                    </span>
                    {!professionalToEdit.user_id && (
                      <span className="block text-[11px] text-gray-500">
                        Para liberar, convide-o em Equipe como Profissional parceiro.
                      </span>
                    )}
                    <label className="flex items-start gap-2 text-xs text-gray-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={canViewClientPhone}
                        onChange={(e) => setCanViewClientPhone(e.target.checked)}
                        className="mt-0.5 rounded border-gray-300 text-primary focus:ring-primary/20"
                      />
                      <span>
                        <strong>Pode ver o telefone dos clientes que atende</strong>
                      </span>
                    </label>
                  </div>
                )}

                <div className="sm:col-span-2 bg-slate-50 border border-gray-200/80 rounded-xl p-3">
                  <div className="flex items-center justify-between mb-2">
                    <label className="block text-xs font-bold text-gray-800">
                      Cor de Destaque da Cadeira (Paleta Estilo Excel)
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono text-gray-500">{color}</span>
                      <input
                        type="color"
                        value={color}
                        onChange={(e) => setColor(e.target.value)}
                        className="w-6 h-6 rounded cursor-pointer border border-gray-300"
                        title="Escolher cor personalizada"
                      />
                    </div>
                  </div>

                  {/* Grade de Cores com Tons */}
                  <div className="grid grid-cols-3 sm:grid-cols-9 gap-2">
                    {EXCEL_COLOR_THEMES.map((theme) => (
                      <div key={theme.name} className="flex flex-col gap-1">
                        <span className="text-[10px] text-gray-500 font-semibold text-center truncate">
                          {theme.name.split("/")[0]}
                        </span>
                        {theme.shades.map((shade) => (
                          <button
                            key={shade}
                            type="button"
                            onClick={() => setColor(shade)}
                            style={{ backgroundColor: shade }}
                            title={`${theme.name} (${shade})`}
                            className={`h-5 rounded-md transition-all cursor-pointer relative ${
                              color.toLowerCase() === shade.toLowerCase()
                                ? "ring-2 ring-offset-1 ring-gray-900 scale-105 z-10"
                                : "hover:opacity-90 hover:scale-102"
                            }`}
                          >
                            {color.toLowerCase() === shade.toLowerCase() && (
                              <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-white drop-shadow-xs">
                                ✓
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* 2. Grade Semanal de Expediente */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2 flex items-center gap-2">
                <span>2. Grade Semanal de Expediente (Disponibilidade)</span>
                <span className="h-px bg-gray-200 flex-1" />
              </h3>
              <p className="text-[11px] text-gray-500 mb-3">
                A Stored Procedure (RPC) usará esses horários para calcular os slots livres do agendamento online.
              </p>

              <div className="space-y-1.5 border border-gray-200 rounded-xl p-3 bg-slate-50/50">
                {["1", "2", "3", "4", "5", "6", "0"].map((dow) => {
                  const day = workingHours[dow] || { active: false, start: "09:00", end: "18:00" };
                  return (
                    <div
                      key={dow}
                      className={`flex items-center justify-between p-2 rounded-lg text-xs transition-colors ${
                        day.active ? "bg-white border border-gray-200 shadow-2xs" : "opacity-50"
                      }`}
                    >
                      <label className="flex items-center gap-2 font-semibold text-gray-800 cursor-pointer w-36">
                        <input
                          type="checkbox"
                          checked={day.active}
                          onChange={() => handleDayToggle(dow)}
                          className="rounded text-primary focus:ring-primary"
                        />
                        <span>{DOW_LABELS[dow]}</span>
                      </label>

                      {day.active ? (
                        <div className="flex items-center gap-2 font-mono">
                          <input
                            type="time"
                            value={day.start}
                            onChange={(e) => handleDayHourChange(dow, "start", e.target.value)}
                            className="px-2 py-1 text-xs border border-gray-300 rounded-md bg-white"
                          />
                          <span className="text-gray-400">até</span>
                          <input
                            type="time"
                            value={day.end}
                            onChange={(e) => handleDayHourChange(dow, "end", e.target.value)}
                            className="px-2 py-1 text-xs border border-gray-300 rounded-md bg-white"
                          />
                        </div>
                      ) : (
                        <span className="text-gray-400 font-semibold italic text-[11px]">
                          Folga / Fechado
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* 3. Pausa de Almoço */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-2 flex items-center gap-2">
                <span>3. Pausa de Almoço / Intervalo</span>
                <span className="h-px bg-gray-200 flex-1" />
              </h3>

              <div className="flex items-center justify-between p-3 bg-slate-50 border border-gray-200 rounded-xl text-xs">
                <label className="flex items-center gap-2 font-semibold text-gray-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={breakTimes.active}
                    onChange={(e) =>
                      setBreakTimes((prev) => ({ ...prev, active: e.target.checked }))
                    }
                    className="rounded text-primary focus:ring-primary"
                  />
                  <span>Bloquear Horário de Almoço na Agenda</span>
                </label>

                {breakTimes.active && (
                  <div className="flex items-center gap-2 font-mono">
                    <input
                      type="time"
                      value={breakTimes.start}
                      onChange={(e) =>
                        setBreakTimes((prev) => ({ ...prev, start: e.target.value }))
                      }
                      className="px-2 py-1 text-xs border border-gray-300 rounded-md bg-white"
                    />
                    <span className="text-gray-400">até</span>
                    <input
                      type="time"
                      value={breakTimes.end}
                      onChange={(e) =>
                        setBreakTimes((prev) => ({ ...prev, end: e.target.value }))
                      }
                      className="px-2 py-1 text-xs border border-gray-300 rounded-md bg-white"
                    />
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Footer */}
          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2 p-4 border-t border-gray-100 bg-gray-50/90 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 border border-gray-200 sm:border-transparent rounded-xl cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto px-5 py-2 bg-primary hover:bg-primary-dark text-white text-xs font-bold rounded-xl shadow-xs transition-all disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Salvando..." : professionalToEdit ? "Salvar Alterações" : "Cadastrar Profissional"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

