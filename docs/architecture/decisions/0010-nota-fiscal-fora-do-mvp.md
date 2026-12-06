# ADR-0010 — Emissão fiscal fora do MVP do e-commerce

## Status
Adiado (01/12/2026). A emissão fiscal fica para uma segunda etapa. Esta decisão é técnica e
de escopo. Ela **não** conclui nada sobre as obrigações legais ou fiscais da MAFA, que
devem ser confirmadas com o contador antes de vender online.

Corresponde ao ADR-006 da consolidação de decisões da integração com o e-commerce.

## Contexto
O ERP não emite NF-e nem NFC-e. Não há código, dependência nem tabela fiscal. O documento
entregue ao cliente hoje é o recibo da venda, por link público (ADR-0004, `ReceiptsService`).
O cadastro de cliente não tem CPF/CNPJ nem endereço.

## Problema
Integrar um emissor fiscal no MVP aumenta o escopo (cadastro fiscal de produtos, NCM,
CFOP, certificado digital, contingência) e pode atrasar o lançamento. Ao mesmo tempo, a
falta dessa integração não pode travar o fluxo de pedidos.

## Decisão
1. O MVP do e-commerce **não** integra emissor fiscal.
2. O ERP continua usando o recibo de venda atual como comprovante ao cliente.
3. Nenhum fluxo de pedido, pagamento ou entrega fica bloqueado por ausência de nota fiscal.
4. O modelo de pedido deve guardar desde já os dados que uma emissão futura vai exigir e
   que são baratos de coletar: CPF opcional e endereço de entrega.

## Alternativas consideradas
- **Emitir desde o MVP via emissor externo.** Mais seguro do ponto de vista fiscal, mas
  depende de dados fiscais que o cadastro não tem. Adiada, não rejeitada.
- **Emissão manual fora do ERP.** Possível como medida temporária, a critério do contador.
  Não é uma decisão técnica deste ADR.

## Consequências positivas
- O MVP fica menor e não depende de certificado nem de cadastro fiscal.
- Os dados necessários para a etapa fiscal já começam a ser coletados.

## Consequências negativas
- Risco legal enquanto a situação fiscal não for confirmada.
- Retrabalho de cadastro fiscal (NCM, CFOP) no catálogo quando a etapa fiscal chegar.

## Dependências
- ADR-0012 (dados de entrega e CPF no pedido).

## Pontos pendentes
- **Adiado:** emissão de nota fiscal.
- **Depende de validação contábil e legal (externa):** se a MAFA precisa emitir nota em
  cada venda online desde o primeiro pedido, e qual documento.

## Critérios de validação
- Um pedido online vai do pagamento à entrega sem nenhuma etapa fiscal.
- O pedido guarda CPF (quando informado) e endereço completo.
- Existe registro, fora deste repositório, da orientação do contador sobre a obrigação
  fiscal antes do piloto com clientes reais.
