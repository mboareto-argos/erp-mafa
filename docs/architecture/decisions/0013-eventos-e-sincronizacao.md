# ADR-0013 — Eventos e sincronização por outbox, inbox e webhooks assinados

## Status
Aceito (01/12/2026). O agendamento usa o Vercel Cron, e o limite de tempo por execução é
verificado na Fase 3. Nada foi implementado.

Revisado em 01/12/2026, na Fase 0, para incorporar K5 (o job não garante correção), aprovado
pelo proprietário. Verificado: a API roda como projeto próprio no Vercel (`erp-mafa-api`).
A conta é Vercel Pro, confirmado pelo proprietário em 01/12/2026.

Corresponde ao ADR-009 da consolidação de decisões da integração com o e-commerce.

## Contexto
O ERP não emite eventos nem webhooks e não tem fila nem job agendado. A expiração de
reservas, por exemplo, não existe por esse motivo (README, "Débito técnico conhecido").
BullMQ/Redis aparece no stack previsto, mas nunca foi implementado.

O deploy usa Vercel (web e API) e Neon (Postgres), segundo `docs/operations/runbook.md`.
Não há `vercel.json` em `apps/api`, então a forma de execução da API no Vercel precisa ser
confirmada.

As mudanças de estado já acontecem dentro de transações (`prisma.$transaction` e
`TenantTransactionInterceptor`), e a auditoria (`audit_logs`) já é gravada na mesma
transação.

## Problema
O e-commerce precisa saber quando um pedido muda de estado e quando o catálogo muda, sem
consultar o ERP o tempo todo e sem perder eventos se um dos dois estiver fora do ar.

## Decisão
1. **Transactional outbox no ERP:** cada evento é gravado numa tabela de saída **na mesma
   transação** da mudança, no mesmo padrão já usado para a auditoria.
2. **Despachante:** um job agendado lê os eventos pendentes e envia ao e-commerce por
   webhook, com novas tentativas e espera crescente. Depois do limite de tentativas, o
   evento fica marcado como falho e visível para a equipe.
3. **Webhooks assinados:** HMAC-SHA256 do corpo com o segredo do canal, mais carimbo de
   tempo e id do evento. O e-commerce recusa assinatura inválida ou antiga.
4. **Inbox idempotente no e-commerce:** grava o id do evento antes de processar e ignora
   repetições.
5. **Consulta como rede de segurança:** o e-commerce pode consultar o pedido a qualquer
   momento. Um evento perdido nunca deixa o cliente sem informação.
6. **Catálogo:** o evento `catalog.updated` invalida o cache das páginas afetadas no
   e-commerce.
7. **Sem infraestrutura nova** enquanto a escala permitir: tabelas no Postgres atual mais
   um job agendado. A troca por fila mais tarde não muda o contrato dos eventos.
8. Os eventos têm tipo e versão (`type`, `version`), com contrato estável.
9. **O job não garante correção** (Fase 0, K5): a expiração de reservas é preguiçosa
   (ADR-0012). O job só limpa reservas vencidas, cancela pedidos expirados e envia eventos.
   Se ele atrasar, os eventos atrasam, mas nenhum estoque fica preso nem é vendido duas
   vezes.
10. O agendador é o Vercel Cron. A conta é Pro, o que permite execução a cada minuto
    (ADR-0016).

## Alternativas consideradas
- **Webhook enviado direto na requisição, sem outbox.** Perde o evento se o envio falhar
  depois do commit. Rejeitada.
- **Fila (BullMQ/Redis) desde já.** Robusta, mas adiciona um serviço para operar sem
  necessidade no volume atual. Adiada.
- **Só consulta periódica pelo e-commerce.** Simples, mas atrasa o status e gera tráfego
  constante. Mantida só como rede de segurança.

## Consequências positivas
- Nenhum evento se perde por falha entre o commit e o envio.
- O mesmo despachante pode cuidar da expiração de reservas e de reprocessamentos.
- A troca por fila no futuro não afeta quem consome.

## Consequências negativas
- O job agendado introduz um ponto de operação novo (monitorar falhas e atrasos).
- Entrega pelo menos uma vez: o e-commerce precisa ser idempotente sempre.
- A frequência mínima do job limita a latência dos eventos.

## Dependências
- ADR-0008 (segredo do canal).
- ADR-0012 (eventos de pedido).
- ADR-0009 (eventos de catálogo).

## Pontos pendentes
- **Aprovado:** outbox, inbox, assinatura, retry, invalidação de cache, sem infraestrutura
  nova.
- **Resolvido na Fase 0:** a API roda como projeto próprio no Vercel, e a conta Pro permite
  Vercel Cron a cada minuto.
- **Depende de verificação técnica na Fase 3:** limite de tempo por execução da função e
  tamanho do lote de eventos por execução.
- **Depende de decisão técnica:** número de tentativas e janela de retry (proposta inicial:
  24 horas).

## Critérios de validação
- Mudança de estado com falha no envio: o evento é reenviado até o sucesso, sem duplicar
  efeito no e-commerce.
- Rollback da transação de negócio: nenhum evento é criado.
- Assinatura alterada ou carimbo antigo: o e-commerce recusa.
- Evento falho depois do limite fica visível para a equipe.
- Atualização de preço gera `catalog.updated`, e a página do produto mostra o novo valor
  após a revalidação.
