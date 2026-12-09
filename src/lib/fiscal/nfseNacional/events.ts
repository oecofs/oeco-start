/**
 * Pedido de registro de evento — Cancelamento de NFS-e (e101101).
 */

import { APP_VERSION, NFSE_LAYOUT_VERSION, NFSE_NAMESPACE } from "./config";
import { formatBrasiliaDateTime } from "./dps";
import { el, elAttrs, sanitizeText, XmlNode } from "./xml";

export const CANCEL_EVENT_TYPE = "101101";

/** cMotivo aceitos pela Sefin no cancelamento. */
export const CANCEL_REASONS = {
  "1": "Erro na emissão",
  "2": "Serviço não prestado",
  "9": "Outros",
} as const;
export type CancelReasonCode = keyof typeof CANCEL_REASONS;

export interface CancelEventInput {
  tpAmb: string;
  accessKey: string;
  authorCnpj: string;
  reasonCode: CancelReasonCode;
  reasonText: string;
  at?: Date;
}

export function validateCancelInput(input: CancelEventInput): string[] {
  const errors: string[] = [];
  if (!/^\d{50}$/.test(input.accessKey)) errors.push("Chave de acesso da NFS-e inválida.");
  if (!(input.reasonCode in CANCEL_REASONS)) errors.push("Motivo de cancelamento inválido.");
  const len = sanitizeText(input.reasonText).length;
  if (len < 15 || len > 255) errors.push("A justificativa do cancelamento deve ter entre 15 e 255 caracteres.");
  return errors;
}

export function buildCancelEvent(input: CancelEventInput): { root: XmlNode; inf: XmlNode; id: string } {
  const id = `PRE${input.accessKey}${CANCEL_EVENT_TYPE}`;
  const inf = elAttrs(
    "infPedReg",
    { Id: id },
    el("tpAmb", input.tpAmb),
    el("verAplic", APP_VERSION),
    el("dhEvento", formatBrasiliaDateTime(input.at || new Date(Date.now() - 60_000))),
    el("CNPJAutor", input.authorCnpj.replace(/\D/g, "")),
    el("chNFSe", input.accessKey),
    el(
      `e${CANCEL_EVENT_TYPE}`,
      el("xDesc", "Cancelamento de NFS-e"),
      el("cMotivo", input.reasonCode),
      el("xMotivo", sanitizeText(input.reasonText).slice(0, 255))
    )
  );
  const root = elAttrs("pedRegEvento", { xmlns: NFSE_NAMESPACE, versao: NFSE_LAYOUT_VERSION }, inf);
  return { root, inf, id };
}
