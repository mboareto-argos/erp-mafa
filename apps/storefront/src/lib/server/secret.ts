import 'server-only';
import { createHash, createHmac } from 'node:crypto';

// Um segredo só (SITE_SECRET), com um rótulo por uso: o valor de um uso nunca
// serve em outro (ADR-0025, itens 9, 13 e 23).
type Purpose = 'pedido' | 'link' | 'volta' | 'acesso' | 'limite';

export function siteSecret(env = process.env): string | null {
  const value = env.SITE_SECRET ?? '';
  return value.length >= 32 ? value : null;
}

const digest = (purpose: Purpose, value: string) => {
  const secret = siteSecret();
  if (!secret) throw new Error('SITE_SECRET ausente ou curto.');
  return createHmac('sha256', secret).update(`${purpose}\0${value}`).digest();
};

export const sign = (purpose: Purpose, value: string) =>
  digest(purpose, value).toString('base64url');

/** UUID sempre igual para o mesmo conteúdo, sem revelar o conteúdo. */
export function signedUuid(purpose: Purpose, value: string) {
  const bytes = digest(purpose, value).subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x80;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString('hex');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
}

export const sha256 = (value: string) =>
  createHash('sha256').update(value).digest('hex');
