# ADR 0015 — PWA só com a "casca" do site; métricas de uso sem dado pessoal

**Estado:** Aceita (29/11/2026) · **Requisitos:** F1-07b (PWA), F1-07c (analytics) · **PRD:** §1 ("PWA instalável;
cache de interface, não de estoque ou preço como se fossem atuais"), F1-07 ("eventos sem dados pessoais
desnecessários"), métrica norte (contato iniciado, deduplicado, sem tráfego automatizado), retenção ("analytics agregados
12 meses") · **Complementa:** ADR 0006 (dados e privacidade), ADR 0013 (CSP)

## Contexto

O guia precisa ser instalável no celular (público da cidade usa mais o celular que o computador) e a NUTEF precisa
medir se o guia gera contato para as empresas — sem virar uma ferramenta de rastreamento de pessoas. R$ 0 e nenhum
serviço de terceiros (a CSP só permite a própria origem).

## Decisão

### PWA (F1-07b)
1. **Manifesto** (`app/manifest.ts`), ícones da marca (gerados de `public/icons/*.svg` com o Chromium do Playwright, sem
   biblioteca de imagem nova), inclusive o "maskable" para Android e o `apple-touch-icon`.
2. **Service worker próprio** (`public/sw.js`, ~80 linhas, sem biblioteca), registrado só no build de produção:
   - guarda **só a interface**: arquivos versionados do Next (`/_next/static`), ícones, o worker do mapa (`/vendor`) e a
     página **"Sem internet"** (`/offline`);
   - **navegação vai sempre à rede**; sem rede, aparece "Sem internet" — **nunca** uma cópia guardada de perfil, busca,
     conta ou moderação (endereço, horário e contato mudam; o PRD proíbe mostrar dado velho como atual);
   - `/api`, o mapa-base (`/tiles`) e qualquer outra coisa passam direto à rede.
   - O `sw.js` recebe a CSP estática (sem inline) e `Cache-Control: no-cache` (versão nova chega na hora).

### Métricas (F1-07c)
1. **O banco guarda só contadores** (`mc.analytics_daily`: dia no fuso da cidade × cidade × empresa × métrica ×
   detalhe). Nenhuma linha por evento; nenhum IP, navegador, identificador de pessoa, cookie, texto de busca ou horário
   mais fino que o dia.
2. **Métricas:** `visita` (cidade, mapa), `perfil` (perfil visto), `contato` (telefone, WhatsApp, e-mail, site,
   Instagram, Facebook e **rota** — a métrica norte "contato iniciado") e `busca` (com/sem resultado, **sem o texto**).
3. **Deduplicação e filtro na API, em memória:** robôs e ferramentas (User-Agent), pedido que não vem da própria página
   (`Sec-Fetch-Site`), quem liga "não me acompanhe" (GPC/DNT, também respeitado no navegador). Perfil e contato contam
   **uma vez por pessoa, por perfil, por dia**, com um hash de `IP + navegador + evento` sob um **sal aleatório que troca
   todo dia e só existe na memória** — não há como refazer a chave, ligar dias nem recuperar o IP.
4. **Não conta:** cidade fechada ou de teste, perfil fora do ar, canal que o perfil não publica (rota: só com endereço e
   pin públicos), equipe e o responsável pela própria empresa ("sem misturar ações de teste").
5. **Leitura só pela moderação da cidade** (`mc.analytics_summary`, aba "Números"); o runtime não acessa a tabela.
6. **Retenção de 12 meses** no expurgo diário que já existe (`mc.records_purge`, 04:30).

## Consequências

- Sem consentimento de cookies: não há cookie nem identificador novo; o evento vai só para a nossa API.
- O número é **subestimado** de propósito: Safari antigo sem `Sec-Fetch-Site`, quem usa "não me acompanhe" e quem
  bloqueia JavaScript não contam; um reinício da API no meio do dia pode contar a mesma pessoa duas vezes (o sal novo).
- "Contato iniciado" ≠ venda (o PRD distingue). Estatística por empresa para o próprio anunciante é a F2-04 (a tabela já
  serve; falta a tela e a regra de mínimo de contagem antes de mostrar).
- Página de empresa não funciona sem internet — é a regra, não um defeito.

## Alternativas

- *Google Analytics / Plausible / Umami hospedado:* terceiro na CSP, dado do visitante saindo da casa e custo; o Umami
  próprio seria mais um serviço na VPS para fazer o que uma tabela de contadores faz.
- *Log de eventos com ID anônimo persistente:* permite funil e retenção, mas é dado pessoal (pseudônimo) guardado por 12
  meses — além do que o PRD pede.
- *Cache de páginas de empresa para ler offline:* recusado pelo PRD (dado que muda mostrado como atual).
