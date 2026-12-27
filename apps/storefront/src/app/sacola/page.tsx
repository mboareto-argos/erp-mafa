import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { CartPage } from '@/components/cart-page';
import { Head } from '@/components/ui';
import { checkoutEnabled } from '@/lib/site';

export const metadata: Metadata = {
  title: 'Sacola',
  robots: { index: false },
};

export default function BagPage() {
  if (!checkoutEnabled()) notFound();
  return (
    <div className="wrap page cart-p">
      <Head title="Sacola" />
      <CartPage />
    </div>
  );
}
