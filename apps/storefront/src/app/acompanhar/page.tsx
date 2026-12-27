import type { Metadata } from 'next';
import { OpenTracking } from '@/components/open-tracking';

export const metadata: Metadata = {
  title: 'Acompanhar pedido',
  robots: { index: false, follow: false },
};

export default function TrackingPage() {
  return (
    <div className="wrap page">
      <OpenTracking />
    </div>
  );
}
