# ADR-0027 — Envio imediato dos eventos ao site

- **Status:** proposto (vale com o merge do PR)
- **Data:** 2026-12-28
- **Complementa:** ADR-0013, ADR-0023 e ADR-0026 (item 2).

## Contexto
Com o job de hora em hora (ADR-0026), um evento podia esperar até uma hora. O e-mail de
pagamento confirmado e a atualização do catálogo no site dependem dele.

## Decisão
1. **Envio logo depois do commit.** A transação de cada empresa (`PrismaService.withTenant`)
   avisa os ouvintes quando termina com sucesso. Rollback não avisa, então nada sai antes de a
   mudança estar gravada.
2. **Quem dispara:** toda requisição de escrita e todo evento gravado pela aplicação, inclusive
   numa leitura que expira um pedido. A regra vale para qualquer escrita porque o gatilho de
   saldo cria eventos dentro do banco, sem a aplicação ver.
3. **Sem segurar a resposta.** O envio roda em segundo plano. No Vercel, `waitUntil`
   (`@vercel/functions`) mantém a função viva até ele acabar.
4. **Um envio por empresa de cada vez**, em cada instância. O que chega durante o envio pede
   mais uma passada. Entre instâncias, vale o `SKIP LOCKED` do ADR-0023.
5. **O job continua como rede de segurança.** A outbox, a assinatura, as tentativas e os limites
   não mudam. Falha no envio não afeta a operação no ERP.

## Consequências
- Mudança feita no ERP chega ao site em segundos. O banco já está acordado por causa dela, então
  o consumo quase não muda.
- Funciona também na homologação, onde o Vercel Cron não roda.
- **Ainda dependem do job, com até uma hora de atraso:** nova tentativa depois de falha (sai
  antes se houver outra mudança na empresa), início e fim de promoção agendada e pedido vencido
  que ninguém consultou. O checkout relê o preço no ERP antes de criar o pedido.
- Cada escrita faz uma consulta curta à fila, mesmo quando não há evento.
