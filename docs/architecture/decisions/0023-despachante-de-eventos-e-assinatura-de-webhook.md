# ADR-0023 — Despachante de eventos, assinatura do webhook e limites do job

## Status
Aceito (08/12/2026), como decisão técnica do PR-H da Fase 3. Detalha o ADR-0013 sem
editá-lo: fecha o "número de tentativas e janela de retry", o "limite de tempo por execução"
e o "tamanho do lote", que o ADR-0013 deixou pendentes, e as decisões D21 e D22 do plano da
Fase 3.

## Contexto
O ADR-0013 decidiu por outbox na mesma transação, um job no Vercel Cron, webhooks assinados
com "o segredo do canal" e evento falho visível para a equipe. No código (`main`,
08/12/2026):
- a credencial do canal guarda só o hash argon2id do segredo (ADR-0008). O hash não serve
  de chave HMAC, e o segredo original não existe mais depois da criação;
- a credencial não tem endereço de webhook (D21 pede que tenha);
- a promoção agendada (PR-C) muda o preço do site sem nenhuma gravação no momento em que
  começa ou termina;
- a disponibilidade no site (PR-D) muda com qualquer movimento de estoque que leve o saldo
  livre a zero ou de volta, por mais de dez caminhos diferentes no código.

## Decisão
1. **Segredo próprio da assinatura.** Ao configurar o endereço do webhook numa credencial,
   o ERP gera um segredo `whsec_…` (256 bits), mostrado uma única vez. Ele fica legível no
   banco (`integration_clients.webhook_secret`), porque a assinatura precisa dele, e nunca
   sai nas listas, nos eventos nem na auditoria. Trocar o endereço gera outro segredo.
   Remover o endereço apaga o segredo.
   - Quem lê o banco consegue forjar avisos para o site. O risco é aceito porque o evento
     só traz ids, e o site confirma o estado pela consulta ao ERP (ADR-0013, item 5).
2. **Assinatura.** HMAC-SHA256, em hexadecimal, de `${timestamp}.${eventId}.${corpo cru}`.
   Cabeçalhos: `x-mafa-event-id`, `x-mafa-event-type`, `x-mafa-timestamp` (segundos) e
   `x-mafa-signature: v1=<hex>`. O site recusa carimbo com mais de 5 minutos de diferença.
   Os nomes e o formato ficam no pacote `@erp-mafa/storefront-contracts`.
3. **Envelope.** `{ id, type, version, occurredAt, data }`, validado pelo contrato antes do
   envio. Tipos da versão 1:
   - `order.status_changed`: `data` com `number`, `externalReference`, `status` e
     `previousStatus`;
   - `catalog.updated`: `data` com `productId` e `slug`.
   O evento só traz ids e estado, nunca dados do cliente, custo ou margem.
4. **Destino.** O evento vai para a credencial (D21):
   - de pedido: a credencial que criou o pedido, se tiver `orders:read`;
   - de catálogo: cada credencial ativa da empresa com `catalog:read`.
   Só é gravado se o destino tiver webhook. Sem webhook, nada vai para a fila.
5. **Coalescência do catálogo.** No máximo um `catalog.updated` pendente por produto e
   destino (índice único parcial em `dedupe_key`). Como o evento só leva o id, o envio
   seguinte já reflete todas as mudanças acumuladas.
6. **Onde os eventos nascem.**
   - Pedido: toda mudança de estado (`transition`), inclusive a expiração.
   - Catálogo, pela aplicação: produto, variação, publicação, fotos, preço e promoção.
   - Catálogo, pelo banco: um gatilho em `stock_balances` grava o evento quando o saldo
     disponível cruza o zero, para a variação e para os kits montados na hora que a usam.
   - As duas formas usam a mesma função SQL (`enqueue_catalog_updated`).
   - Fora de uma transação de empresa (scripts sem `app.current_company_id`), a função não
     grava nada.
7. **Promoção agendada.** O job avisa o início e o fim de cada promoção uma vez cada
   (`product_promotions.start_notified_at` e `end_notified_at`). Só olha as últimas 24
   horas, então as promoções antigas não precisam de carga inicial.
8. **Novas tentativas.** Dez tentativas, com espera de 1, 5, 15, 30, 60, 120, 240, 480 e
   480 minutos entre elas (cerca de 24 horas). Qualquer resposta fora de 2xx conta como
   falha, e o redirecionamento não é seguido. Na décima falha, o evento fica `failed`,
   aparece na aba Integrações e gera uma linha de erro no log (ADR-0016). A equipe pode
   reenviar, e as tentativas recomeçam do zero com o mesmo id de evento.
9. **Descarte.** Evento pendente de credencial revogada ou sem webhook vira `discarded` e
   não é enviado.
10. **Limites de uma execução do job** (`GET /api/v1/jobs/dispatch`, a cada minuto):
    - lotes de 20 eventos, até 100 por execução;
    - 5 envios em paralelo;
    - 8 segundos de limite por envio;
    - não pega lote novo depois de 40 segundos.
    O evento pego recebe uma concessão de 5 minutos: se a função parar no meio, ele volta à
    fila. `FOR UPDATE SKIP LOCKED` impede duas execuções de pegarem o mesmo evento.
11. **Ordem e repetição.** A entrega é pelo menos uma vez e sem ordem garantida. O site
    grava o id antes de processar e ignora repetições (ADR-0013, item 4).
12. **Proteção da rota (D22).** Só aceita `Authorization: Bearer <CRON_SECRET>`, comparado
    em tempo constante. Sem a variável, a rota responde 503 para todos.
13. **Endereço.** Só `https://`, sem usuário e senha na URL. `http://` só fora de produção,
    para o teste local.

## Alternativas consideradas
- **Assinar com o hash argon2 da credencial.** O site teria de recalcular o argon2 com o
  sal do ERP. Rejeitada por ser frágil e misturar autenticação com assinatura.
- **Guardar o segredo da assinatura cifrado com uma chave no ambiente.** Exigiria outro
  segredo para o proprietário cadastrar, com pouco ganho enquanto o evento só traz ids.
  Adiada; a troca não muda o contrato.
- **Evento de catálogo a cada movimento de estoque.** Geraria um evento por venda sem mudar
  o que o site mostra. Rejeitada em favor do cruzamento do zero.
- **Gatilho no banco para todos os eventos.** Esconderia regra de negócio no SQL. Usado só
  no saldo, onde os caminhos são muitos e o critério é simples.

## Consequências
- O site precisa guardar o `whsec_…` e conferir a assinatura (Fase 5).
- Uma credencial sem webhook não acumula eventos. Ao configurar o endereço, o site deve
  fazer uma carga completa pela consulta, porque os avisos anteriores não existem.
- A tabela `outbox_events` cresce com os entregues. A limpeza dos antigos fica para quando
  o volume pedir.

## Critérios de validação
Cobertos por `test/integration/events-outbox-tenant.integration-spec.ts`:
- rollback da mudança de negócio não deixa evento;
- assinatura confere, e corpo ou segredo trocados não conferem;
- falha gera nova tentativa com espera, falho depois do limite, visível e reenviável;
- revogação e remoção do webhook descartam o pendente;
- isolamento entre empresas, permissão do proprietário e proteção da rota do job.
