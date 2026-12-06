// Abas de Configurações. Aba sem permissão é ocultada, nunca mostrada
// desabilitada (DS-PERM-001). A API confere a permissão de novo (TA-SEC-001).
export type SettingsTabId = 'catalog' | 'company' | 'team' | 'integrations';

export function settingsTabs(permissions: string[]) {
  const can = (permission: string) => permissions.includes(permission);
  return [
    { id: 'catalog', label: 'Catálogo', visible: can('view_catalog') },
    { id: 'company', label: 'Empresa', visible: can('view_company_settings') },
    { id: 'team', label: 'Equipe', visible: can('manage_users') },
    {
      id: 'integrations',
      label: 'Integrações',
      visible: can('manage_integrations'),
    },
  ]
    .filter((tab) => tab.visible)
    .map(({ id, label }) => ({ id: id as SettingsTabId, label }));
}
