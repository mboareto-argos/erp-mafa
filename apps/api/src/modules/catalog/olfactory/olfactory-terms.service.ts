import { HttpStatus, Injectable } from '@nestjs/common';
import { OlfactoryTermKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../audit/audit.service';
import { OutboxService } from '../../events/outbox.service';
import { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { DEFAULT_TERMS } from './olfactory-defaults';
import { CreateTermDto, UpdateTermDto } from './olfactory.schema';

type Tx = Prisma.TransactionClient;

export const TERM_SELECT = {
  id: true,
  kind: true,
  code: true,
  name: true,
  description: true,
  groupCode: true,
  color: true,
  position: true,
  active: true,
} satisfies Prisma.OlfactoryTermSelect;

// Mesmo formato dos códigos do protótipo: minúsculas, números e "_".
export function termCode(name: string) {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
    .replace(/_+$/g, '');
}

// A empresa recebe as listas do protótipo na primeira vez que usa a
// curadoria (ADR-0019, item 4). skipDuplicates cobre duas requisições ao
// mesmo tempo (índice único empresa + lista + código).
export async function ensureDefaultTerms(tx: Tx, companyId: string) {
  const existing = await tx.olfactoryTerm.count({ where: { companyId } });
  if (existing > 0) return;
  await tx.olfactoryTerm.createMany({
    data: (Object.keys(DEFAULT_TERMS) as OlfactoryTermKind[]).flatMap((kind) =>
      DEFAULT_TERMS[kind].map((term, position) => ({
        companyId,
        kind,
        code: term.code,
        name: term.name,
        description: term.description ?? null,
        groupCode: term.groupCode ?? null,
        color: term.color ?? null,
        position,
      })),
    ),
    skipDuplicates: true,
  });
}

// Fase 2, PR-D: listas da curadoria (famílias, sensações, contextos de uso,
// eixos do DNA, acordes e notas). Um termo nunca é apagado: é desativado,
// e as fichas que já o usam continuam válidas.
@Injectable()
export class OlfactoryTermsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly outbox: OutboxService,
  ) {}

  list(companyId: string, kind?: OlfactoryTermKind) {
    return this.prisma.$transaction(async (tx) => {
      await ensureDefaultTerms(tx, companyId);
      return tx.olfactoryTerm.findMany({
        where: { companyId, ...(kind ? { kind } : {}) },
        orderBy: [{ kind: 'asc' }, { position: 'asc' }, { name: 'asc' }],
        select: TERM_SELECT,
      });
    });
  }

  create(tenant: CurrentTenantContext, dto: CreateTermDto) {
    const { companyId } = tenant;
    const code = termCode(dto.name);
    if (!code)
      throw new AppError(
        'VALIDATION_ERROR',
        'Use letras ou números no nome.',
        HttpStatus.BAD_REQUEST,
        'name',
      );
    this.assertKindFields(dto.kind, {
      ...dto,
      groupCode: dto.groupCode ?? null,
    });
    return this.prisma.$transaction(async (tx) => {
      await ensureDefaultTerms(tx, companyId);
      await this.assertNameFree(tx, companyId, dto.kind, dto.name, code);
      const last = await tx.olfactoryTerm.aggregate({
        where: { companyId, kind: dto.kind },
        _max: { position: true },
      });
      const term = await tx.olfactoryTerm.create({
        data: {
          companyId,
          kind: dto.kind,
          code,
          name: dto.name,
          description: dto.description ?? null,
          groupCode: dto.groupCode ?? null,
          color: dto.color ?? null,
          position: (last._max.position ?? -1) + 1,
          createdBy: tenant.userId,
        },
        select: TERM_SELECT,
      });
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'olfactory_term.created',
        entityType: 'olfactory_term',
        entityId: term.id,
        afterData: term,
      });
      return term;
    });
  }

  update(tenant: CurrentTenantContext, termId: string, dto: UpdateTermDto) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.olfactoryTerm.findFirst({
        where: { id: termId, companyId },
        select: TERM_SELECT,
      });
      if (!before)
        throw new AppError(
          'TERM_NOT_FOUND',
          'Termo não encontrado.',
          HttpStatus.NOT_FOUND,
        );
      this.assertKindFields(before.kind, dto);
      // O código fica: o site e as fichas já carregadas dependem dele.
      if (dto.name && dto.name.toLowerCase() !== before.name.toLowerCase())
        await this.assertNameFree(tx, companyId, before.kind, dto.name, null);
      const term = await tx.olfactoryTerm.update({
        where: { id: termId },
        data: {
          name: dto.name,
          description: dto.description,
          groupCode: dto.groupCode,
          color: dto.color,
          position: dto.position,
          active: dto.active,
        },
        select: TERM_SELECT,
      });
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'olfactory_term.updated',
        entityType: 'olfactory_term',
        entityId: term.id,
        beforeData: before,
        afterData: term,
      });
      // Fase 5, PR-B: nome, descrição, grupo e cor do termo saem na ficha.
      if (
        term.name !== before.name ||
        term.description !== before.description ||
        term.groupCode !== before.groupCode ||
        term.color !== before.color
      )
        await this.outbox.catalogChangedByProfiles(tx, companyId, {
          OR: [{ familyId: term.id }, { items: { some: { termId: term.id } } }],
        });
      return term;
    });
  }

  private assertKindFields(
    kind: OlfactoryTermKind,
    dto: { groupCode?: string | null; color?: string | null },
  ) {
    if (kind === 'context' && dto.groupCode === null)
      throw new AppError(
        'VALIDATION_ERROR',
        'Escolha o grupo do contexto.',
        HttpStatus.BAD_REQUEST,
        'groupCode',
      );
    if (kind !== 'context' && dto.groupCode)
      throw new AppError(
        'VALIDATION_ERROR',
        'Só contextos de uso têm grupo.',
        HttpStatus.BAD_REQUEST,
        'groupCode',
      );
    if (kind !== 'note' && dto.color)
      throw new AppError(
        'VALIDATION_ERROR',
        'Só notas têm cor.',
        HttpStatus.BAD_REQUEST,
        'color',
      );
  }

  private async assertNameFree(
    tx: Tx,
    companyId: string,
    kind: OlfactoryTermKind,
    name: string,
    code: string | null,
  ) {
    const taken = await tx.olfactoryTerm.findFirst({
      where: {
        companyId,
        kind,
        OR: [
          { name: { equals: name, mode: 'insensitive' } },
          ...(code ? [{ code }] : []),
        ],
      },
      select: { id: true },
    });
    if (taken)
      throw new AppError(
        'TERM_IN_USE',
        'Já existe um termo com este nome nesta lista.',
        HttpStatus.CONFLICT,
        'name',
      );
  }
}
