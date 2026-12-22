#!/usr/bin/env node
// Validação da InfinitePay com pagamento real (Fase 4, PR-E; ADR-0024).
// Roteiro: docs/operations/validacao-infinitepay.md
//
//   node scripts/validacao/pagamento-real.mjs
//
// Faz o papel do site, que ainda não tem checkout: cria o pedido pelas rotas
// do canal, pede o link e acompanha a confirmação. Cria pedidos DE VERDADE na
// produção. A credencial é digitada na hora, sem aparecer, e não é gravada.
// Só aceita produto barato, para um engano não custar caro.
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';

const PRODUCTION = 'https://erp-mafa-api.vercel.app/api/v1';
const RETURN_URL = 'https://mafa-storefront.vercel.app/';
const MAX_PRICE = 20;
const CREDENTIAL = /^mfs_[A-Za-z0-9]{12}_[A-Za-z0-9_-]{43}$/;

const API = process.env.API_BASE_URL ?? PRODUCTION;
if (
  API !== PRODUCTION &&
  !/^http:\/\/(localhost|127\.0\.0\.1):\d+\/api\/v1$/.test(API)
) {
  console.error('Recusado: API_BASE_URL só pode ser local.');
  process.exit(1);
}

const terminal = Boolean(process.stdin.isTTY);
const rl = createInterface({
  input: process.stdin,
  output: process.stdout,
  terminal,
});
let hidden = false;
const write = rl._writeToOutput?.bind(rl);
if (write) rl._writeToOutput = (text) => (hidden ? undefined : write(text));
const lines = rl[Symbol.asyncIterator]();

async function ask(question, { secret = false } = {}) {
  process.stdout.write(question);
  hidden = secret;
  const { value, done } = await lines.next();
  hidden = false;
  if (secret && terminal) process.stdout.write('\n');
  if (done) process.exit(0);
  return value.trim();
}

