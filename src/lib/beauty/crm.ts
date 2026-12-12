// =========================================================================
// CRM de Retenção — funções puras (sem Supabase)
// =========================================================================
// Visita = comanda FECHADA. Agendamento cancelado / falta não conta.
// Cliente identificado por: cadastro (customer_id) → telefone → nome.

export const DAY_MS = 86_400_000;

export interface CrmOrderRow {
  id: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string | null;
  total_amount: number;
  closed_at: string;
  items?: {
    professional_id: string | null;
    item_type: string;
    item_name?: string | null;
    service_id?: string | null;
  }[] | null;
}

export interface CrmAppointmentRow {
  customer_id: string | null;
  customer_name: string;
  customer_phone: string | null;
  start_time: string;
  status: string;
}

export interface CrmCustomerRow {
  id: string;
  name: string;
  phone: string | null;
  notes?: string | null;
}

export interface CrmContactRow {
  id: string;
  customer_key: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string | null;
  channel: "whatsapp" | "phone" | "other";
  reason: "at_risk" | "vip" | "return" | "other";
  message: string | null;
  contacted_by_label: string | null;
  created_at: string;
}

export type CrmOutcome = "scheduled" | "replied" | "no_answer" | "opt_out" | "opt_in";

/** Resultado do contato / "não contatar" (migration 046). Imutável. */
export interface CrmOutcomeRow {
  id: string;
  customer_key: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string | null;
  contact_id: string | null;
  outcome: CrmOutcome;
  note: string | null;
  created_by_label: string | null;
  created_at: string;
}

/** Observação sobre o cliente (migration 046). Imutável. */
export interface CrmNoteRow {
  id: string;
  customer_key: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string | null;
  note: string;
  created_by_label: string | null;
  created_at: string;
}

export const OUTCOME_LABELS: Record<CrmOutcome, { icon: string; label: string; short: string }> = {
  scheduled: { icon: "✅", label: "Agendou", short: "agendou" },
  replied: { icon: "💬", label: "Respondeu, vai ver", short: "respondeu" },
  no_answer: { icon: "🔇", label: "Não respondeu", short: "sem resposta" },
  opt_out: { icon: "🚫", label: "Não quer mais contato", short: "não contatar" },
  opt_in: { icon: "🔔", label: "Voltou a aceitar contato", short: "aceita contato" },
};

export interface CrmVisit {
  orderId: string;
  at: number; // ms
  amount: number;
  professionalIds: string[];
  services: string[]; // nomes dos serviços da comanda
  serviceRefs: { id: string | null; name: string }[]; // serviços com o id do cadastro
}

export interface CrmClient {
  key: string;
  customerId: string | null;
  name: string;
  phone: string | null;
  visits: CrmVisit[]; // ordenadas da mais antiga para a mais recente
  visitCount: number;
  totalSpent: number;
  firstVisit: number;
  lastVisit: number;
  daysSinceLast: number;
  avgIntervalDays: number | null; // "costuma voltar a cada ~N dias" (precisa de 2+ visitas)
  favoriteProfessionalId: string | null;
  professionalIds: Set<string>;
  nextAppointment: number | null; // próximo horário marcado (futuro)
  lastContact: CrmContactRow | null;
  /** Resultado registrado para o último contato (se houver). */
  lastContactOutcome: CrmOutcomeRow | null;
  /** Pediu para não receber contato (último opt_out/opt_in = opt_out). */
  optedOut: boolean;
}

// -------------------------------------------------------------
// Identidade do cliente
// -------------------------------------------------------------

export function digitsOnly(s?: string | null): string {
  return (s || "").replace(/\D/g, "");
}

/** Telefone no formato nacional (DDD + número), sem 55 nem zero inicial. Null se curto demais. */
export function phoneKey(phone?: string | null): string | null {
  let d = digitsOnly(phone);
  if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
  d = d.replace(/^0+/, "");
  return d.length >= 8 ? d : null;
}

