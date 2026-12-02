"use client";

import React, { useState, useMemo } from "react";
import Link from "next/link";
import { useCompany } from "@/contexts/CompanyContext";

type WorkModel = "partner_commission" | "fixed_chair" | "salon_owner" | "solo_studio";
type MaterialPayer = "own_pocket" | "salon_provides" | "salon_deducts";

export interface FixedExpenseItem {
  id: string;
  name: string;
  amount: number;
}

export interface MaterialCostItem {
  id: string;
  name: string;
  packagePrice: number;     // Ex: R$ 120,00 pago no frasco
  packageSize: number;      // Ex: 1000 (ml ou g)
  unit: string;             // "ml", "g", "un"
  quantityUsed: number;     // Ex: 40 (ml ou g usados no serviço)
}

interface ScenarioPreset {
  id: string;
  badge: string;
  name: string;
  desc: string;
  model: WorkModel;
  serviceName: string;
  currentPrice: number;
  commissionPct: number;
  materialPayer: MaterialPayer;
  durationHours: number;
  durationMinutes: number;
  cardFeePct: number;
  monthlyChairRent: number;
  monthlyClients: number;
  fixedExpenses: FixedExpenseItem[];
  workDaysPerWeek: number;
  workHoursPerDay: number;
  materials: MaterialCostItem[];
  targetNetProfit: number;
}

const PRESETS: ScenarioPreset[] = [
  {
    id: "manicure_parceira",
    badge: "💅 Caso 1: Manicure",
    name: "A Ilusão da Manicure Parceira",
    desc: "Cobra R$ 50 no pé e mão, divide 50% e banca os próprios materiais descartáveis e esmaltes.",
    model: "partner_commission",
    serviceName: "Pé e Mão Completo",
    currentPrice: 50,
    commissionPct: 50,
    materialPayer: "own_pocket",
    durationHours: 1,
    durationMinutes: 15,
    cardFeePct: 3.8,
    monthlyChairRent: 0,
    monthlyClients: 100,
    fixedExpenses: [
      { id: "1", name: "MEI / DAS", amount: 75 },
      { id: "2", name: "Celular / Internet", amount: 80 },
      { id: "3", name: "Afiação de Alicates (mês)", amount: 60 },
    ],
    workDaysPerWeek: 5,
    workHoursPerDay: 8,
    materials: [
      { id: "m1", name: "Kit Descartável (lixa, palito, toalhinha)", packagePrice: 150, packageSize: 100, unit: "un", quantityUsed: 1 },
      { id: "m2", name: "Esmalte / Base / Top Coat", packagePrice: 35, packageSize: 10, unit: "un", quantityUsed: 1 },
      { id: "m3", name: "Algodão / Removedor / Luvas", packagePrice: 50, packageSize: 50, unit: "un", quantityUsed: 1 },
      { id: "m4", name: "Embalagem Autoclave", packagePrice: 40, packageSize: 100, unit: "un", quantityUsed: 2 },
    ],
    targetNetProfit: 30,
  },
  {
    id: "cabeleireiro_mechas",
    badge: "✂️ Caso 2: Cabeleireiro",
    name: "A Armadilha das Mechas / Loiro",
    desc: "Cobra R$ 350, passa 3h30 em pé e descobre que o pó, ox e tonalizantes consomem seu lucro.",
    model: "partner_commission",
    serviceName: "Mechas / Morena Iluminada",
    currentPrice: 350,
    commissionPct: 50,
    materialPayer: "salon_deducts",
    durationHours: 3,
    durationMinutes: 30,
    cardFeePct: 4.2,
    monthlyChairRent: 0,
    monthlyClients: 40,
    fixedExpenses: [
      { id: "f1", name: "MEI / DAS", amount: 75 },
      { id: "f2", name: "Celular / Redes Sociais", amount: 120 },
      { id: "f3", name: "Transporte / Alimentação", amount: 350 },
    ],
    workDaysPerWeek: 5,
    workHoursPerDay: 8,
    materials: [
      { id: "m1", name: "Pó Descolorante Profissional", packagePrice: 180, packageSize: 500, unit: "g", quantityUsed: 70 },
      { id: "m2", name: "Oxigenada / Revelador", packagePrice: 55, packageSize: 900, unit: "ml", quantityUsed: 140 },
      { id: "m3", name: "Tonalizante / Matizador", packagePrice: 42, packageSize: 60, unit: "g", quantityUsed: 40 },
      { id: "m4", name: "Ampola Reconstrução / Plex", packagePrice: 120, packageSize: 4, unit: "un", quantityUsed: 1 },
      { id: "m5", name: "Papel de Mecha / Luvas / Capa", packagePrice: 60, packageSize: 10, unit: "un", quantityUsed: 1 },
    ],
    targetNetProfit: 160,
  },
  {
    id: "lash_cadeira_fixa",
    badge: "👁️ Caso 3: Lash Designer",
    name: "O Poder da Cadeira / Sala Fixa",
    desc: "Aluga cadeira fixa de R$ 800/mês, atende 40 clientes e retém a maior margem da profissão.",
    model: "fixed_chair",
    serviceName: "Extensão de Cílios Volume",
    currentPrice: 140,
    commissionPct: 0,
    materialPayer: "own_pocket",
    durationHours: 2,
    durationMinutes: 0,
    cardFeePct: 3.5,
    monthlyChairRent: 800,
    monthlyClients: 40,
    fixedExpenses: [
      { id: "f1", name: "Aluguel Cadeira / Sala", amount: 800 },
      { id: "f2", name: "MEI / DAS", amount: 75 },
      { id: "f3", name: "Internet / Celular", amount: 90 },
    ],
    workDaysPerWeek: 5,
    workHoursPerDay: 6,
    materials: [
      { id: "m1", name: "Caixa de Fios para Cílios", packagePrice: 50, packageSize: 16, unit: "un", quantityUsed: 2 },
      { id: "m2", name: "Gota de Cola / Adesivo", packagePrice: 160, packageSize: 40, unit: "un", quantityUsed: 1 },
      { id: "m3", name: "Pads de Hidratação / Fita Micropore", packagePrice: 40, packageSize: 50, unit: "un", quantityUsed: 1 },
      { id: "m4", name: "Escovinhas e Microbrush Descartáveis", packagePrice: 30, packageSize: 100, unit: "un", quantityUsed: 2 },
    ],
    targetNetProfit: 95,
  },
  {
    id: "dono_salao",
    badge: "🏢 Caso 4: Dono do Salão",
    name: "A Margem Real da Empresa",
    desc: "Cobra R$ 120 no Corte + Tratamento, paga 50% de comissão e cobre o rateio da estrutura.",
    model: "salon_owner",
    serviceName: "Corte + Hidratação VIP",
    currentPrice: 120,
    commissionPct: 50,
    materialPayer: "own_pocket",
    durationHours: 1,
    durationMinutes: 0,
    cardFeePct: 3.9,
    monthlyChairRent: 0,
    monthlyClients: 150,
    fixedExpenses: [
      { id: "f1", name: "Aluguel Comercial + IPTU", amount: 2800 },
      { id: "f2", name: "Energia Elétrica (Ar-Condicionado)", amount: 850 },
      { id: "f3", name: "Água e Esgoto", amount: 200 },
      { id: "f4", name: "Recepção / Limpeza", amount: 1800 },
      { id: "f5", name: "Software de Gestão + Internet", amount: 250 },
    ],
    workDaysPerWeek: 6,
    workHoursPerDay: 9,
    materials: [
      { id: "m1", name: "Shampoo Lavatório Profissional", packagePrice: 90, packageSize: 2500, unit: "ml", quantityUsed: 30 },
      { id: "m2", name: "Máscara de Nutrição Profissional", packagePrice: 160, packageSize: 1000, unit: "g", quantityUsed: 40 },
      { id: "m3", name: "Lavagem de Toalha / Descartáveis", packagePrice: 120, packageSize: 60, unit: "un", quantityUsed: 2 },
    ],
    targetNetProfit: 35,
  },
];

