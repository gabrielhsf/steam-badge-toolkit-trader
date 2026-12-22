const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const s = require('../steam-badge-toolkit-trader.user.js');

const sets = s.parseSetPrices({ data: [[['2', 'B'], 5, '$1.10', 1, 1], [['1', 'A'], 6, '$0.30', 1, 1], [['3', 'C'], 5, '$0.20', 1, 0], [['4', 'Summer Sale 2020'], 5, '$0.25', 1, 1], [['5', 'E'], 5, '$1,234.50', 1, 1]] });

test('lista de preços: valores em centavos, sem os incompletos', () => {
  assert.deepEqual(sets['1'], [6, 30, 'A']);
  assert.equal(sets['5'][1], 123450);
  assert.equal(sets['3'], undefined);
  assert.deepEqual(s.parseSetPrices({ erro: 1 }), {});
});

test('jogos de fora: os mais baratos, sem os que a pessoa já tem e sem eventos', () => {
  const list = s.otherGames(sets, new Set(['2']), 'https://steamcommunity.com/id/eu/', 1);
  assert.deepEqual(list.map((r) => [r.id, r.missing, r.pageUrl]), [['1', 6, 'https://steamcommunity.com/id/eu/gamecards/1/']]);
  assert.deepEqual(s.otherGames(sets, new Set(), 'https://x/').map((r) => r.id), ['1', '2', '5']);
});

test('ordem de leitura segue o custo provável das cartas que faltam', () => {
  const r = (id, missing, foil = false) => ({ id: foil ? `${id}-foil` : id, appid: id, foil, missing });
  assert.deepEqual(s.byLikelyCost([r('5', 1), r('1', 6), r('2', 1)], sets).map((x) => x.id), ['2', '1', '5']);
  assert.deepEqual(s.byLikelyCost([r('8', 3), r('9', 1)], {}).map((x) => x.id), ['9', '8'], 'sem lista, vale a quantidade que falta');
});

test('referência descarta o caro sem descartar o que pode ser barato', () => {
  const plan = { missingSets: 0, picks: [{ cost: 100 }] };
  assert.equal(s.canBeat(1, 15, plan, { cost: 150, whole: false }), true); // 90
  assert.equal(s.canBeat(1, 15, plan, { cost: 150, whole: true }), false); // 120
  assert.equal(s.canBeat(1, 15, { ...plan, missingSets: 2 }, { cost: 900, whole: true }), true);
  assert.equal(s.moneyRate([1, 2, 3].map((n) => ({ usd: 10, cost: 10 * n }))), 0, 'poucos jogos não bastam');
  assert.equal(s.moneyRate([9, 7, 6, 8, 5].map((n) => ({ usd: 10, cost: 10 * n }))), 5);
});

test('insígnias no nível máximo não voltam como jogo de fora', () => {
  const row = (id, xp, q = '') => `<div class="badge_row"><a class="badge_row_overlay" href="https://steamcommunity.com/id/eu/gamecards/${id}/${q}"></a><div>Level 5, ${xp} XP</div></div>`;
  assert.deepEqual(s.maxedGames(new JSDOM(row(1, 500) + row(2, 300) + row(3, 500, '?border=1')).window.document), ['1']);
});

test('grupos de jogos para consultar preços: no máximo 10, sem misturar brilhantes', () => {
  const b = (id, foil = false) => ({ id: foil ? `${id}-foil` : `${id}`, appid: `${id}`, foil });
  const groups = s.searchGroups([b(1), b(1, true), ...Array.from({ length: 11 }, (_, i) => b(i + 2))]);
  assert.deepEqual(groups.map((g) => g.length), [10, 2, 1]);
  assert.deepEqual(groups[2].map((x) => x.id), ['1-foil']);
  assert.deepEqual(s.searchGroups([]), []);
});

test('menor custo possível de uma insígnia, sem ler as cartas dela', () => {
  assert.equal(s.lowestCost([30, 10, 20], 2), 30);
  assert.equal(s.lowestCost([30, 10], 0), 0);
  assert.equal(s.lowestCost([30, 10], -1), 0, 'ordens abertas cobrem o que falta');
  assert.equal(s.lowestCost([30, 0], 2), Infinity, 'falta anúncio para fechar o set');
});
