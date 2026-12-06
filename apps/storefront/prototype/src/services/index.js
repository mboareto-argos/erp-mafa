// Camada de serviço: única porta de acesso aos dados. Trocar por chamadas ao ERP no futuro.
import { PRODUCTS, SENSATIONS, KNOWN, FAMILIES, DNA_LABEL, USO_LABEL, TYPES } from '../data/catalog.js';
import { CONFIG, ORDER_STATUS, ORDER_EXCEPTIONS } from '../data/config.js';
import { MOMENTS } from '../data/moments.js';
export const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
export const brl = v => v.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const r2 = v => Math.round(v * 100) / 100;
const byId = Object.fromEntries(PRODUCTS.map(p => [p.id, p]));
const vmap = {}; PRODUCTS.forEach(p => p.variants.forEach(v => vmap[v.id] = { p, v }));

export const catalog = {
  all: () => PRODUCTS, get: id => byId[id], variant: vid => vmap[vid],
  full: p => p.variants[0], decants: p => p.variants.filter(v => v.type === 'decant'),
  withDecant: () => PRODUCTS.filter(p => p.variants.length > 1),
  tagged: t => PRODUCTS.filter(p => p.tags.includes(t)), brands: () => [...new Set(PRODUCTS.map(p => p.brand))].sort(),
  accords: () => { const c = {}; PRODUCTS.forEach(p => p.accords.slice(0, 4).forEach(([a]) => c[a] = (c[a] || 0) + 1)); return Object.entries(c).sort((a, b) => b[1] - a[1]).map(x => x[0]); },
  sensation: id => SENSATIONS.find(s => s.id === id),
  ofType: (...t) => PRODUCTS.filter(p => t.includes(p.type)), perfumes: () => PRODUCTS.filter(p => p.type === 'perfume'),
  line: p => PRODUCTS.filter(x => x.linha === p.linha && x.id !== p.id),
  lines: () => { const g = {}; PRODUCTS.forEach(p => (g[p.linha] = g[p.linha] || []).push(p)); return Object.values(g).filter(a => a.length > 1); },
  bySensation: id => PRODUCTS.filter(p => p.sens.includes(id)).sort((a, b) => a.sens.indexOf(id) - b.sens.indexOf(id)),
};
const AX = Object.keys(DNA_LABEL);
export const dist = (a, b) => Math.sqrt(AX.reduce((s, k) => s + (a[k] - b[k]) ** 2, 0));
const compatG = (a, b) => a === 'U' || b === 'U' || a === b;
export const affinity = (a, b) => a.linha === b.linha ? 100 : Math.max(30, Math.min(96, Math.round(100 - dist(a.dna, b.dna) * 4.5)));
export const related = {
  similar: (p, n = 3) => PRODUCTS.filter(x => x.id !== p.id && x.type === p.type && x.linha !== p.linha && compatG(x.gender, p.gender)).sort((a, b) => dist(a.dna, p.dna) - dist(b.dna, p.dna)).slice(0, n),
  by: (p, ok) => PRODUCTS.filter(x => x.id !== p.id && x.type === p.type && compatG(x.gender, p.gender) && ok(x)).sort((a, b) => dist(a.dna, p.dna) - dist(b.dna, p.dna))[0],
  fresher: p => related.by(p, x => x.dna.fresco >= p.dna.fresco + 2),
  stronger: p => related.by(p, x => x.dna.intenso >= p.dna.intenso + 1),
  cheaper: p => related.by(p, x => x.variants[0].price <= p.variants[0].price - 30),
  pricier: p => related.by(p, x => x.variants[0].price >= p.variants[0].price + 30),
};

