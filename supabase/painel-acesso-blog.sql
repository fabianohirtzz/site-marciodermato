-- Fecha a brecha do blog: até aqui QUALQUER usuário logado no Supabase
-- (compartilhado com o HD360) podia criar, editar e apagar posts e imagens do
-- Dr. Márcio. Agora só quem está em mt_painel_usuarios (admin ou secretaria).
-- Leitura pública de posts publicados e das imagens continua igual.
-- O build do site usa a service key e não é afetado.
-- Pré-requisito: supabase/funil-marcio.sql (cria mt_tem_acesso e a allowlist).
-- Idempotente: pode rodar de novo.

begin;

-- Posts
drop policy if exists mt_posts_admin_all on public.mt_posts;
create policy mt_posts_admin_all on public.mt_posts
  for all to authenticated
  using (mt_tem_acesso(array['admin', 'secretaria']))
  with check (mt_tem_acesso(array['admin', 'secretaria']));

-- Estado da publicação (botão "Atualizar site")
drop policy if exists mt_site_meta_read on public.mt_site_meta;
create policy mt_site_meta_read on public.mt_site_meta
  for select to authenticated
  using (mt_tem_acesso());

-- Imagens do blog
drop policy if exists mt_blog_images_admin_insert on storage.objects;
create policy mt_blog_images_admin_insert on storage.objects
  for insert to authenticated
  with check (bucket_id = 'marcio-blog-images' and mt_tem_acesso(array['admin', 'secretaria']));

drop policy if exists mt_blog_images_admin_update on storage.objects;
create policy mt_blog_images_admin_update on storage.objects
  for update to authenticated
  using (bucket_id = 'marcio-blog-images' and mt_tem_acesso(array['admin', 'secretaria']))
  with check (bucket_id = 'marcio-blog-images' and mt_tem_acesso(array['admin', 'secretaria']));

drop policy if exists mt_blog_images_admin_delete on storage.objects;
create policy mt_blog_images_admin_delete on storage.objects
  for delete to authenticated
  using (bucket_id = 'marcio-blog-images' and mt_tem_acesso(array['admin', 'secretaria']));

commit;

-- Conferência: as 5 políticas devem citar mt_tem_acesso.
select tablename, policyname, cmd from pg_policies
where policyname in ('mt_posts_admin_all', 'mt_site_meta_read', 'mt_blog_images_admin_insert',
                     'mt_blog_images_admin_update', 'mt_blog_images_admin_delete')
  and coalesce(qual, '') || coalesce(with_check, '') like '%mt_tem_acesso%';
