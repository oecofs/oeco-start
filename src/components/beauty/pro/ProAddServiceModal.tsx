"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import Modal from "@/components/ui/Modal";
import { createClient } from "@/lib/supabase/client";
import { formatBRL, translateRpcError } from "@/lib/beauty/commission";
import type { ProService } from "@/components/beauty/pro/ProAppointmentModal";

interface FoundCustomer {
  customer_id: string;
  name: string;
  phone: string | null;
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  /** Chamado depois de gravar; a tela recarrega as listas. `warning` = aviso que a tela deve manter visível. */
  onSaved: (warning?: string) => void;
  companyId: string;
  services: ProService[];
  /** Comanda que vai receber o serviço. Se for null, abre uma comanda nova (com cliente). */
  order: { id: string; label: string } | null;
}

const INPUT =
  "w-full text-base sm:text-sm px-3.5 py-2.5 sm:py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent outline-none disabled:bg-gray-100 disabled:text-gray-500";
const LABEL = "block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1";

export default function ProAddServiceModal({ isOpen, onClose, onSaved, companyId, services, order }: Props) {
  const supabase = useMemo(() => createClient(), []);
  const [serviceId, setServiceId] = useState("");

  // Só usados em comanda nova
  const [pickedId, setPickedId] = useState<string | null>(null);
  const [pickedName, setPickedName] = useState("");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [term, setTerm] = useState("");
  const [results, setResults] = useState<FoundCustomer[]>([]);
  const [searching, setSearching] = useState(false);
  const searchSeq = useRef(0);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isNew = order === null;
  const orderId = order?.id ?? null;

  // Os serviços podem chegar com o modal já aberto: ref para não zerar o formulário
  const servicesRef = useRef(services);
  servicesRef.current = services;

  useEffect(() => {
    if (!isOpen) return;
    setServiceId(servicesRef.current[0]?.id ?? "");
    setPickedId(null);
    setPickedName("");
    setName("");
    setPhone("");
    setTerm("");
    setResults([]);
    setError(null);
  }, [isOpen, orderId]);

  useEffect(() => {
    if (isOpen && !serviceId && services[0]) setServiceId(services[0].id);
  }, [isOpen, serviceId, services]);

  // Busca de cliente: só quem ele já atendeu (a função do banco decide)
  useEffect(() => {
    const t = term.trim();
    if (!isOpen || !isNew || t.length < 2) {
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
  }, [term, isOpen, isNew, companyId, supabase]);

  function pick(c: FoundCustomer) {
    setPickedId(c.customer_id);
    setPickedName(c.name);
    setPhone(c.phone || "");
    setTerm("");
    setResults([]);
  }

  function clearPicked() {
    setPickedId(null);
    setPickedName("");
    setPhone("");
  }

  async function handleSave() {
    if (!serviceId) {
      setError("Escolha o serviço.");
      return;
    }
    if (isNew && !pickedId && !name.trim()) {
      setError("Busque um cliente ou digite o nome dele.");
      return;
    }
    if (isNew && !pickedId && !phone.trim()) {
      setError("Informe o telefone do cliente.");
      return;
    }
    setSaving(true);
    setError(null);

    let targetOrderId = orderId;
    if (isNew) {
      const { data, error: openError } = await supabase.rpc("pro_open_order", {
        p_company_id: companyId,
        p_customer_id: pickedId,
        p_customer_name: pickedId ? null : name.trim(),
        p_customer_phone: pickedId ? null : phone.trim(),
        p_appointment_id: null,
      });
      if (openError) {
        setSaving(false);
        setError(translateRpcError(openError.message));
        return;
      }
      targetOrderId = data as string;
    }

    const { error: addError } = await supabase.rpc("pro_add_service_item", {
      p_company_id: companyId,
      p_order_id: targetOrderId,
      p_service_id: serviceId,
    });
    setSaving(false);
    if (addError) {
      if (isNew) {
        // A comanda já foi aberta: a tela recarrega para ela aparecer e mostra o
        // aviso; o serviço se lança de novo pelo botão da própria comanda.
        onSaved(`A comanda foi aberta, mas o serviço não foi lançado: ${translateRpcError(addError.message)}`);
        onClose();
        return;
      }
      setError(translateRpcError(addError.message));
      return;
    }
    onSaved();
    onClose();
  }

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      icon="📝"
      title={isNew ? "Nova comanda" : "Lançar meu serviço"}
      subtitle={order?.label}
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
            {saving ? "Salvando..." : isNew ? "Abrir comanda" : "Lançar serviço"}
          </button>
        </>
      }
    >
      {error && (
        <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-sm sm:text-xs text-red-700">
          {error}
        </div>
      )}

      {isNew && (
        <div className="space-y-2">
          <label className={LABEL}>Cliente</label>
          {pickedId ? (
            <div className="flex items-center justify-between gap-2 p-3 rounded-lg bg-gray-50 border border-gray-200">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-800 truncate">{pickedName}</p>
                {phone && <p className="text-xs text-gray-500">{phone}</p>}
              </div>
              <button
                type="button"
                onClick={clearPicked}
                className="shrink-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm sm:text-xs font-semibold text-primary hover:underline cursor-pointer"
              >
                Trocar
              </button>
            </div>
          ) : (
            <>
              <input
                type="text"
                value={term}
                onChange={(e) => setTerm(e.target.value)}
                placeholder="Buscar cliente que você já atendeu"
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
                className={INPUT}
              />
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Telefone com DDD"
                className={INPUT}
              />
            </>
          )}
        </div>
      )}

      <div>
        <label className={LABEL}>Serviço</label>
        <select value={serviceId} onChange={(e) => setServiceId(e.target.value)} className={INPUT}>
          {services.length === 0 && <option value="">Nenhum serviço disponível</option>}
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} — {formatBRL(Number(s.price))}
            </option>
          ))}
        </select>
      </div>
    </Modal>
  );
}
