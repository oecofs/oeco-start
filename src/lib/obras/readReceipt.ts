// Leitura de nota fiscal / recibo de obra pela IA do Google (Gemini).
// Tenta um segundo modelo se o primeiro falhar (ex.: sobrecarga) e devolve
// o motivo real do erro, em vez de fingir que deu certo.

const MODELS = ["gemini-3.5-flash", "gemini-3.5-flash-lite"];

const PROMPT = `Você é um leitor especialista em Notas Fiscais (NFC-e, DANFE), Recibos de Material de Construção e Comprovantes Pix/Bancários do Brasil.
Analise este documento/recibo (foto ou PDF) e retorne ESTRITAMENTE um objeto JSON válido (sem blocos markdown adicionais) com os seguintes campos:
{
  "valor": <número decimal do valor total, ex: 1540.50>,
  "data": "<data da compra no formato YYYY-MM-DD, ou null se ilegível>",
  "fornecedor": "<nome/razão social ou fantasia da loja/fornecedor>",
  "cnpj": "<CNPJ do fornecedor se visível, ou null>",
  "descricao": "<resumo breve do que foi comprado ou serviço prestado, ex: Cimento, Areia e Tubos>",
  "forma_pagamento": "<pix, boleto, cartao_credito, cartao_debito, dinheiro ou outro>",
  "categoria_sugerida": "<Material Básico, Hidráulica, Elétrica, Mão de Obra, Acabamento, Ferramentas, Locação de Equipamentos ou Outros>"
}
Se algum campo não estiver claro, faça a melhor inferência possível ou deixe null.`;

export type ReadReceiptResult = { ok: true; data: any } | { ok: false; error: string };

export async function readReceiptWithGemini(
  apiKey: string,
  base64Data: string,
  mimeType: string,
  fetchFn: typeof fetch = fetch
): Promise<ReadReceiptResult> {
  let lastError = "A IA não respondeu.";

  for (const model of MODELS) {
    try {
      const res = await fetchFn(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(25000),
          body: JSON.stringify({
            contents: [{ parts: [{ text: PROMPT }, { inlineData: { mimeType, data: base64Data } }] }],
            generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
          }),
        }
      );

      if (!res.ok) {
        const body = await res.text();
        try {
          lastError = JSON.parse(body)?.error?.message || body;
        } catch {
          lastError = body || `Erro ${res.status} da IA.`;
        }
        console.warn(`Leitura de NF: modelo ${model} falhou (${res.status}):`, lastError);
        continue;
      }

      const json = await res.json();
      const rawText = json?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        lastError = "A IA não devolveu nenhum dado para este arquivo.";
        console.warn(`Leitura de NF: modelo ${model} respondeu sem texto:`, JSON.stringify(json).slice(0, 500));
        continue;
      }
      return { ok: true, data: JSON.parse(rawText) };
    } catch (err: any) {
      lastError = err?.message || "Erro de conexão com a IA.";
      console.warn(`Leitura de NF: erro com o modelo ${model}:`, lastError);
    }
  }

  return { ok: false, error: lastError };
}
