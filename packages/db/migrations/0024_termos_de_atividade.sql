-- 0024 — Termos de atividade na busca (missão de lançamento, Etapa 2; ADR 0017).
--
-- Medição das 50 consultas de consumidor (01/12/2026): quem procura "dentista", "eletricista" ou "loja de roupas" casa
-- com a CATEGORIA inteira (nota igual para todos, desempate pelo nome) e recebe clínicas, lojas e serviços quaisquer
-- antes do que procurou. `activity_terms` guarda as palavras com que se procura a atividade declarada no CNAE
-- (ex.: 8630504 → "dentista odontologia consultório odontológico"); a busca dá a elas peso acima da categoria.
--
-- É ÍNDICE DE BUSCA derivado do CNAE público: não aparece ao visitante (a view expõe só a forma dobrada para casar a
-- busca), não muda nome, categoria, endereço nem status. Quem grava é o worker (`etl enriquecer --gravar`), e o RLS só
-- o deixa tocar candidato fora do ar; a moderação continua dona do cadastro.

ALTER TABLE mc.businesses
  ADD COLUMN activity_terms text CHECK (length(activity_terms) BETWEEN 1 AND 300);
ALTER TABLE mc.businesses
  ADD COLUMN activity_terms_fold text GENERATED ALWAYS AS (mc.fold(activity_terms)) STORED;
CREATE INDEX businesses_activity_terms_trgm_idx ON mc.businesses
  USING gin (activity_terms_fold gin_trgm_ops) WHERE status = 'publicado' AND activity_terms IS NOT NULL;

-- A view pública ganha a coluna no FIM (CREATE OR REPLACE VIEW só acrescenta colunas no fim).
CREATE OR REPLACE VIEW mc.v_public_businesses WITH (security_invoker = false) AS
SELECT b.id, b.city_id, b.slug, b.name, b.name_fold, b.description, b.claim_status, b.source,
       b.source_updated_at, b.updated_at, b.published_at, b.activity_terms_fold
  FROM mc.businesses b
  JOIN mc.cities c ON c.id = b.city_id AND c.status = 'publica' AND NOT c.is_test
 WHERE b.status = 'publicado';
