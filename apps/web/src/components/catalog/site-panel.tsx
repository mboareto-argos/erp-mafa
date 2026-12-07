'use client';

import { FormEvent, useState } from 'react';
import { Globe, Pencil, Star } from 'lucide-react';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { buttonVariants } from '@/components/ui/button';
import { SelectField } from '@/components/ui/select-field';
import { notify } from '@/components/ui/toaster';
import {
  GENDER_LABEL,
  PUBLICATION_GAP_LABEL,
  slugify,
  type ImageRole,
  type ProductGender,
  type PublicationGap,
} from '@/lib/catalog';
import { cn } from '@/lib/utils';
import { send, useSubmit } from './catalog-submit';
import { ProductGallery } from './product-gallery';

export type SiteContent = {
  slug?: string | null;
  shortDescription?: string | null;
  longDescription?: string | null;
  gender?: ProductGender | null;
  arabicName?: string | null;
  fragranceLine?: { id: string; name: string } | null;
};

export type SiteListing = {
  published: boolean;
  featured: boolean;
  position: number | null;
  missing: PublicationGap[];
};

export type SiteImage = {
  id: string;
  url: string;
  role: ImageRole;
  position: number;
  altText?: string | null;
};

export type SiteVariant = {
  id: string;
  label: string;
  active: boolean;
  sitePublished: boolean;
};

type FragranceLine = { id: string; name: string };

type Props = {
  productId: string;
  productName: string;
  content: SiteContent;
  listing: SiteListing;
  images: SiteImage[];
  variants: SiteVariant[];
  lines: FragranceLine[];
};

