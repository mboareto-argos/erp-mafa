import { defineConfig, globalIgnores } from 'eslint/config';
import nextVitals from 'eslint-config-next/core-web-vitals';
import nextTs from 'eslint-config-next/typescript';
import eslintPluginPrettierRecommended from 'eslint-plugin-prettier/recommended';

// ADR-0015, decisão 5: o site não importa nada do ERP. Só o pacote de
// contratos (@erp-mafa/storefront-contracts) é compartilhado.
export const ERP_IMPORT_RESTRICTION = {
  patterns: [
    {
      regex:
        '^@erp-mafa/(api|web|ui|shared-types|design-tokens)(/|$)|(^|/)apps/(api|web)(/|$)|(^|/)packages/ui(/|$)|^(\\.\\./)+(api|web)(/|$)',
      message:
        'O site não importa código do ERP (ADR-0015). Use a API de canal e @erp-mafa/storefront-contracts.',
    },
  ],
};

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  eslintPluginPrettierRecommended,
  {
    rules: {
      'prettier/prettier': ['error', { endOfLine: 'auto' }],
      'no-restricted-imports': ['error', ERP_IMPORT_RESTRICTION],
    },
  },
  globalIgnores([
    '.next/**',
    'out/**',
    'build/**',
    'next-env.d.ts',
    // Referência do protótipo V18: não compila nem passa por lint.
    'prototype/**',
    'src/generated/**',
  ]),
]);

export default eslintConfig;
