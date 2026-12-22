const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const s = require('../steam-badge-toolkit-trader.user.js');

const BRL = { steam: 0.05, game: 0.1, min: 6 };

test('quanto se recebe confere com os valores da página da Steam', () => {
  const steam = [[18, 6], [20, 8], [23, 11], [28, 16], [40, 28], [60, 48], [80, 68], [100, 86], [120, 104], [121, 105], [150, 131], [500, 436], [1234, 1074]];
  steam.forEach(([paid, gets]) => assert.equal(s.receivedFrom(paid, BRL), gets, `R$ ${paid / 100}`));
  assert.equal(s.receivedFrom(5, BRL), 0);
});

test('taxas vêm da página da Steam', () => {
  const html = 'x; var g_rgWalletInfo = {"wallet_fee_minimum":"6","wallet_fee_percent":"0.05","wallet_publisher_fee_percent_default":"0.10","wallet_market_minimum":"6"}; y';
  assert.deepEqual(s.parseFees(html), { ...BRL, lowest: 18 });
  assert.equal(s.parseFees('nada'), null);
});

test('venda rápida conta a quantidade e ignora a própria ordem', () => {
  const book = { sell: [], buy: [[25, 1], [23, 9]] };
  assert.equal(s.quickPrice(book, 1), 25);
  assert.equal(s.quickPrice(book, 2), 23);
  assert.equal(s.quickPrice(book, 11), null);
  assert.equal(s.quickPrice(book, 1, { qty: 1, price: 25 }), 23);
  assert.equal(s.quickPrice(null, 1), null);
});

test('conta só as cópias que o Mercado aceita', () => {
  const d = (classid, marketable) => ({ classid, instanceid: '0', marketable, market_hash_name: '1-A' });
  assert.deepEqual(s.marketableCards([{ classid: '1', instanceid: '0', amount: '1' }, { classid: '1', instanceid: '0', amount: '1' }, { classid: '2', instanceid: '0', amount: '1' }], [d('1', 1), d('2', 0)]), { '1-A': 2 });
});

test('página de venda: preenche o preço do comprador e respeita o que a pessoa mudou', () => {
  const row = (id, hash) => `<div id="sell_${id}_name"><a href="https://steamcommunity.com/market/listings/753/${hash}">x</a></div>
    <input id="sell_${id}_price_recv" class="market_multi_price market_multi_price_recv" value="R$ 0,11"><input id="sell_${id}_price_paid" class="market_multi_price market_multi_price_paid" value="R$ 0,23">`;
  const doc = new JSDOM(row(1, '1-A') + row(2, '1-B') + row(3, '1-C')).window.document;
  const pending = { token: 't', at: 1000, items: { '1-A': { qty: 1, price: 29 }, '1-B': { qty: 1, price: 40 } } };
  assert.equal(s.fillMultisell(doc, pending, 'outro', { now: 2000 }), null);
  assert.equal(s.fillMultisell(doc, pending, 't', { now: 1000 + 36e5 }), null);
  assert.deepEqual(s.fillMultisell(doc, pending, 't', { now: 2000, touched: new Set(['sell_2']) }), { filled: 2, total: 3 });
  assert.deepEqual([...doc.querySelectorAll('.market_multi_price_paid')].map((e) => e.value), ['R$ 0,29', 'R$ 0,23', 'R$ 0,23']);
  assert.equal(doc.querySelector('.market_multi_price_recv').value, 'R$ 0,11', 'o outro campo é da Steam');
});

test('endereço da venda múltipla', () => {
  const u = new URL(s.buildMultisellUrls([{ hash: '1-A', qty: 2 }], 'tk')[0]);
  assert.equal(u.pathname, '/market/multisell');
  assert.deepEqual([u.searchParams.get('contextid'), u.searchParams.get('items[]'), u.searchParams.get('qty[]')], ['6', '1-A', '2']);
});
