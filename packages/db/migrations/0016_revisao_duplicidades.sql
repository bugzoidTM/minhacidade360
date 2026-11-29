-- 0016 — Revisão de candidatos, duplicidades e dados cadastrais pela moderação (F1-06c).
-- PRD: "gerar registro candidato, não página pública automática"; "fila de revisão, duplicidades"; "deduplicar pelo CNPJ
-- completo e cruzar nome/endereço/telefone com pontuação; nunca mesclar automaticamente correspondência ambígua ou
-- filiais"; "slugs estáveis e redirecionamento 301 em mudanças autorizadas"; "registrar supressão para impedir
-- republicação automática indevida".
--
-- Mesmo desenho da 0014/0015: tabelas novas só com política de LEITURA; toda escrita por função SECURITY DEFINER que
-- confere quem pergunta e grava o fato e o rastro (business_history + audit_logs) na MESMA transação. Erros de negócio
-- saem como `<área>:<motivo>`.
--
-- Decisões:
--  * Candidato importado só vai ao ar por decisão de PESSOA (aprovar/arquivar/suprimir). Aprovar numa cidade que ainda
--    não abriu deixa o perfil "aprovado, aguardando a cidade" (em_revisao + approved_at); a publicação em massa na
--    abertura da cidade é decisão do dono e fica para depois.
--  * Aprovar decide também se o ENDEREÇO fica público (o importador grava tudo como privado). Perfil sem endereço
--    público nem contato público não vai ao ar (PRD: cobertura útil). Possível pessoa física exige justificativa.
--  * Duplicidade é só SUSPEITA com pontuação e motivos; "mesma empresa" é decisão de pessoa, arquiva a outra,
--    registra supressão e cria redirecionamento do endereço antigo. Nada é mesclado sozinho (contatos/horários não
--    migram: a moderação copia o que valer).
--  * Nome, endereço e categoria agora mudam pela moderação (motivo obrigatório). Pin: sem geocodificador contratado, a
--    coordenada é conferida por pessoa (ADR 0003) e validada contra o limite do município; mudar o endereço com pin
--    existente exige refazer, remover ou confirmar o pin.
--  * O dono deixa de poder renomear/mexer em endereço e categoria por escrita direta (defesa em profundidade: a API
--    nunca fez isso; agora o banco também recusa).

-- ---------------------------------------------------------------------------------------------------
-- Colunas novas em businesses
-- ---------------------------------------------------------------------------------------------------
ALTER TABLE mc.businesses
  -- Sinais do importador para a revisão (possivel_pessoa_fisica, filial, sem_cep...). Nunca públicos.
  ADD COLUMN import_flags text[] NOT NULL DEFAULT '{}',
  -- Aprovação da moderação (quem e quando). Em cidade aberta, aprovar = publicar.
  ADD COLUMN approved_at  timestamptz,
  ADD COLUMN approved_by  uuid REFERENCES mc.users (id) ON DELETE SET NULL;

CREATE INDEX businesses_review_queue_idx ON mc.businesses (city_id, created_at, id)
  WHERE status IN ('importado', 'em_revisao');

-- Quem não é moderação também não renomeia nem mexe nos campos da revisão (antes `name` era livre para o dono).
CREATE OR REPLACE FUNCTION mc.businesses_restricted_columns_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NOT (SELECT r.rolsuper FROM pg_roles r WHERE r.rolname = current_user)
     AND pg_has_role(current_user, 'mc_app', 'USAGE')
     AND NOT mc.can('business.moderate', OLD.city_id, OLD.id) THEN
    IF NEW.status IS DISTINCT FROM OLD.status
       OR NEW.claim_status IS DISTINCT FROM OLD.claim_status
       OR NEW.cnpj IS DISTINCT FROM OLD.cnpj
       OR NEW.city_id IS DISTINCT FROM OLD.city_id
       OR NEW.source IS DISTINCT FROM OLD.source
       OR NEW.slug IS DISTINCT FROM OLD.slug
       OR NEW.published_at IS DISTINCT FROM OLD.published_at
       OR NEW.name IS DISTINCT FROM OLD.name
       OR NEW.import_flags IS DISTINCT FROM OLD.import_flags
       OR NEW.approved_at IS DISTINCT FROM OLD.approved_at
       OR NEW.approved_by IS DISTINCT FROM OLD.approved_by THEN
      RAISE EXCEPTION 'campo restrito à moderação' USING ERRCODE = 'insufficient_privilege';
    END IF;
  END IF;
  RETURN NEW;
END
$$;

-- Endereço/pin e categoria: só a moderação escreve (o dono continua LENDO pela política privada).
DROP POLICY business_locations_write ON mc.business_locations;
CREATE POLICY business_locations_write ON mc.business_locations FOR ALL TO mc_app
  USING (mc.can('business.moderate', city_id, business_id))
  WITH CHECK (mc.can('business.moderate', city_id, business_id));
DROP POLICY business_categories_write ON mc.business_categories;
CREATE POLICY business_categories_write ON mc.business_categories FOR ALL TO mc_app
  USING (mc.can('business.moderate', city_id, business_id))
  WITH CHECK (mc.can('business.moderate', city_id, business_id));

-- ---------------------------------------------------------------------------------------------------
-- Histórico: novos tipos de fato e de campo
-- ---------------------------------------------------------------------------------------------------
ALTER TABLE mc.business_history
  DROP CONSTRAINT business_history_kind_check,
  ADD CONSTRAINT business_history_kind_check CHECK (kind IN (
    'edicao', 'suspensao', 'reabertura', 'aprovacao', 'publicacao', 'arquivamento', 'duplicidade'
  )),
  DROP CONSTRAINT business_history_field_check,
  ADD CONSTRAINT business_history_field_check CHECK (field IS NULL OR field IN (
    'descricao', 'contatos', 'horarios', 'nome', 'categoria', 'endereco', 'localizacao'
  ));

