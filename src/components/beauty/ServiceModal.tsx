"use client";

import React, { useState } from "react";
import { BeautyService } from "@/types/beauty";

interface ServiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (data: Partial<BeautyService>) => Promise<void>;
  serviceToEdit?: BeautyService | null;
  companyId: string;
}

const CATEGORIES = [
  "Cabelo",
  "Barba & Bigode",
  "Unhas & Manicure",
  "Estética Facial",
  "Estética Corporal",
  "Sobrancelha & Cílios",
  "Massagem & Spa",
  "Depilação",
  "Outro",
];

export default function ServiceModal({
  isOpen,
  onClose,
  onSave,
  serviceToEdit,
  companyId,
}: ServiceModalProps) {
  const [name, setName] = useState(serviceToEdit?.name || "");
  const [category, setCategory] = useState(serviceToEdit?.category || CATEGORIES[0]);
  const [price, setPrice] = useState(String(serviceToEdit?.price || "50.00"));
  const [durationMinutes, setDurationMinutes] = useState(
    String(serviceToEdit?.duration_minutes || "30")
  );
  const [bufferMinutes, setBufferMinutes] = useState(
    String(serviceToEdit?.buffer_minutes || "0")
  );
  const [commissionPct, setCommissionPct] = useState(
    serviceToEdit?.default_commission_pct ? String(serviceToEdit.default_commission_pct) : ""
  );
  const [description, setDescription] = useState(serviceToEdit?.description || "");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("O nome do serviço é obrigatório.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        company_id: companyId,
        name: name.trim(),
        category,
        price: parseFloat(price) || 0,
        duration_minutes: parseInt(durationMinutes, 10) || 30,
        buffer_minutes: parseInt(bufferMinutes, 10) || 0,
        default_commission_pct: commissionPct ? parseFloat(commissionPct) : null,
        description: description.trim() || null,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || "Erro ao salvar serviço.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-gray-100 flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center text-lg font-bold">
              ✨
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                {serviceToEdit ? "Editar Procedimento / Serviço" : "Novo Procedimento / Serviço"}
              </h2>
              <p className="text-xs text-gray-500">
                Defina o valor e a duração para os blocos da agenda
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
              Nome do Serviço / Procedimento *
            </label>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Ex: Corte Degradê + Barba, Mechas Criativas, Limpeza de Pele"
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Categoria
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
              >
                {CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Preço de Tabela (R$) *
              </label>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={price}
                onChange={(e) => setPrice(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-mono font-bold text-gray-900"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Duração do Atendimento *
              </label>
              <select
                value={durationMinutes}
                onChange={(e) => setDurationMinutes(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white font-medium"
              >
                <option value="15">15 minutos</option>
                <option value="30">30 minutos</option>
                <option value="45">45 minutos</option>
                <option value="60">1 hora (60 min)</option>
                <option value="90">1h e 30 min (90 min)</option>
                <option value="120">2 horas (120 min)</option>
                <option value="180">3 horas (180 min)</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-gray-700 mb-1">
                Intervalo / Higienização
              </label>
              <select
                value={bufferMinutes}
                onChange={(e) => setBufferMinutes(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
              >
                <option value="0">Sem intervalo</option>
                <option value="5">5 minutos</option>
                <option value="10">10 minutos</option>
                <option value="15">15 minutos</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Comissão Personalizada do Serviço (% opcional)
            </label>
            <input
              type="number"
              step="0.5"
              min="0"
              max="100"
              value={commissionPct}
              onChange={(e) => setCommissionPct(e.target.value)}
              placeholder="Deixe em branco para usar a comissão padrão do parceiro"
              className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-gray-700 mb-1">
              Descrição / Observações (opcional)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Ex: Inclui lavagem com shampoo especial e finalização"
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
              className="w-full sm:w-auto px-5 py-2 bg-primary hover:bg-primary-dark text-white text-xs font-bold rounded-xl shadow-xs transition-all disabled:opacity-50 cursor-pointer"
            >
              {saving ? "Salvando..." : serviceToEdit ? "Salvar Alterações" : "Cadastrar Procedimento"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