const money = (value) =>
  Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const time = (value) =>
  new Date(value).toLocaleTimeString('pt-BR', { timeZone: 'America/Sao_Paulo' });
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let credential = '';
async function call(method, path, body, headers = {}) {
  let response;
  try {
    response = await fetch(`${API}/storefront${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${credential}`,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...headers,
      },
      body: body ? JSON.stringify(body) : undefined,
      redirect: 'error',
      signal: AbortSignal.timeout(30_000),
    });
  } catch {
    throw new Error('A API não respondeu. Tente de novo.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok)
    throw new Error(
      `${data?.error?.message ?? 'Erro na API.'} (${response.status} ${data?.error?.code ?? ''})`,
    );
  return data;
}

let customer = null;
async function askCustomer() {
  console.log('\nSeus dados, para o pedido (o CEP precisa ser atendido):');
  customer = {
    customer: {
      name: await ask('  Nome: '),
      email: await ask('  E-mail: '),
      whatsapp: await ask('  WhatsApp com DDD: '),
    },
    shippingAddress: {
      cep: await ask('  CEP: '),
      street: await ask('  Rua: '),
      number: await ask('  Número: '),
      district: await ask('  Bairro: '),
      city: await ask('  Cidade: '),
      state: await ask('  UF: '),
    },
  };
}

async function createOrder() {
  const { items } = await call('GET', '/catalog/products');
  const options = items.flatMap((product) =>
    product.variants
      .filter(
        (variant) =>
          variant.availability !== 'unavailable' &&
          Number(variant.price) <= MAX_PRICE,
      )
      .map((variant) => ({ name: product.name, ...variant })),
  );
  if (!options.length) {
    console.log(
      `Nenhum produto publicado e disponível de até ${money(MAX_PRICE)}. Veja o preparo no roteiro.`,
    );
    return null;
  }
  options.forEach((option, index) =>
    console.log(
      `  ${index + 1}. ${option.name} (${option.sku}) ${money(option.price)}`,
    ),
  );
  const chosen = options[Number(await ask('Produto: ')) - 1];
  if (!chosen) {
    console.log('Opção inválida.');
    return null;
  }
  if (!customer) await askCustomer();
  const go = await ask(
    `Criar um pedido real de ${money(chosen.price)}? (s/n) `,
  );
  if (go.toLowerCase() !== 's') return null;

  const reference = `validacao-${randomUUID()}`;
  let order;
  try {
    order = await call(
      'POST',
      '/orders',
      {
        externalReference: reference,
        ...customer,
        items: [
          {
            productVariantId: chosen.id,
            quantity: 1,
            unitPrice: Number(chosen.price).toFixed(2),
          },
        ],
      },
      { 'Idempotency-Key': reference },
    );
  } catch (error) {
    customer = null; // Pode ser um dado digitado errado: pergunta de novo.
    throw error;
  }
  console.log(
    `\nPedido #${order.number} criado. Vence às ${time(order.expiresAt)}.`,
  );
  return order.number;
}

async function requestLink(number) {
  const charge = await call('POST', `/orders/${number}/payment`, {
    returnUrl: RETURN_URL,
  });
  console.log(`\nPague ${money(charge.amount)} neste link:`);
  console.log(`  ${charge.checkoutUrl}`);
  if (charge.expiresAt) console.log(`O link vence às ${time(charge.expiresAt)}.`);
}

// Só lê o pedido: se ele mudar para pago, foi o aviso da InfinitePay.
async function waitForNotice(number) {
  const minutes = Number(process.env.WAIT_MINUTES ?? 10);
  console.log(
    `\nEsperando o aviso da InfinitePay por até ${minutes} min. Não use a opção 4 enquanto isso.`,
  );
  const end = Date.now() + minutes * 60_000;
  for (;;) {
    const order = await call('GET', `/orders/${number}`);
    if (order.paidAt) {
      console.log(
        `Pedido #${number} confirmado pelo aviso às ${time(order.paidAt)}.`,
      );
      return;
    }
    if (order.status === 'cancelled') {
      console.log(`Pedido #${number} cancelado ou vencido, sem confirmação.`);
      return;
    }
    if (Date.now() >= end) break;
    await sleep(Math.min(5_000, Math.max(0, end - Date.now())));
  }
  console.log('O aviso não confirmou o pedido. Anote isso e use a opção 4.');
}

async function checkReturn(number) {
  console.log(
    '\nDepois de pagar, a InfinitePay leva você ao site. Copie o endereço inteiro dessa página.',
  );
  const text = await ask('Endereço: ');
  if (!URL.canParse(text)) {
    console.log('Endereço inválido.');
    return;
  }
  const params = new URL(text).searchParams;
  // Os nomes dos campos interessam à validação; os valores, não.
  console.log(`Campos recebidos: ${[...params.keys()].join(', ') || 'nenhum'}`);
  const refs = {
    orderNsu: params.get('order_nsu'),
    slug: params.get('slug'),
    transactionNsu: params.get('transaction_nsu'),
  };
  if (Object.values(refs).some((value) => !value)) {
    console.log(
      'Faltam order_nsu, slug ou transaction_nsu. Anote os campos acima.',
    );
    return;
  }
  const result = await call('POST', `/orders/${number}/payment/check`, refs);
  const label = {
    confirmed: 'confirmado',
    pending: 'ainda não confirmado',
    under_review: 'pago, mas com diferença: veja Pedidos no ERP',
  }[result.payment];
  console.log(`Pagamento ${label}. Pedido: ${result.orderStatus}.`);
}

async function cancelOrder(number) {
  const order = await call('POST', `/orders/${number}/cancel`, {
    reason: 'Teste de pagamento',
  });
  console.log(`Pedido #${number}: ${order.status}.`);
}

async function main() {
  console.log(
    API === PRODUCTION
      ? 'PRODUÇÃO: os pedidos e pagamentos são de verdade.\n'
      : `Ambiente local: ${API}\n`,
  );
  credential = await ask('Credencial do canal (não aparece ao digitar): ', {
    secret: true,
  });
  if (!CREDENTIAL.test(credential)) {
    console.error('Credencial em formato inválido.');
    process.exitCode = 1;
    return;
  }
  const ping = await call('GET', '/ping');
  console.log(`Conectado a ${ping.company.name}.`);

  let number = null;
  const target = async () => {
    const typed = await ask(`Número do pedido${number ? ` [${number}]` : ''}: `);
    const value = typed || String(number ?? '');
    if (!/^\d+$/.test(value)) throw new Error('Número inválido.');
    return (number = Number(value));
  };
  for (;;) {
    console.log(`
1. Criar pedido e pedir o link
2. Pedir o link de um pedido
3. Esperar o aviso da InfinitePay
4. Consultar pela volta do cliente
5. Cancelar pedido não pago
0. Sair`);
    const option = await ask('Opção: ');
    try {
      if (option === '0') return;
      if (option === '1') {
        const created = await createOrder();
        if (created) {
          number = created;
          await requestLink(number);
          await waitForNotice(number);
        }
      } else if (option === '2') await requestLink(await target());
      else if (option === '3') await waitForNotice(await target());
      else if (option === '4') await checkReturn(await target());
      else if (option === '5') await cancelOrder(await target());
    } catch (error) {
      console.log(`Erro: ${error.message}`);
    }
  }
}

try {
  await main();
} catch (error) {
  console.error(`Erro: ${error.message}`);
  process.exitCode = 1;
} finally {
  rl.close();
}
