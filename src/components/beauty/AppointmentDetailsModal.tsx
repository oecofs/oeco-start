"use client";

import React, { useState } from "react";
import {
  BeautyAppointment,
  BeautyProfessional,
  BeautyService,
} from "@/types/beauty";

interface AppointmentDetailsModalProps {
  isOpen: boolean;
  onClose: () => void;
  appointment: BeautyAppointment | null;
  onUpdateStatus: (
    appointmentId: string,
    newStatus: "confirmed" | "in_progress" | "completed" | "canceled" | "no_show"
  ) => Promise<void>;
  onOpenOrder?: (appointment: BeautyAppointment) => Promise<void>;
}

export default function AppointmentDetailsModal({
  isOpen,
  onClose,
  appointment,
  onUpdateStatus,
  onOpenOrder,
}: AppointmentDetailsModalProps) {
  const [updating, setUpdating] = useState(false);

  if (!isOpen || !appointment) return null;

  async function handleStatusChange(
    status: "confirmed" | "in_progress" | "completed" | "canceled" | "no_show"
  ) {
    if (!appointment) return;
    setUpdating(true);
    try {
      await onUpdateStatus(appointment.id, status);
      onClose();
    } catch (err) {
      console.error(err);
    } finally {
      setUpdating(false);
    }
  }

  const startDate = new Date(appointment.start_time);
  const endDate = new Date(appointment.end_time);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-gray-100 flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div
              className="w-10 h-10 rounded-xl flex items-center justify-center text-white text-lg font-bold shadow-xs"
              style={{
                backgroundColor: appointment.professional?.color || "#4f46e5",
              }}
            >
              ✂️
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Detalhes do Agendamento
              </h2>
              <p className="text-xs text-gray-500">
                {appointment.customer_name} • {appointment.service?.name}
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

        {/* Body */}
        <div className="p-4 sm:p-5 space-y-4 text-xs">
          {/* Card Resumo do Atendimento */}
          <div className="bg-slate-50 border border-gray-200/80 rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-gray-500">Cliente:</span>
              <span className="font-bold text-gray-900 text-sm">
                {appointment.customer_name}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-gray-500">WhatsApp / Telefone:</span>
              <div className="flex items-center gap-2">
                <span className="font-mono text-gray-800">
                  {appointment.customer_phone}
                </span>
                <a
                  href={`https://wa.me/55${appointment.customer_phone.replace(/\D/g, "")}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="px-2 py-0.5 bg-emerald-50 text-emerald-700 font-bold rounded-md hover:bg-emerald-100 border border-emerald-200"
                >
                  💬 WhatsApp
                </a>
              </div>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-gray-500">Profissional Responsável:</span>
              <span className="font-semibold text-gray-900">
                {appointment.professional?.name || "Não informado"}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-gray-500">Procedimento:</span>
              <span className="font-semibold text-primary">
                {appointment.service?.name || "Serviço"} (R${" "}
                {Number(appointment.service?.price || 0).toFixed(2)})
              </span>
            </div>
            <div className="flex items-center justify-between pt-1 border-t border-gray-200">
              <span className="text-gray-500">Horário Marcado:</span>
              <span className="font-mono font-bold text-gray-900">
                {startDate.toLocaleDateString("pt-BR")} das{" "}
                {startDate.toLocaleTimeString("pt-BR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}{" "}
                às{" "}
                {endDate.toLocaleTimeString("pt-BR", {
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </span>
            </div>
          </div>

          {/* Ação de Comanda */}
          {onOpenOrder && (
            <div className="p-3 bg-purple-50/70 border border-purple-200/80 rounded-xl flex items-center justify-between gap-2">
              <div>
                <span className="font-bold text-purple-900 block">Comanda do Atendimento</span>
                <span className="text-[11px] text-purple-700 block">
                  {appointment.order_id
                    ? "Comanda já vinculada a este agendamento."
                    : "Transforme este agendamento em comanda para lançar mais serviços ou produtos."}
                </span>
              </div>
              {appointment.order_id ? (
                <a
                  href="/beauty/comandas"
                  className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs rounded-xl shadow-2xs whitespace-nowrap"
                >
                  Ver Comanda ➔
                </a>
              ) : (
                <button
                  type="button"
                  disabled={updating}
                  onClick={() => onOpenOrder(appointment)}
                  className="px-3 py-1.5 bg-purple-600 hover:bg-purple-700 text-white font-bold text-xs rounded-xl shadow-2xs whitespace-nowrap cursor-pointer"
                >
                  🧾 Abrir Comanda
                </button>
              )}
            </div>
          )}

          {/* Vínculo Financeiro */}
          {appointment.receivable_id && (
            <div className="p-3 bg-emerald-50/70 border border-emerald-200/80 rounded-xl flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span>💰</span>
                <span className="font-semibold text-emerald-950">
                  Lançamento no Contas a Receber gerado
                </span>
              </div>
              <span className="text-[11px] font-mono text-emerald-800">
                Ref: {appointment.receivable_id.slice(0, 8)}...
              </span>
            </div>
          )}

          {/* Status e Ações Rápidas */}
          <div>
            <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-2">
              Alterar Status do Atendimento
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <button
                type="button"
                disabled={updating}
                onClick={() => handleStatusChange("confirmed")}
                className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  appointment.status === "confirmed"
                    ? "bg-blue-600 text-white border-blue-600"
                    : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                }`}
              >
                ✓ Confirmado
              </button>

              <button
                type="button"
                disabled={updating}
                onClick={() => handleStatusChange("in_progress")}
                className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  appointment.status === "in_progress"
                    ? "bg-amber-500 text-white border-amber-500"
                    : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                }`}
              >
                ⏳ Em Atendimento
              </button>

              <button
                type="button"
                disabled={updating}
                onClick={() => handleStatusChange("completed")}
                className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  appointment.status === "completed"
                    ? "bg-emerald-600 text-white border-emerald-600"
                    : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                }`}
              >
                🎉 Concluído
              </button>

              <button
                type="button"
                disabled={updating}
                onClick={() => handleStatusChange("no_show")}
                className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  appointment.status === "no_show"
                    ? "bg-purple-600 text-white border-purple-600"
                    : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
                }`}
              >
                🤷 Não Compareceu
              </button>

              <button
                type="button"
                disabled={updating}
                onClick={() => handleStatusChange("canceled")}
                className={`py-2 px-2.5 rounded-xl border text-xs font-bold transition-all cursor-pointer ${
                  appointment.status === "canceled"
                    ? "bg-rose-600 text-white border-rose-600"
                    : "bg-white border-gray-200 text-rose-600 hover:bg-rose-50"
                }`}
              >
                ✕ Cancelar
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="p-3.5 border-t border-gray-100 bg-gray-50/90 text-right">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 border border-gray-200 rounded-xl cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}

