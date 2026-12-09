"use client";

import React, { useState, useMemo, useRef, useEffect } from "react";
import { ServiceTemplate } from "./types";
import { searchCnaeServices, ServiceCnaeDefinition, COMMON_SERVICE_CNAES } from "@/lib/fiscal/cnaeServiceDatabase";
import {
  correlationFor,
  findNbs,
  findService,
  loadNfseCatalog,
  NationalService,
  NbsEntry,
  NfseCatalog,
  searchNationalServices,
  searchNbs,
  servicesForLc116,
} from "@/lib/fiscal/nfseCatalog";
import CatalogSearchSelect from "./CatalogSearchSelect";
import {
  CompetenceMode,
  DESCRIPTION_VARIABLES,
  defaultCompetenceDate,
  renderServiceDescription,
} from "@/lib/fiscal/descriptionVariables";

interface ManageTemplatesModalProps {
  isOpen: boolean;
  onClose: () => void;
  templates: ServiceTemplate[];
  onSaveTemplate: (template: ServiceTemplate) => void;
  onDeleteTemplate: (id: string) => void;
}

export default function ManageTemplatesModal({
  isOpen,
  onClose,
  templates,
  onSaveTemplate,
  onDeleteTemplate,
}: ManageTemplatesModalProps) {
  const [editingId, setEditingId] = useState<string | null>(null);

  // Form states
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [cnae, setCnae] = useState("7020-4/00");
  const [lc116, setLc116] = useState("17.01");
  const [issRate, setIssRate] = useState(2.0);
  const [issRetainedDefault, setIssRetainedDefault] = useState(false);
  // Códigos do leiaute nacional (opcionais: cTribNac é derivado do item LC 116 quando vazio)
  const [nationalTaxCode, setNationalTaxCode] = useState("");
  const [nbsCode, setNbsCode] = useState("");
  const [municipalCode, setMunicipalCode] = useState("");
  const [ibsOperation, setIbsOperation] = useState("");
  const [ibsClass, setIbsClass] = useState("");
  const [competenceMode, setCompetenceMode] = useState<CompetenceMode>("current");
  const descriptionRef = useRef<HTMLTextAreaElement>(null);

  // Catálogo oficial (lista de serviços nacional + NBS), carregado quando o modal abre
  const [catalog, setCatalog] = useState<NfseCatalog | null>(null);
  useEffect(() => {
    if (isOpen && !catalog) loadNfseCatalog().then(setCatalog).catch(() => setCatalog(null));
  }, [isOpen, catalog]);

  const selectedNational = catalog ? findService(catalog, nationalTaxCode) : undefined;
  const selectedNbs = catalog ? findNbs(catalog, nbsCode) : undefined;
  const lc116Suggestions = useMemo(
    () => (catalog && lc116 ? servicesForLc116(catalog, lc116) : []),
    [catalog, lc116]
  );
  const searchServices = useMemo(
    () => (q: string) => (catalog ? searchNationalServices(catalog, q) : []),
    [catalog]
  );
  const searchNbsCodes = useMemo(() => (q: string) => (catalog ? searchNbs(catalog, q) : []), [catalog]);

  // Sugestões do Anexo VIII (NBS e IBS/CBS) para o item da LC 116 escolhido
  const correlation = useMemo(
    () => (catalog ? correlationFor(catalog, lc116) : { nbs: [], indOp: [], cClassTrib: [] }),
    [catalog, lc116]
  );

  // Preenche sozinho quando há uma única opção, ou usa a primeira sugestão de IBS/CBS
  useEffect(() => {
    if (!editingId) return;
    if (!nbsCode && correlation.nbs.length === 1) setNbsCode(correlation.nbs[0].code);
    if (!ibsOperation && correlation.indOp.length > 0) setIbsOperation(correlation.indOp[0].code);
    if (!ibsClass && correlation.cClassTrib.length > 0) setIbsClass(correlation.cClassTrib[0].code);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingId, correlation]);

  // Item da LC 116 com um único desdobro nacional: seleciona sozinho
  useEffect(() => {
    if (!editingId || nationalTaxCode || lc116Suggestions.length !== 1) return;
    setNationalTaxCode(lc116Suggestions[0].code);
  }, [editingId, nationalTaxCode, lc116Suggestions]);

  // Busca interativa de serviço
  const [searchTerm, setSearchTerm] = useState("");
  const [showSearchDropdown, setShowSearchDropdown] = useState(false);
  const [selectedServiceDef, setSelectedServiceDef] = useState<ServiceCnaeDefinition | null>(COMMON_SERVICE_CNAES[0]);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setShowSearchDropdown(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, []);

  const filteredServices = useMemo(() => {
    return searchCnaeServices(searchTerm);
  }, [searchTerm]);

  const resetForm = () => {
    setEditingId(null);
    setName("");
    setDescription("");
    setCnae("");
    setLc116("");
    setIssRate(2.0);
    setIssRetainedDefault(false);
    setNationalTaxCode("");
    setNbsCode("");
    setMunicipalCode("");
    setIbsOperation("");
    setIbsClass("");
    setCompetenceMode("current");
    setSearchTerm("");
    setShowSearchDropdown(false);
    setSelectedServiceDef(null);
  };

  const handleStartCreate = () => {
    resetForm();
    setEditingId("new");
    setDescription("");
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const handleStartEdit = (tpl: ServiceTemplate) => {
    setEditingId(tpl.id);
    setName(tpl.name);
    setDescription(tpl.description);
    setCnae(tpl.cnae);
    setLc116(tpl.service_code_lc116);
    setIssRate(tpl.default_iss_rate);
    setIssRetainedDefault(tpl.iss_retained_default);
    setNationalTaxCode(tpl.national_tax_code || "");
    setNbsCode(tpl.nbs_code || "");
    setMunicipalCode(tpl.municipal_service_code || "");
    setIbsOperation(tpl.ibscbs_operation_code || "");
    setIbsClass(tpl.ibscbs_class_code || "");
    setCompetenceMode(tpl.competence_mode === "previous" ? "previous" : "current");

    const match = COMMON_SERVICE_CNAES.find((s) => s.cnae === tpl.cnae);
    if (match) setSelectedServiceDef(match);
  };

  const handleSelectService = (def: ServiceCnaeDefinition) => {
    setSelectedServiceDef(def);
    setCnae(def.cnae);
    setLc116(def.lc116); // Mapeado automaticamente nos bastidores sem assustar o usuário!
    if (!nationalTaxCode.startsWith(def.lc116.replace(".", ""))) setNationalTaxCode("");
    setIssRate(def.default_iss);
    setShowSearchDropdown(false);
    setSearchTerm("");
    if (!name.trim()) {
      setName(def.description.split(" ")[0] + " " + (def.description.split(" ")[1] || ""));
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    if (!nationalTaxCode) {
      alert("Selecione o serviço na Lista de Serviços Nacional antes de salvar o modelo.");
      return;
    }
    if (!description.trim()) {
      alert("Preencha o texto padrão da discriminação dos serviços. Ele vai no corpo da nota.");
      return;
    }

    const tpl: ServiceTemplate = {
      id: editingId === "new" ? `tpl-${Date.now()}` : editingId!,
      name: name.trim(),
      description: description.trim(),
      cnae: cnae.trim(),
      service_code_lc116: lc116.trim(),
      default_iss_rate: issRate,
      iss_retained_default: issRetainedDefault,
      national_tax_code: nationalTaxCode || undefined,
      nbs_code: nbsCode || undefined,
      municipal_service_code: municipalCode || undefined,
      ibscbs_operation_code: ibsOperation || undefined,
      ibscbs_class_code: ibsClass || undefined,
      competence_mode: competenceMode,
    };

    onSaveTemplate(tpl);
    resetForm();
  };

  // Insere a variável na posição do cursor do texto padrão
  const insertVariable = (token: string) => {
    const tag = `{${token}}`;
    const el = descriptionRef.current;
    const start = el?.selectionStart ?? description.length;
    const end = el?.selectionEnd ?? description.length;
    const next = description.slice(0, start) + tag + description.slice(end);
    setDescription(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus();
      el.setSelectionRange(start + tag.length, start + tag.length);
    });
  };

  // Prévia com dados de exemplo: emissão hoje, competência conforme o modelo
  const previewText = useMemo(() => {
    if (!description.trim()) return "";
    return renderServiceDescription(description, {
      competenceDate: defaultCompetenceDate(competenceMode),
      customerName: "Cliente Exemplo Ltda",
      amount: 1500,
    });
  }, [description, competenceMode]);

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 overflow-y-auto bg-slate-900/60 backdrop-blur-xs flex items-center justify-center p-4 animate-in fade-in duration-200">
      <div className="w-full max-w-2xl bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col max-h-[90vh]">
        
        {/* TOPO DO MODAL */}
        <div className="p-5 border-b border-slate-100 flex items-center justify-between bg-slate-50/60">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-600 flex items-center justify-center text-xl font-bold border border-amber-100">
              ⚡
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-900">
                Modelos de Serviço (Templates Fiscais)
              </h2>
              <p className="text-xs text-slate-500">
                Templates exclusivos desta empresa para agilizar a emissão de notas
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={handleClose}
            className="w-8 h-8 rounded-lg border border-slate-200 hover:bg-slate-100 text-slate-500 text-xs font-bold transition-all cursor-pointer flex items-center justify-center"
          >
            ✕
          </button>
        </div>

        {/* CORPO DO MODAL */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1">
          {editingId ? (
            /* FORMULÁRIO DE CRIAÇÃO / EDIÇÃO */
            <form onSubmit={handleSave} className="space-y-4 animate-in fade-in duration-150">
              <div className="flex items-center justify-between pb-2 border-b border-slate-100">
                <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                  {editingId === "new" ? "+ Novo Modelo de Serviço" : "Editar Modelo de Serviço"}
                </h3>
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-slate-500 hover:text-slate-800 underline font-medium cursor-pointer"
                >
                  Voltar para lista
                </button>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Nome do Modelo *
                </label>
                <input
                  type="text"
                  required
                  placeholder="Ex: Consultoria Mensal, Medição de Obra, Honorários Contábeis..."
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full text-xs text-slate-900 bg-white border border-slate-200 rounded-xl px-3 py-2.5 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 font-medium"
                />
              </div>

              {/* SELEÇÃO INTELIGENTE DE ATIVIDADE / CNAE (COM MAPEAMENTO FISCAL AUTOMÁTICO) */}
              <div className="space-y-1.5 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                <label className="text-xs font-bold text-slate-800 block">
                  Tipo de Atividade / Serviço *
                </label>
                <span className="text-[11px] text-slate-500 block mb-1">
                  Digite para pesquisar por nome. O sistema vincula o CNAE e o código municipal automaticamente.
                </span>

                <div ref={dropdownRef} className="relative">
                  <input
                    type="text"
                    placeholder="Buscar serviço... Ex: consultoria, obra, pintura, marcenaria, elétrica..."
                    value={searchTerm}
                    onChange={(e) => {
                      setSearchTerm(e.target.value);
                      setShowSearchDropdown(true);
                    }}
                    onFocus={() => setShowSearchDropdown(true)}
                    className="w-full text-xs text-slate-900 bg-white border border-slate-200 rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-amber-500/20"
                  />

                  {showSearchDropdown && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-slate-200 rounded-2xl shadow-xl z-20 max-h-52 overflow-y-auto divide-y divide-slate-100 p-1">
                      {filteredServices.map((def) => (
                        <button
                          key={def.cnae}
                          type="button"
                          onClick={() => handleSelectService(def)}
                          className="w-full text-left p-2 hover:bg-slate-50 rounded-xl transition-all flex flex-col gap-0.5 cursor-pointer"
                        >
                          <span className="text-xs font-bold text-slate-800">{def.description}</span>
                          <span className="text-[10px] text-slate-500 font-mono">
                            CNAE: {def.cnae} • ISS sugerido: {def.default_iss}%
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Tag de Atividade Selecionada ou Alerta se em branco */}
                {selectedServiceDef ? (
                  <div className="flex items-center justify-between bg-white p-2.5 rounded-xl border border-slate-200 text-xs mt-2">
                    <div className="space-y-0.5">
                      <strong className="text-slate-900 text-xs block">
                        {selectedServiceDef.description}
                      </strong>
                      <span className="text-[10px] font-mono text-slate-500">
                        CNAE {cnae} • Regime: Simples Nacional
                      </span>
                    </div>

                    <div className="text-right">
                      <label className="text-[10px] font-bold text-slate-500 block">Alíquota ISS (%)</label>
                      <input
                        type="number"
                        step="0.1"
                        value={issRate}
                        onChange={(e) => setIssRate(parseFloat(e.target.value) || 0)}
                        className="w-16 text-xs text-right font-bold text-slate-900 border border-slate-200 rounded-lg px-2 py-0.5 font-mono"
                      />
                    </div>
                  </div>
                ) : (
                  <div className="p-3 bg-amber-50/70 border border-amber-200/80 rounded-xl text-xs text-amber-800 flex items-center gap-2 mt-2">
                    <span>💡</span>
                    <span>Nenhuma atividade selecionada. Use a busca acima para selecionar a atividade correspondente ao serviço.</span>
                  </div>
                )}
              </div>

              {/* CÓDIGOS DA NFS-e NACIONAL (catálogo oficial do gov.br) */}
              <div className="space-y-3 p-3.5 rounded-2xl border border-slate-200">
                <CatalogSearchSelect<NationalService>
                  label="Serviço na Lista Nacional (código de tributação)"
                  required
                  disabled={!catalog}
                  placeholder={catalog ? "Buscar por nome ou código. Ex: consultoria, manutenção, 17.01" : "Carregando lista oficial..."}
                  selected={selectedNational}
                  suggestions={lc116Suggestions}
                  suggestionsTitle={`Opções do item ${lc116} da LC 116`}
                  search={searchServices}
                  getKey={(s) => s.code}
                  getCode={(s) => `${s.code} • item ${s.lc116}`}
                  getTitle={(s) => s.description}
                  getSubtitle={(s) => s.group}
                  onSelect={(s) => {
                    setNationalTaxCode(s?.code || "");
                    if (s && s.lc116 !== lc116) {
                      setLc116(s.lc116);
                      setNbsCode("");
                      setIbsOperation("");
                      setIbsClass("");
                    }
                  }}
                  hint={
                    lc116Suggestions.length > 1 && !nationalTaxCode
                      ? "Este item tem mais de uma opção na lista nacional: escolha a que descreve o serviço."
                      : undefined
                  }
                />

                <CatalogSearchSelect<NbsEntry>
                  label="Código NBS"
                  disabled={!catalog}
                  placeholder="Buscar NBS por palavra. Ex: beleza, consultoria, software"
                  selected={selectedNbs}
                  suggestions={correlation.nbs}
                  suggestionsTitle={`NBS indicados para o item ${lc116} (Anexo VIII)`}
                  search={searchNbsCodes}
                  getKey={(n) => n.code}
                  getCode={(n) => n.formatted}
                  getTitle={(n) => n.description}
                  getSubtitle={(n) => n.group}
                  onSelect={(n) => setNbsCode(n?.code || "")}
                  hint={
                    correlation.nbs.length > 1 && !nbsCode
                      ? `Há ${correlation.nbs.length} NBS indicados para este serviço: clique no campo para ver as opções.`
                      : "Opcional por enquanto para Simples/MEI; passa a ser exigido com o IBS/CBS."
                  }
                />

                {(correlation.indOp.length > 0 || correlation.cClassTrib.length > 0) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">IBS/CBS: indicador da operação</label>
                      <select
                        value={ibsOperation}
                        onChange={(e) => setIbsOperation(e.target.value)}
                        className="w-full text-xs text-slate-800 bg-white border border-slate-200 rounded-lg px-2 py-1.5"
                      >
                        {correlation.indOp.map((o) => (
                          <option key={o.code} value={o.code}>
                            {o.code} — {o.local || "sem descrição"}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-700 block mb-1">IBS/CBS: classificação tributária</label>
                      <select
                        value={ibsClass}
                        onChange={(e) => setIbsClass(e.target.value)}
                        className="w-full text-xs text-slate-800 bg-white border border-slate-200 rounded-lg px-2 py-1.5"
                      >
                        {correlation.cClassTrib.map((c) => (
                          <option key={c.code} value={c.code}>
                            {c.code} — {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <p className="sm:col-span-2 text-[10px] text-slate-400">
                      Sugeridos pelo Anexo VIII. Para Simples/MEI só serão enviados na nota a partir de 2027.
                    </p>
                  </div>
                )}

                <div className="max-w-[180px]">
                  <label className="text-[11px] font-bold text-slate-700 block mb-1">Cód. municipal (se exigido)</label>
                  <input
                    type="text"
                    inputMode="numeric"
                    maxLength={3}
                    value={municipalCode}
                    onChange={(e) => setMunicipalCode(e.target.value.replace(/\D/g, ""))}
                    placeholder="3 dígitos"
                    className="w-full text-xs font-mono text-slate-900 border border-slate-200 rounded-lg px-2 py-1.5"
                  />
                </div>
                {catalog && (
                  <p className="text-[10px] text-slate-400">
                    Fontes oficiais do SN NFS-e: Lista de Serviços Nacional e NBS ({catalog.version}); correlação Anexo VIII (
                    {catalog.correlationVersion}).
                  </p>
                )}
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">Competência padrão da nota</label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {(
                    [
                      { value: "current", title: "Mês da emissão", hint: "Serviço prestado no mesmo mês em que a nota é emitida" },
                      { value: "previous", title: "Mês anterior", hint: "Serviço recorrente faturado no mês seguinte (competência = último dia do mês anterior)" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setCompetenceMode(opt.value)}
                      className={`text-left rounded-xl border px-3 py-2 cursor-pointer ${
                        competenceMode === opt.value
                          ? "border-amber-500 bg-amber-50 ring-2 ring-amber-500/20"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <span className="text-xs font-bold text-slate-800 block">{opt.title}</span>
                      <span className="text-[10px] text-slate-500 leading-snug block">{opt.hint}</span>
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-slate-400 mt-1">
                  Pode ser alterada na hora de emitir. As variáveis de competência seguem essa data.
                </p>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Texto Padrão da Discriminação dos Serviços
                </label>
                <textarea
                  ref={descriptionRef}
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Ex: Serviços de assessoria contábil referentes a {MES_REFERENCIA} (período de {PERIODO})."
                  className="w-full text-xs text-slate-800 bg-white border border-slate-200 rounded-xl p-3 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500 leading-relaxed"
                />
                <div className="mt-1 space-y-1.5">
                  <p className="text-[10px] text-slate-500">Clique para inserir uma variável no texto:</p>
                  {(["Competência", "Emissão", "Nota"] as const).map((group) => (
                    <div key={group} className="flex flex-wrap items-center gap-1">
                      <span className="text-[10px] font-bold text-slate-500 w-[78px] shrink-0">{group}</span>
                      {DESCRIPTION_VARIABLES.filter((v) => v.group === group).map((v) => (
                        <button
                          key={v.token}
                          type="button"
                          title={v.label}
                          onClick={() => insertVariable(v.token)}
                          className="text-[10px] font-mono text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-1.5 py-0.5 hover:bg-amber-100 cursor-pointer"
                        >
                          {`{${v.token}}`}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
                {previewText && (
                  <div className="mt-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-2.5">
                    <span className="text-[10px] font-bold text-slate-500 block mb-0.5">
                      Prévia (emissão hoje, cliente e valor de exemplo)
                    </span>
                    <p className="text-xs text-slate-700 whitespace-pre-wrap">{previewText}</p>
                  </div>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={resetForm}
                  className="px-4 py-2 border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-50"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                >
                  Salvar Modelo
                </button>
              </div>
            </form>
          ) : (
            /* LISTAGEM DOS TEMPLATES ATUAIS */
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-500 uppercase tracking-wider">
                  Modelos desta Empresa ({templates.length})
                </span>

                <button
                  type="button"
                  onClick={handleStartCreate}
                  className="px-3.5 py-1.5 bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 shadow-2xs cursor-pointer"
                >
                  <span>+</span> Novo Modelo
                </button>
              </div>

              {templates.length === 0 ? (
                <div className="text-center py-10 bg-slate-50 rounded-2xl border border-slate-200/80 p-6 space-y-2">
                  <div className="text-2xl">⚡</div>
                  <h4 className="text-xs font-bold text-slate-700">Nenhum modelo cadastrado para esta empresa</h4>
                  <p className="text-xs text-slate-500 max-w-sm mx-auto">
                    Crie modelos para os serviços que a empresa emite com frequência, ou emita direto de forma avulsa.
                  </p>
                  <button
                    type="button"
                    onClick={handleStartCreate}
                    className="mt-2 px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-xl shadow-xs"
                  >
                    + Criar Primeiro Modelo
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {templates.map((tpl) => (
                    <div
                      key={tpl.id}
                      className="p-4 rounded-2xl bg-slate-50/70 border border-slate-200/80 hover:border-slate-300 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <strong className="text-xs font-bold text-slate-900">{tpl.name}</strong>
                          <span className="text-[10px] font-mono font-bold bg-white px-2 py-0.5 rounded border border-slate-200 text-slate-600">
                            CNAE {tpl.cnae}
                          </span>
                          <span className="text-[10px] font-mono font-bold bg-emerald-50 text-emerald-800 px-2 py-0.5 rounded border border-emerald-200">
                            ISS: {tpl.default_iss_rate}%
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 line-clamp-1 italic">
                          "{tpl.description}"
                        </p>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleStartEdit(tpl)}
                          className="px-2.5 py-1 text-xs font-bold rounded-lg border border-slate-200 hover:bg-white text-slate-700 transition-all cursor-pointer"
                        >
                          Editar
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            if (confirm(`Deseja excluir o modelo "${tpl.name}"?`)) {
                              onDeleteTemplate(tpl.id);
                            }
                          }}
                          className="px-2.5 py-1 text-xs font-bold rounded-lg border border-slate-200 hover:bg-rose-50 text-rose-600 transition-all cursor-pointer"
                        >
                          Excluir
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* RODAPÉ DO MODAL */}
        <div className="p-4 border-t border-slate-100 bg-slate-50/50 flex justify-end">
          <button
            type="button"
            onClick={handleClose}
            className="px-4 py-2 bg-slate-200 hover:bg-slate-300 text-slate-700 text-xs font-bold rounded-xl transition-all cursor-pointer"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
}
