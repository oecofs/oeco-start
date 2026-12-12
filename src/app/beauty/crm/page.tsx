"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useCompany } from "@/contexts/CompanyContext";
import { createClient } from "@/lib/supabase/client";
import { BeautyProfessional } from "@/types/beauty";
import {
  AtRiskSort,
  CrmAppointmentRow,
  CrmClient,
  CrmContactRow,
  CrmCustomerRow,
  CrmNoteRow,
  CrmOrderRow,
  CrmOutcome,
  CrmOutcomeRow,
  CrmServiceRow,
  CrmTemplates,
  DAY_MS,
  DEFAULT_TEMPLATES,
  OUTCOME_LABELS,
  assistedBookingUrl,
  buildCrmClients,
  buildKeyResolver,
  computeCrmKpis,
  computeReturnForecasts,
  firstName,
  formatPhoneBR,
  joinServiceNames,
  listAtRisk,
  listReturns,
  listVips,
  overdueRatio,
  renderTemplate,
  returnedAfter,
  ReturnForecast,
  whatsappUrl,
} from "@/lib/beauty/crm";
import { formatBRL } from "@/lib/beauty/commission";
import CrmTemplatesModal from "@/components/beauty/CrmTemplatesModal";
import CrmClientDrawer from "@/components/beauty/CrmClientDrawer";
import CrmOutcomeButtons, { OutcomeBadge } from "@/components/beauty/CrmOutcomeButtons";

type Tab = "risk" | "return" | "vip" | "contacts";
type ContactReason = "at_risk" | "vip" | "return";

const HISTORY_DAYS = 730; // considera comandas dos últimos 2 anos
const PAGE_SIZE = 1000;   // limite de linhas por consulta do Supabase

const REASON_LABELS: Record<CrmContactRow["reason"], string> = {
  at_risk: "Em risco",
  vip: "VIP",
  return: "Retorno",
  other: "Outro",
};

const CHANNEL_LABELS: Record<CrmContactRow["channel"], string> = {
  whatsapp: "WhatsApp",
  phone: "Telefone",
  other: "Outro",
};

/** Busca todas as linhas em lotes de 1.000 (limite do Supabase por consulta). */
async function fetchAll<T>(
  build: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE_SIZE) {
    const { data, error } = await build(from, from + PAGE_SIZE - 1);
    if (error) throw new Error(error.message);
    const rows = (data as T[]) || [];
    out.push(...rows);
    if (rows.length < PAGE_SIZE) break;
  }
  return out;
}

function fmtDate(ms: number) {
  return new Date(ms).toLocaleDateString("pt-BR");
}

interface CrmSettingsRow {
  template_at_risk: string;
  template_vip: string;
  template_return?: string | null;
  updated_by_label: string | null;
  updated_at: string;
}

function templatesKey(companyId: string) {
  return `oeco.crm.templates.${companyId}`;
}

