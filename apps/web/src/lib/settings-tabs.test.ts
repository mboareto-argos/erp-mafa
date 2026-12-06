import { describe, expect, it } from 'vitest';
import { settingsTabs } from './settings-tabs';

describe('settingsTabs', () => {
  it('mostra Integrações só com manage_integrations', () => {
    const owner = settingsTabs([
      'view_catalog',
      'view_company_settings',
      'manage_users',
      'manage_integrations',
    ]);
    expect(owner.map((tab) => tab.id)).toEqual([
      'catalog',
      'company',
      'team',
      'integrations',
    ]);
  });

  it('oculta a aba, em vez de desabilitar, para quem não tem a permissão', () => {
    const admin = settingsTabs([
      'view_catalog',
      'view_company_settings',
      'manage_users',
    ]);
    expect(admin.map((tab) => tab.id)).not.toContain('integrations');
    expect(admin).toHaveLength(3);
  });
});
