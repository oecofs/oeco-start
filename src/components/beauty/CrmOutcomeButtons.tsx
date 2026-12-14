"use client";

import React from "react";
import { CrmOutcome, OUTCOME_LABELS } from "@/lib/beauty/crm";

const CONTACT_OUTCOMES: CrmOutcome[] = ["scheduled", "replied", "no_answer", "opt_out"];

/** Botões rápidos "Como foi o contato?" — cada clique vira um registro novo (imutável). */
export default function CrmOutcomeButtons({
  onPick,
  disabled,
}: {
  onPick: (outcome: CrmOutcome) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-1 flex-wrap">
      <span className="text-[10px] text-gray-400 font-semibold mr-0.5">Como foi?</span>
      {CONTACT_OUTCOMES.map((o) => (
        <button
          key={o}
          type="button"
          disabled={disabled}
          title={OUTCOME_LABELS[o].label}
          onClick={(e) => {
            e.stopPropagation();
            onPick(o);
          }}
          className="w-7 h-7 rounded-lg border border-gray-200 bg-white hover:bg-gray-50 hover:border-gray-300 text-sm leading-none cursor-pointer disabled:opacity-50"
        >
          {OUTCOME_LABELS[o].icon}
        </button>
      ))}
    </div>
  );
}

export function OutcomeBadge({ outcome, by }: { outcome: CrmOutcome; by?: string | null }) {
  const color =
    outcome === "scheduled"
      ? "text-emerald-700"
      : outcome === "opt_out"
      ? "text-rose-700"
      : outcome === "replied"
      ? "text-sky-700"
      : "text-gray-500";
  return (
    <span className={`text-[11px] font-semibold ${color}`} title={by ? `Registrado por ${by}` : undefined}>
      {OUTCOME_LABELS[outcome].icon} {OUTCOME_LABELS[outcome].short}
    </span>
  );
}
