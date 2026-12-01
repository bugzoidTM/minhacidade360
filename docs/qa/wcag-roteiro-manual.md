# Acessibilidade WCAG 2.2 AA — o que a máquina prova e o roteiro manual (F1-07d)

Meta do PRD: **WCAG 2.2 AA**. A parte automatizada roda em todo `pnpm verify` e no CI
(`apps/e2e/tests/08-acessibilidade.spec.ts`, mais os testes de tela com `vitest-axe` e o lint `jsx-a11y`). O que só uma
pessoa avalia está no **roteiro** abaixo: ~40 minutos, com ferramentas gratuitas.

## 1. O que já está provado por máquina (30/11/2026)

| Verificação | Critérios | Onde |
|---|---|---|
| axe-core (todas as regras WCAG 2.0/2.1/2.2 A e AA) em **todas as telas** — visitante, conta, empresa, moderação (cada aba, cartões abertos, editor) — no **computador e no celular** | 1.1.1, 1.3.1, 1.4.3, 2.4.2, 2.4.4, 2.5.8, 3.1.1, 4.1.2 e demais cobertas pelo axe | E2E `axe-core em todas as telas` |
| O detector acusa falha plantada (imagem sem texto alternativo, texto de baixo contraste) | — (teste do teste) | E2E `o detector funciona` |
| "Pular para o conteúdo" é o 1º Tab e leva o foco ao conteúdo | 2.4.1 | E2E teclado |
| Foco sempre visível (contorno ≥ 2 px), inclusive no alto contraste do Windows | 2.4.7, 2.4.11 | E2E teclado |
| Busca e perguntas frequentes só com teclado; o mapa não prende o foco | 2.1.1, 2.1.2 | E2E teclado |
| Título próprio em cada página | 2.4.2 | E2E títulos |
| A 320 px (= 400% de zoom) nenhuma página rola de lado | 1.4.10 | E2E reflow |
| Borda de campo/botão e contorno do foco ≥ 3:1 | 1.4.11 | E2E contraste de componentes |
| Espaçamento de texto do critério sem cortar texto; texto a 200% sem cortar nem rolar de lado | 1.4.12, 1.4.4 | E2E |
| Erro de login vira alerta; campo inválido marcado (`aria-invalid`) e explicado | 3.3.1, 4.1.3 | E2E e testes de tela |
| `autocomplete` em nome, e-mail, senhas, código do 2º fator, empresa, CEP e endereço | 1.3.5 | E2E e código |
| Animação respeita "reduzir movimento" | 2.3.3 (AAA, cumprido) | `packages/ui/src/styles.css` |

**Não se aplica hoje:** 1.2.x (não há áudio nem vídeo); 2.2.1 (a sessão só expira com 24 h sem uso, acima do limite do
critério); 2.2.2 (nada pisca nem se move sozinho); 3.2.6 (ajuda consistente: a página Para empresas e o rodapé são o
mesmo lugar em todas as telas).

## 2. Roteiro manual (para fazer uma vez antes de abrir a cidade, e a cada mudança grande de tela)

Use o **staging** (https://minhacidade360.nutef.com) e anote cada problema com: página, o que fez, o que esperava, o que
aconteceu. Ferramentas: **NVDA** (Windows, gratuito, nvaccess.org) no Chrome; **TalkBack** no celular Android
(Configurações → Acessibilidade).

### A. Leitor de tela no computador (NVDA + Chrome) — ~15 min
1. Página inicial → Para empresas: com `H` (próximo título), os títulos fazem sentido sozinhos e em ordem?
2. Abra uma pergunta frequente com `Enter`: o NVDA diz "expandido" e lê a resposta?
3. Cidade de teste: busque "padaria". O NVDA anuncia o título "Resultados para…"? Os links dos resultados têm nome
   claro (o nome da empresa)?
4. Perfil de uma empresa: endereço, contatos e "Ligar: …" são lidos como links com destino claro?
5. Entrar com senha errada: o NVDA lê o aviso de erro **sem você procurar**?
6. Cadastro de empresa (conta de teste): cada campo é lido com rótulo e dica; ao errar o CNPJ, o erro é lido?

### B. Celular real (TalkBack) — ~15 min
1. Deslize por cidade → busca → perfil: tudo é alcançável deslizando? Os botões têm nome?
2. Toque duas vezes em "Ligar": abre o discador?
3. Mapa: dá para chegar à **lista de empresas** ao lado do mapa (o mapa em si é visual; a lista é a alternativa)?
4. Gire o celular (paisagem): nada some nem fica cortado?
5. Configurações → tamanho da fonte no máximo: o texto cresce e continua legível?

### C. Teclado e zoom no computador — ~10 min
1. Só com `Tab`/`Shift+Tab`/`Enter`: faça a reivindicação de um perfil até "Enviar pedido" (sem enviar).
2. Na moderação (sua conta), percorra as abas e abra "Aprovar…" num candidato só com teclado.
3. `Ctrl` + `+` até 400%: dá para ler e usar a página de uma empresa sem rolar para os lados?

### E. Explorer 3D e as telas novas da moderação (Etapa 3, 01/12/2026) — ~20 min
Abra `https://minhacidade360.nutef.com/explorar/cidade-sintetica` (cidade de teste).
1. **Celular real, 4G (Wi-Fi desligado):** anote quantos segundos até aparecer o globo e até aparecerem as ruas, na
   1ª visita e numa 2ª visita. Referência medida em emulação: 4G típico 3,5 s; 4G lento 10,8 s na 1ª visita e 1,1 s
   nas seguintes (`docs/qa/explorer/README.md`). Se passar de 15 s, o aviso "Está lento? Use o modo leve" aparece?
2. **Celular fraco (ou o mais antigo que tiver):** o Explorer abre? Se travar, `?leve=1` no fim do endereço mostra a
   lista de empresas com links para o guia?
3. **TalkBack no Explorer:** o 1º item lido é "Pular para a lista de empresas"? A lista de camadas e o cartão da
   empresa são lidos com nome? Dá para voltar ao guia?
4. **NVDA no modo leve** (`?leve=1`): título, quantidade de empresas e cada link com o nome da empresa?
5. **Moderação → Candidatos → "Por prioridade"** (sua conta): a nota, a posição na lista curta e o tipo de
   atendimento são lidos no cartão? Em "Editar dados", o painel "Sugestões do enriquecimento" e cada botão "Usar…"
   são lidos? O mapa do pin tem a alternativa por texto (campo "Coordenadas") logo abaixo?
6. **Cidade fechada:** `.../explorar/teixeira-de-freitas` diz "Esta cidade ainda não está aberta ao público." e o
   botão "Voltar ao guia" leva à página inicial?

### D. Onde anotar
Problemas em `10-inbox/pendencias/minhacidade360--acessibilidade-manual.md` (um item por problema). Sem problemas:
registre a data e o que foi feito em `docs/qa/f1-evidencias.md` §18.
