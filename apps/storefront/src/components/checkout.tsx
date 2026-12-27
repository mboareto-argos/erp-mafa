'use client';

import Link from 'next/link';
import {
  useEffect,
  useRef,
  useState,
  useTransition,
  type ComponentProps,
  type FormEvent,
} from 'react';
import { GIFT_MESSAGE_MAX_LENGTH } from '@erp-mafa/storefront-contracts';
import {
  lookupCep,
  submitOrder,
  type CepResult,
  type CheckoutResult,
} from '@/app/shop-actions';
import { cartDelivery, cartTotals } from '@/lib/cart';
import { brl, businessDays } from '@/lib/catalog/model';
import { addressSchema, customerSchema, digits } from '@/lib/order';
import { EmptyBag } from './cart-page';
import { updateCart, useCartQuote } from './cart-store';
import { CartLines, Notices, Summary } from './cart-view';
import { Icon } from './icon';

const STEPS = ['Seus dados', 'Entrega', 'Revisão'];
const TITLES = [
  'Quem vai receber?',
  'Para onde enviamos?',
  'Revise e confirme',
];

const FIELDS = {
  name: 'Nome completo',
  email: 'E-mail',
  whatsapp: 'WhatsApp com DDD',
  cpf: 'CPF (opcional)',
  cep: 'CEP',
  street: 'Rua',
  number: 'Número',
  complement: 'Complemento (opcional)',
  district: 'Bairro',
  city: 'Cidade',
  state: 'Estado',
} as const;
type Field = keyof typeof FIELDS;
type Values = Record<Field, string>;
type Errors = Partial<Record<Field, string>>;
const BLANK = Object.fromEntries(
  Object.keys(FIELDS).map((field) => [field, '']),
) as Values;

const SCHEMAS = [customerSchema, addressSchema] as const;

function check(step: number, values: Values): Errors {
  const result = SCHEMAS[step]?.safeParse(values);
  if (!result || result.success) return {};
  const errors: Errors = {};
  for (const { path, message } of result.error.issues)
    errors[path[0] as Field] ??= message;
  return errors;
}

function format(field: Field, value: string) {
  const d = digits(value);
  switch (field) {
    case 'cep':
      return d.slice(0, 8).replace(/^(\d{5})(\d)/, '$1-$2');
    case 'cpf':
      return d
        .slice(0, 11)
        .replace(/^(\d{3})(\d)/, '$1.$2')
        .replace(/^(\d{3}\.\d{3})(\d)/, '$1.$2')
        .replace(/^(\d{3}\.\d{3}\.\d{3})(\d)/, '$1-$2');
    case 'whatsapp': {
      // Preenchimento automático costuma trazer o +55.
      const local = d.length > 11 && d.startsWith('55') ? d.slice(2) : d;
      return local
        .slice(0, 11)
        .replace(/^(\d{2})(\d)/, '($1) $2')
        .replace(/(\d)(\d{4})$/, (all, a: string, b: string) =>
          local.length >= 10 ? `${a}-${b}` : all,
        );
    }
    case 'state':
      return value.toUpperCase().slice(0, 2);
    default:
      return value;
  }
}

