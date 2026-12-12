"use client";

import React, { useMemo, useState } from "react";
import { BeautyProfessional } from "@/types/beauty";
import {
  CrmClient,
  CrmContactRow,
  CrmNoteRow,
  CrmOutcome,
  CrmOutcomeRow,
  ReturnForecast,
  formatPhoneBR,
  returnedAfter,
  whatsappUrl,
} from "@/lib/beauty/crm";
import { formatBRL } from "@/lib/beauty/commission";
import CrmOutcomeButtons, { OutcomeBadge } from "./CrmOutcomeButtons";

interface CrmClientDrawerProps {
  client: CrmClient;
  profById: Map<string, BeautyProfessional>;
  registeredNotes?: string | null;
  contacts: CrmContactRow[];
  outcomes: CrmOutcomeRow[];
  notes: CrmNoteRow[];
  /** Retornos previstos por serviço (do mais urgente para o menos) */
  forecasts: ReturnForecast[];
  /** Migration 046 rodada (resultados e observações disponíveis) */
  followupAvailable: boolean;
  busy: boolean;
  onClose: () => void;
  onWhatsApp: () => void;
  onSchedule: (serviceId?: string) => void;
  onAddNote: (text: string) => Promise<boolean>;
  onOutcome: (outcome: CrmOutcome, contact: CrmContactRow | null) => void;
}

function fmtDate(ms: number | string) {
  return new Date(ms).toLocaleDateString("pt-BR");
}

