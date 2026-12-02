# Mapa de dados e finalidades (esboço para LGPD)

Estado da **Fase 0**: nenhum dado pessoal real é tratado (apenas dados sintéticos e o limite municipal do IBGE).
Este mapa registra o que **será** tratado, para a revisão de privacidade exigida antes de qualquer carga real.

| Dado | Titular | Fonte | Finalidade | Base legal (a validar ⚖️) | Onde fica | Quem acessa | Retenção |
|---|---|---|---|---|---|---|---|
| CNPJ, nome empresarial/fantasia, CNAE, situação | Pessoa jurídica (e, no caso de MEI, pessoa física) | Receita Federal | Candidato a perfil público | Legítimo interesse / dados tornados públicos (a validar) | `businesses`, `source_records` | Moderação; público só o aprovado | Vida do perfil; bruto até `retention_until` |
| Endereço comercial, coordenadas | PJ | Receita, comerciante | Mostrar onde fica | idem | `business_locations` (`visibility`) | Público só se `publica` | Vida do perfil |
| Telefone/e-mail do **cadastro** | PJ/contador | Receita | **Não usado** | — | **Não armazenado** pelo ETL | — | — |
| Contato **informado pelo comerciante** | Comerciante | Comerciante | Contato do consumidor | Consentimento/execução de contrato | `business_contacts` | Público só se autorizado | Até remoção/cancelamento |
| Conta de usuário (e-mail, nome) | Comerciante/consumidor/equipe | Cadastro | Acesso ao painel | Execução de contrato / consentimento | `users` | O próprio usuário e administrador | Enquanto a conta existir |
| Vínculos e papéis | Usuários | Administração | Autorização | Execução/legítimo interesse | `memberships` | Administrador | Enquanto vigorar + 5 anos (auditoria) — a definir |
| Trilha de auditoria | Usuários | Sistema | Segurança e prestação de contas | Legítimo interesse/obrigação | `audit_logs` (sem PII: só colunas listadas) | Administrador (MFA) | 90 dias operacional; trilha legal a definir ⚖️ |
| Localização do consumidor | Consumidor | Dispositivo (opcional) | Ordenar por distância | Consentimento | **Sessão apenas** (não persistida) | Ninguém | — |
| Evidências de reivindicação (F1) | Comerciante | Comerciante | Comprovar vínculo | Execução/consentimento | Armazenamento privado | Moderação | 90 dias após a decisão (proposta) |
| Cadastro de empresa pelo dono (F1-08a) | Comerciante (MEI: pessoa física) | Comerciante | Incluir a empresa no guia | Consentimento (o próprio dono pede) | `businesses` (origem `comerciante`), endereço **privado por padrão** — público só se o dono marcar —, contatos informados (públicos), documentos como na reivindicação | Moderação; público só depois de aprovado | Vida do perfil; rejeitado/cancelado = arquivado; documentos 90 dias após a decisão |
| Eventos de uso (F1-07c, **implementado**, ADR 0015) | Visitantes | Navegador (só se não pedir "não me acompanhe") | Métrica norte (contato iniciado), visitas, perfis vistos, buscas com/sem resultado | Legítimo interesse | `analytics_daily`: **só contadores por dia** — sem IP, navegador, cookie, identificador ou texto de busca; deduplicação em memória com sal diário, nunca gravada | Moderação da cidade (aba "Números") | 12 meses (expurgo diário) |

## Operadores/fornecedores (atualizado em 02/12/2026)

