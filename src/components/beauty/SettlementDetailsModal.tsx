"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { BeautyCommissionSettlement, BeautyOrderItem } from "@/types/beauty";
import {
  formatBRL,
  formatDateBR,
  paymentLabel,
  translateRpcError,
} from "@/lib/beauty/commission";
import { exportSettlementPdf } from "@/lib/beauty/settlementPdf";

interface SettlementDetailsModalProps {
  settlement: BeautyCommissionSettlement | null; // null = fechado
  companyName: string;
  onClose: () => void;
  onCanceled: () => void;
}

export function settlementPaymentBadge(s: BeautyCommissionSettlement): {
  label: string;
  className: string;
} {
  if (s.status === "canceled") {
    return { label: "Estornado", className: "bg-gray-100 text-gray-600 border-gray-200" };
  }
  if (!s.payable_id || !s.payable) {
    return { label: "Sem repasse", className: "bg-slate-50 text-slate-600 border-slate-200" };
  }
  if (s.payable.status === "paid") {
    return { label: "Pago", className: "bg-emerald-50 text-emerald-700 border-emerald-200" };
  }
  if (s.payable.status === "partial") {
    return { label: "Pago parcial", className: "bg-amber-50 text-amber-700 border-amber-200" };
  }
  return {
    label: `A pagar • ${formatDateBR(s.payable.due_date)}`,
    className: "bg-purple-50 text-purple-700 border-purple-200",
  };
}

