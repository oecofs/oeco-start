"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Modal from "@/components/ui/Modal";
import { createClient } from "@/lib/supabase/client";
import { formatBRL, translateRpcError } from "@/lib/beauty/commission";
import { saoPauloParts, spToIso } from "@/lib/beauty/proAgendaTime";

export interface ProService {
  id: string;
  name: string;
  category: string | null;
  price: number;
  duration_minutes: number;
  buffer_minutes: number;
}

export interface ProAppointment {
  id: string;
  start_time: string;
  end_time: string;
  /** Nome do serviço */
  title: string;
  service_id: string;
  customer_id: string | null;
  customer_name: string;
  /** Só vem preenchido se o salão liberou o telefone para este profissional */
  customer_phone: string | null;
  status: string;
  notes: string | null;
  order_id: string | null;
}

interface FoundCustomer {
  customer_id: string;
  name: string;
  phone: string | null;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onSaved: () => void;
  companyId: string;
  services: ProService[];
  /** Agendamento que está sendo editado (null = novo). */
  appointment: ProAppointment | null;
  /** Dia (AAAA-MM-DD) sugerido para um agendamento novo. */
  defaultDate: string;
}

const INPUT =
  "w-full text-base sm:text-sm px-3.5 py-2.5 sm:py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent outline-none disabled:bg-gray-100 disabled:text-gray-500";
const LABEL = "block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1";

