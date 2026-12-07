import { HttpStatus, Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import { AppError } from '../../../common/errors/app-error';
import { AuditService } from '../../audit/audit.service';
import { CurrentTenantContext } from '../../tenancy/jwt-payload.interface';
import { CreateFragranceLineDto } from './fragrance-line.schema';

// Linha da fragrância (ADR-0009, item 2): agrupa perfume, spray, splash e
// loção da mesma família. O produto escolhe a linha no cadastro.
@Injectable()
export class FragranceLinesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(companyId: string) {
    return this.prisma.fragranceLine.findMany({
      where: { companyId, deletedAt: null },
      orderBy: { name: 'asc' },
      select: { id: true, name: true, _count: { select: { products: true } } },
    });
  }

  async create(tenant: CurrentTenantContext, dto: CreateFragranceLineDto) {
    const { companyId } = tenant;
    return this.prisma.$transaction(async (tx) => {
      const taken = await tx.fragranceLine.findFirst({
        where: { companyId, name: { equals: dto.name, mode: 'insensitive' } },
        select: { id: true },
      });
      if (taken)
        throw new AppError(
          'FRAGRANCE_LINE_IN_USE',
          'Já existe uma linha com este nome.',
          HttpStatus.CONFLICT,
          'name',
        );
      const line = await tx.fragranceLine.create({
        data: { companyId, name: dto.name, createdBy: tenant.userId },
        select: { id: true, name: true },
      });
      await this.audit.record(tx, {
        companyId,
        userId: tenant.userId,
        action: 'fragrance_line.created',
        entityType: 'fragrance_line',
        entityId: line.id,
        afterData: { name: line.name },
      });
      return line;
    });
  }
}