export default function SettlementDetailsModal({
  settlement,
  companyName,
  onClose,
  onCanceled,
}: SettlementDetailsModalProps) {
  const supabase = useMemo(() => createClient(), []);
  const [items, setItems] = useState<BeautyOrderItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [canceling, setCanceling] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  useEffect(() => {
    if (!settlement?.id) return;
    const settlementId = settlement.id;
    let cancelled = false;

    async function load() {
      setLoading(true);
      setFeedback(null);
      // Acerto estornado: os itens voltaram a pendentes, então não há mais vínculo para listar
      const { data, error } = await supabase
        .from("beauty_order_items")
        .select(
          "*, order:beauty_orders(id, order_number, customer_name, closed_at, payment_method, installments)"
        )
        .eq("settlement_id", settlementId);

      if (cancelled) return;
      if (error) {
        setFeedback({ type: "error", message: "Erro ao carregar serviços: " + error.message });
      } else {
        const sorted = ((data as BeautyOrderItem[]) || []).sort((a, b) =>
          (a.order?.closed_at || "").localeCompare(b.order?.closed_at || "")
        );
        setItems(sorted);
      }
      setLoading(false);
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [settlement?.id, supabase]);

  if (!settlement) return null;
  const s = settlement;

  const badge = settlementPaymentBadge(s);
  const canCancel =
    s.status === "closed" && !(s.payable && (s.payable.status === "paid" || s.payable.status === "partial"));

  async function handleCancel() {
    if (
      !confirm(
        `Estornar o acerto de ${s.professional?.name || "profissional"} (${formatDateBR(
          s.period_start
        )} a ${formatDateBR(s.period_end)})?\n\nA conta a pagar do repasse será cancelada e os serviços voltam para pendentes.`
      )
    ) {
      return;
    }
    setCanceling(true);
    setFeedback(null);
    const { error } = await supabase.rpc("cancel_commission_settlement", {
      p_settlement_id: s.id,
    });
    setCanceling(false);
    if (error) {
      setFeedback({ type: "error", message: translateRpcError(error.message) });
      return;
    }
    onCanceled();
  }

  const summary: [string, number, string?][] = [
    ["Valor dos serviços", Number(s.total_services_amount)],
    ["Comissão bruta", Number(s.total_gross)],
    ["(−) Rateio de descontos", -Number(s.total_discount_share), "text-rose-600"],
    ["(−) Taxas de cartão", -Number(s.total_card_fees), "text-rose-600"],
    ["(−) Custo de insumos", -Number(s.total_material_costs), "text-rose-600"],
    ["(±) Ajustes manuais", Number(s.total_adjustments)],
  ];

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white rounded-3xl max-w-5xl w-full max-h-[92vh] flex flex-col shadow-2xl border border-gray-100 overflow-hidden">
        {/* Cabeçalho */}
        <div className="p-5 sm:p-6 border-b border-gray-100 flex items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className="w-3 h-3 rounded-full"
                style={{ backgroundColor: s.professional?.color || "#4f46e5" }}
              />
              <h2 className="text-base sm:text-lg font-extrabold text-gray-900">
                Acerto • {s.professional?.name || "Profissional"}
              </h2>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${badge.className}`}>
                {badge.label}
              </span>
            </div>
            <p className="text-xs text-gray-500 mt-1">
              Período {formatDateBR(s.period_start)} a {formatDateBR(s.period_end)} • fechado em{" "}
              {new Date(s.created_at).toLocaleDateString("pt-BR")} • {s.items_count} serviço(s)
              {s.professional?.pix_key && (
                <>
                  {" "}• Pix: <span className="font-mono">{s.professional.pix_key}</span>
                </>
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-500 flex items-center justify-center text-sm font-bold cursor-pointer shrink-0"
          >
            ✕
          </button>
        </div>

        {feedback && (
          <div className="px-6 pt-4">
            <div
              className={`p-3 rounded-xl text-xs font-semibold border ${
                feedback.type === "success"
                  ? "bg-emerald-50 border-emerald-200 text-emerald-800"
                  : "bg-rose-50 border-rose-200 text-rose-800"
              }`}
            >
              {feedback.message}
            </div>
          </div>
        )}

        <div className="p-5 sm:p-6 overflow-y-auto space-y-5 flex-1">
          {/* Serviços */}
          {s.status === "canceled" ? (
            <div className="p-4 bg-gray-50 border border-gray-200 rounded-2xl text-xs text-gray-600">
              Este acerto foi estornado
              {s.canceled_at && ` em ${new Date(s.canceled_at).toLocaleDateString("pt-BR")}`}. Os serviços
              voltaram para pendentes e podem entrar num novo acerto. Os totais abaixo são os do fechamento original.
            </div>
          ) : (
            <div className="border border-gray-200 rounded-2xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-gray-200 text-gray-600 font-bold text-[10px] uppercase tracking-wider">
                      <th className="py-2.5 px-3">Data</th>
                      <th className="py-2.5 px-3">Comanda</th>
                      <th className="py-2.5 px-3">Cliente / Serviço</th>
                      <th className="py-2.5 px-3">Pagto</th>
                      <th className="py-2.5 px-3 text-right">Valor</th>
                      <th className="py-2.5 px-3 text-right">Comissão</th>
                      <th className="py-2.5 px-3 text-right">Desc.</th>
                      <th className="py-2.5 px-3 text-right">Taxa</th>
                      <th className="py-2.5 px-3 text-right">Insumos</th>
                      <th className="py-2.5 px-3 text-right">Líquido</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100">
                    {loading ? (
                      <tr>
                        <td colSpan={10} className="py-6 text-center text-gray-400">
                          Carregando serviços...
                        </td>
                      </tr>
                    ) : (
                      items.map((it) => (
                        <tr key={it.id}>
                          <td className="py-2 px-3 text-gray-500">
                            {it.order?.closed_at ? new Date(it.order.closed_at).toLocaleDateString("pt-BR") : "-"}
                          </td>
                          <td className="py-2 px-3 font-mono text-purple-700 font-bold">
                            {it.order ? `#${String(it.order.order_number).padStart(4, "0")}` : "-"}
                          </td>
                          <td className="py-2 px-3">
                            <span className="block font-semibold text-gray-900">{it.order?.customer_name}</span>
                            <span className="text-[11px] text-gray-500">{it.item_name}</span>
                          </td>
                          <td className="py-2 px-3 text-gray-600">
                            {paymentLabel(it.order?.payment_method, it.order?.installments)}
                          </td>
                          <td className="py-2 px-3 text-right">{formatBRL(Number(it.subtotal))}</td>
                          <td className="py-2 px-3 text-right">
                            {formatBRL(Number(it.professional_amount))}
                            <span className="block text-[10px] text-gray-400">{Number(it.commission_pct)}%</span>
                          </td>
                          <td className="py-2 px-3 text-right text-rose-600">
                            {Number(it.settled_discount_share) > 0 ? formatBRL(-Number(it.settled_discount_share)) : "-"}
                          </td>
                          <td className="py-2 px-3 text-right text-rose-600">
                            {Number(it.settled_card_fee) > 0 ? formatBRL(-Number(it.settled_card_fee)) : "-"}
                          </td>
                          <td className="py-2 px-3 text-right text-rose-600">
                            {Number(it.settled_material_cost) > 0 ? formatBRL(-Number(it.settled_material_cost)) : "-"}
                          </td>
                          <td className="py-2 px-3 text-right font-bold text-gray-900">
                            {formatBRL(Number(it.settled_net_amount))}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {/* Ajustes */}
            <div className="space-y-2">
              <span className="text-xs font-extrabold uppercase tracking-wider text-gray-700 block">
                Ajustes manuais
              </span>
              {(s.adjustments || []).length === 0 ? (
                <p className="text-xs text-gray-400">Nenhum ajuste.</p>
              ) : (
                <ul className="text-xs divide-y divide-gray-100 border border-gray-200 rounded-xl">
                  {s.adjustments.map((a, i) => (
                    <li key={i} className="flex justify-between px-3 py-2">
                      <span>{a.description}</span>
                      <span className={Number(a.amount) < 0 ? "text-rose-600 font-semibold" : "text-emerald-700 font-semibold"}>
                        {formatBRL(Number(a.amount))}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {s.notes && <p className="text-[11px] text-gray-500">Obs.: {s.notes}</p>}
            </div>

            {/* Resumo */}
            <div className="bg-slate-50 border border-gray-200 rounded-2xl p-4 space-y-1.5 text-xs">
              {summary.map(([label, value, cls]) => (
                <div key={label} className="flex justify-between">
                  <span className="text-gray-600">{label}</span>
                  <span className={`font-semibold ${cls || "text-gray-900"}`}>{formatBRL(value)}</span>
                </div>
              ))}
              <div className="flex justify-between pt-2 border-t border-gray-200">
                <span className="text-sm font-extrabold text-gray-900">A repassar</span>
                <span className="text-lg font-black text-emerald-600">{formatBRL(Number(s.total_net))}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Ações */}
        <div className="p-4 sm:p-5 border-t border-gray-100 flex flex-col-reverse sm:flex-row sm:items-center justify-between gap-2">
          <div>
            {canCancel && (
              <button
                type="button"
                onClick={handleCancel}
                disabled={canceling}
                className="w-full sm:w-auto text-xs font-bold text-rose-700 border border-rose-200 hover:bg-rose-50 px-4 py-2.5 rounded-xl cursor-pointer disabled:opacity-50"
              >
                {canceling ? "Estornando..." : "↩️ Estornar acerto"}
              </button>
            )}
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            {s.payable_id && s.status === "closed" && (
              <Link
                href="/payables"
                className="text-center text-xs font-bold text-gray-700 border border-gray-200 hover:bg-gray-50 px-4 py-2.5 rounded-xl"
              >
                💸 Ver em Contas a Pagar
              </Link>
            )}
            <button
              type="button"
              disabled={loading || s.status === "canceled"}
              onClick={() => exportSettlementPdf({ companyName, settlement: s, items })}
              className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-5 py-2.5 rounded-xl shadow-xs cursor-pointer disabled:opacity-50"
            >
              📄 Baixar extrato (PDF)
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
