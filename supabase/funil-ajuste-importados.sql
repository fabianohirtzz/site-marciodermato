-- Ajuste único depois da importação de 03/12/2026 (rodar no SQL Editor).
-- 1. Apaga o lead criado no teste do painel.
-- 2. "Dias parado" dos importados passa a contar desde o contato, não desde a importação.
--    O gatilho mt_leads_evento preserva atualizado_em quando a etapa não muda,
--    por isso ele é desligado só dentro desta transação.
begin;
delete from public.mt_leads where nome = 'TESTE CLAUDE (apagar)' and registro = 'manual';
set local session_replication_role = replica;
update public.mt_leads set atualizado_em = criado_em where registro = 'planilha';
commit;

-- Conferência: leads = 127, fora = 0.
select (select count(*) from public.mt_leads) as leads,
       (select count(*) from public.mt_leads where registro = 'planilha' and atualizado_em <> criado_em) as fora;
