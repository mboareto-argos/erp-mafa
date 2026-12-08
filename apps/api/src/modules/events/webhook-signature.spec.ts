import { createHmac } from 'node:crypto';
import { WEBHOOK_SECRET_PATTERN } from '@erp-mafa/storefront-contracts';
import { generateWebhookSecret, signWebhook } from './webhook-signature';

describe('assinatura do webhook (ADR-0023)', () => {
  it('gera segredo no formato whsec_ e diferente a cada vez', () => {
    const a = generateWebhookSecret();
    expect(a).toMatch(WEBHOOK_SECRET_PATTERN);
    expect(generateWebhookSecret()).not.toBe(a);
  });

  it('assina carimbo, id e corpo; qualquer mudança troca a assinatura', () => {
    const secret = 'whsec_teste';
    const body = '{"id":"e1"}';
    const signature = signWebhook(secret, 1765000000, 'e1', body);
    expect(signature).toBe(
      createHmac('sha256', secret)
        .update(`1765000000.e1.${body}`)
        .digest('hex'),
    );
    expect(signWebhook(secret, 1765000001, 'e1', body)).not.toBe(signature);
    expect(signWebhook(secret, 1765000000, 'e2', body)).not.toBe(signature);
    expect(signWebhook(secret, 1765000000, 'e1', `${body} `)).not.toBe(
      signature,
    );
    expect(signWebhook('whsec_outro', 1765000000, 'e1', body)).not.toBe(
      signature,
    );
  });
});
