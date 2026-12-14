"use client";

import React, { useState } from "react";
import {
  CommissionSettingsValues,
  formatBRL,
} from "@/lib/beauty/commission";
import { BeautyDiscountPolicy, BeautySplitPolicy } from "@/types/beauty";

interface CommissionSettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  initial: CommissionSettingsValues;
  onSave: (values: CommissionSettingsValues) => Promise<void>;
}

type FeeField = "debit_fee_pct" | "credit_fee_pct" | "credit_installment_fee_pct" | "pix_fee_pct";

const FEE_FIELDS: { field: FeeField; label: string }[] = [
  { field: "debit_fee_pct", label: "Débito" },
  { field: "credit_fee_pct", label: "Crédito à vista" },
  { field: "credit_installment_fee_pct", label: "Crédito parcelado" },
  { field: "pix_fee_pct", label: "Pix (maquininha)" },
];

// Exemplo usado nas explicações: serviço R$ 200, comissão 50%, desconto R$ 20, crédito 3%, insumos R$ 30
function PolicyOption<T extends string>({
  name,
  value,
  current,
  onChange,
  title,
  example,
}: {
  name: string;
  value: T;
  current: T;
  onChange: (v: T) => void;
  title: string;
  example: string;
}) {
  const active = current === value;
  return (
    <label
      className={`flex-1 p-2.5 rounded-xl border cursor-pointer transition-all ${
        active ? "border-primary bg-primary/5" : "border-gray-200 hover:border-gray-300 bg-white"
      }`}
    >
      <div className="flex items-center gap-2">
        <input
          type="radio"
          name={name}
          checked={active}
          onChange={() => onChange(value)}
          className="text-primary focus:ring-primary/20"
        />
        <span className="text-xs font-bold text-gray-900">{title}</span>
      </div>
      <span className="block text-[11px] text-gray-500 mt-1 pl-5">{example}</span>
    </label>
  );
}

export default function CommissionSettingsModal({
  isOpen,
  onClose,
  initial,
  onSave,
}: CommissionSettingsModalProps) {
  const [fees, setFees] = useState<Record<FeeField, string>>({
    debit_fee_pct: String(initial.debit_fee_pct ?? 0),
    credit_fee_pct: String(initial.credit_fee_pct ?? 0),
    credit_installment_fee_pct: String(initial.credit_installment_fee_pct ?? 0),
    pix_fee_pct: String(initial.pix_fee_pct ?? 0),
  });
  const [discountPolicy, setDiscountPolicy] = useState<BeautyDiscountPolicy>(initial.discount_policy);
  const [cardFeePolicy, setCardFeePolicy] = useState<BeautySplitPolicy>(initial.card_fee_policy);
  const [materialPolicy, setMaterialPolicy] = useState<BeautySplitPolicy>(initial.material_cost_policy);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = {} as Record<FeeField, number>;
    for (const { field, label } of FEE_FIELDS) {
      const n = parseFloat(fees[field].replace(",", "."));
      if (isNaN(n) || n < 0 || n > 100) {
        setError(`Taxa de ${label} inválida (use um número entre 0 e 100).`);
        return;
      }
      parsed[field] = n;
    }

    setSaving(true);
    setError(null);
    try {
      await onSave({
        ...parsed,
        discount_policy: discountPolicy,
        card_fee_policy: cardFeePolicy,
        material_cost_policy: materialPolicy,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || "Erro ao salvar configurações.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-gray-100 flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center text-lg">
              ⚙️
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">Configurações de Comissão</h2>
              <p className="text-xs text-gray-500">
                Taxas da maquininha e regras de rateio do acerto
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

        <form onSubmit={handleSubmit} className="p-4 sm:p-5 space-y-5">
          {/* Taxas */}
          <div className="space-y-2">
            <span className="block text-xs font-extrabold uppercase tracking-wider text-gray-700">
              💳 Taxas da maquininha (%)
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              {FEE_FIELDS.map(({ field, label }) => (
                <div key={field}>
                  <label className="block text-[11px] font-semibold text-gray-600 mb-1">{label}</label>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={fees[field]}
                    onChange={(e) => setFees((prev) => ({ ...prev, [field]: e.target.value }))}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-bold text-right"
                  />
                </div>
              ))}
            </div>
            <p className="text-[11px] text-gray-400">
              Só são descontadas dos profissionais com "Descontar taxa da maquininha" ligado. Dinheiro não tem taxa.
            </p>
          </div>

          <div className="text-[11px] text-gray-500 bg-slate-50 border border-gray-200 rounded-xl p-2.5">
            Exemplos abaixo: serviço de {formatBRL(200)} com comissão de 50%, desconto de {formatBRL(20)} na comanda,
            pago no crédito a 3%, com {formatBRL(30)} de insumos.
          </div>

          {/* Desconto */}
          <div className="space-y-2">
            <span className="block text-xs font-extrabold uppercase tracking-wider text-gray-700">
              🏷️ Desconto dado na comanda
            </span>
            <div className="flex flex-col sm:flex-row gap-2">
              <PolicyOption
                name="discount_policy"
                value="proportional"
                current={discountPolicy}
                onChange={setDiscountPolicy}
                title="Proporcional"
                example={`Profissional e salão dividem: sai ${formatBRL(10)} da comissão.`}
              />
              <PolicyOption
                name="discount_policy"
                value="salon_absorbs"
                current={discountPolicy}
                onChange={setDiscountPolicy}
                title="Salão absorve"
                example="A comissão continua calculada sobre o preço cheio."
              />
            </div>
          </div>

          {/* Taxa */}
          <div className="space-y-2">
            <span className="block text-xs font-extrabold uppercase tracking-wider text-gray-700">
              💳 Taxa da maquininha
            </span>
            <div className="flex flex-col sm:flex-row gap-2">
              <PolicyOption
                name="card_fee_policy"
                value="proportional"
                current={cardFeePolicy}
                onChange={setCardFeePolicy}
                title="Proporcional"
                example={`Taxa só sobre a parte do profissional: ${formatBRL(2.7)}.`}
              />
              <PolicyOption
                name="card_fee_policy"
                value="full"
                current={cardFeePolicy}
                onChange={setCardFeePolicy}
                title="Integral"
                example={`Profissional paga a taxa do serviço inteiro: ${formatBRL(5.4)}.`}
              />
            </div>
          </div>

          {/* Insumos */}
          <div className="space-y-2">
            <span className="block text-xs font-extrabold uppercase tracking-wider text-gray-700">
              🧪 Custo dos insumos
            </span>
            <div className="flex flex-col sm:flex-row gap-2">
              <PolicyOption
                name="material_cost_policy"
                value="proportional"
                current={materialPolicy}
                onChange={setMaterialPolicy}
                title="Proporcional"
                example={`"Desconta o produto e divide": ${formatBRL(15)} saem da comissão.`}
              />
              <PolicyOption
                name="material_cost_policy"
                value="full"
                current={materialPolicy}
                onChange={setMaterialPolicy}
                title="Integral"
                example={`Profissional arca com o custo inteiro: ${formatBRL(30)}.`}
              />
            </div>
            <p className="text-[11px] text-gray-400">
              Só para profissionais com "Descontar custo dos insumos" ligado.
            </p>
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
              {saving ? "Salvando..." : "Salvar Configurações"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
