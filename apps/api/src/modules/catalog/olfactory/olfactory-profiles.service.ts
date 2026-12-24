import { HttpStatus, Injectable } from '@nestjs/common';
import { OlfactoryTermKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../audit/audit.service';
import { OutboxService } from '../../events/outbox.service';
import { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { ensureDefaultTerms } from './olfactory-terms.service';
import { SaveProfileDto } from './olfactory.schema';

type Tx = Prisma.TransactionClient;

export type ProfileGap =
  | 'family'
  | 'fixation'
  | 'projection'
  | 'axes'
  | 'contexts'
  | 'sensations'
  | 'notes';

const PROFILE_INCLUDE = {
  items: { orderBy: { position: 'asc' } },
  references: { orderBy: { position: 'asc' } },
} satisfies Prisma.OlfactoryProfileInclude;

type ProfileRow = Prisma.OlfactoryProfileGetPayload<{
  include: typeof PROFILE_INCLUDE;
}>;

const EDITORIAL_FIELDS = [
  'tagline',
  'story',
  'persona',
  'journeyTop',
  'journeyHeart',
  'journeyBase',
  'ifFabric',
  'ifHour',
  'ifPlace',
  'ifSound',
] as const;

// Fase 2, PR-D (ADR-0009, item 5; ADR-0019, itens 1 e 4): ficha olfativa e
// conteúdo editorial do produto. A ficha é salva inteira e sempre volta para
// revisão; só quem tem approve_olfactory_profile (o proprietário) aprova, e
// só a ficha aprovada sai no canal (rotas do canal, PR-F).
@Injectable()
export class OlfactoryProfilesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  get(companyId: string, productId: string) {
    return this.prisma.$transaction(async (tx) => {
      await findProduct(tx, companyId, productId);
      await ensureDefaultTerms(tx, companyId);
      return this.load(tx, companyId, productId);
    });
  }

  save(tenant: CurrentTenantContext, productId: string, dto: SaveProfileDto) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await findProduct(tx, companyId, productId);
      await ensureDefaultTerms(tx, companyId);
      const before = await tx.olfactoryProfile.findUnique({
        where: { productId },
        include: PROFILE_INCLUDE,
      });
      await assertTerms(tx, companyId, dto, before);

      const data = {
        familyId: dto.familyId,
        fixation: dto.fixation,
        projection: dto.projection,
        notesUndisclosed: dto.notesUndisclosed,
        ...Object.fromEntries(
          EDITORIAL_FIELDS.map((field) => [field, dto[field] ?? null]),
        ),
        auraColors: dto.auraColors,
        status: 'em_revisao' as const,
        reviewedBy: null,
        reviewedAt: null,
        updatedBy: tenant.userId,
      };
      const profile = before
        ? await tx.olfactoryProfile.update({ where: { id: before.id }, data })
        : await tx.olfactoryProfile.create({
            data: {
              ...data,
              companyId,
              productId,
              createdBy: tenant.userId,
            },
          });

      await tx.olfactoryProfileItem.deleteMany({
        where: { profileId: profile.id },
      });
      await tx.olfactoryReference.deleteMany({
        where: { profileId: profile.id },
      });
      const item = (
        termId: string,
        kind: OlfactoryTermKind,
        position: number,
        extra: { layer?: 'saida' | 'coracao' | 'fundo'; value?: number } = {},
      ) => ({
        companyId,
        profileId: profile.id,
        termId,
        kind,
        position,
        layer: extra.layer ?? null,
        value: extra.value ?? null,
      });
      await tx.olfactoryProfileItem.createMany({
        data: [
          ...dto.notes.map((note, index) =>
            item(note.termId, 'note', index, { layer: note.layer }),
          ),
          ...dto.accords.map((accord, index) =>
            item(accord.termId, 'accord', index, { value: accord.weight }),
          ),
          ...dto.axes.map((axis, index) =>
            item(axis.termId, 'axis', index, { value: axis.value }),
          ),
          ...dto.contexts.map((context, index) =>
            item(context.termId, 'context', index, { value: context.score }),
          ),
          ...dto.sensations.map((termId, index) =>
            item(termId, 'sensation', index),
          ),
        ],
      });
      await tx.olfactoryReference.createMany({
        data: dto.references.map((reference, position) => ({
          companyId,
          profileId: profile.id,
          type: reference.type,
          name: reference.name,
          brand: reference.brand ?? null,
          comment: reference.comment ?? null,
          position,
        })),
      });

      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'olfactory_profile.saved',
        entityType: 'product',
        entityId: productId,
        beforeData: before ? summary(before) : undefined,
        afterData: {
          status: 'em_revisao',
          familyId: dto.familyId,
          notes: dto.notes.length,
          accords: dto.accords.length,
          axes: dto.axes.length,
          contexts: dto.contexts.length,
          sensations: dto.sensations.length,
          references: dto.references.length,
        },
      });
      // Fase 5, PR-B: a ficha aprovada volta para revisão e sai do site. Uma
      // que já estava em revisão não aparece lá, então não avisa.
      if (before?.status === 'aprovada')
        await this.outbox.catalogChanged(tx, companyId, [productId]);
      return this.load(tx, companyId, productId);
    });
  }

  approve(tenant: CurrentTenantContext, productId: string) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      await findProduct(tx, companyId, productId);
      const profile = await tx.olfactoryProfile.findUnique({
        where: { productId },
        include: PROFILE_INCLUDE,
      });
      if (!profile)
        throw new AppError(
          'PROFILE_NOT_FOUND',
          'Este produto ainda não tem ficha olfativa.',
          HttpStatus.NOT_FOUND,
        );
      if (profile.status === 'aprovada')
        return this.load(tx, companyId, productId);
      const missing = await profileGaps(tx, companyId, profile);
      if (missing.length > 0)
        throw new AppError(
          'PROFILE_INCOMPLETE',
          'A ficha ainda não está completa para aprovar.',
          HttpStatus.UNPROCESSABLE_ENTITY,
          undefined,
          { missing },
        );
      await tx.olfactoryProfile.update({
        where: { id: profile.id },
        data: {
          status: 'aprovada',
          reviewedBy: tenant.userId,
          reviewedAt: new Date(),
        },
      });
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'olfactory_profile.approved',
        entityType: 'product',
        entityId: productId,
        beforeData: { status: profile.status },
        afterData: { status: 'aprovada' },
      });
      await this.outbox.catalogChanged(tx, companyId, [productId]);
      return this.load(tx, companyId, productId);
    });
  }

  private async load(tx: Tx, companyId: string, productId: string) {
    const profile = await tx.olfactoryProfile.findUnique({
      where: { productId },
      include: PROFILE_INCLUDE,
    });
    if (!profile) return { productId, profile: null };
    const byKind = (kind: OlfactoryTermKind) =>
      profile.items.filter((entry) => entry.kind === kind);
    return {
      productId,
      profile: {
        status: profile.status,
        reviewedAt: profile.reviewedAt,
        updatedAt: profile.updatedAt,
        familyId: profile.familyId,
        fixation: profile.fixation,
        projection: profile.projection,
        notesUndisclosed: profile.notesUndisclosed,
        ...Object.fromEntries(
          EDITORIAL_FIELDS.map((field) => [field, profile[field]]),
        ),
        auraColors: profile.auraColors,
        notes: byKind('note').map((entry) => ({
          termId: entry.termId,
          layer: entry.layer,
        })),
        accords: byKind('accord').map((entry) => ({
          termId: entry.termId,
          weight: entry.value,
        })),
        axes: byKind('axis').map((entry) => ({
          termId: entry.termId,
          value: entry.value,
        })),
        contexts: byKind('context').map((entry) => ({
          termId: entry.termId,
          score: entry.value,
        })),
        sensations: byKind('sensation').map((entry) => entry.termId),
        references: profile.references.map((reference) => ({
          type: reference.type,
          name: reference.name,
          brand: reference.brand,
          comment: reference.comment,
        })),
        missing: await profileGaps(tx, companyId, profile),
      },
    };
  }
}

