import { Prisma } from '@prisma/client';

// Códigos do Prisma para banco inacessível, conexão perdida ou sem vaga.
const UNAVAILABLE_CODES = new Set([
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
]);

/** O banco não atendeu (fora do ar, suspenso, sem conexão), e não um erro da consulta. */
export function isDatabaseUnavailable(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) return true;
  if (error instanceof Prisma.PrismaClientKnownRequestError)
    return UNAVAILABLE_CODES.has(error.code);
  // O Neon recusa a conexão com este texto quando o limite do plano acaba.
  return (
    error instanceof Prisma.PrismaClientUnknownRequestError &&
    /exceeded the .*quota/i.test(error.message)
  );
}
