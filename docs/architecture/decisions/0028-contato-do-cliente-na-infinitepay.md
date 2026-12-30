# ADR-0028 — Contato do cliente enviado à InfinitePay

## Status
Aceito (30/12/2026), aprovado pelo proprietário. Complementa o ADR-0024, sem editá-lo.

## Contexto
Na compra de teste da homologação, o cliente preencheu nome, contato e endereço no site e teve
de digitar tudo de novo na página da InfinitePay. O ERP criava a cobrança só com o valor e o
número do pedido.

A documentação do Checkout (lida em 30/12/2026) aceita `customer` (nome, e-mail e telefone) e
`address` para preencher a página, e `options.require_delivery_address: false` para não pedir o
endereço. O contato e a verificação por código aparecem sempre, por segurança.

## Decisão
1. O ERP envia nome, e-mail e telefone do pedido ao criar a cobrança.
2. A página não pede o endereço. Quem entrega é a loja, e o endereço já está no pedido.
3. Endereço e CPF **não** são enviados (minimização, ADR-0017).
4. Se a InfinitePay recusar o conteúdo (400 ou 422), o ERP tenta uma vez sem o contato. O log
   registra que isso aconteceu, sem os dados.
5. A Ajuda do site informa esse envio.

## Alternativas consideradas
- **Enviar também o endereço, já preenchido.** Manda um dado de que o pagamento não precisa, e a
  etapa pode continuar aparecendo.
- **Não enviar nada.** O cliente digita tudo duas vezes. Era o comportamento anterior.

## Consequências
- O cliente digita menos, e a InfinitePay recebe o contato dele antes de a página abrir, mesmo
  que ele desista do pagamento.
- A política de privacidade completa, pendente de validação jurídica, precisa citar esse envio.
- A cobrança já criada não muda: um link antigo continua sem os dados.

## A confirmar na homologação
- Se a página vem preenchida e aceita o telefone no formato `+5511999887766`.
- Se o cliente pode corrigir os dados.
- Se a etapa do endereço some.

## Critérios de validação
- O link leva nome, e-mail e telefone, e não leva endereço nem CPF.
- Com os dados recusados, o link é criado sem eles.
- Nenhum log ou `last_error` contém dado do cliente.
