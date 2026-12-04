// Configuração comercial central. Na implementação real, virá do ERP.
export const CONFIG = {
  loja: 'MAFA Store', slogan: 'Sua seleção premium',
  entrega: { minDias: 5, maxDias: 10, frete: 14.9, demonstrativo: true, // prazo definitivo será definido pela MAFA Store
    regioes: [
      ['Santo André', 9000, 9299], ['Mauá', 9300, 9399], ['Ribeirão Pires', 9400, 9449], ['Rio Grande da Serra', 9450, 9499],
      ['São Caetano do Sul', 9500, 9599], ['São Bernardo do Campo', 9600, 9899], ['Diadema', 9900, 9999] ] },
  pagamento: { parcelasMax: 3 },
  kit: { min: 3, max: 6 },
};
// [chave, rótulo público]
export const ORDER_STATUS = [
  ['recebido', 'Pedido recebido', 'Registramos o seu pedido e estamos aguardando a confirmação do pagamento.'],
  ['pago', 'Pagamento confirmado', 'Pagamento confirmado. O prazo de entrega começa a contar a partir daqui.'],
  ['processamento', 'Pedido em processamento', 'Estamos cuidando de cada item do seu pedido.'],
  ['preparando', 'Preparando para envio', 'Tudo conferido. Sua fragrância está sendo embalada.'],
  ['rota', 'Saiu para entrega', 'Seu pedido está a caminho do endereço informado.'],
  ['entregue', 'Entregue', 'Pedido entregue. Aproveite a sua nova assinatura.'],
];
export const ORDER_EXCEPTIONS = [
  ['pendente', 'Pagamento pendente', 'Ainda não identificamos o pagamento. Assim que ele for confirmado, seu pedido segue.'],
  ['recusado', 'Pagamento recusado', 'O pagamento não foi aprovado e nenhum valor foi cobrado. Você pode tentar outra forma de pagamento ou falar com o atendimento.'],
  ['atraso', 'Entrega com atraso', 'A entrega vai levar mais tempo que o previsto. Nosso atendimento pode informar a nova data.'],
  ['cancelado', 'Pedido cancelado', 'Este pedido foi cancelado. Se tiver dúvidas, fale com o atendimento.'],
];
