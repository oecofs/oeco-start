import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { type EmailOtpType } from "@supabase/supabase-js";
import { isLinkType } from "@/lib/auth-links";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get("code");
  const token_hash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type") as EmailOtpType | null;
  const rawNext = requestUrl.searchParams.get("next");
  const error = requestUrl.searchParams.get("error");
  const errorDescription = requestUrl.searchParams.get("error_description");

  // Higienização para prevenir vulnerabilidade de Open Redirect (CWE-601)
  // Apenas aceita caminhos relativos internos válidos iniciados por / (e não //)
  let safeNext = "/dashboard";
  if (rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")) {
    safeNext = rawNext;
  }

  // Tratamento de erro retornado pelo Supabase (ex: link expirado ou token já utilizado)
  if (error || errorDescription) {
    const errorParam = encodeURIComponent(
      errorDescription || "O link de autenticação expirou ou é inválido. Por favor, solicite um novo."
    );
    if (safeNext.includes("reset-password")) {
      return NextResponse.redirect(`${requestUrl.origin}/auth/reset-password?error=${errorParam}`);
    }
    return NextResponse.redirect(`${requestUrl.origin}/login?error=${errorParam}`);
  }

  const supabase = createClient();

  // 1. Fluxo PKCE: troca do código temporário por sessão autenticada com cookies
  if (code) {
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
    if (exchangeError) {
      console.error("Erro ao trocar código por sessão:", exchangeError.message);
      const msg = encodeURIComponent(
        "O link de acesso expirou ou já foi utilizado. Solicite um novo link abaixo."
      );
      if (safeNext.includes("reset-password")) {
        return NextResponse.redirect(`${requestUrl.origin}/auth/reset-password?error=${msg}`);
      }
      return NextResponse.redirect(`${requestUrl.origin}/login?error=${msg}`);
    }
  }
  // 2. Fluxo OTP / Token Hash (suporte a templates de e-mail OTP de convite ou recuperação)
  else if (token_hash && isLinkType(type)) {
    const { error: verifyError } = await supabase.auth.verifyOtp({
      token_hash,
      type,
    });
    if (verifyError) {
      console.error("Erro ao verificar token OTP:", verifyError.message);
      const msg = encodeURIComponent("Link de validação inválido ou expirado.");
      return NextResponse.redirect(`${requestUrl.origin}/auth/reset-password?error=${msg}`);
    }
  }

  // Se o tipo for 'invite' ou 'recovery' e o destino ainda estiver apontando para o dashboard padrão,
  // garante o redirecionamento para que o usuário crie/redefina a senha antes de ir para o dashboard
  if (type === "invite" || type === "recovery") {
    if (safeNext === "/dashboard") {
      safeNext = `/auth/reset-password?type=${type}`;
    }
  }

  return NextResponse.redirect(`${requestUrl.origin}${safeNext}`);
}
