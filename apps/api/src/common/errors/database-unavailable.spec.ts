import { Prisma } from '@prisma/client';
import { isDatabaseUnavailable } from './database-unavailable';

const clientVersion = 'teste';

describe('isDatabaseUnavailable', () => {
  it('reconhece falha ao conectar', () => {
    expect(
      isDatabaseUnavailable(
        new Prisma.PrismaClientInitializationError(
          'sem conexão',
          clientVersion,
        ),
      ),
    ).toBe(true);
  });

  it('reconhece conexão perdida durante o uso', () => {
    expect(
      isDatabaseUnavailable(
        new Prisma.PrismaClientKnownRequestError('caiu', {
          code: 'P1017',
          clientVersion,
        }),
      ),
    ).toBe(true);
  });

  it('reconhece o limite de uso do Neon', () => {
    expect(
      isDatabaseUnavailable(
        new Prisma.PrismaClientUnknownRequestError(
          'ERROR: Your account or project has exceeded the compute time quota.',
          { clientVersion },
        ),
      ),
    ).toBe(true);
  });

  it('não confunde com erro da consulta ou do código', () => {
    expect(
      isDatabaseUnavailable(
        new Prisma.PrismaClientKnownRequestError('repetido', {
          code: 'P2002',
          clientVersion,
        }),
      ),
    ).toBe(false);
    expect(isDatabaseUnavailable(new Error('outro'))).toBe(false);
  });
});
