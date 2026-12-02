"use client";

import React, { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { InventoryCategory } from "@/types/inventory";

interface CategoryManagerModalProps {
  isOpen: boolean;
  onClose: () => void;
  categories: InventoryCategory[];
  companyId: string;
  onCategorySaved: () => void;
}

export default function CategoryManagerModal({
  isOpen,
  onClose,
  categories,
  companyId,
  onCategorySaved,
}: CategoryManagerModalProps) {
  const supabase = createClient();
  const [newCategoryName, setNewCategoryName] = useState("");
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingName, setEditingName] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!isOpen) return null;

  async function handleAddCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCategoryName.trim()) return;

    setSaving(true);
    setError(null);
    try {
      const { error: insertError } = await supabase
        .from("inventory_categories")
        .insert({
          company_id: companyId,
          name: newCategoryName.trim(),
        });

      if (insertError) throw insertError;

      setNewCategoryName("");
      onCategorySaved();
    } catch (err: any) {
      setError(err?.message || "Erro ao criar categoria.");
    } finally {
      setSaving(false);
    }
  }

  async function handleUpdateCategory(id: string) {
    if (!editingName.trim()) return;
    setSaving(true);
    setError(null);
    try {
      const { error: updateError } = await supabase
        .from("inventory_categories")
        .update({ name: editingName.trim() })
        .eq("id", id)
        .eq("company_id", companyId);

      if (updateError) throw updateError;

      setEditingId(null);
      setEditingName("");
      onCategorySaved();
    } catch (err: any) {
      setError(err?.message || "Erro ao atualizar categoria.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDeleteCategory(cat: InventoryCategory) {
    if (!confirm(`Deseja realmente excluir a categoria "${cat.name}"?`)) return;

    setSaving(true);
    setError(null);
    try {
      const { error: deleteError } = await supabase
        .from("inventory_categories")
        .delete()
        .eq("id", cat.id)
        .eq("company_id", companyId);

      if (deleteError) throw deleteError;

      onCategorySaved();
    } catch (err: any) {
      setError(err?.message || "Erro ao excluir categoria.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs overflow-y-auto">
      <div className="bg-white rounded-2xl max-w-md w-full shadow-2xl border border-gray-100 flex flex-col my-auto animate-in fade-in zoom-in-95 duration-150 overflow-hidden">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b border-gray-100 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-primary/10 text-primary flex items-center justify-center text-lg">
              🏷️
            </div>
            <div>
              <h2 className="text-base font-bold text-gray-900">Categorias de Estoque</h2>
              <p className="text-xs text-gray-500">
                Organize seus insumos e mercadorias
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

        {error && (
          <div className="mx-4 mt-3 p-3 rounded-xl bg-red-50 border border-red-200 text-xs text-red-700">
            {error}
          </div>
        )}

        {/* Form para adicionar nova */}
        <form onSubmit={handleAddCategory} className="p-4 border-b border-gray-100 bg-slate-50/70">
          <label className="block text-xs font-bold text-gray-700 mb-1">
            Nova Categoria
          </label>
          <div className="flex gap-2">
            <input
              type="text"
              required
              value={newCategoryName}
              onChange={(e) => setNewCategoryName(e.target.value)}
              placeholder="Ex: Shampoos, Químicos, Descartáveis, EPIs..."
              className="flex-1 px-3 py-2 text-xs border border-gray-300 rounded-xl bg-white focus:ring-2 focus:ring-primary/20 focus:border-primary shadow-2xs"
            />
            <button
              type="submit"
              disabled={saving || !newCategoryName.trim()}
              className="px-4 py-2 bg-primary hover:bg-primary-dark text-white text-xs font-bold rounded-xl shadow-xs transition-all disabled:opacity-50 cursor-pointer shrink-0"
            >
              Adicionar
            </button>
          </div>
        </form>

        {/* Lista de categorias existentes */}
        <div className="max-h-64 overflow-y-auto p-4 divide-y divide-gray-100 space-y-1">
          {categories.length === 0 ? (
            <div className="py-8 text-center text-gray-400 text-xs">
              Nenhuma categoria cadastrada ainda.
            </div>
          ) : (
            categories.map((cat) => (
              <div
                key={cat.id}
                className="py-2 flex items-center justify-between gap-2 text-xs"
              >
                {editingId === cat.id ? (
                  <div className="flex items-center gap-2 flex-1">
                    <input
                      type="text"
                      value={editingName}
                      onChange={(e) => setEditingName(e.target.value)}
                      className="flex-1 px-2.5 py-1 text-xs border border-primary rounded-lg focus:outline-none"
                    />
                    <button
                      type="button"
                      onClick={() => handleUpdateCategory(cat.id)}
                      className="px-2 py-1 bg-emerald-600 text-white font-bold rounded-lg text-[11px]"
                    >
                      Salvar
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingId(null)}
                      className="px-2 py-1 text-gray-500 hover:text-gray-800 text-[11px]"
                    >
                      Cancelar
                    </button>
                  </div>
                ) : (
                  <>
                    <span className="font-semibold text-gray-800">{cat.name}</span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(cat.id);
                          setEditingName(cat.name);
                        }}
                        className="px-2 py-1 text-[11px] font-semibold text-gray-600 hover:bg-gray-100 rounded-lg cursor-pointer"
                      >
                        ✏️
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteCategory(cat)}
                        className="px-2 py-1 text-[11px] font-semibold text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                      >
                        🗑️
                      </button>
                    </div>
                  </>
                )}
              </div>
            ))
          )}
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-gray-100 bg-gray-50/90 text-right">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-semibold text-gray-600 hover:text-gray-900 border border-gray-200 rounded-xl cursor-pointer"
          >
            Concluir
          </button>
        </div>
      </div>
    </div>
  );
}

