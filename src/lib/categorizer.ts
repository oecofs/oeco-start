/**
 * Oeco Start — Limpeza de descrições bancárias
 *
 * Remove ruídos de extrato (PIX, TED, datas, IDs) para comparar descrições.
 */


// Termos comuns de ruído bancário a serem ignorados na comparação
const BANK_NOISE_TERMS = [
  "pix enviado",
  "pix recebido",
  "pix transf",
  "pix qrcode",
  "pix",
  "ted enviada",
  "ted recebida",
  "ted",
  "doc enviado",
  "doc recebido",
  "doc",
  "pagto",
  "pagamento",
  "pgto",
  "debito automatico",
  "deb aut",
  "debito",
  "credito",
  "compra cartao",
  "compra debito",
  "autorizacao",
  "aut",
  "transf",
  "transferencia",
  "lancamento",
  "tarifa",
  "tar",
];

/**
 * Normaliza e limpa a descrição bancária apenas em memória para análise
 * (Não altera o texto original gravado no banco de dados)
 */
export function cleanBankDescription(raw: string): string {
  if (!raw) return "";

  let cleaned = raw.toLowerCase();

  // 1. Remove termos de ruído bancário comuns
  for (const term of BANK_NOISE_TERMS) {
    cleaned = cleaned.replace(new RegExp(`\\b${term}\\b`, "gi"), " ");
  }

  // 2. Remove datas (DD/MM, DD/MM/YYYY, DD-MM-YYYY)
  cleaned = cleaned.replace(/\b\d{1,2}[\/\-\.]\d{1,2}([\/\-\.]\d{2,4})?\b/g, " ");

  // 3. Remove sequências numéricas longas (IDs de transação, agências/contas, FITIDs)
  cleaned = cleaned.replace(/\b\d{4,}\b/g, " ");

  // 4. Remove caracteres especiais e pontuações
  cleaned = cleaned.replace(/[^a-zA-Z0-9áàâãéèêíïóôõöúçñ\s]/gi, " ");

  // 5. Remove espaços duplicados
  cleaned = cleaned.replace(/\s+/g, " ").trim();

  return cleaned;
}
