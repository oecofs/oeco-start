-- Storage privado e separado por empresa.
-- Antes: os buckets comprovantes_obras e financial_docs eram públicos e as
-- políticas não olhavam a empresa (qualquer um lia; qualquer usuário enviava
-- ou apagava arquivos de outra empresa).
-- Agora: buckets privados; cada arquivo fica em "<company_id>/..." e só quem
-- tem vínculo com essa empresa (ou é master) pode ler, enviar, trocar ou apagar.
-- O app exibe os arquivos com links temporários (createSignedUrl).
--
-- ATENÇÃO: rode só DEPOIS que a versão do app com links temporários estiver
-- no ar; senão os comprovantes param de aparecer até o deploy.

-- 1. Função de acesso: a primeira pasta do caminho é o company_id
CREATE OR REPLACE FUNCTION storage_company_access(p_object_name TEXT)
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
STABLE
AS $$
  SELECT auth.uid() IS NOT NULL AND (
    is_master(auth.uid())
    OR EXISTS (
      SELECT 1 FROM user_companies uc
      WHERE uc.user_id = auth.uid()
        AND uc.company_id::text = split_part(p_object_name, '/', 1)
    )
  );
$$;

REVOKE ALL ON FUNCTION storage_company_access(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION storage_company_access(TEXT) TO authenticated;

-- 2. Fecha os buckets (links públicos param de funcionar)
UPDATE storage.buckets
SET public = false
WHERE id IN ('comprovantes_obras', 'financial_docs');

-- 3. Remove as políticas antigas, abertas demais
DROP POLICY IF EXISTS "comprovantes_obras_access" ON storage.objects;
DROP POLICY IF EXISTS "financial_docs_authenticated_upload" ON storage.objects;
DROP POLICY IF EXISTS "financial_docs_public_read" ON storage.objects;
DROP POLICY IF EXISTS "financial_docs_authenticated_delete" ON storage.objects;

-- 4. Novas políticas: só a própria empresa
DROP POLICY IF EXISTS "company_docs_select" ON storage.objects;
CREATE POLICY "company_docs_select" ON storage.objects
  FOR SELECT TO authenticated
  USING (bucket_id IN ('comprovantes_obras', 'financial_docs') AND storage_company_access(name));

DROP POLICY IF EXISTS "company_docs_insert" ON storage.objects;
CREATE POLICY "company_docs_insert" ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (bucket_id IN ('comprovantes_obras', 'financial_docs') AND storage_company_access(name));

DROP POLICY IF EXISTS "company_docs_update" ON storage.objects;
CREATE POLICY "company_docs_update" ON storage.objects
  FOR UPDATE TO authenticated
  USING (bucket_id IN ('comprovantes_obras', 'financial_docs') AND storage_company_access(name))
  WITH CHECK (bucket_id IN ('comprovantes_obras', 'financial_docs') AND storage_company_access(name));

DROP POLICY IF EXISTS "company_docs_delete" ON storage.objects;
CREATE POLICY "company_docs_delete" ON storage.objects
  FOR DELETE TO authenticated
  USING (bucket_id IN ('comprovantes_obras', 'financial_docs') AND storage_company_access(name));
