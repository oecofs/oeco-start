"use client";

export const dynamic = "force-dynamic";

import { useState, useEffect, useMemo } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { getWhiteLabelConfig } from "@/lib/whitelabel";
import { parseHashSession } from "@/lib/auth-links";

export default function ResetPasswordPage() {
  const wl = getWhiteLabelConfig();
  const router = useRouter();
  const supabase = createClient();

  // Estados gerais
  const [checking, setChecking] = useState(true);
  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [isInviteFlow, setIsInviteFlow] = useState(false);
  const [isFromObras, setIsFromObras] = useState(false);

  // Estados do formulário de nova senha (quando há sessão válida)
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submittingPassword, setSubmittingPassword] = useState(false);
  const [passwordError, setPasswordError] = useState("");
  const [passwordSuccess, setPasswordSuccess] = useState(false);

  // Estados do formulário de solicitação de novo link (quando não há sessão / link expirado)
  const [requestEmail, setRequestEmail] = useState("");
  const [sendingRequest, setSendingRequest] = useState(false);
  const [requestSuccess, setRequestSuccess] = useState(false);
  const [requestError, setRequestError] = useState("");

  // Mensagem de erro inicial vinda dos query params (ex: link expirado)
  const [urlErrorMessage, setUrlErrorMessage] = useState<string | null>(null);

  // 1. Inicialização: analisa URL (código PKCE, hash de recuperação, erros e query params)
  useEffect(() => {
    async function init() {
      try {
        const url = new URL(window.location.href);
        const code = url.searchParams.get("code");
        const type = url.searchParams.get("type");
        const from = url.searchParams.get("from");
        // Erros podem vir na query (?error=) ou no "#" (links antigos do Supabase)
        const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));
        const error = url.searchParams.get("error") || hashParams.get("error");
        const errorDesc =
          url.searchParams.get("error_description") || hashParams.get("error_description");

        if (from === "obras") {
          setIsFromObras(true);
        }

        if (type === "invite") {
          setIsInviteFlow(true);
        }

        // Se o Supabase redirecionou com erro na URL
        if (error || errorDesc) {
          const msg = errorDesc || error;
          setUrlErrorMessage(
            msg?.toLowerCase().includes("expired") || msg?.toLowerCase().includes("otp")
              ? "O link de acesso expirou ou já foi utilizado. Digite seu e-mail abaixo para solicitar um novo link."
              : decodeURIComponent(msg || "Link de redefinição inválido.")
          );
        }

        // Se houver código PKCE direto na URL desta rota, troca pelo token de sessão
        if (code) {
          const { error: exchangeErr } = await supabase.auth.exchangeCodeForSession(code);
          if (exchangeErr) {
            console.error("Falha ao trocar código por sessão em reset-password:", exchangeErr);
            setUrlErrorMessage("O link de acesso é inválido ou expirou. Solicite um novo link abaixo.");
          }
        }

        // Links antigos do Supabase trazem a sessão no "#" da URL (fluxo implícito),
        // que o cliente PKCE recusa. Lemos os tokens e criamos a sessão manualmente.
        // Só se ninguém estiver logado neste navegador: assim um link de terceiros
        // não troca a conta de quem já está usando o sistema.
        const hashSession = parseHashSession(window.location.hash);
        const {
          data: { session: currentSession },
        } = await supabase.auth.getSession();
        if (hashSession && !currentSession) {
          if (hashSession.type === "invite") setIsInviteFlow(true);
          const { error: setErr } = await supabase.auth.setSession({
            access_token: hashSession.access_token,
            refresh_token: hashSession.refresh_token,
          });
          window.history.replaceState(null, "", window.location.pathname + window.location.search);
          if (setErr) {
            console.error("Falha ao criar sessão a partir do link:", setErr);
            setUrlErrorMessage("O link de acesso é inválido ou expirou. Solicite um novo link abaixo.");
          }
        }

        // Verifica a sessão atual
        const {
          data: { user },
        } = await supabase.auth.getUser();

        if (user) {
          setUserEmail(user.email || null);
          if (user.user_metadata?.must_set_password || type === "invite") {
            setIsInviteFlow(true);
          }
        }
      } catch (err: any) {
        console.error("Erro na inicialização da tela de redefinição:", err);
      } finally {
        setChecking(false);
      }
    }

    init();

    // Listener para eventos de recuperação de senha ou autenticação pelo Supabase
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (session?.user) {
        setUserEmail(session.user.email || null);
        if (session.user.user_metadata?.must_set_password) {
          setIsInviteFlow(true);
        }
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, [supabase]);

  // Medidor e validador de força da senha
  const passwordStrength = useMemo(() => {
    if (!password) return { score: 0, text: "", color: "bg-gray-200" };
    let score = 0;
    if (password.length >= 8) score += 1;
    if (/[A-Z]/.test(password) || /[a-z]/.test(password)) score += 1;
    if (/[0-9]/.test(password)) score += 1;
    if (/[^A-Za-z0-9]/.test(password)) score += 1;

    if (score <= 1) return { score: 1, text: "Fraca", color: "bg-red-500", textColor: "text-red-600" };
    if (score === 2) return { score: 2, text: "Média", color: "bg-amber-500", textColor: "text-amber-600" };
    return { score: 3, text: "Forte e segura", color: "bg-emerald-500", textColor: "text-emerald-600" };
  }, [password]);

  // Submissão do formulário de criação/redefinição de senha
  async function handleSaveNewPassword(e: React.FormEvent) {
    e.preventDefault();
    setPasswordError("");

    if (password.length < 8) {
      setPasswordError("A senha deve ter no mínimo 8 caracteres para sua segurança.");
      return;
    }

    if (!/[0-9]/.test(password) || !/[A-Za-z]/.test(password)) {
      setPasswordError("A senha deve conter ao menos uma letra e um número.");
      return;
    }

    if (password !== confirmPassword) {
      setPasswordError("As senhas digitadas não coincidem. Por favor, confira.");
      return;
    }

    setSubmittingPassword(true);

    try {
      // Atualiza a senha no Supabase Auth e desmarca a flag de convite pendente
      const { error } = await supabase.auth.updateUser({
        password: password,
        data: {
          must_set_password: false,
        },
      });

      if (error) {
        throw error;
      }

      setPasswordSuccess(true);
      setTimeout(() => {
        if (isFromObras) {
          router.push("/obras");
        } else {
          router.push("/dashboard");
        }
      }, 2000);
    } catch (err: any) {
      console.error("Erro ao definir nova senha:", err);
      setPasswordError(
        err.message || "Não foi possível salvar a senha. Sua sessão pode ter expirado. Solicite um novo link."
      );
    } finally {
      setSubmittingPassword(false);
    }
  }

  // Submissão do formulário para solicitar um novo link por e-mail
  async function handleRequestResetLink(e: React.FormEvent) {
    e.preventDefault();
    setRequestError("");
    setRequestSuccess(false);

    const emailClean = requestEmail.trim().toLowerCase();
    if (!emailClean) return;

    setSendingRequest(true);

    try {
      const origin = window.location.origin;
      const safeNext = encodeURIComponent(
        `/auth/reset-password?type=recovery${isFromObras ? "&from=obras" : ""}`
      );
      const redirectTo = `${origin}/auth/callback?next=${safeNext}`;

      const { error } = await supabase.auth.resetPasswordForEmail(emailClean, {
        redirectTo,
      });

      if (error) {
        if (error.message?.toLowerCase().includes("rate limit") || error.status === 429) {
          setRequestError("Muitas solicitações em sequência. Aguarde alguns minutos antes de tentar novamente.");
        } else {
          // Proteção contra User Enumeration
          setRequestSuccess(true);
        }
      } else {
        setRequestSuccess(true);
      }
    } catch (err: any) {
      setRequestError(err?.message || "Erro inesperado ao solicitar link de redefinição.");
    } finally {
      setSendingRequest(false);
    }
  }

  // Logout para permitir troca de conta
  async function handleSignOut() {
    await supabase.auth.signOut();
    setUserEmail(null);
    setUrlErrorMessage(null);
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#FAF8F5] px-4 py-8">
      <div className="w-full max-w-md">
        {/* Header / Logo */}
        <div className="text-center mb-6">
          {wl.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={wl.logoUrl}
              alt={wl.appName}
              className="h-16 mx-auto object-contain"
            />
          ) : (
            <h1 className="text-3xl font-extrabold text-primary tracking-tight">{wl.appName}</h1>
          )}
          <p className="text-xs text-gray-500 mt-1 font-medium">
            {isFromObras ? "Módulo de Obras & Empreendimentos" : "Acesso Seguro à Plataforma"}
          </p>
        </div>

        <div className="bg-white rounded-3xl shadow-sm border border-gray-200/80 p-6 sm:p-7 space-y-5">
          {checking ? (
            <div className="py-12 text-center space-y-3">
              <div className="w-8 h-8 border-3 border-primary/20 border-t-primary rounded-full animate-spin mx-auto" />
              <p className="text-xs text-gray-500 font-medium">Validando token de segurança...</p>
            </div>
          ) : userEmail ? (
            /* =========================================================================
               CENÁRIO 1: USUÁRIO AUTENTICADO / TOKEN VÁLIDO (PODE DEFINIR SUA SENHA)
               ========================================================================= */
            <div>
              <div className="text-center pb-3">
                <span className="text-3xl block mb-2">{isInviteFlow ? "🎉" : "🔐"}</span>
                <h2 className="text-lg font-bold text-gray-900">
                  {isInviteFlow ? "Ativar Conta & Definir Senha" : "Definir Nova Senha"}
                </h2>
                <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                  {isInviteFlow
                    ? "Seu convite foi aceito! Escolha uma senha segura para concluir a ativação do seu acesso."
                    : "Crie uma nova senha de acesso para restabelecer a segurança da sua conta."}
                </p>
              </div>

              {/* Card de identificação da conta com opção de deslogar caso seja outro usuário */}
              <div className="bg-slate-50 border border-slate-200/80 rounded-2xl p-3 flex items-center justify-between gap-3 text-xs mb-4">
                <div className="truncate">
                  <span className="text-[11px] font-semibold text-gray-400 block uppercase tracking-wider">
                    Conta vinculada
                  </span>
                  <span className="font-bold text-gray-800 truncate block">{userEmail}</span>
                </div>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="text-[11px] font-bold text-red-600 hover:text-red-700 hover:underline shrink-0 cursor-pointer"
                >
                  Não é você? Sair
                </button>
              </div>

              {passwordSuccess ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 text-center space-y-3 text-xs text-emerald-800 animate-in fade-in duration-200">
                  <div className="w-12 h-12 bg-emerald-600 text-white rounded-full flex items-center justify-center mx-auto text-xl font-bold shadow-xs">
                    ✓
                  </div>
                  <div>
                    <h3 className="font-bold text-emerald-900 text-sm">Senha cadastrada com sucesso!</h3>
                    <p className="text-emerald-700 mt-1">
                      Seu acesso está liberado. Redirecionando você para o sistema...
                    </p>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSaveNewPassword} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                      Nova Senha
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      placeholder="Mínimo 8 caracteres (letras e números)"
                      className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all shadow-2xs"
                    />

                    {/* Indicador visual de força de senha */}
                    {password.length > 0 && (
                      <div className="mt-2 space-y-1">
                        <div className="flex gap-1 h-1.5 w-full">
                          <div
                            className={`flex-1 rounded-full transition-all ${
                              passwordStrength.score >= 1 ? passwordStrength.color : "bg-gray-200"
                            }`}
                          />
                          <div
                            className={`flex-1 rounded-full transition-all ${
                              passwordStrength.score >= 2 ? passwordStrength.color : "bg-gray-200"
                            }`}
                          />
                          <div
                            className={`flex-1 rounded-full transition-all ${
                              passwordStrength.score >= 3 ? passwordStrength.color : "bg-gray-200"
                            }`}
                          />
                        </div>
                        <div className="flex justify-between items-center text-[11px]">
                          <span className="text-gray-400">Requisitos: 8+ dígitos, letras e números</span>
                          <span className={`font-bold ${passwordStrength.textColor}`}>
                            {passwordStrength.text}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                      Confirme a Nova Senha
                    </label>
                    <input
                      type="password"
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      required
                      placeholder="Repita a senha digitada acima"
                      className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all shadow-2xs"
                    />
                    {confirmPassword.length > 0 && password !== confirmPassword && (
                      <p className="text-[11px] font-medium text-amber-600 mt-1">
                        ⚠️ As senhas ainda não são iguais.
                      </p>
                    )}
                  </div>

                  {passwordError && (
                    <div className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2">
                      <span className="text-base shrink-0">⚠️</span>
                      <span>{passwordError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submittingPassword || !password || password !== confirmPassword}
                    className="w-full bg-primary hover:bg-primary-dark text-white font-bold py-3 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer text-sm"
                  >
                    {submittingPassword ? "Salvando Senha..." : "Salvar Senha & Acessar"}
                  </button>

                  <div className="text-center pt-2">
                    <Link
                      href={isFromObras ? "/obras/login" : "/login"}
                      className="text-xs font-semibold text-gray-500 hover:text-gray-800 transition-colors"
                    >
                      ← Voltar para o Login
                    </Link>
                  </div>
                </form>
              )}
            </div>
          ) : (
            /* =========================================================================
               CENÁRIO 2: SEM SESSÃO ATIVA / LINK EXPIRADO / ACESSO DIRETO
               (Exibe formulário seguro para solicitar link de recuperação)
               ========================================================================= */
            <div>
              <div className="text-center pb-3">
                <span className="text-3xl block mb-2">🔑</span>
                <h2 className="text-lg font-bold text-gray-900">Recuperação de Senha</h2>
                <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                  Digite seu e-mail de acesso cadastrado. Enviaremos um link seguro e temporário para você criar uma nova senha.
                </p>
              </div>

              {urlErrorMessage && (
                <div className="text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3.5 mb-4 flex items-start gap-2">
                  <span className="text-base shrink-0">⚠️</span>
                  <span>{urlErrorMessage}</span>
                </div>
              )}

              {requestSuccess ? (
                <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-5 text-xs text-emerald-900 space-y-3">
                  <div className="flex items-center gap-2 font-bold text-sm">
                    <span className="text-emerald-600 text-lg">✓</span>
                    <span>Link enviado com sucesso!</span>
                  </div>
                  <p className="leading-relaxed">
                    Se o e-mail <strong>{requestEmail}</strong> estiver cadastrado na plataforma, enviamos um link temporário com instruções para criar sua nova senha.
                  </p>
                  <p className="text-[11px] text-emerald-700">
                    💡 Dica: Verifique sua <strong>Caixa de Entrada</strong> e também a pasta de <strong>Spam / Lixo Eletrônico</strong>.
                  </p>
                  <div className="pt-2">
                    <Link
                      href={isFromObras ? "/obras/login" : "/login"}
                      className="block w-full py-2.5 bg-emerald-700 hover:bg-emerald-800 text-white font-bold rounded-xl text-center text-xs transition-colors"
                    >
                      Voltar para o Login
                    </Link>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleRequestResetLink} className="space-y-4">
                  <div>
                    <label className="block text-xs font-bold uppercase tracking-wider text-gray-700 mb-1.5">
                      Seu E-mail Cadastrado
                    </label>
                    <input
                      type="email"
                      value={requestEmail}
                      onChange={(e) => setRequestEmail(e.target.value)}
                      required
                      placeholder="seu.email@empresa.com"
                      className="w-full px-3.5 py-2.5 text-sm border border-gray-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary transition-all shadow-2xs"
                    />
                  </div>

                  {requestError && (
                    <div className="text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl p-3 flex items-start gap-2">
                      <span className="text-base shrink-0">⚠️</span>
                      <span>{requestError}</span>
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={sendingRequest || !requestEmail.trim()}
                    className="w-full bg-primary hover:bg-primary-dark text-white font-bold py-3 rounded-xl transition-all disabled:opacity-50 disabled:cursor-not-allowed shadow-sm cursor-pointer text-sm"
                  >
                    {sendingRequest ? "Enviando..." : "Enviar Link de Recuperação"}
                  </button>

                  <div className="text-center pt-2">
                    <Link
                      href={isFromObras ? "/obras/login" : "/login"}
                      className="text-xs font-semibold text-gray-500 hover:text-gray-800 transition-colors"
                    >
                      ← Voltar para a tela de login
                    </Link>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
