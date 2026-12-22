# Validação da InfinitePay com pagamento real (Fase 4, PR-E)

Roteiro para confirmar o que a documentação da InfinitePay não diz
([ADR-0024](../architecture/decisions/0024-infinitepay-como-provedor-de-pagamento.md)). Quem
paga e estorna é o proprietário. Leva cerca de 1 hora, mais 1 dia útil de espera pelo cartão.

**Custo:** o Pix volta inteiro no estorno. No cartão, a taxa pode não voltar: cerca de R$ 0,58
num pagamento de R$ 6,00 em 6x.

**Nunca envie em chat:** a chave da API, a credencial do canal e o endereço do aviso.

## 1. Preparo (uma vez)
0. **Na InfinitePay (app ou Conta Web):** em **Configurações do Checkout**, ligue **Habilitar
   checkout integrado** e crie a API Key ali. A chave começa com `inchk_`, aparece uma vez só e
   precisa ser da mesma conta da InfiniteTag.
1. **Pagamento online:** em **Configurações → Integrações**, preencha a InfiniteTag, a chave da
   API, a conta que recebe o dinheiro e as taxas. **Ligue "Aceitar pagamento online"** e salve.
   Não pode aparecer o aviso da `API_PUBLIC_URL`.
2. **Credencial:** na mesma tela, crie "Validação de pagamento" com os escopos `catalog:read`,
   `orders:read` e `orders:write`. Guarde no gerenciador de senhas: ela só aparece uma vez.
3. **Área de entrega:** em **Configurações → Empresa**, role até **Área atendida**. Se o seu CEP
   já estiver dentro de uma faixa, não mude nada. Se não estiver, clique em **Adicionar faixa**:
   - Cidade e UF: as do seu endereço;
   - CEP inicial e CEP final: para o teste, pode ser o seu CEP nos dois campos;
   - clique em **Salvar entrega**, no fim da seção.
4. **Produto de teste:**
   1. Em **Produtos → Novo produto**, preencha Nome `Teste de pagamento`, SKU `TESTE-PAG` e
      Preço de venda R$ 1,00. O resto fica como está. Clique em **Cadastrar produto**.
   2. Na lista, clique no nome do produto para abrir a página dele.
   3. Em **Variações**, clique em **Editar**. Em Volume, ponha `1` (é obrigatório), marque
      **Aceita encomenda no site** e salve. Assim não precisa de estoque.
   4. Em **Site**, clique em **Editar conteúdo**. Clique em **Gerar do nome**, escreva qualquer
      descrição curta e salve.
   5. Em **Fotos**, clique em **Adicionar foto** e escolha qualquer imagem.
   6. Clique em **Publicar no site**. Se o botão estiver apagado, o texto "Para publicar,
      falta:" diz o que falta.

## 2. Como criar o pedido
O site ainda não tem checkout. Este assistente faz o papel dele, com pedidos **de verdade**:

```bash
node scripts/validacao/pagamento-real.mjs
```

Ele pede a credencial sem mostrá-la, não a grava e só aceita produto de até R$ 20,00. A opção 1
cria o pedido, mostra o link e espera o aviso da InfinitePay por 10 minutos.

## 3. Testes
Anote o número de cada pedido.

### T1. Pix de R$ 1,00
1. Opção 1 do assistente. Pague por Pix e **não use a opção 4** enquanto ele espera: assim fica
   provado que foi o aviso que confirmou.
2. Confira: o assistente diz "confirmado pelo aviso"; em **Pedidos**, o pagamento está
   aprovado, sem taxa; no **Financeiro**, R$ 1,00 entrou na conta de destino.
3. Se o aviso não vier, use a opção 4 com o endereço da página para onde você voltou.

### T2. Cartão
1. A parcela mínima é de R$ 1,00, então um link de R$ 1,00 só mostra 1x. Para testar 6x, mude
   o preço do produto para R$ 6,00. Opção 1 de novo e pague em **6x**.
2. Confira: pedido pago; o valor líquido em **Financeiro → A receber da InfinitePay** é igual ao
   do app da InfinitePay. Anote os dois.
3. **Não clique em "Já caiu"** antes do T3.

### T3. Dinheiro do cartão liberado (1 dia útil depois)
1. Veja no app se o dinheiro caiu e a que horas.
2. No Financeiro, o valor saiu sozinho de "A receber da InfinitePay"? Se sim, o aviso
   funciona. Se não, rode a consulta da seção 4 e só depois clique em **Já caiu**.

