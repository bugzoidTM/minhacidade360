-- 0012 — Superfície PÚBLICA de leitura (F1-02/03/04): views que expõem só o que é público POR CONSTRUÇÃO.
--
-- Por quê: a leitura anônima passando pelas políticas de linha (RLS) ficou ~50× mais lenta no PostgreSQL
-- real. Cada empresa é testada contra TODAS as políticas (inclusive a leitura privada, que chama
-- `mc.can()` por linha), e os operadores de similaridade do pg_trgm não são "leakproof", então o
-- planejador não pode usar o índice de trigramas antes das políticas. Medido: ~1 s por busca com 3 mil
-- perfis; a mesma consulta sem RLS leva ~17 ms.
--
-- Como: as views pertencem ao dono do esquema (mc_migrator), que não está sujeito ao RLS (a tabela tem
-- RLS habilitado, não "forçado"), e carregam no próprio corpo a regra de visibilidade pública:
--   empresa `publicado` de cidade `publica` e não-teste; endereço/contato `publica`; só as colunas públicas.
-- O RLS CONTINUA valendo nas tabelas para tudo o mais (painel, dono, moderação, worker). Os testes
-- (public-views.test.ts) provam que a view devolve exatamente o que a política pública devolveria.
-- Colunas privadas (cnpj, notas, proveniência) NÃO existem nas views.

CREATE VIEW mc.v_public_cities WITH (security_invoker = false) AS
SELECT c.id, c.slug, c.name, c.uf, c.boundary
  FROM mc.cities c
 WHERE c.status = 'publica' AND NOT c.is_test;

CREATE VIEW mc.v_public_businesses WITH (security_invoker = false) AS
SELECT b.id, b.city_id, b.slug, b.name, b.name_fold, b.description, b.claim_status, b.source,
       b.source_updated_at, b.updated_at, b.published_at
  FROM mc.businesses b
  JOIN mc.cities c ON c.id = b.city_id AND c.status = 'publica' AND NOT c.is_test
 WHERE b.status = 'publicado';

CREATE VIEW mc.v_public_locations WITH (security_invoker = false) AS
SELECT l.business_id, l.city_id, l.street, l.number, l.complement, l.neighborhood, l.neighborhood_fold,
       l.postal_code, l.geog, l.precision
  FROM mc.business_locations l
  JOIN mc.businesses b ON b.id = l.business_id AND b.status = 'publicado'
  JOIN mc.cities c ON c.id = b.city_id AND c.status = 'publica' AND NOT c.is_test
 WHERE l.visibility = 'publica';

CREATE VIEW mc.v_public_contacts WITH (security_invoker = false) AS
SELECT k.business_id, k.city_id, k.channel, k.value
  FROM mc.business_contacts k
  JOIN mc.businesses b ON b.id = k.business_id AND b.status = 'publicado'
  JOIN mc.cities c ON c.id = b.city_id AND c.status = 'publica' AND NOT c.is_test
 WHERE k.visibility = 'publica';

CREATE VIEW mc.v_public_hours WITH (security_invoker = false) AS
SELECT h.business_id, h.city_id, h.weekday, h.opens, h.closes
  FROM mc.business_hours h
  JOIN mc.businesses b ON b.id = h.business_id AND b.status = 'publicado'
  JOIN mc.cities c ON c.id = b.city_id AND c.status = 'publica' AND NOT c.is_test;

CREATE VIEW mc.v_public_business_categories WITH (security_invoker = false) AS
SELECT bc.business_id, bc.city_id, bc.category_id, bc.is_primary
  FROM mc.business_categories bc
  JOIN mc.businesses b ON b.id = bc.business_id AND b.status = 'publicado'
  JOIN mc.cities c ON c.id = b.city_id AND c.status = 'publica' AND NOT c.is_test;

REVOKE ALL ON mc.v_public_cities, mc.v_public_businesses, mc.v_public_locations, mc.v_public_contacts,
  mc.v_public_hours, mc.v_public_business_categories FROM PUBLIC;
GRANT SELECT ON mc.v_public_cities, mc.v_public_businesses, mc.v_public_locations, mc.v_public_contacts,
  mc.v_public_hours, mc.v_public_business_categories TO mc_app;
