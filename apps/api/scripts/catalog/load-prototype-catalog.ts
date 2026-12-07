// Fase 2, PR-F (ADR-0019, item 5; decisão D8): carga dos 39 produtos do
// protótipo do site. SÓ EM HOMOLOGAÇÃO: recusa qualquer banco sem a marca de
// homologação (comentário do banco, runbook), salvo um banco local com
// --local. Roda pelo workflow "Carga do catálogo (homologação)".
//
//   DATABASE_URL=<url do dono do banco> tsx scripts/catalog/load-prototype-catalog.ts --company <uuid>
//
// Cada produto roda numa transação própria (tudo ou nada por produto). Com a
// URL do dono do banco, o FORCE ROW LEVEL SECURITY é desligado e religado
// dentro dessa mesma transação, como nas migrations com backfill: se algo
// falhar, o rollback devolve o FORCE. Com o papel da aplicação, vale o RLS
// normal pela empresa da transação.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  PrototypeCatalogLoader,
  type PrototypeProduct,
} from '../../src/modules/catalog/prototype-load/prototype-catalog-loader';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function arg(name: string) {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function assertHomologation(prisma: PrismaService) {
  const [{ marker }] = await prisma.$queryRaw<{ marker: string | null }[]>`
    SELECT shobj_description(
      (SELECT oid FROM pg_database WHERE datname = current_database()),
      'pg_database'
    ) AS marker
  `;
  if (marker === 'homologacao') return 'homologação';
  const host = new URL(process.env.DATABASE_URL ?? '').hostname;
  if (
    process.argv.includes('--local') &&
    ['localhost', '127.0.0.1', 'postgres'].includes(host)
  )
    return 'banco local';
  throw new Error(
    'Recusado: este banco não está marcado como homologação (comentário do banco). Nada foi alterado.',
  );
}

async function main() {
  const companyId = arg('company');
  const prisma = new PrismaService();
  await prisma.$connect();
  try {
    const where = await assertHomologation(prisma);
    if (!companyId || !UUID.test(companyId)) {
      const companies = await prisma.company.findMany({
        where: { deletedAt: null },
        select: { id: true, name: true },
        orderBy: { createdAt: 'asc' },
      });
      console.log('Empresas deste banco:');
      for (const company of companies)
        console.log(`  ${company.id}  ${company.name}`);
      throw new Error('Informe --company <id da empresa> e rode de novo.');
    }

    const [{ owner }] = await prisma.$queryRaw<{ owner: boolean }[]>`
      SELECT bool_and(pg_has_role(current_user, c.relowner, 'MEMBER')) AS owner
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relforcerowsecurity
    `;
    const forced = owner
      ? (
          await prisma.$queryRaw<{ name: string }[]>`
            SELECT c.relname AS name
            FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
            WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relforcerowsecurity
          `
        ).map((row) => row.name)
      : [];

    const membership = await prisma.withTenant(companyId, () =>
      prisma.membership.findFirst({
        where: {
          companyId,
          status: 'active',
          deletedAt: null,
          role: { name: 'owner' },
        },
        select: { userId: true, company: { select: { name: true } } },
      }),
    );
    if (!membership)
      throw new Error('Empresa sem proprietário ativo, ou inexistente.');
    const tenant = {
      companyId,
      userId: membership.userId,
      roleName: 'owner',
      permissions: [],
    };

    const file = resolve(__dirname, '../../prisma/data/prototype-catalog.json');
    const { products } = JSON.parse(readFileSync(file, 'utf8')) as {
      products: PrototypeProduct[];
    };
    const lineNames = PrototypeCatalogLoader.lineNames(products);
    const loader = new PrototypeCatalogLoader(prisma);
    console.log(
      `Carga do protótipo (${products.length} produtos) em ${where}, empresa ${membership.company.name}.`,
    );

    const totals = { created: 0, enriched: 0, variants: 0, profiles: 0 };
    for (const item of products) {
      const outcome = await prisma.withTenant(
        companyId,
        async () => {
          for (const table of forced)
            await prisma.$executeRawUnsafe(
              `ALTER TABLE "${table}" NO FORCE ROW LEVEL SECURITY`,
            );
          const result = await loader.load(
            tenant,
            item,
            lineNames.get(item.line)!,
          );
          for (const table of forced)
            await prisma.$executeRawUnsafe(
              `ALTER TABLE "${table}" FORCE ROW LEVEL SECURITY`,
            );
          return result;
        },
        { timeout: 60_000 },
      );
      totals[outcome.action] += 1;
      totals.variants += outcome.variantsCreated;
      if (outcome.profile === 'created') totals.profiles += 1;
      console.log(
        `${outcome.sku}: ${outcome.action === 'created' ? 'criado (inativo)' : 'enriquecido'}, ${outcome.variantsCreated} variação(ões) nova(s), ficha ${outcome.profile === 'created' ? 'em revisão' : 'mantida'}`,
      );
    }
    console.log(
      `Pronto: ${totals.created} criados, ${totals.enriched} enriquecidos, ${totals.variants} variações novas, ${totals.profiles} fichas em revisão.`,
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
