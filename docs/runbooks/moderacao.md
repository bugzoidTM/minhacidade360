# Moderação — candidatos, duplicidades, correções, denúncias e perfis fora do ar (F1-06/F1-06c)

**Quem decide:** moderador da cidade (ou administrador com 2º fator, ou operador regional). O vínculo é concedido pelo operador (`contas-e-acesso.md`). **Toda decisão é de uma pessoa; nada acontece sozinho** — nem a quantidade de denúncias tira um perfil do ar.
Painel: `/moderacao/<cidade>` (atalho em `/conta`), uma aba por fila: **Pedidos de posse** (ver `reivindicacoes.md`), **Correções**, **Denúncias**, **Candidatos**, **Duplicidades** e **Perfis fora do ar**. Cidade **em preparação** mostra só Candidatos e Duplicidades (as outras filas dependem de perfil público).

## Pedidos de inclusão (empresa cadastrada pelo dono — F1-08, migração 0022)

Chegam na aba **Pedidos de posse** com o selo **"Empresa nova, cadastrada pelo dono"** — também em cidade em
preparação (é o onboarding antes de abrir). É o único caminho de um **MEI** entrar no guia (decisão do dono, 29/11/2026).

1. Abra os documentos (cartão CNPJ ou CCMEI + documento com foto) e confira que o CNPJ e o nome batem.
2. Clique no nome da empresa para ver os dados informados (categoria, endereço — e se o dono pediu para mostrá-lo —,
   contatos). Corrija nome/categoria/endereço/pin pelos **Dados cadastrais** antes de aprovar, se precisar.
3. **Aprovar** = a pessoa vira responsável (perfil **verificado**) **e** a empresa fica aprovada para o guia: vai ao ar
   na hora em cidade aberta; em cidade em preparação, entra na abertura. **Rejeitar** (com motivo, que a pessoa lê)
   arquiva o cadastro. Se a pessoa cancelar, também arquiva.
4. Se o CNPJ já era de um candidato importado, o pedido chega como **posse comum** desse candidato (não cria outro).
5. Nome de empresa falida/em liquidação é recusado já no pedido (ADR 0014); CNPJ suprimido manda a pessoa ao suporte.

## Candidatos (cadastros importados)

Nada importado vai ao ar sozinho. Para cada candidato:

1. Confira **categoria**, **endereço** e **contatos** e os **sinais do importador** (ex.: "Pode ser pessoa física", "Filial", "Sem CEP"). Faltou ou está errado → **Editar dados** (nome, categoria, endereço, pin; motivo obrigatório).
2. **Aprovar** decide se o **endereço comercial fica público** (vem marcado, exceto quando pode ser pessoa física). Só publique endereço de possível pessoa física se conferiu que é ponto comercial (placa, fachada, o próprio dono) e escreva o que conferiu.
3. Sem endereço público **e** sem contato público o perfil não vai ao ar: publique o endereço ou cadastre um contato antes.
4. Em **cidade aberta**, aprovar publica na hora. Em **cidade em preparação**, o perfil fica "Aprovado, aguardando a cidade" e só entra no ar quando a cidade for aberta (decisão da NUTEF; a publicação em massa na abertura ainda não existe).
5. **Arquivar** (fechou, não atende o público): motivo obrigatório; a importação seguinte pode trazer de volta. **Suprimir** (residência, fora de escopo, pedido do titular): arquiva **e impede a volta** pela importação. Na dúvida sobre dado pessoal, suprima.

## Duplicidades

O sistema só **aponta** suspeitas (mesmo telefone, mesmo CEP e número, nome parecido, até 150 m no mapa), com a semelhança em palavras e os motivos. Roda sozinho ao fim de cada importação; o botão "Procurar duplicidades agora" refaz a busca (por exemplo, depois de corrigir endereços).

1. Compare os dois lados (CNPJ, endereço, telefones, quem tem responsável). **CNPJs diferentes** = em regra estabelecimentos distintos (matriz e filial): só marque "mesma empresa" se for o mesmo ponto com cadastro repetido.
2. **São a mesma empresa**: escolha qual **fica** (o sistema não deixa arquivar o que tem responsável ou pedido de posse, nem o que está no ar mantendo um que não está) e explique (≥ 10). O outro é arquivado, suprimido e o **endereço antigo da página redireciona** para o que ficou. **Nada é copiado sozinho**: antes de confirmar, copie no editor contatos/horários que só o outro tinha.
3. **São empresas diferentes**: observação opcional. O par não volta a aparecer.

## Dados cadastrais (nome, categoria, endereço, pin)

