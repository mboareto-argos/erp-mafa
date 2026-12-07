import { describe, expect, it } from 'vitest';
import {
  notesOf,
  profileForm,
  termsByKind,
  toPayload,
  type OlfactoryTerm,
} from './olfactory';

const term = (
  id: string,
  kind: OlfactoryTerm['kind'],
  position: number,
): OlfactoryTerm => ({
  id,
  kind,
  code: id,
  name: id,
  description: null,
  groupCode: null,
  color: null,
  position,
  active: true,
});

describe('ficha olfativa (Fase 2, PR-D)', () => {
  it('ficha nova começa vazia, sem eixos nem contextos', () => {
    const form = profileForm(null);
    expect(form).toMatchObject({
      familyId: null,
      fixation: null,
      notesUndisclosed: false,
      axes: [],
      contexts: [],
      references: [],
      tagline: null,
    });
  });

  it('o envio limpa textos vazios e referências sem nome, mas mantém a sem tipo', () => {
    const form = {
      ...profileForm(null),
      tagline: '  Pimenta quente.  ',
      story: '   ',
      references: [
        {
          type: 'similaridade_validada' as const,
          name: ' Sauvage ',
          brand: ' Dior ',
          comment: '',
        },
        { type: '' as const, name: 'Libre', brand: null, comment: null },
        { type: '' as const, name: '  ', brand: null, comment: null },
      ],
    };
    const payload = toPayload(form);
    expect(payload.tagline).toBe('Pimenta quente.');
    expect(payload.story).toBeNull();
    expect(payload.references).toEqual([
      {
        type: 'similaridade_validada',
        name: 'Sauvage',
        brand: 'Dior',
        comment: null,
      },
      { type: undefined, name: 'Libre', brand: null, comment: null },
    ]);
  });

  it('notas por camada na ordem salva e termos na ordem da lista', () => {
    const notes = [
      { termId: 'a', layer: 'saida' as const },
      { termId: 'b', layer: 'fundo' as const },
      { termId: 'c', layer: 'saida' as const },
    ];
    expect(notesOf({ notes }, 'saida').map((note) => note.termId)).toEqual([
      'a',
      'c',
    ]);
    const terms = [
      term('z', 'axis', 1),
      term('y', 'axis', 0),
      term('x', 'note', 0),
    ];
    expect(
      termsByKind(
        [
          { ...term('b', 'note', 0), name: 'Âmbar' },
          { ...term('a', 'note', 1), name: 'Açafrão' },
        ],
        'note',
      ).map((item) => item.name),
    ).toEqual(['Açafrão', 'Âmbar']);
    expect(termsByKind(terms, 'axis').map((item) => item.id)).toEqual([
      'y',
      'z',
    ]);
  });
});
