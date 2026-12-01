# Etapa 3 — Segurança, isolamento, restauração, fechamento da cidade e preparação jurídica (evidências)

**Data:** 01/12/2026 · **Missão de lançamento** (PRD v1.1, Fase 1C) · **Staging:** `mc360-api:f26`, `mc360-web:f17`,
`mc360-explorer:x4`, esquema 0024 · Verificador público **70/70** (65 internos + 5 pela borda).

> Nada foi publicado: Teixeira de Freitas segue em preparação (1.542 candidatos `importado`).

## 1. Fechar a cidade e despublicar — incluindo o Explorer

| Caso | Como foi provado | Resultado |
|---|---|---|
| Tirar um perfil do ar (moderação) | E2E `03-moderacao`: o perfil dá 404 no guia **e some da lista do Explorer** (modo leve = pins da API); devolver traz de volta nos dois | ✅ |
| Abrir a cidade | E2E `09-abertura`: o Explorer abre a cidade aberta | ✅ |
| Fechar a cidade ("tirar a cidade do ar") | E2E `09-abertura`: guia 404; Explorer diz "Esta cidade ainda não está aberta ao público." **com 3D e no modo leve**; o botão volta ao início do guia | ✅ (achado e corrigido, abaixo) |
| Cache | API pública: `max-age=10, stale-while-revalidate=20` — um navegador pode mostrar dado antigo por **até ~30 s**; o service worker do Explorer guarda só código (`/explorar/assets`, `/explorar/cesium`), nunca dados (E2E `10-explorer`) | Documentado |

**Achado corrigido:** no modo leve (celular fraco ou `?leve=1`), uma cidade fechada aparecia como "seu aparelho não
roda 3D" — o motivo errado. Agora a resposta 404 da API vira a mensagem de cidade fechada em qualquer aparelho, e o link
de volta vai à página inicial do guia (o mapa da cidade também é 404).

## 2. Auditoria de segurança e isolamento (staging)

### Por fora (internet)

| Verificação | Resultado |
|---|---|
| Portas abertas na VPS | 22, 80, 443. **Fechadas:** 3000, 4000, 5432, 8080, 8443 (banco, API, site e Explorer só pelo Traefik) |
| HTTP → HTTPS | 308 permanente |
| HSTS | **Achado:** só a API tinha. **Corrigido:** middleware `mc360-hsts` (1 ano) no guia, mapas e Explorer — conferido pelo verificador na borda |
| CSP, `X-Frame-Options`/`frame-ancestors`, `nosniff`, `Referrer-Policy`, `noindex` | Presentes no guia e no Explorer (CSP do guia com nonce; Explorer `'self' 'wasm-unsafe-eval'`) |
| `Permissions-Policy` | **Achado:** faltava no Explorer. **Corrigido** (câmera, microfone, localização e pagamento desligados) |
| Mapas de código-fonte (`.map`) | 404 no guia e no Explorer |
| Sondas internas (`/api/healthz`, `/api/readyz`, `/api/metrics`) | 404 |
| Travessia de pasta (`/explorar/../../etc/passwd`, `/tiles/../`) | 400/404 (`.git/config` devolve a página do app, não o arquivo) |
| Teixeira de Freitas (cidade em preparação) | 404 na API e no guia; Explorer: "não está aberta" |

### Por dentro (VPS)

| Verificação | Resultado |
|---|---|
| Segredos | Só Docker secrets (`*_FILE`); nenhuma senha em variável de ambiente |
| Banco | Só na rede interna (`mc360_interna`, `internal: true`); papéis sem superusuário nem BYPASSRLS; papéis de execução sem login; **RLS em todas as tabelas** (0 sem) |
| Processos | API e site como `node` (uid 1000); PostgreSQL como `postgres`; nginx com mestre root e trabalhadores `nginx` (padrão da imagem) |
| Limites | Todos os serviços com teto de CPU e memória |
| Dados de empresas na VPS | `/root` é 700; pastas do recorte do CNPJ e da Etapa 2 fechadas em 700 |
| Backups | Diário 04:15, cifrado (AES-256), retenção 14 dias; **sem cópia fora da VPS** (decisão do dono pendente) |
| Expurgo (LGPD) | Diário 04:30: documentos 90 dias, correções/denúncias/histórico 12 meses — funcionando |

**Achado mais importante — corrigido:** a API estava também na rede compartilhada `Nutef` (77 contêineres de outros
serviços; é por ela que manda e-mail ao servidor próprio) e confiava em **qualquer** `X-Forwarded-For` e em **qualquer**
endereço privado. Um contêiner vizinho podia chamá-la sem limite e forjar o IP do visitante.

