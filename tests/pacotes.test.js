const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const FILE = path.join(__dirname, '../steam-badge-toolkit-trader.user.js');
const s = require(FILE);

const fees = { steam: 0.05, game: 0.1, min: 6, lowest: 18 };
const line = (hash, cents) => `<tr><td><a class="market_listing_item_name_link" href="https://steamcommunity.com/market/listings/753/${encodeURIComponent(hash)}">x</a></td>
  <td><input class="market_multi_price market_multi_price_recv" value=""><input class="market_multi_price market_multi_price_paid" value="R$ ${(cents / 100).toFixed(2).replace('.', ',')}"></td></tr>`;

test('maior comprador: lê a página de venda e ignora o valor sugerido sem comprador', () => {
  const doc = new JSDOM(`<table>${line('10-A & B', 1234)}${line('11-C', 22)}</table>`).window.document;
  assert.deepEqual([...s.multisellBids(doc)], [['10-A & B', 1234], ['11-C', 22]]);
  assert.equal(s.realBid(22, 18), 0, 'igual ou acima da menor venda não é comprador');
  assert.equal(s.realBid(18, 18), 0);
  assert.equal(s.realBid(35, 37), 35);
  assert.equal(s.realBid(35, 0), 35);
});

test('pacote: custo usa as gemas da pessoa pelo valor de venda e as que faltam pelo de compra', () => {
  const gems = { owned: 400, sack: 300, sackAsk: 360 };
  const v = s.packVerdict({ goo: 1000, bid: 500, sell: 600, cards: [100, 100, 100] }, gems, fees);
  assert.equal(v.cost, 0.4 * 300 + 0.6 * 360);
  assert.equal(v.now, s.receivedFrom(500, fees));
  assert.equal(v.profit.later, Math.round(s.receivedFrom(600, fees) - v.cost));
  assert.equal(v.open, 3 * s.receivedFrom(100, fees));
  assert.equal(s.packVerdict({ goo: 100, bid: 0, sell: 0, cards: [] }, gems, fees).profit.now, null);
  assert.equal(s.packVerdict({ goo: 100, bid: 0, sell: 0, cards: [50, 0] }, gems, fees).open, 0, 'sem o preço de uma carta não há média');
});

// Página de criação de pacotes simulada. pacote: [nome, gemas, menor venda, valor na página de venda, maior ordem]
async function app({ sells = true, status = 200, over = {}, flaky = 0 } = {}) {
  const packs = { 10: ['Bom <b>', '400', 300, 280, 280], 11: ['Falso', '400', 200, 220, 0], 12: ['Caro', '1200', 90, 80, 80], 13: ['Sumiu', '1200', 0, 0, 0], ...over };
  const html = '<script>g_steamID = "76561198000000009";</script><a id="header_wallet_balance">R$ 5,00</a><div class="booster_creator_area"></div>';
  const w = new JSDOM(html, { url: 'https://steamcommunity.com/tradingcards/boostercreator/', runScripts: 'outside-only' }).window;
  const calls = [];
  const posts = [];
  const store = { sbc_lang: 'pt' };
  const reply = (v) => ({ ok: status === 200, status, text: async () => (typeof v === 'string' ? v : JSON.stringify(v)) });
  const name = (id) => `${id}-${packs[id][0]} Booster Pack`;
  const find = (hash) => Object.keys(packs).find((id) => name(id) === hash);
  w.unsafeWindow = w;
  w.CBoosterCreatorPage = { sm_flUserGooAmount: 0, sm_rgBoosterData: Object.fromEntries(Object.entries(packs).map(([id, p]) => [id, { appid: Number(id), name: p[0], series: 1, price: p[1] }])) };
  w.fetch = async (u, opts = {}) => {
    if (opts.method === 'POST') posts.push(u);
    calls.push(u);
    const url = new URL(u);
    if (url.pathname === '/market/multisell') {
      const hashes = url.searchParams.getAll('items[]');
      const wallet = 'g_rgWalletInfo = {"wallet_fee_minimum":"6","wallet_fee_percent":"0.05","wallet_publisher_fee_percent_default":"0.10","wallet_market_minimum":"6"};';
      if (flaky && hashes.some(find)) { flaky -= 1; return reply('<div id="message"><h3>There was a problem</h3></div>'); }
      return reply(`${wallet}<table>${sells ? hashes.filter(find).map((h) => line(h, packs[find(h)][3])).join('') : ''}</table>`);
    }
    if (url.pathname === '/market/priceoverview/') return reply({ success: true, volume: '1,014' });
    const [first, hash] = JSON.parse(url.searchParams.get('qp'));
    if (url.searchParams.get('q') === 'Search') {
      const ids = first.filters.Game.map((g) => g.slice(4));
      const results = first.filters.item_class[0] === 'item_class_5'
        ? ids.filter((id) => packs[id][2]).map((id) => ({ strHash: name(id), strMinSellSubtotal: `R$ ${(packs[id][2] / 100).toFixed(2)}` }))
        : ids.flatMap((id) => [1, 2, 3].map((n) => ({ strHash: `${id}-Carta ${n}`, strMinSellSubtotal: 'R$ 0.30' })));
      return reply({ data: { total_count: results.length, results } });
    }
    const p = hash === '753-Sack of Gems' ? [0, 0, 360, 0, 358] : packs[find(hash)];
    return reply({ data: { success: true, data: { rgCompactSellOrders: [p[2], 5], rgCompactBuyOrders: p[4] ? [p[4], 5] : [], eCurrency: 7 } } });
  };
  w.GM_setValue = (k, v) => (store[k] = JSON.parse(JSON.stringify(v)));
  w.GM_getValue = (k) => store[k];
  w.setTimeout = ((orig) => (fn, ms) => orig(fn, ms >= 10000 ? ms : 0))(w.setTimeout.bind(w));
  w.eval(fs.readFileSync(FILE, 'utf8'));
  const d = w.document;
  const text = () => d.querySelector('#sbc_panel').textContent.replace(/\s+/g, ' ');
  const until = async (re) => {
    for (let i = 0; i < 300; i++) { if (re.test(text())) return; await new Promise((r) => setTimeout(r, 5)); }
    throw new Error(`tempo esgotado: ${text().slice(-600)}`);
  };
  const view = (v) => { const el = d.querySelector(`[name=sbc_packview][value=${v}]`); el.checked = true; el.dispatchEvent(new w.Event('change', { bubbles: true })); };
  const names = () => [...d.querySelectorAll('[data-pack]')].map((b) => b.textContent);
  return { w, d, calls, posts, text, until, view, names, store };
}

