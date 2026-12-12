"use client";

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * Os buckets de comprovantes são privados: o banco guarda a URL "pública"
 * (formato antigo), mas para exibir o arquivo é preciso gerar um link
 * temporário assinado, que só sai para quem tem acesso à empresa (RLS do Storage).
 */
const PRIVATE_BUCKETS = ["comprovantes_obras", "financial_docs"];
const SIGNED_URL_SECONDS = 60 * 60; // 1 hora

/** Extrai bucket e caminho de uma URL do Storage salva no banco. Links externos (Drive etc.) retornam null. */
export function parseStorageUrl(url: string): { bucket: string; path: string } | null {
  const match = url.match(/\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/([^?#]+)/);
  if (!match || !PRIVATE_BUCKETS.includes(match[1])) return null;
  return { bucket: match[1], path: decodeURIComponent(match[2]) };
}

/**
 * Recebe as URLs salvas no banco e devolve um mapa URL salva -> link temporário.
 * Links externos voltam iguais. Enquanto carrega, a URL ainda não aparece no mapa.
 */
export function useSignedStorageUrls(urls: (string | null | undefined)[]): Record<string, string> {
  const [signed, setSigned] = useState<Record<string, string>>({});
  const key = Array.from(new Set(urls.filter((u): u is string => !!u))).join("|");

  useEffect(() => {
    const list = key ? key.split("|") : [];
    if (list.length === 0) return;
    let alive = true;

    (async () => {
      const supabase = createClient();
      const result: Record<string, string> = {};
      const byBucket: Record<string, { url: string; path: string }[]> = {};

      for (const url of list) {
        const parsed = parseStorageUrl(url);
        if (!parsed) {
          result[url] = url;
        } else {
          (byBucket[parsed.bucket] ||= []).push({ url, path: parsed.path });
        }
      }

      for (const [bucket, items] of Object.entries(byBucket)) {
        const { data } = await supabase.storage
          .from(bucket)
          .createSignedUrls(items.map((i) => i.path), SIGNED_URL_SECONDS);
        items.forEach((item, idx) => {
          // Se falhar, devolve a URL salva para a tela não ficar carregando para sempre
          result[item.url] = data?.[idx]?.signedUrl || item.url;
        });
      }

      if (alive) setSigned((prev) => ({ ...prev, ...result }));
    })();

    return () => {
      alive = false;
    };
  }, [key]);

  return signed;
}

/** Versão para uma URL só. Retorna null enquanto o link temporário não fica pronto. */
export function useSignedStorageUrl(url: string | null | undefined): string | null {
  const map = useSignedStorageUrls([url]);
  return url ? map[url] ?? null : null;
}
