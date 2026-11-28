# ADR 0008 — Multicidade desde o dia zero

**Estado:** Aceita (28/11/2026) · aprovada pelo dono com a Fase 0 · **Requisitos:** F0-02, F5, F6, PRD §1 ("um único produto, configuração por município")

## Decisão

1. **`city_id` em toda tabela de negócio**, com FK composta `(entidade_id, city_id)` nos filhos: o banco
   impede um registro de "mudar de cidade" e as políticas RLS filtram por `city_id` sem junções.
2. **Cidade = configuração**, não código: `cities` (código IBGE, UF, slug, fuso, limite oficial em
   `geometry(MultiPolygon, 4326)`, status, `config jsonb`). Ativar uma cidade é inserir/atualizar a linha e
   o seed — sem alterar código (gate F6). `config` é validado por `CityConfig` (`packages/contracts`).
3. **Código do município na Receita ≠ IBGE:** o campo `cities.config.rfb_municipality_code` guarda o código
   **lido da tabela oficial na 1ª carga** (hoje `null`). O ETL recebe o código por parâmetro explícito
   (`--municipio`) e **nunca o deriva do IBGE**; na F5 a ativação por cidade passará a lê-lo desse campo.
4. **Rotas** `/{uf}/{slug}/…`; `UNIQUE (uf, slug)` e `UNIQUE (city_id, slug)` por empresa.
5. **Status da cidade:** `preparacao → publica → suspensa → arquivada`; Teixeira de Freitas nasce em
   **`preparacao`** e só vira `publica` por decisão do dono (gate F1).
6. **Cidade fictícia de teste** (`9999996`, "Cidade Teste", status `teste`): prefixo de IBGE `99` (não existe
   UF 99), constraint `is_test ⇔ status='teste' ⇔ prefixo 99`, **nunca pública**, recusada em produção.
   Prova o isolamento entre cidades em todos os testes (moderador de uma não enxerga a outra).
7. **Escopo de papel:** `moderador`/`operador_regional` por cidade; `operador_regional` **nunca** global;
   vínculo global só para a equipe NUTEF. Operadores White Label (F6) herdam este modelo.

## Consequências

Consultas regionais são triviais; custo é a disciplina de colocar `city_id` em tudo (teste de RLS acusa
tabela esquecida). Fuso por cidade (`America/Bahia` para o piloto; PRD) vai em `cities.timezone` e a
exibição de horários usa o fuso da cidade, nunca o do servidor.