function fmtDateTime(iso: string) {
  return new Date(iso).toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

const REASON_LABELS: Record<CrmContactRow["reason"], string> = {
  at_risk: "em risco",
  vip: "VIP",
  return: "retorno",
  other: "outro",
};

type TimelineItem =
  | { kind: "contact"; at: string; row: CrmContactRow }
  | { kind: "outcome"; at: string; row: CrmOutcomeRow };

export default function CrmClientDrawer({
  client,
  profById,
  registeredNotes,
  contacts,
  outcomes,
  notes,
  forecasts,
  followupAvailable,
  busy,
  onClose,
  onWhatsApp,
  onSchedule,
  onAddNote,
  onOutcome,
}: CrmClientDrawerProps) {
  const [noteText, setNoteText] = useState("");
  const [savingNote, setSavingNote] = useState(false);

  const profName = (id: string | null | undefined) => (id ? profById.get(id)?.name || "—" : "—");
  const hasPhone = !!whatsappUrl(client.phone, "");

  const outcomeByContact = useMemo(() => {
    const m = new Map<string, CrmOutcomeRow>();
    for (const r of outcomes) {
      if (!r.contact_id) continue;
      const prev = m.get(r.contact_id);
      if (!prev || r.created_at > prev.created_at) m.set(r.contact_id, r);
    }
    return m;
  }, [outcomes]);

  const timeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [
      ...contacts.map((row) => ({ kind: "contact" as const, at: row.created_at, row })),
      // Resultados ligados a um contato aparecem dentro do contato; os demais (ex.: "não contatar") ficam soltos
      ...outcomes
        .filter((row) => !row.contact_id || !contacts.some((c) => c.id === row.contact_id))
        .map((row) => ({ kind: "outcome" as const, at: row.created_at, row })),
    ];
    return items.sort((a, b) => (a.at < b.at ? 1 : -1));
  }, [contacts, outcomes]);

  const visitsDesc = useMemo(() => [...client.visits].reverse(), [client.visits]);
  const ticket = client.visitCount > 0 ? client.totalSpent / client.visitCount : 0;

  const stats = [
    { label: "Visitas", value: String(client.visitCount) },
    { label: "Gasto total", value: formatBRL(client.totalSpent) },
    { label: "Ticket médio", value: formatBRL(ticket) },
    { label: "Última visita", value: `${fmtDate(client.lastVisit)} (há ${client.daysSinceLast}d)` },
    { label: "Costuma voltar", value: client.avgIntervalDays ? `a cada ~${client.avgIntervalDays} dias` : "só 1 visita" },
    {
      label: "Próximo horário",
      value: client.nextAppointment
        ? new Date(client.nextAppointment).toLocaleString("pt-BR", {
            day: "2-digit",
            month: "2-digit",
            hour: "2-digit",
            minute: "2-digit",
          })
        : "—",
    },
    { label: "Favorito(a)", value: profName(client.favoriteProfessionalId) },
    { label: "Cliente desde", value: fmtDate(client.firstVisit) },
  ];

  async function handleSaveNote() {
    const text = noteText.trim();
    if (!text) return;
    setSavingNote(true);
    const ok = await onAddNote(text);
    setSavingNote(false);
    if (ok) setNoteText("");
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs" onClick={onClose}>
      <aside
        className="w-full max-w-xl h-full bg-white shadow-2xl flex flex-col animate-in slide-in-from-right duration-200"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabeçalho */}
        <div className="p-4 sm:p-5 border-b border-gray-100 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-gray-900 truncate">{client.name}</h2>
            <p className="text-xs text-gray-500 font-mono">
              {client.phone ? formatPhoneBR(client.phone) : "sem telefone"}
              {!client.customerId && (
                <span className="ml-2 font-sans text-[10px] font-bold text-amber-700 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded-full">
                  sem cadastro
                </span>
              )}
            </p>
            {client.optedOut && (
              <span className="inline-block mt-1.5 text-[11px] font-bold text-rose-700 bg-rose-50 border border-rose-200 px-2 py-0.5 rounded-full">
                🚫 Pediu para não receber contato
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-lg font-bold p-1 rounded-lg cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-5">
          {/* Ações */}
          <div className="flex flex-wrap gap-2">
            {hasPhone && !client.optedOut && (
              <button
                type="button"
                onClick={onWhatsApp}
                disabled={busy}
                className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-2xs cursor-pointer disabled:opacity-60"
              >
                💬 WhatsApp
              </button>
            )}
            <button
              type="button"
              onClick={() => onSchedule()}
              className="bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold px-3.5 py-2 rounded-xl shadow-2xs cursor-pointer"
            >
              📅 Agendar
            </button>
            {followupAvailable &&
              (client.optedOut ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onOutcome("opt_in", null)}
                  className="border border-gray-300 hover:bg-gray-50 text-gray-700 text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer disabled:opacity-60"
                >
                  🔔 Voltou a aceitar contato
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onOutcome("opt_out", null)}
                  className="border border-rose-200 hover:bg-rose-50 text-rose-700 text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer disabled:opacity-60"
                >
                  🚫 Não contatar
                </button>
              ))}
          </div>

          {/* Números */}
          <div className="grid grid-cols-2 gap-2">
            {stats.map((s) => (
              <div key={s.label} className="bg-slate-50 border border-gray-100 rounded-xl px-3 py-2">
                <span className="block text-[10px] font-semibold text-gray-500 uppercase tracking-wide">{s.label}</span>
                <span className="text-xs font-bold text-gray-900">{s.value}</span>
              </div>
            ))}
          </div>

          {/* Próximos retornos */}
          {forecasts.length > 0 && (
            <section className="space-y-2">
              <h3 className="text-xs font-bold text-gray-800">🔔 Próximos retornos</h3>
              <ul className="space-y-1.5">
                {forecasts.map((f) => {
                  const overdue = f.daysUntilDue < 0;
                  return (
                    <li
                      key={f.serviceId}
                      className="flex items-start justify-between gap-2 text-[11px] bg-slate-50 border border-gray-100 rounded-lg px-2.5 py-1.5"
                    >
                      <div className="leading-tight">
                        <strong className="text-gray-900">{f.serviceName}</strong>{" "}
                        <span
                          className={
                            overdue ? "font-bold text-rose-600" : f.daysUntilDue <= 7 ? "font-semibold text-amber-700" : "text-gray-600"
                          }
                        >
                          {overdue
                            ? `vencido há ${-f.daysUntilDue} dia(s)`
                            : f.daysUntilDue === 0
                              ? "vence hoje"
                              : `previsto para ${fmtDate(f.dueAt)}`}
                        </span>
                        <span className="block text-gray-400">
                          a cada {f.cycleDays} dias ({f.source === "client" ? "ritmo próprio" : "padrão do salão"})
                          {f.renewedBy ? ` • conta desde ${f.renewedBy} em ${fmtDate(f.baseAt)}` : ""}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onSchedule(f.serviceId)}
                        className="shrink-0 text-[11px] font-bold text-purple-700 hover:text-purple-900 cursor-pointer"
                        title="Abrir a agenda já com este serviço"
                      >
                        📅 Agendar
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          {/* Observações */}
          <section className="space-y-2">
            <h3 className="text-xs font-bold text-gray-800">📝 Observações</h3>
            {registeredNotes && (
              <p className="text-[11px] text-gray-600 bg-slate-50 border border-gray-200 rounded-lg p-2 whitespace-pre-wrap">
                <strong>Do cadastro:</strong> {registeredNotes}
              </p>
            )}
            {followupAvailable ? (
              <>
                <div className="flex gap-2">
                  <textarea
                    rows={2}
                    maxLength={1000}
                    value={noteText}
                    onChange={(e) => setNoteText(e.target.value)}
                    placeholder="Ex.: prefere sábado de manhã; alérgica a amônia"
                    className="flex-1 px-3 py-2 text-xs border border-gray-300 rounded-xl focus:ring-2 focus:ring-primary/20 focus:border-primary"
                  />
                  <button
                    type="button"
                    onClick={handleSaveNote}
                    disabled={savingNote || !noteText.trim()}
                    className="self-end bg-primary hover:bg-primary-dark text-white text-xs font-bold px-3.5 py-2 rounded-xl cursor-pointer disabled:opacity-50"
                  >
                    {savingNote ? "..." : "Salvar"}
                  </button>
                </div>
                {notes.length === 0 ? (
                  <p className="text-[11px] text-gray-400">Nenhuma observação ainda.</p>
                ) : (
                  <ul className="space-y-1.5">
                    {notes.map((n) => (
                      <li key={n.id} className="text-xs bg-amber-50/60 border border-amber-100 rounded-lg p-2">
                        <span className="whitespace-pre-wrap text-gray-800">{n.note}</span>
                        <span className="block text-[10px] text-gray-400 mt-0.5">
                          {fmtDateTime(n.created_at)}
                          {n.created_by_label ? ` • ${n.created_by_label}` : ""}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="text-[10px] text-gray-400">
                  Observações ficam registradas com autor e data e não podem ser apagadas.
                </p>
              </>
            ) : (
              <p className="text-[11px] text-amber-700">Rode a migration 046 para registrar observações.</p>
            )}
          </section>

          {/* Contatos */}
          <section className="space-y-2">
            <h3 className="text-xs font-bold text-gray-800">📞 Contatos e resultados</h3>
            {timeline.length === 0 ? (
              <p className="text-[11px] text-gray-400">Nenhum contato registrado nos últimos 12 meses.</p>
            ) : (
              <ul className="space-y-1.5">
                {timeline.map((item) => {
                  if (item.kind === "outcome") {
                    const r = item.row;
                    return (
                      <li key={`o-${r.id}`} className="text-xs border border-gray-100 rounded-lg p-2">
                        <OutcomeBadge outcome={r.outcome} />
                        <span className="block text-[10px] text-gray-400 mt-0.5">
                          {fmtDateTime(r.created_at)}
                          {r.created_by_label ? ` • ${r.created_by_label}` : ""}
                        </span>
                      </li>
                    );
                  }
                  const c = item.row;
                  const result = outcomeByContact.get(c.id);
                  const back = returnedAfter(client, c.created_at);
                  return (
                    <li key={`c-${c.id}`} className="text-xs border border-gray-100 rounded-lg p-2 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-gray-800">
                          💬 WhatsApp ({REASON_LABELS[c.reason]})
                        </span>
                        {back && <span className="text-[11px] text-emerald-700 font-semibold">✓ voltou em {fmtDate(back)}</span>}
                      </div>
                      <span className="block text-[10px] text-gray-400">
                        {fmtDateTime(c.created_at)}
                        {c.contacted_by_label ? ` • ${c.contacted_by_label}` : ""}
                      </span>
                      {c.message && (
                        <p className="text-[11px] text-gray-500 italic whitespace-pre-wrap line-clamp-3">“{c.message}”</p>
                      )}
                      {result ? (
                        <div>
                          <OutcomeBadge outcome={result.outcome} by={result.created_by_label} />
                          <span className="text-[10px] text-gray-400">
                            {" "}
                            • {fmtDateTime(result.created_at)}
                            {result.created_by_label ? ` • ${result.created_by_label}` : ""}
                          </span>
                        </div>
                      ) : (
                        followupAvailable && <CrmOutcomeButtons disabled={busy} onPick={(o) => onOutcome(o, c)} />
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Visitas */}
          <section className="space-y-2">
            <h3 className="text-xs font-bold text-gray-800">✂️ Histórico de visitas</h3>
            <ul className="divide-y divide-gray-100 border border-gray-100 rounded-xl">
              {visitsDesc.map((v) => (
                <li key={v.orderId} className="px-3 py-2 flex items-start justify-between gap-3 text-xs">
                  <div className="min-w-0">
                    <span className="font-semibold text-gray-800">{fmtDate(v.at)}</span>
                    <span className="block text-[11px] text-gray-500 truncate">
                      {v.services.length ? v.services.join(", ") : "—"}
                    </span>
                    {v.professionalIds.length > 0 && (
                      <span className="block text-[10px] text-gray-400">
                        com {v.professionalIds.map((id) => profName(id)).join(", ")}
                      </span>
                    )}
                  </div>
                  <span className="font-bold text-gray-900 whitespace-nowrap">{formatBRL(v.amount)}</span>
                </li>
              ))}
            </ul>
            <p className="text-[10px] text-gray-400">Comandas fechadas dos últimos 2 anos.</p>
          </section>
        </div>
      </aside>
    </div>
  );
}

