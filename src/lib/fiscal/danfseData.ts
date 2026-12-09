/**
 * Dados do DANFSe (leiaute v2.0 do Sistema Nacional NFS-e), lidos do XML oficial
 * da NFS-e devolvido pela Sefin. Sem XML (nota antiga ou não autorizada), monta
 * o que dá a partir do registro da nota.
 */

import { readTag } from "./nfseNacional/xml";
import type { NfseInvoice } from "@/components/invoices/types";

export interface DanfseParty {
  document: string;
  municipalInscription: string;
  phone: string;
  name: string;
  city: string;
  ibgeCep: string;
  address: string;
  email: string;
}

export interface DanfseData {
  accessKey: string;
  cityHeader: string;
  ambGer: string;
  tpAmb: string;
  number: string;
  competence: string;
  issuedAt: string;
  dpsNumber: string;
  dpsSeries: string;
  dpsIssuedAt: string;
  emitter: string;
  situation: string;
  purpose: string;
  cancelled: boolean;
  provider: DanfseParty & { simplesStatus: string; simplesRegime: string };
  taker: DanfseParty | null;
  service: {
    taxCodes: string;
    nbs: string;
    location: string;
    nationalDescription: string;
    description: string;
  };
  iss: {
    taxType: string;
    incidence: string;
    base: string;
    rate: string;
    retention: string;
    amount: string;
  };
  federal: {
    irrf: string;
    cp: string;
    socialRetained: string;
    pis: string;
    cofins: string;
    socialDescription: string;
  };
  ibscbs: {
    cstClass: string;
    operation: string;
  };
  totals: {
    service: string;
    unconditionalDiscount: string;
    conditionalDiscount: string;
    retentions: string;
    net: string;
    ibscbs: string;
    netPlusIbscbs: string;
  };
  complementary: string[];
}

const DASH = "-";

/** Conteúdo do primeiro bloco <tag>...</tag> (com ou sem prefixo). */
function block(xml: string | undefined, tag: string): string | undefined {
  if (!xml) return undefined;
  const re = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`);
  return xml.match(re)?.[1];
}

const tag = (xml: string | undefined, name: string) => (xml ? readTag(xml, name)?.trim() || undefined : undefined);
const orDash = (v: string | undefined | null) => (v && String(v).trim() ? String(v).trim() : DASH);

export function formatDocument(doc: string | undefined | null): string {
  const d = String(doc || "").replace(/\D/g, "");
  if (d.length === 14) return d.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
  if (d.length === 11) return d.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, "$1.$2.$3-$4");
  return doc ? String(doc) : DASH;
}

const formatCep = (cep?: string) => {
  const d = String(cep || "").replace(/\D/g, "");
  return d.length === 8 ? d.replace(/^(\d{2})(\d{3})(\d{3})$/, "$1.$2-$3") : cep || "";
};

/** "2026-12-09T13:26:38-03:00" → "09/12/2026 13:26:38", sem converter fuso. */
export function formatDateTime(value?: string | null): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(value || "");
  if (!m) return DASH;
  return m[4] ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}:${m[6] || "00"}` : `${m[3]}/${m[2]}/${m[1]}`;
}

const formatDate = (value?: string | null) => formatDateTime(value).split(" ")[0];

export function formatMoney(value?: string | number | null, dashWhenEmpty = true): string {
  if (value === undefined || value === null || value === "") return dashWhenEmpty ? DASH : "R$ 0,00";
  const n = Number(value);
  if (!Number.isFinite(n)) return DASH;
  return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }).replace(/ /g, " ");
}

const formatPercent = (value?: string | number | null) => {
  if (value === undefined || value === null || value === "") return DASH;
  const n = Number(value);
  return Number.isFinite(n) ? `${n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} %` : DASH;
};

/** "171901" → "17.19.01". */
const formatTaxCode = (code?: string) => {
  const d = String(code || "").replace(/\D/g, "");
  return d.length === 6 ? `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4)}` : code || DASH;
};

/** "113022100" → "1.1302.21.00". */
const formatNbs = (code?: string) => {
  const d = String(code || "").replace(/\D/g, "");
  return d.length === 9 ? `${d[0]}.${d.slice(1, 5)}.${d.slice(5, 7)}.${d.slice(7)}` : code || DASH;
};

const SIMPLES_STATUS: Record<string, string> = {
  "1": "Não Optante",
  "2": "Optante - Microempreendedor Individual (MEI)",
  "3": "Optante - Microempresa ou Empresa de Pequeno Porte (ME/EPP)",
};

