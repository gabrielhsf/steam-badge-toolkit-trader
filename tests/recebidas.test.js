const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const FILE = path.join(__dirname, '../steam-badge-toolkit-trader.user.js');
const s = require(FILE);

const doc = (h) => new JSDOM(h).window.document;
const item = (eco) => `<div class="trade_item" data-economy-item="${eco}"></div>`;
const hover = (hash, { cls = 2, foil = 0, marketable = 1 } = {}) => `<div></div><script>BuildHover( 'x', ${JSON.stringify({ name: hash.split('-')[1], market_hash_name: hash, marketable, market_fee_app: hash.split('-')[0],
  descriptions: [{ value: 'a) {b}, c' }], tags: { 0: { category: 'Game', internal_name: `app_${hash.split('-')[0]}`, name: `Jogo ${hash.split('-')[0]}` }, 1: { category: 'cardborder', internal_name: `cardborder_${foil}` }, 2: { category: 'item_class', internal_name: `item_class_${cls}` } } })}, null );</script>`;

test('proposta: lê os itens, junta cópias e separa os de outros jogos', () => {
  const el = doc(`<div>${item('classinfo/753/1/9')}${item('classinfo/753/1/9')}${item('classinfo/753/2/9/a:50')}${item('classinfo/753/3')}${item('classinfo/730/5/6')}</div>`).querySelector('div');
  assert.deepEqual(s.parseOfferItems(el), { items: [{ key: '1/9', qty: 2 }, { key: '2/9', qty: 50 }, { key: '3/0', qty: 1 }], others: 1 });
  assert.deepEqual(s.parseOfferItems(null), { items: [], others: 0 });
});

test('proposta: lê os dados do item no balão da Steam', () => {
  assert.deepEqual(s.parseHover(hover('10-A', { foil: 1 })), { hash: '10-A', name: 'A', appid: 10, game: 'Jogo 10', card: true, foil: true, marketable: true });
  assert.equal(s.parseHover(hover('10-F', { cls: 3, marketable: 0 })).card, false);
  assert.equal(s.parseHover('<html>erro</html>'), null);
});

test('proposta: diz o que muda nas insígnias', () => {
  const badge = (id, level, ...qty) => [String(id), { id: String(id), name: `J${id}`, level, foil: false, cards: qty.map((q, i) => ({ name: 'ABC'[i], hash: `${id}-${'ABC'[i]}`, qty: q, guesses: [] })) }];
  const badges = new Map([badge(1, 0, 1, 1), badge(2, 0, 2, 0), badge(3, 5, 1, 0), badge(4, 0, 3, 1)]);
  const row = (hash, qty = 1) => ({ hash, qty, card: true, foil: false, appid: Number(hash.split('-')[0]) });
  const r = s.offerImpact(badges, [row('1-A'), row('2-A'), row('3-A')], [row('2-B'), row('3-B')]);
  assert.deepEqual(r, { broken: [{ name: 'J1', n: 1 }], completed: [{ name: 'J2', n: 1 }], last: [{ name: 'A (J1)', n: 1 }], missing: [{ name: 'B (J2)', n: 1 }], idle: 1, unread: 0 });
  assert.deepEqual(s.offerImpact(badges, [row('4-A', 2)], []), { broken: [], completed: [], last: [], missing: [], idle: 0, unread: 0 }, 'dar só repetidas não gera aviso');
  assert.equal(s.offerImpact(badges, [row('99-A')], []).unread, 1);
});

