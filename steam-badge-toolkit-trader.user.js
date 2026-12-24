// ==UserScript==
// @name         Steam Badge Toolkit Trader
// @namespace    https://github.com/gabrielhsf/steam-badge-toolkit-trader
// @version      5.24.2
// @description  Mostra os sets prontos, calcula o próximo nível e prepara trocas com bots, compras das cartas que faltam e vendas das que sobram
// @description:en  Shows complete sets, works out your next level and prepares bot trades, purchases of missing cards and sales of leftover ones
// @author       gabrielhsf
// @license      MIT
// @updateURL    https://raw.githubusercontent.com/gabrielhsf/steam-badge-toolkit-trader/main/steam-badge-toolkit-trader.user.js
// @downloadURL  https://raw.githubusercontent.com/gabrielhsf/steam-badge-toolkit-trader/main/steam-badge-toolkit-trader.user.js
// @connect      raw.githubusercontent.com
// @match        https://steamcommunity.com/id/*/badges*
// @match        https://steamcommunity.com/profiles/*/badges*
// @match        https://steamcommunity.com/market/multibuy*
// @match        https://steamcommunity.com/market/multisell*
// @match        https://steamcommunity.com/tradeoffer/new/*
// @match        https://steamcommunity.com/tradingcards/boostercreator*
// @match        https://steamcommunity.com/id/*/tradeoffers*
// @match        https://steamcommunity.com/profiles/*/tradeoffers*
// @connect      asf.justarchi.net
// @connect      www.steamcardexchange.net
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_xmlhttpRequest
// @grant        unsafeWindow
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const VERSION = '5.24.2';
  const INSTALL_URL = 'https://raw.githubusercontent.com/gabrielhsf/steam-badge-toolkit-trader/main/steam-badge-toolkit-trader.user.js';
  const LANG_KEY = 'sbc_lang';

  // Português se a Steam ou o navegador estiver em português; inglês nos demais casos.
  function detectLang(saved, pageLang, browserLang) {
    if (saved === 'pt' || saved === 'en') return saved;
    return [pageLang, browserLang].some((l) => /^pt\b/i.test(l || '')) ? 'pt' : 'en';
  }

  let lang =
    typeof document === 'undefined'
      ? 'pt'
      : detectLang(GM_getValue(LANG_KEY), document.documentElement.lang, navigator.language);
  const L = (pt, en) => (lang === 'pt' ? pt : en);
  const locale = () => L('pt-BR', 'en-US');

  const XP_PER_SET = 100;
  const MAX_LEVEL = 5;
  const MAX_LEVEL_FOIL = 1;
  const FETCH_CONCURRENCY = 3;
  const FETCH_DELAY_MS = 300;
  const ORDER_MARGIN = 5;
  const PRICE_TTL_MS = 10 * 60 * 1000;
  const PENDING_TTL_MS = 15 * 60 * 1000;
  const ANALYZE_STEP = 25;
  // Jogos por consulta de preço: com 10, as cartas quase sempre cabem em uma página de 100.
  const GAMES_PER_SEARCH = 10;
  const PRICE_STEP = 50; // jogos com preço consultado antes de escolher quais insígnias ler
  const READ_STEP = 9; // insígnias lidas por etapa, das mais baratas para as mais caras
  const GEMS = '753-Gems';
  const GEM_SACK = '753-Sack of Gems';
  const ITEMS_PER_BID = 50; // compradores por consulta: com 100, a página da Steam falha bem mais
  // Itens pouco consultados costumam falhar na primeira vez e responder na segunda ou terceira.
  // Quando nem assim respondem, a falha pode passar de 20 segundos: ler um a um termina antes.
  const BID_ROUNDS = 3;
  const SHORT_LIST = 5; // linhas mostradas antes de "ver todos"
  const EARLY_CHECKS = 6; // preços a conferir, no máximo, para liberar a compra antes do fim da busca
  const ITEMS_PER_PURCHASE = 100; // a Steam recusa mais de 100 cartas diferentes por página
  const BOTS_URL = 'https://asf.justarchi.net/Api/Listing/Bots';
  const SETS_URL = 'https://www.steamcardexchange.net/api/request.php?GetBadgePrices_Guest';
  const SETS_TTL_MS = 12 * 60 * 60 * 1000;
  const OTHER_GAMES = 300; // jogos de fora da lista da pessoa que podem ser comparados
  const BOTS_TTL_MS = 10 * 60 * 1000;
  const BOTS_STEP = 25;
  const MAX_TRADE_GAMES = 8;
  const RETRIES = 3; // vezes que a página de compra ou venda é reaberta se a Steam falhar
  const MAX_SELL = 60; // cartas diferentes por venda
  const MAX_OPTIONS = 5; // outras opções de troca por jogo
  const BOT_CARDS_TTL_MS = 30 * 60 * 1000;
  const OFFER_TTL_MS = 14 * 24 * 60 * 60 * 1000;
  const TRADING_CARD_TYPE = 5; // tipo "carta" na lista de bots do ASF
  const EVENT_NAME = /\b(sale|awards|promoção|liquidação)\b.*20\d\d/i;

  // ─── Regras de nível ──────────────────────────────────────────────────────

  // Do nível 1 ao 10 cada nível custa 100 XP; do 11 ao 20, 200 XP; e assim por diante.
  function xpForLevel(level) {
    let xp = 0;
    for (let i = 1; i <= level; i++) xp += 100 * Math.ceil(i / 10);
    return xp;
  }

  function setsForLevel(currentXp, level) {
    return Math.max(0, Math.ceil((xpForLevel(level) - currentXp) / XP_PER_SET));
  }

  // Quantas vezes a insígnia ainda pode subir. Evento não tem limite.
  function levelsLeft(badge) {
    if (badge.event) return Infinity;
    return Math.max(0, (badge.foil ? MAX_LEVEL_FOIL : MAX_LEVEL) - badge.level);
  }

  function readySets(badge) {
    if (!badge.cards.length) return 0;
    return Math.min(levelsLeft(badge), ...badge.cards.map((c) => c.qty));
  }

  function maxNewSets(badge) {
    if (!badge.cards.length) return 0;
    return levelsLeft(badge) - readySets(badge);
  }

  // Cópias contando as trocas já combinadas (delta).
  const held = (card) => card.qty + (card.delta || 0);

  // Cartas a comprar para completar `count` sets além dos que já estão prontos.
  function cardsForNewSets(badge, count) {
    const target = readySets(badge) + count;
    return badge.cards
      .map((c) => ({ ...c, need: Math.max(0, target - held(c) - (c.ordered || 0)) }))
      .filter((c) => c.need > 0);
  }

  // Cartas desses sets que dependem de ordens de compra já abertas.
  function cardsOnOrder(badge, count) {
    const target = readySets(badge) + count;
    return badge.cards
      .map((c) => ({ ...c, wait: Math.min(c.ordered || 0, Math.max(0, target - held(c))) }))
      .filter((c) => c.wait > 0);
  }

  // Ordens de compra abertas da conta, pelo nome da carta no Mercado.
  function parseOrders(items) {
    const out = {};
    items.forEach(({ order }) => {
      const qty = Number(order?.quantity_remaining);
      if (Number(order?.appid) !== 753 || !(qty > 0)) return;
      const prev = out[order.hash_name];
      out[order.hash_name] = { qty: (prev?.qty || 0) + qty, price: Math.max(prev?.price || 0, Number(order.price) || 0) };
    });
    return out;
  }

  // `anyway`: insígnias em que a pessoa preferiu comprar sem esperar a ordem.
  function applyOrders(badges, orders, anyway = new Set()) {
    return badges.map((b) => ({
      ...b,
      cards: b.cards.map((c) => (orders[c.hash] ? { ...c, order: orders[c.hash], ordered: anyway.has(b.id) ? 0 : orders[c.hash].qty } : c)),
    }));
  }

  // ─── Regras de troca ──────────────────────────────────────────────────────

  const sum = (list) => list.reduce((a, b) => a + b, 0);

  // Faltantes e repetidas para ter `sets` sets além dos prontos.
  function tradeBalance(badge, sets) {
    const target = readySets(badge) + sets;
    return {
      need: sum(badge.cards.map((c) => Math.max(0, target - held(c)))),
      spare: sum(badge.cards.map((c) => Math.max(0, held(c) - target))),
    };
  }

  // Maior número de sets que as repetidas cobrem; 1 se só ajudam em parte; 0 se não ajudam.
  function tradeSets(badge, limit) {
    const max = Math.min(limit, maxNewSets(badge));
    if (max < 1) return 0;
    const first = tradeBalance(badge, 1);
    if (!first.need || !first.spare) return 0;
    let sets = 1;
    while (sets < max) {
      const next = tradeBalance(badge, sets + 1);
      if (next.spare < next.need) break;
      sets += 1;
    }
    return sets;
  }

  // Separa as repetidas: as que ainda podem ajudar a insígnia a subir e as que não têm mais uso nela.
  // Uma cópia além do limite ainda ajuda se puder ser trocada por uma carta que falta.
  function spareSummary(badges) {
    const useful = [];
    const unused = [];
    badges.forEach((b) => {
      const left = levelsLeft(b);
      const next = Math.min(left, readySets(b) + 1);
      let idle = Math.max(0, sum(b.cards.map((c) => Math.max(0, c.qty - left))) -
        (Number.isFinite(left) ? sum(b.cards.map((c) => Math.max(0, left - c.qty))) : 0));
      const without = new Map();
      [...b.cards].sort((x, y) => y.qty - x.qty).forEach((c) => {
        const n = Math.min(idle, Math.max(0, c.qty - left));
        idle -= n;
        without.set(c, n);
      });
      const add = (list, count) => {
        const cards = b.cards.map((c) => ({ name: c.name, hash: c.hash, qty: count(c) })).filter((c) => c.qty > 0);
        if (!cards.length) return;
        const short = b.cards.map((c) => ({ n: Math.max(0, next - c.qty), ordered: c.order?.qty || 0 }));
        list.push({
          id: b.id, name: b.name, pageUrl: b.pageUrl, level: b.level, cards, copies: sum(cards.map((c) => c.qty)),
          max: b.event ? null : b.foil ? MAX_LEVEL_FOIL : MAX_LEVEL,
          missing: sum(short.map((c) => c.n)), ordered: sum(short.map((c) => Math.min(c.n, c.ordered))),
        });
      };
      add(useful, (c) => Math.max(0, c.qty - next) - without.get(c));
      add(unused, (c) => without.get(c));
    });
    useful.sort((a, b) => a.missing - b.missing || b.copies - a.copies);
    unused.sort((a, b) => b.copies - a.copies);
    return { useful, unused };
  }

  // Formato único da tela, da cópia e do relatório, pronto para publicar.
  const cardLine = (game, card, qty) => `${game} - ${card} (${qty})`;
  const cardLines = (list) => list.flatMap((b) => b.cards.map((c) => cardLine(b.name, c.name, c.qty)));

  function tradeTargets(badges, limit, max = MAX_TRADE_GAMES) {
    return badges
      .map((badge) => {
        const sets = tradeSets(badge, limit);
        const { need, spare } = sets ? tradeBalance(badge, sets) : { need: 0, spare: 0 };
        return { badge, sets, need, left: Math.max(0, need - spare) };
      })
      .filter((t) => t.sets > 0)
      .sort((a, b) => a.left - b.left || a.need - b.need)
      .slice(0, max);
  }

  // Próximos jogos a procurar: os que passaram por menos bots, na ordem recebida.
  function nextGroup(targets, tried, total) {
    const seen = (t) => tried.get(t.badge.id) || 0;
    const open = targets.filter((t) => seen(t) < total);
    const from = Math.min(...open.map(seen));
    return { from, games: open.filter((t) => seen(t) === from).slice(0, MAX_TRADE_GAMES) };
  }

  const losesValue = (w) => w.give.value > 0 && w.get.value > 0 && w.give.value > w.get.value;

  // Custo do set mais caro do plano: é ele que sai se aparecer um mais barato.
  const worstSet = (plan) => plan.lastSet ?? Math.max(0, ...plan.picks.map((p) => p.cost));

  // Uma insígnia em que faltam `missing` cartas ainda pode entrar no plano? Só se, com todas
  // no preço mais baixo já visto (com folga de 20%), custar menos que o pior jogo escolhido.
  // `ref` é o custo pela lista de referência, quando existe. Com parte das cartas em mãos a folga
  // é maior, porque as que faltam podem ser justamente as baratas do set.
  function canBeat(missing, cheapest, plan, ref = null) {
    if (plan.missingSets > 0 || !(cheapest > 0)) return true;
    const least = Math.max(missing * cheapest * 0.8, ref ? ref.cost * (ref.whole ? 0.8 : 0.6) : 0);
    return least < worstSet(plan);
  }

  // Menor custo possível para as `missing` cartas que faltam: as mais baratas do jogo.
  // Com menos cartas à venda do que faltam, não há como fechar o set agora.
  function lowestCost(prices, missing) {
    const sorted = prices.filter((c) => c > 0).sort((a, b) => a - b);
    return sorted.length < missing ? Infinity : sum(sorted.slice(0, Math.max(0, missing)));
  }

  // Lista do Steam Card Exchange: { número do jogo: [cartas, preço do set em centavos de dólar, nome] }.
  // O nome só é guardado para os mais baratos, os únicos que podem entrar de fora da lista da pessoa.
  function parseSetPrices(json, decode = (x) => x) {
    const list = (Array.isArray(json?.data) ? json.data : [])
      .map(([game, cards, price, , ok]) => ({ id: String(game?.[0]), name: String(game?.[1] || ''), cards: Number(cards), usd: parseMoney(price), ok }))
      .filter((x) => /^\d+$/.test(x.id) && x.cards > 0 && x.usd > 0 && Number(x.ok) === 1)
      .sort((a, b) => a.usd - b.usd);
    return Object.fromEntries(list.map((x, i) => [x.id, i < 3000 ? [x.cards, x.usd, decode(x.name)] : [x.cards, x.usd]]));
  }

  // Jogos mais baratos que não estão entre as insígnias em andamento nem no nível máximo.
  function otherGames(sets, skip, profileUrl, max = OTHER_GAMES) {
    return Object.entries(sets)
      .filter(([id, [, , name]]) => name && !skip.has(id) && !EVENT_NAME.test(name))
      .sort((a, b) => a[1][1] - b[1][1])
      .slice(0, max)
      .map(([id, [cards, , name]]) => ({
        id, appid: id, foil: false, name, pageUrl: `${profileUrl.replace(/\/$/, '')}/gamecards/${id}/`,
        owned: 0, missing: cards, ready: false, other: true,
      }));
  }

  // Ordem de leitura: do que deve sair mais barato para o mais caro. Quem não está na lista
  // (brilhantes, por exemplo) entra pelo valor típico de uma carta.
  function byLikelyCost(rows, sets) {
    const share = (r) => (r.foil || !sets[r.appid] ? null : (sets[r.appid][1] * r.missing) / sets[r.appid][0]);
    const each = rows.map((r) => (r.missing > 0 && share(r) !== null ? share(r) / r.missing : null)).filter((v) => v !== null).sort((a, b) => a - b);
    const typical = each[Math.floor(each.length / 2)] || 1;
    const key = (r) => share(r) ?? r.missing * typical;
    return [...rows].sort((a, b) => key(a) - key(b) || a.missing - b.missing);
  }

  // Quanto vale, na moeda da conta, um centavo da lista. Usa um valor baixo entre os jogos já
  // consultados, para não descartar por engano um jogo barato.
  function moneyRate(pairs) {
    const rates = pairs.filter((p) => p.usd > 0 && p.cost > 0).map((p) => p.cost / p.usd).sort((a, b) => a - b);
    return rates.length < 5 ? 0 : rates[Math.floor(rates.length / 10)];
  }

  // Trocas 1 por 1 dentro do mesmo jogo. Quem não aceita qualquer carta só recebe
  // proposta em que ganha uma carta que tem menos do que a que entrega.
  function planSwaps({ badge, sets, theirQty, anyCard }) {
    const target = readySets(badge) + sets;
    const mine = badge.cards.map(held);
    const theirs = [...theirQty];
    const swaps = [];
    for (;;) {
      let best = null;
      mine.forEach((have, get) => {
        if (have >= target || !(theirs[get] > 0)) return;
        mine.forEach((extra, give) => {
          if (extra <= target) return;
          if (!anyCard && theirs[give] >= theirs[get]) return;
          if (!best || theirs[give] < theirs[best.give]) best = { give, get };
        });
      });
      if (!best) return swaps;
      mine[best.give] -= 1;
      mine[best.get] += 1;
      theirs[best.give] += 1;
      theirs[best.get] -= 1;
      swaps.push(best);
    }
  }

  // Cópia das insígnias com as trocas combinadas já descontadas.
  function applyOffers(badges, offers) {
    const delta = {};
    offers.forEach((o) =>
      o.swaps.forEach((w) => {
        const add = (index, n) => {
          const key = `${w.badgeId}|${index}`;
          delta[key] = (delta[key] || 0) + n;
        };
        add(w.give.index, -1);
        add(w.get.index, 1);
      })
    );
    return badges.map((b) => ({
      ...b,
      cards: b.cards.map((c, i) => ({ ...c, delta: delta[`${b.id}|${i}`] || 0 })),
    }));
  }

  // As trocas cabem junto com as propostas dadas, sem gastar sets prontos nem receber carta a mais?
  function fitsOffers(badges, offers, swaps) {
    const now = new Map(applyOffers(badges, [...offers, { swaps }]).map((b) => [b.id, b]));
    return swaps.every((w) => {
      const badge = now.get(w.badgeId);
      if (!badge) return false;
      const target = readySets(badge) + w.sets;
      return held(badge.cards[w.give.index]) >= target && held(badge.cards[w.get.index]) <= target;
    });
  }

  // Propostas abertas primeiro. As achadas que cabem juntas são as principais; as que disputam as
  // mesmas cartas viram opções (`alt`), e as que não cabem nem sozinhas saem da lista.
  function arrangeOffers(offers, badges) {
    const sent = offers.filter((o) => o.status === 'sent');
    const main = [];
    const alts = [];
    offers.filter((o) => o.status !== 'sent').forEach((o) => {
      const peers = main.filter((m) => m.from === o.from);
      if (fitsOffers(badges, [...sent, ...peers], o.swaps)) main.push({ ...o, alt: false });
      else if (fitsOffers(badges, sent, o.swaps)) alts.push({ ...o, alt: true });
    });
    const gain = (o) => (sideValue(o.swaps.map((w) => w.get)) || 0) - (sideValue(o.swaps.map((w) => w.give)) || 0);
    return [...sent, ...main, ...alts.sort((a, b) => gain(b) - gain(a))];
  }

  // Tira as propostas cujas cartas já chegaram, as antigas demais e as que não valem mais,
  // porque a carta oferecida saiu do inventário. Cada insígnia craftada desde então gastou uma de cada carta.
  function settleOffers(offers, details, now = Date.now()) {
    return offers.filter((o) => {
      if (now - o.at > OFFER_TTL_MS) return false;
      if (!o.before) return true; // ainda não aberta
      const expected = {};
      o.swaps.forEach((w) => {
        const key = `${w.badgeId}|${w.get.index}`;
        expected[key] = (expected[key] ?? o.before[key] ?? 0) + 1;
      });
      const arrived = Object.entries(expected).every(([key, qty]) => {
        const [id, index] = key.split('|');
        const badge = details.get(id);
        const crafted = badge && o.levels?.[id] !== undefined ? Math.max(0, badge.level - o.levels[id]) : 0;
        return badge && badge.cards[index]?.qty >= qty - crafted;
      });
      const giving = {};
      o.swaps.forEach((w) => {
        const key = `${w.badgeId}|${w.give.index}`;
        giving[key] = (giving[key] || 0) + 1;
      });
      const gone = Object.entries(giving).some(([key, n]) => {
        const [id, index] = key.split('|');
        const card = details.get(id)?.cards[index];
        return card && card.qty < n;
      });
      return !arrived && !gone;
    });
  }

  function buildTradeUrl(offer, token) {
    const partner = BigInt(offer.botId) - BigInt('76561197960265728');
    const q = new URLSearchParams({ partner: String(partner), token: offer.token, sbc: token });
    return `https://steamcommunity.com/tradeoffer/new/?${q}`;
  }

  // Procura as cartas no inventário parte por parte e para assim que acha todas.
  // `state` guarda o progresso: se a Steam falhar, a próxima chamada retoma dali.
  async function findItems(fetchPage, hashes, { pause = 500, retries = 4, onPage = () => {}, state = {} } = {}) {
    if (!state.left) Object.assign(state, { left: [...hashes], items: [], start: 0, page: 1, done: false });
    while (state.left.length && !state.done) {
      let data = null;
      for (let attempt = 1; !data; attempt++) {
        onPage(state.page, attempt);
        try {
          data = await fetchPage(state.start);
        } catch (e) {
          if (attempt >= retries || e instanceof SessionError) throw e;
          // Limite de consultas pede espera maior (15 s, 30 s, 60 s) que uma falha comum.
          await sleep(pause * (e instanceof BlockedError ? 30 : 6) * 2 ** (attempt - 1));
        }
      }
      for (const [id, asset] of Object.entries(data.rgInventory || {})) {
        const item = { ...asset, ...(data.rgDescriptions || {})[`${asset.classid}_${asset.instanceid}`] };
        const at = item.tradable ? state.left.indexOf(item.market_hash_name) : -1;
        if (at < 0) continue;
        state.left.splice(at, 1);
        state.items.push({ ...item, id });
      }
      state.done = !data.more || !(data.more_start > state.start);
      state.start = data.more_start;
      state.page += 1;
      if (state.left.length && !state.done) await sleep(pause);
    }
    return { items: state.items, missing: state.left };
  }

  // Aceita links de troca, um por linha.
  function parseTradeLinks(text) {
    const found = new Map();
    for (const m of String(text).matchAll(/partner=(\d+)&(?:amp;)?token=([\w-]+)/g)) {
      const id = String(BigInt(m[1]) + BigInt('76561197960265728'));
      found.set(id, { id, token: m[2] });
    }
    return [...found.values()];
  }

  // Perfis para ignorar, um por linha: link do perfil, link de troca ou SteamID64.
  function parseProfiles(text) {
    const out = { ids: [], vanity: [], invalid: [] };
    for (const item of String(text).split(/\s+/).filter(Boolean)) {
      const trade = item.match(/[?&]partner=(\d+)/);
      const id = trade ? String(BigInt(trade[1]) + BigInt('76561197960265728')) : item.match(/^(?:\S*\/profiles\/)?(7656\d{13})(?!\d)/)?.[1];
      const vanity = item.match(/steamcommunity\.com\/id\/([\w-]+)/i)?.[1];
      if (id) out.ids.push(id);
      else if (vanity) out.vanity.push(vanity);
      else out.invalid.push(item);
    }
    return out;
  }

  // Os seus bots vêm primeiro. Fora da lista do ASF, são tratados como "aceita qualquer carta".
  function withFavorites(bots, favorites) {
    const known = new Map(bots.map((b) => [b.id, b]));
    const mine = favorites.map((f) => ({ name: `Bot ${f.id.slice(-5)}`, any: true, ...known.get(f.id), ...f }));
    const ids = new Set(favorites.map((f) => f.id));
    return [...mine, ...bots.filter((b) => !ids.has(b.id))];
  }

  // ─── Regras de preço (sempre em centavos) ─────────────────────────────────

  function toBook(data) {
    const pairs = (flat) => {
      const out = [];
      for (let i = 0; i + 1 < (flat || []).length; i += 2)
        out.push([flat[i], flat[i + 1]]);
      return out;
    };
    return {
      sell: pairs(data.rgCompactSellOrders),
      buy: pairs(data.rgCompactBuyOrders),
      currency: data.eCurrency,
    };
  }

  // Preço por unidade que cobre a quantidade inteira, não só a primeira cópia.
  function buyNowPrice(book, qty) {
    if (!book) return null;
    let available = 0;
    for (const [price, count] of book.sell) {
      available += count;
      if (available >= qty) return price;
    }
    return null;
  }

  // Maior ordem de compra a cobrir. Uma ou duas cópias muito acima das outras ordens são atendidas
  // logo e saem da frente: cobri-las só encareceria a oferta.
  function topBid(book) {
    const [first, second] = book.buy;
    return second && first[1] <= 2 && second[0] < first[0] * 0.8 ? second : first;
  }

  // `own` é a ordem aberta da própria pessoa: se ela já é a maior, não há por que cobri-la.
  function orderPrice(book, own) {
    if (!book) return null;
    const sell = book.sell.length ? book.sell[0][0] : null;
    const isMine = (bid) => !!own && !!bid && own.price === bid[0] && bid[1] <= own.qty;
    const mine = isMine(book.buy[0]) || isMine(topBid(book));
    const buy = mine ? own.price : topBid(book)?.[0] ?? null;
    if (sell === null && buy === null) return null;
    if (buy === null) return Math.max(1, sell - 1);
    if (mine) return sell === null ? buy : Math.min(buy, sell);
    return sell === null ? buy + 1 : Math.min(buy + 1, sell);
  }

  // Preço que casa `qty` cartas com as ordens de compra abertas, sem contar a da própria pessoa.
  function quickPrice(book, qty, own) {
    let available = 0;
    for (const [price, count] of book?.buy || []) {
      available += own && own.price === price ? Math.max(0, count - own.qty) : count;
      if (available >= qty) return price;
    }
    return null;
  }

  // Quanto chega para quem vende: cada taxa incide sobre o valor recebido e tem um mínimo.
  function receivedFrom(paid, { steam, game, min }) {
    const total = (v) => v + Math.max(min, Math.floor(v * steam + 1e-9)) + Math.max(min, Math.floor(v * game + 1e-9));
    let value = Math.min(paid, Math.ceil(paid / (1 + steam + game)) + 2);
    while (value > 0 && total(value) > paid) value -= 1;
    return Math.max(0, value);
  }

  // Fundos e emoticons do inventário que podem virar gemas, um registro por item e situação de venda.
  function gemItems(assets, descriptions) {
    const byClass = new Map(descriptions.map((d) => [`${d.classid}_${d.instanceid}`, d]));
    const out = new Map();
    assets.forEach((a) => {
      const d = byClass.get(`${a.classid}_${a.instanceid}`);
      const tag = (category) => (d?.tags || []).find((t) => t.category === category);
      const kind = { item_class_3: 'background', item_class_4: 'emoticon' }[tag('item_class')?.internal_name];
      const args = (d?.owner_actions || []).map((x) => String(x.link).match(/GetGooValue\(\s*[^,]+,\s*[^,]+,\s*'?(\d+)'?\s*,\s*'?(\d+)'?\s*,\s*'?(\d+)/)).find(Boolean);
      if (!kind || !args) return;
      const key = `${d.market_hash_name}|${d.marketable ? 1 : 0}`;
      const item = out.get(key) || { key, hash: d.market_hash_name, name: d.name || d.market_hash_name, game: tag('Game')?.localized_tag_name || '', appid: args[1], type: args[2], border: args[3], kind, marketable: !!d.marketable, assetid: a.assetid, assetids: [], qty: 0 };
      const amount = Number(a.amount) || 1;
      item.qty += amount;
      // A Steam converte um item por vez: pilhas ficam só na comparação.
      if (amount === 1) item.assetids.push(a.assetid);
      out.set(key, item);
    });
    return [...out.values()];
  }

  // Compara o que chega para a pessoa, por unidade: em gemas, vendendo agora e anunciando.
  // `sack` é o valor recebido por um saco de 1.000 gemas.
  function gemVerdict({ goo, marketable, sell, bid }, sack, fees) {
    const gems = (goo * sack) / 1000;
    const now = marketable && bid > 0 ? receivedFrom(bid, fees) : 0;
    const later = marketable && sell > 0 ? receivedFrom(sell, fees) : 0;
    // No preço mínimo do Mercado não dá para baixar mais, e esses itens quase nunca têm comprador.
    const stuck = sell > 0 && sell <= fees.lowest;
    const best = now > gems ? 'now' : later > gems && !stuck ? 'later' : 'gems';
    return { gems, now, later, stuck, best };
  }

  // Itens que a pessoa quer ver, já comparados. Em `spare`, guarda uma cópia de cada, de preferência a que não pode ser vendida.
  function gemView(list, { kind = 'all', spare = false } = {}, sack, fees) {
    const kept = new Map();
    list.forEach((x) => (kept.has(x.hash) && x.marketable) || kept.set(x.hash, x.key));
    return list.filter((x) => kind === 'all' || x.kind === kind).flatMap((x) => {
      const qty = x.qty - (spare && kept.get(x.hash) === x.key ? 1 : 0);
      if (qty < 1) return [];
      const item = { ...x, qty, bid: x.book ? quickPrice(x.book, qty) || 0 : 0 };
      return [{ ...item, ...gemVerdict(item, sack, fees) }];
    });
  }

  // Maior comprador de cada item na página de venda múltipla da Steam.
  // Sem comprador, ela sugere um valor qualquer: por isso o resultado só vale junto com a menor venda.
  function multisellBids(doc) {
    const out = new Map();
    doc.querySelectorAll('input.market_multi_price_paid').forEach((el) => {
      const hash = hashFromHref(el.closest('tr')?.querySelector('a.market_listing_item_name_link')?.getAttribute('href'));
      if (hash) out.set(hash, parseMoney(el.getAttribute('value') || '') || 0);
    });
    return out;
  }

  // Um comprador de verdade fica sempre abaixo da menor venda, senão a venda já teria acontecido.
  const realBid = (bid, sell) => (bid > 0 && (!sell || bid < sell) ? bid : 0);

  // Itens de um lado da proposta. `others` são os de outros jogos, como skins, que o script não avalia.
  function parseOfferItems(el) {
    const items = new Map();
    let others = 0;
    (el ? [...el.querySelectorAll('.trade_item')] : []).forEach((x) => {
      const m = String(x.getAttribute('data-economy-item')).match(/^classinfo\/753\/(\d+)(?:\/(\d+))?(?:\/a:(\d+))?/);
      if (!m) return void (others += 1);
      const key = `${m[1]}/${m[2] || 0}`;
      items.set(key, (items.get(key) || 0) + (Number(m[3]) || 1));
    });
    return { items: [...items].map(([key, qty]) => ({ key, qty })), others };
  }

  // Dados de um item, tirados do balão que a Steam mostra ao passar o mouse.
  function parseHover(text) {
    const json = String(text).match(/BuildHover\(\s*'[^']*'\s*,\s*(\{.*\})\s*[,)]/)?.[1];
    if (!json) return null;
    const d = JSON.parse(json);
    const tag = (category) => Object.values(d.tags || {}).find((t) => t.category === category);
    const appid = Number(tag('Game')?.internal_name?.match(/^app_(\d+)$/)?.[1]) || Number(d.market_fee_app) || 753;
    return { hash: d.market_hash_name || '', name: d.name || d.market_hash_name || '???', appid, game: tag('Game')?.name || String(appid),
      card: tag('item_class')?.internal_name === 'item_class_2', foil: tag('cardborder')?.internal_name === 'cardborder_1', marketable: !!Number(d.marketable) };
  }

  // O que a proposta muda nas insígnias da pessoa. `badges` traz as cartas que ela tem hoje, antes da troca.
  function offerImpact(badges, give, get) {
    const out = { broken: [], completed: [], last: [], missing: [], idle: 0, unread: 0 };
    const moved = new Map();
    const move = (rows, sign) => rows.filter((r) => r.card).forEach((r) => {
      const badge = badges.get(`${r.appid}${r.foil ? '-foil' : ''}`);
      const i = badge ? badge.cards.findIndex((c) => c.hash === r.hash || (!c.hash && c.guesses.includes(r.hash))) : -1;
      if (i < 0) return void (out.unread += 1);
      if (!moved.has(badge)) moved.set(badge, badge.cards.map(() => ({ give: 0, get: 0 })));
      moved.get(badge)[i][sign] += r.qty;
    });
    move(give, 'give');
    move(get, 'get');
    moved.forEach((list, badge) => {
      const left = levelsLeft(badge);
      if (!left) return void (out.idle += sum(list.map((m) => m.get)));
      const after = { ...badge, cards: badge.cards.map((c, i) => ({ ...c, qty: Math.max(0, c.qty - list[i].give + list[i].get) })) };
      const change = readySets(after) - readySets(badge);
      if (change < 0) out.broken.push({ name: badge.name, n: -change });
      if (change > 0) out.completed.push({ name: badge.name, n: change });
      badge.cards.forEach((c, i) => {
        if (c.qty > 0 && !after.cards[i].qty) out.last.push({ name: `${c.name} (${badge.name})`, n: 1 });
        if (!c.qty && list[i].get > list[i].give) out.missing.push({ name: `${c.name} (${badge.name})`, n: 1 });
      });
    });
    return out;
  }

  // Lucro de um pacote de cartas em cada caminho, já sem as taxas. `cards` são as menores vendas das cartas do jogo.
  // As gemas que a pessoa tem custam o que renderiam à venda; as que faltam, o preço de compra do saco.
  function packVerdict({ goo, bid, sell, cards }, { owned, sack, sackAsk }, fees) {
    const have = Math.min(goo, owned);
    const cost = (have * sack + (goo - have) * sackAsk) / 1000;
    const gets = (cents) => (cents > 0 ? receivedFrom(cents, fees) : 0);
    const profit = (value) => (value ? Math.round(value - cost) : null);
    const now = gets(realBid(bid, sell));
    const later = gets(sell);
    // Três cartas por pacote. Falta preço de alguma: não dá para calcular a média.
    const open = cards?.length && cards.every((c) => c > 0) ? (3 * sum(cards.map(gets))) / cards.length : 0;
    return { cost, now, later, open, profit: { now: profit(now), later: profit(later), open: profit(open) } };
  }

  function parseFees(html) {
    const raw = html.match(/g_rgWalletInfo\s*=\s*(\{.*?\});/)?.[1];
    if (!raw) return null;
    const w = JSON.parse(raw);
    const fees = { steam: Number(w.wallet_fee_percent), game: Number(w.wallet_publisher_fee_percent_default), min: Number(w.wallet_fee_minimum) };
    const least = Number(w.wallet_market_minimum) || 1;
    return Object.values(fees).every((n) => n >= 0) ? { ...fees, lowest: least + 2 * Math.max(fees.min, 0) } : null;
  }

  function unitPrice(book, qty, mode, override, own) {
    if (mode !== 'order') return buyNowPrice(book, qty);
    const suggested = orderPrice(book, own);
    if (suggested === null || !(override > 0)) return suggested;
    const sell = book.sell.length ? book.sell[0][0] : Infinity;
    return Math.min(override, sell);
  }

  // Custo de `count` sets novos, ou null se faltar preço de alguma carta.
  function newSetCost(badge, count, { books, mode, overrides = {} }) {
    let total = 0;
    for (const card of cardsForNewSets(badge, count)) {
      const price = unitPrice(books[card.hash], card.need, mode, overrides[card.hash], card.order);
      if (price === null) return null;
      total += price * card.need;
    }
    return total;
  }

  // Escolhe os sets mais baratos. O custo de cada set seguinte da mesma insígnia
  // nunca diminui, então pegar sempre o próximo mais barato dá o menor total.
  function planSets({ badges, books, needed, useReady, mode, overrides = {}, excluded = new Set() }) {
    const readyTotal = badges.reduce((sum, b) => sum + readySets(b), 0);
    const usedReady = useReady ? Math.min(needed, readyTotal) : 0;
    const opts = { books, mode, overrides };
    const state = badges
      .filter((b) => !excluded.has(b.id) && b.cards.length)
      .map((badge) => ({ badge, sets: 0, cost: 0 }));
    let remaining = needed - usedReady;
    let lastSet = 0; // o custo por set só cresce, então o último escolhido é o mais caro

    while (remaining > 0) {
      let best = null;
      for (const s of state) {
        if (s.sets >= maxNewSets(s.badge)) continue;
        const cost = newSetCost(s.badge, s.sets + 1, opts);
        if (cost === null) continue;
        const extra = cost - s.cost;
        if (!best || extra < best.extra) best = { s, cost, extra };
      }
      if (!best) break;
      best.s.sets += 1;
      best.s.cost = best.cost;
      lastSet = best.extra;
      remaining -= 1;
    }

    const picks = state
      .filter((s) => s.sets > 0)
      .map((s) => ({
        ...s,
        items: cardsForNewSets(s.badge, s.sets).map((c) => ({
          ...c,
          price: unitPrice(books[c.hash], c.need, mode, overrides[c.hash], c.order),
        })),
        waiting: cardsOnOrder(s.badge, s.sets),
      }))
      .sort((a, b) => a.cost / a.sets - b.cost / b.sets);
    return {
      readyTotal,
      usedReady,
      picks,
      total: picks.reduce((sum, p) => sum + p.cost, 0),
      missingSets: remaining,
      lastSet,
    };
  }

  // Hashes do plano que precisam das ofertas completas. A busca já traz a menor venda, que basta
  // para comprar 1 unidade; com 2 ou mais, ou para criar ordem, é preciso ver as outras ofertas.
  function estimatedHashes(picks, books, mode) {
    const items = picks.flatMap((p) => p.items).filter((c) => mode === 'order' || c.need > 1);
    return [...new Set(items.map((c) => c.hash).filter((h) => books[h]?.est))];
  }

  // ─── Valores ──────────────────────────────────────────────────────────────

  function parseMoney(text) {
    const m = String(text).match(/\d[\d.,\s]*/);
    if (!m) return null;
    const num = m[0].replace(/\s/g, '').replace(/[.,]+$/, '');
    const dec = num.match(/[.,](\d{1,2})$/);
    const whole = (dec ? num.slice(0, dec.index) : num).replace(/[.,]/g, '');
    return parseInt(whole || '0', 10) * 100 + (dec ? parseInt(dec[1].padEnd(2, '0'), 10) : 0);
  }

  // Escreve o valor no mesmo formato (moeda e separadores) de um exemplo da Steam.
  function formatLike(sample, cents) {
    const m = String(sample).match(/\d[\d.,]*/);
    if (!m) return (cents / 100).toFixed(2);
    const dec = m[0].match(/([.,])\d{2}$/);
    const sep = dec ? dec[1] : ',';
    const group = sep === ',' ? '.' : ',';
    const [whole, frac] = (cents / 100).toFixed(2).split('.');
    const number = whole.replace(/\B(?=(\d{3})+$)/g, group) + sep + frac;
    return sample.replace(m[0], number);
  }

  // ─── Compra ───────────────────────────────────────────────────────────────

  const buildMultisellUrls = (items, token) => buildMultibuyUrls(items, token, ITEMS_PER_PURCHASE, 'multisell', { contextid: '6' });
  function buildMultibuyUrls(items, token, perPage = ITEMS_PER_PURCHASE, page = 'multibuy', extra = {}) {
    const urls = [];
    for (let i = 0; i < items.length; i += perPage) {
      const q = new URLSearchParams({ appid: '753', ...extra });
      items.slice(i, i + perPage).forEach((it) => {
        q.append('items[]', it.hash);
        q.append('qty[]', String(it.qty));
      });
      q.append('sbc', token);
      urls.push(`https://steamcommunity.com/market/${page}?${q}`);
    }
    return urls;
  }

  function isExpectedCard(desc, appid, foil) {
    if (!desc || Number(desc.market_fee_app) !== Number(appid)) return false;
    const tag = (category) =>
      (desc.tags || []).find((t) => t.category === category)?.internal_name;
    return (
      tag('item_class') === 'item_class_2' &&
      tag('cardborder') === (foil ? 'cardborder_1' : 'cardborder_0')
    );
  }

  // ─── Leitura das páginas ──────────────────────────────────────────────────

  function ownText(el) {
    if (!el) return '';
    return [...el.childNodes]
      .filter((n) => n.nodeType === 3)
      .map((n) => n.textContent.trim())
      .filter(Boolean)
      .join(' ');
  }

  // "Level 4, 400 XP" → 4; "100 XP" → 0
  function parseLevel(text) {
    const m = String(text).replace(/\d{1,3}(?:[.,\u00a0\u202f]\d{3})*\s*XP/i, '').match(/\d+/);
    return m ? parseInt(m[0], 10) : 0;
  }

  function hashFromHref(href) {
    const m = String(href || '').match(/\/market\/listings\/753\/([^?#]+)/);
    if (!m) return null;
    try {
      return decodeURIComponent(m[1]);
    } catch {
      return null;
    }
  }

  function badgeInfo(url) {
    const m = String(url).match(/\/gamecards\/(\d+)/);
    if (!m) return null;
    const foil = /[?&]border=1/.test(url);
    return { appid: Number(m[1]), foil, id: `${m[1]}${foil ? '-foil' : ''}` };
  }

  function parseBadgePage(doc, pageUrl, name = '') {
    const info = badgeInfo(pageUrl);
    if (!info) return null;
    const cardEls = [...doc.querySelectorAll('.badge_card_set_card')];
    if (!cardEls.length) return null; // bloqueio, erro ou página sem cartas

    const hashes = [
      ...new Set(
        [...doc.querySelectorAll('a[href*="/market/listings/753/"]')]
          .map((a) => hashFromHref(a.getAttribute('href')))
          .filter((h) => h && h.startsWith(`${info.appid}-`))
      ),
    ];
    const suffixes = info.foil
      ? [' (Foil)', ' (Foil Trading Card)']
      : ['', ' (Trading Card)'];

    const cards = cardEls.map((el) => {
      const owned = el.classList.contains('owned');
      const cardName = ownText(el.querySelector('.badge_card_set_title')) || '???';
      const m = el
        .querySelector('.badge_card_set_text_qty')
        ?.textContent.match(/\((\d+)\)/);
      // No Mercado, "Carta (1/5)" vira "Carta (1-5)".
      const marketName = cardName.replace(/\//g, '-');
      const guesses = suffixes.map((s) => `${info.appid}-${marketName}${s}`);
      return {
        name: cardName,
        qty: m ? parseInt(m[1], 10) : owned ? 1 : 0,
        img: el.querySelector('img.gamecard')?.getAttribute('src') || '',
        owned,
        hash: guesses.find((g) => hashes.includes(g)) || null,
        guesses,
      };
    });

    const levelEl = [...doc.querySelectorAll('.badge_current .badge_info_description > div')]
      .find((d) => !d.className && /XP/i.test(d.textContent));
    const level = parseLevel(levelEl ? levelEl.textContent : '');
    const craftable = !!doc.querySelector('.badge_craft_button');
    const max = info.foil ? MAX_LEVEL_FOIL : MAX_LEVEL;
    const badge = {
      ...info,
      name,
      pageUrl,
      level,
      // Passou do limite comum, ou ainda dá para craftar nele: é insígnia de evento.
      event: level > max || (level >= max && craftable) || (!info.foil && EVENT_NAME.test(name)),
      cards,
    };
    return withCounts(badge);
  }

  // Dados do botão "Criar insígnia" da Steam. Sem o botão, a Steam não deixa criar.
  function craftArgs(doc, badge) {
    const all = [...doc.querySelectorAll('.badge_craft_button[onclick]')]
      .map((el) => el.getAttribute('onclick').match(/Profile_CraftGameBadge\(\s*'[^']*'\s*,\s*'?(\d+)'?\s*,\s*'?(\d+)'?\s*,\s*'?(\d+)'?(?:\s*,\s*'?(\d+)'?)?/))
      .filter((m) => m && Number(m[1]) === Number(badge.appid) && (m[3] === '1') === !!badge.foil)
      .map((m) => ({ appid: m[1], series: m[2], border: m[3], levels: Number(m[4]) || 1 }));
    return all.sort((a, b) => b.levels - a.levels)[0] || null;
  }

  function withCounts(badge) {
    const sets = readySets(badge);
    const canGrow = maxNewSets(badge) > 0;
    badge.cards.forEach((c) => {
      c.neededForNext = canGrow ? Math.max(0, sets + 1 - c.qty) : 0;
      c.surplus = Math.max(0, c.qty - sets);
    });
    return { ...badge, sets };
  }

  // Dados da própria conta: já trazem o nome exato de cada carta no Mercado.
  function parseBadgeInfo(json, row) {
    const data = json && json.eresult === 1 ? json.badgedata : null;
    if (!data || !(data.rgCards || []).length) return null;
    const decode = (h) => {
      try {
        return decodeURIComponent(h);
      } catch {
        return h;
      }
    };
    const level = Number(data.level) || 0;
    const max = row.foil ? MAX_LEVEL_FOIL : MAX_LEVEL;
    return withCounts({
      id: row.id,
      appid: row.appid,
      foil: row.foil,
      name: row.name,
      pageUrl: row.pageUrl,
      level,
      event: !data.bMaxed && (level >= max || (!row.foil && EVENT_NAME.test(row.name))),
      cards: data.rgCards.map((c) => ({
        name: c.title || c.name || '???',
        qty: Number(c.owned) || 0,
        img: c.imgurl || '',
        owned: Number(c.owned) > 0,
        hash: c.markethash ? decode(c.markethash) : null,
        guesses: [],
      })),
    });
  }

  // Jogos com cartas no inventário. A página de insígnias não mostra as cartas das que estão no máximo.
  function inventoryGames(descriptions, profileUrl) {
    const games = new Map();
    descriptions.forEach((d) => {
      const tag = (category) => (d.tags || []).find((t) => t.category === category);
      const appid = tag('Game')?.internal_name.match(/^app_(\d+)$/)?.[1];
      if (!appid || tag('item_class')?.internal_name !== 'item_class_2') return;
      const foil = tag('cardborder')?.internal_name === 'cardborder_1';
      const pageUrl = `${profileUrl.replace(/\/$/, '')}/gamecards/${appid}/${foil ? '?border=1' : ''}`;
      const info = badgeInfo(pageUrl);
      if (!games.has(info.id)) games.set(info.id, { ...info, pageUrl, name: badgeName(tag('Game').localized_tag_name || appid, foil) });
    });
    return [...games.values()];
  }

  const badgeName = (game, foil) => game + (foil && !/foil|brilhante/i.test(game) ? L(' (brilhante)', ' (foil)') : '');

  function parseBadgeRows(doc) {
    const badges = [];
    doc.querySelectorAll('.badge_row').forEach((row) => {
      const href = row.querySelector('a.badge_row_overlay')?.getAttribute('href');
      const info = href && badgeInfo(href);
      if (!info) return;
      // A lista mostra no máximo 5 miniaturas; a conta certa está no texto ("8 of 15"). Em alguns idiomas o total vem antes.
      const counts = row.querySelector('.badge_progress_info')?.textContent.match(/\d+/g) || [];
      const [owned, total] = counts.length === 2
        ? counts.map(Number).sort((a, b) => a - b)
        : [row.querySelectorAll('.badge_progress_card.owned').length, row.querySelectorAll('.badge_progress_card').length];
      const craftable = !!row.querySelector('.badge_craft_button');
      if (!total && !craftable) return;
      const game =
        ownText(row.querySelector('.badge_title')).replace(/\s+Badge$/i, '').trim() ||
        row.querySelector('.badge_info_title, .badge_empty_name')?.textContent.trim() ||
        '???';
      badges.push({
        ...info,
        name: badgeName(game, info.foil),
        pageUrl: href,
        owned,
        missing: Math.max(0, total - owned),
        ready: craftable || (total > 0 && owned === total),
      });
    });
    return badges;
  }

  // Insígnias comuns que já estão no nível máximo (500 XP).
  function maxedGames(doc) {
    return [...doc.querySelectorAll('.badge_row')].flatMap((row) => {
      const info = badgeInfo(row.querySelector('a.badge_row_overlay')?.getAttribute('href') || '');
      const xp = row.textContent.match(/(\d[\d.,]*)\s*XP/i);
      return info && !info.foil && xp && Number(xp[1].replace(/\D/g, '')) >= MAX_LEVEL * XP_PER_SET ? [info.id] : [];
    });
  }

  function lastPage(doc) {
    const nums = [...doc.querySelectorAll('.profile_paging .pagelink, .profile_paging .page_current')]
      .map((el) => parseInt(el.textContent, 10))
      .filter(Number.isFinite);
    return Math.max(1, ...nums);
  }

  // ─── Rede ─────────────────────────────────────────────────────────────────

  class BlockedError extends Error {}
  // Sessão expirada também para tudo: as próximas consultas falhariam do mesmo jeito.
  class SessionError extends BlockedError {}
  const sessionText = () => L('A sua sessão na Steam expirou. Entre de novo na Steam e recarregue esta página.', 'Your Steam session expired. Sign in to Steam again and reload this page.');
  let signedIn = null;
  const wasSignedIn = () => (signedIn ??= [...document.scripts].some((el) => /g_steamID\s*=\s*"\d+"/.test(el.textContent)));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function request(url, headers, timeout = 15000) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeout);
    try {
      const res = await fetch(url, { credentials: 'include', headers, signal: ctrl.signal });
      if (res.status === 429) {
        GM_setValue('sbc_blocked', Date.now());
        throw new BlockedError('A Steam limitou as consultas.');
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const text = await res.text();
      // Sem sessão, a Steam manda para a tela de entrada ou mostra a página como visitante.
      if (/\/login\//.test(res.url || '') || (wasSignedIn() && /g_steamID\s*=\s*false/.test(text))) throw new SessionError('Sessão expirada.');
      return text;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchDoc(url) {
    return new DOMParser().parseFromString(await request(url), 'text/html');
  }

  async function loadBadge(row, own) {
    if (own) {
      try {
        const url = row.pageUrl
          .replace(/\/gamecards\/(\d+)\/?/, '/ajaxgetbadgeinfo/$1')
          .replace(/#.*$/, '');
        const badge = parseBadgeInfo(JSON.parse(await request(url)), row);
        if (badge) return badge;
      } catch (e) {
        if (e instanceof BlockedError) throw e;
      }
    }
    return parseBadgePage(await fetchDoc(row.pageUrl), row.pageUrl, row.name);
  }

  // A consulta por jogo custa o mesmo em qualquer bot, e os pequenos quase nunca têm a carta.
  // Primeiro os de 20 a 100 mil itens; os acima disso demoram na proposta e vêm depois.
  function sortBots(bots) {
    const size = (b) => {
      const n = b.TotalInventoryCount;
      if (n > 100000) return 2;
      return n > 20000 ? 0 : n > 5000 ? 1 : 3;
    };
    return [...bots].sort(
      (a, b) =>
        size(a) - size(b) ||
        b.MatchEverything - a.MatchEverything ||
        b.TotalItemsCount - a.TotalItemsCount
    );
  }

  // Número e nome públicos de um perfil. `path` é "id/apelido" ou "profiles/número".
  async function loadProfile(path) {
    const xml = await request(`https://steamcommunity.com/${path}/?xml=1`);
    const id = xml.match(/<steamID64>(\d{17})<\/steamID64>/)?.[1];
    return id ? { id, name: xml.match(/<steamID><!\[CDATA\[([\s\S]*?)\]\]><\/steamID>/)?.[1] || '' } : null;
  }

  // Versões antigas guardavam só o número.
  const ignoredBots = () =>
    (GM_getValue('sbc_ignored_bots') || []).map((b) => (typeof b === 'string' ? { id: b, name: '' } : b));
  const saveIgnored = (list) => GM_setValue('sbc_ignored_bots', [...new Map(list.map((b) => [b.id, b])).values()]);

  function isNewer(latest, current) {
    const [a, b] = [latest, current].map((v) => String(v).split('.').map(Number));
    for (let i = 0; i < 3; i++) if ((a[i] || 0) !== (b[i] || 0)) return (a[i] || 0) > (b[i] || 0);
    return false;
  }

  // Versão publicada no GitHub, no mesmo arquivo do link de instalação. Vai sem cookies.
  async function loadLatest() {
    const text = await getExternal(INSTALL_URL, true);
    const version = text.match(/@version\s+(\d+(?:\.\d+)*)/)?.[1];
    if (!version) throw new Error('versão');
    return version;
  }

  // `fresh` ignora a cópia guardada pelo navegador.
  const getExternal = (url, fresh = false) =>
    new Promise((resolve, reject) =>
      GM_xmlhttpRequest({
        method: 'GET',
        url,
        anonymous: true,
        nocache: fresh,
        timeout: 20000,
        onload: (r) => (r.status === 200 ? resolve(r.responseText) : reject(new Error(`HTTP ${r.status}`))),
        onerror: () => reject(new Error('rede')),
        ontimeout: () => reject(new Error('tempo')),
      })
    );

  // Lista pública de bots do ASF. Vai sem cookies: nada da sua conta é enviado.
  async function loadBots() {
    const cached = GM_getValue('sbc_bots');
    if (cached && Date.now() - cached.at < BOTS_TTL_MS) return cached.bots;
    const text = await getExternal(BOTS_URL);
    const bots = sortBots(
      (JSON.parse(text).Result || []).filter(
        (b) => b.TradeToken && b.SteamIDText && (b.MatchableTypes || []).includes(TRADING_CARD_TYPE)
      )
    )
      .map((b) => ({ id: b.SteamIDText, name: b.Nickname || b.SteamIDText, token: b.TradeToken, any: !!b.MatchEverything }));
    GM_setValue('sbc_bots', { at: Date.now(), bots });
    return bots;
  }

  // Preço de referência dos sets de todos os jogos. Vai sem cookies e fica guardado por 12 horas.
  async function loadSetPrices() {
    const cached = GM_getValue('sbc_sets');
    if (cached && Date.now() - cached.at < SETS_TTL_MS) return cached.sets;
    const text = (html) => (html.includes('&') ? new DOMParser().parseFromString(html, 'text/html').documentElement.textContent : html);
    const sets = parseSetPrices(JSON.parse(await getExternal(SETS_URL)), text);
    if (!Object.keys(sets).length) throw new Error('lista vazia');
    GM_setValue('sbc_sets', { at: Date.now(), sets });
    return sets;
  }
  const wantsAuto = () => GM_getValue('sbc_auto') !== false;
  const wantsOthers = () => GM_getValue('sbc_others') !== false;

  // Casa as cartas pelo nome; se houver nome repetido ou diferente, vale a posição.
  function alignQty(mine, theirs) {
    if (mine.length !== theirs.length) return null;
    const byName = new Map(theirs.map((c) => [c.name, c.qty]));
    const safe = byName.size === theirs.length && mine.every((c) => byName.has(c.name));
    return mine.map((c, i) => (safe ? byName.get(c.name) : theirs[i].qty));
  }

  // Quantidades de cartas de um bot num jogo: uma página leve, nunca o inventário inteiro.
  const botCards = new Map();
  async function loadBotCards(bot, badge) {
    const key = `${bot.id}|${badge.id}`;
    const hit = botCards.get(key);
    if (hit && Date.now() - hit.at < BOT_CARDS_TTL_MS) return hit.qty;
    const url = `https://steamcommunity.com/profiles/${bot.id}/gamecards/${badge.appid}/${badge.foil ? '?border=1' : ''}`;
    const theirs = parseBadgePage(await fetchDoc(url), url);
    const qty = theirs ? alignQty(badge.cards, theirs.cards) : null;
    botCards.set(key, { at: Date.now(), qty });
    return qty;
  }

  // Valor somado de um lado da troca; nulo se faltar o preço de alguma carta.
  const sideValue = (cards) =>
    cards.length && cards.every((c) => c.value > 0) ? cards.reduce((total, c) => total + c.value, 0) : null;

  const newToken = () => Math.random().toString(36).slice(2) + Date.now().toString(36);

  async function marketQuery(route, action, ...params) {
    const q = new URLSearchParams({ q: action, qp: JSON.stringify(params) });
    const text = await request(`https://steamcommunity.com/market/${route}?${q}`, {
      'x-valve-request-type': 'queryAction',
    });
    return JSON.parse(text).data;
  }

  async function loadOrders() {
    const items = [];
    for (let total = 1; items.length < total; ) {
      const res = await marketQuery('actions', 'QueryMyBuyOrders', items.length, 100, true);
      if (res?.eResult !== 1) throw new Error('Ordens não lidas');
      total = Number(res.cTotal) || 0;
      if (items.length < total && !res.rgItems?.length) return { orders: parseOrders(items), partial: true };
      items.push(...(res.rgItems || []));
    }
    return { orders: parseOrders(items), partial: false };
  }

  // Cópias que o Mercado aceita, pelo nome da carta.
  function marketableCards(assets, descriptions) {
    const byClass = new Map(descriptions.map((d) => [`${d.classid}_${d.instanceid}`, d]));
    const out = {};
    assets.forEach((a) => {
      const d = byClass.get(`${a.classid}_${a.instanceid}`);
      if (d?.marketable) out[d.market_hash_name] = (out[d.market_hash_name] || 0) + (Number(a.amount) || 1);
    });
    return out;
  }

  // Itens da Steam no inventário da própria conta.
  async function loadInventory() {
    const steamId = [...document.scripts].map((el) => el.textContent.match(/g_steamID\s*=\s*"(\d{17})"/)?.[1]).find(Boolean);
    if (!steamId) throw new Error('Conta não identificada');
    const descriptions = [];
    const assets = [];
    for (let start = ''; start !== null; ) {
      const q = new URLSearchParams({ l: L('brazilian', 'english'), count: '2000', ...(start && { start_assetid: start }) });
      const data = JSON.parse(await request(`https://steamcommunity.com/inventory/${steamId}/753/6?${q}`, undefined, 30000));
      if (!data) throw new Error('Inventário não lido');
      descriptions.push(...(data.descriptions || []));
      assets.push(...(data.assets || []));
      start = data.more_items && data.last_assetid && data.last_assetid !== start ? data.last_assetid : null;
      if (start) await sleep(FETCH_DELAY_MS * 3);
    }
    return { descriptions, assets };
  }

  // Lê as insígnias com cartas no inventário que não estão na lista, como as de nível máximo.
  async function loadExtras(rows, extras, onProgress) {
    const profileUrl = new URL(document.querySelector('#global_actions a.user_avatar').getAttribute('href'), location.href).href;
    const { descriptions, assets } = await loadInventory();
    const known = new Set(rows.map((r) => r.id));
    const todo = inventoryGames(descriptions, profileUrl).filter((r) => !known.has(r.id) && !extras.has(r.id));
    const read = await runBatches(todo, async (r) => {
      const d = await loadBadge(r, true);
      if (d) extras.set(d.id, d);
      return !!d;
    }, onProgress);
    if (read.some((ok) => !ok)) throw new Error('Parte das insígnias não foi lida');
    return marketableCards(assets, descriptions);
  }

  // Poucas consultas ao mesmo tempo, cada uma com uma pausa depois. Uma resposta lenta não segura
  // as outras. Se a Steam limitar, nenhuma nova consulta começa.
  async function runBatches(items, fn, onProgress = () => {}) {
    const out = new Array(items.length).fill(null);
    let next = 0;
    let done = 0;
    let blocked = null;
    const worker = async () => {
      while (next < items.length && !blocked) {
        const i = next++;
        try {
          out[i] = await fn(items[i]);
        } catch (e) {
          if (e instanceof BlockedError) {
            blocked = blocked || e;
            return;
          }
        }
        if (blocked) return;
        onProgress(++done, items.length);
        if (next < items.length) await sleep(FETCH_DELAY_MS);
      }
    };
    await Promise.all(Array.from({ length: Math.min(FETCH_CONCURRENCY, items.length) }, worker));
    if (blocked) throw blocked;
    return out;
  }

  // Confirma na Steam que o nome é mesmo da carta, e não de um fundo ou emoticon.
  async function resolveHash(card, badge) {
    if (card.hash) return card.hash;
    for (const guess of card.guesses) {
      const desc = await marketQuery('actions', 'QueryDescription', 753, guess);
      if (isExpectedCard(desc, badge.appid, badge.foil)) return (card.hash = guess);
    }
    return null;
  }

  // Separa os jogos em grupos para a consulta de preços. Cartas comuns e brilhantes não se misturam.
  function searchGroups(badges, size = GAMES_PER_SEARCH) {
    return [false, true].flatMap((foil) => {
      const same = badges.filter((b) => !!b.foil === foil);
      return Array.from({ length: Math.ceil(same.length / size) }, (_, i) => same.slice(i * size, (i + 1) * size));
    });
  }

  // Preço estimado de todas as cartas de um grupo de jogos (até 100 cartas por página).
  // Pode estar centavos atrasado: o que entra no plano é confirmado com loadBook.
  const gameCache = new Map();
  async function loadGroupPrices(badges) {
    const byApp = new Map(badges.map((b) => [String(b.appid), new Map()]));
    let start = 0;
    let total = 1;
    while (start < total && start < 60 * badges.length) {
      const res = await marketQuery('actions', 'Search', {
        appid: 753, strQuery: '', start, count: 100,
        filters: { Game: badges.map((b) => `app_${b.appid}`), item_class: ['item_class_2'], cardborder: [`cardborder_${badges[0].foil ? 1 : 0}`] },
      });
      const results = (res && res.results) || [];
      if (!results.length) break;
      // O nome no Mercado começa com o número do jogo: "220-Carta".
      results.forEach((x) => byApp.get(x.strHash.split('-')[0])?.set(x.strHash, parseMoney(x.strMinSellSubtotal || '')));
      total = res.total_count || 0;
      start += results.length;
    }
    badges.forEach((b) => gameCache.set(b.id, { at: Date.now(), prices: byApp.get(String(b.appid)), full: start > 0 && start >= total }));
  }

  // Menor venda dos itens de um grupo de jogos: por padrão, fundos e emoticons.
  async function loadItemPrices(appids, classes = ['item_class_3', 'item_class_4']) {
    const out = new Map();
    for (let start = 0, total = 1; start < total; ) {
      const res = await marketQuery('actions', 'Search', {
        appid: 753, strQuery: '', start, count: 100,
        filters: { Game: appids.map((id) => `app_${id}`), item_class: classes },
      });
      const results = res?.results || [];
      if (!results.length) break;
      // O número de ordens de compra desta busca vem sempre zerado: não serve para saber se há comprador.
      results.forEach((x) => out.set(x.strHash, parseMoney(x.strMinSellSubtotal || '')));
      total = res.total_count || 0;
      start += results.length;
    }
    return out;
  }

  const chunks = (list, size) => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

  // Maior comprador de muitos itens com poucas consultas. O que a Steam não respondeu fica fora do resultado.
  // A página costuma falhar por alguns segundos e voltar: só os blocos que falharam são pedidos de novo.
  async function loadBids(hashes, onProgress = () => {}) {
    const out = new Map();
    const groups = chunks(hashes, ITEMS_PER_BID);
    let left = groups;
    let done = 0;
    for (let round = 0; left.length && round < BID_ROUNDS; round += 1) {
      if (round) await sleep(1000);
      const failed = [];
      await runBatches(left, async (group) => {
        const bids = await fetchDoc(buildMultisellUrls(group.map((hash) => ({ hash, qty: 1 })), 'x')[0].replace(/&sbc=x$/, '')).then(multisellBids).catch((e) => {
          if (e instanceof BlockedError) throw e;
          return new Map();
        });
        bids.forEach((v, hash) => out.set(hash, v));
        if (!bids.size) failed.push(group);
        else onProgress((done += 1), groups.length);
      });
      left = failed;
    }
    return out;
  }

  // As gemas dependem só do jogo, e o valor é fixo: fica guardado entre as visitas.
  async function loadGoo(item) {
    const data = JSON.parse(await request(`https://steamcommunity.com/auction/ajaxgetgoovalueforitemtype/?${new URLSearchParams({ appid: item.appid, item_type: item.type, border_color: item.border })}`));
    const goo = Number(data?.goo_value);
    if (data?.success !== 1 || !(goo >= 0)) throw new Error('Gemas não lidas');
    return goo;
  }

  async function loadGamePrices(badge) {
    if (!hasGamePrices(badge)) await loadGroupPrices([badge]);
    return gameCache.get(badge.id).prices;
  }

  // Com a lista completa do jogo, carta que não está nela não tem anúncio.
  const hasAllPrices = (badge) => hasGamePrices(badge) && !!gameCache.get(badge.id).full;
  const hasGamePrices = (badge) => Date.now() - (gameCache.get(badge.id)?.at || 0) < PRICE_TTL_MS;
  // Custo do set inteiro na Steam, se todas as cartas dele têm preço lido.
  const gameSetPrice = (id, cards) => {
    const prices = [...(gameCache.get(id)?.prices.values() || [])];
    return prices.length === cards && prices.every((c) => c > 0) ? sum(prices) : 0;
  };
  const cheapestCard = () => {
    let min = Infinity;
    gameCache.forEach(({ prices }) => prices.forEach((c) => { if (c > 0 && c < min) min = c; }));
    return Number.isFinite(min) ? min : 0;
  };

  const priceCache = new Map();
  const isFresh = (hash) => {
    const hit = priceCache.get(hash);
    return !!hit && !!hit.book && Date.now() - hit.at < PRICE_TTL_MS;
  };

  // Preços lidos há pouco valem também depois de recarregar a página. As cartas da pessoa são sempre relidas.
  function savePrices(currency) {
    const fresh = (map) => [...map].filter(([, v]) => Date.now() - v.at < PRICE_TTL_MS);
    GM_setValue('sbc_prices', {
      currency,
      games: fresh(gameCache).map(([id, v]) => [id, { at: v.at, prices: [...v.prices], full: v.full }]),
      cards: fresh(priceCache).filter(([, v]) => v.book),
    });
  }
  function restorePrices(currency) {
    const saved = GM_getValue('sbc_prices');
    if (!saved || saved.currency !== currency) return;
    saved.games.forEach(([id, v]) => gameCache.has(id) || gameCache.set(id, { at: v.at, prices: new Map(v.prices), full: v.full }));
    saved.cards.forEach(([hash, v]) => priceCache.has(hash) || priceCache.set(hash, v));
  }

  async function loadBook(hash) {
    const hit = priceCache.get(hash);
    if (hit && Date.now() - hit.at < PRICE_TTL_MS) return hit.book;
    const res = await marketQuery('orderbook', 'Load', 753, hash);
    const book = res && res.success && res.data ? toBook(res.data) : null;
    priceCache.set(hash, { at: Date.now(), book });
    return book;
  }

  function escapeHtml(t) {
    return String(t)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  // JSON seguro para embutir num <script>
  function scriptJson(value) {
    return JSON.stringify(value).replace(/</g, '\\u003c');
  }

  function waitForElement(selector, timeout = 10000) {
    return new Promise((resolve) => {
      const el = document.querySelector(selector);
      if (el) return resolve(el);
      const obs = new MutationObserver(() => {
        const found = document.querySelector(selector);
        if (found) {
          obs.disconnect();
          resolve(found);
        }
      });
      obs.observe(document.body, { childList: true, subtree: true });
      setTimeout(() => {
        obs.disconnect();
        resolve(null);
      }, timeout);
    });
  }

  // ─── Botão do relatório ───────────────────────────────────────────────────
  let redrawBadge = () => {};
  // `label` devolve o texto no idioma atual; sem `onClick`, o botão fica desligado.
  function renderExport(label, onClick = null, unverified = 0) {
    redrawBadge = () => renderExport(label, onClick, unverified);
    document.getElementById('sbc_counter_badge')?.remove();
    const wrapper = document.createElement('span');
    wrapper.id = 'sbc_counter_badge';
    wrapper.style.cssText = 'display:inline-flex;align-items:center;gap:10px;margin-left:8px;vertical-align:middle;font-size:12px;color:#8f98a0;';
    if (unverified) wrapper.append(L(`${unverified} não verificado${unverified > 1 ? 's' : ''}`, `${unverified} not checked`));
    const btn = document.createElement('button');
    btn.style.cssText = `background:#2a475e;color:#fff;border:0;border-radius:3px;padding:7px 14px;font:inherit;font-size:13px;white-space:nowrap;cursor:${onClick ? 'pointer' : 'default'};`;
    btn.disabled = !onClick;
    btn.textContent = label();
    if (onClick) btn.addEventListener('click', onClick);
    wrapper.append(btn);

    const slot = document.querySelector('#sbc_panel .sbc-slot');
    const craftAvail = slot ? null : [...document.querySelectorAll('a,button,span')].find(
      (el) => el.textContent.trim().toLowerCase() === 'craft available badges'
    );
    if (slot) slot.append(wrapper);
    else if (craftAvail) craftAvail.after(wrapper);
    else document.querySelector('.profile_badges_header,.badges_header_ctn')?.appendChild(wrapper);
  }

  // ─── Conteúdo do relatório ────────────────────────────────────────────────
  // Entram os sets completos e as insígnias com pelo menos uma carta. As que não deu para ler
  // vão só com a contagem que a lista da Steam mostra.
  function reportItems(rows, details, extras = new Map()) {
    const items = rows
      .filter((r) => r.ready || r.owned > 0 || details.get(r.id)?.sets > 0)
      .map((r) => {
        const d = details.get(r.id);
        if (!d) return { name: r.name, pageUrl: r.pageUrl, sets: 0, cards: [], missing: r.missing, unread: true };
        return { id: d.id, name: d.name, pageUrl: d.pageUrl, sets: d.sets, cards: d.cards, missing: d.cards.reduce((n, c) => n + c.neededForNext, 0) };
      });
    return {
      complete: items.filter((d) => d.sets > 0),
      partial: items.filter((d) => !d.sets).sort((a, b) => a.missing - b.missing),
      extra: [...extras.values()].filter((d) => !d.sets),
      ...spareSummary([...details.values(), ...extras.values()]),
    };
  }

  function partialText(d) {
    if (d.missing > 0) return d.missing === 1 ? L('falta 1 carta', '1 card missing') : L(`faltam ${d.missing} cartas`, `${d.missing} cards missing`);
    return d.unread ? L('não verificada', 'not checked') : L('nível máximo', 'highest level');
  }

  // As listas de cartas do relatório, no mesmo formato da tela.
  const reportLists = ({ partial, useful, unused }) => [
    [L('Cartas que faltam nas parciais', 'Cards missing from partial badges'), partial.flatMap((d) => d.cards.filter((c) => c.neededForNext > 0).map((c) => cardLine(d.name, c.name, c.neededForNext))), sum(partial.flatMap((d) => d.cards.map((c) => c.neededForNext)))],
    [L('Repetidas que ainda ajudam a subir insígnia', 'Duplicates still useful to level a badge'), cardLines(useful), sum(useful.map((b) => b.copies))],
    [L('Cartas sem uso nas suas insígnias', 'Cards no longer useful for your badges'), cardLines(unused), sum(unused.map((b) => b.copies))],
  ];

  // Os dois espaços no fim mantêm uma carta por linha também no .md.
  function reportText(report, profile, date) {
    const { complete, partial } = report;
    const section = (title, count, lines, empty) => [`## ${title} (${count})`, '', ...(lines.length ? lines.map((l) => `${l}  `) : [empty]), ''];
    return [
      `# ${L('Relatório de insígnias da Steam', 'Steam badge report')}`,
      '',
      `**${L('Perfil', 'Profile')}:** ${profile}  `,
      `**${L('Data', 'Date')}:** ${date}`,
      '',
      ...section(L('Sets completos', 'Complete sets'), sum(complete.map((d) => d.sets)), complete.map((d) => `${d.name}: ${d.sets} set${d.sets > 1 ? 's' : ''}`), L('Nenhum.', 'None.')),
      ...section(L('Insígnias parciais', 'Partial badges'), partial.length, partial.map((d) => `${d.name}: ${partialText(d)}`), L('Nenhuma.', 'None.')),
      ...reportLists(report).flatMap(([title, lines, count]) => section(title, count, lines, L('Nenhuma.', 'None.'))),
      `${L('Gerado por', 'Made with')} Steam Badge Toolkit Trader v${VERSION}`,
    ].join('\n');
  }

  // Uma linha por carta. O separador segue o que o Excel espera em cada idioma.
  function reportCsv({ complete, partial, extra, unused }) {
    const idle = new Map(unused.map((b) => [b.id, new Map(b.cards.map((c) => [c.name, c.qty]))]));
    const sep = L(';', ',');
    // Texto que começa com = + - @ viraria fórmula na planilha.
    const cell = (v) => `"${(typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? `'${v}` : String(v)).replace(/"/g, '""')}"`;
    const head = L(['Jogo', 'Situação', 'Sets completos', 'Carta', 'Tenho', 'Falta', 'Sobrando', 'Sem uso', 'Link'], ['Game', 'Status', 'Complete sets', 'Card', 'Owned', 'Missing', 'Spare', 'No longer useful', 'Link']);
    const lines = [...complete, ...partial, ...extra].flatMap((d) => {
      const base = [d.name, d.sets ? L('Completo', 'Complete') : extra.includes(d) ? partialText({ missing: sum(d.cards.map((c) => c.neededForNext)) }) : L('Parcial', 'Partial'), d.sets];
      return d.cards.length
        ? d.cards.map((c) => [...base, c.name, c.qty, c.neededForNext, c.surplus, idle.get(d.id)?.get(c.name) || 0, d.pageUrl])
        : [[...base, '', '', d.missing, '', '', d.pageUrl]];
    });
    return `\ufeff${[head, ...lines].map((l) => l.map(cell).join(sep)).join('\r\n')}`;
  }

  // ─── Página de exportação com modal de cartas ─────────────────────────────
  function openReport(report, failedPages, extrasFailed = false) {
    const { complete, partial } = report;
    const details = [...complete, ...partial];
    const totalSets = complete.reduce((n, d) => n + d.sets, 0);
    const dateStr = new Date().toLocaleString(locale());
    const profile = window.location.pathname.split('/')[2];
    const mdContent = reportText(report, profile, dateStr);
    const csvContent = reportCsv(report);
    const detailsJson = scriptJson(details);
    const unread = details.filter((d) => d.unread).length;
    const lists = reportLists(report);

    const list = (items, from) => (items.length ? `<ul class="list">${items
      .map((d, i) => {
        const spare = d.sets ? d.cards.reduce((n, c) => n + c.surplus, 0) : 0;
        const missing = d.sets ? '' : d.cards.filter((c) => c.neededForNext > 0).map((c) => c.name).join(', ');
        return `
            <li data-idx="${from + i}">
              <span class="num">${i + 1}</span>
              <span class="name"><button class="clickable" title="${L('Ver detalhes das cartas', 'See card details')}">${escapeHtml(d.name)}</button>${missing ? `<small>${escapeHtml(missing)}</small>` : ''}</span>
              ${spare ? `<span class="surplus-badge" title="${L('Cartas sobrando além dos sets completos', 'Spare cards beyond the complete sets')}">+${spare} ${L('sobrando', 'spare')}</span>` : ''}
              <span class="sets-badge ${d.sets ? (d.sets > 1 ? 'multi' : '') : 'partial'}">${d.sets ? `${d.sets} set${d.sets > 1 ? 's' : ''}` : partialText(d)}</span>
              ${d.pageUrl ? `<a class="ext-link" href="${escapeHtml(d.pageUrl)}" target="_blank" title="${L('Abrir no Steam', 'Open on Steam')}">↗</a>` : ''}
            </li>`;
      })
      .join('')}</ul>` : `<p class="empty">${L('Nada por aqui.', 'Nothing here.')}</p>`);

    const html = `<!DOCTYPE html>
<html lang="${locale()}">
<head>
  <meta charset="UTF-8">
  <title>${L('Relatório de insígnias', 'Badge report')}: ${escapeHtml(profile)}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{background:#1b2838;color:#c6d4df;font-family:"Motiva Sans",Arial,sans-serif;padding:40px 20px}
    .container{max-width:700px;margin:0 auto}
    header{border-bottom:1px solid #2a475e;padding-bottom:20px;margin-bottom:24px}
    header h1{font-size:20px;color:#fff;margin-bottom:10px}
    .meta{font-size:13px;color:#8f98a0;line-height:1.8}
    .meta strong{color:#c6d4df}
    h2.section{font-size:15px;font-weight:400;color:#fff;margin:28px 0 10px}
    .copy{margin-left:8px;font-size:12px;padding:3px 10px}
    .lines{background:#16202d;border:1px solid #223344;border-radius:3px;padding:10px 14px;font-size:13px;line-height:1.7;max-height:320px;overflow:auto}
    .empty,.warn{font-size:13px;color:#8f98a0}
    .warn{color:#f0b070;margin-top:16px}
    .list{list-style:none;display:flex;flex-direction:column;gap:5px}
    .list li{display:flex;align-items:center;background:#16202d;border:1px solid #223344;border-radius:3px;padding:8px 12px;font-size:13px;transition:background 0.12s}
    .list li:hover{background:#1c2d3f}
    .num{color:#4e6174;font-size:11px;min-width:30px}
    .name{flex:1;margin:0 10px}
    .name{min-width:0}
    .name .clickable{background:none;border:0;padding:0;font:inherit;text-align:left;cursor:pointer;color:#7ab3d4;text-decoration:underline dotted}
    .name .clickable:hover{background:none;color:#aed4f0}
    .name small{display:block;color:#8f98a0;font-size:11px;line-height:1.5;margin-top:2px}
    .sets-badge.partial{background:#22303f;color:#a9c4d6}
    .sets-badge{background:#1e3a5a;color:#7ab3d4;font-size:11px;font-weight:700;padding:2px 9px;border-radius:10px;white-space:nowrap}
    .sets-badge.multi{background:#3b1f5e;color:#c9a0f0}
    .ext-link{color:#4e6174;font-size:11px;margin-left:8px;text-decoration:none}
    .ext-link:hover{color:#c6d4df}
    .surplus-badge{background:#1a3a1a;color:#6abf69;font-size:10px;font-weight:700;padding:2px 7px;border-radius:10px;white-space:nowrap;margin-right:6px;border:1px solid #2d5a2d}
    .surplus-section{margin-top:16px;padding-top:14px;border-top:1px solid #2a475e}
    .surplus-title{font-size:12px;color:#8f98a0;margin-bottom:10px}
    .surplus-title strong{color:#6abf69}
    .surplus-list{display:flex;flex-wrap:wrap;gap:8px}
    .surplus-chip{display:flex;align-items:center;gap:6px;background:#1b2838;border:1px solid #2d5a2d;border-radius:4px;padding:4px 8px;font-size:11px}
    .surplus-chip img{width:28px;height:33px;object-fit:cover;border-radius:2px;background:#0d1821}
    .surplus-chip-info{display:flex;flex-direction:column}
    .surplus-chip-name{color:#c6d4df;font-size:10px;max-width:120px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .surplus-chip-qty{color:#6abf69;font-size:10px;font-weight:700}
    .actions{display:flex;gap:8px;flex-wrap:wrap}
    button{background:#2a475e;color:#c6d4df;border:1px solid #3d6480;border-radius:3px;padding:7px 14px;font-size:12px;cursor:pointer;transition:background 0.12s}
    button:hover{background:#316282;color:#fff}
    footer{margin-top:36px;font-size:11px;color:#3a4f61;border-top:1px solid #1e2d3d;padding-top:12px}

    /* ── Modal ── */
    .modal-overlay{display:none;position:fixed;inset:0;background:rgba(0,0,0,.7);z-index:1000;align-items:center;justify-content:center}
    .modal-overlay.open{display:flex}
    .modal{background:#16202d;border:1px solid #2a475e;border-radius:6px;width:90%;max-width:620px;max-height:85vh;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 8px 32px rgba(0,0,0,.6)}
    .modal-header{padding:16px 20px;border-bottom:1px solid #2a475e;display:flex;justify-content:space-between;align-items:flex-start;gap:12px}
    .modal-header h2{font-size:14px;color:#fff;line-height:1.4;flex:1}
    .modal-close{background:none;border:none;color:#8f98a0;font-size:20px;cursor:pointer;padding:0;line-height:1;flex-shrink:0}
    .modal-close:hover{color:#fff}
    .modal-body{padding:16px 20px;overflow-y:auto;flex:1}
    .modal-summary{font-size:12px;color:#8f98a0;margin-bottom:14px;line-height:1.6}
    .modal-summary strong{color:#d2e885}
    .cards-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:10px}
    .card-item{background:#1b2838;border:1px solid #223344;border-radius:4px;overflow:hidden;position:relative;transition:border-color 0.12s}
    .card-item:hover{border-color:#4c8cbf}
    .card-item.missing{border-color:#7b3fc4;opacity:0.75}
    .card-img{width:100%;aspect-ratio:0.85;object-fit:cover;display:block;background:#0d1821}
    .card-img-placeholder{width:100%;aspect-ratio:0.85;background:linear-gradient(135deg,#1e2d3d,#0d1821);display:flex;align-items:center;justify-content:center;font-size:28px}
    .card-info{padding:5px 6px}
    .card-name{font-size:10px;color:#c6d4df;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .card-qty{font-size:10px;font-weight:700;margin-top:3px}
    .card-qty.have{color:#7ab3d4}
    .card-qty.need{color:#f0a070}
    .badge-qty{position:absolute;top:4px;right:4px;background:rgba(0,0,0,.75);color:#d2e885;font-size:10px;font-weight:700;padding:1px 5px;border-radius:8px}
    .next-set-section{margin-top:16px;padding-top:14px;border-top:1px solid #2a475e}
    .next-set-title{font-size:12px;color:#8f98a0;margin-bottom:10px}
    .next-set-title strong{color:#c9a0f0}
  </style>
</head>
<body>
<div class="container">
  <header>
    <h1>${L('Relatório de insígnias', 'Badge report')}</h1>
    <div class="meta">
      <div>${L('Perfil', 'Profile')}: <strong>${escapeHtml(profile)}</strong></div>
      <div>${L('Gerado em:', 'Created on:')} ${dateStr}</div>
    </div>
  </header>

  <div class="actions">
    <button onclick="downloadCsv()">${L('Baixar planilha (.csv)', 'Download spreadsheet (.csv)')}</button>
    <button onclick="downloadTxt()">${L('Baixar texto (.txt)', 'Download text (.txt)')}</button>
    <button onclick="downloadMd()">${L('Baixar .md', 'Download .md')}</button>
    <button onclick="copyTxt()">${L('Copiar como texto', 'Copy as text')}</button>
  </div>
  ${unread || failedPages || extrasFailed ? `<p class="warn">${[
    unread ? L(`Não foi possível ler as cartas de ${unread} insígnia${unread > 1 ? 's' : ''}. Exporte de novo em alguns minutos.`, `Could not read the cards of ${unread} badge${unread > 1 ? 's' : ''}. Export again in a few minutes.`) : '',
    failedPages ? L('Parte da lista de insígnias não carregou. Recarregue a página da Steam e exporte de novo.', 'Part of the badge list did not load. Reload the Steam page and export again.') : '',
    extrasFailed ? L('Não foi possível ler todo o inventário, e podem faltar cartas de insígnias no nível máximo.', 'Could not read the whole inventory, so cards from badges at the highest level may be missing.') : '',
  ].filter(Boolean).join(' ')}</p>` : ''}

  <h2 class="section">${L('Sets completos', 'Complete sets')} (${totalSets})</h2>
  ${list(complete, 0)}
  <h2 class="section">${L('Insígnias parciais', 'Partial badges')} (${partial.length})</h2>
  ${list(partial, complete.length)}
  ${lists.map(([title, lines, count], i) => `<h2 class="section">${title} (${count})${lines.length ? ` <button class="copy" onclick="copyList(${i}, this)">${L('Copiar lista', 'Copy list')}</button>` : ''}</h2>
  ${lines.length ? `<div class="lines">${lines.map((l) => `<div>${escapeHtml(l)}</div>`).join('')}</div>` : `<p class="empty">${L('Nada por aqui.', 'Nothing here.')}</p>`}`).join('')}

  <footer>${L('Gerado por', 'Made with')} Steam Badge Toolkit Trader v${VERSION} &bull; ${L('Clique no nome de uma badge para ver detalhes das cartas', 'Click a badge name to see its cards')}</footer>
</div>

<!-- Modal de detalhes -->
<div class="modal-overlay" id="cardModal">
  <div class="modal">
    <div class="modal-header">
      <h2 id="modalTitle">Badge</h2>
      <button class="modal-close" onclick="closeModal()">✕</button>
    </div>
    <div class="modal-body" id="modalBody"></div>
  </div>
</div>

<script>
  const mdContent  = ${scriptJson(mdContent)};
  const csvContent = ${scriptJson(csvContent)};
  const profile    = ${scriptJson(profile)};
  const allDetails = ${detailsJson};
  const cardLists  = ${scriptJson(lists.map(([, lines]) => lines.join('\n')))};

  // ── Exportar ──────────────────────────────────────────────────────────────
  function copyTxt() { navigator.clipboard.writeText(mdContent).then(() => alert('${L('Copiado!', 'Copied!')}')); }
  function copyList(i, btn) { navigator.clipboard.writeText(cardLists[i]).then(() => { btn.textContent = '${L('Lista copiada', 'List copied')}'; }); }
  function dl(content, filename, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = filename; a.click();
  }
  function downloadTxt() { dl(mdContent, profile + '_badges.txt', 'text/plain'); }
  function downloadCsv() { dl(csvContent, profile + '_badges.csv', 'text/csv'); }
  function downloadMd()  { dl(mdContent, profile + '_badges.md',  'text/markdown'); }

  // ── Modal ─────────────────────────────────────────────────────────────────
  function openModal(idx) {
    const d = allDetails[idx];
    if (!d) return;

    document.getElementById('modalTitle').textContent = d.name;

    const body    = document.getElementById('modalBody');
    const cards   = d.cards || [];
    const sets    = d.sets;
    const pageUrl = d.pageUrl || '';

    if (!cards.length) {
      body.innerHTML = '<p style="color:#8f98a0;font-size:13px">${L('Dados de cartas não disponíveis.', 'Card data is not available.')}</p>';
      document.getElementById('cardModal').classList.add('open');
      return;
    }

    // Cartas que já tem (owned)
    const ownedCards   = cards.filter(c => c.owned);
    const missingCards = cards.filter(c => !c.owned || c.neededForNext > 0);
    const allComplete  = cards.every(c => c.owned);

    let html = '<div class="modal-summary">';
    html += \`<strong>${L('${sets} set${sets>1?\'s\':\'\'} completo${sets>1?\'s\':\'\'}</strong> — ${cards.length} cartas no set total', '${sets} complete set${sets>1?\'s\':\'\'}</strong> — ${cards.length} cards in the full set')}<br>\`;

    {
      const toNext = cards.reduce((sum, c) => sum + c.neededForNext, 0);
      if (toNext === 0 && !sets) {
        html += '${L('Esta insígnia já está no nível máximo.', 'This badge is already at the highest level.')}';
      } else if (toNext === 0) {
        html += \`<span style="color:#7ab3d4">✓ ${L('Você tem cartas para ${sets} craft', 'You have cards for ${sets} craft')}\${sets>1?'s':''}</span>\`;
      } else {
        html += \`${L('Falta${toNext>1?\'m\':\'\'} <strong style="color:#c9a0f0">${toNext} carta${toNext>1?\'s\':\'\'}</strong> para completar o próximo set (${sets+1}°)', '<strong style="color:#c9a0f0">${toNext} card${toNext>1?\'s\':\'\'}</strong> missing for the next set (no. ${sets+1})')}\`;
      }
    }

    if (pageUrl) html += \` &nbsp;<a href="\${escapeHtml(pageUrl)}" target="_blank" style="color:#4e8cbf;font-size:11px">${L('Ver no Steam', 'See on Steam')} ↗</a>\`;
    html += '</div>';

    // Grid de todas as cartas com status
    html += '<div class="cards-grid">';
    cards.forEach(c => {
      const isMissing = c.neededForNext > 0;
      const imgHtml = c.img
        ? \`<img class="card-img" src="\${escapeHtml(c.img)}" alt="\${escapeHtml(c.name)}" loading="lazy">\`
        : \`<div class="card-img-placeholder">🃏</div>\`;

      html += \`<div class="card-item \${isMissing ? 'missing' : ''}">\`;
      html += imgHtml;
      if (c.qty > 1) html += \`<div class="badge-qty">x\${c.qty}</div>\`;
      html += \`<div class="card-info">\`;
      html += \`<div class="card-name" title="\${escapeHtml(c.name)}">\${escapeHtml(c.name)}</div>\`;
      if (c.owned) {
        html += \`<div class="card-qty have">✓ ${L('Tenho: ', 'Owned: ')}\${c.qty}</div>\`;
      } else {
        html += \`<div class="card-qty need">✗ ${L('Não tenho', 'Not owned')}</div>\`;
      }
      if (isMissing) {
        html += \`<div class="card-qty need">${L('Faltam', 'Missing')}: \${c.neededForNext}</div>\`;
      }
      html += \`</div></div>\`;
    });
    html += '</div>';

    // Seção "para completar o próximo set"
    const neededCards = cards.filter(c => c.neededForNext > 0);
    if (neededCards.length > 0) {
      html += \`<div class="next-set-section">\`;
      html += \`<div class="next-set-title">${L('Para completar o <strong>${sets+1}° set</strong>, você precisa de:', 'To complete <strong>set no. ${sets+1}</strong>, you need:')}</div>\`;
      html += '<div class="cards-grid">';
      neededCards.forEach(c => {
        const imgHtml = c.img
          ? \`<img class="card-img" src="\${escapeHtml(c.img)}" alt="\${escapeHtml(c.name)}" loading="lazy">\`
          : \`<div class="card-img-placeholder">🃏</div>\`;
        html += \`<div class="card-item missing">\${imgHtml}<div class="card-info"><div class="card-name" title="\${escapeHtml(c.name)}">\${escapeHtml(c.name)}</div><div class="card-qty need">${L('Faltam', 'Missing')}: \${c.neededForNext}</div></div></div>\`;
      });
      html += '</div></div>';
    }

    // Seção "cartas sobrando"
    const surplusCards = sets ? cards.filter(c => c.surplus > 0) : [];
    if (surplusCards.length > 0) {
      const totalSurplus = surplusCards.reduce((s, c) => s + c.surplus, 0);
      html += \`<div class="surplus-section">\`;
      html += \`<div class="surplus-title">${L('Cartas sobrando além dos sets completos: <strong>${totalSurplus}</strong>', 'Spare cards beyond the complete sets: <strong>${totalSurplus}</strong>')}</div>\`;
      html += '<div class="surplus-list">';
      surplusCards.forEach(c => {
        const imgHtml = c.img
          ? \`<img src="\${escapeHtml(c.img)}" alt="\${escapeHtml(c.name)}" loading="lazy">\`
          : \`<span style="font-size:20px">🃏</span>\`;
        html += \`<div class="surplus-chip">\${imgHtml}<div class="surplus-chip-info"><span class="surplus-chip-name" title="\${escapeHtml(c.name)}">\${escapeHtml(c.name)}</span><span class="surplus-chip-qty">+\${c.surplus} ${L('sobrando', 'spare')}</span></div></div>\`;
      });
      html += '</div></div>';
    }

    body.innerHTML = html;
    document.getElementById('cardModal').classList.add('open');
  }

  function closeModal() {
    document.getElementById('cardModal').classList.remove('open');
  }

  // Fecha modal ao clicar fora
  document.getElementById('cardModal').addEventListener('click', function(e) {
    if (e.target === this) closeModal();
  });

  // Fecha com ESC
  document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });

  function escapeHtml(t) {
    return String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
  }

  // Bind cliques na lista
  document.querySelectorAll('.clickable').forEach(el => {
    el.addEventListener('click', () => {
      const li  = el.closest('li');
      const idx = parseInt(li.dataset.idx);
      openModal(idx);
    });
  });
<\/script>
</body>
</html>`;

    return window.open(URL.createObjectURL(new Blob([html], { type: 'text/html' })), '_blank');
  }

  // ─── Painel de próximo nível ──────────────────────────────────────────────

  const CSS = `
    #sbc_panel{background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.08);border-radius:4px;margin:16px 0;color:#c6d4df;font-size:13px;line-height:1.5;overflow:hidden}
    #sbc_panel *{box-sizing:border-box}
    #sbc_panel p{margin:0 0 8px}
    #sbc_panel .sbc-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 20px;background:rgba(0,0,0,.25)}
    #sbc_panel .sbc-head{padding-top:0;padding-bottom:0;min-height:52px}
    #sbc_panel .sbc-tabs{display:flex;align-self:stretch;margin-right:auto}
    #sbc_panel .sbc-tabs button{background:none;color:#8f98a0;font-size:16px;border-radius:0;padding:0 16px;border-bottom:3px solid transparent;border-top:3px solid transparent}
    #sbc_panel .sbc-tabs button:first-child{margin-left:-16px}
    #sbc_panel .sbc-tabs button:hover{color:#fff}
    #sbc_panel .sbc-tabs button[aria-selected=true]{color:#fff;border-bottom-color:#66c0f4}
    #sbc_panel .sbc-gear{display:flex;padding:7px;background:none;color:#8f98a0}
    #sbc_panel .sbc-gear:hover{background:#2a475e;color:#fff}
    #sbc_panel .sbc-dialog{width:min(720px,calc(100vw - 32px));max-height:calc(100vh - 32px);margin:auto;padding:0;overflow:auto;background:#18222e;color:#c6d4df;border:1px solid #3d6480;border-radius:6px;box-shadow:0 12px 48px rgba(0,0,0,.6);text-align:left}
    #sbc_panel .sbc-dialog::backdrop{background:rgba(0,0,0,.65)}
    #sbc_panel .sbc-dialog-head{display:flex;align-items:center;justify-content:space-between;padding:12px 12px 12px 20px;border-bottom:1px solid rgba(255,255,255,.08)}
    #sbc_panel .sbc-dialog-head h2{margin:0;font-size:18px;font-weight:400;color:#fff}
    #sbc_panel .sbc-settings{display:flex;flex-wrap:wrap;gap:18px 24px;align-items:flex-end;padding:18px 20px 22px}
    #sbc_panel .sbc-settings b{font-weight:400;color:#fff}
    #sbc_panel .sbc-wide{flex-basis:100%}
    #sbc_panel .sbc-version{margin:0;padding-top:14px;border-top:1px solid rgba(255,255,255,.08)}
    #sbc_panel .sbc-ignored{list-style:none;margin:0 0 8px;padding:0;display:flex;flex-wrap:wrap;gap:4px 20px;max-height:120px;overflow:auto}
    #sbc_panel textarea::placeholder{color:#6f7a84}
    #sbc_panel .sbc-check{display:flex;align-items:center;gap:8px;min-height:32px;cursor:pointer}
    #sbc_panel .sbc-help{flex:1 1 300px;margin:0}
    #sbc_panel .sbc-stats{display:grid;grid-template-columns:1.3fr repeat(3,1fr);gap:1px;background:rgba(255,255,255,.06)}
    #sbc_panel .sbc-stat{background:#18222e;padding:12px 20px}
    #sbc_panel .sbc-stat span{display:block;color:#8f98a0;font-size:12px}
    #sbc_panel .sbc-stat strong{display:block;color:#fff;font-size:22px;font-weight:400;line-height:1.3}
    #sbc_panel .sbc-step{display:flex;align-items:center;gap:4px;margin-top:2px}
    #sbc_panel .sbc-step button{padding:0;width:28px;height:28px;font-size:16px}
    #sbc_panel .sbc-controls{display:flex;flex-wrap:wrap;gap:12px 20px;align-items:flex-end;padding:14px 20px}
    #sbc_panel fieldset{border:0;margin:0;padding:0;min-width:0}
    #sbc_panel legend{color:#8f98a0;font-size:12px;padding:0;margin-bottom:4px}
    #sbc_panel .sbc-seg{display:flex}
    #sbc_panel .sbc-seg label{cursor:pointer;position:relative}
    #sbc_panel .sbc-seg input{position:absolute;opacity:0;inset:0;margin:0;cursor:pointer}
    #sbc_panel .sbc-seg span{display:block;background:#22303f;padding:7px 14px;color:#c6d4df;white-space:nowrap}
    #sbc_panel .sbc-seg label:first-child span{border-radius:3px 0 0 3px}
    #sbc_panel .sbc-seg label:last-child span{border-radius:0 3px 3px 0}
    #sbc_panel .sbc-seg input:checked+span{background:#3d6c8d;color:#fff}
    #sbc_panel .sbc-seg input:focus-visible+span{outline:2px solid #66c0f4;outline-offset:-2px}
    #sbc_panel input[type=number],#sbc_panel input[type=text]{background:#0e151d;color:#fff;border:1px solid #3d6480;border-radius:3px;padding:4px 6px;width:72px;height:28px;font-family:inherit}
    #sbc_panel input[type=number]{text-align:center;font-size:16px}
    #sbc_panel button{background:#2a475e;color:#fff;border:0;border-radius:3px;padding:7px 16px;cursor:pointer;font-family:inherit;font-size:13px}
    #sbc_panel button:hover{background:#316282}
    #sbc_panel button:focus-visible{outline:2px solid #66c0f4}
    #sbc_panel button:disabled{opacity:.5;cursor:default}
    #sbc_panel .sbc-busy{order:9;flex-basis:100%}
    #sbc_panel .sbc-busy:empty{display:none}
    #sbc_panel button.sbc-calc{background:#4c8bc0;margin-left:auto;padding:8px 28px}
    #sbc_panel button.sbc-main{background:#588a18;color:#eaf7c4;padding:9px 20px}
    #sbc_panel button.sbc-link{background:none;color:#7ab3d4;padding:0;text-decoration:underline}
    #sbc_panel .sbc-stats.sbc-three{grid-template-columns:repeat(3,1fr)}
    #sbc_panel .sbc-result{padding:14px 20px;border-top:1px solid rgba(255,255,255,.06)}
    #sbc_panel .sbc-result:empty{display:none}
    #sbc_panel table{width:100%;border-collapse:collapse;margin:8px 0}
    #sbc_panel th{text-align:left;color:#8f98a0;font-weight:400;font-size:12px;padding:4px 6px}
    #sbc_panel td{padding:8px 6px;border-top:1px solid rgba(255,255,255,.06);vertical-align:middle}
    #sbc_panel .sbc-num{text-align:right;white-space:nowrap}
    #sbc_panel .sbc-thumbs{display:flex;flex-wrap:wrap;gap:4px;align-items:center}
    #sbc_panel .sbc-thumb{position:relative;display:block;width:34px;height:40px;background:#0e151d;border-radius:2px;overflow:hidden}
    #sbc_panel .sbc-thumb img{width:100%;height:100%;object-fit:cover;display:block}
    #sbc_panel .sbc-thumb b{position:absolute;right:0;bottom:0;background:rgba(0,0,0,.8);font-size:10px;line-height:14px;padding:0 3px;color:#fff}
    #sbc_panel .sbc-card td{color:#8f98a0;font-size:12px;border:0;padding:2px 6px}
    #sbc_panel .sbc-update{display:flex;align-items:center;gap:20px;margin-top:8px}
    #sbc_panel .sbc-go{margin-left:auto}
    #sbc_panel .sbc-go .sbc-main{padding:8px 28px}
    #sbc_panel .sbc-spin{display:inline-block;width:12px;height:12px;margin-right:8px;vertical-align:-1px;border:2px solid rgba(234,247,196,.35);border-top-color:#eaf7c4;border-radius:50%;animation:sbc-spin .8s linear infinite}
    @keyframes sbc-spin{to{transform:rotate(360deg)}}
    @media (prefers-reduced-motion:reduce){#sbc_panel .sbc-spin{animation:none}}
    #sbc_panel .sbc-quick{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;padding:0 20px 16px}
    #sbc_panel .sbc-budget{width:96px}
    #sbc_panel .sbc-extra{display:flex;flex-wrap:wrap;align-items:center;gap:8px 16px;padding:0 20px 14px}
    #sbc_panel .sbc-craft{border-bottom:1px solid rgba(255,255,255,.08);margin-bottom:12px;padding-bottom:4px}
    #sbc_panel .sbc-quick:empty{display:none}
    #sbc_panel .sbc-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;margin:12px 0}
    #sbc_panel .sbc-foot b{font-size:18px;font-weight:400;color:#fff}
    #sbc_panel .sbc-foot .sbc-main{margin-left:auto}
    #sbc_panel textarea{display:block;width:100%;background:#0e151d;color:#fff;border:1px solid #3d6480;border-radius:3px;padding:6px;margin-bottom:8px;font-size:12px}
    #sbc_panel .sbc-options{color:#8f98a0;padding-top:16px}
    #sbc_panel .sbc-sellbar{display:flex;flex-wrap:wrap;gap:8px 20px;align-items:flex-end;margin:8px 0}
    #sbc_panel .sbc-sellbar p{flex:1 1 280px;margin:0}
    #sbc_panel .sbc-sell td input[type=number]{width:52px;font-size:13px}
    #sbc_panel .sbc-side{margin-left:auto}
    #sbc_panel .sbc-side+.sbc-calc{margin-left:-8px}
    #sbc_panel .sbc-listhead{display:flex;align-items:center;gap:12px}
    #sbc_panel .sbc-listhead button{padding:3px 10px;font-size:12px}
    #sbc_panel .sbc-summary td{vertical-align:top;overflow-wrap:anywhere}
    #sbc_panel .sbc-summary table{table-layout:fixed}
    #sbc_panel .sbc-summary th:first-child{width:50%}
    #sbc_panel .sbc-summary th:nth-child(2){width:12%}
    #sbc_panel .sbc-summary .sbc-pick th:first-child{width:34px}
    #sbc_panel .sbc-summary .sbc-pick th:nth-child(2){width:32%}
    #sbc_panel .sbc-summary .sbc-pick th:nth-child(3){width:16%}
    #sbc_panel .sbc-pick td input[type=number]{width:52px;font-size:13px}
    #sbc_panel .sbc-filters{padding-top:0}
    #sbc_panel .sbc-packs{table-layout:fixed}
    #sbc_panel .sbc-packs td{vertical-align:top;overflow-wrap:anywhere}
    #sbc_panel .sbc-packs th:first-child{width:30%}
    #sbc_panel .sbc-packs th button{background:none;color:#8f98a0;padding:0;font-size:12px}
    #sbc_panel .sbc-packs th button:hover,#sbc_panel .sbc-packs th[aria-sort] button{color:#fff}
    #sbc_panel .sbc-packs th[aria-sort] button{text-decoration:underline}
    #sbc_panel .sbc-packs td button{text-align:left}
    #sbc_panel .sbc-packs tr.sbc-on td{background:rgba(102,192,244,.12)}
    #sbc_panel .sbc-gain{color:#a4d007}
    #sbc_panel input.sbc-search[type=text]{width:180px;height:32px}
    #sbc_panel .sbc-title{margin:0;font-size:16px;font-weight:400;color:#fff}
    #sbc_panel h3{font-size:14px;font-weight:400;color:#fff;margin:16px 0 0}
    #sbc_panel .sbc-warn{color:#f0b070}
    #sbc_panel .sbc-muted{color:#8f98a0}
    #sbc_panel a{color:#7ab3d4}
    .sbc-chip{display:inline-block;margin-left:10px;padding:1px 9px;border-radius:9px;font-size:12px;line-height:18px;vertical-align:middle;background:#22303f;color:#a9c4d6}
    .sbc-chip.sbc-ready{background:#3f6212;color:#e4f5b0}
    @media (max-width:760px){#sbc_panel .sbc-stats{grid-template-columns:1fr 1fr}#sbc_panel .sbc-go,#sbc_panel button.sbc-calc,#sbc_panel .sbc-side,#sbc_panel .sbc-side+.sbc-calc,#sbc_panel .sbc-foot .sbc-main{margin-left:0}}`;

  // Marca cada insígnia da lista com os sets prontos ou com o que falta para fechar.
  function markRows(rows, details, priceOf = () => null, orderedOf = () => 0) {
    const byId = new Map(rows.map((r) => [r.id, r]));
    document.querySelectorAll('.badge_row').forEach((el) => {
      const info = badgeInfo(el.querySelector('a.badge_row_overlay')?.getAttribute('href'));
      const row = info && byId.get(info.id);
      const title = el.querySelector('.badge_title');
      if (!row || !title) return;
      const d = details.get(row.id);
      const missing = d
        ? d.cards.reduce((n, c) => n + c.neededForNext, 0)
        : row.ready ? 0 : row.missing;
      let text = '';
      if (d && d.sets > 0) text = `${d.sets} ${d.sets === 1 ? L('set pronto', 'complete set') : L('sets prontos', 'complete sets')}`;
      else if (missing > 0) text = missing === 1 ? L('Falta 1 carta', '1 card missing') : L(`Faltam ${missing} cartas`, `${missing} cards missing`);
      const price = d && missing > 0 ? priceOf(d) : null;
      const ordered = d && missing > 0 && !d.sets ? orderedOf(d) : 0;
      if (ordered) text += L(` (${ordered} com ordem aberta)`, ` (${ordered} with an open order)`);
      if (price) text += d.sets > 0 ? L(`, mais um por ${price}`, `, one more for ${price}`) : `: ${price}`;
      let chip = title.querySelector('.sbc-chip');
      if (!text) return chip?.remove();
      if (!chip) {
        chip = document.createElement('span');
        title.insertBefore(chip, title.querySelector('.badge_view_details'));
      }
      chip.className = `sbc-chip${d && d.sets > 0 ? ' sbc-ready' : ''}`;
      chip.textContent = text;
    });
  }

  // A Steam escreve o valor pendente dentro do campo do saldo: separa um do outro.
  function walletTexts(el) {
    const texts = [];
    const walk = (node) => node.childNodes.forEach((n) => (n.nodeType === 3 ? n.textContent.trim() && texts.push(n.textContent.trim()) : walk(n)));
    if (el) walk(el);
    const at = texts.findIndex((t) => /\d/.test(t));
    return at < 0 ? { balance: '', pending: '' } : { balance: texts[at], pending: texts.slice(at + 1).join(' ') };
  }

  function readProfile() {
    const digits = (sel) => {
      const n = (document.querySelector(sel)?.textContent || '').replace(/\D/g, '');
      return n ? parseInt(n, 10) : null;
    };
    return {
      level: digits('.profile_xp_block .friendPlayerLevelNum'),
      xp: digits('.profile_xp_block_xp'),
      ...walletTexts(document.querySelector('#header_wallet_balance')),
    };
  }

  function isOwnProfile() {
    const mine = document.querySelector('#global_actions a.user_avatar')?.getAttribute('href');
    if (!mine) return false;
    const norm = (u) => new URL(u, location.href).pathname.replace(/\/$/, '').toLowerCase();
    const page = document.querySelector('a.badge_row_overlay')?.getAttribute('href') || location.href;
    return `${norm(page)}/`.startsWith(`${norm(mine)}/`);
  }

  const GEAR = '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" aria-hidden="true"><circle cx="12" cy="12" r="5.5" stroke-width="4"/><path stroke-width="4" d="M12 1.5v4M12 18.5v4M1.5 12h4M18.5 12h4M4.6 4.6l2.8 2.8M16.6 16.6l2.8 2.8M4.6 19.4l2.8-2.8M16.6 7.4l2.8-2.8"/></svg>';
  const BOT_STEPS = [BOTS_STEP, 50, 100];
  const botStep = () => (BOT_STEPS.includes(GM_getValue('sbc_bot_step')) ? GM_getValue('sbc_bot_step') : BOTS_STEP);
  const segHtml = (name, legend, options, off = '') => `<fieldset><legend>${legend}</legend><div class="sbc-seg">${options
    .map(([value, current, text, hint]) => `<label${hint ? ` title="${escapeHtml(hint)}"` : ''}><input type="radio" name="${name}" value="${value}" ${current ? 'checked' : ''} ${off}><span>${text}</span></label>`)
    .join('')}</div></fieldset>`;

  function createPanel({ rows, details, extras, maxed = [], failedPages = 0 }) {
    const profile = readProfile();
    const anchor = document.querySelector('.profile_xp_block');
    if (!anchor || profile.xp === null || profile.level === null) return;

    document.getElementById('sbc_panel')?.remove();
    const style = document.createElement('style');
    style.textContent = CSS;
    const panel = document.createElement('div');
    panel.id = 'sbc_panel';
    anchor.after(panel);
    panel.append(style);
    const root = document.createElement('div');
    const head = document.createElement('div');
    head.className = 'sbc-head';
    const settings = document.createElement('dialog');
    settings.className = 'sbc-dialog';
    head.innerHTML = `<div class="sbc-tabs" role="tablist"><button role="tab" data-tab="level"></button><button role="tab" data-tab="trades"></button><button role="tab" data-tab="gems"></button></div>
      <span class="sbc-slot"></span><button class="sbc-gear" data-act="settings">${GEAR}</button>`;
    const drawHead = () => {
      const names = { level: L('Próximo nível', 'Next level'), trades: L('Trocar repetidas', 'Trade duplicates'), gems: L('Gemas', 'Gems') };
      head.querySelectorAll('[data-tab]').forEach((b) => {
        b.textContent = names[b.dataset.tab];
        b.setAttribute('aria-selected', String(b.dataset.tab === st.tab));
        b.disabled = !!st.busy && !st.auto;
      });
      const gear = head.querySelector('.sbc-gear');
      gear.title = L('Configurações', 'Settings');
      gear.setAttribute('aria-label', gear.title);
      gear.setAttribute('aria-haspopup', 'dialog');
    };
    head.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (b?.dataset.tab) {
        if (b.dataset.tab === st.tab) return;
        whenFree(() => {
          st.tab = b.dataset.tab;
          st.error = '';
          GM_setValue('sbc_tab', st.tab);
          render();
          autoStart();
        });
      } else if (b?.dataset.act === 'settings') {
        drawSettings();
        checkUpdate();
        if (settings.showModal) settings.showModal();
        else settings.setAttribute('open', '');
      }
    });

    const botLink = (b) => buildTradeUrl({ botId: b.id, token: b.token }, '').replace('&sbc=', '');
    // Bots incluídos ou liberados precisam ser vistos desde o começo.
    const restartBots = () => {
      st.botIndex = 0;
      st.searched = false;
      st.soloSearched = false;
      st.tried.clear();
      if (!st.busy) render();
    };
    let update = 'checking';
    const versionHtml = () => {
      const again = `<button class="sbc-link" data-act="checkupdate" title="${L('Uma versão recém-publicada pode levar alguns minutos para aparecer.', 'A version that was just published may take a few minutes to show up.')}">${L('Verificar agora', 'Check now')}</button>`;
      const text =
        update === 'checking' ? L('Verificando atualizações...', 'Checking for updates...')
        : update === 'error' ? `${L('Não foi possível verificar atualizações.', 'Could not check for updates.')} ${again}`
        : isNewer(update, VERSION) ? `<b>${L(`Versão ${update} disponível.`, `Version ${update} available.`)}</b> ${L('Atualize, confirme no Tampermonkey e recarregue.', 'Update, confirm in Tampermonkey and reload.')}<span class="sbc-update"><a href="${INSTALL_URL}" target="_blank">${L('Atualizar', 'Update')}</a><button data-act="reload">${L('Recarregar página', 'Reload page')}</button></span>`
        : `${L('Você está com a versão mais recente.', 'You have the latest version.')} ${again}`;
      return `${L('Versão', 'Version')} ${VERSION}. ${text}`;
    };
    async function checkUpdate() {
      const draw = () => {
        const el = settings.querySelector('.sbc-version');
        if (el) el.innerHTML = versionHtml();
      };
      update = 'checking';
      draw();
      update = await loadLatest().catch(() => 'error');
      draw();
    }
    function drawSettings(note = '', ignoreNote = '') {
      const focused = settings.contains(document.activeElement) ? document.activeElement : null;
      const back = focused?.name ? `[name="${focused.name}"]:checked` : focused?.dataset.act && `[data-act="${focused.dataset.act}"]`;
      const mine = GM_getValue('sbc_my_bots') || [];
      const ignored = ignoredBots();
      const draft = settings.querySelector('[data-field=mine]')?.value ?? mine.map(botLink).join('\n');
      const ignoreDraft = settings.querySelector('[data-field=ignored]')?.value || '';
      const saved = GM_getValue(LANG_KEY);
      const now = saved === 'pt' || saved === 'en' ? saved : 'auto';
      settings.setAttribute('aria-label', L('Configurações', 'Settings'));
      settings.innerHTML = `<div class="sbc-dialog-head"><h2>${L('Configurações', 'Settings')}</h2>
        <button class="sbc-gear" data-act="close" aria-label="${L('Fechar', 'Close')}"><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div>
        <div class="sbc-settings">
        ${segHtml('sbc_lang', L('Idioma', 'Language'), [['auto', L('Automático', 'Automatic')], ['pt', 'Português'], ['en', 'English']].map(([v, text]) => [v, v === now, text]))}
        ${segHtml('sbc_step', L('Bots por busca', 'Bots per search'), BOT_STEPS.map((n) => [n, n === botStep(), n]))}
        <label class="sbc-check"><input type="checkbox" name="sbc_fair" ${GM_getValue('sbc_fair') ? 'checked' : ''}> ${L('Esconder trocas em que eu dou cartas de maior valor', 'Hide trades where I give cards worth more')}</label>
        <label class="sbc-check"><input type="checkbox" name="sbc_auto" ${wantsAuto() ? 'checked' : ''}> ${L('Buscar os preços do próximo nível ao abrir a página', 'Look for next level prices when the page opens')}</label>
        <label class="sbc-check"><input type="checkbox" name="sbc_others" ${wantsOthers() ? 'checked' : ''}> ${L('Incluir jogos que não tenho no cálculo do nível', 'Include games I don\'t have in the level calculation')}</label>
        <div class="sbc-wide"><b>${L('Meus bots', 'My bots')} (${mine.length})</b>
          <p class="sbc-muted">${L('Sua lista de bots ou pessoas com quem prefere trocar cartas. A busca de trocas começa por eles e depois segue para a lista pública do ASF STM. Cole o link de troca de cada um, um por linha.', 'Your own list of bots or people you prefer to trade cards with. The trade search starts with them, then moves on to the public ASF STM list. Paste the trade link of each one, one per line.')}</p>
          <textarea rows="4" data-field="mine" placeholder="https://steamcommunity.com/tradeoffer/new/?partner=...&amp;token=..." aria-label="${L('Links de troca dos seus bots', 'Trade links of your bots')}">${escapeHtml(draft)}</textarea>
          <button data-act="savebots">${L('Salvar meus bots', 'Save my bots')}</button> <span class="sbc-muted" role="status">${escapeHtml(note)}</span></div>
        <div class="sbc-wide"><b>${L('Bots ignorados', 'Ignored bots')} (${ignored.length})</b>
          <p class="sbc-muted">${L('Ficam fora das próximas buscas, mesmo que estejam em Meus bots. Clique em "ignorar bot" ao lado de uma troca ou cole aqui o link do perfil, o link de troca ou o SteamID64, um por linha.', 'They are left out of the next searches, even if they are in My bots. Click "ignore bot" next to a trade, or paste a profile link, a trade link or a SteamID64 here, one per line.')}</p>
          ${ignored.length ? `<ul class="sbc-ignored">${ignored.map((b) => `<li><a href="https://steamcommunity.com/profiles/${escapeHtml(b.id)}" target="_blank">${escapeHtml(b.name || b.id)}</a> <button class="sbc-link" data-release="${escapeHtml(b.id)}">${L('deixar de ignorar', 'stop ignoring')}</button></li>`).join('')}</ul>` : ''}
          <textarea rows="2" data-field="ignored" placeholder="https://steamcommunity.com/id/..." aria-label="${L('Perfis para ignorar', 'Profiles to ignore')}">${escapeHtml(ignoreDraft)}</textarea>
          <button data-act="addignored">${L('Ignorar', 'Ignore')}</button> <span class="sbc-muted" role="status">${escapeHtml(ignoreNote)}</span>
          ${ignored.length > 1 ? `<button class="sbc-link" data-act="unignore">${L('Deixar de ignorar todos', 'Stop ignoring all')}</button>` : ''}</div>
        <p class="sbc-wide sbc-muted sbc-version" role="status">${versionHtml()}</p></div>`;
      if (back) (settings.querySelector(back) || settings.querySelector('[data-act=close]')).focus();
    }
    // Trocas ainda não abertas com quem foi ignorado saem da lista.
    const dropIgnored = () => {
      const ids = new Set(ignoredBots().map((b) => b.id));
      st.offers = st.offers.filter((o) => o.status === 'sent' || !ids.has(o.botId));
      st.links = [];
      if (!st.busy) render();
    };
    async function addIgnored() {
      const field = settings.querySelector('[data-field=ignored]');
      const button = settings.querySelector('[data-act=addignored]');
      const { ids, vanity, invalid } = parseProfiles(field.value);
      const known = new Map((GM_getValue('sbc_bots')?.bots || []).map((b) => [b.id, b.name]));
      button.disabled = true;
      const found = await runBatches(
        [...ids.map((id) => ({ id })), ...vanity.map((v) => ({ vanity: v }))],
        async (x) => {
          if (known.has(x.id)) return { id: x.id, name: known.get(x.id) };
          const p = await loadProfile(x.id ? `profiles/${x.id}` : `id/${x.vanity}`).catch(() => null);
          return p || (x.id ? { id: x.id, name: '' } : { failed: x.vanity });
        }
      );
      const added = found.filter((b) => b?.id);
      const failed = [...invalid, ...found.filter((b) => b?.failed).map((b) => b.failed)];
      saveIgnored([...ignoredBots(), ...added]);
      settings.querySelector('[data-field=ignored]').value = failed.join('\n');
      dropIgnored();
      drawSettings('', [
        added.length ? L(`Ignorados: ${added.length}.`, `Ignored: ${added.length}.`) : '',
        failed.length ? L(`Não reconhecidos: ${failed.length}. Confira o que ficou no campo.`, `Not recognized: ${failed.length}. Check what was left in the field.`) : '',
        !added.length && !failed.length ? L('Cole um link primeiro.', 'Paste a link first.') : '',
      ].filter(Boolean).join(' '));
    }
    settings.addEventListener('change', (e) => {
      const t = e.target;
      if (t.name === 'sbc_lang') {
        GM_setValue(LANG_KEY, t.value);
        lang = detectLang(t.value, document.documentElement.lang, navigator.language);
        st.error = '';
        redrawBadge();
        render();
        drawSettings();
      } else if (t.name === 'sbc_step') GM_setValue('sbc_bot_step', Number(t.value));
      else if (t.name === 'sbc_auto') GM_setValue('sbc_auto', t.checked);
      else if (t.name === 'sbc_others') {
        GM_setValue('sbc_others', t.checked);
        // Um cálculo em andamento termina com a escolha anterior.
        if (!st.busy) {
          st.calculated = false;
          render();
        }
      } else if (t.name === 'sbc_fair') {
        GM_setValue('sbc_fair', t.checked);
        if (t.checked) dropUnfair();
        restartBots();
      }
    });
    const closeSettings = () => (settings.close ? settings.close() : settings.removeAttribute('open'));
    // Só fecha se o clique começou fora: arrastar para selecionar texto não conta.
    settings.addEventListener('pointerdown', (e) => {
      if (e.target === settings) closeSettings();
    });
    settings.addEventListener('click', (e) => {
      const { act, release } = e.target.closest('button')?.dataset || {};
      if (release) {
        saveIgnored(ignoredBots().filter((b) => b.id !== release));
        restartBots();
        drawSettings();
      } else if (act === 'addignored') addIgnored();
      else if (act === 'checkupdate') checkUpdate();
      else if (act === 'reload') location.reload();
      if (act === 'close') return closeSettings();
      if (act === 'savebots') {
        const bots = parseTradeLinks(settings.querySelector('[data-field=mine]').value);
        GM_setValue('sbc_my_bots', bots);
        settings.querySelector('[data-field=mine]').value = bots.map(botLink).join('\n');
        restartBots();
        drawSettings(L(`Salvo. Links válidos: ${bots.length}.`, `Saved. Valid links: ${bots.length}.`));
      } else if (act === 'unignore') {
        GM_setValue('sbc_ignored_bots', []);
        restartBots();
        drawSettings();
      }
    });
    panel.append(head, settings, root);

    const money = (cents) => formatLike(profile.balance || 'R$ 0,00', cents);
    const st = {
      tab: ['trades', 'gems'].includes(GM_getValue('sbc_tab')) ? GM_getValue('sbc_tab') : 'level',
      gems: null, // { list, sack, sackBid, at, owned, unread }: comparação dos fundos e emoticons
      gemKind: 'all',
      gemSpare: false,
      gemPicks: {}, // item -> { on, qty }
      gemNote: '',
      grind: null, // itens a converter, à espera do segundo clique
      tried: new Map(),
      botsTotal: Infinity,
      soloSearched: false,
      target: profile.level + 1,
      useReady: false, // a pessoa marca se quiser gastar os sets que já tem
      mode: 'now',
      limit: 0,
      busy: '',
      error: '',
      calculated: false,
      books: {},
      overrides: {},
      excluded: new Set(),
      noPrice: new Set(),
      open: new Set(),
      links: [],
      offers: [],
      botIndex: 0,
      searching: false,
      searched: false,
      stop: false,
      orders: {},
      ordersNote: '',
      anyway: new Set(),
      summary: false,
      extrasError: false,
      openLists: new Set(),
      sellable: {},
      sell: null,
      fees: null,
      sets: {},
      setsNote: false,
      auto: false, // cálculo que começou sozinho: qualquer clique da pessoa passa na frente
      autoDone: false,
      hidden: false, // busca em segundo plano: a tela só muda quando a pessoa pede os preços
      interrupted: false,
      budgetText: '',
      budgetNote: null, // { level, total, html }: só vale enquanto o plano for o mesmo
      budgetStop: false,
      craft: null, // { skip, done, error }: lista de sets prontos a transformar em insígnia
      crafted: false,
      early: null, // plano já completo, enquanto a busca por opções mais baratas continua
    };
    const currency = (profile.balance || '').replace(/[\d.,\s]/g, '');
    restorePrices(currency);
    // Encerra o cálculo automático antes de atender a pessoa.
    const whenFree = async (fn) => {
      if (st.busy && st.auto) {
        st.stop = true;
        st.interrupted = true;
        st.hidden = false;
        while (st.busy) await sleep(50);
        st.interrupted = false;
      }
      fn();
    };
    const autoStart = () => {
      if (st.autoDone || st.busy || st.tab !== 'level' || !wantsAuto() || setsToClose() <= 0) return;
      st.autoDone = true;
      if (Date.now() - (GM_getValue('sbc_blocked') || 0) < PRICE_TTL_MS) return;
      st.auto = true;
      st.hidden = true;
      calculate();
    };
    const others = new Set(); // jogos de fora da lista, postos pelo último cálculo
    // Falha aqui não impede o resto: o painel avisa que as ordens ficaram de fora.
    const refreshOrders = async () => {
      try {
        const { orders, partial } = await loadOrders();
        st.orders = orders;
        st.ordersNote = partial ? L('A Steam mostrou só parte das suas ordens de compra abertas. Confira no Mercado antes de comprar.', 'Steam returned only some of your open buy orders. Check the Market before buying.') : '';
      } catch {
        st.orders = {};
        st.ordersNote = L('Não foi possível ler as suas ordens de compra abertas, e elas não foram consideradas.', 'Could not read your open buy orders, so they were not considered.');
      }
    };
    const ordersNote = () => (st.ordersNote ? `<p class="sbc-warn">${st.ordersNote}</p>` : '');
    const ORDERS_LINK = () => `<a href="https://steamcommunity.com/market/buyorders" target="_blank">${L('ver ordens', 'see orders')}</a>`;
    const offersKey = `sbc_offers:${new URL(document.querySelector('#global_actions a.user_avatar').href, location.href).pathname}`;
    st.offers = settleOffers(GM_getValue(offersKey) || [], details);
    const saveOffers = () => GM_setValue(offersKey, st.offers.filter((o) => o.status === 'sent'));
    // As que faltam menos cartas primeiro: costumam ser as mais baratas de fechar.
    const started = rows.filter((r) => !r.ready).sort((a, b) => a.missing - b.missing);
    // Lista em ordem de leitura; o cálculo a refaz com os preços de referência e os jogos de fora.
    let incomplete = started;

    const needed = () => setsForLevel(profile.xp, st.target);
    const loaded = () => [...details.values()];
    // A aba de trocas lê mais insígnias; o cálculo de nível segue só com as que ele analisou.
    const levelLoaded = () => {
      const outside = new Set(incomplete.slice(st.limit).map((r) => r.id));
      return loaded().filter((b) => !outside.has(b.id));
    };
    // Cada aba vê as trocas que ela achou; as propostas já abertas valem nas duas.
    const offersOf = (tab) => st.offers.filter((o) => o.status === 'sent' || o.from === tab);
    // As opções alternativas não contam no plano nem na compra: só uma delas pode ser usada.
    const mainOf = (tab) => offersOf(tab).filter((o) => !o.alt);
    const arrange = () => { st.offers = arrangeOffers(st.offers, loaded()); };
    const dropUnfair = () => {
      st.offers = st.offers
        .map((o) => (o.status === 'sent' ? o : { ...o, swaps: o.swaps.filter((w) => !losesValue(w)) }))
        .filter((o) => o.swaps.length);
      arrange();
      st.links = [];
    };
    const plan = (offers = mainOf('level'), extra = 0) =>
      planSets({
        badges: applyOrders(applyOffers(levelLoaded(), offers), st.orders, st.anyway), books: st.books, needed: needed() + extra, useReady: st.useReady,
        mode: st.mode, overrides: st.overrides, excluded: st.excluded,
      });

    // Menor custo possível da insígnia pelos preços do jogo, sem ler as cartas dela; null se não dá para saber.
    const floorOf = (r) => {
      if (!hasAllPrices(r)) return null;
      const ordered = sum(Object.entries(st.orders).filter(([hash]) => hash.startsWith(`${r.appid}-`)).map(([, o]) => o.qty));
      const cost = lowestCost([...gameCache.get(r.id).prices.values()], r.missing - ordered);
      // Em uma oferta, a carta sem anúncio ainda pode ser pedida.
      return cost === Infinity && st.mode === 'order' ? null : cost;
    };
    // Entre as ainda não analisadas, quais podem sair mais baratas que o plano atual?
    const promising = () => {
      const rest = incomplete.slice(st.limit);
      if (!rest.length) return rest;
      const now = plan([]);
      const cheapest = cheapestCard();
      const rate = moneyRate(incomplete.flatMap((r) => {
        const set = !r.foil && st.sets[r.appid];
        const cost = set && gameSetPrice(r.id, set[0]);
        return cost ? [{ usd: set[1], cost }] : [];
      }));
      const worst = worstSet(now);
      return rest.filter((r) => {
        const floor = floorOf(r);
        if (floor === Infinity) return false;
        // A folga cobre preços alguns centavos atrasados e, nas ofertas, o desconto sobre a menor venda.
        if (floor !== null) return now.missingSets > 0 || floor * (st.mode === 'order' ? 0.8 : 0.9) < worst;
        const set = !r.foil && st.sets[r.appid];
        return canBeat(r.missing, cheapest, now, set && rate ? { cost: (set[1] * r.missing * rate) / set[0], whole: r.missing >= set[0] } : null);
      });
    };
    const couldImprove = () => promising().length > 0;

    async function refreshList() {
      st.setsNote = false;
      st.sets = await loadSetPrices().catch(() => {
        st.setsNote = true;
        return {};
      });
      const skip = new Set([...rows.map((r) => r.id), ...details.keys(), ...maxed].filter((id) => !others.has(id)));
      const profileUrl = new URL(document.querySelector('#global_actions a.user_avatar').getAttribute('href'), location.href).href;
      const more = wantsOthers() ? otherGames(st.sets, skip, profileUrl) : [];
      const keep = new Set(more.map((r) => r.id));
      others.forEach((id) => keep.has(id) || details.delete(id));
      others.clear();
      more.forEach((r) => others.add(r.id));
      incomplete = byLikelyCost([...started, ...more], st.sets);
      st.limit = 0;
    }

    const unreadReady = () => rows.filter((r) => r.ready && !details.has(r.id));
    // Insígnias da pessoa que já deveriam ter sido lidas e ficaram fora do cálculo.
    const notRead = () => [...unreadReady(), ...incomplete.slice(0, st.limit).filter((r) => !r.other && !details.has(r.id))];
    const readRow = async (r) => {
      const d = await loadBadge(r, true);
      if (d) details.set(d.id, d);
    };

    async function calculate(resumed = false) {
      // Os sets prontos mudam a conta: tenta de novo os que não carregaram ao abrir a página.
      if (!resumed && unreadReady().length) {
        st.busy = L('Buscando os melhores preços...', 'Looking for the best prices...');
        render();
        // Se falhar de novo, a leitura abaixo mostra o motivo ou o painel avisa quais faltaram.
        await runBatches(unreadReady(), async (r) => {
          if (!st.interrupted) await readRow(r);
        }).catch(() => {});
        st.busy = '';
        if (st.interrupted) return render();
      }
      const readyTotal = loaded().reduce((sum, b) => sum + readySets(b), 0);
      const toBuy = needed() - (st.useReady ? Math.min(readyTotal, needed()) : 0);
      st.error = '';
      st.links = [];
      if (!resumed) st.noPrice.clear();
      if (toBuy <= 0) {
        st.hidden = false;
        st.calculated = true;
        return render();
      }
      let all = 0;
      // Um texto só, que nunca volta atrás: trocar de etapa a toda hora parece travamento.
      const searching = (count) => `${L('Buscando os melhores preços...', 'Looking for the best prices...')}${count ? ` ${L('Jogos analisados:', 'Games checked:')} ${count}` : ''}`;
      const progress = () => {
        const count = incomplete.filter((r) => hasGamePrices(r) || details.has(r.id)).length;
        if (count > shown) showBusy(searching(shown = count));
      };
      let shown = 0;
      st.busy = searching(0);
      st.stop = false;
      st.searching = true;
      if (!resumed) st.early = null;
      render();
      if (!resumed) await Promise.all([refreshOrders(), refreshList()]);
      const analyzed = st.limit;
      const priceGame = async (badge, loose) => {
        const prices = await loadGamePrices(badge).catch((e) => {
          if (e instanceof BlockedError) throw e;
          return new Map();
        });
        cardsForNewSets(badge, Math.min(maxNewSets(badge), toBuy)).forEach((c) => {
          const card = badge.cards.find((x) => x.name === c.name && x.img === c.img);
          card.hash = card.hash || card.guesses.find((g) => prices.has(g)) || null;
          const cents = prices.get(card.hash);
          // Preço conferido há pouco, talvez antes de recarregar a página.
          if (isFresh(card.hash)) {
            st.books[card.hash] = priceCache.get(card.hash).book;
            return;
          }
          if (!cents) {
            // Sem anúncio no jogo, consultar a carta não traria preço de compra.
            if (st.mode === 'now' && card.hash && !prices.has(card.hash) && hasAllPrices(badge)) st.noPrice.add(badge.name);
            else loose.push({ badge, card });
          } else st.books[card.hash] = { sell: [[cents, Infinity]], buy: [], est: true };
        });
      };
      const loadPrices = (games) => runBatches(searchGroups(games.filter((g) => !hasGamePrices(g))), async (group) => {
        if (st.stop) return;
        await loadGroupPrices(group).catch((e) => {
          if (e instanceof BlockedError) throw e;
        });
        progress();
      });
      const asked = new Set();
      try {
        let at = 0;
        do {
          // Passa para a frente só as que ainda podem baratear o plano.
          if (at >= st.limit) {
            // Os preços custam uma consulta a cada 10 jogos; as cartas da pessoa, uma por jogo.
            // Por isso os preços vêm antes, e só são lidas as insígnias que ainda podem compensar.
            const ahead = promising().filter((r) => !hasGamePrices(r) && !asked.has(r.id)).slice(0, PRICE_STEP);
            ahead.forEach((r) => asked.add(r.id));
            await loadPrices(ahead);
            if (st.stop) break;
            const floors = new Map(promising().map((r) => [r, floorOf(r) ?? Infinity]));
            const next = [...floors.keys()].sort((a, b) => (floors.get(a) === floors.get(b) ? 0 : floors.get(a) - floors.get(b)));
            const chosen = new Set(next.slice(0, Math.min(ANALYZE_STEP, Math.max(READ_STEP, toBuy))));
            incomplete = [...incomplete.slice(0, at), ...chosen, ...incomplete.slice(at).filter((r) => !chosen.has(r))];
            all = at + chosen.size;
          } else all = analyzed;
          const step = incomplete.slice(at, Math.min(at + ANALYZE_STEP, all));
          await runBatches(step.filter((r) => !details.has(r.id)), async (r) => {
            if (st.stop) return;
            const d = await loadBadge(r, true);
            if (d) details.set(d.id, d);
          });
          if (st.stop) break;
          if (at === 0) {
            st.offers = settleOffers(st.offers, details);
            saveOffers();
          }

          // As insígnias já completas também podem ganhar outro set: entram na primeira etapa.
          const ids = new Set(step.map((r) => r.id));
          const later = new Set(incomplete.map((r) => r.id));
          const games = loaded().filter((d) => (ids.has(d.id) || (at === 0 && !later.has(d.id))) && maxNewSets(d) > 0);
          const loose = [];
          // Se o grupo falhar, priceGame consulta os jogos um por um.
          await loadPrices(games);
          await runBatches(games.filter((d) => !hasGamePrices(d)), async (badge) => {
            if (!st.stop) await priceGame(badge, loose);
          });
          for (const badge of games.filter(hasGamePrices)) if (!loose.some((l) => l.badge === badge)) await priceGame(badge, loose);
          progress();
          // Cartas que a busca não trouxe: consulta uma por uma.
          await runBatches(loose, async ({ badge, card }) => {
            if (st.stop) return;
            const read = async () => {
              const hash = await resolveHash(card, badge);
              return { hash, book: hash ? await loadBook(hash) : null };
            };
            const { hash, book } = await read().catch((e) => {
              if (e instanceof BlockedError) throw e;
              return {};
            });
            if (book) st.books[hash] = book;
            else st.noPrice.add(badge.name);
          });
          if (st.stop) break;
          at += step.length;
          st.limit = Math.max(st.limit, at);
          // Com um plano completo e de preço certo, a compra já é liberada. A busca segue.
          // Muitos preços a conferir são sinal de plano provisório, com sets repetidos por falta de
          // jogos lidos: conferir agora seria perder tempo com cartas que ainda vão sair dele.
          if (at >= analyzed && st.mode === 'now' && !plan().missingSets && unconfirmed().length <= EARLY_CHECKS && couldImprove()) {
            await runBatches(unconfirmed(), async (hash) => {
              const book = await loadBook(hash);
              if (book) st.books[hash] = book;
            }, (done, total) => showBusy(`${L('Conferindo os preços finais:', 'Checking the final prices:')} ${done} ${L('de', 'of')} ${total}`));
            if (st.stop) break;
            const now = plan();
            st.early = now.missingSets || unconfirmed().length ? null : now;
            drawEarly();
          }
        } while (at < analyzed || couldImprove());
        st.calculated = !st.interrupted || !!st.early;
      } catch (e) {
        // Sem isso, o painel seguiria consultando a Steam para confirmar preços.
        st.calculated = false;
        st.error =
          e instanceof SessionError ? sessionText() : e instanceof BlockedError
            ? L('A Steam limitou as consultas. Espere alguns minutos e tente de novo; o que já foi lido fica guardado.', 'Steam limited the requests. Wait a few minutes and try again; what was already read is kept.')
            : L('Não foi possível consultar a Steam. Tente de novo.', 'Could not reach Steam. Try again.');
        // Ninguém pediu esta busca: em vez do erro, volta o botão de calcular.
        if (st.hidden) st.error = '';
        st.hidden = false;
      }
      savePrices(currency);
      st.searching = false;
      st.early = null;
      st.busy = '';
      render();
    }

    // Na ordem, a estimativa vem da menor venda; confirmar alguns jogos a mais evita perder um mais barato.
    const unconfirmed = () => {
      const extra = st.mode === 'order' ? ORDER_MARGIN : 0;
      const picks = [mainOf('level'), []].flatMap((offers) => plan(offers, extra).picks);
      return estimatedHashes(picks, st.books, st.mode);
    };

    async function confirmPrices() {
      const paused = st.stop;
      const label = L('Conferindo os preços finais', 'Checking the final prices');
      st.busy = `${label}...`;
      st.stop = false;
      render();
      try {
        let before = 0;
        for (let left = unconfirmed(); left.length && !st.interrupted; left = unconfirmed()) {
          await runBatches(left, async (hash) => {
            if (st.interrupted) return;
            st.books[hash] = await loadBook(hash).catch((e) => {
              if (e instanceof BlockedError) throw e;
              return null;
            });
            if (!st.books[hash]) loaded().filter((b) => b.cards.some((c) => c.hash === hash)).forEach((b) => st.noPrice.add(b.name));
          }, (done) => {
            showBusy(`${label}: ${before + done}`);
          });
          before += left.length;
        }
        // O preço confirmado pode encarecer o plano: aí as insígnias restantes voltam a valer a consulta.
        if (st.interrupted) st.calculated = false;
        else if (!paused && couldImprove()) return calculate(true);
      } catch (e) {
        st.calculated = false;
        st.error =
          e instanceof SessionError ? sessionText() : e instanceof BlockedError
            ? L('A Steam limitou as consultas. Espere alguns minutos e tente de novo; o que já foi lido fica guardado.', 'Steam limited the requests. Wait a few minutes and try again; what was already read is kept.')
            : L('Não foi possível consultar a Steam. Tente de novo.', 'Could not reach Steam. Try again.');
        if (st.hidden) st.error = '';
        st.hidden = false;
      }
      savePrices(currency);
      st.busy = '';
      render();
    }

    // Até que nível um valor chega. O plano de um nível serve para todos os anteriores:
    // os sets entram do mais barato para o mais caro.
    async function spendBudget() {
      const cents = parseMoney(st.budgetText);
      st.budgetNote = null;
      if (!(cents > 0)) {
        st.budgetNote = { text: L('Digite quanto quer gastar.', 'Type how much you want to spend.') };
        return render();
      }
      st.budgetStop = false;
      const idle = async () => { while (st.busy) await sleep(50); };
      const costAt = (level) => {
        const p = plan(mainOf('level'), setsForLevel(profile.xp, level) - needed());
        return p.missingSets ? Infinity : p.total;
      };
      const failed = () => st.budgetStop || !!st.error || !st.calculated;
      const max = profile.level + 200;
      let level = profile.level + 1;
      for (;;) {
        setTarget(level);
        await calculate();
        await idle();
        const total = failed() ? Infinity : costAt(level);
        if (total > cents || level >= max) break;
        // Próximo palpite pelo custo médio até aqui, sem saltar mais de 10 níveis por vez.
        const sets = needed();
        const goal = total > 0 ? sets + (cents - total) / (total / sets) : Infinity;
        let next = level + 1;
        while (next < Math.min(max, level + 10) && setsForLevel(profile.xp, next) < goal) next += 1;
        level = next;
      }
      if (failed()) return render();
      let best = level;
      while (best > profile.level && costAt(best) > cents) best -= 1;
      const next = best < max ? costAt(best + 1) : Infinity;
      setTarget(Math.max(best, profile.level + 1));
      st.calculated = true;
      render();
      await idle();
      if (failed()) return;
      const total = plan().total;
      const over = Number.isFinite(next) ? L(` Para o nível ${best + 1}: ${money(next)}.`, ` For level ${best + 1}: ${money(next)}.`) : '';
      st.budgetNote = {
        level: st.target, total,
        text: best <= profile.level
          ? L(`Com ${money(cents)} ainda não dá para subir de nível.`, `${money(cents)} is not enough to level up yet.`) + over
          : L(`Com ${money(cents)} você chega ao nível ${best}, gastando ${money(total)}.`, `With ${money(cents)} you reach level ${best}, spending ${money(total)}.`) + over,
      };
      render();
    }
    const budgetHtml = () => {
      const n = st.budgetNote;
      if (!n || (n.level && (n.level !== st.target || !st.calculated || n.total !== plan().total))) return '';
      return `<p><b>${escapeHtml(n.text)}</b></p>`;
    };

    // Transformar sets prontos em insígnias. Só começa no segundo clique, com a lista na tela.
    const craftable = () => loaded().filter((b) => readySets(b) > 0);
    function craftHtml() {
      const c = st.craft;
      if (!c) return '';
      const list = craftable();
      const chosen = list.filter((b) => !c.skip.has(b.id));
      const sets = sum(chosen.map(readySets));
      const off = st.busy && !st.auto ? 'disabled' : '';
      let html = `<div class="sbc-craft"><p><b>${L('Criar insígnias com os sets prontos', 'Craft badges with your complete sets')}</b></p>`;
      c.done.forEach((d) => { html += `<p>${escapeHtml(d.name)}: ${d.levels ? L(`criada, +${d.levels * XP_PER_SET} XP`, `crafted, +${d.levels * XP_PER_SET} XP`) : L('não foi criada', 'not crafted')}</p>`; });
      if (c.error) html += `<p class="sbc-warn">${escapeHtml(c.error)}</p>`;
      if (c.finished) return `${html}<p><button class="sbc-calc" data-act="reload">${L('Recarregar página', 'Reload page')}</button></p></div>`;
      list.forEach((b) => {
        const n = readySets(b);
        html += `<label class="sbc-check"><input type="checkbox" data-craft="${escapeHtml(b.id)}" ${c.skip.has(b.id) ? '' : 'checked'} ${off}> ${escapeHtml(b.name)}: ${n} ${n === 1 ? 'set' : 'sets'} (+${n * XP_PER_SET} XP)</label>`;
      });
      return `${html}<p class="sbc-warn">${L('As cartas desses sets serão gastas. Isso não pode ser desfeito.', 'The cards in these sets will be used up. This cannot be undone.')}</p>
        <p><button class="sbc-main" data-act="craftgo" ${off || (sets ? '' : 'disabled')}>${sets === 1 ? L('Criar 1 insígnia', 'Craft 1 badge') : L(`Criar ${sets} insígnias`, `Craft ${sets} badges`)}</button>
        <button data-act="craftclose" ${off}>${L('Cancelar', 'Cancel')}</button></p></div>`;
    }
    const profileUrl = () => new URL(document.querySelector('#global_actions a.user_avatar').href, location.href).href.replace(/\/$/, '');
    const sessionId = () => {
      if (!unsafeWindow.g_sessionID) throw new Error('Sessão não encontrada');
      return unsafeWindow.g_sessionID;
    };
    async function postProfile(action, params) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 30000);
      try {
        const res = await fetch(`${profileUrl()}/${action}/`, {
          method: 'POST', credentials: 'include', signal: ctrl.signal,
          body: new URLSearchParams({ ...params, sessionid: sessionId() }),
        });
        if (res.status === 429) throw new BlockedError('A Steam limitou as consultas.');
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return JSON.parse(await res.text());
      } finally {
        clearTimeout(timer);
      }
    }
    async function craftOne(badge, sets) {
      const args = craftArgs(await fetchDoc(badge.pageUrl), badge);
      if (!args) return 0;
      const levels = Math.min(sets, args.levels);
      const data = await postProfile('ajaxcraftbadge', { appid: args.appid, series: args.series, border_color: args.border, levels: String(levels) });
      return data && data.Badge ? levels : 0;
    }
    async function craftAll() {
      const c = st.craft;
      const todo = craftable().filter((b) => !c.skip.has(b.id)).map((b) => ({ b, sets: readySets(b) }));
      if (!todo.length || c.finished) return;
      st.stop = false;
      st.searching = true;
      try {
        for (const [i, { b, sets }] of todo.entries()) {
          if (st.stop) break;
          st.busy = `${L('Criando insígnias:', 'Crafting badges:')} ${i + 1} ${L('de', 'of')} ${todo.length}`;
          render();
          const levels = await craftOne(b, sets);
          c.done.push({ name: b.name, levels });
          if (levels) st.crafted = true;
          await sleep(1000);
        }
      } catch {
        // Sem resposta clara, a insígnia pode ter sido criada: não repete.
        c.error = L('A Steam não respondeu direito e a criação parou. Recarregue a página para ver o que foi criado.', 'Steam did not answer properly and crafting stopped. Reload the page to see what was crafted.');
        st.crafted = true;
      }
      c.finished = true;
      st.searching = false;
      st.busy = '';
      render();
    }

    // Um botão só, sempre no mesmo lugar: primeiro mostra os preços, depois leva à compra.
    function goHtml() {
      // Depois de criar insígnias, o nível e as cartas desta página estão velhos.
      if (st.crafted) return '';
      const see = L('Ver preços', 'See prices');
      if (st.hidden) return `<button class="sbc-calc" data-act="reveal">${see}</button>`;
      const p = st.early || (st.calculated && (!st.busy || st.trading) && setsToClose() > 0 ? plan() : null);
      if (!p || !p.picks.length) return `<button class="sbc-calc" data-act="calc" ${st.busy || setsToClose() <= 0 ? 'disabled' : ''}>${see}</button>`;
      if (!p.picks.some((x) => x.items.length)) return '';
      const label = st.mode === 'order' ? L('Fazer ofertas', 'Make offers') : L('Comprar cartas', 'Buy cards');
      const searching = !!(st.early && st.busy); // o valor ainda pode cair
      return `<button class="sbc-main" data-act="buy" title="${searching ? L('A busca continua, e o valor ainda pode cair. ', 'The search goes on, and the amount may still drop. ') : ''}${L('Abre a página da Steam já preenchida. Você confere e confirma lá.', 'Opens the Steam page already filled in. You review and confirm there.')}" ${st.busy && !st.early ? 'disabled' : ''}>${searching ? '<span class="sbc-spin" aria-hidden="true"></span>' : ''}${label}: ${searching ? L('até ', 'up to ') : ''}${money(p.total)}</button>`;
    }
    function quickHtml() {
      if (st.hidden) return '';
      const parts = st.links
        .map((u, i) => `<a href="${escapeHtml(u)}" target="_blank">${L('Parte', 'Part')} ${i + 1} ${L('de', 'of')} ${st.links.length}</a>`).join(' ');
      return parts + (st.early && st.busy ? `<span class="sbc-muted">${L('Já dá para comprar. A busca por opções mais baratas continua.', 'You can already buy. The search for cheaper options goes on.')}</span>` : '');
    }
    // Mostra o plano já completo sem refazer o resto do painel.
    const drawEarly = () => {
      drawQuick();
      const el = root.querySelector('.sbc-result');
      if (el && st.tab === 'level' && !st.hidden && st.early) el.innerHTML = resultHtml();
    };
    const drawQuick = () => {
      const go = root.querySelector('.sbc-go');
      if (!go) return;
      go.innerHTML = goHtml();
      root.querySelector('.sbc-quick').innerHTML = quickHtml();
    };

    function buy(picks) {
      const items = picks.flatMap((p) => p.items.map((c) => ({ hash: c.hash, qty: c.need, price: c.price })));
      const token = newToken();
      GM_setValue('sbc_pending', {
        token, at: Date.now(), mode: st.mode,
        items: Object.fromEntries(items.map((i) => [i.hash, { qty: i.qty, price: i.price }])),
      });
      return buildMultibuyUrls(items, token);
    }

    const setsToClose = () => {
      const readyTotal = sum(loaded().map(readySets));
      return needed() - (st.useReady ? Math.min(readyTotal, needed()) : 0);
    };
    const targets = () =>
      tradeTargets(applyOffers(levelLoaded(), mainOf('level')).filter((b) => !st.excluded.has(b.id)), setsToClose());

    const soloTargets = (offers = mainOf('trades')) => tradeTargets(applyOffers(loaded(), offers), Infinity, Infinity);
    const sentOffers = () => st.offers.filter((o) => o.status === 'sent');
    const optionsOf = (tab, badgeId) => st.offers.filter((o) => o.alt && o.from === tab && o.swaps.some((w) => w.badgeId === badgeId)).length;
    // Primeiro os jogos ainda sem troca; depois, outras opções para os que já têm.
    const soloGroup = (total) => {
      const group = nextGroup(soloTargets(), st.tried, total);
      return group.games.length ? group : nextGroup(soloTargets(sentOffers()).filter((t) => optionsOf('trades', t.badge.id) < MAX_OPTIONS), st.tried, total);
    };
    const unread = () => started.filter((r) => r.owned > 0 && !details.has(r.id));

    const showBusy = (text) => {
      st.busy = text;
      const el = root.querySelector('.sbc-busy');
      if (el && !st.hidden) el.textContent = text;
    };
    async function readUnread() {
      const missing = [...unreadReady(), ...unread()];
      if (!missing.length) return;
      await runBatches(missing, async (r) => {
        if (st.stop) return;
        const d = await loadBadge(r, true);
        if (d) details.set(d.id, d);
      }, (done, total) => showBusy(`${L('Lendo suas cartas', 'Reading your cards')}: ${done} ${L('de', 'of')} ${total}`));
      st.offers = settleOffers(st.offers, details);
      arrange();
      saveOffers();
    }

    async function loadSummary() {
      st.error = '';
      st.stop = false;
      st.searching = true;
      st.busy = L('Lendo suas cartas...', 'Reading your cards...');
      render();
      await refreshOrders();
      try {
        await readUnread();
        if (!st.stop) {
          showBusy(L('Lendo o inventário...', 'Reading your inventory...'));
          st.extrasError = false;
          st.sellable = await loadExtras(rows, extras).catch((e) => {
            if (e instanceof BlockedError) throw e;
            st.extrasError = true;
            return {};
          });
        }
      } catch (e) {
        st.extrasError = true;
        st.error = e instanceof SessionError ? sessionText() : e instanceof BlockedError
          ? L('A Steam limitou as consultas. Espere alguns minutos e tente de novo; o que já foi lido fica guardado.', 'Steam limited the requests. Wait a few minutes and try again; what was already read is kept.')
          : L('Não foi possível consultar a Steam. Tente de novo.', 'Could not reach Steam. Try again.');
      }
      if (st.stop) st.extrasError = true;
      st.summary = true;
      st.searching = false;
      st.busy = '';
      render();
    }

    const summary = () => spareSummary(applyOrders([...loaded(), ...extras.values()], st.orders));

    // Cartas do grupo que dá para vender: fora as prometidas em propostas abertas e as que o Mercado não aceita.
    const sellList = (key) => {
      if (st.sell?.items) return st.sell.items;
      const promised = {};
      sentOffers().forEach((o) => o.swaps.forEach((w) => (promised[w.give.hash] = (promised[w.give.hash] || 0) + 1)));
      return summary()[key].flatMap((b) => b.cards.map((c) => ({
        hash: c.hash, label: `${b.name} - ${c.name}`, qty: c.qty,
        max: Math.min(c.qty, Math.max(0, (st.sellable[c.hash] || 0) - (promised[c.hash] || 0))),
      })));
    };
    const sellRows = () => sellList(st.sell.key).filter((c) => c.max > 0).slice(0, MAX_SELL).map((c) => {
      const pick = st.sell.picks[c.hash] || {};
      const book = st.sell.books[c.hash];
      const qty = Math.min(c.max, Math.max(1, pick.qty || c.max));
      const floor = st.fees?.lowest || 1;
      const auto = st.sell.mode === 'quick' ? quickPrice(book, qty, st.orders[c.hash]) : book?.sell[0]?.[0] ?? null;
      const typed = pick.price > 0;
      const price = typed ? Math.max(floor, pick.price) : auto === null || (st.sell.mode === 'quick' && auto < floor) ? null : Math.max(floor, auto);
      const gets = price && st.fees ? receivedFrom(price, st.fees) : null;
      return { ...c, qty, price, gets, on: !!pick.on && price !== null };
    });

    // Fundos e emoticons: quanto valem em gemas e à venda.
    async function loadGems() {
      st.error = '';
      st.stop = false;
      st.searching = true;
      st.gems = null;
      st.gemPicks = {};
      st.gemNote = '';
      st.grind = null;
      if (st.sell?.items) st.sell = null;
      st.busy = L('Lendo o inventário...', 'Reading your inventory...');
      render();
      const count = (label) => (done, total) => showBusy(`${label}: ${done} ${L('de', 'of')} ${total}`);
      const soft = (e) => {
        if (e instanceof BlockedError) throw e;
      };
      try {
        const { assets, descriptions } = await loadInventory();
        const items = gemItems(assets, descriptions);
        const byClass = new Map(descriptions.map((d) => [`${d.classid}_${d.instanceid}`, d.market_hash_name]));
        const owned = sum(assets.filter((a) => byClass.get(`${a.classid}_${a.instanceid}`) === GEMS).map((a) => Number(a.amount) || 0));
        const sample = items.find((x) => x.marketable);
        if (sample && !st.fees)
          st.fees = await request(buildMultisellUrls([{ hash: sample.hash, qty: 1 }], 'x')[0].replace(/&sbc=x$/, '')).then(parseFees).catch(soft) || null;
        priceCache.delete(GEM_SACK); // o valor do saco é sempre o de agora
        const sackBid = quickPrice(await loadBook(GEM_SACK), 1);
        const at = Date.now();
        if (items.length && (!st.fees || !sackBid)) throw new Error('Taxas ou preço das gemas não lidos');
        const sack = items.length ? receivedFrom(sackBid, st.fees) : 0;

        const apps = [...new Set(items.map((x) => x.appid))];
        const groups = chunks(apps, GAMES_PER_SEARCH);
        const prices = new Map();
        const priced = new Set();
        await runBatches(groups, async (group) => {
          if (st.stop) return;
          (await loadItemPrices(group)).forEach((v, hash) => prices.set(hash, v));
          group.forEach((id) => priced.add(id));
        }, count(L('Consultando preços, grupos de jogos', 'Checking prices, groups of games')));

        const goo = GM_getValue('sbc_goo') || {};
        const first = new Map(items.map((x) => [x.appid, x]));
        try {
          await runBatches(apps.filter((id) => !(id in goo)), async (id) => {
            if (!st.stop) goo[id] = await loadGoo(first.get(id));
          }, count(L('Lendo o valor em gemas, jogos', 'Reading gem values, games')));
        } finally {
          GM_setValue('sbc_goo', goo);
        }

        const list = items.filter((x) => x.appid in goo && priced.has(x.appid))
          .map((x) => ({ ...x, goo: goo[x.appid], sell: prices.get(x.hash) || 0 }));
        // Toda ordem de compra aberta fica abaixo da menor venda, senão já teria sido atendida.
        // Só vale consultar quando ainda sobra espaço para ela ganhar das gemas.
        const beats = (cents, x) => receivedFrom(cents, st.fees) > (x.goo * sack) / 1000;
        let bids = list.filter((x) => x.marketable && (!x.sell || (x.sell > st.fees.lowest && beats(x.sell - 1, x))));
        const looking = L('Procurando compradores', 'Looking for buyers');
        // Primeiro muitos itens por consulta; um a um, só o que pode ganhar das gemas ou ficou sem resposta.
        const seen = st.stop ? new Map() : await loadBids(bids.map((x) => x.hash), () => showBusy(`${looking}...`)).catch(soft) || new Map();
        bids = bids.filter((x) => {
          const bid = seen.get(x.hash);
          if (bid === undefined || (!x.sell && bid)) return true;
          const real = realBid(bid, x.sell);
          x.checked = !real; // sem comprador
          return !!real && beats(real, x);
        });
        await runBatches(bids, async (x) => {
          if (st.stop) return;
          const book = await loadBook(x.hash);
          x.book = book;
          x.sell = book?.sell[0]?.[0] || x.sell;
          x.checked = true;
        }, count(looking));
        const done = list.filter((x) => !bids.includes(x) || x.checked);
        st.gems = { list: done, sack, sackBid, at, owned, unread: items.length - done.length };
      } catch (e) {
        st.error = e instanceof SessionError ? sessionText() : e instanceof BlockedError
          ? L('A Steam limitou as consultas. Espere alguns minutos e tente de novo; as gemas já lidas ficam guardadas.', 'Steam limited the requests. Wait a few minutes and try again; gem values already read are kept.')
          : L('Não foi possível consultar a Steam. Tente de novo.', 'Could not reach Steam. Try again.');
      }
      st.searching = false;
      st.busy = '';
      render();
    }

    const gemRows = (best) => (st.gems ? gemView(st.gems.list, { kind: st.gemKind, spare: st.gemSpare }, st.gems.sack, st.fees) : [])
      .filter((x) => !best || x.best === best).sort((a, b) => b[b.best] * b.qty - a[a.best] * a.qty)
      .map((x) => {
        const pick = st.gemPicks[x.key] || {};
        const max = x.best === 'gems' ? Math.min(x.qty, x.assetids.length) : x.qty;
        return { ...x, max, take: Math.min(max, Math.max(1, pick.qty || max)), on: !!pick.on && max > 0 };
      });
    const plural = (n) => `${n.toLocaleString(locale())} ${n === 1 ? L('item', 'item') : L('itens', 'items')}`;
    const gemCount = (n) => `${n.toLocaleString(locale())} ${n === 1 ? L('gema', 'gem') : L('gemas', 'gems')}`;

    function openGemSell(best) {
      const items = gemRows(best).filter((x) => x.on).map((x) => ({ hash: x.hash, label: `${x.game} - ${x.name}`, qty: x.take, max: x.take }));
      if (items.length) openSell(best, items);
    }

    function openGrind() {
      const items = gemRows('gems').filter((x) => x.on);
      if (!items.length) return;
      st.error = '';
      st.gemNote = '';
      // As primeiras cópias ficam: a conversão pega do fim da lista.
      st.grind = items.map((x) => ({ key: x.key, name: x.name, game: x.game, appid: x.appid, goo: x.goo, take: x.take, ids: x.assetids.slice(-x.take) }));
      render();
    }

    // Converte um item por vez, só depois do segundo clique. Sem resposta clara, para e não repete.
    async function grindAll() {
      const todo = st.grind;
      if (!todo || st.searching) return;
      const total = sum(todo.map((x) => x.ids.length));
      let count = 0;
      let gems = 0;
      let changed = false;
      st.error = '';
      st.stop = false;
      st.searching = true;
      const progress = () => `${L('Transformando em gemas:', 'Turning into gems:')} ${count} ${L('de', 'of')} ${total}`;
      st.busy = progress();
      render();
      try {
        for (const x of todo) {
          if (st.stop) break;
          const args = { appid: x.appid, contextid: '6' };
          // O valor mostrado na confirmação precisa ser o que a Steam paga agora.
          const now = JSON.parse(await request(`${profileUrl()}/ajaxgetgoovalue/?${new URLSearchParams({ sessionid: sessionId(), ...args, assetid: x.ids[0] })}`));
          if (Number(now?.goo_value) !== x.goo) {
            changed = true;
            throw new Error('Valor em gemas mudou');
          }
          for (const id of x.ids) {
            if (st.stop) break;
            const data = await postProfile('ajaxgrindintogoo', { ...args, assetid: id, goo_value_expected: String(x.goo) });
            if (!data || (data.success !== undefined && Number(data.success) !== 1)) throw new Error('Conversão recusada');
            count += 1;
            gems += x.goo;
            const item = st.gems.list.find((i) => i.key === x.key);
            item.qty -= 1;
            item.assetids = item.assetids.filter((i) => i !== id);
            item.assetid = item.assetids[0] || item.assetid;
            showBusy(progress());
            await sleep(500);
          }
        }
        st.gems.list = st.gems.list.filter((x) => x.qty > 0);
        st.gems.owned += gems;
      } catch (e) {
        // O último item pode ter sido convertido ou não: a lista precisa ser lida de novo.
        st.gems = null;
        if (changed) {
          const goo = GM_getValue('sbc_goo') || {};
          todo.forEach((x) => delete goo[x.appid]);
          GM_setValue('sbc_goo', goo);
        }
        st.error = changed
          ? L('O valor em gemas de um item mudou, e a conversão parou antes dele. Compare de novo para ver o valor atual.', 'The gem value of an item changed, and converting stopped before it. Compare again to see the current value.')
          : e instanceof SessionError ? sessionText()
            : L('A Steam não respondeu direito e a conversão parou. Compare de novo para ver o que ainda está no inventário.', 'Steam did not answer properly and converting stopped. Compare again to see what is still in your inventory.');
      }
      st.gemNote = count
        ? L(`${plural(count)} ${count === 1 ? 'virou' : 'viraram'} ${gemCount(gems)}.`, `${plural(count)} turned into ${gemCount(gems)}.`)
        : L('Nenhuma conversão foi confirmada.', 'No conversion was confirmed.');
      st.grind = null;
      st.gemPicks = {};
      st.searching = false;
      st.busy = '';
      render();
    }

    function grindHtml() {
      const count = sum(st.grind.map((x) => x.take));
      const gems = sum(st.grind.map((x) => x.take * x.goo));
      return `<div class="sbc-summary"><h3>${L('Confira o que vai virar gemas', 'Check what will be turned into gems')}</h3>
        <table><tr><th>${L('Item', 'Item')}</th><th>${L('Quantidade', 'Quantity')}</th><th class="sbc-num">${L('Gemas', 'Gems')}</th></tr>${st.grind.map((x) => `<tr>
          <td>${escapeHtml(x.name)}<div class="sbc-muted">${escapeHtml(x.game)}</div></td><td>${x.take}</td><td class="sbc-num">${(x.take * x.goo).toLocaleString(locale())}</td></tr>`).join('')}</table>
        <p class="sbc-warn">${L('Isso não pode ser desfeito. O script não sabe quais fundos e emoticons você usa no perfil: confira se algum deles está na lista.', 'This cannot be undone. The script does not know which backgrounds and emoticons you use on your profile: check that none of them is on the list.')}</p>
        ${st.searching ? '' : `<div class="sbc-foot"><b>${plural(count)}, ${gemCount(gems)}, ${money(Math.round((gems * st.gems.sack) / 1000))}</b>
          <button data-act="grindclose">${L('Voltar à lista', 'Back to the list')}</button>
          <button class="sbc-main" data-act="grindgo">${L(`Transformar ${plural(count)} em gemas`, `Turn ${plural(count)} into gems`)}</button></div>`}</div>`;
    }

    function gemsHtml() {
      const g = st.gems;
      const off = st.busy && !st.auto ? 'disabled' : '';
      const rows = gemRows();
      const of = (best) => rows.filter((x) => x.best === best);
      const total = (list, key) => sum(list.map((x) => x.qty * x[key]));
      const cash = (v) => money(Math.round(v));
      const groups = [
        ['gems', L('Valem mais em gemas', 'Worth more as gems'), L('Nenhum item vale mais em gemas.', 'No item is worth more as gems.')],
        ['now', L('Valem mais vendendo agora', 'Worth more selling now'), L('Nenhum item tem comprador pagando mais que as gemas.', 'No item has a buyer paying more than the gems.')],
        ['later', L('Podem valer mais anunciando', 'May be worth more if listed'), L('Nenhum item nesta situação.', 'No items here.')],
      ];
      const pays = (cents, lowest) => `<div class="sbc-muted">${lowest ? L('mínimo', 'lowest') : L('preço', 'price')} ${money(cents)}</div>`;
      const table = ([key, title, empty]) => {
        const list = of(key);
        if (!list.length) return `<h3>${title}</h3><p class="sbc-muted">${empty}</p>`;
        const id = `gems-${key}`;
        const all = st.openLists.has(id);
        const chosen = list.filter((x) => x.on);
        const n = sum(chosen.map((x) => x.take));
        const free = list.filter((x) => x.max > 0);
        const label = key === 'gems' ? L('Transformar em gemas', 'Turn into gems') : L('Vender', 'Sell');
        const value = sum(chosen.map((x) => x.take * x[key]));
        return `<h3 class="sbc-listhead">${title}: ${plural(sum(list.map((x) => x.qty)))}, ${cash(total(list, key))}</h3>
          ${key === 'later' ? `<p class="sbc-muted">${L('Sem comprador que pague mais que as gemas agora. O valor é o do menor anúncio, e pode demorar ou não vender.', 'No buyer pays more than the gems right now. The amount is that of the lowest listing, and it may take long or never sell.')}</p>` : ''}
          <table class="sbc-pick"><tr><th><input type="checkbox" data-gemall="${key}" aria-label="${L('Selecionar todos', 'Select all')}: ${title}" ${free.length && free.every((x) => x.on) ? 'checked' : ''} ${off}></th><th>${L('Item', 'Item')}</th><th>${L('Quantidade', 'Quantity')}</th><th class="sbc-num">${L('Em gemas', 'As gems')}</th><th class="sbc-num">${L('Vendendo agora', 'Selling now')}</th><th class="sbc-num">${L('Anunciando', 'Listing')}</th></tr>${(all ? list : list.slice(0, SHORT_LIST)).map((x) => `<tr>
            <td><input type="checkbox" data-gemon="${escapeHtml(x.key)}" aria-label="${label}: ${escapeHtml(x.name)}" ${x.on ? 'checked' : ''} ${off || (x.max ? '' : 'disabled')}></td>
            <td><a href="https://steamcommunity.com/my/inventory/#753_6_${escapeHtml(x.assetid)}" target="_blank">${escapeHtml(x.name)}</a><div class="sbc-muted">${escapeHtml(x.game)}, ${x.kind === 'background' ? L('fundo', 'background') : L('emoticon', 'emoticon')}</div></td>
            <td>${x.max > 1 ? `<input type="number" data-gemqty="${escapeHtml(x.key)}" min="1" max="${x.max}" value="${x.take}" aria-label="${L('Quantidade', 'Quantity')}: ${escapeHtml(x.name)}" ${off}> ${L('de', 'of')} ${x.max}` : x.qty}</td>
            <td class="sbc-num">${cash(x.gems)}<div class="sbc-muted">${gemCount(x.goo)}</div></td>
            <td class="sbc-num">${!x.marketable ? L('não pode ser vendido', 'cannot be sold') : x.now ? `${cash(x.now)}${pays(x.bid)}` : (x.checked ? !x.bid : x.stuck) ? L('sem comprador', 'no buyer') : L('menos que as gemas', 'less than the gems')}</td>
            <td class="sbc-num">${!x.marketable ? '' : x.later ? `${cash(x.later)}${pays(x.sell, x.stuck)}` : L('sem anúncio', 'no listing')}</td></tr>`).join('')}</table>
          <div class="sbc-foot">${list.length > SHORT_LIST ? `<button class="sbc-link" data-list="${id}">${all ? L('ver menos', 'show less') : L(`ver todos (${list.length})`, `show all (${list.length})`)}</button>` : ''}
            <span class="sbc-side">${n ? `${plural(n)}, ${cash(value)}` : L('Marque os itens que quiser', 'Check the items you want')}</span>
            <button ${n ? 'class="sbc-calc"' : 'disabled'} data-act="${key === 'gems' ? 'grind' : `sell-${key}`}" ${off}>${label}</button></div>`;
      };
      const gems = of('gems');
      const stat = (label, value) => `<div class="sbc-stat"><span>${label}</span><strong>${value}</strong></div>`;
      const time = g ? new Date(g.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '';
      const selling = st.sell?.items;
      const filters = g?.list.length && !st.grind && !selling;
      return `${g?.list.length ? `<div class="sbc-stats sbc-three">
          ${stat(L('Melhor em gemas', 'Better as gems'), gemCount(sum(gems.map((x) => x.qty * x.goo))))}
          ${stat(L('Valor dessas gemas', 'Value of those gems'), cash(total(gems, 'gems')))}
          ${stat(L('Melhor vendendo agora', 'Better selling now'), cash(total(of('now'), 'now')))}</div>` : ''}
        <div class="sbc-controls"><p class="sbc-muted sbc-help">${g?.list.length
          ? L(`<b>Saco de 1.000 gemas:</b> o comprador paga ${money(g.sackBid)} e você recebe ${money(g.sack)}, lido às ${time}. É o valor usado na conta. Você tem ${gemCount(g.owned)} ${g.owned === 1 ? 'solta' : 'soltas'}.`, `<b>Sack of 1,000 gems:</b> the buyer pays ${money(g.sackBid)} and you receive ${money(g.sack)}, read at ${time}. This is the value used here. You have ${g.owned.toLocaleString(locale())} loose ${g.owned === 1 ? 'gem' : 'gems'}.`)
          : L('Compara os seus fundos e emoticons: quanto cada um vale em gemas e quanto você recebe vendendo. Depois, você escolhe o que vender ou transformar em gemas.', 'Compares your backgrounds and emoticons: how much each is worth as gems and how much you get by selling. Then you choose what to sell or turn into gems.')}</p>
          <span class="sbc-busy sbc-muted">${escapeHtml(st.busy)}</span>
          ${st.searching ? `<button data-act="stop">${L('Parar', 'Stop')}</button>` : ''}
          <button class="${g ? '' : 'sbc-calc'}" data-act="gems" ${off}>${g ? L('Comparar de novo', 'Compare again') : L('Comparar meus itens', 'Compare my items')}</button></div>
        ${filters ? `<div class="sbc-controls sbc-filters">${segHtml('sbc_gemkind', L('Mostrar', 'Show'), [['all', L('Todos', 'All')], ['background', L('Fundos', 'Backgrounds')], ['emoticon', L('Emoticons', 'Emoticons')]].map(([v, text]) => [v, st.gemKind === v, text]), off)}
          ${segHtml('sbc_gemspare', L('Quantidade', 'Quantity'), [['', !st.gemSpare, L('Todas as cópias', 'All copies')], ['1', st.gemSpare, L('Só repetidos', 'Duplicates only'), L('Guarda uma cópia de cada', 'Keeps one copy of each')]], off)}
          ${st.gemSpare ? `<span class="sbc-muted">${L('Uma cópia de cada fica guardada e não entra na lista.', 'One copy of each is kept and is not on the list.')}</span>` : ''}</div>` : ''}
        <div class="sbc-result">${st.error ? `<p class="sbc-warn">${escapeHtml(st.error)}</p>` : ''}${st.gemNote ? `<p><b>${escapeHtml(st.gemNote)}</b></p>` : ''}${g && !g.list.length && !g.unread && !st.gemNote ? `<p>${L('Não há fundos nem emoticons que possam virar gemas no seu inventário.', 'There are no backgrounds or emoticons in your inventory that can become gems.')}</p>` : ''}${g?.unread ? `<p class="sbc-warn">${L(`Ficaram ${g.unread} item(ns) sem comparar. Clique em "Comparar de novo" para completar.`, `${g.unread} item(s) were not compared. Click "Compare again" to finish.`)}</p>` : ''}
          ${!g?.list.length ? '' : st.grind ? grindHtml() : selling ? sellHtml() : `<div class="sbc-summary sbc-gems">${groups.map(table).join('')}
            <p class="sbc-muted">${L(`O valor de cima é o que você recebe, já sem as taxas, e o preço embaixo é o que o comprador paga. As taxas são duas, a da Steam e a do jogo, e cada uma custa pelo menos ${money(st.fees.min)} por item: por isso elas pesam mais no que é barato. As gemas só podem ser vendidas em sacos de 1.000. <a href="https://steamcommunity.com/tradingcards/boostercreator/" target="_blank">Ver quais pacotes de cartas compensam</a>`, `The amount on top is what you receive, with fees already taken out, and the price below is what the buyer pays. There are two fees, Steam's and the game's, and each costs at least ${money(st.fees.min)} per item, so they weigh more on cheap items. Gems can only be sold in sacks of 1,000. <a href="https://steamcommunity.com/tradingcards/boostercreator/" target="_blank">See which booster packs pay off</a>`)}</p></div>`}</div>`;
    }

    // `items` vem da aba Gemas, já escolhido; sem ele, são as cartas do grupo.
    async function openSell(key, items) {
      st.error = '';
      st.stop = false;
      st.searching = true;
      st.links = [];
      st.sell = { key, items, mode: key === 'now' ? 'quick' : 'now', picks: Object.fromEntries((items || []).map((c) => [c.hash, { on: true }])), books: {}, links: [] };
      st.busy = L('Consultando preços...', 'Checking prices...');
      render();
      try {
        const cards = sellList(key).filter((c) => c.max > 0).slice(0, MAX_SELL);
        if (cards.length && !st.fees)
          st.fees = await request(buildMultisellUrls([{ hash: cards[0].hash, qty: 1 }], 'x')[0].replace(/&sbc=x$/, '')).then(parseFees).catch((e) => {
            if (e instanceof BlockedError) throw e;
            return null;
          });
        await runBatches(cards, async (c) => {
          if (!st.stop) st.sell.books[c.hash] = await loadBook(c.hash);
        }, (done, total) => showBusy(`${L('Consultando preços', 'Checking prices')}: ${done} ${L('de', 'of')} ${total}`));
      } catch (e) {
        st.error = e instanceof SessionError ? sessionText() : e instanceof BlockedError
          ? L('A Steam limitou as consultas. Espere alguns minutos e tente de novo; o que já foi lido fica guardado.', 'Steam limited the requests. Wait a few minutes and try again; what was already read is kept.')
          : L('Não foi possível consultar a Steam. Tente de novo.', 'Could not reach Steam. Try again.');
      }
      st.searching = false;
      st.busy = '';
      render();
    }

    function sellHtml() {
      const list = sellList(st.sell.key);
      const blocked = sum(list.map((c) => c.qty - c.max));
      const rest = list.filter((c) => c.max > 0).length - MAX_SELL;
      const cards = sellRows();
      const chosen = cards.filter((c) => c.on);
      const total = sum(chosen.map((c) => c.qty * (c.gets || 0)));
      const count = sum(chosen.map((c) => c.qty));
      let html = `<div class="sbc-sell"><h3 class="sbc-listhead">${st.sell.items ? L('Vender itens', 'Sell items') : L('Vender cartas', 'Sell cards')} <button data-act="closesell">${L('Voltar à lista', 'Back to the list')}</button></h3>`;
      if (st.sell.key === 'useful') html += `<p class="sbc-warn">${L('Estas repetidas ainda podem virar cartas que faltam. Vale tentar a troca com bots antes de vender.', 'These duplicates can still become cards you are missing. Try trading with bots before you sell.')}</p>`;
      if (cards.length) {
        html += `<div class="sbc-sellbar">${segHtml('sbc_sellmode', L('Preço', 'Price'), [['now', st.sell.mode === 'now', L('Menor venda atual', 'Lowest listing')], ['quick', st.sell.mode === 'quick', L('Venda rápida', 'Quick sell')]])}
          <p class="sbc-muted">${st.sell.mode === 'quick'
            ? L('Usa as ordens de compra abertas, contando a quantidade. Tende a vender na hora, por um valor menor.', 'Uses the open buy orders, counting the quantity. It tends to sell right away, for less.')
            : L('Usa o preço da menor venda. Pode demorar até alguém comprar.', 'Uses the price of the lowest listing. It may take a while for someone to buy.')} ${L('Você pode digitar outro preço.', 'You can type another price.')}</p></div>
          <table><tr><th><input type="checkbox" data-act="sellall" aria-label="${L('Selecionar todas', 'Select all')}" ${cards.some((c) => c.price !== null) && cards.every((c) => c.on || c.price === null) ? 'checked' : ''}></th><th>${st.sell.items ? L('Item', 'Item') : L('Carta', 'Card')}</th><th>${L('Quantidade', 'Quantity')}</th><th>${L('Comprador paga', 'Buyer pays')}</th><th class="sbc-num">${st.sell.items ? L('Você recebe por item', 'You receive per item') : L('Você recebe por carta', 'You receive per card')}</th></tr>`;
        cards.forEach((c) => {
          const h = escapeHtml(c.hash);
          const label = escapeHtml(c.label);
          html += `<tr><td><input type="checkbox" data-sellon="${h}" aria-label="${L('Vender', 'Sell')} ${label}" ${c.on ? 'checked' : ''} ${c.price === null ? 'disabled' : ''}></td>
            <td><a href="https://steamcommunity.com/market/listings/753/${encodeURIComponent(c.hash)}" target="_blank">${label}</a></td>
            <td><input type="number" data-sellqty="${h}" min="1" max="${c.max}" value="${c.qty}" aria-label="${L('Quantidade', 'Quantity')}: ${label}"> ${L('de', 'of')} ${c.max}</td>
            <td><input type="text" data-sellprice="${h}" value="${c.price === null ? '' : (c.price / 100).toFixed(2).replace('.', L(',', '.'))}" aria-label="${L('Comprador paga', 'Buyer pays')}: ${label}">${c.price === null ? ` <span class="sbc-muted">${!st.sell.books[c.hash] ? L('preço não lido', 'price not read') : st.sell.mode === 'quick' ? L('sem ordens suficientes', 'not enough orders') : L('sem venda atual', 'no listing')}</span>` : ''}</td>
            <td class="sbc-num">${c.gets === null ? L('veja na Steam', 'see on Steam') : money(c.gets)}</td></tr>`;
        });
        html += `</table><div class="sbc-foot"><b>${st.sell.items ? plural(count) : `${count} ${count === 1 ? L('carta', 'card') : L('cartas', 'cards')}`}${count && st.fees ? `, ${L('você recebe', 'you receive')} ${money(total)}` : ''}</b>
          <button class="sbc-main" data-act="sell" ${count ? '' : 'disabled'}>${L('Abrir venda na Steam', 'Open sale on Steam')}</button>${st.sell.links
            .map((u, i) => `<a href="${escapeHtml(u)}" target="_blank">${L('Parte', 'Part')} ${i + 1} ${L('de', 'of')} ${st.sell.links.length}</a>`).join(' ')}</div>
          <p class="sbc-muted">${L('Valores já sem as taxas da Steam e do jogo, que pesam mais no que é barato. Nada é anunciado até você confirmar na página da Steam.', 'Values already exclude the Steam and game fees, which weigh more on cheap items. Nothing is listed until you confirm on the Steam page.')} ${st.sell.items ? L('Depois de vender, compare de novo.', 'After selling, compare again.') : L('Depois de vender, recarregue esta página.', 'After selling, reload this page.')}</p>`;
      } else html += `<p>${L('Nenhuma carta deste grupo pode ser vendida agora.', 'No card in this group can be sold right now.')}</p>`;
      if (blocked) html += `<p class="sbc-muted">${L(`Ficaram de fora ${blocked} carta(s) que o Mercado não aceita agora ou que estão em propostas de troca abertas.`, `Left out: ${blocked} card(s) that the Market does not accept right now or that are in open trade offers.`)}</p>`;
      if (rest > 0) html += `<p class="sbc-muted">${st.sell.items ? L(`Mostrando os primeiros ${MAX_SELL} itens. Outros ${rest} ficam para a próxima venda.`, `Showing the first ${MAX_SELL} items. Another ${rest} are left for the next sale.`) : L(`Mostrando as primeiras ${MAX_SELL} cartas. Outras ${rest} ficam para a próxima venda.`, `Showing the first ${MAX_SELL} cards. Another ${rest} are left for the next sale.`)}</p>`;
      return `${html}</div>`;
    }

    function sell() {
      const items = sellRows().filter((c) => c.on);
      const token = newToken();
      GM_setValue('sbc_selling', { token, at: Date.now(), items: Object.fromEntries(items.map((c) => [c.hash, { qty: c.qty, price: c.price }])) });
      return buildMultisellUrls(items, token);
    }

    function summaryHtml() {
      if (!st.summary) return '';
      if (st.sell && !st.sell.items) return sellHtml();
      const group = (key, title, empty, status) => {
        const list = summary()[key];
        const total = sum(list.map((b) => b.copies));
        const all = st.openLists.has(key);
        const count = `${total} ${total === 1 ? L('carta', 'card') : L('cartas', 'cards')} ${L('em', 'in')} ${list.length} ${list.length === 1 ? L('jogo', 'game') : L('jogos', 'games')}`;
        if (!list.length) return `<h3>${title}</h3><p class="sbc-muted">${empty}</p>`;
        return `<h3 class="sbc-listhead">${title}: ${count} <button data-copy="${key}">${L('Copiar lista', 'Copy list')}</button>${st.extrasError ? '' : ` <button data-sell="${key}">${L('Vender cartas', 'Sell cards')}</button>`}</h3>
          <table><tr><th>${L('Cartas', 'Cards')}</th><th>${L('Nível', 'Level')}</th><th>${L('Situação', 'Status')}</th></tr>${(all ? list : list.slice(0, SHORT_LIST)).map((b) => `<tr>
            <td>${cardLines([b]).map((l) => `<div>${escapeHtml(l)}</div>`).join('')}</td>
            <td><a href="${escapeHtml(b.pageUrl)}" target="_blank">${b.max ? `${b.level} ${L('de', 'of')} ${b.max}` : b.level}</a></td>
            <td class="sbc-muted">${status(b)}</td></tr>`).join('')}</table>
          ${list.length > SHORT_LIST ? `<button class="sbc-link" data-list="${key}">${all ? L('ver menos', 'show less') : L(`ver todos (${list.length})`, `show all (${list.length})`)}</button>` : ''}`;
      };
      return `<div class="sbc-summary">${group('useful', L('Ainda ajudam a subir insígnia', 'Still useful to level a badge'), L('Nenhuma repetida nesta situação.', 'No duplicates here.'), (b) =>
        `${b.missing === 1 ? L('falta 1 carta para o próximo set', '1 card missing for the next set') : L(`faltam ${b.missing} cartas para o próximo set`, `${b.missing} cards missing for the next set`)}${b.ordered && b.ordered === b.missing ? L(', já com ordem aberta', ', already with an open order') : b.ordered ? L(`, sendo ${b.ordered} com ordem aberta`, `, ${b.ordered} with an open order`) : ''}`)}
        ${group('unused', L('Sem uso nas suas insígnias', 'No longer useful for your badges'), L('Nenhuma carta nesta situação.', 'No cards here.'), (b) =>
          b.max && b.level >= b.max ? L('insígnia no nível máximo', 'badge at the highest level') : L('passa do que a insígnia ainda usa', 'more than the badge can still use'))}
        ${st.extrasError ? `<p class="sbc-warn">${L('A leitura não terminou, e podem faltar cartas nestas listas, como as de insígnias no nível máximo. Clique em "Ver minhas repetidas" para tentar de novo.', 'Reading did not finish, so cards may be missing from these lists, such as those from badges at the highest level. Click "See my duplicates" to try again.')}</p>` : ''}
        <p class="sbc-muted">${L('Os sets prontos ficam guardados e não entram nestas listas.', 'Complete sets are kept and are not on these lists.')}</p></div>`;
    }

    async function searchTrades() {
      const from = st.tab;
      const solo = from === 'trades';
      st.trading = true;
      st.error = '';
      st.links = [];
      st.stop = false;
      st.searching = true;
      st.busy = solo ? L('Lendo suas cartas...', 'Reading your cards...') : L('Baixando a lista de bots...', 'Downloading the bot list...');
      render();
      const show = showBusy;
      let bots;
      await refreshOrders();
      try {
        if (solo) await readUnread();
      } catch (e) {
        st.error = e instanceof SessionError ? sessionText() : e instanceof BlockedError
          ? L('A Steam limitou as consultas. Espere alguns minutos e busque de novo; o que já foi lido fica guardado.', 'Steam limited the requests. Wait a few minutes and search again; what was already read is kept.')
          : L('Não foi possível consultar a Steam. Tente de novo.', 'Could not reach Steam. Try again.');
      }
      if (st.error || st.stop) {
        st.trading = false;
        st.searching = false;
        st.busy = '';
        return render();
      }
      show(L('Baixando a lista de bots...', 'Downloading the bot list...'));
      try {
        bots = withFavorites(await loadBots(), GM_getValue('sbc_my_bots') || []);
      } catch {
        st.error = L('Não foi possível baixar a lista de bots. Tente de novo mais tarde.', 'Could not download the bot list. Try again later.');
      }
      try {
        const total = (bots || []).length;
        if (bots) st.botsTotal = total;
        const group = solo ? soloGroup(total) : null;
        const wanted = solo ? group.games : targets();
        if (!solo) {
          // Outros jogos em busca: os bots já vistos precisam ser olhados de novo.
          const scope = wanted.map((t) => `${t.badge.id}x${t.sets}`).sort().join();
          if (scope !== st.scope) st.botIndex = 0;
          st.scope = scope;
        }
        let index = solo ? group.from : st.botIndex;
        const end = Math.min(total, index + botStep());
        const advance = () => {
          index += 1;
          if (solo) wanted.forEach((t) => st.tried.set(t.badge.id, index));
          else st.botIndex = index;
        };
        while (bots && wanted.length && index < end && !st.stop) {
          const stateOf = (offers) => {
            const now = new Map(applyOffers(loaded(), offers).map((b) => [b.id, b]));
            return wanted.map((t) => ({ ...t, badge: now.get(t.badge.id), ...tradeBalance(now.get(t.badge.id), t.sets) }));
          };
          const state = stateOf(mainOf(from));
          const free = stateOf(sentOffers());
          const enough = !solo && sum(state.filter((t) => !t.need).map((t) => t.sets)) >= setsToClose();
          // Jogo já atendido segue na busca, atrás de outras opções para as mesmas cartas.
          const open = state
            .map((t, i) => (t.need && t.spare ? !enough && t : free[i].need && free[i].spare && optionsOf(from, t.badge.id) < MAX_OPTIONS && free[i]))
            .filter(Boolean);
          if (!open.length) break;

          const bot = bots[index];
          if (ignoredBots().some((b) => b.id === bot.id) || offersOf(from).some((o) => o.botId === bot.id && (!solo || o.status === 'sent'))) {
            advance();
            continue;
          }
          const hits = offersOf(from).filter((o) => o.status !== 'sent').length;
          show(L(`Procurando trocas: bot ${index + 1} de ${bots.length}${hits ? `. Encontradas até agora: ${hits}` : ''}`, `Looking for trades: bot ${index + 1} of ${bots.length}${hits ? `. Found so far: ${hits}` : ''}`));
          const found = await runBatches(open, async (t) => {
            const theirQty = await loadBotCards(bot, t.badge);
            if (!theirQty) return [];
            const swaps = planSwaps({ badge: t.badge, sets: t.sets, theirQty, anyCard: bot.any });
            const side = async (index) => {
              const card = details.get(t.badge.id).cards[index];
              const hash = await resolveHash(card, t.badge);
              const book = hash ? await loadBook(hash) : null;
              return { index, name: card.name, img: card.img, hash, value: book && book.sell[0] ? book.sell[0][0] : null };
            };
            const out = [];
            for (const w of swaps)
              out.push({ badgeId: t.badge.id, badgeName: t.badge.name, sets: t.sets, give: await side(w.give), get: await side(w.get) });
            return out.filter((w) => w.give.hash && w.get.hash && !(GM_getValue('sbc_fair') && losesValue(w)));
          });
          // Um bot pode já ter troca na lista, vinda de outro grupo de jogos.
          const mine = st.offers.filter((o) => o.botId === bot.id && o.from === from && o.status !== 'sent');
          const swaps = found.filter(Boolean).flat().filter((w) => !mine.some((o) => o.swaps.some((x) => x.badgeId === w.badgeId)));
          if (swaps.length && !ignoredBots().some((b) => b.id === bot.id)) {
            // O que cabe com as trocas já achadas vai numa proposta só; o resto vira opção.
            const games = [...new Set(swaps.map((w) => w.badgeId))].map((id) => swaps.filter((w) => w.badgeId === id));
            const fit = games.filter((g) => fitsOffers(loaded(), mainOf(from), g)).flat();
            const same = mine.find((o) => !o.alt);
            const add = fit.length ? fit : swaps;
            if (same && fit.length) same.swaps.push(...fit);
            else st.offers.push({ id: newToken(), botId: bot.id, botName: bot.name, token: bot.token, status: 'found', from, at: Date.now(), swaps: add });
            arrange();
            st.links = [];
            render();
          }
          advance();
          await sleep(FETCH_DELAY_MS);
        }
        if (solo) st.soloSearched = !!bots;
        else {
          st.searched = !!bots;
          // Fica só o que ajuda no plano atual.
          const useful = new Set(plan().picks.map((p) => p.badge.id));
          st.offers = st.offers
            .map((o) => (o.status === 'sent' || o.from !== from ? o : { ...o, swaps: o.swaps.filter((w) => useful.has(w.badgeId)) }))
            .filter((o) => o.swaps.length);
          arrange();
          st.botsLeft = bots ? bots.length - st.botIndex : 0;
        }
      } catch (e) {
        st.error =
          e instanceof SessionError ? sessionText() : e instanceof BlockedError
            ? L('A Steam limitou as consultas. As trocas já encontradas continuam na lista; espere alguns minutos para buscar mais.', 'Steam limited the requests. The trades already found stay on the list; wait a few minutes to search again.')
            : L('A busca de trocas parou por um erro. Tente de novo.', 'The trade search stopped because of an error. Try again.');
      }
      st.trading = false;
      st.searching = false;
      st.busy = '';
      render();
    }

    function openOffer(id) {
      const offer = st.offers.find((o) => o.id === id);
      if (!offer) return;
      const token = newToken();
      GM_setValue('sbc_trade', {
        token, at: Date.now(),
        give: offer.swaps.map((w) => w.give.hash),
        get: offer.swaps.map((w) => w.get.hash),
      });
      if (offer.status !== 'sent') {
        offer.status = 'sent';
        // As mesmas repetidas podem estar prometidas numa troca achada pela outra aba.
        const games = new Set(offer.swaps.map((w) => w.badgeId));
        st.offers = st.offers
          .map((o) => (o.status === 'sent' || o.from === offer.from ? o : { ...o, swaps: o.swaps.filter((w) => !games.has(w.badgeId)) }))
          .filter((o) => o.swaps.length);
        offer.at = Date.now();
        offer.before = {};
        offer.levels = {};
        offer.swaps.forEach((w) => {
          offer.before[`${w.badgeId}|${w.get.index}`] = details.get(w.badgeId).cards[w.get.index].qty;
          offer.levels[w.badgeId] = details.get(w.badgeId).level;
        });
        offer.alt = false;
        arrange(); // as outras opções para as mesmas cartas deixam de valer
      }
      saveOffers();
      window.open(buildTradeUrl(offer, token), '_blank');
      render();
    }

    const thumb = (c, n = 1) =>
      `<span class="sbc-thumb" title="${escapeHtml(c.name)}">${c.img ? `<img src="${escapeHtml(c.img)}" alt="${escapeHtml(c.name)}">` : ''}${n > 1 ? `<b>x${n}</b>` : ''}</span>`;
    const thumbs = (cards) => {
      const groups = new Map();
      cards.forEach((c) => groups.set(c.hash, { c, n: (groups.get(c.hash)?.n || 0) + 1 }));
      return `<div class="sbc-thumbs">${[...groups.values()].map(({ c, n }) => thumb(c, n)).join('')}</div>`;
    };

    function offersHtml() {
      let html = '';
      const solo = st.tab === 'trades';
      const offers = offersOf(st.tab);
      if (offers.length) {
        html += `<h3>${L('Trocas com bots', 'Trades with bots')}</h3><table><tr><th>Bot</th><th>${L('Jogo', 'Game')}</th><th>${L('Você dá', 'You give')}</th><th>${L('Você recebe', 'You get')}</th><th></th></tr>`;
        let options = false;
        offers.forEach((o) => {
          if (o.alt && !options) {
            options = true;
            html += `<tr><td colspan="5" class="sbc-options">${L('Outras opções para as mesmas cartas. Ao abrir uma, as que disputam as mesmas cartas saem da lista.', 'Other options for the same cards. When you open one, those competing for the same cards leave the list.')}</td></tr>`;
          }
          const sent = o.status === 'sent';
          const games = [...new Set(o.swaps.map((w) => w.badgeName))].join(', ');
          const give = o.swaps.map((w) => w.give);
          const get = o.swaps.map((w) => w.get);
          const [out, into] = [sideValue(give), sideValue(get)];
          const ordered = [...new Set(get.filter((c) => st.orders[c.hash]).map((c) => c.name))];
          const cell = (cards, value) => `<td>${thumbs(cards)}<span class="sbc-muted">${value ? money(value) : L('sem preço', 'no price')}</span></td>`;
          html += `<tr><td><a href="https://steamcommunity.com/profiles/${escapeHtml(o.botId)}" target="_blank">${escapeHtml(o.botName)}</a></td>
            <td>${escapeHtml(games)}</td>${cell(give, out)}${cell(get, into)}
            <td class="sbc-num"><button data-offer="${o.id}">${sent ? L('Abrir de novo', 'Open again') : L('Abrir proposta', 'Open offer')}</button>
              <button class="sbc-link" data-drop="${o.id}">${sent ? L('não deu certo', 'it didn\'t work') : L('remover', 'remove')}</button>
              <button class="sbc-link" data-ignore="${o.id}">${L('ignorar bot', 'ignore bot')}</button>
              ${out && into && out > into ? `<div class="sbc-warn">${L(`Você daria ${money(out - into)} a mais em cartas.`, `You would give ${money(out - into)} more in cards.`)}</div>` : ''}${ordered.length ? `<div class="sbc-warn">${escapeHtml(L(`Você tem ordem aberta para ${ordered.join(', ')}. Se a troca der certo, cancele a ordem.`, `You have an open order for ${ordered.join(', ')}. If the trade works, cancel the order.`))} ${ORDERS_LINK()}</div>` : ''}</td></tr>`;
        });
        html += `</table><p class="sbc-muted">${L(`Valores pela menor venda no Mercado. ${solo ? '' : 'As cartas destas trocas não entram na compra. '}O bot pode recusar: nesse caso, clique em "não deu certo" para a carta voltar à lista.`, `Values use the lowest listing on the Market. ${solo ? '' : 'Cards in these trades are left out of the purchase. '}The bot may decline: if so, click "it didn't work" to put the card back on the list.`)}</p>`;
      }
      if (solo || st.busy) return html;
      if (!st.calculated || setsToClose() <= 0) return html;
      const possible = sum(targets().map((t) => t.need - t.left));
      if (possible > 0 && (!st.searched || st.botsLeft > 0))
        html += `<p>${L(`Suas repetidas podem virar até ${possible} ${possible === 1 ? 'carta que falta' : 'cartas que faltam'}.`, `Your duplicates can become up to ${possible} missing ${possible === 1 ? 'card' : 'cards'}.`)} <button data-act="trades">${st.searched ? L('Buscar em mais bots', 'Search more bots') : L('Buscar trocas', 'Find trades')}</button></p>`;
      if (st.searched && !offers.length) html += `<p class="sbc-muted">${L('Nenhuma troca encontrada nos bots consultados.', 'No trades found in the bots checked.')}</p>`;
      return html;
    }

    function soloHtml() {
      const read = !unread().length && !unreadReady().length;
      const left = soloTargets();
      const more = soloGroup(st.botsTotal).games.length;
      const base = soloTargets(sentOffers());
      const listed = sum(mainOf('trades').map((o) => o.swaps.length));
      const off = st.busy ? 'disabled' : '';
      const stat = (label, value) => `<div class="sbc-stat"><span>${label}</span><strong>${value}</strong></div>`;
      const seen = read || details.size > 0 && st.soloSearched;
      const help = L(
        `Troca as suas repetidas por cartas que faltam no mesmo jogo. Os sets completos ficam guardados. Cada busca consulta até ${MAX_TRADE_GAMES} jogos em ${botStep()} bots, começando pelos mais perto de fechar um set.`,
        `Swaps your duplicates for cards you are missing in the same game. Complete sets are kept. Each search checks up to ${MAX_TRADE_GAMES} games on ${botStep()} bots, starting with those closest to a full set.`
      );
      const pending = st.busy || !(st.soloSearched || st.summary) ? 0 : unread().length + unreadReady().length;
      const missed = pending || (failedPages && !st.busy) ? `<p class="sbc-warn">${pending
        ? L(`Insígnias que não foram lidas e ficaram de fora: ${pending}. Busque de novo para tentar outra vez.`, `Badges that were not read and were left out: ${pending}. Search again to retry.`)
        : L('Parte da sua lista de insígnias não carregou e ficou de fora. Recarregue a página.', 'Part of your badge list did not load and was left out. Reload the page.')}</p>` : '';
      let note = '';
      if (!st.busy && seen) {
        if (!base.length) note = L('Nenhuma repetida sua ajuda a completar outro set.', 'None of your duplicates help complete another set.');
        else if (st.soloSearched && !listed) note = L('Nenhuma troca encontrada nos bots consultados.', 'No trades found in the bots checked.');
        else if (!left.length && listed) note = L('Todas as repetidas que ajudam já estão nas trocas abaixo.', 'All the duplicates that help are already in the trades below.');
        else if (st.soloSearched && !more) note = L('Todos os jogos com repetidas já foram consultados.', 'All games with duplicates were checked.');
      }
      return `${seen ? `<div class="sbc-stats sbc-three">
          ${stat(L('Repetidas para trocar', 'Duplicates to trade'), sum(base.map((t) => t.need - t.left)))}
          ${stat(L('Jogos com troca possível', 'Games with possible trades'), base.length)}
          ${stat(L('Trocas na lista', 'Trades on the list'), listed)}</div>` : ''}
        <div class="sbc-controls"><p class="sbc-muted sbc-help">${help}</p>
          <span class="sbc-busy sbc-muted">${escapeHtml(st.busy)}</span>
          ${st.searching ? `<button data-act="stop">${L('Parar', 'Stop')}</button>` : ''}
          ${st.summary && !st.extrasError ? '' : `<button class="sbc-side" data-act="summary" ${off}>${L('Ver minhas repetidas', 'See my duplicates')}</button>`}
          <button class="sbc-calc" data-act="trades" ${off || (read && !more ? 'disabled' : '')}>${st.soloSearched && more ? L('Buscar mais trocas', 'Find more trades') : L('Buscar nos bots do ASF STM', 'Scan ASF STM bots')}</button></div>
        <div class="sbc-result">${st.error ? `<p class="sbc-warn">${escapeHtml(st.error)}</p>` : ''}${ordersNote()}${missed}${note ? `<p>${note}</p>` : ''}${st.busy && !st.searching ? '' : offersHtml()}${st.busy ? '' : summaryHtml()}</div>`;
    }

    function resultHtml() {
      if (needed() === 0) return `<p>${L('Você já alcançou esse nível.', 'You have already reached this level.')}</p>`;
      const early = st.busy ? st.early : null;
      const p = early || plan();
      const toBuy = needed() - p.usedReady;
      const ready = L(`Sets prontos usados: <b>${p.usedReady}</b> de ${p.readyTotal}.`, `Complete sets used: <b>${p.usedReady}</b> of ${p.readyTotal}.`);
      if (toBuy === 0)
        return `<p>${ready} ${L(`Você não precisa comprar cartas: crafte ${p.usedReady} dos seus sets prontos para chegar ao nível ${st.target}.`, `You don't need to buy cards: craft ${p.usedReady} of your complete sets to reach level ${st.target}.`)}</p>`;
      if (!st.calculated && !early) return '';
      let html = `<p>${ready} ${L('Sets novos a completar:', 'New sets to complete:')} <b>${toBuy}</b>.</p>`;
      if (p.picks.length) {
        html += `<table><tr><th>${L('Jogo', 'Game')}</th><th>Sets</th><th>${L('Cartas a comprar', 'Cards to buy')}</th><th class="sbc-num">${st.mode === 'now' ? L('Comprar agora', 'Buy now') : L('Fazer oferta', 'Make an offer')}</th><th></th></tr>`;
        p.picks.forEach(({ badge, sets, items, cost, waiting }) => {
          const id = escapeHtml(badge.id);
          const open = st.open.has(badge.id);
          html += `<tr><td><a href="${escapeHtml(badge.pageUrl)}" target="_blank">${escapeHtml(badge.name)}</a>${others.has(badge.id) ? `<div class="sbc-muted">${L('fora da sua lista', 'outside your list')}</div>` : ''}</td>
            <td>${sets}</td>
            <td><div class="sbc-thumbs">${items.length ? `${items.map((c) => thumb(c, c.need)).join('')} <button class="sbc-link" data-open="${id}">${open ? L('ocultar', 'hide') : L('ver preços', 'see prices')}</button>` : waiting.length ? L('Nenhuma, depende da ordem aberta', 'None, it depends on the open order') : L('Nenhuma, fecha com as trocas', 'None, the trades cover it')}</div>
              ${waiting.length ? `<div class="sbc-muted">${L('Com ordem aberta:', 'With an open order:')} ${escapeHtml(waiting.map((c) => `${c.name} x${c.wait} (${money(c.order.price)})`).join(', '))}. <button class="sbc-link" data-anyway="${id}">${L('comprar mesmo assim', 'buy anyway')}</button></div>` : ''}</td>
            <td class="sbc-num">${money(cost)}</td>
            <td class="sbc-num"><button class="sbc-link" data-exclude="${id}">${L('remover', 'remove')}</button></td></tr>`;
          if (open)
            items.forEach((c) => {
              const book = st.books[c.hash];
              const sell = book.sell[0] ? money(book.sell[0][0]) : L('sem venda', 'no listing');
              const order = book.buy[0] ? money(book.buy[0][0]) : L('sem ordem', 'no order');
              const value =
                st.mode === 'order'
                  ? `<input type="text" data-price="${escapeHtml(c.hash)}" value="${(c.price / 100).toFixed(2).replace('.', L(',', '.'))}" aria-label="${L('Valor da ordem', 'Order price')}">`
                  : money(c.price);
              html += `<tr class="sbc-card"><td colspan="3">${escapeHtml(c.name)} x${c.need}: ${L('menor venda', 'lowest listing')} ${sell}${book.est ? '' : `, ${L('maior ordem', 'highest order')} ${order}${st.mode === 'order' && book.buy[0] && topBid(book) !== book.buy[0] ? L(' (isolada, não entra na conta)', ' (isolated, not counted)') : ''}`}</td><td class="sbc-num">${value}</td><td></td></tr>`;
            });
        });
        const waiting = p.picks.flatMap((x) => x.waiting);
        const again = p.picks.flatMap((x) => x.items).filter((c) => c.order);
        html += `</table><div class="sbc-foot"><b>Total: ${money(p.total)}</b>`;
        if (waiting.length) html += `<span class="sbc-muted">${L('Em ordens abertas:', 'In open orders:')} ${money(sum(waiting.map((c) => c.wait * c.order.price)))}</span>`;
        if (profile.balance) html += `<span class="sbc-muted">${L('Saldo:', 'Balance:')} ${escapeHtml(profile.balance)}</span>`;
        if (profile.pending) html += `<span class="sbc-muted">${escapeHtml(profile.pending)}</span>`;
        const saved = mainOf('level').length ? plan([]) : null;
        if (saved && saved.missingSets === p.missingSets && saved.total > p.total)
          html += `<span>${L('Economia com as trocas:', 'Saved with trades:')} ${money(saved.total - p.total)}</span>`;
        if (!st.busy) html += `<button class="sbc-link" data-act="refresh" title="${L('Consulta a Steam de novo, sem usar os preços guardados.', 'Checks Steam again, without using the saved prices.')}">${L('atualizar preços', 'refresh prices')}</button>`;
        html += '</div>';
        if (waiting.length)
          html += `<p class="sbc-warn">${L('Os sets com ordem aberta só fecham quando a ordem for atendida.', 'Sets with an open order are only complete once the order is filled.')} ${ORDERS_LINK()}</p>`;
        if (again.length)
          html += `<p class="sbc-warn">${escapeHtml(L(`Você já tem ordem aberta para ${again.map((c) => c.name).join(', ')}. Cancele-a antes de comprar: a Steam costuma aceitar só uma ordem por carta.`, `You already have an open order for ${again.map((c) => c.name).join(', ')}. Cancel it before buying: Steam usually accepts only one order per card.`))} ${ORDERS_LINK()}</p>`;
        const balance = parseMoney(profile.balance);
        if (profile.balance && balance !== null && balance < p.total)
          html += `<p class="sbc-warn">${L('Seu saldo é menor que o total.', 'Your balance is lower than the total.')}</p>`;
        if (st.mode === 'order')
          html += `<p class="sbc-muted">${L('Ordem não garante a compra: ela espera alguém vender pelo seu valor. Se o valor for igual à menor venda, a compra tende a ser imediata.', 'An order does not guarantee the purchase: it waits for someone to sell at your price. If your price equals the lowest listing, it usually goes through right away.')}</p>`;
      }
      if (early) return html;
      if (p.missingSets > 0)
        html += `<p class="sbc-warn">${L(`Entre os jogos analisados, faltou opção para ${p.missingSets} set(s).`, `The games checked could not cover ${p.missingSets} set(s).`)}</p>`;
      const seen = incomplete.slice(0, st.limit);
      const read = seen.filter((r) => !r.other).length;
      const rest = started.length - read;
      const compared = incomplete.filter((r) => r.other && (details.has(r.id) || hasGamePrices(r))).length;
      const lost = notRead();
      const lostOthers = seen.filter((r) => r.other && !details.has(r.id)).length;
      if (lost.length) {
        const names = lost.slice(0, 5).map((r) => r.name).join(', ') + (lost.length > 5 ? L(` e mais ${lost.length - 5}`, ` and ${lost.length - 5} more`) : '');
        html += `<p class="sbc-warn">${escapeHtml(lost.length === 1
          ? L(`Não foi possível ler 1 insígnia sua, que ficou fora do cálculo: ${names}. O total pode mudar.`, `Could not read 1 of your badges, which was left out of the calculation: ${names}. The total may change.`)
          : L(`Não foi possível ler ${lost.length} insígnias suas, que ficaram fora do cálculo: ${names}. O total pode mudar.`, `Could not read ${lost.length} of your badges, which were left out of the calculation: ${names}. The total may change.`))} <button class="sbc-link" data-act="more">${L('Tentar de novo', 'Try again')}</button></p>`;
      }
      if (failedPages)
        html += `<p class="sbc-warn">${L('Parte da sua lista de insígnias não carregou e ficou fora do cálculo. Recarregue a página.', 'Part of your badge list did not load and was left out of the calculation. Reload the page.')}</p>`;
      if (couldImprove())
        html += `<p class="sbc-warn">${rest > 0
          ? L(`A análise parou em ${read} de ${started.length} insígnias incompletas, e ainda pode haver opção mais barata.`, `The check stopped at ${read} of ${started.length} incomplete badges, and there may be a cheaper option.`)
          : L('A análise parou antes do fim, e ainda pode haver opção mais barata.', 'The check stopped before the end, and there may be a cheaper option.')} <button class="sbc-link" data-act="more">${L('Continuar análise', 'Keep checking')}</button></p>`;
      else if (rest > 0 && !lost.length && !failedPages)
        html += `<p class="sbc-muted">${L(`Todas as ${started.length} insígnias incompletas foram consideradas. ${rest} delas ficaram de fora porque não devem sair mais baratas ou têm cartas sem anúncio.`, `All ${started.length} incomplete badges were considered. ${rest} of them were left out because they should not be cheaper or have cards with no listing.`)}</p>`;
      else if (!lost.length && !failedPages) html += `<p class="sbc-muted">${L(`Todas as ${started.length} insígnias incompletas foram analisadas.`, `All ${started.length} incomplete badges were checked.`)}</p>`;
      if (others.size && !couldImprove())
        html += `<p class="sbc-muted">${compared || lostOthers
          ? L(`Jogos fora da sua lista comparados: ${compared}.`, `Games outside your list compared: ${compared}.`) + (lostOthers ? L(` Não lidos por falha: ${lostOthers}.`, ` Not read because of an error: ${lostOthers}.`) : '')
          : L('Os jogos fora da sua lista não devem sair mais baratos neste cálculo.', 'Games outside your list should not be cheaper in this calculation.')} ${L('Referência de preços:', 'Price reference:')} <a href="https://www.steamcardexchange.net/" target="_blank">Steam Card Exchange</a>.</p>`;
      if (st.setsNote)
        html += `<p class="sbc-muted">${L('Não foi possível ler a lista de preços do Steam Card Exchange. O cálculo usou só as suas insígnias.', 'Could not read the Steam Card Exchange price list. The calculation used only your badges.')}</p>`;
      if (st.noPrice.size)
        html += `<p class="sbc-muted">${L('Com cartas sem preço ou não confirmadas no Mercado:', 'With cards that have no price or could not be confirmed on the Market:')} ${escapeHtml([...st.noPrice].join(', '))}.</p>`;
      if (st.anyway.size)
        html += `<p class="sbc-muted">${L('Você escolheu comprar cartas que já têm ordem aberta.', 'You chose to buy cards that already have an open order.')} <button class="sbc-link" data-act="wait">${L('Voltar a esperar as ordens', 'Wait for the orders again')}</button></p>`;
      if (st.excluded.size)
        html += `<p class="sbc-muted">${L(`Você removeu ${st.excluded.size} jogo(s).`, `You removed ${st.excluded.size} game(s).`)} <button class="sbc-link" data-act="restore">${L('Trazer de volta', 'Bring back')}</button></p>`;
      return html;
    }

    function render() {
      drawHead();
      // Qualquer mudança que traga ao plano um preço só estimado passa pela confirmação.
      if (st.tab === 'level' && st.calculated && !st.busy && setsToClose() > 0 && unconfirmed().length) return void confirmPrices();
      if (!st.busy) st.auto = false;
      const off = st.busy && !st.auto ? 'disabled' : '';
      const seg = (name, legend, options) => segHtml(name, legend, options, off);
      const readyTotal = loaded().reduce((sum, b) => sum + readySets(b), 0);
      const toBuy = needed() - (st.useReady ? Math.min(readyTotal, needed()) : 0);
      const xp = Math.max(0, xpForLevel(st.target) - profile.xp).toLocaleString(locale());
      root.innerHTML = st.tab === 'trades' ? soloHtml() : st.tab === 'gems' ? gemsHtml() : `
        <div class="sbc-stats">
          <div class="sbc-stat"><span>${L('Nível desejado', 'Target level')}</span><div class="sbc-step">
            <button data-act="down" aria-label="${L('Diminuir nível', 'Lower level')}" ${off}>-</button>
            <input type="number" data-act="target" aria-label="${L('Nível desejado', 'Target level')}" min="${profile.level + 1}" max="${profile.level + 200}" value="${st.target}" ${off}>
            <button data-act="up" aria-label="${L('Aumentar nível', 'Raise level')}" ${off}>+</button></div></div>
          <div class="sbc-stat"><span>${L(`Faltam ${xp} XP`, `${xp} XP to go`)} </span><strong>${needed()} ${needed() === 1 ? 'set' : 'sets'}</strong></div>
          <div class="sbc-stat"><span>${L('Você já tem', 'You already have')}</span><strong>${readyTotal} ${readyTotal === 1 ? L('pronto', 'complete') : L('prontos', 'complete')}</strong></div>
          <div class="sbc-stat"><span>${L('A completar', 'To complete')}</span><strong>${toBuy} ${toBuy === 1 ? 'set' : 'sets'}</strong></div>
        </div>
        <div class="sbc-controls">
          ${seg('sbc_mode', L('Como comprar', 'How to buy'), [['now', st.mode === 'now', L('Comprar agora', 'Buy now'), L('Compra na hora, pelo menor preço à venda agora no mercado da Steam.', 'Buys right away, at the lowest price now listed on the Steam market.')], ['order', st.mode === 'order', L('Fazer oferta', 'Make an offer'), L('Cria uma ordem de compra um centavo acima da maior atual, sem passar do menor preço à venda. Costuma sair mais barato, mas depende de alguém vender.', 'Places a buy order 0.01 above the highest current one, never above the lowest listing. Usually cheaper, but someone has to sell to you.')]])}
          <label class="sbc-check"><input type="checkbox" name="sbc_ready" ${st.useReady ? 'checked' : ''} ${off || (readyTotal ? '' : 'disabled')}> ${L('Usar meus sets prontos', 'Use my complete sets')} (${readyTotal})</label>
          <span class="sbc-busy sbc-muted">${st.hidden ? '' : escapeHtml(st.busy)}</span>
          ${st.searching && !st.hidden ? `<button data-act="stop">${L('Parar', 'Stop')}</button>` : ''}
          <span class="sbc-go">${goHtml()}</span>
        </div>
        <div class="sbc-extra">
          <label>${L('Quero gastar até', 'I want to spend up to')} <input type="text" class="sbc-budget" data-act="budgetvalue" inputmode="decimal" placeholder="${money(1000)}" value="${escapeHtml(st.budgetText)}" ${off}></label>
          <button class="sbc-link" data-act="budget" ${off || (st.crafted ? 'disabled' : '')}>${L('ver até que nível dá', 'see how far it goes')}</button>
          ${readyTotal && !st.craft ? `<button class="sbc-link sbc-side" data-act="craft" ${off}>${L('criar insígnias dos sets prontos', 'craft my complete sets')}</button>` : ''}
        </div>
        <div class="sbc-quick">${quickHtml()}</div>
        <div class="sbc-result">${craftHtml()}${st.error ? `<p class="sbc-warn">${escapeHtml(st.error)}</p>` : ''}${st.hidden || st.crafted ? '' : st.busy ? '' : budgetHtml()}${st.hidden || st.crafted ? '' : st.busy ? (st.trading ? offersHtml() : st.early ? resultHtml() : '') : (st.calculated ? ordersNote() : '') + resultHtml() + offersHtml()}</div>`;
      if (st.hidden) return;
      markRows(rows, details, (raw) => {
        const [d] = applyOrders([raw], st.orders);
        const cost = newSetCost(d, 1, { books: st.books, mode: st.mode, overrides: st.overrides });
        const est = st.mode === 'order' && cardsForNewSets(d, 1).some((c) => st.books[c.hash]?.est);
        return cost ? `${est ? L('cerca de ', 'about ') : ''}${money(cost)}` : null;
      }, (d) => sum(cardsOnOrder(applyOrders([d], st.orders)[0], 1).map((c) => c.wait)));
    }

    function setTarget(level) {
      st.target = Math.min(profile.level + 200, Math.max(profile.level + 1, level || 0));
      st.calculated = false;
      st.links = [];
    }

    let pointerDown = false;
    let redrawPending = false;
    root.addEventListener('pointerdown', () => (pointerDown = true), true);
    window.addEventListener('pointerup', () => {
      pointerDown = false;
      if (redrawPending) setTimeout(() => {
        redrawPending = false;
        render();
      }, 50);
    });

    root.addEventListener('change', (e) => whenFree(() => onChange(e.target)));
    function onChange(t) {
      if (t.dataset.act === 'budgetvalue') st.budgetText = t.value.trim();
      else if (t.dataset.craft) t.checked ? st.craft.skip.delete(t.dataset.craft) : st.craft.skip.add(t.dataset.craft);
      else if (t.dataset.act === 'target') {
        setTarget(parseInt(t.value, 10));
      } else if (t.name === 'sbc_ready') {
        st.useReady = t.checked;
        st.calculated = false;
      } else if (t.name === 'sbc_sellmode') {
        st.sell.mode = t.value;
        Object.values(st.sell.picks).forEach((p) => delete p.price);
      } else if (t.name === 'sbc_gemkind') st.gemKind = t.value;
      else if (t.name === 'sbc_gemspare') st.gemSpare = !!t.value;
      else if (t.dataset.gemall) {
        gemRows(t.dataset.gemall).filter((x) => x.max > 0).forEach((x) => (st.gemPicks[x.key] = { ...st.gemPicks[x.key], on: t.checked }));
      } else if (t.dataset.gemon) st.gemPicks[t.dataset.gemon] = { ...st.gemPicks[t.dataset.gemon], on: t.checked };
      else if (t.dataset.gemqty) st.gemPicks[t.dataset.gemqty] = { ...st.gemPicks[t.dataset.gemqty], qty: parseInt(t.value, 10) || 0 };
      else if (t.dataset.act === 'sellall') {
        sellRows().forEach((c) => (st.sell.picks[c.hash] = { ...st.sell.picks[c.hash], on: t.checked }));
      } else if (t.dataset.sellon || t.dataset.sellqty || t.dataset.sellprice) {
        const hash = t.dataset.sellon || t.dataset.sellqty || t.dataset.sellprice;
        const pick = (st.sell.picks[hash] = { ...st.sell.picks[hash] });
        if (t.dataset.sellon) pick.on = t.checked;
        else if (t.dataset.sellqty) pick.qty = parseInt(t.value, 10) || 0;
        else pick.price = parseMoney(t.value) || 0;
      } else if (t.name === 'sbc_mode') st.mode = t.value;
      else if (t.dataset.price) {
        const cents = parseMoney(t.value);
        if (cents > 0) st.overrides[t.dataset.price] = cents;
        else delete st.overrides[t.dataset.price];
      }
      st.links = [];
      if (st.sell) st.sell.links = [];
      // Sair do campo clicando num botão: redesenhar agora engoliria o clique.
      if (pointerDown) redrawPending = true;
      else render();
    }

    root.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.act === 'reveal') {
        st.hidden = false;
        render();
      } else if (['buy', 'stop'].includes(t.dataset.act)) onClick(t);
      else whenFree(() => onClick(t));
    });
    function onClick(t) {
      const { act, open, exclude, offer, drop, ignore, anyway, copy, list, sell: sellKey } = t.dataset;
      if (offer) openOffer(offer);
      else if (drop || ignore) {
        const gone = st.offers.find((o) => o.id === (drop || ignore));
        if (ignore && gone)
          saveIgnored([...ignoredBots(), { id: gone.botId, name: gone.botName }]);
        st.offers = st.offers.filter((o) => o !== gone && !(ignore && gone && o.botId === gone.botId && o.status !== 'sent'));
        arrange();
        st.links = [];
        saveOffers();
        render();
      } else if (anyway) {
        st.anyway.add(anyway);
        st.links = [];
        render();
      } else if (act === 'wait') {
        st.anyway.clear();
        st.links = [];
        render();
      } else if (list) {
        st.openLists.has(list) ? st.openLists.delete(list) : st.openLists.add(list);
        render();
      } else if (copy) {
        navigator.clipboard.writeText(cardLines(summary()[copy]).join('\n')).then(
          () => (t.textContent = L('Lista copiada', 'List copied')),
          () => (t.textContent = L('Não foi possível copiar', 'Could not copy'))
        );
      } else if (sellKey) openSell(sellKey);
      else if (act === 'closesell') {
        st.sell = null;
        render();
      } else if (act === 'sell') {
        const urls = sell();
        if (urls.length === 1) window.open(urls[0], '_blank');
        else {
          st.sell.links = urls;
          render();
        }
      } else if (act === 'gems') loadGems();
      else if (act === 'grind') openGrind();
      else if (act === 'grindgo') grindAll();
      else if (act === 'grindclose') {
        st.grind = null;
        render();
      } else if (act === 'sell-now' || act === 'sell-later') openGemSell(act.slice(5));
      else if (act === 'summary') loadSummary();
      else if (act === 'trades') searchTrades();
      else if (act === 'stop') st.stop = st.budgetStop = true;
      else if (act === 'budget') spendBudget();
      else if (act === 'craft') {
        st.craft = { skip: new Set(), done: [], error: '', finished: false };
        render();
      } else if (act === 'craftclose') {
        st.craft = null;
        render();
      } else if (act === 'craftgo') craftAll();
      else if (act === 'reload') location.reload();
      else if (open) {
        st.open.has(open) ? st.open.delete(open) : st.open.add(open);
        render();
      } else if (exclude) {
        st.excluded.add(exclude);
        st.links = [];
        render();
      } else if (act === 'restore') {
        st.excluded.clear();
        st.links = [];
        render();
      } else if (act === 'up' || act === 'down') {
        setTarget(st.target + (act === 'up' ? 1 : -1));
        render();
      } else if (act === 'calc') calculate();
      else if (act === 'refresh') {
        gameCache.clear();
        priceCache.clear();
        st.books = {};
        calculate();
      }
      else if (act === 'more') calculate();
      else if (act === 'buy') {
        const urls = buy((st.early || plan()).picks);
        // Quem já foi comprar não precisa que a busca siga.
        st.stop = true;
        if (urls.length === 1) window.open(urls[0], '_blank');
        else {
          st.links = urls;
          drawQuick();
        }
      }
    }
    render();

    // As insígnias das propostas abertas podem não ter sido lidas ainda: sem isso, uma troca concluída segue na lista.
    const inOffers = rows.filter((r) => !details.has(r.id) && st.offers.some((o) => o.swaps.some((w) => w.badgeId === r.id)));
    if (!inOffers.length) autoStart();
    else runBatches(inOffers, async (r) => {
        const d = await loadBadge(r, true);
        if (d) details.set(d.id, d);
      }).then(() => {
        st.offers = settleOffers(st.offers, details);
        saveOffers();
        if (!st.busy) render();
      }).catch(() => {}).then(autoStart);
  }

  // ─── Página de compra múltipla ────────────────────────────────────────────
  // Só preenche os preços que você mandou do painel. Nunca confirma a compra.

  function fillMultibuy(doc, pending, token, now = Date.now()) {
    if (!pending || !token || pending.token !== token) return null;
    if (now - pending.at > PENDING_TTL_MS) return null;
    const inputs = [...doc.querySelectorAll('input.market_multi_price')];
    let filled = 0;
    inputs.forEach((input) => {
      const nameEl = doc.getElementById(input.id.replace(/_price$/, '_name'));
      const hash = hashFromHref(nameEl?.querySelector('a')?.getAttribute('href'));
      const item = hash && Object.hasOwn(pending.items, hash) ? pending.items[hash] : null;
      if (!item) return;
      input.value = formatLike(input.value || 'R$ 0,00', item.price);
      ['input', 'keyup', 'change', 'blur'].forEach((type) =>
        input.dispatchEvent(new doc.defaultView.Event(type, { bubbles: true }))
      );
      filled += 1;
    });
    return { filled, total: inputs.length };
  }

  // A Steam às vezes falha ao abrir uma lista grande e responde bem logo depois. Só recarrega a página.
  async function reopenIfFailed(selector, token) {
    if (document.querySelector(selector)) return false;
    await sleep(1500);
    if (document.querySelector(selector)) return false;
    const key = `sbc_retry_${token}`;
    const tries = Number(sessionStorage.getItem(key)) || 0;
    const note = document.createElement('div');
    note.style.cssText = 'background:#16202d;border:1px solid #588a18;color:#c6d4df;padding:12px 16px;margin:12px auto;max-width:940px;font-size:13px';
    note.textContent = tries < RETRIES
      ? L(`A Steam falhou ao abrir a lista. Tentando de novo (${tries + 1} de ${RETRIES})...`, `Steam failed to open the list. Trying again (${tries + 1} of ${RETRIES})...`)
      : L('A Steam não conseguiu abrir a lista. Espere um pouco e recarregue a página.', 'Steam could not open the list. Wait a little and reload the page.');
    (document.querySelector('#mainContents, .pagecontent') || document.body).prepend(note);
    if (tries < RETRIES) {
      sessionStorage.setItem(key, String(tries + 1));
      await sleep(1500 * (tries + 1));
      location.reload();
    }
    return true;
  }

  async function runMultibuy() {
    const token = new URLSearchParams(location.search).get('sbc');
    if (!token) return;
    if (await reopenIfFailed('input.market_multi_price', token)) return;
    const first = await waitForElement('input.market_multi_price');
    if (!first) return;
    await sleep(500);
    const pending = GM_getValue('sbc_pending');
    const result = fillMultibuy(document, pending, token);
    const note = document.createElement('div');
    note.style.cssText =
      'background:#16202d;border:1px solid #588a18;color:#c6d4df;padding:12px 16px;margin:12px 0;font-size:13px;line-height:1.5';
    note.textContent = !result
      ? L('Os valores calculados venceram. Volte ao painel de insígnias e abra a compra de novo.', 'The calculated prices expired. Go back to the badges panel and open the purchase again.')
      : L(`Valores preenchidos em ${result.filled} de ${result.total} cartas. Confira quantidades, preços e total antes de confirmar.`, `Prices filled in for ${result.filled} of ${result.total} cards. Check quantities, prices and total before you confirm.`);
    if (result && pending.mode === 'order')
      note.textContent += L(' As ofertas que ninguém atender na hora continuam abertas no Mercado, até você cancelar.', ' Offers nobody fills right away stay open on the Market until you cancel them.');
    const table = first.closest('table, form') || first.parentElement;
    table.before(note);
    if (result) await watchPurchase(note, pending);
  }

  // Cartas da página de compra, com quantidade e preço de agora.
  function purchaseRows(doc) {
    return [...doc.querySelectorAll('input.market_multi_price')].map((input) => {
      const id = input.id.replace(/_price$/, '');
      const link = doc.getElementById(`${id}_name`)?.querySelector('a');
      return {
        id, hash: hashFromHref(link?.getAttribute('href')), name: link?.textContent.trim() || '',
        qty: parseInt(doc.getElementById(`${id}_qty`)?.value, 10) || 0, price: parseMoney(input.value) || 0,
      };
    }).filter((x) => x.hash && x.qty > 0);
  }

  // Quantas cópias de cada carta a Steam comprou. `tip` devolve o texto do aviso da carta.
  function purchaseResult(doc, rows, tip = () => '') {
    const shown = (id) => {
      const el = doc.getElementById(id);
      return !!el && doc.defaultView.getComputedStyle(el).display !== 'none';
    };
    return rows.map((row) => {
      const state = ['success', 'warning', 'error'].find((k) => shown(`${row.id}_${k}`)) || 'unknown';
      let bought = state === 'success' ? row.qty : 0;
      // "Só achamos vendedores para 2 das 5": o menor número é o que foi comprado.
      const nums = state === 'warning' && row.qty > 1 ? (String(tip(`${row.id}_warning`)).match(/\d+/g) || []).map(Number) : [];
      if (nums.length === 2 && nums.includes(row.qty)) bought = Math.min(...nums);
      return { ...row, state, bought, left: row.qty - bought };
    });
  }

  // Acompanha a compra que a pessoa confirmou e mostra o que faltou.
  async function watchPurchase(note, pending) {
    const busy = () => !!document.querySelector('input.market_multi_price')?.disabled;
    const say = (text, html = '') => { note.innerHTML = `<div>${escapeHtml(text)}</div>${html}`; };
    let rows = purchaseRows(document);
    for (;;) {
      while (!busy()) {
        rows = purchaseRows(document);
        await sleep(200);
      }
      say(L('Acompanhando a compra...', 'Following the purchase...'));
      while (busy()) {
        // Esta página cancela em 5 segundos a ordem não atendida. Em "Fazer oferta", a ordem deve esperar.
        if (pending.mode === 'order')
          [...(unsafeWindow.g_rgOrders || [])].forEach((o) => { if (o) o.m_bOrderCanceling = true; });
        await sleep(200);
      }
      await sleep(400);
      const all = purchaseResult(document, rows, (id) => {
        try {
          return unsafeWindow.$J(`#${id}`).data('tooltip-text') || '';
        } catch {
          return '';
        }
      });
      const missing = all.filter((x) => x.left > 0);
      const bought = sum(all.map((x) => x.bought));
      const total = sum(all.map((x) => x.qty));
      if (!missing.length) {
        say(L(`Tudo certo: ${total} de ${total} cartas compradas. Recarregue a página de insígnias para ver o resultado.`, `All done: ${total} of ${total} cards bought. Reload the badges page to see the result.`));
        continue;
      }
      // Carta com ordem aberta ainda pode chegar: comprar de novo gastaria em dobro.
      let orders = null;
      try {
        const read = await loadOrders();
        if (!read.partial) orders = read.orders;
      } catch { /* sem a lista de ordens, a pessoa é avisada abaixo */ }
      const waiting = missing.filter((x) => orders && Object.hasOwn(orders, x.hash));
      const left = missing.filter((x) => !waiting.includes(x));
      const names = (list) => list.map((x) => `${x.name} x${x.left}`).join(', ');
      const lines = [];
      if (waiting.length) lines.push(L(`Com ordem aberta: ${names(waiting)}.`, `With an open order: ${names(waiting)}.`));
      if (left.length) lines.push(L(`Não compradas: ${names(left)}.`, `Not bought: ${names(left)}.`));
      if (!orders) lines.push(L('Não foi possível ler as suas ordens abertas. Confira no Mercado antes de comprar de novo.', 'Could not read your open orders. Check the Market before buying again.'));
      say(L(`Compradas ${bought} de ${total} cartas.`, `Bought ${bought} of ${total} cards.`), lines.map((t) => `<div>${escapeHtml(t)}</div>`).join(''));
      if (!left.length || !orders) continue;
      const again = document.createElement('button');
      again.type = 'button';
      again.style.cssText = 'margin-top:8px;padding:6px 12px;background:#2d4b61;color:#fff;border:0;border-radius:3px;cursor:pointer';
      again.textContent = L('Ver o preço atual das que faltaram', 'See the current price of the missing cards');
      again.addEventListener('click', () => retryPurchase(note, again, left, pending));
      note.append(again);
    }
  }

  // Consulta de novo o preço do que faltou e oferece outra página de compra já preenchida.
  async function retryPurchase(note, button, left, pending) {
    button.disabled = true;
    button.textContent = L('Consultando...', 'Checking...');
    const items = [];
    try {
      left.forEach((x) => priceCache.delete(x.hash));
      await runBatches(left, async (x) => {
        const price = unitPrice(await loadBook(x.hash), x.left, pending.mode || 'now');
        if (price > 0) items.push({ hash: x.hash, name: x.name, qty: x.left, price, before: x.price });
      });
    } catch {
      button.disabled = false;
      button.textContent = L('A Steam não respondeu. Tentar de novo', 'Steam did not answer. Try again');
      return;
    }
    const sample = document.querySelector('input.market_multi_price')?.value || 'R$ 0,00';
    const cash = (cents) => formatLike(sample, cents);
    const box = document.createElement('div');
    box.style.marginTop = '8px';
    box.innerHTML = items.map((x) => `<div>${escapeHtml(`${x.name} x${x.qty}: ${cash(x.price)} (${L('antes', 'was')} ${cash(x.before)})`)}</div>`).join('');
    const lost = left.length - items.length;
    if (lost) box.innerHTML += `<div>${L(`Sem anúncio suficiente ou sem resposta: ${lost}.`, `Not enough listings or no answer: ${lost}.`)}</div>`;
    if (items.length) {
      const token = newToken();
      const link = document.createElement('a');
      link.href = buildMultibuyUrls(items, token)[0];
      link.style.cssText = 'display:inline-block;margin-top:8px;padding:6px 12px;background:#588a18;color:#fff;border-radius:3px';
      link.textContent = `${L('Abrir a compra das que faltaram', 'Open the purchase of the missing cards')}: ${cash(sum(items.map((x) => x.qty * x.price)))}`;
      // Só ao clicar: assim os valores não vencem nem trocam os de outra parte ainda aberta.
      link.addEventListener('click', () => GM_setValue('sbc_pending', {
        token, at: Date.now(), mode: pending.mode, items: Object.fromEntries(items.map((x) => [x.hash, { qty: x.qty, price: x.price }])),
      }));
      box.append(link);
    }
    button.replaceWith(box);
  }

  // ─── Página de venda múltipla ─────────────────────────────────────────────
  // Só preenche os preços escolhidos no painel. Nunca cria os anúncios.

  function fillMultisell(doc, pending, token, { now = Date.now(), touched = new Set() } = {}) {
    if (!pending || !token || pending.token !== token || now - pending.at > PENDING_TTL_MS) return null;
    const inputs = [...doc.querySelectorAll('input.market_multi_price_paid')];
    let filled = 0;
    inputs.forEach((input) => {
      const link = doc.getElementById(input.id.replace(/_price_paid$/, '_name'))?.querySelector('a');
      const hash = hashFromHref(link?.getAttribute('href'));
      const item = hash && Object.hasOwn(pending.items, hash) ? pending.items[hash] : null;
      if (!item) return;
      filled += 1;
      if (touched.has(input.id.replace(/_price_\w+$/, '')) || parseMoney(input.value) === item.price) return;
      input.value = formatLike(input.value || 'R$ 0,00', item.price);
      ['input', 'keyup', 'change', 'blur'].forEach((type) => input.dispatchEvent(new doc.defaultView.Event(type, { bubbles: true })));
    });
    return { filled, total: inputs.length };
  }

  async function runMultisell() {
    const token = new URLSearchParams(location.search).get('sbc');
    if (!token) return;
    if (await reopenIfFailed('input.market_multi_price_paid', token)) return;
    const first = await waitForElement('input.market_multi_price_paid');
    if (!first) return;
    // A Steam sugere o preço dela depois que a página abre: espera por ele e confere por alguns segundos.
    for (let i = 0; i < 30 && !first.value; i++) await sleep(300);
    const touched = new Set();
    document.addEventListener('input', (e) => {
      if (e.isTrusted && e.target.id) touched.add(e.target.id.replace(/_price_\w+$/, ''));
    }, true);
    const pending = GM_getValue('sbc_selling');
    const result = fillMultisell(document, pending, token, { touched });
    const note = document.createElement('div');
    note.style.cssText = 'background:#16202d;border:1px solid #588a18;color:#c6d4df;padding:12px 16px;margin:12px 0;font-size:13px';
    note.textContent = !result
      ? L('Os valores escolhidos venceram, e os preços abaixo são os sugeridos pela Steam. Volte ao painel de insígnias e abra a venda de novo.', 'The chosen prices expired, and the prices below are the ones Steam suggests. Go back to the badges panel and open the sale again.')
      : L(`Preços preenchidos em ${result.filled} de ${result.total} itens. Confira quantidades, preços e o total que você recebe antes de confirmar.`, `Prices filled in for ${result.filled} of ${result.total} items. Check quantities, prices and the total you receive before you confirm.`);
    (first.closest('table, form') || first.parentElement).before(note);
    for (let i = 0; result && i < 10; i++) {
      await sleep(500);
      fillMultisell(document, pending, token, { touched });
    }
  }

  // ─── Página de proposta de troca ──────────────────────────────────────────
  // Só coloca as cartas combinadas nos dois lados. Nunca envia a proposta.

  async function fillTrade(w, pending, token, { now = Date.now(), step = 500, fetchJson, progress = {}, onProgress = () => {} }) {
    if (!pending || !token || pending.token !== token || now - pending.at > PENDING_TTL_MS)
      return { error: L('Esta proposta venceu. Volte ao painel de insígnias e abra de novo.', 'This offer expired. Go back to the badges panel and open it again.') };

    const sides = [
      { user: w.UserYou, hashes: pending.give, label: L('suas cartas', 'your cards'), slots: 'your_slots',
        url: (start) => `${w.g_strInventoryLoadURL}753/6/?${new URLSearchParams({ trading: 1, ...(start && { start }) })}` },
      { user: w.UserThem, hashes: pending.get, label: L('cartas do bot', 'the bot\'s cards'), slots: 'their_slots',
        url: (start) => `${w.g_strTradePartnerInventoryLoadURL}?${new URLSearchParams({
          sessionid: w.g_sessionID, partner: w.g_ulTradePartnerSteamID, appid: 753, contextid: 6, ...(start && { start }) })}` },
    ];
    for (const side of sides) {
      try {
        const found = await findItems(
          async (start) => {
            const data = await fetchJson(side.url(start));
            if (!data || !data.success) throw new Error('inventário indisponível');
            return data;
          },
          side.hashes,
          { pause: step, state: (progress[side.slots] ??= {}), onPage: (page, attempt) =>
            onProgress(L(`Procurando ${side.label}: parte ${page}`, `Looking for ${side.label}: part ${page}`) + (attempt > 1 ? L(`, tentativa ${attempt}`, `, attempt ${attempt}`) : '') + '...') }
        );
        Object.assign(side, found);
      } catch (e) {
        if (e instanceof SessionError) return { error: `${sessionText()} ${L('Nada foi adicionado.', 'Nothing was added.')}` };
        return { error: L(`A Steam não respondeu ao carregar ${side.label}. Nada foi adicionado. Tente de novo para continuar de onde parou, ou escolha outro bot.`, `Steam did not respond while loading ${side.label}. Nothing was added. Try again to pick up where it stopped, or choose another bot.`), retry: true };
      }
      if (side.missing.length)
        return { error: L(`Nada foi adicionado. Indisponíveis para troca entre ${side.label}: ${side.missing.join(', ')}.`, `Nothing was added. Not available for trade among ${side.label}: ${side.missing.join(', ')}.`) };
    }

    for (const side of sides) {
      // Entrega à página só as cartas da troca, em vez do inventário inteiro.
      const inventory = Object.fromEntries(side.items.map((i) => [i.id, i]));
      const response = w.JSON.parse(JSON.stringify({ responseJSON: { success: true, rgInventory: inventory, rgCurrency: {} } }));
      side.user.cLoadsInFlight += 1;
      side.user.OnLoadInventoryComplete(response, 753, 6);
      const loaded = side.user.rgContexts[753][6].inventory;
      loaded.BuildInventoryDisplayElements();
      for (const item of side.items) {
        w.MoveItemToTrade(loaded.rgInventory[item.id].element);
        await sleep(step / 5);
      }
    }
    await sleep(step * 2);
    const complete = sides.every(
      (side) => w.document.querySelectorAll(`#${side.slots} .has_item`).length === side.hashes.length
    );
    if (!complete)
      return { error: L('A proposta ficou incompleta. Não envie: recarregue a página para tentar de novo.', 'The offer is incomplete. Do not send it: reload the page to try again.') };
    return { added: pending.give.length };
  }

  async function runTrade() {
    const token = new URLSearchParams(location.search).get('sbc');
    if (!token) return;
    const note = document.createElement('div');
    note.style.cssText =
      'background:#16202d;border:1px solid #588a18;color:#c6d4df;padding:12px 16px;margin:12px auto;max-width:900px;font-size:13px';
    note.textContent = L('Carregando os inventários e montando a proposta...', 'Loading the inventories and preparing the offer...');
    const headline = document.querySelector('.trade_partner_headline');
    if (headline) headline.after(note);
    else document.body.prepend(note);
    const progress = {};
    const attempt = async () => {
      note.style.borderColor = '#588a18';
      const result = await fillTrade(unsafeWindow, GM_getValue('sbc_trade'), token, {
        progress,
        fetchJson: async (url) => JSON.parse(await request(url, undefined, 30000)),
        onProgress: (text) => (note.textContent = text),
      });
      note.textContent =
        result.error ||
        L(`Proposta montada: ${result.added} por ${result.added}. Confira as cartas dos dois lados e envie se estiver tudo certo. Para carregar rápido, só as cartas desta troca aparecem nos inventários.`, `Offer ready: ${result.added} for ${result.added}. Check the cards on both sides and send it if everything is right. To load faster, the inventories show only the cards in this trade.`);
      if (!result.error) return;
      note.style.borderColor = '#f0b070';
      if (!result.retry) return;
      const again = document.createElement('button');
      again.textContent = L('Continuar', 'Continue');
      again.style.marginLeft = '12px';
      again.addEventListener('click', attempt);
      note.append(again);
    };
    await attempt();
  }

  // ─── Início ───────────────────────────────────────────────────────────────

  async function loadAllRows() {
    const rows = parseBadgeRows(document);
    const maxed = maxedGames(document);
    const current =
      parseInt(document.querySelector('.profile_paging .page_current')?.textContent, 10) || 1;
    const others = [];
    for (let p = 1; p <= lastPage(document); p++) if (p !== current) others.push(p);
    let failed = 0;
    const pages = await runBatches(others, async (p) => {
      const url = new URL(location.href);
      url.searchParams.set('p', String(p));
      const doc = await fetchDoc(url.href);
      maxed.push(...maxedGames(doc));
      return parseBadgeRows(doc);
    });
    pages.forEach((page) => (page ? rows.push(...page) : (failed += 1)));
    return { rows: [...new Map(rows.map((r) => [r.id, r])).values()], failed, maxed };
  }

  // ─── Trocas em aberto ─────────────────────────────────────────────────────

  const AUTO_OFFERS = 5; // propostas analisadas ao abrir a página; as outras esperam um clique

  // Só avisa: aceitar, recusar ou cancelar continua com a pessoa, nos botões da Steam.
  function runOffers() {
    const profileUrl = document.querySelector('#global_actions a.user_avatar')?.getAttribute('href');
    const open = [...document.querySelectorAll('.tradeoffer')].filter((el) => !el.querySelector('.tradeoffer_items_banner') && el.querySelector('.tradeoffer_items_ctn'));
    if (!profileUrl || !open.length) return;
    const sent = /\/tradeoffers\/sent\b/.test(location.pathname);
    const balance = walletTexts(document.querySelector('#header_wallet_balance')).balance;
    const money = (cents) => formatLike(balance || 'R$ 0,00', cents);
    const descs = new Map();
    const badges = new Map();
    const prices = new Map();
    const priced = new Set();

    const style = document.createElement('style');
    style.textContent = `.sbc-offer{margin:10px 0;padding:12px 14px;background:#16202d;border-left:3px solid #3d6480;color:#c6d4df;font-size:13px;line-height:1.6;text-align:left}
      .sbc-offer.sbc-bad{border-left-color:#f0b070}.sbc-offer.sbc-good{border-left-color:#a4d007}.sbc-offer b{color:#fff;font-weight:400}
      .sbc-offer p{margin:0}.sbc-offer .sbc-warn{color:#f0b070}.sbc-offer .sbc-gain{color:#a4d007}.sbc-offer .sbc-muted{color:#8f98a0}
      .sbc-offer button{background:#2a475e;color:#fff;border:0;border-radius:3px;padding:7px 16px;cursor:pointer;font-family:inherit;font-size:13px}.sbc-offer button:hover{background:#316282}`;
    document.head.append(style);

    const side = (el, primary) => parseOfferItems(el.querySelector(`.tradeoffer_items.${primary ? 'primary' : 'secondary'}`));

    async function analyze(el, progress) {
      const lists = [side(el, sent), side(el, !sent)];
      const all = lists.flatMap((x) => x.items);
      const classes = [...new Set(all.map((x) => x.key))].filter((k) => !descs.has(k));
      await runBatches(classes, async (key) => {
        const d = parseHover(await request(`https://steamcommunity.com/economy/itemclasshover/753/${key}?${new URLSearchParams({ content_only: '1', l: L('brazilian', 'english') })}`));
        if (d) descs.set(key, d);
      }, (done, total) => progress(`${L('Lendo os itens', 'Reading the items')}: ${done} ${L('de', 'of')} ${total}`));

      const known = all.flatMap((x) => descs.get(x.key) || []);
      const games = [...new Map(known.filter((d) => d.card).map((d) => {
        const info = { appid: d.appid, foil: d.foil, id: `${d.appid}${d.foil ? '-foil' : ''}` };
        return [info.id, { ...info, name: badgeName(d.game, d.foil), pageUrl: `${new URL(profileUrl, location.href).href.replace(/\/$/, '')}/gamecards/${d.appid}/${d.foil ? '?border=1' : ''}` }];
      })).values()].filter((g) => !badges.has(g.id));
      const count = (label) => (done, total) => progress(`${label}: ${done} ${L('de', 'of')} ${total}`);
      await runBatches(games, async (g) => {
        const badge = await loadBadge(g, true);
        if (badge) badges.set(g.id, badge);
      }, count(L('Lendo as suas insígnias', 'Reading your badges')));
      const apps = [...new Set(known.filter((d) => d.marketable && d.appid !== 753).map((d) => d.appid))].filter((id) => !priced.has(id));
      await runBatches(chunks(apps, GAMES_PER_SEARCH), async (group) => {
        (await loadItemPrices(group, ['item_class_2', 'item_class_3', 'item_class_4', 'item_class_5'])).forEach((v, hash) => prices.set(hash, v));
        group.forEach((id) => priced.add(id));
      }, count(L('Consultando preços, grupos de jogos', 'Checking prices, groups of games')));

      const [give, get] = lists.map(({ items, others }) => {
        const rows = items.map((x) => ({ ...descs.get(x.key), key: x.key, qty: x.qty, read: descs.has(x.key) }));
        return { rows, others, value: sum(rows.map((r) => r.qty * (prices.get(r.hash) || 0))), unpriced: sum(rows.filter((r) => !prices.get(r.hash)).map((r) => r.qty)) };
      });
      return { give, get, impact: offerImpact(badges, give.rows, get.rows) };
    }

    function resultHtml({ give, get, impact }) {
      const total = (s) => sum(s.rows.map((r) => r.qty));
      const things = (n) => `${n.toLocaleString(locale())} ${n === 1 ? L('item', 'item') : L('itens', 'items')}`;
      const describe = (s) => {
        const cards = sum(s.rows.filter((r) => r.card).map((r) => r.qty));
        const rest = total(s) - cards + s.others;
        const text = [cards && `${cards.toLocaleString(locale())} ${cards === 1 ? L('carta', 'card') : L('cartas', 'cards')}`, rest && (cards ? L(`mais ${things(rest)}`, `plus ${things(rest)}`) : things(rest))].filter(Boolean).join(' ') || L('nada', 'nothing');
        return `${text}${s.value ? `, ${money(s.value)}` : ''}${s.unpriced + s.others ? ` <span class="sbc-muted">(${s.unpriced + s.others} ${L('sem preço', 'without a price')})</span>` : ''}`;
      };
      const names = (list) => list.map((x) => `${escapeHtml(x.name)}${x.n > 1 ? ` (${x.n})` : ''}`).join(', ');
      const count = (list) => sum(list.map((x) => x.n));
      const nGive = total(give) + give.others;
      const nGet = total(get) + get.others;
      const complete = !give.unpriced && !give.others && !get.unpriced && !get.others;
      const diff = get.value - give.value;
      const bad = [];
      const good = [];
      if (nGive && !nGet) bad.push(L('Você não recebe nada em troca.', 'You get nothing in return.'));
      if (impact.broken.length) bad.push(L(`Desfaz ${count(impact.broken)} ${count(impact.broken) === 1 ? 'set pronto' : 'sets prontos'}: ${names(impact.broken)}.`, `Breaks ${count(impact.broken)} complete ${count(impact.broken) === 1 ? 'set' : 'sets'}: ${names(impact.broken)}.`));
      if (impact.last.length) bad.push(L(`Você entrega a sua última cópia de ${count(impact.last)} ${count(impact.last) === 1 ? 'carta que ainda serve' : 'cartas que ainda servem'}: ${names(impact.last)}.`, `You give away your last copy of ${count(impact.last)} ${count(impact.last) === 1 ? 'card you still need' : 'cards you still need'}: ${names(impact.last)}.`));
      // Diferença de um ou dois centavos é só variação do Mercado.
      if (nGet && complete && diff < -2) bad.push(L(`Você perde ${money(-diff)} pelo preço do Mercado.`, `You lose ${money(-diff)} at Market prices.`));
      if (impact.completed.length) good.push(L(`Completa ${count(impact.completed)} ${count(impact.completed) === 1 ? 'set' : 'sets'}: ${names(impact.completed)}.`, `Completes ${count(impact.completed)} ${count(impact.completed) === 1 ? 'set' : 'sets'}: ${names(impact.completed)}.`));
      if (impact.missing.length) good.push(L(`Traz ${count(impact.missing)} ${count(impact.missing) === 1 ? 'carta que você não tem' : 'cartas que você não tem'}: ${names(impact.missing)}.`, `Brings ${count(impact.missing)} ${count(impact.missing) === 1 ? 'card you do not have' : 'cards you do not have'}: ${names(impact.missing)}.`));
      if (nGive && complete && diff > 2) good.push(L(`Você ganha ${money(diff)} pelo preço do Mercado.`, `You gain ${money(diff)} at Market prices.`));
      const notes = [];
      const unread = [...give.rows, ...get.rows].filter((r) => !r.read).length;
      if (unread || impact.unread) notes.push(L('A Steam não respondeu sobre parte dos itens: confira esses à mão.', 'Steam did not answer about some of the items: check those yourself.'));
      if (impact.idle) notes.push(L(`${impact.idle} ${impact.idle === 1 ? 'carta recebida é' : 'cartas recebidas são'} de insígnia que você já levou ao máximo.`, `${impact.idle} received ${impact.idle === 1 ? 'card is' : 'cards are'} from a badge you already maxed out.`));
      if (give.value || get.value) notes.push(L('Preços: menor anúncio no Mercado, sem descontar as taxas.', 'Prices: lowest Market listing, before fees.'));
      const p = (cls) => (t) => `<p class="${cls}">${t}</p>`;
      return { cls: bad.length ? 'sbc-bad' : good.length ? 'sbc-good' : '', html: `<p>${L('Você dá', 'You give')}: <b>${describe(give)}</b></p><p>${L('Você recebe', 'You get')}: <b>${describe(get)}</b></p>${bad.map(p('sbc-warn')).join('')}${good.map(p('sbc-gain')).join('')}${notes.map(p('sbc-muted')).join('')}` };
    }

    const setups = open.map((el) => {
      const box = document.createElement('div');
      box.className = 'sbc-offer';
      el.querySelector('.tradeoffer_items_ctn').after(box);
      const ask = (text, message = '') => {
        box.innerHTML = `${message ? `<p class="sbc-warn">${escapeHtml(message)}</p>` : ''}<button type="button">${text}</button>`;
        box.querySelector('button').addEventListener('click', () => queue(run));
      };
      const run = async () => {
        box.className = 'sbc-offer';
        const progress = (text) => { box.innerHTML = `<p class="sbc-muted" role="status">${escapeHtml(text)}</p>`; };
        progress(L('Analisando a troca...', 'Checking the trade...'));
        try {
          const { cls, html } = resultHtml(await analyze(el, progress));
          box.innerHTML = html;
          if (cls) box.classList.add(cls);
          return true;
        } catch (e) {
          ask(L('Tentar de novo', 'Try again'), e instanceof SessionError ? sessionText() : e instanceof BlockedError
            ? L('A Steam limitou as consultas. Espere alguns minutos e tente de novo.', 'Steam limited the requests. Wait a few minutes and try again.')
            : L('Não foi possível consultar a Steam. Tente de novo.', 'Could not reach Steam. Try again.'));
          return false;
        }
      };
      ask(L('Analisar esta troca', 'Check this trade'));
      return run;
    });

    // Uma proposta de cada vez, para não multiplicar as consultas.
    let last = Promise.resolve(true);
    function queue(run) {
      last = last.then(run);
      return last;
    }
    (async () => {
      for (const run of setups.slice(0, AUTO_OFFERS)) if (!(await queue(run))) return;
    })();
  }

  // ─── Criação de pacotes de cartas ─────────────────────────────────────────

  // Só compara: quem cria o pacote é a pessoa, no botão da Steam.
  function runPacks() {
    const area = document.querySelector('.booster_creator_area');
    const page = () => unsafeWindow.CBoosterCreatorPage;
    const games = Object.values(page()?.sm_rgBoosterData || {});
    if (!area || !games.length) return;
    const balance = walletTexts(document.querySelector('#header_wallet_balance')).balance;
    const money = (cents) => formatLike(balance || 'R$ 0,00', Math.round(cents));
    const gemsOwned = () => Number(page().sm_flUserGooAmount) || 0;
    const st = { busy: '', error: '', note: '', rows: null, view: 'now', sort: '', query: '', all: false, stop: false };

    const style = document.createElement('style');
    style.textContent = CSS;
    const panel = document.createElement('div');
    panel.id = 'sbc_panel';
    const root = document.createElement('div');
    panel.append(style, root);
    area.before(panel);

    const picked = () => decodeURIComponent(location.hash.slice(1));
    const showBusy = (text) => {
      st.busy = text;
      const el = root.querySelector('.sbc-busy');
      if (el) el.textContent = text;
    };
    const count = (label) => (done, total) => showBusy(`${label}: ${done} ${L('de', 'of')} ${total}`);

    async function load() {
      Object.assign(st, { error: '', note: '', rows: null, stop: false, all: false, sort: '', busy: L('Lendo o preço das gemas...', 'Reading the gem price...') });
      draw();
      try {
        const fees = await request(buildMultisellUrls([{ hash: GEM_SACK, qty: 1 }], 'x')[0].replace(/&sbc=x$/, '')).then(parseFees);
        priceCache.delete(GEM_SACK);
        const book = await loadBook(GEM_SACK);
        const sackBid = quickPrice(book, 1);
        const sackAsk = book?.sell[0]?.[0];
        if (!fees || !sackBid || !sackAsk) throw new Error('Taxas ou preço das gemas não lidos');
        restorePrices(book.currency);
        const gems = { owned: gemsOwned(), sack: receivedFrom(sackBid, fees), sackAsk };

        const packs = new Map();
        await runBatches(chunks(games, ITEMS_PER_BID), async (group) => {
          if (st.stop) return;
          (await loadItemPrices(group.map((g) => g.appid), ['item_class_5'])).forEach((sell, hash) => packs.set(hash.split('-')[0], { hash, sell }));
        }, count(L('Consultando pacotes, grupos de jogos', 'Checking packs, groups of games')));

        const found = games.filter((g) => packs.has(String(g.appid)));
        const bids = st.stop ? new Map() : await loadBids(found.map((g) => packs.get(String(g.appid)).hash), count(L('Procurando compradores, grupos de jogos', 'Looking for buyers, groups of games')));
        const badges = found.map((g) => ({ id: String(g.appid), appid: g.appid, foil: false }));
        await runBatches(chunks(badges.filter((b) => !hasAllPrices(b)), GAMES_PER_SEARCH), async (group) => {
          if (!st.stop) await loadGroupPrices(group);
        }, count(L('Consultando as cartas, grupos de jogos', 'Checking the cards, groups of games')));

        const rate = (r) => Object.assign(r, packVerdict(r, gems, fees));
        const rows = found.map((g) => {
          const id = String(g.appid);
          const pack = packs.get(id);
          return rate({ id, game: g, name: g.name, goo: Number(g.price), hash: pack.hash, sell: pack.sell, bid: bids.get(pack.hash) || 0, asked: bids.has(pack.hash),
            cards: hasAllPrices({ id }) ? [...gameCache.get(id).prices.values()] : [] });
        });
        // O que parece lucro é conferido nas ofertas abertas, uma a uma.
        // Comprador paga sempre menos que o menor anúncio: sem lucro anunciando, não há o que conferir.
        await runBatches(rows.filter((r) => r.profit.now > 0 || (!r.asked && r.profit.later > 0)), async (r) => {
          if (st.stop) return;
          const real = await loadBook(r.hash);
          if (!real) return;
          r.asked = true;
          r.bid = quickPrice(real, 1) || 0;
          r.sell = real.sell[0]?.[0] || 0;
          rate(r);
        }, count(L('Conferindo os compradores', 'Confirming the buyers')));
        // Anunciar só adianta se o pacote vende: olha as vendas dos que mais prometem.
        const best = rows.filter((r) => r.profit.now > 0 || r.profit.later > 0).sort((a, b) => b.profit.later - a.profit.later).slice(0, 10);
        await runBatches(best, async (r) => {
          if (st.stop) return;
          const data = JSON.parse(await request(`https://steamcommunity.com/market/priceoverview/?${new URLSearchParams({ appid: '753', currency: String(book.currency || 1), market_hash_name: r.hash })}`));
          if (data?.success) r.sold = Number(String(data.volume || '0').replace(/\D/g, ''));
        }, count(L('Vendo as vendas das últimas 24 horas', 'Checking the sales of the last 24 hours'))).catch(() => {});
        savePrices(book.currency);
        Object.assign(st, { rows, fees, gems, sackBid, at: Date.now(), missing: games.length - found.length });
        st.view = ['now', 'later', 'open'].find((k) => rows.some((r) => r.profit[k] > 0)) || 'all';
        if (st.stop) st.note = L('Busca interrompida: a lista pode estar incompleta.', 'Search stopped: the list may be incomplete.');
      } catch (e) {
        st.error = e instanceof SessionError ? sessionText() : e instanceof BlockedError
          ? L('A Steam limitou as consultas. Espere alguns minutos e tente de novo.', 'Steam limited the requests. Wait a few minutes and try again.')
          : L('Não foi possível consultar a Steam. Tente de novo.', 'Could not reach Steam. Try again.');
      }
      st.busy = '';
      draw();
    }

    const sorters = {
      name: (a, b) => a.name.localeCompare(b.name),
      goo: (a, b) => a.goo - b.goo,
      ...Object.fromEntries(['now', 'later', 'open'].map((k) => [k, (a, b) => (b.profit[k] ?? -Infinity) - (a.profit[k] ?? -Infinity) || 0])),
      sold: (a, b) => (b.sold ?? -1) - (a.sold ?? -1),
    };
    const top = (r) => Math.max(...Object.values(r.profit).map((v) => v ?? -Infinity));

    function tableHtml() {
      const query = st.query.trim().toLowerCase();
      const list = st.rows.filter((r) => (st.view === 'all' || r.profit[st.view] > 0) && r.name.toLowerCase().includes(query))
        .sort(sorters[st.sort] || sorters[st.view] || ((a, b) => top(b) - top(a) || 0));
      if (!list.length) return `<p>${query ? L('Nenhum jogo com esse nome nesta lista.', 'No game with that name on this list.') : L('Nenhum pacote dá lucro deste jeito agora.', 'No pack makes a profit this way right now.')}</p>`;
      const shown = st.all ? list : list.slice(0, SHORT_LIST * 2);
      const head = (key, text, num = true) => `<th ${num ? 'class="sbc-num"' : ''} ${(st.sort || st.view) === key ? 'aria-sort="other"' : ''}><button data-sort="${key}">${text}</button></th>`;
      const cell = (value, profit, none) => `<td class="sbc-num">${value ? `${money(value)}<div class="${profit > 0 ? 'sbc-gain' : 'sbc-muted'}">${profit ? `${profit > 0 ? L('lucro', 'profit') : L('perda', 'loss')} ${money(Math.abs(profit))}` : L('empata', 'break-even')}</div>` : `<span class="sbc-muted">${none}</span>`}</td>`;
      const on = picked();
      return `<table class="sbc-packs"><tr>${head('name', L('Jogo', 'Game'), false)}${head('goo', L('Custo', 'Cost'))}${head('now', L('Vendendo agora', 'Selling now'))}${head('later', L('Anunciando', 'Listing'))}${head('open', L('Abrindo', 'Opening'))}${head('sold', L('Vendas em 24 h', 'Sold in 24 h'))}</tr>
        ${shown.map((r) => `<tr ${on === r.id ? 'class="sbc-on"' : ''}><td><button class="sbc-link" data-pack="${r.id}">${escapeHtml(r.name)}</button>
          <div class="sbc-muted">${r.game.unavailable ? `${L('já criado', 'already created')}${r.game.available_at_time ? `, ${L('de novo em', 'again on')} ${escapeHtml(r.game.available_at_time)}` : ''}` : `<a href="https://steamcommunity.com/market/listings/753/${encodeURIComponent(r.hash)}" target="_blank">${L('ver no Mercado', 'view on the Market')}</a>`}</div></td>
          <td class="sbc-num">${money(r.cost)}<div class="sbc-muted">${r.goo.toLocaleString(locale())} ${L('gemas', 'gems')}</div></td>
          ${cell(r.now, r.profit.now, r.asked ? L('sem comprador', 'no buyer') : L('não lido', 'not read'))}${cell(r.later, r.profit.later, L('sem anúncio', 'no listing'))}${cell(r.open, r.profit.open, L('sem preço', 'no price'))}
          <td class="sbc-num">${r.sold === undefined ? '<span class="sbc-muted">-</span>' : r.sold.toLocaleString(locale())}</td></tr>`).join('')}</table>
        ${list.length > SHORT_LIST * 2 ? `<button class="sbc-link" data-act="all">${st.all ? L('ver menos', 'show less') : L(`ver todos (${list.length})`, `show all (${list.length})`)}</button>` : ''}`;
    }

    function drawTable() {
      const el = root.querySelector('.sbc-table');
      if (el) el.innerHTML = tableHtml();
    }

    function draw() {
      const off = st.busy ? 'disabled' : '';
      const g = st.gems;
      const time = st.at ? new Date(st.at).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) : '';
      const views = [['now', L('Lucro vendendo agora', 'Profit selling now')], ['later', L('Lucro anunciando', 'Profit listing')], ['open', L('Lucro abrindo', 'Profit opening')], ['all', L('Todos', 'All')]];
      const size = (k) => st.rows.filter((r) => k === 'all' || r.profit[k] > 0).length;
      root.innerHTML = `<div class="sbc-head"><h2 class="sbc-title">${L('Quais pacotes compensam', 'Which packs pay off')}</h2></div>
        <div class="sbc-controls"><p class="sbc-muted sbc-help">${st.rows
          ? L(`<b>Saco de 1.000 gemas:</b> você recebe ${money(g.sack)} vendendo e paga ${money(g.sackAsk)} comprando, lido às ${time}. Você tem ${g.owned.toLocaleString(locale())} gemas.`, `<b>Sack of 1,000 gems:</b> you receive ${money(g.sack)} selling and pay ${money(g.sackAsk)} buying, read at ${time}. You have ${g.owned.toLocaleString(locale())} gems.`)
          : L('Compara o custo das gemas de cada pacote com o que você recebe vendendo o pacote ou as cartas dele. Só compara: quem cria o pacote é você.', 'Compares the gem cost of each pack with what you get by selling the pack or its cards. It only compares: you are the one who creates the pack.')}</p>
          <span class="sbc-busy sbc-muted" role="status">${escapeHtml(st.busy)}</span>
          ${st.busy ? `<button data-act="stop">${L('Parar', 'Stop')}</button>` : ''}
          <button class="${st.rows ? '' : 'sbc-calc'}" data-act="load" ${off}>${st.rows ? L('Comparar de novo', 'Compare again') : L(`Comparar pacotes (${games.length})`, `Compare packs (${games.length})`)}</button></div>
        ${st.rows ? `<div class="sbc-controls sbc-filters">${segHtml('sbc_packview', L('Mostrar', 'Show'), views.map(([k, text]) => [k, st.view === k, `${text} (${size(k)})`]))}
          <input type="text" class="sbc-search" data-act="search" value="${escapeHtml(st.query)}" placeholder="${L('Buscar jogo', 'Search game')}" aria-label="${L('Buscar jogo', 'Search game')}"></div>` : ''}
        <div class="sbc-result">${st.error ? `<p class="sbc-warn">${escapeHtml(st.error)}</p>` : ''}${st.note ? `<p class="sbc-warn">${escapeHtml(st.note)}</p>` : ''}${st.rows ? `<div class="sbc-table">${tableHtml()}</div>
          <p class="sbc-muted">${L('Os valores são o que você recebe, já sem as taxas. <b>Custo:</b> as gemas que você tem valem o que renderiam à venda; as que faltam, o preço de compra do saco. <b>Anunciando:</b> pelo menor anúncio, e pode demorar ou não vender; poucas vendas em 24 h são mau sinal. <b>Abrindo:</b> média de três cartas do jogo pelo menor anúncio de cada uma; você pode tirar cartas que valem menos.', 'The amounts are what you receive, with fees already taken out. <b>Cost:</b> gems you own count as what they would sell for; missing ones, as the price of buying the sack. <b>Listing:</b> at the lowest listing, and it may take long or never sell; few sales in 24 h is a bad sign. <b>Opening:</b> average of three cards of the game at the lowest listing of each; you may get cards that are worth less.')}</p>
          ${st.missing ? `<p class="sbc-muted">${L(`${st.missing} jogo(s) sem pacote à venda no Mercado ficaram de fora.`, `${st.missing} game(s) with no pack for sale on the Market were left out.`)}</p>` : ''}` : ''}</div>`;
    }

    root.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.act === 'load') load();
      else if (b.dataset.act === 'stop') st.stop = true;
      else if (b.dataset.act === 'all') { st.all = !st.all; drawTable(); }
      else if (b.dataset.sort) { st.sort = b.dataset.sort; drawTable(); }
      else if (b.dataset.pack) {
        // A própria página da Steam escolhe o jogo pelo endereço.
        location.hash = b.dataset.pack;
        drawTable();
        area.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
      }
    });
    root.addEventListener('change', (e) => {
      if (e.target.name !== 'sbc_packview') return;
      Object.assign(st, { view: e.target.value, sort: '', all: false });
      drawTable();
    });
    root.addEventListener('input', (e) => {
      if (e.target.dataset.act !== 'search') return;
      st.query = e.target.value;
      drawTable();
    });
    draw();
  }

  async function runCounter() {
    if (!(await waitForElement('.badge_row'))) return;
    renderExport(() => L('Lendo insígnias...', 'Reading badges...'));
    const details = new Map();
    const own = isOwnProfile();
    let rows = parseBadgeRows(document);
    let maxed = [];
    let unverified = 0;
    let failedPages = 0;
    try {
      const all = await loadAllRows();
      rows = all.rows;
      maxed = all.maxed;
      failedPages = all.failed;
    } catch {
      failedPages = 1;
    }
    const ready = rows.filter((r) => r.ready);
    try {
      await runBatches(ready, async (r) => {
        const d = await loadBadge(r, own);
        if (d) details.set(d.id, d);
      });
    } catch {
      // Consulta limitada: o que faltou aparece como não verificado.
    }
    unverified = failedPages + ready.filter((r) => !details.has(r.id)).length;
    const extras = new Map();
    if (own) createPanel({ rows, details, extras, maxed, failedPages });

    const label = () => L('Exportar relatório', 'Export report');
    const exportReport = async () => {
      const todo = rows.filter((r) => (r.ready || r.owned > 0) && !details.has(r.id));
      if (todo.length) {
        let done = 0;
        const progress = () => `${L('Lendo cartas', 'Reading cards')}: ${done} ${L('de', 'of')} ${todo.length}`;
        renderExport(progress);
        await runBatches(todo, async (r) => {
          const d = await loadBadge(r, own);
          if (d) details.set(d.id, d);
        }, (n) => { done = n; renderExport(progress); }).catch(() => {});
      }
      let extrasFailed = false;
      if (own) {
        renderExport(() => L('Lendo o inventário...', 'Reading your inventory...'));
        await loadExtras(rows, extras).catch(() => (extrasFailed = true));
      }
      // Depois de uma leitura demorada, o navegador pode barrar a aba nova: aí basta clicar de novo.
      const opened = openReport(reportItems(rows, details, extras), failedPages, extrasFailed);
      renderExport(opened === null ? () => L('Abrir relatório', 'Open report') : label, exportReport);
    };
    renderExport(label, exportReport, unverified);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      xpForLevel, setsForLevel, readySets, maxNewSets, cardsForNewSets, toBook, buyNowPrice,
      orderPrice, unitPrice, newSetCost, planSets, parseMoney, formatLike, buildMultibuyUrls,
      isExpectedCard, parseLevel, parseBadgePage, parseBadgeRows, lastPage, fillMultibuy, purchaseRows, purchaseResult, parseOfferItems, parseHover, offerImpact, multisellBids, realBid, packVerdict, gemItems, gemVerdict, gemView, craftArgs, scriptJson,
      cardsOnOrder, parseOrders, applyOrders, spareSummary, cardLines, inventoryGames, quickPrice, receivedFrom, parseFees, marketableCards, buildMultisellUrls, fillMultisell, fitsOffers, arrangeOffers, tradeSets, tradeTargets, nextGroup, losesValue, canBeat, parseSetPrices, otherGames, byLikelyCost, moneyRate, maxedGames, walletTexts, planSwaps, applyOffers, settleOffers, buildTradeUrl, findItems, alignQty, sideValue, estimatedHashes, detectLang, sortBots, parseTradeLinks, parseProfiles, isNewer, reportItems, reportText, reportCsv, withFavorites,
      parseBadgeInfo, fillTrade, searchGroups, lowestCost,
    };
  } else if (location.pathname.startsWith('/market/multibuy')) runMultibuy();
  else if (location.pathname.startsWith('/market/multisell')) runMultisell();
  else if (location.pathname.startsWith('/tradeoffer/new')) runTrade();
  else if (location.pathname.startsWith('/tradingcards/boostercreator')) runPacks();
  else if (/^\/(id|profiles)\/[^/]+\/tradeoffers\b/.test(location.pathname)) runOffers();
  else runCounter();
})();
