"use client";

import React, { useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { BeautyService } from "@/types/beauty";
import { InventoryItem } from "@/types/inventory";

interface ServiceModalProps {
  isOpen: boolean;
  onClose: () => void;
  /** Salva o serviço e devolve o id dele (necessário para gravar a ficha técnica). */
  onSave: (data: Partial<BeautyService>) => Promise<string | void>;
  serviceToEdit?: BeautyService | null;
  companyId: string;
}

interface FichaRow {
  key: string;
  inventory_item_id: string;
  quantity: string;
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

/** Sugestões de ciclo de retorno por categoria (o salão ajusta). */
const RETURN_SUGGESTIONS: Record<string, number> = {
  "Cabelo": 45,
  "Barba & Bigode": 20,
  "Unhas & Manicure": 15,
  "Sobrancelha & Cílios": 20,
  "Depilação": 30,
  "Estética Facial": 30,
};

function newRowKey() {
  return Math.random().toString(36).slice(2, 10);
}

export default function ServiceModal({
  isOpen,
  onClose,
  onSave,
  serviceToEdit,
  companyId,
}: ServiceModalProps) {
  const supabase = useMemo(() => createClient(), []);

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
  const [returnMode, setReturnMode] = useState<"auto" | "fixed" | "off">(
    serviceToEdit?.return_mode || "auto"
  );
  const [returnCycle, setReturnCycle] = useState(
    serviceToEdit?.return_cycle_days ? String(serviceToEdit.return_cycle_days) : ""
  );

  // Ficha técnica (insumos de estoque gastos no serviço)
  const [consumptionItems, setConsumptionItems] = useState<InventoryItem[]>([]);
  const [fichaRows, setFichaRows] = useState<FichaRow[]>([]);
  const [fichaLoaded, setFichaLoaded] = useState(false);
  const [fichaError, setFichaError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Carrega insumos disponíveis e a ficha atual do serviço — ANTES do return condicional (Regra dos Hooks)
  useEffect(() => {
    if (!isOpen || !companyId) return;
    let cancelled = false;

    async function loadFicha() {
      setFichaError(null);
      try {
        const { data: invData, error: invErr } = await supabase
          .from("inventory_items")
          .select("*")
          .eq("company_id", companyId)
          .eq("is_active", true)
          .in("purpose", ["internal_consumption", "hybrid"])
          .order("name");
        if (invErr) throw invErr;

        let rows: FichaRow[] = [];
        if (serviceToEdit?.id) {
          const { data: fichaData, error: fichaErr } = await supabase
            .from("beauty_service_materials")
            .select("inventory_item_id, quantity")
            .eq("service_id", serviceToEdit.id);
          if (fichaErr) throw fichaErr;
          rows = (fichaData || []).map((f: any) => ({
            key: newRowKey(),
            inventory_item_id: f.inventory_item_id,
            quantity: String(f.quantity),
          }));
        }

        if (cancelled) return;
        setConsumptionItems(invData || []);
        setFichaRows(rows);
        setFichaLoaded(true);
      } catch (err: any) {
        if (cancelled) return;
        console.error("Erro ao carregar ficha técnica:", err);
        setFichaError(
          "Não foi possível carregar a ficha técnica (a migration 044 já foi aplicada?). O serviço pode ser salvo normalmente."
        );
      }
    }

    loadFicha();
    return () => {
      cancelled = true;
    };
  }, [isOpen, companyId, serviceToEdit?.id, supabase]);

  const fichaEstimatedCost = useMemo(() => {
    return fichaRows.reduce((sum, r) => {
      const inv = consumptionItems.find((c) => c.id === r.inventory_item_id);
      const qty = parseFloat(r.quantity.replace(",", ".")) || 0;
      return sum + qty * (Number(inv?.average_cost) || 0);
    }, 0);
  }, [fichaRows, consumptionItems]);

  if (!isOpen) return null;

  function updateRow(key: string, field: "inventory_item_id" | "quantity", value: string) {
    setFichaRows((prev) => prev.map((r) => (r.key === key ? { ...r, [field]: value } : r)));
  }

  async function saveFicha(serviceId: string) {
    // Consolida linhas válidas (mesmo insumo repetido → soma as quantidades)
    const byItem = new Map<string, number>();
    for (const r of fichaRows) {
      const qty = parseFloat(r.quantity.replace(",", "."));
      if (!r.inventory_item_id || isNaN(qty) || qty <= 0) continue;
      byItem.set(r.inventory_item_id, (byItem.get(r.inventory_item_id) || 0) + qty);
    }

    const { error: delErr } = await supabase
      .from("beauty_service_materials")
      .delete()
      .eq("service_id", serviceId);
    if (delErr) throw delErr;

    if (byItem.size === 0) return;

    const { error: insErr } = await supabase.from("beauty_service_materials").insert(
      Array.from(byItem.entries()).map(([inventory_item_id, quantity]) => ({
        company_id: companyId,
        service_id: serviceId,
        inventory_item_id,
        quantity,
      }))
    );
    if (insErr) throw insErr;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("O nome do serviço é obrigatório.");
      return;
    }

    const cycle = parseInt(returnCycle, 10);
    if (returnMode === "fixed" && (!cycle || cycle < 1 || cycle > 730)) {
      setError("Informe o ciclo de retorno em dias (de 1 a 730) ou escolha outra opção de retorno.");
      return;
    }

    setSaving(true);
    setError(null);

    let savedId: string | void;
    try {
      savedId = await onSave({
        company_id: companyId,
        name: name.trim(),
        category,
        price: parseFloat(price) || 0,
        duration_minutes: parseInt(durationMinutes, 10) || 30,
        buffer_minutes: parseInt(bufferMinutes, 10) || 0,
        default_commission_pct: commissionPct ? parseFloat(commissionPct) : null,
        description: description.trim() || null,
        return_mode: returnMode,
        return_cycle_days: returnMode === "fixed" ? cycle : null,
      });
    } catch (err: any) {
      setError(err?.message || "Erro ao salvar serviço.");
      setSaving(false);
      return;
    }

    // Só grava a ficha se ela foi carregada (evita apagar uma ficha que não conseguimos ler)
    if (savedId && fichaLoaded) {
      try {
        await saveFicha(savedId);
      } catch (err: any) {
        setError(
          "O serviço foi salvo, mas a ficha técnica não: " + (err?.message || "erro desconhecido")
        );
        setSaving(false);
        return;
      }
    }

    setSaving(false);
    onClose();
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
                Defina o valor, a duração e os insumos gastos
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

          {/* Retorno previsto (CRM) */}
          <div className="bg-purple-50/50 border border-purple-100 rounded-xl p-3 space-y-2">
            <div>
              <span className="block text-xs font-bold text-purple-900">🔔 Retorno do cliente (CRM)</span>
              <span className="block text-[11px] text-purple-800/80">
                Quando lembrar o cliente de voltar para este serviço.
              </span>
            </div>
            <div className="space-y-1.5">
              {[
                {
                  id: "auto" as const,
                  label: "Automático",
                  hint: "Lembra só quem já tem ritmo próprio (fez 3+ vezes, com intervalos parecidos).",
                },
                {
                  id: "fixed" as const,
                  label: "Ciclo definido",
                  hint: "Usa o ritmo do cliente quando existir; senão, o ciclo abaixo.",
                },
                {
                  id: "off" as const,
                  label: "Não acompanhar",
                  hint: "Nunca lembra. Ex.: noiva, evento, adicionais.",
                },
              ].map((opt) => (
                <label key={opt.id} className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="radio"
                    name="return_mode"
                    checked={returnMode === opt.id}
                    onChange={() => {
                      setReturnMode(opt.id);
                      if (opt.id === "fixed" && !returnCycle && RETURN_SUGGESTIONS[category]) {
                        setReturnCycle(String(RETURN_SUGGESTIONS[category]));
                      }
                    }}
                    className="mt-0.5 text-primary focus:ring-primary/20"
                  />
                  <span className="text-[11px] leading-tight">
                    <strong className="text-gray-800">{opt.label}</strong>
                    <span className="block text-gray-500">{opt.hint}</span>
                  </span>
                </label>
              ))}
            </div>
            {returnMode === "fixed" && (
              <div className="flex items-center gap-2 pl-5">
                <span className="text-[11px] text-gray-700">Retorno a cada</span>
                <input
                  type="number"
                  min="1"
                  max="730"
                  value={returnCycle}
                  onChange={(e) => setReturnCycle(e.target.value)}
                  className="w-20 px-2 py-1.5 border border-purple-200 rounded-lg bg-white text-[11px] text-right font-bold"
                />
                <span className="text-[11px] text-gray-700">dias</span>
              </div>
            )}
          </div>

          {/* Ficha Técnica */}
          <div className="bg-amber-50/50 border border-amber-100 rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div>
                <span className="block text-xs font-bold text-amber-900">🧪 Ficha Técnica (insumos gastos)</span>
                <span className="block text-[11px] text-amber-800/80">
                  Baixados do estoque ao fechar a comanda. O custo pode ser descontado da comissão.
                </span>
              </div>
              {fichaRows.length > 0 && (
                <span className="text-[11px] font-bold text-amber-900 shrink-0">
                  Custo est.: R$ {fichaEstimatedCost.toFixed(2)}
                </span>
              )}
            </div>

            {fichaError ? (
              <p className="text-[11px] text-rose-700">{fichaError}</p>
            ) : !fichaLoaded ? (
              <p className="text-[11px] text-gray-400">Carregando insumos...</p>
            ) : consumptionItems.length === 0 ? (
              <p className="text-[11px] text-amber-800">
                Nenhum insumo de consumo interno cadastrado no Estoque ainda.
              </p>
            ) : (
              <>
                {fichaRows.map((r) => {
                  const inv = consumptionItems.find((c) => c.id === r.inventory_item_id);
                  return (
                    <div key={r.key} className="flex items-center gap-1.5">
                      <select
                        value={r.inventory_item_id}
                        onChange={(e) => updateRow(r.key, "inventory_item_id", e.target.value)}
                        className="flex-1 min-w-0 px-2 py-1.5 border border-amber-200 rounded-lg bg-white text-[11px]"
                      >
                        <option value="">Selecione o insumo...</option>
                        {consumptionItems.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                            {c.brand ? ` (${c.brand})` : ""}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        inputMode="decimal"
                        value={r.quantity}
                        onChange={(e) => updateRow(r.key, "quantity", e.target.value)}
                        placeholder="Qtd"
                        className="w-20 px-2 py-1.5 border border-amber-200 rounded-lg bg-white text-[11px] text-right font-bold"
                      />
                      <span className="text-[11px] text-gray-500 w-6">{inv?.unit || ""}</span>
                      <button
                        type="button"
                        onClick={() => setFichaRows((prev) => prev.filter((x) => x.key !== r.key))}
                        className="text-gray-300 hover:text-rose-600 px-1 cursor-pointer"
                        title="Remover insumo"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
                <button
                  type="button"
                  onClick={() =>
                    setFichaRows((prev) => [
                      ...prev,
                      { key: newRowKey(), inventory_item_id: "", quantity: "" },
                    ])
                  }
                  className="text-[11px] font-bold text-amber-800 hover:text-amber-950 cursor-pointer"
                >
                  + Adicionar insumo
                </button>
              </>
            )}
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