// Fase 2, PR-C (ADR-0009, itens 2 e 4; ADR-0019, item 2): o que o site
// mostra do produto. Só aparece para quem tem manage_catalog (DS-PERM-001).
// O conteúdo olfativo e editorial chega no PR-D.
export function SitePanel({
  productId,
  productName,
  content,
  listing,
  images,
  variants,
  lines,
}: Props) {
  const [dialog, setDialog] = useState<'content' | 'showcase' | null>(null);
  const close = () => setDialog(null);
  const { pending, run } = useSubmit(() => undefined);
  const activeVariants = variants.filter((variant) => variant.active);
  const ready = listing.missing.length === 0;

  function togglePublished() {
    void run(async () => {
      try {
        await send(`/api/catalog/products/${productId}/channels/site`, 'PUT', {
          published: !listing.published,
        });
        notify.success(
          listing.published ? 'Produto tirado do site' : 'Produto publicado',
          productName,
        );
      } catch (error) {
        notify.error(
          'Não foi possível mudar a publicação',
          error instanceof Error ? error.message : undefined,
        );
      }
    });
  }

  function toggleVariant(variant: SiteVariant) {
    void run(async () => {
      try {
        await send(
          `/api/catalog/products/${productId}/variants/${variant.id}/channels/site`,
          'PUT',
          { published: !variant.sitePublished },
        );
      } catch (error) {
        notify.error(
          'Não foi possível mudar a variação no site',
          error instanceof Error ? error.message : undefined,
        );
      }
    });
  }

  return (
    <section
      aria-labelledby="site-title"
      className="grid gap-4 rounded-lg border border-neutral-100 bg-neutral-0 p-4 sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2
            id="site-title"
            className="flex items-center gap-2 text-lg font-semibold"
          >
            <Globe className="size-5 text-neutral-500" aria-hidden="true" />
            Site
            <span
              className={cn(
                'rounded-sm px-2 py-0.5 text-xs font-semibold',
                listing.published
                  ? 'bg-brand-accent-subtle text-neutral-900'
                  : 'bg-neutral-50 text-neutral-700',
              )}
            >
              {listing.published ? 'Publicado' : 'Não publicado'}
            </span>
            {listing.published && listing.featured && (
              <span className="inline-flex items-center gap-1 rounded-sm bg-neutral-50 px-2 py-0.5 text-xs font-semibold text-neutral-700">
                <Star className="size-3" aria-hidden="true" />
                Destaque
              </span>
            )}
          </h2>
          {!listing.published && !ready && (
            <p className="text-sm text-neutral-500">
              Para publicar, falta:{' '}
              {listing.missing
                .map((gap) => PUBLICATION_GAP_LABEL[gap])
                .join(', ')}
              .
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {listing.published && (
            <button
              type="button"
              className="button button-secondary compact-button"
              onClick={() => setDialog('showcase')}
            >
              <Star className="size-4" aria-hidden="true" />
              Vitrine
            </button>
          )}
          <button
            type="button"
            className={cn(
              'button compact-button',
              listing.published ? 'button-secondary' : 'button-primary',
            )}
            disabled={pending || (!listing.published && !ready)}
            onClick={togglePublished}
          >
            {listing.published ? 'Tirar do site' : 'Publicar no site'}
          </button>
        </div>
      </div>

      <div className="grid gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="font-semibold text-neutral-900">Conteúdo</h3>
          <button
            type="button"
            className={buttonVariants({ variant: 'tertiary', size: 'sm' })}
            onClick={() => setDialog('content')}
          >
            <Pencil className="size-4" aria-hidden="true" />
            Editar conteúdo
          </button>
        </div>
        <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
          <Item label="Endereço no site">
            {content.slug ? (
              <span className="font-mono">/{content.slug}</span>
            ) : null}
          </Item>
          <Item label="Linha da fragrância">{content.fragranceLine?.name}</Item>
          <Item label="Gênero">
            {content.gender ? GENDER_LABEL[content.gender] : null}
          </Item>
          <Item label="Nome em árabe">
            {content.arabicName ? (
              <span dir="rtl" lang="ar">
                {content.arabicName}
              </span>
            ) : null}
          </Item>
          <Item label="Descrição curta" wide>
            {content.shortDescription}
          </Item>
        </dl>
      </div>

      <ProductGallery
        productId={productId}
        productName={productName}
        images={images}
      />

      {activeVariants.length > 1 && (
        <div className="grid gap-2">
          <h3 className="font-semibold text-neutral-900">Variações no site</h3>
          <ul className="grid gap-2">
            {activeVariants.map((variant) => (
              <li key={variant.id}>
                <label className="flex cursor-pointer items-center gap-3 rounded-md border border-neutral-100 p-3">
                  <input
                    type="checkbox"
                    className="accent-brand-accent"
                    checked={variant.sitePublished}
                    disabled={pending}
                    onChange={() => toggleVariant(variant)}
                  />
                  <span className="text-sm text-neutral-900">
                    {variant.label}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </div>
      )}

      <ContentDialog
        open={dialog === 'content'}
        onClose={close}
        productId={productId}
        productName={productName}
        content={content}
        lines={lines}
      />
      <ShowcaseDialog
        open={dialog === 'showcase'}
        onClose={close}
        productId={productId}
        listing={listing}
      />
    </section>
  );
}

function Item({
  label,
  wide,
  children,
}: {
  label: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={cn('grid gap-0.5', wide && 'sm:col-span-2')}>
      <dt className="text-xs text-neutral-500">{label}</dt>
      <dd className="text-neutral-900">
        {children ?? <span className="text-neutral-500">Não informado</span>}
      </dd>
    </div>
  );
}

const text = (form: FormData, name: string) => {
  const value = form.get(name)?.toString().trim() ?? '';
  return value === '' ? null : value;
};

function ContentDialog({
  open,
  onClose,
  productId,
  productName,
  content,
  lines,
}: {
  open: boolean;
  onClose: () => void;
  productId: string;
  productName: string;
  content: SiteContent;
  lines: FragranceLine[];
}) {
  const { pending, error, run } = useSubmit(onClose);
  const [slug, setSlug] = useState(content.slug ?? '');
  const [newLine, setNewLine] = useState(false);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    void run(async () => {
      let fragranceLineId = text(form, 'fragranceLineId');
      const lineName = text(form, 'newLineName');
      if (newLine && lineName) {
        const created = (await send('/api/catalog/fragrance-lines', 'POST', {
          name: lineName,
        })) as { id?: string };
        fragranceLineId = created.id ?? null;
      }
      await send(`/api/catalog/products/${productId}`, 'PATCH', {
        slug: text(form, 'slug'),
        shortDescription: text(form, 'shortDescription'),
        longDescription: text(form, 'longDescription'),
        gender: text(form, 'gender'),
        arabicName: text(form, 'arabicName'),
        fragranceLineId,
      });
      notify.success('Conteúdo salvo', productName);
    });
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <div className="dialog-heading">
          <div>
            <DialogTitle>Conteúdo do site</DialogTitle>
            <DialogDescription>
              O que o cliente lê na página do produto. Nada aqui muda preço,
              custo ou estoque.
            </DialogDescription>
          </div>
          <DialogClose className="dialog-close" aria-label="Fechar">
            ×
          </DialogClose>
        </div>
        <form className="dialog-form" onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="site-slug">Endereço no site</label>
            <div className="flex gap-2">
              <input
                id="site-slug"
                name="slug"
                maxLength={120}
                className="font-mono"
                value={slug}
                onChange={(event) => setSlug(event.target.value)}
                placeholder="asad-lattafa-100ml"
              />
              <button
                type="button"
                className="button button-secondary compact-button shrink-0"
                onClick={() => setSlug(slugify(productName))}
              >
                Gerar do nome
              </button>
            </div>
            <small className="form-hint">
              Só letras minúsculas sem acento, números e hífen.
            </small>
          </div>
          <div className="field">
            <label htmlFor="site-short">Descrição curta</label>
            <textarea
              id="site-short"
              name="shortDescription"
              rows={2}
              maxLength={300}
              defaultValue={content.shortDescription ?? ''}
              placeholder="Ex.: Âmbar, baunilha e especiarias, marcante do início ao fim."
            />
          </div>
          <div className="field">
            <label htmlFor="site-long">Descrição completa (opcional)</label>
            <textarea
              id="site-long"
              name="longDescription"
              rows={5}
              maxLength={5000}
              defaultValue={content.longDescription ?? ''}
            />
          </div>
          <SelectField
            label="Gênero"
            name="gender"
            defaultValue={content.gender ?? ''}
          >
            <option value="">Não informado</option>
            {(Object.entries(GENDER_LABEL) as [ProductGender, string][]).map(
              ([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ),
            )}
          </SelectField>
          <div className="field">
            <label htmlFor="site-arabic">Nome em árabe (opcional)</label>
            <input
              id="site-arabic"
              name="arabicName"
              dir="rtl"
              lang="ar"
              maxLength={160}
              defaultValue={content.arabicName ?? ''}
            />
          </div>
          {newLine ? (
            <div className="field">
              <label htmlFor="site-new-line">Nova linha da fragrância</label>
              <input
                id="site-new-line"
                name="newLineName"
                maxLength={120}
                placeholder="Ex.: Linha Asad"
              />
              <button
                type="button"
                className={cn(
                  buttonVariants({ variant: 'tertiary', size: 'sm' }),
                  'justify-self-start',
                )}
                onClick={() => setNewLine(false)}
              >
                Escolher uma linha existente
              </button>
            </div>
          ) : (
            <div className="grid gap-1">
              <SelectField
                label="Linha da fragrância (opcional)"
                name="fragranceLineId"
                defaultValue={content.fragranceLine?.id ?? ''}
              >
                <option value="">Nenhuma</option>
                {lines.map((line) => (
                  <option key={line.id} value={line.id}>
                    {line.name}
                  </option>
                ))}
              </SelectField>
              <button
                type="button"
                className={cn(
                  buttonVariants({ variant: 'tertiary', size: 'sm' }),
                  'justify-self-start',
                )}
                onClick={() => setNewLine(true)}
              >
                Criar nova linha
              </button>
            </div>
          )}
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <DialogClose asChild>
              <button className="button button-secondary" type="button">
                Cancelar
              </button>
            </DialogClose>
            <button
              className="button button-primary compact-button"
              type="submit"
              disabled={pending}
            >
              {pending ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ShowcaseDialog({
  open,
  onClose,
  productId,
  listing,
}: {
  open: boolean;
  onClose: () => void;
  productId: string;
  listing: SiteListing;
}) {
  const { pending, error, run } = useSubmit(onClose);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const position = form.get('position')?.toString().trim();
    void run(() =>
      send(`/api/catalog/products/${productId}/channels/site`, 'PUT', {
        published: true,
        featured: form.get('featured') === 'on',
        position: position ? Number(position) : null,
      }),
    );
  }

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent>
        <div className="dialog-heading">
          <div>
            <DialogTitle>Vitrine do site</DialogTitle>
            <DialogDescription>
              Destaque e ordem do produto no catálogo do site.
            </DialogDescription>
          </div>
          <DialogClose className="dialog-close" aria-label="Fechar">
            ×
          </DialogClose>
        </div>
        <form className="dialog-form" onSubmit={submit} noValidate>
          <label className="flex cursor-pointer items-center gap-3 rounded-md border border-neutral-200 p-3">
            <input
              type="checkbox"
              name="featured"
              className="accent-brand-accent"
              defaultChecked={listing.featured}
            />
            <span>
              <strong className="block text-sm font-semibold text-neutral-900">
                Destaque
              </strong>
              <span className="text-xs text-neutral-500">
                Aparece primeiro, nas áreas de destaque do site.
              </span>
            </span>
          </label>
          <div className="field">
            <label htmlFor="site-position">Ordem no catálogo (opcional)</label>
            <input
              id="site-position"
              name="position"
              inputMode="numeric"
              pattern="[0-9]*"
              defaultValue={listing.position ?? ''}
              placeholder="Menor aparece primeiro"
            />
          </div>
          {error && (
            <p className="form-error" role="alert">
              {error}
            </p>
          )}
          <div className="dialog-actions">
            <DialogClose asChild>
              <button className="button button-secondary" type="button">
                Cancelar
              </button>
            </DialogClose>
            <button
              className="button button-primary compact-button"
              type="submit"
              disabled={pending}
            >
              {pending ? 'Salvando…' : 'Salvar'}
            </button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
