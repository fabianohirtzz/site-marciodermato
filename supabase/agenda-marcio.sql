-- Agenda do consultório (cópia do Gestão DS, sincronizada a cada 15 min pelo
-- workflow gestaods-sync). Projeto COMPARTILHADO com o HD360: prefixo mt_ e
-- leitura só para admin e secretaria da allowlist. Escrita só pela service key.
-- Idempotente: pode rodar de novo.

create table if not exists public.mt_agenda (
  hash text primary key,
  inicio timestamptz not null,
  fim timestamptz,
  tipo text,
  tipo_consulta text,
  convenio text,
  medico text,
  paciente_nome text,
  paciente_apelido text,
  paciente_celular text,
  primeiro_atendimento boolean not null default false,
  confirmado boolean not null default false,
  cancelado boolean not null default false,
  faltou boolean not null default false,
  finalizado boolean not null default false,
  em_atendimento boolean not null default false,
  em_espera boolean not null default false,
  cancelado_justificativa text,
  servicos jsonb not null default '[]'::jsonb,
  obs text,
  cadastrado_por text,
  telemedicina boolean not null default false,
  pagamento jsonb,
  lead_id uuid references public.mt_leads (id) on delete set null,
  sincronizado_em timestamptz not null default now()
);
create index if not exists mt_agenda_inicio on public.mt_agenda (inicio);
create index if not exists mt_agenda_celular on public.mt_agenda (paciente_celular);

-- Estado da sincronização (linha única): o painel mostra "atualizado há X min"
-- e acompanha o "Atualizar agora".
create table if not exists public.mt_agenda_sync (
  id integer primary key default 1,
  ultimo_ok timestamptz,
  ultimo_erro text,
  erro_em timestamptz,
  pedido_em timestamptz,
  rodando boolean not null default false,
  qtd integer,
  leads_avancados integer,
  constraint mt_agenda_sync_unica check (id = 1)
);
insert into public.mt_agenda_sync (id) values (1) on conflict (id) do nothing;

alter table public.mt_agenda enable row level security;
alter table public.mt_agenda_sync enable row level security;

drop policy if exists mt_agenda_ler on public.mt_agenda;
create policy mt_agenda_ler on public.mt_agenda
  for select to authenticated using (mt_tem_acesso(array['admin', 'secretaria']));

drop policy if exists mt_agenda_sync_ler on public.mt_agenda_sync;
create policy mt_agenda_sync_ler on public.mt_agenda_sync
  for select to authenticated using (mt_tem_acesso(array['admin', 'secretaria']));

revoke all on public.mt_agenda, public.mt_agenda_sync from anon;