| Operador | O que recebe | Observação |
|---|---|---|
| VPS Nutef (Hostinger) | Tudo (banco, arquivos, logs) | Infra própria; **país do datacenter a confirmar** (transferência internacional — `docs/legal/pendencias-juridicas.md` #11) |
| E-mail próprio da Nutef (`nao-responda@nutef.com`, servidor na mesma VPS) | E-mail e nome de quem tem conta (confirmar e-mail, senha, avisos) | Sem provedor externo de e-mail transacional |
| **Cloudflare R2** (camada gratuita, bucket `mc360-backup`, desde 01/12/2026) | **Backup diário do banco, cifrado antes de sair da VPS** (a chave fica com o dono, fora da VPS e do Git) | A Cloudflare só vê arquivos cifrados; retenção de 35 dias; teto de 5 GB (bloqueia e avisa) |
| Gateway de pagamento | — | Só na F2 (comerciantes); não iniciada |

Nenhum operador recebe dado para serviço de IA na F0/F1.

## Direitos do titular

Canal de correção, remoção e denúncia no perfil (F1-06); fluxo de supressão (`suppressions`) impede republicação;
resposta a incidentes em `docs/runbooks/incidentes.md`. **Encarregado (DPO) e política pública:** pendentes (dono).

## Autenticação (F1-05a, 28/11/2026)

| Dado | Onde | Observação |
|---|---|---|
| E-mail e nome de exibição | `users` | Informados no cadastro; **e-mail não verificado** (sem e-mail transacional). Nunca na auditoria nem em log |
| Hash da senha (argon2id) | `user_credentials` | Nunca sai do banco para a tela; sem política de RLS (só funções `mc.auth_*`) |
| Contagem de falhas e bloqueio | `user_credentials` | Segurança da conta; zera no login |
| Hash do token de sessão, datas de uso | `user_sessions` | Sem IP, sem user-agent: minimização. Expira em 7 dias; revogável |
| Segredo TOTP (cifrado) e códigos de recuperação (HMAC) | `user_totp`, `user_recovery_codes` | Cifrado com chave mestra que fica fora do banco (Docker secret) |
| Eventos `cadastro`, `login_ok`, `login_falha`, `logout`, `mfa_*`, `senha_alterada` | `audit_logs` | Só ação, ator e contagem; sem e-mail, senha ou token |

## Reivindicação de perfil (F1-05b, 28/11/2026)

| Dado | Onde | Observação |
|---|---|---|
| Pedido (vínculo declarado, mensagem de até 1000 caracteres, decisão e motivo) | `claims` | Visível ao solicitante e à moderação da cidade. A mensagem é texto livre: **fora da auditoria** |
| **Documentos de prova** (contrato social, documento com foto, conta em nome da empresa…) | `claim_evidence.data` | **Dado pessoal sensível.** PDF/JPEG/PNG até 2 MB, 3 por pedido, **cifrado pela API (AES-256-GCM)** antes de gravar; só o solicitante e a moderação da cidade baixam; nunca públicos |
| Nome do arquivo | `claim_evidence.filename` | Só para exibição (sem caminho); **fora da auditoria** |
| Retenção | — | Cancelado: apagado na hora. Decidido: apagado após **90 dias** (`auth.js limpar-evidencias`, a agendar). Pendente: mantido enquanto o pedido existir |
| Backups | — | Os documentos continuam cifrados nos backups; a chave mestra NÃO vai junto (cofre) |

## Edição do perfil, correções e denúncias (F1-06, 28/11/2026)

| Dado | Onde | Observação |
|---|---|---|
| Descrição, contatos (públicos ou **privados**) e horários da empresa | `businesses.description`, `business_contacts`, `business_hours` | Editados pelo responsável; só o que é `publica` sai nas páginas e na API pública. Contato privado: visível ao responsável e à moderação |
| **Histórico de mudanças** (antes/depois: descrição, lista de contatos, horários; suspensão/reabertura com motivo) | `business_history` | Append-only. Lê quem edita ou modera a empresa. **Contém valores** (inclusive contatos privados antigos) — por isso é separado da trilha geral. Sem prazo de retenção implementado |
| Trilha geral da edição | `audit_logs` | Só **quais campos** mudaram e se foi o responsável ou a moderação; nunca valores |
| Correção sugerida (campo, texto proposto de até 500 caracteres, nota de até 500, decisão e motivo) | `corrections` | Texto livre de terceiro: pode citar dado pessoal por engano. Visível ao autor e à moderação da cidade; **fora da auditoria** (a trilha guarda só status, campo e quem decidiu) |
| Denúncia (motivo da lista, detalhes de até 500 caracteres, decisão e motivo) | `reports` | Visível à moderação; o autor vê só a situação. **Fora da auditoria**. Nome e e-mail de quem denunciou ficam só para a moderação |
| Retenção | — | **Pendente (decisão do dono):** proposta de 12 meses após a decisão para correções, denúncias e histórico; hoje ficam enquanto existirem |

## Revisão de candidatos, duplicidades e dados cadastrais (F1-06c, 28/11/2026)

| Dado | Onde | Regra |
|---|---|---|
| **Sinais do importador** (ex.: possível pessoa física, filial, sem CEP) | `businesses.import_flags` | Nunca públicos (fora das views `v_public_*`). Servem para a moderação decidir se o endereço pode ser publicado |
| **Aprovação** (quem e quando) | `businesses.approved_at/approved_by` | Interno. A decisão também vai para `business_history` (tipo aprovação/publicação, com "endereço público sim/não") |
| **Visibilidade do endereço** | `business_locations.visibility` | Importado entra privado; **uma pessoa decide** ao aprovar. Possível pessoa física exige justificativa para publicar |
| **Suspeitas de duplicidade** (pares, pontuação, motivos, decisão) | `duplicate_suspects` | Só a moderação da cidade lê. Os lados mostram telefones (inclusive privados) apenas para quem modera |
| **Redirecionamentos** (endereço antigo → perfil mantido) | `business_redirects` → `v_public_redirects` | Público só o par de *slugs*, e só se o destino estiver no ar |
| **Supressões** novas (`duplicidade`, `residencial`, `fora_de_escopo`, `solicitacao_titular`, `outro`) | `suppressions` | Impedem a republicação pela importação. Sem prazo de expiração (é a garantia do titular) |
| **Coordenada do pin** marcada à mão | `business_locations.geog` + histórico `localizacao` | Validada contra o limite do município. Antes/depois no histórico (lê quem edita ou modera) |

Retenção: `duplicate_suspects` decididos e o histórico seguem a pendência de retenção do dono (`10-inbox/pendencias/minhacidade360--retencao-e-moderacao-humana.md`).