const SIMPLES_REGIME: Record<string, string> = {
  "1": "Regime de apuração dos tributos federais e municipal pelo Simples Nacional",
  "2": "Regime de apuração dos tributos federais pelo SN e o ISSQN pela NFS-e conforme respectiva legislação municipal do tributo",
  "3": "Regime de apuração dos tributos federais e municipal pela NFS-e conforme respectivas legislações federal e municipal de cada tributo",
};

const EMITTER: Record<string, string> = { "1": "Prestador", "2": "Tomador", "3": "Intermediário" };
const ISS_TAX_TYPE: Record<string, string> = {
  "1": "Operação Tributável",
  "2": "Imunidade",
  "3": "Exportação de Serviço",
  "4": "Não Incidência",
};
const ISS_RETENTION: Record<string, string> = {
  "1": "Não Retido",
  "2": "Retido pelo Tomador",
  "3": "Retido pelo Intermediário",
};

function address(end: string | undefined): string {
  if (!end) return DASH;
  const parts = [tag(end, "xLgr"), tag(end, "nro"), tag(end, "xCpl"), tag(end, "xBairro")].filter(Boolean);
  return parts.length ? parts.join(", ") : DASH;
}

function ibgeCep(end: string | undefined): string {
  const cMun = tag(end, "cMun");
  const cep = tag(end, "CEP");
  if (!cMun && !cep) return DASH;
  return `${cMun || DASH} / ${cep ? formatCep(cep) : DASH}`;
}

function cityFromInvoice(inv: NfseInvoice): string {
  const city = String(inv.customer_city || "").split(" - ");
  return city[0] ? `${city[0]} / ${city[1] || DASH}` : DASH;
}

export interface DanfseFallback {
  companyName?: string;
  companyCnpj?: string;
  companyCity?: string;
  companyMunicipalInscription?: string;
}

