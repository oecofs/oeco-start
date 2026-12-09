"use client";

import { useCallback, useEffect, useState } from "react";

/** Minúsculas e sem acento: "João" → "joao". */
export function normalizeText(value: string | null | undefined): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Lê um valor digitado em formato brasileiro: "1.500", "1500", "1.500,50", "R$ 99,9".
 * Retorna null se o termo não for um número.
 */
export function parseSearchAmount(term: string): number | null {
  const clean = term.replace(/r\$\s*/i, "").trim();
  if (!/^\d{1,3}(\.\d{3})*(,\d{1,2})?$|^\d+(,\d{1,2})?$|^\d+\.\d{1,2}$/.test(clean)) return null;
  let normalized: string;
  if (clean.includes(",")) normalized = clean.replace(/\./g, "").replace(",", ".");
  else if (/^\d+\.\d{1,2}$/.test(clean)) normalized = clean; // 99.90
  else normalized = clean.replace(/\./g, ""); // 1.500 → 1500
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

/** Busca sem acento nos textos; se o termo for um valor, também compara com os valores. */
export function matchesSearch(term: string, texts: (string | null | undefined)[], amounts: number[] = []): boolean {
  const t = normalizeText(term);
  if (!t) return true;
  if (texts.some((x) => normalizeText(x).includes(t))) return true;
  const amount = parseSearchAmount(term);
  if (amount !== null) {
    return amounts.some((a) => Math.abs(Number(a) - amount) < 0.005);
  }
  return false;
}

/**
 * Estado de filtros guardado na URL (?q=...&status=...), sem recarregar a página.
 * Usa window.location para não exigir <Suspense> nas páginas.
 */
export function useUrlFilters<T extends Record<string, string>>(defaults: T) {
  const [filters, setFilters] = useState<T>(defaults);

  // Lê da URL ao abrir a página
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = { ...defaults };
    (Object.keys(defaults) as (keyof T)[]).forEach((k) => {
      const v = params.get(String(k));
      if (v !== null) (fromUrl as any)[k] = v;
    });
    setFilters(fromUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const setFilter = useCallback(
    <K extends keyof T>(key: K, value: T[K]) => {
      setFilters((prev) => {
        const next = { ...prev, [key]: value };
        const params = new URLSearchParams(window.location.search);
        (Object.keys(defaults) as (keyof T)[]).forEach((k) => {
          const v = next[k];
          if (v === defaults[k] || v === "") params.delete(String(k));
          else params.set(String(k), v);
        });
        const qs = params.toString();
        window.history.replaceState(null, "", `${window.location.pathname}${qs ? `?${qs}` : ""}`);
        return next;
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const resetFilters = useCallback(() => {
    (Object.keys(defaults) as (keyof T)[]).forEach((k) => setFilter(k, defaults[k]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setFilter]);

  const isFiltered = (Object.keys(defaults) as (keyof T)[]).some((k) => filters[k] !== defaults[k]);

  return { filters, setFilter, resetFilters, isFiltered };
}
