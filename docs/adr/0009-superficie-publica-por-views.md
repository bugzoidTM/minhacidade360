# ADR 0009 — Superfície pública de leitura por views (RLS continua nas tabelas)

**Estado:** Aceita (28/11/2026) · **Requisitos:** F1-02, F1-03, F1-04, PRD §5.3 (p95 ≤ 700 ms) e §8 (privacidade) · **Complementa:** ADR 0002

## Contexto

O ADR 0002 manda o RLS valer em **todas** as tabelas, e a API pública lia direto das tabelas como `mc_app`
anônimo. Medido no PostgreSQL 16 real da VPS (28/11/2026), com a mesma consulta de busca:

| Quem executa | Tempo por busca (≈ 3 mil perfis) |
|---|---|
| Superusuário (RLS ignorado) | ≈ 17 ms |
| `mc_app` anônimo (RLS por linha) | ≈ 1.000 ms (53 s sob 20 req/s com 12 mil perfis) |

Causa: cada empresa é testada contra **todas** as políticas — inclusive a de leitura privada, que chama
`mc.can()` por linha — e os operadores do `pg_trgm` não são *leakproof*, então o planejador não pode usar o
índice de trigramas antes de aplicar as políticas. O `EXPLAIN` como superusuário escondeu o problema: só a
medição **com o papel real** o revelou.

## Decisão

A leitura **pública** passa por views `mc.v_public_*` (migração 0012), pertencentes ao dono do esquema (que não
está sujeito ao RLS, pois ele é *habilitado*, não *forçado*) e que carregam **no próprio corpo** a regra de
visibilidade: empresa `publicado` de cidade `publica` e não-teste; endereço e contato `publica`; só colunas
públicas (sem CNPJ, status, visibilidade, notas, proveniência). O RLS continua valendo, sem mudança, para todo
acesso às **tabelas** (painel, dono, moderação, worker). `mc_app` recebe `SELECT` nas views; escrita é impossível.

## Consequências

- Busca e perfil usam o índice de trigramas e o índice de navegação; ~17 ms por busca em vez de ~1 s.
- A regra "o que é público" passa a existir em **dois** lugares (política RLS e corpo da view). Para não divergir,
  `packages/db/test/public-views.test.ts` compara, para cada par view × tabela, as linhas que o visitante vê por
  um e pelo outro, prova que o resultado **não depende de quem pergunta** (anônimo, consumidor, dono, moderador,
  admin) e que nenhuma view expõe colunas proibidas. Quem alterar a política pública deve alterar a view; o teste
  quebra se esquecer.
- Toda nova consulta pública deve ler as views e nunca as tabelas; a API não tem outro caminho de leitura anônima.

## Alternativas

- *Otimizar as políticas* (`(SELECT mc.current_user_id()) IS NOT NULL AND ...` para cachear como InitPlan): reduz o
  custo do `mc.can()`, mas **não** libera o índice de trigramas (o operador continua não sendo *leakproof*).
  Mantém-se como melhoria para as telas autenticadas.
- *Marcar funções como `LEAKPROOF`*: exige superusuário e quebra a garantia que o RLS dá; descartada.
- *Cache/materialização*: complexidade e risco de servir dado despublicado (a despublicação precisa valer em segundos).
