const test = require('node:test');
const assert = require('node:assert/strict');
const s = require('../steam-badge-toolkit-trader.user.js');

const badge = (qtys, over = {}) => ({
  id: '10', appid: 10, name: 'A', level: 0, foil: false, event: false, pageUrl: 'u',
  cards: qtys.map((qty, i) => ({ name: `c${i}`, hash: `10-c${i}`, img: '', qty, guesses: [] })), ...over,
});
const pairs = (list) => list.map((x) => [x.give, x.get]);

test('troca só repetidas pelo que falta', () => {
  // 1 set pronto; o 2º set precisa de c1 e c2, e c0 tem 2 além do necessário.
  const b = badge([4, 1, 1]);
  assert.deepEqual(pairs(s.planSwaps({ badge: b, sets: 1, theirQty: [0, 3, 3], anyCard: true })), [[0, 1], [0, 2]]);
  assert.deepEqual(s.planSwaps({ badge: badge([2, 1, 1]), sets: 1, theirQty: [0, 3, 3], anyCard: true }), []);
});

test('bot sem a carta não gera troca', () =>
  assert.deepEqual(s.planSwaps({ badge: badge([3, 0]), sets: 1, theirQty: [0, 0], anyCard: true }), []));

test('bot que não aceita qualquer carta só recebe troca boa para ele', () => {
  const b = badge([3, 0]);
  assert.equal(s.planSwaps({ badge: b, sets: 1, theirQty: [2, 2], anyCard: false }).length, 0);
  assert.equal(s.planSwaps({ badge: b, sets: 1, theirQty: [1, 2], anyCard: false }).length, 1);
  assert.equal(s.planSwaps({ badge: b, sets: 1, theirQty: [2, 1], anyCard: true }).length, 1);
});

test('quantos sets dá para buscar por troca', () => {
  assert.equal(s.tradeSets(badge([5, 0]), 5), 2);
  assert.equal(s.tradeSets(badge([2, 0, 0]), 5), 1); // fecha só em parte
  assert.equal(s.tradeSets(badge([1, 0]), 5), 0);
  assert.equal(s.tradeSets(badge([9, 0], { level: 5 }), 5), 0);
});

test('alvos: primeiro o que fecha só com troca', () => {
  const part = badge([2, 0, 0], { id: 'parte' });
  const full = badge([3, 0], { id: 'inteiro' });
  assert.deepEqual(s.tradeTargets([part, full, badge([1, 1], { id: 'x' })], 1).map((t) => t.badge.id), ['inteiro', 'parte']);
});

const offer = (over = {}) => ({ id: 'o', status: 'sent', at: 1000, before: { '10|1': 0 },
  swaps: [{ badgeId: '10', give: { index: 0 }, get: { index: 1 } }], ...over });

test('carta em proposta não é comprada nem oferecida de novo', () => {
  const b = badge([2, 0, 0]);
  const [t] = s.applyOffers([b], [offer()]);
  assert.deepEqual(s.cardsForNewSets(t, 1).map((c) => c.name), ['c2']);
  assert.deepEqual(s.planSwaps({ badge: t, sets: 1, theirQty: [0, 5, 5], anyCard: true }), []);
  assert.equal(s.cardsForNewSets(b, 1).length, 2, 'original não muda');
});

test('proposta some quando a carta chega ou depois de 14 dias', () => {
  const sent = [offer()];
  const byId = (q) => new Map([['10', badge(q)]]);
  assert.equal(s.settleOffers(sent, byId([2, 0]), 2000).length, 1);
  assert.equal(s.settleOffers(sent, byId([1, 1]), 2000).length, 0);
  assert.equal(s.settleOffers(sent, new Map(), 2000).length, 1);
  assert.equal(s.settleOffers(sent, new Map(), 1000 + 15 * 864e5).length, 0);
});

test('endereço da proposta', () => {
  const u = new URL(s.buildTradeUrl({ botId: '76561198088956582', token: 'abc' }, 'tok'));
  assert.equal(u.searchParams.get('partner'), '128690854');
  assert.equal(u.searchParams.get('token'), 'abc');
  assert.equal(u.searchParams.get('sbc'), 'tok');
});

const inventoryPage = (names, more_start) => ({ success: true, more: !!more_start, more_start: more_start || false,
  rgInventory: Object.fromEntries(names.map((n, i) => [`${n}${more_start || 0}${i}`, { id: 'x', classid: n, instanceid: '0' }])),
  rgDescriptions: Object.fromEntries(names.map((n) => [`${n}_0`, { market_hash_name: n, tradable: n === 'presa' ? 0 : 1 }])) });