export default function ProAppointmentModal({
  isOpen,
  onClose,
  onSaved,
  companyId,
  services,
  appointment,
  defaultDate,
}: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [serviceId, setServiceId] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState("09:00");
  const [notes, setNotes] = useState("");

  // Cliente escolhido na busca (ou o cliente já gravado no agendamento)
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [pickedName, setPickedName] = useState("");
  // Cliente novo (ou antigo, sem cadastro): nome e telefone digitados
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  const [term, setTerm] = useState("");
  const [results, setResults] = useState<FoundCustomer[]>([]);
  const [searching, setSearching] = useState(false);
  const searchSeq = useRef(0);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locked = !!appointment?.order_id;

  // Os serviços podem chegar com o modal já aberto: guardo numa ref para não
  // zerar o formulário que a pessoa está preenchendo.
  const servicesRef = useRef(services);
  servicesRef.current = services;

  useEffect(() => {
    if (!isOpen) return;
    if (appointment) {
      const s = saoPauloParts(appointment.start_time);
      setServiceId(appointment.service_id);
      setDate(s.date);
      setTime(s.time);
      setNotes(appointment.notes || "");
      setPickedId(appointment.customer_id);
      setPickedName(appointment.customer_name);
      setName(appointment.customer_name);
      setPhone(appointment.customer_phone || "");
    } else {
      setServiceId(servicesRef.current[0]?.id ?? "");
      setDate(defaultDate);
      setTime("09:00");
      setNotes("");
      setPickedId(null);
      setPickedName("");
      setName("");
      setPhone("");
    }
    setTerm("");
    setResults([]);
    setError(null);
  }, [isOpen, appointment, defaultDate]);

  // Agendamento novo: escolhe o primeiro serviço quando a lista chega
  useEffect(() => {
    if (isOpen && !appointment && !serviceId && services[0]) setServiceId(services[0].id);
  }, [isOpen, appointment, serviceId, services]);

  // Busca de cliente: só quem ele já atendeu (a função do banco decide)
  useEffect(() => {
    const t = term.trim();
    if (!isOpen || t.length < 2) {
      setResults([]);
      setSearching(false);
      return;
    }
    const seq = ++searchSeq.current;
    setSearching(true);
    const timer = setTimeout(async () => {
      const { data, error: rpcError } = await supabase.rpc("pro_search_customers", {
        p_company_id: companyId,
        p_term: t,
      });
      if (seq !== searchSeq.current) return;
      setSearching(false);
      if (rpcError) {
        setError(translateRpcError(rpcError.message));
        return;
      }
      setResults((data || []) as FoundCustomer[]);
    }, 300);
    return () => clearTimeout(timer);
  }, [term, isOpen, companyId, supabase]);

  function pick(c: FoundCustomer) {
    setPickedId(c.customer_id);
    setPickedName(c.name);
    setName(c.name);
    setPhone(c.phone || "");
    setTerm("");
    setResults([]);
  }

  function clearPicked() {
    setPickedId(null);
    setPickedName("");
    setName("");
    setPhone("");
  }

  async function handleSave() {
    if (!serviceId) {
      setError("Escolha o serviço.");
      return;
    }
    if (!date || !time) {
      setError("Informe o dia e a hora.");
      return;
    }
    if (!pickedId && !name.trim()) {
      setError("Busque um cliente ou digite o nome dele.");
      return;
    }
    if (!pickedId && !phone.trim()) {
      setError("Informe o telefone do cliente.");
      return;
    }
    setSaving(true);
    setError(null);
    // Cliente escolhido (ou o já gravado no agendamento): vai só o id.
    // Cliente novo: nome e telefone.
    const { error: rpcError } = await supabase.rpc("pro_save_appointment", {
      p_company_id: companyId,
      p_appointment_id: appointment?.id ?? null,
      p_service_id: serviceId,
      p_start_time: spToIso(date, time),
      p_customer_id: pickedId,
      p_customer_name: pickedId ? null : name.trim(),
      p_customer_phone: pickedId ? null : phone.trim(),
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

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      icon="📅"
      title={appointment ? "Editar agendamento" : "Novo agendamento"}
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
      {locked && (
        <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-sm sm:text-xs text-amber-800">
          Este agendamento já tem comanda. Você pode mudar o dia, a hora e a observação, mas o serviço e o cliente
          ficam como estão.
        </div>
      )}

      <div>
        <label className={LABEL}>Serviço</label>
        <select
          value={serviceId}
          onChange={(e) => setServiceId(e.target.value)}
          disabled={locked}
          className={INPUT}
        >
          {services.length === 0 && !appointment && <option value="">Nenhum serviço disponível</option>}
          {appointment && !services.some((s) => s.id === appointment.service_id) && (
            <option value={appointment.service_id}>{appointment.title}</option>
          )}
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {s.duration_minutes} min — {formatBRL(Number(s.price))}
            </option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className={LABEL}>Dia</label>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} className={INPUT} />
        </div>
        <div>
          <label className={LABEL}>Hora</label>
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} className={INPUT} />
        </div>
      </div>

      <div className="space-y-2">
        <label className={LABEL}>Cliente</label>
        {pickedId ? (
          <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-gray-50 border border-gray-200">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-gray-800 truncate">{pickedName}</p>
              {phone && <p className="text-xs text-gray-500">{phone}</p>}
            </div>
            {!locked && (
              <button
                type="button"
                onClick={clearPicked}
                className="shrink-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm sm:text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                Trocar
              </button>
            )}
          </div>
        ) : (
          <>
            <input
              type="text"
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Buscar cliente que você já atendeu"
              disabled={locked}
              className={INPUT}
            />
            {searching && <p className="text-xs text-gray-500">Buscando...</p>}
            {results.length > 0 && (
              <ul className="border border-gray-200 rounded-lg divide-y divide-gray-100 max-h-48 overflow-y-auto overscroll-contain">
                {results.map((c) => (
                  <li key={c.customer_id}>
                    <button
                      type="button"
                      onClick={() => pick(c)}
                      className="w-full text-left min-h-[44px] px-3 py-2 hover:bg-gray-50 cursor-pointer"
                    >
                      <span className="block text-sm font-semibold text-gray-800">{c.name}</span>
                      {c.phone && <span className="block text-xs text-gray-500">{c.phone}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {!searching && term.trim().length >= 2 && results.length === 0 && (
              <p className="text-xs text-gray-500">Ninguém encontrado. Digite abaixo para cadastrar um cliente novo.</p>
            )}
            <p className="text-xs text-gray-500 pt-1">Cliente novo? Digite nome e telefone:</p>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Nome do cliente"
              disabled={locked}
              className={INPUT}
            />
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="Telefone com DDD"
              disabled={locked}
              className={INPUT}
            />
          </>
        )}
      </div>

      <div>
        <label className={LABEL}>Observação (opcional)</label>
        <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2} className={INPUT} />
      </div>
    </Modal>
  );
}
