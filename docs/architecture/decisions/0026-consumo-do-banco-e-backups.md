# ADR-0026 — Consumo do banco e backups do pipeline

- **Status:** proposto (vale com o merge do PR)
- **Data:** 2026-12-28
- **Revisa:** a frequência do job (ADR-0013, item 10; ADR-0016, item 5; ADR-0023, item 10) e a
  retenção de backups (ADR-0020). O resto dessas decisões continua valendo.

## Contexto
Em 28/12/2026 o banco do ERP atingiu o limite de uso do plano do Neon e a produção parou. A API
abria a conexão ao iniciar e caía inteira quando ela falhava, então o login só mostrava uma
mensagem genérica.

O Neon cobra o tempo em que o banco fica acordado e o suspende depois de 5 minutos sem uso. O
job agendado consultava o banco a cada minuto, então ele nunca dormia: cerca de 6 CU-hora por
dia no menor tamanho (0,25 CU), ou 180 por mês, contra 100 do plano gratuito.

As branches de backup não causaram a parada, mas se acumulavam: uma por release e por ambiente,
mesmo sem migration, com 3 guardadas em cada um.

## Decisão
1. **Job de hora em hora.** O banco acorda por cerca de 5 minutos a cada execução: perto de 15
   CU-hora por mês no menor tamanho. A correção não depende do job: reservas e pedidos vencidos
   são tratados na leitura (ADR-0012; ADR-0013, item 9).
2. **Eventos ao site podem atrasar até uma hora**, e as novas tentativas seguem o mesmo ritmo.
   Hoje isso não afeta ninguém, porque a compra está desligada em produção. **Antes de ligar a
   compra**, o envio precisa sair logo depois da mudança, com o job só como rede de segurança.
3. **Backup só com migration pendente**, e só o mais recente por ambiente. O anterior sai
   depois que o novo existe. Backups manuais não são tocados.
4. **Banco fora não derruba a API.** Ela inicia, responde 503 com mensagem clara e volta sozinha
   quando o banco voltar.

## Consequências
- No máximo 2 branches de backup do release, além das manuais e da carga de catálogo.
- Pedido vencido, promoção que começa ou termina e evento na fila esperam a próxima hora cheia.
- O consumo depende também do uso do ERP e da homologação. O proprietário acompanha no painel
  do Neon e decide o plano.
