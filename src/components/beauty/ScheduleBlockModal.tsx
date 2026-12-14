"use client";

import React, { useState, useEffect } from "react";
import { BeautyProfessional } from "@/types/beauty";

interface ScheduleBlockModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: {
    professionalId: string;
    title: string;
    startTime: string;
    endTime: string;
    notes?: string;
  }) => Promise<void>;
  professionals: BeautyProfessional[];
  preselectedProfessionalId?: string;
  initialStartTime?: string;
  initialEndTime?: string;
  companyId: string;
}

export default function ScheduleBlockModal({
  isOpen,
  onClose,
  onSave,
  professionals,
  preselectedProfessionalId,
  initialStartTime,
  initialEndTime,
}: ScheduleBlockModalProps) {
  const [professionalId, setProfessionalId] = useState(
    preselectedProfessionalId || (professionals[0]?.id || "")
  );
  const [title, setTitle] = useState("Consulta Médica / Compromisso");
  const [startDate, setStartDate] = useState(
    initialStartTime ? initialStartTime.split("T")[0] : new Date().toISOString().split("T")[0]
  );
  const [startHour, setStartHour] = useState(
    initialStartTime && initialStartTime.includes("T")
      ? initialStartTime.split("T")[1].slice(0, 5)
      : "14:00"
  );
  const [endHour, setEndHour] = useState(
    initialEndTime && initialEndTime.includes("T")
      ? initialEndTime.split("T")[1].slice(0, 5)
      : "16:00"
  );
  const [notes, setNotes] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Sincroniza os estados sempre que o modal abre ou a seleção muda
  useEffect(() => {
    if (preselectedProfessionalId) {
      setProfessionalId(preselectedProfessionalId);
    } else if (professionals[0]?.id) {
      setProfessionalId(professionals[0].id);
    }

    if (initialStartTime) {
      const parts = initialStartTime.split("T");
      setStartDate(parts[0]);
      if (parts[1]) {
        setStartHour(parts[1].slice(0, 5));
      }
    } else {
      setStartDate(new Date().toISOString().split("T")[0]);
      setStartHour("14:00");
    }

    if (initialEndTime && initialEndTime.includes("T")) {
      setEndHour(initialEndTime.split("T")[1].slice(0, 5));
    } else {
      setEndHour("16:00");
    }

    setError(null);
  }, [isOpen, initialStartTime, initialEndTime, preselectedProfessionalId, professionals]);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!professionalId) {
      setError("Selecione o profissional.");
      return;
    }
    if (!title.trim()) {
      setError("Informe o motivo do bloqueio.");
      return;
    }

    const startIso = `${startDate}T${startHour}:00`;
    const endIso = `${startDate}T${endHour}:00`;

    if (new Date(endIso) <= new Date(startIso)) {
      setError("O horário final deve ser posterior ao horário inicial.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        professionalId,
        title: title.trim(),
        startTime: new Date(startIso).toISOString(),
        endTime: new Date(endIso).toISOString(),
        notes: notes.trim() || undefined,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || "Erro ao salvar bloqueio.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-gray-100 flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center text-lg font-bold">
              🚫
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">Bloquear Horário na Grade</h2>
              <p className="text-xs text-gray-500">
                Pausa, folga ou ausência que impede novos agendamentos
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

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-4">
          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Profissional *
            </label>
            <select
              value={professionalId}
              onChange={(e) => setProfessionalId(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white font-medium"
            >
              {professionals.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Motivo do Bloqueio *
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Ex: Consulta Médica, Folga, Almoço Estendido, Curso"
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Data do Bloqueio *
            </label>
            <input
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Horário de Início *
              </label>
              <input
                type="time"
                required
                value={startHour}
                onChange={(e) => setStartHour(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white font-mono"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Horário de Término *
              </label>
              <input
                type="time"
                required
                value={endHour}
                onChange={(e) => setEndHour(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white font-mono"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Observações (opcional)
            </label>
            <input
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Anotações internas"
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
            />
          </div>

          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2 pt-3 border-t border-gray-100">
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
              className="w-full sm:w-auto px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl shadow-xs transition-all disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Salvando..." : "Confirmar Bloqueio"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

