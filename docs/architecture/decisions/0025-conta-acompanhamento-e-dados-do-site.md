# ADR-0025 — Conta, acompanhamento do pedido, e-mail e dados do site

## Status
Aceito (23/12/2026). O proprietário aprovou o plano da Fase 5 e as decisões D32 a D45. Este
ADR registra as D34 a D40, D42 e D44, e detalha o cache e o recebimento de avisos. Nada foi
implementado.

Fecha, sem editar o ADR-0017, o que ele deixou para a Fase 5: provedor de e-mail e validade do
código e do link de acompanhamento. Os textos de privacidade e os prazos de retenção continuam
dependendo de validação jurídica.

## Contexto
O ADR-0017 definiu compra sem conta, conta opcional por código no e-mail e link de
acompanhamento com token. O ADR-0023 definiu os avisos assinados que o ERP envia. O site ainda
não tem tabela de negócio, envio de e-mail nem rota que receba os avisos.

Cada pedido não pago reserva estoque por 30 minutos (D13). Uma rota pública de pedido permite
que alguém prenda o estoque sem pagar.

## Decisão

### E-mail (D34, D35)
1. O provedor é o **Resend**, com remetente de `mafastore.com.br`. O envio fica atrás de uma
   porta do site, com um adaptador falso para os testes. A chave fica só no servidor.
2. O site envia só e-mail de serviço: código de entrada e pedido recebido, pago, enviado,
   entregue ou cancelado. A divulgação continua nas campanhas do ERP.
3. Cada e-mail de pedido sai no máximo uma vez por pedido e estado. O e-mail não traz endereço,
   CPF nem telefone.
4. Se o e-mail falhar, a compra continua: o número e o link do pedido também aparecem na tela.

### Entrada por código (D36)
5. O código tem 6 dígitos, vale 10 minutos, serve uma vez e aceita até 5 tentativas. Pedir
   outro código invalida o anterior. O banco guarda só o HMAC do código, com segredo do
   servidor.
6. A resposta ao pedido de código é sempre a mesma, exista ou não a conta.
7. A sessão dura 30 dias, em cookie `HttpOnly`, `Secure` e `SameSite=Lax`. O banco guarda só o
   hash do token. Sair encerra a sessão no servidor.
8. Quem entra vê os pedidos feitos com aquele e-mail, inclusive os feitos sem conta, porque o
   código prova o acesso ao e-mail.

### Link de acompanhamento (D37)
9. O token é um HMAC-SHA256 do id e da versão do pedido no site, com segredo do servidor. O
   banco guarda só o hash. O servidor consegue refazer o link para os próximos e-mails sem
   guardar o token.
10. Revogar aumenta a versão, e o link antigo deixa de abrir.
11. O link vale até 90 dias depois da entrega ou do cancelamento.
12. A página mostra só número, itens, total, estado, cidade e prazo. Nunca mostra nome, contato,
    endereço ou CPF. Ela usa `noindex` e `Referrer-Policy: no-referrer`, e o token não vai para
    o log.

### Volta do pagamento (D38)
13. O `returnUrl` enviado à InfinitePay leva um identificador aleatório de uso único, sem
    relação com o token de acompanhamento.
14. Na volta, o site confere o pagamento no ERP, troca o identificador por um cookie de acesso
    àquele pedido e redireciona para uma página sem parâmetros. Um identificador já usado não
    abre o pedido.
15. Só a resposta `confirmed` do ERP mostra o pedido como pago. Os parâmetros da URL nunca são
    prova de pagamento.

### Dados no banco do site (D39, D40, D44)
16. O site guarda, por pedido: número, referência externa, e-mail, itens com nome e preço da
    compra, total, estado e datas.
17. Nome, WhatsApp, endereço e CPF passam pelo servidor do site direto para o ERP e **não** são
    gravados no site nem no log. Se o envio falhar, o formulário continua no navegador, e a nova
    tentativa usa a mesma `Idempotency-Key`.
18. O e-mail de um pedido sem conta é apagado quando o link de acompanhamento vence.
19. Sacola e favoritos sem conta ficam no navegador. Na entrada, eles se juntam aos da conta,
    sem duplicar e respeitando o limite por pedido (D14).
