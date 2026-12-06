import { ESLint } from 'eslint';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// ADR-0015, decisão 5 e critério de validação: o lint falha se o site
// importar de apps/api, apps/web ou packages/ui.
const cwd = join(__dirname, '..', '..');
const eslint = new ESLint({ cwd });

async function violations(code: string) {
  const [result] = await eslint.lintText(code, {
    filePath: join(cwd, 'src/lib/exemplo.ts'),
  });
  return result.messages
    .filter((message) => message.ruleId === 'no-restricted-imports')
    .map((message) => message.message);
}

describe('regra de importação do ERP', () => {
  it.each([
    "import { AppError } from '../../../api/src/common/errors/app-error';",
    "import { session } from '../../web/src/lib/session';",
    "import { Button } from '@erp-mafa/ui';",
    "import tokens from '@erp-mafa/design-tokens';",
    "import { x } from 'apps/api/src/main';",
    "import { y } from '../../../../packages/ui/src/button';",
  ])(
    'recusa %s',
    async (code) => {
      expect(await violations(code)).toEqual([
        expect.stringContaining('ADR-0015'),
      ]);
    },
    30_000,
  );

  it('aceita o pacote de contratos', async () => {
    expect(
      await violations(
        "import { STOREFRONT_SCOPES } from '@erp-mafa/storefront-contracts';",
      ),
    ).toEqual([]);
  }, 30_000);
});
