/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { switchRole } from './utils/role-helpers';

// Fase 2, PR-D (ADR-0009, itens 5 e 6; ADR-0019, itens 1 e 4): listas da
// curadoria, ficha olfativa, conteúdo editorial e aprovação.
describe('Ficha olfativa e curadoria (integração)', () => {
  let app: INestApplication;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  const terms = async (token: string) => {
    const response = await http()
      .get('/api/v1/catalog/olfactory-terms')
      .set(auth(token))
      .expect(200);
    const list = response.body as {
      id: string;
      kind: string;
      code: string;
      active: boolean;
    }[];
    const of = (kind: string) => list.filter((term) => term.kind === kind);
    const code = (kind: string, value: string) =>
      list.find((term) => term.kind === kind && term.code === value)!.id;
    return { list, of, code };
  };

  const save = (token: string, productId: string, body: object) =>
    http()
      .put(`/api/v1/catalog/products/${productId}/olfactory-profile`)
      .set(auth(token))
      .send(body);

  const approve = (token: string, productId: string) =>
    http()
      .post(`/api/v1/catalog/products/${productId}/olfactory-profile/approve`)
      .set(auth(token));

  // Ficha do Asad no protótipo (catalog.js).
  async function asadProfile(token: string) {
    const t = await terms(token);
    const dna = [6, 3, 9, 8, 6, 6, 9, 1];
    const uso = [25, 95, 50, 20, 90, 98, 45, 95, 95, 75, 50, 35, 98];
    return {
      t,
      body: {
        familyId: t.code('family', 'ambarado'),
        fixation: 5,
        projection: 4,
        notesUndisclosed: false,
        tagline: 'Pimenta quente sobre âmbar e baunilha.',
        story: 'Entra como quem não pede licença.',
        persona: 'Para quem tem presença e não precisa levantar a voz.',
        journeyTop: 'Pimenta e abacaxi.',
        journeyHeart: 'O café aparece.',
        journeyBase: 'Âmbar e baunilha colam na pele.',
        ifFabric: 'Couro escovado',
        ifHour: '22h',
        ifPlace: 'Um carro em silêncio, cidade acesa',
        ifSound: 'Baixo e bateria lenta',
        auraColors: ['#8a5a2b', '#4a2c1a', '#B0692A'],
        notes: [
          { termId: t.code('note', 'pimenta_preta'), layer: 'saida' },
          { termId: t.code('note', 'abacaxi'), layer: 'saida' },
          { termId: t.code('note', 'cafe'), layer: 'coracao' },
          { termId: t.code('note', 'ambar'), layer: 'fundo' },
          { termId: t.code('note', 'baunilha'), layer: 'fundo' },
        ],
        accords: [
          { termId: t.code('accord', 'especiado_quente'), weight: 90 },
          { termId: t.code('accord', 'ambar'), weight: 85 },
        ],
        axes: t.of('axis').map((term, index) => ({
          termId: term.id,
          value: dna[index],
        })),
        contexts: t.of('context').map((term, index) => ({
          termId: term.id,
          score: uso[index],
        })),
        sensations: [
          t.code('sensation', 'presenca'),
          t.code('sensation', 'misterio'),
        ],
        references: [
          {
            type: 'similaridade_validada',
            name: 'Sauvage Elixir',
            brand: 'Dior',
            comment: 'Contraste entre especiarias e âmbar.',
          },
        ],
      },
    };
  }

  it('a empresa recebe as listas do protótipo na primeira vez', async () => {
    const { accessToken: token } = await registerCompany(app);
    const t = await terms(token);
    expect(t.of('family')).toHaveLength(7);
    expect(t.of('sensation')).toHaveLength(8);
    expect(t.of('context')).toHaveLength(13);
    expect(t.of('axis')).toHaveLength(8);
    expect(t.of('accord').length).toBeGreaterThan(20);
    expect(t.of('note').length).toBeGreaterThan(80);
    // Uma segunda leitura não duplica.
    expect((await terms(token)).list).toHaveLength(t.list.length);

    const created = await http()
      .post('/api/v1/catalog/olfactory-terms')
      .set(auth(token))
      .send({ kind: 'note', name: 'Açafrão', color: '#C9701F' })
      .expect(201);
    expect(created.body).toMatchObject({
      code: 'acafrao',
      color: '#c9701f',
      active: true,
    });
    const duplicate = await http()
      .post('/api/v1/catalog/olfactory-terms')
      .set(auth(token))
      .send({ kind: 'note', name: 'açafrão' })
      .expect(409);
    expect(duplicate.body.error.code).toBe('TERM_IN_USE');
    const noGroup = await http()
      .post('/api/v1/catalog/olfactory-terms')
      .set(auth(token))
      .send({ kind: 'context', name: 'Praia' })
      .expect(400);
    expect(noGroup.body.error.field).toBe('groupCode');

    const renamed = await http()
      .patch(`/api/v1/catalog/olfactory-terms/${created.body.id}`)
      .set(auth(token))
      .send({ name: 'Açafrão persa', active: false })
      .expect(200);
    expect(renamed.body).toMatchObject({ code: 'acafrao', active: false });
  });

  it('salva a ficha completa, aprova e volta para revisão ao editar', async () => {
    const { accessToken: token } = await registerCompany(app);
    const product = await createProduct(app, token, { name: 'Asad' });
    const empty = await http()
      .get(`/api/v1/catalog/products/${product.id}/olfactory-profile`)
      .set(auth(token))
      .expect(200);
    expect(empty.body).toEqual({ productId: product.id, profile: null });
    expect((await approve(token, product.id).expect(404)).body.error.code).toBe(
      'PROFILE_NOT_FOUND',
    );

    const { body } = await asadProfile(token);
    const saved = await save(token, product.id, body).expect(200);
    const profile = saved.body.profile;
    expect(profile.status).toBe('em_revisao');
    expect(profile.missing).toEqual([]);
    expect(profile.auraColors).toEqual(['#8a5a2b', '#4a2c1a', '#b0692a']);
    expect(profile.notes.map((note: any) => note.layer)).toEqual([
      'saida',
      'saida',
      'coracao',
      'fundo',
      'fundo',
    ]);
    expect(profile.axes.map((axis: any) => axis.value)).toEqual([
      6, 3, 9, 8, 6, 6, 9, 1,
    ]);
    expect(profile.references).toEqual([
      expect.objectContaining({
        type: 'similaridade_validada',
        name: 'Sauvage Elixir',
      }),
    ]);

    const approved = await approve(token, product.id).expect(201);
    expect(approved.body.profile.status).toBe('aprovada');
    expect(approved.body.profile.reviewedAt).toBeTruthy();

    const edited = await save(token, product.id, {
      ...body,
      tagline: 'Pimenta, café e âmbar.',
    }).expect(200);
    expect(edited.body.profile.status).toBe('em_revisao');
    expect(edited.body.profile.reviewedAt).toBeNull();
    expect(edited.body.profile.tagline).toBe('Pimenta, café e âmbar.');
  });

  it('aprovar exige ficha completa', async () => {
    const { accessToken: token } = await registerCompany(app);
    const product = await createProduct(app, token);
    const { body } = await asadProfile(token);
    const partial = await save(token, product.id, {
      ...body,
      familyId: null,
      fixation: null,
      axes: body.axes.slice(0, 7),
      sensations: [],
      notes: [],
    }).expect(200);
    expect(partial.body.profile.missing).toEqual([
      'family',
      'fixation',
      'axes',
      'sensations',
      'notes',
    ]);
    const refused = await approve(token, product.id).expect(422);
    expect(refused.body.error.code).toBe('PROFILE_INCOMPLETE');
    expect(refused.body.error.details.missing).toContain('axes');

    // Composição não divulgada pela marca dispensa as notas.
    const undisclosed = await save(token, product.id, {
      ...body,
      notes: [],
      accords: [],
      notesUndisclosed: true,
    }).expect(200);
    expect(undisclosed.body.profile.missing).toEqual([]);
    await approve(token, product.id).expect(201);
  });

  it('referência sem tipo e termo de outra lista são recusados', async () => {
    const { accessToken: token } = await registerCompany(app);
    const product = await createProduct(app, token);
    const { body, t } = await asadProfile(token);

    const noType = await save(token, product.id, {
      ...body,
      references: [{ name: 'Sauvage', brand: 'Dior' }],
    }).expect(400);
    expect(noType.body.error.code).toBe('VALIDATION_ERROR');

    const wrongList = await save(token, product.id, {
      ...body,
      familyId: t.code('sensation', 'luxo'),
    }).expect(400);
    expect(wrongList.body.error).toMatchObject({
      code: 'INVALID_TERM',
      field: 'familyId',
    });

    const repeated = await save(token, product.id, {
      ...body,
      notes: [
        { termId: t.code('note', 'baunilha'), layer: 'coracao' },
        { termId: t.code('note', 'baunilha'), layer: 'fundo' },
      ],
    }).expect(400);
    expect(repeated.body.error.code).toBe('INVALID_TERM');

    const axis = t.of('axis')[0].id;
    const outOfScale = await save(token, product.id, {
      ...body,
      axes: [{ termId: axis, value: 11 }],
    }).expect(400);
    expect(outOfScale.body.error.code).toBe('VALIDATION_ERROR');

    // Termo desativado não entra numa ficha nova.
    const note = t.code('note', 'cafe');
    await http()
      .patch(`/api/v1/catalog/olfactory-terms/${note}`)
      .set(auth(token))
      .send({ active: false })
      .expect(200);
    const inactive = await save(token, product.id, {
      ...body,
      notes: [{ termId: note, layer: 'coracao' }],
    }).expect(400);
    expect(inactive.body.error.message).toContain('desativado');
  });

  it('só o proprietário aprova; o administrador edita a ficha', async () => {
    const session = await registerCompany(app);
    const product = await createProduct(app, session.accessToken);
    const { body } = await asadProfile(session.accessToken);
    const admin = await switchRole(app, session, 'admin');
    await save(admin, product.id, body).expect(200);
    const refused = await approve(admin, product.id).expect(403);
    expect(refused.body.error.code).toBe('FORBIDDEN');

    const viewer = await switchRole(app, session, 'viewer');
    await http()
      .get(`/api/v1/catalog/products/${product.id}/olfactory-profile`)
      .set(auth(viewer))
      .expect(200);
    await save(viewer, product.id, body).expect(403);
    await http()
      .post('/api/v1/catalog/olfactory-terms')
      .set(auth(viewer))
      .send({ kind: 'note', name: 'Oud' })
      .expect(403);

    const owner = await switchRole(app, session, 'owner');
    await approve(owner, product.id).expect(201);
  });

  it('isolamento entre empresas: listas e fichas', async () => {
    const a = await registerCompany(app);
    const b = await registerCompany(app);
    const productA = await createProduct(app, a.accessToken);
    const productB = await createProduct(app, b.accessToken);
    const { body: bodyA, t: termsA } = await asadProfile(a.accessToken);
    const { body: bodyB } = await asadProfile(b.accessToken);
    await save(a.accessToken, productA.id, bodyA).expect(200);

    // Cada empresa tem a sua cópia das listas.
    const termsB = await terms(b.accessToken);
    const idsB = new Set(termsB.list.map((term) => term.id));
    expect(termsA.list.some((term) => idsB.has(term.id))).toBe(false);

    // B não lê nem grava a ficha do produto de A.
    await http()
      .get(`/api/v1/catalog/products/${productA.id}/olfactory-profile`)
      .set(auth(b.accessToken))
      .expect(404);
    await save(b.accessToken, productA.id, bodyB).expect(404);
    await approve(b.accessToken, productA.id).expect(404);

    // B não usa termos de A na própria ficha.
    const foreign = await save(b.accessToken, productB.id, {
      ...bodyB,
      familyId: bodyA.familyId,
    }).expect(400);
    expect(foreign.body.error.code).toBe('INVALID_TERM');

    // B não edita termos de A.
    await http()
      .patch(`/api/v1/catalog/olfactory-terms/${bodyA.familyId}`)
      .set(auth(b.accessToken))
      .send({ name: 'Invadido' })
      .expect(404);

    const stillA = await http()
      .get(`/api/v1/catalog/products/${productA.id}/olfactory-profile`)
      .set(auth(a.accessToken))
      .expect(200);
    expect(stillA.body.profile.familyId).toBe(bodyA.familyId);
  });
});
