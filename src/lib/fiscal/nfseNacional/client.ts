/**
 * Cliente HTTP da Sefin Nacional (mTLS com o certificado A1 do prestador).
 *
 *  POST {base}/nfse                     -> emite a NFS-e a partir da DPS (dpsXmlGZipB64)
 *  GET  {base}/nfse/{chaveAcesso}       -> consulta a NFS-e
 *  GET  {base}/dps/{idDps}              -> descobre a chave a partir do Id da DPS (404 = não gerou NFS-e)
 *  POST {base}/nfse/{chaveAcesso}/eventos -> registra evento (cancelamento) (pedidoRegistroEventoXmlGZipB64)
 */

import https from "https";
import zlib from "zlib";
import { ParsedCertificate } from "./certificate";

export interface SefinMessage {
  code: string;
  description: string;
  complement?: string;
}

export interface SefinResponse {
  httpStatus: number;
  /** true quando houve falha de rede/timeout ou 5xx: o resultado é desconhecido. */
  transient: boolean;
  body: any;
  errors: SefinMessage[];
  alerts: SefinMessage[];
}

export const gzipB64 = (xml: string) => zlib.gzipSync(Buffer.from(xml, "utf8")).toString("base64");
export const gunzipB64 = (b64: string) => zlib.gunzipSync(Buffer.from(b64, "base64")).toString("utf8");

function pick(obj: any, ...keys: string[]) {
  if (!obj || typeof obj !== "object") return undefined;
  for (const k of Object.keys(obj)) {
    if (keys.some((x) => x.toLowerCase() === k.toLowerCase())) return obj[k];
  }
  return undefined;
}

function parseMessages(list: any): SefinMessage[] {
  if (!list) return [];
  const arr = Array.isArray(list) ? list : [list];
  return arr.map((m: any) => ({
    code: String(pick(m, "codigo") ?? ""),
    description: String(pick(m, "descricao") ?? pick(m, "mensagem") ?? JSON.stringify(m)),
    complement: pick(m, "complemento") ? String(pick(m, "complemento")) : undefined,
  }));
}

export function formatSefinErrors(errors: SefinMessage[]): string {
  return errors
    .map((e) => `${e.code ? `[${e.code}] ` : ""}${e.description}${e.complement ? ` — ${e.complement}` : ""}`)
    .join(" | ");
}

export class SefinClient {
  constructor(
    private baseUrl: string,
    private cert: ParsedCertificate,
    private timeoutMs = 60000
  ) {}

  private request(method: "GET" | "POST", path: string, payload?: object): Promise<SefinResponse> {
    const url = new URL(this.baseUrl + path);
    const data = payload ? JSON.stringify(payload) : undefined;

    return new Promise((resolve) => {
      const req = https.request(
        {
          method,
          hostname: url.hostname,
          port: url.port || 443,
          path: url.pathname + url.search,
          key: this.cert.keyPem,
          cert: [this.cert.certPem, ...this.cert.chainPem].join("\n"),
          minVersion: "TLSv1.2",
          headers: {
            Accept: "application/json",
            ...(data ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}),
          },
          timeout: this.timeoutMs,
        },
        (res) => {
          const chunks: Buffer[] = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8");
            let body: any = {};
            try {
              body = text ? JSON.parse(text) : {};
            } catch {
              body = { raw: text.slice(0, 2000) };
            }
            const status = res.statusCode || 0;
            const errors = parseMessages(pick(body, "erros", "erro"));
            if (status === 403 && errors.length === 0) {
              errors.push({
                code: "HTTP403",
                description:
                  "Acesso negado pela Sefin Nacional (mTLS). Verifique se o certificado A1 é válido e pertence ao CNPJ emissor.",
              });
            } else if (status >= 400 && errors.length === 0) {
              errors.push({ code: `HTTP${status}`, description: body?.raw || body?.message || body?.title || "Erro na Sefin Nacional." });
            }
            resolve({
              httpStatus: status,
              transient: status >= 500,
              body,
              errors,
              alerts: parseMessages(pick(body, "alertas")),
            });
          });
        }
      );

      req.on("timeout", () => req.destroy(new Error("Tempo de resposta da Sefin Nacional esgotado.")));
      req.on("error", (err) =>
        resolve({
          httpStatus: 0,
          transient: true,
          body: {},
          errors: [{ code: "REDE", description: err.message || "Falha de conexão com a Sefin Nacional." }],
          alerts: [],
        })
      );
      if (data) req.write(data);
      req.end();
    });
  }

  emit(signedDpsXml: string) {
    return this.request("POST", "/nfse", { dpsXmlGZipB64: gzipB64(signedDpsXml) });
  }

  getNfse(accessKey: string) {
    return this.request("GET", `/nfse/${encodeURIComponent(accessKey)}`);
  }

  getDps(dpsId: string) {
    return this.request("GET", `/dps/${encodeURIComponent(dpsId)}`);
  }

  registerEvent(accessKey: string, signedEventXml: string) {
    return this.request("POST", `/nfse/${encodeURIComponent(accessKey)}/eventos`, {
      pedidoRegistroEventoXmlGZipB64: gzipB64(signedEventXml),
    });
  }
}

/** Extrai chave de acesso e XML da NFS-e de uma resposta da Sefin. */
export function readNfseFromResponse(body: any): { accessKey?: string; nfseXml?: string } {
  const accessKey = pick(body, "chaveAcesso") as string | undefined;
  const gz = pick(body, "nfseXmlGZipB64") as string | undefined;
  let nfseXml: string | undefined;
  if (gz) {
    try {
      nfseXml = gunzipB64(gz);
    } catch {
      nfseXml = undefined;
    }
  }
  return { accessKey, nfseXml };
}

export function readEventFromResponse(body: any): string | undefined {
  const gz = pick(body, "eventoXmlGZipB64") as string | undefined;
  if (!gz) return undefined;
  try {
    return gunzipB64(gz);
  } catch {
    return undefined;
  }
}