export default function PricingCalculatorPage() {
  const { selectedCompany } = useCompany();

  // Estados dos Parâmetros Principais
  const [model, setModel] = useState<WorkModel>("partner_commission");
  const [serviceName, setServiceName] = useState("Pé e Mão Completo");
  const [currentPrice, setCurrentPrice] = useState<number>(50);
  const [commissionPct, setCommissionPct] = useState<number>(50);
  const [materialPayer, setMaterialPayer] = useState<MaterialPayer>("own_pocket");
  const [cardFeePct, setCardFeePct] = useState<number>(3.8);

  // 1. TEMPO DO SERVIÇO: HORAS E MINUTOS ABERTOS
  const [durationHours, setDurationHours] = useState<number>(1);
  const [durationMinutes, setDurationMinutes] = useState<number>(15);

  // 2. DECOMPOSIÇÃO DE CUSTOS FIXOS
  const [showFixedDetails, setShowFixedDetails] = useState(false);
  const [fixedExpenses, setFixedExpenses] = useState<FixedExpenseItem[]>([
    { id: "1", name: "MEI / DAS", amount: 75 },
    { id: "2", name: "Celular / Internet", amount: 80 },
    { id: "3", name: "Afiação e Manutenção", amount: 60 },
  ]);
  const [workDaysPerWeek, setWorkDaysPerWeek] = useState<number>(5);
  const [workHoursPerDay, setWorkHoursPerDay] = useState<number>(8);
  const [monthlyChairRent, setMonthlyChairRent] = useState<number>(800);
  const [monthlyClients, setMonthlyClients] = useState<number>(40);

  // 3. DECOMPOSIÇÃO DE CUSTOS VARIÁVEIS / FICHA TÉCNICA
  const [showMaterialDetails, setShowMaterialDetails] = useState(false);
  const [materials, setMaterials] = useState<MaterialCostItem[]>([
    { id: "m1", name: "Kit Descartável (lixa, palito, toalhinha)", packagePrice: 150, packageSize: 100, unit: "un", quantityUsed: 1 },
    { id: "m2", name: "Esmalte / Base / Top Coat", packagePrice: 35, packageSize: 10, unit: "un", quantityUsed: 1 },
    { id: "m3", name: "Algodão / Removedor / Luvas", packagePrice: 50, packageSize: 50, unit: "un", quantityUsed: 1 },
    { id: "m4", name: "Embalagem Autoclave", packagePrice: 40, packageSize: 100, unit: "un", quantityUsed: 2 },
  ]);

  // Meta de Lucro Líquido Desejado no Bolso
  const [targetNetProfit, setTargetNetProfit] = useState<number>(30);
  const [copied, setCopied] = useState(false);

  // Carregar Preset
  function applyPreset(preset: ScenarioPreset) {
    setModel(preset.model);
    setServiceName(preset.serviceName);
    setCurrentPrice(preset.currentPrice);
    setCommissionPct(preset.commissionPct);
    setMaterialPayer(preset.materialPayer);
    setDurationHours(preset.durationHours);
    setDurationMinutes(preset.durationMinutes);
    setCardFeePct(preset.cardFeePct);
    setMonthlyChairRent(preset.monthlyChairRent);
    setMonthlyClients(preset.monthlyClients);
    setFixedExpenses(preset.fixedExpenses);
    setWorkDaysPerWeek(preset.workDaysPerWeek);
    setWorkHoursPerDay(preset.workHoursPerDay);
    setMaterials(preset.materials);
    setTargetNetProfit(preset.targetNetProfit);
  }

  // Manipulação de Linhas de Custo Fixo
  function addFixedExpense() {
    setFixedExpenses((prev) => [
      ...prev,
      { id: Date.now().toString(), name: "Nova Despesa", amount: 100 },
    ]);
  }

  function removeFixedExpense(id: string) {
    setFixedExpenses((prev) => prev.filter((item) => item.id !== id));
  }

  function updateFixedExpense(id: string, field: "name" | "amount", val: any) {
    setFixedExpenses((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: val } : item))
    );
  }

  // Manipulação de Linhas de Materiais / Insumos
  function addMaterialItem() {
    setMaterials((prev) => [
      ...prev,
      {
        id: Date.now().toString(),
        name: "Novo Produto",
        packagePrice: 50,
        packageSize: 500,
        unit: "ml",
        quantityUsed: 20,
      },
    ]);
  }

  function removeMaterialItem(id: string) {
    setMaterials((prev) => prev.filter((item) => item.id !== id));
  }

  function updateMaterialItem(id: string, field: keyof MaterialCostItem, val: any) {
    setMaterials((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: val } : item))
    );
  }

  // ========================================================
  // CÁLCULOS MATEMÁTICOS AUTOMÁTICOS
  // ========================================================

  // 1. Tempo total em Horas Decimais
  const totalDurationHours = useMemo(() => {
    const h = Number(durationHours) || 0;
    const m = Number(durationMinutes) || 0;
    return Math.max(0.08, h + m / 60); // mínimo 5 minutos
  }, [durationHours, durationMinutes]);

  // 2. Custo Total de Materiais calculado da Ficha Técnica
  const calculatedMaterialCost = useMemo(() => {
    return materials.reduce((acc, item) => {
      const pkgPrice = Number(item.packagePrice) || 0;
      const pkgSize = Math.max(0.001, Number(item.packageSize) || 1);
      const used = Number(item.quantityUsed) || 0;
      const unitCost = (pkgPrice / pkgSize) * used;
      return acc + unitCost;
    }, 0);
  }, [materials]);

  // 3. Custo Fixo por Hora calculado
  const calculatedHourlyFixedCost = useMemo(() => {
    if (model === "fixed_chair") {
      const clients = Math.max(1, Number(monthlyClients) || 1);
      return (Number(monthlyChairRent) || 0) / clients; // custo por cliente direto
    }

    const totalMonthlyFixed = fixedExpenses.reduce((acc, item) => acc + (Number(item.amount) || 0), 0);
    // Horas no mês = dias/semana * horas/dia * 4.33 semanas
    const monthlyWorkingHours = Math.max(1, (Number(workDaysPerWeek) || 5) * (Number(workHoursPerDay) || 8) * 4.33);
    return totalMonthlyFixed / monthlyWorkingHours;
  }, [model, fixedExpenses, workDaysPerWeek, workHoursPerDay, monthlyChairRent, monthlyClients]);

  // 4. Resultados Gerais de Margem e Lucro Líquido
  const results = useMemo(() => {
    const price = Math.max(0, Number(currentPrice) || 0);
    const cardFee = (price * (Number(cardFeePct) || 0)) / 100;

    let salonDeduction = 0;
    let effectiveMaterialCost = 0;
    let chairFixedCost = 0;
    let netProfit = 0;

    if (model === "partner_commission") {
      salonDeduction = (price * (Number(commissionPct) || 0)) / 100;

      if (materialPayer === "own_pocket" || materialPayer === "salon_deducts") {
        effectiveMaterialCost = calculatedMaterialCost;
      } else {
        effectiveMaterialCost = 0;
      }

      netProfit = price - salonDeduction - effectiveMaterialCost - cardFee;
    } else if (model === "fixed_chair") {
      chairFixedCost = calculatedHourlyFixedCost; // já é por cliente
      effectiveMaterialCost = calculatedMaterialCost;
      netProfit = price - chairFixedCost - effectiveMaterialCost - cardFee;
    } else {
      // Dono de salão ou studio solo
      const partnerCommission = model === "salon_owner" ? (price * (Number(commissionPct) || 0)) / 100 : 0;
      chairFixedCost = calculatedHourlyFixedCost * totalDurationHours;
      effectiveMaterialCost = calculatedMaterialCost;
      netProfit = price - partnerCommission - effectiveMaterialCost - chairFixedCost - cardFee;
    }

    const netMarginPct = price > 0 ? (netProfit / price) * 100 : 0;
    const hourlyRate = totalDurationHours > 0 ? netProfit / totalDurationHours : 0;

    // Cálculo do Preço Sugerido para atingir a meta líquida
    let suggestedPrice = 0;
    if (model === "partner_commission") {
      const denominator = 1 - (Number(commissionPct) / 100) - (Number(cardFeePct) / 100);
      if (denominator > 0) {
        suggestedPrice = (Number(targetNetProfit) + effectiveMaterialCost) / denominator;
      }
    } else if (model === "fixed_chair") {
      const denominator = 1 - (Number(cardFeePct) / 100);
      if (denominator > 0) {
        suggestedPrice = (Number(targetNetProfit) + chairFixedCost + effectiveMaterialCost) / denominator;
      }
    } else {
      const commissionFactor = model === "salon_owner" ? Number(commissionPct) / 100 : 0;
      const denominator = 1 - commissionFactor - (Number(cardFeePct) / 100);
      if (denominator > 0) {
        suggestedPrice = (Number(targetNetProfit) + chairFixedCost + effectiveMaterialCost) / denominator;
      }
    }

    return {
      price,
      cardFee,
      salonDeduction,
      effectiveMaterialCost,
      chairFixedCost,
      netProfit,
      netMarginPct,
      hourlyRate,
      suggestedPrice: Math.max(price, Math.round(suggestedPrice)),
    };
  }, [
    model,
    currentPrice,
    commissionPct,
    materialPayer,
    calculatedMaterialCost,
    calculatedHourlyFixedCost,
    totalDurationHours,
    cardFeePct,
    targetNetProfit,
  ]);

  // Copiar Resumo
  function copySummary() {
    const text =
      `*🧮 Raio-X de Precificação — ${serviceName}*\n\n` +
      `💰 Preço Cobrado: R$ ${results.price.toFixed(2)}\n` +
      `⏱️ Duração: ${durationHours}h ${durationMinutes}min\n\n` +
      `📉 *Decomposição Exata:*\n` +
      (results.salonDeduction > 0 ? `• Parte do Salão (${commissionPct}%): - R$ ${results.salonDeduction.toFixed(2)}\n` : "") +
      (results.chairFixedCost > 0 ? `• Custo Fixo de Estrutura: - R$ ${results.chairFixedCost.toFixed(2)}\n` : "") +
      `• Insumos/Produtos: - R$ ${results.effectiveMaterialCost.toFixed(2)}\n` +
      `• Taxa de Cartão (${cardFeePct}%): - R$ ${results.cardFee.toFixed(2)}\n\n` +
      `💵 *Líquido que Sobra:* R$ ${results.netProfit.toFixed(2)} (${results.netMarginPct.toFixed(1)}%)\n` +
      `⏱️ *Ganho por Hora Trabalhada:* R$ ${results.hourlyRate.toFixed(2)}/h\n\n` +
      `💡 *Preço Ideal Sugerido:* R$ ${results.suggestedPrice.toFixed(2)} (para levar R$ ${Number(targetNetProfit).toFixed(2)} limpos)\n\n` +
      `_Calculado no Oeco Start_`;

    navigator.clipboard.writeText(text);
    setCopied(true);
    setTimeout(() => setCopied(false), 2500);
  }

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <span>🧮 Calculadora de Precificação de Serviços</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
              Modo Live & Ficha Técnica
            </span>
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Decomposição de custos fixos, ficha técnica de produtos e cálculo real da hora trabalhada.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Link
            href="/beauty/agenda"
            className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-bold px-3 py-2 rounded-xl shadow-2xs transition-all bg-white"
          >
            ✂️ Agenda
          </Link>
          <Link
            href="/beauty/comandas"
            className="border border-purple-300 hover:bg-purple-50 text-purple-900 text-xs font-bold px-3 py-2 rounded-xl shadow-2xs transition-all bg-purple-50/50"
          >
            🧾 Comandas
          </Link>
        </div>
      </div>

      {/* ============================================================ */}
      {/* BARRA DE PRESETS RÁPIDOS PARA A LIVE                          */}
      {/* ============================================================ */}
      <div className="bg-gradient-to-r from-purple-50 via-indigo-50 to-emerald-50 border border-purple-200/80 rounded-3xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="text-xl">🎙️</span>
            <strong className="text-xs font-bold text-purple-950 uppercase tracking-wider">
              Estudos de Caso Rápidos para a Live:
            </strong>
          </div>
          <span className="text-[11px] text-purple-700 font-medium hidden sm:inline">
            Clique para carregar cenários com ficha técnica e custos pré-montados
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => applyPreset(p)}
              className="p-3 bg-white/90 hover:bg-white border border-purple-200/60 hover:border-purple-400 rounded-2xl text-left transition-all shadow-2xs hover:shadow-xs cursor-pointer group flex flex-col justify-between gap-1.5"
            >
              <div>
                <span className="text-[10px] font-bold text-purple-700 bg-purple-100 px-2 py-0.5 rounded-full inline-block mb-1">
                  {p.badge}
                </span>
                <strong className="text-xs font-bold text-gray-900 block group-hover:text-primary leading-tight">
                  {p.name}
                </strong>
                <p className="text-[11px] text-gray-500 mt-1 line-clamp-2 leading-relaxed">
                  {p.desc}
                </p>
              </div>
              <span className="text-[10px] font-bold text-emerald-700 mt-1 block">
                ⚡ Carregar Caso →
              </span>
            </button>
          ))}
        </div>
      </div>

      {/* ============================================================ */}
      {/* GRID PRINCIPAL: FORMULÁRIO DESCONSTRUÍDO VS RAIO-X AO VIVO   */}
      {/* ============================================================ */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* COLUNA ESQUERDA: AS PERGUNTAS (7 COLUNAS) */}
        <div className="lg:col-span-7 space-y-5">
          {/* PERGUNTA 1: MODELO DE TRABALHO */}
          <div className="bg-white p-5 rounded-3xl border border-gray-200 shadow-2xs space-y-3">
            <label className="text-xs font-extrabold uppercase tracking-wider text-gray-800 flex items-center gap-1.5">
              <span className="w-5 h-5 rounded-full bg-primary text-white text-[10px] font-black flex items-center justify-center">
                1
              </span>
              <span>Qual é o modelo de trabalho hoje?</span>
            </label>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setModel("partner_commission")}
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  model === "partner_commission"
                    ? "bg-primary/5 border-primary ring-2 ring-primary/20 shadow-xs"
                    : "bg-slate-50/60 border-gray-200 hover:border-gray-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <strong className="text-xs font-bold text-gray-900">
                    🤝 Profissional Parceiro
                  </strong>
                  {model === "partner_commission" && <span className="text-primary font-bold">✓</span>}
                </div>
                <span className="text-[11px] text-gray-500 block mt-0.5">
                  Recebe comissão (%) sobre o valor do serviço.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModel("fixed_chair")}
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  model === "fixed_chair"
                    ? "bg-primary/5 border-primary ring-2 ring-primary/20 shadow-xs"
                    : "bg-slate-50/60 border-gray-200 hover:border-gray-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <strong className="text-xs font-bold text-gray-900">
                    🪑 Alugo Cadeira / Sala Fixa
                  </strong>
                  {model === "fixed_chair" && <span className="text-primary font-bold">✓</span>}
                </div>
                <span className="text-[11px] text-gray-500 block mt-0.5">
                  Paga aluguel mensal fixo e retém o valor do serviço.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModel("salon_owner")}
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  model === "salon_owner"
                    ? "bg-primary/5 border-primary ring-2 ring-primary/20 shadow-xs"
                    : "bg-slate-50/60 border-gray-200 hover:border-gray-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <strong className="text-xs font-bold text-gray-900">
                    🏢 Dono(a) de Salão / Barbearia
                  </strong>
                  {model === "salon_owner" && <span className="text-primary font-bold">✓</span>}
                </div>
                <span className="text-[11px] text-gray-500 block mt-0.5">
                  Paga equipe e banca o aluguel, luz e recepção.
                </span>
              </button>

              <button
                type="button"
                onClick={() => setModel("solo_studio")}
                className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                  model === "solo_studio"
                    ? "bg-primary/5 border-primary ring-2 ring-primary/20 shadow-xs"
                    : "bg-slate-50/60 border-gray-200 hover:border-gray-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <strong className="text-xs font-bold text-gray-900">
                    🏡 Studio Próprio / Solo
                  </strong>
                  {model === "solo_studio" && <span className="text-primary font-bold">✓</span>}
                </div>
                <span className="text-[11px] text-gray-500 block mt-0.5">
                  Autônomo solo em espaço próprio ou domicílio.
                </span>
              </button>
            </div>
          </div>

          {/* PERGUNTA 2: REPASSE OU DECOMPOSIÇÃO DE CUSTO FIXO */}
          <div className="bg-white p-5 rounded-3xl border border-gray-200 shadow-2xs space-y-4">
            <label className="text-xs font-extrabold uppercase tracking-wider text-gray-800 flex items-center gap-1.5">
              <span className="w-5 h-5 rounded-full bg-primary text-white text-[10px] font-black flex items-center justify-center">
                2
              </span>
              <span>
                {model === "partner_commission"
                  ? "Qual é a comissão que fica com o Salão?"
                  : "Custos Fixos e Capacidade de Atendimento"}
              </span>
            </label>

            {model === "partner_commission" ? (
              <div className="space-y-3">
                <div className="flex items-center gap-2">
                  <div className="relative w-36">
                    <input
                      type="number"
                      min="0"
                      max="100"
                      value={commissionPct}
                      onChange={(e) => setCommissionPct(Number(e.target.value))}
                      className="w-full px-3 py-2 text-sm font-bold border border-gray-300 rounded-xl text-center"
                    />
                    <span className="absolute right-3 top-2 text-xs text-gray-400 font-bold">%</span>
                  </div>
                  <span className="text-xs text-gray-500">
                    O salão fica com <strong>{commissionPct}%</strong> e você retém{" "}
                    <strong>{100 - commissionPct}%</strong>.
                  </span>
                </div>
              </div>
            ) : model === "fixed_chair" ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Valor do Aluguel Mensal da Cadeira
                  </label>
                  <div className="relative">
                    <span className="absolute left-3 top-2 text-xs text-gray-400 font-bold">R$</span>
                    <input
                      type="number"
                      value={monthlyChairRent}
                      onChange={(e) => setMonthlyChairRent(Number(e.target.value))}
                      className="w-full pl-9 pr-3 py-2 text-xs border border-gray-300 rounded-xl font-bold"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-gray-700 mb-1">
                    Clientes Atendidos no Mês (Estimativa)
                  </label>
                  <input
                    type="number"
                    value={monthlyClients}
                    onChange={(e) => setMonthlyClients(Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl font-bold text-center"
                  />
                  <span className="text-[10px] text-gray-400 mt-0.5 block">
                    Custo fixo por cliente: <strong>R$ {calculatedHourlyFixedCost.toFixed(2)}</strong>
                  </span>
                </div>
              </div>
            ) : (
              /* Dono de Salão ou Studio Solo: Decomposição Real de Custos Fixos */
              <div className="space-y-4">
                {model === "salon_owner" && (
                  <div>
                    <label className="block text-[11px] font-bold text-gray-700 mb-1">
                      Comissão Média Paga à Equipe Parceira (%)
                    </label>
                    <div className="relative w-36">
                      <input
                        type="number"
                        min="0"
                        max="100"
                        value={commissionPct}
                        onChange={(e) => setCommissionPct(Number(e.target.value))}
                        className="w-full px-3 py-2 text-sm font-bold border border-gray-300 rounded-xl text-center"
                      />
                      <span className="absolute right-3 top-2 text-xs text-gray-400 font-bold">%</span>
                    </div>
                  </div>
                )}

                {/* Bloco de Decomposição das Contas Fixas */}
                <div className="border border-gray-200 rounded-2xl p-4 bg-slate-50/70 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <strong className="text-xs font-bold text-gray-800 block">
                        Contas Fixas Mensais da Estrutura
                      </strong>
                      <span className="text-[11px] text-gray-500">
                        Total: R$ {fixedExpenses.reduce((acc, i) => acc + (Number(i.amount) || 0), 0).toFixed(2)} / mês
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setShowFixedDetails(!showFixedDetails)}
                      className="text-xs font-bold text-primary hover:underline cursor-pointer"
                    >
                      {showFixedDetails ? "Ocultar Contas ▲" : "Ver / Editar Contas ▼"}
                    </button>
                  </div>

                  {showFixedDetails && (
                    <div className="space-y-2 pt-2 border-t border-gray-200">
                      {fixedExpenses.map((exp) => (
                        <div key={exp.id} className="flex items-center gap-2">
                          <input
                            type="text"
                            value={exp.name}
                            onChange={(e) => updateFixedExpense(exp.id, "name", e.target.value)}
                            className="flex-1 px-2.5 py-1.5 text-xs border border-gray-300 rounded-lg bg-white"
                          />
                          <div className="relative w-28">
                            <span className="absolute left-2.5 top-1.5 text-xs text-gray-400">R$</span>
                            <input
                              type="number"
                              value={exp.amount}
                              onChange={(e) => updateFixedExpense(exp.id, "amount", Number(e.target.value))}
                              className="w-full pl-8 pr-2 py-1.5 text-xs border border-gray-300 rounded-lg text-right font-bold bg-white"
                            />
                          </div>
                          <button
                            type="button"
                            onClick={() => removeFixedExpense(exp.id)}
                            className="text-gray-400 hover:text-rose-600 p-1 font-bold cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>
                      ))}

                      <button
                        type="button"
                        onClick={addFixedExpense}
                        className="text-[11px] font-bold text-primary hover:underline cursor-pointer pt-1"
                      >
                        ➕ Adicionar Conta Fixa
                      </button>
                    </div>
                  )}

                  {/* Escala de Trabalho para Cálculo da Hora */}
                  <div className="pt-2 border-t border-gray-200 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <label className="block text-[11px] font-bold text-gray-600 mb-1">
                        Dias de Trabalho / Semana
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="7"
                        value={workDaysPerWeek}
                        onChange={(e) => setWorkDaysPerWeek(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg font-bold text-center bg-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-gray-600 mb-1">
                        Horas de Trabalho / Dia
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="24"
                        value={workHoursPerDay}
                        onChange={(e) => setWorkHoursPerDay(Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 border border-gray-300 rounded-lg font-bold text-center bg-white"
                      />
                    </div>
                  </div>

                  <div className="p-2.5 bg-indigo-50 border border-indigo-200/60 rounded-xl text-xs flex items-center justify-between text-indigo-900 font-semibold">
                    <span>Custo calculado da Hora da Cadeira:</span>
                    <strong className="text-sm font-mono font-bold">
                      R$ {calculatedHourlyFixedCost.toFixed(2)} / hora
                    </strong>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* PERGUNTA 3: FICHA TÉCNICA DE PRODUTOS / INSUMOS */}
          <div className="bg-white p-5 rounded-3xl border border-gray-200 shadow-2xs space-y-4">
            <div className="flex items-center justify-between">
              <label className="text-xs font-extrabold uppercase tracking-wider text-gray-800 flex items-center gap-1.5">
                <span className="w-5 h-5 rounded-full bg-primary text-white text-[10px] font-black flex items-center justify-center">
                  3
                </span>
                <span>Ficha Técnica dos Produtos & Insumos Gastos</span>
              </label>

              <button
                type="button"
                onClick={() => setShowMaterialDetails(!showMaterialDetails)}
                className="text-xs font-bold text-primary hover:underline cursor-pointer"
              >
                {showMaterialDetails ? "Ocultar Ficha ▲" : "Ver / Editar Ficha ▼"}
              </button>
            </div>

            {model === "partner_commission" && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => setMaterialPayer("own_pocket")}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    materialPayer === "own_pocket"
                      ? "bg-primary/5 border-primary font-bold text-primary shadow-2xs"
                      : "bg-slate-50 border-gray-200 text-gray-700 hover:bg-gray-100"
                  }`}
                >
                  <span className="text-xs block">🛍️ Eu Compro</span>
                  <span className="text-[10px] text-gray-400 font-normal">Sai do meu bolso</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMaterialPayer("salon_deducts")}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    materialPayer === "salon_deducts"
                      ? "bg-primary/5 border-primary font-bold text-primary shadow-2xs"
                      : "bg-slate-50 border-gray-200 text-gray-700 hover:bg-gray-100"
                  }`}
                >
                  <span className="text-xs block">⚖️ Desconta no Acerto</span>
                  <span className="text-[10px] text-gray-400 font-normal">Lei Salão Parceiro</span>
                </button>

                <button
                  type="button"
                  onClick={() => setMaterialPayer("salon_provides")}
                  className={`p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                    materialPayer === "salon_provides"
                      ? "bg-primary/5 border-primary font-bold text-primary shadow-2xs"
                      : "bg-slate-50 border-gray-200 text-gray-700 hover:bg-gray-100"
                  }`}
                >
                  <span className="text-xs block">🏢 Salão Fornece</span>
                  <span className="text-[10px] text-gray-400 font-normal">Sem custo pra mim</span>
                </button>
              </div>
            )}

            {/* TABELA DA FICHA TÉCNICA DINÂMICA */}
            <div className="border border-gray-200 rounded-2xl p-4 bg-slate-50/70 space-y-3">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold text-gray-700">
                  {materials.length} produto(s) / insumo(s) na receita:
                </span>
                <strong className="text-emerald-700 text-sm font-bold font-mono">
                  Total: R$ {calculatedMaterialCost.toFixed(2)} / atendimento
                </strong>
              </div>

              {showMaterialDetails ? (
                <div className="space-y-3 pt-2 border-t border-gray-200">
                  {materials.map((item) => {
                    const itemCost =
                      ((Number(item.packagePrice) || 0) / Math.max(0.001, Number(item.packageSize) || 1)) *
                      (Number(item.quantityUsed) || 0);

                    return (
                      <div
                        key={item.id}
                        className="bg-white p-3 rounded-xl border border-gray-200/80 shadow-2xs space-y-2 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            value={item.name}
                            onChange={(e) => updateMaterialItem(item.id, "name", e.target.value)}
                            placeholder="Nome do produto (ex: Pó Descolorante)"
                            className="flex-1 px-2.5 py-1 font-bold text-gray-900 border border-gray-300 rounded-lg"
                          />
                          <button
                            type="button"
                            onClick={() => removeMaterialItem(item.id)}
                            className="text-gray-400 hover:text-rose-600 p-1 font-bold cursor-pointer"
                          >
                            ✕
                          </button>
                        </div>

                        <div className="grid grid-cols-3 gap-2 text-[11px]">
                          <div>
                            <label className="text-gray-500 block mb-0.5">Preço Pago no Frasco:</label>
                            <div className="relative">
                              <span className="absolute left-2 top-1 text-gray-400">R$</span>
                              <input
                                type="number"
                                step="0.5"
                                value={item.packagePrice}
                                onChange={(e) => updateMaterialItem(item.id, "packagePrice", Number(e.target.value))}
                                className="w-full pl-7 pr-1 py-1 border border-gray-300 rounded-lg font-mono font-bold"
                              />
                            </div>
                          </div>

                          <div>
                            <label className="text-gray-500 block mb-0.5">Tamanho da Embalagem:</label>
                            <div className="flex items-center gap-1">
                              <input
                                type="number"
                                value={item.packageSize}
                                onChange={(e) => updateMaterialItem(item.id, "packageSize", Number(e.target.value))}
                                className="w-full px-2 py-1 border border-gray-300 rounded-lg font-mono text-center font-bold"
                              />
                              <select
                                value={item.unit}
                                onChange={(e) => updateMaterialItem(item.id, "unit", e.target.value)}
                                className="border border-gray-300 rounded-lg py-1 px-1 bg-white font-bold"
                              >
                                <option value="g">g</option>
                                <option value="ml">ml</option>
                                <option value="un">un</option>
                              </select>
                            </div>
                          </div>

                          <div>
                            <label className="text-gray-500 block mb-0.5">Gasto no Serviço:</label>
                            <input
                              type="number"
                              step="0.5"
                              value={item.quantityUsed}
                              onChange={(e) => updateMaterialItem(item.id, "quantityUsed", Number(e.target.value))}
                              className="w-full px-2 py-1 border border-gray-300 rounded-lg font-mono text-center font-bold text-emerald-800 bg-emerald-50/50"
                            />
                          </div>
                        </div>

                        <div className="text-right text-[11px] text-gray-500 pt-1 border-t border-gray-100">
                          Custo gerado nesta linha: <strong className="font-mono text-gray-900">R$ {itemCost.toFixed(2)}</strong>
                        </div>
                      </div>
                    );
                  })}

                  <button
                    type="button"
                    onClick={addMaterialItem}
                    className="text-xs font-bold text-primary hover:underline cursor-pointer block pt-1"
                  >
                    ➕ Adicionar Produto na Receita
                  </button>
                </div>
              ) : (
                <p className="text-[11px] text-gray-500">
                  {materials.map((m) => m.name).join(" • ")}
                </p>
              )}
            </div>
          </div>

          {/* PERGUNTA 4: TEMPO FLEXÍVEL E TAXA DE CARTÃO ABERTA */}
          <div className="bg-white p-5 rounded-3xl border border-gray-200 shadow-2xs space-y-4">
            {/* 1. TEMPO DO PROCEDIMENTO (HORAS E MINUTOS LIVRES) */}
            <div>
              <label className="text-xs font-extrabold uppercase tracking-wider text-gray-800 flex items-center gap-1.5 mb-2">
                <span className="w-5 h-5 rounded-full bg-primary text-white text-[10px] font-black flex items-center justify-center">
                  4
                </span>
                <span>Quanto tempo dura o procedimento? (Horas e Minutos Livres)</span>
              </label>

              <div className="flex items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="0"
                    max="12"
                    value={durationHours}
                    onChange={(e) => setDurationHours(Math.max(0, Number(e.target.value)))}
                    className="w-20 px-3 py-2 text-base font-bold border border-gray-300 rounded-xl text-center shadow-2xs"
                  />
                  <span className="text-xs font-bold text-gray-600">hora(s)</span>
                </div>

                <span className="text-gray-400 font-bold">e</span>

                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min="0"
                    max="59"
                    step="5"
                    value={durationMinutes}
                    onChange={(e) => setDurationMinutes(Math.max(0, Math.min(59, Number(e.target.value))))}
                    className="w-20 px-3 py-2 text-base font-bold border border-gray-300 rounded-xl text-center shadow-2xs"
                  />
                  <span className="text-xs font-bold text-gray-600">minuto(s)</span>
                </div>

                <span className="text-xs text-primary font-bold bg-primary/10 px-2.5 py-1.5 rounded-xl ml-auto">
                  Total: {(durationHours * 60 + durationMinutes)} minutos
                </span>
              </div>
            </div>

            {/* 2. TAXA DA MAQUININHA 100% ABERTA */}
            <div className="pt-3 border-t border-gray-100">
              <label className="block text-xs font-bold text-gray-700 mb-1.5">
                Taxa da Maquininha de Cartão (% Livre)
              </label>
              <div className="flex items-center gap-2">
                <div className="relative w-36">
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    max="30"
                    value={cardFeePct}
                    onChange={(e) => setCardFeePct(Number(e.target.value))}
                    className="w-full px-3 py-2 text-sm font-bold border border-gray-300 rounded-xl text-center"
                  />
                  <span className="absolute right-3 top-2 text-xs text-gray-400 font-bold">%</span>
                </div>
                <span className="text-xs text-gray-500">
                  Desconto do adquirente (Stone, PagBank, Ton, InfinitePay, etc.)
                </span>
              </div>
            </div>
          </div>

          {/* PERGUNTA 5: PREÇO COBRADO ATUALMENTE */}
          <div className="bg-white p-5 rounded-3xl border border-gray-200 shadow-2xs space-y-3">
            <label className="text-xs font-extrabold uppercase tracking-wider text-gray-800 flex items-center gap-1.5">
              <span className="w-5 h-5 rounded-full bg-primary text-white text-[10px] font-black flex items-center justify-center">
                5
              </span>
              <span>Quanto você cobra hoje do cliente final?</span>
            </label>

            <div className="flex items-center gap-4">
              <div className="relative w-44">
                <span className="absolute left-3 top-3 text-sm font-bold text-gray-400">R$</span>
                <input
                  type="number"
                  step="5"
                  value={currentPrice}
                  onChange={(e) => setCurrentPrice(Number(e.target.value))}
                  className="w-full pl-10 pr-3 py-2.5 text-lg font-black border border-gray-300 rounded-2xl text-gray-900 shadow-2xs"
                />
              </div>

              <input
                type="range"
                min="20"
                max="800"
                step="5"
                value={currentPrice}
                onChange={(e) => setCurrentPrice(Number(e.target.value))}
                className="flex-1 accent-primary cursor-pointer"
              />
            </div>
          </div>
        </div>

        {/* ============================================================ */}
        {/* COLUNA DIREITA: O RAIO-X AO VIVO (5 COLUNAS)                 */}
        {/* ============================================================ */}
        <div className="lg:col-span-5 space-y-4">
          <div className="bg-white rounded-3xl border border-gray-200 shadow-lg p-5 sm:p-6 space-y-5 sticky top-20">
            <div className="flex items-center justify-between pb-3 border-b border-gray-100">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-purple-700 bg-purple-50 px-2.5 py-0.5 rounded-full">
                  Resultado em Tempo Real
                </span>
                <h3 className="text-base font-extrabold text-gray-900 mt-1">
                  Raio-X do seu Atendimento
                </h3>
              </div>
              <button
                type="button"
                onClick={copySummary}
                className="text-xs font-bold px-3 py-1.5 rounded-xl border border-gray-200 hover:bg-gray-50 text-gray-700 transition-all flex items-center gap-1 cursor-pointer"
                title="Copiar resumo para WhatsApp ou live"
              >
                <span>{copied ? "✓ Copiado!" : "📋 Copiar"}</span>
              </button>
            </div>

            {/* DESTAQUE PRINCIPAL: QUANTO SOBRA REALMENTE NO BOLSO */}
            <div
              className={`p-4 rounded-2xl border text-center transition-all ${
                results.netProfit <= 0
                  ? "bg-rose-50 border-rose-200 text-rose-900"
                  : results.hourlyRate < 20
                  ? "bg-amber-50 border-amber-200 text-amber-900"
                  : "bg-emerald-50 border-emerald-200 text-emerald-900"
              }`}
            >
              <span className="text-[11px] font-bold uppercase tracking-wider block opacity-80">
                Sobra Líquida Real no Bolso
              </span>
              <div className="text-3xl font-black mt-1 font-mono">
                R$ {results.netProfit.toFixed(2)}
              </div>
              <span className="text-xs font-semibold mt-0.5 block">
                Margem Líquida Real: <strong>{results.netMarginPct.toFixed(1)}%</strong>
              </span>
            </div>

            {/* SEGUNDO DESTAQUE: VALOR DA HORA TRABALHADA */}
            <div className="bg-slate-50 border border-gray-200/80 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400 block">
                  Valor da sua Hora de Trabalho
                </span>
                <strong className="text-xl font-extrabold text-gray-900 font-mono">
                  R$ {results.hourlyRate.toFixed(2)} <span className="text-xs text-gray-400 font-normal">/ hora</span>
                </strong>
              </div>

              <div className="text-right">
                {results.hourlyRate < 15 ? (
                  <span className="text-[10px] font-extrabold uppercase bg-rose-100 text-rose-800 px-2 py-1 rounded-lg block">
                    🚨 Prejuízo / Crítico
                  </span>
                ) : results.hourlyRate < 35 ? (
                  <span className="text-[10px] font-extrabold uppercase bg-amber-100 text-amber-800 px-2 py-1 rounded-lg block">
                    ⚠️ Margem Baixa
                  </span>
                ) : (
                  <span className="text-[10px] font-extrabold uppercase bg-emerald-100 text-emerald-800 px-2 py-1 rounded-lg block">
                    🟢 Excelente Ganho
                  </span>
                )}
              </div>
            </div>

            {/* GRÁFICO / BARRA DE DECOMPOSIÇÃO */}
            <div className="space-y-2">
              <span className="text-[11px] font-bold text-gray-500 uppercase tracking-wider block">
                Para onde vai o dinheiro cobrado (R$ {results.price.toFixed(2)}):
              </span>

              <div className="h-4 rounded-full overflow-hidden flex bg-gray-100 border border-gray-200">
                {results.salonDeduction > 0 && (
                  <div
                    style={{ width: `${(results.salonDeduction / results.price) * 100}%` }}
                    className="bg-purple-500 h-full"
                    title={`Salão: R$ ${results.salonDeduction.toFixed(2)}`}
                  />
                )}
                {results.chairFixedCost > 0 && (
                  <div
                    style={{ width: `${(results.chairFixedCost / results.price) * 100}%` }}
                    className="bg-indigo-500 h-full"
                    title={`Custo Fixo: R$ ${results.chairFixedCost.toFixed(2)}`}
                  />
                )}
                {results.effectiveMaterialCost > 0 && (
                  <div
                    style={{ width: `${(results.effectiveMaterialCost / results.price) * 100}%` }}
                    className="bg-amber-400 h-full"
                    title={`Materiais: R$ ${results.effectiveMaterialCost.toFixed(2)}`}
                  />
                )}
                {results.cardFee > 0 && (
                  <div
                    style={{ width: `${(results.cardFee / results.price) * 100}%` }}
                    className="bg-rose-400 h-full"
                    title={`Taxa Cartão: R$ ${results.cardFee.toFixed(2)}`}
                  />
                )}
                {results.netProfit > 0 && (
                  <div
                    style={{ width: `${(results.netProfit / results.price) * 100}%` }}
                    className="bg-emerald-500 h-full"
                    title={`Seu Bolso: R$ ${results.netProfit.toFixed(2)}`}
                  />
                )}
              </div>

              {/* Legenda detalhada */}
              <div className="space-y-1.5 text-xs pt-1">
                {results.salonDeduction > 0 && (
                  <div className="flex justify-between items-center text-purple-900">
                    <span className="flex items-center gap-1.5 font-medium">
                      <span className="w-2.5 h-2.5 rounded-full bg-purple-500 inline-block" />
                      Parte do Salão ({commissionPct}%):
                    </span>
                    <strong className="font-mono">- R$ {results.salonDeduction.toFixed(2)}</strong>
                  </div>
                )}

                {results.chairFixedCost > 0 && (
                  <div className="flex justify-between items-center text-indigo-900">
                    <span className="flex items-center gap-1.5 font-medium">
                      <span className="w-2.5 h-2.5 rounded-full bg-indigo-500 inline-block" />
                      Custo Fixo de Estrutura:
                    </span>
                    <strong className="font-mono">- R$ {results.chairFixedCost.toFixed(2)}</strong>
                  </div>
                )}

                <div className="flex justify-between items-center text-amber-900">
                  <span className="flex items-center gap-1.5 font-medium">
                    <span className="w-2.5 h-2.5 rounded-full bg-amber-400 inline-block" />
                    Produtos / Insumos Gastos:
                  </span>
                  <strong className="font-mono">- R$ {results.effectiveMaterialCost.toFixed(2)}</strong>
                </div>

                <div className="flex justify-between items-center text-rose-900">
                  <span className="flex items-center gap-1.5 font-medium">
                    <span className="w-2.5 h-2.5 rounded-full bg-rose-400 inline-block" />
                    Taxa de Maquininha ({cardFeePct}%):
                  </span>
                  <strong className="font-mono">- R$ {results.cardFee.toFixed(2)}</strong>
                </div>

                <div className="flex justify-between items-center pt-2 border-t border-gray-200 text-emerald-900 font-bold">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 inline-block" />
                    Seu Ganho Líquido Limpo:
                  </span>
                  <strong className="font-mono text-sm">+ R$ {results.netProfit.toFixed(2)}</strong>
                </div>
              </div>
            </div>

            {/* ======================================================== */}
            {/* SIMULADOR DE META: QUAL DEVERIA SER O PREÇO IDEAL?       */}
            {/* ======================================================== */}
            <div className="bg-slate-900 text-white rounded-2xl p-4 space-y-3 shadow-md">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
                  💡 Recomendação de Preço
                </span>
                <span className="text-[10px] text-gray-400">Simulador de Meta</span>
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span className="text-gray-300">Quero levar limpo no bolso:</span>
                  <strong className="text-emerald-400 font-mono font-bold">
                    R$ {Number(targetNetProfit).toFixed(2)}
                  </strong>
                </div>
                <input
                  type="range"
                  min="15"
                  max="400"
                  step="5"
                  value={targetNetProfit}
                  onChange={(e) => setTargetNetProfit(Number(e.target.value))}
                  className="w-full accent-emerald-400 cursor-pointer"
                />
              </div>

              <div className="p-3 bg-white/10 rounded-xl text-center">
                <span className="text-[10px] text-gray-300 block">
                  Você precisa cobrar na tabela:
                </span>
                <strong className="text-2xl font-black text-white mt-0.5 block font-mono">
                  R$ {results.suggestedPrice.toFixed(2)}
                </strong>
                {results.suggestedPrice > results.price && (
                  <span className="text-[10px] text-amber-300 font-semibold block mt-1">
                    (Reajuste necessário de + R$ {(results.suggestedPrice - results.price).toFixed(2)})
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
