"use client";

import React, { useMemo, useState } from "react";
import { InventoryItem, InventoryLot } from "@/types/inventory";
import { ExpiryBucket, groupLotsByExpiry } from "@/lib/inventory/lots";

interface ExpiryPanelProps {
  lots: InventoryLot[];
  items: InventoryItem[];
  today: string;
}

const BUCKETS: { key: ExpiryBucket; label: string }[] = [
  { key: "expired", label: "Vencidos" },
  { key: "d30", label: "Até 30 dias" },
  { key: "d60", label: "31 a 60 dias" },
  { key: "d90", label: "61 a 90 dias" },
];

function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function formatBRL(value: number): string {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function ExpiryPanel({ lots, items, today }: ExpiryPanelProps) {
  const [active, setActive] = useState<ExpiryBucket>("d30");

  const itemsById = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);
  const groups = useMemo(() => groupLotsByExpiry(lots, today), [lots, today]);

  // Some inteiro quando a empresa não usa controle de lote
  if (!items.some((i) => i.track_lots)) return null;

  const rows = groups[active];
  const total = rows.reduce(
    (acc, l) => acc + (Number(l.quantity) || 0) * (Number(l.unit_cost) || 0),
    0
  );

  return (
    <div className="bg-white rounded-2xl border border-gray-200/80 shadow-2xs overflow-hidden">
      <div className="px-4 py-3 border-b border-gray-100">
        <h3 className="text-sm font-bold text-gray-900">⏳ Vencimentos por lote</h3>
      </div>

      <div className="flex items-center gap-1 px-2 border-b border-gray-100 overflow-x-auto">
        {BUCKETS.map((b) => (
          <button
            key={b.key}
            type="button"
            onClick={() => setActive(b.key)}
            className={`pb-2 pt-2.5 px-3 text-xs font-bold border-b-2 whitespace-nowrap flex items-center gap-2 cursor-pointer transition-all ${
              active === b.key
                ? b.key === "expired"
                  ? "border-rose-600 text-rose-600"
                  : "border-primary text-primary"
                : "border-transparent text-gray-500 hover:text-gray-800"
            }`}
          >
            <span>{b.label}</span>
            <span className="text-[11px] px-2 py-0.5 rounded-full bg-gray-100 text-gray-600 font-semibold">
              {groups[b.key].length}
            </span>
          </button>
        ))}
      </div>

      {rows.length === 0 ? (
        <p className="py-8 text-center text-xs text-gray-400">Nenhum lote nesta faixa.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-gray-400 border-b border-gray-100">
                <th className="py-2 px-4 font-semibold">Item</th>
                <th className="py-2 px-4 font-semibold">Marca</th>
                <th className="py-2 px-4 font-semibold">Lote</th>
                <th className="py-2 px-4 font-semibold">Validade</th>
                <th className="py-2 px-4 font-semibold text-right">Quantidade</th>
                <th className="py-2 px-4 font-semibold text-right">Valor parado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {rows.map((l) => {
                const item = itemsById.get(l.item_id);
                const qty = Number(l.quantity) || 0;
                return (
                  <tr key={l.id}>
                    <td className="py-2.5 px-4 font-semibold text-gray-800">{item?.name ?? "—"}</td>
                    <td className="py-2.5 px-4 text-gray-600">{item?.brand || "—"}</td>
                    <td className="py-2.5 px-4 font-mono text-gray-600">{l.lot_number}</td>
                    <td
                      className={`py-2.5 px-4 font-medium ${
                        active === "expired" ? "text-rose-600" : "text-gray-700"
                      }`}
                    >
                      {formatDateBR(l.expiration_date)}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-gray-800">
                      {qty.toLocaleString("pt-BR", { maximumFractionDigits: 3 })} {item?.unit ?? ""}
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono text-gray-800">
                      {formatBRL(qty * (Number(l.unit_cost) || 0))}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t border-gray-200 bg-gray-50/70">
                <td colSpan={5} className="py-2.5 px-4 text-right font-bold text-gray-700">
                  Valor parado nesta faixa
                </td>
                <td className="py-2.5 px-4 text-right font-mono font-bold text-gray-900">
                  {formatBRL(total)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </div>
  );
}