export function buildDanfseData(invoice: NfseInvoice, nfseXml?: string | null, fallback: DanfseFallback = {}): DanfseData {
  const xml = nfseXml || "";
  const inf = block(xml, "infNFSe") || "";
  const dps = block(inf, "infDPS") || "";
  const emit = block(inf, "emit");
  const emitEnd = block(emit, "enderNac");
  const nfseValores = block(inf.replace(/<(?:\w+:)?DPS[\s>][\s\S]*<\/(?:\w+:)?DPS>/, ""), "valores");
  const toma = block(dps, "toma");
  const tomaEnd = block(toma, "end");
  const prest = block(dps, "prest");
  const regTrib = block(prest, "regTrib");
  const serv = block(dps, "serv");
  const dpsValores = block(dps, "valores");
  const tribMun = block(dpsValores, "tribMun");
  const tribFed = block(dpsValores, "tribFed");
  const totTrib = block(dpsValores, "totTrib");
  const ibscbs = block(dps, "IBSCBS") || block(dps, "gIBSCBS");

  const cityEmit = tag(inf, "xLocEmi");
  const ufEmit = tag(emitEnd, "UF");
  const cancelled = invoice.status === "cancelled";

  // A DPS só traz o código IBGE do tomador; o nome da cidade vem do cadastro da nota
  const tomaCity = tomaEnd ? cityFromInvoice(invoice) : DASH;

  const vServ = tag(dpsValores, "vServ") ?? String(invoice.amount);
  const vLiq = tag(nfseValores, "vLiq") ?? String(invoice.iss_retained ? invoice.amount - invoice.iss_amount : invoice.amount);
  const vTotalRet = tag(nfseValores, "vTotalRet");
  const ibscbsTotal = tag(block(inf, "IBSCBS"), "vTotNF") || undefined;

  const pTotTribSN = tag(totTrib, "pTotTribSN");
  const complementary: string[] = [];
  if (pTotTribSN) {
    complementary.push(
      `Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Alíquota no Simples Nacional: ${formatPercent(pTotTribSN)}`
    );
  }
  const infCpl = tag(serv, "xInfComp") || tag(dps, "xInfComp");
  if (infCpl) complementary.push(infCpl);
  const substKey = tag(block(dps, "subst"), "chSubstda");
  if (substKey) complementary.push(`NFS-e substituta da NFS-e de chave de acesso ${substKey}.`);

  return {
    accessKey: invoice.access_key || DASH,
    cityHeader: cityEmit ? `${cityEmit}${ufEmit ? ` - ${ufEmit}` : ""}` : orDash(fallback.companyCity),
    ambGer: orDash(tag(inf, "ambGer")),
    tpAmb: orDash(tag(dps, "tpAmb") || (invoice.environment === "production" ? "1" : "2")),
    number: orDash(tag(inf, "nNFSe") || invoice.number),
    competence: formatDate(tag(dps, "dCompet") || invoice.competence_month),
    issuedAt: formatDateTime(tag(inf, "dhProc") || invoice.issue_date),
    dpsNumber: orDash(tag(dps, "nDPS") || (invoice.dps_number ? String(invoice.dps_number) : undefined)),
    dpsSeries: orDash(tag(dps, "serie") || invoice.series),
    dpsIssuedAt: formatDateTime(tag(dps, "dhEmi")),
    emitter: EMITTER[tag(dps, "tpEmit") || "1"] || DASH,
    situation: cancelled ? "NFS-e Cancelada" : "NFS-e Gerada",
    purpose: DASH,
    cancelled,
    provider: {
      document: formatDocument(tag(emit, "CNPJ") || tag(emit, "CPF") || fallback.companyCnpj),
      municipalInscription: orDash(tag(emit, "IM")),
      phone: orDash(tag(emit, "fone")),
      name: orDash(tag(emit, "xNome") || fallback.companyName),
      city: cityEmit ? `${cityEmit} / ${ufEmit || DASH}` : orDash(fallback.companyCity),
      ibgeCep: ibgeCep(emitEnd),
      address: address(emitEnd),
      email: orDash(tag(emit, "email")),
      simplesStatus: SIMPLES_STATUS[tag(regTrib, "opSimpNac") || ""] || DASH,
      simplesRegime: SIMPLES_REGIME[tag(regTrib, "regApTribSN") || ""] || DASH,
    },
    taker:
      toma || invoice.customer_document
        ? {
            document: formatDocument(tag(toma, "CNPJ") || tag(toma, "CPF") || tag(toma, "NIF") || invoice.customer_document),
            municipalInscription: orDash(tag(toma, "IM")),
            phone: orDash(tag(toma, "fone")),
            name: orDash(tag(toma, "xNome") || invoice.customer_name),
            city: tomaCity,
            ibgeCep: ibgeCep(block(tomaEnd, "endNac") || tomaEnd),
            address: address(tomaEnd),
            email: orDash(tag(toma, "email") || invoice.customer_email),
          }
        : null,
    service: {
      taxCodes: `${formatTaxCode(tag(serv, "cTribNac") || invoice.national_tax_code)} / ${orDash(tag(serv, "cTribMun"))}`,
      nbs: formatNbs(tag(serv, "cNBS")),
      location: `${orDash(tag(inf, "xLocPrestacao") || cityEmit)} / ${ufEmit || DASH} / ${DASH}`,
      nationalDescription: orDash(tag(inf, "xTribNac")),
      description: tag(serv, "xDescServ") || invoice.service_description || DASH,
    },
    iss: {
      taxType: ISS_TAX_TYPE[tag(tribMun, "tribISSQN") || "1"] || DASH,
      incidence: `${orDash(tag(inf, "xLocIncid") || cityEmit)} / ${ufEmit || DASH} / ${DASH}`,
      base: formatMoney(tag(nfseValores, "vBC")),
      rate: formatPercent(tag(nfseValores, "pAliqAplic")),
      retention: ISS_RETENTION[tag(tribMun, "tpRetISSQN") || (invoice.iss_retained ? "2" : "1")] || DASH,
      amount: formatMoney(tag(nfseValores, "vISSQN")),
    },
    federal: {
      irrf: formatMoney(tag(tribFed, "vRetIRRF")),
      cp: formatMoney(tag(tribFed, "vRetCP")),
      socialRetained: formatMoney(tag(tribFed, "vRetCSLL")),
      pis: formatMoney(tag(block(tribFed, "piscofins"), "vPis")),
      cofins: formatMoney(tag(block(tribFed, "piscofins"), "vCofins")),
      socialDescription: DASH,
    },
    ibscbs: {
      cstClass: `${orDash(tag(ibscbs, "CST"))} / ${orDash(tag(ibscbs, "cClassTrib"))}`,
      operation: `${orDash(tag(ibscbs, "cIndOp"))} / ${DASH} / ${DASH} / ${DASH}`,
    },
    totals: {
      service: formatMoney(vServ),
      unconditionalDiscount: formatMoney(tag(block(dpsValores, "vDescCondIncond"), "vDescIncond")),
      conditionalDiscount: formatMoney(tag(block(dpsValores, "vDescCondIncond"), "vDescCond")),
      retentions: vTotalRet && Number(vTotalRet) > 0 ? formatMoney(vTotalRet) : DASH,
      net: formatMoney(vLiq),
      ibscbs: formatMoney(ibscbsTotal ?? 0),
      netPlusIbscbs: formatMoney(Number(vLiq) + Number(ibscbsTotal || 0)),
    },
    complementary,
  };
}
