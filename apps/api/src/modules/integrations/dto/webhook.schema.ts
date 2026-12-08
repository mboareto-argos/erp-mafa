import { z } from 'zod';

// D21: endereço que recebe os eventos da credencial. HTTPS sempre fora do
// ambiente local (o teste local usa um servidor em http://127.0.0.1).
const allowsHttp = () => process.env.NODE_ENV !== 'production';

export const setWebhookSchema = z
  .object({
    url: z
      .string()
      .trim()
      .max(500, 'Endereço muito longo.')
      .url('Informe um endereço válido.')
      .refine((value) => {
        // O refine roda mesmo quando o `.url()` já recusou.
        if (!URL.canParse(value)) return true;
        const url = new URL(value);
        if (url.username || url.password) return false;
        return (
          url.protocol === 'https:' ||
          (allowsHttp() && url.protocol === 'http:')
        );
      }, 'Use um endereço https:// sem usuário e senha.'),
  })
  .strict();
export type SetWebhookDto = z.infer<typeof setWebhookSchema>;
