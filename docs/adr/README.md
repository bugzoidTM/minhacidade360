# ADRs — decisões de arquitetura do MinhaCidade360

Formato: contexto → decisão → consequências → alternativas. `Aceita` = decidida pela engenharia dentro do
escopo da Fase 0 (sujeita ao gate de aprovação do dono). `Proposta` = **depende de decisão do dono**; o
código não presume a escolha.

| # | Título | Estado | Quem decide |
|---|---|---|---|
| [0001](0001-monorepo-e-stack.md) | Monorepo, linguagem e stack | Aceita | engenharia (dono aprova no gate F0) |
| [0002](0002-banco-postgres-postgis-rls.md) | PostgreSQL + PostGIS, migrações e RLS | Aceita | engenharia |
| [0003](0003-mapas-tiles-geocodificacao.md) | Mapa-base, tiles e geocodificação | **Proposta** | **dono** (+ parecer jurídico) |
| [0004](0004-autenticacao-e-mfa.md) | Autenticação e MFA | **Proposta** | **dono** |
| [0005](0005-mapa-3d-opcional.md) | Mapa 3D opcional (CesiumJS / God's Eye View) | **Proposta** | **dono** (F4) |
| [0006](0006-dados-privacidade-e-ia.md) | Dados, privacidade e uso de IA | Aceita (revisão jurídica pendente) | engenharia + jurídico |
| [0007](0007-pagamentos.md) | Pagamentos e cobrança | **Proposta** | **dono** (F2) |
| [0008](0008-multicidade.md) | Multicidade desde o dia zero | Aceita | engenharia |

Mudança de decisão = nova ADR que **substitui** a anterior (não se reescreve ADR aceita).