// Uma por tentativa: repetir o envio depois de uma falha retoma o mesmo pedido.
const ATTEMPT = 'mafa.tentativa';
function attemptId(renew = false) {
  try {
    const saved = sessionStorage.getItem(ATTEMPT);
    if (saved && !renew) return saved;
    const id = crypto.randomUUID();
    sessionStorage.setItem(ATTEMPT, id);
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

type Failure = Extract<CheckoutResult, { ok: false }>['error']['reason'];
const FAILURES: Record<Failure, string> = {
  preco_mudou:
    'O preço de algum item mudou. Confira os valores atuais antes de confirmar.',
  indisponivel:
    'Algum item acabou de ficar indisponível nessa quantidade. Ajuste a sacola para continuar.',
  limite_por_item:
    'Algum item passou do limite por pedido. Ajuste a sacola para continuar.',
  cep_nao_atendido: 'Ainda não entregamos neste CEP.',
  cpf_invalido: 'Confira o CPF ou deixe o campo vazio.',
  muitos_pedidos:
    'Já há pedidos aguardando pagamento com este e-mail. Pague ou cancele um deles, ou espere a reserva vencer, para fazer outro.',
  tentativa_encerrada:
    'O pedido anterior foi cancelado. Confirme de novo para fazer outro.',
  sem_resposta:
    'Não tivemos resposta da loja. Confirme de novo: se o pedido já foi registrado, ele não se repete.',
  limite: 'Muitas tentativas em pouco tempo. Espere um pouco e tente de novo.',
  fechado: 'A compra pelo site está fechada no momento.',
  dados: 'Algum dado não foi aceito. Volte e confira os campos.',
};

export function Checkout({ helpLink }: { helpLink: string | null }) {
  const quote = useCartQuote();
  const [step, setStep] = useState(0);
  const [values, setValues] = useState(BLANK);
  const [errors, setErrors] = useState<Errors>({});
  const [cep, setCep] = useState<{ value: string; result: CepResult } | null>(
    null,
  );
  const [gift, setGift] = useState(false);
  const [message, setMessage] = useState('');
  const [marketing, setMarketing] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [placed, setPlaced] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const title = useRef<HTMLHeadingElement>(null);
  const alert = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  useEffect(() => {
    if (!moved.current) return;
    title.current?.focus();
    window.scrollTo(0, 0);
  }, [step]);
  const hasErrors = Object.values(errors).some(Boolean);
  const [alertRound, setAlertRound] = useState(0);
  useEffect(() => {
    if (alertRound) alert.current?.focus();
  }, [alertRound]);
  // Voltar da página de pagamento reabre esta tela como ela estava.
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted && placed)
        window.location.replace(`/pedido/${placed}`);
    };
    window.addEventListener('pageshow', restored);
    return () => window.removeEventListener('pageshow', restored);
  }, [placed]);

  if (placed) return <p role="status">Pedido registrado. Abrindo…</p>;
  if (quote.empty) return <EmptyBag />;
  if (quote.loading)
    return <p role="status">Conferindo preço e disponibilidade…</p>;

  const { lines } = quote;
  const totals = cartTotals(lines);
  const delivery = cartDelivery(lines);
  const served = cep?.value === digits(values.cep) ? cep.result : null;
  const knownCity = served?.state === 'ok' && !!served.city && !!served.uf;
  const blocked =
    quote.failed ||
    !lines.length ||
    lines.some((line) => line.variant.availability === 'unavailable');

  const go = (next: number) => {
    moved.current = true;
    setErrors({});
    setFailure(null);
    setStep(next);
  };

  async function verifyCep(raw: string) {
    const value = digits(raw);
    if (value.length !== 8) return null;
    if (cep?.value === value && cep.result.state !== 'erro') return cep.result;
    const result = await lookupCep(value).catch((): CepResult => ({
      state: 'erro',
    }));
    setCep({ value, result });
    setErrors((old) => ({
      ...old,
      cep: undefined,
      city: undefined,
      state: undefined,
    }));
    if (result.state === 'ok')
      setValues((old) => ({
        ...old,
        city: result.city ?? old.city,
        state: result.uf ?? old.state,
      }));
    return result;
  }

  const input = (field: Field) => ({
    label: FIELDS[field],
    id: `ck-${field}`,
    value: values[field],
    error: errors[field],
    onChange: (event: { target: { value: string } }) => {
      const value = format(field, event.target.value);
      setValues((old) => ({ ...old, [field]: value }));
      if (errors[field]) setErrors((old) => ({ ...old, [field]: undefined }));
      if (field === 'cep') void verifyCep(value);
    },
    onBlur: () => {
      if (values[field])
        setErrors((old) => ({ ...old, [field]: check(step, values)[field] }));
    },
  });

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending) return;
    startTransition(async () => {
      setFailure(null);
      if (step === 1) {
        const result = await verifyCep(values.cep);
        const found = check(1, {
          ...values,
          ...(result?.state === 'ok' && result.city && result.uf
            ? { city: result.city, state: result.uf }
            : {}),
        });
        // Sem CEP atendido, cidade e estado nem aparecem para preencher.
        if (result?.state !== 'ok') {
          delete found.city;
          delete found.state;
        }
        if (result?.state === 'fora') found.cep = FAILURES.cep_nao_atendido;
        if (result?.state === 'limite')
          found.cep = 'Muitas consultas. Tente de novo mais tarde.';
        if (result?.state === 'erro')
          found.cep = 'Não deu para conferir o CEP agora. Tente de novo.';
        if (Object.keys(found).length) return showErrors(found);
        return go(2);
      }
      const found = check(step, values);
      if (Object.keys(found).length) return showErrors(found);
      if (step === 0) return go(1);
      await place();
    });
  }

  function showErrors(found: Errors) {
    setErrors(found);
    setAlertRound((n) => n + 1);
  }

  async function place() {
    const { name, email, whatsapp, cpf, ...address } = values;
    const result = await submitOrder({
      attempt: attemptId(),
      lines: lines.map(({ entry, variant }) => ({
        variantId: variant.id,
        quantity: entry.quantity,
        price: variant.price,
      })),
      customer: { name, email, whatsapp, cpf },
      address,
      gift: gift ? { message } : null,
      marketingConsent: marketing,
    }).catch((): CheckoutResult => ({
      ok: false,
      error: { reason: 'sem_resposta' },
    }));
    if (result.ok) {
      attemptId(true);
      setPlaced(result.orderId);
      updateCart(() => []);
      window.location.assign(result.paymentUrl ?? `/pedido/${result.orderId}`);
      return;
    }
    const { reason } = result.error;
    if (reason === 'tentativa_encerrada') attemptId(true);
    if (['preco_mudou', 'indisponivel', 'limite_por_item'].includes(reason))
      quote.refresh();
    if (reason === 'cpf_invalido') {
      go(0);
      return showErrors({ cpf: FAILURES.cpf_invalido });
    }
    if (reason === 'cep_nao_atendido') {
      go(1);
      return showErrors({ cep: FAILURES.cep_nao_atendido });
    }
    setFailure(reason);
    setAlertRound((n) => n + 1);
  }

  const summary = (
    <>
      <CartLines lines={lines} readOnly />
      <Link href="/sacola" className="lk">
        Editar sacola
      </Link>
      <Summary totals={totals} />
      {delivery && (
        <p className="ck-dl">
          <Icon name="pin" size={18} />
          <span>
            <b>Entrega em {businessDays(delivery)}</b>
            depois da confirmação do pagamento
          </span>
        </p>
      )}
      {helpLink && (
        <a
          href={helpLink}
          className="lk"
          target="_blank"
          rel="noopener noreferrer"
        >
          Dúvidas? Fale com uma pessoa
        </a>
      )}
    </>
  );

  return (
    <>
      <ol className="steps" aria-label="Etapas">
        {STEPS.map((label, i) => (
          <li
            key={label}
            className={i === step ? 'on' : i < step ? 'ok' : ''}
            aria-current={i === step ? 'step' : undefined}
          >
            {i < step ? (
              <button type="button" disabled={pending} onClick={() => go(i)}>
                {label}
              </button>
            ) : (
              <span>{label}</span>
            )}
          </li>
        ))}
      </ol>
      <details className="ck-sm">
        <summary>
          <span>
            Resumo · {totals.count} {totals.count === 1 ? 'item' : 'itens'}
          </span>
          <b>{brl(totals.total)}</b>
        </summary>
        {summary}
      </details>
      <div className="crt">
        <form className="ckf" noValidate onSubmit={submit}>
          <h1 ref={title} tabIndex={-1}>
            {TITLES[step]}
          </h1>
          <Notices notices={quote.notices} />
          {(hasErrors || failure) && (
            <div className="errs" role="alert" tabIndex={-1} ref={alert}>
              {failure ? (
                <p>
                  {FAILURES[failure]}{' '}
                  {['indisponivel', 'limite_por_item'].includes(failure) && (
                    <Link href="/sacola" className="lk">
                      Ir para a sacola
                    </Link>
                  )}
                </p>
              ) : (
                <>
                  <b>Confira antes de continuar</b>
                  <ul>
                    {Object.entries(errors)
                      .filter(([, text]) => text)
                      .map(([field, text]) => (
                        <li key={field}>
                          <button
                            type="button"
                            className="lk"
                            onClick={() =>
                              document.getElementById(`ck-${field}`)?.focus()
                            }
                          >
                            {FIELDS[field as Field].replace(' (opcional)', '')}
                          </button>
                          : {text}
                        </li>
                      ))}
                  </ul>
                </>
              )}
            </div>
          )}

          {step === 0 && (
            <>
              <p className="sm">
                Você não precisa criar uma conta. Usamos estes dados só para
                cuidar do seu pedido.
              </p>
              <TextField {...input('name')} autoComplete="name" />
              <TextField
                {...input('email')}
                type="email"
                autoComplete="email"
                hint="Para avisos sobre o andamento do pedido."
              />
              <TextField
                {...input('whatsapp')}
                type="tel"
                autoComplete="tel-national"
                hint="Para combinar a entrega."
              />
              <TextField {...input('cpf')} inputMode="numeric" />
            </>
          )}

          {step === 1 && (
            <>
              <div className="fg">
                <TextField
                  {...input('cep')}
                  half
                  inputMode="numeric"
                  autoComplete="postal-code"
                />
                <div className="half cz" aria-live="polite">
                  {served?.state === 'ok' && (
                    <p className="good">
                      <Icon name="check" size={16} />
                      {served.city
                        ? `${served.city}, ${served.uf}`
                        : 'Entregamos neste CEP'}
                    </p>
                  )}
                  {served?.state === 'fora' && !errors.cep && (
                    <p className="warn">{FAILURES.cep_nao_atendido}</p>
                  )}
                </div>
                <TextField {...input('street')} autoComplete="address-line1" />
                <TextField {...input('number')} half />
                <TextField
                  {...input('complement')}
                  half
                  autoComplete="address-line2"
                />
                <TextField {...input('district')} />
                {served?.state === 'ok' && !knownCity && (
                  <>
                    <TextField
                      {...input('city')}
                      half
                      autoComplete="address-level2"
                    />
                    <TextField
                      {...input('state')}
                      half
                      autoComplete="address-level1"
                    />
                  </>
                )}
              </div>
              <label className="gift">
                <input
                  type="checkbox"
                  checked={gift}
                  onChange={(event) => setGift(event.target.checked)}
                />
                <span>
                  <b>É para presente</b>
                  Caixa sem preço e um cartão com a sua mensagem, sem custo.
                </span>
              </label>
              {gift && (
                <div className="fld">
                  <label htmlFor="ck-message">
                    Mensagem do cartão (opcional)
                  </label>
                  <textarea
                    id="ck-message"
                    rows={3}
                    maxLength={GIFT_MESSAGE_MAX_LENGTH}
                    value={message}
                    onChange={(event) => setMessage(event.target.value)}
                    aria-describedby="ck-message-h"
                  />
                  <span className="hint" id="ck-message-h">
                    {GIFT_MESSAGE_MAX_LENGTH - message.length} caracteres
                    restantes
                  </span>
                </div>
              )}
            </>
          )}

          {step === 2 && (
            <>
              <div className="rev">
                <Review label="Recebe" onEdit={() => go(0)}>
                  {[values.name, values.email, values.whatsapp, values.cpf]
                    .filter(Boolean)
                    .join(' · ')}
                </Review>
                <Review label="Endereço" onEdit={() => go(1)}>
                  {[
                    `${values.street}, ${values.number}`,
                    values.complement,
                    values.district,
                    `${values.city}, ${values.state}`,
                    values.cep,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Review>
                {gift && (
                  <Review label="Presente" onEdit={() => go(1)}>
                    {message.trim()
                      ? `Cartão: “${message.trim()}”`
                      : 'Caixa sem preço, cartão sem mensagem'}
                  </Review>
                )}
              </div>
              <label className="gift">
                <input
                  type="checkbox"
                  checked={marketing}
                  onChange={(event) => setMarketing(event.target.checked)}
                />
                <span>
                  <b>Quero receber novidades e ofertas</b>
                  Opcional. Não muda nada no seu pedido.
                </span>
              </label>
              <p className="sm">
                Ao confirmar, o pedido fica reservado por um tempo curto e você
                segue para a página da InfinitePay, onde paga com Pix ou cartão.
                Veja{' '}
                <Link href="/ajuda#trocas" className="lk" target="_blank">
                  trocas e devoluções
                </Link>{' '}
                e{' '}
                <Link href="/ajuda#privacidade" className="lk" target="_blank">
                  privacidade
                </Link>
                .
              </p>
            </>
          )}

          <div className="ck-n">
            {step > 0 ? (
              <button
                type="button"
                className="btn ghost"
                disabled={pending}
                onClick={() => go(step - 1)}
              >
                <Icon name="back" size={18} />
                Voltar
              </button>
            ) : (
              <Link href="/sacola" className="btn ghost">
                <Icon name="back" size={18} />
                Sacola
              </Link>
            )}
            <button
              type="submit"
              className="btn gold"
              disabled={pending || (step === 2 && (blocked || quote.checking))}
            >
              {step < 2
                ? 'Continuar'
                : pending
                  ? 'Registrando o pedido'
                  : `Confirmar e pagar ${brl(totals.total)}`}
            </button>
          </div>
        </form>
        <aside className="ck-as">
          <h2>Resumo</h2>
          {summary}
        </aside>
      </div>
    </>
  );
}

function TextField({
  id,
  label,
  error,
  hint,
  half = false,
  ...rest
}: ComponentProps<'input'> & {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  half?: boolean;
}) {
  return (
    <div className={['fld', error && 'er', half && 'half'].join(' ')}>
      <label htmlFor={id}>{label}</label>
      {hint && (
        <span className="hint" id={`${id}-h`}>
          {hint}
        </span>
      )}
      <input
        id={id}
        aria-invalid={!!error || undefined}
        aria-describedby={
          [error && `${id}-e`, hint && `${id}-h`].filter(Boolean).join(' ') ||
          undefined
        }
        {...rest}
      />
      {error && <p id={`${id}-e`}>{error}</p>}
    </div>
  );
}

function Review({
  label,
  onEdit,
  children,
}: {
  label: string;
  onEdit: () => void;
  children: string;
}) {
  return (
    <div>
      <b>{label}</b>
      <span>{children}</span>
      <button
        type="button"
        className="lk"
        aria-label={`Alterar ${label.toLowerCase()}`}
        onClick={onEdit}
      >
        Alterar
      </button>
    </div>
  );
}
