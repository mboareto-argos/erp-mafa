/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';

// Fase 2, PR-C (ADR-0009, itens 2 e 4; ADR-0019, item 2): conteúdo
// comercial, fotos com papel e ordem e publicação no site.
describe('Conteúdo, fotos e publicação no site (integração)', () => {
  let app: INestApplication;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  let counter = 0;
  const photo = () => {
    counter += 1;
    return `/uploads/teste/foto-${Date.now()}-${counter}.jpg`;
  };

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  const detail = async (token: string, productId: string) =>
    (
      await http()
        .get(`/api/v1/catalog/products/${productId}`)
        .set(auth(token))
        .expect(200)
    ).body;

  const addImage = (token: string, productId: string, body: object) =>
    http()
      .post(`/api/v1/catalog/products/${productId}/images`)
      .set(auth(token))
      .send(body);

  const publish = (token: string, productId: string, body: object) =>
    http()
      .put(`/api/v1/catalog/products/${productId}/channels/site`)
      .set(auth(token))
      .send(body);

  const patch = (token: string, productId: string, body: object) =>
    http()
      .patch(`/api/v1/catalog/products/${productId}`)
      .set(auth(token))
      .send(body);

  // Produto com tudo o que a vitrine pede: slug, descrição curta, foto e preço.
  async function readyProduct(token: string) {
    const product = await createProduct(app, token, { name: 'Asad' });
    await http()
      .post(`/api/v1/catalog/products/${product.id}/reprice`)
      .set(auth(token))
      .send({ salePrice: 199.9, reason: 'preço inicial' })
      .expect(201);
    await patch(token, product.id, {
      slug: `asad-${product.id.slice(0, 8)}`,
      shortDescription: 'Âmbar, baunilha e especiarias.',
    }).expect(200);
    await addImage(token, product.id, {
      url: photo(),
      role: 'frasco',
    }).expect(201);
    return product;
  }

  it('fotos com papel e ordem; a primeira é sempre a foto principal (image_url)', async () => {
    const { accessToken: token } = await registerCompany(app);
    const product = await createProduct(app, token);
    const [frasco, claro, escuro] = [photo(), photo(), photo()];

    await addImage(token, product.id, { url: frasco, role: 'frasco' }).expect(
      201,
    );
    await addImage(token, product.id, {
      url: claro,
      role: 'ambiente_claro',
    }).expect(201);
    const added = await addImage(token, product.id, {
      url: escuro,
      role: 'ambiente_escuro',
      altText: 'Frasco sobre mármore escuro',
    }).expect(201);
    expect(added.body.images.map((image: any) => image.position)).toEqual([
      0, 1, 2,
    ]);

    let current = await detail(token, product.id);
    expect(current.imageUrl).toBe(frasco);
    const ids = current.images.map((image: any) => image.id);

    await http()
      .put(`/api/v1/catalog/products/${product.id}/images/order`)
      .set(auth(token))
      .send({ imageIds: [ids[2], ids[0], ids[1]] })
      .expect(200);
    current = await detail(token, product.id);
    expect(current.images.map((image: any) => image.url)).toEqual([
      escuro,
      frasco,
      claro,
    ]);
    expect(current.imageUrl).toBe(escuro);

    const incomplete = await http()
      .put(`/api/v1/catalog/products/${product.id}/images/order`)
      .set(auth(token))
      .send({ imageIds: [ids[0], ids[1]] })
      .expect(400);
    expect(incomplete.body.error.code).toBe('IMAGE_ORDER_INVALID');

    await http()
      .patch(`/api/v1/catalog/products/${product.id}/images/${ids[1]}`)
      .set(auth(token))
      .send({ role: 'ambiente_escuro' })
      .expect(200);

    const removed = await http()
      .delete(`/api/v1/catalog/products/${product.id}/images/${ids[2]}`)
      .set(auth(token))
      .expect(200);
    expect(removed.body.removedUrl).toBe(escuro);
    current = await detail(token, product.id);
    expect(
      current.images.map((image: any) => [image.url, image.position]),
    ).toEqual([
      [frasco, 0],
      [claro, 1],
    ]);
    expect(current.imageUrl).toBe(frasco);

    const external = await addImage(token, product.id, {
      url: 'https://exemplo.com/foto.jpg',
      role: 'frasco',
    }).expect(400);
    expect(external.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('a foto principal de antes (PATCH imageUrl) continua funcionando sobre as fotos', async () => {
    const { accessToken: token } = await registerCompany(app);
    const product = await createProduct(app, token);
    const first = photo();
    const second = photo();

    await patch(token, product.id, { imageUrl: first }).expect(200);
    let current = await detail(token, product.id);
    expect(current.images).toHaveLength(1);
    expect(current.images[0]).toMatchObject({ url: first, role: 'frasco' });

    await patch(token, product.id, { imageUrl: second }).expect(200);
    current = await detail(token, product.id);
    expect(current.images.map((image: any) => image.url)).toEqual([second]);
    expect(current.imageUrl).toBe(second);

    await patch(token, product.id, { imageUrl: null }).expect(200);
    current = await detail(token, product.id);
    expect(current.images).toHaveLength(0);
    expect(current.imageUrl).toBeNull();
  });

  it('slug único e no formato certo, descrições, gênero, nome em árabe e linha da fragrância', async () => {
    const { accessToken: token } = await registerCompany(app);
    const product = await createProduct(app, token);
    const other = await createProduct(app, token);

    const invalid = await patch(token, product.id, {
      slug: 'Asad Lattafa',
    }).expect(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    await patch(token, product.id, { slug: 'asad-lattafa-100ml' }).expect(200);
    const taken = await patch(token, other.id, {
      slug: 'asad-lattafa-100ml',
    }).expect(409);
    expect(taken.body.error.code).toBe('SLUG_IN_USE');

    const line = await http()
      .post('/api/v1/catalog/fragrance-lines')
      .set(auth(token))
      .send({ name: 'Linha Asad' })
      .expect(201);
    const duplicate = await http()
      .post('/api/v1/catalog/fragrance-lines')
      .set(auth(token))
      .send({ name: 'linha asad' })
      .expect(409);
    expect(duplicate.body.error.code).toBe('FRAGRANCE_LINE_IN_USE');

    await patch(token, product.id, {
      shortDescription: 'Âmbar e baunilha.',
      longDescription: 'Uma fragrância oriental.',
      gender: 'compartilhavel',
      arabicName: 'أسد',
      fragranceLineId: line.body.id,
    }).expect(200);
    const current = await detail(token, product.id);
    expect(current).toMatchObject({
      slug: 'asad-lattafa-100ml',
      shortDescription: 'Âmbar e baunilha.',
      gender: 'compartilhavel',
      arabicName: 'أسد',
      fragranceLine: { id: line.body.id, name: 'Linha Asad' },
    });

    const lines = await http()
      .get('/api/v1/catalog/fragrance-lines')
      .set(auth(token))
      .expect(200);
    expect(lines.body).toEqual([
      expect.objectContaining({ name: 'Linha Asad', _count: { products: 1 } }),
    ]);
  });

  it('publicar no site exige ativo, slug, descrição curta, foto e preço, e o publicado não perde esses requisitos', async () => {
    const { accessToken: token } = await registerCompany(app);
    const bare = await createProduct(app, token);
    const refused = await publish(token, bare.id, { published: true }).expect(
      400,
    );
    expect(refused.body.error.code).toBe('PUBLISH_REQUIREMENTS');
    expect(refused.body.error.details.missing).toEqual([
      'slug',
      'shortDescription',
      'image',
      'price',
    ]);
    expect((await detail(token, bare.id)).siteListing.missing).toHaveLength(4);

    const product = await readyProduct(token);
    const listing = await publish(token, product.id, {
      published: true,
      featured: true,
      position: 3,
    }).expect(200);
    expect(listing.body).toMatchObject({
      published: true,
      featured: true,
      position: 3,
    });
    expect(listing.body.publishedAt).toBeTruthy();
    let current = await detail(token, product.id);
    expect(current.siteListing).toMatchObject({
      published: true,
      missing: [],
    });

    const noSlug = await patch(token, product.id, { slug: null }).expect(400);
    expect(noSlug.body.error.code).toBe('PUBLISHED_REQUIREMENTS');
    expect(noSlug.body.error.details.missing).toEqual(['slug']);
    const imageId = current.images[0].id;
    const noImage = await http()
      .delete(`/api/v1/catalog/products/${product.id}/images/${imageId}`)
      .set(auth(token))
      .expect(400);
    expect(noImage.body.error.code).toBe('PUBLISHED_REQUIREMENTS');
    // A recusa desfaz tudo: o produto continua com slug e foto.
    current = await detail(token, product.id);
    expect(current.slug).toBeTruthy();
    expect(current.images).toHaveLength(1);

    // Variação: sem tipo não pode ter irmã; com tipo, o decant entra.
    const frascoId = current.variants[0].id;
    await http()
      .patch(`/api/v1/catalog/products/${product.id}/variants/${frascoId}`)
      .set(auth(token))
      .send({ type: 'frasco', volumeMl: 100 })
      .expect(200);
    const decant = await http()
      .post(`/api/v1/catalog/products/${product.id}/variants`)
      .set(auth(token))
      .send({
        skuVariant: `${product.sku}-D5`,
        type: 'decant',
        volumeMl: 5,
        salePrice: 29.9,
      })
      .expect(201);
    const variantListing = (variantId: string, published: boolean) =>
      http()
        .put(
          `/api/v1/catalog/products/${product.id}/variants/${variantId}/channels/site`,
        )
        .set(auth(token))
        .send({ published });

    await variantListing(decant.body.id, false).expect(200);
    current = await detail(token, product.id);
    expect(
      Object.fromEntries(
        current.variants.map((variant: any) => [
          variant.id,
          variant.sitePublished,
        ]),
      ),
    ).toEqual({ [frascoId]: true, [decant.body.id]: false });
    const lastVariant = await variantListing(frascoId, false).expect(400);
    expect(lastVariant.body.error.code).toBe('PUBLISHED_REQUIREMENTS');

    // Inativar o produto o tira do site.
    await http()
      .patch(`/api/v1/catalog/products/${product.id}/deactivate`)
      .set(auth(token))
      .expect(200);
    current = await detail(token, product.id);
    expect(current.siteListing.published).toBe(false);
    expect(current.siteListing.missing).toContain('active');
  });

  it('outra empresa não mexe em fotos, conteúdo, publicação nem linhas de um produto alheio', async () => {
    const owner = await registerCompany(app);
    const other = await registerCompany(app);
    const product = await readyProduct(owner.accessToken);
    const imageId = (await detail(owner.accessToken, product.id)).images[0].id;
    const ownerLine = await http()
      .post('/api/v1/catalog/fragrance-lines')
      .set(auth(owner.accessToken))
      .send({ name: 'Linha da dona' })
      .expect(201);

    await addImage(other.accessToken, product.id, {
      url: photo(),
      role: 'frasco',
    }).expect(404);
    await http()
      .delete(`/api/v1/catalog/products/${product.id}/images/${imageId}`)
      .set(auth(other.accessToken))
      .expect(404);
    await publish(other.accessToken, product.id, { published: true }).expect(
      404,
    );
    await patch(other.accessToken, product.id, { slug: 'invasor' }).expect(404);

    const otherProduct = await createProduct(app, other.accessToken);
    const foreignLine = await patch(other.accessToken, otherProduct.id, {
      fragranceLineId: ownerLine.body.id,
    }).expect(400);
    expect(foreignLine.body.error.code).toBe('INVALID_FRAGRANCE_LINE');
    const lines = await http()
      .get('/api/v1/catalog/fragrance-lines')
      .set(auth(other.accessToken))
      .expect(200);
    expect(lines.body).toEqual([]);

    // O mesmo slug pode existir em outra empresa.
    const ownerSlug = (await detail(owner.accessToken, product.id)).slug;
    await patch(other.accessToken, otherProduct.id, {
      slug: ownerSlug,
    }).expect(200);
    expect(
      (await detail(owner.accessToken, product.id)).siteListing.published,
    ).toBe(false);
  });
});
