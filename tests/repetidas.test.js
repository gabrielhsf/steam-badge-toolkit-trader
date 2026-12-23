const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../steam-badge-toolkit-trader.user.js');

const badge = (id, level, qtys, extra = {}) => ({
  id, name: `Jogo ${id}`, pageUrl: `u${id}`, level, foil: false, event: false, ...extra,
  cards: qtys.map((qty, i) => ({ name: `C${i + 1}`, qty, hash: `${id}-C${i + 1}`, guesses: [] })),
});
const cards = (list) => list.map((b) => [b.id, b.cards.map((c) => [c.name, c.qty])]);

test('separa as repetidas que ainda ajudam das que não têm mais uso', () => {
  const r = s.spareSummary([
    badge('max', 5, [2, 0, 1]), // no máximo: tudo sobra
    badge('ajuda', 2, [3, 1, 0]), // 2 além do próximo set
    badge('pronto', 3, [2, 1, 1]), // 1 set pronto guardado; a cópia já faz parte do próximo set
    badge('ultimo', 4, [4, 0, 1]), // só falta 1 set: das 3 extras, 1 pode virar a que falta
    badge('brilho', 1, [1, 0], { foil: true }),
    badge('evento', 40, [3, 0], { event: true }),
  ]);
  assert.deepEqual(cards(r.useful), [['ajuda', [['C1', 2]]], ['evento', [['C1', 2]]], ['ultimo', [['C1', 1]]]]);
  assert.deepEqual(cards(r.unused), [['max', [['C1', 2], ['C3', 1]]], ['ultimo', [['C1', 2]]], ['brilho', [['C1', 1]]]]);
  assert.equal(r.useful[0].missing, 1);
});

test('insígnia com o último set pronto: o que passa dele não tem mais uso', () => {
  const r = s.spareSummary([badge('a', 4, [3, 1])]);
  assert.deepEqual([cards(r.useful), cards(r.unused)], [[], [['a', [['C1', 2]]]]]);
});

test('lista no formato Jogo - Carta (qtde), uma por linha', () => {
  const r = s.spareSummary([badge('a', 5, [2, 1])]);
  assert.deepEqual(s.cardLines(r.unused), ['Jogo a - C1 (2)', 'Jogo a - C2 (1)']);
});

test('lê as ordens abertas só de itens da comunidade e com quantidade pendente', () => {
  const order = (hash_name, price, left, appid = 753) => ({ order: { appid, hash_name, price, quantity: '5', quantity_remaining: left } });
  assert.deepEqual(s.parseOrders([order('1-A', 30, '2'), order('1-B', 9, '0'), order('Arma', 9, '1', 730), {}]), { '1-A': { qty: 2, price: 30 } });
});

test('carta com ordem aberta sai da compra e aparece como espera', () => {
  const b = badge('1', 0, [1, 0, 0]);
  const books = { '1-C2': { sell: [[40, 9]], buy: [] }, '1-C3': { sell: [[50, 9]], buy: [] } };
  const orders = { '1-C2': { qty: 1, price: 30 } };
  const run = (anyway) => s.planSets({ badges: s.applyOrders([b], orders, new Set(anyway)), books, needed: 1, useReady: true, mode: 'now' });
  const p = run([]);
  assert.deepEqual([p.total, p.picks[0].items.map((c) => c.name), p.picks[0].waiting.map((c) => [c.name, c.wait])], [50, ['C3'], [['C2', 1]]]);
  const all = run(['1']);
  assert.deepEqual([all.total, all.picks[0].waiting], [90, []]);
  assert.ok(all.picks[0].items[0].order, 'avisa que já existe ordem');
  assert.equal(s.spareSummary(s.applyOrders([badge('1', 0, [3, 0, 0])], orders)).useful[0].ordered, 1);
});

test('não sugere cobrir a própria ordem', () => {
  const book = { sell: [[50, 1]], buy: [[30, 1], [28, 4]] };
  assert.equal(s.orderPrice(book), 31);
  assert.equal(s.orderPrice(book, { qty: 1, price: 30 }), 30);
  assert.equal(s.orderPrice({ ...book, buy: [[30, 3]] }, { qty: 1, price: 30 }), 31, 'outra pessoa no mesmo valor');
  assert.equal(s.orderPrice(book, { qty: 1, price: 20 }), 31);
});

test('oferta: ordem isolada, bem acima das outras, não encarece a sugestão', () => {
  const sell = [[50, 1]];
  assert.equal(s.orderPrice({ sell, buy: [[40, 1], [20, 9]] }), 21);
  assert.equal(s.orderPrice({ sell, buy: [[40, 3], [20, 9]] }), 41, 'várias cópias já são concorrência');
  assert.equal(s.orderPrice({ sell, buy: [[40, 1], [36, 9]] }), 41, 'diferença pequena');
  assert.equal(s.orderPrice({ sell, buy: [[40, 1]] }), 41, 'única ordem');
  assert.equal(s.orderPrice({ sell, buy: [[40, 1], [20, 1]] }, { qty: 1, price: 20 }), 20, 'a própria já é a primeira da fila');
  assert.equal(s.orderPrice({ sell, buy: [[40, 1], [20, 9]] }, { qty: 1, price: 40 }), 40);
});

test('acha no inventário os jogos com cartas, separando as brilhantes', () => {
  const d = (app, cls, border) => ({ tags: [{ category: 'Game', internal_name: `app_${app}`, localized_tag_name: `J${app}` },
    { category: 'item_class', internal_name: cls }, { category: 'cardborder', internal_name: `cardborder_${border}` }] });
  const g = s.inventoryGames([d(1, 'item_class_2', 0), d(1, 'item_class_2', 0), d(1, 'item_class_2', 1), d(2, 'item_class_3', 0), {}], 'https://steamcommunity.com/id/eu/');
  assert.deepEqual(g.map((r) => [r.id, r.pageUrl]), [['1', 'https://steamcommunity.com/id/eu/gamecards/1/'], ['1-foil', 'https://steamcommunity.com/id/eu/gamecards/1/?border=1']]);
});
