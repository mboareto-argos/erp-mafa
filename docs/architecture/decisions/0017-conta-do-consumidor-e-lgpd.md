# ADR-0017 — Conta do consumidor e proteção de dados pessoais

## Status
Aceito (01/12/2026), aprovado pelo proprietário na Fase 0. Os textos de privacidade e o prazo
de retenção dependem de validação jurídica. Nada foi implementado.

## Contexto
O ADR-0008 decide que consumidores nunca viram `User` do ERP. O ERP tem `Customer` com nome,
WhatsApp, telefone, e-mail, Instagram, aniversário e consentimento de marketing (data,
origem e saída), com as origens `in_person`, `whatsapp`, `instagram` e `other`. Não há
endereço nem CPF.

O protótipo do site guarda no navegador: favoritos, sacola, perfil do consultor, diário de
prova, datas importantes, preferências de aviso e pedidos de demonstração.

O recibo público por token (ADR-0004) é o precedente do ERP para mostrar dados a quem não
tem login.

## Problema
O site precisa identificar o comprador, deixar que ele acompanhe o pedido e guardar
preferências, sem criar um segundo cadastro comercial, sem expor dados de um cliente a
outro e cumprindo a LGPD (finalidade, consentimento, acesso e exclusão).

## Decisão
1. **Compra sem conta** é permitida. O comprador informa nome, e-mail, WhatsApp e endereço,
   e o CPF é opcional (ADR-0010).
2. **Conta opcional, por e-mail com código de uso único**, sem senha. A conta, a sessão, os
   favoritos, a sacola, o perfil do consultor, o diário de prova, as datas e as
   preferências ficam no **banco do e-commerce** (ADR-0015).
3. O ERP recebe só o que precisa para vender e entregar: o cadastro comercial do cliente,
   endereço, CPF quando houver e consentimento de marketing, com a origem nova `site`. O
   vínculo entre a conta do site e o `Customer` do ERP é a referência externa (ADR-0012).
4. **Acompanhamento sem login:** cada pedido tem um link com token secreto, no mesmo molde
   do recibo público (ADR-0004), com lista fechada de campos e revogável.
5. **Consentimento:** o marketing é opcional e separado do aceite da compra, e o descadastro
   é sempre possível. O ERP já registra data, origem e saída, e o site envia essas
   informações.
6. **Direitos do titular:**
   - acesso e exclusão da conta no site;
   - no ERP, o cadastro comercial é anonimizado, sem apagar vendas, que são imutáveis e
     precisam continuar para fins fiscais e contábeis;
   - o pedido fica registrado na auditoria.
7. **Minimização:** nada de dados pessoais em logs, eventos ou URLs. Os eventos levam ids e
   números de pedido, não nomes nem endereços.

## Alternativas consideradas
- **Conta obrigatória.** Aumenta o abandono no checkout. Rejeitada.
- **Login com senha.** Exige recuperação de senha e armazenamento de hash sem benefício
  claro. Rejeitada para o MVP.
- **Login social.** Pode vir depois. Adiada.
- **Conta do consumidor no ERP.** Mistura sistema interno e público. Rejeitada (ADR-0008).

## Consequências positivas
- Checkout mais curto, com conta opcional.
- O ERP continua com um só cadastro comercial por cliente.
- Dados de preferência e comportamento ficam fora do ERP, reduzindo o que ele precisa
  proteger.

## Consequências negativas
- O banco do site também guarda dados pessoais e precisa de backup, acesso restrito e
  rotina de exclusão.
- O envio do código por e-mail depende de um provedor de e-mail, que hoje o projeto não
  tem.
- Unir cliente do WhatsApp e do site depende da regra de identificação (ADR-0012), que pode
  errar em casos ambíguos.

## Dependências
- ADR-0015 (banco do e-commerce), ADR-0012 (identificação do cliente), ADR-0008 (escopos).

## Pontos pendentes
- **Aprovado:** compra sem conta, conta por código, divisão dos dados entre site e ERP,
  link de acompanhamento, anonimização em vez de exclusão de vendas.
- **Depende de validação jurídica:** política de privacidade, prazo de retenção e base
  legal de cada dado.
- **Depende de decisão técnica na Fase 5:** provedor de e-mail e tempo de validade do
  código e do link de acompanhamento.

## Critérios de validação
- Um pedido sem conta é criado e acompanhado pelo link, sem login.
- O link de um pedido não mostra nenhum dado de outro pedido e pode ser revogado.
- Nenhum log, evento ou URL contém nome, e-mail, telefone, endereço ou CPF.
- Um pedido de exclusão remove a conta do site e anonimiza o cadastro no ERP, e as vendas
  continuam nos relatórios.
- O consentimento de marketing do site chega ao ERP com a origem `site`.
