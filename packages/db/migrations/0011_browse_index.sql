-- 0011 — Navegação alfabética paginada por índice (F1-02a): (cidade, nome normalizado, id) só dos
-- perfis publicados. Sem este índice, listar sem texto ordenava a cidade inteira a cada página.
CREATE INDEX businesses_city_name_idx ON mc.businesses (city_id, name_fold, id)
  WHERE status = 'publicado';