// Página de propostas simulada. Itens: classe → [nome no Mercado, preço]
async function app({ url = 'https://steamcommunity.com/id/eu/tradeoffers/', offers, status = () => 200 }) {
  const items = { 1: ['10-A', 50], 2: ['10-B', 30], 3: ['20-A', 40], 4: ['20-B <b>', 90] };
  const owned = { 10: [1, 1], 20: [2, 0] };
  const html = `<div id="global_actions"><a class="user_avatar" href="https://steamcommunity.com/id/eu/"></a></div><a id="header_wallet_balance">R$ 5,00</a>${offers.map(([a, b, closed]) => `<div class="tradeoffer"><div class="tradeoffer_items_ctn">${closed ? '<div class="tradeoffer_items_banner accepted"></div>' : ''}
    <div class="tradeoffer_items primary">${a.map((x) => item(x)).join('')}</div><div class="tradeoffer_items secondary">${b.map((x) => item(x)).join('')}</div></div><div class="tradeoffer_footer"></div></div>`).join('')}`;
  const w = new JSDOM(html, { url, runScripts: 'outside-only' }).window;
  const calls = [];
  const posts = [];
  w.fetch = async (u, opts = {}) => {
    calls.push(u);
    if (opts.method === 'POST') posts.push(u);
    const at = new URL(u);
    const code = status(at);
    const reply = (v) => ({ ok: code === 200, status: code, text: async () => (typeof v === 'string' ? v : JSON.stringify(v)) });
    const cls = at.pathname.match(/itemclasshover\/753\/(\d+)\//)?.[1];
    if (cls) return reply(hover(items[cls][0]));
    const app_ = at.pathname.match(/ajaxgetbadgeinfo\/(\d+)/)?.[1];
    if (app_) return reply({ eresult: 1, badgedata: { level: 0, bMaxed: false, rgCards: Object.values(items).filter(([h]) => h.startsWith(app_)).map(([h], i) => ({ title: h.split('-')[1], markethash: encodeURIComponent(h), owned: owned[app_][i] })) } });
    const [q] = JSON.parse(at.searchParams.get('qp'));
    const results = Object.values(items).filter(([h]) => q.filters.Game.includes(`app_${h.split('-')[0]}`)).map(([strHash, c]) => ({ strHash, strMinSellSubtotal: `R$ ${(c / 100).toFixed(2)}` }));
    return reply({ data: { total_count: results.length, results } });
  };
  const store = { sbc_lang: 'pt' };
  w.GM_setValue = (k, v) => (store[k] = v);
  w.GM_getValue = (k) => store[k];
  w.setTimeout = ((orig) => (fn, ms) => orig(fn, ms >= 10000 ? ms : 0))(w.setTimeout.bind(w));
  w.eval(fs.readFileSync(FILE, 'utf8'));
  const boxes = () => [...w.document.querySelectorAll('.sbc-offer')];
  const until = async (fn) => {
    for (let i = 0; i < 300; i++) { if (fn()) return; await new Promise((r) => setTimeout(r, 5)); }
    throw new Error(`tempo esgotado: ${boxes().map((b) => b.textContent).join(' | ')}`);
  };
  return { w, calls, posts, boxes, until };
}

test('trocas recebidas: avisa quando desfaz um set e não envia nada', async () => {
  const a = await app({ offers: [[['classinfo/753/4/9'], ['classinfo/753/1/9']], [['classinfo/753/2/9'], [], true]] });
  assert.equal(a.boxes().length, 1, 'proposta encerrada fica sem resumo');
  await a.until(() => /Você recebe/.test(a.boxes()[0].textContent));
  const text = a.boxes()[0].textContent;
  assert.match(text, /Você dá: 1 carta, R\$ 0,50/);
  assert.match(text, /Você recebe: 1 carta, R\$ 0,90/);
  assert.match(text, /Desfaz 1 set pronto: Jogo 10\./);
  assert.match(text, /Completa 1 set: Jogo 20\./);
  assert.match(text, /B <b> \(Jogo 20\)/, 'nomes não viram HTML');
  assert.match(text, /Você ganha R\$ 0,40/);
  assert.ok(a.boxes()[0].classList.contains('sbc-bad'));
  assert.equal(a.posts.length, 0);
});

test('trocas enviadas: os lados se invertem', async () => {
  const a = await app({ url: 'https://steamcommunity.com/id/eu/tradeoffers/sent/', offers: [[['classinfo/753/3/9'], ['classinfo/753/2/9']]] });
  await a.until(() => /Você recebe/.test(a.boxes()[0].textContent));
  assert.match(a.boxes()[0].textContent, /Você dá: 1 carta, R\$ 0,40.*Você recebe: 1 carta, R\$ 0,30.*Você perde R\$ 0,10/);
});

test('trocas recebidas: item de outro jogo não entra na diferença de valor', async () => {
  const a = await app({ offers: [[['classinfo/730/5/6'], ['classinfo/753/3/9']], [[], ['classinfo/753/3/9']]] });
  await a.until(() => a.boxes().every((b) => /Você recebe/.test(b.textContent)));
  assert.match(a.boxes()[0].textContent, /Você recebe: 1 item \(1 sem preço\)/);
  assert.doesNotMatch(a.boxes()[0].textContent, /Você (perde|ganha)/);
  assert.match(a.boxes()[1].textContent, /Você não recebe nada em troca/);
  assert.equal(a.calls.filter((u) => u.includes('ajaxgetbadgeinfo')).length, 1, 'a insígnia é lida uma vez só');
});

test('trocas recebidas: analisa as primeiras sozinha e para se a Steam limitar', async () => {
  const many = Array.from({ length: 7 }, () => [['classinfo/753/4/9'], ['classinfo/753/3/9']]);
  const a = await app({ offers: many });
  await a.until(() => a.boxes().filter((b) => /Você recebe/.test(b.textContent)).length === 5);
  assert.match(a.boxes()[6].textContent, /Analisar esta troca/);
  a.boxes()[6].querySelector('button').click();
  await a.until(() => /Você recebe/.test(a.boxes()[6].textContent));
  let blocked = true;
  const b = await app({ offers: many, status: () => (blocked ? 429 : 200) });
  await b.until(() => /limitou as consultas/.test(b.boxes()[0].textContent));
  await new Promise((r) => setTimeout(r, 50));
  assert.match(b.boxes()[1].textContent, /Analisar esta troca/, 'não insiste nas outras');
  blocked = false;
  b.boxes()[0].querySelector('button').click();
  await b.until(() => /Você recebe/.test(b.boxes()[0].textContent));
});
