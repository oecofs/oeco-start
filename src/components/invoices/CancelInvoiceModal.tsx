"use client";

import React, { useEffect, useState } from "react";
import { NfseInvoice } from "./types";

interface CancelInvoiceModalProps {
  invoice: NfseInvoice | null;
  onClose: () => void;
  onCancelled: (invoiceRow: any) => void;
}

// cMotivo aceitos pela Sefin Nacional no evento de cancelamento (e101101)
const REASONS = [
  { code: "1", label: "Erro na emissão" },
  { code: "2", label: "Serviço não prestado" },
  { code: "9", label: "Outros" },
];

export default function CancelInvoiceModal({ invoice, onClose, onCancelled }: CancelInvoiceModalProps) {
  const [reasonCode, setReasonCode] = useState("1");
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    setReasonCode("1");
    setReason("");
    setError("");
  }, [invoice?.id]);

  if (!invoice) return null;

  const reasonLength = reason.trim().length;
  const valid = reasonLength >= 15 && reasonLength <= 255;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    setSubmitting(true);
    setError("");
    try {
      const res = await fetch(`/api/invoices/${invoice.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason_code: reasonCode, reason: reason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || "A Sefin Nacional não registrou o cancelamento.");
      onCancelled(data.invoice);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
      <form onSubmit={handleSubmit} className="bg-white rounded-3xl shadow-2xl border border-slate-200 w-full max-w-md p-6 space-y-4">
        <div>
          <h2 className="text-base font-black text-slate-900">Cancelar NFS-e nº {invoice.number}</h2>
          <p className="text-xs text-slate-500 mt-1">
            {invoice.customer_name} • R$ {invoice.amount.toLocaleString("pt-BR", { minimumFractionDigits: 2 })}
          </p>
        </div>

        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-[11px] text-amber-900">
          O cancelamento é registrado na Sefin Nacional e não pode ser desfeito. Depois do prazo definido pelo seu
          município, o cancelamento pode depender de análise da prefeitura.
        </div>

        <div>
          <label className="text-[11px] font-bold text-slate-700 block mb-1">Motivo</label>
          <select
            value={reasonCode}
            onChange={(e) => setReasonCode(e.target.value)}
            className="w-full text-xs font-bold text-slate-800 bg-white border border-slate-200 rounded-xl px-3 py-2"
          >
            {REASONS.map((r) => (
              <option key={r.code} value={r.code}>
                {r.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="text-[11px] font-bold text-slate-700 block mb-1">Justificativa</label>
          <textarea
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            maxLength={255}
            placeholder="Ex: Valor do serviço informado incorretamente na emissão."
            className="w-full text-xs text-slate-800 bg-white border border-slate-200 rounded-xl p-3"
          />
          <span className={`text-[10px] block ${valid || reasonLength === 0 ? "text-slate-400" : "text-rose-600"}`}>
            {reasonLength}/255 — mínimo de 15 caracteres
          </span>
        </div>

        {error && <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800">{error}</div>}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50"
          >
            Voltar
          </button>
          <button
            type="submit"
            disabled={!valid || submitting}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-black disabled:opacity-50"
          >
            {submitting ? "Registrando..." : "Confirmar cancelamento"}
          </button>
        </div>
      </form>
    </div>
  );
}
