// Compara os itens que a tela mostra com os itens que estão no banco agora.
// Verdadeiro se alguém lançou, removeu ou alterou o valor de um item
// (ex.: o profissional mexeu na comanda enquanto a recepção fechava).
type ItemSnapshot = { id: string; subtotal: number | string | null };

export function orderItemsChanged(shown: ItemSnapshot[], fresh: ItemSnapshot[]): boolean {
  if (shown.length !== fresh.length) return true;
  const shownById = new Map(shown.map((i) => [i.id, Number(i.subtotal || 0)]));
  return fresh.some(
    (i) => !shownById.has(i.id) || Math.abs(shownById.get(i.id)! - Number(i.subtotal || 0)) > 0.001
  );
}
