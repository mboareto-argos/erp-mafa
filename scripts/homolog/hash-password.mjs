#!/usr/bin/env node
// Gera o hash argon2id da senha de HOMOLOGAÇÃO, usado por
// scripts/homolog/anonymize.sql (decisão D6 da Fase 1: todos os usuários da
// equipe passam a ter esta senha na homologação, nunca a de produção).
//
//   docker compose exec app node scripts/homolog/hash-password.mjs
//
// A senha é digitada no terminal e não fica em argumento nem em variável de
// ambiente. Só o hash é impresso.
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline/promises';
import { stdin, stdout } from 'node:process';

const require = createRequire(new URL('../../apps/api/package.json', import.meta.url));
const argon2 = require('argon2');

const rl = createInterface({ input: stdin, output: stdout });
const password = (await rl.question('Senha de homologação (mínimo 12 caracteres): ')).trim();
rl.close();

if (password.length < 12) {
  console.error('Recusado: use ao menos 12 caracteres.');
  process.exit(1);
}

// Mesmo algoritmo do login (apps/api/src/modules/identity/users/users.service.ts).
console.log(await argon2.hash(password, { type: argon2.argon2id }));
