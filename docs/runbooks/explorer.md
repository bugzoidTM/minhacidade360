# Runbook — MinhaCidade360 Explorer 3D (`/explorar`)

ADR 0016 · PRD v1.1 (F1B, F1C-02, F1C-05). O Explorer é um **stack separado** (`mc360x`) com um nginx somente leitura
servindo arquivos estáticos em `<host>/explorar/`. Ele não tem banco, segredo nem acesso privilegiado: lê a API pública
(`/api/v1`, pelo site) e o recorte de ruas (`/tiles`), na mesma origem. Sair do ar não afeta o guia.

## Peças

| Peça | Onde |
|---|---|
| Código | `apps/explorer` (Vue + Vite + CesiumJS; fork seletivo do God's Eye View em `vendor/`) |
| Imagem | `infra/docker/Dockerfile.explorer` → `mc360-explorer:<tag>` (nginx:alpine + `dist/` em `/usr/share/nginx/html/explorar`) |
| nginx | `infra/explorer/nginx.conf` (CSP sem `unsafe-eval`, `.gz` pronto, cache por tipo, `noindex`) |
| Stack | `infra/compose/stack.explorer.yml` → serviço `mc360x_explorer`, roteador Traefik `Host && PathPrefix(/explorar)` |
| Link no guia | variável `MC_EXPLORER_CIDADES` do `mc360_web` (vazia = sem link) |
| Verificação | `infra/monitoring/verifica-publico.mjs` com `EXPLORER=https://<host>` |

## Publicar (staging)

Na VPS, em `/root/minhacidade360` (código enviado por `git archive` do master, como o resto do stack):

```sh
docker start buildx_buildkit_mc360-build0 && docker buildx inspect --bootstrap mc360-build
nice docker buildx build --builder mc360-build -f infra/docker/Dockerfile.explorer \
  --build-arg VERSAO=<tag> -t mc360-explorer:<tag> --load .
docker stop buildx_buildkit_mc360-build0
MC_STAGING_HOST=minhacidade360.nutef.com MC_EXPLORER_IMAGE=mc360-explorer:<tag> \
  docker stack deploy -d --resolve-image never -c infra/compose/stack.explorer.yml mc360x
# link no guia só para as cidades listadas:
docker service update --env-add MC_EXPLORER_CIDADES=<cidade>[,<cidade>] mc360_web
```

Atualizar a versão: `docker service update --image mc360-explorer:<tag-nova> mc360x_explorer` (sobe a nova antes de
derrubar a velha; falhou o *healthcheck* ⇒ volta sozinho).

## Conferir

```sh
WEB=https://<host> API=https://<host>/api EXPLORER=https://<host> CITY=<cidade> node infra/monitoring/verifica-publico.mjs
```

Esperado nas linhas "Explorer:": página servida, CSP de script `'self' 'wasm-unsafe-eval'`, `noindex`, service worker
`no-cache` guardando só `/explorar/assets` e `/explorar/cesium`, código com cache imutável e gzip, arquivos do Cesium na
própria origem. No navegador: `/explorar/<cidade>` abre o 3D; `?leve=1` abre a versão leve sem baixar o Cesium.

## Voltar versão / tirar do ar

| Situação | Comando | Efeito |
|---|---|---|
| Versão nova com problema | `docker service rollback mc360x_explorer` | volta à imagem anterior |
| Tirar o Explorer do ar | `docker stack rm mc360x` + `docker service update --env-rm MC_EXPLORER_CIDADES mc360_web` | `/explorar` some; o guia segue igual (sem o link) |
| Só esconder o link no guia | `docker service update --env-rm MC_EXPLORER_CIDADES mc360_web` | Explorer continua acessível pelo endereço |

Nada disso mexe em banco, API, tiles ou volumes. **Nunca** `docker system prune -a` na VPS.

## Dados e privacidade

- O Explorer mostra **só** o que a API pública mostra (empresas publicadas da cidade aberta). Despublicar uma empresa
  ou fechar a cidade no guia vale no Explorer na hora: ele não guarda dados de empresas (o service worker só guarda
  arquivos estáticos; teste E2E e verificador conferem).
- Cidades de demonstração (`explorer-demo`, `cidade-sintetica`…) aparecem com "DADO DE TESTE".
- O recorte de ruas é processado no aparelho (ODbL: atribuição visível; nenhum banco derivado é gravado).

## Atualizar o código do God's Eye View

1. Clonar o original numa pasta isolada, no commit desejado; atualizar `commit` em `apps/explorer/gev.config.json`.
2. `pnpm --filter @mc360/explorer run gev:sincronizar <clone>` (recusa caminho vetado e pacote fora de `cesium`).
3. Revisar o diff de `vendor/`, rodar `pnpm verify`, registrar na ADR 0016.
4. Cesium: manter `cesium`, `@cesium/engine` e `@cesium/widgets` do MESMO release (`pnpm.overrides`) — ver ARMADILHAS.