test('painel de pacotes: separa por lucro, não acredita no comprador inventado e não cria nada', async () => {
  const a = await app();
  assert.equal(a.calls.length, 0, 'só começa com o clique');
  a.d.querySelector('[data-act=load]').click();
  await a.until(/Comparar de novo/);
  assert.deepEqual(a.names(), ['Bom <b>']);
  assert.match(a.text(), /Lucro vendendo agora \(1\).*Lucro anunciando \(2\).*Todos \(3\)/);
  assert.match(a.text(), /1 jogo\(s\) sem pacote à venda/);
  assert.match(a.text(), /1\.014/);
  a.view('all');
  assert.deepEqual(a.names(), ['Bom <b>', 'Falso', 'Caro'], 'do maior lucro para o menor');
  assert.match(a.d.querySelector('[data-pack="11"]').closest('tr').textContent, /sem comprador/);
  assert.match(a.d.querySelector('[data-pack="12"]').closest('tr').textContent, /perda/);
  const books = a.calls.filter((u) => u.includes('orderbook')).map((u) => JSON.parse(new URL(u).searchParams.get('qp'))[1]);
  assert.deepEqual(books, ['753-Sack of Gems', '10-Bom <b> Booster Pack'], 'confere um a um só o que parece lucro');
  const search = a.d.querySelector('[data-act=search]');
  search.value = 'car';
  search.dispatchEvent(new a.w.Event('input', { bubbles: true }));
  assert.deepEqual(a.names(), ['Caro']);
  assert.equal(a.d.querySelector('[data-act=search]'), search, 'a busca não perde o cursor');
  a.d.querySelector('[data-pack="12"]').click();
  assert.equal(a.w.location.hash, '#12', 'escolhe o jogo na página da Steam');
  assert.ok(a.d.querySelector('tr.sbc-on [data-pack="12"]'));
  a.d.querySelector('[data-sort=name]').click();
  assert.deepEqual(a.names(), ['Caro']);
  assert.equal(a.posts.length, 0);
});

test('painel de pacotes: insiste quando a página de venda falha por alguns segundos', async () => {
  const a = await app({ flaky: 2 });
  a.d.querySelector('[data-act=load]').click();
  await a.until(/Comparar de novo/);
  assert.equal(a.calls.filter((u) => u.includes('orderbook')).length, 2, 'não precisa ler um a um');
  assert.deepEqual(a.names(), ['Bom <b>']);
});

test('painel de pacotes: se a página de venda não voltar, lê um a um só o que pode dar lucro', async () => {
  const a = await app({ sells: false });
  a.d.querySelector('[data-act=load]').click();
  await a.until(/Comparar de novo/);
  assert.equal(a.calls.filter((u) => u.includes('orderbook')).length, 3);
  assert.deepEqual(a.names(), ['Bom <b>']);
});

test('painel de pacotes: Steam limitando as consultas mostra o aviso', async () => {
  const a = await app({ status: 429 });
  a.d.querySelector('[data-act=load]').click();
  await a.until(/limitou as consultas/);
  assert.equal(a.d.querySelector('[data-act=load]').disabled, false);
});
