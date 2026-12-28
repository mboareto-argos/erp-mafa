import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Checkout } from '@/components/checkout';
import { checkoutEnabled, whatsappLink } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Finalizar compra',
  robots: { index: false },
};

export default function CheckoutPage() {
  if (!checkoutEnabled()) notFound();
  return (
    <div className="wrap page ckp">
      <Checkout
        helpLink={whatsappLink(
          'Olá! Estou finalizando uma compra no site da MAFA Store e preciso de ajuda.',
        )}
      />
    </div>
  );
}
