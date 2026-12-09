/**
 * Serializador XML mínimo que já produz a forma canônica (C14N 1.0) dos elementos:
 * sem espaços entre tags, elementos vazios expandidos, atributos em ordem e
 * escapes idênticos aos da canonicalização. Isso permite calcular o digest da
 * assinatura sem depender de uma biblioteca de C14N.
 */

export type XmlChild = XmlNode | string | number | null | undefined | false;

export interface XmlNode {
  name: string;
  attrs?: Record<string, string>;
  children?: XmlChild[];
}

/** Remove caracteres de controle não permitidos em XML 1.0 e normaliza quebras de linha. */
export function sanitizeText(value: string): string {
  return value
    .replace(/\r\n?/g, "\n")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "")
    .trim();
}

/** Escape de texto conforme C14N 1.0 (&, <, >, \r). */
export function escapeText(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\r/g, "&#xD;");
}

/** Escape de valor de atributo conforme C14N 1.0. */
export function escapeAttr(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/"/g, "&quot;")
    .replace(/\t/g, "&#x9;")
    .replace(/\n/g, "&#xA;")
    .replace(/\r/g, "&#xD;");
}

export function el(name: string, ...children: XmlChild[]): XmlNode {
  return { name, children };
}

export function elAttrs(name: string, attrs: Record<string, string>, ...children: XmlChild[]): XmlNode {
  return { name, attrs, children };
}

/**
 * Serializa o nó. Em C14N, a declaração de namespace (xmlns) vem antes dos demais
 * atributos, e os demais atributos são ordenados pelo nome.
 */
export function serialize(node: XmlNode): string {
  const attrs = node.attrs || {};
  const nsKeys = Object.keys(attrs).filter((k) => k === "xmlns" || k.startsWith("xmlns:")).sort();
  const otherKeys = Object.keys(attrs).filter((k) => !(k === "xmlns" || k.startsWith("xmlns:"))).sort();
  const attrStr = [...nsKeys, ...otherKeys].map((k) => ` ${k}="${escapeAttr(attrs[k])}"`).join("");

  let inner = "";
  for (const child of node.children || []) {
    if (child === null || child === undefined || child === false) continue;
    if (typeof child === "string" || typeof child === "number") {
      inner += escapeText(String(child));
    } else {
      inner += serialize(child);
    }
  }
  return `<${node.name}${attrStr}>${inner}</${node.name}>`;
}

/** Lê o conteúdo de texto da primeira ocorrência de uma tag (sem prefixo) em um XML. */
export function readTag(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([^<]*)</(?:\\w+:)?${tag}>`);
  const m = xml.match(re);
  if (!m) return undefined;
  return m[1]
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

/** Lê o atributo Id do primeiro elemento com o nome informado. */
export function readIdAttr(xml: string, tag: string): string | undefined {
  const re = new RegExp(`<(?:\\w+:)?${tag}\\s[^>]*\\bId="([^"]+)"`);
  return xml.match(re)?.[1];
}
