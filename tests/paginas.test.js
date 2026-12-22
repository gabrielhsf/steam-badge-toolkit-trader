const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const FILE = path.join(__dirname, '../steam-badge-set-counter.user.js');
const s = require(FILE);
const doc = (h) => new JSDOM(h).window.document;

const card = (name, qty) => `<div class="badge_card_set_card ${qty ? 'owned' : 'unowned'}">
  <div class="game_card_ctn"><img class="gamecard" src="https://x/i.png"></div>
  <div class="badge_card_set_text badge_card_set_title ellipsis">${qty ? `<div class="badge_card_set_text_qty">(${qty})</div>` : ''} ${name} <div style="clear:inline-end"></div></div>
  <div class="badge_card_set_text ellipsis">1 of 2, Series 1</div></div>`;
const page = ({ level, cards, craft = false, links = [] }) => `<div class="badge_current"><div class="badge_info"><div class="badge_info_description">
  <div class="badge_info_title">T</div><div>${level ? `Level ${level}, ${level * 100} XP` : '100 XP'}</div></div></div></div>
  ${craft ? '<div class="badge_craft_button">Craft</div>' : ''}${cards.map((c) => card(...c)).join('')}
  ${links.map((l) => `<a href="https://steamcommunity.com/market/listings/753/${encodeURIComponent(l)}">m</a>`).join('')}`;
const row = (appid, name, owned, total, q = '') => `<div class="badge_row is_link"><a class="badge_row_overlay" href="https://steamcommunity.com/id/eu/gamecards/${appid}/${q}"></a>
  <div class="badge_title">${name} &nbsp;<span class="badge_view_details">View details</span></div>
  ${Array.from({ length: total }, (_, i) => `<div class="badge_progress_card ${i < owned ? 'owned' : 'unowned'}"></div>`).join('')}</div>`;
const U = 'https://steamcommunity.com/id/eu/gamecards/10/';

test('lê nível, quantidades e nome no Mercado', () => {
  const b = s.parseBadgePage(doc(page({ level: 2, cards: [['Um (1/2)', 3], ['Dois', 1]], links: ['10-Dois'] })), U, 'Jogo');
  assert.equal(b.level, 2);
  assert.equal(b.cards[0].guesses[0], '10-Um (1-2)');
  assert.equal(b.sets, 1);
  assert.deepEqual(b.cards.map((c) => [c.name, c.qty, c.hash, c.neededForNext, c.surplus]),
    [['Um (1/2)', 3, null, 0, 2], ['Dois', 1, '10-Dois', 1, 0]]);
});
test('página de erro não vira set', () => assert.equal(s.parseBadgePage(doc('<h1>Error</h1>'), U), null));
test('insígnia no nível 5 não pede cartas', () => {
  const b = s.parseBadgePage(doc(page({ level: 5, cards: [['Um', 1], ['Dois', 0]] })), U, 'Jogo');
  assert.equal(b.cards[1].neededForNext, 0);
});
test('evento passa do nível 5', () => {
  const b = s.parseBadgePage(doc(page({ level: 5, craft: true, cards: [['Um', 2]] })), U, 'Evento');
  assert.equal(b.sets, 2);
});
test('lista: prontas, incompletas, brilhantes e páginas', () => {
  const d = doc(row(10, 'A', 5, 5) + row(20, 'B', 2, 5) + row(20, 'B', 0, 5, '?border=1') + row(30, 'C', 0, 0) +
    '<div class="profile_paging"><span class="page_current">1</span><a class="pagelink">2</a></div>');
  assert.deepEqual(s.parseBadgeRows(d).map((r) => [r.id, r.ready, r.missing]), [['10', true, 0], ['20', false, 3], ['20-foil', false, 5]]);
  assert.equal(s.lastPage(d), 2);
});

const multibuy = `<table><tr><td><input id="buy_1_qty" value="1"></td><td><span id="buy_1_name"><a href="https://steamcommunity.com/market/listings/753/10-Dois">Dois</a></span></td>
  <td><input class="market_multi_price" id="buy_1_price" value="R$ 0,25"></td></tr></table>`;
test('compra: só preenche com o token certo e dentro do prazo', () => {
  const pend = { token: 't', at: 1000, items: { '10-Dois': { qty: 1, price: 24 } } };
  const d = doc(multibuy);
  assert.equal(s.fillMultibuy(d, pend, 'outro', 1000), null);
  assert.equal(s.fillMultibuy(d, pend, 't', 1000 + 16 * 60000), null);
  assert.equal(d.querySelector('.market_multi_price').value, 'R$ 0,25');
  assert.deepEqual(s.fillMultibuy(d, pend, 't', 2000), { filled: 1, total: 1 });
  assert.equal(d.querySelector('.market_multi_price').value, 'R$ 0,24');
});
test('nome com </script> não quebra a página de exportação', () =>
  assert.ok(!s.scriptJson('</script>').includes('</')));