async function findProduct(tx: Tx, companyId: string, productId: string) {
  const product = await tx.product.findFirst({
    where: { id: productId, companyId, deletedAt: null },
    select: { id: true },
  });
  if (!product)
    throw new AppError(
      'PRODUCT_NOT_FOUND',
      'Produto não encontrado.',
      HttpStatus.NOT_FOUND,
    );
}

// Ficha completa para aprovar: família, fixação, projeção, todos os eixos
// e contextos ativos com valor, ao menos uma sensação e as notas (a não ser
// que a marca não divulgue a composição).
export async function profileGaps(
  tx: Tx,
  companyId: string,
  profile: ProfileRow,
): Promise<ProfileGap[]> {
  const active = await tx.olfactoryTerm.findMany({
    where: { companyId, active: true, kind: { in: ['axis', 'context'] } },
    select: { id: true, kind: true },
  });
  const filled = new Set(profile.items.map((entry) => entry.termId));
  const complete = (kind: OlfactoryTermKind) =>
    active
      .filter((term) => term.kind === kind)
      .every((term) => filled.has(term.id));
  const has = (kind: OlfactoryTermKind) =>
    profile.items.some((entry) => entry.kind === kind);
  const gaps: ProfileGap[] = [];
  if (!profile.familyId) gaps.push('family');
  if (profile.fixation === null) gaps.push('fixation');
  if (profile.projection === null) gaps.push('projection');
  if (!complete('axis')) gaps.push('axes');
  if (!complete('context')) gaps.push('contexts');
  if (!has('sensation')) gaps.push('sensations');
  if (!profile.notesUndisclosed && !has('note')) gaps.push('notes');
  return gaps;
}

