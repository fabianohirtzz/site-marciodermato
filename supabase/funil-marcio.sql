-- Funil de leads e painel de métricas do Dr. Márcio.
-- Projeto Supabase COMPARTILHADO com o HD360: tudo com prefixo mt_ e acesso
-- só por allowlist (mt_painel_usuarios). Nunca "using (true)": o Auth é
-- compartilhado e qualquer usuário do HD360 estaria logado aqui também.
-- Idempotente: pode rodar de novo.

-- ── Allowlist ─────────────────────────────────────────────────────────────
create table if not exists public.mt_painel_usuarios (
  user_id uuid primary key references auth.users (id) on delete cascade,
  nome text not null,
  papel text not null check (papel in ('admin', 'secretaria', 'leitura')),
  criado_em timestamptz not null default now()
);

create or replace function public.mt_tem_acesso(papeis text[] default null)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.mt_painel_usuarios u
    where u.user_id = auth.uid()
      and (papeis is null or u.papel = any (papeis))
  );
$$;

revoke all on function public.mt_tem_acesso(text[]) from public;
grant execute on function public.mt_tem_acesso(text[]) to authenticated;

-- ── Leads ─────────────────────────────────────────────────────────────────
create table if not exists public.mt_leads (
  id uuid primary key default gen_random_uuid(),
  criado_em timestamptz not null default now(),
  nome text,
  telefone text,
  cidade text,
  motivo text,
  interesse text,
  origem text not null default 'outro'
    check (origem in ('google_ads', 'youtube', 'instagram', 'organico', 'chatgpt', 'indicacao', 'outro')),
  rastreio jsonb not null default '{}'::jsonb,
  particular boolean,
  etapa text not null default 'novo'
    check (etapa in ('novo', 'em_conversa', 'agendado', 'compareceu', 'faltou', 'fechou', 'perdido')),
  data_consulta date,
  compareceu boolean,
  valor_consulta numeric(12, 2),
  valor_orcado numeric(12, 2),
  valor_vendido numeric(12, 2),
  procedimentos text,
  motivo_perda text
    check (motivo_perda in ('nao_respondeu', 'achou_caro', 'queria_convenio', 'sem_agenda', 'ja_paciente', 'fora_da_regiao', 'outro')),
  obs text,
  registro text not null default 'manual'
    check (registro in ('planilha', 'manual', 'meutrack', 'whatsapp', 'site')),
  chave_import text,
  atualizado_em timestamptz not null default now(),
  constraint mt_leads_perdido_tem_motivo check (etapa <> 'perdido' or motivo_perda is not null),
  constraint mt_leads_fechou_tem_valor check (etapa <> 'fechou' or coalesce(valor_vendido, 0) > 0)
);

create unique index if not exists mt_leads_chave on public.mt_leads (registro, chave_import);
create index if not exists mt_leads_criado on public.mt_leads (criado_em desc);
create index if not exists mt_leads_telefone on public.mt_leads (telefone);

create table if not exists public.mt_lead_eventos (
  id bigint generated always as identity primary key,
  lead_id uuid not null references public.mt_leads (id) on delete cascade,
  de text,
  para text not null,
  em timestamptz not null default now(),
  por uuid
);
create index if not exists mt_lead_eventos_lead on public.mt_lead_eventos (lead_id, em);

create or replace function public.mt_leads_evento()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.mt_lead_eventos (lead_id, de, para, por) values (new.id, null, new.etapa, auth.uid());
  elsif new.etapa is distinct from old.etapa then
    insert into public.mt_lead_eventos (lead_id, de, para, por) values (new.id, old.etapa, new.etapa, auth.uid());
  end if;
  if tg_op = 'UPDATE' then
    new.atualizado_em := case when new.etapa is distinct from old.etapa then now() else old.atualizado_em end;
  end if;
  return new;
end;
$$;

drop trigger if exists mt_leads_evento_upd on public.mt_leads;
create trigger mt_leads_evento_upd before update on public.mt_leads
  for each row execute function public.mt_leads_evento();
drop trigger if exists mt_leads_evento_ins on public.mt_leads;
create trigger mt_leads_evento_ins after insert on public.mt_leads
  for each row execute function public.mt_leads_evento();

-- ── Investimento e métricas ───────────────────────────────────────────────
create table if not exists public.mt_investimento (
  mes date not null,
  canal text not null check (canal in ('google_ads', 'youtube_ads')),
  valor numeric(12, 2) not null default 0,
  cliques integer,
  meta numeric(12, 2),
  primary key (mes, canal)
);

create table if not exists public.mt_metricas (
  dia date not null,
  fonte text not null check (fonte in ('ga4', 'instagram', 'facebook', 'youtube')),
  metrica text not null,
  dimensao text not null default '',
  valor numeric not null,
  coletado_em timestamptz not null default now(),
  primary key (dia, fonte, metrica, dimensao)
);

-- ── RLS ───────────────────────────────────────────────────────────────────
alter table public.mt_painel_usuarios enable row level security;
alter table public.mt_leads enable row level security;
alter table public.mt_lead_eventos enable row level security;
alter table public.mt_investimento enable row level security;
alter table public.mt_metricas enable row level security;

drop policy if exists mt_usuarios_ler on public.mt_painel_usuarios;
create policy mt_usuarios_ler on public.mt_painel_usuarios
  for select to authenticated
  using (mt_tem_acesso() and (user_id = auth.uid() or mt_tem_acesso(array['admin'])));

drop policy if exists mt_leads_ler on public.mt_leads;
create policy mt_leads_ler on public.mt_leads
  for select to authenticated using (mt_tem_acesso());
drop policy if exists mt_leads_criar on public.mt_leads;
create policy mt_leads_criar on public.mt_leads
  for insert to authenticated with check (mt_tem_acesso(array['admin', 'secretaria']));
drop policy if exists mt_leads_editar on public.mt_leads;
create policy mt_leads_editar on public.mt_leads
  for update to authenticated
  using (mt_tem_acesso(array['admin', 'secretaria']))
  with check (mt_tem_acesso(array['admin', 'secretaria']));
drop policy if exists mt_leads_apagar on public.mt_leads;
create policy mt_leads_apagar on public.mt_leads
  for delete to authenticated using (mt_tem_acesso(array['admin']));

drop policy if exists mt_eventos_ler on public.mt_lead_eventos;
create policy mt_eventos_ler on public.mt_lead_eventos
  for select to authenticated using (mt_tem_acesso());

drop policy if exists mt_invest_ler on public.mt_investimento;
create policy mt_invest_ler on public.mt_investimento
  for select to authenticated using (mt_tem_acesso());
drop policy if exists mt_invest_gravar on public.mt_investimento;
create policy mt_invest_gravar on public.mt_investimento
  for insert to authenticated with check (mt_tem_acesso(array['admin']));
drop policy if exists mt_invest_editar on public.mt_investimento;
create policy mt_invest_editar on public.mt_investimento
  for update to authenticated
  using (mt_tem_acesso(array['admin'])) with check (mt_tem_acesso(array['admin']));

drop policy if exists mt_metricas_ler on public.mt_metricas;
create policy mt_metricas_ler on public.mt_metricas
  for select to authenticated using (mt_tem_acesso());

-- anon não recebe nada: sem grants explícitos e sem políticas para anon.
revoke all on public.mt_painel_usuarios, public.mt_leads, public.mt_lead_eventos,
  public.mt_investimento, public.mt_metricas from anon;
