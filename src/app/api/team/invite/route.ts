import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildConfirmLink, canGrantRole } from "@/lib/auth-links";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { companyId, email, role = "operator" } = body;

    if (!companyId || !email) {
      return NextResponse.json(
        { error: "Empresa e e-mail são obrigatórios para realizar o convite." },
        { status: 400 }
      );
    }

    const emailClean = String(email).trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(emailClean)) {
      return NextResponse.json(
        { error: "Formato de e-mail inválido." },
        { status: 400 }
      );
    }

    // 1. Autentica o usuário solicitante
    const supabase = createClient();
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return NextResponse.json(
        { error: "Sessão expirada ou não autenticado." },
        { status: 401 }
      );
    }

    // 2. Valida se o usuário tem permissão de 'admin' na empresa especificada ou é 'master' global
    const { data: userRoles } = await supabase
      .from("user_companies")
      .select("company_id, role")
      .eq("user_id", user.id);

    const isUserMaster = (userRoles || []).some((r) => r.role === "master");
    const isCompanyAdmin = (userRoles || []).some(
      (r) => r.company_id === companyId && r.role === "admin"
    );

    if (!isUserMaster && !isCompanyAdmin) {
      return NextResponse.json(
        { error: "Permissão negada. Apenas administradores da empresa ou usuários Master podem convidar membros." },
        { status: 403 }
      );
    }

    // Só papéis conhecidos; "master" só pode ser dado por quem já é master
    if (!canGrantRole(String(role), isUserMaster)) {
      return NextResponse.json(
        { error: "Papel inválido ou sem permissão para concedê-lo." },
        { status: 403 }
      );
    }

    // 3. Obtém cliente Admin com Service Role
    let adminClient;
    try {
      adminClient = createAdminClient();
    } catch (e: any) {
      return NextResponse.json(
        {
          error:
            "A chave SUPABASE_SERVICE_ROLE_KEY não está configurada no servidor. Por favor, adicione-a nas variáveis de ambiente.",
        },
        { status: 500 }
      );
    }

    // 4. Primeiro, tenta vincular se o usuário já estiver cadastrado no sistema.
    // Usa o cliente de quem convida: a função confere as permissões via auth.uid().
    const { data: linkData, error: linkErr } = await supabase.rpc(
      "add_company_member_by_email",
      {
        p_company_id: companyId,
        p_email: emailClean,
        p_role: role,
      }
    );

    if (!linkErr && linkData?.success) {
      // Busca o user_id do usuário vinculado para que a interface possa associar as permissões de módulos
      const { data: linkedUser } = await adminClient
        .from("user_companies")
        .select("user_id")
        .eq("company_id", companyId)
        .eq("id", linkData.member_id)
        .single();

      // Se a pessoa nunca entrou no sistema (convite pendente), segue para reenviar o link
      const { data: existing } = linkedUser?.user_id
        ? await adminClient.auth.admin.getUserById(linkedUser.user_id)
        : { data: null };

      if (existing?.user?.last_sign_in_at) {
        return NextResponse.json({
          success: true,
          isNewUser: false,
          userId: linkedUser?.user_id,
          message: `Usuário "${emailClean}" já possuía cadastro e foi vinculado à empresa com sucesso!`,
        });
      }
    }

    // 5. Se o usuário ainda não existe, tenta o convite
    const originHeader = request.headers.get("origin");
    const forwardedProto = request.headers.get("x-forwarded-proto") || "https";
    const forwardedHost = request.headers.get("x-forwarded-host") || request.headers.get("host");

    let appUrl = process.env.NEXT_PUBLIC_APP_URL;
    if (!appUrl) {
      if (originHeader) {
        appUrl = originHeader;
      } else if (forwardedHost) {
        appUrl = `${forwardedProto}://${forwardedHost}`;
      } else {
        appUrl = "https://app.oecofs.com";
      }
    }
    appUrl = appUrl.replace(/\/$/, "");

    // O redirecionamento vai obrigatoriamente para o /auth/callback autenticar a sessão via PKCE
    // e em seguida direciona para /auth/reset-password?type=invite para o usuário definir sua senha inicial
    const safeNext = encodeURIComponent("/auth/reset-password?type=invite");
    const redirectTo = `${appUrl}/auth/callback?next=${safeNext}`;

    let finalUserId: string | null = null;
    let inviteLink: string | null = null;
    let emailSent = false;

    // Tentativa 1: Enviar convite oficial por e-mail via Supabase Auth
    const { data: inviteData, error: inviteError } =
      await adminClient.auth.admin.inviteUserByEmail(emailClean, {
        redirectTo,
        data: {
          role,
          company_id: companyId,
          must_set_password: true,
        },
      });

    if (!inviteError && inviteData?.user?.id) {
      finalUserId = inviteData.user.id;
      emailSent = true;
    } else {
      console.warn(
        "inviteUserByEmail falhou (provável falta de SMTP ou limite de taxa do Supabase). Aplicando fallback com generateLink...",
        inviteError
      );

      // Tentativa 2 (Fallback Resiliente): Gera o link de ativação sem depender do servidor SMTP
      const { data: genData, error: genError } =
        await adminClient.auth.admin.generateLink({
          type: "invite",
          email: emailClean,
          options: {
            redirectTo,
            data: {
              role,
              company_id: companyId,
              must_set_password: true,
            },
          },
        });

      if (!genError && genData?.user?.id) {
        finalUserId = genData.user.id;
        inviteLink = buildConfirmLink(appUrl, genData.properties.hashed_token, "invite");
      } else {
        // Se ainda falhar (ex: usuário já existe em auth.users), gera link de primeiro acesso / recuperação
        const { data: recoveryData, error: recoveryError } =
          await adminClient.auth.admin.generateLink({
            type: "recovery",
            email: emailClean,
            options: {
              redirectTo,
            },
          });

        if (recoveryError || !recoveryData?.user?.id) {
          return NextResponse.json(
            {
              error: `Erro ao enviar convite: ${
                inviteError?.message || genError?.message || recoveryError?.message
              }`,
            },
            { status: 400 }
          );
        }

        finalUserId = recoveryData.user.id;
        inviteLink = buildConfirmLink(appUrl, recoveryData.properties.hashed_token, "recovery");
      }
    }

    if (finalUserId) {
      // Pré-vincula o usuário na tabela user_companies
      await adminClient.from("user_companies").upsert(
        {
          user_id: finalUserId,
          company_id: companyId,
          role: role,
        },
        { onConflict: "user_id,company_id" }
      );
    }

    return NextResponse.json({
      success: true,
      isNewUser: true,
      userId: finalUserId,
      inviteLink,
      emailSent,
      message: emailSent
        ? `Convite oficial enviado por e-mail para "${emailClean}"! O usuário foi pré-vinculado e o acesso estará liberado assim que ele criar a senha pelo link recebido.`
        : `Usuário "${emailClean}" vinculado com sucesso! Como o servidor de e-mail do Supabase atingiu o limite ou está sem SMTP, geramos o link de ativação direto para envio pelo WhatsApp.`,
    });
  } catch (error: any) {
    console.error("Erro na rota de convite:", error);
    return NextResponse.json(
      { error: error?.message || "Erro interno ao processar o convite." },
      { status: 500 }
    );
  }
}
