/**
 * Extrato do Acerto de Comissões (Lei 13.352) em PDF — para entregar ao profissional parceiro.
 */

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { BeautyCommissionSettlement, BeautyOrderItem } from "@/types/beauty";
import { formatBRL, formatDateBR, paymentLabel } from "./commission";

interface SettlementPdfParams {
  companyName: string;
  settlement: BeautyCommissionSettlement;
  items: BeautyOrderItem[]; // itens do acerto, com join "order"
}

const POLICY_TEXT = {
  discount: {
    proportional: "Desconto da comanda dividido proporcionalmente",
    salon_absorbs: "Desconto da comanda absorvido pelo salão",
  },
  card: {
    proportional: "Taxa da maquininha sobre a cota do profissional",
    full: "Taxa da maquininha sobre o valor integral do serviço",
  },
  material: {
    proportional: "Custo dos insumos proporcional à cota do profissional",
    full: "Custo dos insumos integral para o profissional",
  },
} as const;

export function exportSettlementPdf({ companyName, settlement, items }: SettlementPdfParams) {
  const doc = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const profName = settlement.professional?.name || "Profissional";
  const period = `${formatDateBR(settlement.period_start)} a ${formatDateBR(settlement.period_end)}`;

  // 1. Cabeçalho (Marrom Executivo OECO #2C1810)
  doc.setFillColor(44, 24, 16);
  doc.rect(0, 0, pageWidth, 24, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(14);
  doc.setFont("helvetica", "bold");
  doc.text("EXTRATO DE ACERTO DE COMISSÕES — LEI 13.352/2016", 14, 11);
  doc.setFontSize(9);
  doc.setFont("helvetica", "normal");
  doc.text(`Salão: ${companyName}   |   Profissional parceiro: ${profName}   |   Período: ${period}`, 14, 18);
  doc.text(
    `Fechado em: ${new Date(settlement.created_at).toLocaleDateString("pt-BR")}${
      settlement.status === "canceled" ? "  (ESTORNADO)" : ""
    }`,
    pageWidth - 14,
    18,
    { align: "right" }
  );

  // 2. Dados do profissional
  let curY = 31;
  doc.setTextColor(51, 65, 85);
  doc.setFontSize(9);
  const profLine = [
    settlement.professional?.cpf_cnpj ? `CPF/CNPJ: ${settlement.professional.cpf_cnpj}` : null,
    settlement.professional?.pix_key ? `Chave Pix: ${settlement.professional.pix_key}` : null,
  ]
    .filter(Boolean)
    .join("   |   ");
  if (profLine) {
    doc.text(profLine, 14, curY);
    curY += 5;
  }

  // 3. Tabela de serviços
  autoTable(doc, {
    startY: curY,
    head: [[
      "Data",
      "Comanda",
      "Cliente",
      "Serviço",
      "Pagamento",
      "Valor",
      "%",
      "Comissão",
      "Desconto",
      "Taxa",
      "Insumos",
      "Líquido",
    ]],
    body: items.map((it) => {
      const order = it.order;
      return [
        order?.closed_at ? new Date(order.closed_at).toLocaleDateString("pt-BR") : "-",
        order ? `#${String(order.order_number).padStart(4, "0")}` : "-",
        order?.customer_name || "-",
        it.item_name,
        paymentLabel(order?.payment_method, order?.installments),
        formatBRL(Number(it.subtotal)),
        `${Number(it.commission_pct)}%`,
        formatBRL(Number(it.professional_amount)),
        formatBRL(-Number(it.settled_discount_share || 0)),
        formatBRL(-Number(it.settled_card_fee || 0)),
        formatBRL(-Number(it.settled_material_cost || 0)),
        formatBRL(Number(it.settled_net_amount || 0)),
      ];
    }),
    styles: { fontSize: 7.5, cellPadding: 1.6 },
    headStyles: { fillColor: [71, 85, 105], textColor: 255, fontStyle: "bold" },
    columnStyles: {
      5: { halign: "right" },
      6: { halign: "right" },
      7: { halign: "right" },
      8: { halign: "right" },
      9: { halign: "right" },
      10: { halign: "right" },
      11: { halign: "right", fontStyle: "bold" },
    },
    margin: { left: 14, right: 14 },
  });
  curY = (doc as any).lastAutoTable.finalY + 5;

  // 4. Ajustes manuais
  const adjustments = settlement.adjustments || [];
  if (adjustments.length > 0) {
    autoTable(doc, {
      startY: curY,
      head: [["Ajuste manual", "Valor"]],
      body: adjustments.map((a) => [a.description, formatBRL(Number(a.amount))]),
      styles: { fontSize: 8, cellPadding: 1.6 },
      headStyles: { fillColor: [148, 163, 184], textColor: 255, fontStyle: "bold" },
      columnStyles: { 1: { halign: "right" } },
      margin: { left: 14, right: pageWidth / 2 },
    });
    curY = (doc as any).lastAutoTable.finalY + 5;
  }

  // 5. Resumo
  autoTable(doc, {
    startY: curY,
    body: [
      ["Valor dos serviços", formatBRL(Number(settlement.total_services_amount))],
      ["Comissão bruta", formatBRL(Number(settlement.total_gross))],
      ["(−) Rateio de descontos", formatBRL(-Number(settlement.total_discount_share))],
      ["(−) Taxas de cartão", formatBRL(-Number(settlement.total_card_fees))],
      ["(−) Custo de insumos", formatBRL(-Number(settlement.total_material_costs))],
      ["(±) Ajustes manuais", formatBRL(Number(settlement.total_adjustments))],
      ["VALOR A REPASSAR", formatBRL(Number(settlement.total_net))],
    ],
    styles: { fontSize: 9, cellPadding: 1.8 },
    columnStyles: { 1: { halign: "right" } },
    didParseCell: (data) => {
      if (data.row.index === 6) {
        data.cell.styles.fontStyle = "bold";
        data.cell.styles.fillColor = [236, 253, 245];
        data.cell.styles.textColor = [6, 95, 70];
      }
    },
    margin: { left: pageWidth / 2, right: 14 },
  });
  curY = (doc as any).lastAutoTable.finalY + 6;

  // 6. Regras aplicadas + assinatura
  const p = settlement.policies || {};
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  const rules = [
    p.discount_policy ? POLICY_TEXT.discount[p.discount_policy] : null,
    p.card_fee_policy ? POLICY_TEXT.card[p.card_fee_policy] : null,
    p.material_cost_policy ? POLICY_TEXT.material[p.material_cost_policy] : null,
  ].filter(Boolean) as string[];
  if (rules.length > 0) {
    doc.text(`Regras aplicadas: ${rules.join(" • ")}.`, 14, curY);
    curY += 5;
  }
  if (settlement.notes) {
    doc.text(`Observações: ${settlement.notes}`, 14, curY);
    curY += 5;
  }

  const sigY = Math.min(curY + 18, doc.internal.pageSize.getHeight() - 12);
  doc.setDrawColor(148, 163, 184);
  doc.line(14, sigY, 110, sigY);
  doc.line(pageWidth - 110, sigY, pageWidth - 14, sigY);
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(companyName, 14, sigY + 4);
  doc.text(profName, pageWidth - 110, sigY + 4);

  const safeName = profName.normalize("NFD").replace(/[^\w]+/g, "-").replace(/-+$/g, "");
  doc.save(`acerto-${safeName}-${settlement.period_start}-a-${settlement.period_end}.pdf`);
}