export default function CrmPage() {
  const { selectedCompany, isModuleAccessible, isMaster, userRole } = useCompany();
  const supabase = useMemo(() => createClient(), []);
  const companyId = selectedCompany?.id;

  const [tab, setTab] = useState<Tab>("risk");
  const [profFilter, setProfFilter] = useState("");
  const [riskDays, setRiskDays] = useState(60);
  const [riskSort, setRiskSort] = useState<AtRiskSort>("value");
  const [hideRecentContacts, setHideRecentContacts] = useState(false);
  const [vipWindow, setVipWindow] = useState(90);
  const [returnWindow, setReturnWindow] = useState(7); // 0 = só vencidos

  const [orders, setOrders] = useState<CrmOrderRow[]>([]);
  const [appointments, setAppointments] = useState<CrmAppointmentRow[]>([]);
  const [customers, setCustomers] = useState<CrmCustomerRow[]>([]);
  const [contacts, setContacts] = useState<CrmContactRow[]>([]);
  const [outcomes, setOutcomes] = useState<CrmOutcomeRow[]>([]);
  const [notes, setNotes] = useState<CrmNoteRow[]>([]);
  const [professionals, setProfessionals] = useState<BeautyProfessional[]>([]);
  const [services, setServices] = useState<CrmServiceRow[]>([]);
  const [returnAvailable, setReturnAvailable] = useState(true); // migration 049
  const [now, setNow] = useState(() => Date.now());

  const [loading, setLoading] = useState(true);
  const [contactsAvailable, setContactsAvailable] = useState(true);
  const [followupAvailable, setFollowupAvailable] = useState(true); // migration 046
  const [settingsRow, setSettingsRow] = useState<CrmSettingsRow | null>(null);
  const [localTemplates, setLocalTemplates] = useState<CrmTemplates | null>(null);
  const [drawerKey, setDrawerKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: "success" | "error"; message: string } | null>(null);

  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [sendingKey, setSendingKey] = useState<string | null>(null);

  // ---------------------------------------------------------------
  // Carregamento
  // ---------------------------------------------------------------

  const load = useCallback(async () => {
    if (!companyId) return;
    setLoading(true);
    setFeedback(null);
    const loadNow = Date.now();
    setNow(loadNow);
    const sinceIso = new Date(loadNow - HISTORY_DAYS * DAY_MS).toISOString();
    const nowIso = new Date(loadNow).toISOString();

    try {
      const [ordersData, apptsData, customersData, profsRes] = await Promise.all([
        fetchAll<CrmOrderRow>((from, to) =>
          supabase
            .from("beauty_orders")
            .select(
              "id, customer_id, customer_name, customer_phone, total_amount, closed_at, items:beauty_order_items(professional_id, item_type, item_name, service_id)"
            )
            .eq("company_id", companyId)
            .eq("status", "closed")
            .gte("closed_at", sinceIso)
            .order("id")
            .range(from, to)
        ),
        fetchAll<CrmAppointmentRow>((from, to) =>
          supabase
            .from("beauty_appointments")
            .select("customer_id, customer_name, customer_phone, start_time, status")
            .eq("company_id", companyId)
            .gte("start_time", nowIso)
            .in("status", ["confirmed", "in_progress"])
            .order("id")
            .range(from, to)
        ),
        fetchAll<CrmCustomerRow>((from, to) =>
          supabase
            .from("customers")
            .select("id, name, phone, notes")
            .eq("company_id", companyId)
            .order("id")
            .range(from, to)
        ),
        supabase.from("beauty_professionals").select("*").eq("company_id", companyId).order("name"),
      ]);

      setOrders(ordersData);
      setAppointments(apptsData);
      setCustomers(customersData);
      setProfessionals((profsRes.data as BeautyProfessional[]) || []);

      // Serviços com o ciclo de retorno (migration 049). Sem a 049, carrega sem o ciclo.
      let hasReturn = true;
      const svcRes = await supabase
        .from("beauty_services")
        .select("id, name, category, return_mode, return_cycle_days")
        .eq("company_id", companyId);
      if (svcRes.error) {
        hasReturn = false;
        const fallback = await supabase.from("beauty_services").select("id, name, category").eq("company_id", companyId);
        setServices((fallback.data as CrmServiceRow[]) || []);
      } else {
        setServices((svcRes.data as CrmServiceRow[]) || []);
      }
      setReturnAvailable(hasReturn);

      // Contatos (migration 045) — se a tabela não existir, o CRM funciona sem o registro
      try {
        const contactsData = await fetchAll<CrmContactRow>((from, to) =>
          supabase
            .from("beauty_crm_contacts")
            .select("*")
            .eq("company_id", companyId)
            .gte("created_at", new Date(loadNow - 365 * DAY_MS).toISOString())
            .order("created_at", { ascending: false })
            .order("id")
            .range(from, to)
        );
        setContacts(contactsData);
        setContactsAvailable(true);
      } catch (err) {
        console.error("Registro de contatos indisponível:", err);
        setContacts([]);
        setContactsAvailable(false);
      }

      // Resultados, observações e mensagens da empresa (migration 046)
      try {
        const [outcomesData, notesData, settingsRes] = await Promise.all([
          fetchAll<CrmOutcomeRow>((from, to) =>
            supabase
              .from("beauty_crm_outcomes")
              .select("*")
              .eq("company_id", companyId)
              .order("created_at", { ascending: false })
              .order("id")
              .range(from, to)
          ),
          fetchAll<CrmNoteRow>((from, to) =>
            supabase
              .from("beauty_crm_notes")
              .select("*")
              .eq("company_id", companyId)
              .order("created_at", { ascending: false })
              .order("id")
              .range(from, to)
          ),
          supabase
            .from("beauty_crm_settings")
            .select(
              hasReturn
                ? "template_at_risk, template_vip, template_return, updated_by_label, updated_at"
                : "template_at_risk, template_vip, updated_by_label, updated_at"
            )
            .eq("company_id", companyId)
            .maybeSingle(),
        ]);
        if (settingsRes.error) throw new Error(settingsRes.error.message);
        setOutcomes(outcomesData);
        setNotes(notesData);
        setSettingsRow((settingsRes.data as unknown as CrmSettingsRow) || null);
        setFollowupAvailable(true);
      } catch (err) {
        console.error("Resultados/observações indisponíveis:", err);
        setOutcomes([]);
        setNotes([]);
        setSettingsRow(null);
        setFollowupAvailable(false);
      }
    } catch (err: any) {
      console.error("Erro ao carregar CRM:", err);
      setFeedback({ type: "error", message: "Erro ao carregar dados do CRM: " + (err?.message || err) });
    } finally {
      setLoading(false);
    }
  }, [companyId, supabase]);

  useEffect(() => {
    load();
  }, [load]);

  // Mensagens antigas salvas neste navegador (antes da migration 046) — usadas só como ponto de partida
  useEffect(() => {
    if (!companyId) return;
    try {
      const raw = window.localStorage.getItem(templatesKey(companyId));
      setLocalTemplates(raw ? { ...DEFAULT_TEMPLATES, ...JSON.parse(raw) } : null);
    } catch {
      setLocalTemplates(null);
    }
  }, [companyId]);

  const templates: CrmTemplates = settingsRow
    ? {
        at_risk: settingsRow.template_at_risk,
        vip: settingsRow.template_vip,
        return: settingsRow.template_return || localTemplates?.return || DEFAULT_TEMPLATES.return,
      }
    : localTemplates || DEFAULT_TEMPLATES;

  // ---------------------------------------------------------------
  // Cálculos — ANTES dos returns condicionais (Regra dos Hooks)
  // ---------------------------------------------------------------

  const profById = useMemo(() => new Map(professionals.map((p) => [p.id, p])), [professionals]);

  const resolver = useMemo(
    () => buildKeyResolver({ orders, appointments, customers }),
    [orders, appointments, customers]
  );

  const clientsMap = useMemo(
    () => buildCrmClients({ orders, appointments, customers, contacts, outcomes, now, resolver }),
    [orders, appointments, customers, contacts, outcomes, now, resolver]
  );

  const keyOf = useCallback(
    (row: { customer_key: string; customer_id: string | null }) => resolver.canonical(row.customer_key, row.customer_id),
    [resolver]
  );

  const outcomeByContact = useMemo(() => {
    const m = new Map<string, CrmOutcomeRow>();
    for (const r of outcomes) {
      if (!r.contact_id) continue;
      const prev = m.get(r.contact_id);
      if (!prev || r.created_at > prev.created_at) m.set(r.contact_id, r);
    }
    return m;
  }, [outcomes]);

  const customerNotesById = useMemo(
    () => new Map(customers.filter((c) => c.notes).map((c) => [c.id, c.notes as string])),
    [customers]
  );

  const clients = useMemo(() => {
    const all = Array.from(clientsMap.values());
    return profFilter ? all.filter((c) => c.professionalIds.has(profFilter)) : all;
  }, [clientsMap, profFilter]);

  const kpis = useMemo(
    () => computeCrmKpis(clients, now, profFilter || undefined),
    [clients, now, profFilter]
  );

  const atRisk = useMemo(
    () =>
      listAtRisk(clients, riskDays, riskSort, {
        now,
        hideContactedWithinDays: hideRecentContacts ? 15 : undefined,
      }),
    [clients, riskDays, riskSort, hideRecentContacts, now]
  );

  const vips = useMemo(() => listVips(clients, vipWindow, now), [clients, vipWindow, now]);

  const servicesById = useMemo(() => new Map(services.map((s) => [s.id, s])), [services]);

  const returns = useMemo(
    () =>
      listReturns(clients, servicesById, {
        now,
        withinDays: returnWindow,
        hideContactedWithinDays: hideRecentContacts ? 15 : undefined,
      }),
    [clients, servicesById, now, returnWindow, hideRecentContacts]
  );

  /** Retornos vencidos de um cliente (tag na aba Em Risco). */
  const overdueReturnsOf = useCallback(
    (c: CrmClient) => computeReturnForecasts(c, servicesById, now).filter((f) => f.daysUntilDue < 0),
    [servicesById, now]
  );

  const visibleContacts = useMemo(() => {
    if (!profFilter) return contacts;
    return contacts.filter((c) => clientsMap.get(keyOf(c))?.professionalIds.has(profFilter));
  }, [contacts, clientsMap, profFilter, keyOf]);

  const contactStats = useMemo(() => {
    const from = now - 90 * DAY_MS;
    const recent = visibleContacts.filter((c) => new Date(c.created_at).getTime() >= from);
    const firstByKey = new Map<string, string>();
    for (const c of recent) {
      const k = keyOf(c);
      const prev = firstByKey.get(k);
      if (!prev || c.created_at < prev) firstByKey.set(k, c.created_at);
    }
    let returned = 0;
    firstByKey.forEach((firstContact, k) => {
      if (returnedAfter(clientsMap.get(k), firstContact)) returned++;
    });
    const scheduled = recent.filter((c) => outcomeByContact.get(c.id)?.outcome === "scheduled").length;
    return { contacts: recent.length, clients: firstByKey.size, returned, scheduled };
  }, [visibleContacts, clientsMap, now, keyOf, outcomeByContact]);

  const optedOutCount = useMemo(() => clients.filter((c) => c.optedOut).length, [clients]);

  const drawerClient = drawerKey ? clientsMap.get(drawerKey) || null : null;
  const drawerData = useMemo(() => {
    if (!drawerKey) return null;
    return {
      contacts: contacts.filter((c) => keyOf(c) === drawerKey),
      outcomes: outcomes.filter((r) => keyOf(r) === drawerKey),
      notes: notes.filter((n) => keyOf(n) === drawerKey),
    };
  }, [drawerKey, contacts, outcomes, notes, keyOf]);

  const drawerForecasts = useMemo(
    () => (drawerClient ? computeReturnForecasts(drawerClient, servicesById, now) : []),
    [drawerClient, servicesById, now]
  );

  // ---------------------------------------------------------------
  // Ações
  // ---------------------------------------------------------------

  const bookingLink =
    typeof window !== "undefined" && companyId ? `${window.location.origin}/agendar/${companyId}` : "";

  async function handleWhatsApp(client: CrmClient, reason: ContactReason, serviceNames?: string[]) {
    if (!companyId || !selectedCompany) return;

    const favName = client.favoriteProfessionalId
      ? firstName(profById.get(client.favoriteProfessionalId)?.name || "")
      : "";
    const text = renderTemplate(templates[reason], {
      nome: firstName(client.name),
      salao: selectedCompany.name,
      link: bookingLink,
      profissional: favName,
      servico: serviceNames && serviceNames.length ? joinServiceNames(serviceNames) : undefined,
    });
    const url = whatsappUrl(client.phone, text);
    if (!url) return;

    // Abre primeiro (o navegador bloqueia pop-ups abertos depois de uma espera)
    window.open(url, "_blank", "noopener,noreferrer");

    if (!contactsAvailable) return;

    setSendingKey(client.key);
    const { data, error } = await supabase
      .from("beauty_crm_contacts")
      .insert({
        company_id: companyId,
        customer_key: client.key,
        customer_id: client.customerId,
        customer_name: client.name,
        customer_phone: client.phone,
        channel: "whatsapp",
        // Sem a migration 049 o banco ainda não aceita o motivo "return"
        reason: reason === "return" && !returnAvailable ? "other" : reason,
        message: text,
      })
      .select("*")
      .single();
    setSendingKey(null);

    if (error) {
      setFeedback({
        type: "error",
        message: `WhatsApp aberto, mas o contato com ${client.name} não foi registrado: ${error.message}`,
      });
      return;
    }
    setContacts((prev) => [data as CrmContactRow, ...prev]);
  }

  const canEditTemplates =
    !followupAvailable || isMaster || userRole === "master" || userRole === "admin";

  async function handleSaveTemplates(t: CrmTemplates) {
    if (!companyId) return;
    if (!followupAvailable) {
      // Sem a migration 046: continua salvando neste navegador
      try {
        window.localStorage.setItem(templatesKey(companyId), JSON.stringify(t));
      } catch {
        // ignora
      }
      setLocalTemplates(t);
      setFeedback({ type: "success", message: "Mensagens salvas neste navegador." });
      return;
    }
    const { data, error } = await supabase
      .from("beauty_crm_settings")
      .upsert(
        {
          company_id: companyId,
          template_at_risk: t.at_risk,
          template_vip: t.vip,
          ...(returnAvailable ? { template_return: t.return } : {}),
        },
        { onConflict: "company_id" }
      )
      .select(
        returnAvailable
          ? "template_at_risk, template_vip, template_return, updated_by_label, updated_at"
          : "template_at_risk, template_vip, updated_by_label, updated_at"
      )
      .single();
    if (error) throw new Error(error.message);
    setSettingsRow(data as unknown as CrmSettingsRow);
    setFeedback({ type: "success", message: "Mensagens salvas para toda a equipe." });
  }

  async function handleOutcome(client: CrmClient, outcome: CrmOutcome, contact: CrmContactRow | null) {
    if (!companyId || !followupAvailable) return;
    if (
      outcome === "opt_out" &&
      !window.confirm(
        `Marcar ${client.name} como "não quer mais contato"?\n\nO cliente sai das listas de contato. Dá para desfazer depois na ficha do cliente.`
      )
    ) {
      return;
    }
    setSendingKey(client.key);
    const { data, error } = await supabase
      .from("beauty_crm_outcomes")
      .insert({
        company_id: companyId,
        customer_key: client.key,
        customer_id: client.customerId,
        customer_name: client.name,
        customer_phone: client.phone,
        contact_id: contact?.id ?? null,
        outcome,
      })
      .select("*")
      .single();
    setSendingKey(null);
    if (error) {
      setFeedback({ type: "error", message: `Não foi possível registrar o resultado: ${error.message}` });
      return;
    }
    setOutcomes((prev) => [data as CrmOutcomeRow, ...prev]);
    setFeedback({
      type: "success",
      message: `${OUTCOME_LABELS[outcome].icon} ${OUTCOME_LABELS[outcome].label}: registrado para ${client.name}.`,
    });
  }

  async function handleAddNote(client: CrmClient, text: string): Promise<boolean> {
    if (!companyId || !followupAvailable) return false;
    const { data, error } = await supabase
      .from("beauty_crm_notes")
      .insert({
        company_id: companyId,
        customer_key: client.key,
        customer_id: client.customerId,
        customer_name: client.name,
        customer_phone: client.phone,
        note: text,
      })
      .select("*")
      .single();
    if (error) {
      setFeedback({ type: "error", message: `Não foi possível salvar a observação: ${error.message}` });
      return false;
    }
    setNotes((prev) => [data as CrmNoteRow, ...prev]);
    return true;
  }

  function handleSchedule(client: CrmClient, serviceId?: string | null) {
    if (!bookingLink) return;
    window.open(assistedBookingUrl(bookingLink, client, serviceId), "_blank", "noopener,noreferrer");
  }

  // ---------------------------------------------------------------
  // Guardas
  // ---------------------------------------------------------------

  const hasAccess = isModuleAccessible("beauty");

  if (!selectedCompany) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-amber-50 border border-amber-200 text-amber-800 p-4 rounded-xl text-xs font-semibold">
          Selecione uma empresa ativa para acessar o CRM de clientes.
        </div>
      </div>
    );
  }

  if (!hasAccess) {
    return (
      <div className="p-6 md:p-8 max-w-7xl mx-auto">
        <div className="bg-white rounded-2xl border border-gray-200 p-8 text-center max-w-md mx-auto shadow-2xs">
          <div className="w-12 h-12 bg-amber-50 text-amber-600 rounded-xl flex items-center justify-center text-2xl mx-auto mb-3">
            🔒
          </div>
          <h2 className="text-base font-bold text-gray-900">Módulo Não Habilitado</h2>
          <p className="text-xs text-gray-500 mt-1">
            O módulo <strong>Salão de Beleza & Estética</strong> não está ativado para a empresa{" "}
            <strong>{selectedCompany.name}</strong>.
          </p>
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------
  // Componentes de linha
  // ---------------------------------------------------------------

  function WhatsAppButton({
    client,
    reason,
    serviceNames,
  }: {
    client: CrmClient;
    reason: ContactReason;
    serviceNames?: string[];
  }) {
    const hasPhone = !!whatsappUrl(client.phone, "");
    if (client.optedOut) {
      return (
        <span className="text-[11px] text-rose-600 font-semibold whitespace-nowrap" title="Pediu para não receber contato">
          🚫 não contatar
        </span>
      );
    }
    if (!hasPhone) {
      return <span className="text-[11px] text-gray-400 italic whitespace-nowrap">sem telefone</span>;
    }
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          handleWhatsApp(client, reason, serviceNames);
        }}
        disabled={sendingKey === client.key}
        className="bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold px-3 py-1.5 rounded-xl shadow-2xs cursor-pointer disabled:opacity-60 whitespace-nowrap"
      >
        💬 WhatsApp
      </button>
    );
  }

  function RowActions({
    client,
    reason,
    serviceNames,
    serviceId,
  }: {
    client: CrmClient;
    reason: ContactReason;
    serviceNames?: string[];
    serviceId?: string | null;
  }) {
    return (
      <div className="flex items-center justify-end gap-1.5">
        <WhatsAppButton client={client} reason={reason} serviceNames={serviceNames} />
        <button
          type="button"
          title="Abrir a agenda online já preenchida com este cliente"
          onClick={(e) => {
            e.stopPropagation();
            handleSchedule(client, serviceId);
          }}
          className="border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-800 text-[11px] font-bold px-2.5 py-1.5 rounded-xl cursor-pointer whitespace-nowrap"
        >
          📅 Agendar
        </button>
      </div>
    );
  }

  function ClientNameCell({ client }: { client: CrmClient }) {
    return (
      <button
        type="button"
        onClick={() => setDrawerKey(client.key)}
        className="text-left cursor-pointer group"
        title="Abrir ficha do cliente"
      >
        <strong className="block font-semibold text-gray-900 group-hover:text-primary group-hover:underline">
          {client.name}
        </strong>
        <span className="text-[11px] text-gray-400 font-mono">
          {client.phone ? formatPhoneBR(client.phone) : "—"}
        </span>
      </button>
    );
  }

  function LastContactCell({ client }: { client: CrmClient }) {
    const c = client.lastContact;
    if (!c) return <span className="text-gray-300">—</span>;
    const back = returnedAfter(client, c.created_at);
    return (
      <div className="text-[11px] leading-tight">
        <span className="block text-gray-700">
          {new Date(c.created_at).toLocaleDateString("pt-BR")}
          {c.contacted_by_label ? ` • ${c.contacted_by_label}` : ""}
        </span>
        {back ? (
          <span className="text-emerald-700 font-semibold">✓ voltou em {fmtDate(back)}</span>
        ) : (
          <span className="text-gray-400">ainda não voltou</span>
        )}
        <div className="mt-1">
          {client.lastContactOutcome ? (
            <OutcomeBadge outcome={client.lastContactOutcome.outcome} by={client.lastContactOutcome.created_by_label} />
          ) : (
            followupAvailable &&
            !back && (
              <CrmOutcomeButtons disabled={sendingKey === client.key} onPick={(o) => handleOutcome(client, o, c)} />
            )
          )}
        </div>
      </div>
    );
  }

  function ReturnForecastLine({ f }: { f: ReturnForecast }) {
    const overdue = f.daysUntilDue < 0;
    return (
      <div className="text-[11px] leading-tight">
        <strong className="text-gray-900">{f.serviceName}</strong>{" "}
        {overdue ? (
          <span className="font-bold text-rose-600">vencido há {-f.daysUntilDue} dia(s)</span>
        ) : f.daysUntilDue === 0 ? (
          <span className="font-bold text-amber-700">vence hoje</span>
        ) : (
          <span className="font-semibold text-amber-700">
            vence em {f.daysUntilDue} dia(s) ({fmtDate(f.dueAt)})
          </span>
        )}
        <span className="block text-gray-400">
          a cada {f.cycleDays} dias ({f.source === "client" ? "ritmo próprio" : "padrão do salão"})
          {f.renewedBy ? ` • conta desde ${f.renewedBy} em ${fmtDate(f.baseAt)}` : ` • última em ${fmtDate(f.lastDoneAt)}`}
        </span>
      </div>
    );
  }

  const kpiCards = [
    {
      label: "Clientes ativos",
      value: String(kpis.activeClients),
      hint: "Atendidos nos últimos 90 dias",
      icon: "👥",
      color: "text-gray-900",
    },
    {
      label: "Taxa de retorno",
      value: kpis.retentionRate === null ? "—" : `${Math.round(kpis.retentionRate * 100)}%`,
      hint:
        kpis.retentionBase > 0
          ? `${kpis.retentionReturned} de ${kpis.retentionBase} (atendidos 90–180 dias atrás) voltaram`
          : "Ainda sem histórico de 90–180 dias",
      icon: "🔁",
      color: "text-purple-700",
    },
    {
      label: "Ticket médio",
      value: formatBRL(kpis.ticketAverage),
      hint: `${kpis.ticketOrders} comanda(s) nos últimos 90 dias`,
      icon: "🎯",
      color: "text-emerald-600",
    },
    {
      label: `Em risco (+${riskDays} dias)`,
      value: String(atRisk.length),
      hint: "Sem voltar e sem horário marcado",
      icon: "⚠️",
      color: "text-rose-600",
    },
  ];

  // ---------------------------------------------------------------
  // Render
  // ---------------------------------------------------------------

  return (
    <div className="p-4 sm:p-6 md:p-8 max-w-7xl mx-auto space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight flex items-center gap-2">
            <span>📇 CRM de Clientes</span>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-purple-100 text-purple-800 font-bold">
              {clients.length} cliente(s)
            </span>
          </h1>
          <p className="text-xs text-gray-500 mt-1">
            Quem sumiu, quem são os melhores clientes e quem já foi contatado em{" "}
            <strong>{selectedCompany.name}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => load()}
            disabled={loading}
            className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-bold px-3.5 py-2.5 rounded-xl shadow-2xs bg-white cursor-pointer disabled:opacity-50"
          >
            🔄 Atualizar
          </button>
          <button
            type="button"
            onClick={() => setTemplatesOpen(true)}
            className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs cursor-pointer"
          >
            💬 Mensagens
          </button>
        </div>
      </div>

      {!contactsAvailable && !loading && (
        <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-xs text-amber-900 font-semibold">
          ⚠️ O registro de contatos ainda não existe no banco. Rode a migration 045 no Supabase (SQL Editor) e
          clique em Atualizar. Até lá o WhatsApp abre normalmente, mas o contato não fica registrado.
        </div>
      )}

      {contactsAvailable && !followupAvailable && !loading && (
        <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-xs text-amber-900 font-semibold">
          ⚠️ Rode a migration 046 no Supabase (SQL Editor) e clique em Atualizar para liberar: mensagens da
          empresa, resultado do contato, “não contatar” e observações.
        </div>
      )}

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-xs font-semibold flex items-center justify-between gap-3 ${
            feedback.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-800"
              : "bg-rose-50 border-rose-200 text-rose-800"
          }`}
        >
          <div className="flex items-center gap-2">
            <span>{feedback.type === "success" ? "✓" : "⚠️"}</span>
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-xs font-bold opacity-60 hover:opacity-100 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Filtro por profissional */}
      <div className="bg-white rounded-2xl border border-gray-200/80 p-3 sm:p-4 shadow-2xs flex flex-col sm:flex-row sm:items-end gap-3">
        <div className="sm:w-64">
          <label className="block text-[11px] font-semibold text-gray-600 mb-1">Atendidos por</label>
          <select
            value={profFilter}
            onChange={(e) => setProfFilter(e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-xl bg-white text-xs font-semibold text-gray-900"
          >
            <option value="">👥 Todos os profissionais</option>
            {professionals.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {!p.is_active ? " (inativo)" : ""}
              </option>
            ))}
          </select>
        </div>
        <p className="text-[11px] text-gray-400 sm:pb-2">
          Visita = comanda fechada. Considera os últimos 2 anos. Com um profissional selecionado, aparecem os
          clientes que ele já atendeu; as datas de visita contam qualquer profissional do salão.
        </p>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {kpiCards.map((k) => (
          <div key={k.label} className="bg-white p-4 rounded-2xl border border-gray-200 shadow-2xs">
            <div className="flex items-center justify-between text-gray-500 text-xs mb-1">
              <span className="font-semibold">{k.label}</span>
              <span className="text-base">{k.icon}</span>
            </div>
            <div className={`text-xl font-extrabold ${k.color}`}>{loading ? "…" : k.value}</div>
            <span className="text-[10px] text-gray-400">{k.hint}</span>
          </div>
        ))}
      </div>

      {/* Abas */}
      <div className="flex items-center gap-2 border-b border-gray-200 overflow-x-auto">
        {[
          { id: "risk" as const, label: `⚠️ Em Risco (${atRisk.length})` },
          { id: "return" as const, label: `🔔 Retorno previsto (${returns.length})` },
          { id: "vip" as const, label: "⭐ VIPs" },
          { id: "contacts" as const, label: `📞 Contatos (${visibleContacts.length})` },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`pb-3 px-3 text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
              tab === t.id ? "text-primary border-b-2 border-primary" : "text-gray-400 hover:text-gray-700"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="bg-white rounded-2xl border border-gray-200 p-12 text-center">
          <div className="w-8 h-8 border-3 border-primary/20 border-t-primary rounded-full animate-spin mx-auto mb-2" />
          <p className="text-xs text-gray-400 font-semibold">Analisando histórico de clientes...</p>
        </div>
      ) : (
        <>
          {/* ======================================================= */}
          {/* ABA: EM RISCO                                            */}
          {/* ======================================================= */}
          {tab === "risk" && (
            <div className="space-y-3">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-gray-600 mr-1">Sem voltar há mais de:</span>
                  {[30, 60, 90, 180].map((d) => (
                    <button
                      key={d}
                      type="button"
                      onClick={() => setRiskDays(d)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                        riskDays === d ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      }`}
                    >
                      {d} dias
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-1.5 text-[11px] text-gray-600 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={hideRecentContacts}
                      onChange={(e) => setHideRecentContacts(e.target.checked)}
                      className="rounded border-gray-300 text-primary focus:ring-primary/20"
                    />
                    Ocultar contatados nos últimos 15 dias
                  </label>
                  <select
                    value={riskSort}
                    onChange={(e) => setRiskSort(e.target.value as AtRiskSort)}
                    className="px-2.5 py-1.5 border border-gray-300 rounded-xl bg-white text-[11px] font-semibold"
                  >
                    <option value="value">Mais valiosos primeiro</option>
                    <option value="overdue">Mais atrasados vs. o costume</option>
                    <option value="days">Há mais tempo sem vir</option>
                  </select>
                </div>
              </div>

              <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-gray-200 text-gray-600 font-bold text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3">Cliente</th>
                        <th className="py-2.5 px-3">Última visita</th>
                        <th className="py-2.5 px-3">Costuma voltar</th>
                        <th className="py-2.5 px-3 text-center">Visitas</th>
                        <th className="py-2.5 px-3 text-right">Gasto total</th>
                        <th className="py-2.5 px-3">Favorito(a)</th>
                        <th className="py-2.5 px-3">Último contato</th>
                        <th className="py-2.5 px-3"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {atRisk.length === 0 ? (
                        <tr>
                          <td colSpan={8} className="py-10 text-center text-gray-400">
                            ✅ Nenhum cliente sem voltar há mais de {riskDays} dias (sem horário marcado).
                          </td>
                        </tr>
                      ) : (
                        atRisk.map((c) => {
                          const ratio = overdueRatio(c);
                          return (
                            <tr key={c.key} className="hover:bg-slate-50/50">
                              <td className="py-2.5 px-3">
                                <ClientNameCell client={c} />
                                {(() => {
                                  const od = overdueReturnsOf(c);
                                  return od.length > 0 ? (
                                    <span
                                      className="inline-block mt-1 px-1.5 py-0.5 rounded-full bg-amber-50 border border-amber-200 text-[10px] font-bold text-amber-800"
                                      title={od.map((f) => f.serviceName).join(", ")}
                                    >
                                      🔔 retorno vencido: {joinServiceNames(od.map((f) => f.serviceName))}
                                    </span>
                                  ) : null;
                                })()}
                              </td>
                              <td className="py-2.5 px-3">
                                <span className="block text-gray-700">{fmtDate(c.lastVisit)}</span>
                                <span className="text-[11px] font-bold text-rose-600">há {c.daysSinceLast} dias</span>
                              </td>
                              <td className="py-2.5 px-3">
                                {c.avgIntervalDays ? (
                                  <>
                                    <span className="block text-gray-700">a cada ~{c.avgIntervalDays} dias</span>
                                    {ratio && ratio >= 1.5 && (
                                      <span className="text-[11px] font-bold text-amber-700">
                                        🔥 {ratio.toLocaleString("pt-BR", { maximumFractionDigits: 1 })}× atrasado
                                      </span>
                                    )}
                                  </>
                                ) : (
                                  <span className="text-[11px] text-gray-400">só 1 visita</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3 text-center">{c.visitCount}</td>
                              <td className="py-2.5 px-3 text-right font-semibold text-gray-900">
                                {formatBRL(c.totalSpent)}
                              </td>
                              <td className="py-2.5 px-3 text-gray-600">
                                {c.favoriteProfessionalId
                                  ? profById.get(c.favoriteProfessionalId)?.name || "—"
                                  : "—"}
                              </td>
                              <td className="py-2.5 px-3">
                                <LastContactCell client={c} />
                              </td>
                              <td className="py-2.5 px-3 text-right">
                                <RowActions client={c} reason="at_risk" />
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ======================================================= */}
          {/* ABA: RETORNO PREVISTO                                    */}
          {/* ======================================================= */}
          {tab === "return" && (
            <div className="space-y-3">
              {!returnAvailable && (
                <div className="p-4 rounded-xl border border-amber-300 bg-amber-50 text-xs text-amber-900 font-semibold">
                  ⚠️ Rode a migration 049 no Supabase (SQL Editor) e clique em Atualizar para configurar o ciclo de
                  retorno nos serviços. Até lá, a lista usa só o ritmo próprio de cada cliente.
                </div>
              )}
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[11px] font-semibold text-gray-600 mr-1">Mostrar:</span>
                  {[
                    { d: 0, label: "Só vencidos" },
                    { d: 7, label: "Até 7 dias" },
                    { d: 15, label: "Até 15 dias" },
                  ].map((o) => (
                    <button
                      key={o.d}
                      type="button"
                      onClick={() => setReturnWindow(o.d)}
                      className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                        returnWindow === o.d ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
                <label className="flex items-center gap-1.5 text-[11px] text-gray-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={hideRecentContacts}
                    onChange={(e) => setHideRecentContacts(e.target.checked)}
                    className="rounded border-gray-300 text-primary focus:ring-primary/20"
                  />
                  Ocultar contatados nos últimos 15 dias
                </label>
              </div>

              <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-gray-200 text-gray-600 font-bold text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3">Cliente</th>
                        <th className="py-2.5 px-3">Serviço / previsão</th>
                        <th className="py-2.5 px-3">Última visita</th>
                        <th className="py-2.5 px-3">Favorito(a)</th>
                        <th className="py-2.5 px-3">Último contato</th>
                        <th className="py-2.5 px-3"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {returns.length === 0 ? (
                        <tr>
                          <td colSpan={6} className="py-10 text-center text-gray-400">
                            {returnWindow === 0
                              ? "✅ Nenhum retorno vencido (sem horário marcado)."
                              : `✅ Nenhum retorno vencido ou vencendo nos próximos ${returnWindow} dias.`}
                          </td>
                        </tr>
                      ) : (
                        returns.map((r) => (
                          <tr key={r.client.key} className="hover:bg-slate-50/50 align-top">
                            <td className="py-2.5 px-3">
                              <ClientNameCell client={r.client} />
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="space-y-1.5">
                                {r.due.map((f) => (
                                  <ReturnForecastLine key={f.serviceId} f={f} />
                                ))}
                              </div>
                            </td>
                            <td className="py-2.5 px-3 text-gray-600">
                              {fmtDate(r.client.lastVisit)}
                              <span className="block text-[11px] text-gray-400">há {r.client.daysSinceLast} dias</span>
                            </td>
                            <td className="py-2.5 px-3 text-gray-600">
                              {r.client.favoriteProfessionalId
                                ? profById.get(r.client.favoriteProfessionalId)?.name || "—"
                                : "—"}
                            </td>
                            <td className="py-2.5 px-3">
                              <LastContactCell client={r.client} />
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <RowActions
                                client={r.client}
                                reason="return"
                                serviceNames={r.due.map((f) => f.serviceName)}
                                serviceId={r.due[0].serviceId}
                              />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
              <p className="text-[11px] text-gray-400">
                Previsão por serviço: usa o ritmo próprio do cliente quando ele já fez o serviço 3+ vezes com
                intervalos parecidos; senão, o ciclo cadastrado no serviço (Agenda → Serviços). Um serviço da mesma
                categoria feito depois conta como retorno. Vencidos há muito tempo ficam na aba Em Risco.
              </p>
            </div>
          )}

          {/* ======================================================= */}
          {/* ABA: VIPs                                                */}
          {/* ======================================================= */}
          {tab === "vip" && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[11px] font-semibold text-gray-600 mr-1">Gasto nos últimos:</span>
                {[90, 180, 365].map((d) => (
                  <button
                    key={d}
                    type="button"
                    onClick={() => setVipWindow(d)}
                    className={`px-3 py-1.5 rounded-xl text-[11px] font-bold cursor-pointer ${
                      vipWindow === d ? "bg-gray-900 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                    }`}
                  >
                    {d} dias
                  </button>
                ))}
              </div>

              <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-gray-200 text-gray-600 font-bold text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3 text-center">#</th>
                        <th className="py-2.5 px-3">Cliente</th>
                        <th className="py-2.5 px-3 text-center">Visitas</th>
                        <th className="py-2.5 px-3 text-right">Gasto</th>
                        <th className="py-2.5 px-3 text-right">Ticket médio</th>
                        <th className="py-2.5 px-3">Última visita</th>
                        <th className="py-2.5 px-3">Próximo horário</th>
                        <th className="py-2.5 px-3">Último contato</th>
                        <th className="py-2.5 px-3"></th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {vips.length === 0 ? (
                        <tr>
                          <td colSpan={9} className="py-10 text-center text-gray-400">
                            Nenhuma comanda fechada nos últimos {vipWindow} dias.
                          </td>
                        </tr>
                      ) : (
                        vips.map((r, idx) => (
                          <tr key={r.client.key} className="hover:bg-slate-50/50">
                            <td className="py-2.5 px-3 text-center font-black text-gray-400">
                              {idx < 3 ? ["🥇", "🥈", "🥉"][idx] : idx + 1}
                            </td>
                            <td className="py-2.5 px-3">
                              <ClientNameCell client={r.client} />
                            </td>
                            <td className="py-2.5 px-3 text-center">{r.visits}</td>
                            <td className="py-2.5 px-3 text-right font-extrabold text-emerald-700">
                              {formatBRL(r.spent)}
                            </td>
                            <td className="py-2.5 px-3 text-right">{formatBRL(r.ticket)}</td>
                            <td className="py-2.5 px-3 text-gray-600">
                              {fmtDate(r.client.lastVisit)}
                              <span className="block text-[11px] text-gray-400">há {r.client.daysSinceLast} dias</span>
                            </td>
                            <td className="py-2.5 px-3">
                              {r.client.nextAppointment ? (
                                <span className="text-[11px] font-semibold text-purple-700">
                                  📅 {fmtDate(r.client.nextAppointment)}
                                </span>
                              ) : (
                                <span className="text-gray-300">—</span>
                              )}
                            </td>
                            <td className="py-2.5 px-3">
                              <LastContactCell client={r.client} />
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              <RowActions client={r.client} reason="vip" />
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ======================================================= */}
          {/* ABA: CONTATOS (registro de auditoria)                    */}
          {/* ======================================================= */}
          {tab === "contacts" && (
            <div className="space-y-3">
              <div className="p-3.5 rounded-xl bg-white border border-gray-200 shadow-2xs text-xs text-gray-700">
                <strong>Últimos 90 dias:</strong> {contactStats.contacts} contato(s) com {contactStats.clients}{" "}
                cliente(s) •{" "}
                <span className="text-emerald-700 font-bold">
                  {contactStats.returned} voltaram depois do contato
                  {contactStats.clients > 0 &&
                    ` (${Math.round((contactStats.returned / contactStats.clients) * 100)}%)`}
                </span>
                {followupAvailable && (
                  <>
                    {" "}• <span className="font-semibold">{contactStats.scheduled} marcados como “agendou”</span>
                    {optedOutCount > 0 && (
                      <>
                        {" "}• <span className="text-rose-700 font-semibold">{optedOutCount} pediram para não receber contato</span>
                      </>
                    )}
                  </>
                )}
                <span className="block text-[11px] text-gray-400 mt-1">
                  Registro permanente: quem fez e quando é gravado pelo próprio banco e não pode ser editado nem
                  apagado.
                </span>
              </div>

              <div className="bg-white rounded-2xl border border-gray-200 overflow-hidden shadow-2xs">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50/80 border-b border-gray-200 text-gray-600 font-bold text-[10px] uppercase tracking-wider">
                        <th className="py-2.5 px-3">Data / hora</th>
                        <th className="py-2.5 px-3">Cliente</th>
                        <th className="py-2.5 px-3">Motivo</th>
                        <th className="py-2.5 px-3">Canal</th>
                        <th className="py-2.5 px-3">Feito por</th>
                        <th className="py-2.5 px-3">Resultado</th>
                        <th className="py-2.5 px-3">Voltou?</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-gray-100">
                      {visibleContacts.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-10 text-center text-gray-400">
                            Nenhum contato registrado nos últimos 12 meses.
                          </td>
                        </tr>
                      ) : (
                        visibleContacts.map((ct) => {
                          const ctClient = clientsMap.get(keyOf(ct));
                          const back = returnedAfter(ctClient, ct.created_at);
                          const result = outcomeByContact.get(ct.id);
                          return (
                            <tr key={ct.id} className="hover:bg-slate-50/50" title={ct.message || undefined}>
                              <td className="py-2.5 px-3 text-gray-600 whitespace-nowrap">
                                {new Date(ct.created_at).toLocaleString("pt-BR", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  year: "numeric",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })}
                              </td>
                              <td className="py-2.5 px-3">
                                {ctClient ? (
                                  <ClientNameCell client={ctClient} />
                                ) : (
                                  <>
                                    <strong className="block font-semibold text-gray-900">{ct.customer_name}</strong>
                                    <span className="text-[11px] text-gray-400 font-mono">
                                      {ct.customer_phone ? formatPhoneBR(ct.customer_phone) : "—"}
                                    </span>
                                  </>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <span
                                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                                    ct.reason === "vip"
                                      ? "bg-amber-50 text-amber-800 border-amber-200"
                                      : ct.reason === "return"
                                        ? "bg-purple-50 text-purple-800 border-purple-200"
                                        : ct.reason === "other"
                                          ? "bg-gray-50 text-gray-700 border-gray-200"
                                          : "bg-rose-50 text-rose-700 border-rose-200"
                                  }`}
                                >
                                  {REASON_LABELS[ct.reason]}
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-gray-600">{CHANNEL_LABELS[ct.channel]}</td>
                              <td className="py-2.5 px-3 text-gray-700">{ct.contacted_by_label || "—"}</td>
                              <td className="py-2.5 px-3">
                                {result ? (
                                  <OutcomeBadge outcome={result.outcome} by={result.created_by_label} />
                                ) : followupAvailable && ctClient ? (
                                  <CrmOutcomeButtons
                                    disabled={sendingKey === ctClient.key}
                                    onPick={(o) => handleOutcome(ctClient, o, ct)}
                                  />
                                ) : (
                                  <span className="text-gray-300">—</span>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                {back ? (
                                  <span className="text-emerald-700 font-semibold">✓ {fmtDate(back)}</span>
                                ) : (
                                  <span className="text-gray-400">ainda não</span>
                                )}
                              </td>
                            </tr>
                          );
                        })
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {templatesOpen && (
        <CrmTemplatesModal
          isOpen={templatesOpen}
          onClose={() => setTemplatesOpen(false)}
          initial={templates}
          salonName={selectedCompany.name}
          bookingLink={bookingLink}
          onSave={handleSaveTemplates}
          readOnly={!canEditTemplates}
          storageNote={
            followupAvailable
              ? "As mensagens valem para toda a equipe desta empresa."
              : "As mensagens ficam salvas neste navegador (rode a migration 046 para valer para toda a equipe)."
          }
          lastChange={
            settingsRow
              ? `Última alteração: ${new Date(settingsRow.updated_at).toLocaleString("pt-BR", {
                  day: "2-digit",
                  month: "2-digit",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}${settingsRow.updated_by_label ? ` por ${settingsRow.updated_by_label}` : ""}`
              : null
          }
        />
      )}

      {drawerClient && drawerData && (
        <CrmClientDrawer
          key={drawerClient.key}
          client={drawerClient}
          profById={profById}
          registeredNotes={drawerClient.customerId ? customerNotesById.get(drawerClient.customerId) : null}
          contacts={drawerData.contacts}
          outcomes={drawerData.outcomes}
          notes={drawerData.notes}
          forecasts={drawerForecasts}
          followupAvailable={followupAvailable}
          busy={sendingKey === drawerClient.key}
          onClose={() => setDrawerKey(null)}
          onWhatsApp={() => {
            // Retorno vencido ou vencendo em 7 dias → mensagem de retorno; senão em risco / VIP
            const soon = drawerForecasts.filter((f) => f.daysUntilDue <= 7);
            if (soon.length) handleWhatsApp(drawerClient, "return", soon.map((f) => f.serviceName));
            else handleWhatsApp(drawerClient, drawerClient.daysSinceLast >= 30 ? "at_risk" : "vip");
          }}
          onSchedule={(serviceId) => handleSchedule(drawerClient, serviceId)}
          onAddNote={(text) => handleAddNote(drawerClient, text)}
          onOutcome={(o, contact) => handleOutcome(drawerClient, o, contact)}
        />
      )}
    </div>
  );
}
