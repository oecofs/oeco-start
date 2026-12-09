/**
 * Montagem da DPS (Declaração de Prestação de Serviço), leiaute nacional 1.01.
 *
 * A DPS é o documento que o emitente assina e envia; a Sefin Nacional valida e
 * devolve a NFS-e autorizada com a chave de acesso de 50 posições.
 */

import { DpsLayoutProfile, NFSE_LAYOUT_VERSION, NFSE_NAMESPACE, APP_VERSION } from "./config";
import { el, elAttrs, sanitizeText, XmlNode } from "./xml";
import { SubstitutionInput, validateSubstitution } from "./substitution";

export type ProviderRegime = "mei" | "simples_nacional";

export interface DpsInput {
  tpAmb: string;
  layout: DpsLayoutProfile;
  series: string;
  number: number;
  emittedAt: Date;
  competenceDate: string; // YYYY-MM-DD
  provider: {
    cnpj: string;
    municipalInscription?: string | null;
    cityIbge: string;
    regime: ProviderRegime;
    simplesNacionalRate?: number | null;
  };
  taker: {
    document: string;
    name: string;
    email?: string | null;
    phone?: string | null;
    address?: {
      cityIbge: string;
      zipCode: string;
      street: string;
      number: string;
      complement?: string | null;
      district: string;
    } | null;
  };
  service: {
    locationIbge: string;
    nationalTaxCode: string;
    municipalTaxCode?: string | null;
    description: string;
    nbsCode?: string | null;
  };
  values: {
    amount: number;
    issRetained: boolean;
    issRate?: number | null;
  };
  ibscbs?: {
    operationCode: string; // cIndOp
    cst: string;
    classCode: string; // cClassTrib
  } | null;
  /** Nota substituta: grupo "subst" com a chave da NFS-e que ela substitui. */
  substitution?: SubstitutionInput | null;
}

const digits = (v?: string | null) => (v || "").replace(/\D/g, "");
const money = (v: number) => (Math.round(v * 100) / 100).toFixed(2);

/** Converte o item da LC 116 (ex.: "17.01") no código de tributação nacional de 6 dígitos ("170101"). */
export function toNationalTaxCode(lc116: string, override?: string | null): string {
  const o = digits(override);
  if (o.length === 6) return o;
  const [item = "", sub = ""] = lc116.split(".");
  const code = `${digits(item).padStart(2, "0")}${digits(sub).padStart(2, "0")}01`;
  return code;
}

/** dhEmi no formato AAAA-MM-DDThh:mm:ss-03:00 (horário de Brasília). */
export function formatBrasiliaDateTime(date: Date): string {
  const local = new Date(date.getTime() - 3 * 3600 * 1000);
  return `${local.toISOString().slice(0, 19)}-03:00`;
}

/** Id da DPS: "DPS" + cMun(7) + tipo inscrição(1) + CNPJ/CPF(14) + série(5) + nº DPS(15) = 45 posições. */
export function buildDpsId(cityIbge: string, document: string, series: string, number: number): string {
  const doc = digits(document);
  const tpInsc = doc.length === 11 ? "1" : "2";
  return `DPS${cityIbge}${tpInsc}${doc.padStart(14, "0")}${digits(series).padStart(5, "0")}${String(number).padStart(15, "0")}`;
}

export function validateDpsInput(input: DpsInput): string[] {
  const errors: string[] = [];
  if (digits(input.provider.cnpj).length !== 14) errors.push("CNPJ do prestador inválido (configure o certificado A1).");
  if (!/^\d{7}$/.test(input.provider.cityIbge)) errors.push("Código IBGE do município do prestador não configurado.");
  if (input.provider.regime === "simples_nacional" && !(Number(input.provider.simplesNacionalRate) > 0)) {
    errors.push("Informe a alíquota efetiva do Simples Nacional nas configurações fiscais (obrigatória para ME/EPP).");
  }
  const takerDoc = digits(input.taker.document);
  if (takerDoc.length !== 11 && takerDoc.length !== 14) errors.push("CPF/CNPJ do tomador inválido.");
  if (!input.taker.name.trim()) errors.push("Nome do tomador é obrigatório.");
  if (input.taker.address && !/^\d{7}$/.test(input.taker.address.cityIbge)) {
    errors.push("Não foi possível identificar o município (IBGE) do endereço do tomador. Confira o CEP.");
  }
  if (!/^\d{7}$/.test(input.service.locationIbge)) errors.push("Município do local da prestação não identificado.");
  if (!/^\d{6}$/.test(input.service.nationalTaxCode)) errors.push("Código de tributação nacional (cTribNac) deve ter 6 dígitos.");
  if (input.service.nbsCode && !/^\d{9}$/.test(digits(input.service.nbsCode))) errors.push("Código NBS deve ter 9 dígitos.");
  const desc = sanitizeText(input.service.description);
  if (!desc) errors.push("Descrição do serviço é obrigatória.");
  if (desc.length > 2000) errors.push("Descrição do serviço excede 2000 caracteres.");
  if (!(input.values.amount > 0)) errors.push("Valor do serviço deve ser maior que zero.");
  if (input.values.issRetained && input.provider.regime === "simples_nacional" && !(Number(input.values.issRate) > 0)) {
    errors.push("Informe a alíquota de ISS quando o ISS for retido pelo tomador.");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.competenceDate)) errors.push("Data de competência inválida.");
  if (input.substitution) errors.push(...validateSubstitution(input.substitution));
  return errors;
}

