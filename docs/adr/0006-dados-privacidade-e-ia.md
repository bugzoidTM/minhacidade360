# ADR 0006 — Dados, privacidade e uso de IA

**Estado:** Aceita pela engenharia, **com revisão jurídica pendente** (28/11/2026) · **Requisitos:** F0-04, §4 e §8 do PRD

## Contexto

O guia nasce de dados públicos (CNPJ/Receita, OSM, IBGE). "Dados públicos não são automaticamente adequados
para publicação" (PRD §4.1): razão social de MEI é o nome da pessoa **com o CPF de 11 dígitos**, endereço de
MEI costuma ser residencial, telefone e e-mail do cadastro costumam ser do contador.

## Decisão

1. **O ETL produz CANDIDATOS, nunca páginas.** Todo registro nasce `importado` → `em_revisao` → `publicado` e
   a publicação é recusada pelo banco se a cidade não for pública/não-teste, sem categoria ou suprimido.
2. **Minimização:** telefone e e-mail do cadastro **não entram** na saída do ETL (só se "havia"); linhas
   descartadas só são **contadas**, não guardadas; amostras de auditoria usam CNPJ mascarado.
3. **Política de publicação campo a campo** (`packages/domain/src/publication.ts`, documentada em
   `docs/privacy/politica-de-publicacao.md`): situação ≠ ativa não é elegível; MEI/EI/CPF-na-razão-social ⇒
   nome só pelo **nome fantasia** e **endereço não publicável**; sem nome publicável ⇒ **quarentena**.
4. **Proveniência por campo** (`field_provenance`: fonte, licença, coletado em, confiança, verificado pelo
   comerciante) e **supressão** (`suppressions`) que impede republicar o que foi removido.
5. **Selos distintos:** conferência na fonte ≠ controle comprovado pelo comerciante (`claim_status`).
6. **Direitos do titular** (LGPD): correção, denúncia e remoção chegam na F1 (F1-05/06); o esquema já guarda
   supressão e trilha de auditoria.
7. **IA fora da F0/F1.** Quando entrar (F3): só sobre dados estruturados com ferramentas tipadas, sempre
   citando fonte e atualidade; **sem evidência, diz que não sabe**; conteúdo externo é **dado, não instrução**;
   nunca inventa negócio, estoque, preço ou avaliação; ações irreversíveis exigem revisão humana.
   Classificações de texto passam pelo Jev (skill `jevproxy`) conforme a regra do El-OS.

## Riscos abertos (decisões que NÃO são da engenharia)

- **Licença dos dados da Receita:** a página oficial declara **CC BY-ND 3.0** ("sem derivações") para o
  conteúdo do site; **não foi confirmado** que isso rege os arquivos de dados nem como afeta um produto que os
  transforma. **Parecer jurídico obrigatório antes da 1ª carga real.**
- **Base legal** de publicar endereço comercial de pessoa jurídica e **definição de MEI** (publicar ou não): o
  padrão adotado é o mais restritivo; relaxar exige decisão registrada.
- **ODbL (OSM):** atribuição e eventual *share-alike* ao distribuir bases derivadas.

## Consequências

Menos perfis publicáveis no início (MEI fica de fora até reivindicar) em troca de risco jurídico menor; o
KPI "perfis úteis ≥ 500" precisa ser medido com esta política (não com contagem bruta de CNPJ).
