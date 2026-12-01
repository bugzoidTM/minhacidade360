# Pendências jurídicas consolidadas (missão de lançamento, Etapa 3)

> Lista única do que depende de leitura jurídica ou decisão do dono antes do lançamento público. Atualizada em
> 01/12/2026. **Não é parecer.** O dono é advogado (OAB/BA); a engenharia só organiza os fatos e as fontes.

| # | Tema | O que se sabe (fonte) | O que já foi decidido | O que falta | Bloqueia o lançamento? |
|---|---|---|---|---|---|
| 1 | **Dados abertos do CNPJ (Receita Federal)** | Páginas oficiais citam CC BY-ND 3.0 para o conteúdo do site; não está claro se vale para os arquivos de dados nem o efeito do "sem derivações" sobre dado transformado (`docs/licenses/fontes-de-dados.md` §1) | Dono, 29/11/2026: **usar, com atribuição à Receita**; MEI só a pedido do titular | Registrar a leitura (por que o perfil não é "obra derivada", ou por que a licença não rege os dados) | Não (decisão tomada), mas convém registrar |
| 2 | **LGPD: publicar endereço comercial de PJ** | Base proposta: legítimo interesse / dados tornados públicos (`docs/privacy/mapa-de-dados.md`); MEI/EI tratado como pessoa física (só com pedido) | Política de publicação implementada e testada | Validar a base legal e o teste de legítimo interesse (LIA) | **Sim** — antes de abrir a cidade |
| 3 | **ODbL — mapa-base** | Recorte do OSM sem alteração, separado das empresas, atribuição e download (`/tiles/LEIAME.txt`) | Dono, 29/11/2026: leitura "A" aceita | — | Não |
| 4 | **ODbL — pin sugerido pelo OSM** (Etapa 2) | A sugestão é resultado de geocodificação e só vira pin depois de uma pessoa conferir no mapa (ADR 0017) | — | Confirmar que a atribuição "© OpenStreetMap" basta (diretriz de geocodificação da OSMF) | Não para o piloto (o pin publicado é o conferido por pessoa) |
| 5 | **CNES (Ministério da Saúde)** | Dados abertos da API oficial; usados como verificação e sugestão de pin (ADR 0017); coleta mínima | — | Ler os termos de uso dos dados abertos do MS (atribuição?) | Não |
| 6 | **Código reaproveitado — God's Eye View** | Licença MIT ("Copyright (c) 2026 Bilawal Sidhu"); site diz "© 2026 Halfpixel, Inc."; "God's Eye View™" é marca de terceiros (`docs/licenses/gods-eye-view.md`) | Dono, 30/11/2026: fork seletivo aprovado (ADR 0016), sem usar nome/logo deles | Esclarecer a titularidade antes de uso comercial | Para uso **comercial** do Explorer, sim |
| 7 | **Demais componentes de terceiros** | Auditoria automática de licenças no `pnpm verify` (197 pacotes de produção, 12 licenças; exceções registradas: fontes OFL, PostGIS só em teste) | — | — | Não |
| 8 | **Marca "MinhaCidade360"** | Nome decidido pelo dono em 29/11/2026 | — | Busca no INPI antes de investir em identidade visual | Recomendado antes da divulgação |
| 9 | **Termos de Uso e Política de Privacidade** | Rascunhos em `docs/legal/*-RASCUNHO.md` | — | Aprovar, completar CNPJ/endereço/foro/DPO e publicar | **Sim** |
| 10 | **Encarregado (DPO) e canal do titular** | Proposta em `docs/legal/canal-de-suporte-RASCUNHO.md` | — | Nomear (ou assumir) e escolher o e-mail | **Sim** |
| 11 | **Transferência internacional** | Servidor na Hostinger: país do datacenter a confirmar | — | Se fora do Brasil, base do art. 33 e menção na Política | Sim, se aplicável |
| 12 | **Backup externo** | Hoje só cópia local cifrada na VPS (RPO 24 h sem cópia fora dela) | Orçamento R$ 0 (29/11/2026); **R2 grátis escolhido (01/12/2026)**; scripts prontos e testados | Dono: ativar o R2, criar bucket e token e rodar `configurar-r2.sh` na VPS (runbook de backup) | Recomendado antes de dado real ir ao ar |
| 13 | **Retenção** | Expurgo diário (04:30) em funcionamento: documentos 90 dias, correções/denúncias/histórico 12 meses (`docs/privacy/retencao.md`) | Dono, 29/11/2026: 12 meses | Prazo da trilha legal de auditoria (`audit_logs`) | Não |
