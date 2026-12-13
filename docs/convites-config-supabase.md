# Configuração do Supabase para convites e "esqueci minha senha"

Faça isto uma vez no painel do Supabase (projeto **oeco-start**). Sem estes passos, os e-mails continuam mandando o link antigo do Supabase.

## 1. Site URL

Authentication → URL Configuration

- **Site URL:** `https://app.oecofs.com`
- **Redirect URLs:** `https://app.oecofs.com/**` (e `http://localhost:3000/**` se for testar no computador)

## 2. Modelos de e-mail

Authentication → Emails → Templates. Apague o conteúdo atual de cada modelo e cole o código abaixo inteiro.

A única diferença real para o modelo antigo é o link: em vez de `{{ .ConfirmationURL }}` (link do Supabase), ele aponta para o nosso app (`/auth/confirm`).

### Invite user (convite)

Assunto sugerido: `Você foi convidado para o Oeco Start`

```html
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 30px; background-color: #ffffff; border-radius: 16px; border: 1px solid #e5e7eb;">
  <div style="text-align: center; margin-bottom: 24px;">
    <h1 style="color: #2C1810; font-size: 24px; font-weight: 800; margin: 0;">Oeco Start</h1>
    <p style="color: #6b7280; font-size: 13px; margin: 4px 0 0 0;">Gestão Financeira</p>
  </div>

  <div style="background-color: #f9fafb; border-radius: 12px; padding: 24px; margin-bottom: 24px;">
    <h2 style="color: #111827; font-size: 18px; font-weight: 700; margin-top: 0;">Olá!</h2>
    <p style="color: #374151; font-size: 14px; line-height: 22px;">
      Você foi convidado para acessar a plataforma <strong>Oeco Start</strong> e fazer parte da gestão da sua empresa.
    </p>
    <p style="color: #374151; font-size: 14px; line-height: 22px;">
      Para ativar seu acesso e definir sua senha de entrada, clique no botão abaixo:
    </p>

    <div style="text-align: center; margin: 28px 0 16px 0;">
      <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite" style="background-color: #2C1810; color: #ffffff; padding: 12px 28px; font-size: 14px; font-weight: 700; text-decoration: none; border-radius: 8px; display: inline-block;">
        Criar Minha Senha e Acessar
      </a>
    </div>
  </div>

  <p style="color: #9ca3af; font-size: 12px; line-height: 18px; text-align: center; margin: 0;">
    Se o botão não funcionar, copie e cole o link a seguir no seu navegador:<br>
    <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite" style="color: #6b7280; word-break: break-all;">{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=invite</a>
  </p>
</div>
```

### Reset Password (esqueci minha senha)

Assunto sugerido: `Redefina sua senha do Oeco Start`

```html
<div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 580px; margin: 0 auto; padding: 30px; background-color: #ffffff; border-radius: 16px; border: 1px solid #e5e7eb;">
  <div style="text-align: center; margin-bottom: 24px;">
    <h1 style="color: #2C1810; font-size: 24px; font-weight: 800; margin: 0;">Oeco Start</h1>
    <p style="color: #6b7280; font-size: 13px; margin: 4px 0 0 0;">Gestão Financeira</p>
  </div>

  <div style="background-color: #f9fafb; border-radius: 12px; padding: 24px; margin-bottom: 24px;">
    <h2 style="color: #111827; font-size: 18px; font-weight: 700; margin-top: 0;">Redefinir sua senha</h2>
    <p style="color: #374151; font-size: 14px; line-height: 22px;">
      Recebemos um pedido para criar uma nova senha para a sua conta no <strong>Oeco Start</strong>.
    </p>
    <p style="color: #374151; font-size: 14px; line-height: 22px;">
      Para escolher sua nova senha, clique no botão abaixo:
    </p>

    <div style="text-align: center; margin: 28px 0 16px 0;">
      <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery" style="background-color: #2C1810; color: #ffffff; padding: 12px 28px; font-size: 14px; font-weight: 700; text-decoration: none; border-radius: 8px; display: inline-block;">
        Criar Nova Senha
      </a>
    </div>

    <p style="color: #6b7280; font-size: 13px; line-height: 20px; margin-bottom: 0;">
      Se não foi você que pediu, pode ignorar este e-mail. Sua senha atual continua valendo.
    </p>
  </div>

  <p style="color: #9ca3af; font-size: 12px; line-height: 18px; text-align: center; margin: 0;">
    Se o botão não funcionar, copie e cole o link a seguir no seu navegador:<br>
    <a href="{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery" style="color: #6b7280; word-break: break-all;">{{ .SiteURL }}/auth/confirm?token_hash={{ .TokenHash }}&type=recovery</a>
  </p>
</div>
```

## Por que assim

O link leva direto para o nosso app (`/auth/confirm`), que só valida o código quando a pessoa clica em "Ativar minha conta". Isso:

- funciona em qualquer celular ou computador (não precisa ser o mesmo navegador onde o pedido foi feito);
- impede que o antivírus do e-mail "gaste" o link antes da pessoa abrir.
