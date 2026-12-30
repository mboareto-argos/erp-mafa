import type { Metadata } from 'next';
import { CepForm } from '@/components/cep-form';
import { Icon } from '@/components/icon';
import { Head } from '@/components/ui';
import { whatsappLink } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Ajuda',
  description:
    'Entrega e prazo, decants, semelhança olfativa, trocas e privacidade na MAFA Store.',
  alternates: { canonical: '/ajuda' },
};

const TOPICS = [
  {
    id: 'entrega',
    title: 'Entrega e prazo',
    text: [
      'Entregamos na região do ABC Paulista, sem custo de entrega. O prazo conta em dias úteis, a partir da confirmação do pagamento.',
      'Cada produto mostra o seu prazo. Quando ele vem por encomenda, o prazo é maior e aparece na página antes da compra.',
    ],
  },
  {
    id: 'pagamento',
    title: 'Como pago?',
    text: [
      'Você paga na página da InfinitePay, com Pix ou cartão de crédito. A MAFA Store não recebe os dados do seu cartão.',
      'O pedido fica reservado por um tempo curto, que aparece na página dele. Sem o pagamento nesse prazo, o pedido é cancelado e nada é cobrado.',
      'Você não precisa criar conta. O link para acompanhar o pedido aparece na tela.',
    ],
  },
  {
    id: 'originais',
    title: 'Os produtos são originais?',
    text: [
      'Sim. A MAFA Store trabalha com produtos importados, originais e selecionados.',
    ],
  },
  {
    id: 'decant',
    title: 'O que é um decant?',
    text: [
      'É uma porção do perfume original passada para um frasco menor. Serve para conhecer a fragrância antes de escolher o frasco completo.',
    ],
  },
  {
    id: 'semelhanca',
    title: 'Semelhança olfativa',
    text: [
      'Quando citamos um perfume conhecido, é para ajudar você a imaginar o cheiro. Não há vínculo entre as marcas nem equivalência exata.',
    ],
  },
  {
    id: 'estimativas',
    title: 'De onde vêm as estimativas?',
    text: [
      'Doçura, fixação, projeção e as outras leituras são da curadoria da loja, feitas a partir das notas declaradas. Elas variam conforme pele, clima e quantidade.',
    ],
  },
  {
    id: 'trocas',
    title: 'Trocas e devoluções',
    text: [
      'Nas compras pela internet, você pode desistir em até 7 dias depois de receber o produto, como prevê o Código de Defesa do Consumidor.',
      'A política completa de trocas será publicada aqui antes da abertura das vendas pelo site.',
    ],
  },
  {
    id: 'privacidade',
    title: 'Privacidade',
    text: [
      'O CEP que você consulta serve só para calcular o prazo e não é ligado a você.',
      'Na compra, o seu nome, contato e endereço são usados para preparar e entregar o pedido. O link de acompanhamento não mostra esses dados.',
      'Para o pagamento, enviamos à InfinitePay o seu nome, e-mail e telefone, e a página dela já vem preenchida. O seu endereço e o seu CPF não são enviados.',
      'A política de privacidade completa será publicada aqui antes da abertura das vendas pelo site.',
    ],
  },
];

export default function HelpPage() {
  const help = whatsappLink(
    'Olá! Vim pelo site da MAFA Store e tenho uma dúvida.',
  );
  return (
    <div className="wrap page help">
      <Head
        title="Ajuda"
        lede={
          help
            ? 'Respostas diretas. Se faltar alguma, fale com a gente.'
            : 'Respostas diretas para as dúvidas mais comuns.'
        }
      />
      <div className="help-g">
        <div>
          {TOPICS.map(({ id, title, text }) => (
            <section key={id} id={id}>
              <h2>{title}</h2>
              {text.map((paragraph) => (
                <p key={paragraph}>{paragraph}</p>
              ))}
            </section>
          ))}
        </div>
        <aside>
          <CepForm />
          {help && (
            <a
              href={help}
              className="btn solid"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="chat" size={18} />
              Falar com o atendimento
            </a>
          )}
        </aside>
      </div>
    </div>
  );
}
