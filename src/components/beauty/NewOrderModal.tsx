"use client";

import React, { useState, useEffect } from "react";
import { createClient } from "@/lib/supabase/client";
import { BeautyOrder } from "@/types/beauty";

interface NewOrderModalProps {
  isOpen: boolean;
  onClose: () => void;
  companyId: string;
  onSave: (data: {
    customer_id?: string | null;
    customer_name: string;
    customer_phone?: string | null;
    notes?: string | null;
  }) => Promise<void>;
  prefilledCustomer?: {
    id?: string | null;
    name: string;
    phone?: string | null;
  } | null;
}

export default function NewOrderModal({
  isOpen,
  onClose,
  companyId,
  onSave,
  prefilledCustomer,
}: NewOrderModalProps) {
  const supabase = createClient();

  const [customerMode, setCustomerMode] = useState<"search" | "new">("search");
  const [searchTerm, setSearchTerm] = useState("");
  const [customers, setCustomers] = useState<any[]>([]);
  const [loadingCustomers, setLoadingCustomers] = useState(false);

  // Cliente selecionado ou digitado
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [customerName, setCustomerName] = useState("");
  const [customerPhone, setCustomerPhone] = useState("");
  const [notes, setNotes] = useState("");

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Carrega lista de clientes ao abrir
  useEffect(() => {
    if (!isOpen || !companyId) return;

    if (prefilledCustomer) {
      setSelectedCustomerId(prefilledCustomer.id || null);
      setCustomerName(prefilledCustomer.name || "");
      setCustomerPhone(prefilledCustomer.phone || "");
      setCustomerMode("new");
      return;
    }

    async function loadCustomers() {
      setLoadingCustomers(true);
      try {
        const { data, error: err } = await supabase
          .from("customers")
          .select("id, name, phone")
          .eq("company_id", companyId)
          .order("name")
          .limit(50);

        if (!err && data) {
          setCustomers(data);
        }
      } catch (e) {
        console.error(e);
      } finally {
        setLoadingCustomers(false);
      }
    }

    loadCustomers();
  }, [isOpen, companyId, prefilledCustomer]);

  if (!isOpen) return null;

  // Filtragem local de clientes
  const filteredCustomers = customers.filter(
    (c) =>
      c.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (c.phone && c.phone.includes(searchTerm))
  );

  function formatPhone(val: string) {
    const raw = val.replace(/\D/g, "").slice(0, 11);
    if (raw.length <= 2) return raw;
    if (raw.length <= 7) return `(${raw.slice(0, 2)}) ${raw.slice(2)}`;
    return `(${raw.slice(0, 2)}) ${raw.slice(2, 7)}-${raw.slice(7)}`;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!customerName.trim()) {
      setError("Por favor, selecione ou informe o nome do cliente.");
      return;
    }

    setSaving(true);
    try {
      await onSave({
        customer_id: selectedCustomerId,
        customer_name: customerName.trim(),
        customer_phone: customerPhone.trim() || null,
        notes: notes.trim() || null,
      });
      onClose();
    } catch (err: any) {
      setError(err.message || "Erro ao abrir nova comanda.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-3xl max-w-md w-full shadow-2xl border border-gray-100 flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        {/* Header */}
        <div className="p-5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-purple-100 text-purple-700 flex items-center justify-center text-lg font-bold shadow-2xs">
              🧾
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                Nova Comanda Balcão
              </h2>
              <p className="text-xs text-gray-400">
                Inicie um novo atendimento presencial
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

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 text-xs rounded-xl font-semibold">
              ⚠️ {error}
            </div>
          )}

          {/* Abas: Buscar Cliente vs Novo Cliente */}
          {!prefilledCustomer && (
            <div className="flex p-1 bg-gray-100 rounded-xl text-xs font-bold">
              <button
                type="button"
                onClick={() => {
                  setCustomerMode("search");
                  setSelectedCustomerId(null);
                  setCustomerName("");
                  setCustomerPhone("");
                }}
                className={`flex-1 py-1.5 rounded-lg transition-all cursor-pointer ${
                  customerMode === "search"
                    ? "bg-white text-gray-900 shadow-2xs"
                    : "text-gray-500 hover:text-gray-800"
                }`}
              >
                🔍 Cliente Cadastrado
              </button>
              <button
                type="button"
                onClick={() => {
                  setCustomerMode("new");
                  setSelectedCustomerId(null);
                  setCustomerName("");
                  setCustomerPhone("");
                }}
                className={`flex-1 py-1.5 rounded-lg transition-all cursor-pointer ${
                  customerMode === "new"
                    ? "bg-white text-gray-900 shadow-2xs"
                    : "text-gray-500 hover:text-gray-800"
                }`}
              >
                ➕ Cliente Novo / Avulso
              </button>
            </div>
          )}

          {/* MODO BUSCA */}
          {customerMode === "search" ? (
            <div className="space-y-2">
              <label className="block text-xs font-bold text-gray-700">
                Pesquisar Cliente *
              </label>
              <input
                type="text"
                placeholder="Digite o nome ou telefone..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full px-3.5 py-2.5 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
              />

              {/* Lista filtrada de clientes */}
              <div className="max-h-40 overflow-y-auto border border-gray-200 rounded-xl divide-y divide-gray-100 bg-slate-50/50">
                {loadingCustomers ? (
                  <p className="p-3 text-center text-xs text-gray-400">Carregando clientes...</p>
                ) : filteredCustomers.length === 0 ? (
                  <div className="p-3 text-center text-xs text-gray-500">
                    Nenhum cliente encontrado.{" "}
                    <button
                      type="button"
                      onClick={() => setCustomerMode("new")}
                      className="text-primary font-bold underline cursor-pointer"
                    >
                      Cadastrar novo?
                    </button>
                  </div>
                ) : (
                  filteredCustomers.map((c) => {
                    const isSelected = selectedCustomerId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setSelectedCustomerId(c.id);
                          setCustomerName(c.name);
                          setCustomerPhone(c.phone || "");
                        }}
                        className={`w-full text-left p-2.5 text-xs transition-colors cursor-pointer flex items-center justify-between ${
                          isSelected
                            ? "bg-purple-100/70 font-bold text-purple-900"
                            : "hover:bg-white text-gray-800"
                        }`}
                      >
                        <div>
                          <span className="block font-semibold">{c.name}</span>
                          {c.phone && (
                            <span className="text-[11px] text-gray-400 font-mono">
                              {c.phone}
                            </span>
                          )}
                        </div>
                        {isSelected && <span className="text-purple-700 font-bold">✓ Selecionado</span>}
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          ) : (
            /* MODO NOVO CLIENTE */
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Nome do Cliente *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Camila Rodrigues"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-semibold"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  WhatsApp / Celular (Opcional)
                </label>
                <input
                  type="tel"
                  placeholder="(99) 99999-9999"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(formatPhone(e.target.value))}
                  className="w-full px-3.5 py-2.5 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-mono"
                />
              </div>
            </div>
          )}

          {/* Observações / Mesa / Cadeira */}
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1">
              Observações / Identificador (Opcional)
            </label>
            <input
              type="text"
              placeholder="Ex: Cadeira 02, Mesa 4, Pediu café"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full px-3.5 py-2.5 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
            />
          </div>

          {/* Footer Buttons */}
          <div className="pt-3 border-t border-gray-100 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-gray-600 hover:bg-gray-100 rounded-xl cursor-pointer"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2.5 bg-primary hover:bg-primary-dark text-white text-xs font-bold rounded-xl shadow-xs transition-all cursor-pointer flex items-center gap-2"
            >
              {saving ? "Abrindo..." : "Abrir Comanda ➔"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

