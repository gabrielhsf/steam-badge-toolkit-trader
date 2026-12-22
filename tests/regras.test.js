const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../steam-badge-toolkit-trader.user.js');

const badge = (over = {}) => ({
  id: 'a', name: 'A', level: 0, foil: false, event: false, canCraft: false,
  cards: [{ hash: '1-x', qty: 0 }, { hash: '1-y', qty: 0 }], ...over,
});
const book = (sell, buy) => ({ sell, buy });

test('XP por nível e sets necessários', () => {
  assert.equal(s.xpForLevel(10), 1000);
  assert.equal(s.xpForLevel(77), 33600);
  assert.equal(s.setsForLevel(33439, 77), 2);
  assert.equal(s.setsForLevel(33600, 77), 0);
});

test('sets prontos respeitam o nível máximo', () => {
  const cards = [{ hash: 'x', qty: 3 }, { hash: 'y', qty: 4 }];
  assert.equal(s.readySets(badge({ cards })), 3);
  assert.equal(s.readySets(badge({ cards, level: 4 })), 1);
  assert.equal(s.readySets(badge({ cards, foil: true })), 1);
  assert.equal(s.readySets(badge({ cards, level: 9, event: true })), 3);
  assert.equal(s.readySets(badge({ cards: [] })), 0);
});

test('nível 5 não aceita set novo', () => {
  assert.equal(s.maxNewSets(badge({ level: 5 })), 0);
  assert.equal(s.maxNewSets(badge({ level: 3 })), 2);
});

test('comprar agora cobre a quantidade toda', () => {
  const b = book([[25, 2], [30, 10]], [[23, 5]]);
  assert.equal(s.buyNowPrice(b, 1), 25);
  assert.equal(s.buyNowPrice(b, 3), 30);
  assert.equal(s.buyNowPrice(b, 99), null);
  assert.equal(s.buyNowPrice(null, 1), null);
});

test('ordem: maior ordem + 1, sem passar da menor venda', () => {
  assert.equal(s.orderPrice(book([[25, 1]], [[23, 1]])), 24);
  assert.equal(s.orderPrice(book([[24, 1]], [[23, 1]])), 24);
  assert.equal(s.orderPrice(book([[24, 1]], [[24, 1]])), 24);
  assert.equal(s.orderPrice(book([], [[23, 1]])), 24);
  assert.equal(s.orderPrice(book([[25, 1]], [])), 24);
  assert.equal(s.orderPrice(book([], [])), null);
});

test('set novo não usa cartas reservadas aos sets prontos', () => {
  const b = badge({ cards: [{ hash: 'x', qty: 1 }, { hash: 'y', qty: 2 }] });
  assert.deepEqual(s.cardsForNewSets(b, 1).map((c) => [c.hash, c.need]), [['x', 1]]);
  assert.deepEqual(s.cardsForNewSets(b, 2).map((c) => [c.hash, c.need]), [['x', 2], ['y', 1]]);
});

const books = {
  x: book([[10, 100]], [[8, 1]]), y: book([[10, 100]], [[8, 1]]),
  p: book([[50, 100]], [[40, 1]]),
};
const cheap = badge({ id: 'cheap', level: 4, cards: [{ hash: 'x', qty: 0 }, { hash: 'y', qty: 0 }] });
const dear = badge({ id: 'dear', cards: [{ hash: 'p', qty: 0 }] });
const ready = badge({ id: 'ready', level: 4, cards: [{ hash: 'r', qty: 1 }] });
const base = { badges: [cheap, dear, ready], books, needed: 2, mode: 'now' };

test('com sets prontos: compra só o que falta, pelo mais barato', () => {
  const p = s.planSets({ ...base, useReady: true });
  assert.equal(p.usedReady, 1);
  assert.deepEqual(p.picks.map((x) => [x.badge.id, x.sets]), [['cheap', 1]]);
  assert.equal(p.total, 20);
  assert.equal(p.missingSets, 0);
});

