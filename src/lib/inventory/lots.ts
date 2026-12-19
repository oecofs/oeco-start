import type { InventoryLot } from "@/types/inventory";

export type ExpiryBucket = "expired" | "d30" | "d60" | "d90";

const DAY_MS = 24 * 60 * 60 * 1000;

// Diferença em dias entre duas datas YYYY-MM-DD, sem fuso horário.
function daysBetween(from: string, to: string): number {
  const [fy, fm, fd] = from.split("-").map(Number);
  const [ty, tm, td] = to.split("-").map(Number);
  return (Date.UTC(ty, tm - 1, td) - Date.UTC(fy, fm - 1, fd)) / DAY_MS;
}

export function expiryBucket(expirationDate: string, today: string): ExpiryBucket | null {
  const diff = daysBetween(today, expirationDate);
  if (diff < 0) return "expired";
  if (diff <= 30) return "d30";
  if (diff <= 60) return "d60";
  if (diff <= 90) return "d90";
  return null;
}

export function suggestLot(
  lots: InventoryLot[],
  today: string,
  opts?: { includeExpired?: boolean }
): InventoryLot | null {
  const candidates = lots
    .filter((l) => l.quantity > 0)
    .filter((l) => opts?.includeExpired || l.expiration_date >= today)
    .sort((a, b) => a.expiration_date.localeCompare(b.expiration_date));
  return candidates[0] ?? null;
}

export function groupLotsByExpiry(
  lots: InventoryLot[],
  today: string
): Record<ExpiryBucket, InventoryLot[]> {
  const groups: Record<ExpiryBucket, InventoryLot[]> = { expired: [], d30: [], d60: [], d90: [] };
  const sorted = lots
    .filter((l) => l.quantity > 0)
    .sort((a, b) => a.expiration_date.localeCompare(b.expiration_date));
  for (const l of sorted) {
    const bucket = expiryBucket(l.expiration_date, today);
    if (bucket) groups[bucket].push(l);
  }
  return groups;
}
