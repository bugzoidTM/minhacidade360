# ADRs — decisões de arquitetura do MinhaCidade360

Formato: contexto → decisão → consequências → alternativas. `Aceita` = decidida pela engenharia dentro do
escopo da Fase 0 (sujeita ao gate de aprovação do dono). `Proposta` = **depende de decisão do dono**; o
código não presume a escolha.

| # | Título | Estado | Quem decide |
|---|---|---|---|
| [0001](0001-monorepo-e-stack.md) | Monorepo, linguagem e stack | Aceita (aprovada com a F0) | engenharia |
| [0002](0002-banco-postgres-postgis-rls.md) | PostgreSQL + PostGIS, migrações e RLS | Aceita | engenharia |
| [0003](0003-mapas-tiles-geocodificacao.md) | Mapa-base, tiles e geocodificação | **Decidida: A (PMTiles próprio)** — parecer ODbL pendente | dono (28/11/2026) |
| [0004](0004-autenticacao-e-mfa.md) | Autenticação e MFA | **Decidida: A (na API, Postgres próprio)** | dono (28/11/2026) |
| [0005](0005-mapa-3d-opcional.md) | Mapa 3D opcional (CesiumJS / God's Eye View) | Substituída pela 0016 | dono |
| [0006](0006-dados-privacidade-e-ia.md) | Dados, privacidade e uso de IA | Aceita (revisão jurídica pendente) | engenharia + jurídico |
| [0007](0007-pagamentos.md) | Pagamentos e cobrança | **Proposta** | **dono** (F2) |
| [0008](0008-multicidade.md) | Multicidade desde o dia zero | Aceita | engenharia |
| [0009](0009-superficie-publica-por-views.md) | Superfície pública de leitura por views (RLS nas tabelas) | Aceita | engenharia |
| [0010](0010-reivindicacao-de-perfil.md) | Reivindicação de perfil: decisão no banco, evidência cifrada | Aceita | engenharia |
| [0011](0011-moderacao-edicao-correcoes-denuncias.md) | Moderação: edição auditável, correções, denúncias e despublicação imediata | Aceita | engenharia |
| [0012](0012-revisao-candidatos-duplicidades-cadastro.md) | Revisão de candidatos, duplicidades (com redirecionamento) e dados cadastrais pela moderação | Aceita | engenharia |
| [0013](0013-csp-com-nonce.md) | CSP com nonce por requisição (scripts sem `'unsafe-inline'`) | Aceita | engenharia |
| [0014](0014-empresa-em-encerramento-e-retirada-pelo-importador.md) | Empresa falida ou em liquidação fora do guia; o importador retira o que saiu da fonte | Aceita | **dono** (29/11/2026) |
| [0015](0015-pwa-e-metricas-sem-dado-pessoal.md) | PWA só com a "casca" do site; métricas de uso sem dado pessoal | Aceita | engenharia |
| [0016](0016-explorer-com-componentes-do-gods-eye-view.md) | MinhaCidade360 Explorer com fork seletivo do God's Eye View (substitui a 0005) | **Aceita** (dono, 30/11/2026) | dono |
| [0017](0017-enriquecimento-e-geocodificacao-sem-custo.md) | Enriquecimento dos candidatos e geocodificação sem custo (sugestão, nunca publicação) | Aceita (2 pendências do dono/jurídico) | engenharia |

Mudança de decisão = nova ADR que **substitui** a anterior (não se reescreve ADR aceita).
