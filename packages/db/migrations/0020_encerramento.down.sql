-- Desfaz 0020. Os candidatos que o saneamento ou o importador arquivaram continuam ARQUIVADOS (o histórico registra
-- por quê); a moderação pode reabri-los um a um. As linhas de histórico do "importador" ficam (somente-acréscimo), por
-- isso a restrição antiga volta sem revalidar as linhas existentes.
DROP TRIGGER businesses_winding_up ON mc.businesses;
DROP FUNCTION mc.businesses_winding_up_guard();
DROP FUNCTION mc.import_withdraw(uuid, text, text, text[]);
DROP FUNCTION mc.name_indicates_winding_up(text);
ALTER TABLE mc.business_history
  DROP CONSTRAINT business_history_actor_role_check,
  ADD CONSTRAINT business_history_actor_role_check CHECK (actor_role IN ('proprietario', 'moderacao')) NOT VALID;
