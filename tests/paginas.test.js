const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');
const FILE = path.join(__dirname, '../steam-badge-toolkit-trader.user.js');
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
async function app({ noBids = [], rateLimit = false, xp = '33,439', trade = false, saved = {}, search = null, latest = '', many = '', book = {}, orders = [], inventory = [], second = false, sets = null, wallet = 'R$ 1,03', fail = () => null, owned = 130, ready = true, craft = () => ({ ok: true, status: 200, text: async () => '{"Badge":{}}' }) } = {}) {
  const html = `<script>g_steamID = "76561198000000009";</script><div id="global_actions"><a class="user_avatar" href="https://steamcommunity.com/id/eu/"></a></div><a id="header_wallet_balance">${wallet}</a>
    <div class="profile_xp_block"><span class="friendPlayerLevelNum">76</span><span class="profile_xp_block_xp">XP ${xp}</span></div>
    <div class="profile_badges_header"></div>${row(10, 'Pronto', 2, 2)}${row(20, 'Barato', 1, 2)}${trade ? row(40, 'Repetidas', 1, 2) : ''}${many}
    <div class="profile_paging"><span class="page_current">1</span><a class="pagelink">2</a></div>`;
  const dom = new JSDOM(html, { url: 'https://steamcommunity.com/id/eu/badges/', runScripts: 'outside-only' });
  const w = dom.window;
  const calls = [];
  const opened = [];
  const a_req = [];
  const setReq = [];
  const posts = [];
  const store = { sbc_lang: 'pt', sbc_auto: false, ...saved };
  const ok = (t) => ({ ok: true, status: 200, text: async () => t });
  w.unsafeWindow = w;
  w.g_sessionID = 'sessao';
  w.fetch = async (u, opts = {}) => {
    calls.push(u);
    const url = new URL(u);
    if (opts.method === 'POST') { posts.push([url.pathname, Object.fromEntries(new URLSearchParams(String(opts.body)))]); return craft(posts.at(-1)); }
    const bad = fail(url);
    if (bad) return bad;
    if (url.pathname.endsWith('/badges/')) return ok(row(30, 'Caro', 0, 1));
    if (url.pathname.includes('/gamecards/10/')) return ok(page({ level: 0, craft: true, cards: [['A', 1], ['B', 1]] }));
    if (url.pathname.includes('/gamecards/20/')) return ok(page({ level: 4, cards: [['C', 1], ['D', 0]], links: ['20-D'] }));
    const big = url.pathname.match(/\/gamecards\/(1\d\d)\//)?.[1];
    if (big) return ok(page({ level: 0, cards: [['X', big < owned ? 1 : 0], ['Y', 0]], links: [`${big}-X`, `${big}-Y`] }));
    if (url.pathname.includes('/gamecards/30/')) return ok(page({ level: 0, cards: [['E', 0]], links: ['30-E'] }));
    if (url.pathname.endsWith('/ajaxgetbadgeinfo/40')) return ok(JSON.stringify({ eresult: 1, badgedata: { level: 0, bMaxed: false,
      rgCards: [{ title: 'R', owned: 3, markethash: '40-R', imgurl: '' }, { title: 'S', owned: 0, markethash: '40-S', imgurl: '' }] } }));
    if (url.pathname.endsWith('/ajaxgetbadgeinfo/50')) return ok(JSON.stringify({ eresult: 1, badgedata: { level: 5, bMaxed: true,
      rgCards: [{ title: 'Z', owned: 2, markethash: '50-Z', imgurl: '' }, { title: 'W', owned: 0, markethash: '50-W', imgurl: '' }] } }));
    if (url.pathname === '/inventory/76561198000000009/753/6') return inventory ? ok(JSON.stringify({ assets: inventory.filter((i) => i[2]).map((i) => ({ classid: i[2], instanceid: '0', amount: String(i[3]) })), descriptions: inventory.map(([app, nome, hash]) => ({ classid: hash, instanceid: '0', market_hash_name: hash, marketable: 1, tags: [
      { category: 'Game', internal_name: `app_${app}`, localized_tag_name: nome }, { category: 'item_class', internal_name: 'item_class_2' }, { category: 'cardborder', internal_name: 'cardborder_0' }] })) })) : { ok: false, status: 500, text: async () => '' };
    if (url.pathname === '/market/multisell') return ok('g_rgWalletInfo = {"wallet_fee_minimum":"6","wallet_fee_percent":"0.05","wallet_publisher_fee_percent_default":"0.10","wallet_market_minimum":"6"};');
    const far = url.pathname.match(/\/ajaxgetbadgeinfo\/(9\d\d)$/)?.[1];
    if (far) return ok(JSON.stringify({ eresult: 1, badgedata: { level: 0, bMaxed: false, rgCards: [{ title: 'F', owned: 0, markethash: `${far}-F`, imgurl: '' }, { title: 'G', owned: 0, markethash: `${far}-G`, imgurl: '' }] } }));
    if (url.pathname.includes('/ajaxgetbadgeinfo/')) return ok('{"eresult":15}');
    if (second && url.pathname.startsWith('/profiles/76561198000000002/gamecards/40/')) return ok(page({ level: 0, cards: [['R', 1], ['S', 4]] }));
    if (url.pathname.startsWith('/profiles/76561198000000001/gamecards/40/')) return ok(page({ level: 0, cards: [['R', 9], ['S', 1]] }));
    if (url.searchParams.get('xml')) return ok(url.pathname.startsWith('/id/alguem/') ? '<profile><steamID64>76561198000000001</steamID64><steamID><![CDATA[Bom <b>]]></steamID></profile>' : '<response><error>x</error></response>');
    if (url.pathname.startsWith('/profiles/')) return ok('<body class="private_profile"></body>');
    if (rateLimit) return { ok: false, status: 429, text: async () => '' };
    if (url.searchParams.get('q') === 'QueryMyBuyOrders') {
      if (!orders) return { ok: false, status: 500, text: async () => '' };
      const [start] = JSON.parse(url.searchParams.get('qp'));
      return ok(JSON.stringify({ data: { eResult: 1, cTotal: orders.length, rgItems: orders.slice(start, start + 1).map(([hash_name, price]) => ({ order: { appid: 753, hash_name, price, quantity: '1', quantity_remaining: '1' } })) } }));
    }
    if (url.searchParams.get('q') === 'Search') {
      if (search === null) return { ok: false, status: 500, text: async () => '' };
      const [q] = JSON.parse(url.searchParams.get('qp'));
      const all = Object.entries(search).filter(([h]) => q.filters.Game.includes(`app_${h.split('-')[0]}`));
      return ok(JSON.stringify({ data: { eResult: 1, start: q.start, total_count: all.length,
        results: all.slice(q.start, q.start + 1).map(([strHash, c]) => ({ strHash, strMinSellSubtotal: `R$${(c / 100).toFixed(2)}` })) } }));
    }
    const [, hash] = JSON.parse(url.searchParams.get('qp'));
    if (url.pathname.endsWith('/actions')) {
      // "10-A" é um fundo; a carta é "10-A (Trading Card)".
      const cls = hash === '10-A' ? 'item_class_3' : 'item_class_2';
      return ok(JSON.stringify({ data: { market_fee_app: Number(hash.split('-')[0]), tags: [
        { category: 'item_class', internal_name: cls }, { category: 'cardborder', internal_name: 'cardborder_0' }] } }));
    }
    const p = book[hash] || { '20-D': 25, '30-E': 90 }[hash] || 40;
    return ok(JSON.stringify({ data: { success: true, data: { rgCompactSellOrders: [p, 50], rgCompactBuyOrders: noBids.includes(hash) ? [] : [p - 2, 5], eCurrency: 7 } } }));
  };
  w.open = (u) => opened.push(u);
  w.GM_setValue = (k, v) => (store[k] = JSON.parse(JSON.stringify(v)));
  w.GM_getValue = (k) => store[k];
  w.GM_xmlhttpRequest = (o) => { if (o.url.includes('steamcardexchange')) { setReq.push(o); return o.onload(sets ? { status: 200, responseText: JSON.stringify({ data: sets }) } : { status: 500, responseText: '' }); } a_req.push(o); if (o.url.includes('githubusercontent')) return o.onload({ status: latest ? 200 : 500, responseText: `// @version      ${latest}` }); o.onload({ status: 200, responseText: JSON.stringify({ Success: true, Result: [
    { SteamIDText: '76561198000000002', TradeToken: 'x', Nickname: 'Fechado', MatchEverything: true, MatchableTypes: [5], TotalItemsCount: 9 },
    { SteamIDText: '76561198000000001', TradeToken: 'y', Nickname: 'Bom <b>', MatchEverything: true, MatchableTypes: [5], TotalItemsCount: 5 },
    { SteamIDText: '76561198000000003', TradeToken: 'z', Nickname: 'SemCartas', MatchEverything: true, MatchableTypes: [3], TotalItemsCount: 50 }] }) }); };
  w.setTimeout = ((orig) => (fn, ms) => orig(fn, ms >= 10000 ? ms : 0))(w.setTimeout.bind(w));
  w.eval(fs.readFileSync(FILE, 'utf8'));
  const until = async (fn) => {
    for (let i = 0; i < 300; i++) { const v = fn(); if (v) return v; await new Promise((r) => setTimeout(r, 5)); }
    throw new Error(`tempo esgotado: ${w.document.body.textContent.replace(/\s+/g, ' ').slice(-600)}`);
  };
  const d = w.document;
  await until(() => d.querySelector('#sbc_panel [data-tab]'));
  // A opção vem desmarcada; a maioria dos testes usa os sets prontos.
  if (ready) { const el = d.querySelector('input[name=sbc_ready]'); if (el && !el.disabled && !el.checked) { el.checked = true; el.dispatchEvent(new w.Event('change', { bubbles: true })); } }
  const text = () => d.querySelector('#sbc_panel').textContent.replace(/\s+/g, ' ');
  const pick = (sel, value) => { const el = d.querySelector(sel); if (value !== undefined) el.value = value; else el.checked = true; el.dispatchEvent(new w.Event('change', { bubbles: true })); };
  const click = (sel) => d.querySelector(sel).click();
  const uncheck = (sel) => { const el = d.querySelector(sel); el.checked = false; el.dispatchEvent(new w.Event('change', { bubbles: true })); };
  const calc = async () => { click(d.querySelector('[data-act=calc]') ? '[data-act=calc]' : '[data-act=refresh]'); await until(() => !d.querySelector('.sbc-busy')?.textContent); };
  return { posts, w, d, until, setReq, req: a_req, calls, opened, store, text, pick, click, uncheck, calc };
}

test('painel: usa o set pronto e compra só o mais barato', async () => {
  const a = await app();
  assert.match(a.text(), /161 XP 2 sets/);
  assert.ok(a.d.querySelector('#sbc_panel #sbc_counter_badge'), 'botão do relatório fica no painel');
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
  a.uncheck('input[name=sbc_ready]');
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

test('trocas: busca a pedido, monta a proposta e tira a carta da compra', async () => {
  const a = await app({ trade: true });
  await a.calc();
  assert.equal(a.req.length, 0, 'não baixa bots sem pedido');
  assert.match(a.text(), /repetidas podem virar até 1 carta/);
  // Registra cada mudança da tela: olhar de tempos em tempos perderia o momento.
  let during = false;
  new a.w.MutationObserver(() => { during ||= !!a.d.querySelector('[data-offer]') && /Procurando trocas: bot/.test(a.text()); })
    .observe(a.d.querySelector('#sbc_panel'), { childList: true, subtree: true, characterData: true });
  a.click('[data-act=trades]');
  for (let i = 0; i < 200 && !a.d.querySelector('[data-offer]'); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(a.req[0].anonymous, true, 'lista de bots vai sem cookies');
  assert.match(a.text(), /Bom <b>/);
  await settle();
  assert.ok(during, 'mostra a troca enquanto segue procurando');
  assert.match(a.text(), /Repetidas.*Nenhuma, fecha com as trocas/);
  assert.match(a.text(), /Economia com as trocas: R\$ 0,25/);
  a.click('[data-offer]');
  assert.deepEqual([...a.store.sbc_trade.give, ...a.store.sbc_trade.get], ['40-R', '40-S']);
  assert.match(a.opened[0], /tradeoffer\/new\/\?partner=39734273&token=y&sbc=/);
  const key = Object.keys(a.store).find((k) => k.startsWith('sbc_offers:'));
  assert.equal(a.store[key].length, 1);

  const again = await app({ trade: true, saved: { [key]: a.store[key] } });
  assert.match(again.text(), /Abrir de novo/, 'proposta aberta sobrevive ao recarregar');
  again.click('[data-drop]');
  assert.equal(again.store[key].length, 0);
});

test('proposta na Steam: carrega só as cartas da troca e nunca envia', async () => {
  const make = () => {
    const w = new JSDOM('<div id="your_slots"></div><div id="their_slots"></div>', { runScripts: 'outside-only' }).window;
    const user = (slot) => ({ cLoadsInFlight: 0, rgContexts: {}, OnLoadInventoryComplete(t) {
      this.cLoadsInFlight -= 1;
      const rg = t.responseJSON.rgInventory;
      this.rgContexts = { 753: { 6: { inventory: { rgInventory: rg, BuildInventoryDisplayElements() { Object.values(rg).forEach((x) => (x.element = { slot })); } } } } };
    } });
    Object.assign(w, { UserYou: user('your_slots'), UserThem: user('their_slots'), moved: 0, g_sessionID: 's',
      g_ulTradePartnerSteamID: '7', g_strInventoryLoadURL: 'https://x/eu/', g_strTradePartnerInventoryLoadURL: 'https://x/bot/' });
    w.MoveItemToTrade = (el) => { w.moved += 1; w.document.getElementById(el.slot).insertAdjacentHTML('beforeend', '<i class="has_item"></i>'); };
    w.ToggleReady = () => assert.fail('não pode confirmar');
    return w;
  };
  const inv = (names) => ({ success: true, more: false, rgInventory: Object.fromEntries(names.map((n, i) => [i + 1, { classid: n, instanceid: 0 }])),
    rgDescriptions: Object.fromEntries(names.map((n) => [`${n}_0`, { market_hash_name: n, tradable: 1 }])) });
  const run = (w, bot, token = 't') => s.fillTrade(w, { token: 't', at: 1000, give: ['40-R'], get: ['40-S'] }, token,
    { now: 1000, step: 1, fetchJson: async (u) => (u.startsWith('https://x/eu/') ? inv(['z', '40-R']) : bot()) });
  const good = make();
  assert.deepEqual(await run(good, () => inv(['40-S', 'y'])), { added: 1 });
  assert.equal(Object.keys(good.UserThem.rgContexts[753][6].inventory.rgInventory).length, 1);
  assert.equal(good.UserThem.cLoadsInFlight, 0);
  for (const [bot, msg] of [[() => inv(['y']), /Nada foi adicionado.*40-S/], [() => { throw new Error('timeout'); }, /não respondeu/]]) {
    const w = make();
    assert.match((await run(w, bot)).error, msg);
    assert.equal(w.moved, 0);
  }
  assert.match((await run(make(), () => inv([]), 'outro')).error, /venceu/);
});

test('preços: 1 unidade usa a menor venda da busca, sem outra consulta', async () => {
  const books = (a) => a.calls.filter((u) => u.includes('/orderbook')).map((u) => JSON.parse(new URL(u).searchParams.get('qp'))[1]);
  const a = await app({ search: { '10-A (Trading Card)': 45, '10-B (Trading Card)': 45, '20-D': 20, '30-E': 95 } });
  await a.calc();
  await new Promise((r) => setTimeout(r, 50));
  assert.match(a.text(), /Barato.*Total: R\$ 0,20/);
  assert.deepEqual(books(a), []);
  a.click('[data-open]');
  assert.match(a.text(), /menor venda R\$ 0,20/);
  assert.doesNotMatch(a.text(), /maior ordem/, 'não afirma o que não consultou');
  assert.match([...a.d.querySelectorAll('.sbc-chip')].map((c) => c.textContent).join('|'), /mais um por R\$ 0,90/);
  const hint = (mode) => a.d.querySelector(`input[name=sbc_mode][value=${mode}]`).closest('label').title;
  assert.match(hint('now'), /na hora, pelo menor preço à venda/);
  assert.match(hint('order'), /ordem de compra um centavo acima da maior/);
  // Para criar ordem, confirma antes de mostrar.
  a.pick('input[name=sbc_mode][value="order"]');
  await new Promise((r) => setTimeout(r, 80));
  assert.ok(books(a).includes('20-D'));
  assert.match(a.text(), /Total: R\$ 0,24/);
  a.pick('input[name=sbc_mode][value="now"]');
  a.click('[data-exclude]');
  await new Promise((r) => setTimeout(r, 80));
  assert.match(a.text(), /Total: R\$ 0,(80|90)/);
});

test('preços: jogo que ficou mais caro na confirmação é trocado por outro', async () => {
  const a = await app({ search: { '10-A (Trading Card)': 45, '10-B (Trading Card)': 45, '20-D': 95, '30-E': 5 } });
  a.pick('input[name=sbc_mode][value="order"]');
  await a.calc();
  await new Promise((r) => setTimeout(r, 80));
  assert.match(a.text(), /Pronto.*Total: R\$ 0,78/);
});

test('idioma: segue Steam ou navegador, e a escolha manda', () => {
  assert.equal(s.detectLang(undefined, 'pt-br', 'en-US'), 'pt');
  assert.equal(s.detectLang(undefined, 'en', 'pt-BR'), 'pt');
  assert.equal(s.detectLang(undefined, 'es', 'en-US'), 'en');
  assert.equal(s.detectLang('en', 'pt', 'pt-BR'), 'en');
});

test('painel em inglês não deixa texto em português e troca na hora', async () => {
  const a = await app({ trade: true, saved: { sbc_lang: undefined } });
  const leftovers = /[ãõçáéíóúâêô]|\b(sets? prontos?|cartas?|Faltam?|Jogo|bots consultados|Buscar|Abrir|remover|Saldo)\b/i;
  const clean = () => {
    const c = a.d.querySelector('#sbc_panel').cloneNode(true);
    c.querySelectorAll('style').forEach((e) => e.remove());
    return c.textContent.replace(/Barato|Repetidas|Pronto|Caro/g, '');
  };
  assert.match(a.text(), /Next level.*Trade duplicates/);
  assert.doesNotMatch(clean(), leftovers);
  a.uncheck('input[name=sbc_ready]');
  await a.calc();
  assert.match(a.text(), /New sets to complete/);
  assert.doesNotMatch(clean(), leftovers);
  a.click('[data-act=trades]');
  await new Promise((r) => setTimeout(r, 200));
  assert.match(a.text(), /Trades with bots/);
  assert.doesNotMatch(clean(), leftovers);
  a.click('[data-act=settings]');
  assert.match(a.text(), /My bots.*Ignored bots/);
  a.d.querySelectorAll('.sbc-settings label').forEach((l) => /Português/.test(l.textContent) && l.remove());
  assert.doesNotMatch(clean(), leftovers);
  a.click('[data-act=settings]');
  a.pick('input[name=sbc_lang][value=pt]');
  assert.match(a.text(), /Próximo nível.*Trocas com bots/);
  assert.match(a.d.querySelector('#sbc_counter_badge').textContent, /Exportar relatório/);
  assert.equal(a.store.sbc_lang, 'pt');
});

const settle = (ms = 150) => new Promise((r) => setTimeout(r, ms));

test('aba de trocas: funciona sem calcular nível nem preço de compra', async () => {
  const a = await app({ trade: true, saved: { sbc_tab: 'trades' } });
  assert.doesNotMatch(a.d.querySelector('#sbc_panel > div:last-child').textContent, /Nível desejado|XP|Calcular/);
  assert.match(a.text(), /Buscar nos bots do ASF STM/);
  assert.equal(a.req.length, 0, 'não busca sem pedido');
  a.click('[data-act=trades]');
  await settle();
  assert.match(a.text(), /Bom <b>.*Repetidas/);
  assert.equal(a.calls.filter((u) => u.includes('q=Search')).length, 0, 'não consulta preço dos jogos');
  assert.equal(a.d.querySelector('[data-act=buy]'), null);
  // A troca achada aqui não muda o plano de nível até a proposta ser aberta.
  a.click('[data-tab=level]');
  assert.equal(a.store.sbc_tab, 'level');
  assert.equal(a.d.querySelector('[data-offer]'), null);
  a.click('[data-tab=trades]');
  a.click('[data-offer]');
  assert.deepEqual([...a.store.sbc_trade.give, ...a.store.sbc_trade.get], ['40-R', '40-S']);
  a.click('[data-tab=level]');
  assert.match(a.text(), /Abrir de novo/);
});

test('aba de trocas: cálculo de nível continua restrito aos jogos dele e aceita recalcular com trocas', async () => {
  const a = await app({ trade: true });
  await a.calc();
  a.click('[data-act=trades]');
  await settle();
  assert.ok(a.d.querySelector('[data-offer]'));
  await a.calc();
  assert.doesNotMatch(a.text(), /Não foi possível consultar/);
  assert.ok(a.d.querySelector('[data-offer]'));
});

test('configurações: valor, bots ignorados e meus bots', async () => {
  const a = await app({ trade: true, saved: { sbc_tab: 'trades', sbc_ignored_bots: ['76561198000000001'] } });
  a.click('[data-act=trades]');
  await settle();
  assert.equal(a.d.querySelector('[data-offer]'), null);
  assert.match(a.text(), /Nenhuma troca encontrada/);
  a.click('[data-act=settings]');
  a.click('[data-release]');
  assert.equal(a.store.sbc_ignored_bots.length, 0);
  a.pick('.sbc-settings textarea', 'https://steamcommunity.com/tradeoffer/new/?partner=39734273&token=abc');
  a.click('[data-act=savebots]');
  assert.equal(a.store.sbc_my_bots.length, 1);
  a.pick('input[name=sbc_fair]');
  assert.equal(a.store.sbc_fair, true);
  a.click('[data-act=trades]');
  await settle();
  assert.ok(a.d.querySelector('[data-offer]'), 'mesmo valor dos dois lados continua');
});

test('configurações abrem em janela, fecham e guardam o rascunho', async () => {
  const a = await app();
  const box = () => a.d.querySelector('#sbc_panel dialog');
  assert.equal(box().open, false);
  a.click('[data-act=settings]');
  assert.equal(box().open, true);
  assert.match(box().textContent, /Configurações.*Clique em "ignorar bot"/s);
  box().querySelector('textarea').value = 'rascunho';
  a.click('[data-act=close]');
  assert.equal(box().open, false);
  a.click('[data-act=settings]');
  assert.equal(box().querySelector('textarea').value, 'rascunho');
  box().dispatchEvent(new a.w.Event('pointerdown', { bubbles: true }));
  assert.equal(box().open, false, 'clique fora fecha');
});

test('ignorar: pelo botão, por link e liberando um por um', async () => {
  const a = await app({ trade: true, saved: { sbc_tab: 'trades' } });
  const search = async () => { a.click('[data-act=trades]'); await settle(); };
  await search();
  a.click('[data-ignore]');
  assert.equal(a.d.querySelector('[data-offer]'), null);
  assert.deepEqual(JSON.parse(JSON.stringify(a.store.sbc_ignored_bots)), [{ id: '76561198000000001', name: 'Bom <b>' }]);
  a.click('[data-act=settings]');
  assert.equal(a.d.querySelector('.sbc-ignored a').textContent, 'Bom <b>');
  a.click('[data-release]');
  assert.equal(a.store.sbc_ignored_bots.length, 0);
  await search();
  assert.ok(a.d.querySelector('[data-offer]'), 'liberado volta a aparecer');
  a.d.querySelector('[data-field=ignored]').value = 'https://steamcommunity.com/id/alguem/\nhttps://steamcommunity.com/id/ninguem\nlixo';
  a.click('[data-act=addignored]');
  await settle();
  assert.equal(a.store.sbc_ignored_bots[0].id, '76561198000000001');
  assert.equal(a.d.querySelector('[data-offer]'), null, 'troca da pessoa ignorada sai da lista');
  assert.equal(a.d.querySelector('[data-field=ignored]').value, 'lixo\nninguem');
  assert.match(a.d.querySelector('dialog').textContent, /Ignorados: 1\. Não reconhecidos: 2/);
});

test('versão: avisa quando há uma mais nova e só consulta ao abrir a janela', async () => {
  const look = async (latest) => {
    const a = await app({ latest });
    assert.equal(a.req.length, 0);
    a.click('[data-act=settings]');
    await settle(20);
    assert.equal(a.req[0].anonymous, true);
    assert.equal(a.req[0].nocache, true, 'não usa a cópia do navegador');
    return a;
  };
  const current = require('../package.json').version;
  const old = await look('99.0.0');
  assert.match(old.d.querySelector('.sbc-version').textContent, new RegExp(`Versão ${current}\\. Versão 99\\.0\\.0 disponível`));
  assert.match(old.d.querySelector('.sbc-version a').href, /steam-badge-toolkit-trader\.user\.js$/);
  const same = await look(current);
  assert.match(same.d.querySelector('.sbc-version').textContent, /mais recente/);
  assert.equal(same.d.querySelector('[data-act=reload]'), null);
  same.click('[data-act=close]');
  same.click('[data-act=settings]');
  assert.equal(same.req.length, 2, 'consulta de novo a cada abertura');
  // A página simulada não navega: a tentativa de recarregar aparece como aviso.
  const reloaded = new Promise((r) => old.w._virtualConsole.once('jsdomError', (e) => r(e.message)));
  old.click('[data-act=reload]');
  assert.match(await reloaded, /navigation/i);
  assert.match((await look('')).d.querySelector('.sbc-version').textContent, /Não foi possível/);
  assert.deepEqual([s.isNewer('5.10.0', '5.9.9'), s.isNewer('5.4', '5.4.0'), s.isNewer('5.3.9', '5.4.0')], [true, false, false]);
});

test('análise: continua sozinha quando o preço confirmado encarece o plano', async () => {
  // Os 25 primeiros, em que falta 1 carta, parecem baratos, mas a confirmação mostra 0,90. No 26º, em que faltam 2, sai por 0,38.
  const ids = Array.from({ length: 23 }, (_, i) => 100 + i);
  const search = { '20-D': 95, '30-E': 95, '130-X': 20, '130-Y': 20 };
  const book = { '20-D': 95, '30-E': 95, '130-X': 20, '130-Y': 20 };
  ids.forEach((id) => { search[`${id}-Y`] = 20; book[`${id}-Y`] = 90; });
  const many = ids.map((id) => row(id, `Jogo ${id}`, 1, 2)).join('') + row(130, 'Escondido', 0, 2);
  const a = await app({ many, search, book });
  a.pick('input[name=sbc_mode][value="order"]');
  await a.calc();
  assert.match(a.text(), /Escondido/);
  assert.match(a.text(), /Total: R\$ 0,38/);
  assert.doesNotMatch(a.text(), /A análise parou/);
});

test('relatório: completos e parciais, em página, texto e planilha', async () => {
  const a = await app({ trade: true });
  await a.until(() => /Exportar/.test(a.d.querySelector('#sbc_counter_badge').textContent));
  assert.doesNotMatch(a.d.querySelector('.sbc-head').textContent, /completo/, 'a contagem fica só no painel');
  let html = '';
  a.w.URL.createObjectURL = (b) => { html = b.html; return 'blob:x'; };
  a.w.Blob = class { constructor(p) { this.html = p[0]; } };
  a.click('#sbc_counter_badge button');
  await a.until(() => a.opened.length);
  assert.match(a.d.querySelector('#sbc_counter_badge').textContent, /Exportar relatório/);

  const out = new JSDOM(html, { runScripts: 'dangerously' }).window;
  const lists = [...out.document.querySelectorAll('.list')].map((l) => l.textContent.replace(/\s+/g, ' '));
  assert.match(lists[0], /Pronto.*1 set/);
  assert.match(lists[1], /Barato.*D.*falta 1 carta.*Repetidas.*S.*falta 1 carta/);
  assert.doesNotMatch(lists.join(), /Caro/, 'sem nenhuma carta, fica de fora');
  out.document.querySelectorAll('.list')[1].querySelector('.clickable').click();
  assert.match(out.document.querySelector('#modalBody').textContent.replace(/\s+/g, ' '), /0 set completo.*Falta 1 carta para completar o próximo set \(1°\)/);
});
test('relatório: texto e planilha tratam falha de leitura e nome que parece fórmula', () => {
  const cards = [{ name: '=1+1', qty: 0, neededForNext: 1, surplus: 0 }, { name: 'B "x"', qty: 2, neededForNext: 0, surplus: 2 }];
  const rows = [{ id: '1', name: 'Um', pageUrl: 'u1', owned: 1, missing: 1 }, { id: '2', name: 'Dois', pageUrl: 'u2', owned: 1, missing: 4 }, { id: '3', name: 'Zero', pageUrl: 'u3', owned: 0, missing: 5 }];
  const report = s.reportItems(rows, new Map([['1', { name: 'Um', pageUrl: 'u1', sets: 0, cards }]]));
  assert.deepEqual([report.complete.length, report.partial.map((d) => [d.name, d.missing])], [0, [['Um', 1], ['Dois', 4]]]);
  const text = s.reportText(report, 'eu', 'hoje');
  assert.match(text, /^Um: falta 1 carta  $/m);
  assert.match(text, /^Um - =1\+1 \(1\)  $/m);
  assert.match(text, /^Dois: faltam 4 cartas  $/m);
  const csv = s.reportCsv(report);
  assert.ok(csv.startsWith('\ufeff'));
  assert.match(csv, /"'=1\+1"/);
  assert.match(csv, /"B ""x"""/);
  assert.equal(csv.split('\r\n').length, 4);
});

test('proposta concluída sai da lista ao abrir a página, sem precisar calcular', async () => {
  const swap = (give, get) => ({ id: 'v', status: 'sent', from: 'level', at: Date.now(), botId: '76561198000000001', botName: 'Violino', token: 'y',
    before: { [`40|${get}`]: 0 }, swaps: [{ badgeId: '40', badgeName: 'Repetidas', give: { index: give, name: 'a', img: '', hash: 'a' }, get: { index: get, name: 'b', img: '', hash: 'b' } }] });
  const open = async (o) => {
    const a = await app({ trade: true, saved: { 'sbc_offers:/id/eu/': [o] } });
    await a.until(() => a.calls.some((u) => u.includes('ajaxgetbadgeinfo/40')));
    await settle(60);
    return a;
  };
  const done = await open(swap(1, 0)); // a carta oferecida (S) já não está no inventário
  assert.doesNotMatch(done.text(), /Violino/);
  assert.equal(done.store['sbc_offers:/id/eu/'].length, 0);
  assert.match((await open(swap(0, 1))).text(), /Violino/, 'a pendente continua');
});

test('resumo das repetidas: separa as sem uso, inclui a insígnia no máximo e copia a lista', async () => {
  const a = await app({ trade: true, inventory: [[50, 'No máximo'], [40, 'Repetidas']], orders: [['20-D', 30], ['40-S', 12]], saved: { sbc_tab: 'trades' } });
  let copied = '';
  Object.defineProperty(a.w.navigator, 'clipboard', { value: { writeText: async (v) => { copied = v; } } });
  a.click('[data-act=summary]');
  await a.until(() => a.d.querySelector('.sbc-summary'));
  assert.match(a.text(), /Ainda ajudam a subir insígnia: 2 cartas em 1 jogo .*Repetidas - R \(2\) 0 de 5 falta 1 carta para o próximo set, já com ordem aberta/);
  assert.match(a.text(), /Sem uso nas suas insígnias: 2 cartas em 1 jogo .*No máximo - Z \(2\) 5 de 5 insígnia no nível máximo/);
  assert.equal(a.d.querySelector('[data-act=summary]'), null);
  assert.equal(a.req.length, 0, 'não consulta bots');
  assert.equal(a.calls.filter((u) => u.includes('/ajaxgetbadgeinfo/40')).length, 1, 'não lê de novo o que já está na lista');
  a.click('[data-copy=unused]');
  await a.until(() => /Lista copiada/.test(a.text()));
  assert.equal(copied, 'No máximo - Z (2)');
});

test('resumo das repetidas: avisa quando o inventário não carrega e deixa tentar de novo', async () => {
  const a = await app({ trade: true, inventory: null, saved: { sbc_tab: 'trades' } });
  a.click('[data-act=summary]');
  await a.until(() => a.d.querySelector('.sbc-summary'));
  assert.match(a.text(), /A leitura não terminou/);
  assert.match(a.text(), /Repetidas - R \(2\)/);
  assert.ok(a.d.querySelector('[data-act=summary]'));
});

test('ordem aberta: sai da compra, dá para comprar mesmo assim e voltar atrás', async () => {
  const a = await app({ orders: [['99-X', 5], ['20-D', 23]] }); // duas páginas
  await a.calc();
  assert.match(a.text(), /Nenhuma, depende da ordem aberta.*Com ordem aberta: D x1 \(R\$ 0,23\)/);
  assert.match(a.text(), /Total: R\$ 0,00Em ordens abertas: R\$ 0,23/);
  assert.match(a.d.querySelectorAll('.sbc-chip')[1].textContent, /Falta 1 carta \(1 com ordem aberta\)/);
  assert.equal(a.d.querySelector('[data-act=buy]'), null);
  a.click('[data-anyway="20"]');
  assert.match(a.text(), /Total: R\$ 0,25/);
  assert.match(a.text(), /Você já tem ordem aberta para D\. Cancele-a/);
  a.click('[data-act=wait]');
  assert.match(a.text(), /Total: R\$ 0,00/);
});

test('ordens que não carregam: o cálculo segue e o painel avisa', async () => {
  const a = await app({ orders: null });
  await a.calc();
  assert.match(a.text(), /Não foi possível ler as suas ordens de compra abertas/);
  assert.match(a.text(), /Total: R\$ 0,25/);
});

test('troca por carta com ordem aberta lembra de cancelar a ordem', async () => {
  const a = await app({ trade: true, orders: [['40-S', 12]], saved: { sbc_tab: 'trades' } });
  a.click('[data-act=trades]');
  await a.until(() => a.d.querySelector('[data-offer]'));
  assert.match(a.text(), /Você tem ordem aberta para S\. Se a troca der certo, cancele a ordem/);
});

test('relatório inclui as cartas sem uso da insígnia no máximo', () => {
  const b = { id: '5', name: 'Máx', pageUrl: 'u', level: 5, foil: false, event: false, sets: 0, cards: [{ name: 'Z', qty: 2, neededForNext: 0, surplus: 2 }] };
  const report = s.reportItems([], new Map(), new Map([['5', b]]));
  assert.match(s.reportText(report, 'eu', 'hoje'), /Cartas sem uso nas suas insígnias \(2\)\n\nMáx - Z \(2\)  \n/);
  assert.match(s.reportCsv(report), /"Máx";"nível máximo";"0";"Z";"2";"0";"2";"2";"u"/);
});

test('a busca segue depois da primeira troca e mostra outra opção para a mesma carta', async () => {
  for (const tab of ['trades', 'level']) {
    const a = await app({ trade: true, second: true, saved: { sbc_tab: tab } });
    if (tab === 'level') await a.calc();
    a.click('[data-act=trades]');
    await settle();
    assert.equal(a.d.querySelectorAll('[data-offer]').length, 2, tab);
    assert.match(a.text(), /Outras opções para as mesmas cartas/);
    if (tab === 'level') assert.match(a.text(), /Economia com as trocas: R\$ 0,25/, 'a opção não conta em dobro');
    else assert.match(a.text(), /Trocas na lista1/);
    // Abrir a opção tira da lista a que disputa a mesma carta.
    const [first, option] = [...a.d.querySelectorAll('[data-offer]')];
    option.click();
    assert.equal(a.d.querySelectorAll('[data-offer]').length, 1);
    assert.match(a.text(), /Abrir de novo/);
    assert.ok(!a.d.querySelector(`[data-offer="${first.dataset.offer}"]`));
  }
});

test('remover a troca principal promove a outra opção', async () => {
  const a = await app({ trade: true, second: true, saved: { sbc_tab: 'trades' } });
  a.click('[data-act=trades]');
  await settle();
  a.click('[data-drop]');
  assert.equal(a.d.querySelectorAll('[data-offer]').length, 1);
  assert.doesNotMatch(a.text(), /Outras opções/);
  assert.match(a.text(), /Trocas na lista1/);
});

test('abrir uma troca com a busca em andamento não traz de volta a mesma carta', async () => {
  const a = await app({ trade: true, second: true, saved: { sbc_tab: 'trades' } });
  a.click('[data-act=trades]');
  await a.until(() => a.d.querySelector('[data-offer]'));
  a.click('[data-offer]');
  await settle();
  assert.equal(a.d.querySelectorAll('[data-offer]').length, 1);
  assert.match(a.text(), /Abrir de novo/);
});

test('vender: nada vem marcado, preço e quantidade mudam, e a venda abre preenchida na Steam', async () => {
  const a = await app({ trade: true, inventory: [[50, 'No máximo', '50-Z', 2], [40, 'Repetidas', '40-R', 3]], saved: { sbc_tab: 'trades' } });
  a.click('[data-act=summary]');
  await a.until(() => a.d.querySelector('.sbc-summary'));
  a.click('[data-sell=unused]');
  await a.until(() => a.d.querySelector('[data-sellon]'));
  assert.equal(a.d.querySelectorAll('[data-sellon]').length, 1);
  assert.match(a.text(), /No máximo - Z/);
  assert.equal(a.d.querySelector('[data-act=sell]').disabled, true, 'nada marcado');
  assert.equal(a.d.querySelector('[data-sellqty]').value, '2');
  assert.equal(a.d.querySelector('[data-sellprice]').value, '0,40');
  a.d.querySelector('[data-sellon]').checked = true;
  a.pick('[data-sellon]');
  assert.match(a.text(), /2 cartas, você recebe R\$ 0,56/);
  a.pick('input[name=sbc_sellmode][value=quick]');
  assert.equal(a.d.querySelector('[data-sellprice]').value, '0,38');
  a.pick('[data-sellqty]', '9');
  assert.equal(a.d.querySelector('[data-sellqty]').value, '2', 'não passa do que sobra');
  a.pick('[data-sellqty]', '1');
  a.pick('[data-sellprice]', '0,05');
  assert.equal(a.d.querySelector('[data-sellprice]').value, '0,18', 'menor preço que a Steam aceita');
  a.pick('[data-sellprice]', '1,00');
  assert.match(a.text(), /1 carta, você recebe R\$ 0,86/);
  assert.equal(a.opened.length, 0);
  a.click('[data-act=sell]');
  assert.match(a.opened[0], /market\/multisell\?appid=753&contextid=6&items%5B%5D=50-Z&qty%5B%5D=1&sbc=/);
  assert.equal(JSON.stringify(a.store.sbc_selling.items), JSON.stringify({ '50-Z': { qty: 1, price: 100 } }));
  a.click('[data-act=closesell]');
  assert.match(a.text(), /Copiar lista/);
  a.click('[data-sell=useful]');
  await a.until(() => a.d.querySelector('[data-sellon]'));
  assert.match(a.text(), /ainda podem virar cartas que faltam/);
});

test('vender: carta que o Mercado não aceita ou prometida em proposta fica de fora', async () => {
  const offer = { id: 'v', status: 'sent', from: 'trades', at: Date.now(), botId: '1', botName: 'B', token: 'y', before: { '40|1': 0 }, levels: { 40: 0 },
    swaps: [{ badgeId: '40', badgeName: 'Repetidas', give: { index: 0, name: 'R', img: '', hash: '40-R' }, get: { index: 1, name: 'S', img: '', hash: '40-S' } }] };
  const a = await app({ trade: true, inventory: [[50, 'No máximo'], [40, 'Repetidas', '40-R', 3]], saved: { sbc_tab: 'trades', 'sbc_offers:/id/eu/': [offer] } });
  a.click('[data-act=summary]');
  await a.until(() => a.d.querySelector('.sbc-summary'));
  a.click('[data-sell=unused]');
  await a.until(() => a.d.querySelector('.sbc-sell'));
  assert.match(a.text(), /Nenhuma carta deste grupo pode ser vendida agora/);
  assert.match(a.text(), /Ficaram de fora 2 carta/);
});

const SETS = [[['900', 'De fora &amp; barato'], 2, '$0.10', 1, 1], [['901', 'Sem todas as cartas'], 2, '$0.05', 1, 0], [['30', 'Caro'], 1, '$0.40', 1, 1], [['20', 'Barato'], 2, '$0.20', 1, 1]];

test('jogos de fora da lista entram quando são mais baratos, e a opção desliga', async () => {
  const a = await app({ sets: SETS, book: { '900-F': 5, '900-G': 6 } });
  assert.equal(a.setReq.length, 0, 'não baixa a lista sem pedido');
  a.uncheck('input[name=sbc_ready]');
  await a.calc();
  assert.equal(a.setReq.length, 1);
  assert.equal(a.setReq[0].anonymous, true, 'a lista vai sem cookies');
  const table = () => a.d.querySelector('#sbc_panel table').textContent.replace(/\s+/g, ' ');
  assert.match(table(), /De fora & barato\s*fora da sua lista 2/);
  assert.match(a.text(), /Total: R\$ 0,22/);
  assert.doesNotMatch(table(), /Sem todas/);
  assert.match(a.text(), /fora da sua lista comparados: 1\./);
  a.click('[data-act=buy]');
  assert.equal(JSON.stringify(a.store.sbc_pending.items), JSON.stringify({ '900-F': { qty: 2, price: 5 }, '900-G': { qty: 2, price: 6 } }));

  a.click('[data-act=settings]');
  const box = a.d.querySelector('input[name=sbc_others]');
  assert.equal(box.checked, true);
  box.checked = false;
  box.dispatchEvent(new a.w.Event('change', { bubbles: true }));
  assert.equal(a.store.sbc_others, false);
  await a.calc();
  assert.doesNotMatch(table(), /De fora/);
  assert.match(a.text(), /Total: R\$ 1,05/);
  assert.equal(a.setReq.length, 1, 'a lista fica guardada');
});

test('sem a lista de preços, o cálculo segue com as insígnias da pessoa', async () => {
  const a = await app();
  await a.calc();
  assert.match(a.text(), /Total: R\$ 0,25/);
  assert.match(a.text(), /Não foi possível ler a lista de preços do Steam Card Exchange/);
});

const AUTO = { sbc_auto: undefined };
const calm = (a) => a.until(() => !a.d.querySelector('.sbc-busy')?.textContent);

test('ao abrir: calcula sozinho e libera a compra em um clique', async () => {
  const a = await app({ saved: AUTO, ready: false });
  await a.until(() => a.d.querySelector('[data-act=reveal]') && a.store.sbc_prices);
  assert.match(a.d.querySelector('[data-act=reveal]').textContent, /^Ver preços$/);
  assert.equal(a.d.querySelector('[data-act=buy]'), null);
  assert.doesNotMatch(a.text(), /Buscando|Total/, 'a busca não mexe na tela');
  assert.doesNotMatch([...a.d.querySelectorAll('.sbc-chip')].map((c) => c.textContent).join(), /R\$/);
  a.click('[data-act=reveal]');
  await a.until(() => a.d.querySelector('[data-act=buy]'));
  await calm(a);
  assert.match(a.d.querySelector('[data-act=buy]').textContent, /^Comprar cartas: R\$ 1,05$/);
  assert.equal(a.opened.length, 0, 'não abre a compra sozinho');
  a.click('[data-act=buy]');
  assert.equal(a.opened.length, 1);
  const prices = (x) => x.calls.filter((u) => u.includes('/market/orderbook')).length;
  assert.ok(prices(a) > 0);
  const again = await app({ saved: { ...AUTO, sbc_prices: a.store.sbc_prices }, ready: false });
  again.click('[data-act=reveal]');
  await again.until(() => again.d.querySelector('[data-act=buy]'));
  await calm(again);
  assert.ok(prices(again) < prices(a), 'aproveita os preços lidos há pouco');
  assert.ok(again.calls.some((u) => u.includes('/gamecards/20/')), 'as cartas são relidas');
});

test('ao abrir: não calcula na aba de trocas nem logo após um limite', async () => {
  for (const opts of [{ saved: { ...AUTO, sbc_tab: 'trades' } }, { saved: { ...AUTO, sbc_blocked: Date.now() } }]) {
    const a = await app({ ...opts, ready: false });
    await new Promise((r) => setTimeout(r, 40));
    assert.equal(a.calls.filter((u) => u.includes('/market/')).length, 0);
  }
});

test('cálculo automático cede a vez: trocar de aba e mudar o nível funcionam na hora', async () => {
  const many = Array.from({ length: 60 }, (_, i) => row(100 + i, `J${i}`, i < 30 ? 1 : 0, 2)).join('');
  const a = await app({ saved: AUTO, many });
  assert.ok(a.d.querySelector('[data-act=reveal]'));
  assert.equal(a.d.querySelector('[data-tab=trades]').disabled, false);
  a.pick('[data-act=target]', '78');
  await a.until(() => a.d.querySelector('[data-act=calc]')?.disabled === false && a.d.querySelector('[data-act=target]').value === '78');
  assert.equal(a.d.querySelector('[data-act=buy]'), null, 'o plano antigo não vale para o novo nível');
  await a.calc();
  assert.match(a.d.querySelector('[data-act=buy]').textContent, /Comprar cartas/);

  const b = await app({ saved: AUTO, many });
  b.click('[data-tab=trades]');
  await b.until(() => b.store.sbc_tab === 'trades');
  assert.match(b.text(), /Buscar nos bots do ASF STM/);
});

test('compra liberada antes do fim abre o plano mostrado e encerra a busca', async () => {
  // Os primeiros jogos são caros, e o preço baixo de uma carta mantém a busca aberta.
  const many = Array.from({ length: 60 }, (_, i) => row(100 + i, `J${i}`, i < 30 ? 1 : 0, 2)).join('');
  const a = await app({ saved: AUTO, many, book: { '20-D': 95, '30-E': 97, '100-Y': 10, '101-Y': 90 }, ready: false });
  a.click('[data-act=reveal]');
  assert.match(a.text(), /Buscando os melhores preços/);
  const el = await a.until(() => a.d.querySelector('[data-act=buy]'));
  assert.match(el.textContent, /^Comprar cartas: até R\$ /, 'deixa claro que o valor ainda pode cair');
  assert.ok(el.querySelector('.sbc-spin'));
  const total = el.textContent.match(/R\$ ([\d,]+)/)[1];
  el.click();
  assert.equal(a.opened.length, 1);
  const cents = Object.values(a.store.sbc_pending.items).reduce((s2, i) => s2 + i.qty * i.price, 0);
  assert.equal((cents / 100).toFixed(2).replace('.', ','), total);
  await calm(a);
});

test('saldo com valor pendente: aparece uma vez e não contamina os outros valores', async () => {
  for (const wallet of ['R$ 42,66<br><span>Pendente: R$ 7,43</span>', 'R$ 42,66<span>Pendente: R$ 7,43</span>']) {
    const a = await app({ wallet });
    await a.calc();
    assert.equal(a.text().match(/Pendente/g).length, 1);
    assert.match(a.text(), /Total: R\$ 0,25\s*Saldo: R\$ 42,66\s*Pendente: R\$ 7,43/);
    assert.doesNotMatch(a.d.querySelector('[data-act=buy]').textContent, /Pendente/);
  }
});

test('compra: até 100 cartas diferentes vão em um link só', () => {
  const items = (n) => Array.from({ length: n }, (_, i) => ({ hash: `1-${i}`, qty: 1 }));
  assert.equal(s.buildMultibuyUrls(items(100), 't').length, 1);
  assert.equal(s.buildMultibuyUrls(items(101), 't').length, 2);
});

test('página de compra com falha da Steam: tenta de novo até 3 vezes', async () => {
  const open = async (tries) => {
    const { window: w } = new JSDOM('<div id="mainContents"><h3>Erro</h3></div>', { url: 'https://steamcommunity.com/market/multibuy?sbc=tk', runScripts: 'outside-only', virtualConsole: new (require('jsdom').VirtualConsole)() });
    w.GM_getValue = (k) => ({ sbc_lang: 'pt' })[k];
    w.GM_setValue = () => {};
    if (tries) w.sessionStorage.setItem('sbc_retry_tk', tries);
    w.setTimeout = ((orig) => (fn) => orig(fn, 0))(w.setTimeout.bind(w));
    w.eval(fs.readFileSync(FILE, 'utf8'));
    await new Promise((r) => setTimeout(r, 40));
    return [w.document.body.textContent, w.sessionStorage.getItem('sbc_retry_tk')];
  };
  const [first, count] = await open(0);
  assert.match(first, /Tentando de novo \(1 de 3\)/);
  assert.equal(count, '1');
  const [last, same] = await open(3);
  assert.match(last, /Espere um pouco e recarregue/);
  assert.equal(same, '3');
});

test('botão único: ver preços vira comprar, e atualizar consulta a Steam de novo', async () => {
  const a = await app();
  const books = (x) => x.calls.filter((u) => u.includes('/orderbook'));
  const labels = () => [...a.d.querySelectorAll('.sbc-go button')].map((b) => b.textContent);
  assert.deepEqual(labels(), ['Ver preços']);
  await a.calc();
  assert.equal(labels().length, 1);
  assert.match(labels()[0], /^Comprar cartas: R\$ /);
  assert.equal(a.d.querySelector('.sbc-spin'), null, 'valor final não gira');
  const total = labels()[0];
  const before = books(a).length;
  a.click('[data-act=refresh]');
  await a.until(() => !a.d.querySelector('.sbc-busy').textContent);
  assert.ok(books(a).length > before, 'não reaproveita os preços guardados');
  assert.deepEqual(labels(), [total]);
  a.pick('input[name=sbc_mode][value=order]');
  await a.until(() => /^Fazer ofertas: R\$ /.test(labels()[0]));
  a.click('[data-act=up]');
  assert.deepEqual(labels(), ['Ver preços']);
});

const down = () => ({ ok: false, status: 500, text: async () => '' });
const readsBadge = (url, id) => new RegExp(`/(gamecards|ajaxgetbadgeinfo)/${id}(/|$)`).test(url.pathname);

test('insígnia que não carrega é avisada, e tentar de novo refaz a conta', async () => {
  let broken = true;
  const a = await app({ fail: (url) => broken && readsBadge(url, 20) && down() });
  await a.calc();
  assert.match(a.text(), /Total: R\$ 0,80/);
  assert.match(a.text(), /Não foi possível ler 1 insígnia sua, que ficou fora do cálculo: Barato\./);
  assert.doesNotMatch(a.text(), /insígnias incompletas foram/);
  broken = false;
  a.click('.sbc-warn [data-act=more]');
  await a.until(() => /Total: R\$ 0,25/.test(a.text()));
  assert.doesNotMatch(a.text(), /ficou fora do cálculo/);
  assert.match(a.text(), /Todas as 2 insígnias incompletas foram analisadas/);
});

test('set pronto que não carregou ao abrir é lido de novo no cálculo', async () => {
  let broken = true;
  const a = await app({ fail: (url) => broken && readsBadge(url, 10) && down() });
  assert.match(a.text(), /Você já tem0 prontos/);
  await a.calc();
  assert.match(a.text(), /ficou fora do cálculo: Pronto\./);
  broken = false;
  await a.calc();
  a.pick('input[name=sbc_ready]');
  await a.calc();
  assert.match(a.text(), /prontos usados: 1 de 1/);
  assert.doesNotMatch(a.text(), /ficou fora do cálculo/);
});

test('sessão expirada tem aviso próprio, na tela de entrada ou na página de visitante', async () => {
  for (const answer of [{ url: 'https://steamcommunity.com/login/home/', html: '<form></form>' }, { url: '', html: '<script>g_steamID = false;</script>' }]) {
    const a = await app({ fail: (url) => readsBadge(url, 20) && { ok: true, status: 200, url: answer.url, text: async () => answer.html } });
    await a.calc();
    assert.match(a.text(), /sessão na Steam expirou/);
    assert.equal(a.d.querySelector('[data-act=buy]'), null);
  }
});

test('preço que não carrega aparece no aviso, em vez de o jogo sumir', async () => {
  const a = await app({ fail: (url) => url.pathname.endsWith('/orderbook') && url.search.includes('20-D') && down() });
  await a.calc();
  assert.match(a.text(), /não confirmadas no Mercado: Barato\./);
  const b = await app({ search: { '20-D': 25, '30-E': 90 }, fail: (url) => url.pathname.endsWith('/orderbook') && url.search.includes('20-D') && down() });
  b.pick('input[name=sbc_mode][value=order]');
  await b.calc();
  assert.match(b.text(), /não confirmadas no Mercado: Barato\./);
});

test('lista de insígnias incompleta e jogo de fora sem leitura são avisados', async () => {
  const a = await app({ sets: SETS, fail: (url) => (url.pathname.endsWith('/badges/') || readsBadge(url, 900)) && down() });
  a.uncheck('input[name=sbc_ready]');
  await a.calc();
  assert.match(a.text(), /Parte da sua lista de insígnias não carregou/);
  assert.match(a.text(), /comparados: \d+\. Não lidos por falha: 1\./);
  assert.doesNotMatch(a.text(), /insígnias incompletas foram/);
});

test('aba de trocas avisa a insígnia que não foi lida', async () => {
  const a = await app({ trade: true, fail: (url) => readsBadge(url, 20) && down() });
  a.click('[data-tab=trades]');
  a.click('[data-act=trades]');
  await a.until(() => !a.d.querySelector('[data-tab=level]').disabled);
  assert.match(a.text(), /não foram lidas e ficaram de fora: 1\./);
});

test('cálculo automático cede a vez também ao reler um set pronto', async () => {
  let reads = 0;
  let release;
  const wait = new Promise((r) => (release = r));
  // Falha ao abrir a página (duas consultas) e fica pendente na releitura do cálculo.
  const a = await app({ saved: AUTO, fail: (url) => readsBadge(url, 10) && (++reads > 2 ? wait.then(down) : down()) });
  await a.until(() => reads > 2);
  a.click('[data-tab=trades]');
  release();
  await a.until(() => a.store.sbc_tab === 'trades');
  assert.equal(a.calls.filter((u) => u.includes('/market/')).length, 0, 'não segue com o cálculo');
});

test('set pronto lido só na segunda vez e que já basta: mostra o aviso sem pedir clique', async () => {
  let reads = 0;
  const a = await app({ xp: '33,539', saved: AUTO, fail: (url) => readsBadge(url, 10) && ++reads <= 2 && down() });
  await a.until(() => /não precisa comprar cartas: crafte 1/.test(a.text()));
});

test('lista de insígnias: conta as cartas pelo texto, porque a Steam mostra só 5 miniaturas', () => {
  const read = (info, owned = 4) => s.parseBadgeRows(doc(row(10, 'Rain World', owned, 5).replace(/<\/div>$/, `<div class="badge_progress_info">${info}</div></div>`)))[0];
  for (const info of ['8 of 15 cards collected', '8 de 15 cartas colecionadas', '15 枚中 8 枚のカードを獲得', '카드 15장 중 8장 수집']) {
    const b = read(info);
    assert.deepEqual([b.owned, b.missing, b.ready], [8, 7, false], info);
  }
  assert.deepEqual([read('3 of 6 cards collected for next level').missing, read('Ready', 5).ready, read('').missing], [3, true, 1]);
});

test('preços: vários jogos por consulta, cada carta no seu jogo', async () => {
  const many = Array.from({ length: 20 }, (_, i) => row(100 + i, `J${i}`, 1, 2)).join('');
  const search = { '10-A (Trading Card)': 45, '10-B (Trading Card)': 45, '20-D': 95, '30-E': 97 };
  for (let i = 0; i < 20; i++) search[`${100 + i}-Y`] = i === 13 ? 7 : 80;
  const games = (a) => a.calls.filter((u) => u.includes('q=Search')).map((u) => JSON.parse(new URL(u).searchParams.get('qp'))[0]);

  const a = await app({ many, search, book: { '113-Y': 7 } });
  await a.calc();
  assert.match(a.text(), /J13/, 'o mais barato entra no plano');
  assert.match(a.text(), /Total: R\$ 0,07/);
  assert.ok(games(a).some((q) => q.filters.Game.length === 10));
  assert.ok(games(a).every((q) => q.count === 100 && q.filters.Game.length <= 10));

  // Se a Steam recusar o grupo, os jogos são consultados um por um e o resultado é o mesmo.
  const b = await app({ many, search, book: { '113-Y': 7 }, fail: (url) => url.searchParams.get('q') === 'Search' &&
    JSON.parse(url.searchParams.get('qp'))[0].filters.Game.length > 1 && { ok: false, status: 500, text: async () => '' } });
  await b.calc();
  assert.match(b.text(), /Total: R\$ 0,07/);
  assert.ok(games(b).some((q) => q.filters.Game.length === 1));
});

test('busca: lê só as insígnias que podem compensar e não consulta carta sem anúncio', async () => {
  const many = Array.from({ length: 60 }, (_, i) => row(100 + i, `J${i}`, i < 30 ? 1 : 0, 2)).join('');
  const search = { '10-A (Trading Card)': 45, '10-B (Trading Card)': 45, '20-D': 95, '30-E': 97 };
  // O mais barato é um dos últimos; o J5 parece barato, mas falta anúncio de uma carta.
  for (let i = 0; i < 60; i++) Object.assign(search, { [`${100 + i}-X`]: 60, [`${100 + i}-Y`]: 80 });
  Object.assign(search, { '157-X': 3, '157-Y': 4, '105-X': 1 });
  delete search['105-Y'];
  const a = await app({ many, search });
  await a.calc();
  assert.match(a.text(), /J57/);
  assert.match(a.text(), /Total: R\$ 0,07/);
  const reads = new Set(a.calls.map((u) => u.match(/\/gamecards\/(1\d\d)\//)?.[1]).filter(Boolean));
  assert.ok(reads.has('157'));
  assert.ok(reads.size <= 18, `leu ${reads.size} insígnias`);
  assert.equal(a.calls.filter((u) => u.includes('orderbook') && u.includes('105-Y')).length, 0);
  assert.match(a.text(), /insígnias incompletas foram consideradas/);
});

test('reabrir a página: carta com preço guardado continua no cálculo', async () => {
  const search = { '10-A (Trading Card)': 45, '10-B (Trading Card)': 45, '20-D': 25, '30-E': 90 };
  const a = await app({ search, book: search });
  await a.calc();
  assert.match(a.text(), /Total: R\$ 0,25/);
  const saved = a.store.sbc_prices;
  assert.ok(saved.games.length);
  // A carta mais barata já tinha sido conferida nos últimos minutos.
  saved.cards = [['20-D', { at: Date.now(), book: { sell: [[25, 50]], buy: [[23, 5]], currency: 7 } }]];
  const b = await app({ search, book: search, saved: { sbc_prices: saved } });
  await b.calc();
  assert.match(b.text(), /Barato/);
  assert.match(b.text(), /Total: R\$ 0,25/);
});

test('vários níveis: não confere ofertas de um plano provisório', async () => {
  // Falta 1 carta barata em cada jogo; um segundo set pediria também a carta cara.
  const many = Array.from({ length: 60 }, (_, i) => row(100 + i, `J${i}`, 1, 2)).join('');
  const search = { '10-A (Trading Card)': 900, '10-B (Trading Card)': 900, '20-D': 900, '30-E': 900 };
  for (let i = 0; i < 60; i++) Object.assign(search, { [`${100 + i}-X`]: 200, [`${100 + i}-Y`]: 30 + i });
  const a = await app({ many, search, book: search, owned: 160, ready: false });
  a.pick('[data-act=target]', '82');
  await a.calc();
  const sets = Number(a.text().match(/novos a completar: (\d+)/)[1]);
  assert.ok(sets > 25 && sets <= 60, `${sets} sets`);
  const total = Array.from({ length: sets }, (_, i) => 30 + i).reduce((x, y) => x + y, 0);
  assert.ok(a.text().includes(`Total: R$ ${(total / 100).toFixed(2).replace('.', ',')}`), a.text().slice(0, 600));
  assert.equal(a.calls.filter((u) => u.includes('orderbook')).length, 0);
});

test('sets prontos: a opção vem desmarcada e os sets não entram na conta', async () => {
  const a = await app({ ready: false });
  assert.equal(a.d.querySelector('input[name=sbc_ready]').checked, false);
  await a.calc();
  assert.match(a.text(), /prontos usados: 0 de 1.*novos a completar: 2/);
});

test('valor em reais: mostra até que nível dá, sem passar do valor', async () => {
  const many = Array.from({ length: 60 }, (_, i) => row(100 + i, `J${i}`, 1, 2)).join('');
  const search = { '10-A (Trading Card)': 900, '10-B (Trading Card)': 900, '20-D': 900, '30-E': 900 };
  for (let i = 0; i < 60; i++) Object.assign(search, { [`${100 + i}-X`]: 200, [`${100 + i}-Y`]: 30 });
  const a = await app({ many, search, book: search, owned: 160, ready: false });
  // XP 33.439: 2 sets para o 77, 10 para o 78 e 18 para o 79, a R$ 0,30 cada.
  a.pick('[data-act=budgetvalue]', '4,00');
  a.click('[data-act=budget]');
  await a.until(() => /você chega ao nível/.test(a.text()));
  assert.match(a.text(), /Com R\$ 4,00 você chega ao nível 78, gastando R\$ 3,00\. Para o nível 79: R\$ 5,40\./);
  assert.equal(a.d.querySelector('[data-act=target]').value, '78');
  assert.match(a.d.querySelector('[data-act=buy]').textContent, /R\$ 3,00/);
  a.click('[data-act=up]');
  assert.doesNotMatch(a.text(), /você chega ao nível/, 'o aviso não vale para outro nível');
  a.pick('[data-act=budgetvalue]', '0,20');
  a.click('[data-act=budget]');
  await a.until(() => /ainda não dá/.test(a.text()));
  a.pick('[data-act=budgetvalue]', '');
  a.click('[data-act=budget]');
  await a.until(() => /Digite quanto/.test(a.text()));
  assert.equal(a.opened.length, 0);
});

test('criar insígnias: só no segundo clique, só as marcadas, e pede para recarregar', async () => {
  const button = `<div class="badge_craft_button" onclick="Profile_CraftGameBadge('https://steamcommunity.com/id/eu','10','1','0', 1);">Criar</div>`;
  const withButton = (url) => url.pathname.includes('/gamecards/10/') && { ok: true, status: 200, text: async () => page({ level: 0, craft: true, cards: [['A', 1], ['B', 1]] }) + button };
  const a = await app({ fail: withButton, ready: false });
  a.click('[data-act=craft]');
  assert.match(a.text(), /Pronto: 1 set \(\+100 XP\)/);
  assert.match(a.text(), /não pode ser desfeito/);
  assert.equal(a.posts.length, 0);
  a.uncheck('[data-craft="10"]');
  assert.equal(a.d.querySelector('[data-act=craftgo]').disabled, true);
  a.click('[data-act=craftclose]');
  a.click('[data-act=craft]');
  a.click('[data-act=craftgo]');
  await a.until(() => a.d.querySelector('[data-act=reload]'));
  assert.deepEqual(a.posts, [['/id/eu/ajaxcraftbadge/', { appid: '10', series: '1', border_color: '0', levels: '1', sessionid: 'sessao' }]]);
  assert.match(a.text(), /Pronto: criada, \+100 XP/);
  assert.equal(a.d.querySelector('[data-act=buy], [data-act=calc]'), null, 'os dados da página estão velhos');
});

test('criar insígnias: sem o botão da Steam nada é enviado, e resposta com erro para tudo', async () => {
  const a = await app({ ready: false });
  a.click('[data-act=craft]');
  a.click('[data-act=craftgo]');
  await a.until(() => a.d.querySelector('[data-act=reload]'));
  assert.equal(a.posts.length, 0);
  assert.match(a.text(), /Pronto: não foi criada/);
  const button = `<div class="badge_craft_button" onclick="Profile_CraftGameBadge('https://x','10','1','0', 1);"></div>`;
  const b = await app({ ready: false, craft: () => ({ ok: false, status: 500, text: async () => '' }),
    fail: (url) => url.pathname.includes('/gamecards/10/') && { ok: true, status: 200, text: async () => page({ level: 0, craft: true, cards: [['A', 1], ['B', 1]] }) + button } });
  b.click('[data-act=craft]');
  b.click('[data-act=craftgo]');
  await b.until(() => b.d.querySelector('[data-act=reload]'));
  assert.equal(b.posts.length, 1, 'não repete');
  assert.match(b.text(), /a criação parou/);
});

test('botão de criar: escolhe a maior quantidade e confere jogo e tipo', () => {
  const d = doc(`<a class="badge_craft_button" onclick="Profile_CraftGameBadge('https://x','56','1','0', 1);"></a><a class="badge_craft_button multicraft" onclick="Profile_CraftGameBadge('https://x','56','1','0', 2 );"></a>`);
  assert.deepEqual(s.craftArgs(d, { appid: 56, foil: false }), { appid: '56', series: '1', border: '0', levels: 2 });
  assert.equal(s.craftArgs(d, { appid: 57, foil: false }), null);
  assert.equal(s.craftArgs(d, { appid: 56, foil: true }), null);
});

test('compra: o que faltou aparece, e o que tem ordem aberta não é comprado de novo', async () => {
  const line = (i, name, qty) => `<tr><td><input id="buy_${i}_qty" value="${qty}"></td><td><span id="buy_${i}_name"><a href="https://steamcommunity.com/market/listings/753/10-${name}">${name}</a></span></td>
    <td><input class="market_multi_price" id="buy_${i}_price" value="R$ 0,25"></td><td>${['success', 'error', 'warning'].map((k) => `<span id="buy_${i}_${k}" style="display:none"></span>`).join('')}</td></tr>`;
  const { window: w } = new JSDOM(`<table>${line(1, 'A', 1)}${line(2, 'B', 5)}${line(3, 'C', 1)}</table>`, { url: 'https://steamcommunity.com/market/multibuy?sbc=tk', runScripts: 'outside-only' });
  const store = { sbc_lang: 'pt', sbc_pending: { token: 'tk', at: Date.now(), mode: 'order', items: { '10-A': { qty: 1, price: 25 }, '10-B': { qty: 5, price: 25 }, '10-C': { qty: 1, price: 25 } } } };
  w.GM_getValue = (k) => store[k];
  w.GM_setValue = (k, v) => (store[k] = v);
  w.unsafeWindow = w;
  w.g_rgOrders = [{ m_bOrderCanceling: false }];
  w.$J = (sel) => ({ data: () => (sel === '#buy_2_warning' ? 'Só achamos 2 das 5' : '') });
  const reply = (v) => ({ ok: true, status: 200, text: async () => JSON.stringify(v) });
  w.fetch = async (u) => (u.includes('QueryMyBuyOrders')
    ? reply({ data: { eResult: 1, cTotal: 1, rgItems: [{ order: { appid: 753, hash_name: '10-C', price: 25, quantity: '1', quantity_remaining: '1' } }] } })
    : reply({ data: { success: true, data: { rgCompactSellOrders: [40, 9], rgCompactBuyOrders: [33, 9] } } }));
  w.setTimeout = ((orig) => (fn, ms) => orig(fn, ms >= 10000 ? ms : ms / 50))(w.setTimeout.bind(w));
  w.eval(fs.readFileSync(FILE, 'utf8'));
  const wait = (ms) => new Promise((ok) => setTimeout(ok, ms));
  const $ = (id) => w.document.getElementById(id);
  await wait(60);
  const inputs = [...w.document.querySelectorAll('input')];
  inputs.forEach((i) => (i.disabled = true));
  await wait(60);
  assert.equal(w.g_rgOrders[0].m_bOrderCanceling, true, 'a oferta fica aberta');
  $('buy_1_success').style.display = '';
  $('buy_2_warning').style.display = '';
  $('buy_3_warning').style.display = '';
  inputs.forEach((i) => (i.disabled = false));
  await wait(100);
  const text = () => w.document.body.textContent;
  assert.match(text(), /Compradas 3 de 7 cartas\./);
  assert.match(text(), /Com ordem aberta: C x1\./);
  assert.match(text(), /Não compradas: B x3\./);
  w.document.querySelector('button').click();
  await wait(60);
  const link = [...w.document.querySelectorAll('a')].find((x) => /Abrir a compra/.test(x.textContent));
  assert.match(link.textContent, /R\$ 1,02/); // 3 x R$ 0,34
  assert.equal(store.sbc_pending.token, 'tk', 'só troca os valores ao clicar');
  link.addEventListener('click', (e) => e.preventDefault());
  link.click();
  assert.equal(JSON.stringify(store.sbc_pending.items), JSON.stringify({ '10-B': { qty: 3, price: 34 } }));
  assert.ok(link.href.includes(store.sbc_pending.token));
  w.close();
});

const gemFees = { steam: 0.05, game: 0.1, min: 6, lowest: 18 };
test('gemas: compara o que a pessoa recebe em cada caminho', () => {
  const v = (x) => s.gemVerdict({ marketable: true, goo: 10, sell: 0, bid: 0, ...x }, 312, gemFees).best;
  assert.equal(v({ goo: 100, sell: 37, bid: 35 }), 'gems'); // 31,2 contra 25 e 23
  assert.equal(v({ goo: 80, sell: 60, bid: 58 }), 'now');
  assert.equal(v({ goo: 10, sell: 174 }), 'later');
  assert.equal(v({ goo: 10, sell: 18 }), 'gems', 'preço mínimo sem comprador');
  assert.equal(v({ goo: 10, sell: 18, bid: 18 }), 'now');
  assert.equal(v({ goo: 10, sell: 500, bid: 400, marketable: false }), 'gems');
});

const gemInventory = (list) => ({
  assets: list.map(([hash, , , , qty = 1], i) => ({ assetid: String(900 + i), classid: `c${i}`, instanceid: '0', amount: String(qty) })),
  descriptions: list.map(([hash, cls, marketable, link = true], i) => ({ classid: `c${i}`, instanceid: '0', market_hash_name: hash, name: hash.split('-')[1], marketable,
    ...(link && { owner_actions: [{ link: 'https://steamcommunity.com/x' }, { link: `javascript:GetGooValue( '%contextid%', '%assetid%', ${hash.split('-')[0]}, 11, 0 )` }] }),
    tags: [{ category: 'item_class', internal_name: `item_class_${cls}` }, { category: 'Game', internal_name: `app_${hash.split('-')[0]}`, localized_tag_name: `Jogo ${hash.split('-')[0]}` }] })),
});

test('gemas: junta cópias e ignora cartas e o que não vira gema', () => {
  const inv = gemInventory([['60-Fundo', 3, 1], ['60-Fundo', 3, 1], ['60-Fundo', 3, 0], ['61-:emo:', 4, 1], ['61-Carta', 2, 1], ['61-Preso', 3, 1, false]]);
  assert.deepEqual(s.gemItems(inv.assets, inv.descriptions).map((x) => [x.hash, x.qty, x.marketable, x.kind, x.appid, x.type]),
    [['60-Fundo', 2, true, 'background', '60', '11'], ['60-Fundo', 1, false, 'background', '60', '11'], ['61-:emo:', 1, true, 'emoticon', '61', '11']]);
});

test('aba Gemas: compara, guarda as gemas por jogo e não envia nada', async () => {
  const inv = gemInventory([['60-Fundo', 3, 1], ['60-Outro', 4, 1], ['61-Raro <b>', 3, 1], ['62-Pago', 4, 1], ['753-Gems', 7, 0, false, 1061]]);
  const prices = { '60-Fundo': [37], '60-Outro': [18], '61-Raro <b>': [174], '62-Pago': [80] };
  const goo = { 60: 100, 61: 10, 62: 10 };
  const reply = (v) => ({ ok: true, status: 200, text: async () => JSON.stringify(v) });
  const fail = (url) => {
    if (url.pathname.startsWith('/inventory/')) return reply(inv);
    if (url.pathname.startsWith('/auction/')) return reply({ success: 1, goo_value: String(goo[url.searchParams.get('appid')]) });
    if (url.searchParams.get('q') === 'Search') return reply({ data: { total_count: 4, results: Object.entries(prices).map(([strHash, [c]]) => ({ strHash, cBuyOrders: 0, strMinSellSubtotal: `R$${(c / 100).toFixed(2)}` })) } });
    return null;
  };
  const book = { '753-Sack of Gems': 360, '62-Pago': 70, '61-Raro <b>': 174 };
  const a = await app({ fail, book, noBids: ['61-Raro <b>'], saved: { sbc_tab: 'gems' }, ready: false });
  assert.equal(a.calls.filter((u) => u.includes('/market/') || u.includes('/inventory/')).length, 0, 'só começa com o clique');
  a.click('[data-act=gems]');
  await a.until(() => /Comparar de novo/.test(a.text()));
  assert.match(a.text(), /Valem mais em gemas: 2 itens, R\$ 0,62/);
  assert.match(a.text(), /Melhor em gemas200 gemas/);
  assert.match(a.text(), /Valem mais vendendo agora: 1 item, R\$ 0,5\d/);
  assert.match(a.text(), /Podem valer mais anunciando: 1 item/);
  assert.match(a.text(), /Raro <b>/);
  assert.match(a.text(), /Você tem 1\.061 gemas soltas/);
  assert.match(a.text(), /Saco de 1\.000 gemas: o comprador paga R\$ 3,58 e você recebe R\$ 3,1\d, lido às \d\d:\d\d/);
  assert.match(a.text(), /preço R\$ 0,37/);
  assert.match(a.text(), /mínimo R\$ 0,18/);
  assert.match(a.text(), /cada uma custa pelo menos R\$ 0,06 por item/);
  const goos = a.calls.filter((u) => u.includes('goovalue')).length;
  assert.equal(goos, 3, 'uma consulta por jogo');
  assert.equal(a.calls.filter((u) => u.includes('orderbook')).length, 3, 'só o saco e os itens em que a venda pode ganhar das gemas');
  a.click('[data-act=gems]');
  await a.until(() => !a.d.querySelector('.sbc-busy').textContent);
  assert.equal(a.calls.filter((u) => u.includes('goovalue')).length, goos, 'as gemas ficam guardadas');
  assert.equal(a.posts.length, 0);
  assert.equal(a.opened.length, 0);
});

test('aba Gemas: consulta em bloco dispensa a leitura um a um de quem não tem comprador', async () => {
  const items = { '60-Sem': [174, 190], '61-Baixo': [174, 20], '62-Bom': [174, 170], '63-Calado': [174, null] };
  const inv = gemInventory(Object.keys(items).map((h) => [h, 3, 1]));
  const reply = (v) => ({ ok: true, status: 200, text: async () => (typeof v === 'string' ? v : JSON.stringify(v)) });
  const fail = (url) => {
    if (url.pathname.startsWith('/inventory/')) return reply(inv);
    if (url.pathname.startsWith('/auction/')) return reply({ success: 1, goo_value: '100' });
    if (url.searchParams.get('q') === 'Search') return reply({ data: { total_count: 4, results: Object.entries(items).map(([strHash, [c]]) => ({ strHash, strMinSellSubtotal: `R$${(c / 100).toFixed(2)}` })) } });
    if (url.pathname === '/market/multisell' && url.searchParams.getAll('items[]').length > 1) return reply(`<table>${Object.entries(items).filter(([, x]) => x[1]).map(([h, x]) => `<tr><td><a class="market_listing_item_name_link" href="https://steamcommunity.com/market/listings/753/${h}">x</a><input class="market_multi_price_paid" value="R$ ${(x[1] / 100).toFixed(2)}"></td></tr>`).join('')}</table>`);
    return null;
  };
  const a = await app({ fail, book: { '753-Sack of Gems': 360, '62-Bom': 172, '63-Calado': 174 }, noBids: ['63-Calado'], saved: { sbc_tab: 'gems' }, ready: false });
  a.click('[data-act=gems]');
  await a.until(() => /Comparar de novo/.test(a.text()));
  const books = a.calls.filter((u) => u.includes('orderbook')).map((u) => JSON.parse(new URL(u).searchParams.get('qp'))[1]);
  assert.deepEqual(books.sort(), ['62-Bom', '63-Calado', '753-Sack of Gems']);
  const line = (name) => [...a.d.querySelectorAll('.sbc-gems tr')].find((r) => r.textContent.includes(name)).textContent;
  assert.match(line('Sem'), /sem comprador/);
  assert.match(line('Baixo'), /menos que as gemas/);
  assert.match(a.text(), /Valem mais vendendo agora: 1 item/);
  assert.match(a.text(), /Podem valer mais anunciando: 3 itens/);
});

test('aba Gemas: inventário que não abre mostra o erro e deixa tentar de novo', async () => {
  const a = await app({ inventory: null, saved: { sbc_tab: 'gems' }, ready: false });
  a.click('[data-act=gems]');
  await a.until(() => /Não foi possível consultar a Steam/.test(a.text()));
  assert.equal(a.d.querySelector('[data-act=gems]').disabled, false);
});

test('gemas: filtra por tipo e guarda uma cópia de cada', () => {
  const x = (key, qty, marketable = true, kind = 'background') => ({ key, hash: key.split('|')[0], qty, marketable, kind, goo: 100, sell: 0 });
  const view = (list, o) => s.gemView(list, o, 312, gemFees).map((i) => [i.key, i.qty]);
  const list = [x('a|1', 3), x('b|1', 1), x('c|1', 2), x('c|0', 1, false), x('e|1', 2, true, 'emoticon')];
  assert.equal(view(list).length, 5);
  assert.deepEqual(view(list, { spare: true }), [['a|1', 2], ['c|1', 2], ['e|1', 1]], 'guarda de preferência a cópia que não pode ser vendida');
  assert.deepEqual(view(list, { spare: true, kind: 'emoticon' }), [['e|1', 1]]);
  const book = { buy: [[90, 1], [20, 5]], sell: [[95, 1]] };
  const bid = (o) => s.gemView([{ ...x('a|1', 2), book }], o, 312, gemFees)[0].bid;
  assert.deepEqual([bid({}), bid({ spare: true })], [20, 90], 'o preço do comprador segue a quantidade mostrada');
});

async function gemApp({ grind = () => ({ success: 1 }), exact = () => 100, repeat = 3 } = {}) {
  const inv = gemInventory([...Array.from({ length: repeat }, () => ['60-Fundo', 3, 1]), ['60-:emo:', 4, 0], ['62-Pago', 4, 1], ['62-Pago', 4, 1]]);
  // Cópias iguais têm a mesma descrição.
  inv.assets.forEach((x, i) => { x.classid = `c${inv.descriptions.findIndex((d) => d.market_hash_name === inv.descriptions[i].market_hash_name)}`; });
  const reply = (v, status = 200) => ({ ok: status === 200, status, text: async () => JSON.stringify(v) });
  const fail = (url) => {
    if (url.pathname.startsWith('/inventory/')) return reply(inv);
    if (url.pathname.endsWith('/ajaxgetgoovalue/')) return reply({ goo_value: String(exact()) });
    if (url.pathname.startsWith('/auction/')) return reply({ success: 1, goo_value: url.searchParams.get('appid') === '60' ? '100' : '10' });
    if (url.searchParams.get('q') === 'Search') return reply({ data: { total_count: 2, results: [['60-Fundo', 37], ['62-Pago', 80]].map(([strHash, c]) => ({ strHash, strMinSellSubtotal: `R$${(c / 100).toFixed(2)}` })) } });
    return null;
  };
  const a = await app({ fail, craft: (post) => { const [v, status] = [grind(post)].flat(); return reply(v, status); }, book: { '753-Sack of Gems': 360, '62-Pago': 70 }, saved: { sbc_tab: 'gems' }, ready: false });
  a.click('[data-act=gems]');
  await a.until(() => /Comparar de novo/.test(a.text()));
  a.check = (sel) => a.pick(sel);
  a.sent = () => a.posts.map(([path, b]) => [path, b.appid, b.contextid, b.assetid, b.goo_value_expected, b.sessionid]);
  return a;
}
const FUNDO = '[data-gemon="60-Fundo|1"]';

test('conversão em gemas: só no segundo clique, só o que foi marcado, e guarda uma cópia', async () => {
  const a = await gemApp();
  assert.ok(![...a.d.querySelectorAll('[data-gemon]')].some((x) => x.checked), 'nada vem marcado');
  assert.ok(a.d.querySelector('[data-act=grind]').disabled);
  a.check('[name=sbc_gemspare][value="1"]');
  assert.match(a.text(), /Valem mais em gemas: 2 itens/);
  assert.equal(a.d.querySelector('[data-gemon="60-:emo:|0"]'), null);
  a.check(FUNDO);
  a.click('[data-act=grind]');
  assert.match(a.text(), /não pode ser desfeito/);
  assert.match(a.text(), /2 itens, 200 gemas/);
  assert.equal(a.posts.length, 0, 'a lista ainda não converte');
  a.click('[data-act=grindclose]');
  assert.equal(a.posts.length, 0);
  a.click('[data-act=grind]');
  a.click('[data-act=grindgo]');
  await a.until(() => /2 itens viraram 200 gemas/.test(a.text()));
  assert.deepEqual(a.sent(), ['901', '902'].map((id) => ['/id/eu/ajaxgrindintogoo/', '60', '6', id, '100', 'sessao']));
  assert.match(a.text(), /Nenhum item vale mais em gemas/);
  a.check('[name=sbc_gemspare][value=""]');
  assert.match(a.text(), /Valem mais em gemas: 2 itens/, 'sobram a cópia guardada e o emoticon');
});

test('conversão em gemas: a quantidade digitada vale', async () => {
  const a = await gemApp();
  a.check(FUNDO);
  a.pick('[data-gemqty="60-Fundo|1"]', '1');
  a.click('[data-act=grind]');
  a.click('[data-act=grindgo]');
  await a.until(() => /1 item virou 100 gemas/.test(a.text()));
  assert.equal(a.posts.length, 1);
});

test('conversão em gemas: para no primeiro erro e não repete', async () => {
  for (const bad of [[{}, 500], { success: 8 }, null, [{}, 429]]) {
    let n = 0;
    const a = await gemApp({ grind: () => (n++ ? bad : { success: 1 }) });
    a.check(FUNDO);
    a.click('[data-act=grind]');
    a.click('[data-act=grindgo]');
    await a.until(() => /a conversão parou/.test(a.text()));
    assert.equal(a.posts.length, 2);
    assert.match(a.text(), /1 item virou 100 gemas/);
    assert.equal(a.d.querySelector('[data-act=grind]'), null, 'precisa comparar de novo');
  }
});

test('conversão em gemas: não converte se o valor mudou', async () => {
  const a = await gemApp({ exact: () => 40 });
  a.check(FUNDO);
  a.click('[data-act=grind]');
  a.click('[data-act=grindgo]');
  await a.until(() => /valor em gemas de um item mudou/.test(a.text()));
  assert.equal(a.posts.length, 0);
  assert.ok(!('60' in a.store.sbc_goo), 'o valor guardado é lido de novo');
});

test('conversão em gemas: o botão Parar interrompe', async () => {
  let a;
  a = await gemApp({ grind: () => { a.click('[data-act=stop]'); return { success: 1 }; } });
  a.check(FUNDO);
  a.click('[data-act=grind]');
  a.click('[data-act=grindgo]');
  await a.until(() => /1 item virou 100 gemas/.test(a.text()));
  assert.equal(a.posts.length, 1);
});

test('venda pela aba Gemas: leva só o que foi marcado e não aparece na aba de trocas', async () => {
  const a = await gemApp();
  a.check('[data-gemall=now]');
  a.pick('[data-gemqty="62-Pago|1"]', '1');
  a.click('[data-act=sell-now]');
  await a.until(() => a.d.querySelector('[data-sellon]:checked'));
  assert.match(a.text(), /Vender itens/);
  assert.match(a.text(), /Jogo 62 - Pago/);
  a.click('[data-act=sell]');
  assert.equal(a.opened.length, 1);
  assert.equal(JSON.stringify(a.store.sbc_selling.items), JSON.stringify({ '62-Pago': { qty: 1, price: 68 } }));
  assert.equal(a.posts.length, 0);
  a.click('[data-tab=trades]');
  assert.doesNotMatch(a.text(), /Vender itens/);
  a.click('[data-tab=gems]');
  a.click('[data-act=closesell]');
  assert.match(a.text(), /Valem mais em gemas/);
});
