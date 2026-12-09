/**
 * Oeco Start — DANFSe (Documento Auxiliar da NFS-e) no leiaute v2.0 do Sistema
 * Nacional NFS-e, montado a partir do XML oficial da nota. O DANFSe oficial do
 * governo foi suspenso em 03/08/2026; o emissor gera o documento auxiliar.
 */

import jsPDF from "jspdf";
import QRCode from "qrcode";
import type { NfseInvoice } from "@/components/invoices/types";
import { buildDanfseData } from "./danfseData";
import type { DanfseData, DanfseFallback } from "./danfseData";

/** Consulta pública da NFS-e no Portal Nacional, pela chave de acesso. */
export function nfsePublicConsultUrl(accessKey: string) {
  return `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${accessKey}`;
}

// Geometria (mm)
const X0 = 7;
const W = 196;
const COL = W / 4;
const ROW_H = 7.6;
const PAGE_BOTTOM = 266; // acima do canhoto
const GRAY: [number, number, number] = [232, 232, 232];

type Field = { col: number; span?: number; label: string; value: string; fill?: boolean; bold?: boolean };

class DanfseWriter {
  y = 0;
  private doc: jsPDF;
  private data: DanfseData;
  constructor(doc: jsPDF, data: DanfseData) {
    this.doc = doc;
    this.data = data;
  }

  line(y: number) {
    this.doc.setDrawColor(0);
    this.doc.setLineWidth(0.25);
    this.doc.line(X0, y, X0 + W, y);
  }

  private fit(text: string, width: number, size: number, style: "normal" | "bold") {
    const doc = this.doc;
    doc.setFont("helvetica", style);
    doc.setFontSize(size);
    if (doc.getTextWidth(text) <= width) return text;
    let t = text;
    while (t.length > 1 && doc.getTextWidth(`${t} ...`) > width) t = t.slice(0, -1);
    return `${t.trimEnd()} ...`;
  }

  field(f: Field, y = this.y) {
    const doc = this.doc;
    const x = X0 + f.col * COL;
    const w = COL * (f.span || 1);
    if (f.fill) {
      doc.setFillColor(...GRAY);
      doc.rect(x, y, w, ROW_H, "F");
    }
    doc.setTextColor(0);
    doc.text(this.fit(f.label, w - 2, 6, "bold"), x + 1, y + 2.6);
    doc.text(this.fit(f.value, w - 2, f.bold ? 7.5 : 7.5, f.bold ? "bold" : "normal"), x + 1, y + 5.9);
  }

  row(fields: Field[], h = ROW_H) {
    this.ensure(h);
    for (const f of fields) this.field(f);
    this.y += h;
  }

  /** Início de seção: linha superior, título cinza na 1ª coluna e campos ao lado. */
  section(title: string, fields: Field[]) {
    this.ensure(ROW_H * 2);
    this.line(this.y);
    const doc = this.doc;
    doc.setFillColor(...GRAY);
    doc.rect(X0, this.y, COL, 6, "F");
    // Títulos longos diminuem a fonte em vez de cortar
    let size = 7.5;
    doc.setFont("helvetica", "bold");
    doc.setFontSize(size);
    while (size > 6 && doc.getTextWidth(title) > COL - 2) doc.setFontSize((size -= 0.25));
    doc.setTextColor(0);
    doc.text(this.fit(title, COL - 2, size, "bold"), X0 + 1, this.y + 4.2);
    for (const f of fields) this.field(f);
    this.y += ROW_H;
  }

  centered(text: string) {
    this.ensure(4);
    this.line(this.y);
    const doc = this.doc;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7);
    doc.text(text, X0 + W / 2, this.y + 3, { align: "center" });
    this.y += 4;
  }

  paragraph(text: string, size = 7.5, gapAfter = 1.5) {
    const doc = this.doc;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(size);
    const lines: string[] = [];
    for (const part of text.split(/\r?\n/)) {
      lines.push(...(part.trim() ? doc.splitTextToSize(part, W - 2) : [""]));
    }
    const lh = size * 0.42;
    for (const l of lines) {
      this.ensure(lh);
      doc.text(l, X0 + 1, this.y + lh);
      this.y += lh;
    }
    this.y += gapAfter;
  }

  label(text: string) {
    this.ensure(3);
    this.doc.setFont("helvetica", "bold");
    this.doc.setFontSize(6);
    this.doc.text(text, X0 + 1, this.y + 2.4);
    this.y += 2.6;
  }

  ensure(h: number) {
    if (this.y + h <= PAGE_BOTTOM) return;
    this.doc.addPage();
    drawPageFrame(this.doc, this.data);
    this.y = 12;
  }
}

