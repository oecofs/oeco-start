export type CategoryNode = { id: string; parent_id: string | null };

/**
 * Uma transação é "Conciliada" quando:
 * - é transferência interna, ou
 * - tem categoria que existe na lista e é folha (nenhuma categoria tem ela como pai).
 * Sem categoria, categoria desconhecida ou categoria-pai → pendente.
 */
export function isReconciled(
  trx: { category_id: string | null; is_internal_transfer?: boolean | null },
  categories: CategoryNode[],
): boolean {
  if (trx.is_internal_transfer) return true;
  if (!trx.category_id) return false;

  const exists = categories.some((c) => c.id === trx.category_id);
  if (!exists) return false;

  const hasChildren = categories.some((c) => c.parent_id === trx.category_id);
  return !hasChildren;
}