test('sem usar os prontos: completa todos com sets novos', () => {
  const p = s.planSets({ ...base, useReady: false });
  assert.equal(p.usedReady, 0);
  assert.deepEqual(p.picks.map((x) => [x.badge.id, x.sets]), [['cheap', 1], ['dear', 1]]);
  assert.equal(p.total, 70);
});

test('modo ordem, preço editado e jogo removido', () => {
  const p = s.planSets({ ...base, needed: 1, useReady: false, mode: 'order' });
  assert.equal(p.total, 18);
  const e = s.planSets({ ...base, needed: 1, useReady: false, mode: 'order', overrides: { x: 7 } });
  assert.equal(e.total, 16);
  const r = s.planSets({ ...base, needed: 1, useReady: false, excluded: new Set(['cheap']) });
  assert.deepEqual(r.picks.map((x) => x.badge.id), ['dear']);
});

test('preço editado não passa da menor venda', () => {
  assert.equal(s.unitPrice(books.x, 1, 'order', 999), 10);
});

test('sem preço, o jogo fica fora e a falta é informada', () => {
  const p = s.planSets({ badges: [badge()], books: {}, needed: 1, useReady: false, mode: 'now' });
  assert.deepEqual(p.picks, []);
  assert.equal(p.missingSets, 1);
});

test('valores no formato da Steam', () => {
  assert.equal(s.formatLike('R$ 0,25', 24), 'R$ 0,24');
  assert.equal(s.formatLike('R$ 1.234,56', 123456), 'R$ 1.234,56');
  assert.equal(s.formatLike('$0.25 USD', 1024), '$10.24 USD');
  assert.equal(s.parseMoney('R$ 1.234,56'), 123456);
  assert.equal(s.parseMoney('0,24'), 24);
  assert.equal(s.parseMoney('1'), 100);
  assert.equal(s.parseMoney('abc'), null);
});

test('links de compra em lotes, com nomes codificados', () => {
  const items = Array.from({ length: 23 }, (_, i) => ({ hash: `1-A&B ${i}`, qty: 2 }));
  const urls = s.buildMultibuyUrls(items, 'tok', 20);
  assert.equal(urls.length, 2);
  const u = new URL(urls[0]);
  assert.equal(u.searchParams.getAll('items[]')[0], '1-A&B 0');
  assert.equal(u.searchParams.getAll('qty[]').length, 20);
  assert.equal(u.searchParams.get('sbc'), 'tok');
});

test('livro de ordens vem em pares', () => {
  assert.deepEqual(
    s.toBook({ rgCompactSellOrders: [25, 3, 26, 8], rgCompactBuyOrders: [23, 7], eCurrency: 7 }),
    { sell: [[25, 3], [26, 8]], buy: [[23, 7]], currency: 7 });
});

test('só aceita a carta certa do jogo certo', () => {
  const d = (cls, border, app = 730) => ({ market_fee_app: app, tags: [
    { category: 'item_class', internal_name: cls }, { category: 'cardborder', internal_name: border }] });
  assert.equal(s.isExpectedCard(d('item_class_2', 'cardborder_0'), 730, false), true);
  assert.equal(s.isExpectedCard(d('item_class_3', 'cardborder_0'), 730, false), false);
  assert.equal(s.isExpectedCard(d('item_class_2', 'cardborder_1'), 730, false), false);
  assert.equal(s.isExpectedCard(d('item_class_2', 'cardborder_0', 440), 730, false), false);
  assert.equal(s.isExpectedCard(null, 730, false), false);
});

test('nível da insígnia em qualquer idioma', () => {
  assert.equal(s.parseLevel('Level 4, 400 XP'), 4);
  assert.equal(s.parseLevel('Nível 1, 100 XP'), 1);
  assert.equal(s.parseLevel('100 XP'), 0);
  assert.equal(s.parseLevel('Level 12, 1,200 XP'), 12);
});