- `MC_INTERNAL_NETS` (sub-rede da `mc360_interna`): única rede confiável para `X-Forwarded-For` e para a isenção do
  limite por IP (`apps/api/src/internal.ts`, testes em `apps/api/test/limite-interno.test.ts`).
- A API perdeu o roteador próprio no Traefik: o `/api/v1` público passa pelo repasse do site (que leva o
  `X-Forwarded-For` do visitante e já está sob o limite por visitante da borda).
- **Prova na VPS:** vizinho na rede `Nutef`, 310 chamadas trocando o `X-Forwarded-For` a cada uma → **38 recusadas
  (429)**; o próprio stack, 310 chamadas sem `X-Forwarded-For` → 0 recusadas. O e-mail continua pela `Nutef`.
- Resíduo aceito: o vizinho ainda lê `/readyz` (versão do esquema e "banco ok"; sem segredo).

### Recomendações (não aplicadas — decisão do dono ou da máquina inteira)

1. **Firewall do host:** a VPS não tem firewall de entrada (`INPUT ACCEPT`); hoje nada do MinhaCidade360 publica porta,
   mas qualquer serviço que publique fica exposto. Vale para a VPS toda (outros projetos) — decisão do dono.
2. nginx sem privilégio (`nginx-unprivileged`) e sistema de arquivos só leitura nos serviços estáticos (Explorer e mapas).
3. Swap da VPS cheia (8,2/8,2 GB) e CPU roubada pelo provedor (`%steal` médio 11%, pico 47%): alerta da máquina.

## 3. Teste de restauração (esquema 0024)

Backup novo pelo mesmo script do cron (`mc360-20261201T181910Z.dump.enc`, 7,2 MB, cifrado) restaurado num banco
temporário do servidor e comparado com a origem tabela a tabela (contagem + hash do conteúdo):
**32 tabelas idênticas** — inclusive as 1.542 sugestões da Etapa 2 e as 24 migrações; banco temporário apagado.

**Achado corrigido:** `infra/backup/restore-test.sh` abortava com código 141 e **sem mensagem**: `grep | head -1` com
`pipefail` mata o `grep` por SIGPIPE ao ler a versão "16.15". Trocado por `awk 'NR == 1'`.

## 4. Monitoramento de 72 h (parcial)

Rodando de 01/12 09:27 a 04/12 09:27 (`/root/mc360-monitor/20261201-0927.csv`). Parcial de **6,1 h (73 amostras)**:

| Endereço | Disponibilidade | Latência média | p95 | máx |
|---|---|---|---|---|
| Página da cidade | 100% | 110 ms | 223 ms | 415 ms |
| API: pins do mapa | 100% | 103 ms | 169 ms | 330 ms |
| Explorer | 100% | 33 ms | 47 ms | 71 ms |

Serviços do MinhaCidade360: 294 MB de memória em média (pico 319 MB), CPU média 7,5%. Máquina: `%steal` médio 10,9%
(pico 47%), swap 8,1–8,2 GB de 8,2 GB. A partir das ~15:37 o `/api/v1` passa pelo site (correção acima): comparar a
latência dos pins antes e depois no resumo final (04/12).

## 5. Preparação jurídica (rascunhos para aprovação — nada publicado)

- `docs/legal/termos-de-uso-RASCUNHO.md`
- `docs/legal/politica-de-privacidade-RASCUNHO.md` (a partir do mapa de dados real)
- `docs/legal/canal-de-suporte-RASCUNHO.md` (e-mail próprio, prazos, respostas-modelo; nada criado)
- `docs/legal/pendencias-juridicas.md` — **lista única**: CNPJ, LGPD do endereço de PJ, ODbL (mapa e pin), CNES,
  God's Eye View, marca no INPI, termos/privacidade, DPO, transferência internacional, backup externo, retenção.

## 6. Celular real e leitor de tela

Roteiro do dono ampliado (`docs/qa/wcag-roteiro-manual.md`, seção E): tempo do Explorer em 4G de verdade, celular
fraco e modo leve, TalkBack/NVDA no Explorer e nas telas novas da moderação, cidade fechada. Depende do dono (aparelho
físico e leitor de tela).

## 7. O que depende do dono

1. **Backup externo** (R$ 0): Cloudflare R2 na camada gratuita **ou** cópia diária puxada pelo PC.
2. Aprovar/completar os rascunhos jurídicos (CNPJ da NUTEF, foro, DPO, e-mail de suporte).
3. Firewall do host da VPS (vale para todos os projetos).
4. Roteiro manual no celular e com leitor de tela.
