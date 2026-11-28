-- 0006 — Ingestão: registros de origem, proveniência por campo e supressões (direito de remoção).
-- Também a guarda de publicação: o banco recusa publicar o que a política não permite.

CREATE TABLE mc.source_records (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  source           text NOT NULL,
  external_id      text NOT NULL,
  version          text NOT NULL,
  city_id          uuid REFERENCES mc.cities (id) ON DELETE RESTRICT,
  content_hash     text NOT NULL CHECK (content_hash ~ '^[0-9a-f]{64}$'),
  -- Pode conter dado pessoal bruto da fonte: acesso só do worker; apagar em retention_until.
  payload          jsonb,
  license          text NOT NULL,
  collected_at     timestamptz NOT NULL,
  retention_until  timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (source, external_id, version)
);

CREATE TABLE mc.field_provenance (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id        uuid NOT NULL,
  city_id            uuid NOT NULL,
  field              text NOT NULL CHECK (field IN (
    'name', 'slug', 'cnpj', 'description', 'address', 'location', 'phone', 'email',
    'hours', 'categories', 'site', 'social'
  )),
  source_record_id   uuid REFERENCES mc.source_records (id) ON DELETE SET NULL,
  license            text NOT NULL,
  collected_at       timestamptz NOT NULL,
  confidence         numeric(3, 2) NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  merchant_verified  boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (business_id, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX field_provenance_unique ON mc.field_provenance (business_id, field, source_record_id)
  NULLS NOT DISTINCT;

-- Registro de supressão: impede que a próxima importação republique o que foi removido/recusado.
CREATE TABLE mc.suppressions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cnpj         text CHECK (cnpj ~ '^[0-9A-Z]{14}$'),
  -- Sem FK de propósito: a supressão sobrevive a qualquer reorganização da empresa.
  business_id  uuid,
  reason_code  text NOT NULL CHECK (reason_code IN (
    'solicitacao_titular', 'duplicidade', 'ordem_judicial', 'residencial', 'fora_de_escopo', 'outro'
  )),
  decided_by   uuid,
  decided_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (cnpj IS NOT NULL OR business_id IS NOT NULL)
);
CREATE UNIQUE INDEX suppressions_cnpj_key ON mc.suppressions (cnpj) WHERE cnpj IS NOT NULL;
CREATE UNIQUE INDEX suppressions_business_key ON mc.suppressions (business_id) WHERE business_id IS NOT NULL;

CREATE FUNCTION mc.businesses_publish_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_city mc.cities%ROWTYPE;
BEGIN
  IF NEW.status <> 'publicado' THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND OLD.status = 'publicado' THEN RETURN NEW; END IF; -- só ao ENTRAR em publicado

  SELECT * INTO v_city FROM mc.cities WHERE id = NEW.city_id;
  IF v_city.is_test OR v_city.status <> 'publica' THEN
    RAISE EXCEPTION 'cidade % não é pública: perfil não pode ser publicado', v_city.slug
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM mc.business_categories bc WHERE bc.business_id = NEW.id) THEN
    RAISE EXCEPTION 'perfil sem categoria não pode ser publicado' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM mc.suppressions s
    WHERE s.business_id = NEW.id OR (NEW.cnpj IS NOT NULL AND s.cnpj = NEW.cnpj)
  ) THEN
    RAISE EXCEPTION 'registro suprimido não pode ser publicado' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.published_at IS NULL THEN NEW.published_at := now(); END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER businesses_publish BEFORE INSERT OR UPDATE ON mc.businesses
  FOR EACH ROW EXECUTE FUNCTION mc.businesses_publish_guard();

CREATE TRIGGER suppressions_audit AFTER INSERT OR UPDATE OR DELETE ON mc.suppressions
  FOR EACH ROW EXECUTE FUNCTION mc.audit_row('reason_code');

GRANT SELECT, INSERT, UPDATE ON mc.source_records, mc.field_provenance TO mc_worker;
GRANT SELECT ON mc.suppressions TO mc_worker;
GRANT SELECT ON mc.field_provenance TO mc_app;
GRANT SELECT, INSERT ON mc.suppressions TO mc_app;
