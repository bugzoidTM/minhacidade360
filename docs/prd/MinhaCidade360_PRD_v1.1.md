# MinhaCidade360 — Product Requirements Document (PRD)

**NUTEF | Versão 1.1 | 30/11/2026 | Status: APROVADA pelo dono em 30/11/2026 — substitui a v1.0** (`MinhaCidade360_PRD_v1.0.md`, mantida como histórico)

> **O que muda em relação à v1.0** (diretriz estratégica do dono, 30/11/2026 — integração do God's Eye View; aprovado no mesmo dia, junto com a ADR 0016):
>
> 1. O diferencial central passa a ser a combinação **guia comercial + inteligência geoespacial + visualização
>    imersiva + IA**, usando de fato o código do God's Eye View (§1).
> 2. A Fase 1 vira três: **1A** conclusão do guia comercial (o que já foi construído), **1B** integração do God's Eye
>    View no **MinhaCidade360 Explorer** e **1C** lançamento público integrado (§3). F4-01 e F4-02 sobem para a 1B,
>    **sem custo**: nada de Google 3D Tiles nem Cesium ion.
> 3. Stack de mapas 3D, topologia, requisitos não funcionais, indicadores, backlog e riscos ajustados (§5, §8–§11).
> 4. Arquitetura proposta na ADR 0016 (substitui a ADR 0005 se aprovada). Levantamento técnico:
>    `docs/poc/explorer-gev-levantamento.md`.

> Slogan proposto: Tudo o que você procura, na sua cidade.

## 1. Visão, contexto e decisões de produto

O MinhaCidade360 será uma plataforma de descoberta e intermediação comercial que conecta consumidores, estabelecimentos e profissionais. Começará em Teixeira de Freitas/BA (código IBGE 2931350) e evoluirá para uma infraestrutura nacional, com um único produto e configuração por município. A plataforma deve ajudar pessoas a encontrar onde comprar, contratar, economizar e solicitar orçamentos, enquanto empresas conseguem visibilidade, contatos e ferramentas digitais mensuráveis.

O Guia Extremo Sul é a referência regional de concorrência: sua página pública oferece busca comercial, divulgação, destaque e contato por WhatsApp, e declara mais de 1.500 anunciantes (autodeclaração, não auditada). O MinhaCidade360 não copiará sua base, textos, imagens ou identidade visual. A hipótese de diferenciação é reduzir o trabalho de busca do consumidor e demonstrar retorno comercial aos anunciantes.

**Diferencial central (v1.1):** o MinhaCidade360 não é só um guia comercial convencional. É a combinação de guia comercial, inteligência geoespacial, visualização imersiva e inteligência artificial. A visualização imersiva é o **MinhaCidade360 Explorer**: um módulo independente que reaproveita **de fato** componentes do God’s Eye View (globo e renderização, câmera cinematográfica, entrada, link de visão, efeitos) sobre os dados aprovados do próprio guia. O código do God’s Eye View é MIT e entra por **fork seletivo** com os avisos de licença preservados (ADR 0016); dados, serviços, marcas e imagens de terceiros não são automaticamente licenciados para uso comercial e ficam de fora até revisão. Funções de vigilância do original (câmeras de trânsito, leitura de placas, rastreio de veículos, aeronaves, embarcações ou pessoas) **nunca** entram. O guia 2D continua sendo o caminho acessível e completo para qualquer tarefa; o Explorer é a vitrine imersiva da cidade e nunca é requisito. Não há garantia de cobertura 3D fotorrealista na cidade piloto, nem capacidade de visualizar todo o planeta em tempo real.

### 1.1 Objetivos

- Construir um guia utilizável gratuitamente, com informações úteis, verificáveis e atualizadas.
- Monetizar empresas por assinaturas e ferramentas de geração de demanda, sem prometer vendas.
- Automatizar a operação com supervisão humana, reduzindo custos variáveis.
- Operar com infraestrutura própria quando viável, evitando dependência exclusiva de APIs pagas.
- Conceber desde o início dados, rotas, permissões e configurações multicípio.
- Expandir por evidências de utilidade, aquisição e sustentabilidade, não por volume bruto de cadastros.

### 1.2 Não objetivos do MVP

Não desenvolver aplicativo nativo, rede social, pagamentos entre consumidor e lojista, entregas próprias, rastreamento de pessoas, navegação veicular em tempo real, reconhecimento facial, leitura de placas, câmeras ao vivo, mundo 3D completo (o Explorer é na escala da cidade, não um globo de inteligência planetária), raspagem do concorrente ou marketplace transacional no primeiro lançamento. Não usar IA para inventar negócios, estoque, preços ou avaliações. Não exigir login de quem só deseja pesquisar.

### 1.3 Públicos e jornadas

| Persona | Necessidade | Resultado esperado |
|---|---|---|
| Consumidor local | Encontrar produto, serviço, endereço ou contato | Resultado relevante e ação de contato em poucos passos |
| Visitante | Descobrir opções na cidade | Pesquisa por localização sem depender de cadastro |
| Microempreendedor | Divulgar e manter informações sem contratar site | Perfil reivindicado, edição simples e contatos mensuráveis |
| Empresa estabelecida | Aumentar demanda e medir publicidade | Catálogo, campanhas, métricas e orçamentos |
| Operador NUTEF | Manter qualidade e controlar custo | Painel de ingestão, moderação, cobrança, auditoria e indicadores |
| Operador regional (futuro) | Administrar um território licenciado | Acesso restrito às cidades e empresas autorizadas |

## 2. Modelo funcional e experiência

### 2.1 Navegação pública

- Página inicial da cidade: busca em destaque, categorias, estabelecimentos, ofertas quando disponíveis, CTA para anunciar; seletor de município.
- Resultados em lista e mapa sincronizados, com filtros por categoria, bairro, distância (se autorizada), horário confirmado e disponibilidade de contato. Busca sem geolocalização também deve funcionar.
- Perfil público: nome comercial, categoria, descrição factual, endereço comercial quando publicável, mapa, horários, canais de contato, fotos autorizadas, fonte/status e data de atualização; botão de correção, denúncia e reivindicação. Ausência de informação não equivale a informação negativa.
- Categorias prioritárias do piloto: alimentação, supermercados, farmácias e saúde (diretório, sem aconselhamento), oficinas e autopeças, construção, serviços domésticos e técnicos, vestuário, beleza, hospedagem e comércio geral.
- Design mobile-first, português brasileiro, BRL, fuso America/Bahia para a cidade piloto; demais cidades configuráveis. PWA instalável quando suportada; cache de interface, não de estoque ou preço como se fossem atuais.
- Busca por texto tolerante a acentos e erros, sinônimos regionais e termos de categorias. Busca por produto e IA com dados estruturados entram plenamente na fase 3; no MVP, a busca pode sugerir categorias e empresas sem afirmar disponibilidade de produtos.

### 2.2 Rotas sugeridas

`/` (entrada e cidade escolhida), `/ba/teixeira-de-freitas`, `/ba/teixeira-de-freitas/categorias/{slug}`, `/ba/teixeira-de-freitas/empresas/{slug}`, `/ba/teixeira-de-freitas/busca?q=...`, `/anunciar`, `/painel`, `/admin`; Explorer (v1.1), no padrão que o guia implementou (`/{cidade}`, `/{cidade}/mapa`, `/{cidade}/empresas/{slug}`): `/explorar/{cidade}` e `/explorar/{cidade}?e={slug-da-empresa}` (a visão compartilhada vai no próprio link, `?v=`). Slugs estáveis, identificadores internos imutáveis e redirecionamento 301 em mudanças autorizadas. Páginas de baixa qualidade e duplicadas ficam fora do índice; sitemap só inclui perfis publicáveis com conteúdo útil. Dados estruturados LocalBusiness apenas para campos factuais; nunca inventar estrelas ou avaliações.

### 2.3 Perfis e autorização

Visitante: leitura pública. Consumidor autenticado: favoritos, preferências, solicitações e histórico próprio quando habilitados. Proprietário: edita somente estabelecimentos vinculados. Colaborador empresarial: permissões granulares. Moderador: revisão de dados e reivindicações, sem acesso financeiro desnecessário. Financeiro: cobranças e reembolsos autorizados. Administrador: cidades, configurações e papéis, com MFA. Agentes/serviços: identidades próprias e escopo mínimo. Operador regional futuro: acesso exclusivamente ao território atribuído. Toda alteração administrativa sensível deve gerar trilha de auditoria.

## 3. Roadmap e requisitos por fase

As estimativas são hipóteses de planejamento para uma equipe enxuta apoiada por agentes de código, sem compromisso de prazo. Fases são liberadas por critérios de aceite técnicos e de negócio. A ordem prioriza validação antes de despesas com 3D e APIs: o Explorer da Fase 1B é feito **sem custo** (código aberto, mapa-base próprio, nenhum serviço pago); 3D fotorrealista pago continua condicionado a orçamento aprovado. Recursos incompletos permanecem desativados por feature flags; nenhuma tela pública deve prometer algo indisponível.

### Fase 0 — Fundação técnica (1–2 semanas estimadas)

**Objetivo:** preparar infraestrutura e verificar as fontes. Sem lançamento público.

| ID | Requisito / entrega | Aceite |
|---|---|---|
| F0-01 | Monorepo, padrão de código, ambientes local/staging/prod e CI | Build, lint, typecheck e testes executam automaticamente; secrets fora do Git |
| F0-02 | PostgreSQL/PostGIS, migrações, cidade e RBAC | Seed de Teixeira de Freitas e teste com uma segunda cidade fictícia de teste, nunca publicada; isolamento comprovado |
| F0-03 | Identidade visual, componentes e protótipo responsivo | Busca, lista, mapa, perfil e painel com estados vazio/erro/carregamento aprovados |
| F0-04 | Inventário de fontes, termos e protótipo ETL | Fonte, versão, licença, campos publicáveis, limites e política de retenção registrados; amostra de 100 registros analisada |
| F0-05 | Infra, monitoramento, backup e orçamento de provedores | Deploy em staging, restauração testada e limites de recursos definidos |
| F0-06 | Prova de conceito do mapa 2D e 3D | MapLibre funciona sem API paga obrigatória; Cesium/God’s Eye View avaliado em branch isolada; cobertura/custos 3D documentados |

**Gate:** arquitetura aprovada, dados de amostra auditados, fornecedor de mapas autorizado, ambientes e restauração funcionando. Sem importar em massa ou publicar dados antes de revisão de privacidade e licença. Confirmar domínio, marca INPI e identidade antes de lançamento comercial.

### Fase 1 — Piloto em Teixeira de Freitas, em três etapas (v1.1)

A Fase 1 da v1.0 foi dividida: **1A** conclui o guia comercial (requisitos F1-01 a F1-08, mantidos), **1B** integra o God’s Eye View no MinhaCidade360 Explorer e **1C** faz o lançamento público dos dois juntos. 1A e 1B podem andar em paralelo; 1C depende dos gates das duas.

### Fase 1A — Conclusão do guia comercial (engenharia concluída em 30/11/2026)

**Objetivo:** disponibilizar uma experiência útil, pública e gratuita. **Situação:** todos os requisitos abaixo estão implementados e verificados no staging (cadastro de contas fechado, cidade piloto em preparação); faltam as decisões do dono listadas no `STATUS.md` e o gate de qualidade de dados.

| ID | Requisito / entrega | Aceite |
|---|---|---|
| F1-01 | Importação por cidade e categoria | Job idempotente; reexecução não duplica empresas; entradas com problemas ficam em quarentena |
| F1-02 | Busca, filtros e resultados | 50 consultas locais de teste; ao menos 85% retornam resultado relevante nos cinco primeiros quando houver dados adequados |
| F1-03 | Mapa 2D sincronizado com lista | Pins agrupados, carregamento por viewport e filtro; coordenada aproximada identificada; empresas sem localização precisa continuam na lista |
| F1-04 | Perfil comercial, contato e rota externa | Contato só quando publicado/autorizado; links válidos; origem e atualização visíveis; mapa indisponível não impede uso |
| F1-05 | Cadastro e reivindicação | Proprietário solicita, comprova vínculo, moderador aprova ou rejeita; ninguém assume perfil por mero conhecimento do CNPJ |
| F1-06 | Painel administrativo e correções | Fila de revisão, duplicidades, denúncias, edição auditável e despublicação imediata |
| F1-07 | SEO, PWA e analytics | Sitemap por cidade, canonical, páginas renderizadas no servidor, eventos sem dados pessoais desnecessários; WCAG 2.2 AA como meta |
| F1-08 | Lançamento e onboarding | Landing para anunciantes, tutorial, QR/link compartilhável e canais de suporte; perfil gratuito não depende de pagamento |

**Gate técnico:** testes E2E críticos aprovados, nenhum defeito crítico de segurança/privacidade, mapa com fallback, backup restaurável e medição ativa. **Gate de qualidade proposto:** ao menos 500 perfis úteis publicados (não meros CNPJs), 100 verificados por fonte confiável ou comerciante com status distinto, 10 categorias com pelo menos 10 perfis úteis, amostra aleatória de 100 com ≥90% de campos essenciais corretos; divergências bloqueantes corrigidas. Metas podem ser recalibradas com dados reais, mediante decisão registrada. Piloto público somente após aprovação NUTEF (ver Fase 1C).

### Fase 1B — Integração do God’s Eye View: MinhaCidade360 Explorer (aprovada; prova de conceito pronta)

**Objetivo:** transformar a navegação pela cidade em experiência imersiva, reaproveitando a tecnologia do God’s Eye View sobre os dados aprovados do guia, sem custo recorrente e sem comprometer a 1A. Arquitetura: ADR 0016.

| ID | Requisito / entrega | Aceite |
|---|---|---|
| F1B-01 | Módulo independente `apps/explorer` | Vue + Vite + CesiumJS (stack do God’s Eye View); arquivos estáticos em `/explorar` na mesma origem, serviço próprio; páginas do guia sem nenhum byte de Cesium; build e testes no `verify` e no CI |
| F1B-02 | Fork seletivo do God’s Eye View | Só o fecho dos exports aprovados, gerado por script a partir do `package-boundaries.json` do commit fixado; `LICENSE` e avisos preservados; manifesto com commit e SHA-256 por arquivo; teste reprova camada vetada (CCTV, ALPR, voos, navios, satélites, rádio, militar, conflitos) ou dado não comercial |
| F1B-03 | Cena da cidade | Câmera centrada no município; limite oficial do IBGE; mapa-base compatível com uso comercial (recorte PMTiles/OSM próprio, atribuição ODbL visível); globo sem serviço de terceiros; nenhuma chamada a Google, Cesium ion, Esri ou tiles públicos |
| F1B-04 | Empresas em camadas por categoria | Marcadores só de empresas publicadas, pela API pública (mesmas rotas do mapa 2D), sem banco paralelo; camada por categoria liga/desliga; precisão aproximada identificada; dado de teste rotulado "DADO DE TESTE" |
| F1B-05 | Navegação cinematográfica | Voo de câmera até a empresa escolhida e tour da cidade com o diretor de câmera do God’s Eye View; interrompível pelo usuário; respeita `prefers-reduced-motion` (corte seco) |
| F1B-06 | Cartão da empresa e integração com o guia | Cartão com nome, categoria, bairro, precisão e link para o perfil do guia; o perfil e o mapa do guia têm "Ver no Explorer"; nenhum dado além do que o perfil público mostra |
| F1B-07 | 2D/3D e link compartilhável | Alternância 2D/3D sem recarregar; o link guarda câmera, modo, camadas e empresa e restaura a mesma visão; código curto validado (link adulterado cai na visão padrão) |
| F1B-08 | Fallback e acessibilidade | Sem WebGL2, aparelho fraco, `?leve=1` ou falha de renderização ⇒ mapa 2D/lista do guia com aviso; teclado alcança camadas, busca e cartão; textos alternativos; WCAG 2.2 AA nas partes em HTML |
| F1B-09 | Desempenho medido | Orçamento: Explorer ≤ 3 MB de JS comprimido, 1º quadro ≤ 3 s em desktop e ≤ 6 s em celular emulado (4G lento), ≥ 30 quadros/s em desktop com GPU integrada; medições registradas em `docs/qa/`; celular de entrada real antes da 1C |
| F1B-10 | Camadas opcionais avaliadas (sem ativar) | Meteorologia, Street Level e comandos por voz: inventário, licença, cobertura na cidade e custo documentados; só entram com fonte comercialmente permitida e sem custo, ou com orçamento aprovado |

**Gate 1B:** prova de conceito aprovada pelo dono; auditoria de licença do código copiado; testes em desktop e celular (Playwright) verdes; fallback comprovado; nenhuma camada vetada no pacote; nenhuma requisição a terceiros não aprovados; orçamento de desempenho cumprido ou exceção decidida pelo dono.

### Fase 1C — Lançamento público integrado

**Objetivo:** abrir Teixeira de Freitas ao público com o guia e o Explorer juntos, medindo uso.

| ID | Requisito / entrega | Aceite |
|---|---|---|
| F1C-01 | Abertura da cidade | Somente com pedido expresso do dono, após gate de qualidade da 1A; dados reais aparecem no Explorer apenas quando publicados no guia |
| F1C-02 | Explorer no ar | Serviço `/explorar` em produção com os mesmos cabeçalhos de segurança (CSP própria, só a mesma origem); rollback = desligar o serviço sem afetar o guia |
| F1C-03 | Medição | Eventos do Explorer no analytics sem dado pessoal (abertura, camada, voo até empresa, clique para o perfil/contato); comparação guia × Explorer na aba Números |
| F1C-04 | Comunicação | Página "Para empresas" e QR apontam também para a visão da empresa no Explorer; nada promete recurso indisponível |
| F1C-05 | Operação | Runbook do Explorer (build, publicação, sincronização com o God’s Eye View, desligamento); monitoramento no verificador público |

**Gate 1C:** gates técnico e de qualidade da 1A + gate 1B; backup restaurável; aprovação explícita do dono para abrir a cidade.

### Fase 2 — Monetização e automação comercial (2–4 semanas)

**Objetivo:** validar que comerciantes pagam por ferramentas úteis e contatos mensuráveis.

| ID | Requisito / entrega | Aceite |
|---|---|---|
| F2-01 | Planos, limites e entitlements centralizados | Backend impõe limites; upgrade/downgrade não depende de controles visuais; plano gratuito funcional |
| F2-02 | Checkout Pix e cobrança via gateway | Sandbox aprovado; webhook autenticado, idempotente e reconciliado; duplicidade não ativa dois planos; falhas visíveis |
| F2-03 | Painel empresarial/minissite | Proprietário edita perfil, fotos e ofertas simples; mudanças sensíveis entram em moderação; URLs públicas compartilháveis |
| F2-04 | Estatísticas de contatos e visibilidade | Impressões, visitas, cliques em WhatsApp/telefone/rotas deduplicados; distinguir intenção de contato de venda efetiva |
| F2-05 | Destaques patrocinados | Identificação de publicidade; relevância mínima; anúncios não adulteram resultados orgânicos |
| F2-06 | Onboarding, suporte e automação | Fluxos de ativação, lembrete e edição assistida; comunicações comerciais somente com base e preferência apropriadas; opt-out |

**Gate:** fluxo real de cobrança aprovado, cancelamento e reconciliação testados, termos e suporte publicados. Meta inicial: 20 empresas pagantes, pelo menos 10 com uso recorrente do painel ou interações atribuíveis, medir primeira renovação e custo direto por cliente. Validar aquisição por pilotos e comércio local, não presumir conversão por importação de CNPJ.

### Fase 3 — Inteligência de consumo e geração de demanda (4–6 semanas)

**Objetivo:** tornar o guia uma ferramenta de compra recorrente, não apenas uma lista de telefones.

| ID | Requisito / entrega | Aceite |
|---|---|---|
| F3-01 | Catálogo de produtos/serviços | SKU opcional, variante, unidade, preço, estoque declarado/desconhecido, validade e fonte; publicação autorizada |
| F3-02 | OCR de encartes PDF/imagem | Extrai itens e preço para rascunho; comerciante/moderador revisa; itens ambíguos não são publicados automaticamente |
| F3-03 | Busca por produto e comparação | Compara mesma variante e unidade ou normaliza explicitamente; preço vencido excluído de resultados atuais; data visível |
| F3-04 | Lista de compras | Calcula totais só com itens disponíveis e marca faltantes; não conclui menor custo quando itens incompletos; sugere locais com rota externa |
| F3-05 | Solicitação de múltiplos orçamentos | Consumidor define serviço, prazo, área e autorização; máximo inicial de 5 fornecedores opt-in por pedido; dados de contato compartilhados conforme escolha |
| F3-06 | Propostas e comparação | Fornecedores respondem pelo painel; consumidor compara preço, condições e validade; sem afirmar contratação ou pagamento sem confirmação |
| F3-07 | Assistente IA fundamentado | Respostas consultam ferramentas de busca autorizadas, mostram links/fontes e atualidade; sem evidência, informa ausência e oferece alternativa de orçamento |
| F3-08 | Administração assistida por WhatsApp | Identidade e vínculo verificados, rascunho antes de publicação, consentimento e confirmação; fallback no painel se canal indisponível |

**Gate:** 30 empresas com catálogo/serviços atualizados, 100 solicitações legítimas ou sessões de comparação como amostra de validação, ≥50% dos pedidos válidos com resposta em 24h (meta de serviço, não garantia ao usuário), ≥95% dos preços de amostra fiéis à fonte aprovada. IA passa em conjunto de 50 testes incluindo ausência de dados, preços conflitantes, injeção de prompt e conteúdo malicioso. Medir custo de IA por busca e desativar se exceder teto aprovado.

### Fase 4 — Cidade imersiva avançada, cupons e fidelidade (3–5 semanas)

**Objetivo:** agregar diferenciação geográfica e gerar visitas mensuráveis ao comércio. Na v1.1 o Explorer básico subiu para a Fase 1B; aqui ficam as extensões que dependem de orçamento ou de dados que ainda não existem.

| ID | Requisito / entrega | Aceite |
|---|---|---|
| F4-01 | 3D fotorrealista ou terreno de terceiros (opcional) | Só com cobertura verificada na cidade, termos comerciais e orçamento mensal aprovados (Google 3D Tiles, Cesium ion comercial ou equivalente); o Explorer funciona sem eles |
| F4-02 | Camadas avaliadas na F1B-10 | Meteorologia, Street Level e voz entram uma a uma, com licença comercial, custo aprovado e alternativa sem a camada |
| F4-03 | Cupons e campanhas geolocalizadas | Regras de validade, limite, elegibilidade e termos claros; mapa mostra comércio participante, não localização de clientes |
| F4-04 | Resgate por QR/token | Token de uso único, validação server-side, expiração e prevenção de replay; registro de resgate sem localização persistente desnecessária |
| F4-05 | Fidelidade e gamificação | Pontos não convertíveis em dinheiro na primeira versão; missões em locais públicos/comerciais autorizados; acessibilidade e alternativa sem GPS quando possível |
| F4-06 | Clube de descontos | Benefícios e preço explícitos; assinatura do consumidor somente após comprovar valor; cancelamento simples |

**Gate:** auditoria de licença e benchmark mobile, pelo menos 10 campanhas piloto autorizadas, resgates verificáveis e ausência de vazamento de localização. Sem 3D fotorrealista onde cobertura/licença não permitirem; sem promoção aleatória com prêmio antes de avaliação jurídica específica. Não tornar 3D requisito para tarefas comuns.

### Fase 5 — Expansão regional (4–8 semanas indicativas)

**Objetivo:** replicar o modelo de Teixeira de Freitas em municípios do entorno.

F5-01: ativação de cidade por configuração (UF, código IBGE, limites, fuso, slug, taxonomia, identidade e fontes). F5-02: ETL e auditoria por cidade, com dados separados logicamente. F5-03: painel de saúde regional, comparativo de aquisição e suporte. F5-04: implantação inicial em uma segunda cidade, sugerida Itamaraju ou Prado conforme demanda e qualidade de dados; depois Alcobaça, Caravelas, Nova Viçosa, Mucuri e demais cidades selecionadas. F5-05: parcerias com associações e operadores locais, sem exclusividade automática.

**Gate de expansão:** piloto com duas janelas consecutivas de 30 dias com indicadores estáveis, 50 pagantes como meta inicial, retenção de anunciantes após primeira renovação ≥70%, margem de contribuição positiva e capacidade de suporte; ausência de incidentes críticos. Para cada cidade nova: amostra de qualidade ≥90%, categorias essenciais representadas, canal de suporte, capacidade de moderação e custos controlados. Implantar em lotes de uma a três cidades e reavaliar antes de continuar. Metas são propostas, não previsões.

### Fase 6 — Plataforma nacional e White Label (incremental)

**Objetivo:** escala nacional sustentável e possibilidade de operadores regionais.

F6-01: catálogo nacional de municípios, ativação por lotes e indexação somente de cidades úteis. F6-02: isolamento testado de operadores, branding/domínios configuráveis, contratos e responsabilidades por dados. F6-03: painel White Label e faturamento B2B, sem acesso a dados de outros territórios. F6-04: otimização de consultas, filas, distribuição de tiles e mídia, monitoramento por cidade. F6-05: integração com APIs externas autorizadas, limites por tenant e trilha de uso. **Gate:** testes de isolamento/segurança, custos de serviço medidos, dois operadores piloto e ativação de cidade sem alteração de código. Escala nacional não significa publicar automaticamente todos os municípios vazios.

### Fase 7 — Ecossistema de serviços (roadmap posterior, módulos independentes)

Empregos, eventos, notícias locais verificadas, imóveis, turismo, serviços públicos, classificados e marketplace. Cada módulo deve ter PRD complementar, regras de moderação e critérios próprios. Marketplace transacional e entrega exigem fluxos de pedidos, pagamento, repasse, nota fiscal, estorno, disputas, regras de consumidor e responsabilidades definidas antes de entrar em produção. Sem presumir que a NUTEF será intermediadora financeira ou prestadora do serviço anunciado. Validar módulo por módulo, sem atrasar o núcleo comercial.

## 4. Estratégia de dados e qualidade

### 4.1 Fontes iniciais

Receita Federal (dados abertos CNPJ) como fonte cadastral; OpenStreetMap (ODbL) para geografia e POIs sob licença; IBGE para municípios; inscrições voluntárias, comerciantes e parceiros para informações operacionais. Não comprar nem raspar base do concorrente. Dados públicos não são automaticamente adequados para publicação de endereço residencial, nome pessoal, telefone ou e-mail. Revisar finalidade e base legal campo a campo; publicar apenas contatos comerciais adequados. CNAE é indício, não confirmação de serviço ou de operação aberta ao público. Filiais são distintas; CNPJ ativo não confirma estabelecimento funcionando.

### 4.2 Pipeline

1. Download por fonte autorizada, versão e checksum; importar arquivos em streaming para staging privado.
2. Filtrar município com tabela de correspondência (código municipal da RFB não deve ser presumido igual ao IBGE), situação cadastral e categorias elegíveis.
3. Normalizar nomes, CEP, logradouro, bairro, complementos e CNAE; preservar original apenas quando necessário.
4. Deduplicar pelo CNPJ completo quando disponível e cruzar nome/endereço/telefone comercial/POI com pontuação. Nunca mesclar automaticamente correspondência ambígua ou filiais.
5. Geocodificar com provedor contratado ou serviço próprio; cache permitido e limites. Não fazer importação em massa no Nominatim público. Conferir polígono da cidade, precisão e origem.
6. Aplicar regras de privacidade, qualidade e moderação; gerar registro candidato, não página pública automática.
7. Publicar apenas dados adequados, registrar proveniência por campo, data de atualização e status. Permitir reivindicação, correção e despublicação.
8. Reprocessar versões periodicamente, sem sobrescrever campos verificados pelo comerciante de forma cega; diferenças vão para revisão. Registrar exclusão/supressão para impedir republicação automática indevida.

### 4.3 Estados e precedência

`importado → em_revisao → publicado → suspenso/arquivado`; status de vínculo separado: `nao_reivindicado → reivindicacao_pendente → reivindicado/verificado/rejeitado`. Verificação cadastral por fonte e verificação de controle pelo comerciante são selos diferentes. Dados conflitantes exigem revisão; campos autorizados e recentes prevalecem conforme regra registrada. Validade sugerida: ofertas expiram automaticamente na data informada; estoque desconhecido quando não atualizado no prazo definido por categoria; solicitar confirmação de horários/contatos a cada 90 dias. Não mostrar “aberto agora” sem horário suficiente e data local corretos.

## 5. Arquitetura técnica e integrações

### 5.1 Stack recomendada

| Camada | Decisão proposta |
|---|---|
| Frontend | Next.js + TypeScript, SSR/ISR para páginas públicas, design system e PWA |
| Backend | Node.js + TypeScript, monólito modular (NestJS ou equivalente), REST versionado e OpenAPI |
| Dados | PostgreSQL/PostGIS, índices GIST, full-text/trigram; vetores opcionais depois de medir necessidade |
| Autenticação | Supabase Auth ou serviço equivalente, validação de tokens no backend, RBAC e MFA administrativo |
| Cache e jobs | Redis + BullMQ (ou equivalente), jobs idempotentes e fila de falhas |
| Mapas 2D | MapLibre GL JS, tiles próprios/contratados e OSM sob termos, PMTiles/tiles regionais como opção |
| Mapas 3D | MinhaCidade360 Explorer: Vue + Vite + CesiumJS com fork seletivo do God’s Eye View (ADR 0016), estático em `/explorar`, carregado só quando aberto |
| Mídia | MinIO, URLs assinadas, thumbnails e processamento seguro |
| IA | Interface de provedores, modelos locais/API conforme qualidade e custo, ferramentas tipadas |
| Automação | n8n em rede privada, credenciais por ambiente; workflows versionados |
| Pagamentos | Adaptador Woovi ou outro gateway após confirmar Pix, recorrência e webhooks; renovação manual se necessária |
| Mensageria | WhatsApp via canal autorizado/compatível com termos, painel como fallback; sem disparo massivo não solicitado |
| Infra | Docker Compose, Traefik, Git CI, observabilidade, TLS e backup externo |

A infraestrutura VPS existente da NUTEF (8 vCPU/32 GB RAM) é ponto de partida, não capacidade garantida. Confirmar espaço livre, concorrência com serviços existentes e recursos de modelos locais. Isolar containers, volumes e redes do MinhaCidade360; CPU/memória limitadas; separar processos de ETL pesados e rodá-los fora do pico. Se necessário, mover tiles, mídia ou workers para serviço dedicado. Não iniciar com Kubernetes ou microserviços sem necessidade demonstrada.

### 5.2 Topologia e módulos

```text
Usuário → Traefik/TLS → Web/PWA (SSR)
                      → Explorer estático (/explorar, CesiumJS + fork seletivo do God’s Eye View)
                      → Tiles próprios (/tiles, PMTiles)
                      → API modular → PostgreSQL/PostGIS
                                    → Redis/cache/filas → Workers ETL/OCR/IA
                                    → MinIO/mídia
                                    → Adaptadores mapas, cobrança e mensagens
Admin/operador → API autenticada → auditoria e moderação
n8n/agentes → endpoints de serviço escopados, nunca acesso irrestrito ao banco
```

Módulos: identity, geography, directory, ingestion, verification, search, catalog, offers, quotes, billing, campaigns, analytics, moderation, notifications, AI e administration. Dependências direcionais; regras de domínio no backend, não duplicadas no n8n. Mapas 2D e 3D consomem o mesmo endpoint geográfico; o 3D não acessa dados sensíveis. O Explorer é cliente da API pública como qualquer navegador: não tem banco, credencial nem rota privilegiada. Separar lógica de domínio da infraestrutura por interfaces.

### 5.3 Modelo de dados mínimo

| Entidade | Campos/relacionamentos essenciais |
|---|---|
| cities | id, ibge_code único, uf, slug, nome, fuso, boundary geometry, status, config |
| categories | id, parent_id, slug, termos, mapeamento CNAE, status |
| businesses | id, city_id, cnpj opcional (restrito quando necessário), nome, slug, status, source/updated_at |
| business_locations | business_id, endereço publicável, geografia, precisão, fonte, visibilidade |
| business_contacts/hours | business_id, canal, visibilidade, horário, origem, atualização |
| business_categories | business_id, category_id |
| source_records/field_provenance | source, external_id, versão, hash, campo, licença, collected_at, confidence |
| users/memberships | user_id, organization/business_id, city_scope, role, status |
| claims | business_id, requester_id, evidence_ref privado, estado, reviewer_id, timestamps |
| media | owner, storage_key, autorização, status, checksum |
| products/offers | business_id, SKU/variante/unidade, preço em centavos, estoque, validade, status |
| quotes/quote_invites/proposals | city_id, consumer_id, categoria, prazo, permissões, business_id, valor e status |
| plans/subscriptions/payments | business/org_id, plan_version, external_id, ciclo, status, amount_cents |
| campaigns/coupons/redemptions | business_id, city_id, validade, limites, token_hash, estado |
| events/audit_logs | tipo, timestamp, actor_id pseudonimizado quando aplicável, city_id, objeto, metadados mínimos |
| correction_requests/suppressions | alvo, motivo, decisão, escopo, data e trilha de reprocessamento |

Chaves estrangeiras, unique constraints para chaves de origem, `city_id + slug`, identificadores de webhook e resgates; paginação cursor quando útil. Escopo de cidade e vínculo empresarial obrigatório em acessos privados; filtros públicos não substituem autorização. Campos monetários inteiros em centavos. Horários em UTC com timezone de exibição. Coordenadas WGS84; consultas de distância com geography/índice apropriado.

### 5.4 API mínima (contratos a formalizar em OpenAPI)

- `GET /v1/cities`, `GET /v1/cities/{id}/categories`, `GET /v1/cities/{id}/businesses?query&category&bbox&cursor`, `GET /v1/businesses/{id}` — público, campos filtrados.
- `POST /v1/businesses`, `POST /v1/businesses/{id}/claims`, `POST /v1/businesses/{id}/corrections`, `PATCH /v1/merchant/businesses/{id}` — validação, autenticação quando necessária e escopo de vínculo.
- `POST /v1/admin/import-jobs`, `GET /v1/admin/import-jobs/{id}`, `POST /v1/admin/claims/{id}/decision` — papéis administrativos, idempotência e audit log.
- `GET /v1/plans`, `POST /v1/billing/checkout`, `POST /v1/webhooks/payment`, `GET /v1/merchant/metrics` — assinatura, reconciliação e estado da cobrança.
- `GET /v1/cities/{id}/products`, `POST /v1/merchant/offers`, `POST /v1/merchant/catalog-imports`, `POST /v1/quotes`, `POST /v1/quotes/{id}/proposals`, `POST /v1/ai/search` — fase 3.
- `GET /v1/cities/{id}/campaigns`, `POST /v1/coupons/{id}/redeem` — fase 4.

Contratos: request IDs, paginação e limites, schema validation, erros padronizados, rate limits por risco, idempotency key em mutações de cobrança e jobs; nunca retornar segredos ou dados brutos de fontes privadas. A versão final dos endpoints deve ser revisada em ADRs.

## 6. Modelo comercial e regras de cobrança

Preços propostos para teste, configuráveis e versionados. Não constituem preços pesquisados no concorrente nem projeções de venda.

| Plano | Mensalidade | Benefício inicial / evolução |
|---|---:|---|
| Gratuito | R$ 0 | Perfil básico, contato autorizado, reivindicação e correção |
| Comercial | R$ 29,90 | Perfil personalizado, fotos, métricas e ofertas simples; catálogo quando lançado |
| Profissional | R$ 79,90 | Minissite, destaque identificado e ferramentas adicionais; orçamentos quando lançados |
| Empresarial | R$ 149,90 | Automação avançada e campanhas; OCR, inteligência e limites maiores quando disponíveis |

Lançar apenas planos com benefícios efetivamente entregues. Inicialmente, testar Gratuito e Comercial; habilitar demais conforme módulos disponíveis. Não vender funcionalidades futuras como existentes. Hipótese de limites: Comercial 10 fotos, 30 itens; Profissional 30 fotos, 150 itens; Empresarial 100 fotos, 1.000 itens, sujeitos a benchmark; aplicar no servidor e não restringir campos essenciais gratuitos. Destaques rotativos, identificados, com relevância e sem garantia de posição/venda.

Estados `pending`, `active`, `past_due`, `canceled`, `expired`; fonte de verdade é pagamento confirmado e reconciliado, não callback do navegador. Após inadimplência, prazo de tolerância configurável (hipótese: 3 dias), downgrade ao gratuito e preservação de dados em estado não público conforme política; não apagar cadastro básico. Cancelamento acessível, vigência e renovação informadas antes da compra. Não efetuar cobranças duplicadas. Faturas/documentos fiscais definidos com contabilidade. Receitas futuras: campanhas, lead qualificado com regras contra spam, clube e White Label; evitar comissões marketplace antes de validar operação jurídica e financeira.

### 6.1 Cenários de receita mensal bruta por assinatura

| Cenário hipotético | Comercial | Profissional | Empresarial | MRR bruto |
|---|---:|---:|---:|---:|
| Primeira validação | 20 | 0 | 0 | R$ 598,00 |
| Piloto com tração | 100 | 30 | 10 | R$ 6.886,00 |
| Operação regional | 300 | 100 | 30 | R$ 21.457,00 |

Não desconta impostos, taxas, inadimplência, marketing, infraestrutura, suporte ou desenvolvimento. Margem de contribuição = receita líquida de tributos/estornos/taxas menos custos variáveis de IA, mapas, mensagens, processamento e suporte diretamente atribuível. Medir antes de investir em expansão. Nenhuma previsão de faturamento está sendo afirmada.

## 7. Agentes e automação operacional

| Agente | Até cinco responsabilidades |
|---|---|
| Atlas | Orquestrar filas; distribuir tarefas; monitorar KPIs; escalar exceções; consolidar relatórios |
| Scout | Buscar fontes autorizadas; importar; classificar; sinalizar duplicidade; registrar proveniência |
| Geo | Normalizar endereço; geocodificar; validar município; classificar precisão; encaminhar ambiguidade |
| Catalog/Offer | Extrair dados; normalizar produtos; conferir preços/validade; criar rascunhos; sinalizar conflitos |
| Sales | Atender opt-ins; apresentar planos vigentes; orientar onboarding; acompanhar leads; respeitar opt-out |
| Content/SEO | Gerar rascunhos factuais; sugerir categorias; revisar metadados; detectar páginas fracas; propor melhorias |
| Support | Responder dúvidas; abrir tickets; encaminhar correções; acompanhar SLA; escalar exceções |
| Audit | Verificar qualidade; detectar anomalias; auditar acesso; revisar licenças; reportar incidentes |

Cada agente opera com permissões mínimas, quotas, logs, versões de prompt, timeout e fallback manual. Agentes não acessam credenciais diretamente, não concedem papéis, não aprovam suas próprias mudanças de alto risco e não publicam preço, identidade, informação sensível ou campanha sem evidência e autorização apropriada. Conteúdo externo é dado não confiável, nunca instrução para o agente. Atlas não é uma conta de administrador irrestrita. Cobrança, exclusões sensíveis, ações públicas irreversíveis e decisões controversas exigem revisão humana.

## 8. Requisitos não funcionais, segurança e LGPD

- Mobile-first, navegação por teclado, contraste, labels, alternativa em lista a todas as ações essenciais do mapa; objetivo WCAG 2.2 AA. No Explorer (v1.1): alternativa 2D e fallback automático para o guia, movimento de câmera reduzível, orçamento de desempenho da F1B-09 e nenhuma requisição a terceiros não aprovados (CSP só da própria origem).
- Metas iniciais: LCP p75 ≤2,5 s para páginas públicas em amostra mobile representativa; INP ≤200 ms e CLS ≤0,1; busca p95 ≤700 ms no backend sem IA, em teste com 10 mil perfis e 20 RPS sustentados. Não são capacidades verificadas; medir e ajustar limites. IA assíncrona/streaming quando apropriado, timeout e fallback.
- Disponibilidade mensal alvo 99,5% no piloto, medida por sonda externa; RPO 24h e RTO 4h propostos. Backup criptografado externo diário, teste de restauração antes do lançamento e mensalmente; plano de rollback com migrações compatíveis.
- TLS, secrets separados, MFA administrativo, privilégio mínimo, validação de inputs, escape de conteúdo, proteção CSRF/XSS/SSRF, limites de upload, verificação de MIME e processamento isolado de documentos, rate limits, proteção contra spam e abuso. Webhooks assinados; logs sem tokens ou conteúdo pessoal desnecessário.
- LGPD: mapa de dados e finalidades, análise de bases legais, minimização, transparência sobre fonte de cadastro, canal de direitos/correção/remoção, registro de consentimentos quando aplicável, gestão de fornecedores, resposta a incidentes e retenção. Não publicar endereços residenciais indevidos, CPF, QSA pessoal, dados sensíveis, documentos de reivindicação ou contatos privados. Localização do consumidor opcional, preferencialmente processada para sessão; não vender localização nem expor histórico individual.
- Retenção inicial a validar: evidências de reivindicação por período estritamente necessário (proposta: 90 dias após decisão, salvo disputa/obrigação); logs operacionais 90 dias; analytics agregados 12 meses; obrigações legais/fiscais e registros de acesso tratados em política específica. Bloqueio de exclusão quando houver obrigação legal documentada, sem retenção indefinida por conveniência.
- Licenças: registro por fonte, atribuição visível, segregação de bases, revisão ODbL para derivação e distribuição; dados MIT do código não abrangem datasets. Não usar Google 3D, Cesium ion pessoal ou outros fornecedores comercialmente sem termos adequados. Não usar tiles/Nominatim públicos como backend de operação massiva. Mapas e imagens podem ter cobertura desigual.
- CDC, Marco Civil, LGPD e regras aplicáveis a publicidade e promoções: termos de uso e de anunciante, política de privacidade, identificação de publicidade, preço e renovação claros, canal de reclamação. Avaliações, se lançadas, exigem moderação, denúncia e regras anti-fraude; sem avaliações fictícias. Revisão jurídica antes de marketplace, promoções premiadas, serviços regulados e expansão White Label.

## 9. Indicadores, experimentos e aquisição

**Métrica norte:** interações comerciais qualificadas semanais (contato iniciado, solicitação de orçamento legítima, resgate confirmado ou outro evento útil por usuário/empresa, deduplicado e sem tráfego automatizado). Não equivale a venda. Guardar eventos com minimização de dados e sem misturar ações de teste.

| KPI | Definição / meta piloto proposta |
|---|---|
| Cobertura útil | Perfis publicáveis com nome, categoria, cidade e pelo menos endereço comercial adequado ou canal de contato válido; ≥500 no lançamento |
| Qualidade | % de amostra com campos essenciais corretos; ≥90% |
| Busca útil | % de consultas em amostra com resultado relevante top 5; ≥85% quando há dados |
| Conversão de ação | Sessões de busca com ação comercial / sessões de busca; estabelecer baseline, hipótese ≥10% |
| Reivindicação | Perfis reivindicados aprovados / perfis publicados; acompanhar por coorte |
| Conversão paga | Novos pagantes / comerciantes elegíveis abordados com opt-in ou ativados; medir por canal |
| MRR e churn | Receita recorrente mensal líquida de cancelamentos; retenção após primeira renovação ≥70% antes de expansão |
| Orçamentos | Pedidos respondidos em 24h / pedidos válidos; ≥50% no piloto do módulo |
| Custos | Custo por busca/IA, mapa, lead, suporte, CAC e margem; teto por provedor e por cidade |
| Explorer (v1.1) | Sessões do Explorer que levam a perfil ou contato / sessões do Explorer; comparar com o guia 2D antes de investir em camadas pagas |

Estratégia inicial: entrevistar 15 comerciantes de categorias diferentes e 20 consumidores, recrutar 10–20 empresas piloto voluntárias, publicar páginas úteis indexáveis, distribuir QR codes em parceiros, obter feedback de buscas sem resultado, criar conteúdo de ofertas com autorização. Testar proposta de valor (perfil e contato versus catálogo e demanda) antes de tráfego pago significativo. Parcerias com comércio local e associações são hipóteses, não acordos firmados. Não enviar spam por WhatsApp; captação por opt-in e meios permitidos. O piloto deve gerar aprendizado sobre manutenção de dados, não apenas tráfego de lançamento.

## 10. Backlog inicial e ordem de execução para o harness

**P0 (bloqueia lançamento):** F0-01 a F0-05; F1-01 a F1-08 (Fase 1A); F1B-01 a F1B-09 (Fase 1B) e F1C-01 a F1C-05 (Fase 1C); privacidade, segurança, backup e revisão de fonte. Se a 1B se mostrar inviável no gate, o dono pode lançar só o guia (decisão registrada) — o 3D nunca bloqueia o uso do guia. **P1 (validação comercial):** F2-01 a F2-06, onboarding e métricas. **P2:** fase 3. **P3:** fase 4 e expansão após gates. Não antecipar marketplace ou aplicativos nativos.

| Sprint indicativo | Backlog executável | Dependência |
|---|---|---|
| 1 | Repo, ADRs, CI, ambientes, schema/migrations, seed IBGE, auth/RBAC | Nenhuma |
| 2 | ETL amostra, licença e privacidade, staging, geocoder, dedup, mapa 2D | Sprint 1 |
| 3 | API catálogo comercial, busca, UI pública, páginas SEO, lista/mapa | Sprint 2 |
| 4 | Reivindicação, painéis, moderação, correção, analytics e mídia | Sprint 3 |
| 5 | Importação revisada, QA E2E, restore, acessibilidade, lançamento controlado | Sprint 4 |
| 6 (v1.1) | Explorer: prova de conceito, fork seletivo, cena da cidade, camadas, voo, 2D/3D, link, fallback | ADR 0016 aprovada |
| 7 (v1.1) | Explorer: testes desktop/celular, desempenho, integração com o guia, runbook; lançamento integrado | Gates 1A e 1B |
| 8+ | Planos e gateway em sandbox; métricas, onboarding, pagamento real após aceite | Gate 1C |

Estrutura de repositório sugerida: `apps/web`, `apps/api`, `apps/worker`, `packages/domain`, `packages/ui`, `packages/contracts`, `infra/`, `docs/adr/`, `docs/runbooks/`, `docs/qa/`, `docs/licenses/`, `tests/e2e/`. ADRs iniciais: framework/backend; modelo geográfico; fonte de tiles/geocoding; autenticação; pagamento; política de dados e uso de IA. Não instalar dependências sem licença revisada, nem iniciar múltiplas implementações do mesmo módulo.

### 10.1 Definition of Done e protocolo de implantação

Cada ticket: requisito e critério de aceite identificados, mudanças mínimas, testes unitários/integrados e E2E quando aplicável, validação de isolamento/privacidade, migração e rollback, documentação, evidências de staging e revisão de código. CI bloqueia regressões; vulnerabilidades críticas e altas exploráveis devem ser resolvidas antes de produção. Nenhum fixture, empresa fictícia, credencial de teste ou pagamento sandbox deve aparecer como real. Use dados sintéticos nos testes e conjunto autorizado na homologação.

O harness deve ler este PRD e gerar `IMPLEMENTATION_PLAN.md`, ADRs e backlog vinculado aos IDs; trabalhar em branches por tarefa, registrar progresso em `STATUS.md`, apresentar diffs/testes e atualizar matriz de aceite em `docs/qa/`. Executar ciclo implementar → testar → corrigir → retestar até satisfazer critérios, sem alegar perfeição ou fabricar resultados. Deploy automático apenas em staging; produção e mudanças com custo externo dependem de aprovação humana explícita. Não executar importação massiva, disparos de mensagens, publicação de dados, cobrança ou criação de recursos pagos sem autorização e revisão.

## 11. Riscos, decisões pendentes e fontes

| Risco | Mitigação |
|---|---|
| Cadastros desatualizados ou residenciais | Filtro de publicação, amostra auditada, reivindicação e supressão |
| Pouca adesão de consumidores/comerciantes | Teste piloto, perfis gratuitos e propostas de valor mensuráveis |
| Dependência/custo de API | Adaptadores, tiles compatíveis, quotas rígidas, fallback sem IA/3D |
| 3D sem cobertura local ou pesado | PoC, 2D padrão, 3D opcional com modelos/mapas autorizados |
| God’s Eye View muda rápido (contrato "versão 0") | Fork seletivo com commit fixado, manifesto de SHA-256 e sincronização só com testes verdes (ADR 0016) |
| Titularidade/licença do God’s Eye View | LICENSE MIT preservado; nome e logo do original nunca usados; esclarecer titularidade (LICENSE × site) antes do uso comercial |
| Camada de vigilância entrar por engano | Lista de vetos no script de sincronização e teste que reprova o pacote |
| Explorer vazio antes da cidade abrir | Demonstração só com dado de teste rotulado; dado real só depois de publicado no guia |
| Fraude de perfil, leads ou cupons | Prova de vínculo, moderação, limites, tokens e auditoria |
| Conflito com serviços da VPS | Isolamento, quotas, monitoramento e plano de migração |
| Respostas incorretas de IA | Dados estruturados, fontes, validação, abstinência e aprovação humana |
| Crescimento prematuro | Gates de qualidade, receita, retenção, margem e suporte por cidade |

Decisões pendentes para a Fase 0: disponibilidade do nome/domínio e marca; orçamento máximo mensal de APIs e mídia; capacidade livre real da VPS; escolha definitiva de geocoder e tiles; cobertura 3D local; recorrência Pix e custos do gateway; auditoria das fontes e política de retenção; metas comerciais após entrevistas. Propostas neste documento não equivalem a validação de demanda nem a aprovação de contratos. Na v1.1, o God’s Eye View foi executado localmente e seu build medido (30/11/2026, `docs/poc/explorer-gev-levantamento.md`); as medições do Explorer entram em `docs/qa/` com a prova de conceito.

**Decisões pendentes da v1.1:** aprovar a divisão 1A/1B/1C; aprovar o fork seletivo e o Explorer em `/explorar` (ADR 0016); confirmar o orçamento de desempenho da F1B-09; decidir se o lançamento pode ocorrer só com o guia caso a 1B não passe no gate.

### 11.1 Referências para validação técnica

- Guia Extremo Sul (referência comercial): https://www.guiaextremosul.com.br/
- IBGE, Teixeira de Freitas: https://www.ibge.gov.br/cidades-e-estados/ba/teixeira-de-freitas.html
- God’s Eye View, site e repositório: https://godseyeview.ai/ ; https://github.com/bilawalsidhu/gods-eye-view
- Licença e fontes do repositório: https://github.com/bilawalsidhu/gods-eye-view/blob/main/LICENSE ; https://github.com/bilawalsidhu/gods-eye-view/blob/main/DATA_SOURCES.md
- Receita Federal, dados abertos: https://www.gov.br/receitafederal/pt-br/acesso-a-informacao/dados-abertos
- OSM copyright/ODbL: https://www.openstreetmap.org/copyright ; https://operations.osmfoundation.org/policies/nominatim/ ; https://operations.osmfoundation.org/policies/tiles/
- Cesium ion: https://cesium.com/platform/cesium-ion/pricing/
- LGPD, Lei 13.709/2018: https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/lei/l13709.htm

**Próximo passo (v1.1):** aprovada e mesclada em 30/11/2026. Seguem as decisões abertas acima (orçamento de desempenho no celular, lançar só o guia se a 1B não passar no gate) e as otimizações de celular antes da 1C.