-- ---------------------------------------------------------------------------------------------------
-- Redirecionamento de endereço antigo (perfil arquivado como duplicata → perfil mantido)
-- ---------------------------------------------------------------------------------------------------
CREATE TABLE mc.business_redirects (
  city_id      uuid NOT NULL REFERENCES mc.cities (id) ON DELETE RESTRICT,
  slug         text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  business_id  uuid NOT NULL,
  created_by   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (city_id, slug),
  FOREIGN KEY (business_id, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE
);
CREATE INDEX business_redirects_target_idx ON mc.business_redirects (business_id);
ALTER TABLE mc.business_redirects ENABLE ROW LEVEL SECURITY;
CREATE POLICY business_redirects_staff_read ON mc.business_redirects FOR SELECT TO mc_app
  USING (mc.can('business.moderate', city_id));
GRANT SELECT ON mc.business_redirects TO mc_app;

-- Superfície pública (ADR 0009): só redireciona para perfil PÚBLICO, e nunca por cima de um perfil público com o
-- mesmo endereço.
CREATE VIEW mc.v_public_redirects WITH (security_invoker = false) AS
SELECT r.city_id, r.slug AS old_slug, b.slug AS new_slug
  FROM mc.business_redirects r
  JOIN mc.businesses b ON b.id = r.business_id AND b.status = 'publicado'
  JOIN mc.cities c ON c.id = b.city_id AND c.status = 'publica' AND NOT c.is_test
 WHERE NOT EXISTS (
   SELECT 1 FROM mc.businesses o WHERE o.city_id = r.city_id AND o.slug = r.slug AND o.status = 'publicado'
 );
REVOKE ALL ON mc.v_public_redirects FROM PUBLIC;
GRANT SELECT ON mc.v_public_redirects TO mc_app;

-- ---------------------------------------------------------------------------------------------------
-- Suspeitas de duplicidade (par ordenado a < b; decidido uma vez, não reabre sozinho)
-- ---------------------------------------------------------------------------------------------------
CREATE TABLE mc.duplicate_suspects (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  city_id          uuid NOT NULL REFERENCES mc.cities (id) ON DELETE RESTRICT,
  business_a       uuid NOT NULL,
  business_b       uuid NOT NULL,
  score            numeric(4, 3) NOT NULL CHECK (score BETWEEN 0 AND 1),
  reasons          text[] NOT NULL DEFAULT '{}',
  status           text NOT NULL DEFAULT 'aberta' CHECK (status IN ('aberta', 'mesma_empresa', 'distintas')),
  kept_id          uuid,
  decided_by       uuid REFERENCES mc.users (id) ON DELETE SET NULL,
  decided_at       timestamptz,
  decision_reason  text CHECK (decision_reason IS NULL OR length(decision_reason) <= 500),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (business_a < business_b),
  UNIQUE (business_a, business_b),
  FOREIGN KEY (business_a, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE,
  FOREIGN KEY (business_b, city_id) REFERENCES mc.businesses (id, city_id) ON DELETE CASCADE,
  CONSTRAINT duplicate_same_has_kept CHECK (status <> 'mesma_empresa' OR kept_id IN (business_a, business_b)),
  CONSTRAINT duplicate_same_has_reason CHECK (status <> 'mesma_empresa' OR decision_reason IS NOT NULL)
);
CREATE INDEX duplicate_suspects_queue_idx ON mc.duplicate_suspects (city_id, status, score DESC, id);
CREATE INDEX duplicate_suspects_a_open_idx ON mc.duplicate_suspects (business_a) WHERE status = 'aberta';
CREATE INDEX duplicate_suspects_b_open_idx ON mc.duplicate_suspects (business_b) WHERE status = 'aberta';
CREATE TRIGGER duplicate_suspects_updated_at BEFORE UPDATE ON mc.duplicate_suspects
  FOR EACH ROW EXECUTE FUNCTION mc.set_updated_at();
CREATE TRIGGER duplicate_suspects_audit AFTER INSERT OR UPDATE OR DELETE ON mc.duplicate_suspects
  FOR EACH ROW EXECUTE FUNCTION mc.audit_row('status', 'business_a', 'business_b', 'kept_id', 'decided_by');
ALTER TABLE mc.duplicate_suspects ENABLE ROW LEVEL SECURITY;
CREATE POLICY duplicate_suspects_staff_read ON mc.duplicate_suspects FOR SELECT TO mc_app
  USING (mc.can('business.moderate', city_id));
CREATE POLICY duplicate_suspects_worker_read ON mc.duplicate_suspects FOR SELECT TO mc_worker USING (true);
GRANT SELECT ON mc.duplicate_suspects TO mc_app, mc_worker;

-- ---------------------------------------------------------------------------------------------------
-- Fila de revisão de candidatos
-- ---------------------------------------------------------------------------------------------------
-- p_filter: 'revisar' (importado, ou em revisão ainda sem aprovação) | 'aprovados' (aprovados, aguardando a cidade).
CREATE FUNCTION mc.candidate_list(
  p_city uuid, p_filter text, p_category text, p_q text, p_limit integer, p_after_at timestamptz, p_after_id uuid
)
RETURNS TABLE (
  id uuid, slug text, name text, status text, cnpj text, source text, import_flags text[], approved_at timestamptz,
  category_slug text, category_name text,
  street text, number text, complement text, neighborhood text, postal_code text, address_visibility text,
  has_pin boolean, public_contacts integer, private_contacts integer, open_duplicates integer, suppressed boolean,
  created_at timestamptz, cursor_at text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_q text := NULLIF(btrim(p_q), '');
BEGIN
  IF mc.current_user_id() IS NULL THEN RAISE EXCEPTION 'revisao:nao_autenticado'; END IF;
  IF NOT mc.can('business.moderate', p_city) THEN RAISE EXCEPTION 'revisao:sem_permissao'; END IF;
  IF p_filter NOT IN ('revisar', 'aprovados') OR length(coalesce(v_q, '')) > 80 THEN
    RAISE EXCEPTION 'revisao:consulta_invalida';
  END IF;
  RETURN QUERY
  SELECT b.id, b.slug, b.name, b.status::text, b.cnpj, b.source, b.import_flags, b.approved_at,
         cat.slug, cat.name,
         l.street, l.number, l.complement, l.neighborhood, l.postal_code, l.visibility::text,
         coalesce(l.geog IS NOT NULL, false),
         (SELECT count(*)::integer FROM mc.business_contacts k WHERE k.business_id = b.id AND k.visibility = 'publica'),
         (SELECT count(*)::integer FROM mc.business_contacts k WHERE k.business_id = b.id AND k.visibility = 'privada'),
         (SELECT count(*)::integer FROM mc.duplicate_suspects d
           WHERE d.status = 'aberta' AND (d.business_a = b.id OR d.business_b = b.id)),
         EXISTS (SELECT 1 FROM mc.suppressions s WHERE s.business_id = b.id OR (b.cnpj IS NOT NULL AND s.cnpj = b.cnpj)),
         b.created_at,
         to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
    FROM mc.businesses b
    LEFT JOIN mc.business_categories bc ON bc.business_id = b.id AND bc.is_primary
    LEFT JOIN mc.categories cat ON cat.id = bc.category_id
    LEFT JOIN mc.business_locations l ON l.business_id = b.id
   WHERE b.city_id = p_city
     AND b.status IN ('importado', 'em_revisao')
     AND CASE WHEN p_filter = 'revisar'
              THEN b.status = 'importado' OR b.approved_at IS NULL
              ELSE b.status = 'em_revisao' AND b.approved_at IS NOT NULL END
     AND (p_category IS NULL OR cat.slug = p_category)
     AND (v_q IS NULL OR b.name_fold LIKE '%' || replace(replace(replace(mc.fold(v_q), '\', '\\'), '%', '\%'), '_', '\_') || '%')
     AND (p_after_at IS NULL OR (b.created_at, b.id) > (p_after_at, p_after_id))
   ORDER BY b.created_at, b.id
   LIMIT LEAST(GREATEST(p_limit, 1), 100);
END
$$;

-- Contadores do painel (cada um é uma contagem simples por índice).
CREATE FUNCTION mc.candidate_counts(p_city uuid)
RETURNS TABLE (revisar integer, aprovados integer, publicados integer, duplicidades integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  IF mc.current_user_id() IS NULL THEN RAISE EXCEPTION 'revisao:nao_autenticado'; END IF;
  IF NOT mc.can('business.moderate', p_city) THEN RAISE EXCEPTION 'revisao:sem_permissao'; END IF;
  RETURN QUERY SELECT
    (SELECT count(*)::integer FROM mc.businesses b WHERE b.city_id = p_city
        AND (b.status = 'importado' OR (b.status = 'em_revisao' AND b.approved_at IS NULL))),
    (SELECT count(*)::integer FROM mc.businesses b WHERE b.city_id = p_city
        AND b.status = 'em_revisao' AND b.approved_at IS NOT NULL),
    (SELECT count(*)::integer FROM mc.businesses b WHERE b.city_id = p_city AND b.status = 'publicado'),
    (SELECT count(*)::integer FROM mc.duplicate_suspects d WHERE d.city_id = p_city AND d.status = 'aberta'
        AND NOT EXISTS (SELECT 1 FROM mc.businesses x
                         WHERE x.id IN (d.business_a, d.business_b) AND x.status = 'arquivado'));
END
$$;

-- p_decision: 'aprovar' | 'arquivar' | 'suprimir'. p_publish_address decide a visibilidade do endereço ao aprovar.
-- Devolve o status final ('publicado', 'em_revisao' = aprovado aguardando a cidade, ou 'arquivado').
CREATE FUNCTION mc.candidate_decide(
  p_business uuid, p_decision text, p_publish_address boolean, p_reason text, p_suppression text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor     uuid := mc.current_user_id();
  b           mc.businesses%ROWTYPE;
  v_reason    text := NULLIF(btrim(p_reason), '');
  v_has_addr  boolean := false;
  v_was_pub   boolean := false;
  v_addr_pub  boolean;
  v_contacts  integer;
  v_public    boolean;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'revisao:nao_autenticado'; END IF;
  SELECT * INTO b FROM mc.businesses WHERE id = p_business FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'revisao:nao_encontrado'; END IF;
  IF NOT mc.can('business.moderate', b.city_id, b.id) THEN RAISE EXCEPTION 'revisao:sem_permissao'; END IF;
  IF b.status NOT IN ('importado', 'em_revisao') THEN RAISE EXCEPTION 'revisao:nao_candidato'; END IF;
  IF length(coalesce(v_reason, '')) > 500 THEN RAISE EXCEPTION 'revisao:motivo_obrigatorio'; END IF;

  IF p_decision = 'aprovar' THEN
    v_public := mc.city_is_public(b.city_id);
    IF b.approved_at IS NOT NULL AND NOT v_public THEN RAISE EXCEPTION 'revisao:ja_aprovado'; END IF;
    IF EXISTS (SELECT 1 FROM mc.suppressions s
                WHERE s.business_id = b.id OR (b.cnpj IS NOT NULL AND s.cnpj = b.cnpj)) THEN
      RAISE EXCEPTION 'revisao:suprimida';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM mc.business_categories bc WHERE bc.business_id = b.id AND bc.is_primary) THEN
      RAISE EXCEPTION 'revisao:sem_categoria';
    END IF;
    SELECT (l.street IS NOT NULL OR l.neighborhood IS NOT NULL OR l.postal_code IS NOT NULL), l.visibility = 'publica'
      INTO v_has_addr, v_was_pub
      FROM mc.business_locations l WHERE l.business_id = b.id;
    v_has_addr := coalesce(v_has_addr, false);
    v_was_pub := coalesce(v_was_pub, false);
    IF p_publish_address IS NULL THEN RAISE EXCEPTION 'revisao:endereco_indefinido'; END IF;
    IF p_publish_address AND NOT v_has_addr THEN RAISE EXCEPTION 'revisao:sem_endereco'; END IF;
    v_addr_pub := p_publish_address AND v_has_addr;
    -- Possível pessoa física: endereço pode ser residência. Tornar público exige explicar o que foi conferido.
    IF v_addr_pub AND NOT v_was_pub AND 'possivel_pessoa_fisica' = ANY (b.import_flags)
       AND length(coalesce(v_reason, '')) < 10 THEN
      RAISE EXCEPTION 'revisao:justificar_endereco';
    END IF;
    SELECT count(*) INTO v_contacts FROM mc.business_contacts k WHERE k.business_id = b.id AND k.visibility = 'publica';
    IF NOT v_addr_pub AND v_contacts = 0 THEN RAISE EXCEPTION 'revisao:sem_conteudo'; END IF;

    UPDATE mc.business_locations
       SET visibility = CASE WHEN v_addr_pub THEN 'publica' ELSE 'privada' END::mc.visibility
     WHERE business_id = b.id
       AND visibility IS DISTINCT FROM (CASE WHEN v_addr_pub THEN 'publica' ELSE 'privada' END)::mc.visibility;
    IF b.status = 'importado' THEN UPDATE mc.businesses SET status = 'em_revisao' WHERE id = b.id; END IF;
    UPDATE mc.businesses SET approved_at = now(), approved_by = v_actor WHERE id = b.id;
    -- Em cidade aberta, aprovar = publicar (a guarda de publicação confere tudo de novo).
    IF v_public THEN UPDATE mc.businesses SET status = 'publicado' WHERE id = b.id; END IF;

    INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, reason, new_value)
    VALUES (b.id, b.city_id, v_actor, 'moderacao', CASE WHEN v_public THEN 'publicacao' ELSE 'aprovacao' END,
            v_reason, jsonb_build_object('endereco_publico', v_addr_pub));
    INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
    VALUES (v_actor, 'usuario', b.city_id, 'candidato_aprovado', 'businesses', b.id::text,
            jsonb_build_object('publicado', v_public, 'endereco_publico', v_addr_pub));
    RETURN CASE WHEN v_public THEN 'publicado' ELSE 'em_revisao' END;

  ELSIF p_decision IN ('arquivar', 'suprimir') THEN
    IF v_reason IS NULL OR length(v_reason) < 10 THEN RAISE EXCEPTION 'revisao:motivo_obrigatorio'; END IF;
    IF p_decision = 'suprimir'
       AND (p_suppression IS NULL OR p_suppression NOT IN ('residencial', 'fora_de_escopo', 'solicitacao_titular', 'outro')) THEN
      RAISE EXCEPTION 'revisao:supressao_invalida';
    END IF;
    UPDATE mc.businesses SET status = 'arquivado' WHERE id = b.id;
    IF p_decision = 'suprimir' THEN
      -- A supressão sobrevive ao perfil e impede a próxima importação de trazê-lo de volta.
      INSERT INTO mc.suppressions (cnpj, business_id, reason_code, decided_by)
      VALUES (b.cnpj, b.id, p_suppression, v_actor)
      ON CONFLICT DO NOTHING;
    END IF;
    INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, reason, new_value)
    VALUES (b.id, b.city_id, v_actor, 'moderacao', 'arquivamento', v_reason,
            CASE WHEN p_decision = 'suprimir' THEN jsonb_build_object('supressao', p_suppression) END);
    INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
    VALUES (v_actor, 'usuario', b.city_id, 'candidato_arquivado', 'businesses', b.id::text,
            jsonb_build_object('supressao', p_suppression));
    RETURN 'arquivado';
  END IF;
  RAISE EXCEPTION 'revisao:decisao_invalida';
END
$$;

-- ---------------------------------------------------------------------------------------------------
-- Detecção de duplicidade (pontuação + motivos; NUNCA decide nada)
-- ---------------------------------------------------------------------------------------------------
-- Blocos (para não comparar tudo com tudo): mesmo telefone/WhatsApp; mesmo CEP (CEP grande: mesmo CEP + mesma rua);
-- até 150 m no mapa. Dentro do bloco, nome parecido (trigramas) ou telefone igual. Pontuação de 0 a 1:
--   telefone 0,5 · endereço (CEP + número) 0,25 · nome 0,6 × semelhança (≥ 0,5) · até 150 m 0,15 · CNPJs diferentes −0,25.
-- Grava a partir de 0,35. Par já decidido não reabre; par aberto só tem a pontuação atualizada.
CREATE FUNCTION mc.duplicates_detect(p_city uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, public, pg_temp AS $$
DECLARE
  v_new integer;
BEGIN
  WITH live AS MATERIALIZED (
    SELECT b.id, b.name_fold, b.cnpj, l.postal_code,
           NULLIF(regexp_replace(lower(coalesce(l.number, '')), '[^0-9a-z]', '', 'g'), '') AS num,
           mc.fold(l.street) AS street_fold, l.geog
      FROM mc.businesses b
      LEFT JOIN mc.business_locations l ON l.business_id = b.id
     WHERE b.city_id = p_city AND b.status <> 'arquivado'
  ),
  phones AS MATERIALIZED (
    SELECT DISTINCT k.business_id AS id, regexp_replace(k.value, '\D', '', 'g') AS digits
      FROM mc.business_contacts k JOIN live ON live.id = k.business_id
     WHERE k.channel IN ('telefone', 'whatsapp') AND length(regexp_replace(k.value, '\D', '', 'g')) >= 10
  ),
  cep AS MATERIALIZED (
    SELECT postal_code, count(*) AS n FROM live WHERE postal_code IS NOT NULL GROUP BY postal_code
  ),
  raw_pairs AS (
    SELECT p1.id AS a, p2.id AS b FROM phones p1 JOIN phones p2 ON p2.digits = p1.digits AND p2.id > p1.id
    UNION
    SELECT l1.id, l2.id
      FROM live l1 JOIN cep c ON c.postal_code = l1.postal_code AND c.n <= 200
      JOIN live l2 ON l2.postal_code = l1.postal_code AND l2.id > l1.id
     WHERE similarity(l1.name_fold, l2.name_fold) >= 0.5
    UNION
    SELECT l1.id, l2.id
      FROM live l1 JOIN cep c ON c.postal_code = l1.postal_code AND c.n > 200
      JOIN live l2 ON l2.postal_code = l1.postal_code AND l2.street_fold = l1.street_fold AND l2.id > l1.id
     WHERE similarity(l1.name_fold, l2.name_fold) >= 0.5
    UNION
    SELECT l1.id, x.id
      FROM live l1
      JOIN mc.business_locations l2 ON l2.city_id = p_city AND l2.business_id > l1.id
                                   AND ST_DWithin(l2.geog, l1.geog, 150)
      JOIN live x ON x.id = l2.business_id
     WHERE l1.geog IS NOT NULL AND similarity(l1.name_fold, x.name_fold) >= 0.5
  ),
  scored AS (
    SELECT r.a, r.b,
           similarity(x.name_fold, y.name_fold) AS sim,
           EXISTS (SELECT 1 FROM phones p JOIN phones q ON q.digits = p.digits WHERE p.id = r.a AND q.id = r.b) AS phone,
           (x.postal_code IS NOT NULL AND x.postal_code = y.postal_code
            AND x.num IS NOT NULL AND x.num = y.num AND x.num <> 'sn') AS addr,
           coalesce(ST_DWithin(x.geog, y.geog, 150), false) AS near,
           (x.cnpj IS NOT NULL AND y.cnpj IS NOT NULL AND x.cnpj <> y.cnpj) AS diff_cnpj,
           (x.cnpj IS NOT NULL AND y.cnpj IS NOT NULL AND x.cnpj <> y.cnpj
            AND left(x.cnpj, 8) = left(y.cnpj, 8)) AS same_root,
           x.name_fold = y.name_fold AS same_name
      FROM raw_pairs r JOIN live x ON x.id = r.a JOIN live y ON y.id = r.b
  ),
  final AS (
    SELECT s.a, s.b,
           round(LEAST(1, GREATEST(0,
               CASE WHEN s.phone THEN 0.5 ELSE 0 END
             + CASE WHEN s.addr THEN 0.25 ELSE 0 END
             + CASE WHEN s.sim >= 0.5 THEN 0.6 * s.sim ELSE 0 END
             + CASE WHEN s.near THEN 0.15 ELSE 0 END
             - CASE WHEN s.diff_cnpj THEN 0.25 ELSE 0 END))::numeric, 3) AS score,
           array_remove(ARRAY[
             CASE WHEN s.phone THEN 'mesmo_telefone' END,
             CASE WHEN s.addr THEN 'mesmo_endereco' END,
             CASE WHEN s.same_name THEN 'mesmo_nome' WHEN s.sim >= 0.5 THEN 'nome_parecido' END,
             CASE WHEN s.near THEN 'perto_no_mapa' END,
             CASE WHEN s.same_root THEN 'mesma_raiz_cnpj' WHEN s.diff_cnpj THEN 'cnpj_diferentes' END
           ], NULL) AS reasons
      FROM scored s
  ),
  ins AS (
    INSERT INTO mc.duplicate_suspects (city_id, business_a, business_b, score, reasons)
    SELECT p_city, f.a, f.b, f.score, f.reasons FROM final f WHERE f.score >= 0.35
    ON CONFLICT (business_a, business_b) DO UPDATE
       SET score = EXCLUDED.score, reasons = EXCLUDED.reasons
     WHERE mc.duplicate_suspects.status = 'aberta'
       AND (mc.duplicate_suspects.score, mc.duplicate_suspects.reasons) IS DISTINCT FROM (EXCLUDED.score, EXCLUDED.reasons)
    RETURNING (xmax = 0) AS inserted
  )
  SELECT count(*) FILTER (WHERE ins.inserted)::integer INTO v_new FROM ins;
  RETURN v_new;
END
$$;

-- Versão da moderação (o worker chama a de cima direto, ao fim da importação).
CREATE FUNCTION mc.duplicates_scan(p_city uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  IF mc.current_user_id() IS NULL THEN RAISE EXCEPTION 'duplicidade:nao_autenticado'; END IF;
  IF NOT mc.can('business.moderate', p_city) THEN RAISE EXCEPTION 'duplicidade:sem_permissao'; END IF;
  RETURN mc.duplicates_detect(p_city);
END
$$;

-- Um lado do par, como a moderação precisa ver para decidir (só para dentro das funções desta migração).
CREATE FUNCTION mc.duplicate_side(p_business uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
  SELECT jsonb_build_object(
    'id', b.id, 'slug', b.slug, 'name', b.name, 'status', b.status::text, 'claim', b.claim_status::text,
    'cnpj', b.cnpj, 'source', b.source, 'category', cat.name,
    'address', CASE WHEN l.business_id IS NULL THEN NULL ELSE jsonb_build_object(
      'street', l.street, 'number', l.number, 'complement', l.complement, 'neighborhood', l.neighborhood,
      'postal_code', l.postal_code, 'visibility', l.visibility::text) END,
    'has_pin', coalesce(l.geog IS NOT NULL, false),
    'phones', coalesce((SELECT jsonb_agg(k.value ORDER BY k.value) FROM mc.business_contacts k
                         WHERE k.business_id = b.id AND k.channel IN ('telefone', 'whatsapp')), '[]'::jsonb),
    'responsible', EXISTS (SELECT 1 FROM mc.memberships m WHERE m.business_id = b.id AND m.status = 'ativo')
                   OR b.claim_status IN ('reivindicacao_pendente', 'reivindicado', 'verificado')
                   OR EXISTS (SELECT 1 FROM mc.claims c WHERE c.business_id = b.id AND c.status = 'pendente'),
    'created_at', to_char(b.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    FROM mc.businesses b
    LEFT JOIN mc.business_categories bc ON bc.business_id = b.id AND bc.is_primary
    LEFT JOIN mc.categories cat ON cat.id = bc.category_id
    LEFT JOIN mc.business_locations l ON l.business_id = b.id
   WHERE b.id = p_business
$$;

-- Fila por pontuação (maior primeiro). Cursor = (pontuação, id).
CREATE FUNCTION mc.duplicate_list(p_city uuid, p_status text, p_limit integer, p_after_score numeric, p_after_id uuid)
RETURNS TABLE (
  id uuid, status text, score numeric, reasons text[], decision_reason text, kept_id uuid,
  created_at timestamptz, decided_at timestamptz, side_a jsonb, side_b jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = mc, pg_temp AS $$
BEGIN
  IF mc.current_user_id() IS NULL THEN RAISE EXCEPTION 'duplicidade:nao_autenticado'; END IF;
  IF NOT mc.can('business.moderate', p_city) THEN RAISE EXCEPTION 'duplicidade:sem_permissao'; END IF;
  IF p_status NOT IN ('aberta', 'mesma_empresa', 'distintas') THEN RAISE EXCEPTION 'duplicidade:consulta_invalida'; END IF;
  RETURN QUERY
  SELECT d.id, d.status, d.score, d.reasons, d.decision_reason, d.kept_id, d.created_at, d.decided_at,
         mc.duplicate_side(d.business_a), mc.duplicate_side(d.business_b)
    FROM mc.duplicate_suspects d
   WHERE d.city_id = p_city AND d.status = p_status
     -- Par com um lado já arquivado (por outra decisão) não tem mais o que decidir.
     AND (p_status <> 'aberta' OR NOT EXISTS (
           SELECT 1 FROM mc.businesses x WHERE x.id IN (d.business_a, d.business_b) AND x.status = 'arquivado'))
     AND (p_after_id IS NULL OR d.score < p_after_score OR (d.score = p_after_score AND d.id > p_after_id))
   ORDER BY d.score DESC, d.id
   LIMIT LEAST(GREATEST(p_limit, 1), 100);
END
$$;

-- "Mesma empresa": arquiva a outra, suprime (a importação não a traz de volta) e redireciona o endereço antigo.
-- "Distintas": o par não volta a aparecer. Sempre decisão de pessoa.
CREATE FUNCTION mc.duplicate_decide(p_pair uuid, p_same boolean, p_keep uuid, p_reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, pg_temp AS $$
DECLARE
  v_actor  uuid := mc.current_user_id();
  d        mc.duplicate_suspects%ROWTYPE;
  v_reason text := NULLIF(btrim(p_reason), '');
  k        mc.businesses%ROWTYPE;
  r        mc.businesses%ROWTYPE;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'duplicidade:nao_autenticado'; END IF;
  SELECT * INTO d FROM mc.duplicate_suspects WHERE id = p_pair FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'duplicidade:nao_encontrada'; END IF;
  IF NOT mc.can('business.moderate', d.city_id) THEN RAISE EXCEPTION 'duplicidade:sem_permissao'; END IF;
  IF d.status <> 'aberta' THEN RAISE EXCEPTION 'duplicidade:ja_decidida'; END IF;
  IF length(coalesce(v_reason, '')) > 500 THEN RAISE EXCEPTION 'duplicidade:motivo_obrigatorio'; END IF;
  PERFORM 1 FROM mc.businesses x WHERE x.id IN (d.business_a, d.business_b) ORDER BY x.id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM mc.businesses x WHERE x.id IN (d.business_a, d.business_b) AND x.status = 'arquivado') THEN
    RAISE EXCEPTION 'duplicidade:indisponivel';
  END IF;

  IF NOT p_same THEN
    UPDATE mc.duplicate_suspects
       SET status = 'distintas', decided_by = v_actor, decided_at = now(), decision_reason = v_reason
     WHERE id = d.id;
    RETURN;
  END IF;

  IF v_reason IS NULL OR length(v_reason) < 10 THEN RAISE EXCEPTION 'duplicidade:motivo_obrigatorio'; END IF;
  IF p_keep IS NULL OR p_keep NOT IN (d.business_a, d.business_b) THEN RAISE EXCEPTION 'duplicidade:manter_invalido'; END IF;
  SELECT * INTO k FROM mc.businesses WHERE id = p_keep;
  SELECT * INTO r FROM mc.businesses WHERE id = CASE WHEN p_keep = d.business_a THEN d.business_b ELSE d.business_a END;
  -- Perfil com responsável (ou pedido de posse) nunca é o arquivado: mantenha esse e arquive o outro.
  IF r.claim_status IN ('reivindicacao_pendente', 'reivindicado', 'verificado')
     OR EXISTS (SELECT 1 FROM mc.memberships m WHERE m.business_id = r.id AND m.status = 'ativo')
     OR EXISTS (SELECT 1 FROM mc.claims c WHERE c.business_id = r.id AND c.status = 'pendente') THEN
    RAISE EXCEPTION 'duplicidade:arquivada_tem_dono';
  END IF;
  -- Arquivar o perfil que está no ar e manter um que não está tiraria a empresa do guia (e o redirecionamento daria
  -- em "não encontrado"): mantenha o publicado e copie para ele o que o outro tiver de melhor.
  IF r.status = 'publicado' AND k.status <> 'publicado' THEN RAISE EXCEPTION 'duplicidade:manter_publicado'; END IF;

  UPDATE mc.businesses SET status = 'arquivado' WHERE id = r.id;
  INSERT INTO mc.suppressions (cnpj, business_id, reason_code, decided_by)
  VALUES (r.cnpj, r.id, 'duplicidade', v_actor)
  ON CONFLICT DO NOTHING;
  -- Quem apontava para o arquivado passa a apontar para o mantido (sem cadeia de redirecionamentos).
  UPDATE mc.business_redirects SET business_id = k.id WHERE business_id = r.id;
  INSERT INTO mc.business_redirects (city_id, slug, business_id, created_by)
  VALUES (r.city_id, r.slug, k.id, v_actor)
  ON CONFLICT (city_id, slug) DO UPDATE SET business_id = EXCLUDED.business_id;

  INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, reason, new_value) VALUES
    (r.id, r.city_id, v_actor, 'moderacao', 'arquivamento', v_reason, jsonb_build_object('duplicata_de', k.slug)),
    (k.id, k.city_id, v_actor, 'moderacao', 'duplicidade', v_reason, jsonb_build_object('arquivado', r.slug));
  UPDATE mc.duplicate_suspects
     SET status = 'mesma_empresa', kept_id = k.id, decided_by = v_actor, decided_at = now(), decision_reason = v_reason
   WHERE id = d.id;
  INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
  VALUES (v_actor, 'usuario', d.city_id, 'duplicidade_resolvida', 'duplicate_suspects', d.id::text,
          jsonb_build_object('mantido', k.id, 'arquivado', r.id));
END
$$;

-- ---------------------------------------------------------------------------------------------------
-- Dados cadastrais pela moderação: nome, categoria principal, endereço e pin. Motivo obrigatório.
-- NULL = não mexer. p_address: {street, number, complement, neighborhood, postal_code, visibility}.
-- p_location: {mode: 'manter'|'remover'|'ponto', lat, lng, precision: 'exata'|'aproximada', pin_conferido: bool}.
-- ---------------------------------------------------------------------------------------------------
CREATE FUNCTION mc.business_core_update(
  p_business uuid, p_name text, p_category text, p_address jsonb, p_location jsonb, p_reason text
) RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path = mc, public, pg_temp AS $$
DECLARE
  v_actor      uuid := mc.current_user_id();
  b            mc.businesses%ROWTYPE;
  l            mc.business_locations%ROWTYPE;
  v_has_loc    boolean;
  v_reason     text := NULLIF(btrim(p_reason), '');
  v_name       text;
  v_cat        uuid;
  v_old_cat    uuid;
  v_old_slug   text;
  v_old        jsonb;
  v_new        jsonb;
  v_changed    text[] := ARRAY[]::text[];
  v_addr_moved boolean := false;
  v_mode       text := coalesce(p_location ->> 'mode', 'manter');
  v_lat        double precision;
  v_lng        double precision;
  v_prec       text;
  v_street     text;
  v_number     text;
  v_compl      text;
  v_hood       text;
  v_cep        text;
  v_vis        text;
BEGIN
  IF v_actor IS NULL THEN RAISE EXCEPTION 'perfil:nao_autenticado'; END IF;
  SELECT * INTO b FROM mc.businesses WHERE id = p_business FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'perfil:nao_encontrado'; END IF;
  IF NOT mc.can('business.moderate', b.city_id, b.id) THEN RAISE EXCEPTION 'perfil:sem_permissao'; END IF;
  IF b.status = 'arquivado' THEN RAISE EXCEPTION 'perfil:indisponivel'; END IF;
  IF v_reason IS NULL OR length(v_reason) < 10 OR length(v_reason) > 500 THEN
    RAISE EXCEPTION 'perfil:motivo_obrigatorio';
  END IF;
  IF p_location IS NOT NULL AND (jsonb_typeof(p_location) <> 'object' OR v_mode NOT IN ('manter', 'remover', 'ponto')) THEN
    RAISE EXCEPTION 'perfil:coordenada_invalida';
  END IF;

  -- nome (o endereço da página, slug, NÃO muda: URL estável) ---------------------------------------------
  IF p_name IS NOT NULL THEN
    v_name := regexp_replace(btrim(p_name), '\s+', ' ', 'g');
    IF length(v_name) < 2 OR length(v_name) > 120 THEN RAISE EXCEPTION 'perfil:nome_invalido'; END IF;
    IF v_name IS DISTINCT FROM b.name THEN
      UPDATE mc.businesses SET name = v_name WHERE id = b.id;
      INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, field, old_value, new_value, reason)
      VALUES (b.id, b.city_id, v_actor, 'moderacao', 'edicao', 'nome', to_jsonb(b.name), to_jsonb(v_name), v_reason);
      v_changed := array_append(v_changed, 'nome');
    END IF;
  END IF;

  -- categoria principal --------------------------------------------------------------------------------------
  IF p_category IS NOT NULL THEN
    SELECT c.id INTO v_cat FROM mc.categories c WHERE c.slug = p_category AND c.status = 'ativa';
    IF v_cat IS NULL THEN RAISE EXCEPTION 'perfil:categoria_invalida'; END IF;
    SELECT bc.category_id, c.slug INTO v_old_cat, v_old_slug
      FROM mc.business_categories bc JOIN mc.categories c ON c.id = bc.category_id
     WHERE bc.business_id = b.id AND bc.is_primary;
    IF v_old_cat IS DISTINCT FROM v_cat THEN
      DELETE FROM mc.business_categories WHERE business_id = b.id AND (is_primary OR category_id = v_cat);
      INSERT INTO mc.business_categories (business_id, city_id, category_id, is_primary) VALUES (b.id, b.city_id, v_cat, true);
      INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, field, old_value, new_value, reason)
      VALUES (b.id, b.city_id, v_actor, 'moderacao', 'edicao', 'categoria', to_jsonb(v_old_slug), to_jsonb(p_category), v_reason);
      v_changed := array_append(v_changed, 'categoria');
    END IF;
  END IF;

  SELECT * INTO l FROM mc.business_locations WHERE business_id = b.id FOR UPDATE;
  v_has_loc := FOUND;

  -- endereço ----------------------------------------------------------------------------------------------------
  IF p_address IS NOT NULL THEN
    IF jsonb_typeof(p_address) <> 'object' THEN RAISE EXCEPTION 'perfil:endereco_invalido'; END IF;
    v_street := NULLIF(regexp_replace(btrim(p_address ->> 'street'), '\s+', ' ', 'g'), '');
    v_number := NULLIF(btrim(p_address ->> 'number'), '');
    v_compl  := NULLIF(regexp_replace(btrim(p_address ->> 'complement'), '\s+', ' ', 'g'), '');
    v_hood   := NULLIF(regexp_replace(btrim(p_address ->> 'neighborhood'), '\s+', ' ', 'g'), '');
    v_cep    := NULLIF(regexp_replace(coalesce(p_address ->> 'postal_code', ''), '\D', '', 'g'), '');
    v_vis    := coalesce(p_address ->> 'visibility', 'privada');
    IF coalesce(length(v_street), 0) > 120 OR coalesce(length(v_number), 0) > 20
       OR coalesce(length(v_compl), 0) > 80 OR coalesce(length(v_hood), 0) > 80
       OR (v_cep IS NOT NULL AND v_cep !~ '^[0-9]{8}$')
       OR v_vis NOT IN ('publica', 'privada')
       OR (v_vis = 'publica' AND v_street IS NULL AND v_hood IS NULL) THEN
      RAISE EXCEPTION 'perfil:endereco_invalido';
    END IF;
    v_old := CASE WHEN v_has_loc THEN jsonb_build_object(
      'street', l.street, 'number', l.number, 'complement', l.complement, 'neighborhood', l.neighborhood,
      'postal_code', l.postal_code, 'visibility', l.visibility::text) END;
    v_new := jsonb_build_object('street', v_street, 'number', v_number, 'complement', v_compl,
      'neighborhood', v_hood, 'postal_code', v_cep, 'visibility', v_vis);
    IF v_old IS DISTINCT FROM v_new
       AND (v_has_loc OR v_street IS NOT NULL OR v_number IS NOT NULL OR v_hood IS NOT NULL OR v_cep IS NOT NULL) THEN
      v_addr_moved := v_has_loc AND (l.street, l.number, l.neighborhood, l.postal_code)
                      IS DISTINCT FROM (v_street, v_number, v_hood, v_cep);
      IF v_has_loc THEN
        UPDATE mc.business_locations
           SET street = v_street, number = v_number, complement = v_compl, neighborhood = v_hood,
               postal_code = v_cep, visibility = v_vis::mc.visibility, source = 'manual', verified_at = now()
         WHERE business_id = b.id;
      ELSE
        INSERT INTO mc.business_locations
          (business_id, city_id, street, number, complement, neighborhood, postal_code, precision, source, visibility, verified_at)
        VALUES (b.id, b.city_id, v_street, v_number, v_compl, v_hood, v_cep, 'desconhecida', 'manual',
                v_vis::mc.visibility, now());
      END IF;
      INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, field, old_value, new_value, reason)
      VALUES (b.id, b.city_id, v_actor, 'moderacao', 'edicao', 'endereco', v_old, v_new, v_reason);
      v_changed := array_append(v_changed, 'endereco');
      SELECT * INTO l FROM mc.business_locations WHERE business_id = b.id;
      v_has_loc := FOUND;
    END IF;
  END IF;

  -- pin -----------------------------------------------------------------------------------------------------------
  v_old := CASE WHEN v_has_loc AND l.geog IS NOT NULL THEN jsonb_build_object(
    'lat', round(ST_Y(l.geog::geometry)::numeric, 6), 'lng', round(ST_X(l.geog::geometry)::numeric, 6),
    'precision', l.precision::text) END;
  IF v_mode = 'manter' THEN
    -- Endereço mudou e o pin ficou: alguém precisa ter conferido no mapa que o ponto continua certo.
    IF v_addr_moved AND v_old IS NOT NULL AND NOT coalesce(p_location -> 'pin_conferido' = 'true'::jsonb, false) THEN
      RAISE EXCEPTION 'perfil:pin_desatualizado';
    END IF;
  ELSIF v_mode = 'remover' THEN
    IF v_old IS NOT NULL THEN
      UPDATE mc.business_locations SET geog = NULL, precision = 'desconhecida', source = 'manual', verified_at = now()
       WHERE business_id = b.id;
      INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, field, old_value, new_value, reason)
      VALUES (b.id, b.city_id, v_actor, 'moderacao', 'edicao', 'localizacao', v_old, NULL, v_reason);
      v_changed := array_append(v_changed, 'localizacao');
    END IF;
  ELSE
    BEGIN
      v_lat := (p_location ->> 'lat')::double precision;
      v_lng := (p_location ->> 'lng')::double precision;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'perfil:coordenada_invalida';
    END;
    v_prec := coalesce(p_location ->> 'precision', 'exata');
    -- Faixa do território brasileiro (o limite exato do município é conferido pela guarda da tabela).
    IF v_lat IS NULL OR v_lng IS NULL OR v_lat NOT BETWEEN -34 AND 6 OR v_lng NOT BETWEEN -74.5 AND -28
       OR v_prec NOT IN ('exata', 'aproximada') THEN
      RAISE EXCEPTION 'perfil:coordenada_invalida';
    END IF;
    v_new := jsonb_build_object('lat', round(v_lat::numeric, 6), 'lng', round(v_lng::numeric, 6), 'precision', v_prec);
    IF v_new IS DISTINCT FROM v_old THEN
      BEGIN
        IF v_has_loc THEN
          UPDATE mc.business_locations
             SET geog = ST_SetSRID(ST_MakePoint(v_lng, v_lat), 4326)::geography,
                 precision = v_prec::mc.location_precision, source = 'manual', verified_at = now()
           WHERE business_id = b.id;
        ELSE
          INSERT INTO mc.business_locations (business_id, city_id, geog, precision, source, visibility, verified_at)
          VALUES (b.id, b.city_id, ST_SetSRID(ST_MakePoint(v_lng, v_lat), 4326)::geography,
                  v_prec::mc.location_precision, 'manual', 'privada', now());
        END IF;
      EXCEPTION WHEN check_violation THEN
        RAISE EXCEPTION 'perfil:fora_da_cidade';
      END;
      INSERT INTO mc.business_history (business_id, city_id, actor_id, actor_role, kind, field, old_value, new_value, reason)
      VALUES (b.id, b.city_id, v_actor, 'moderacao', 'edicao', 'localizacao', v_old, v_new, v_reason);
      v_changed := array_append(v_changed, 'localizacao');
    END IF;
  END IF;

  IF cardinality(v_changed) > 0 THEN
    -- Mexido por pessoa: sai do automático (a importação não sobrescreve) e segue na fila de revisão.
    IF b.status = 'importado' THEN UPDATE mc.businesses SET status = 'em_revisao' WHERE id = b.id; END IF;
    UPDATE mc.businesses SET updated_at = now() WHERE id = b.id;
    INSERT INTO mc.audit_logs (actor_id, actor_kind, city_id, action, object_type, object_id, metadata)
    VALUES (v_actor, 'usuario', b.city_id, 'cadastro_editado', 'businesses', b.id::text,
            jsonb_build_object('campos', to_jsonb(v_changed)));
  END IF;
  RETURN v_changed;
END
$$;

-- ---------------------------------------------------------------------------------------------------
-- Permissões: só o que a API chama (lista por NOME; ver armadilha da 0014). A detecção bruta é do worker.
-- ---------------------------------------------------------------------------------------------------
DO $$
DECLARE
  fn text;
BEGIN
  FOR fn IN
    SELECT p.oid::regprocedure::text FROM pg_proc p
     WHERE p.pronamespace = 'mc'::regnamespace
       AND p.proname IN ('candidate_list', 'candidate_counts', 'candidate_decide', 'duplicates_detect', 'duplicates_scan',
                         'duplicate_side', 'duplicate_list', 'duplicate_decide', 'business_core_update')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn);
  END LOOP;
  GRANT EXECUTE ON FUNCTION
    mc.candidate_list(uuid, text, text, text, integer, timestamptz, uuid), mc.candidate_counts(uuid),
    mc.candidate_decide(uuid, text, boolean, text, text),
    mc.duplicates_scan(uuid), mc.duplicate_list(uuid, text, integer, numeric, uuid),
    mc.duplicate_decide(uuid, boolean, uuid, text),
    mc.business_core_update(uuid, text, text, jsonb, jsonb, text)
  TO mc_app;
  GRANT EXECUTE ON FUNCTION mc.duplicates_detect(uuid) TO mc_worker;
END
$$;