test('inventário em partes: para quando acha tudo', async () => {
  const asked = [];
  const pages = { 0: inventoryPage(['a', 'z'], 2000), 2000: inventoryPage(['a', 'b'], 4000), 4000: inventoryPage(['c']) };
  const got = await s.findItems(async (n) => (asked.push(n), pages[n]), ['a', 'a', 'b'], { pause: 0 });
  assert.deepEqual(asked, [0, 2000]);
  assert.deepEqual(got.missing, []);
  assert.equal(new Set(got.items.map((i) => i.id)).size, 3);
});

test('inventário em partes: repete só a parte que falhou', async () => {
  const asked = [];
  let fails = 2;
  const got = await s.findItems(async (n) => {
    asked.push(n);
    if (n === 2000 && fails-- > 0) throw new Error('timeout');
    return n ? inventoryPage(['b']) : inventoryPage(['a'], 2000);
  }, ['b'], { pause: 0 });
  assert.deepEqual(asked, [0, 2000, 2000, 2000]);
  assert.equal(got.items.length, 1);
  await assert.rejects(s.findItems(async () => { throw new Error('timeout'); }, ['a'], { pause: 0 }));
});

test('carta presa ou ausente é informada', async () => {
  const got = await s.findItems(async () => inventoryPage(['presa', 'a']), ['presa', 'a', 'x'], { pause: 0 });
  assert.deepEqual(got.missing, ['presa', 'x']);
});

test('ordem dos bots: grandes, médios, gigantes e pequenos', () => {
  const b = (id, TotalInventoryCount, MatchEverything = false, TotalItemsCount = 5) => ({ id, TotalInventoryCount, MatchEverything, TotalItemsCount });
  assert.deepEqual(s.sortBots([b('pequeno', 900, true), b('gigante', 200000), b('medio', 9000), b('grande', 60000), b('qualquer', 30000, true)]).map((x) => x.id),
    ['qualquer', 'grande', 'medio', 'gigante', 'pequeno']);
});

test('dados da insígnia pela consulta da Steam', () => {
  const json = (over) => ({ eresult: 1, badgedata: { appid: 10, border: 0, level: 2, maxlevel: 5, bMaxed: false,
    rgCards: [{ title: 'Um (1/2)', owned: 3, markethash: '10-Um (1-2)', imgurl: 'i' }, { title: 'Dois', owned: 1, markethash: '10-Dois%20(Trading%20Card)', imgurl: 'j' }], ...over } });
  const row = { id: '10', appid: 10, foil: false, name: 'Jogo', pageUrl: 'u' };
  const b = s.parseBadgeInfo(json(), row);
  assert.equal(b.sets, 1);
  assert.equal(b.cards[0].hash, '10-Um (1-2)');
  assert.equal(b.cards[1].hash, '10-Dois (Trading Card)');
  assert.equal(b.cards[0].surplus, 2);
  assert.equal(s.parseBadgeInfo({ eresult: 15 }, row), null);
  assert.equal(s.maxNewSets(s.parseBadgeInfo(json({ level: 5, bMaxed: true }), row)), 0);
});

test('inventário em partes: retoma de onde parou', async () => {
  const asked = [];
  let down = true;
  const state = {};
  const page = async (n) => {
    asked.push(n);
    if (n === 2000 && down) throw new Error('timeout');
    return n ? inventoryPage(['b']) : inventoryPage(['a'], 2000);
  };
  await assert.rejects(s.findItems(page, ['a', 'b'], { pause: 0, retries: 2, state }));
  down = false;
  const got = await s.findItems(page, ['a', 'b'], { pause: 0, state });
  assert.deepEqual(asked, [0, 2000, 2000, 2000]);
  assert.equal(got.items.length, 2);
});

test('meus bots: lê os links e consulta primeiro', () => {
  const mine = s.parseTradeLinks('https://steamcommunity.com/tradeoffer/new/?partner=128690854&token=a-B_1\nlixo\n');
  assert.deepEqual(mine, [{ id: '76561198088956582', token: 'a-B_1' }]);
  const list = s.withFavorites([{ id: '1', name: 'X', any: false, token: 't' }, { id: mine[0].id, name: 'Meu', any: false, token: 'velho' }], mine);
  assert.deepEqual(list.map((b) => [b.name, b.any, b.token]), [['Meu', false, 'a-B_1'], ['X', false, 't']]);
  assert.equal(s.withFavorites([], mine)[0].any, true);
});

