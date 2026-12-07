# ADR-0019 — Conteúdo editorial do produto, tipos de variação e carga inicial do catálogo

## Status
Aceito (07/12/2026), aprovado pelo proprietário na análise da Fase 2 (decisões D4, D6, D7,
D8 e D9). Implementado na Fase 2.

Complementa o ADR-0009, que não é editado. Onde este ADR é mais específico, ele prevalece.

## Contexto
O ADR-0009 define conteúdo comercial (descrição, slug, imagens, linha da fragrância),
variações gerenciáveis e a ficha olfativa. O catálogo do protótipo (V18, em
`apps/storefront/prototype/src/data/catalog.js`, 39 produtos) traz, além disso, conteúdo
editorial que o ADR-0009 não prevê:
- frase de impacto, história e "para quem é";
- jornada em três tempos (saída, coração e fundo, em texto);
- "se fosse…" (tecido, hora, lugar e som);
- cores de aura, usadas no fundo das telas;
- gênero (masculino, feminino ou compartilhável) e nome em árabe.

O protótipo também usa escalas próprias:
- DNA de 8 eixos, de 0 a 10;
- fixação e projeção, de 1 a 5;
- 13 contextos de uso (clima, estação, ocasião e período), de 0 a 100;
- 7 famílias e 8 sensações.

## Problema
Se o conteúdo editorial ficar só no site, o ERP deixa de ser a fonte oficial do catálogo
(ADR-0009, item 1). Se os tipos de variação forem texto livre, o fracionamento (ADR-0006)
não consegue saber o que é frasco e o que é decant.

## Decisão
1. **Conteúdo editorial no ERP**, como parte do conteúdo comercial do produto:
   frase de impacto, história, "para quem é", jornada em três tempos, "se fosse…" e até
   três cores de aura. Todos são opcionais e passam pela mesma revisão da ficha olfativa
   (só saem no canal com a ficha aprovada).
2. **Gênero** é atributo do produto, com três valores: masculino, feminino e
   compartilhável. **Nome em árabe** é texto opcional do produto.
3. **Tipos de variação** são uma lista fixa: `frasco`, `decant`, `splash`, `spray` e
   `locao`. O volume em ml é obrigatório em toda variação. Um tipo novo exige migration,
   porque muda regra de negócio (o fracionamento só aceita frasco como origem e decant como
   destino).
4. **Listas e escalas da curadoria** começam com os valores do protótipo e ficam em
   tabelas, para a curadoria ajustar sem migration (ADR-0009, item 5):
   - DNA de 0 a 10 nos 8 eixos do protótipo;
   - fixação e projeção de 1 a 5;
   - contextos de uso de 0 a 100;
   - 7 famílias e 8 sensações.

   **Só o proprietário aprova uma ficha.** A permissão é nova e começa só no papel de
   proprietário.
5. **Carga inicial** por script próprio, **só em homologação**:
   - produto com o mesmo SKU de um produto do ERP é enriquecido (conteúdo, ficha e
     variações de decant), sem mexer em preço, custo nem estoque;
   - os demais são criados inativos, sem estoque e sem preço de custo;
   - toda ficha carregada entra como "em revisão", porque os perfis do protótipo são
     estimativas editoriais, não medições.

   A carga em produção acontece depois que a curadoria revisar as fichas, numa fase
   posterior.
6. **Referências a marcas de terceiros** ficam cadastradas com o tipo obrigatório do
   ADR-0009, mas só saem no canal quando a ficha está aprovada **e** a publicação de
   referências está liberada nas configurações da empresa. A liberação começa desligada e
   espera validação jurídica.

## Alternativas consideradas
- **Conteúdo editorial num CMS do site.** Mesmo motivo de rejeição do ADR-0009: segundo
  cadastro. Rejeitada.
- **Tipos de variação em tabela.** Flexível, mas o fracionamento dependeria de um valor
  que a curadoria pode apagar. Rejeitada.
- **Carga pelo módulo Imports.** Reaproveita a tela, mas o formato do protótipo é
  aninhado (notas, acordes, contextos), e a carga roda uma vez. Rejeitada para a carga
  inicial; o Imports pode ganhar a ficha olfativa depois.

## Consequências positivas
- O site recebe tudo o que o protótipo mostra, a partir do ERP.
- O fracionamento valida origem e destino pelo tipo.
- A homologação ganha um catálogo realista para testar as próximas fases.

## Consequências negativas
- O cadastro do produto ganha muitos campos. As telas agrupam por seção (comercial,
  editorial, olfativa).
- A curadoria precisa revisar 39 fichas antes da carga em produção.

## Dependências
- ADR-0006 (fracionamento), ADR-0009 (catálogo), ADR-0018 (preço por canal).

## Pontos pendentes
- **Aprovado:** itens 1 a 6.
- **Depende de validação jurídica:** liberar a publicação de referências a marcas de
  terceiros.
- **Depende da curadoria:** revisão das listas iniciais e das 39 fichas.

## Critérios de validação
- Variação sem volume ou com tipo fora da lista é recusada.
- Conteúdo editorial de ficha não aprovada não sai no canal.
- Com a liberação de referências desligada, nenhuma referência sai no canal, mesmo com a
  ficha aprovada.
- A carga em homologação enriquece os produtos de mesmo SKU sem mudar preço, custo nem
  estoque.
