import { describe, it, expect, vi } from "vitest";
import { readReceiptWithGemini } from "../obras/readReceipt";

function okResponse(json: unknown) {
  return {
    ok: true,
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(json) }] } }] }),
    text: async () => "",
  };
}

function errorResponse(status: number, message: string) {
  return {
    ok: false,
    status,
    json: async () => ({ error: { message } }),
    text: async () => JSON.stringify({ error: { message } }),
  };
}

describe("readReceiptWithGemini", () => {
  it("devolve os dados lidos quando o primeiro modelo responde", async () => {
    const fetchFn = vi.fn().mockResolvedValue(okResponse({ valor: 150.5, fornecedor: "Loja X" }));
    const result = await readReceiptWithGemini("key", "AAAA", "application/pdf", fetchFn as any);
    expect(result).toEqual({ ok: true, data: { valor: 150.5, fornecedor: "Loja X" } });
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });

  it("tenta o segundo modelo quando o primeiro está sobrecarregado", async () => {
    const fetchFn = vi
      .fn()
      .mockResolvedValueOnce(errorResponse(503, "The model is overloaded"))
      .mockResolvedValueOnce(okResponse({ valor: 99 }));
    const result = await readReceiptWithGemini("key", "AAAA", "application/pdf", fetchFn as any);
    expect(result).toEqual({ ok: true, data: { valor: 99 } });
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect(fetchFn.mock.calls[1][0]).toContain("gemini-3.5-flash-lite");
  });

  it("devolve o motivo do erro quando todos os modelos falham", async () => {
    const fetchFn = vi.fn().mockResolvedValue(errorResponse(400, "The document has no pages."));
    const result = await readReceiptWithGemini("key", "AAAA", "application/pdf", fetchFn as any);
    expect(result).toEqual({ ok: false, error: "The document has no pages." });
  });

  it("trata falha de conexão (ex.: tempo esgotado) como erro, sem quebrar", async () => {
    const fetchFn = vi.fn().mockRejectedValue(new Error("The operation was aborted due to timeout"));
    const result = await readReceiptWithGemini("key", "AAAA", "image/jpeg", fetchFn as any);
    expect(result.ok).toBe(false);
  });

  it("trata resposta sem texto como erro", async () => {
    const fetchFn = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ candidates: [] }) });
    const result = await readReceiptWithGemini("key", "AAAA", "image/jpeg", fetchFn as any);
    expect(result.ok).toBe(false);
  });
});
