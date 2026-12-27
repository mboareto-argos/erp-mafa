import 'server-only';

// Porta de envio de e-mail (ADR-0025, item 1): trocar de provedor muda só o
// adaptador.
export type EmailMessage = {
  to: string;
  subject: string;
  html: string;
  text: string;
  /** Repetir com a mesma chave não envia de novo. */
  idempotencyKey: string;
};
export interface EmailSender {
  send(message: EmailMessage): Promise<void>;
}

/** Nunca carrega o destinatário nem o texto do provedor. */
export class EmailError extends Error {
  constructor(readonly status: number | null) {
    super(`Provedor de e-mail respondeu ${status ?? 'nada'}`);
    this.name = 'EmailError';
  }
}

export function resendSender(
  config: {
    apiKey: string;
    from: string;
    replyTo?: string;
    url?: string;
  },
  fetchImpl: typeof fetch = fetch,
): EmailSender {
  return {
    async send({ to, subject, html, text, idempotencyKey }) {
      let response: Response;
      try {
        response = await fetchImpl(
          config.url || 'https://api.resend.com/emails',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${config.apiKey}`,
              'Content-Type': 'application/json',
              'Idempotency-Key': idempotencyKey,
            },
            body: JSON.stringify({
              from: config.from,
              to: [to],
              subject,
              html,
              text,
              ...(config.replyTo ? { reply_to: config.replyTo } : {}),
            }),
            cache: 'no-store',
            signal: AbortSignal.timeout(8000),
          },
        );
      } catch {
        throw new EmailError(null);
      }
      if (!response.ok) throw new EmailError(response.status);
    },
  };
}

/** `null` sem chave ou remetente: o site vende, mas não envia e-mail. */
export function emailSenderFromEnv(env = process.env): EmailSender | null {
  const { RESEND_API_KEY: apiKey, EMAIL_FROM: from } = env;
  if (!apiKey || !from) return null;
  return resendSender({
    apiKey,
    from,
    replyTo: env.EMAIL_REPLY_TO,
    url: env.RESEND_API_URL,
  });
}
