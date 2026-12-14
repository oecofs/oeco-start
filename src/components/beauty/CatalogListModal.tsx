"use client";

import React from "react";
import { BeautyProfessional, BeautyService } from "@/types/beauty";

type CatalogKind = "services" | "professionals";

interface CatalogListModalProps {
  kind: CatalogKind | null; // null = fechado
  onClose: () => void;
  services: BeautyService[];
  professionals: BeautyProfessional[];
  onNew: (kind: CatalogKind) => void;
  onEditService: (service: BeautyService) => void;
  onEditProfessional: (professional: BeautyProfessional) => void;
}

export default function CatalogListModal({
  kind,
  onClose,
  services,
  professionals,
  onNew,
  onEditService,
  onEditProfessional,
}: CatalogListModalProps) {
  if (!kind) return null;

  const isServices = kind === "services";
  const count = isServices ? services.length : professionals.length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-lg w-full shadow-2xl border border-gray-100 flex flex-col my-auto max-h-[88vh] animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-50 text-purple-700 flex items-center justify-center text-lg">
              {isServices ? "✨" : "👥"}
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">
                {isServices ? "Procedimentos" : "Profissionais Parceiros"} ({count})
              </h2>
              <p className="text-xs text-gray-500">
                {isServices
                  ? "Preço, duração, comissão e ficha técnica de insumos"
                  : "Expediente, comissão, chave Pix e regras de desconto"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-gray-400 hover:text-gray-600 text-lg font-bold p-1 rounded-lg cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Lista */}
        <div className="overflow-y-auto flex-1 divide-y divide-gray-100">
          {count === 0 ? (
            <div className="p-8 text-center text-xs text-gray-500">
              {isServices ? "Nenhum procedimento cadastrado ainda." : "Nenhum profissional cadastrado ainda."}
            </div>
          ) : isServices ? (
            services.map((s) => (
              <div key={s.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/60">
                <div className="min-w-0">
                  <strong className="block text-xs font-bold text-gray-900 truncate">{s.name}</strong>
                  <span className="text-[11px] text-gray-500">
                    {s.category || "Sem categoria"} • {s.duration_minutes} min • R$ {Number(s.price).toFixed(2)}
                    {s.default_commission_pct != null && ` • Comissão ${s.default_commission_pct}%`}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onEditService(s)}
                  className="shrink-0 border border-gray-200 hover:bg-gray-50 text-gray-700 text-[11px] font-bold px-3 py-1.5 rounded-xl cursor-pointer"
                >
                  ✏️ Editar
                </button>
              </div>
            ))
          ) : (
            professionals.map((p) => (
              <div key={p.id} className="p-3.5 flex items-center justify-between gap-3 hover:bg-slate-50/60">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: p.color }} />
                  <div className="min-w-0">
                    <strong className="block text-xs font-bold text-gray-900 truncate">{p.name}</strong>
                    <span className="text-[11px] text-gray-500">
                      Comissão {Number(p.default_commission_pct)}%
                      {p.deduct_card_fee && " • desconta taxa"}
                      {p.deduct_product_cost && " • desconta insumos"}
                      {!p.pix_key && " • sem chave Pix"}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onEditProfessional(p)}
                  className="shrink-0 border border-gray-200 hover:bg-gray-50 text-gray-700 text-[11px] font-bold px-3 py-1.5 rounded-xl cursor-pointer"
                >
                  ✏️ Editar
                </button>
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="p-4 border-t border-gray-100 flex justify-end">
          <button
            type="button"
            onClick={() => onNew(kind)}
            className="bg-primary hover:bg-primary-dark text-white text-xs font-bold px-4 py-2.5 rounded-xl shadow-xs transition-all cursor-pointer"
          >
            ➕ {isServices ? "Novo Procedimento" : "Novo Profissional"}
          </button>
        </div>
      </div>
    </div>
  );
}
