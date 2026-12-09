/**
 * Certificado digital A1 (ICP-Brasil, .pfx/.p12) do prestador.
 *
 * - Leitura do PFX com node-forge: aceita os PFX "legados" (RC2/3DES) que o
 *   OpenSSL 3 do Node recusa por padrão.
 * - Armazenamento criptografado com AES-256-GCM. A chave fica apenas no servidor
 *   (NFSE_CERT_ENCRYPTION_KEY) e nunca chega ao navegador.
 */

import crypto from "crypto";
import forge from "node-forge";

export interface ParsedCertificate {
  keyPem: string;
  certPem: string;
  /** Certificado do titular em base64 DER (para o KeyInfo da assinatura). */
  certBase64: string;
  chainPem: string[];
  subject: string;
  cnpj?: string;
  cpf?: string;
  notBefore: Date;
  notAfter: Date;
}

export class CertificateError extends Error {}

export function parsePfx(pfx: Buffer, password: string): ParsedCertificate {
  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(pfx.toString("binary")));
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, password);
  } catch {
    throw new CertificateError("Não foi possível abrir o certificado. Confira o arquivo .pfx e a senha.");
  }

  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || []),
  ];
  const privateKey = keyBags.find((b) => b.key)?.key as forge.pki.rsa.PrivateKey | undefined;
  if (!privateKey) throw new CertificateError("O arquivo não contém a chave privada do certificado.");

  const certs = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [])
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => Boolean(c));
  if (certs.length === 0) throw new CertificateError("O arquivo não contém o certificado digital.");

  // O certificado do titular é o que tem a mesma chave pública da chave privada.
  const leaf =
    certs.find((c) => {
      const pub = c.publicKey as forge.pki.rsa.PublicKey;
      return pub?.n && pub.n.equals(privateKey.n);
    }) || certs[0];

  const cn = (leaf.subject.getField("CN")?.value as string) || "";
  const docMatch = cn.match(/:(\d{11}|\d{14})\s*$/);
  const doc = docMatch?.[1];

  const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(leaf)).getBytes();

  return {
    keyPem: forge.pki.privateKeyToPem(privateKey),
    certPem: forge.pki.certificateToPem(leaf),
    certBase64: forge.util.encode64(certDer),
    chainPem: certs.filter((c) => c !== leaf).map((c) => forge.pki.certificateToPem(c)),
    subject: cn,
    cnpj: doc && doc.length === 14 ? doc : undefined,
    cpf: doc && doc.length === 11 ? doc : undefined,
    notBefore: leaf.validity.notBefore,
    notAfter: leaf.validity.notAfter,
  };
}

// ---------------------------------------------------------------------------
// Criptografia em repouso
// ---------------------------------------------------------------------------

function getEncryptionKey(): Buffer {
  const raw = process.env.NFSE_CERT_ENCRYPTION_KEY || "";
  if (/^[0-9a-fA-F]{64}$/.test(raw)) return Buffer.from(raw, "hex");
  if (raw.length >= 32) return crypto.scryptSync(raw, "oeco-start/nfse-cert", 32);
  throw new CertificateError(
    "NFSE_CERT_ENCRYPTION_KEY não configurada no servidor (use 64 caracteres hexadecimais)."
  );
}

export function encryptSecret(plain: Buffer | string): string {
  const key = getEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(typeof plain === "string" ? Buffer.from(plain, "utf8") : plain), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${Buffer.concat([iv, tag, data]).toString("base64")}`;
}

export function decryptSecret(payload: string): Buffer {
  if (!payload.startsWith("v1:")) throw new CertificateError("Formato de certificado armazenado inválido.");
  const buf = Buffer.from(payload.slice(3), "base64");
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]);
}
