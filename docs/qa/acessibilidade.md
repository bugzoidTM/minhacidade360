# Acessibilidade (meta: WCAG 2.2 AA)

## O que está verificado

| Verificação | Como | Resultado |
|---|---|---|
| Contraste de cor (texto 4,5:1; componentes/foco 3:1) | `packages/ui/test/contrast.test.ts` lê `styles.css` e calcula cada par | **20 pares ✔** (abaixo) |
| Regras automáticas (axe-core 4.14) sobre a composição de componentes | `packages/ui/test/components.test.tsx` (jsdom) | ✔ sem violações. **Limite:** em jsdom o axe **não avalia contraste** (sem canvas) — por isso o teste dos tokens |
| Semântica | `lang="pt-BR"`, landmarks (`header/main/footer/nav`), 1 `h1` por página, hierarquia h1→h2→h3, `aria-current` na navegação | ✔ (axe achou e corrigimos uma quebra h1→h3) |
| Teclado/foco | `:focus-visible` com anel de 3 px (≥ 8,66:1), *skip link*, botões e chips são `<button>`/`<a>` | implementado; **não testado de ponta a ponta** |
| Controle indisponível | `aria-disabled` + texto do motivo vinculado por `aria-describedby`; continua focável | ✔ (teste) |
| Estados | erro = `role="alert"`; carregando = `role="status" aria-busy`; resultado/selecionado = `aria-live="polite"` | ✔ (teste) |
| Alternativa ao mapa | Toda ação do mapa existe na lista; aviso se o mapa não carrega | ✔ (design) |
| Movimento | `prefers-reduced-motion` desliga o *shimmer* | ✔ (CSS) |
| Alvos de toque | Botões/chips ≥ 40–44 px de altura | ✔ (CSS) |
| Zoom/texto | Tamanhos em `rem`, layout fluido | inspeção parcial |

## Razões de contraste (calculadas em 28/11/2026)

| Par | Razão | Mínimo |
|---|---|---|
| texto `#14202b` sobre fundo `#f2f5f8` | 15,10:1 | 4,5 |
| texto `#14202b` sobre superfície `#ffffff` | 16,52:1 | 4,5 |
| texto secundário `#435466` sobre `#ffffff` / `#f2f5f8` | 7,78 / 7,11:1 | 4,5 |
| primário `#0a4c8c` sobre `#ffffff` / `#f2f5f8` (links, botão secundário) | 8,66 / 7,91:1 | 4,5 |
| `#ffffff` sobre primário `#0a4c8c` / `#073461` (botão, chip ativo) | 8,66 / 12,55:1 | 4,5 |
| `#14202b` sobre amarelo `#f2b705` (faixa de protótipo) | 9,09:1 | 4,5 |
| meta da placa `#d6e5f5` sobre `#0a4c8c` | 6,76:1 | 4,5 |
| verde `#1b6e45` sobre `#e3f3ea` (selo verificado) | 5,43:1 | 4,5 |
| vermelho `#b3261e` sobre `#fbe9e7` / `#ffffff` (erro) | 5,58 / 6,54:1 | 4,5 |
| borda de campo `#667a8c` sobre `#ffffff` | 4,44:1 | 3 |
| anel de foco `#0a4c8c` sobre `#ffffff` / `#f2f5f8` | 8,66 / 7,91:1 | 3 |
| anel amarelo `#f2b705` sobre `#0a4c8c` (contexto escuro) | 4,76:1 | 3 |

## O que NÃO foi feito (necessário antes do gate F1)

Teste com **leitor de tela** (NVDA/TalkBack), **navegação 100% por teclado** em todas as telas, **zoom 200%/400%** e
reflow, **alvos mínimos 24 px (WCAG 2.2 — 2.5.8)** medidos, "foco não obscurecido" (2.4.11), arrastar com alternativa
(2.5.7) no mapa, e auditoria manual. A automação costuma cobrir apenas parte dos critérios: **não se afirma
conformidade WCAG 2.2 AA**, apenas que a meta está endereçada e as verificações automáticas passam.
