# ADR-0014 — Cancelamentos e reembolsos manuais assistidos

## Status
Aceito (01/12/2026). Nada foi implementado.
- **Depende de validação jurídica:** a política de prazos (arrependimento de 7 dias).
- **Depende de verificação técnica:** a capacidade de estorno parcial de cada provedor.

Corresponde ao ADR-010 da consolidação de decisões da integração com o e-commerce.

## Contexto
O ERP já tem:
- **Cancelamento** (`POST /sales/:id/cancel`): rascunho e reserva só mudam de estado; venda
  confirmada devolve o estoque não devolvido e lança no caixa uma saída com valor negativo
  para cada pagamento que gerou entrada.
- **Devolução** parcial ou total (`POST /sales/:id/return`), com motivo e condição do item.
- **Idempotência opcional** nesses comandos.
- **Auditoria** de `sale.cancelled`.

Não existe registro de reembolso: quem pediu, por quê, quanto, o resultado no provedor e
o comprovante. Também não existe adiantamento de cliente para reembolsar (ADR-0005).

## Problema
No pedido online, cancelar no ERP não devolve o dinheiro ao cliente: o estorno acontece no
provedor de pagamento. Sem registro próprio, o ERP não sabe se o cliente foi reembolsado, e
uma repetição pode gerar dois estornos.

## Decisão
1. **Processo manual assistido:** a equipe executa o estorno no painel do provedor, e o ERP
   registra cada solicitação com:
   - motivo, valor e responsável;
   - data da solicitação e data do resultado;
   - resultado (`requested`, `completed`, `failed`);
   - identificador ou comprovante do provedor.
2. **Reembolso total e parcial.** A soma dos reembolsos de um pagamento nunca passa do
   valor pago. Pedidos repetidos com a mesma chave de idempotência não criam outro
   reembolso.
3. **Efeito contábil conforme o momento:**
   - antes da confirmação da venda (encomenda ou reserva), o reembolso reduz o
     adiantamento, sem receita a estornar;
   - depois da confirmação, segue o cancelamento ou a devolução atual da venda, que já
     estorna estoque e caixa.
4. A saída de caixa do reembolso sai da conta do provedor ou da conta bancária, conforme o
   valor ainda esteja a liquidar ou já tenha sido liquidado (ADR-0007).
5. O canal pode solicitar o cancelamento de pedido não pago. Pedido pago só é cancelado e
   reembolsado pela equipe no ERP.

## Alternativas consideradas
- **Estorno automático pela API do provedor.** Menos trabalho manual, mas depende do
  provedor escolhido e aumenta o risco no início. Adiada.
- **Registrar o reembolso só na auditoria.** Sem saldo nem validação de valor, não impede
  duplicidade. Rejeitada.

## Consequências positivas
- O ERP sabe, para cada pedido, quanto foi pago, reembolsado e ainda está em aberto.
- Duplicidade de reembolso é barrada por regra de valor e por idempotência.
- A automação futura usa a mesma entidade e só muda quem executa o estorno.

## Consequências negativas
- Trabalho manual da equipe e risco de esquecer de registrar o estorno no ERP.
  Mitigação: conciliação com o extrato do provedor.
- Nova entidade e novas telas no financeiro.

## Dependências
- ADR-0005 (adiantamento).
- ADR-0007 (pagamento e conta do provedor).
- ADR-0012 (estado `cancelled`).

## Pontos pendentes
- **Aprovado:** processo manual assistido, campos registrados, total e parcial, sem
  duplicidade.
- **Depende de validação jurídica:** prazos do direito de arrependimento e quem paga custos
  de devolução.
- **Depende de verificação com o provedor:** se o estorno parcial é possível no cartão e no
  Pix, a tarifa do estorno e se a tarifa original é devolvida.

## Critérios de validação
- Reembolso parcial de R$ 50,00 num pagamento de R$ 174,80 deixa R$ 124,80 disponíveis
  para reembolso, e um novo pedido de R$ 150,00 é recusado.
- A mesma solicitação repetida com a mesma chave não cria um segundo reembolso.
- Reembolso antes da confirmação reduz o adiantamento, e a DRE do período não mostra
  receita nem estorno de receita.
- Reembolso após a confirmação mantém os efeitos atuais do cancelamento ou da devolução.
- Cada reembolso aparece na auditoria com responsável e comprovante.
