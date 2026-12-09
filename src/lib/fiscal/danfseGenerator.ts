/**
 * Oeco Start — Gerador de DANFSE (Documento Auxiliar da Nota Fiscal de Serviços Eletrônica)
 * Renderiza em PDF oficial (A4) utilizando jsPDF e jspdf-autotable.
 */

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import { NfseInvoice } from "@/components/invoices/types";

/** Consulta pública da NFS-e no Portal Nacional, pela chave de acesso. */
export function nfsePublicConsultUrl(accessKey: string) {
  return `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${accessKey}`;
}

interface GenerateDanfseOptions {
  invoice: NfseInvoice;
  companyName?: string;
  companyCnpj?: string;
  companyAddress?: string;
  companyMunicipalInscription?: string;
  isTestEnvironment?: boolean;
}

export function generateDanfsePdf({
  invoice,
  companyName = "Sua Empresa Ltda",
  companyCnpj = "00.000.000/0001-91",
  companyAddress = "Av. Paulista, 1000 - Bela Vista, São Paulo - SP",
  companyMunicipalInscription = "1234567-8",
  isTestEnvironment = true,
}: GenerateDanfseOptions) {
  const doc = new jsPDF({
    orientation: "portrait",
    unit: "mm",
    format: "a4",
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  // Borda externa de segurança
  doc.setDrawColor(180, 180, 180);
  doc.setLineWidth(0.3);
  doc.rect(8, 8, pageWidth - 16, pageHeight - 16);

  // 1. CABEÇALHO DO DOCUMENTO
  doc.setFillColor(245, 247, 250);
  doc.rect(8, 8, pageWidth - 16, 26, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(13);
  doc.setTextColor(30, 41, 59);
  doc.text("NOTA FISCAL DE SERVIÇOS ELETRÔNICA - NFS-e", 14, 16);

  doc.setFontSize(8);
  doc.setFont("helvetica", "normal");
  doc.setTextColor(100, 116, 139);
  doc.text("Documento Auxiliar da NFS-e (DANFSe) — Padrão Nacional", 14, 21);

  // Selo de Homologação / Testes
  if (isTestEnvironment) {
    doc.setFillColor(254, 243, 199);
    doc.setDrawColor(245, 158, 11);
    doc.roundedRect(pageWidth - 85, 11, 75, 10, 2, 2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(7.5);
    doc.setTextColor(180, 83, 9);
    doc.text("PRODUÇÃO RESTRITA - SEM VALOR FISCAL", pageWidth - 83, 17.5);
  } else {
    doc.setFillColor(220, 252, 231);
    doc.setDrawColor(22, 163, 74);
    doc.roundedRect(pageWidth - 75, 11, 65, 10, 2, 2, "FD");

    doc.setFont("helvetica", "bold");
    doc.setFontSize(8);
    doc.setTextColor(22, 101, 52);
    doc.text("EMISSÃO OFICIAL AUTORIZADA", pageWidth - 71, 17.5);
  }

  // QUADRO DE DADOS DE IDENTIFICAÇÃO DA NOTA
  let curY = 37;
  autoTable(doc, {
    startY: curY,
    margin: { left: 10, right: 10 },
    theme: "grid",
    head: [["Número da NFS-e", "Nº / Série da DPS", "Data e Hora de Emissão", "Competência"]],
    body: [[
      invoice.number || "—",
      invoice.dps_number ? `${invoice.dps_number} / ${invoice.series || "1"}` : "—",
      new Date(invoice.issue_date).toLocaleString("pt-BR"),
      invoice.competence_month || "—",
    ]],
    styles: { fontSize: 8, cellPadding: 2.5, halign: "center" },
    headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: "bold" },
  });

  curY = (doc as any).lastAutoTable.finalY + 2;

  // CHAVE DE ACESSO (identificador nacional da NFS-e)
  if (invoice.access_key) {
    autoTable(doc, {
      startY: curY,
      margin: { left: 10, right: 10 },
      theme: "grid",
      head: [["CHAVE DE ACESSO DA NFS-e"]],
      body: [[
        `${invoice.access_key.replace(/(\d{5})(?=\d)/g, "$1 ")}\n` +
        `Consulte a autenticidade em ${nfsePublicConsultUrl(invoice.access_key)}`,
      ]],
      styles: { fontSize: 8, cellPadding: 2.5, halign: "center", font: "courier" },
      headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: "bold", font: "helvetica" },
    });
    curY = (doc as any).lastAutoTable.finalY + 4;
  } else {
    curY += 2;
  }

  // QUADRO DO PRESTADOR DE SERVIÇOS
  autoTable(doc, {
    startY: curY,
    margin: { left: 10, right: 10 },
    theme: "plain",
    head: [["PRESTADOR DE SERVIÇOS (EMISSOR)"]],
    body: [[
      `Razão Social / Nome: ${companyName}\n` +
      `CNPJ: ${companyCnpj}     Inscrição Municipal: ${companyMunicipalInscription}\n` +
      `Endereço: ${companyAddress}\n` +
      `Regime Tributário: ${invoice.tax_regime === "mei" ? "Microempreendedor Individual (MEI)" : "Simples Nacional"}`
    ]],
    styles: { fontSize: 8, cellPadding: 3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: "bold" },
  });

  curY = (doc as any).lastAutoTable.finalY + 4;

  // QUADRO DO TOMADOR DE SERVIÇOS
  autoTable(doc, {
    startY: curY,
    margin: { left: 10, right: 10 },
    theme: "plain",
    head: [["TOMADOR DE SERVIÇOS (DESTINATÁRIO)"]],
    body: [[
      `Nome / Razão Social: ${invoice.customer_name}\n` +
      `CPF / CNPJ: ${invoice.customer_document}\n` +
      `Município / UF: ${invoice.customer_city}\n` +
      `E-mail de Destino: ${invoice.customer_email || "Não informado"}`
    ]],
    styles: { fontSize: 8, cellPadding: 3, textColor: [30, 41, 59] },
    headStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: "bold" },
  });

  curY = (doc as any).lastAutoTable.finalY + 4;

  // DISCRIMINAÇÃO DOS SERVIÇOS
  autoTable(doc, {
    startY: curY,
    margin: { left: 10, right: 10 },
    theme: "plain",
    head: [["DISCRIMINAÇÃO DOS SERVIÇOS PRESTADOS"]],
    body: [[
      `${invoice.service_description}\n\n` +
      `---------------------------------------------------------------------------------------------------------\n` +
      `Item da LC 116/03: ${invoice.service_code_lc116}` +
      `${invoice.national_tax_code ? ` | Cód. Tributação Nacional: ${invoice.national_tax_code}` : ""}` +
      `${invoice.cnae ? ` | CNAE: ${invoice.cnae}` : ""}\n` +
      `Tributação: ${invoice.tax_regime === "mei" ? "MEI (ISS Fixo - Não Retido)" : `Simples Nacional (Alíquota ISS: ${invoice.iss_rate}%)`}`
    ]],
    styles: { fontSize: 8, cellPadding: 3.5, textColor: [15, 23, 42] },
    headStyles: { fillColor: [226, 232, 240], textColor: [15, 23, 42], fontStyle: "bold" },
  });

  curY = (doc as any).lastAutoTable.finalY + 4;

  // QUADRO RESUMO DE TRIBUTOS
  autoTable(doc, {
    startY: curY,
    margin: { left: 10, right: 10 },
    theme: "grid",
    head: [["Valor Bruto (R$)", "Deduções (R$)", "Base de Cálculo (R$)", "Alíq. ISS (%)", "Valor do ISS (R$)", "ISS Retido?"]],
    body: [[
      `R$ ${invoice.amount.toFixed(2)}`,
      "R$ 0,00",
      `R$ ${invoice.amount.toFixed(2)}`,
      `${invoice.iss_rate.toFixed(2)}%`,
      `R$ ${invoice.iss_amount.toFixed(2)}`,
      invoice.iss_retained ? "SIM" : "NÃO",
    ]],
    styles: { fontSize: 8, cellPadding: 2.5, halign: "center" },
    headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: "bold" },
  });

  curY = (doc as any).lastAutoTable.finalY + 2;

  // RETENÇÕES FEDERAIS E VALOR LÍQUIDO
  const netValue = invoice.iss_retained ? invoice.amount - invoice.iss_amount : invoice.amount;
  autoTable(doc, {
    startY: curY,
    margin: { left: 10, right: 10 },
    theme: "grid",
    head: [["PIS (R$)", "COFINS (R$)", "INSS (R$)", "IR (R$)", "CSLL (R$)", "VALOR LÍQUIDO (R$)"]],
    body: [[
      "R$ 0,00",
      "R$ 0,00",
      "R$ 0,00",
      "R$ 0,00",
      "R$ 0,00",
      `R$ ${netValue.toFixed(2)}`,
    ]],
    styles: { fontSize: 8, cellPadding: 2.5, halign: "center" },
    headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: "bold" },
    columnStyles: {
      5: { fontStyle: "bold", textColor: [16, 185, 129] },
    },
  });

  curY = (doc as any).lastAutoTable.finalY + 6;

  // INFORMAÇÕES COMPLEMENTARES
  doc.setFont("helvetica", "bold");
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text("OUTRAS INFORMAÇÕES / NOTAS COMPLEMENTARES:", 12, curY);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(7);
  doc.setTextColor(100, 116, 139);
  doc.text(
    (invoice.tax_regime === "mei"
      ? "- Documento emitido por Microempreendedor Individual (MEI).\n"
      : "- Documento emitido por ME ou EPP optante pelo Simples Nacional.\n") +
    "- Não gera direito a crédito fiscal de IPI ou ICMS.\n" +
    (isTestEnvironment
      ? "- PRODUÇÃO RESTRITA: documento gerado para testes, sem validade tributária."
      : "- NFS-e autorizada pelo Sistema Nacional da NFS-e (Sefin Nacional)."),
    12,
    curY + 4
  );

  // Rodapé com hash/chave
  doc.setFontSize(6.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Gerado via Oeco Start Fiscal em ${new Date().toLocaleString("pt-BR")} | ID: ${invoice.id}`,
    12,
    pageHeight - 11
  );

  // Abre o PDF em nova aba
  const pdfBlob = doc.output("blob");
  const blobUrl = URL.createObjectURL(pdfBlob);
  window.open(blobUrl, "_blank");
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
