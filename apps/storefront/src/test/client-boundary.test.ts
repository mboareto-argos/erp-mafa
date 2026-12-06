import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

// A credencial de canal fica só no servidor (ADR-0015, decisão 6). Este
// teste trava os caminhos pelos quais ela vazaria para o navegador; o
// build ainda é conferido por scripts/check-client-bundle.mjs no CI.
const SRC = join(__dirname, '..');

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : [path];
  });
}

const sources = files(SRC).filter(
  (path) => /\.(ts|tsx)$/.test(path) && !path.includes('/generated/'),
);
const read = (path: string) => readFileSync(path, 'utf8');

describe('fronteira servidor/navegador', () => {
  it('todo módulo em lib/server importa server-only', () => {
    const server = sources.filter(
      (path) => path.includes('/lib/server/') && !path.endsWith('.test.ts'),
    );
    expect(server.length).toBeGreaterThan(0);
    for (const path of server)
      expect(read(path), relative(SRC, path)).toMatch(
        /^import 'server-only';/m,
      );
  });

  it('nenhum Client Component importa lib/server', () => {
    for (const path of sources.filter((p) =>
      /^['"]use client['"]/m.test(read(p)),
    ))
      expect(read(path), relative(SRC, path)).not.toMatch(/lib\/server/);
  });

  it('a credencial nunca é lida por variável pública', () => {
    for (const path of sources)
      expect(read(path), relative(SRC, path)).not.toMatch(
        /NEXT_PUBLIC_[A-Z_]*(CREDENTIAL|SECRET|DATABASE)/,
      );
  });
});
