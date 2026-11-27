# Funil de leads e painel de métricas · Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Kanban de leads com desfecho obrigatório, histórico importado da planilha e relatório mensal (funil, dinheiro, GA4, Meta, YouTube) dentro do `/painel/`.

**Architecture:** Lógica pura em módulos ESM testados com `node --test` (`painel/lib/*.js`, `tools/leads/lib/*.mjs`, `tools/metricas/lib/*.mjs`); telas finas em `painel/screens/*.js` que só leem/escrevem no Supabase. Tabelas `mt_*` no Supabase compartilhado com RLS por allowlist. Métricas externas coletadas por um workflow diário para a tabela `mt_metricas`.

**Tech Stack:** HTML/JS estático (ESM, sem bundler), supabase-js v2 via jsDelivr, Postgres/RLS no Supabase, Node 20 (`node --test`), GitHub Actions, Deno (Edge Function).

**Spec:** `docs/superpowers/specs/2026-11-26-funil-leads-painel-metricas-design.md`

## Global Constraints

- Prefixo `mt_` em toda tabela, função e política nova; projeto Supabase `euzmbswywwhmicjlszqw` (compartilhado com o HD360).
- Nenhuma política nova com `using (true)`; nenhuma política para `anon` nas tabelas de leads e métricas. Acesso só via `mt_tem_acesso()`.
- Etapas, exatamente: `novo`, `em_conversa`, `agendado`, `compareceu`, `faltou`, `fechou`, `perdido`.
- Origens: `google_ads`, `youtube`, `instagram`, `organico`, `chatgpt`, `indicacao`, `outro`.
- Motivos de perda: `nao_respondeu`, `achou_caro`, `queria_convenio`, `sem_agenda`, `ja_paciente`, `fora_da_regiao`, `outro`.
- Copy da interface em pt-BR, sem travessão (—), sem as palavras "antes"/"depois" em par comparativo.
- Nenhum dado de paciente no Git: `tools/leads/*.csv` e `tools/leads/*.sql` no `.gitignore`.
- Testes novos entram no glob do `npm test` (`tools/test/*.test.mjs` ou `painel/test/*.test.js`).
- Commits em pt-BR (`feat(funil): …`), terminando com `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Mudou `painel/styles.css` ou `painel/*.js`? O painel não usa `?v=`; confirmar no deploy que o navegador pegou a versão nova (hard reload).

## Review Focus

1. **Telefone em qualquer formato** (`(51) 99955-5244`, vazio, `5551999555244`, DDD de outro estado): normaliza para `55` + DDD + número; vazio vira `null`, nunca `"55"`. Teste em Task 2.
2. **Datas da planilha** `15/7/2026`, `07/05/2026` e linhas sem data (separadores "JUNHO", "SITE NOVO/AJUSTE..."): separador é ignorado, data de um dígito é aceita. Teste em Task 4.
3. **Mês sem investimento ou sem lead:** CPL, custo por consulta e retorno saem `null` (tela mostra "sem dados"), nunca `Infinity`/`NaN`. Teste em Task 3.
4. **Usuário do HD360 logado no painel do Dr.:** vê "Sem acesso a este painel", nenhuma consulta a leads é feita. Verificação SQL em Task 1 e teste em Task 6.
5. **Soltar card em Perdido/Fechou/Agendado e cancelar o diálogo:** o card volta para a coluna original e nada é gravado. Teste em Task 2 (`aplicarTransicao` sem extras → erro) e verificação manual em Task 6.

---

### Task 1: Banco — allowlist, tabelas e RLS

**Files:**
- Create: `supabase/funil-marcio.sql`
- Create: `tools/test/funil-sql.test.mjs`
- Modify: `.gitignore` (acrescentar `tools/leads/*.csv`, `tools/leads/*.sql`)

**Interfaces:**
- Produces: tabelas `mt_painel_usuarios(user_id uuid pk, nome text, papel text check in ('admin','secretaria','leitura'))`, `mt_leads` (colunas do spec §4 + `compareceu boolean`), `mt_lead_eventos(id, lead_id, de, para, em, por)`, `mt_investimento(mes date, canal text, valor numeric, cliques int, meta numeric, pk(mes,canal))`, `mt_metricas(dia date, fonte text, metrica text, dimensao text default '', valor numeric, pk(dia,fonte,metrica,dimensao))`.
- Produces: `mt_tem_acesso(papeis text[] default null) returns boolean` (security definer, `search_path = public`): true se `auth.uid()` está em `mt_painel_usuarios` e, quando `papeis` não é nulo, o papel está na lista.
- Produces: trigger `mt_leads_evento` que grava em `mt_lead_eventos` quando `etapa` muda e atualiza `atualizado_em`.
- Produces: índice único `mt_leads_chave` em `(registro, chave_import)` com coluna `chave_import text` (usada pelo importador, Task 4).

- [ ] **Step 1: Teste estático do SQL** — `funil-sql.test.mjs` lê `supabase/funil-marcio.sql` e afirma: (a) `enable row level security` para as 5 tabelas; (b) nenhuma ocorrência de `using (true)` nem `to anon`; (c) toda `create policy` usa `mt_tem_acesso(`; (d) `delete` em `mt_leads` exige `mt_tem_acesso(array['admin'])`.
- [ ] **Step 2:** `npm test` → falha (arquivo não existe).
- [ ] **Step 3:** escrever `funil-marcio.sql` idempotente (`create … if not exists`, `drop policy if exists`). Políticas: select/insert/update com `mt_tem_acesso()`; `mt_metricas` e `mt_investimento` insert/update só `admin`; `mt_painel_usuarios` select só da própria linha ou admin, sem insert pela API.
- [ ] **Step 4:** `npm test` → passa.
- [ ] **Step 5: Aplicar** via MCP Supabase (`apply_migration`, nome `mt_funil_leads`) e verificar com `execute_sql`: `set local role anon; select count(*) from mt_leads;` → erro de permissão ou 0; `select mt_tem_acesso();` como `postgres` → false.
- [ ] **Step 6: Allowlist inicial** — `select id, email from auth.users` filtrando o e-mail do usuário do painel do blog (o login usado hoje pelo Fabiano); inserir como `admin`. Não inserir usuários do HD360.
- [ ] **Step 7: Commit** `feat(funil): tabelas de leads, métricas e allowlist com RLS`.

### Task 2: Regras do funil (lógica pura)

**Files:**
- Create: `painel/lib/funil.js`
- Test: `painel/test/funil.test.js`

**Interfaces:**
- Produces: `ETAPAS` (array de `{id, rotulo}` na ordem do kanban, sem `faltou`), `ORIGENS`, `MOTIVOS_PERDA` (arrays `{id, rotulo}`).
- Produces: `normalizarTelefone(txt: string|null) -> string|null`.
- Produces: `aplicarTransicao(lead: object, para: string, extras?: object) -> {ok: true, patch: object} | {ok: false, falta: 'data_consulta'|'valor_vendido'|'motivo_perda'|'etapa_invalida'}`.
- Produces: `diasNaEtapa(lead: {atualizado_em: string}, hoje?: Date) -> number`.

- [ ] **Step 1: Testes**
```js
test('normalizarTelefone', () => {
  assert.equal(normalizarTelefone('(51) 99955-5244'), '5551999555244');
  assert.equal(normalizarTelefone('5551999555244'), '5551999555244');
  assert.equal(normalizarTelefone('(98) 98750-9980'), '5598987509980');
  assert.equal(normalizarTelefone(''), null);
  assert.equal(normalizarTelefone(null), null);
  assert.equal(normalizarTelefone('123'), null); // menos de 10 dígitos
});
test('agendado exige data', () => {
  assert.deepEqual(aplicarTransicao({etapa:'novo'}, 'agendado'), {ok:false, falta:'data_consulta'});
  assert.deepEqual(aplicarTransicao({etapa:'novo'}, 'agendado', {data_consulta:'2026-12-10'}).patch, {etapa:'agendado', data_consulta:'2026-12-10'});
});
test('fechou exige valor > 0', () => {
  assert.equal(aplicarTransicao({etapa:'compareceu'}, 'fechou', {valor_vendido:0}).falta, 'valor_vendido');
  assert.deepEqual(aplicarTransicao({etapa:'compareceu'}, 'fechou', {valor_vendido:14300, procedimentos:'MMP'}).patch,
    {etapa:'fechou', valor_vendido:14300, procedimentos:'MMP', compareceu:true});
});
test('perdido exige motivo da lista', () => {
  assert.equal(aplicarTransicao({etapa:'novo'}, 'perdido', {motivo_perda:'xyz'}).falta, 'motivo_perda');
  assert.equal(aplicarTransicao({etapa:'novo'}, 'perdido', {motivo_perda:'achou_caro'}).ok, true);
});
test('compareceu e faltou marcam o booleano', () => {
  assert.equal(aplicarTransicao({etapa:'agendado'}, 'compareceu').patch.compareceu, true);
  assert.equal(aplicarTransicao({etapa:'agendado'}, 'faltou').patch.compareceu, false);
});
test('etapa desconhecida', () => assert.equal(aplicarTransicao({etapa:'novo'}, 'xx').falta, 'etapa_invalida'));
```
- [ ] **Step 2:** `npm run test:painel` → falha.
- [ ] **Step 3:** implementar em `painel/lib/funil.js`. Telefone: só dígitos; 10–11 dígitos → prefixar `55`; 12–13 começando com `55` → manter; resto → `null`.
- [ ] **Step 4:** `npm run test:painel` → passa.
- [ ] **Step 5: Commit** `feat(funil): regras de etapa e normalização de telefone`.

### Task 3: Cálculo do relatório (lógica pura)

**Files:**
- Create: `painel/lib/relatorio.js`
- Test: `painel/test/relatorio.test.js`

**Interfaces:**
- Consumes: formato de linha de `mt_leads` e `mt_investimento` (Task 1).
- Produces: `resumoDoMes(leads: Lead[], investimentos: Inv[], mes: 'YYYY-MM') -> {funil:{leads, conversa, agendados, compareceram, fecharam}, perdas:[{motivo, n}], dinheiro:{investimento, cpl, custoConsulta, orcado, vendido, consultas, retorno, roi, ticketMedio}, porOrigem:[{origem, leads, vendido}]}`.
- Produces: `evolucao(leads, investimentos) -> [{mes:'YYYY-MM', leads, investimento, cpl, vendido}]` desde o mês mais antigo.

Definições (fixas): o lead pertence ao mês de `criado_em`. `conversa` = etapa ≠ `novo`. `agendados` = `data_consulta` não nula. `compareceram` = `compareceu === true`. `fecharam` = `valor_vendido > 0`. `consultas` = soma de `valor_consulta`. `retorno` = (vendido + consultas) ÷ investimento. `roi` = (vendido + consultas − investimento) ÷ investimento. `cpl` = investimento ÷ leads. `custoConsulta` = investimento ÷ compareceram. `ticketMedio` = vendido ÷ fecharam. Divisão por zero → `null`.

- [ ] **Step 1: Testes** — fixture com 4 leads de 2026-07 (um fechou 16226 com consulta 120, um compareceu, um agendado que faltou, um perdido `nao_respondeu`) e investimento 1343.37: afirmar `funil = {leads:4, conversa:4, agendados:3, compareceram:2, fecharam:1}`, `cpl ≈ 335.84`, `retorno ≈ (16226+120)/1343.37`, `perdas = [{motivo:'nao_respondeu', n:1}]`. Mês sem investimento → `cpl === null`, `retorno === null`. Mês sem leads → `ticketMedio === null` e nenhum `NaN` em `dinheiro`. `evolucao` devolve meses em ordem crescente e inclui mês com investimento mas zero leads.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** passa.
- [ ] **Step 5: Commit** `feat(funil): cálculo do relatório mensal`.

### Task 4: Importador da planilha

**Files:**
- Create: `tools/leads/lib/csv.mjs`, `tools/leads/lib/mapear.mjs`, `tools/leads/importar-planilha.mjs`
- Test: `tools/test/leads-import.test.mjs`

**Interfaces:**
- Consumes: `normalizarTelefone` de `painel/lib/funil.js` (import relativo).
- Produces: `parseCsv(texto: string) -> string[][]` (aspas, vírgula e quebra de linha dentro de campo).
- Produces: `mapearLinha(cols: Record<string,string>) -> Lead|null` (null para separador/sem nome), `mapearInvestimento(cols) -> Inv|null`, `paraBRL(txt) -> number|null` (`'R$ 16.226,00'` → 16226; `''` → null).
- Produces: CLI `node tools/leads/importar-planilha.mjs --leads <2026.csv> --invest <invest.csv> [--sql saida.sql]`: sem `--sql` imprime o resumo (total, por etapa, por origem, ignoradas com o motivo); com `--sql` escreve `insert … on conflict (registro, chave_import) do update` para `mt_leads` (`registro='planilha'`) e `on conflict (mes, canal)` para `mt_investimento` (`canal='google_ads'`).

`chave_import` = `data ISO + '|' + (telefone normalizado || nome em minúsculas sem acento)`. Mapeamento de etapa: tabela do spec §8, nesta precedência: vendido > 0 → `fechou`; compareceu = 1 → `compareceu`; agendamento ≥ 1 e compareceu = 0 → `faltou`; OBS com convênio/Unimed/plano → `perdido`/`queria_convenio`; OBS com "não respond"/"não retorn"/"nao respond" → `perdido`/`nao_respondeu`; agendamento ≥ 1 → `agendado`; contato ≥ 1 → `em_conversa`; senão `novo`. `data_consulta` não existe na planilha: para `agendado`/`compareceu`/`faltou`/`fechou`, usar a data do contato como aproximação e marcar `obs` com "[importado: data da consulta aproximada]". `particular`: SIM → true, NÃO → false. OBS + Objeções juntam em `obs`.

- [ ] **Step 1: Testes** com linhas reais anonimizadas: separador `['', 'JULHO', …]` → null; `'15/7/2026'` → `2026-07-15`; Danielle-like (vendido `R$ 16.226,00`) → `fechou`, `valor_vendido 16226`, `valor_orcado 14300`; Kátia-like (agendamento 1, compareceu 0, OBS "não aceitamos Unimed") → `faltou` (precedência agendamento/compareceu = 0 vem antes do convênio); "não respondeu" só com contato → `perdido`/`nao_respondeu`; `gclid=658as` em Tipo de anúncio → origem `google_ads`, `rastreio.gclid`; `parseCsv` com campo entre aspas contendo vírgula e `\n`; `paraBRL('R$ 0,00') === 0`, `paraBRL('3,00') === 3`.
- [ ] **Step 2:** falha. **Step 3:** implementar. **Step 4:** passa.
- [ ] **Step 5: Exportar** as abas "2026" e "INVESTIMENTO" como CSV (Drive MCP `download_file_content` com export CSV, ou o Fabiano baixa) para `tools/leads/` (gitignored). Rodar sem `--sql`, mostrar o resumo ao Fabiano/Carlos.
- [ ] **Step 6:** com o resumo aprovado, gerar `--sql tools/leads/import.sql` e aplicar via MCP `execute_sql`. Conferir `select etapa, count(*) from mt_leads group by 1` contra o resumo. Rodar de novo e conferir que a contagem não muda (idempotência).
- [ ] **Step 7: Commit** (só código e teste) `feat(funil): importador da planilha de leads`.

### Task 5: Acesso, navegação e kanban

**Files:**
- Modify: `painel/app.js` (sidebar com Funil · Relatório · Posts; rotas `#/funil`, `#/relatorio`; rota padrão `#/funil`; checagem de acesso)
- Modify: `painel/config.js` (`LEADS_TABLE='mt_leads'`, `EVENTOS_TABLE`, `INVEST_TABLE`, `METRICAS_TABLE`, `USUARIOS_TABLE`)
- Create: `painel/lib/acesso.js`, `painel/screens/funil.js`, `painel/screens/lead.js`
- Modify: `painel/styles.css`
- Test: `painel/test/acesso.test.js`

**Interfaces:**
- Consumes: `ETAPAS`, `ORIGENS`, `MOTIVOS_PERDA`, `aplicarTransicao`, `normalizarTelefone`, `diasNaEtapa` (Task 2).
- Produces: `papelDoUsuario(supabase) -> Promise<'admin'|'secretaria'|'leitura'|null>` em `acesso.js`; `telaInicial(papel) -> 'sem-acesso'|'#/funil'` (pura, testada).
- Produces: `renderFunil(work, {supabase, papel})`, `abrirLead(lead|null, {supabase, onSalvo})`.

Comportamento: papel `null` → tela "Sem acesso a este painel" com botão Sair, sem nenhuma consulta a `mt_leads`; Posts continua para quem tem papel. Kanban com as 6 colunas de `ETAPAS`; `faltou` aparece como selo em Agendado. Arrastar (HTML5 drag-and-drop) e, abaixo de 768px, um `<select>` de etapa no card. Transição que pede dado abre diálogo próprio (não `prompt()`); cancelar devolve o card e não grava. Busca nome/telefone, filtro origem e mês, filtro "Sem desfecho há mais de 30 dias". "+ Novo lead" e card aberto usam `abrirLead`. Papel `leitura` vê sem editar.

- [ ] **Step 1: Teste** `telaInicial(null) === 'sem-acesso'`, `telaInicial('secretaria') === '#/funil'`.
- [ ] **Step 2–4:** falha → implementar → passa.
- [ ] **Step 5: Verificar no navegador** (servidor local + Playwright, 1440px e 390px): login com o usuário admin; mover um lead de teste por todas as etapas; cancelar diálogo em Perdido devolve o card; `select para, count(*) from mt_lead_eventos where lead_id = <teste>` registra cada mudança; apagar o lead de teste. Console sem erros.
- [ ] **Step 6: Commit** `feat(funil): kanban de leads no painel com controle de acesso`.

### Task 6: Tela de relatório e lançamento de investimento

**Files:**
- Create: `painel/screens/relatorio.js`
- Modify: `painel/styles.css`

**Interfaces:**
- Consumes: `resumoDoMes`, `evolucao` (Task 3); `mt_metricas` (Task 1).
- Produces: `renderRelatorio(work, {supabase, papel})`.

Seletor de mês (padrão: mês anterior completo). Blocos do spec §5, na ordem 1 a 7. Evolução como gráfico de linhas em SVG inline (sem biblioteca). Valores em `Intl.NumberFormat('pt-BR', {style:'currency', currency:'BRL'})`; `null` → "sem dados". Admin vê "Lançar investimento" (mês, canal, valor, cliques, meta → upsert em `mt_investimento`). Blocos GA4/Instagram/Facebook/YouTube: sem linhas da fonte no mês → cartão "Aguardando acesso", com uma linha explicando o que falta.

- [ ] **Step 1: Verificar no navegador** com os dados importados: julho/2026 mostra o fechamento de R$ 16.226; totais de maio a outubro conferidos com a aba INVESTIMENTO (969,00 · 1.192,01 · 1.343,37 · 1.518,28 · 1.197,76 · 731,74). 390px sem rolagem horizontal.
- [ ] **Step 2: Commit** `feat(funil): relatório mensal no painel`.

### Task 7: Fechar a brecha do blog

**Files:**
- Create: `supabase/painel-acesso-blog.sql`
- Modify: `tools/test/funil-sql.test.mjs` (estender para o novo arquivo)

Troca `mt_posts_admin_all` (`to authenticated using (true)`) por `using (mt_tem_acesso(array['admin','secretaria'])) with check (…)`, e as políticas de escrita de `storage.objects` do bucket `marcio-blog-images` do mesmo jeito. Leitura pública de posts publicados e de imagens continua.

- [ ] **Step 1:** teste estático: o arquivo não contém `using (true)` em política de escrita e mantém `mt_posts_public_read`.
- [ ] **Step 2:** conferir antes que o usuário do painel está em `mt_painel_usuarios` como admin (Task 1 Step 6). Aplicar via MCP.
- [ ] **Step 3:** no navegador, logado: listar posts, salvar um rascunho e enviar uma imagem de teste; apagar ambos. Workflow `publish-blog.yml` usa service key, não é afetado (conferir rodando `gh workflow run publish-blog.yml --ref master` e acompanhando até success).
- [ ] **Step 4: Commit** `fix(painel): escrita no blog restrita à allowlist`.

### Task 8: Coletor de métricas

**Files:**
- Create: `tools/metricas/lib/google-auth.mjs` (JWT de conta de serviço com `node:crypto`, sem dependência), `tools/metricas/lib/ga4.mjs`, `tools/metricas/lib/meta.mjs`, `tools/metricas/lib/youtube.mjs`, `tools/metricas/coletar.mjs`
- Create: `.github/workflows/metricas.yml` (cron `0 9 * * *` UTC = 6h em Porto Alegre, + `workflow_dispatch`)
- Test: `tools/test/metricas.test.mjs`

**Interfaces:**
- Produces: cada fonte exporta `linhas(respostaApi, dia) -> [{dia, fonte, metrica, dimensao, valor}]` (pura, testada com fixtures de resposta) e `buscar(config, dias) -> Promise<respostaApi>`.
- Produces: `coletar.mjs` lê secrets `SUPABASE_URL`, `SUPABASE_SERVICE_KEY`, `GA4_PROPERTY_ID`, `GA4_SA_JSON`, `META_TOKEN`, `META_PAGE_ID`, `META_IG_ID`, `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN`; fonte sem secret é pulada com aviso (não falha); grava os últimos 3 dias com upsert em `mt_metricas`.

Métricas: GA4 `sessions`, `activeUsers`, `screenPageViews` total, por `pagePath` (top 10) e por `sessionSourceMedium` (top 10). Instagram `reach`, `follower_count`, e por mídia `reach`/`total_interactions` dos posts do período. Facebook página `page_impressions_unique`, `page_follows`. YouTube `views`, `subscribersGained`, `subscribersLost` total e `views` por vídeo (top 10).

- [ ] **Step 1:** testes de `linhas()` para as três fontes com respostas reais encurtadas (formato das APIs documentado), e de `google-auth` assinando com uma chave RSA gerada no teste (`crypto.generateKeyPairSync`) e verificando a assinatura.
- [ ] **Step 2–4:** falha → implementar → passa.
- [ ] **Step 5:** com cada acesso que chegar: cadastrar secrets (`gh secret set`), rodar `gh workflow run metricas.yml`, conferir linhas em `mt_metricas` e o bloco correspondente no relatório.
- [ ] **Step 6: Commit** `feat(metricas): coleta diária de GA4, Meta e YouTube`.

### Task 9: Porta de entrada de leads

**Files:**
- Create: `supabase/functions/mt-lead-entrada/entrada.js` (pura), `supabase/functions/mt-lead-entrada/index.ts`
- Test: `tools/test/lead-entrada.test.mjs`

**Interfaces:**
- Produces: `validarEntrada(body) -> {ok:true, lead} | {ok:false, erro}` (nome ou telefone obrigatório; origem fora da lista → `outro`; `registro` em `meutrack|whatsapp|site`).
- Produces: Edge Function `POST` com cabeçalho `x-mt-segredo` (secret `MT_LEAD_SEGREDO`); se houver lead com o mesmo telefone criado nos últimos 90 dias e etapa diferente de `fechou`/`perdido`, anexa o motivo em `obs` e devolve `{id, novo:false}`; senão cria em `novo` e devolve `{id, novo:true}`.

- [ ] **Step 1:** testes de `validarEntrada` (telefone normalizado; corpo vazio → erro; origem desconhecida → `outro`).
- [ ] **Step 2–4:** falha → implementar → passa.
- [ ] **Step 5:** deploy via MCP `deploy_edge_function`; `curl` sem segredo → 401; com segredo → cria lead de teste; repetir → `novo:false`; apagar o lead de teste.
- [ ] **Step 6: Commit** `feat(funil): endpoint de entrada de leads para MeuTrack e WhatsApp`.

### Task 10: Publicar e documentar

- [ ] `npm test` verde; push no master; `gh workflow run publish-blog.yml --ref master` e acompanhar até success (sobe o `/painel/` por FTP); `git pull --rebase`.
- [ ] Abrir `https://marciodermato.com.br/painel/#/funil` logado: kanban e relatório com os dados importados.
- [ ] Criar os usuários do Dr., da Clara e do Carlos quando os e-mails chegarem (Auth + `mt_painel_usuarios`: Dr. `admin`, Clara `secretaria`, Carlos `admin`).
- [ ] Atualizar o plano compartilhado (Fase 0/1/2) **só com confirmação do Fabiano**.

**Ordem para a prévia de 08/12:** Tasks 1 → 2 → 3 → 4 → 5 → 6 → 7 → 10. Tasks 8 e 9 seguem até 18/12, conforme os acessos chegarem.
