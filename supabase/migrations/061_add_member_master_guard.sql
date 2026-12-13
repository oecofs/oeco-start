-- 061: "Adicionar membro" não pode mudar o cargo de um usuário Master.
-- Antes, um administrador podia "convidar" de novo o e-mail de um master já
-- vinculado à empresa e o ON CONFLICT trocava o cargo dele (ex.: para viewer).
-- Mesma regra que update_company_member_role já aplica.
-- Única mudança em relação à versão da 008: o bloco "Não mexer em Master".

CREATE OR REPLACE FUNCTION public.add_company_member_by_email(
  p_company_id UUID,
  p_email TEXT,
  p_role TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_target_user_id UUID;
  v_member_id UUID;
BEGIN
  -- Validação de segurança: Apenas Master ou Admin da empresa podem adicionar membros
  IF NOT has_company_role(auth.uid(), p_company_id, ARRAY['master', 'admin']) THEN
    RAISE EXCEPTION 'Acesso negado: Apenas Masters ou Administradores podem vincular usuários.';
  END IF;

  -- Apenas Master pode conceder o papel 'master'
  IF p_role = 'master' AND NOT is_master(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado: Apenas usuários Master podem conceder permissão Master global.';
  END IF;

  -- Busca o usuário pelo e-mail
  SELECT id INTO v_target_user_id
  FROM auth.users
  WHERE LOWER(email) = LOWER(TRIM(p_email))
  LIMIT 1;

  IF v_target_user_id IS NULL THEN
    RETURN jsonb_build_object(
      'success', false,
      'message', 'Usuário com este e-mail não encontrado no sistema. O usuário deve primeiro criar uma conta.'
    );
  END IF;

  -- Não mexer em Master: só outro Master pode alterar o cargo de um Master
  IF EXISTS (
    SELECT 1 FROM user_companies
    WHERE user_id = v_target_user_id AND company_id = p_company_id AND role = 'master'
  ) AND NOT is_master(auth.uid()) THEN
    RAISE EXCEPTION 'Acesso negado: Apenas usuários Master podem alterar perfis Master.';
  END IF;

  -- Insere ou atualiza o vínculo
  INSERT INTO user_companies (user_id, company_id, role)
  VALUES (v_target_user_id, p_company_id, p_role)
  ON CONFLICT (user_id, company_id)
  DO UPDATE SET role = p_role
  RETURNING id INTO v_member_id;

  RETURN jsonb_build_object(
    'success', true,
    'message', 'Usuário vinculado com sucesso!',
    'member_id', v_member_id
  );
END;
$$;
