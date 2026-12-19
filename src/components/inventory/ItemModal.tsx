"use client";

import React, { useState, useEffect } from "react";
import { InventoryCategory, InventoryItem, InventoryPurpose, InventoryUnit } from "@/types/inventory";
import { useCompany } from "@/contexts/CompanyContext";

interface ItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSave: (
    itemData: Partial<InventoryItem>,
    opts?: { enableLots?: { lotNumber: string | null; expirationDate: string | null } }
  ) => Promise<void>;
  itemToEdit?: InventoryItem | null;
  categories: InventoryCategory[];
  companyId: string;
  onOpenCategoryManager?: () => void;
}

const UNIT_OPTIONS: { value: InventoryUnit; label: string }[] = [
  { value: "un", label: "Unidade (un)" },
  { value: "cx", label: "Caixa (cx)" },
  { value: "pct", label: "Pacote (pct)" },
  { value: "kg", label: "Quilograma (kg)" },
  { value: "g", label: "Grama (g)" },
  { value: "l", label: "Litro (l)" },
  { value: "ml", label: "Mililitro (ml)" },
  { value: "m", label: "Metro (m)" },
  { value: "cm", label: "Centímetro (cm)" },
];

export default function ItemModal({
  isOpen,
  onClose,
  onSave,
  itemToEdit,
  categories,
  companyId,
  onOpenCategoryManager,
}: ItemModalProps) {
  const [name, setName] = useState("");
  const [brand, setBrand] = useState("");
  const [categoryId, setCategoryId] = useState<string>("");
  const [sku, setSku] = useState("");
  const [barcode, setBarcode] = useState("");
  const [purpose, setPurpose] = useState<InventoryPurpose>("internal_consumption");
  const [unit, setUnit] = useState<InventoryUnit>("un");

  // Granularidade e Conteúdo Líquido
  const [netContent, setNetContent] = useState("");
  const [netUnit, setNetUnit] = useState("ml");
  const [conversionFactor, setConversionFactor] = useState("1.00");

  // Lote e Validade
  const [batchNumber, setBatchNumber] = useState("");
  const [expirationDate, setExpirationDate] = useState("");
  const [ncm, setNcm] = useState("");
  const [trackLots, setTrackLots] = useState(false);
  const { isModuleAccessible } = useCompany();
  const hasBeauty = isModuleAccessible("beauty");

  // Saldos e Ponto de Pedido
  const [minStock, setMinStock] = useState("0");
  const [maxStock, setMaxStock] = useState("");
  const [initialStock, setInitialStock] = useState("0");

  // Custos e Preço
  const [purchaseCost, setPurchaseCost] = useState("0.00");
  const [salePrice, setSalePrice] = useState("0.00");
  const [markupPct, setMarkupPct] = useState("0.00");

  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (itemToEdit) {
      setName(itemToEdit.name || "");
      setBrand(itemToEdit.brand || "");
      setCategoryId(itemToEdit.category_id || "");
      setSku(itemToEdit.sku || "");
      setBarcode(itemToEdit.barcode || "");
      setPurpose(itemToEdit.purpose || "internal_consumption");
      setUnit(itemToEdit.unit || "un");
      setNetContent(itemToEdit.net_content ? String(itemToEdit.net_content) : "");
      setNetUnit(itemToEdit.net_unit || "ml");
      setConversionFactor(itemToEdit.conversion_factor ? String(itemToEdit.conversion_factor) : "1.00");
      setBatchNumber(itemToEdit.batch_number || "");
      setExpirationDate(itemToEdit.expiration_date || "");
      setNcm(itemToEdit.ncm || "");
      setTrackLots(!!itemToEdit.track_lots);
      setMinStock(String(itemToEdit.min_stock || 0));
      setMaxStock(itemToEdit.max_stock ? String(itemToEdit.max_stock) : "");
      setInitialStock(String(itemToEdit.current_stock || 0));
      setPurchaseCost(String(itemToEdit.last_purchase_cost || 0));
      setSalePrice(String(itemToEdit.sale_price || 0));
      setMarkupPct(String(itemToEdit.markup_pct || 0));
      setLocation(itemToEdit.location || "");
      setDescription(itemToEdit.description || "");
    } else {
      setName("");
      setBrand("");
      setCategoryId("");
      setSku("");
      setBarcode("");
      setPurpose("internal_consumption");
      setUnit("un");
      setNetContent("");
      setNetUnit("ml");
      setConversionFactor("1.00");
      setBatchNumber("");
      setExpirationDate("");
      setNcm("");
      setTrackLots(false);
      setMinStock("0");
      setMaxStock("");
      setInitialStock("0");
      setPurchaseCost("0.00");
      setSalePrice("0.00");
      setMarkupPct("0.00");
      setLocation("");
      setDescription("");
    }
    setError(null);
  }, [itemToEdit, isOpen]);

  // Recalcula o Preço de Venda com base no Custo de Compra e Markup
  function handleMarkupChange(newMarkup: string) {
    setMarkupPct(newMarkup);
    const m = parseFloat(newMarkup) || 0;
    const c = parseFloat(purchaseCost) || 0;
    if (c > 0) {
      const calculated = c * (1 + m / 100);
      setSalePrice(calculated.toFixed(2));
    }
  }

  // Recalcula o Markup com base no Preço de Venda digitado
  function handleSalePriceChange(newPrice: string) {
    setSalePrice(newPrice);
    const p = parseFloat(newPrice) || 0;
    const c = parseFloat(purchaseCost) || 0;
    if (c > 0 && p >= c) {
      const calculatedMarkup = ((p - c) / c) * 100;
      setMarkupPct(calculatedMarkup.toFixed(2));
    }
  }

  const alreadyTracksLots = !!itemToEdit?.track_lots;
  const stockForLots = itemToEdit
    ? Number(itemToEdit.current_stock) || 0
    : parseFloat(initialStock) || 0;
  const needsLotInfo = trackLots && !alreadyTracksLots && stockForLots > 0;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("O nome do item é obrigatório.");
      return;
    }
    if (needsLotInfo && (!batchNumber.trim() || !expirationDate)) {
      setError("Informe lote e validade do saldo atual.");
      return;
    }

    setSaving(true);
    setError(null);

    try {
      const payload: Partial<InventoryItem> = {
        company_id: companyId,
        name: name.trim(),
        brand: brand.trim() || null,
        category_id: categoryId || null,
        sku: sku.trim() || null,
        barcode: barcode.trim() || null,
        purpose,
        unit,
        net_content: netContent ? parseFloat(netContent) : null,
        net_unit: netContent ? netUnit : null,
        conversion_factor: conversionFactor ? parseFloat(conversionFactor) : 1.0,
        ...(trackLots
          ? {}
          : {
              batch_number: batchNumber.trim() || null,
              expiration_date: expirationDate || null,
            }),
        ncm: ncm.trim() || null,
        min_stock: parseFloat(minStock) || 0,
        max_stock: maxStock ? parseFloat(maxStock) : null,
        last_purchase_cost: parseFloat(purchaseCost) || 0,
        average_cost: itemToEdit
          ? itemToEdit.average_cost
          : parseFloat(purchaseCost) || 0, // Se novo item, CMP inicial = custo de compra
        sale_price: parseFloat(salePrice) || 0,
        markup_pct: parseFloat(markupPct) || 0,
        location: location.trim() || null,
        description: description.trim() || null,
      };

      if (!itemToEdit) {
        payload.current_stock = parseFloat(initialStock) || 0;
      }

      const enableLots =
        trackLots && !alreadyTracksLots
          ? needsLotInfo
            ? { lotNumber: batchNumber.trim(), expirationDate }
            : { lotNumber: null, expirationDate: null }
          : undefined;

      await onSave(payload, enableLots ? { enableLots } : undefined);
      onClose();
    } catch (err: any) {
      setError(err?.message || "Erro ao salvar o item de estoque.");
    } finally {
      setSaving(false);
    }
  }

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-2xl w-full shadow-2xl border border-gray-100 flex flex-col my-auto max-h-[92vh] animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="flex items-center justify-between p-4 sm:p-5 border-b border-gray-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center text-xl">
              📦
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                {itemToEdit ? "Editar Item do Estoque" : "Novo Item no Catálogo"}
              </h2>
              <p className="text-xs text-gray-500">
                {itemToEdit
                  ? "Atualize os parâmetros cadastrais e custos deste produto"
                  : "Cadastre insumos internos ou mercadorias para revenda"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-lg font-bold p-1 rounded-lg"
          >
            ✕
          </button>
        </div>

        {error && (
          <div className="mx-5 mt-4 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700 flex items-center gap-2">
            <span>⚠️</span>
            <span>{error}</span>
          </div>
        )}

        {/* Form Body */}
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 overflow-hidden">
          <div className="p-4 sm:p-5 space-y-5 overflow-y-auto overscroll-contain flex-1">
            {/* Seção 1: Dados Básicos */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-3 flex items-center gap-2">
                <span>1. Identificação Geral</span>
                <span className="h-px bg-gray-200 flex-1" />
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Nome do Item / Produto *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Ex: Shampoo Nutritivo 500ml ou Pomada Modeladora Matte"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Marca / Fabricante
                  </label>
                  <input
                    type="text"
                    value={brand}
                    onChange={(e) => setBrand(e.target.value)}
                    placeholder="Ex: Wella, Truss, L'Oréal, 3M"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-semibold text-gray-700">
                      Categoria
                    </label>
                    {onOpenCategoryManager && (
                      <button
                        type="button"
                        onClick={onOpenCategoryManager}
                        className="text-[11px] font-bold text-primary hover:underline flex items-center gap-0.5 cursor-pointer"
                      >
                        <span>➕</span>
                        <span>Gerenciar</span>
                      </button>
                    )}
                  </div>
                  <select
                    value={categoryId}
                    onChange={(e) => setCategoryId(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
                  >
                    <option value="">Selecione uma categoria...</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Código Interno (SKU)
                  </label>
                  <input
                    type="text"
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="Ex: MAT-0012"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-mono"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Código de Barras (EAN-13)
                  </label>
                  <input
                    type="text"
                    value={barcode}
                    onChange={(e) => setBarcode(e.target.value)}
                    placeholder="Ex: 7891234567890"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-mono"
                  />
                </div>
              </div>
            </div>

            {/* Seção 2: Finalidade e Unidade de Medida */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-3 flex items-center gap-2">
                <span>2. Finalidade & Unidade Métrica</span>
                <span className="h-px bg-gray-200 flex-1" />
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                <label
                  className={`flex flex-col p-3 rounded-xl border cursor-pointer transition-all ${
                    purpose === "internal_consumption"
                      ? "border-blue-500 bg-blue-50/50 shadow-2xs"
                      : "border-gray-200 hover:bg-gray-50"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="purpose"
                      value="internal_consumption"
                      checked={purpose === "internal_consumption"}
                      onChange={() => setPurpose("internal_consumption")}
                      className="text-primary focus:ring-primary"
                    />
                    <span className="text-xs font-bold text-gray-900">Consumo Interno</span>
                  </div>
                  <span className="text-[11px] text-gray-500 mt-1 leading-tight">
                    Insumo para procedimentos, obra ou uso diário da empresa.
                  </span>
                </label>

                <label
                  className={`flex flex-col p-3 rounded-xl border cursor-pointer transition-all ${
                    purpose === "resale"
                      ? "border-purple-500 bg-purple-50/50 shadow-2xs"
                      : "border-gray-200 hover:bg-gray-50"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="purpose"
                      value="resale"
                      checked={purpose === "resale"}
                      onChange={() => setPurpose("resale")}
                      className="text-primary focus:ring-primary"
                    />
                    <span className="text-xs font-bold text-gray-900">Revenda Balcão</span>
                  </div>
                  <span className="text-[11px] text-gray-500 mt-1 leading-tight">
                    Produto final comercializado diretamente para clientes.
                  </span>
                </label>

                <label
                  className={`flex flex-col p-3 rounded-xl border cursor-pointer transition-all ${
                    purpose === "hybrid"
                      ? "border-amber-500 bg-amber-50/50 shadow-2xs"
                      : "border-gray-200 hover:bg-gray-50"
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="radio"
                      name="purpose"
                      value="hybrid"
                      checked={purpose === "hybrid"}
                      onChange={() => setPurpose("hybrid")}
                      className="text-primary focus:ring-primary"
                    />
                    <span className="text-xs font-bold text-gray-900">Híbrido (Misto)</span>
                  </div>
                  <span className="text-[11px] text-gray-500 mt-1 leading-tight">
                    Pode ser usado internamente ou vendido ao cliente.
                  </span>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Unidade Principal *
                  </label>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value as InventoryUnit)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
                  >
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u.value} value={u.value}>
                        {u.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Conteúdo Líquido (opcional)
                  </label>
                  <div className="flex">
                    <input
                      type="number"
                      step="0.01"
                      value={netContent}
                      onChange={(e) => setNetContent(e.target.value)}
                      placeholder="Ex: 500"
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-l-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
                    />
                    <select
                      value={netUnit}
                      onChange={(e) => setNetUnit(e.target.value)}
                      className="px-2.5 py-2 text-xs border border-l-0 border-gray-300 rounded-r-xl bg-gray-50 text-gray-700 font-semibold"
                    >
                      <option value="ml">ml</option>
                      <option value="l">l</option>
                      <option value="g">g</option>
                      <option value="kg">kg</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Fator Conversão (Compra)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={conversionFactor}
                    onChange={(e) => setConversionFactor(e.target.value)}
                    placeholder="Ex: 12 para caixa c/ 12"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
                  />
                </div>
              </div>
            </div>

            {/* Seção 3: Controle de Lotes, Validade e Localização */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-3 flex items-center gap-2">
                <span>3. Rastreabilidade & Validade</span>
                <span className="h-px bg-gray-200 flex-1" />
              </h3>

              <label className="flex items-start gap-3 mb-3 min-h-[44px] cursor-pointer">
                <input
                  type="checkbox"
                  checked={trackLots}
                  disabled={alreadyTracksLots}
                  onChange={(e) => setTrackLots(e.target.checked)}
                  className="mt-0.5 w-5 h-5 text-primary focus:ring-primary"
                />
                <span>
                  <span className="block text-xs font-bold text-gray-900">
                    Controlar lote e validade
                  </span>
                  <span className="block text-[11px] text-gray-500 leading-tight">
                    Cada entrada pede lote e validade; as saídas escolhem o lote. Não dá para desligar depois.
                  </span>
                </span>
              </label>

              {hasBeauty && (
                <p className="mb-3 text-[11px] leading-tight text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                  Atenção: itens com lote não podem ser vendidos nem usados como insumo pela comanda do Salão.
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {!alreadyTracksLots && (
                  <>
                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">
                        {trackLots ? "Lote do saldo atual" : "Número do Lote"}
                        {needsLotInfo && " *"}
                      </label>
                      <input
                        type="text"
                        value={batchNumber}
                        onChange={(e) => setBatchNumber(e.target.value)}
                        placeholder="Ex: LOTE-2026-X"
                        className="w-full px-3 py-2.5 sm:py-2 text-base sm:text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-mono"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-gray-700 mb-1">
                        {trackLots ? "Validade do saldo atual" : "Data de Validade"}
                        {needsLotInfo && " *"}
                      </label>
                      <input
                        type="date"
                        value={expirationDate}
                        onChange={(e) => setExpirationDate(e.target.value)}
                        className="w-full px-3 py-2.5 sm:py-2 text-base sm:text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
                      />
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Localização no Estoque
                  </label>
                  <input
                    type="text"
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Ex: Prateleira B3, Lavatório"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
                  />
                </div>
              </div>
            </div>

            {/* Seção 4: Ponto de Pedido e Custos */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-gray-700 mb-3 flex items-center gap-2">
                <span>4. Ponto de Pedido & Precificação</span>
                <span className="h-px bg-gray-200 flex-1" />
              </h3>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Estoque Mínimo (Alerta) *
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    required
                    value={minStock}
                    onChange={(e) => setMinStock(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Estoque Máximo Recomendado
                  </label>
                  <input
                    type="number"
                    step="0.001"
                    value={maxStock}
                    onChange={(e) => setMaxStock(e.target.value)}
                    placeholder="Ex: 50"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
                  />
                </div>

                {!itemToEdit && (
                  <div>
                    <label className="block text-xs font-semibold text-gray-700 mb-1">
                      Saldo Inicial Físico
                    </label>
                    <input
                      type="number"
                      step="0.001"
                      value={initialStock}
                      onChange={(e) => setInitialStock(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs font-bold text-gray-800"
                    />
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 bg-slate-50 p-3.5 rounded-xl border border-gray-200/80">
                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Custo de Compra (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={purchaseCost}
                    onChange={(e) => {
                      setPurchaseCost(e.target.value);
                      const c = parseFloat(e.target.value) || 0;
                      const m = parseFloat(markupPct) || 0;
                      if (c > 0 && m > 0) {
                        setSalePrice((c * (1 + m / 100)).toFixed(2));
                      }
                    }}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Markup Desejado (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    value={markupPct}
                    onChange={(e) => handleMarkupChange(e.target.value)}
                    placeholder="Ex: 50"
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-semibold text-gray-700 mb-1">
                    Preço de Venda Balcão (R$)
                  </label>
                  <input
                    type="number"
                    step="0.01"
                    value={salePrice}
                    onChange={(e) => handleSalePriceChange(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs bg-white font-bold text-primary"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Footer Buttons */}
          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2 p-4 border-t border-gray-100 bg-gray-50/90 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="w-full sm:w-auto px-4 py-2 text-xs font-semibold text-gray-600 hover:text-gray-900 border border-gray-200 sm:border-transparent rounded-xl"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto px-5 py-2 bg-primary hover:bg-primary-dark text-white text-xs font-bold rounded-xl shadow-xs transition-all disabled:opacity-50"
            >
              {saving ? "Salvando..." : itemToEdit ? "Salvar Alterações" : "Cadastrar Item"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

