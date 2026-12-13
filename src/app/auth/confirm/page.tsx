"use client";

export const dynamic = "force-dynamic";

import { useEffect, useState } from "react";
import Link from "next/link";
import { type EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";
import { getWhiteLabelConfig } from "@/lib/whitelabel";
import { confirmDestination } from "@/lib/auth-links";

// Página de destino dos links de convite e de "esqueci minha senha".
// O token só é usado quando a pessoa clica no botão: assim os robôs de
// antivírus que "abrem" links de e-mail não queimam o link antes dela.
export default function ConfirmPage() {
  const wl = getWhiteLabelConfig();
  const supabase = createClient();

  const [tokenHash, setTokenHash] = useState<string | null>(null);
  const [type, setType] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const url = new URL(window.location.href);
    setTokenHash(url.searchParams.get("token_hash"));
    setType(url.searchParams.get("type"));
    setReady(true);
  }, []);

  const isInvite = type === "invite";
  const validLink = Boolean(tokenHash && type);

  async function handleContinue() {
    if (!tokenHash || !type) return;
    setVerifying(true);
    setError("");

    const { error: verifyError } = await supabase.auth.verifyOtp({
      token_hash: tokenHash,
      type: type as EmailOtpType,
    });

    if (verifyError) {
      console.error("Falha ao validar link em /auth/confirm:", verifyError.message);
      setError(
        "Este link expirou ou já foi usado. Peça um novo link abaixo (ou peça ao administrador para reenviar o convite)."
      );
      setVerifying(false);
      return;
    }

    window.location.href = confirmDestination(type);
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#FAF8F5] px-4 py-8">
      <div className="w-full max-w-md">
        <div className="text-center mb-6">
          {wl.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={wl.logoUrl} alt={wl.appName} className="h-16 mx-auto object-contain" />
          ) : (
            <h1 className="text-3xl font-extrabold text-primary tracking-tight">{wl.appName}</h1>
          )}
        </div>

        <div className="bg-white rounded-3xl shadow-sm border border-gray-200/80 p-6 sm:p-7 space-y-5 text-center">
          {!ready ? (
            <div className="py-12">
              <div className="w-8 h-8 border-3 border-primary/20 border-t-primary rounded-full animate-spin mx-auto" />
            </div>
          ) : !validLink ? (
            <div className="space-y-3">
              <span className="text-3xl block">⚠️</span>
              <h2 className="text-lg font-bold text-gray-900">Link incompleto</h2>
              <p className="text-sm text-gray-500">
                Este link está incompleto. Abra de novo o link do e-mail ou peça um novo.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <span className="text-3xl block">{isInvite ? "🎉" : "🔐"}</span>
              <h2 className="text-lg font-bold text-gray-900">
                {isInvite ? "Você foi convidado!" : "Redefinir sua senha"}
              </h2>
              <p className="text-sm text-gray-500">
                {isInvite
                  ? "Clique no botão abaixo para ativar sua conta e criar sua senha."
                  : "Clique no botão abaixo para criar uma nova senha."}
              </p>

              {error && (
                <div className="text-sm font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl p-3 text-left">
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleContinue}
                disabled={verifying}
                className="w-full min-h-[44px] bg-primary hover:bg-primary-dark text-white font-bold py-3 rounded-xl transition-all disabled:opacity-50 cursor-pointer text-sm"
              >
                {verifying ? "Validando..." : isInvite ? "Ativar minha conta" : "Criar nova senha"}
              </button>
            </div>
          )}

          {(error || (ready && !validLink)) && (
            <Link
              href="/auth/reset-password"
              className="block text-sm font-semibold text-primary hover:underline"
            >
              Pedir um novo link
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
