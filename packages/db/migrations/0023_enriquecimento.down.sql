-- Desfaz 0023: as sugestões são descartáveis (refazê-las = rodar o `enriquecer --gravar` de novo).
DROP FUNCTION mc.business_enrichment_get(uuid);
DROP FUNCTION mc.candidate_queue(uuid, text, text, boolean, text, integer, text, uuid);
DROP TABLE mc.business_enrichment;
