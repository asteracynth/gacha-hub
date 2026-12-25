// Pure RFC 5545 .ics calendar generator for Gacha Radar (browser global `Ics` and Node tests).
(function (root) {
  'use strict';

  const HOUR_MS = 36e5;
  const DAY_MS = 864e5;
  const CRLF = '\r\n';
  const MAX_OCTETS = 75;
  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

  const toDate = v => {
    if (!v) return null;
    if (v instanceof Date) return isNaN(v) ? null : v;
    const d = new Date(v);
    return isNaN(d) ? null : d;
  };

  function utf8Len(ch) {
    if (encoder) return encoder.encode(ch).length;
    const cp = ch.codePointAt(0);
    if (cp <= 0x7F) return 1;
    if (cp <= 0x7FF) return 2;
    if (cp <= 0xFFFF) return 3;
    return 4;
  }

  function escapeText(value) {
    return String(value ?? '')
      .replace(/\\/g, '\\\\')
      .replace(/\r\n|\r|\n/g, '\\n')
      .replace(/;/g, '\\;')
      .replace(/,/g, '\\,');
  }

  function foldLine(line) {
    const str = String(line ?? '');
    const out = [];
    let cur = '';
    let curBytes = 0;
    let limit = MAX_OCTETS;

    for (const ch of str) {
      const len = utf8Len(ch);
      if (curBytes + len > limit && cur.length > 0) {
        out.push(cur);
        cur = ' ' + ch;
        curBytes = 1 + len;
        limit = MAX_OCTETS;
      } else {
        cur += ch;
        curBytes += len;
      }
    }
    if (cur.length > 0 || out.length === 0) out.push(cur);
    return out.join(CRLF);
  }

  function formatUtc(d) {
    const dt = toDate(d) || new Date();
    const pad = n => String(n).padStart(2, '0');
    return (
      dt.getUTCFullYear() +
      pad(dt.getUTCMonth() + 1) +
      pad(dt.getUTCDate()) +
      'T' +
      pad(dt.getUTCHours()) +
      pad(dt.getUTCMinutes()) +
      pad(dt.getUTCSeconds()) +
      'Z'
    );
  }

  function sanitizeUid(id) {
    return String(id || 'item').replace(/[^A-Za-z0-9._~-]/g, '-');
  }

  // only the date that is written counts: banners and livestreams use the start, the others the end
  function isEstimated(item) {
    return !!(item && (item.predicted || (item.kind === 'banner' || item.kind === 'livestream' ? item.approxStart : item.approxEnd)));
  }

  function itemName(item, bannerTypes) {
    if (item.kind === 'banner') {
      if (Array.isArray(item.featured) && item.featured.length) return item.featured.join(' & ');
      if (item.weapon) {
        return (item.bannerType === 'lightcone' ? 'Nón ánh sáng ' : 'Vũ khí ') + item.weapon;
      }
      const bt = bannerTypes && bannerTypes[item.bannerType];
      return bt ? `${bt}: ${item.title}` : item.title;
    }
    return item.title || '';
  }

  function buildCalendar(items, opts) {
    const options = opts || {};
    const games = options.games ? new Set(options.games) : null;
    const kinds = options.kinds ? new Set(options.kinds) : new Set(['banner', 'event', 'endgame', 'livestream']);
    const gameNames = options.gameNames || {};
    const bannerTypes = options.bannerTypes || {};
    const dtstamp = formatUtc(options.now || new Date());
    const nowMs = options.now ? +toDate(options.now) : -Infinity;

    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Gacha Radar//VN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:Gacha Radar'
    ];

    for (const i of (Array.isArray(items) ? items : [])) {
      if (!i || i.cycle) continue; // no synthetic repeating endgame rounds
      if (games && !games.has(i.game)) continue;
      if (!kinds.has(i.kind)) continue;

      const s = toDate(i.s || i.start);
      const e = toDate(i.e || i.end);
      if (!s || !e) continue;

      // For events, only include ones with rewards when exporting "Sự kiện có quà sắp hết hạn".
      if (i.kind === 'event' && !i.free && !i.reward) continue;

      const gName = gameNames[i.game] || i.game || '';
      const est = isEstimated(i) ? ' (dự kiến)' : '';
      const name = itemName(i, bannerTypes);
      const descParts = [];
      if (i.reward) descParts.push('Quà: ' + i.reward);
      if (i.summary) descParts.push(i.summary);
      if (i.url) descParts.push(i.url);
      const desc = descParts.join('\n');

      let dtStart, dtEnd, summary, withAlarm = false;
      if (i.kind === 'banner') {
        dtStart = s;
        dtEnd = new Date(+s + HOUR_MS);
        summary = `[${gName}] Banner: ${name}${est}`;
      } else if (i.kind === 'livestream') {
        dtStart = s;
        dtEnd = new Date(+s + HOUR_MS);
        summary = `[${gName}] Livestream: ${name}${est}`;
      } else if (i.kind === 'event' || i.kind === 'endgame') {
        dtStart = new Date(+e - DAY_MS);
        dtEnd = e;
        summary = `Sắp hết hạn: [${gName}] ${name}${est}`;
        withAlarm = true;
      } else {
        continue;
      }
      // a banner or livestream that has started needs no reminder
      if (!withAlarm && +dtStart < nowMs) continue;

      lines.push('BEGIN:VEVENT');
      lines.push(`UID:${sanitizeUid(i.id)}@gacha-radar`);
      lines.push(`DTSTAMP:${dtstamp}`);
      lines.push(`DTSTART:${formatUtc(dtStart)}`);
      lines.push(`DTEND:${formatUtc(dtEnd)}`);
      lines.push(`SUMMARY:${escapeText(summary)}`);
      if (desc) lines.push(`DESCRIPTION:${escapeText(desc)}`);
      if (withAlarm) {
        lines.push('BEGIN:VALARM');
        lines.push('ACTION:DISPLAY');
        lines.push('TRIGGER:-PT0M');
        lines.push(`DESCRIPTION:${escapeText(summary)}`);
        lines.push('END:VALARM');
      }
      lines.push('END:VEVENT');
    }

    lines.push('END:VCALENDAR');
    return lines.map(foldLine).join(CRLF) + CRLF;
  }

  root.Ics = {
    escapeText,
    foldLine,
    formatUtc,
    buildCalendar
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