// Cada termo precisa ser da empresa, da lista certa e aparecer uma vez. Um
// termo desativado só fica se a ficha já o usava.
async function assertTerms(
  tx: Tx,
  companyId: string,
  dto: SaveProfileDto,
  before: ProfileRow | null,
) {
  const wanted: { termId: string; kind: OlfactoryTermKind; field: string }[] = [
    ...(dto.familyId
      ? [{ termId: dto.familyId, kind: 'family' as const, field: 'familyId' }]
      : []),
    ...dto.notes.map((n) => ({
      termId: n.termId,
      kind: 'note' as const,
      field: 'notes',
    })),
    ...dto.accords.map((a) => ({
      termId: a.termId,
      kind: 'accord' as const,
      field: 'accords',
    })),
    ...dto.axes.map((a) => ({
      termId: a.termId,
      kind: 'axis' as const,
      field: 'axes',
    })),
    ...dto.contexts.map((c) => ({
      termId: c.termId,
      kind: 'context' as const,
      field: 'contexts',
    })),
    ...dto.sensations.map((termId) => ({
      termId,
      kind: 'sensation' as const,
      field: 'sensations',
    })),
  ];
  const seen = new Set<string>();
  for (const entry of wanted) {
    if (seen.has(entry.termId))
      throw invalidTerm(entry.field, 'O mesmo termo aparece mais de uma vez.');
    seen.add(entry.termId);
  }
  const terms = await tx.olfactoryTerm.findMany({
    where: { companyId, id: { in: [...seen] } },
    select: { id: true, kind: true, active: true },
  });
  const byId = new Map(terms.map((term) => [term.id, term]));
  const used = new Set([
    ...(before?.familyId ? [before.familyId] : []),
    ...(before?.items.map((entry) => entry.termId) ?? []),
  ]);
  for (const entry of wanted) {
    const term = byId.get(entry.termId);
    if (!term || term.kind !== entry.kind)
      throw invalidTerm(entry.field, 'Termo não encontrado nesta lista.');
    if (!term.active && !used.has(term.id))
      throw invalidTerm(entry.field, 'Este termo está desativado.');
  }
}

function invalidTerm(field: string, message: string) {
  return new AppError('INVALID_TERM', message, HttpStatus.BAD_REQUEST, field);
}

function summary(profile: ProfileRow) {
  return {
    status: profile.status,
    familyId: profile.familyId,
    items: profile.items.length,
    references: profile.references.length,
  };
}
