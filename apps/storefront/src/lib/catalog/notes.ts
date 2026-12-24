// Desenho de cada nota da lista da curadoria (códigos do ERP, ADR-0019). É só
// ilustração: nome, cor e descrição vêm do ERP. Nota nova, sem desenho aqui,
// aparece como uma nuvem na cor cadastrada.
const CODES = {
  pepper: 'pimenta_preta pimenta_rosa pimenta_de_sichuan',
  fruit:
    'abacaxi ameixa_mirabelle ameixa frutas_tropicais lichia coco figo melao ameixa_vermelha',
  leaf: 'tabaco patchouli davana salvia artemisia musgo hortela',
  bean: 'cafe cacau chocolate noz_moscada fava_tonka praline cumaru almiscar_moca',
  flower:
    'iris orquidea heliotropio jasmim flor_de_laranjeira geranio tuberosa flores_brancas neroli ylang_ylang magnolia osmanthus narciso lirio_d_agua lotus lirio gardenia madressilva orquidea_baunilha fresia flor_de_macieira',
  resin: 'ambar benjoim ladano acucar elemi',
  pod: 'baunilha baunilha_bourbon cardamomo',
  sprig: 'lavanda vetiver lirio_do_vale',
  citrus:
    'tangerina mandarina bergamota toranja torta_de_limao laranja laranja_amarga pomelo_rosa',
  honey: 'acorde_gourmand caramelo leite mel agua_de_coco',
  wood: 'sandalo cedro madeira_de_ambar couro madeira_de_guaiaco',
  berry:
    'morango_tostado cassis framboesa zimbro groselha_preta roma amora_silvestre framboesa_negra',
  apple: 'maca maca_vermelha pera',
  root: 'gengibre',
  rose: 'rosa rosa_de_maio peonia rosa_turca',
  star: 'especiarias',
  stick: 'canela',
} as const;

export type NoteKind = keyof typeof CODES | 'cloud';

const KIND_BY_CODE = new Map<string, NoteKind>(
  Object.entries(CODES).flatMap(([kind, codes]) =>
    codes.split(' ').map((code) => [code, kind as NoteKind] as const),
  ),
);

export const noteKind = (code: string): NoteKind =>
  KIND_BY_CODE.get(code) ?? 'cloud';

const HEX = /^#[0-9a-f]{6}$/i;
export const noteColor = (color: string | null) =>
  color && HEX.test(color) ? color : '#c9a15c';
