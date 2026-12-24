import { describe, expect, it } from 'vitest';
import { staffConsentSources } from './campaigns';

describe('staffConsentSources', () => {
  it('a equipe não escolhe "site" para um aceite novo', () => {
    expect(staffConsentSources(undefined, false).options).not.toContain('site');
    expect(staffConsentSources('site', false)).toMatchObject({
      selected: 'in_person',
    });
    expect(staffConsentSources('site', false).options).not.toContain('site');
  });

  it('mostra a origem do aceite vigente', () => {
    expect(staffConsentSources('site', true).selected).toBe('site');
    expect(staffConsentSources('whatsapp', true).selected).toBe('whatsapp');
  });
});
