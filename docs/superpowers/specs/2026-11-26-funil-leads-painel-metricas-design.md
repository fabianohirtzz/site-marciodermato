# Funil de leads e painel de métricas

> Spec de design. Dr. Márcio Teixeira · 26/11/2026
> Status: aguardando revisão do Fabiano antes do plano de implementação.
> Origem: reuniões de 17/11 e 24/11/2026 (Fases 1 e 2 do plano de automações).

---

## 1. O problema

Os leads vivem na planilha "DADOS Dr.Marcio" (Google Sheets do Carlos). Ela tem as colunas
certas, mas a maior parte das linhas para no "Contato = 1": não se sabe se o lead agendou,
sumiu ou desistiu. Na reunião de 17/11 isso tomou meia hora, e o Dr. pediu o desfecho de
cada lead e os números prontos antes da reunião.

Ao mesmo tempo, os números de site, Instagram/Facebook e YouTube estão espalhados em três
ferramentas, e o Dr. não tem tempo de abrir nenhuma.

**Regra do desenho:** o lead só sai do funil com um desfecho. "Perdido" sem motivo não é
aceito.

---

## 2. Escopo

**Dentro (até 18/12, prévia em 08/12):**

1. Funil de leads no `/painel/` (kanban), com entrada manual e histórico importado da planilha.
2. Relatório mensal do funil: leads, agendamentos, comparecimento, fechamentos, faturamento,
   investimento, CPL, custo por consulta e retorno.
3. Painel de métricas: Google Analytics 4, Meta (Instagram e Facebook) e YouTube.

**Fora (por enquanto):**

- **Entrada automática do lead do site.** Todo "Agende sua consulta" abre o quiz do MeuTrack
  (do Carlos). Como o lead chega ao nosso funil é decisão do Carlos (webhook do MeuTrack,
  formulário próprio, ou funil dentro do MeuTrack). O desenho deixa a porta pronta: ver §6.
- WhatsApp automatizado (Fase 3, janeiro). Ele vai escrever na mesma tabela de leads.
- Ficha cadastral em conversa (aguarda resposta sobre a API do Gestão DS).

---

## 3. Decisões

| Decisão | Escolha | Motivo |
|---|---|---|
| Onde fica | No `/painel/` que já existe (blog) | Um login só para o Dr. e a secretária. Mesma pilha: HTML estático + Supabase. |
| Banco | Supabase compartilhado com o HD360, prefixo `mt_` | Mesmo padrão do blog. |
| Quem acessa | **Lista própria** `mt_painel_usuarios` | O Auth é compartilhado com o HD360, e a política atual do blog libera qualquer usuário logado. Dado de paciente não pode ficar assim (§7). |
| Etapas | Manuais até janeiro (arrastar no kanban) | Até o WhatsApp entrar, a secretária é quem sabe o que aconteceu. Em janeiro o robô passa a mover sozinho. |
| Histórico | Importar a planilha desde maio/2026 | O painel abre com o CPL e o retorno que o Carlos já apresentou. |
| Métricas externas | Coleta diária para uma tabela de cache | O painel lê do banco, rápido e sem expor tokens no navegador. As APIs têm cota e são lentas. |
| Coletor | Script Node no GitHub Actions (cron diário) | O repositório já tem Actions com os secrets do Supabase. Sem servidor novo. |

---

## 4. Modelo de dados

### `mt_leads`

| Coluna | Tipo | Observação |
|---|---|---|
| `id` | uuid | |
| `criado_em` | timestamptz | data do primeiro contato (planilha: "Data") |
| `nome`, `telefone`, `cidade` | text | |
| `motivo` | text | "Motivo do contato", texto livre |
| `interesse` | text | tratamento ou área (ex. MMP capilar, melasma, olheiras) |
| `origem` | text | `google_ads`, `youtube`, `instagram`, `organico`, `chatgpt`, `indicacao`, `outro` |
| `rastreio` | jsonb | gclid, utm_*, id do lead no MeuTrack (quando houver) |
| `particular` | boolean | "Consulta particular?" (SIM/NÃO); nulo quando não informado |
| `etapa` | text | `novo`, `em_conversa`, `agendado`, `compareceu`, `faltou`, `fechou`, `perdido` |
| `data_consulta` | date | obrigatória para entrar em `agendado` |
| `valor_consulta` | numeric | |
| `valor_orcado` | numeric | "Plano de tratamento orçado" |
| `valor_vendido` | numeric | obrigatório (> 0) para entrar em `fechou` |
| `procedimentos` | text | "Procedimento contratado" |
| `motivo_perda` | text | obrigatório em `perdido`: `nao_respondeu`, `achou_caro`, `queria_convenio`, `sem_agenda`, `ja_paciente`, `fora_da_regiao`, `outro` |
| `obs` | text | "OBS." + "Objeções de fechamento" |
| `registro` | text | de onde veio o registro: `planilha`, `manual`, `meutrack`, `whatsapp` |
| `atualizado_em` | timestamptz | |