export function nameKey(name?: string | null): string {
  return (name || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Resolve a chave do cliente. Um avulso cujo telefone pertence a um cliente cadastrado
 * é tratado como o mesmo cliente.
 */
export class CrmKeyResolver {
  private phoneToCustomer = new Map<string, string>();

  learn(customerId: string | null | undefined, phone: string | null | undefined) {
    const pk = phoneKey(phone);
    if (customerId && pk && !this.phoneToCustomer.has(pk)) {
      this.phoneToCustomer.set(pk, customerId);
    }
  }

  resolve(customerId: string | null | undefined, phone: string | null | undefined, name: string): string {
    if (customerId) return `c:${customerId}`;
    const pk = phoneKey(phone);
    if (pk) {
      const known = this.phoneToCustomer.get(pk);
      return known ? `c:${known}` : `p:${pk}`;
    }
    return `n:${nameKey(name)}`;
  }

  /**
   * Chave atual de um registro salvo antes (contato, resultado, observação).
   * Ex.: um avulso 'p:<telefone>' que depois foi cadastrado passa a ser 'c:<id>'.
   */
  canonical(storedKey: string, customerId?: string | null): string {
    if (customerId) return `c:${customerId}`;
    if (storedKey.startsWith("p:")) {
      const known = this.phoneToCustomer.get(storedKey.slice(2));
      if (known) return `c:${known}`;
    }
    return storedKey;
  }
}

export function buildKeyResolver(params: {
  orders: CrmOrderRow[];
  appointments: CrmAppointmentRow[];
  customers: CrmCustomerRow[];
}): CrmKeyResolver {
  const resolver = new CrmKeyResolver();
  for (const c of params.customers) resolver.learn(c.id, c.phone);
  for (const o of params.orders) resolver.learn(o.customer_id, o.customer_phone);
  for (const a of params.appointments) resolver.learn(a.customer_id, a.customer_phone);
  return resolver;
}

// -------------------------------------------------------------
// Montagem da base de clientes
// -------------------------------------------------------------

export function buildCrmClients(params: {
  orders: CrmOrderRow[];
  appointments: CrmAppointmentRow[];
  customers: CrmCustomerRow[];
  contacts: CrmContactRow[];
  outcomes?: CrmOutcomeRow[];
  now: number;
  resolver?: CrmKeyResolver;
}): Map<string, CrmClient> {
  const { orders, appointments, customers, contacts, now } = params;
  const outcomes = params.outcomes || [];

  const resolver = params.resolver || buildKeyResolver({ orders, appointments, customers });

  const customerById = new Map(customers.map((c) => [c.id, c]));

  type Acc = {
    key: string;
    customerId: string | null;
    latestName: string;
    latestNameAt: number;
    latestPhone: string | null;
    latestPhoneAt: number;
    visits: CrmVisit[];
    profCounts: Map<string, number>;
  };
  const acc = new Map<string, Acc>();

  for (const o of orders) {
    if (!o.closed_at) continue;
    const key = resolver.resolve(o.customer_id, o.customer_phone, o.customer_name);
    const at = new Date(o.closed_at).getTime();
    const serviceItems = (o.items || []).filter((i) => i.item_type === "service");
    const profIds = Array.from(
      new Set(serviceItems.filter((i) => i.professional_id).map((i) => i.professional_id as string))
    );
    const services = serviceItems.map((i) => (i.item_name || "").trim()).filter(Boolean);
    const serviceRefs = serviceItems.map((i) => ({ id: i.service_id || null, name: (i.item_name || "").trim() }));

    let a = acc.get(key);
    if (!a) {
      a = {
        key,
        customerId: key.startsWith("c:") ? key.slice(2) : null,
        latestName: o.customer_name,
        latestNameAt: at,
        latestPhone: null,
        latestPhoneAt: -Infinity,
        visits: [],
        profCounts: new Map(),
      };
      acc.set(key, a);
    }
    if (at >= a.latestNameAt) {
      a.latestName = o.customer_name;
      a.latestNameAt = at;
    }
    if (o.customer_phone && phoneKey(o.customer_phone) && at >= a.latestPhoneAt) {
      a.latestPhone = o.customer_phone;
      a.latestPhoneAt = at;
    }
    a.visits.push({ orderId: o.id, at, amount: Number(o.total_amount) || 0, professionalIds: profIds, services, serviceRefs });
    for (const p of profIds) a.profCounts.set(p, (a.profCounts.get(p) || 0) + 1);
  }

  // Próximo horário marcado por cliente
  const nextAppt = new Map<string, number>();
  for (const ap of appointments) {
    const t = new Date(ap.start_time).getTime();
    if (t < now || (ap.status !== "confirmed" && ap.status !== "in_progress")) continue;
    const key = resolver.resolve(ap.customer_id, ap.customer_phone, ap.customer_name);
    const prev = nextAppt.get(key);
    if (prev === undefined || t < prev) nextAppt.set(key, t);
  }

  // Último contato por cliente
  const lastContact = new Map<string, CrmContactRow>();
  for (const c of contacts) {
    const key = resolver.canonical(c.customer_key, c.customer_id);
    const prev = lastContact.get(key);
    if (!prev || c.created_at > prev.created_at) lastContact.set(key, c);
  }

  // Resultado por contato e situação de "não contatar" por cliente
  const outcomeByContact = new Map<string, CrmOutcomeRow>();
  const lastConsent = new Map<string, CrmOutcomeRow>();
  for (const r of outcomes) {
    if (r.contact_id) {
      const prev = outcomeByContact.get(r.contact_id);
      if (!prev || r.created_at > prev.created_at) outcomeByContact.set(r.contact_id, r);
    }
    if (r.outcome === "opt_out" || r.outcome === "opt_in") {
      const key = resolver.canonical(r.customer_key, r.customer_id);
      const prev = lastConsent.get(key);
      if (!prev || r.created_at > prev.created_at) lastConsent.set(key, r);
    }
  }

  const clients = new Map<string, CrmClient>();
  acc.forEach((a, key) => {
    const visits = a.visits.sort((x, y) => x.at - y.at);
    const first = visits[0].at;
    const last = visits[visits.length - 1].at;
    const registered = a.customerId ? customerById.get(a.customerId) : undefined;

    let favorite: string | null = null;
    let favCount = 0;
    a.profCounts.forEach((count, profId) => {
      if (count > favCount) {
        favorite = profId;
        favCount = count;
      }
    });

    clients.set(key, {
      key,
      customerId: a.customerId,
      name: registered?.name || a.latestName,
      phone: (registered?.phone && phoneKey(registered.phone) ? registered.phone : null) || a.latestPhone,
      visits,
      visitCount: visits.length,
      totalSpent: round2(visits.reduce((s, v) => s + v.amount, 0)),
      firstVisit: first,
      lastVisit: last,
      daysSinceLast: Math.max(0, Math.floor((now - last) / DAY_MS)),
      avgIntervalDays: visits.length >= 2 ? Math.round((last - first) / DAY_MS / (visits.length - 1)) : null,
      favoriteProfessionalId: favorite,
      professionalIds: new Set(a.profCounts.keys()),
      nextAppointment: nextAppt.get(key) ?? null,
      lastContact: lastContact.get(key) || null,
      lastContactOutcome: (() => {
        const lc = lastContact.get(key);
        return lc ? outcomeByContact.get(lc.id) || null : null;
      })(),
      optedOut: lastConsent.get(key)?.outcome === "opt_out",
    });
  });

  return clients;
}

function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

// -------------------------------------------------------------
// Indicadores
// -------------------------------------------------------------

export interface CrmKpis {
  activeClients: number;          // atendidos nos últimos 90 dias
  retentionBase: number;          // atendidos entre 180 e 90 dias atrás
  retentionReturned: number;      // desses, quantos voltaram nos últimos 90 dias
  retentionRate: number | null;   // 0..1 (null se base = 0)
  ticketOrders: number;           // comandas nos últimos 90 dias
  ticketRevenue: number;
  ticketAverage: number;
}

/**
 * @param professionalId se informado, o ticket médio considera só comandas com esse profissional
 */
export function computeCrmKpis(clients: CrmClient[], now: number, professionalId?: string): CrmKpis {
  const d90 = now - 90 * DAY_MS;
  const d180 = now - 180 * DAY_MS;

  let active = 0;
  let base = 0;
  let returned = 0;
  let orders = 0;
  let revenue = 0;

  for (const c of clients) {
    const inLast90 = c.visits.some((v) => v.at >= d90);
    const inPrev90 = c.visits.some((v) => v.at >= d180 && v.at < d90);
    if (inLast90) active++;
    if (inPrev90) {
      base++;
      if (inLast90) returned++;
    }
    for (const v of c.visits) {
      if (v.at < d90) continue;
      if (professionalId && !v.professionalIds.includes(professionalId)) continue;
      orders++;
      revenue += v.amount;
    }
  }

  return {
    activeClients: active,
    retentionBase: base,
    retentionReturned: returned,
    retentionRate: base > 0 ? returned / base : null,
    ticketOrders: orders,
    ticketRevenue: round2(revenue),
    ticketAverage: orders > 0 ? round2(revenue / orders) : 0,
  };
}

// -------------------------------------------------------------
// Listas
// -------------------------------------------------------------

export type AtRiskSort = "value" | "days" | "overdue";

/** Quanto o cliente está atrasado em relação ao próprio costume (1 = no prazo, 2 = o dobro). */
export function overdueRatio(c: CrmClient): number | null {
  return c.avgIntervalDays && c.avgIntervalDays > 0 ? c.daysSinceLast / c.avgIntervalDays : null;
}

export function listAtRisk(
  clients: CrmClient[],
  minDays: number,
  sort: AtRiskSort,
  opts: { hideContactedWithinDays?: number; now: number }
): CrmClient[] {
  const list = clients.filter((c) => {
    if (c.daysSinceLast < minDays) return false;
    if (c.nextAppointment) return false; // já tem horário marcado
    if (c.optedOut) return false; // pediu para não receber contato
    if (opts.hideContactedWithinDays && c.lastContact) {
      const age = (opts.now - new Date(c.lastContact.created_at).getTime()) / DAY_MS;
      if (age <= opts.hideContactedWithinDays) return false;
    }
    return true;
  });

  return list.sort((a, b) => {
    if (sort === "days") return b.daysSinceLast - a.daysSinceLast;
    if (sort === "overdue") {
      const ra = overdueRatio(a) ?? -1;
      const rb = overdueRatio(b) ?? -1;
      if (rb !== ra) return rb - ra;
      return b.totalSpent - a.totalSpent;
    }
    return b.totalSpent - a.totalSpent;
  });
}

export interface CrmVipRow {
  client: CrmClient;
  spent: number;
  visits: number;
  ticket: number;
}

export function listVips(clients: CrmClient[], windowDays: number, now: number, limit = 50): CrmVipRow[] {
  const from = now - windowDays * DAY_MS;
  return clients
    .map((client) => {
      const vs = client.visits.filter((v) => v.at >= from);
      const spent = round2(vs.reduce((s, v) => s + v.amount, 0));
      return { client, spent, visits: vs.length, ticket: vs.length ? round2(spent / vs.length) : 0 };
    })
    .filter((r) => r.visits > 0)
    .sort((a, b) => b.spent - a.spent || b.visits - a.visits)
    .slice(0, limit);
}

/** O cliente voltou (comanda fechada) depois deste contato? Retorna a data da visita ou null. */
export function returnedAfter(client: CrmClient | undefined, contactAtIso: string): number | null {
  if (!client) return null;
  const t = new Date(contactAtIso).getTime();
  const v = client.visits.find((x) => x.at > t);
  return v ? v.at : null;
}

// -------------------------------------------------------------
// Retorno previsto por serviço (migration 049)
// -------------------------------------------------------------
//   fixed → ritmo próprio do cliente se existir; senão o ciclo do salão
//   auto  → só o ritmo próprio do cliente (sem ritmo = não acompanha)
//   off   → nunca acompanha
// Ritmo próprio = 3+ vezes o mesmo serviço, com intervalos regulares.
// Um serviço da mesma categoria feito depois conta como retorno
// (ex.: alternar "Manicure" e "Mão + pé").

export type ReturnMode = "auto" | "fixed" | "off";

export interface CrmServiceRow {
  id: string;
  name: string;
  category?: string | null;
  return_mode?: ReturnMode | null;
  return_cycle_days?: number | null;
}

/** Mínimo de vezes que o cliente fez o serviço para ter "ritmo próprio". */
export const RETURN_MIN_OCCURRENCES = 3;
/** Variação máxima dos intervalos (desvio-padrão / média) para o ritmo ser considerado regular. */
export const RETURN_MAX_VARIATION = 0.5;

export interface ReturnForecast {
  serviceId: string;
  serviceName: string;
  category: string | null;
  cycleDays: number;
  source: "client" | "salon"; // ritmo do cliente ou ciclo do salão
  lastDoneAt: number; // última vez que fez este serviço
  baseAt: number; // a partir de quando conta (pode ser outro serviço da mesma categoria)
  renewedBy: string | null; // nome do serviço da mesma categoria que renovou o prazo
  dueAt: number;
  daysUntilDue: number; // negativo = vencido há N dias
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

/**
 * Ritmo próprio do cliente para uma lista de datas (ms, ordenadas).
 * Null se tiver menos de 3 vezes ou se os intervalos forem irregulares.
 */
export function personalRhythmDays(dates: number[]): number | null {
  if (dates.length < RETURN_MIN_OCCURRENCES) return null;
  const intervals: number[] = [];
  for (let i = 1; i < dates.length; i++) {
    const d = (dates[i] - dates[i - 1]) / DAY_MS;
    if (d >= 1) intervals.push(d); // mesmo dia não conta como intervalo
  }
  if (intervals.length < RETURN_MIN_OCCURRENCES - 1) return null;
  const mean = intervals.reduce((s, x) => s + x, 0) / intervals.length;
  const sd = Math.sqrt(intervals.reduce((s, x) => s + (x - mean) ** 2, 0) / intervals.length);
  if (mean <= 0 || sd / mean > RETURN_MAX_VARIATION) return null;
  return Math.max(1, Math.round(median(intervals)));
}

/** Retornos previstos de um cliente, do mais urgente para o menos urgente. */
export function computeReturnForecasts(
  client: Pick<CrmClient, "visits">,
  servicesById: Map<string, CrmServiceRow>,
  now: number
): ReturnForecast[] {
  // Datas (dia da visita) por serviço e última data por categoria
  const datesByService = new Map<string, number[]>();
  const lastByCategory = new Map<string, { at: number; name: string }>();
  for (const v of client.visits) {
    const seen = new Set<string>();
    for (const ref of v.serviceRefs || []) {
      if (!ref.id || seen.has(ref.id)) continue;
      seen.add(ref.id);
      const svc = servicesById.get(ref.id);
      const list = datesByService.get(ref.id) || [];
      list.push(v.at);
      datesByService.set(ref.id, list);
      const cat = svc?.category?.trim();
      if (cat) {
        const prev = lastByCategory.get(cat);
        if (!prev || v.at >= prev.at) lastByCategory.set(cat, { at: v.at, name: svc?.name || ref.name });
      }
    }
  }

  const out: ReturnForecast[] = [];
  datesByService.forEach((dates, serviceId) => {
    const svc = servicesById.get(serviceId);
    if (!svc) return; // serviço apagado
    const mode: ReturnMode = svc.return_mode || "auto";
    if (mode === "off") return;

    dates.sort((a, b) => a - b);
    const rhythm = personalRhythmDays(dates);
    let cycleDays: number | null = null;
    let source: ReturnForecast["source"] = "client";
    if (rhythm) {
      cycleDays = rhythm;
    } else if (mode === "fixed" && svc.return_cycle_days && svc.return_cycle_days > 0) {
      cycleDays = svc.return_cycle_days;
      source = "salon";
    }
    if (!cycleDays) return;

    const lastDoneAt = dates[dates.length - 1];
    const cat = svc.category?.trim() || null;
    const catLast = cat ? lastByCategory.get(cat) : undefined;
    const renewed = catLast && catLast.at > lastDoneAt ? catLast : null;
    const baseAt = renewed ? renewed.at : lastDoneAt;
    const dueAt = baseAt + cycleDays * DAY_MS;

    out.push({
      serviceId,
      serviceName: svc.name,
      category: cat,
      cycleDays,
      source,
      lastDoneAt,
      baseAt,
      renewedBy: renewed ? renewed.name : null,
      dueAt,
      daysUntilDue: Math.floor((dueAt - now) / DAY_MS),
    });
  });

  return out.sort((a, b) => a.dueAt - b.dueAt);
}

export interface CrmReturnRow {
  client: CrmClient;
  due: ReturnForecast[]; // serviços dentro da janela, do mais urgente para o menos
}

/** Vencidos há mais tempo que isso viram assunto da aba "Em Risco". */
export function returnStaleLimitDays(cycleDays: number): number {
  return Math.max(60, cycleDays * 2);
}

/**
 * Clientes com retorno vencido ou vencendo nos próximos `withinDays` dias
 * (0 = só os vencidos). Fora: quem já tem horário marcado e quem pediu para não ser contatado.
 */
export function listReturns(
  clients: CrmClient[],
  servicesById: Map<string, CrmServiceRow>,
  opts: { now: number; withinDays: number; hideContactedWithinDays?: number }
): CrmReturnRow[] {
  const rows: CrmReturnRow[] = [];
  for (const client of clients) {
    if (client.nextAppointment || client.optedOut) continue;
    if (opts.hideContactedWithinDays && client.lastContact) {
      const age = (opts.now - new Date(client.lastContact.created_at).getTime()) / DAY_MS;
      if (age <= opts.hideContactedWithinDays) continue;
    }
    const due = computeReturnForecasts(client, servicesById, opts.now).filter((f) => {
      if (f.daysUntilDue < 0) return -f.daysUntilDue <= returnStaleLimitDays(f.cycleDays);
      return opts.withinDays > 0 && f.daysUntilDue <= opts.withinDays;
    });
    if (due.length) rows.push({ client, due });
  }
  return rows.sort((a, b) => a.due[0].dueAt - b.due[0].dueAt || b.client.totalSpent - a.client.totalSpent);
}

/** "Manicure", "Manicure e Escova", "Manicure, Escova e Hidratação" */
export function joinServiceNames(names: string[]): string {
  const u = Array.from(new Set(names.filter(Boolean)));
  if (u.length <= 1) return u[0] || "";
  return `${u.slice(0, -1).join(", ")} e ${u[u.length - 1]}`;
}

// -------------------------------------------------------------
// WhatsApp
// -------------------------------------------------------------

export const DEFAULT_TEMPLATES = {
  at_risk:
    "Oi {nome}, tudo bem? Aqui é do {salao} 💜 Sentimos sua falta! Que tal agendar seu próximo horário? É só escolher o melhor dia por aqui: {link}",
  vip:
    "Oi {nome}! Aqui é do {salao}. Você é uma das nossas clientes especiais e queremos agradecer pela confiança 💜 Quando quiser, seu próximo horário está a um clique: {link}",
  return:
    "Oi {nome}, tudo bem? Aqui é do {salao} 💜 Já está chegando a hora de {servico}! Quer garantir seu horário? É só escolher o melhor dia por aqui: {link}",
};

export type CrmTemplates = typeof DEFAULT_TEMPLATES;

export function firstName(name: string): string {
  const n = (name || "").trim().split(/\s+/)[0] || "";
  return n ? n.charAt(0).toUpperCase() + n.slice(1).toLowerCase() : "";
}

export function renderTemplate(
  template: string,
  vars: { nome: string; salao: string; link: string; profissional?: string; servico?: string }
): string {
  return template
    .replace(/\{nome\}/g, vars.nome)
    .replace(/\{salao\}/g, vars.salao)
    .replace(/\{link\}/g, vars.link)
    .replace(/\{profissional\}/g, vars.profissional || "")
    .replace(/\{servico\}/g, vars.servico || "seu próximo atendimento");
}

/** Link wa.me com DDI 55 quando o número vier só com DDD. Null se o telefone for inválido. */
export function whatsappUrl(phone: string | null | undefined, text: string): string | null {
  const pk = phoneKey(phone);
  if (!pk) return null;
  const intl = pk.length === 10 || pk.length === 11 ? `55${pk}` : pk;
  return `https://wa.me/${intl}?text=${encodeURIComponent(text)}`;
}

export function formatPhoneBR(phone?: string | null): string {
  const pk = phoneKey(phone);
  if (!pk) return phone || "";
  if (pk.length === 11) return `(${pk.slice(0, 2)}) ${pk.slice(2, 7)}-${pk.slice(7)}`;
  if (pk.length === 10) return `(${pk.slice(0, 2)}) ${pk.slice(2, 6)}-${pk.slice(6)}`;
  return pk;
}

/**
 * Link da página de agendamento já preenchido com o cliente (modo balcão:
 * a página não "lembra" o telefone do cliente neste navegador).
 */
export function assistedBookingUrl(
  bookingLink: string,
  client: Pick<CrmClient, "name" | "phone" | "favoriteProfessionalId">,
  serviceId?: string | null
): string {
  const params = new URLSearchParams({ balcao: "1" });
  const pk = phoneKey(client.phone);
  if (pk) params.set("tel", pk);
  if (client.name) params.set("nome", client.name);
  if (client.favoriteProfessionalId) params.set("prof", client.favoriteProfessionalId);
  if (serviceId) params.set("serv", serviceId);
  return `${bookingLink}?${params.toString()}`;
}
