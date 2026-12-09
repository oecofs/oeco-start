/**
 * Resolução do código IBGE de municípios (exigido em cLocEmi, cMun e cLocPrestacao).
 */

const municipiosCache = new Map<string, Array<{ id: string; nome: string }>>();

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

export async function resolveIbgeByCep(cep?: string | null): Promise<{ ibge: string; city: string; uf: string } | null> {
  const clean = (cep || "").replace(/\D/g, "");
  if (clean.length !== 8) return null;
  try {
    const res = await fetch(`https://viacep.com.br/ws/${clean}/json/`, { cache: "force-cache" });
    if (!res.ok) return null;
    const data = await res.json();
    if (data.erro || !/^\d{7}$/.test(String(data.ibge || ""))) return null;
    return { ibge: String(data.ibge), city: data.localidade || "", uf: data.uf || "" };
  } catch {
    return null;
  }
}

export async function resolveIbgeByName(city?: string | null, uf?: string | null): Promise<string | null> {
  if (!city || !uf || !/^[A-Za-z]{2}$/.test(uf)) return null;
  const key = uf.toUpperCase();
  try {
    let list = municipiosCache.get(key);
    if (!list) {
      const res = await fetch(`https://servicodados.ibge.gov.br/api/v1/localidades/estados/${key}/municipios`, {
        cache: "force-cache",
      });
      if (!res.ok) return null;
      list = ((await res.json()) as any[]).map((m) => ({ id: String(m.id), nome: String(m.nome) }));
      municipiosCache.set(key, list);
    }
    const target = normalize(city);
    return list.find((m) => normalize(m.nome) === target)?.id || null;
  } catch {
    return null;
  }
}