`compareceu` não é final: o lead fica ali com o orçamento até virar `fechou` ou `perdido`
(o Dr. lembrou que planos fecham semanas depois). "Faltou" pode voltar para `agendado`.

### `mt_lead_eventos`

Uma linha por mudança de etapa: `lead_id`, `de`, `para`, `em`, `por` (usuário). Dá o
tempo médio entre etapas e a auditoria de quem mexeu.

### `mt_investimento`

`mes` (date, dia 1), `canal` (`google_ads`, `youtube_ads`), `valor`, `cliques`, `meta`.
Preenchida à mão pelo Carlos no painel (a aba INVESTIMENTO da planilha é importada).
Integração com a API do Google Ads fica para depois, porque exige token de desenvolvedor
aprovado.

### `mt_metricas`

Cache diário das APIs: `dia`, `fonte` (`ga4`, `instagram`, `facebook`, `youtube`),
`metrica`, `dimensao` (ex. página, post, vídeo; nulo para o total), `valor`. Chave única em
(`dia`, `fonte`, `metrica`, `dimensao`), para a coleta poder rodar de novo sem duplicar.

### `mt_painel_usuarios`

`user_id`, `nome`, `papel` (`admin`, `secretaria`, `leitura`). Só quem está aqui vê leads
e métricas.

---

## 5. Telas do painel

A barra lateral ganha três itens: **Funil**, **Relatório** e **Posts** (o que já existe).

### Funil (kanban)

- Colunas: Novo · Em conversa · Agendado · Compareceu · Fechou · Perdido. "Faltou" aparece
  como selo no card de Agendado, não como coluna, para o quadro caber na tela.
- Card: nome, interesse, origem (selo), dias parado na etapa, data da consulta quando houver.
- Arrastar entre colunas; no celular, um seletor de etapa no card (arrastar no toque é ruim).
- Ao soltar em **Agendado**, pede a data da consulta. Em **Fechou**, pede valor vendido e
  procedimentos. Em **Perdido**, pede o motivo. Sem isso o card volta.
- Botão "+ Novo lead" com nome, telefone, motivo, origem.
- Busca por nome ou telefone e filtro por origem e por mês.
- Card aberto: todos os campos editáveis + histórico de etapas.

### Relatório

Seletor de mês (padrão: mês anterior completo, para a reunião). Blocos:

1. **Funil do mês:** leads → em conversa → agendados → compareceram → fecharam, com a queda
   entre etapas. Motivos de perda em ordem.
2. **Dinheiro:** investimento, CPL, custo por consulta, orçado, vendido, retorno (vendido ÷
   investido) e ticket médio. Mesmas fórmulas que o Carlos usou em 24/11 (ROI 233%).
3. **Por origem:** leads e vendido por origem, para comparar cabelo e pele quando a
   campanha estiver no `interesse`.
4. **Evolução:** leads, CPL e vendido mês a mês desde maio.
5. **Site (GA4):** visitas, páginas mais vistas, origem do tráfego (incluindo IAs).
6. **Instagram e Facebook:** alcance, seguidores, posts com mais alcance e interação.
7. **YouTube:** visualizações e inscritos, episódios e cortes com mais visualizações.

Os blocos 5 a 7 mostram "Aguardando acesso" até as credenciais existirem, para a prévia de
08/12 não depender delas.

---

## 6. Porta de entrada para o MeuTrack e o WhatsApp

Uma Edge Function `mt-lead-entrada` aceita `POST` com um segredo no cabeçalho e um JSON
(`nome`, `telefone`, `motivo`, `origem`, `rastreio`, `registro`). Ela cria o lead em `novo`
ou, se o telefone já existir nos últimos 90 dias, anexa ao lead aberto. O telefone é
normalizado (só dígitos, com DDI 55).

