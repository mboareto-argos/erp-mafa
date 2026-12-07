'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowDown, ArrowUp, ImagePlus, Trash2 } from 'lucide-react';
import { buttonVariants } from '@/components/ui/button';
import { SelectControl } from '@/components/ui/select-field';
import { notify } from '@/components/ui/toaster';
import { cn } from '@/lib/utils';
import { IMAGE_ROLE_LABEL, nextImageRole, type ImageRole } from '@/lib/catalog';
import { resizeImage } from '@/lib/image-resize';
import { send } from './catalog-submit';
import { ProductImage } from './product-image';
import type { SiteImage } from './site-panel';

const ROLES = Object.entries(IMAGE_ROLE_LABEL) as [ImageRole, string][];
const MAX_IMAGES = 10;
const iconButton = cn(
  buttonVariants({ variant: 'tertiary', size: 'sm' }),
  'px-2',
);

// Fase 2, PR-C (ADR-0009, item 2): fotos do produto com papel e ordem. A
// primeira é a foto principal (a mesma do topo da página e das vendas).
export function ProductGallery({
  productId,
  productName,
  images,
}: {
  productId: string;
  productName: string;
  images: SiteImage[];
}) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [role, setRole] = useState<ImageRole>(nextImageRole(images.length));
  const [pending, setPending] = useState<string>();

  async function act(
    key: string,
    action: () => Promise<unknown>,
    done: string,
  ) {
    setPending(key);
    try {
      await action();
      notify.success(done, productName);
      router.refresh();
    } catch (error) {
      notify.error(
        'Não foi possível salvar',
        error instanceof Error ? error.message : undefined,
      );
    } finally {
      setPending(undefined);
    }
  }

  function upload(file: File) {
    void act(
      'upload',
      async () => {
        const resized = await resizeImage(file);
        const form = new FormData();
        form.append('file', resized, 'foto.jpg');
        form.append('role', role);
        const response = await fetch(
          `/api/catalog/products/${productId}/images`,
          { method: 'POST', body: form },
        );
        const body = (await response.json().catch(() => ({}))) as {
          message?: string;
        };
        if (!response.ok)
          throw new Error(body.message ?? 'Não foi possível salvar a foto.');
        setRole(nextImageRole(images.length + 1));
      },
      'Foto adicionada',
    ).finally(() => {
      if (input.current) input.current.value = '';
    });
  }

  function move(index: number, offset: -1 | 1) {
    const ids = images.map((image) => image.id);
    [ids[index], ids[index + offset]] = [ids[index + offset], ids[index]];
    void act(
      `move-${images[index].id}`,
      () =>
        send(`/api/catalog/products/${productId}/images/order`, 'PUT', {
          imageIds: ids,
        }),
      'Ordem das fotos salva',
    );
  }

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-semibold text-neutral-900">Fotos</h3>
          <p className="text-sm text-neutral-500">
            A primeira é a foto principal. No site: frasco, ambiente claro e
            ambiente escuro.
          </p>
        </div>
        {images.length < MAX_IMAGES && (
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor={`gallery-role-${productId}`}>
              Papel da nova foto
            </label>
            <SelectControl
              id={`gallery-role-${productId}`}
              controlClassName="field"
              value={role}
              onChange={(event) => setRole(event.target.value as ImageRole)}
            >
              {ROLES.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </SelectControl>
            <input
              ref={input}
              type="file"
              accept="image/*"
              className="sr-only"
              id={`gallery-${productId}`}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) upload(file);
              }}
            />
            <button
              type="button"
              className="button button-secondary compact-button"
              disabled={Boolean(pending)}
              onClick={() => input.current?.click()}
            >
              <ImagePlus className="size-4" aria-hidden="true" />
              {pending === 'upload' ? 'Enviando…' : 'Adicionar foto'}
            </button>
          </div>
        )}
      </div>

      {images.length === 0 ? (
        <p className="rounded-md border border-dashed border-neutral-200 p-4 text-sm text-neutral-500">
          Nenhuma foto ainda.
        </p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {images.map((image, index) => (
            <li
              key={image.id}
              className="grid gap-2 rounded-md border border-neutral-100 p-2"
            >
              <div className="relative">
                <ProductImage
                  src={image.url}
                  alt={
                    image.altText ??
                    `${productName}, ${IMAGE_ROLE_LABEL[image.role]}`
                  }
                  className="aspect-square w-full rounded-md"
                  sizes="(min-width: 1024px) 180px, 45vw"
                />
                {index === 0 && (
                  <span className="absolute left-1 top-1 rounded-sm bg-neutral-900/80 px-1.5 py-0.5 text-xs font-semibold text-neutral-0">
                    Principal
                  </span>
                )}
              </div>
              <label className="sr-only" htmlFor={`image-role-${image.id}`}>
                Papel da foto {index + 1}
              </label>
              <SelectControl
                id={`image-role-${image.id}`}
                controlClassName="field"
                value={image.role}
                disabled={Boolean(pending)}
                onChange={(event) =>
                  void act(
                    `role-${image.id}`,
                    () =>
                      send(
                        `/api/catalog/products/${productId}/images/${image.id}`,
                        'PATCH',
                        { role: event.target.value },
                      ),
                    'Papel da foto salvo',
                  )
                }
              >
                {ROLES.map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </SelectControl>
              <div className="flex justify-between gap-1">
                <div className="flex gap-1">
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={`Mover a foto ${index + 1} para antes`}
                    disabled={Boolean(pending) || index === 0}
                    onClick={() => move(index, -1)}
                  >
                    <ArrowUp className="size-4" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={iconButton}
                    aria-label={`Mover a foto ${index + 1} para depois`}
                    disabled={Boolean(pending) || index === images.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    <ArrowDown className="size-4" aria-hidden="true" />
                  </button>
                </div>
                <button
                  type="button"
                  className={iconButton}
                  aria-label={`Remover a foto ${index + 1}`}
                  disabled={Boolean(pending)}
                  onClick={() =>
                    void act(
                      `remove-${image.id}`,
                      () =>
                        send(
                          `/api/catalog/products/${productId}/images/${image.id}`,
                          'DELETE',
                        ),
                      'Foto removida',
                    )
                  }
                >
                  <Trash2 className="size-4" aria-hidden="true" />
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
