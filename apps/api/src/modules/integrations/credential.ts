import { createHash, randomBytes } from 'node:crypto';
import { CREDENTIAL_PATTERN } from '@erp-mafa/storefront-contracts';

const ALPHANUMERIC =
  'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';

// mfs_<prefixo>_<segredo>: o prefixo (12 caracteres, público) localiza a
// credencial; o segredo (256 bits) só é mostrado uma vez, na criação.
export function generateCredential() {
  const prefix = Array.from(
    randomBytes(12),
    (byte) => ALPHANUMERIC[byte % ALPHANUMERIC.length],
  ).join('');
  const secret = randomBytes(32).toString('base64url');
  return { prefix, secret, token: `mfs_${prefix}_${secret}` };
}

export function parseCredential(token: string) {
  const match = CREDENTIAL_PATTERN.exec(token);
  return match ? { prefix: match[1], secret: match[2] } : null;
}

export const looksLikeChannelCredential = (token: string) =>
  token.startsWith('mfs_');

export const fingerprint = (secret: string) =>
  createHash('sha256').update(secret).digest('hex');
