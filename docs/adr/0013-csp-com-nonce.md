# ADR 0013 — CSP com nonce por requisição (sem `'unsafe-inline'` em scripts)

**Estado:** Aceita (29/11/2026) · **Requisito:** F1-07e; pendência de segurança da ADR 0001 ("migrar para nonce antes do gate F1") · **Complementa:** ADR 0001

## Contexto

Desde a F0 a CSP do site tinha `script-src 'self' 'unsafe-inline'`, porque o Next injeta scripts de inicialização inline. Com `'unsafe-inline'`, uma falha de XSS (texto de empresa, correção ou denúncia que escapasse da escapação do React) executaria código no navegador de quem modera — que tem sessão com poder de publicar, suspender e decidir posse. A F1 trouxe telas autenticadas e conteúdo vindo de terceiros (correções, denúncias, dados importados): era a hora de fechar.

## Decisão

1. **Nonce novo a cada requisição** (128 bits, `crypto.getRandomValues`) gerado em `apps/web/src/proxy.ts` (convenção do Next 16, antigo *middleware*). A política vai na resposta e no cabeçalho da requisição; o Next extrai o nonce e o põe sozinho em todos os seus `<script>`. O nosso único script próprio (JSON-LD do perfil) lê `x-nonce`. O cliente nunca escolhe o nonce (o cabeçalho é sobrescrito) e um nonce malformado é recusado na montagem da política.
2. **`script-src 'self' 'nonce-…' 'strict-dynamic'`** — sem `'unsafe-inline'`; `'unsafe-eval'` e `ws:` só em desenvolvimento. `'strict-dynamic'` confia no que um script com nonce carregar (pedaços do Next e o MapLibre sob demanda); `'self'` fica para navegadores só com CSP 2. Manipuladores inline (`onerror=…`) ficam bloqueados.
3. **Toda página é renderizada por requisição** (`await connection()` no layout raiz): página pré-gerada no build não teria nonce. Custo: nenhuma página estática — aceitável num site que já era quase todo dinâmico (busca, perfil, contas).
4. **Estilos continuam com `'unsafe-inline'`** (risco aceito): atributos `style` do React e do MapLibre e os `<style>` do modo de desenvolvimento. Estilo injetado não executa código; o grosso do risco de XSS está nos scripts.
5. **Fora do proxy:** `/api/*` (as respostas mantêm os cabeçalhos da PRÓPRIA API, como a CSP `sandbox` do download das provas — ver F1-05c), estáticos do Next, `/vendor` (o worker do MapLibre recebe uma CSP estática sem inline, pelo `next.config.ts`), saúde, robots, sitemap e pré-buscas do roteador.

## Consequências

- Verificado no build de produção no navegador: todos os `<script>` com o nonce, nonce diferente a cada requisição, mapa (worker + pedaço sob demanda), login e telas da moderação funcionando; HTML injetado com `onerror` foi bloqueado (`script-src-attr`). O verificador público confere a política e o nonce dos scripts a cada execução.
- Qualquer script novo de terceiros (analytics, mapa-base de fora) precisa entrar pela política — e a regra da casa continua: nenhum host de terceiros.
- Fim do cache estático de página no servidor do Next; o cache de dados (`revalidate` de 30 s) continua.

## Alternativas

- *Hashes dos scripts inline*: não serve — o Next gera scripts com conteúdo diferente por página e por requisição.
- *Manter `'unsafe-inline'` com CSP de "relatório"*: só observa, não protege.
- *Nonce também em estilos*: quebraria atributos `style` e o modo dev; ganho pequeno frente ao custo.