// Roda o script inteiro numa página simulada, com a Steam falsa.
async function app({ rateLimit = false, xp = '33,439' } = {}) {
  const html = `<div id="global_actions"><a class="user_avatar" href="https://steamcommunity.com/id/eu/"></a></div><a id="header_wallet_balance">R$ 1,03</a>
    <div class="profile_xp_block"><span class="friendPlayerLevelNum">76</span><span class="profile_xp_block_xp">XP ${xp}</span></div>
    <div class="profile_badges_header"></div>${row(10, 'Pronto', 2, 2)}${row(20, 'Barato', 1, 2)}
    <div class="profile_paging"><span class="page_current">1</span><a class="pagelink">2</a></div>`;
  const dom = new JSDOM(html, { url: 'https://steamcommunity.com/id/eu/badges/', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  const opened = [];
  const store = {};
  const ok = (t) => ({ ok: true, status: 200, text: async () => t });
  w.fetch = async (u) => {
    calls.push(u);
    const url = new URL(u);
    if (url.pathname.endsWith('/badges/')) return ok(row(30, 'Caro', 0, 1));
    if (url.pathname.includes('/gamecards/10/')) return ok(page({ level: 0, craft: true, cards: [['A', 1], ['B', 1]] }));
    if (url.pathname.includes('/gamecards/20/')) return ok(page({ level: 4, cards: [['C', 1], ['D', 0]], links: ['20-D'] }));
    if (url.pathname.includes('/gamecards/30/')) return ok(page({ level: 0, cards: [['E', 0]], links: ['30-E'] }));
    if (rateLimit) return { ok: false, status: 429, text: async () => '' };
    const [, hash] = JSON.parse(url.searchParams.get('qp'));
    if (url.pathname.endsWith('/actions')) {
      // "10-A" é um fundo; a carta é "10-A (Trading Card)".
      const cls = hash === '10-A' ? 'item_class_3' : 'item_class_2';
      return ok(JSON.stringify({ data: { market_fee_app: Number(hash.split('-')[0]), tags: [
        { category: 'item_class', internal_name: cls }, { category: 'cardborder', internal_name: 'cardborder_0' }] } }));
    }
    const p = { '20-D': 25, '30-E': 90 }[hash] || 40;
    return ok(JSON.stringify({ data: { success: true, data: { rgCompactSellOrders: [p, 50], rgCompactBuyOrders: [p - 2, 5], eCurrency: 7 } } }));
  };
  w.open = (u) => opened.push(u);
  w.GM_setValue = (k, v) => (store[k] = v);
  w.setTimeout = ((orig) => (fn, ms) => orig(fn, ms >= 10000 ? ms : 0))(w.setTimeout.bind(w));
  w.eval(fs.readFileSync(FILE, 'utf8'));
  const until = async (fn) => {
    for (let i = 0; i < 300; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 5)); }
    throw new Error(`tempo esgotado: ${w.document.body.textContent.replace(/\s+/g, ' ').slice(-600)}`);
  };
  const d = w.document;
  await until(() => d.querySelector('#sbc_panel h2'));
  const text = () => d.querySelector('#sbc_panel').textContent.replace(/\s+/g, ' ');
  const pick = (sel, value) => { const el = d.querySelector(sel); if (value !== undefined) el.value = value; else el.checked = true; el.dispatchEvent(new w.Event('change', { bubbles: true })); };
  const click = (sel) => d.querySelector(sel).click();
  const calc = async () => { click('[data-act=calc]'); await until(() => !d.querySelector('[data-act=calc]').disabled); };
  return { w, d, calls, opened, store, text, pick, click, calc };
}

test('painel: usa o set pronto e compra só o mais barato', async () => {
  const a = await app();
  assert.match(a.text(), /161 XP 2 sets/);
  assert.ok(a.d.querySelector('#sbc_panel #sbc_counter_badge'), 'botão de sets fica no painel');
  assert.equal(a.calls.filter((u) => u.includes('/market/')).length, 0, 'não consulta preço sem pedido');
  await a.calc();
  assert.match(a.text(), /prontos usados: 1 de 1.*novos a completar: 1/);
  assert.match(a.text(), /Barato/);
  assert.match(a.text(), /Total: R\$ 0,25/);
  const n = a.calls.length;
  a.w.dispatchEvent(new a.w.Event('scroll'));
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(a.calls.length, n, 'rolagem não consulta de novo');
  a.click('[data-act=buy]');
  assert.equal(a.opened.length, 1);
  assert.equal(JSON.stringify(a.store.sbc_pending.items), JSON.stringify({ '20-D': { qty: 1, price: 25 } }));
  const chips = [...a.d.querySelectorAll('.sbc-chip')].map((c) => c.textContent);
  assert.deepEqual(chips, ['1 set pronto, mais um por R$ 0,80', 'Falta 1 carta: R$ 0,25']);
});

test('painel: completar novos guarda os prontos; ordem editável e jogo removido', async () => {
  const a = await app();
  a.pick('input[name=sbc_ready][value="0"]');
  await a.calc();
  assert.match(a.text(), /prontos usados: 0 de 1.*novos a completar: 2/);
  assert.match(a.text(), /Total: R\$ 1,05/); // D 0,25 + A e B 0,80
  a.pick('input[name=sbc_mode][value=order]');
  assert.match(a.text(), /Total: R\$ 1,02/);
  a.click('[data-open="20"]');
  a.pick('input[data-price="20-D"]', '0,10');
  assert.match(a.text(), /Total: R\$ 0,88/);
  a.click('[data-exclude="20"]');
  assert.doesNotMatch(a.d.querySelector('#sbc_panel table').textContent, /Barato/);
  a.click('[data-act=buy]');
  assert.ok(Object.keys(a.store.sbc_pending.items).includes('10-A (Trading Card)'));
  assert.ok(!Object.keys(a.store.sbc_pending.items).includes('10-A'));
});

test('painel: com sets prontos suficientes não pede compra nem consulta preço', async () => {
  const a = await app({ xp: '33,539' });
  assert.match(a.text(), /não precisa comprar cartas: crafte 1/);
  assert.equal(a.d.querySelector('[data-act=calc]').disabled, true);
  a.click('[data-act=up]');
  assert.match(a.text(), /861 XP 9 sets/);
  assert.equal(a.d.querySelector('[data-act=calc]').disabled, false);
});

test('painel: consulta limitada avisa e não inventa preço', async () => {
  const a = await app({ rateLimit: true });
  await a.calc();
  assert.match(a.text(), /limitou as consultas/);
  assert.equal(a.d.querySelector('[data-act=buy]'), null);
});
