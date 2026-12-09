/**
 * Catálogo oficial da NFS-e Nacional (Anexo B do SN NFS-e):
 *  - Lista de serviços nacional: código de tributação nacional (cTribNac, 6 dígitos)
 *  - NBS (Nomenclatura Brasileira de Serviços, cNBS, 9 dígitos)
 *
 * Os JSONs são gerados por scripts/build-nfse-catalog.mjs a partir da planilha do gov.br
 * e carregados sob demanda (não pesam no carregamento inicial das páginas).
 */

export interface NationalService {
  code: string; // cTribNac, ex.: "170101"
  lc116: string; // ex.: "17.01"
  description: string;
  group: string;
  subitem: string;
}

export interface NbsEntry {
  code: string; // 9 dígitos, ex.: "126029000"
  formatted: string; // ex.: "1.2602.90.00"
  description: string;
  group: string;
}

export interface ItemCorrelation {
  nbs: string[];
  indOp: Array<{ code: string; local: string }>;
  cClassTrib: Array<{ code: string; name: string }>;
}

export interface NfseCatalog {
  version: string;
  services: NationalService[];
  nbs: NbsEntry[];
  /** Anexo VIII (RTC): por item da LC 116, NBS / cIndOp / cClassTrib. Uso só como sugestão. */
  correlationVersion: string;
  correlation: Record<string, ItemCorrelation>;
}

let cache: Promise<NfseCatalog> | null = null;

export function loadNfseCatalog(): Promise<NfseCatalog> {
  if (!cache) {
    cache = Promise.all([
      import("./catalog/nfse-services.json"),
      import("./catalog/nbs.json"),
      import("./catalog/correlation.json"),
    ]).then(([s, n, c]: any[]) => ({
      version: (s.default || s).version,
      services: (s.default || s).items,
      nbs: (n.default || n).items,
      correlationVersion: (c.default || c).version,
      correlation: (c.default || c).items,
    }));
  }
  return cache;
}

export const normalizeSearch = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Busca por palavras (todas precisam aparecer, sem acento) ou por código.
 * Ex.: "consultoria", "manutencao ar", "17.01", "1701", "170101".
 */
function searchBy<T>(list: T[], query: string, code: (x: T) => string, text: (x: T) => string, limit: number): T[] {
  const q = normalizeSearch(query.trim());
  if (!q) return list.slice(0, limit);
  const digits = q.replace(/\D/g, "");
  const onlyCode = /^[\d.\s/-]+$/.test(q);
  if (onlyCode && digits) {
    return list.filter((x) => code(x).startsWith(digits)).slice(0, limit);
  }
  const words = q.split(/\s+/).filter((w) => w.length > 1);
  const scored: Array<{ x: T; score: number }> = [];
  for (const x of list) {
    const t = normalizeSearch(text(x));
    if (!words.every((w) => t.includes(w))) continue;
    // Prioriza quando a primeira palavra aparece no início da descrição
    scored.push({ x, score: t.indexOf(words[0]) });
  }
  return scored.sort((a, b) => a.score - b.score).slice(0, limit).map((s) => s.x);
}

export function searchNationalServices(catalog: NfseCatalog, query: string, limit = 40) {
  return searchBy(
    catalog.services,
    query,
    (s) => s.code,
    (s) => `${s.lc116} ${s.description} ${s.subitem} ${s.group}`,
    limit
  );
}

export function searchNbs(catalog: NfseCatalog, query: string, limit = 40) {
  return searchBy(catalog.nbs, query, (n) => n.code, (n) => `${n.formatted} ${n.description} ${n.group}`, limit);
}

/** Desdobros nacionais de um item da LC 116 (ex.: "01.03" tem 010301 e 010302). */
export function servicesForLc116(catalog: NfseCatalog, lc116: string) {
  const [item = "", sub = ""] = lc116.split(".");
  const key = `${item.padStart(2, "0")}.${sub.padStart(2, "0")}`;
  return catalog.services.filter((s) => s.lc116 === key);
}

export function findService(catalog: NfseCatalog, code?: string | null) {
  return code ? catalog.services.find((s) => s.code === code) : undefined;
}

export function findNbs(catalog: NfseCatalog, code?: string | null) {
  return code ? catalog.nbs.find((n) => n.code === code) : undefined;
}

/** Sugestões do Anexo VIII para um item da LC 116 (NBS já resolvidos no catálogo). */
export function correlationFor(catalog: NfseCatalog, lc116?: string | null) {
  const empty = { nbs: [] as NbsEntry[], indOp: [] as ItemCorrelation["indOp"], cClassTrib: [] as ItemCorrelation["cClassTrib"] };
  if (!lc116) return empty;
  const c = catalog.correlation[lc116];
  if (!c) return empty;
  return {
    nbs: c.nbs.map((code) => findNbs(catalog, code)).filter((n): n is NbsEntry => Boolean(n)),
    indOp: c.indOp,
    cClassTrib: c.cClassTrib,
  };
}
