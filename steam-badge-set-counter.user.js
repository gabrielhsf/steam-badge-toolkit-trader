// ==UserScript==
// @name         Steam Badge Set Counter
// @namespace    http://tampermonkey.net/
// @version      4.0.0
// @description  Conta sets completos, calcula o próximo nível e prepara a compra das cartas faltantes na página da Steam
// @author       You
// @match        https://steamcommunity.com/id/*/badges*
// @match        https://steamcommunity.com/profiles/*/badges*
// @match        https://steamcommunity.com/market/multibuy*
// @grant        GM_getValue
// @grant        GM_setValue
// @grant        GM_deleteValue
// @run-at       document-idle
// ==/UserScript==

(function () {
  'use strict';

  const VERSION = '4.0.0';
  const XP_PER_SET = 100;
  const MAX_LEVEL = 5;
  const MAX_LEVEL_FOIL = 1;
  const FETCH_CONCURRENCY = 3;
  const FETCH_DELAY_MS = 300;
  const PRICE_TTL_MS = 10 * 60 * 1000;
  const PENDING_TTL_MS = 15 * 60 * 1000;
  const ANALYZE_STEP = 25;
  const ITEMS_PER_PURCHASE = 20;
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

  // Cartas a comprar para completar `count` sets além dos que já estão prontos.
  function cardsForNewSets(badge, count) {
    const target = readySets(badge) + count;
    return badge.cards
      .map((c) => ({ ...c, need: Math.max(0, target - c.qty) }))
      .filter((c) => c.need > 0);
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

  function orderPrice(book) {
    if (!book) return null;
    const sell = book.sell.length ? book.sell[0][0] : null;
    const buy = book.buy.length ? book.buy[0][0] : null;
    if (sell === null && buy === null) return null;
    if (buy === null) return Math.max(1, sell - 1);
    return sell === null ? buy + 1 : Math.min(buy + 1, sell);
  }

  function unitPrice(book, qty, mode, override) {
    if (mode !== 'order') return buyNowPrice(book, qty);
    const suggested = orderPrice(book);
    if (suggested === null || !(override > 0)) return suggested;
    const sell = book.sell.length ? book.sell[0][0] : Infinity;
    return Math.min(override, sell);
  }

  // Custo de `count` sets novos, ou null se faltar preço de alguma carta.
  function newSetCost(badge, count, { books, mode, overrides = {} }) {
    let total = 0;
    for (const card of cardsForNewSets(badge, count)) {
      const price = unitPrice(books[card.hash], card.need, mode, overrides[card.hash]);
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
      remaining -= 1;
    }

    const picks = state
      .filter((s) => s.sets > 0)
      .map((s) => ({
        ...s,
        items: cardsForNewSets(s.badge, s.sets).map((c) => ({
          ...c,
          price: unitPrice(books[c.hash], c.need, mode, overrides[c.hash]),
        })),
      }))
      .sort((a, b) => a.cost / a.sets - b.cost / b.sets);
    return {
      readyTotal,
      usedReady,
      picks,
      total: picks.reduce((sum, p) => sum + p.cost, 0),
      missingSets: remaining,
    };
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

  function buildMultibuyUrls(items, token, perPage = ITEMS_PER_PURCHASE) {
    const urls = [];
    for (let i = 0; i < items.length; i += perPage) {
      const q = new URLSearchParams({ appid: '753' });
      items.slice(i, i + perPage).forEach((it) => {
        q.append('items[]', it.hash);
        q.append('qty[]', String(it.qty));
      });
      q.append('sbc', token);
      urls.push(`https://steamcommunity.com/market/multibuy?${q}`);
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
    const sets = readySets(badge);
    const canGrow = maxNewSets(badge) > 0;
    cards.forEach((c) => {
      c.neededForNext = canGrow ? Math.max(0, sets + 1 - c.qty) : 0;
      c.surplus = Math.max(0, c.qty - sets);
    });
    return { ...badge, sets };
  }

  function parseBadgeRows(doc) {
    const badges = [];
    doc.querySelectorAll('.badge_row').forEach((row) => {
      const href = row.querySelector('a.badge_row_overlay')?.getAttribute('href');
      const info = href && badgeInfo(href);
      if (!info) return;
      const total = row.querySelectorAll('.badge_progress_card').length;
      const owned = row.querySelectorAll('.badge_progress_card.owned').length;
      const craftable = !!row.querySelector('.badge_craft_button');
      if (!total && !craftable) return;
      const game =
        ownText(row.querySelector('.badge_title')).replace(/\s+Badge$/i, '').trim() ||
        row.querySelector('.badge_info_title, .badge_empty_name')?.textContent.trim() ||
        '???';
      badges.push({
        ...info,
        name: game + (info.foil && !/foil|brilhante/i.test(game) ? ' (brilhante)' : ''),
        pageUrl: href,
        missing: Math.max(0, total - owned),
        ready: craftable || (total > 0 && owned === total),
      });
    });
    return badges;
  }

  function lastPage(doc) {
    const nums = [...doc.querySelectorAll('.profile_paging .pagelink, .profile_paging .page_current')]
      .map((el) => parseInt(el.textContent, 10))
      .filter(Number.isFinite);
    return Math.max(1, ...nums);
  }

  // ─── Rede ─────────────────────────────────────────────────────────────────

  class BlockedError extends Error {}
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function request(url, headers) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 15000);
    try {
      const res = await fetch(url, { credentials: 'include', headers, signal: ctrl.signal });
      if (res.status === 429) throw new BlockedError('A Steam limitou as consultas.');
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return await res.text();
    } finally {
      clearTimeout(timer);
    }
  }

  async function fetchDoc(url) {
    return new DOMParser().parseFromString(await request(url), 'text/html');
  }

  async function marketQuery(route, action, ...params) {
    const q = new URLSearchParams({ q: action, qp: JSON.stringify(params) });
    const text = await request(`https://steamcommunity.com/market/${route}?${q}`, {
      'x-valve-request-type': 'queryAction',
    });
    return JSON.parse(text).data;
  }

  // Roda em lotes pequenos e para tudo se a Steam limitar as consultas.
  async function runBatches(items, fn, onProgress = () => {}) {
    const out = [];
    for (let i = 0; i < items.length; i += FETCH_CONCURRENCY) {
      const batch = items.slice(i, i + FETCH_CONCURRENCY);
      const settled = await Promise.allSettled(batch.map(fn));
      const blocked = settled.find((r) => r.reason instanceof BlockedError);
      if (blocked) throw blocked.reason;
      out.push(...settled.map((r) => (r.status === 'fulfilled' ? r.value : null)));
      onProgress(out.length, items.length);
      if (out.length < items.length) await sleep(FETCH_DELAY_MS);
    }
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

  const priceCache = new Map();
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

  // ─── Renderiza botão na UI ────────────────────────────────────────────────
  function renderBadge(totalSets, details, status = 'done', unverified = 0) {
    const old = document.getElementById('sbc_counter_badge');
    if (old) old.remove();

    const wrapper = document.createElement('span');
    wrapper.id = 'sbc_counter_badge';
    wrapper.style.cssText =
      'display:inline-flex;align-items:center;gap:6px;margin-left:8px;vertical-align:middle;';

    const btn = document.createElement('button');
    const isDone = status === 'done';

    btn.style.cssText = `
            display:inline-flex;align-items:center;gap:6px;
            background:${
              status === 'loading'
                ? 'linear-gradient(to bottom,#2a475e,#1e3a50)'
                : totalSets > 0
                  ? 'linear-gradient(to bottom,#588a18,#4a7314)'
                  : 'linear-gradient(to bottom,#555,#444)'
            };
            color:${totalSets > 0 ? '#d2e885' : '#aaa'};
            font-size:12px;font-weight:600;padding:0 12px;height:28px;
            border-radius:3px;border:none;
            cursor:${isDone ? 'pointer' : 'default'};
            box-shadow:0 1px 3px rgba(0,0,0,.5);
            white-space:nowrap;font-family:inherit;letter-spacing:0.3px;transition:filter 0.12s;
        `;

    if (isDone) {
      btn.onmouseover = () => (btn.style.filter = 'brightness(1.18)');
      btn.onmouseout = () => (btn.style.filter = '');
      btn.addEventListener('click', () => openExportTab(totalSets, details));
    }

    btn.textContent =
      status === 'loading'
        ? '⏳ verificando sets...'
        : `${totalSets} set${totalSets !== 1 ? 's' : ''} completo${totalSets !== 1 ? 's' : ''}${unverified ? ` (+${unverified} não verificado${unverified !== 1 ? 's' : ''})` : ''} ↗`;

    wrapper.appendChild(btn);

    const slot = document.querySelector('#sbc_panel .sbc-slot');
    if (slot) {
      slot.append(wrapper);
      return;
    }
    const craftAvail = [...document.querySelectorAll('a,button,span')].find(
      (el) => el.textContent.trim().toLowerCase() === 'craft available badges'
    );
    if (craftAvail) craftAvail.after(wrapper);
    else {
      const fb = document.querySelector(
        '.profile_badges_header,.badges_header_ctn'
      );
      if (fb) fb.appendChild(wrapper);
    }
  }

  // ─── Página de exportação com modal de cartas ─────────────────────────────
  function openExportTab(totalSets, details) {
    const now = new Date();
    const dateStr = now.toLocaleString('pt-BR');
    const profile = window.location.pathname.split('/')[2];

    const txtLines = details.map((d, i) => {
      const marker = d.sets > 1 ? ` (x${d.sets})` : '';
      const surplus = (d.cards || []).filter((c) => c.surplus > 0);
      const surpTxt =
        surplus.length > 0
          ? `  →  Sobrando: ${surplus.map((c) => `${c.name} (${c.surplus})`).join(', ')}`
          : '';
      return `${String(i + 1).padStart(3, ' ')}. ${d.name}${marker}${surpTxt}`;
    });

    const mdContent = [
      `# Steam Badge Sets Completos`,
      ``,
      `**Perfil:** ${profile}`,
      `**Data:** ${dateStr}`,
      `**Total de sets prontos para craft:** ${totalSets}`,
      ``,
      `---`,
      ``,
      `## Lista de Badges`,
      ``,
      ...txtLines,
      ``,
      `---`,
      `*Gerado por Steam Badge Set Counter v${VERSION}*`,
    ].join('\n');

    // Serializa details para JSON embutido (inclui dados de cartas)
    const detailsJson = scriptJson(details);

    const listItemsHtml = details
      .map((d, i) => {
        const surpCards = (d.cards || []).filter((c) => c.surplus > 0);
        const surpHtml =
          surpCards.length > 0
            ? `<span class="surplus-badge" title="Cartas sobrando além dos sets completos">+${surpCards.reduce((s, c) => s + c.surplus, 0)} sobrando</span>`
            : '';
        return `
            <li data-idx="${i}">
              <span class="num">${i + 1}</span>
              <span class="name clickable" title="Ver detalhes das cartas">${escapeHtml(d.name)}</span>
              ${surpHtml}
              <span class="sets-badge ${d.sets > 1 ? 'multi' : ''}">
                ${d.sets > 1 ? `x${d.sets} sets` : '1 set'}
              </span>
              ${d.pageUrl ? `<a class="ext-link" href="${escapeHtml(d.pageUrl)}" target="_blank" title="Abrir no Steam">↗</a>` : ''}
            </li>`;
      })
      .join('');

    const html = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <title>Badge Sets — ${escapeHtml(profile)}</title>
  <style>
    *{box-sizing:border-box;margin:0;padding:0}
    body{background:#1b2838;color:#c6d4df;font-family:"Motiva Sans",Arial,sans-serif;padding:40px 20px}
    .container{max-width:700px;margin:0 auto}
    header{border-bottom:1px solid #2a475e;padding-bottom:20px;margin-bottom:24px}
    header h1{font-size:20px;color:#fff;margin-bottom:10px}
    .meta{font-size:13px;color:#8f98a0;line-height:1.8}
    .meta strong{color:#c6d4df}
    .total-badge{display:inline-flex;align-items:center;background:linear-gradient(to bottom,#588a18,#4a7314);color:#d2e885;font-size:14px;font-weight:700;padding:7px 16px;border-radius:3px;margin:0 0 24px}
    .list{list-style:none;display:flex;flex-direction:column;gap:5px}
    .list li{display:flex;align-items:center;background:#16202d;border:1px solid #223344;border-radius:3px;padding:8px 12px;font-size:13px;transition:background 0.12s}
    .list li:hover{background:#1c2d3f}
    .num{color:#4e6174;font-size:11px;min-width:30px}
    .name{flex:1;margin:0 10px}
    .name.clickable{cursor:pointer;color:#7ab3d4;text-decoration:underline dotted}
    .name.clickable:hover{color:#aed4f0}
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
    .actions{margin-top:24px;display:flex;gap:8px;flex-wrap:wrap}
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
    <h1>Steam Badge Sets Completos</h1>
    <div class="meta">
      <div>Perfil: <strong>${escapeHtml(profile)}</strong></div>
      <div>Gerado em: ${dateStr}</div>
    </div>
  </header>

  <div class="total-badge">${totalSets} set${totalSets !== 1 ? 's' : ''} pronto${totalSets !== 1 ? 's' : ''} para craft</div>

  <ul class="list">${listItemsHtml}</ul>

  <div class="actions">
    <button onclick="copyTxt()">Copiar como texto</button>
    <button onclick="downloadTxt()">Baixar .txt</button>
    <button onclick="downloadMd()">Baixar .md</button>
  </div>

  <footer>Gerado por Steam Badge Set Counter v${VERSION} &bull; Clique no nome de uma badge para ver detalhes das cartas</footer>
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
  const profile    = ${scriptJson(profile)};
  const allDetails = ${detailsJson};

  // ── Exportar ──────────────────────────────────────────────────────────────
  function copyTxt() { navigator.clipboard.writeText(mdContent).then(() => alert('Copiado!')); }
  function dl(content, filename, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type }));
    a.download = filename; a.click();
  }
  function downloadTxt() { dl(mdContent, profile + '_badges.txt', 'text/plain'); }
  function downloadMd()  { dl(mdContent, profile + '_badges.md',  'text/markdown'); }

  // ── Modal ─────────────────────────────────────────────────────────────────
  function openModal(idx) {
    const d = allDetails[idx];
    if (!d) return;

    document.getElementById('modalTitle').textContent = d.name;

    const body    = document.getElementById('modalBody');
    const cards   = d.cards || [];
    const sets    = d.sets  || 1;
    const pageUrl = d.pageUrl || '';

    if (!cards.length) {
      body.innerHTML = '<p style="color:#8f98a0;font-size:13px">Dados de cartas não disponíveis.</p>';
      document.getElementById('cardModal').classList.add('open');
      return;
    }

    // Cartas que já tem (owned)
    const ownedCards   = cards.filter(c => c.owned);
    const missingCards = cards.filter(c => !c.owned || c.neededForNext > 0);
    const allComplete  = cards.every(c => c.owned);

    let html = '<div class="modal-summary">';
    html += \`<strong>\${sets} set\${sets>1?'s':''} completo\${sets>1?'s':''}</strong> — \${cards.length} cartas no set total<br>\`;

    if (sets >= 1) {
      const toNext = cards.reduce((sum, c) => sum + c.neededForNext, 0);
      if (toNext === 0) {
        html += \`<span style="color:#7ab3d4">✓ Você tem cartas para \${sets} craft\${sets>1?'s':''}</span>\`;
      } else {
        html += \`Faltam <strong style="color:#c9a0f0">\${toNext} carta\${toNext>1?'s':''}</strong> para completar o próximo set (\${sets+1}°)\`;
      }
    }

    if (pageUrl) html += \` &nbsp;<a href="\${escapeHtml(pageUrl)}" target="_blank" style="color:#4e8cbf;font-size:11px">Ver no Steam ↗</a>\`;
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
        html += \`<div class="card-qty have">✓ Tenho: \${c.qty}</div>\`;
      } else {
        html += \`<div class="card-qty need">✗ Não tenho</div>\`;
      }
      if (isMissing) {
        html += \`<div class="card-qty need">Faltam: \${c.neededForNext}</div>\`;
      }
      html += \`</div></div>\`;
    });
    html += '</div>';

    // Seção "para completar o próximo set"
    const neededCards = cards.filter(c => c.neededForNext > 0);
    if (neededCards.length > 0) {
      html += \`<div class="next-set-section">\`;
      html += \`<div class="next-set-title">Para completar o <strong>\${sets+1}° set</strong>, você precisa de:</div>\`;
      html += '<div class="cards-grid">';
      neededCards.forEach(c => {
        const imgHtml = c.img
          ? \`<img class="card-img" src="\${escapeHtml(c.img)}" alt="\${escapeHtml(c.name)}" loading="lazy">\`
          : \`<div class="card-img-placeholder">🃏</div>\`;
        html += \`<div class="card-item missing">\${imgHtml}<div class="card-info"><div class="card-name" title="\${escapeHtml(c.name)}">\${escapeHtml(c.name)}</div><div class="card-qty need">Faltam: \${c.neededForNext}</div></div></div>\`;
      });
      html += '</div></div>';
    }

    // Seção "cartas sobrando"
    const surplusCards = cards.filter(c => c.surplus > 0);
    if (surplusCards.length > 0) {
      const totalSurplus = surplusCards.reduce((s, c) => s + c.surplus, 0);
      html += \`<div class="surplus-section">\`;
      html += \`<div class="surplus-title">Cartas sobrando além dos <strong>\${sets}</strong> set\${sets>1?'s':''} completo\${sets>1?'s':''} — <strong>\${totalSurplus} no total</strong>:</div>\`;
      html += '<div class="surplus-list">';
      surplusCards.forEach(c => {
        const imgHtml = c.img
          ? \`<img src="\${escapeHtml(c.img)}" alt="\${escapeHtml(c.name)}" loading="lazy">\`
          : \`<span style="font-size:20px">🃏</span>\`;
        html += \`<div class="surplus-chip">\${imgHtml}<div class="surplus-chip-info"><span class="surplus-chip-name" title="\${escapeHtml(c.name)}">\${escapeHtml(c.name)}</span><span class="surplus-chip-qty">+\${c.surplus} sobrando</span></div></div>\`;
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
  document.querySelectorAll('.name.clickable').forEach(el => {
    el.addEventListener('click', () => {
      const li  = el.closest('li');
      const idx = parseInt(li.dataset.idx);
      openModal(idx);
    });
  });
<\/script>
</body>
</html>`;

    window.open(
      URL.createObjectURL(new Blob([html], { type: 'text/html' })),
      '_blank'
    );
  }

  // ─── Painel de próximo nível ──────────────────────────────────────────────

  const CSS = `
    #sbc_panel{background:rgba(0,0,0,.35);border:1px solid rgba(255,255,255,.08);border-radius:4px;margin:16px 0;color:#c6d4df;font-size:13px;line-height:1.5;overflow:hidden}
    #sbc_panel *{box-sizing:border-box}
    #sbc_panel p{margin:0 0 8px}
    #sbc_panel .sbc-head{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:12px 20px;background:rgba(0,0,0,.25)}
    #sbc_panel h2{font-size:18px;color:#fff;font-weight:400;margin:0}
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
    #sbc_panel button.sbc-calc{background:#4c8bc0;margin-left:auto;padding:8px 28px}
    #sbc_panel button.sbc-main{background:#588a18;color:#eaf7c4;padding:9px 20px}
    #sbc_panel button.sbc-link{background:none;color:#7ab3d4;padding:0;text-decoration:underline}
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
    #sbc_panel .sbc-foot{display:flex;flex-wrap:wrap;align-items:center;gap:8px 20px;margin:12px 0}
    #sbc_panel .sbc-foot b{font-size:18px;font-weight:400;color:#fff}
    #sbc_panel .sbc-foot .sbc-main{margin-left:auto}
    #sbc_panel .sbc-warn{color:#f0b070}
    #sbc_panel .sbc-muted{color:#8f98a0}
    #sbc_panel a{color:#7ab3d4}
    .sbc-chip{display:inline-block;margin-left:10px;padding:1px 9px;border-radius:9px;font-size:12px;line-height:18px;vertical-align:middle;background:#22303f;color:#a9c4d6}
    .sbc-chip.sbc-ready{background:#3f6212;color:#e4f5b0}
    @media (max-width:760px){#sbc_panel .sbc-stats{grid-template-columns:1fr 1fr}#sbc_panel button.sbc-calc,#sbc_panel .sbc-foot .sbc-main{margin-left:0}}`;

  // Marca cada insígnia da lista com os sets prontos ou com o que falta para fechar.
  function markRows(rows, details, priceOf = () => null) {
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
      if (d && d.sets > 0) text = `${d.sets} ${d.sets === 1 ? 'set pronto' : 'sets prontos'}`;
      else if (missing > 0) text = missing === 1 ? 'Falta 1 carta' : `Faltam ${missing} cartas`;
      const price = d && missing > 0 ? priceOf(d) : null;
      if (price) text += d.sets > 0 ? `, mais um por ${price}` : `: ${price}`;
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

  function readProfile() {
    const digits = (sel) => {
      const n = (document.querySelector(sel)?.textContent || '').replace(/\D/g, '');
      return n ? parseInt(n, 10) : null;
    };
    return {
      level: digits('.profile_xp_block .friendPlayerLevelNum'),
      xp: digits('.profile_xp_block_xp'),
      balance: document.querySelector('#header_wallet_balance')?.textContent.trim() || '',
    };
  }

  function isOwnProfile() {
    const mine = document.querySelector('#global_actions a.user_avatar')?.getAttribute('href');
    if (!mine) return false;
    const norm = (u) => new URL(u, location.href).pathname.replace(/\/$/, '').toLowerCase();
    const page = document.querySelector('a.badge_row_overlay')?.getAttribute('href') || location.href;
    return `${norm(page)}/`.startsWith(`${norm(mine)}/`);
  }

  function createPanel({ rows, details, onDetail }) {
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
    head.innerHTML = '<h2>Próximo nível</h2><span class="sbc-slot"></span>';
    panel.append(head, root);

    const money = (cents) => formatLike(profile.balance || 'R$ 0,00', cents);
    const st = {
      target: profile.level + 1,
      useReady: true,
      mode: 'now',
      limit: ANALYZE_STEP,
      busy: '',
      error: '',
      calculated: false,
      books: {},
      overrides: {},
      excluded: new Set(),
      noPrice: new Set(),
      open: new Set(),
      links: [],
    };
    // As que faltam menos cartas primeiro: costumam ser as mais baratas de fechar.
    const incomplete = rows.filter((r) => !r.ready).sort((a, b) => a.missing - b.missing);

    const needed = () => setsForLevel(profile.xp, st.target);
    const loaded = () => [...details.values()];
    const plan = () =>
      planSets({
        badges: loaded(), books: st.books, needed: needed(), useReady: st.useReady,
        mode: st.mode, overrides: st.overrides, excluded: st.excluded,
      });

    async function calculate() {
      const readyTotal = loaded().reduce((sum, b) => sum + readySets(b), 0);
      const toBuy = needed() - (st.useReady ? Math.min(readyTotal, needed()) : 0);
      st.error = '';
      st.links = [];
      st.noPrice.clear();
      if (toBuy <= 0) {
        st.calculated = true;
        return render();
      }
      const progress = (what) => (done, total) => {
        st.busy = `${what}: ${done} de ${total}`;
        const el = root.querySelector('.sbc-busy');
        if (el) el.textContent = st.busy;
      };
      st.busy = 'Lendo insígnias...';
      render();
      try {
        const pending = incomplete.slice(0, st.limit).filter((r) => !details.has(r.id));
        await runBatches(pending, async (r) => {
          const d = parseBadgePage(await fetchDoc(r.pageUrl), r.pageUrl, r.name);
          if (d) onDetail(d);
        }, progress('Lendo insígnias'));

        const cards = loaded()
          .filter((b) => maxNewSets(b) > 0)
          .flatMap((b) =>
            cardsForNewSets(b, Math.min(maxNewSets(b), toBuy)).map((c) => ({
              badge: b, card: b.cards.find((x) => x.name === c.name && x.img === c.img),
            }))
          );
        await runBatches(cards, async ({ badge, card }) => {
          const hash = await resolveHash(card, badge);
          const book = hash ? await loadBook(hash) : null;
          if (book) st.books[hash] = book;
          else st.noPrice.add(badge.name);
        }, progress('Consultando preços'));
        st.calculated = true;
      } catch (e) {
        st.error =
          e instanceof BlockedError
            ? 'A Steam limitou as consultas. Espere alguns minutos e calcule de novo; o que já foi lido fica guardado.'
            : 'Não foi possível consultar a Steam. Tente de novo.';
      }
      st.busy = '';
      render();
    }

    function buy(picks) {
      const items = picks.flatMap((p) => p.items.map((c) => ({ hash: c.hash, qty: c.need, price: c.price })));
      const token = Math.random().toString(36).slice(2) + Date.now().toString(36);
      GM_setValue('sbc_pending', {
        token, at: Date.now(),
        items: Object.fromEntries(items.map((i) => [i.hash, { qty: i.qty, price: i.price }])),
      });
      return buildMultibuyUrls(items, token);
    }

    function resultHtml() {
      if (needed() === 0) return '<p>Você já alcançou esse nível.</p>';
      const p = plan();
      const toBuy = needed() - p.usedReady;
      const ready = `Sets prontos usados: <b>${p.usedReady}</b> de ${p.readyTotal}.`;
      if (toBuy === 0)
        return `<p>${ready} Você não precisa comprar cartas: crafte ${p.usedReady} dos seus sets prontos para chegar ao nível ${st.target}.</p>`;
      if (!st.calculated) return '';
      let html = `<p>${ready} Sets novos a completar: <b>${toBuy}</b>.</p>`;
      if (p.picks.length) {
        html += `<table><tr><th>Jogo</th><th>Sets</th><th>Cartas a comprar</th><th class="sbc-num">${st.mode === 'now' ? 'Comprar agora' : 'Criar ordem'}</th><th></th></tr>`;
        p.picks.forEach(({ badge, sets, items, cost }) => {
          const id = escapeHtml(badge.id);
          const open = st.open.has(badge.id);
          html += `<tr><td><a href="${escapeHtml(badge.pageUrl)}" target="_blank">${escapeHtml(badge.name)}</a></td>
            <td>${sets}</td>
            <td><div class="sbc-thumbs">${items.map((c) => `<span class="sbc-thumb" title="${escapeHtml(c.name)}">${c.img ? `<img src="${escapeHtml(c.img)}" alt="${escapeHtml(c.name)}">` : ''}${c.need > 1 ? `<b>x${c.need}</b>` : ''}</span>`).join('')} <button class="sbc-link" data-open="${id}">${open ? 'ocultar' : 'ver preços'}</button></div></td>
            <td class="sbc-num">${money(cost)}</td>
            <td class="sbc-num"><button class="sbc-link" data-exclude="${id}">remover</button></td></tr>`;
          if (open)
            items.forEach((c) => {
              const book = st.books[c.hash];
              const sell = book.sell[0] ? money(book.sell[0][0]) : 'sem venda';
              const order = book.buy[0] ? money(book.buy[0][0]) : 'sem ordem';
              const value =
                st.mode === 'order'
                  ? `<input type="text" data-price="${escapeHtml(c.hash)}" value="${(c.price / 100).toFixed(2).replace('.', ',')}" aria-label="Valor da ordem">`
                  : money(c.price);
              html += `<tr class="sbc-card"><td colspan="3">${escapeHtml(c.name)} x${c.need}: menor venda ${sell}, maior ordem ${order}</td><td class="sbc-num">${value}</td><td></td></tr>`;
            });
        });
        html += `</table><div class="sbc-foot"><b>Total: ${money(p.total)}</b>`;
        if (profile.balance) html += `<span class="sbc-muted">Saldo: ${escapeHtml(profile.balance)}</span>`;
        html += '<button class="sbc-main" data-act="buy">Abrir compra na Steam</button>';
        html += st.links
          .map((u, i) => `<a href="${escapeHtml(u)}" target="_blank">Parte ${i + 1} de ${st.links.length}</a>`)
          .join(' ');
        html += '</div>';
        const balance = parseMoney(profile.balance);
        if (profile.balance && balance !== null && balance < p.total)
          html += '<p class="sbc-warn">Seu saldo é menor que o total.</p>';
        if (st.mode === 'order')
          html += '<p class="sbc-muted">Ordem não garante a compra: ela espera alguém vender pelo seu valor. Se o valor for igual à menor venda, a compra tende a ser imediata.</p>';
      }
      if (p.missingSets > 0)
        html += `<p class="sbc-warn">Entre os jogos analisados, faltou opção para ${p.missingSets} set(s).</p>`;
      if (st.limit < incomplete.length)
        html += `<p class="sbc-muted">Mais baratos entre ${st.limit} de ${incomplete.length} insígnias incompletas, começando pelas que faltam menos cartas. <button class="sbc-link" data-act="more">Analisar mais ${Math.min(ANALYZE_STEP, incomplete.length - st.limit)}</button></p>`;
      if (st.noPrice.size)
        html += `<p class="sbc-muted">Com cartas sem preço ou não confirmadas no Mercado: ${escapeHtml([...st.noPrice].join(', '))}.</p>`;
      if (st.excluded.size)
        html += `<p class="sbc-muted">Você removeu ${st.excluded.size} jogo(s). <button class="sbc-link" data-act="restore">Trazer de volta</button></p>`;
      return html;
    }

    function render() {
      const off = st.busy ? 'disabled' : '';
      const seg = (name, legend, options) => `<fieldset><legend>${legend}</legend><div class="sbc-seg">${options
        .map(([value, current, text]) => `<label><input type="radio" name="${name}" value="${value}" ${current ? 'checked' : ''} ${off}><span>${text}</span></label>`)
        .join('')}</div></fieldset>`;
      const readyTotal = loaded().reduce((sum, b) => sum + readySets(b), 0);
      const toBuy = needed() - (st.useReady ? Math.min(readyTotal, needed()) : 0);
      const xp = Math.max(0, xpForLevel(st.target) - profile.xp).toLocaleString('pt-BR');
      root.innerHTML = `
        <div class="sbc-stats">
          <div class="sbc-stat"><span>Nível desejado</span><div class="sbc-step">
            <button data-act="down" aria-label="Diminuir nível" ${off}>-</button>
            <input type="number" data-act="target" aria-label="Nível desejado" min="${profile.level + 1}" max="${profile.level + 200}" value="${st.target}" ${off}>
            <button data-act="up" aria-label="Aumentar nível" ${off}>+</button></div></div>
          <div class="sbc-stat"><span>Faltam ${xp} XP </span><strong>${needed()} ${needed() === 1 ? 'set' : 'sets'}</strong></div>
          <div class="sbc-stat"><span>Você já tem</span><strong>${readyTotal} ${readyTotal === 1 ? 'pronto' : 'prontos'}</strong></div>
          <div class="sbc-stat"><span>A completar</span><strong>${toBuy} ${toBuy === 1 ? 'set' : 'sets'}</strong></div>
        </div>
        <div class="sbc-controls">
          ${seg('sbc_ready', 'Para fechar o nível', [['1', st.useReady, 'Usar meus sets prontos'], ['0', !st.useReady, 'Completar sets novos']])}
          ${seg('sbc_mode', 'Como comprar', [['now', st.mode === 'now', 'Pelo menor preço'], ['order', st.mode === 'order', 'Criar ordem']])}
          <span class="sbc-busy sbc-muted">${escapeHtml(st.busy)}</span>
          <button class="sbc-calc" data-act="calc" ${off || (toBuy === 0 ? 'disabled' : '')}>Calcular preços</button>
        </div>
        <div class="sbc-result">${st.error ? `<p class="sbc-warn">${escapeHtml(st.error)}</p>` : ''}${st.busy ? '' : resultHtml()}</div>`;
      markRows(rows, details, (d) => {
        const cost = newSetCost(d, 1, { books: st.books, mode: st.mode, overrides: st.overrides });
        return cost ? money(cost) : null;
      });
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

    root.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.act === 'target') {
        setTarget(parseInt(t.value, 10));
      } else if (t.name === 'sbc_ready') {
        st.useReady = t.value === '1';
        st.calculated = false;
      } else if (t.name === 'sbc_mode') st.mode = t.value;
      else if (t.dataset.price) {
        const cents = parseMoney(t.value);
        if (cents > 0) st.overrides[t.dataset.price] = cents;
        else delete st.overrides[t.dataset.price];
      }
      st.links = [];
      // Sair do campo clicando num botão: redesenhar agora engoliria o clique.
      if (pointerDown) redrawPending = true;
      else render();
    });

    root.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      const { act, open, exclude } = t.dataset;
      if (open) {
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
      else if (act === 'more') {
        st.limit += ANALYZE_STEP;
        calculate();
      } else if (act === 'buy') {
        const urls = buy(plan().picks);
        if (urls.length === 1) window.open(urls[0], '_blank');
        else {
          st.links = urls;
          render();
        }
      }
    });
    render();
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

  async function runMultibuy() {
    const token = new URLSearchParams(location.search).get('sbc');
    if (!token) return;
    const first = await waitForElement('input.market_multi_price');
    if (!first) return;
    await sleep(500);
    const result = fillMultibuy(document, GM_getValue('sbc_pending'), token);
    const note = document.createElement('div');
    note.style.cssText =
      'background:#16202d;border:1px solid #588a18;color:#c6d4df;padding:12px 16px;margin:12px 0;font-size:13px';
    note.textContent = !result
      ? 'Os valores calculados venceram. Volte ao painel de insígnias e abra a compra de novo.'
      : `Valores preenchidos em ${result.filled} de ${result.total} cartas. Confira quantidades, preços e total antes de confirmar.`;
    const table = first.closest('table, form') || first.parentElement;
    table.before(note);
  }

  // ─── Início ───────────────────────────────────────────────────────────────

  async function loadAllRows() {
    const rows = parseBadgeRows(document);
    const current =
      parseInt(document.querySelector('.profile_paging .page_current')?.textContent, 10) || 1;
    const others = [];
    for (let p = 1; p <= lastPage(document); p++) if (p !== current) others.push(p);
    let failed = 0;
    const pages = await runBatches(others, async (p) => {
      const url = new URL(location.href);
      url.searchParams.set('p', String(p));
      return parseBadgeRows(await fetchDoc(url.href));
    });
    pages.forEach((page) => (page ? rows.push(...page) : (failed += 1)));
    return { rows: [...new Map(rows.map((r) => [r.id, r])).values()], failed };
  }

  async function runCounter() {
    if (!(await waitForElement('.badge_row'))) return;
    renderBadge(0, [], 'loading');
    const details = new Map();
    let rows = parseBadgeRows(document);
    let unverified = 0;
    try {
      const all = await loadAllRows();
      rows = all.rows;
      unverified += all.failed;
    } catch {
      unverified += 1;
    }
    const ready = rows.filter((r) => r.ready);
    try {
      await runBatches(ready, async (r) => {
        const d = parseBadgePage(await fetchDoc(r.pageUrl), r.pageUrl, r.name);
        if (d) details.set(d.id, d);
      });
    } catch {
      // Consulta limitada: o que faltou aparece como não verificado.
    }
    unverified += ready.filter((r) => !details.has(r.id)).length;

    const complete = [...details.values()].filter((d) => d.sets > 0);
    if (isOwnProfile())
      createPanel({ rows, details, onDetail: (d) => details.set(d.id, d) });
    renderBadge(complete.reduce((sum, d) => sum + d.sets, 0), complete, 'done', unverified);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      xpForLevel, setsForLevel, readySets, maxNewSets, cardsForNewSets, toBook, buyNowPrice,
      orderPrice, unitPrice, newSetCost, planSets, parseMoney, formatLike, buildMultibuyUrls,
      isExpectedCard, parseLevel, parseBadgePage, parseBadgeRows, lastPage, fillMultibuy, scriptJson,
    };
  } else if (location.pathname.startsWith('/market/multibuy')) runMultibuy();
  else runCounter();
})();
