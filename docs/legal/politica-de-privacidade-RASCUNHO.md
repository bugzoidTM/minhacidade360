# Política de Privacidade do MinhaCidade360 — RASCUNHO

> **Rascunho para aprovação do dono e revisão jurídica (Etapa 3, 01/12/2026). NÃO está publicado.** Escrito a partir
> do que o sistema faz de fato (`docs/privacy/mapa-de-dados.md`, `retencao.md`, `politica-de-publicacao.md`, ADR 0015).
> Pendências entre colchetes; bases legais marcadas ⚖️ são a proposta da engenharia, a validar.

## 1. Quem trata os dados

Controlador: NUTEF `[razão social, CNPJ, endereço]`. Encarregado (DPO): `[nome — enquanto não houver, o próprio
responsável da NUTEF]`, contato `[e-mail de suporte]`.

## 2. Quais dados e para quê

| Dado | De quem | Para quê | Base legal ⚖️ | Por quanto tempo |
|---|---|---|---|---|
| Nome fantasia, atividade (CNAE), endereço comercial, situação do CNPJ | Empresas (cadastro público da Receita) | Montar o guia, sempre com conferência humana | Legítimo interesse; dados tornados públicos (art. 7º, §§ 3º, 4º e 7º) | Enquanto o perfil existir |
| Endereço de empresa individual (MEI/EI) | Titular | Só com pedido do próprio titular (pode ser residência) | Consentimento | Até pedir a retirada |
| Telefone e e-mail do cadastro da Receita | — | **Não usamos nem guardamos** | — | — |
| Descrição, horários, contatos públicos | Responsável pela empresa | Mostrar no perfil | Execução de contrato / consentimento | Até a remoção |
| Documentos para reivindicar ou cadastrar empresa | Responsável | Comprovar o vínculo | Execução de contrato; exercício regular de direitos | **Cifrados**; apagados 90 dias após a decisão |
| Conta (e-mail, nome, senha com hash, 2º fator cifrado) | Usuário | Acesso | Execução de contrato | Enquanto a conta existir |
| Correções e denúncias (com quem enviou) | Usuário | Moderação | Legítimo interesse | 12 meses após a decisão |
| Histórico das mudanças do perfil | Sistema | Prestação de contas da moderação | Legítimo interesse | 12 meses após o fato |
| Métricas de uso | Visitantes | Saber se o guia ajuda (ex.: quantos contatos foram iniciados) | Legítimo interesse | **Só contadores por dia** — sem IP, cookie, navegador ou identificador; 12 meses. Quem pede "não me acompanhe" (DNT/GPC) não é contado |
| Registros técnicos (segurança) | Sistema | Segurança e diagnóstico | Legítimo interesse | 90 dias |

Não vendemos dados. Não usamos os dados para publicidade nem para treinar inteligência artificial. Não fazemos perfil
de visitantes.

## 3. Cookies

Só cookies necessários: sessão de quem entra na conta e proteção contra falsificação de pedidos (CSRF). Nenhum cookie
de publicidade ou de rastreamento. O guia funciona sem conta.

## 4. Com quem compartilhamos

Com ninguém para fins comerciais. Operadores que guardam ou transportam dados em nosso nome: provedor do servidor
`[Hostinger — confirmar o país do datacenter: se fora do Brasil, é transferência internacional (art. 33)]`, servidor
de e-mail próprio da NUTEF e `[serviço de backup externo — a escolher]`. Autoridades, quando a lei exigir.

## 5. Segurança

Senhas com hash forte (argon2id); 2º fator obrigatório para a equipe; documentos e segredos de 2º fator cifrados;
acesso por papel e por cidade, conferido no banco de dados linha a linha; backups diários cifrados com teste de
restauração; conexões só por HTTPS.

## 6. Seus direitos (art. 18 da LGPD)

Confirmar se tratamos seus dados, acessar, corrigir, anonimizar ou eliminar o que for desnecessário, pedir a
portabilidade, saber com quem compartilhamos, revogar o consentimento e se opor a tratamento por legítimo interesse.

**Como pedir:** pelo `[e-mail de suporte]`, com o assunto "Privacidade". Respondemos em até 15 dias. Se o pedido for
para retirar uma empresa, registramos uma supressão para ela não voltar na próxima atualização do cadastro público.
Você também pode reclamar à ANPD.

## 7. Crianças

O guia não é dirigido a crianças e não coleta dados delas de propósito.

## 8. Mudanças

Avisaremos no site mudanças relevantes. Versão `[data]`.
