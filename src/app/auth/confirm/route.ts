import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { type EmailOtpType } from "@supabase/supabase-js";

export async function GET(request: Request) {
  const requestUrl = new URL(request.url);
  const token_hash = requestUrl.searchParams.get("token_hash");
  const type = requestUrl.searchParams.get("type") as EmailOtpType | null;
  const rawNext = requestUrl.searchParams.get("next");

  let safeNext = "/dashboard";
  if (rawNext && rawNext.startsWith("/") && !rawNext.startsWith("//")) {
    safeNext = rawNext;
  }

  if (type === "invite" || type === "recovery") {
    if (safeNext === "/dashboard") {
      safeNext = `/auth/reset-password?type=${type}`;
    }
  }

  if (token_hash && type) {
    const supabase = createClient();
    const { error } = await supabase.auth.verifyOtp({
      token_hash,
      type,
    });

    if (error) {
      console.error("Erro na confirmação OTP em /auth/confirm:", error.message);
      const msg = encodeURIComponent("O link expirou ou é inválido. Solicite um novo link.");
      return NextResponse.redirect(`${requestUrl.origin}/auth/reset-password?error=${msg}`);
    }

    return NextResponse.redirect(`${requestUrl.origin}${safeNext}`);
  }

  return NextResponse.redirect(`${requestUrl.origin}/login`);
}
