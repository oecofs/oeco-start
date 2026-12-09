/**
 * Orquestração da emissão, consulta e cancelamento de NFS-e na Sefin Nacional.
 * Usado pelas rotas /api/invoices/*. Roda somente no servidor (Node.js).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { createAdminClient } from "@/lib/supabase/admin";
import { decryptSecret, parsePfx, ParsedCertificate } from "./certificate";
import { getNfseConfig, NfseEnvironment, NFSE_NAMESPACE, SignatureProfile } from "./config";
import { buildDps, DpsInput } from "./dps";
import { buildCancelEvent, CancelEventInput } from "./events";
import { formatSefinErrors, readEventFromResponse, readNfseFromResponse, SefinClient, SefinMessage } from "./client";
import { signEnveloped } from "./signer";
import { readTag } from "./xml";

export class NfseError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export interface EmitterContext {
  companyId: string;
  companyName: string;
  settings: any;
  cert: ParsedCertificate;
  cnpj: string;
  environment: NfseEnvironment;
  config: ReturnType<typeof getNfseConfig>;
  client: SefinClient;
}

/**
 * Carrega dados do emitente. A leitura de companies/company_fiscal_settings usa o
 * cliente do usuário (RLS garante o acesso à empresa); o certificado é lido com a
 * service role, porque a tabela de certificados não é exposta ao navegador.
 */
export async function loadEmitterContext(supabase: SupabaseClient, companyId: string): Promise<EmitterContext> {
  const { data: company } = await supabase.from("companies").select("id, name, cnpj").eq("id", companyId).single();
  if (!company) throw new NfseError("Empresa não encontrada ou sem acesso.", 403);

  const { data: settings } = await supabase
    .from("company_fiscal_settings")
    .select("*")
    .eq("company_id", companyId)
    .single();
  if (!settings) throw new NfseError("Configure os dados fiscais e o certificado A1 antes de emitir.");

  const admin = createAdminClient();
  const { data: certRow, error: certErr } = await admin
    .from("company_fiscal_certificates")
    .select("pfx_encrypted, password_encrypted")
    .eq("company_id", companyId)
    .single();
  if (certErr || !certRow) throw new NfseError("Certificado digital A1 não cadastrado para esta empresa.");

  const cert = parsePfx(decryptSecret(certRow.pfx_encrypted), decryptSecret(certRow.password_encrypted).toString("utf8"));
  if (cert.notAfter.getTime() < Date.now()) {
    throw new NfseError(`Certificado digital vencido em ${cert.notAfter.toLocaleDateString("pt-BR")}. Envie um novo certificado.`);
  }

  const cnpj = cert.cnpj || (settings.cnpj || company.cnpj || "").replace(/\D/g, "");
  const environment: NfseEnvironment = settings.environment === "production" ? "production" : "sandbox";
  const config = getNfseConfig(environment);

  return {
    companyId,
    companyName: company.name,
    settings,
    cert,
    cnpj,
    environment,
    config,
    client: new SefinClient(config.sefinBaseUrl, cert, config.timeoutMs),
  };
}

export function signDps(ctx: EmitterContext, input: DpsInput, profile: SignatureProfile) {
  const { id, root, infDps } = buildDps(input);
  const xml = signEnveloped({
    root,
    signed: infDps,
    namespace: NFSE_NAMESPACE,
    keyPem: ctx.cert.keyPem,
    certBase64: ctx.cert.certBase64,
    profile,
  });
  return { id, xml };
}

export function parseNfseXml(xml?: string) {
  if (!xml) return {};
  return {
    number: readTag(xml, "nNFSe"),
    processedAt: readTag(xml, "dhProc"),
    verificationCode: readTag(xml, "cVerif") || readTag(xml, "codVerif"),
  };
}

export type EmitOutcome =
  | { status: "authorized"; accessKey: string; nfseXml?: string; dpsXml: string; alerts: SefinMessage[]; raw: any }
  | { status: "rejected"; message: string; dpsXml: string; raw: any }
  | { status: "processing"; message: string; dpsXml: string; raw: any };

const isDuplicate = (httpStatus: number, errors: SefinMessage[]) =>
  httpStatus === 409 || errors.some((e) => e.code === "E0014");
const isSignatureError = (errors: SefinMessage[]) => errors.some((e) => e.code === "E0714");
const isImNotAllowed = (errors: SefinMessage[]) => errors.some((e) => e.code === "E0120");

