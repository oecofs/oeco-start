"use client";

import React, { useState } from "react";
import { CrmTemplates, DEFAULT_TEMPLATES, renderTemplate } from "@/lib/beauty/crm";

interface CrmTemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  initial: CrmTemplates;
  salonName: string;
  bookingLink: string;
  onSave: (templates: CrmTemplates) => Promise<void> | void;
  /** Sem permissão de edição (só administradores alteram). */
  readOnly?: boolean;
  /** "Salvas para toda a empresa" ou "salvas neste navegador" */
  storageNote: string;
  /** Ex.: "Alterado por Maria em 02/12/2026 14:30" */
  lastChange?: string | null;
}

const FIELDS: { key: keyof CrmTemplates; label: string }[] = [
  { key: "at_risk", label: "⚠️ Clientes em risco (sumidos)" },
  { key: "vip", label: "⭐ VIPs (agradecimento)" },
  { key: "return", label: "🔔 Retorno previsto (hora de voltar para o serviço)" },
];

export default function CrmTemplatesModal({
  isOpen,
  onClose,
  initial,
  salonName,
  bookingLink,
  onSave,
  readOnly = false,
  storageNote,
  lastChange,
}: CrmTemplatesModalProps) {
  const [values, setValues] = useState<CrmTemplates>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-gray-100 flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center text-lg">
              💬
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">Mensagens do WhatsApp</h2>
              <p className="text-xs text-gray-500">Texto que já abre pronto ao clicar em WhatsApp</p>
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

        <div className="p-4 sm:p-5 space-y-4">
          <div className="text-[11px] text-gray-600 bg-slate-50 border border-gray-200 rounded-xl p-2.5">
            Use <code className="font-mono bg-white px-1 rounded">{"{nome}"}</code> (primeiro nome do cliente),{" "}
            <code className="font-mono bg-white px-1 rounded">{"{salao}"}</code>,{" "}
            <code className="font-mono bg-white px-1 rounded">{"{link}"}</code> (agendamento online) e{" "}
            <code className="font-mono bg-white px-1 rounded">{"{profissional}"}</code> (profissional favorito) e, na
            mensagem de retorno,{" "}
            <code className="font-mono bg-white px-1 rounded">{"{servico}"}</code> (serviço que está vencendo).
            A mensagem pode ser ajustada no próprio WhatsApp antes de enviar.
          </div>

          {FIELDS.map(({ key, label }) => (
            <div key={key} className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-gray-800">{label}</label>
                {!readOnly && (
                  <button
                    type="button"
                    onClick={() => setValues((v) => ({ ...v, [key]: DEFAULT_TEMPLATES[key] }))}
                    className="text-[11px] font-semibold text-gray-500 hover:text-gray-800 cursor-pointer"
                  >
                    Restaurar padrão
                  </button>
                )}
              </div>
              <textarea
                rows={3}
                value={values[key]}
                readOnly={readOnly}
                onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
                className={`w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs ${
                  readOnly ? "bg-gray-50 text-gray-600" : ""
                }`}
              />
              <p className="text-[11px] text-gray-500 bg-emerald-50/60 border border-emerald-100 rounded-lg p-2 whitespace-pre-wrap">
                <strong className="text-emerald-800">Prévia:</strong>{" "}
                {renderTemplate(values[key], {
                  nome: "Maria",
                  salao: salonName,
                  link: bookingLink,
                  profissional: "Ana",
                  servico: "Manicure",
                })}
              </p>
            </div>
          ))}

          <div className="text-[11px] text-gray-400 space-y-0.5">
            <p>{storageNote}</p>
            {lastChange && <p>{lastChange}</p>}
            {readOnly && (
              <p className="text-amber-700 font-semibold">
                🔒 Só administradores da empresa podem alterar as mensagens.
              </p>
            )}
          </div>

          {error && (
            <div className="p-2.5 rounded-xl border border-rose-200 bg-rose-50 text-[11px] text-rose-800 font-semibold">
              {error}
            </div>
          )}

          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2 pt-3 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 border border-gray-200 sm:border-transparent rounded-xl cursor-pointer"
            >
              {readOnly ? "Fechar" : "Cancelar"}
            </button>
            {!readOnly && (
              <button
                type="button"
                disabled={saving || !values.at_risk.trim() || !values.vip.trim() || !values.return.trim()}
                onClick={async () => {
                  setSaving(true);
                  setError(null);
                  try {
                    await onSave(values);
                    onClose();
                  } catch (err: any) {
                    setError("Não foi possível salvar: " + (err?.message || err));
                  } finally {
                    setSaving(false);
                  }
                }}
                className="w-full sm:w-auto px-5 py-2 bg-primary hover:bg-primary-dark text-white text-xs font-bold rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
              >
                {saving ? "Salvando..." : "Salvar Mensagens"}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
