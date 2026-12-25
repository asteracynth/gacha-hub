import test from 'node:test';
import assert from 'node:assert/strict';
import '../../web/ics.js';

const {Ics} = globalThis;
const encoder = new TextEncoder();

test('escapeText escapes backslash, semicolon, comma, and newlines', () => {
  assert.equal(
    Ics.escapeText('A\\B; C, D\nE\r\nF'),
    'A\\\\B\\; C\\, D\\nE\\nF'
  );
});

test('foldLine folds UTF-8 lines at 75 octets without splitting Vietnamese text or emoji', () => {
  const input = 'SUMMARY:Sự kiện thử thách cực khó 🎮🔥 cho nhân vật mới với phần thưởng lớn tại Genshin Impact';
  const folded = Ics.foldLine(input);
  const parts = folded.split('\r\n');
  assert.ok(parts.length > 1);
  for (let i = 0; i < parts.length; i++) {
    const bytes = encoder.encode(parts[i]).length;
    assert.ok(bytes <= 75, `line ${i} exceeded 75 octets: ${bytes}`);
    if (i > 0) assert.ok(parts[i].startsWith(' '), 'continuation line must start with space');
  }
  // Unfolding must recover the exact original string (no broken surrogates or UTF-8 chars)
  const unfolded = parts.map((p, i) => (i === 0 ? p : p.slice(1))).join('');
  assert.equal(unfolded, input);
});

test('buildCalendar outputs valid RFC 5545 events, VALARM, (dự kiến), and skips synthetic cycle rounds', () => {
  const items = [
    {
      id: 'gi-banner-1',
      game: 'gi',
      kind: 'banner',
      featured: ['Furina'],
      start: '2026-06-10T03:00:00Z',
      end: '2026-07-01T10:00:00Z',
      predicted: true
    },
    {
      id: 'gi-event-1',
      game: 'gi',
      kind: 'event',
      title: 'Lễ hội mùa hè, có quà; hấp dẫn',
      free: true,
      reward: '420 Primogem',
      start: '2026-06-12T03:00:00Z',
      end: '2026-06-22T03:00:00Z',
      approxEnd: true
    },
    {
      id: 'gi-endgame-1',
      game: 'gi',
      kind: 'endgame',
      title: 'Spiral Abyss',
      reward: '800 Primogem',
      start: '2026-06-01T04:00:00Z',
      end: '2026-06-16T04:00:00Z'
    },
    {
      id: 'gi-endgame-1~2026-06-16',
      game: 'gi',
      kind: 'endgame',
      title: 'Spiral Abyss',
      cycle: true,
      start: '2026-06-16T04:00:00Z',
      end: '2026-07-16T04:00:00Z'
    },
    {
      id: 'hsr-live-1',
      game: 'hsr',
      kind: 'livestream',
      title: 'Bản 4.0',
      start: '2026-06-15T11:30:00Z',
      end: '2026-06-15T12:30:00Z'
    }
  ];

  const ics = Ics.buildCalendar(items, {
    games: ['gi', 'hsr'],
    kinds: ['banner', 'event', 'endgame', 'livestream'],
    now: new Date('2026-06-01T00:00:00Z'),
    gameNames: {gi: 'Genshin', hsr: 'Star Rail'}
  });

  assert.ok(ics.endsWith('\r\n'));
  const lines = ics.split('\r\n');
  for (const line of lines) {
    assert.ok(encoder.encode(line).length <= 75, `line too long: ${line}`);
  }
  const unfolded = ics.replace(/\r\n /g, '');
  assert.ok(unfolded.includes('BEGIN:VCALENDAR'));
  assert.ok(unfolded.includes('END:VCALENDAR'));
  assert.ok(unfolded.includes('UID:gi-banner-1@gacha-radar'));
  assert.ok(unfolded.includes('DTSTAMP:20260601T000000Z'));
  assert.ok(unfolded.includes('SUMMARY:[Genshin] Banner: Furina (dự kiến)'));
  assert.ok(unfolded.includes('SUMMARY:Sắp hết hạn: [Genshin] Lễ hội mùa hè\\, có quà\\; hấp dẫn (dự kiến)'));
  // Event starts 24h before end (2026-06-22 -> 2026-06-21)
  assert.ok(unfolded.includes('DTSTART:20260621T030000Z'));
  assert.ok(unfolded.includes('DTEND:20260622T030000Z'));
  assert.ok(unfolded.includes('BEGIN:VALARM'));
  // Synthetic cycle round skipped
  assert.ok(!unfolded.includes('gi-endgame-1~2026-06-16'));
  // Livestream included at start time
  assert.ok(unfolded.includes('DTSTART:20260615T113000Z'));
  assert.ok(unfolded.includes('SUMMARY:[Star Rail] Livestream: Bản 4.0'));
});

test('only the date written in the calendar decides "(dự kiến)"', () => {
  const base = { game: 'gi', free: true, reward: 'Primogem ×60', start: '2026-12-20T09:00:00+07:00', end: '2027-01-05T03:00:00+07:00' };
  const title = i => globalThis.Ics.buildCalendar([i], {}).replace(/\r\n /g, '');
  assert.doesNotMatch(title({ ...base, id: 'a', kind: 'event', title: 'A', approxStart: true }), /dự kiến/);
  assert.match(title({ ...base, id: 'b', kind: 'event', title: 'B', approxEnd: true }), /dự kiến/);
  assert.match(title({ ...base, id: 'c', kind: 'banner', title: 'C', approxStart: true }), /dự kiến/);
});
