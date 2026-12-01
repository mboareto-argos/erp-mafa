# ADR-0008 — API de integração por canal, separada dos usuários

## Status
Aceito (01/12/2026). Nada foi implementado.

Revisado em 01/12/2026, na Fase 0, para incorporar:
- K2: disponibilidade sem estoque exato;
- K4: limite de requisições entre instâncias;
- o contexto da transação no guard;
- o acesso pela URL de domínio.

Aprovado pelo proprietário.

Corresponde ao ADR-004 da consolidação de decisões da integração com o e-commerce.

## Contexto
O e-commerce será uma aplicação independente. No ERP atual:
- **Login:** toda rota autenticada usa `JwtAuthGuard` com token de usuário. O
  `JwtStrategy` confere o `Membership` a cada requisição, e o
  `TenantTransactionInterceptor` abre uma transação com
  `app.current_company_id` para o RLS.
- **Rota pública:** a única é `GET /api/v1/public/receipts/:token` (ADR-0004).
- **Proteções ausentes:** não há credencial de sistema, escopos, limite de requisições nem
  cabeçalhos de segurança.
- **Idempotência:** existe (`IdempotencyService`), mas o cabeçalho é opcional.
- **Custo exposto:** `GET /catalog/products/:id` devolve `prices` com `cost_price`.
- **CORS:** a API não habilita CORS. O web do ERP é um BFF que chama a API do servidor.

## Problema
O e-commerce precisa ler catálogo e criar pedidos sem ser uma pessoa da equipe, sem ver
dados internos e sem que uma falha de segurança no site abra o ERP inteiro.

## Decisão
1. O e-commerce **nunca** acessa o banco do ERP. Toda comunicação passa por uma API
   exclusiva, com prefixo próprio (proposto: `/api/v1/storefront`).
2. **Credencial de integração** distinta de `User`:
   - Pertence a uma empresa e a um canal.
   - O segredo é guardado só como hash.
   - Tem escopos, estado (ativa ou revogada) e data do último uso.
   - É criada e revogada por quem tem permissão administrativa, com auditoria.
3. Um guard próprio valida a credencial, resolve a empresa e abre a mesma transação com RLS
   usada hoje.
   - Token de usuário não abre rota de canal, e credencial de canal não abre rota da
     equipe.
   - A empresa nunca vem do corpo da requisição.
4. **Escopos mínimos:** `catalog:read`, `orders:write`, `orders:read`, `payments:write`.
   Cada rota declara o seu.
5. **Respostas por lista fechada de campos** (o mesmo princípio do recibo público). Nunca
   saem custo, margem, CMV, lucro, fornecedor, compras, taxa de forma de pagamento, conta
   financeira nem saldo exato de estoque. A disponibilidade é informada por estado.
6. **Idempotência obrigatória** nas rotas de canal que criam efeito (pedido, pagamento,
   cancelamento, reembolso), reaproveitando `IdempotencyService` e `idempotency_records`.
7. Limite de requisições por credencial nas rotas de canal e no login. A API roda como
   função no Vercel, com várias instâncias, então o contador **não** pode ficar em memória:
   ele usa o Postgres (contagem por credencial e janela) ou a regra de firewall do Vercel. A
   escolha é feita na análise da Fase 1 (Fase 0, K4).
8. **Disponibilidade sem estoque exato** (Fase 0, K2): a resposta traz só o estado
   (`available`, `on_order`, `unavailable`) e um limite fixo de quantidade por pedido,
   configurável pela empresa. Nunca traz o saldo.
9. **Contexto da transação:** o guard de canal preenche `request.user.companyId` para o
   `TenantTransactionInterceptor` abrir a transação com RLS. É isso que mantém atômicas a
   idempotência e a outbox (ADR-0013).
10. O e-commerce chama a API pelo domínio de produção ou de homologação, nunca pelas URLs
    de deploy do Vercel, que exigem login (Deployment Protection). A homologação usa
    domínio próprio ou token de bypass (ADR-0016).

## Alternativas consideradas
- **Usuário técnico com papel restrito.** Reaproveita o login, mas mistura pessoa e sistema,
  herda a sessão de refresh e não tem escopos. Rejeitada.
- **Acesso direto ao banco por réplica ou view.** Quebra o RLS como fronteira, acopla o
  site ao schema e expõe custo por engano. Rejeitada.
- **Rotas públicas sem credencial para o catálogo.** Mais simples, mas permite coleta de
  catálogo sem limite e mistura canais. Adiada: pode existir depois, só para leitura.

## Consequências positivas
- O isolamento por empresa (RLS) continua sendo a mesma fronteira para pessoas e sistemas.
- Revogar uma credencial corta o canal na hora, sem afetar a equipe.
- Novos canais (app, marketplace) usam o mesmo mecanismo com outros escopos.

## Consequências negativas
- Nova tabela, novo guard, tela de gestão de credenciais e testes de isolamento próprios.
- As respostas públicas duplicam parte do que as rotas internas devolvem, de propósito.

## Dependências
- Nenhuma decisão anterior. É pré-requisito de ADR-0009, 0012, 0007, 0013 e 0014.

## Pontos pendentes
- **Aprovado:** tudo acima.
- **Depende de decisão técnica:**
  - formato da credencial (token opaco ou JWT assinado pelo ERP);
  - assinatura HMAC também nas chamadas do e-commerce ao ERP, além do token;
  - valores do limite de requisições.

## Critérios de validação
- Credencial da empresa A não lê nem cria nada da empresa B (teste no padrão
  `*-tenant.integration-spec.ts`, com RLS ativo).
- Token de usuário recebe 401 nas rotas de canal; credencial de canal recebe 401 nas rotas
  da equipe.
- Credencial sem o escopo exigido recebe 403.
- Teste automatizado falha se `costPrice`, `margin`, `unitCostAtSale`,
  `cmvCalculated`, `supplier` ou `quantityAvailable` aparecerem em qualquer resposta de canal.
- Credencial revogada é recusada na requisição seguinte.
- Duas requisições simultâneas com a mesma `Idempotency-Key` produzem um único efeito e a
  mesma resposta.
- O limite de requisições vale mesmo com chamadas distribuídas entre instâncias.
