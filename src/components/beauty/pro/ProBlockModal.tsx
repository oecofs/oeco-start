"use client";

import React, { useEffect, useMemo, useState } from "react";
import Modal from "@/components/ui/Modal";
import { createClient } from "@/lib/supabase/client";
import { translateRpcError } from "@/lib/beauty/commission";
import { saoPauloParts, spToIso } from "@/lib/beauty/proAgendaTime";

export interface ProBlock {
  id: string;
  start_time: string;
  end_time: string;
  title: string;
  notes: string | null;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  companyId: string;
  /** Bloqueio que está sendo editado (null = novo). */
  block: ProBlock | null;
  /** Dia (AAAA-MM-DD) sugerido para um bloqueio novo. */
  defaultDate: string;
}

const INPUT =
  "w-full text-base sm:text-sm px-3.5 py-2.5 sm:py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent outline-none";
const LABEL = "block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1";

export default function ProBlockModal({ isOpen, onClose, onSaved, companyId, block, defaultDate }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(defaultDate);
  // Bloqueio de vários dias (criado pelo dono): mantém o dia final como está
  const [endDate, setEndDate] = useState(defaultDate);
  const [multiDay, setMultiDay] = useState(false);
  const [startHour, setStartHour] = useState("12:00");
  const [endHour, setEndHour] = useState("13:00");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    if (block) {
      const s = saoPauloParts(block.start_time);
      const e = saoPauloParts(block.end_time);
      setTitle(block.title);
      setDate(s.date);
      setEndDate(e.date);
      setMultiDay(e.date !== s.date);
      setStartHour(s.time);
      setEndHour(e.time);
      setNotes(block.notes || "");
    } else {
      setTitle("");
      setDate(defaultDate);
      setEndDate(defaultDate);
      setMultiDay(false);
      setStartHour("12:00");
      setEndHour("13:00");
      setNotes("");
    }
    setConfirmDelete(false);
    setError(null);
  }, [isOpen, block, defaultDate]);

  async function handleSave() {
    if (!title.trim()) {
      setError("Informe o motivo do bloqueio.");
      return;
    }
    if (!date || !startHour || !endHour) {
      setError("Informe o dia e os horários.");
      return;
    }
    const finalDate = multiDay ? endDate : date;
    if (spToIso(finalDate, endHour) <= spToIso(date, startHour)) {
      setError("O fim deve ser depois do início.");
      return;
    }
    setSaving(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc("pro_save_block", {
      p_company_id: companyId,
      p_block_id: block?.id ?? null,
      p_title: title.trim(),
      p_start: spToIso(date, startHour),
      p_end: spToIso(finalDate, endHour),
      p_notes: notes.trim() || null,
    });
    setSaving(false);
    if (rpcError) {
      setError(translateRpcError(rpcError.message));
      return;
    }
    onSaved();
    onClose();
  }

  async function handleDelete() {
    if (!block) return;
    setSaving(true);
    setError(null);
    const { error: rpcError } = await supabase.rpc("pro_delete_block", {
      p_company_id: companyId,
      p_block_id: block.id,
    });
    setSaving(false);
    if (rpcError) {
      setError(translateRpcError(rpcError.message));
      return;
    }
    onSaved();
    onClose();
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      icon="🚫"
      title={block ? "Editar bloqueio" : "Bloquear horário"}
      subtitle="Pausa, folga ou compromisso: ninguém marca nesse horário"
      maxWidth="md"
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-3 sm:py-2 text-sm sm:text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50 transition-colors cursor-pointer"
          >
            Cancelar
          </button>
          {block && !confirmDelete && (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-3 sm:py-2 text-sm sm:text-xs font-semibold text-red-700 bg-white border border-red-200 rounded-lg hover:bg-red-50 transition-colors cursor-pointer"
            >
              Apagar bloqueio
            </button>
          )}
          {block && confirmDelete && (
            <button
              type="button"
              onClick={handleDelete}
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-3 sm:py-2 text-sm sm:text-xs font-bold text-white bg-red-600 rounded-lg hover:bg-red-700 transition-colors cursor-pointer disabled:opacity-50"
            >
              {saving ? "Apagando..." : "Sim, apagar"}
            </button>
          )}
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-5 py-3 sm:py-2 text-sm sm:text-xs font-bold text-white bg-primary rounded-lg shadow-sm hover:opacity-90 transition-opacity cursor-pointer disabled:opacity-50"
          >
            {saving ? "Salvando..." : "Salvar"}
          </button>
        </>
      }
    >
      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm sm:text-xs text-red-700">
          {error}
        </div>
      )}
      <div>
        <label className={LABEL}>Motivo</label>
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Ex: Almoço, consulta, folga"
          className={INPUT}
        />
      </div>
      <div>
        <label className={LABEL}>Dia</label>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={INPUT} />
      </div>
      {multiDay && (
        <div>
          <label className={LABEL}>Até o dia</label>
          <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className={INPUT} />
        </div>
      )}
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={LABEL}>De</label>
          <input type="time" value={startHour} onChange={(e) => setStartHour(e.target.value)} className={INPUT} />
        </div>
        <div>
          <label className={LABEL}>Até</label>
          <input type="time" value={endHour} onChange={(e) => setEndHour(e.target.value)} className={INPUT} />
        </div>
      </div>
      <div>
        <label className={LABEL}>Observação (opcional)</label>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className={INPUT}
        />
      </div>
    </Modal>
  );
}