20. O consentimento de marketing é uma caixa separada e desmarcada, fora do aceite da compra.
    Ele vai para o ERP no pedido, com a origem `site`. Não marcar a caixa não altera um
    consentimento que já existe.
21. Excluir a conta apaga os dados dela no site e tira o e-mail dos pedidos. O cadastro no ERP é
    anonimizado pela equipe, sem apagar vendas (ADR-0017, item 6).

### Proteção contra abuso (D42)
22. Até 3 pedidos não pagos ao mesmo tempo por e-mail. Também há limite de pedidos e de códigos
    por IP e de códigos por e-mail. Os valores ficam em variáveis de ambiente.
23. Os contadores ficam no banco do site, porque o Vercel roda várias instâncias. O IP é
    guardado só como HMAC, pelo tempo da janela.
24. O limite do ERP por credencial (ADR-0008) continua valendo e é compartilhado por todos os
    clientes do site. Por isso o catálogo é lido do cache.

### Cache e avisos do ERP
25. O catálogo fica em cache no servidor, com vencimento de 10 minutos, e o aviso
    `catalog.updated` o renova antes. Sacola e checkout consultam preço, disponibilidade e CEP
    sem cache.
26. A rota de avisos confere, nesta ordem: assinatura em tempo constante sobre o corpo cru,
    carimbo de até 5 minutos e contrato. O que falha é recusado sem efeito.
27. O id do aviso vai para uma inbox. Um aviso repetido e já concluído responde sucesso sem novo
    efeito. Um aviso só é marcado como concluído depois do efeito; se falhar, a rota responde
    erro e o ERP tenta de novo (ADR-0023).
28. O aviso de pedido serve só de sinal: o site consulta o pedido no ERP e grava o estado que
    ele responder. Assim, avisos fora de ordem não fazem o estado voltar.

## Alternativas consideradas
- **Guardar o token do link em texto.** Mais simples, mas quem lesse o banco abriria todos os
  pedidos. Rejeitada.
- **Guardar o endereço na conta.** Agilizaria a próxima compra, mas aumenta os dados pessoais
  no site. Adiada.
- **Usar o link de acompanhamento como volta do pagamento.** Entregaria o token ao provedor.
  Rejeitada.
- **Site sem cache.** Sempre atual, mas mais lento e perto do limite por credencial. Rejeitada.
- **SMTP da hospedagem do domínio.** Evitaria mais um fornecedor, mas daria menos controle sobre
  a entrega e as repetições. Rejeitada.

## Consequências positivas
- Um vazamento do banco do site não expõe endereço, CPF nem telefone, e não abre pedidos.
- O estado do pedido vem sempre do ERP, mesmo com aviso perdido, repetido ou fora de ordem.
- Trocar o provedor de e-mail muda só o adaptador.

## Consequências negativas
- O cliente digita o endereço em cada compra.
- O site depende de mais um fornecedor, que recebe o e-mail do cliente fora do Brasil. Isso
  precisa constar na política de privacidade.
- Um catálogo alterado pode aparecer desatualizado por até 10 minutos se o aviso falhar. O
  pedido continua protegido, porque o ERP recalcula o preço.
- Os limites reduzem os pedidos falsos, mas não os eliminam.

## Dependências
- ADR-0008, ADR-0013, ADR-0015, ADR-0017, ADR-0023 e ADR-0024.
- Conta no Resend e registros de DNS do domínio, criados pelo proprietário antes do PR-D.

## Pontos pendentes
- **Validação jurídica:** política de privacidade, retenção e base legal.
- **No PR-C:** como o aviso do ERP alcança o site de prévia, que pede login do Vercel.
- **No PR-D:** valores iniciais dos limites por IP.

## Critérios de validação
- Código vencido, já usado ou com 5 erros não abre sessão, e a resposta não revela se o e-mail
  tem conta.
- O link de um pedido não abre outro, deixa de abrir quando revogado ou vencido e não mostra
  dado pessoal.
- Depois de uma compra, nenhum campo do banco nem do log do site contém nome, WhatsApp,
  endereço ou CPF.
- Aviso com assinatura errada ou carimbo antigo é recusado; aviso repetido gera um só efeito e
  um só e-mail.
- O quarto pedido não pago com o mesmo e-mail é recusado.
- Abrir a volta do pagamento sem `confirmed` do ERP nunca mostra "pago".
