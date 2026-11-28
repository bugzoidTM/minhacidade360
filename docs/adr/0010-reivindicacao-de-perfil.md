# ADR 0010 — Reivindicação de perfil: decisão no banco, evidência cifrada, moderação humana

**Estado:** Aceita (28/11/2026) · **Requisitos:** F1-05b, PRD ("ninguém assume perfil por mero conhecimento do CNPJ"), §8 (privacidade) · **Complementa:** ADR 0002 e 0004

## Contexto

Os perfis nascem de dados públicos (CNPJ). Quem aparece neles não pediu para aparecer, e o perfil só passa a ser "da empresa" quando alguém comprova o vínculo.
Dois riscos opostos: (a) **tomada indevida** — um concorrente ou um desconhecido assume o perfil só por saber o CNPJ (que é público); (b) **vazamento de documentos** — a prova do vínculo (contrato social, documento com foto) é dado pessoal sensível.
E sem e-mail transacional o e-mail do cadastro não prova nada (ADR 0004).

## Decisão

1. **Quem decide é uma pessoa da moderação da cidade**, nunca o sistema. O pedido precisa de **pelo menos um documento**; a moderação não pode decidir o **próprio** pedido; moderação de outra cidade e administrador sem 2º fator não decidem.
2. **A regra mora no banco** (`mc.claim_*`, migração 0014, `SECURITY DEFINER`). As tabelas `claims`/`claim_evidence` só têm política de **leitura** (o solicitante e a moderação da cidade); toda escrita passa pelas funções, que mudam na MESMA transação: pedido,
   vínculo de proprietário (`memberships`), selo da empresa e auditoria. Não há caminho, nem por bug da API, em que o vínculo nasça sem a decisão.
3. **Estados do selo:** pedido aberto → `reivindicacao_pendente` (o público continua vendo "não reivindicado"); aprovado → `verificado`; rejeitado/cancelado sem outros pedidos → `rejeitado`/`nao_reivindicado`. Perfil já verificado não aceita novo pedido.
   Aprovar encerra, com motivo, os outros pedidos abertos da empresa (um responsável por vez; disputa = suporte).
4. **Anti-abuso:** 1 pedido aberto por pessoa e empresa; no máximo 5 abertos por pessoa e 3 por empresa; limite por IP; só empresa **pública** é reivindicável.
5. **Evidências:** PDF/JPEG/PNG, até 2 MB, no máximo 3 por pedido; o tipo vale pelo **conteúdo** (assinatura do arquivo), não pelo que o navegador diz. A API **cifra o arquivo (AES-256-GCM, chave derivada da chave mestra, fora do banco)** antes de gravar:
   dump e backup do banco não expõem documentos. Download só para o solicitante e a moderação da cidade (o RLS decide), sempre como anexo, `nosniff` e CSP `sandbox`.
6. **Retenção:** evidência some ao cancelar; as de pedidos decididos são apagadas após N dias (padrão 90; `auth.js limpar-evidencias`). Nada de texto livre nem nome de arquivo na auditoria.

## Consequências

- **Telas entregues na F1-05c** (pedido na página do perfil, "meus pedidos", fila da moderação, mais login, cadastro e 2º fator). O navegador fala com `/api/v1/*` **no mesmo domínio** (Traefik em produção; proxy do Next no teste interno), então a política de CSP segue `connect-src 'self'` e o cookie de sessão continua `HttpOnly`/`SameSite`. As provas são enviadas em base64 por JSON (até 3 × 2 MB), uma por chamada, e a falha de uma não desfaz o pedido: a tela avisa e manda para "Meus pedidos" para reenviar. Quem decide continua sendo o banco; a tela só esconde o que não faz sentido (ex.: **Aprovar** fica indisponível, com o motivo, enquanto não houver prova).
- Revogar um responsável depois (o dono saiu da empresa, fraude descoberta) ainda é manual: o administrador revoga o vínculo e ajusta o selo. Fluxo próprio fica para a F1-06/F2.
- Sem aviso por e-mail: o solicitante precisa voltar à tela "meus pedidos" para ver a decisão; a moderação consulta a fila (sem notificação). Depende da decisão do e-mail transacional.
- Evidências cifradas dependem da `MC_AUTH_KEY`: perdê-la torna os documentos pendentes ilegíveis (o solicitante reenvia) — mais um motivo para guardá-la no cofre.

## Alternativas

- *Aprovação automática por correspondência de dados* (telefone, e-mail do cadastro de CNPJ): os dados de contato do cadastro nem são armazenados (privacidade), e e-mail/telefone de CNPJ são frequentemente do contador. Descartado.
- *Evidências em armazenamento de objetos (MinIO)*: mais uma peça e mais um segredo para um volume de dezenas de arquivos no piloto; reavaliar em escala.
- *Moderação via RLS direto (sem funções)*: o moderador não tem permissão de criar vínculo (só o administrador) e as regras ficariam espalhadas pela API.