/* ---------- Busca em linguagem natural (regras locais) ---------- */
const RULES = [
  [/\b(body ?splash\w*|splash\w*|body ?mist|mists?|bruma|nevoa)\b/, 'Body splash', p => p.type === 'splash' ? 1 : 0, true],
  [/\b(perfumed spray|body spray|spray\w*|desodorante)\b/, 'Perfumed spray', p => p.type === 'spray' ? 1 : 0, true],
  [/\b(locao|locoes|hidratante\w*|creme|lotion|loção)\b/, 'Loção', p => p.type === 'locao' ? 1 : 0, true],
  [/\b(eau de parfum|edp|frasco)\b/, 'Perfume', p => p.type === 'perfume' ? 1 : 0, true],
  [/\b(victoria'?s? ?secret|victoria|vs)\b/, "Victoria's Secret", p => p.brand === "Victoria's Secret" ? 1 : 0, true],
  [/\b(bath ?(and|&|e)? ?body ?works|bbw)\b/, 'Bath & Body Works', p => p.brand === 'Bath & Body Works' ? 1 : 0, true],
  [/\b(feminin\w*|mulher|namorada|esposa|mae|para ela)\b/, 'Feminino', p => p.gender === 'F' ? 1 : p.gender === 'U' ? .6 : 0, true],
  [/\b(masculin\w*|homem|namorado|marido|pai|para ele)\b/, 'Masculino', p => p.gender === 'M' ? 1 : p.gender === 'U' ? .6 : 0, true],
  [/\b(unissex|compartilh\w*)\b/, 'Compartilhável', p => p.gender === 'U' ? 1 : 0, true],
  [/\b(doce\w*|docinho|gourmand|sobremesa|adocicad\w*)\b/, 'Doce', p => p.dna.doce / 10, p => p.dna.doce >= 6],
  [/\b(fresc\w*|leve\w*|refrescante\w*|banho|limpo)\b/, 'Fresco', p => p.dna.fresco / 10, p => p.dna.fresco >= 6],
  [/\b(amadeirad\w*|madeira\w*)\b/, 'Amadeirado', p => p.dna.amadeirado / 10, p => p.dna.amadeirado >= 5],
  [/\b(especiad\w*|especiaria\w*|picante)\b/, 'Especiado', p => p.dna.especiado / 10, p => p.dna.especiado >= 5],
  [/\b(flora\w*|flor|flores)\b/, 'Floral', p => p.dna.floral / 10, p => p.dna.floral >= 5],
  [/\b(citric\w*)\b/, 'Cítrico', p => p.accords.some(a => a[0] === 'Cítrico') ? 1 : 0, true],
  [/\b(frutad\w*|frutas?)\b/, 'Frutado', p => p.accords.some(a => /Frut|Trop/.test(a[0])) ? 1 : 0, true],
  [/(chama\w* atencao|marcante\w*|intens\w*|forte\w*|poten\w*|presenca|rastro|projet\w*|projecao)/, 'Chama atenção', p => (p.dna.intenso + p.proj * 2.5) / 20, p => p.dna.intenso >= 7],
  [/\b(discret\w*|suave\w*|delicad\w*)\b/, 'Discreto', p => 1 - p.dna.intenso / 12, p => p.proj <= 3 && p.dna.intenso <= 7],
  [/\b(fixa\w*|dura\w*|duradour\w*)\b/, 'Boa fixação', p => p.fix / 5, p => p.fix >= 4],
  [/\b(trabalh\w*|escritorio|reuniao)\b/, 'Trabalho', p => p.uso.trabalho / 100, p => p.uso.trabalho >= 65],
  [/\b(encontro\w*|romantic\w*|jantar|date|sedu\w*|sensual)\b/, 'Encontros', p => p.uso.encontro / 100, p => p.uso.encontro >= 80],
  [/\b(festa\w*|balada\w*)\b/, 'Festas', p => p.uso.festa / 100, p => p.uso.festa >= 75],
  [/\b(formal|formais|casamento|gala|evento\w*)\b/, 'Eventos formais', p => p.uso.formal / 100, p => p.uso.formal >= 75],
  [/\b(dia a dia|diario|casual|todo dia)\b/, 'Dia a dia', p => p.uso.casual / 100, p => p.uso.casual >= 75],
  [/\b(noite\w*|noturn\w*)\b/, 'Noite', p => p.uso.noite / 100, p => p.uso.noite >= 75],
  [/\b(verao|calor|quente\w*|praia)\b/, 'Calor', p => p.uso.quente / 100, p => p.uso.quente >= 65],
  [/\b(inverno|frio)\b/, 'Frio', p => p.uso.frio / 100, p => p.uso.frio >= 80],
  [/\b(primavera)\b/, 'Primavera', p => p.uso.primavera / 100, p => p.uso.primavera >= 80], [/\b(outono)\b/, 'Outono', p => p.uso.outono / 100, p => p.uso.outono >= 85],
  [/\b(decants?|amostra\w*|experimentar)\b/, 'Com decant', p => p.variants.length > 1 ? 1 : 0, true],
  [/\b(rituais|ritual|camadas?|kit)\b/, 'Com outros formatos', p => PRODUCTS.some(x => x.linha === p.linha && x.id !== p.id) ? 1 : 0, true],
];
const NEG = /\b(?:sem ser|nao (?:seja|muito|tao)|nada|pouco|menos|sem)\s+(?:muito |tao )?/;
export function parseQuery(q) {
  let s = ' ' + norm(q).replace(/[,.;!?]/g, ' ') + ' '; const chips = [], crit = [];
  const ref = KNOWN.flatMap(k => k.a.map(a => [norm(a), k])).sort((a, b) => b[0].length - a[0].length).find(([a]) => new RegExp('\\b' + a.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b').test(s));
  if (ref) { const k = ref[1], d = Object.fromEntries(AX.map((x, i) => [x, k.d[i]])); chips.push('Próximo de ' + k.k); s = s.replace(ref[0], ' ');
    const max = k.m || []; crit.push({ l: 'ref', lab: 'Próximo de ' + k.k.split(' (')[0], w: 4, f: p => { const i = max.indexOf(p.id); return i >= 0 ? 1 - i * .12 : Math.max(0, .8 - dist(p.dna, d) / 16); }, hard: p => max.includes(p.id) || dist(p.dna, d) < 7.2, ref: k }); }
  let m; const price = t => parseFloat(t.replace('.', '').replace(',', '.'));
  const s0 = norm(q);
  if ((m = s0.match(/entre\s*(?:r\$)?\s*(\d+[.,]?\d*)\s*e\s*(?:r\$)?\s*(\d+[.,]?\d*)/))) { const a = price(m[1]), b = price(m[2]); chips.push(`De ${brl(a)} a ${brl(b)}`); crit.push({ lab: `De ${brl(a)} a ${brl(b)}`, w: 0, f: () => 1, hard: p => p.variants[0].price >= a && p.variants[0].price <= b }); }
  else if ((m = s0.match(/(?:ate|abaixo de|menos de|no maximo|por)\s*(?:r\$)?\s*(\d{2,4}[.,]?\d*)/))) { const b = price(m[1]); chips.push('Até ' + brl(b)); crit.push({ lab: 'Até ' + brl(b), w: 0, f: () => 1, hard: p => p.variants[0].price <= b }); }
  for (const [re, l, f, h] of RULES) {
    const neg = new RegExp(NEG.source + '(?:' + re.source + ')');
    if (neg.test(s) && !/Decant|Femin|Mascul/.test(l)) { chips.push('Pouco ' + l.toLowerCase()); crit.push({ lab: 'Pouco ' + l.toLowerCase(), w: 1.5, f: p => 1 - f(p), hard: p => f(p) <= .6 }); s = s.replace(neg, ' '); }
    else if (re.test(s)) { chips.push(l); crit.push({ lab: l, w: 2, f, hard: h === true ? p => f(p) > 0 : h }); }
  }
  if (/\bperfumes?\b/.test(s0) && !chips.some(c => /Body splash|Perfumed spray|Loção|Perfume$/.test(c))) crit.push({ w: 1.5, f: p => p.type === 'perfume' ? 1 : .35 });
  // marca, nome ou nota
  for (const b of catalog.brands().filter(b => !/Victoria|Bath/.test(b))) if (s.includes(norm(b))) { chips.push(b); crit.push({ lab: b, w: 3, f: p => p.brand === b ? 1 : 0, hard: p => p.brand === b }); s = s.replace(norm(b), ' '); }
  const stop = /^(body|splash|mist|spray|secret|victoria|works|bath|bbw|vs|quero|um|uma|perfume|perfumes|para|de|do|da|com|que|e|o|a|os|as|algo|parecido|parecida|similar|tipo|no|na|em|mais|muito|bem|fragrancia|fragrancias|arabe|arabes|sem|me|eu|ser|ate|r|r\$|por|usar|presente|ele|ela|seja|reais|entre|abaixo|menos|maximo|como|cheiro|ou)$/;
  const words = s.trim().split(/\s+/).filter(w => w.length > 2 && !stop.test(w) && !/^\d/.test(w) && !RULES.some(r => new RegExp(r[0].source).test(w)));
  for (const w of words) {
    const nm = p => norm(p.name + ' ' + p.brand).includes(w), nt = p => Object.values(p.notes).flat().some(n => norm(n).includes(w)) || p.accords.some(a => norm(a[0]).includes(w));
    if (PRODUCTS.some(nm)) crit.push({ w: 3, f: p => nm(p) ? 1 : 0, hard: nm }); else if (PRODUCTS.some(nt)) { chips.push('Com ' + w); crit.push({ lab: 'Com ' + w, w: 2, f: p => nt(p) ? 1 : 0, hard: nt }); }
    else if (w.length > 3) crit.push({ w: 1, f: () => 0, unknown: w });
  }
  return { chips, crit, ref: ref && ref[1], unknown: crit.filter(c => c.unknown).map(c => c.unknown), arab: /\barabes?\b/.test(s0) };
}
export function search(q, base = PRODUCTS) {
  const P = parseQuery(q), known = P.crit.filter(c => !c.unknown);
  if (!known.length) return { ...P, results: !q.trim() || P.arab || !P.unknown.length ? base : [], exact: true };
  const sc = p => { const w = known.reduce((s, c) => s + c.w, 0); return w ? known.reduce((s, c) => s + c.w * c.f(p), 0) / w : 1; };
  let r = base.filter(p => known.every(c => !c.hard || c.hard(p))), exact = true;
  if (!r.length) { exact = false; r = base.filter(p => known.filter(c => c.w === 0 || c.l === 'ref').every(c => c.hard(p))).sort((a, b) => sc(b) - sc(a)).slice(0, 4); }
  const why = p => known.filter(c => c.lab && c.f(p) >= .6 && (!c.hard || c.hard(p))).map(c => c.lab);
  return { ...P, results: [...r].sort((a, b) => sc(b) - sc(a)), exact, why };
}

/* ---------- Consultor olfativo ---------- */
export const QUIZ_AROMAS = { doces:['Baunilha e caramelo',p=>p.dna.doce/10], flores:['Flores',p=>p.dna.floral/10], frutas:['Frutas maduras',p=>p.accords.some(a=>/Frut|Trop/.test(a[0]))?1:.15], citricos:['Cítricos',p=>p.accords.some(a=>a[0]==='Cítrico')?1:p.dna.fresco/18],
  especiarias:['Especiarias',p=>p.dna.especiado/9], madeiras:['Madeiras',p=>p.dna.amadeirado/8], cacau:['Café e chocolate',p=>/Café|Cacau|Chocolate/.test(Object.values(p.notes).flat().join())?1:.1], pele:['Pele limpa e almíscar',p=>/Almíscar|Ambroxan|Sândalo/.test(Object.values(p.notes).flat().join())?.95:.25] };
export const BUDGETS = [['ate180','Até R$ 180',0,180],['180a250','De R$ 180 a R$ 250',180,250],['250a320','De R$ 250 a R$ 320',250,320],['livre','Acima disso, se valer a pena',0,9999]];
const cl = x => Math.max(0, Math.min(1, x));
export function recommend(a) {
  const C = [], cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  if (a.sensacao) { const s = catalog.sensation(a.sensacao); C.push({ w: 3, f: p => [1, .86, .72][p.sens.indexOf(a.sensacao)] || .15, r: p => `Transmite ${s.t.toLowerCase()}, a sensação que você escolheu`, t: s.t }); }
  (a.aromas || []).forEach(k => C.push({ w: 1.6, f: p => cl(QUIZ_AROMAS[k][1](p)), r: () => `Tem o lado ${QUIZ_AROMAS[k][0].toLowerCase()} de que você gosta`, t: QUIZ_AROMAS[k][0] }));
  (a.momentos || []).forEach(k => C.push({ w: 1.5, f: p => p.uso[k] / 100, r: () => `Combina com ${USO_LABEL[k].toLowerCase()}`, t: USO_LABEL[k] }));
  if (a.presenca) { const alvo = { discreto: 4, equilibrado: 6.5, marcante: 9 }[a.presenca]; C.push({ w: 2.4, f: p => cl(1 - Math.abs((p.dna.intenso * .6 + p.proj * 2.5 * .4) - alvo) / 5), r: () => `Presença ${a.presenca}, como você pediu`, t: cap(a.presenca) }); }
  (a.perfil || []).forEach(k => C.push({ w: 1.8, f: p => cl(p.dna[k] / 9), r: () => `${DNA_LABEL[k]} em destaque`, t: DNA_LABEL[k] }));
  const kn = a.conhecido && KNOWN.find(k => k.k === a.conhecido), kp = a.conhecido && PRODUCTS.find(p => p.name === a.conhecido);
  if (kn || kp) { const d = kp ? kp.dna : Object.fromEntries(AX.map((x, i) => [x, kn.d[i]])); C.push({ w: 2.2, f: p => kn && kn.m && kn.m.includes(p.id) ? 1 : cl(1 - dist(p.dna, d) / 14), r: () => `Conversa com o estilo de ${a.conhecido}`, t: 'Afinidade com ' + a.conhecido }); }
  if (a.para === 'M' || a.para === 'F') C.push({ w: 2, f: p => p.gender === a.para ? 1 : .55, r: () => a.para === 'M' ? 'Feito para o público masculino' : 'Feito para o público feminino', t: 'Para quem' });
  const AJ = { doce: ['Mais doce', p => p.dna.doce / 10], fresco: ['Mais fresco', p => p.dna.fresco / 10], discreto: ['Mais discreto', p => cl(1 - (p.dna.intenso * .6 + p.proj * 2.5 * .4 - 2) / 8)], marcante: ['Mais marcante', p => cl((p.dna.intenso * .6 + p.proj * 2.5 * .4 - 2) / 8)], conta: ['Mais em conta', p => cl(1 - (p.variants[0].price - 60) / 340)] };
  (a.ajuste || []).forEach(k => C.push({ w: k === 'conta' ? 9 : 4.5, f: AJ[k][1], r: () => `${AJ[k][0]}, como você ajustou`, t: AJ[k][0] }));
  const b = BUDGETS.find(x => x[0] === a.orcamento);
  if (b && b[3] < 9999) C.push({ w: 1.2, f: p => { const v = p.variants[0].price; return v <= b[3] ? (v >= b[2] ? 1 : .85) : cl(1 - (v - b[3]) / 90); }, r: p => p.variants[0].price <= b[3] ? 'Cabe na faixa que você definiu' : 'Um pouco acima da faixa: o decant é uma boa porta de entrada', t: 'Faixa de preço' });
  const TY = { perfume: ['perfume'], corpo: ['splash', 'spray'], locao: ['locao'] }[a.tipo];
  const pool = PRODUCTS.filter(p => (!TY || TY.includes(p.type)) && (!TY && a.tipo !== 'ritual' ? true : true) && (!a.para || a.para === 'U' || p.gender === a.para || p.gender === 'U') && !(kp && p.id === kp.id) && (!b || b[3] >= 9999 || p.variants[0].price <= b[3] + 60));
  const W = C.reduce((s, c) => s + c.w, 0) || 1;
  return pool.map(p => { const parts = C.map(c => ({ ...c, v: c.f(p) })); let score = C.length ? parts.reduce((s, c) => s + c.w * c.v, 0) / W : .5;
    if (a.tipo === 'ritual' || a.tipo === 'tudo') score += p.type === 'perfume' ? .001 : 0;
    return { p, pct: Math.min(98, Math.round(score * 100)), reasons: parts.filter(c => c.v >= .7).sort((x, y) => y.v * y.w - x.v * x.w).slice(0, 3).map(c => c.r(p)), match: parts.filter(c => c.v >= .7).map(c => c.t), miss: parts.filter(c => c.v < .4).map(c => c.t), n: C.length }; })
    .sort((x, y) => y.pct - x.pct);
}
export function olfactoryProfile(a, recs) {
  const top = recs.slice(0, 3), dna = Object.fromEntries(AX.map(k => [k, top.reduce((s, r) => s + r.p.dna[k], 0) / (top.length || 1)]));
  const ord = Object.entries(dna).filter(([k]) => k !== 'versatil' && k !== 'intenso').map(([k, v]) => [k, k === 'sensual' ? v - 1.6 : v]).sort((x, y) => y[1] - x[1]);
  const S = { doce:'Doce', fresco:'Fresca', sensual:'Noturna', amadeirado:'Amadeirada', especiado:'Especiada', floral:'Floral' };
  const N = { doce:'acolhimento', fresco:'liberdade', sensual:'proximidade', amadeirado:'solidez', especiado:'atitude', floral:'delicadeza' };
  const [x, y] = ord; const pr = { discreto:'Você prefere ser percebido aos poucos, por quem chega perto.', equilibrado:'Você gosta de presença na medida: notada, sem ocupar a sala.', marcante:'Você gosta de deixar rastro e ser lembrado depois que sai.' }[a.presenca] || 'Sua presença se adapta ao momento.';
  const s = a.sensacao && catalog.sensation(a.sensacao);
  return { dna, title: `Essência ${S[x[0]]} e ${S[y[0]]}`.replace('Fresca', 'Fresca'), text: `Suas escolhas apontam para ${N[x[0]]} com um toque de ${N[y[0]]}. ${pr}${s ? ` A sensação que guia você é ${s.t.toLowerCase()}.` : ''}` };
}
/* frase guiada da home */
export const sentence = (sens, uso, pres) => recommend({ sensacao: sens, momentos: [uso], presenca: pres, tipo: 'perfume' });

/* ---------- Sensações: afinidade, mistura e composição ---------- */
const sensCenter = id => { const ps = PRODUCTS.filter(p => p.sens[0] === id || p.sens[1] === id); return Object.fromEntries(AX.map(k => [k, ps.reduce((t, p) => t + p.dna[k], 0) / (ps.length || 1)])); };
// 0 a 1: posição na lista de sensações do produto (curadoria) + proximidade do perfil médio da sensação.
export const sensFit = (p, id) => { const r = [1, .82, .66][p.sens.indexOf(id)] || 0, c = sensCenter(id), sim = Math.max(0, 1 - dist(p.dna, c) / 13); return Math.min(1, r ? r * .7 + sim * .3 : sim * .55); };
export const sensMix = (a, b, types = ['perfume']) => PRODUCTS.filter(p => types.includes(p.type)).map(p => { const fa = sensFit(p, a), fb = sensFit(p, b); return { p, fa, fb, s: Math.sqrt(fa * fb) * (1 - Math.abs(fa - fb) * .25) }; }).sort((x, y) => y.s - x.s);
export const sensNotes = id => { const c = {}; PRODUCTS.filter(p => p.type === 'perfume' && p.sens.slice(0, 2).includes(id)).forEach(p => Object.values(p.notes).flat().forEach(n => c[n] = (c[n] || 0) + 1)); return Object.entries(c).sort((a, b) => b[1] - a[1]).slice(0, 6).map(x => x[0]); };
export const sensUse = id => { const ps = PRODUCTS.filter(p => p.sens.slice(0, 2).includes(id)); return ['trabalho', 'casual', 'encontro', 'festa', 'formal', 'dia', 'noite', 'quente', 'frio'].map(k => [k, ps.reduce((t, p) => t + p.uso[k], 0) / (ps.length || 1)]).sort((a, b) => b[1] - a[1]).slice(0, 3).map(x => x[0]); };
export const sensNear = id => { const c = sensCenter(id); return SENSATIONS.filter(x => x.id !== id).map(x => ({ x, d: dist(sensCenter(x.id), c) })).sort((a, b) => a.d - b.d).slice(0, 3).map(o => o.x); };

/* ---------- Comparação ---------- */
export function compareInsights(ps) {
  if (ps.length < 2) return [];
  const out = AX.map(k => { const s = [...ps].sort((a, b) => b.dna[k] - a.dna[k]); return { k, gap: s[0].dna[k] - s.at(-1).dna[k], hi: s[0], lo: s.at(-1) }; }).sort((a, b) => b.gap - a.gap).slice(0, 3).filter(x => x.gap >= 2);
  const V = { doce:'é o mais doce', fresco:'é o mais fresco', intenso:'é o mais intenso', sensual:'tem mais clima de noite', versatil:'é o mais fácil de usar em qualquer ocasião', amadeirado:'tem mais madeira', especiado:'tem mais especiarias', floral:'é o mais floral' };
  return out.map(x => ({ k: x.k, text: `${x.hi.short} ${V[x.k]}; ${x.lo.short} é o que menos puxa para esse lado.` }));
}

// Para cada fragrância: em que ela se destaca dentro do grupo comparado (nunca "a melhor").
export function chooseIf(ps) {
  if (ps.length < 2) return [];
  const W = { doce: 'algo mais doce', fresco: 'mais frescor', intenso: 'mais intensidade logo de cara', sensual: 'um clima mais noturno e próximo', versatil: 'usar em qualquer ocasião', amadeirado: 'um fundo mais amadeirado', especiado: 'mais especiarias', floral: 'mais flores' };
  const OC = ['trabalho', 'casual', 'encontro', 'festa', 'formal'], OL = { trabalho: 'para trabalhar', casual: 'no dia a dia', encontro: 'para encontros', festa: 'para festas', formal: 'em eventos formais' };
  const pr = ps.map(p => p.variants[0].price), lo = Math.min(...pr), hi = Math.max(...pr);
  return ps.map(p => {
    const lead = AX.map(k => { const o = ps.filter(x => x !== p).map(x => x.dna[k]); return { k, g: p.dna[k] - Math.max(...o), w: p.dna[k] - Math.min(...o) }; }).filter(x => x.g >= 2 || (x.g >= 1 && x.w >= 3)).sort((a, b) => b.g - a.g).slice(0, 2).map(x => W[x.k]);
    if (p.fix - Math.max(...ps.filter(x => x !== p).map(x => x.fix)) >= 1) lead.push('mais tempo na pele');
    const oc = OC.map(k => ({ k, g: p.uso[k] - Math.max(...ps.filter(x => x !== p).map(x => x.uso[k])) })).sort((a, b) => b.g - a.g)[0];
    const parts = [...lead]; if (oc && oc.g >= 5) parts.push(`usar ${OL[oc.k]}`);
    if (p.variants[0].price === lo && hi - lo >= 20) parts.push('investir menos');
    if (!parts.length) parts.push('um meio-termo entre as outras opções');
    const dup = ps.filter(x => x.short === p.short).length > 1;
    return { p, lab: dup ? `${p.short} (${TYPES[p.type].l.toLowerCase()})` : p.short, text: parts.length > 1 ? parts.slice(0, -1).join(', ') + ' e ' + parts.at(-1) : parts[0] };
  });
}
export const comparePicks = ps => { if (!ps.length) return []; const ids = new Set(ps.map(p => p.id)), c = { doce: 0, fresco: 0, intenso: 0, sensual: 0, versatil: 0, amadeirado: 0, especiado: 0, floral: 0 }; AX.forEach(k => c[k] = ps.reduce((s, p) => s + p.dna[k], 0) / ps.length);
  const t = ps[0].type; return PRODUCTS.filter(p => !ids.has(p.id) && p.type === t && !ps.some(x => x.linha === p.linha)).sort((a, b) => dist(a.dna, c) - dist(b.dna, c)).slice(0, 3); };

/* ---------- Entrega ---------- */
export const delivery = {
  check(cep) { const d = (cep || '').replace(/\D/g, ''); if (d.length !== 8) return { ok: false, code: 'formato', msg: 'Digite os 8 números do CEP.' };
    const n = +d.slice(0, 5), r = CONFIG.entrega.regioes.find(([, a, b]) => n >= a && n <= b);
    return r ? { ok: true, city: r[0], cep: d.slice(0, 5) + '-' + d.slice(5), frete: CONFIG.entrega.frete, ...CONFIG.entrega } : { ok: false, code: 'fora', msg: 'Por enquanto entregamos no ABC Paulista. Ainda não chegamos ao seu CEP, mas o atendimento pode orientar você.' }; },
  range(from = new Date()) { const add = (d, n) => { const x = new Date(d); while (n > 0) { x.setDate(x.getDate() + 1); if (x.getDay() % 6) n--; } return x; }; return [add(from, CONFIG.entrega.minDias), add(from, CONFIG.entrega.maxDias)]; },
  label: (from) => delivery.range(from).map(d => d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })).join(' a '),
  days: () => `${CONFIG.entrega.minDias} a ${CONFIG.entrega.maxDias} dias úteis`,
};
/* ---------- Momentos (campanhas) ---------- */
const D0 = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const today = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
// Último dia para pedir e ainda receber até a data: volta o prazo máximo em dias úteis a partir da véspera.
export const orderBy = date => { const x = new Date(date); x.setDate(x.getDate() - 1); let n = CONFIG.entrega.maxDias; while (n > 0) { x.setDate(x.getDate() - 1); if (x.getDay() % 6) n--; } return x; };
export const fmtD = (d, o = { day: 'numeric', month: 'long' }) => d.toLocaleDateString('pt-BR', o);
export const moments = {
  all: () => MOMENTS.map(m => ({ ...m, date: D0(m.data), start: D0(m.ini), end: D0(m.fim) })),
  get: id => moments.all().find(m => m.id === id),
  active: () => { const t = today(); return moments.all().find(m => t >= m.start && t <= m.end); },
  upcoming: () => { const t = today(); return moments.all().filter(m => m.date >= t).sort((a, b) => a.date - b.date); },
  deadline: m => { const lim = orderBy(m.date), t = today(); return { lim, ok: t <= lim, dias: Math.round((lim - t) / 864e5) }; },
  offers: m => (m.ofertas || []).map(([id, preco]) => { const p = PRODUCTS.find(x => x.id === id); return p && { p, preco, habitual: p.variants[0].listPrice, pct: Math.round((1 - preco / p.variants[0].listPrice) * 100) }; }).filter(Boolean),
  picks: (m, persona, para) => { const pe = m.personas.find(x => x[0] === persona); return recommend({ para: para || m.para || pe[3].para, tipo: 'perfume', ...pe[3] }).slice(0, 3); },
};
// Datas pessoais: a próxima ocorrência de dia/mês.
export const nextOf = (dd, mm) => { const t = today(); let d = new Date(t.getFullYear(), mm - 1, dd); if (d < t) d = new Date(t.getFullYear() + 1, mm - 1, dd); return d; };
// Estimativa de duração do frasco com uso diário (aproximação, varia muito).
export const lasts = v => { const t = v.type, ml = v.ml; const perDay = t === 'decant' || t === 'frasco' ? .6 : t === 'locao' ? 4 : 2.2; return Math.round(ml / perDay); };
// Acervo: posição no mapa fresco↔quente × discreto↔marcante e o que falta.
export const mapPos = p => ({ x: Math.max(.04, Math.min(.96, .5 + ((p.dna.doce + p.dna.especiado * .7) - p.dna.fresco * 1.25) / 22)), y: Math.max(.06, Math.min(.94, (p.dna.intenso * .7 + p.proj * .9 - 4.2) / 6)) });
export function wardrobeGap(owned, para) {
  const Q = [['fresco e discreto', .25, .25, 'para o dia a dia e o calor'], ['quente e discreto', .75, .25, 'para perto, no frio'], ['fresco e marcante', .25, .75, 'para chegar com energia'], ['quente e marcante', .75, .75, 'para a noite e as festas']];
  const pos = owned.map(mapPos), score = Q.map(([l, x, y, u]) => ({ l, u, x, y, d: pos.length ? Math.min(...pos.map(p => Math.hypot(p.x - x, p.y - y))) : 1 })).sort((a, b) => b.d - a.d)[0];
  const ids = new Set(owned.map(p => p.linha)), sug = PRODUCTS.filter(p => p.type === 'perfume' && !ids.has(p.linha) && (!para || para === 'U' || p.gender === para || p.gender === 'U')).sort((a, b) => { const A = mapPos(a), B = mapPos(b); return Math.hypot(A.x - score.x, A.y - score.y) - Math.hypot(B.x - score.x, B.y - score.y); })[0];
  return { ...score, sug };
}

{ const m = moments.active(); if (m && m.tipo === 'oferta') moments.offers(m).forEach(o => { const v = o.p.variants[0]; v.price = o.preco; v.listPrice = o.habitual; v.campanha = m.nome; }); }

/* ---------- Carrinho ---------- */
export const cartSvc = {
  line(l) { if (l.kind === 'kit') { const it = l.vids.map(v => vmap[v]).filter(Boolean); const u = r2(it.reduce((s, x) => s + x.v.price, 0)); return { ...l, it, unit: u, list: u, total: r2(u * l.qty) }; }
    const x = vmap[l.vid]; return x && { ...l, p: x.p, v: x.v, unit: x.v.price, list: x.v.listPrice, total: r2(x.v.price * l.qty) }; },
  totals(lines, frete) { const L = lines.map(cartSvc.line).filter(Boolean); const bruto = r2(L.reduce((s, l) => s + l.list * l.qty, 0)), liq = r2(L.reduce((s, l) => s + l.total, 0)); const f = frete == null ? null : L.length ? frete : 0;
    return { L, count: L.reduce((s, l) => s + l.qty, 0), bruto, desconto: r2(bruto - liq), subtotal: liq, frete: f, total: r2(liq + (f || 0)) }; },
};
/* ---------- Pedidos (simulados) ---------- */
export const orderSvc = {
  statusInfo: k => [...ORDER_STATUS, ...ORDER_EXCEPTIONS].find(s => s[0] === k),
  create({ lines, frete, pay, parcelas, cidade, nome, presente }, n) { const t = cartSvc.totals(lines, frete); return { code: `MF-DEMO-${1042 + n}`, createdAt: Date.now(), presente, lines: lines.map(l => ({ ...l })), totals: { bruto: t.bruto, desconto: t.desconto, subtotal: t.subtotal, frete: t.frete, total: t.total }, pay, parcelas, cidade, nome, status: 'recebido', history: [['recebido', Date.now()]] }; },
  seeds() { const D = 864e5, now = Date.now(); const mk = (code, ago, lines, status, hist, pay) => { const t = cartSvc.totals(lines, CONFIG.entrega.frete); return { code, createdAt: now - ago * D, lines, totals: t, pay, parcelas: 1, cidade: 'Santo André', nome: 'Cliente demonstração', status, history: hist.map(([s, d]) => [s, now - d * D]), seed: true }; };
    return [mk('MF-DEMO-1041', 4, [{ key: 'a', kind: 'variant', vid: 'salvo-100', qty: 1 }, { key: 'b', kind: 'variant', vid: 'leonie-5', qty: 1 }], 'processamento', [['recebido', 4], ['pago', 4], ['processamento', 2]], 'pix'),
      mk('MF-DEMO-1027', 46, [{ key: 'c', kind: 'variant', vid: 'yara-100', qty: 1 }], 'entregue', [['recebido', 46], ['pago', 45], ['processamento', 44], ['preparando', 39], ['rota', 38], ['entregue', 38]], 'cartao')].map(o => ({ ...o, totals: (({ bruto, desconto, subtotal, frete, total }) => ({ bruto, desconto, subtotal, frete, total }))(o.totals) })); },
};
export { SENSATIONS, KNOWN, FAMILIES, CONFIG, ORDER_STATUS, ORDER_EXCEPTIONS, TYPES };
