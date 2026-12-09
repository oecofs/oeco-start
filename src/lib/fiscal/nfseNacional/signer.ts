/**
 * Assinatura XMLDSig "enveloped" da DPS e dos pedidos de evento.
 *
 * O elemento assinado (infDPS / infPedReg) é referenciado pelo atributo Id e a
 * <Signature> é inserida como último filho do elemento raiz, sem prefixo "ds:".
 *
 * Como o XML é gerado pelo nosso serializador (já em forma canônica), a forma
 * canônica de um elemento é o próprio texto dele acrescido da declaração de
 * namespace herdada do pai — exatamente o que C14N 1.0 (inclusiva) e C14N
 * exclusiva produzem quando há um único namespace padrão.
 */

import crypto from "crypto";
import { SignatureProfile } from "./config";
import { el, elAttrs, serialize, XmlNode } from "./xml";

const DSIG_NS = "http://www.w3.org/2000/09/xmldsig#";

const PROFILES: Record<SignatureProfile, { c14n: string; sig: string; digest: string; hash: string }> = {
  sha1: {
    c14n: "http://www.w3.org/TR/2001/REC-xml-c14n-20010315",
    sig: "http://www.w3.org/2000/09/xmldsig#rsa-sha1",
    digest: "http://www.w3.org/2000/09/xmldsig#sha1",
    hash: "sha1",
  },
  sha256: {
    c14n: "http://www.w3.org/2001/10/xml-exc-c14n#",
    sig: "http://www.w3.org/2001/04/xmldsig-more#rsa-sha256",
    digest: "http://www.w3.org/2001/04/xmlenc#sha256",
    hash: "sha256",
  },
};

/** Insere a declaração de namespace herdada no primeiro start-tag (forma canônica do subdocumento). */
function withInheritedNs(elementXml: string, ns: string): string {
  return elementXml.replace(/^<([\w:]+)/, `<$1 xmlns="${ns}"`);
}

export interface SignInput {
  /** Nó raiz (ex.: DPS) cujo primeiro filho é o elemento a assinar. */
  root: XmlNode;
  /** Nó a assinar (ex.: infDPS), já presente em root.children. */
  signed: XmlNode;
  /** Namespace padrão declarado na raiz e herdado pelo elemento assinado. */
  namespace: string;
  keyPem: string;
  certBase64: string;
  profile: SignatureProfile;
}

export function signEnveloped({ root, signed, namespace, keyPem, certBase64, profile }: SignInput): string {
  const p = PROFILES[profile];
  const id = signed.attrs?.Id;
  if (!id) throw new Error("Elemento a assinar sem atributo Id.");

  const canonicalSigned = withInheritedNs(serialize(signed), namespace);
  const digestValue = crypto.createHash(p.hash).update(canonicalSigned, "utf8").digest("base64");

  const signedInfo = el(
    "SignedInfo",
    elAttrs("CanonicalizationMethod", { Algorithm: p.c14n }),
    elAttrs("SignatureMethod", { Algorithm: p.sig }),
    elAttrs(
      "Reference",
      { URI: `#${id}` },
      el(
        "Transforms",
        elAttrs("Transform", { Algorithm: "http://www.w3.org/2000/09/xmldsig#enveloped-signature" }),
        elAttrs("Transform", { Algorithm: p.c14n })
      ),
      elAttrs("DigestMethod", { Algorithm: p.digest }),
      el("DigestValue", digestValue)
    )
  );

  const canonicalSignedInfo = withInheritedNs(serialize(signedInfo), DSIG_NS);
  const signatureValue = crypto
    .createSign(p.hash === "sha1" ? "RSA-SHA1" : "RSA-SHA256")
    .update(canonicalSignedInfo, "utf8")
    .sign(keyPem, "base64");

  const signature = elAttrs(
    "Signature",
    { xmlns: DSIG_NS },
    signedInfo,
    el("SignatureValue", signatureValue),
    el("KeyInfo", el("X509Data", el("X509Certificate", certBase64)))
  );

  const finalRoot: XmlNode = { ...root, children: [...(root.children || []), signature] };
  return `<?xml version="1.0" encoding="UTF-8"?>${serialize(finalRoot)}`;
}

/** Verifica a assinatura gerada (usado em testes e como checagem antes do envio). */
export function verifyEnveloped(xml: string, certPem: string, namespace: string, signedTag: string): boolean {
  const signedMatch = xml.match(new RegExp(`<${signedTag}\\b[\\s\\S]*?</${signedTag}>`));
  const siMatch = xml.match(/<SignedInfo>[\s\S]*?<\/SignedInfo>/);
  const digest = xml.match(/<DigestValue>([^<]+)<\/DigestValue>/)?.[1];
  const sigValue = xml.match(/<SignatureValue>([^<]+)<\/SignatureValue>/)?.[1];
  const alg = xml.match(/<SignatureMethod Algorithm="([^"]+)"/)?.[1] || "";
  if (!signedMatch || !siMatch || !digest || !sigValue) return false;

  const hash = alg.endsWith("rsa-sha256") ? "sha256" : "sha1";
  const calcDigest = crypto
    .createHash(hash)
    .update(withInheritedNs(signedMatch[0], namespace), "utf8")
    .digest("base64");
  if (calcDigest !== digest) return false;

  return crypto
    .createVerify(hash === "sha1" ? "RSA-SHA1" : "RSA-SHA256")
    .update(withInheritedNs(siMatch[0], DSIG_NS), "utf8")
    .verify(certPem, sigValue, "base64");
}
