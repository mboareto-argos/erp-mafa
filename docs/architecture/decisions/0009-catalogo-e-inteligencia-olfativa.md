# ADR-0009 — Catálogo oficial e inteligência olfativa no ERP

## Status
Aceito (01/12/2026). O conjunto de campos está aprovado, mas as listas de valores (famílias,
ocasiões, sensações) e as escalas dependem de validação da curadoria. Nada foi implementado.

Revisado em 01/12/2026, na Fase 0, para marcar a decisão de preço por canal como pré-requisito
da Fase 2 e separar promoções no futuro ADR-0018.

Corresponde ao ADR-005 da consolidação de decisões da integração com o e-commerce.

## Contexto
Hoje o catálogo do ERP tem:
- produto com SKU, nome, unidade, categoria, marca, estoque mínimo, aliases, uma foto
  (`image_url`) e modo de kit;
- uma variação implícita por produto (`attributes` JSON vazio), com código de barras;
- preço com histórico em `product_prices`;
- tags.

Não existem descrição comercial, várias imagens, slug, publicação por canal, variações
gerenciáveis nem dados olfativos.

O protótipo do e-commerce usa, por produto:
- família, notas de saída, coração e fundo, acordes;
- DNA de 8 eixos (doçura, frescor, intensidade, sensualidade, versatilidade, amadeirado,
  especiado, floral);
- projeção, fixação, ocasiões e clima com nota de 0 a 100, sensações;
- referências "Lembra", linha da fragrância (perfume, spray, splash e loção da mesma
  família) e três fotos com papéis diferentes.

## Problema
Sem esses dados no ERP, o e-commerce teria um segundo cadastro de produto, com risco de
divergir do ERP. Se forem guardados como JSON livre ou texto, o consultor, o Scent Explorer
e o comparador não conseguem filtrar, validar nem evoluir.

## Decisão
1. O ERP é a **fonte oficial do catálogo**, incluindo o conteúdo comercial e olfativo.
2. **Conteúdo comercial:**
   - descrição curta e longa;
   - slug único por empresa;
   - várias imagens com papel (frasco, ambiente claro, ambiente escuro) e ordem;
   - linha da fragrância.
3. **Variações gerenciáveis** com atributos estruturados (volume em ml, tipo: frasco,
   decant, splash, spray, loção), preço e disponibilidade comercial próprios (ADR-0005 e
   ADR-0006).
4. **Publicação por canal:** cada produto ou variação pode estar publicado ou não em cada
   canal, com ordem e destaque.
5. **Ficha olfativa estruturada:**
   - perfil 1 para 1 com o produto: família, escalas de intensidade, projeção e fixação,
     eixos do DNA, status de revisão;
   - notas num catálogo próprio, ligadas ao produto com camada (saída, coração ou fundo) e
     ordem;
   - acordes com peso relativo;
   - ocasiões e condições climáticas com nota de 0 a 100;
   - sensações.

   Valores de domínio (famílias, ocasiões, sensações) ficam em tabelas, não em `enum`, para
   a curadoria evoluir sem migration.
6. **Referências olfativas** com tipo obrigatório:
   - `inspiracao_documentada`: a própria marca declara a inspiração;
   - `similaridade_validada`: a curadoria comparou e aprovou;
   - `caracteristicas_compartilhadas`: sugestão calculada por perfil.

   O e-commerce muda o texto conforme o tipo, e nunca afirma equivalência.

## Alternativas consideradas
- **Ficha olfativa num CMS do e-commerce.** Rápido para o site, mas cria segundo cadastro e
  não serve a outros canais. Rejeitada.
- **JSON livre em `product_variants.attributes`.** Sem migration, mas sem validação, filtro
  nem integridade. Rejeitada.
- **Serviço de catálogo separado.** Exagero para o volume atual. Adiada.

## Consequências positivas
- Um só cadastro serve ERP, site e futuros canais.
- O consultor e o comparador passam a usar dados revisados, com status.
- As referências deixam claro o nível de confiança de cada comparação.

## Consequências negativas
- O módulo de catálogo cresce bastante (mais tabelas, telas e regras de unicidade).
- A curadoria precisa preencher a ficha de cada produto. É o maior trabalho não técnico
  da integração.
- A migração de `image_url` para várias imagens precisa manter compatibilidade com as telas
  atuais.

## Dependências
- ADR-0008 (exposição pública sem custo).
- ADR-0006 (variações de decant).

## Pontos pendentes
- **Aprovado:** campos e estrutura acima; três tipos de referência.
- **Decisão do proprietário, obrigatória antes da Fase 2:** preço igual ou diferente entre
  loja física e site. Ela define se `product_prices` passa a ter canal (Fase 0).
- **Adiado para o ADR-0018, no início da Fase 2:** promoções com período, preço de
  referência dos últimos 30 dias e Momentos do site.
- **Depende da curadoria:**
  - listas oficiais de famílias, ocasiões e sensações;
  - escalas (0–10 ou 1–5);
  - quem pode aprovar uma ficha.
- **Depende de decisão técnica:** importação inicial dos 39 produtos do protótipo pelo
  módulo Imports ou por planilha nova.
- **Depende de validação jurídica:** uso de marcas de terceiros nas referências (o texto
  atual do protótipo diz "semelhança olfativa, sem vínculo").

## Critérios de validação
- Um produto publicado devolve descrição, imagens ordenadas, variações e ficha olfativa
  pela rota de canal, sem nenhum campo de custo.
- Produto não publicado no canal não aparece no catálogo daquele canal.
- Referência sem tipo é recusada.
- A ficha só aparece no site com status "aprovada".
- Slug duplicado na mesma empresa é recusado.
