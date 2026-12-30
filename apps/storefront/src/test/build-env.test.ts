import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../..');

// O Turborepo esconde do build toda variável fora do turbo.json. Uma página
// estática que leia uma delas sai errada, sem erro nenhum: foi assim que a
// sacola e o checkout deram 404 com CHECKOUT_ENABLED=true no Vercel.
// Aqui ficam as lidas só no servidor, a cada pedido. Nenhum segredo precisa
// chegar ao build.
const RUNTIME_ONLY = [
  'EMAIL_FROM',
  'EMAIL_REPLY_TO',
  'ERP_API_BASE_URL',
  'ERP_API_PROTECTION_BYPASS_SECRET',
  'ERP_UPLOADS_BASE_URL',
  'ERP_WEBHOOK_SECRET',
  'NODE_ENV', // definida pelo próprio Next.js
  'RESEND_API_KEY',
  'RESEND_API_URL',
  'SITE_SECRET',
  'STOREFRONT_API_CREDENTIAL',
  'STOREFRONT_DATABASE_URL',
];

it('toda variável lida pelo site está no turbo.json ou na lista do servidor', () => {
  const turbo = JSON.parse(readFileSync(join(ROOT, 'turbo.json'), 'utf8')) as {
    tasks: { build: { env: string[] } };
  };
  const known = new Set([...turbo.tasks.build.env, ...RUNTIME_ONLY]);
  const files = readdirSync(join(ROOT, 'src'), {
    recursive: true,
    encoding: 'utf8',
  }).filter(
    (file) =>
      /\.tsx?$/.test(file) &&
      !/\.test\.tsx?$/.test(file) &&
      !file.startsWith('generated'),
  );
  const unknown = files.flatMap((file) =>
    [
      ...readFileSync(join(ROOT, 'src', file), 'utf8').matchAll(
        /\benv\.([A-Z][A-Z0-9_]+)|\benv\[['"]([A-Z][A-Z0-9_]+)['"]\]/g,
      ),
    ]
      .map((match) => match[1] ?? match[2])
      .filter((name) => !known.has(name))
      .map((name) => `${name} (${file})`),
  );
  expect(unknown).toEqual([]);
});