Seja qual for a decisão do Carlos, o MeuTrack (ou um formulário nosso) só precisa chamar essa
URL. O motor de WhatsApp de janeiro usa a mesma função.

---

## 7. Segurança e LGPD

- Leads têm nome, telefone e motivo de consulta, às vezes com detalhe de saúde. Nada disso é
  público.
- RLS em todas as tabelas novas: `select/insert/update` só para `auth.uid()` presente em
  `mt_painel_usuarios`. Nenhuma política para `anon`. `delete` só para `admin`.
- O blog (`mt_posts`) também passa a usar a lista, corrigindo a brecha atual. Isso é feito
  junto, num passo separado e testado, para não derrubar o painel do blog.
- Tokens do Google, da Meta e do YouTube ficam nos secrets do GitHub Actions, nunca no
  navegador nem no repositório.
- A importação lê um CSV exportado da planilha que fica fora do Git (`tools/leads/*.csv` no
  `.gitignore`).

---

## 8. Importação da planilha

Script `tools/leads/importar-planilha.mjs`, lendo o CSV da aba "2026" e a aba
"INVESTIMENTO". Idempotente (chave: data + telefone, ou data + nome quando não há telefone).

| Planilha | Vira |
|---|---|
| Linhas "JUNHO", "JULHO", "SITE NOVO/AJUSTE..." | ignoradas (separadores) |
| Data `15/7/2026` ou `07/05/2026` | `criado_em` |
| Valor vendido > 0 | `fechou` |
| Compareceu = 1 | `compareceu` |
| Agendamento ≥ 1 e Compareceu = 0 | `faltou` (selo em Agendado) |
| Agendamento ≥ 1, Compareceu vazio | `agendado` |
| OBS com "não respond" / "não retorn" | `perdido`, `nao_respondeu` |
| OBS com convênio/Unimed/plano | `perdido`, `queria_convenio` |
| Só Contato ≥ 1 | `em_conversa` |
| Tipo de anúncio com `gclid=` | origem `google_ads`, gclid em `rastreio` |
| Sem origem | `outro` |

Antes de gravar, o script imprime um resumo (quantos em cada etapa, linhas ignoradas) para
conferir com o Carlos. Leads antigos sem desfecho ficam em `em_conversa` e aparecem num
filtro "Sem desfecho há mais de 30 dias", para a secretária fechar.

---

## 9. Coleta das métricas (cron diário)

`tools/metricas/coletar.mjs`, rodado por um workflow novo `metricas.yml` às 6h, grava os
últimos 3 dias (dados do GA4 e da Meta mudam por até 48 h).

| Fonte | API | Acesso necessário |
|---|---|---|
| Site | Google Analytics Data API | Conta de serviço como Leitor na propriedade GA4 |
| Instagram, Facebook | Meta Graph API (insights) | Usuário do sistema no Business Manager com a página e o Instagram, token de longa duração |
| YouTube | YouTube Analytics API + Data API | OAuth do dono do canal (refresh token) |

O GTM tem duas propriedades GA4 (`G-KMVND5VXHZ` e `G-68Z6E5ZCBY`). Usar a que tem o
histórico mais longo; confirmar qual.

---

## 10. Entregas

| Data | Entrega |
|---|---|
| até 02/12 | Tabelas, RLS, lista de usuários, importação conferida |
| até 05/12 | Kanban e card de lead funcionando |
| **08/12** | **Prévia na reunião:** funil + relatório com dados da planilha (+ GA4 se o acesso chegar) |
| até 18/12 | Meta e YouTube no relatório, ajustes da prévia, treino da secretária |

---

## 11. O que precisamos receber

- Acesso de Leitor à propriedade GA4 para a conta de serviço (o e-mail é gerado no passo 1).
- Usuário do sistema no Business Manager da Meta com a página e o Instagram do Dr.
- Login do dono do canal do YouTube para autorizar a leitura (uma vez).
- E-mails do Dr., da Clara e do Carlos para criar os acessos.
- Confirmação do Carlos sobre a planilha: a aba "2026" é a única fonte, e o que significa
  "Contato = 2 ou 3".

## 12. Perguntas em aberto

1. Como o lead do MeuTrack chega ao funil (decisão do Carlos, §6).
2. Qual propriedade GA4 usar.
3. O Carlos continua lançando o investimento mensal à mão, ou vale buscar a API do Google Ads
   depois.
