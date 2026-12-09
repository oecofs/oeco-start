"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";

interface CatalogSearchSelectProps<T> {
  label: string;
  hint?: string;
  required?: boolean;
  placeholder: string;
  /** Item selecionado (ou undefined). */
  selected?: T;
  /** Itens sugeridos quando o campo de busca está vazio (ex.: desdobros do item LC 116). */
  suggestions?: T[];
  suggestionsTitle?: string;
  search: (query: string) => T[];
  getKey: (item: T) => string;
  getCode: (item: T) => string;
  getTitle: (item: T) => string;
  getSubtitle?: (item: T) => string;
  onSelect: (item: T | undefined) => void;
  disabled?: boolean;
}

export default function CatalogSearchSelect<T>({
  label,
  hint,
  required,
  placeholder,
  selected,
  suggestions = [],
  suggestionsTitle = "Sugestões",
  search,
  getKey,
  getCode,
  getTitle,
  getSubtitle,
  onSelect,
  disabled,
}: CatalogSearchSelectProps<T>) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const results = useMemo(() => (query.trim() ? search(query) : suggestions), [query, search, suggestions]);

  const pick = (item: T) => {
    onSelect(item);
    setQuery("");
    setOpen(false);
  };

  return (
    <div ref={ref} className="space-y-1">
      <label className="text-[11px] font-bold text-slate-700 block">
        {label} {required && <span className="text-rose-500">*</span>}
      </label>

      {selected && !open ? (
        <div className="flex items-start justify-between gap-3 bg-white p-2.5 rounded-xl border border-emerald-300">
          <div className="min-w-0">
            <span className="text-[10px] font-mono font-bold text-emerald-700 block">{getCode(selected)}</span>
            <span className="text-xs font-semibold text-slate-800 block">{getTitle(selected)}</span>
            {getSubtitle?.(selected) && <span className="text-[10px] text-slate-400 block">{getSubtitle(selected)}</span>}
          </div>
          {!disabled && (
            <div className="flex flex-col gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setOpen(true)}
                className="text-[10px] font-bold text-slate-600 hover:text-slate-900 underline cursor-pointer"
              >
                Trocar
              </button>
              {!required && (
                <button
                  type="button"
                  onClick={() => onSelect(undefined)}
                  className="text-[10px] font-bold text-rose-600 hover:text-rose-700 underline cursor-pointer"
                >
                  Remover
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="relative">
          <input
            type="text"
            autoFocus={open && Boolean(selected)}
            disabled={disabled}
            value={query}
            placeholder={placeholder}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            className="w-full text-xs text-slate-900 bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500/20 disabled:opacity-50"
          />
          {open && (
            <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl z-30 max-h-64 overflow-y-auto p-1">
              {!query.trim() && suggestions.length > 0 && (
                <div className="px-2 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  {suggestionsTitle}
                </div>
              )}
              {results.length === 0 ? (
                <div className="p-3 text-xs text-slate-500">
                  {query.trim() ? "Nada encontrado. Tente outra palavra ou o código." : "Digite para pesquisar."}
                </div>
              ) : (
                results.map((item) => (
                  <button
                    key={getKey(item)}
                    type="button"
                    onClick={() => pick(item)}
                    className="w-full text-left p-2 hover:bg-slate-50 rounded-xl flex flex-col gap-0.5 cursor-pointer"
                  >
                    <span className="text-[10px] font-mono font-bold text-slate-500">{getCode(item)}</span>
                    <span className="text-xs font-semibold text-slate-800">{getTitle(item)}</span>
                    {getSubtitle?.(item) && <span className="text-[10px] text-slate-400">{getSubtitle(item)}</span>}
                  </button>
                ))
              )}
            </div>
          )}
        </div>
      )}
      {hint && <span className="text-[10px] text-slate-400 block">{hint}</span>}
    </div>
  );
}
