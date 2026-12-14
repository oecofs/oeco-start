// Marca cada busca com um número; só a mais recente pode atualizar a tela.
// Evita que a resposta lenta de um mês/período antigo sobrescreva a do atual.
export function createLatestRequest() {
  let current = 0;
  return {
    next: () => ++current,
    isLatest: (id: number) => id === current,
  };
}
