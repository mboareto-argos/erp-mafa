'use client';

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { loadCart } from '@/app/shop-actions';
import {
  addEntry,
  matchCart,
  parseCart,
  type CartEntry,
  type CartProduct,
} from '@/lib/cart';
import { brl, type Variant } from '@/lib/catalog/model';

// Sacola no navegador (D40). Uma aba avisa a outra pelo evento `storage`.
const KEY = 'mafa.sacola.v1';
const EMPTY: CartEntry[] = [];
const listeners = new Set<() => void>();
let raw: string | null = null;
let entries = EMPTY;
let memoryOnly = false;
let panelOpen = false;

const emit = () => listeners.forEach((listener) => listener());

function read() {
  if (memoryOnly) return entries;
  let next: string | null = null;
  try {
    next = localStorage.getItem(KEY);
  } catch {
    memoryOnly = true;
    return entries;
  }
  if (next !== raw) {
    raw = next;
    entries = parseCart(next);
  }
  return entries;
}

export function updateCart(change: (entries: CartEntry[]) => CartEntry[]) {
  const next = change(read());
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Navegação privada ou sem espaço: a sacola vale só nesta página.
    memoryOnly = true;
    entries = next;
  }
  emit();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener('storage', listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener('storage', listener);
  };
}

export const useCart = () => useSyncExternalStore(subscribe, read, () => EMPTY);

/** `false` no servidor e na primeira pintura, antes de ler o navegador. */
export const useHydrated = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );

export const usePanel = () =>
  useSyncExternalStore(
    subscribe,
    () => panelOpen,
    () => false,
  );
export function setPanel(open: boolean) {
  panelOpen = open;
  emit();
}

export function addToCart(
  product: { slug: string; name: string },
  variant: Variant,
) {
  updateCart((current) =>
    addEntry(
      current,
      {
        ...product,
        variantId: variant.id,
        quantity: 1,
        seen: variant.price,
      },
      variant.maxPerOrder,
    ),
  );
  setPanel(true);
}

/** Sacola com os dados atuais do ERP, relidos sempre que um item entra ou sai
 * e quando `refresh` é chamado. */
export function useCartQuote() {
  const current = useCart();
  const hydrated = useHydrated();
  const [round, setRound] = useState(0);
  const [loaded, setLoaded] = useState<{
    key: string;
    products: CartProduct[] | null;
  } | null>(null);
  const [notices, setNotices] = useState<string[]>([]);
  const key = `${round}:${current
    .map((entry) => entry.variantId)
    .sort()
    .join()}`;

  useEffect(() => {
    const now = read();
    if (!now.length) return;
    let active = true;
    void loadCart(now.map((entry) => entry.variantId))
      .catch(() => null)
      .then((products) => {
        if (!active) return;
        setLoaded({ key, products });
        if (products) setNotices((old) => [...old, ...reconcile(products)]);
      });
    return () => {
      active = false;
    };
  }, [key]);

  const products = loaded?.products ?? null;
  const { lines } = useMemo(
    () => matchCart(current, products ?? []),
    [current, products],
  );
  return {
    empty: hydrated && current.length === 0,
    lines,
    /** Ainda sem dados para mostrar. */
    loading: !hydrated || (current.length > 0 && !loaded),
    /** Mostrando dados de antes enquanto os novos chegam. */
    checking: current.length > 0 && loaded?.key !== key,
    failed: loaded?.key === key && !products,
    notices,
    dismiss: () => setNotices([]),
    refresh: () => setRound((value) => value + 1),
  };
}

/** Acerta a sacola com o ERP e conta ao cliente o que mudou. */
function reconcile(products: CartProduct[]) {
  const notices: string[] = [];
  const { lines, gone } = matchCart(read(), products);
  for (const entry of gone)
    notices.push(`${entry.name} saiu do site e foi retirado da sacola.`);
  const kept = lines.map(({ entry, product, variant }) => {
    if (Number(entry.seen) !== Number(variant.price))
      notices.push(
        `O preço de ${product.name} mudou de ${brl(entry.seen)} para ${brl(variant.price)}.`,
      );
    const quantity = Math.min(entry.quantity, variant.maxPerOrder);
    if (quantity < entry.quantity)
      notices.push(
        `${product.name}: o limite é de ${variant.maxPerOrder} por pedido.`,
      );
    return { ...entry, name: product.name, seen: variant.price, quantity };
  });
  if (notices.length) updateCart(() => kept);
  return notices;
}