/** Assina, transmite e interpreta o retorno. Nunca inventa número ou chave. */
export async function transmitDps(ctx: EmitterContext, input: DpsInput): Promise<EmitOutcome> {
  let profile = ctx.config.signature;
  let { id, xml } = signDps(ctx, input, profile);
  let res = await ctx.client.emit(xml);

  // Alguns ambientes exigiram outro perfil de assinatura: tenta uma vez com o alternativo.
  if (isSignatureError(res.errors)) {
    profile = profile === "sha1" ? "sha256" : "sha1";
    ({ id, xml } = signDps(ctx, input, profile));
    res = await ctx.client.emit(xml);
  }

  // E0120: o município não tem dados complementares no CNC, então a IM não pode ir na DPS.
  // A DPS recusada não fica registrada; reenvia a mesma DPS sem a IM.
  if (isImNotAllowed(res.errors) && input.provider.municipalInscription) {
    input = { ...input, provider: { ...input.provider, municipalInscription: null } };
    ({ id, xml } = signDps(ctx, input, profile));
    res = await ctx.client.emit(xml);
  }

  if (res.httpStatus >= 200 && res.httpStatus < 300) {
    const { accessKey, nfseXml } = readNfseFromResponse(res.body);
    if (accessKey) {
      return { status: "authorized", accessKey, nfseXml, dpsXml: xml, alerts: res.alerts, raw: sanitizeRaw(res.body) };
    }
  }

  // DPS já recebida antes (reenvio): recupera a nota gerada pelo Id da DPS.
  if (isDuplicate(res.httpStatus, res.errors)) {
    const recovered = await resolveByDps(ctx, id);
    if (recovered.status === "authorized") return { ...recovered, dpsXml: xml, alerts: [] };
  }

  if (res.transient) {
    return {
      status: "processing",
      message: `Sem confirmação da Sefin Nacional (${formatSefinErrors(res.errors)}). Use "Sincronizar" para consultar o resultado.`,
      dpsXml: xml,
      raw: sanitizeRaw(res.body),
    };
  }

  return {
    status: "rejected",
    message: formatSefinErrors(res.errors) || "DPS rejeitada pela Sefin Nacional.",
    dpsXml: xml,
    raw: sanitizeRaw(res.body),
  };
}

/** Consulta pelo Id da DPS (usado na sincronização e na recuperação de reenvios). */
export async function resolveByDps(ctx: EmitterContext, dpsId: string) {
  const res = await ctx.client.getDps(dpsId);
  if (res.httpStatus === 404) return { status: "not_found" as const, raw: sanitizeRaw(res.body) };
  if (res.transient || res.httpStatus >= 400) {
    return { status: "error" as const, message: formatSefinErrors(res.errors), raw: sanitizeRaw(res.body) };
  }
  let { accessKey, nfseXml } = readNfseFromResponse(res.body);
  if (accessKey && !nfseXml) {
    const nf = await ctx.client.getNfse(accessKey);
    nfseXml = readNfseFromResponse(nf.body).nfseXml;
  }
  if (!accessKey) return { status: "error" as const, message: "Resposta da Sefin sem chave de acesso.", raw: sanitizeRaw(res.body) };
  return { status: "authorized" as const, accessKey, nfseXml, raw: sanitizeRaw(res.body) };
}

export async function cancelNfse(ctx: EmitterContext, input: Omit<CancelEventInput, "tpAmb" | "authorCnpj">) {
  const { root, inf } = buildCancelEvent({ ...input, tpAmb: ctx.config.tpAmb, authorCnpj: ctx.cnpj });
  const xml = signEnveloped({
    root,
    signed: inf,
    namespace: NFSE_NAMESPACE,
    keyPem: ctx.cert.keyPem,
    certBase64: ctx.cert.certBase64,
    profile: ctx.config.signature,
  });
  const res = await ctx.client.registerEvent(input.accessKey, xml);
  const ok = res.httpStatus >= 200 && res.httpStatus < 300 && res.errors.length === 0;
  return {
    ok,
    transient: res.transient,
    message: ok ? "Cancelamento registrado na Sefin Nacional." : formatSefinErrors(res.errors),
    requestXml: xml,
    eventXml: readEventFromResponse(res.body),
    raw: sanitizeRaw(res.body),
  };
}

/** Remove os blobs gzip/base64 do JSON salvo em raw_response (o XML já vai em coluna própria). */
function sanitizeRaw(body: any) {
  if (!body || typeof body !== "object") return body;
  const copy: any = {};
  for (const [k, v] of Object.entries(body)) {
    copy[k] = /GZipB64$/i.test(k) ? "[omitido]" : v;
  }
  return copy;
}

/**
 * Depois que a nota substituta é autorizada, a Sefin cancela a original.
 * Registra isso na nota original (status, motivo e vínculo para a nova).
 */
export async function markInvoiceReplaced(
  supabase: SupabaseClient,
  originalId: string,
  replacement: { id: string; number?: string | null; substitution_reason?: string | null }
) {
  await supabase
    .from("nfse_invoices")
    .update({
      status: "cancelled",
      status_message: `Substituída pela NFS-e nº ${replacement.number || "(em processamento)"}.`,
      cancel_reason: replacement.substitution_reason || "Cancelada por substituição.",
      replaced_by_invoice_id: replacement.id,
      updated_at: new Date().toISOString(),
    })
    .eq("id", originalId);
}
