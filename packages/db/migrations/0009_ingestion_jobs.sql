-- 0009 — Jobs de importação e quarentena persistida (F1-01).
-- O job é identificado pelo hash determinístico do pipeline (mesma entrada + mesma config = mesmo id):
-- reexecutar o mesmo job substitui a quarentena dele e não duplica nada.
-- A quarentena guarda só o que o pipeline já considera seguro (CNPJ de PJ, nome de exibição, motivos);
-- nunca o conteúdo bruto da linha de origem.

CREATE TABLE mc.ingestion_jobs (
  id           text PRIMARY KEY CHECK (id ~ '^[0-9a-f]{16,64}$'),
  city_id      uuid NOT NULL REFERENCES mc.cities (id) ON DELETE RESTRICT,
  source       text NOT NULL CHECK (source IN ('receita_federal', 'openstreetmap', 'sintetico')),
  version      text NOT NULL CHECK (length(btrim(version)) > 0),
  status       text NOT NULL DEFAULT 'em_andamento' CHECK (status IN ('em_andamento', 'concluido', 'falhou')),
  counters     jsonb NOT NULL DEFAULT '{}'::jsonb,
  report       jsonb,
  started_at   timestamptz NOT NULL DEFAULT now(),
  finished_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ingestion_jobs_city_idx ON mc.ingestion_jobs (city_id, started_at DESC);

CREATE TABLE mc.ingestion_quarantine (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id         text NOT NULL REFERENCES mc.ingestion_jobs (id) ON DELETE CASCADE,
  city_id        uuid NOT NULL REFERENCES mc.cities (id) ON DELETE RESTRICT,
  stage          text NOT NULL CHECK (stage IN ('estabelecimentos', 'empresas', 'simples', 'montagem')),
  reason         text NOT NULL,
  cnpj           text CHECK (cnpj ~ '^[0-9A-Z]{14}$'),
  display_name   text,
  category_slug  text,
  flags          text[] NOT NULL DEFAULT '{}',
  reasons        text[] NOT NULL DEFAULT '{}',
  where_ref      text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX ingestion_quarantine_job_idx ON mc.ingestion_quarantine (job_id);
CREATE INDEX ingestion_quarantine_cnpj_idx ON mc.ingestion_quarantine (city_id, cnpj) WHERE cnpj IS NOT NULL;

ALTER TABLE mc.ingestion_jobs       ENABLE ROW LEVEL SECURITY;
ALTER TABLE mc.ingestion_quarantine ENABLE ROW LEVEL SECURITY;

-- O worker grava; a moderação da cidade lê. Visitante e dono de empresa não enxergam nada daqui.
CREATE POLICY ingestion_jobs_worker_all ON mc.ingestion_jobs FOR ALL TO mc_worker
  USING (true) WITH CHECK (true);
CREATE POLICY ingestion_jobs_staff_read ON mc.ingestion_jobs FOR SELECT TO mc_app
  USING (mc.can('business.moderate', city_id));
CREATE POLICY ingestion_quarantine_worker_all ON mc.ingestion_quarantine FOR ALL TO mc_worker
  USING (true) WITH CHECK (true);
CREATE POLICY ingestion_quarantine_staff_read ON mc.ingestion_quarantine FOR SELECT TO mc_app
  USING (mc.can('business.moderate', city_id));

GRANT SELECT, INSERT, UPDATE ON mc.ingestion_jobs TO mc_worker;
GRANT SELECT, INSERT, DELETE ON mc.ingestion_quarantine TO mc_worker;
GRANT SELECT ON mc.ingestion_jobs, mc.ingestion_quarantine TO mc_app;
