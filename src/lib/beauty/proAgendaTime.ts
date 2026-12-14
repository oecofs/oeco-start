// Datas e horas da agenda do profissional, sempre no fuso de São Paulo
// (sem horário de verão desde 2019: fixo em UTC-3).

const SP_OFFSET = "-03:00";

/** Data de hoje em São Paulo, no formato AAAA-MM-DD. */
export function saoPauloToday(now: Date = new Date()): string {
  return saoPauloParts(now.toISOString()).date;
}

/** Soma (ou subtrai) dias de uma data AAAA-MM-DD. */
export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/** Início e fim (ISO com fuso) de um dia de São Paulo. */
export function dayRangeIso(ymd: string): { from: string; to: string } {
  return {
    from: `${ymd}T00:00:00${SP_OFFSET}`,
    to: `${addDaysYmd(ymd, 1)}T00:00:00${SP_OFFSET}`,
  };
}

/** Junta data (AAAA-MM-DD) e hora (HH:MM) de São Paulo num horário com fuso. */
export function spToIso(ymd: string, hhmm: string): string {
  return `${ymd}T${hhmm}:00${SP_OFFSET}`;
}

/** Separa um horário (ISO) em data e hora de São Paulo. */
export function saoPauloParts(iso: string): { date: string; time: string } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(new Date(iso));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "00";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}
