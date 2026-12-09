"use client";

import { ReactNode, useEffect, useState } from "react";

export type StatusOption = { id: string; label: string; count?: number };

type Props = {
  search: string;
  onSearchChange: (value: string) => void;
  searchPlaceholder?: string;
  statusOptions: StatusOption[];
  status: string;
  onStatusChange: (id: string) => void;
  /** Filtros extras, mostrados ao abrir "Mais filtros" */
  moreFilters?: ReactNode;
  moreFiltersActive?: number;
  /** Conteúdo à direita da busca (ex.: "buscar em todos os meses") */
  extra?: ReactNode;
};

/** Barra de busca + botões de status, compartilhada entre contas a pagar e a receber. */
export default function ListFilterBar({
  search,
  onSearchChange,
  searchPlaceholder = "Buscar...",
  statusOptions,
  status,
  onStatusChange,
  moreFilters,
  moreFiltersActive = 0,
  extra,
}: Props) {
  // Campo local: só filtra quando o usuário para de digitar
  const [text, setText] = useState(search);
  const [showMore, setShowMore] = useState(moreFiltersActive > 0);

  useEffect(() => {
    setText(search);
  }, [search]);

  useEffect(() => {
    if (text === search) return;
    const t = setTimeout(() => onSearchChange(text), 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  useEffect(() => {
    if (moreFiltersActive > 0) setShowMore(true);
  }, [moreFiltersActive]);

  return (
    <div className="bg-white border border-gray-200 rounded-xl p-3 shadow-xs space-y-3">
      <div className="flex items-center gap-2 flex-wrap">
        <div className="relative flex-1 min-w-[220px]">
          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-sm pointer-events-none">🔍</span>
          <input
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={searchPlaceholder}
            className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-xl text-sm focus:ring-2 focus:ring-primary focus:outline-none"
          />
        </div>
        {extra}
        {moreFilters && (
          <button
            type="button"
            onClick={() => setShowMore((v) => !v)}
            className={`px-3 py-2 rounded-xl text-xs font-bold border transition-colors ${
              showMore || moreFiltersActive > 0
                ? "bg-primary/10 border-primary/30 text-primary"
                : "bg-white border-gray-200 text-gray-700 hover:bg-gray-50"
            }`}
          >
            Mais filtros{moreFiltersActive > 0 ? ` (${moreFiltersActive})` : ""} {showMore ? "▴" : "▾"}
          </button>
        )}
      </div>

      <div className="flex items-center gap-1.5 flex-wrap">
        {statusOptions.map((st) => (
          <button
            key={st.id}
            type="button"
            onClick={() => onStatusChange(st.id)}
            className={`px-3 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 ${
              status === st.id ? "bg-primary text-white shadow-xs" : "bg-slate-100 text-slate-700 hover:bg-slate-200"
            }`}
          >
            <span>{st.label}</span>
            {st.count !== undefined && (
              <span
                className={`text-[10px] px-1.5 rounded-full font-bold ${
                  status === st.id ? "bg-white/20 text-white" : "bg-white text-slate-700"
                }`}
              >
                {st.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {moreFilters && showMore && <div className="pt-3 border-t border-gray-100">{moreFilters}</div>}
    </div>
  );
}
