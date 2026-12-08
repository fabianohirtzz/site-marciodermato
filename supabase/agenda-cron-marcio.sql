-- Relógio da sincronização da agenda (o cron do GitHub pula execuções).
-- pg_cron chama a Edge Function mt-agenda-atualizar com uma chave guardada no
-- Vault; a função confere a chave e dispara o workflow gestaods-sync.
-- A chave é gerada dentro do banco e nunca sai dele. Idempotente.
create extension if not exists pg_cron;
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'mt_agenda_cron_key') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), 'mt_agenda_cron_key', 'Chave do cron da agenda (mt-agenda-atualizar)');
  end if;
end $$;

create or replace function public.mt_agenda_cron_confere(chave text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'mt_agenda_cron_key' and decrypted_secret = chave);
$$;
revoke all on function public.mt_agenda_cron_confere(text) from public, anon, authenticated;
grant execute on function public.mt_agenda_cron_confere(text) to service_role;

create or replace function public.mt_agenda_cron_disparar(completo boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform net.http_post(
    url := 'https://euzmbswywwhmicjlszqw.supabase.co/functions/v1/mt-agenda-atualizar',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      -- anon key (pública, a mesma do painel): só passa no verify_jwt; quem autoriza é a x-cron-key
      'Authorization', 'Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImV1em1ic3d5d3dobWljamxzenF3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA0NDEyODYsImV4cCI6MjA5NjAxNzI4Nn0.oSIv6fSKVxO9Umuii6xt98cT0yoSqepTIzVCdcocfuU',
      'x-cron-key', (select decrypted_secret from vault.decrypted_secrets where name = 'mt_agenda_cron_key')),
    body := jsonb_build_object('completo', completo));
end;
$$;
revoke all on function public.mt_agenda_cron_disparar(boolean) from public, anon, authenticated;

-- 15 em 15 min das 7h às 21h (Porto Alegre = UTC-3), seg a sáb; histórico completo às 3h.
select cron.unschedule(jobid) from cron.job where jobname in ('mt-agenda-sync', 'mt-agenda-sync-completo');
select cron.schedule('mt-agenda-sync', '*/15 10-23 * * 1-6', 'select public.mt_agenda_cron_disparar(false)');
select cron.schedule('mt-agenda-sync-completo', '0 6 * * *', 'select public.mt_agenda_cron_disparar(true)');