export function buildDps(input: DpsInput): { id: string; root: XmlNode; infDps: XmlNode } {
  const nt009 = input.layout === "nt009";
  const provCnpj = digits(input.provider.cnpj);
  const id = buildDpsId(input.provider.cityIbge, provCnpj, input.series, input.number);

  const takerDoc = digits(input.taker.document);
  const addr = input.taker.address;
  const phone = digits(input.taker.phone);
  const email = input.taker.email?.trim();

  const opSimpNac = input.provider.regime === "mei" ? "2" : "3";

  const toma = el(
    "toma",
    el(takerDoc.length === 11 ? "CPF" : "CNPJ", takerDoc),
    el("xNome", sanitizeText(input.taker.name).slice(0, 300)),
    addr &&
      el(
        "end",
        el("endNac", el("cMun", addr.cityIbge), el("CEP", digits(addr.zipCode))),
        el("xLgr", sanitizeText(addr.street || "Não informado").slice(0, 255)),
        el("nro", sanitizeText(addr.number || "S/N").slice(0, 60)),
        addr.complement ? el("xCpl", sanitizeText(addr.complement).slice(0, 156)) : null,
        el("xBairro", sanitizeText(addr.district || "Não informado").slice(0, 60))
      ),
    phone.length >= 6 ? el("fone", phone.slice(0, 20)) : null,
    email ? el("email", email.slice(0, 80)) : null
  );

  const description = el("xDescServ", sanitizeText(input.service.description));
  const nbs = input.service.nbsCode ? el("cNBS", digits(input.service.nbsCode)) : null;
  const cServ = el(
    "cServ",
    el("cTribNac", input.service.nationalTaxCode),
    // cTribMun (3 dígitos) é o desdobro municipal; códigos em outro formato (padrões antigos) são ignorados.
    /^\d{3}$/.test(digits(input.service.municipalTaxCode)) ? el("cTribMun", digits(input.service.municipalTaxCode)) : null,
    ...(nt009 ? [nbs, description] : [description, nbs])
  );

  // pAliq só quando o tomador retém o ISS (para ME/EPP); nos demais casos o município parametriza.
  const sendAliq = input.values.issRetained && input.provider.regime === "simples_nacional";
  const tribMun = el(
    "tribMun",
    el("tribISSQN", "1"),
    sendAliq ? el("pAliq", money(Number(input.values.issRate))) : null,
    el("tpRetISSQN", input.values.issRetained ? "2" : "1")
  );

  const totTrib =
    input.provider.regime === "simples_nacional"
      ? el("totTrib", el("pTotTribSN", money(Number(input.provider.simplesNacionalRate))))
      : el("totTrib", el("indTotTrib", "0"));

  let ibscbs: XmlNode | null = null;
  if (input.ibscbs) {
    const tribChildren = [el("CST", input.ibscbs.cst), el("cClassTrib", input.ibscbs.classCode)];
    ibscbs = el(
      "IBSCBS",
      nt009 ? null : el("finNFSe", "0"),
      el("cIndOp", input.ibscbs.operationCode),
      el("indDest", "0"),
      el("valores", el("trib", ...(nt009 ? tribChildren : [el("gIBSCBS", ...tribChildren)])))
    );
  }

  const infDps = elAttrs(
    "infDPS",
    { Id: id },
    el("tpAmb", input.tpAmb),
    el("dhEmi", formatBrasiliaDateTime(input.emittedAt)),
    el("verAplic", APP_VERSION),
    el("serie", digits(input.series) || "1"),
    el("nDPS", String(input.number)),
    el("dCompet", input.competenceDate),
    el("tpEmit", "1"),
    nt009 ? el("finNFSe", "0") : null,
    el("cLocEmi", input.provider.cityIbge),
    input.substitution
      ? el(
          "subst",
          el("chSubstda", input.substitution.accessKey),
          el("cMotivo", input.substitution.reasonCode),
          input.substitution.reason?.trim()
            ? el("xMotivo", sanitizeText(input.substitution.reason).slice(0, 255))
            : null
        )
      : null,
    el(
      "prest",
      el("CNPJ", provCnpj),
      input.provider.municipalInscription ? el("IM", sanitizeText(input.provider.municipalInscription).slice(0, 15)) : null,
      el(
        "regTrib",
        el("opSimpNac", opSimpNac),
        opSimpNac === "3" ? el("regApTribSN", "1") : null,
        el("regEspTrib", "0")
      )
    ),
    toma,
    el("serv", el("locPrest", el("cLocPrestacao", input.service.locationIbge)), cServ),
    el("valores", el("vServPrest", el("vServ", money(input.values.amount))), el("trib", tribMun, totTrib)),
    ibscbs
  );

  const root = elAttrs("DPS", { xmlns: NFSE_NAMESPACE, versao: NFSE_LAYOUT_VERSION }, infDps);
  return { id, root, infDps };
}