Editor do perfil → seção **Dados cadastrais (moderação)**. O endereço da página (URL) não muda quando o nome muda.
- **Pin**: não há busca automática de coordenadas. Confira o ponto num mapa e cole "latitude, longitude" (ex.: `-17.5393, -39.7437`); escolha *exata* (a porta) ou *aproximada* (o quarteirão). Ponto fora do município é recusado.
- Mudou o endereço de quem já tem pin: **marque o novo ponto**, **remova o pin** ou marque "conferi no mapa: o pin continua no lugar certo". Sem isso o sistema recusa (o mapa mentiria).
- Motivo obrigatório (10–500); fica no histórico com antes/depois.

## Correções sugeridas

1. Leia o que a pessoa propõe e **confira por outro caminho** (visita, telefone do estabelecimento, página oficial). Nome de quem sugeriu e e-mail aparecem só para você; não os repasse.
2. Para **descrição, contato e horário**: abra "Editar o perfil", aplique a mudança (fica no histórico como "Moderação", com antes/depois) e só então **Aceitar**. Aceitar significa "já apliquei": o sistema não aplica o texto sozinho.
3. Para **nome, endereço e categoria**: aplique em "Editar o perfil" → **Dados cadastrais** (endereço com pin: confira o ponto no mapa) e só então aceite. **Não aceite sem aplicar**.
4. Rejeitar exige motivo de 10 a 500 caracteres e a pessoa **lê o texto**: seja específico e amigável ("Não conseguimos confirmar este telefone; se for seu, envie…" — nunca acusação).
5. Dono e moderação não sugerem correção: editam direto.

## Denúncias

| Motivo | Prioridade | Como conferir | Quando suspender |
|---|---|---|---|
| Dados pessoais | **alta** | Há telefone/endereço de casa/documento de pessoa? Quem é a pessoa? | Se for dado pessoal indevido: **suspenda**, corrija o perfil (edição) e **reabra** com o motivo "dado removido e conferido" |
| Golpe ou fraude | **alta** | Há queixa concreta (cobrança, falsa identidade)? Confira contatos e o cadastro | Se confirmado: suspenda; mantenha suspenso até a conclusão |
| Conteúdo ofensivo/ilegal | normal | Leia descrição e contatos | Corrija o texto (edição) e mantenha no ar; suspenda só se o conteúdo for grave |
| Empresa inexistente/fechada | normal | Confirme por outro canal | Suspenda só com confirmação (fechou) |
| Repetida | normal | Compare com o outro perfil (CNPJ) | Normalmente não suspende: mantenha o correto |
| Outro | normal | Depende da explicação | Caso a caso |

- **Procedente** pede o que foi conferido (10–500 caracteres, sem dados pessoais, fica no histórico do perfil); a caixa "Tirar o perfil do ar agora" vem **marcada** nas prioritárias, mas é você quem confirma. **Improcedente** também pede motivo.
- **Muitas denúncias para a mesma empresa não provam nada.** A tela mostra o número como sinal, com esse aviso. Desconfie de lote vindo de contas novas e **não** suspenda por quantidade: confira o conteúdo. Suspeita de ataque coordenado → registre em `10-inbox/pendencias/` e acione o operador (revogar sessões/desativar contas, `contas-e-acesso.md`).
- Você não pode decidir uma denúncia **sua**; o banco impede.

## Perfil fora do ar

- "Tirar do ar" (no editor do perfil, painel da moderação) some com o perfil da **busca e da API** na hora; a **página do site** pode levar **até 30 segundos** (cache). O dono **não consegue** editar enquanto suspenso (só a moderação).
- Para devolver: aba **Perfis fora do ar** → "Abrir para devolver ao ar" → motivo (10–500). Tudo fica no histórico: quem, quando e por quê.
- Tirar do ar por **dado pessoal** deve ser **rápido**: priorize essas denúncias; corrija e reabra assim que o dado sair.

## Histórico (auditoria)

Cada mudança de perfil e cada suspensão/reabertura fica em `mc.business_history` (append-only; só leitura para quem edita ou modera a empresa), com **antes/depois**. A trilha geral (`mc.audit_logs`) guarda só *quais campos* mudaram. Para investigar:
`SELECT at, actor_role, kind, field, old_value, new_value, reason FROM mc.business_history WHERE business_id = '<id>' ORDER BY id DESC;` (como dono do esquema, via serviço de execução única).

## Limites desta etapa

Sem aviso por e-mail ao autor (ele consulta `/conta/pedidos`); sem publicação em massa dos aprovados na abertura da cidade; sem geocodificação automática (pin à mão); duplicidade não copia campos (a pessoa copia no editor); correções e denúncias decididas ainda **não têm prazo de retenção implementado** (proposta: 12 meses; decisão do dono); sem SLA nem alerta de fila parada (acompanhe `Em análise`).
