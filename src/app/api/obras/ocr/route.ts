import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { readReceiptWithGemini } from "@/lib/obras/readReceipt";

// PDF demora mais para a IA ler; com o plano B são até 2 tentativas
export const maxDuration = 60;

export async function POST(request: Request) {
  try {
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json({ error: "Não autorizado." }, { status: 401 });
    }

    const { imageBase64 } = await request.json();

    if (!imageBase64) {
      return NextResponse.json(
        { error: "Nenhuma imagem fornecida para o OCR." },
        { status: 400 }
      );
    }

    const apiKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_AI_API_KEY;

    // Se houver chave do Gemini configurada, usamos IA Vision para extração precisa
    if (apiKey) {
      const mimeMatch = imageBase64.match(/^data:([^;]+);base64,/);
      const mimeType =
        mimeMatch && ["image/jpeg", "image/png", "application/pdf"].includes(mimeMatch[1])
          ? mimeMatch[1]
          : "image/jpeg";
      const cleanBase64 = imageBase64.replace(/^data:[^;]+;base64,/, "");

      const result = await readReceiptWithGemini(apiKey, cleanBase64, mimeType);
      if (result.ok) {
        return NextResponse.json({ success: true, data: result.data, source: "gemini-vision" });
      }
      console.error("Leitura de NF falhou em todos os modelos:", result.error);
      return NextResponse.json(
        {
          error:
            "A IA não conseguiu ler este comprovante. Preencha os dados à mão ou tente de novo em instantes.",
        },
        { status: 502 }
      );
    }

    // Fallback inteligente (se a chave da IA não estiver configurada no ambiente ainda)
    return NextResponse.json({
      success: true,
      data: {
        valor: null,
        data: new Date().toISOString().split("T")[0],
        fornecedor: "",
        cnpj: null,
        descricao: "Compra / Material de Obra",
        forma_pagamento: "pix",
        categoria_sugerida: "Material Básico",
      },
      source: "fallback",
      message:
        "Foto processada com sucesso. (Adicione GEMINI_API_KEY no .env para ativação da IA de leitura automática).",
    });
  } catch (error: any) {
    console.error("Erro no processamento OCR:", error);
    return NextResponse.json(
      { error: error?.message || "Erro interno ao processar OCR da nota." },
      { status: 500 }
    );
  }
}