function drawLogo(doc: jsPDF, x: number, y: number) {
  doc.setFont("helvetica", "bold");
  doc.setFontSize(20);
  doc.setTextColor(0, 150, 64);
  doc.text("NFS", x, y + 7.5);
  const w = doc.getTextWidth("NFS");
  doc.setTextColor(0, 94, 168);
  doc.setFontSize(16);
  doc.text("e", x + w + 0.3, y + 7.5);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(110);
  doc.text("Nota Fiscal de", x + w + 4.5, y + 4.2);
  doc.text("Serviço eletrônica", x + w + 4.5, y + 7.3);
  doc.setTextColor(0);
}

function drawWatermark(doc: jsPDF, data: DanfseData) {
  const text = data.cancelled ? "CANCELADA" : data.tpAmb === "2" ? "SEM VALOR FISCAL" : "";
  if (!text) return;
  const GState = (doc as any).GState;
  doc.saveGraphicsState();
  if (GState) doc.setGState(new GState({ opacity: 0.12 }));
  doc.setFont("helvetica", "bold");
  doc.setFontSize(data.cancelled ? 90 : 62);
  if (data.cancelled) doc.setTextColor(200, 0, 0);
  else doc.setTextColor(0);
  doc.text(text, 105, 175, { align: "center", angle: 35 });
  doc.restoreGraphicsState();
  doc.setTextColor(0);
}

function drawPageFrame(doc: jsPDF, data: DanfseData) {
  doc.setDrawColor(0);
  doc.setLineWidth(0.3);
  doc.rect(5, 5, 200, 287);
  drawWatermark(doc, data);
  drawStub(doc, data);
}

/** Canhoto de cientificação no rodapé. */
function drawStub(doc: jsPDF, data: DanfseData) {
  const y = 271;
  const h = 10;
  doc.setDrawColor(0);
  doc.setLineWidth(0.3);
  doc.rect(X0, y, W, h);
  doc.line(X0 + COL, y, X0 + COL, y + h);
  doc.line(X0 + COL * 2, y, X0 + COL * 2, y + h);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(6);
  doc.setTextColor(0);
  doc.text("DATA CIENTIFICAÇÃO:", X0 + 1, y + 2.8);
  doc.text("IDENTIFICAÇÃO E ASSINATURA", X0 + COL + 1, y + 2.8);
  doc.text("Nº NFS-e / CHAVE NFS-e", X0 + COL * 2 + 1, y + 2.8);
  doc.setFont("helvetica", "normal");
  doc.setFontSize(7.5);
  doc.text(`${data.number} / ${data.accessKey}`, X0 + COL * 2 + 1, y + 6.4);
}

