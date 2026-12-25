// Pure pull planner logic for Gacha Radar (browser global `Planner` and Node tests).
(function (root) {
  'use strict';

  const DEFAULT_HARD_PITY = {gi: 90, hsr: 90, zzz: 90, ww: 80};
  const DEFAULT_CURRENCIES = ['Primogem', 'Polychrome', 'Astrite', 'Stellar Jade'];
  const DEFAULT_TICKETS = ['Intertwined Fate', 'Star Rail Special Pass', 'Encrypted Master Tape', 'Radiant Tide'];
  const DEFAULT_STANDARD_TICKETS = ['Acquaint Fate', 'Star Rail Pass', 'Master Tape', 'Lustrous Tide'];
  const PULL_COST = 160;
  const DAY_MS = 864e5;
  const VN_MS = 7 * 36e5;

  const escRe = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const toDate = v => {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v) ? null : v;
    const d = new Date(v);
    return isNaN(d) ? null : d;
  };
  const num = v => {
    const n = Number(String(v).replace(/[.,]/g, ''));
    return Number.isFinite(n) ? n : 0;
  };

  // Shared helper for next endgame round: 28-31 day modes advance by calendar month in Vietnam time
  // (a round that ends on the 1st at 02:59 is still the last day of the month in UTC).
  function nextEndgameDate(d, every) {
    const dt = toDate(d);
    if (!dt || !(every > 0)) return null;
    if (every >= 28 && every <= 31) {
      const v = new Date(+dt + VN_MS), y = v.getUTCFullYear(), m = v.getUTCMonth() + 1;
      const day = Math.min(v.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate());
      return new Date(Date.UTC(y, m, day, v.getUTCHours(), v.getUTCMinutes()) - VN_MS);
    }
    return new Date(+dt + every * DAY_MS);
  }

  function hardPityOf(game, income) {
    const v = income && income.games && income.games[game] && income.games[game].hardPity;
    if (Number.isFinite(v) && v > 0) return Math.floor(v);
    return DEFAULT_HARD_PITY[game] || 90;
  }

  function isFourStar(u) {
    return /4\s*★|4\s*star|a-rank/i.test(String((u && u.rarity) || ''));
  }

  function idsOf(u) {
    if (!u) return [];
    return [u.id, ...(Array.isArray(u.ids) ? u.ids : [])].filter(Boolean);
  }

  function buildRewardMatcher(income) {
    const games = Object.values((income && income.games) || {});
    const currencies = new Set(DEFAULT_CURRENCIES);
    const limited = new Set(DEFAULT_TICKETS);
    const standard = new Set(DEFAULT_STANDARD_TICKETS);

    for (const g of games) {
      if (!g) continue;
      if (g.currency) currencies.add(g.currency);
      for (const t of (Array.isArray(g.tickets) ? g.tickets : [])) if (t) limited.add(t);
      for (const t of (Array.isArray(g.standardTickets) ? g.standardTickets : [])) if (t) standard.add(t);
    }

    const entries = [];
    for (const name of currencies) entries.push({name, type: 'currency'});
    for (const name of limited) entries.push({name, type: 'limited'});
    for (const name of standard) entries.push({name, type: 'standard'});

    // Match longer names first so e.g. "Encrypted Master Tape" beats "Master Tape"
    // and "Star Rail Special Pass" beats "Star Rail Pass".
    entries.sort((a, b) => b.name.length - a.name.length);
    const typeByLower = new Map(entries.map(e => [e.name.toLowerCase(), e.type]));
    const alt = entries.map(e => escRe(e.name) + '(?:e?s)?').join('|');
    const re = new RegExp(`(\\d[\\d.,]*)\\s*(${alt})(?![A-Za-z])|(${alt})\\s*[×x]\\s*(\\d[\\d.,]*)`, 'gi');
    return {re, typeByLower};
  }

  function stripPlural(raw, typeByLower) {
    const low = raw.toLowerCase();
    if (typeByLower.has(low)) return low;
    if (low.endsWith('es') && typeByLower.has(low.slice(0, -2))) return low.slice(0, -2);
    if (low.endsWith('s') && typeByLower.has(low.slice(0, -1))) return low.slice(0, -1);
    return low;
  }

  function parseReward(reward, income) {
    const text = String(reward || '');
    if (!text) return 0;
    const {re, typeByLower} = buildRewardMatcher(income);
    let total = 0;
    for (const m of text.matchAll(re)) {
      const amount = num(m[1] || m[4]);
      const name = stripPlural(m[2] || m[3] || '', typeByLower);
      const type = typeByLower.get(name);
      if (type === 'currency') total += amount;
      else if (type === 'limited') total += amount * PULL_COST;
      // type === 'standard' intentionally ignored (0)
    }
    return total;
  }

  function clampWallet(w, hardPity) {
    const hp = Number.isFinite(hardPity) && hardPity > 0 ? Math.floor(hardPity) : 90;
    const maxPity = Math.max(0, hp - 1);
    const rawPulls = Number(w && w.pulls);
    const rawPity = Number(w && w.pity);
    return {
      pulls: Number.isFinite(rawPulls) ? Math.max(0, Math.floor(rawPulls)) : 0,
      pity: Number.isFinite(rawPity) ? Math.max(0, Math.min(maxPity, Math.floor(rawPity))) : 0,
      guaranteed: !!(w && w.guaranteed)
    };
  }

  function migrateWallets(localState, upcoming, income) {
    const state = localState || {};
    const prevPulls = state.pulls && typeof state.pulls === 'object' ? state.pulls : {};
    const wallet = Object.assign({}, state.wallet && typeof state.wallet === 'object' ? state.wallet : {});
    let migrated = false;

    const games = new Set();
    for (const u of (upcoming || [])) if (u && u.game) games.add(u.game);

    for (const game of games) {
      if (wallet[game] && typeof wallet[game] === 'object') continue;
      let max = 0;
      let found = false;
      for (const u of (upcoming || [])) {
        if (!u || u.game !== game) continue;
        for (const id of idsOf(u)) {
          if (Object.prototype.hasOwnProperty.call(prevPulls, id) && prevPulls[id] !== undefined) {
            const val = Number(prevPulls[id]);
            if (Number.isFinite(val)) {
              if (!found || val > max) max = val;
              found = true;
            }
          }
        }
      }
      if (found) {
        wallet[game] = clampWallet({pulls: max, pity: 0, guaranteed: false}, hardPityOf(game, income));
        migrated = true;
      }
    }
    return {wallet, migrated};
  }

  function pullCosts(pity, guaranteed, hardPity) {
    const hp = Number.isFinite(hardPity) && hardPity > 0 ? Math.floor(hardPity) : 90;
    const p = Math.max(0, Math.min(Math.max(0, hp - 1), Math.floor(Number(pity) || 0)));
    return {
      oneFiveStar: Math.max(1, hp - p),
      sure: Math.max(1, (guaranteed ? hp : 2 * hp) - p)
    };
  }

  function incomeUntil(game, targetDate, ctx) {
    const inc = ctx && ctx.income && ctx.income.games && ctx.income.games[game];
    const target = toDate(targetDate);
    const now = toDate(ctx && ctx.now) || new Date();
    if (!inc || !target) return {parts: [], incomePulls: 0};

    const nowMs = +now;
    const targetMs = +target;
    const days = Math.max(0, (targetMs - nowMs) / DAY_MS);
    const sp = Object.assign({card: false, bp: false}, ctx.spend);
    const claimed = Array.isArray(ctx.claimed) ? ctx.claimed : [];
    const items = Array.isArray(ctx.items) ? ctx.items : [];
    const patchDays = (ctx.income && ctx.income.patchDays) || 42;

    const rawParts = [];
    rawParts.push(['Nhiệm vụ hằng ngày', (Number(inc.daily) || 0) * days]);
    if (sp.card && Array.isArray(inc.card)) rawParts.push([inc.card[0], (Number(inc.card[1]) || 0) * days]);
    if (sp.bp && Array.isArray(inc.bp)) rawParts.push([inc.bp[0], ((Number(inc.bp[1]) || 0) / patchDays) * days]);

    // Do not count events whose end is already past or whose start is after target date.
    let ev = 0;
    for (const i of items) {
      if (!i || i.game !== game || i.kind !== 'event' || !i.free) continue;
      const s = toDate(i.s || i.start);
      const e = toDate(i.e || i.end);
      if (!s || !e || +e <= nowMs || +s >= targetMs) continue;
      if (claimed.includes(i.id)) continue;
      ev += parseReward(i.reward, ctx.income);
    }
    rawParts.push(['Quà event chưa nhận', ev]);

    let eg = 0;
    for (const i of items) {
      if (!i || i.game !== game || i.kind !== 'endgame' || i.cycle) continue;
      const s = toDate(i.s || i.start);
      const e = toDate(i.e || i.end);
      if (!s || !e || +e <= nowMs || +s >= targetMs) continue;
      const r = parseReward(i.reward, ctx.income);
      if (!claimed.includes(i.id)) eg += r;
      if (i.every > 0) {
        let st = nextEndgameDate(e, i.every);
        for (let k = 0; st && +st < targetMs && k < 24; k++) {
          eg += r;
          st = nextEndgameDate(st, i.every);
        }
      }
    }
    rawParts.push(['Endgame (thưởng tối đa)', eg]);

    const parts = rawParts.map(([n, v]) => [n, v / PULL_COST]);
    const incomePulls = parts.reduce((sum, [, v]) => sum + v, 0);
    return {parts, incomePulls};
  }

  function prioRank(u, prioList) {
    if (!Array.isArray(prioList) || !prioList.length) return Infinity;
    for (const id of idsOf(u)) {
      const idx = prioList.indexOf(id);
      if (idx >= 0) return idx;
    }
    return Infinity;
  }

  // The wanted order: what the player set, then the others by date.
  function prioOrder(prioList, orderedIds) {
    const base = [];
    for (const id of (Array.isArray(prioList) ? prioList : [])) {
      if (orderedIds.includes(id) && !base.includes(id)) base.push(id);
    }
    for (const id of orderedIds) {
      if (!base.includes(id)) base.push(id);
    }
    return base;
  }

  function movePrio(prioList, orderedIds, targetId, dir) {
    const base = prioOrder(prioList, orderedIds);
    const idx = base.indexOf(targetId);
    const next = idx + dir;
    if (idx < 0 || next < 0 || next >= base.length) return base;
    const copy = base.slice();
    const tmp = copy[idx];
    copy[idx] = copy[next];
    copy[next] = tmp;
    return copy;
  }

  function planGame(game, chars, ctx) {
    const hp = hardPityOf(game, ctx && ctx.income);
    const wallet = clampWallet(ctx && ctx.wallet, hp);
    const hasIncome = !!(ctx && ctx.income && ctx.income.games && ctx.income.games[game]);
    const prioList = (ctx && Array.isArray(ctx.prio)) ? ctx.prio : [];

    const list = (Array.isArray(chars) ? chars : []).filter(u => u && (!u.game || u.game === game));
    const dated = list
      .map(u => ({u, d: toDate(u.d || u.date), pr: prioRank(u, prioList)}))
      .filter(x => x.d)
      .sort((a, b) => (+a.d - +b.d) || (a.pr - b.pr));
    // every dated character gets its own rank: what the player set, then by date
    const order = prioOrder(prioList.map(id => (dated.find(x => idsOf(x.u).includes(id)) || {u: {id}}).u.id), dated.filter(x => !isFourStar(x.u)).map(x => x.u.id));
    for (const x of dated) x.pr = order.includes(x.u.id) ? order.indexOf(x.u.id) : Infinity;
    const undated = list
      .filter(u => !toDate(u.d || u.date))
      .map(u => ({u, d: null, pr: prioRank(u, prioList)}));

    // Precompute income for each dated character.
    const incomeCache = dated.map(x => incomeUntil(game, x.d, ctx));

    const results = [];
    const byId = {};

    for (let i = 0; i < dated.length; i++) {
      const {u, d, pr} = dated[i];
      const incInfo = incomeCache[i];
      const grossTotal = wallet.pulls + incInfo.incomePulls;
      // set aside only for the earlier characters that are more wanted than this one
      let curPity = wallet.pity, curGuar = wallet.guaranteed, reservedSure = 0;
      if (!isFourStar(u)) for (let k = 0; k < i; k++) {
        if (isFourStar(dated[k].u) || !(dated[k].pr < pr)) continue;
        reservedSure += pullCosts(curPity, curGuar, hp).sure;
        curPity = 0;
        curGuar = false;
      }
      const available = Math.floor(Math.max(0, grossTotal - reservedSure));
      const approx = !!u.dateApprox;

      if (isFourStar(u)) {
        const res = {
          id: u.id,
          u,
          d,
          approx,
          dated: true,
          fourStar: true,
          hasIncome,
          have: wallet.pulls,
          parts: incInfo.parts,
          incomePulls: incInfo.incomePulls,
          total: Math.floor(grossTotal),
          available,
          reservedBefore: reservedSure,
          costOne: null,
          costSure: null,
          status: 'four_star',
          label: '4★: không có mốc chắc chắn',
          canSpend: null,
          hurtTarget: null
        };
        results.push(res);
        for (const id of idsOf(u)) byId[id] = res;
        continue;
      }

      const startPity = curPity;
      const startGuar = curGuar;
      const costs = pullCosts(startPity, startGuar, hp);
      let status = 'short';
      let label = `Thiếu ${costs.oneFiveStar - available} lượt`;
      if (available >= costs.sure) {
        status = 'sure';
        label = 'Đủ chắc chắn';
      } else if (available >= costs.oneFiveStar) {
        status = 'one';
        label = 'Đủ 1 lần ra 5★';
      }

      // Compute safe spending cap if a later dated 5★ character has higher priority.
      let canSpend = null;
      let hurtTarget = null, hurtPr = Infinity;
      for (let j = i + 1; j < dated.length; j++) {
        const later = dated[j];
        if (isFourStar(later.u)) continue;
        if (!(later.pr < pr)) continue; // only later characters strictly more wanted
        // Sum sure cost of higher-priority 5★ characters up to and including `later` (starting from wallet).
        let simPity = wallet.pity;
        let simGuar = wallet.guaranteed;
        let needed = 0;
        for (let k = 0; k <= j; k++) {
          const cand = dated[k];
          if (isFourStar(cand.u)) continue;
          // pulls spent on this one may end with a 5★ on the very last pull: pity 0, no guarantee left
          if (k === i) {
            simPity = 0;
            simGuar = false;
          } else if (cand.pr <= later.pr) {
            needed += pullCosts(simPity, simGuar, hp).sure;
            simPity = 0;
            simGuar = false;
          }
        }
        const spare = Math.floor(Math.max(0, (wallet.pulls + incomeCache[j].incomePulls) - needed));
        const cap = Math.min(available, spare);
        if (canSpend === null || cap < canSpend || (cap === canSpend && later.pr < hurtPr)) {
          canSpend = cap;
          hurtTarget = later.u;
          hurtPr = later.pr;
        }
      }

      const res = {
        id: u.id,
        u,
        d,
        approx,
        dated: true,
        fourStar: false,
        hasIncome,
        have: wallet.pulls,
        parts: incInfo.parts,
        incomePulls: incInfo.incomePulls,
        total: Math.floor(grossTotal),
        available,
        reservedBefore: reservedSure,
        startPity,
        startGuar,
        costOne: costs.oneFiveStar,
        costSure: costs.sure,
        hardPity: hp,
        status,
        label,
        canSpend,
        hurtTarget
      };

      results.push(res);
      for (const id of idsOf(u)) byId[id] = res;
    }

    for (const {u} of undated) {
      const res = {
        id: u.id,
        u,
        d: null,
        approx: !!u.dateApprox,
        dated: false,
        fourStar: isFourStar(u),
        hasIncome,
        have: wallet.pulls,
        parts: [],
        incomePulls: 0,
        total: null,
        available: null,
        reservedBefore: null,
        costOne: null,
        costSure: null,
        status: 'no_date',
        label: 'Chưa có ngày ra',
        canSpend: null,
        hurtTarget: null
      };
      results.push(res);
      for (const id of idsOf(u)) byId[id] = res;
    }

    return {game, wallet, hardPity: hp, results, byId};
  }

  root.Planner = {
    nextEndgameDate,
    hardPityOf,
    isFourStar,
    parseReward,
    clampWallet,
    migrateWallets,
    pullCosts,
    incomeUntil,
    prioOrder,
    movePrio,
    planGame
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
