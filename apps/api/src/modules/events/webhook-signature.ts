import { createHmac, randomBytes } from 'node:crypto';
import { webhookSignedContent } from '@erp-mafa/storefront-contracts';

// ADR-0023: segredo próprio da assinatura, separado da credencial (que só
// existe como hash argon2 e não serve de chave HMAC).
export const generateWebhookSecret = () =>
  `whsec_${randomBytes(32).toString('base64url')}`;

/** HMAC-SHA256 em hexadecimal de `${timestamp}.${eventId}.${corpo}`. */
export function signWebhook(
  secret: string,
  timestamp: number,
  eventId: string,
  rawBody: string,
) {
  return createHmac('sha256', secret)
    .update(webhookSignedContent(timestamp, eventId, rawBody))
    .digest('hex');
}
