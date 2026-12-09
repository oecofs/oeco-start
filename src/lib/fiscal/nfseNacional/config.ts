/**
 * Oeco Start — Configuração da integração com o Sistema Nacional da NFS-e (SN NFS-e)
 *
 * Ambientes:
 *  - "sandbox"    -> Produção Restrita (tpAmb = 2). Notas sem valor fiscal.
 *  - "production" -> Produção (tpAmb = 1). Notas com valor fiscal.
 *
 * Todas as URLs podem ser sobrescritas por variáveis de ambiente, porque o
 * governo ainda publica a documentação como "minuta" e já houve mudanças.
 */

export type NfseEnvironment = "sandbox" | "production";

/**
 * Perfil de leiaute da DPS.
 *  - "v101":  leiaute 1.01 (NT 004/007).
 *  - "nt009": leiaute 1.01 com os ajustes da NT 009 (finNFSe em infDPS, cNBS antes de xDescServ,
 *             CST/cClassTrib direto em IBSCBS/valores/trib).
 * A produção restrita recebeu a NT 009 antes da produção, por isso o padrão difere por ambiente.
 */
export type DpsLayoutProfile = "v101" | "nt009";

/** Perfil de assinatura XMLDSig. A Sefin aceitou RSA-SHA1 (C14N) em produção; SHA-256 fica como alternativa. */
export type SignatureProfile = "sha1" | "sha256";

export const NFSE_NAMESPACE = "http://www.sped.fazenda.gov.br/nfse";
export const NFSE_LAYOUT_VERSION = "1.01";
export const APP_VERSION = "OecoStart-1.0";

export function getNfseConfig(environment: NfseEnvironment) {
  const isProd = environment === "production";

  const sefinBaseUrl = isProd
    ? process.env.NFSE_SEFIN_URL_PRODUCAO || "https://sefin.nfse.gov.br/SefinNacional"
    : process.env.NFSE_SEFIN_URL_HOMOLOGACAO || "https://sefin.producaorestrita.nfse.gov.br/SefinNacional";

  const layout = ((isProd ? process.env.NFSE_LAYOUT_PRODUCAO : process.env.NFSE_LAYOUT_HOMOLOGACAO) ||
    (isProd ? "v101" : "nt009")) as DpsLayoutProfile;

  const signature = (process.env.NFSE_ASSINATURA_PERFIL || "sha1") as SignatureProfile;

  return {
    environment,
    tpAmb: isProd ? "1" : "2",
    sefinBaseUrl: sefinBaseUrl.replace(/\/+$/, ""),
    layout,
    signature,
    timeoutMs: Number(process.env.NFSE_TIMEOUT_MS || 60000),
  };
}

/** URL pública para o tomador conferir a nota pela chave de acesso. */
export function getPublicConsultUrl(accessKey: string) {
  return `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${accessKey}`;
}
