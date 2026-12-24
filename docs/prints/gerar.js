// Gera os prints do README com dados inventados: node docs/prints/gerar.js
// Abre o script numa página simulada, sem acessar a Steam. Precisa do Google Chrome.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const CHROME = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const SCRIPT = fs.readFileSync(path.join(__dirname, '../../steam-badge-toolkit-trader.user.js'), 'utf8');
const VERSION = require('../../package.json').version;
const WIDTH = 980;

// Roda dentro da página simulada.
function fake(lang, shot, version) {
  const pt = lang === 'pt';
  const colors = ['#3b82a0', '#7a5ea8', '#a8683b', '#4f8a5b', '#a04a5e', '#8a7f3b'];
  const img = (g, i) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 34 40"><rect width="34" height="40" fill="${colors[(g + i) % 6]}"/><circle cx="17" cy="16" r="8" fill="#fff" opacity=".25"/><text x="17" y="21" font-family="Arial" font-size="13" fill="#fff" text-anchor="middle">${i + 1}</text></svg>`)}`;
  // id: [cópias de cada carta, preço em centavos]
  const games = { 101: [[1, 1, 1, 1, 1], 30], 102: [[3, 1, 0, 1, 2], 18], 103: [[1, 1, 1, 0, 1, 2], 22], 104: [[0, 4, 1, 1, 0], 35], 105: [[2, 0, 1, 1, 1, 1], 41], 106: [[2, 1, 0, 3, 1], 25, 5], 107: [[0, 1, 2, 0, 0, 1], 25, 5] };
  const known = { ...games, 108: [[0, 0, 0, 0, 0], 60] }; // com o jogo de fora da lista
  const open = Object.entries(games).filter(([, g]) => !g[2]);
  const letter = (id) => String.fromCharCode(id - 36);
  const name = (id) => `${pt ? 'Jogo' : 'Game'} ${letter(id)}`;
  const card = (i) => `${pt ? 'Carta' : 'Card'} ${i + 1}`;
  const hash = (id, i) => `${id}-${card(i)}`;
  // nome: [jogo, tipo, cópias, menor venda, maior ordem]
  const extras = Object.fromEntries((pt ? [['Fundo azul', 101, 3, 2, 37, 35], ['Fundo da noite', 101, 3, 1, 36, 35], [':sorriso:', 102, 4, 3, 29, 26], ['Fundo raro', 103, 3, 1, 174, 0], [':estrela:', 104, 4, 1, 72, 68], [':nave:', 105, 4, 2, 18, 0]] : [['Blue background', 101, 3, 2, 37, 35], ['Night background', 101, 3, 1, 36, 35], [':smile:', 102, 4, 3, 29, 26], ['Rare background', 103, 3, 1, 174, 0], [':star:', 104, 4, 1, 72, 68], [':ship:', 105, 4, 2, 18, 0]]).map(([n, ...x]) => [`${x[0]}-${n}`, x]));
  const goo = { 101: pt ? 100 : 150, 102: pt ? 80 : 120, 103: 10, 104: 20, 105: 10 };
  // jogo: [gemas, menor venda do pacote, maior ordem, vendas em 24 h, menor venda de cada carta]
  const packs = Object.fromEntries([[500, 420, 395, 14, 95], [400, 260, 240, 6, 62], [1000, 398, 350, 2, 88], [750, 520, 0, 0, 110], [1200, 150, 140, 31, 38], [857, 180, 172, 9, 45], [600, 230, 214, 5, 105], [1000, 96, 88, 0, 24]].map((x, i) => [201 + i, x]));
  const packName = (id) => `${pt ? 'Jogo' : 'Game'} ${letter(id - 100)}`;
  const packHash = (id) => `${id}-${packName(id)} Booster Pack`;
  const bots = { '76561197960265729': { 102: [0, 1, 5, 1, 1] }, '76561197960265730': { 103: [1, 1, 1, 4, 1, 0], 105: [0, 6, 1, 1, 1, 1] }, '76561197960265731': { 104: [3, 0, 1, 1, 3] }, '76561197960265732': { 102: [1, 1, 3, 1, 1] } };
  const store = { sbc_lang: lang, sbc_tab: shot === 'nivel' ? 'level' : shot === 'gemas' ? 'gems' : 'trades', ...(shot === 'nivel' && { sbc_auto: false }) };
  window.GM_getValue = (k) => store[k];
  window.GM_setValue = (k, v) => { store[k] = v; };
  const sets = [...open.map(([id, g]) => [[id, name(id)], g[0].length, `$${((g[0].length * g[1]) / 600).toFixed(2)}`, 1, 1]), [['108', name(108)], 5, '$0.60', 1, 1]];
  window.GM_xmlhttpRequest = (o) => o.onload(o.url.includes('steamcardexchange') ? { status: 200, responseText: JSON.stringify({ data: sets }) } : o.url.includes('githubusercontent') ? { status: 200, responseText: `// @version ${version}` } : { status: 200, responseText: JSON.stringify({ Result: Object.keys(bots).map((id, i) => (
    { SteamIDText: id, TradeToken: 'x', Nickname: `${pt ? 'Bot de exemplo' : 'Example bot'} ${i + 1}`, MatchEverything: true, MatchableTypes: [5], TotalInventoryCount: 50000, TotalItemsCount: 9 - i })) }) });
  window.fetch = async (u) => {
    const url = new URL(u);
    const ok = (v) => ({ ok: true, status: 200, text: async () => (typeof v === 'string' ? v : JSON.stringify(v)) });
    const hovered = shot === 'propostas' && url.pathname.match(/itemclasshover\/753\/(\d{3})(\d)\//);
    if (hovered) {
      const [, id, i] = hovered;
      return ok(`BuildHover( 'x', ${JSON.stringify({ name: card(+i), market_hash_name: hash(id, +i), marketable: 1, market_fee_app: id, tags: [{ category: 'Game', internal_name: `app_${id}`, name: name(id) }, { category: 'cardborder', internal_name: 'cardborder_0' }, { category: 'item_class', internal_name: 'item_class_2' }] })}, null );`);
    }
    if (shot === 'pacotes' && url.pathname === '/market/priceoverview/') return ok({ success: true, volume: String(packs[url.searchParams.get('market_hash_name').split('-')[0]][3]) });
    if (shot === 'pacotes' && url.searchParams.get('qp')) {
      const [query, hash] = JSON.parse(url.searchParams.get('qp'));
      const cents = (c) => `R$ ${(c / 100).toFixed(2)}`;
      if (url.searchParams.get('q') === 'Search') {
        const ids = query.filters.Game.map((app) => app.slice(4));
        const results = query.filters.item_class[0] === 'item_class_5' ? ids.map((id) => ({ strHash: packHash(id), strMinSellSubtotal: cents(packs[id][1]) }))
          : ids.flatMap((id) => [0, 1, 2, 3, 4].map((i) => ({ strHash: `${id}-${card(i)}`, strMinSellSubtotal: cents(packs[id][4] + i * 3) })));
        return ok({ data: { total_count: results.length, results } });
      }
      const [, low, high] = packs[hash.split('-')[0]] || [0, 360, 358];
      return ok({ data: { success: true, data: { rgCompactSellOrders: [low, 50], rgCompactBuyOrders: high ? [high, 50] : [], eCurrency: 7 } } });
    }
    const own = url.pathname.match(/ajaxgetbadgeinfo\/(\d+)/);
    if (own) return ok({ eresult: 1, badgedata: { level: known[own[1]][2] || 0, bMaxed: !!known[own[1]][2], rgCards: known[own[1]][0].map((owned, i) => (
      { title: card(i), owned, markethash: hash(own[1], i), imgurl: img(+own[1], i) })) } });
    const bot = url.pathname.match(/profiles\/(\d+)\/gamecards\/(\d+)/);
    if (bot) return ok((bots[bot[1]][bot[2]] || games[bot[2]][0].map(() => 0)).map((q, i) =>
      `<div class="badge_card_set_card ${q ? 'owned' : 'unowned'}"><img class="gamecard" src=""><div class="badge_card_set_text badge_card_set_title">${q ? `<div class="badge_card_set_text_qty">(${q})</div>` : ''} ${card(i)}</div></div>`).join(''));
    if (shot === 'gemas' && url.pathname.startsWith('/inventory/')) return ok({ assets: [...Object.entries(extras).flatMap(([h, x]) => Array.from({ length: x[2] }, (_, i) => ({ assetid: `${h}${i}`, classid: h, instanceid: '0', amount: '1' }))), { classid: '753-Gems', instanceid: '0', amount: '340' }],
      descriptions: [...Object.entries(extras).map(([h, x]) => ({ classid: h, instanceid: '0', market_hash_name: h, name: h.slice(4), marketable: 1, owner_actions: [{ link: `javascript:GetGooValue( 'a', 'b', ${x[0]}, 11, 0 )` }], tags: [{ category: 'item_class', internal_name: `item_class_${x[1]}` }, { category: 'Game', localized_tag_name: name(x[0]) }] })), { classid: '753-Gems', instanceid: '0', market_hash_name: '753-Gems' }] });
    if (url.pathname.startsWith('/auction/')) return ok({ success: 1, goo_value: String(goo[url.searchParams.get('appid')]) });
    if (url.pathname.startsWith('/inventory/')) return ok({ assets: Object.keys(games).flatMap((id) => games[id][0].map((n, i) => ({ classid: hash(id, i), instanceid: '0', amount: String(n) }))), descriptions: Object.keys(games).flatMap((id) => games[id][0].map((_, i) => [id, i])).map(([id, i]) => ({ classid: hash(id, i), instanceid: '0', market_hash_name: hash(id, i), marketable: 1, tags: [
      { category: 'Game', internal_name: `app_${id}`, localized_tag_name: name(id) }, { category: 'item_class', internal_name: 'item_class_2' }, { category: 'cardborder', internal_name: 'cardborder_0' }] })) });
    if (url.pathname === '/market/multisell') return ok('g_rgWalletInfo = {"wallet_fee_minimum":"' + (pt ? 6 : 1) + '","wallet_fee_percent":"0.05","wallet_publisher_fee_percent_default":"0.10","wallet_market_minimum":"' + (pt ? 6 : 1) + '"};');
    if (url.searchParams.get('q') === 'QueryMyBuyOrders') return ok({ data: { eResult: 1, cTotal: 1, rgItems: [{ order: { appid: 753, hash_name: hash(102, 2), price: 15, quantity: '1', quantity_remaining: '1' } }] } });
    const price = (id, i) => known[id][1] + ((i * 7) % 5);
    const [first, second] = JSON.parse(url.searchParams.get('qp'));
    if (shot === 'gemas') {
      if (url.searchParams.get('q') === 'Search') return ok({ data: { total_count: 6, results: Object.entries(extras).map(([strHash, x]) => ({ strHash, strMinSellSubtotal: `R$ ${(x[3] / 100).toFixed(2)}` })) } });
      const [, , , low, high] = extras[second] || [0, 0, 0, 360, 358];
      return ok({ data: { success: true, data: { rgCompactSellOrders: [low, 50], rgCompactBuyOrders: high ? [high, 50] : [], eCurrency: 7 } } });
    }
    if (url.searchParams.get('q') === 'Search') {
      const all = first.filters.Game.map((app) => app.slice(4)).flatMap((id) => known[id][0].map((_, i) => ({ strHash: hash(id, i), strMinSellSubtotal: `R$ 0,${price(id, i)}` })));
      return ok({ data: { results: all, total_count: all.length } });
    }
    const [id, label] = second.split('-');
    const cents = price(id, Number(label.split(' ')[1]) - 1);
    return ok({ data: { success: true, data: { rgCompactSellOrders: [cents, 50], rgCompactBuyOrders: [cents - 3, 5], eCurrency: 7 } } });
  };
  const rows = open.map(([id, [cards]]) => `<div class="badge_row" hidden><a class="badge_row_overlay" href="https://steamcommunity.com/id/exemplo/gamecards/${id}/"></a><div class="badge_title">${name(id)}</div>${cards.map((q) => `<div class="badge_progress_card ${q ? 'owned' : ''}"></div>`).join('')}</div>`);
  document.body.innerHTML = `<div id="global_actions" hidden><a class="user_avatar" href="https://steamcommunity.com/id/exemplo/"></a></div><a id="header_wallet_balance" hidden>${pt ? 'R$ 25,00' : '$25.00'}</a>
    <div class="profile_xp_block"><div hidden><span class="friendPlayerLevelNum">24</span><span class="profile_xp_block_xp">XP 4,210</span></div></div>${rows.join('')}`;
  document.body.append(Object.assign(document.createElement('script'), { textContent: 'g_steamID = "76561197960265728";' }));
  if (shot === 'propostas') {
    // Número da carta: jogo e posição, como 1021 para a segunda carta do jogo 102.
    const side = (cls, title, list) => `<div class="tradeoffer_items ${cls}"><div style="color:#8f98a0;margin-bottom:6px">${title}</div>${list.map((n) => `<img class="trade_item" data-economy-item="classinfo/753/${n}/9" src="${img(+String(n).slice(0, 3), n % 10)}" style="width:62px;margin-right:6px">`).join('')}</div>`;
    const offer = (theirs, mine) => `<div class="tradeoffer" style="margin:16px 0;color:#c6d4df;font-size:13px"><div style="font-size:16px;margin-bottom:8px">${pt ? 'Pessoa de exemplo propôs uma troca:' : 'Example person offered you a trade:'}</div><div class="tradeoffer_items_ctn" style="background:#0e151d;padding:12px;display:flex;gap:60px">
      ${side('primary', pt ? 'Oferece:' : 'Offers:', theirs)}${side('secondary', pt ? 'Pelas suas:' : 'For your:', mine)}</div></div>`;
    document.body.innerHTML = `<div id="global_actions" hidden><a class="user_avatar" href="https://steamcommunity.com/id/exemplo/"></a></div><a id="header_wallet_balance" hidden>${pt ? 'R$ 25,00' : '$25.00'}</a>${offer([1022, 1033], [1020, 1035])}${offer([1021], [1012])}`;
  }
  if (shot === 'pacotes') {
    document.body.innerHTML = `<a id="header_wallet_balance" hidden>${pt ? 'R$ 25,00' : '$25.00'}</a><div class="booster_creator_area"></div>`;
    window.unsafeWindow = window;
    window.CBoosterCreatorPage = { sm_flUserGooAmount: 640, sm_rgBoosterData: Object.fromEntries(Object.entries(packs).map(([id, x]) => [id, { appid: Number(id), name: packName(id), series: 1, price: String(x[0]) }])) };
  }
  const wait = async (fn) => { while (!fn()) await new Promise((r) => setTimeout(r, 50)); };
  const $ = (q) => document.querySelector(q);
  window.addEventListener('load', async () => {
    if (shot === 'propostas') {
      await wait(() => [...document.querySelectorAll('.sbc-offer')].every((b) => b.querySelector('b')));
      document.title = `altura:${Math.ceil(document.documentElement.getBoundingClientRect().height)}`;
      return;
    }
    if (shot === 'pacotes') {
      $('[data-act=load]').click();
      await wait(() => $('[name=sbc_packview]'));
      $('[name=sbc_packview][value=all]').click();
      document.title = `altura:${Math.ceil(document.documentElement.getBoundingClientRect().height)}`;
      return;
    }
    await wait(() => $('#sbc_panel [data-tab]') && $('#sbc_counter_badge button'));
    await new Promise((r) => setTimeout(r, 300));
    if (shot === 'config') $('[data-act=settings]').click();
    else {
      $({ nivel: '[data-act=calc]', trocas: '[data-act=trades]', repetidas: '[data-act=summary]', vender: '[data-act=summary]', gemas: '[data-act=gems]' }[shot]).click();
      await wait(() => !$('[data-tab=level]').disabled && $('#sbc_panel table'));
      if (shot === 'gemas') $('[data-gemon]').click();
      if (shot === 'vender') {
        $('[data-sell=unused]').click();
        await wait(() => $('[data-sellon]'));
        for (const i of [0, 2, 3]) $(`tr:nth-child(${i + 2}) [data-sellon]`).click();
      }
    }
    const box = shot === 'config' ? $('#sbc_panel dialog') : document.documentElement;
    document.title = `altura:${Math.ceil(box.getBoundingClientRect().height) + (shot === 'config' ? 64 : 0)}`;
  });
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'prints-'));
for (const lang of ['pt', 'en'])
  for (const shot of ['nivel', 'trocas', 'repetidas', 'vender', 'gemas', 'pacotes', 'propostas', 'config']) {
    const page = path.join(dir, `${lang}-${shot}.html`);
    // O endereço decide qual painel abre: em arquivo local, a página é indicada aqui.
    const route = { pacotes: "location.pathname.startsWith('/tradingcards/boostercreator')", propostas: "/^\\/(id|profiles)\\/[^/]+\\/tradeoffers\\b/.test(location.pathname)" }[shot];
    const safe = (route ? SCRIPT.replace(route, 'true') : SCRIPT).replace(/<\/script/g, '<\\/script').replace(/<!--/g, '<\\!--');
    fs.writeFileSync(page, `<!DOCTYPE html><html lang="${lang}"><meta charset="utf-8"><style>html{background:#1b2838}body{margin:0;padding:1px 16px;font-family:Arial,sans-serif}</style><body></body>
      <script>(${fake})('${lang}','${shot}','${VERSION}')</script><script>${safe}</script></html>`);
    const chrome = (...args) => execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--hide-scrollbars', `--user-data-dir=${dir}/perfil`,
      '--virtual-time-budget=60000', '--force-device-scale-factor=2', ...args, `file://${page}`], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 60000, maxBuffer: 1e8 });
    const height = chrome('--dump-dom', `--window-size=${WIDTH},900`).match(/<title>altura:(\d+)/)?.[1];
    if (!height) throw new Error(`${lang}-${shot}: a página não terminou`);
    chrome(`--screenshot=${path.join(__dirname, `${shot}-${lang}.png`)}`, `--window-size=${WIDTH},${height}`);
    console.log(`${shot}-${lang}.png ${WIDTH}x${height}`);
  }
fs.rmSync(dir, { recursive: true, force: true });