/** Monta o PDF do DANFSe. Separado da abertura em tela para poder ser testado. */
export async function buildDanfsePdf(data: DanfseData): Promise<jsPDF> {
  const doc = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  drawPageFrame(doc, data);

  // Cabeçalho
  drawLogo(doc, X0 + 1, 7);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.text("DANFSe v2.0", 105, 11, { align: "center" });
  doc.text("Documento Auxiliar da NFS-e", 105, 15.5, { align: "center" });
  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`Município: ${data.cityHeader}`, X0 + COL * 3, 10);
  doc.setFontSize(6.5);
  doc.text(`Ambiente Gerador: ${data.ambGer}`, X0 + COL * 3, 13);
  doc.text(`Tipo de Ambiente: ${data.tpAmb}`, X0 + COL * 3, 15.8);

  const w = new DanfseWriter(doc, data);
  w.y = 19;
  w.line(w.y);

  // Identificação + QR Code
  const qrTop = w.y + 1;
  if (data.accessKey !== "-") {
    const qr = await QRCode.toDataURL(nfsePublicConsultUrl(data.accessKey), { margin: 0, errorCorrectionLevel: "M", width: 240 });
    doc.addImage(qr, "PNG", X0 + COL * 3 + 13, qrTop, 18, 18);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(6);
    doc.text(
      doc.splitTextToSize(
        "A autenticidade desta NFS-e pode ser verificada pela leitura deste código QR ou pela consulta da chave de acesso no portal nacional da NFS-e",
        COL - 2
      ),
      X0 + COL * 3 + 1,
      qrTop + 20.5
    );
  }
  w.row([{ col: 0, span: 3, label: "CHAVE DE ACESSO DA NFS-e", value: data.accessKey }]);
  w.row([
    { col: 0, label: "NÚMERO DA NFS-e", value: data.number },
    { col: 1, label: "COMPETÊNCIA DA NFS-e", value: data.competence },
    { col: 2, label: "DATA E HORA DA EMISSÃO DA NFS-e", value: data.issuedAt },
  ]);
  w.row([
    { col: 0, label: "NÚMERO DA DPS", value: data.dpsNumber },
    { col: 1, label: "SÉRIE DA DPS", value: data.dpsSeries },
    { col: 2, label: "DATA E HORA DA EMISSÃO DA DPS", value: data.dpsIssuedAt },
  ]);
  w.row([
    { col: 0, label: "EMITENTE DA NFS-e", value: data.emitter, fill: true },
    { col: 1, label: "SITUAÇÃO DA NFS-e", value: data.situation, fill: true },
    { col: 2, label: "FINALIDADE", value: data.purpose },
  ]);

  // Prestador
  const p = data.provider;
  w.section("PRESTADOR / FORNECEDOR", [
    { col: 1, label: "CNPJ / CPF / NIF", value: p.document },
    { col: 2, label: "Indicador Municipal (Inscrição)", value: p.municipalInscription },
    { col: 3, label: "Telefone", value: p.phone },
  ]);
  w.row([
    { col: 0, span: 2, label: "Nome / Nome Empresarial", value: p.name },
    { col: 2, label: "Município / Sigla UF", value: p.city },
    { col: 3, label: "Código IBGE / CEP", value: p.ibgeCep },
  ]);
  w.row([
    { col: 0, span: 2, label: "Endereço", value: p.address },
    { col: 2, span: 2, label: "E-mail", value: p.email },
  ]);
  w.row([
    { col: 0, label: "Simples Nacional na Data de Competência", value: p.simplesStatus },
    { col: 1, span: 3, label: "Regime de Apuração Tributária pelo SN", value: p.simplesRegime },
  ]);

  // Tomador
  const t = data.taker;
  if (t) {
    w.section("TOMADOR / ADQUIRENTE", [
      { col: 1, label: "CNPJ / CPF / NIF", value: t.document },
      { col: 2, label: "Indicador Municipal (Inscrição)", value: t.municipalInscription },
      { col: 3, label: "Telefone", value: t.phone },
    ]);
    w.row([
      { col: 0, span: 2, label: "Nome / Nome Empresarial", value: t.name },
      { col: 2, label: "Município / Sigla UF", value: t.city },
      { col: 3, label: "Código IBGE / CEP", value: t.ibgeCep },
    ]);
    w.row([
      { col: 0, span: 2, label: "Endereço", value: t.address },
      { col: 2, span: 2, label: "E-mail", value: t.email },
    ]);
  } else {
    w.centered("TOMADOR / ADQUIRENTE NÃO IDENTIFICADO NA NFS-e");
  }
  w.centered("O DESTINATÁRIO É O PRÓPRIO TOMADOR/ADQUIRENTE DA OPERAÇÃO");
  w.centered("INTERMEDIÁRIO DA OPERAÇÃO NÃO IDENTIFICADO NA NFS-e");

  // Serviço
  const s = data.service;
  w.section("SERVIÇO PRESTADO", [
    { col: 1, label: "Código de Tributação Nacional/Municipal", value: s.taxCodes },
    { col: 2, label: "Código da NBS", value: s.nbs },
    { col: 3, label: "Local da Prestação / Sigla UF / País", value: s.location },
  ]);
  w.paragraph(s.nationalDescription, 7.5, 1);
  w.label("Descrição do Serviço");
  w.paragraph(s.description, 7.5, 2);

  // ISSQN
  const i = data.iss;
  w.section("TRIBUTAÇÃO MUNICIPAL (ISSQN)", [
    { col: 1, label: "Tipo de Tributação do ISSQN", value: i.taxType },
    { col: 2, span: 2, label: "Município / Sigla UF / País de Incidência do ISSQN", value: i.incidence },
  ]);
  w.row([
    { col: 0, label: "BC ISSQN", value: i.base },
    { col: 1, label: "Alíquota Aplicada", value: i.rate },
    { col: 2, label: "Retenção do ISSQN", value: i.retention },
    { col: 3, label: "ISSQN Apurado", value: i.amount },
  ]);

  // Federal
  const f = data.federal;
  w.section("TRIBUTAÇÃO FEDERAL (EXCETO CBS)", [
    { col: 1, label: "IRRF", value: f.irrf },
    { col: 2, label: "Contribuição Previdenciária - Retida", value: f.cp },
    { col: 3, label: "Contribuições Sociais - Retidas", value: f.socialRetained },
  ]);
  w.row([
    { col: 0, label: "PIS - Débito Apuração Própria", value: f.pis },
    { col: 1, label: "COFINS - Débito Apuração Própria", value: f.cofins },
    { col: 2, span: 2, label: "Descrição Contrib. Sociais - Retidas", value: f.socialDescription },
  ]);

  // IBS / CBS
  w.section("TRIBUTAÇÃO IBS / CBS", [
    { col: 1, label: "CST / cClassTrib", value: data.ibscbs.cstClass },
    { col: 2, span: 2, label: "Indicador de Operação / Código IBGE Incidência / Município Incidência / Sigla UF", value: data.ibscbs.operation },
  ]);
  w.row([
    { col: 0, label: "Exclusões e Reduções da Base de Cálculo", value: "R$ 0,00" },
    { col: 1, label: "Base de Cálculo Após Exclusões e Reduções", value: "-" },
    { col: 2, label: "Red. Alíquota IBS / Red. Alíquota CBS", value: "- / -" },
    { col: 3, label: "Alíquota - IBS UF / IBS Mun", value: "- / -" },
  ]);
  w.row([
    { col: 0, label: "Alíq. Efetiva Municipal - IBS", value: "-" },
    { col: 1, label: "Valor Apurado Municipal - IBS", value: "-" },
    { col: 2, label: "Alíq. Efetiva Estadual - IBS", value: "-" },
    { col: 3, label: "Valor Apurado Estadual - IBS", value: "-" },
  ]);
  w.row([
    { col: 0, label: "Valor Total Apurado - IBS", value: "-" },
    { col: 1, label: "Alíquota - CBS", value: "-" },
    { col: 2, label: "Alíquota Efetiva - CBS", value: "-" },
    { col: 3, label: "Valor Total Apurado - CBS", value: "-" },
  ]);

  // Totais
  const v = data.totals;
  w.section("VALOR TOTAL DA NFS-e", [
    { col: 1, label: "VALOR DA OPERAÇÃO / SERVIÇO", value: v.service },
    { col: 2, label: "Desconto Incondicionado", value: v.unconditionalDiscount },
    { col: 3, label: "Desconto Condicionado", value: v.conditionalDiscount },
  ]);
  w.row([
    { col: 0, label: "Total das Retenções (ISSQN / Federais)", value: v.retentions },
    { col: 1, label: "VALOR LÍQUIDO DA NFS-e", value: v.net, bold: true },
    { col: 2, label: "Total do IBS/CBS", value: v.ibscbs },
    { col: 3, label: "VALOR LÍQUIDO DA NFS-e + IBS/CBS", value: v.netPlusIbscbs, fill: true },
  ]);

  // Informações complementares
  w.section("INFORMAÇÕES COMPLEMENTARES", []);
  w.y -= 0.5;
  if (data.complementary.length) w.paragraph(data.complementary.join("\n"), 7.5, 0);

  return doc;
}

