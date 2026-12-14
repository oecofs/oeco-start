"use client";

import { useEffect, useRef, useState } from "react";
import type { Period } from "@/lib/ledger/periodBalance";

// Botão "📅 Período": escolhe um dia ou um intervalo de datas.
// value = null → modo mês (o MonthSelector manda).
export default function PeriodPicker({
  value,
  onChange,
  defaultPeriod,
}: {
  value: Period | null;
  onChange: (p: Period | null) => void;
  defaultPeriod: Period; // período usado para preencher os campos ao abrir (o mês atual)
}) {
  const [isOpen, setIsOpen] = useState(false);
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) setIsOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function open() {
    const base = value || defaultPeriod;
    setFrom(base.from);
    setTo(base.to);
    setIsOpen(!isOpen);
  }

  const fmt = (d: string) => d.split("-").reverse().join("/");
  const inverted = !!from && !!to && from > to;
  const label = value ? (value.from === value.to ? fmt(value.from) : `${fmt(value.from)} – ${fmt(value.to)}`) : "Período";

  return (
    <div className="relative inline-block" ref={containerRef}>
      <button
        type="button"
        onClick={open}
        className={`px-3 py-1.5 min-h-[44px] sm:min-h-0 rounded-xl border text-xs font-bold transition-all flex items-center gap-1.5 shadow-xs ${
          value
            ? "bg-primary text-white border-primary"
            : "bg-white text-slate-800 border-gray-200 hover:border-primary/40 hover:text-primary"
        }`}
        title="Ver um dia ou um intervalo de datas"
      >
        <span>📅</span>
        <span>{label}</span>
      </button>

      {isOpen && (
        <div className="absolute left-0 sm:left-1/2 sm:-translate-x-1/2 top-full mt-2 w-72 max-w-[calc(100vw-2rem)] bg-white rounded-2xl border border-gray-200 shadow-2xl z-50 p-4 space-y-3">
          <p className="text-xs text-gray-500">Para ver um dia só, escolha a mesma data nos dois campos.</p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block">
              <span className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">De</span>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="w-full text-base sm:text-sm px-2 py-2.5 sm:py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
              />
            </label>
            <label className="block">
              <span className="block text-xs font-bold text-gray-700 uppercase tracking-wider mb-1">Até</span>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="w-full text-base sm:text-sm px-2 py-2.5 sm:py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary focus:border-transparent outline-none"
              />
            </label>
          </div>
          {inverted && <p className="text-xs text-red-600">A data inicial é depois da final.</p>}
          <div className="flex flex-col-reverse sm:flex-row gap-2">
            {value && (
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setIsOpen(false);
                }}
                className="w-full sm:flex-1 px-3 py-3 sm:py-2 text-xs font-semibold text-gray-700 bg-white border border-gray-300 rounded-lg hover:bg-gray-50"
              >
                Voltar ao mês
              </button>
            )}
            <button
              type="button"
              disabled={!from || !to || inverted}
              onClick={() => {
                onChange({ from, to });
                setIsOpen(false);
              }}
              className="w-full sm:flex-1 px-3 py-3 sm:py-2 text-xs font-bold text-white bg-primary rounded-lg shadow-sm hover:opacity-90 disabled:opacity-40"
            >
              Aplicar
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
