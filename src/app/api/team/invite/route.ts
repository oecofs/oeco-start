import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { buildConfirmLink, canGrantRole } from "@/lib/auth-links";
import { validateProfessionalInvite, validateMembershipChange } from "@/lib/beauty/proInvite";

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const { companyId, email, role = "operator", professionalId, canViewClientPhone } = body;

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
    if (!canGrantRole(role, isUserMaster)) {
      return NextResponse.json(
        { error: "Papel inválido ou sem permissão para concedê-lo." },
        { status: 403 }
      );
    }

    // 3. Obtém cliente Admin com Service Role
    let adminClient: ReturnType<typeof createAdminClient>;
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

    // Profissional parceiro: o login precisa ficar ligado a um cadastro da própria empresa.
    // Confere tudo no servidor ANTES de vincular ou convidar (nada vindo do navegador é confiável).
    const isProfessionalInvite = role === "professional";
    if (isProfessionalInvite) {
      if (typeof professionalId !== "string" || !professionalId) {
        return NextResponse.json({ error: "Escolha o cadastro do profissional." }, { status: 400 });
      }
      const { data: beautyModule } = await adminClient
        .from("company_modules")
        .select("is_enabled")
        .eq("company_id", companyId)
        .eq("module_key", "beauty")
        .maybeSingle();
      const { data: proRow } = await adminClient
        .from("beauty_professionals")
        .select("company_id, user_id, is_active")
        .eq("id", professionalId)
        .maybeSingle();
      const proError = validateProfessionalInvite({
        beautyEnabled: Boolean(beautyModule?.is_enabled),
        professional: proRow ?? null,
        companyId,
      });
      if (proError) {
        return NextResponse.json({ error: proError }, { status: 400 });
      }
    }

    // Quem já é da equipe desta empresa não troca de/para "professional" pelo convite.
    // Só olha membros DESTA empresa (nada sobre contas de fora é revelado).
    const { data: teamMembers, error: teamErr } = await supabase.rpc("get_company_members", {
      p_company_id: companyId,
    });
    if (teamErr) {
      console.error("Erro ao consultar equipe:", teamErr.message);
      return NextResponse.json(
        { error: "Não foi possível conferir a equipe da empresa. Tente novamente." },
        { status: 400 }
      );
    }
    const existingMember = ((teamMembers as { email: string | null; role: string }[]) || []).find(
      (m) => (m.email || "").toLowerCase() === emailClean
    );
    const membershipError = validateMembershipChange(existingMember?.role ?? null, role);
    if (membershipError) {
      return NextResponse.json({ error: membershipError }, { status: 400 });
    }

    // Grava o vínculo do login com o cadastro do profissional (só depois de ter o userId)
    async function linkProfessional(userId: string | null | undefined) {
      if (!isProfessionalInvite || !userId) return null;
      const { data: updated, error: proErr } = await adminClient
        .from("beauty_professionals")
        .update({ user_id: userId, can_view_client_phone: canViewClientPhone === true })
        .eq("id", professionalId)
        .eq("company_id", companyId)
        .is("user_id", null)
        .select("id");
      if (proErr || !updated || updated.length === 0) {
        console.error("Erro ao ligar profissional ao login:", proErr?.message || "nenhuma linha alterada");
        const alreadyLinked = proErr?.code === "23505";
        return NextResponse.json(
          {
            error: alreadyLinked
              ? "Este login já está ligado a outro cadastro de profissional desta empresa."
              : !proErr
              ? "Este cadastro de profissional já foi ligado a outro acesso. Atualize a tela e confira."
              : "O convite foi enviado, mas não foi possível ligar o login ao cadastro do profissional. Tente novamente.",
          },
          { status: alreadyLinked || !proErr ? 409 : 500 }
        );
      }
      return null;
    }

    // Endereço do app usado nos links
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

    // Qualquer erro aqui encerra: nunca seguir adiante sem saber se a conta já existe
    if (linkErr) {
      console.error("Erro ao vincular membro:", linkErr.message);
      return NextResponse.json(
        { error: "Não foi possível vincular este e-mail à empresa. Tente novamente." },
        { status: 400 }
      );
    }

    if (linkData?.success) {
      // Busca o user_id do usuário vinculado para que a interface possa associar as permissões de módulos
      const { data: linkedUser } = await adminClient
        .from("user_companies")
        .select("user_id")
        .eq("company_id", companyId)
        .eq("id", linkData.member_id)
        .single();

      const linkFail = await linkProfessional(linkedUser?.user_id);
      if (linkFail) return linkFail;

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

      // Conta já existe mas a pessoa nunca entrou: reenvia o convite SÓ por e-mail.
      // Nunca devolvemos link de uma conta já existente para quem convida
      // (ela pode ter acesso a outras empresas).
      const { error: resendErr } = await adminClient.auth.admin.inviteUserByEmail(emailClean, {
        redirectTo,
      });

      return NextResponse.json({
        success: true,
        isNewUser: false,
        userId: linkedUser?.user_id,
        emailSent: !resendErr,
        message: resendErr
          ? `Usuário "${emailClean}" foi vinculado, mas não conseguimos reenviar o e-mail de convite. Peça para a pessoa usar "Esqueci minha senha" na tela de login.`
          : `Usuário "${emailClean}" foi vinculado e o convite foi reenviado por e-mail.`,
      });
    }

    // 5. O usuário ainda não existe: cria e envia o convite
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
        // Nunca gerar link de recuperação aqui: daria a quem convida acesso a uma conta existente
        return NextResponse.json(
          { error: `Erro ao enviar convite: ${inviteError?.message || genError?.message}` },
          { status: 400 }
        );
      }
    }

    if (finalUserId) {
      // Pré-vincula o usuário na tabela user_companies
      const { error: upsertErr } = await adminClient.from("user_companies").upsert(
        {
          user_id: finalUserId,
          company_id: companyId,
          role: role,
        },
        { onConflict: "user_id,company_id" }
      );
      if (upsertErr) {
        console.error("Erro ao vincular novo usuário:", upsertErr.message);
        return NextResponse.json(
          { error: "Convite criado, mas não foi possível vincular à empresa. Tente novamente." },
          { status: 500 }
        );
      }

      const linkFail = await linkProfessional(finalUserId);
      if (linkFail) return linkFail;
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