interface GenerateDanfseOptions extends DanfseFallback {
  invoice: NfseInvoice;
  /** Legado: ignorado quando há XML oficial. */
  companyAddress?: string;
  isTestEnvironment?: boolean;
}

/**
 * Abre o DANFSe em nova aba. Busca o XML oficial da nota para preencher todos os
 * campos; sem XML, usa os dados guardados da nota.
 */
export async function generateDanfsePdf({ invoice, companyAddress, isTestEnvironment, ...fallback }: GenerateDanfseOptions) {
  // A aba é aberta já no clique, senão o navegador bloqueia o pop-up depois do await
  const win = typeof window !== "undefined" ? window.open("", "_blank") : null;
  try {
    let xml: string | null = null;
    if (invoice.access_key) {
      const res = await fetch(`/api/invoices/${invoice.id}/xml`).catch(() => null);
      if (res && res.ok) xml = await res.text();
    }
    const data = buildDanfseData(invoice, xml, { companyCity: companyAddress, ...fallback });
    const doc = await buildDanfsePdf(data);
    const url = URL.createObjectURL(doc.output("blob"));
    if (win) win.location.href = url;
    else window.open(url, "_blank");
  } catch (err: any) {
    win?.close();
    alert(`Não foi possível gerar o DANFSe: ${err?.message || err}`);
  }
}

/**
 * Baixa o XML oficial da NFS-e (devolvido pela Sefin Nacional na autorização).
 */
export async function downloadNfseXml(invoice: NfseInvoice) {
  if (!invoice.access_key) {
    alert("O XML oficial só existe para notas autorizadas pela Sefin Nacional.");
    return;
  }
  const res = await fetch(`/api/invoices/${invoice.id}/xml`);
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    alert(data.error || "XML oficial não disponível para esta nota.");
    return;
  }
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `NFS-e_${invoice.number || invoice.access_key}.xml`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