test('quantidades do bot casadas pelo nome', () => {
  const c = (...list) => list.map(([name, qty]) => ({ name, qty }));
  assert.deepEqual(s.alignQty(c(['a', 0], ['b', 0]), c(['b', 2], ['a', 1])), [1, 2]);
  assert.deepEqual(s.alignQty(c(['a', 0], ['a', 0]), c(['a', 2], ['a', 1])), [2, 1]);
  assert.equal(s.alignQty(c(['a', 0]), c(['a', 1], ['b', 1])), null);
});

test('valor de um lado da troca', () => {
  assert.equal(s.sideValue([{ value: 67 }, { value: 80 }]), 147);
  assert.equal(s.sideValue([{ value: 67 }, { value: null }]), null);
  assert.equal(s.sideValue([]), null);
});

test('grupo de jogos: menos bots vistos primeiro, no máximo 8', () => {
  const list = Array.from({ length: 10 }, (_, i) => ({ badge: { id: String(i) } }));
  const tried = new Map([['0', 25], ['1', 25]]);
  const g = s.nextGroup(list, tried, 100);
  assert.deepEqual([g.from, g.games.map((t) => t.badge.id).join('')], [0, '23456789']);
  list.slice(2).forEach((t) => tried.set(t.badge.id, 100));
  assert.deepEqual([s.nextGroup(list, tried, 100).from, s.nextGroup(list, tried, 100).games.length], [25, 2]);
  assert.equal(s.nextGroup(list, tried, 25).games.length, 0);
});
test('troca justa: só barra quando os dois preços são conhecidos', () => {
  const w = (give, get) => s.losesValue({ give: { value: give }, get: { value: get } });
  assert.deepEqual([w(24, 18), w(18, 24), w(20, 20), w(null, 5), w(5, null)], [true, false, false, false, false]);
});

test('perfis para ignorar: perfil, troca, número e apelido', () => {
  const id = '76561198000000001';
  const r = s.parseProfiles(`https://steamcommunity.com/profiles/${id}/ https://steamcommunity.com/tradeoffer/new/?partner=39734273&token=y\n${id}\nhttps://steamcommunity.com/id/Fulano-1/badges 123`);
  assert.deepEqual(r, { ids: [id, id, id], vanity: ['Fulano-1'], invalid: ['123'] });
});

test('análise: só para quando o resto não tem como ser mais barato', () => {
  const plan = { missingSets: 0, picks: [{ cost: 40 }, { cost: 85 }] };
  assert.equal(s.canBeat(6, 15, plan), true); // 72 < 85
  assert.equal(s.canBeat(8, 15, plan), false); // 96
  assert.equal(s.canBeat(8, 15, { ...plan, missingSets: 1 }), true);
  assert.equal(s.canBeat(8, 0, plan), true);
});

test('proposta some quando a carta chegou e o set já foi craftado', () => {
  const at = (q, level) => new Map([['10', { ...badge(q), level }]]);
  // Tinha 2 e 0, trocou, ficou com 1 e 1 e craftou.
  assert.equal(s.settleOffers([offer()], at([0, 0], 1), 2000).length, 0, 'não tem mais a carta oferecida');
  assert.equal(s.settleOffers([offer({ levels: { 10: 0 } })], at([1, 0], 1), 2000).length, 0);
  // Craftou com as cartas que já tinha; a proposta segue de pé.
  const waiting = offer({ before: { '10|1': 1 }, levels: { 10: 0 } });
  assert.equal(s.settleOffers([waiting], at([1, 0], 1), 2000).length, 1);
});

test('separa trocas que cabem juntas das que disputam as mesmas cartas', () => {
  const w = (give, get, value = 10) => ({ badgeId: '10', sets: 1, give: { index: give, value: 10 }, get: { index: get, value } });
  const o = (id, swaps, over = {}) => ({ id, status: 'found', from: 'trades', swaps, ...over });
  const b = badge([3, 0, 0]); // 2 repetidas, faltam c1 e c2
  const list = s.arrangeOffers([o('a', [w(0, 1)]), o('b', [w(0, 1, 5)]), o('c', [w(0, 2)]), o('d', [w(0, 1, 20)])], [b]);
  assert.deepEqual(list.map((x) => [x.id, x.alt]), [['a', false], ['c', false], ['d', true], ['b', true]]);
  const sent = o('s', [w(0, 1)], { status: 'sent' });
  assert.deepEqual(s.arrangeOffers([...list, sent], [b]).map((x) => x.id), ['s', 'c'], 'com a c1 a caminho, só a c2 ainda serve');
});