### T4. Estorno (Pix e cartão)
Faça com o pedido do T1 e, depois do T3, com o do T2.
1. No ERP, cancele o pedido. O reembolso é registrado.
2. No app da InfinitePay, estorne a venda.
3. Espere 10 minutos **sem** confirmar no ERP. Se o pedido sair de "Pagamentos para conferir"
   sozinho, o aviso de estorno funciona. Se não, rode a consulta e confirme no pedido.
4. No app, veja se a taxa do cartão voltou.

### T5. Link vencido
1. Opção 1, mas não pague. Espere passar o horário de vencimento mostrado.
2. Abra o link e tente pagar por Pix.
3. Se a InfinitePay recusar, está certo. Se aceitar, o pedido deve aparecer em "Pagamentos para
   conferir" e **não** pode ficar pago. Estorne no app e confirme no ERP.

### T6. 7x ou mais (opcional)
Precisa de pelo menos R$ 7,00, pela parcela mínima. O cliente paga o acréscimo, e a loja deve receber o valor cheio do
pedido, sem divergência e sem taxa. Se não testar, registre "não testado".

## 4. Ver os avisos recebidos
No Neon, em **SQL Editor**, branch de produção. A consulta só lê e não mostra valor, chave nem
dado de cliente, então o resultado pode ser copiado para o chat:

```sql
SELECT o.number AS pedido, n.received_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/Sao_Paulo' AS recebido,
       n.event AS tipo, n.status, n.attempts, n.fields AS campos, n.last_error AS erro
FROM payment_notifications n
LEFT JOIN external_payments p ON p.id = n.external_payment_id
LEFT JOIN online_orders o ON o.id = p.online_order_id
ORDER BY n.received_at DESC
LIMIT 30;
```

`Formato não reconhecido` em `erro` é um aviso que o ERP recusou: os `campos` mostram o que veio.
`tipo` vazio num aviso que não é o primeiro quer dizer que o ERP não reconheceu o evento; o nome
do campo certo deve estar em `campos`.

## 5. Se algo der errado
- **"Não foi possível criar a cobrança":** nada foi cobrado. O motivo aparece no pedido, em
  "Pagamento online". Os motivos mais comuns:
  - **403:** a chave e a InfiniteTag são de contas diferentes, ou a chave está errada ou foi
    excluída;
  - **`external_checkout_not_enabled`:** falta ligar "Habilitar checkout integrado", ou a
    InfiniteTag está errada.

  Corrija e use a opção 2 com o mesmo pedido. Se ele já venceu, use a opção 1.
- **Pagou e o pedido não confirmou:** use a opção 4. Se não resolver, pare e guarde o número do
  pedido. O dinheiro está na InfinitePay e pode ser estornado no app.

## 6. Limpeza
1. Cancele no ERP os pedidos de teste que sobraram e confira que não há nada em "Pagamentos para
   conferir".
2. Tire o produto de teste do site e desative-o.
3. Revogue a credencial "Validação de pagamento".
4. Desligue **Aceitar pagamento online** até o checkout do site ficar pronto.

Os pedidos cancelados continuam no histórico: o ERP não apaga registro.

## 7. Resultados
| Teste | Data | Resultado |
| --- | --- | --- |
| T1 Pix | 22/12/2026 | Passou. Checkout liberado, link criado e pedido confirmado pelo aviso. R$ 1,00 sem taxa, transferido na hora de "a liquidar" para a conta de destino. Antes, a InfiniteTag errada fez a InfinitePay recusar o link |
| T2 Cartão: parcelas, líquido no ERP e no app | | **Não testado**, por decisão do proprietário em 22/12/2026. Conferir na primeira venda real |
| T3 Aviso de liberação: chegou? quando? tipo? | | **Não testado** no cartão (depende do T2). No Pix, só o aviso `paid` estava registrado até a tarde de 22/12/2026 |
| T4 Estorno: aviso chegou? taxa voltou? | 22/12/2026 | Pix: reembolso registrado no ERP e estorno feito no app, mas nenhum aviso de estorno registrado. A equipe confirma à mão. Taxa do cartão: não testada |
| T5 Link vencido | | **Não testado** |
| T6 7x ou mais | | **Não testado** |

O tipo do evento vem no campo `event_type`.

### Na primeira venda real no cartão
Confira no app e no ERP, nesta ordem: o pedido foi confirmado sozinho; o valor líquido é igual; o
dinheiro saiu sozinho de "A receber da InfinitePay" em 1 dia útil. Se não saiu, use **Já caiu**.
