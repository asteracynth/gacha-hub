import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const themesCss = fs.readFileSync('web/themes.css', 'utf8');
const indexHtml = fs.readFileSync('web/index.html', 'utf8');
const swJs = fs.readFileSync('web/sw.js', 'utf8');

function hexToRgb(hex) {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  return [
    parseInt(v.slice(0, 2), 16),
    parseInt(v.slice(2, 4), 16),
    parseInt(v.slice(4, 6), 16)
  ];
}

function luminance(hex) {
  const [r, g, b] = hexToRgb(hex).map(c => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const l1 = luminance(a);
  const l2 = luminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function parseSkinVars(css, skin) {
  const re = new RegExp(`:root\\[data-skin="${skin}"\\]\\s*\\{([^}]*)\\}`);
  const m = css.match(re);
  assert.ok(m, `Missing :root[data-skin="${skin}"] variable block`);
  const body = m[1];
  const vars = {};
  for (const dm of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    const name = dm[1];
    const val = dm[2].trim();
    const ld = val.match(/^light-dark\(\s*(#[0-9a-fA-F]{3,6})\s*,\s*(#[0-9a-fA-F]{3,6})\s*\)$/);
    if (ld) vars[name] = { light: ld[1], dark: ld[2] };
    else if (/^#[0-9a-fA-F]{3,6}$/.test(val)) vars[name] = { light: val, dark: val };
  }
  return vars;
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

function extractSelectors(css) {
  const clean = stripComments(css);
  const selectors = [];
  let i = 0;
  let depth = 0;
  let buf = '';
  const stack = [];
  while (i < clean.length) {
    const ch = clean[i];
    if (ch === '{') {
      const head = buf.trim();
      buf = '';
      const inKeyframes = stack.includes('kf');
      if (head.startsWith('@keyframes') || head.startsWith('@-webkit-keyframes')) {
        stack.push('kf');
      } else if (head.startsWith('@media') || head.startsWith('@supports')) {
        stack.push('at');
      } else {
        stack.push('rule');
        if (!inKeyframes && head) {
          for (const s of head.split(',')) {
            const t = s.trim();
            if (t) selectors.push(t);
          }
        }
      }
      depth++;
    } else if (ch === '}') {
      stack.pop();
      depth = Math.max(0, depth - 1);
      buf = '';
    } else {
      buf += ch;
    }
    i++;
  }
  return selectors;
}

describe('web themes.css', () => {
  it('has no http(s) URLs in themes.css', () => {
    const withoutSvgNs = themesCss.replaceAll("xmlns='http://www.w3.org/2000/svg'", '');
    assert.doesNotMatch(withoutSvgNs, /https?:\/\//i);
  });

  it('scopes every selector under :root[data-skin="garden"] or :root[data-skin="farm"]', () => {
    const selectors = extractSelectors(themesCss);
    assert.ok(selectors.length > 0, 'Expected selectors in themes.css');
    for (const sel of selectors) {
      assert.match(
        sel,
        /^:root\[data-skin="(garden|farm)"\]/,
        `Unscoped selector found: ${sel}`
      );
    }
  });

  it('meets WCAG AA 4.5:1 contrast for both skins in light and dark modes', () => {
    const report = [];
    for (const skin of ['garden', 'farm']) {
      const v = parseSkinVars(themesCss, skin);
      const linkVar = skin === 'garden' ? '--g-link' : '--f-link';
      for (const mode of ['light', 'dark']) {
        const pairs = [
          ['--ink/--bg', v['--ink'][mode], v['--bg'][mode]],
          ['--ink/--card', v['--ink'][mode], v['--card'][mode]],
          ['--mut/--card', v['--mut'][mode], v['--card'][mode]],
          ['--mut/--bg', v['--mut'][mode], v['--bg'][mode]],
          ['--pilltx/--pill', v['--pilltx'][mode], v['--pill'][mode]],
          ['--ok/--bg', v['--ok'][mode], v['--bg'][mode]],
          ['--ok/--card', v['--ok'][mode], v['--card'][mode]],
          ['--ok/--okbg', v['--ok'][mode], v['--okbg'][mode]],
          ['--warn/--bg', v['--warn'][mode], v['--bg'][mode]],
          ['--warn/--card', v['--warn'][mode], v['--card'][mode]],
          ['link/--card', v[linkVar][mode], v['--card'][mode]],
          ['link/--bg', v[linkVar][mode], v['--bg'][mode]],
          ['#FFF/--teal', '#FFFFFF', v['--teal'][mode]]
        ];
        for (const [label, fg, bg] of pairs) {
          const ratio = contrast(fg, bg);
          report.push(`${skin}/${mode} ${label}: ${ratio.toFixed(2)}:1 (${fg} on ${bg})`);
          assert.ok(
            ratio >= 4.5,
            `${skin} (${mode}) ${label} contrast ${ratio.toFixed(2)}:1 < 4.5:1 (${fg} on ${bg})`
          );
        }
      }
    }
    console.log(report.join('\n'));
    assert.ok(report.length === 52);
  });

  it('lists themes.css after styles.css in index.html and in sw.js SHELL', () => {
    const sIdx = indexHtml.indexOf('href="styles.css"');
    const tIdx = indexHtml.indexOf('href="themes.css"');
    assert.ok(sIdx > 0 && tIdx > sIdx, 'themes.css must follow styles.css');
    assert.match(swJs, /'themes\.css'/);
  });

  it('inline head script accepts only known skin names and updates theme-color', () => {
    const m = indexHtml.match(/<head>[\s\S]*?<script>([\s\S]*?)<\/script>[\s\S]*?<\/head>/);
    assert.ok(m, 'Inline head script missing');
    const code = m[1];

    function runWith(stored) {
      let attr = null;
      const metas = { light: { content: '#F1EEF8' }, dark: { content: '#17152A' } };
      const sandbox = {
        localStorage: {
          getItem(k) {
            if (k !== 'gacha-radar') return null;
            if (stored === 'THROW') throw new Error('blocked');
            return stored;
          }
        },
        document: {
          documentElement: {
            setAttribute(k, v) { if (k === 'data-skin') attr = v; }
          },
          querySelector(q) {
            if (q.includes('light')) return metas.light;
            if (q.includes('dark')) return metas.dark;
            return null;
          }
        }
      };
      vm.runInNewContext(code, sandbox);
      return { attr, metas };
    }

    assert.equal(runWith(null).attr, null);
    assert.equal(runWith('THROW').attr, null);
    assert.equal(runWith('not-json').attr, null);
    assert.equal(runWith(JSON.stringify({ skin: 'default' })).attr, null);
    assert.equal(runWith(JSON.stringify({ skin: 'evil"><script>' })).attr, null);
    assert.equal(runWith(JSON.stringify({ skin: '__proto__' })).attr, null);

    const g = runWith(JSON.stringify({ skin: 'garden' }));
    assert.equal(g.attr, 'garden');
    assert.equal(g.metas.light.content, '#FFF1F4');
    assert.equal(g.metas.dark.content, '#1B1422');

    const f = runWith(JSON.stringify({ skin: 'farm' }));
    assert.equal(f.attr, 'farm');
    assert.equal(f.metas.light.content, '#DDF0FA');
    assert.equal(f.metas.dark.content, '#142236');
  });
});
