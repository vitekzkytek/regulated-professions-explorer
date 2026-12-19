{
// ---------- helpers ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
const norm = s => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const fmtY = v => v == null ? '–' : (Math.round(v * 100) / 100).toString().replace(/\.0+$/, '') + ' y';
const pct = (a, b) => b ? Math.round(100 * a / b) + '%' : '–';
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const hs = s => s.replace(/_/g, '-');            // slug -> hash fragment
const sh = s => s.replace(/-/g, '_');            // hash fragment -> slug

const TYPE = {la: 'Licence (automatic)', ld: 'Licence (discretionary)', ce: 'Certification', re: 'Registration', un: 'Unregulated', na: 'Not classified'};
const TYPE_SHORT = {la: 'Licence', ld: 'Licence (discr.)', ce: 'Certification', re: 'Registration', un: 'Unregulated', na: 'n/a'};
const ENT = {i: 'individual', b: 'business', '': ''};
const EDU_FULL = {primary: 'Primary', lower_secondary: 'Lower secondary', upper_secondary_general: 'Upper secondary (general)',
  upper_secondary_vocational: 'Upper secondary (vocational)', post_secondary_non_tertiary: 'Post-secondary non-tertiary',
  short_cycle_tertiary: 'Short-cycle tertiary', bachelor: 'Bachelor', master: 'Master', doctorate: 'Doctorate'};
const EDU_ABBR = {primary: 'Prim', lower_secondary: 'LSec', upper_secondary_general: 'Sec', upper_secondary_vocational: 'VocSec',
  post_secondary_non_tertiary: 'PostSec', short_cycle_tertiary: 'ShortTert', bachelor: 'BA', master: 'MA', doctorate: 'PhD'};
const OTHER = {criminal_record_check: 'Criminal record check', health_certificate: 'Health certificate', no_bankruptcy: 'No bankruptcy',
  no_disciplinary_action: 'No disciplinary record', financial_capacity: 'Financial capacity', liability_insurance: 'Liability insurance',
  language_exam: 'Language exam', oath: 'Oath', continuing_education: 'Continuing education', citizenship: 'Citizenship'};

let S = null;                       // summary.json
const cache = {prof: {}, rep: {}};
let SEARCH = null, searchLoading = null;
const st = {metric: 's', cols: 'all', rowsort: 'metric', colsort: 'metric', hl: '', bref: '', bcols: 'all', bsort: 'med',
  tprof: 'accounting_and_tax_advisory', tcols: 'all', treg: 'lic', tsort: 'az', thl: '', q: '', hits: null, regime: 0, sort: 'barrier'};
const SAVED = ['metric', 'cols', 'rowsort', 'colsort', 'hl', 'bref', 'bcols', 'bsort', 'tprof', 'tcols', 'treg', 'tsort', 'thl'];   // remembered between visits

async function getJSON(url, onProgress) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(url + ': ' + r.status);
  if (!onProgress || !r.body) return r.json();
  const rd = r.body.getReader(), parts = []; let n = 0;
  for (;;) { const {done, value} = await rd.read(); if (done) break; parts.push(value); n += value.length; onProgress(n); }
  const buf = new Uint8Array(n); let o = 0; for (const p of parts) { buf.set(p, o); o += p.length; }
  return JSON.parse(new TextDecoder().decode(buf));
}
const mb = n => (n / 1e6).toFixed(1) + ' MB';
const loadProf = slug => cache.prof[slug] ??= getJSON('data/prof/' + slug + '.json');
const loadRep = slug => cache.rep[slug] ??= getJSON('data/reports/' + slug + '.json');

// ---------- colour ----------
// One hue per metric so a switch is visible at a glance. Continuous measures get a continuous ramp
// (square-root scale: most values sit near zero), ordered categories get evenly spaced steps of one hue,
// the comparison gets a blue–grey–red diverging scale. Ramps are interpolated in OKLab between a light
// and a dark end; in dark mode the anchors flip so that "more" is always the stronger contrast.
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
const lin = c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
const unlin = c => c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
function toLab(h) {
  const [r, g, b] = [1, 3, 5].map(i => lin(parseInt(h.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b),
    s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
}
function fromLab(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s];
  return '#' + rgb.map(c => Math.round(Math.min(1, Math.max(0, unlin(Math.max(0, c)))) * 255).toString(16).padStart(2, '0')).join('');
}
const labCache = new Map();
function mix(a, b, t) {
  const k = a + b + t.toFixed(3); if (labCache.has(k)) return labCache.get(k);
  const A = toLab(a), B = toLab(b), c = fromLab(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
  labCache.set(k, c); return c;
}
const RAMP = {                                                    // light end, saturated middle, dark end (dark mode: flipped)
  blue:    {light: ['#cce3fd', '#257de0', '#0e3d7e'], dark: ['#182a40', '#338ced', '#cce3fd']},
  violet:  {light: ['#e7e2fc', '#6a4ce2', '#291673'], dark: ['#211b3f', '#7c66e8', '#ddd6fb']},
  teal:    {light: ['#cdf1e8', '#00a383', '#00453a'], dark: ['#0f302a', '#00a888', '#c4efe4']},
  orange:  {light: ['#fde2d2', '#f47230', '#7a2c07'], dark: ['#3a1e10', '#e76624', '#fcd9c4']},
  magenta: {light: ['#fbe0ec', '#de5a93', '#7d1747'], dark: ['#3a1628', '#e24d8b', '#f9d2e3']},
  ochre:   {light: ['#fbeecf', '#e09a00', '#6b4700'], dark: ['#33270b', '#d28e05', '#f8e2a8']},
  green:   {light: ['#d7f0db', '#1f9a33', '#0a4f15'], dark: ['#122d17', '#0aac23', '#c9efd0']},
  red:     {light: ['#fde0e0', '#ec4647', '#8c1819'], dark: ['#3d1617', '#eb6263', '#fbd3d3']},
};
const ramp = (h, t) => {
  const [a, m, b] = RAMP[h][isDark() ? 'dark' : 'light'], u = Math.max(0, Math.min(1, t));
  return u < 0.5 ? mix(a, m, u * 2) : mix(m, b, (u - 0.5) * 2);
};
const T0 = 0.12;                                                   // continuous ramps start at a visible tint
const sqt = (v, max) => Math.sqrt(Math.max(0, Math.min(v, max)) / max);
const cont = (h, v, max) => ramp(h, T0 + (1 - T0) * sqt(v, max));
const contLin = (h, v, lo, hi) => ramp(h, T0 + (1 - T0) * Math.max(0, Math.min(1, (v - lo) / (hi - lo))));
const ord = (h, i, n) => ramp(h, 0.3 + 0.7 * i / (n - 1));                 // light end clears 2:1 on the surface
// legend pieces
const sw = (bg, label, cls = '') => `<span class="k"><span class="sw ${cls}"${bg ? ` style="background:${bg}"` : ''}></span>${esc(label)}</span>`;
function grad(colorAt, max, ticks, unit, lo = 0, linear = false) {
  // sample the colour at evenly spaced legend positions, inverting the axis, so each tick sits on its own colour
  const valAt = q => linear ? lo + (max - lo) * q : lo < 0 ? Math.sign(2 * q - 1) * max * (2 * q - 1) ** 2 : max * q * q;
  const stops = Array.from({length: 17}, (_, i) => colorAt(valAt(i / 16)));
  const pos = v => linear ? 100 * (v - lo) / (max - lo) : lo < 0 ? 50 + 50 * Math.sign(v) * Math.sqrt(Math.abs(v) / max) : 100 * sqt(v, max);
  return `<span class="k gradk"><span class="grad" style="background:linear-gradient(90deg,${stops.join(',')})">${ticks.map(v =>
    `<span class="tick" style="left:${pos(v)}%">${v === max && unit !== '' && !linear ? '≥ ' : ''}${v > 0 && lo < 0 ? '+' : ''}${v}</span>`).join('')}</span><span class="gu">${esc(unit)}</span></span>`;
}

// one line on how the pair's barrier was formed: over how many licensed regimes, the range, closed regimes
function barrierNote(r) {
  const parts = [];
  if (r.bn) parts.push(`median over ${r.bn} licensed regime${r.bn > 1 ? 's' : ''}` + (r.bn > 1 ? ` (range ${fmtY(r.bmin)}–${fmtY(r.bmax)})` : ''));
  if (r.bc) parts.push(`${r.bc} licensed regime${r.bc > 1 ? 's' : ''} closed to newcomers`);
  return parts.length ? `<div class="v">Barrier: ${esc(parts.join('; '))}</div>` : '';
}
const OPEN_LABEL = {open: 'Open', chained: 'Open via another licence', closed: 'Closed to newcomers'};

// ---------- metrics ----------
const LICd = r => r.s >= 2;                                       // pair has at least one licensed regime
const nLic = rec => rec.r.filter(r => r[1] === 'la' || r[1] === 'ld').length;
const NOLIC = {cls: 'nl'}, NOTC = {cls: 'na'};
const STATUS = ['Unregulated regimes only', 'Registration or certification, no licence', 'Licensed and unregulated regimes', 'Licensed regimes only'];
// status: two steps of blue for licensed (only / mixed), orange for registration or certification, an empty outline for unregulated only
const STATUS_COL = s => s === 3 ? ramp('blue', 0.95) : s === 2 ? ramp('blue', 0.4) : ramp('orange', 0.5);
const M = {
  s: {label: 'Regulation status', col: r => r.s ? {bg: STATUS_COL(r.s)} : NOLIC, num: r => r.s, val: r => STATUS[r.s],
      legend: () => [3, 2, 1].map(i => sw(STATUS_COL(i), STATUS[i])).join('') + sw(null, STATUS[0], 'nl'),
      sum: rs => pct(rs.filter(LICd).length, rs.length), sumLabel: 'share with a licensed regime'},
  b: {label: 'Entry barrier (years)', col: r => !LICd(r) ? NOLIC : r.b == null ? NOTC : {bg: cont('violet', r.b, 12)},
      num: r => !LICd(r) ? -1 : r.b, val: r => !LICd(r) ? 'No licensed regime' : r.b == null ? 'Not computable' : fmtY(r.b),
      legend: () => grad(v => cont('violet', v, 12), 12, [0, 1, 3, 6, 12], 'years') + sw(null, 'Not computable', 'na') + sw(null, 'No licensed regime', 'nl'),
      sum: rs => { const m = median(rs.filter(r => LICd(r) && r.b != null).map(r => r.b)); return m == null ? '–' : fmtY(m); }, sumLabel: 'median barrier where licensed'},
  ex: {label: 'Any professional exam', col: r => !LICd(r) ? NOLIC : r.ex == null ? NOTC : {bg: ramp('magenta', r.ex ? 0.85 : 0.2)},
      num: r => !LICd(r) ? -1 : r.ex, val: r => !LICd(r) ? 'No licensed regime' : r.ex == null ? 'No track recorded' : r.ex ? 'At least one track requires a professional exam' : 'No track requires a professional exam',
      legend: () => sw(ramp('magenta', 0.85), 'At least one track') + sw(ramp('magenta', 0.2), 'No track') + sw(null, 'No track recorded', 'na') + sw(null, 'No licensed regime', 'nl'),
      sum: rs => pct(rs.filter(r => LICd(r) && r.ex === 1).length, rs.length), sumLabel: 'share where some route has a professional exam'},
  ch: {label: 'Any chamber membership', col: r => r.ch == null ? NOLIC : {bg: ramp('ochre', r.ch ? 0.85 : 0.2)}, num: r => r.ch ?? -1,
      val: r => r.ch == null ? 'No licensed regime' : r.ch ? 'Required for a licensed regime' : 'Not required',
      legend: () => sw(ramp('ochre', 0.85), 'Required') + sw(ramp('ochre', 0.2), 'Not required') + sw(null, 'No licensed regime', 'nl'),
      sum: rs => pct(rs.filter(r => r.ch === 1).length, rs.length), sumLabel: 'share with compulsory chamber membership'},
  t: {label: 'Any protected title', col: r => ({bg: ramp('green', r.t ? 0.8 : 0.15)}), num: r => r.t, val: r => r.t ? 'A regime protects the title' : 'No protected title',
      legend: () => sw(ramp('green', 0.8), 'Protected title') + sw(ramp('green', 0.15), 'None'),
      sum: rs => pct(rs.filter(r => r.t).length, rs.length), sumLabel: 'share with a protected title'},
  n: {label: 'Licensed regimes', col: r => { const n = nLic(r); return n === 0 ? NOLIC : {bg: contLin('teal', n, 1, 7)}; }, num: r => nLic(r),
      val: r => { const n = nLic(r); return n + (n === 1 ? ' licensed regime' : ' licensed regimes'); },
      legend: () => grad(v => contLin('teal', v, 1, 7), 7, [1, 2, 3, 4, 5, 6, 7], 'licensed regimes', 1, true) + sw(null, 'None', 'nl'),
      sum: rs => (rs.reduce((a, r) => a + nLic(r), 0) / (rs.length || 1)).toFixed(1), sumLabel: 'mean number of licensed regimes'},
};
const numOf = r => M[st.metric].num(r);

// ---------- overview ----------
const COLS = {all: () => true, eu: c => c.eu, oecd: c => c.oecd, us: c => c.us};
function visibleCols(k = st.cols) {
  return S.ctrys.map((c, i) => ({...c, i})).filter(COLS[k] || COLS.all);
}
function orderRows(cols) {
  const rows = S.profs.map((p, i) => ({...p, i}));
  if (st.rowsort === 'az') rows.sort((a, b) => a.short.localeCompare(b.short));
  else if (st.rowsort === 'metric') {
    const mean = p => { const v = cols.map(c => numOf(S.pairs[p.i * S.ctrys.length + c.i])).filter(v => v != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : -9; };
    rows.forEach(r => r._m = mean(r)); rows.sort((a, b) => b._m - a._m || a.i - b.i);
  }
  return rows;
}
function orderCols(cols) {
  if (st.colsort === 'az') return cols.sort((a, b) => a.name.localeCompare(b.name));
  const mean = c => { const v = S.profs.map((p, pi) => numOf(S.pairs[pi * S.ctrys.length + c.i])).filter(v => v != null); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : -9; };
  cols.forEach(c => c._m = mean(c)); return cols.sort((a, b) => b._m - a._m || a.name.localeCompare(b.name));
}
function renderOverview() {
  const m = M[st.metric];
  $('#legend').innerHTML = m.legend();
  $('#hint').textContent = `Right-hand column and bottom row: ${m.sumLabel}. Hover a cell for a summary, click it for the full record; click a name to see one profession or one jurisdiction.`;
  const cols = orderCols(visibleCols()), rows = orderRows(cols), NC = S.ctrys.length;
  const mx = $('#matrix');
  mx.style.setProperty('--nc', cols.length);
  const hit = st.hits;
  let h = '<div></div>' + cols.map(c => `<a class="ch${c.slug === st.hl ? ' on' : ''}" href="#ctry-${hs(c.slug)}" title="${esc(c.name)}"><span>${esc(c.name)}</span></a>`).join('') + '<div></div>';
  for (const p of rows) {
    h += `<a class="rl${hit && rowHasHit(p.i) ? ' on' : ''}" href="#prof-${hs(p.slug)}" title="${esc(p.name)}">${esc(p.short)}</a>`;
    for (const c of cols) {
      const idx = p.i * NC + c.i, r = S.pairs[idx];
      const col = m.col(r);
      let cl = 'cell' + (col.cls ? ' ' + col.cls : '');
      if (c.slug === st.hl) cl += ' hl';
      if (hit) cl += hit.has(idx) ? ' hit' : ' dim';
      h += `<div class="${cl}" data-i="${idx}"${col.bg ? ` style="background:${col.bg}"` : ''}></div>`;
    }
    h += `<div class="rs">${esc(m.sum(cols.map(c => S.pairs[p.i * NC + c.i])))}</div>`;
  }
  h += `<div class="sh">All professions</div>` + cols.map(c => `<div class="cs">${esc(m.sum(S.profs.map((p, pi) => S.pairs[pi * NC + c.i])))}</div>`).join('') + '<div></div>';
  mx.innerHTML = h;
  fitCells();
}
function rowHasHit(pi) { const NC = S.ctrys.length; for (const i of st.hits.keys()) if ((i / NC | 0) === pi) return true; return false; }
function fitCells() {
  const w = $('#mwrap').clientWidth, n = visibleCols().length, label = w < 700 ? 120 + 52 : 210 + 64;
  const cw = Math.max(14, Math.min(34, Math.floor((w - label) / n) - 2));
  const mx = $('#matrix');
  mx.style.setProperty('--cw', cw + 'px'); mx.style.setProperty('--ch', Math.min(cw, 20) + 'px');
}
const ro = new ResizeObserver(() => { if (S && !$('#v-overview').hidden) fitCells(); });

// tooltip
const tip = $('#tip');
function showTip(e, idx) {
  const r = S.pairs[idx], NC = S.ctrys.length, p = S.profs[idx / NC | 0], c = S.ctrys[idx % NC];
  const regs = r.r.slice(0, 7).map(g => `<li><span class="badge b-${g[1]}">${esc(TYPE_SHORT[g[1]])}</span><span>${esc(g[0])}${g[2] ? ` <span class="v">· ${ENT[g[2]]}</span>` : ''}</span></li>`).join('');
  const more = r.r.length > 7 ? `<li class="v">+ ${r.r.length - 7} more</li>` : '';
  const hits = st.hits?.get(idx);
  tip.innerHTML = `<div class="tt">${esc(p.short)} · ${esc(c.name)}</div>
    <div><b>${esc(M[st.metric].label)}:</b> ${esc(M[st.metric].val(r))}</div>
    ${LICd(r) ? barrierNote(r) : ''}
    <ul>${regs}${more}</ul>${hits ? `<div style="margin-top:6px"><b>${hits.length}</b> search match${hits.length > 1 ? 'es' : ''}</div>` : ''}`;
  tip.hidden = false; moveTip(e);
}
function moveTip(e) {
  const pad = 14, w = tip.offsetWidth, h = tip.offsetHeight;
  let x = e.clientX + pad, y = e.clientY + pad;
  if (x + w > innerWidth - 8) x = e.clientX - w - pad;
  if (y + h > innerHeight - 8) y = Math.max(8, e.clientY - h - pad);
  tip.style.left = Math.max(8, x) + 'px'; tip.style.top = y + 'px';
}

// ---------- search ----------
async function ensureSearch() {
  if (SEARCH) return SEARCH;
  searchLoading ??= getJSON('data/search.json', n => { $('#results').innerHTML = `<p class="loading">Loading the search index… ${mb(n)}</p>`; })
    .then(a => { SEARCH = a.map(x => [x[0], x[1], x[2], x[3], norm(x[3])]); return SEARCH; });
  return searchLoading;
}
let qTimer = null;
function onQuery() {
  clearTimeout(qTimer);
  qTimer = setTimeout(async () => {
    st.q = $('#q').value.trim();
    if (st.q.length < 3) { st.hits = null; $('#results').innerHTML = ''; route(); return; }
    if (location.hash && location.hash !== '#overview') { location.hash = 'overview'; }
    await ensureSearch();
    const terms = norm(st.q).split(/\s+/).filter(Boolean), hits = new Map();
    for (const x of SEARCH) if (terms.every(t => x[4].includes(t))) { if (!hits.has(x[0])) hits.set(x[0], []); hits.get(x[0]).push(x); }
    st.hits = hits;
    if (!$('#v-overview').hidden) { renderOverview(); renderResults(); }
  }, 250);
}
function hl(text) {
  const t = String(text ?? '');
  if (!st.q || st.q.length < 3) return esc(t);
  const terms = norm(st.q).split(/\s+/).filter(Boolean), n = norm(t);
  if (n.length !== t.length) return esc(t);           // normalisation changed length: skip marking
  const marks = new Array(t.length).fill(false);
  for (const term of terms) { let k = n.indexOf(term); while (k >= 0) { for (let j = k; j < k + term.length; j++) marks[j] = true; k = n.indexOf(term, k + 1); } }
  let out = '', on = false;
  for (let i = 0; i < t.length; i++) { if (marks[i] !== on) { out += on ? '</mark>' : '<mark>'; on = marks[i]; } out += esc(t[i]); }
  return out + (on ? '</mark>' : '');
}
function renderResults() {
  const el = $('#results');
  if (!st.hits) { el.innerHTML = ''; return; }
  const NC = S.ctrys.length, byProf = new Map();
  let total = 0;
  for (const [idx, xs] of st.hits) { const pi = idx / NC | 0; if (!byProf.has(pi)) byProf.set(pi, []); byProf.get(pi).push([idx, xs]); total += xs.length; }
  const KIND = {r: 'regime', s: 'specialisation', t: 'track', a: 'activity'};
  const groups = [...byProf].sort((a, b) => b[1].length - a[1].length).map(([pi, list]) => {
    const p = S.profs[pi];
    const items = list.sort((a, b) => S.ctrys[a[0] % NC].name.localeCompare(S.ctrys[b[0] % NC].name)).flatMap(([idx, xs]) => xs.slice(0, 6).map(x =>
      `<li><a href="#pair-${hs(p.slug)}--${hs(S.ctrys[idx % NC].slug)}" data-reg="${x[1]}">${esc(S.ctrys[idx % NC].name)}</a><span class="k">${KIND[x[2]]}</span><span>${hl(x[3])}</span></li>`)).join('');
    return `<details${byProf.size <= 3 ? ' open' : ''}><summary>${esc(p.short)} — ${list.length} jurisdiction${list.length > 1 ? 's' : ''}</summary><ul>${items}</ul></details>`;
  });
  el.innerHTML = `<h3>“${esc(st.q)}”: ${total} match${total === 1 ? '' : 'es'} in ${st.hits.size} pair${st.hits.size === 1 ? '' : 's'}</h3>` +
    (total ? groups.join('') : '<p class="small">No regime, track, specialisation or reserved activity contains these words. The records are in English; try an English term or the original legal term.</p>');
}

// ---------- barrier comparison ----------
// One row per profession: a dot per jurisdiction with a licensed regime and a computable barrier, a tick at their
// median, an optional highlighted jurisdiction. Rows, median and counts follow the jurisdiction group picked.
const NEAR = 0.25;                                                 // |difference| at or below this counts as 'about the median'
let B = null;                                                      // rows of the last render, for the tooltip
const fmtD = d => (d > 0 ? '+' : d < 0 ? '−' : '') + fmtY(Math.abs(d));
function barrierRows() {
  const NC = S.ctrys.length, cols = visibleCols(st.bcols);
  const hi = cols.find(c => c.slug === st.bref)?.i ?? -1;
  const rows = S.profs.map((p, pi) => {
    const pts = []; let nlic = 0;
    for (const c of cols) {
      const idx = pi * NC + c.i, r = S.pairs[idx];
      if (!LICd(r)) continue;
      nlic++;
      if (r.b != null) pts.push({idx, ci: c.i, b: r.b});
    }
    const med = median(pts.map(x => x.b)), h = hi >= 0 ? S.pairs[pi * NC + hi] : null;
    const d = h && LICd(h) && h.b != null && med != null ? h.b - med : null;
    return {p, pi, pts, nlic, med, h, d};
  });
  const shown = rows.filter(r => r.pts.length), empty = rows.filter(r => !r.pts.length);
  const k = st.bsort === 'diff' && hi < 0 ? 'med' : st.bsort;
  shown.sort((a, b) => k === 'az' ? a.p.short.localeCompare(b.p.short)
    : k === 'diff' ? ((b.d ?? -1e9) - (a.d ?? -1e9)) || (b.med - a.med)
    : (b.med - a.med) || a.p.short.localeCompare(b.p.short));
  return {rows: shown, empty, hi, cols};
}
function renderBarriers() {
  B = barrierRows();
  const hc = B.hi >= 0 ? S.ctrys[B.hi] : null, picked = S.ctrys.find(c => c.slug === st.bref);
  $('#blegend').innerHTML = `<span class="k"><svg width="12" height="12"><circle cx="6" cy="6" r="4" class="bd"/></svg>Jurisdiction</span>`
    + (hc ? `<span class="k"><svg width="14" height="14"><circle cx="7" cy="7" r="6" class="bd hi"/></svg>${esc(hc.name)}</span>` : '')
    + `<span class="k"><svg width="6" height="16"><line x1="3" x2="3" y1="1" y2="15" class="med"/></svg>Median of licensing jurisdictions</span>`;
  let hint = 'Years to a licence for a newcomer with general upper-secondary education and no field-specific education, practice or licence '
    + '(median over the profession’s licensed regimes). Hover a dot to see the jurisdiction across all professions; click it for the record.';
  if (picked && !hc) hint += ` ${picked.name} is not in the jurisdiction group chosen.`;
  $('#bhint').textContent = hint;
  if (hc) {
    const ds = B.rows.map(r => r.d).filter(d => d != null);
    const above = ds.filter(d => d > NEAR).length, below = ds.filter(d => d < -NEAR).length;
    const nolic = B.rows.filter(r => !LICd(r.h)).length + B.empty.filter(r => !LICd(r.h)).length;
    const nc = B.rows.filter(r => LICd(r.h) && r.h.b == null).length;
    $('#bnote').innerHTML = `<b>${esc(hc.name)}</b>: above the median in <b>${above}</b> professions, within ±${NEAR} years in <b>${ds.length - above - below}</b>, below in <b>${below}</b>; `
      + `no licensed regime in ${nolic}${nc ? `, barrier not computable in ${nc}` : ''}.`
      + (B.empty.length ? `<br>` : '');
  } else $('#bnote').innerHTML = '';
  if (B.empty.length) $('#bnote').innerHTML += `No computable barrier in the jurisdictions chosen: ${B.empty.map(r => `<a href="#prof-${hs(r.p.slug)}">${esc(r.p.short)}</a>`).join(', ')}.`;
  drawBarriers();
}
function drawBarriers() {
  const box = $('#bfig'); if (!box || !B) return;
  const W = Math.max(640, box.parentElement.clientWidth), RH = 24, TOP = 44, BOT = 46;
  const LW = W < 900 ? 190 : 230, NW = 84, DW = B.hi >= 0 ? 84 : 0;
  const x0 = LW + 10, x1 = W - NW - DW - 14, H = TOP + RH * B.rows.length + BOT;
  const all = B.rows.flatMap(r => r.pts.map(x => x.b));
  const max = Math.min(16, Math.max(6, Math.ceil(Math.max(0, ...all))));
  const X = v => x0 + (x1 - x0) * Math.min(v, max) / max, step = (x1 - x0) / max < 34 ? 2 : 1;
  let g = '';
  for (let v = 0; v <= max; v += step) g += `<line class="grid" x1="${X(v)}" x2="${X(v)}" y1="${TOP - 6}" y2="${H - BOT + 4}"/><text class="ax" x="${X(v)}" y="${H - BOT + 20}" text-anchor="middle">${v}</text>`;
  g += `<text class="ax" x="${(x0 + x1) / 2}" y="${H - 8}" text-anchor="middle">Years to a licence for a newcomer (median over the profession’s licensed regimes)</text>`;
  const hd = (x, a, b) => `<text class="hd" x="${x}" y="${TOP - 24}" text-anchor="end">${a}<tspan x="${x}" dy="13">${b}</tspan></text>`;
  g += hd(W - DW - 6, 'Licensing', 'jurisdictions');
  if (DW) g += hd(W - 6, S.ctrys[B.hi].code, 'vs median');
  B.rows.forEach((r, ri) => {
    const cy = TOP + RH * ri + RH / 2;
    g += `<g class="brow" data-r="${ri}"><rect class="band" x="0" y="${cy - RH / 2}" width="${W}" height="${RH}"/>`;
    g += `<a href="#prof-${hs(r.p.slug)}"><text class="rl" x="${LW}" y="${cy + 4}" text-anchor="end"><title>${esc(r.p.name)}</title>${esc(r.p.short)}</text></a>`;
    for (const x of r.pts) {
      if (x.ci === B.hi) continue;
      const jy = ((x.ci * 0.6180339887) % 1 - 0.5) * (RH - 10);    // fixed vertical spread per jurisdiction, so a jurisdiction sits at the same height in every row
      g += x.b > max ? `<path class="bd" data-i="${x.idx}" data-c="${x.ci}" d="M${X(max) - 3},${cy + jy - 4}l7,4l-7,4z"/>`
        : `<circle class="bd" data-i="${x.idx}" data-c="${x.ci}" cx="${X(x.b).toFixed(1)}" cy="${(cy + jy).toFixed(1)}" r="3.5"/>`;
    }
    g += `<line class="med" x1="${X(r.med)}" x2="${X(r.med)}" y1="${cy - 9}" y2="${cy + 9}"/>`;
    const h = r.pts.find(x => x.ci === B.hi);
    if (h) g += `<circle class="bd hi" data-i="${h.idx}" data-c="${h.ci}" cx="${X(h.b).toFixed(1)}" cy="${cy}" r="6"/>`;
    g += `<text class="num" x="${W - DW - 6}" y="${cy + 4}" text-anchor="end">${r.nlic}</text>`;
    if (DW) {
      const t = r.d != null ? fmtD(Math.round(r.d * 100) / 100) : LICd(r.h) ? 'not comp.' : 'no licence';
      const cls = r.d == null ? 'num mute' : r.d > NEAR ? 'num up' : r.d < -NEAR ? 'num down' : 'num';
      g += `<text class="${cls}" x="${W - 6}" y="${cy + 4}" text-anchor="end">${t}</text>`;
    }
    g += '</g>';
  });
  box.style.width = W + 'px';
  box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Entry barrier by profession and jurisdiction">${g}</svg>`;
}
function showBarrierTip(e, el) {
  const idx = +el.dataset.i, NC = S.ctrys.length, r = S.pairs[idx], p = S.profs[idx / NC | 0], c = S.ctrys[idx % NC];
  const row = B.rows.find(x => x.pi === (idx / NC | 0)), d = r.b - row.med;
  tip.innerHTML = `<div class="tt">${esc(p.short)} · ${esc(c.name)}</div>
    <div><b>Entry barrier:</b> ${fmtY(r.b)} <span class="v">(${Math.abs(d) <= NEAR ? 'about the median' : fmtD(Math.round(d * 100) / 100) + ' vs median'} ${fmtY(row.med)})</span></div>
    ${barrierNote(r)}<div class="v">${esc(STATUS[r.s])}</div>`;
  tip.hidden = false; moveTip(e);
}
function focusCountry(ci) {
  const svg = $('#bfig svg'); if (!svg) return;
  svg.classList.toggle('cfocus', ci != null);
  svg.querySelectorAll('.bd.on').forEach(n => n.classList.remove('on'));
  if (ci != null) svg.querySelectorAll(`.bd[data-c="${ci}"]`).forEach(n => n.classList.add('on'));
}
const bRO = new ResizeObserver(() => { if (S && !$('#v-barriers').hidden) drawBarriers(); });

// ---------- qualification tracks ----------
// The paper's track figure, for any profession: one row per qualification track of a licensed regime, education drawn
// as the nominal years after compulsory schooling for its level, required practice laid after it, a diamond for an exam.
const LEVEL = {primary: 0, lower_secondary: 0, upper_secondary_general: 1, upper_secondary_vocational: 1, post_secondary_non_tertiary: 2,
  short_cycle_tertiary: 2, bachelor: 3, master: 4, doctorate: 5};
const EDU_YEARS = [0, 4, 6, 7, 9, 12];
const LICt = t => t === 'la' || t === 'ld';
const trEdu = t => EDU_YEARS[LEVEL[t.education_level] ?? 0];
const trLen = t => trEdu(t) + (t.practice_years ?? 0);
const DIAMOND = '<svg width="12" height="12"><path d="M6 1 L11 6 L6 11 L1 6Z" style="fill:var(--ink)"/></svg>';
let TR = null, trToken = 0;
async function renderTracks() {
  const tok = ++trToken, pi = S.profs.findIndex(p => p.slug === st.tprof), p = S.profs[pi], NC = S.ctrys.length;
  const hc = S.ctrys.find(c => c.slug === st.thl);
  $('#tlegend').innerHTML = sw('var(--c4)', 'Education, field prescribed') + sw('var(--c3)', 'Education, any field') + sw('var(--c1)', 'Practice')
    + `<span class="k">${DIAMOND}Professional exam</span>` + (hc ? sw('color-mix(in srgb,var(--hi) 30%,transparent)', hc.name) : '');
  if (!TR || TR.p !== p) $('#tfig').innerHTML = `<p class="loading">Loading ${esc(p.short)} records…</p>`;
  const occ = await loadProf(p.slug);
  if (tok !== trToken || $('#v-tracks').hidden) return;
  const groups = [], without = [];
  for (const c of visibleCols(st.tcols)) {
    const o = occ[c.slug], rec = S.pairs[pi * NC + c.i];
    const regs = o.regimes.map((r, ri) => ({r, ri, type: rec.r[ri][1]})).filter(g => st.treg === 'all' || LICt(g.type));
    if (!regs.length) { without.push(c); continue; }
    const rows = [];
    for (const g of regs) {
      const ts = LICt(g.type) ? g.r.qualification_tracks || [] : [];
      if (!ts.length) rows.push({c, g, empty: LICt(g.type) ? 'no qualification track recorded' : TYPE[g.type].toLowerCase()});
      else ts.forEach(t => rows.push({c, g, t}));
    }
    const lens = rows.filter(r => r.t).map(r => trLen(r.t));
    groups.push({c, rows, min: lens.length ? Math.min(...lens) : null});
  }
  const az = (a, b) => a.c.name.localeCompare(b.c.name);
  if (st.tsort === 'az') groups.sort(az);
  else { const d = st.tsort === 'mindesc' ? -1 : 1; groups.sort((a, b) => (a.min == null) - (b.min == null) || d * (a.min - b.min) || az(a, b)); }
  TR = {p, groups};
  let note = without.length ? `No licensed regime: ${without.sort((a, b) => a.name.localeCompare(b.name)).map(c =>
    `<a href="#pair-${hs(p.slug)}--${hs(c.slug)}">${esc(c.name)}</a>`).join(', ')}.` : '';
  if (hc && !visibleCols(st.tcols).some(c => c.slug === hc.slug)) note += ` ${esc(hc.name)} is not in the jurisdiction group chosen.`;
  $('#tnote').innerHTML = note;
  drawTracks();
}
function drawTracks() {
  const box = $('#tfig'); if (!box || !TR) return;
  const rows = TR.groups.flatMap(gr => gr.rows.map((r, k) => ({...r, firstC: k === 0, firstR: k === 0 || gr.rows[k - 1].g !== r.g})));
  if (!rows.length) { box.style.width = ''; box.innerHTML = '<p class="small">No licensed regime in the jurisdictions chosen.</p>'; TR.rows = []; return; }
  const W = Math.max(720, box.parentElement.clientWidth), ROW = 17, TOP = 46, BOT = 44;
  const RX = 140, RW = Math.min(330, Math.round(W * 0.27)), X0 = RX + RW + 14, X1 = W - 70;
  const H = TOP + rows.length * ROW + BOT, YB = H - BOT;
  const XMAX = Math.min(24, Math.max(8, Math.ceil(Math.max(0, ...rows.filter(r => r.t).map(r => trLen(r.t))))));
  const X = v => X0 + (X1 - X0) * Math.min(v, XMAX) / XMAX, step = (X1 - X0) / XMAX < 30 ? 2 : 1;
  const fit = (str, px) => { const n = Math.floor(px / 6.6); return str.length > n ? str.slice(0, n - 1).trimEnd() + '…' : str; };
  let g = '';
  for (let v = 0; v <= XMAX; v += step) g += `<line class="grid" x1="${X(v)}" x2="${X(v)}" y1="${TOP - 6}" y2="${YB + 4}"/>`
    + `<text class="ax" x="${X(v)}" y="${TOP - 12}" text-anchor="middle">${v}</text><text class="ax" x="${X(v)}" y="${YB + 18}" text-anchor="middle">${v}</text>`;
  const axt = 'Years after compulsory schooling (education at nominal length for its level, then practice)';
  g += `<text class="axt" x="${(X0 + X1) / 2}" y="14" text-anchor="middle">${axt}</text><text class="axt" x="${(X0 + X1) / 2}" y="${H - 6}" text-anchor="middle">${axt}</text>`;
  rows.forEach((r, k) => {
    const y = TOP + k * ROW, cy = y + ROW / 2, hl = r.c.slug === st.thl ? ' hl' : '';
    if (hl) g += `<rect class="hlb" x="0" y="${y}" width="${W}" height="${ROW}"/>`;
    if (k && r.firstC) g += `<line class="sep" x1="0" x2="${W}" y1="${y}" y2="${y}"/>`;
    else if (k && r.firstR) g += `<line class="sep2" x1="${RX}" x2="${W}" y1="${y}" y2="${y}"/>`;
    g += `<a class="tr" href="#pair-${hs(TR.p.slug)}--${hs(r.c.slug)}" data-reg="${r.g.ri}" data-k="${k}"><rect class="band" x="0" y="${y}" width="${W}" height="${ROW}"/>`;
    if (r.firstC) g += `<text class="cn${hl}" x="4" y="${y + 12.5}">${esc(fit(r.c.name, RX - 10))}</text>`;
    if (r.firstR) g += `<text class="rg${hl}" x="${RX}" y="${y + 12.5}">${esc(fit(r.g.r.name || '', RW))}</text>`;
    if (r.empty) g += `<text class="em" x="${X0}" y="${y + 12.5}">${esc(r.empty)}</text>`;
    else {
      const t = r.t, e = trEdu(t), pr = t.practice_years;
      let end = X(0);
      if (e) { g += `<rect class="${t.education_field_prescribed ? 'ef' : 'ea'}" x="${X(0)}" y="${cy - 4}" width="${X(e) - X(0)}" height="8" rx="2"/>`; end = X(e); }
      if (pr) { const x = e ? end + 2 : end; g += `<rect class="pr" x="${x}" y="${cy - 4}" width="${Math.max(1.5, X(e + pr) - x)}" height="8" rx="2"/>`; end = Math.max(x + 1.5, X(e + pr)); }
      if (!e && !pr) g += `<rect class="pr" x="${X(0) - 1}" y="${cy - 4}" width="2.5" height="8" rx="1"/>`;
      if (e + (pr ?? 0) > XMAX) { g += `<text class="ns" x="${end + 4}" y="${y + 12}">›</text>`; end += 8; }
      if (pr == null) { g += `<text class="ns" x="${end + 5}" y="${y + 12}">practice n/s</text>`; end += 70; }
      if (t.professional_exam_required) g += `<path class="ex" d="M${end + 7} ${cy - 5} l5 5 l-5 5 l-5 -5Z"/>`;
    }
    g += '</a>';
  });
  TR.rows = rows;
  box.style.width = W + 'px';
  box.innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Qualification tracks of ${esc(TR.p.short)} by jurisdiction">${g}</svg>`;
}
function showTrackTip(e, r) {
  const head = `<div class="tt">${esc(r.c.name)} · ${esc(r.g.r.name || '')}</div><div class="v">${esc(TYPE[r.g.type])}</div>`;
  if (r.empty) { tip.innerHTML = head + `<div>${esc(r.empty[0].toUpperCase() + r.empty.slice(1))}</div>`; tip.hidden = false; moveTip(e); return; }
  const t = r.t, ex = t.professional_exam_required;
  tip.innerHTML = head + `<div style="margin-top:4px"><b>${esc(t.track_name)}</b></div>
    <div><b>Education:</b> ${esc(EDU_FULL[t.education_level] || 'none recorded')}${t.education_level ? (t.education_field_prescribed ? ' · ' + esc(t.education_field || 'field prescribed') : ' · any field') : ''}</div>
    <div><b>Practice:</b> ${t.practice_years != null ? esc(t.practice_years) + ' y' : 'not stated'}</div>
    <div><b>Professional exam:</b> ${ex ? 'yes' + (t.exam_description ? ` <span class="v">· ${esc(t.exam_description.length > 160 ? t.exam_description.slice(0, 159) + '…' : t.exam_description)}</span>` : '') : ex === false ? 'no' : '–'}</div>
    <div class="v" style="margin-top:4px">Click for the full record</div>`;
  tip.hidden = false; moveTip(e);
}
const tRO = new ResizeObserver(() => { if (S && !$('#v-tracks').hidden) drawTracks(); });

// ---------- slices ----------
function chipHTML(pSlug, cSlug, ri, g, occReg, bestTrack) {
  const tr = occReg ? `<div class="trk">${(occReg.qualification_tracks || []).map((t, ti) => {
    const parts = [t.education_level ? EDU_ABBR[t.education_level] : 'no level', t.practice_years != null ? (t.practice_years + ' y') : '? y'];
    if (t.professional_exam_required) parts.push('exam');
    const tt = t.track_name + (t._o ? ` · ${OPEN_LABEL[t._o]}` : '') + (t._y != null ? ` (${fmtY(t._y)})` : '');
    return `<span${t._m ? ' class="best"' : t._o === 'closed' ? ' class="x"' : ''} title="${esc(tt)}">${esc(parts.join(' · '))}</span>`;
  }).join('')}</div>` : (g[4] ? `<div class="meta">${g[4]} qualification track${g[4] > 1 ? 's' : ''}</div>` : '');
  return `<a class="chip" href="#pair-${hs(pSlug)}--${hs(cSlug)}" data-reg="${ri}">
    <span class="nm">${esc(g[0])}</span>
    <span class="meta"><span class="badge b-${g[1]}">${esc(TYPE_SHORT[g[1]])}</span>${g[2] ? `<span>${ENT[g[2]]}</span>` : ''}${g[3] ? '<span>protected title</span>' : ''}</span>${tr}</a>`;
}
function sortItems(items) {
  const k = st.sort;
  return items.sort((a, b) => k === 'az' ? a.name.localeCompare(b.name)
    : k === 'status' ? (b.r.s - a.r.s) || a.name.localeCompare(b.name)
    : ((LICd(b.r) ? (b.r.b ?? 0.001) : -b.r.s - 1) - (LICd(a.r) ? (a.r.b ?? 0.001) : -a.r.s - 1)) || a.name.localeCompare(b.name));
}
function sortControl() {
  return `<div class="jump"><label class="ctl"><span>Order rows</span><select id="ssort">
    <option value="barrier"${st.sort === 'barrier' ? ' selected' : ''}>By entry barrier</option>
    <option value="status"${st.sort === 'status' ? ' selected' : ''}>By regulation status</option>
    <option value="az"${st.sort === 'az' ? ' selected' : ''}>A–Z</option></select></label></div>`;
}
function dotPlot(items, linkOf) {
  return `<div class="fig" id="dots" aria-label="Entry barrier per jurisdiction"></div>`;
}
function drawDots(items, label, linkOf) {
  const box = $('#dots'); if (!box) return;
  const pts = items.filter(x => LICd(x.r) && x.r.b != null);
  const draw = () => {
    const W = box.clientWidth, H = box.clientHeight, L = 12, R = 12, B = 26;
    const max = Math.max(6, Math.ceil(Math.max(0, ...pts.map(x => x.r.b))));
    const X = v => L + (W - L - R) * v / max, r = W < 520 ? 4 : 5;
    const stacks = {}; let svg = '';
    for (let v = 0; v <= max; v++) if (W >= 520 || v % 2 === 0) svg += `<line x1="${X(v)}" x2="${X(v)}" y1="8" y2="${H - B}" stroke="var(--line)"/><text x="${X(v)}" y="${H - 8}" text-anchor="middle">${v}${v === max ? ' y' : ''}</text>`;
    for (const x of pts.sort((a, b) => a.r.b - b.r.b)) {
      const k = Math.round(x.r.b * 4); stacks[k] = (stacks[k] || 0) + 1;
      const cy = H - B - 4 - r - (stacks[k] - 1) * (2 * r + 2);
      svg += `<a href="${linkOf(x)}"><circle class="dot" cx="${X(x.r.b)}" cy="${Math.max(r + 2, cy)}" r="${r}" fill="var(--c3)" stroke="var(--bg)" stroke-width="1.5"><title>${esc(x.name)}: ${fmtY(x.r.b)}</title></circle></a>`;
    }
    box.innerHTML = `<svg role="img" aria-label="${esc(label)}">${svg}</svg>`;
  };
  dotsRO.disconnect(); dotsRO.observe(box); dotsDraw = draw; draw();
}
let dotsDraw = null;
const dotsRO = new ResizeObserver(() => dotsDraw && dotsDraw());

async function renderProf(slug) {
  const v = $('#v-slice'), pi = S.profs.findIndex(p => p.slug === slug);
  if (pi < 0) { v.innerHTML = '<p>Unknown profession.</p>'; return; }
  const p = S.profs[pi], NC = S.ctrys.length;
  const items = S.ctrys.map((c, ci) => ({name: c.name, slug: c.slug, c, r: S.pairs[pi * NC + ci]}));
  const lic = items.filter(x => LICd(x.r)), b = lic.filter(x => x.r.b != null).map(x => x.r.b);
  const none = items.filter(x => !LICd(x.r));
  v.innerHTML = `<p class="crumbs"><a href="#overview">Overview</a> / profession</p><h2>${esc(p.name)}</h2>
    <p class="lede">A licensed regime in <b>${lic.length}</b> of ${NC} jurisdictions. Median entry barrier where licensed: <b>${fmtY(median(b))}</b>.
    Each dot is one jurisdiction's entry barrier (median over its licensed regimes of the shortest route open to a newcomer); hover for the name, click for the record.
    <a href="#tracks-${hs(slug)}">Compare its qualification tracks across jurisdictions</a>.</p>
    ${dotPlot()}
    <p class="small">${none.length ? 'No licensed regime: ' + none.map(x => `<a href="#pair-${hs(slug)}--${hs(x.slug)}">${esc(x.c.code)}</a>`).join(', ') + '.' : ''}
      ${lic.length - b.length ? ` Barrier not computable: ${lic.filter(x => x.r.b == null).map(x => esc(x.c.code)).join(', ')}.` : ''}</p>
    ${sortControl()}
    <div class="rows" id="rows"><p class="loading">Loading ${esc(p.short)} records…</p></div>`;
  drawDots(items, 'Entry barrier by jurisdiction', x => `#pair-${hs(slug)}--${hs(x.slug)}`);
  const occ = await loadProf(slug);
  if (location.hash !== '#prof-' + hs(slug)) return;
  const rowsHTML = () => sortItems(items).map(x => {
    const o = occ[x.slug], bt = null;
    return `<div class="row"><div class="who"><a href="#pair-${hs(slug)}--${hs(x.slug)}">${esc(x.name)}</a>
      <span class="small">${esc(M.s.val(x.r))}${LICd(x.r) ? ' · ' + esc(M.b.val(x.r)) : ''}</span></div>
      <div class="chips">${x.r.r.map((g, ri) => chipHTML(slug, x.slug, ri, g, o?.regimes[ri], bt && bt[0] === ri ? bt[1] : -1)).join('')}</div></div>`;
  }).join('');
  $('#rows').innerHTML = rowsHTML();
  $('#ssort').onchange = e => { st.sort = e.target.value; $('#rows').innerHTML = rowsHTML(); };
}
function renderCtry(slug) {
  const v = $('#v-slice'), ci = S.ctrys.findIndex(c => c.slug === slug);
  if (ci < 0) { v.innerHTML = '<p>Unknown jurisdiction.</p>'; return; }
  const c = S.ctrys[ci], NC = S.ctrys.length;
  const items = S.profs.map((p, pi) => ({name: p.short, slug: p.slug, p, r: S.pairs[pi * NC + ci]}));
  const lic = items.filter(x => LICd(x.r)), b = lic.filter(x => x.r.b != null).map(x => x.r.b);
  const tags = [c.eu && 'EU', c.oecd && 'OECD', c.us && 'US state'].filter(Boolean).join(' · ');
  v.innerHTML = `<p class="crumbs"><a href="#overview">Overview</a> / jurisdiction</p><h2>${esc(c.name)}</h2>
    <p class="lede">${esc(tags)}. A licensed regime for <b>${lic.length}</b> of ${S.profs.length} professions. Median entry barrier where licensed: <b>${fmtY(median(b))}</b>.
    Each dot is one profession; hover for the name, click for the record.</p>
    ${dotPlot()}${sortControl()}<div class="rows" id="rows"></div>`;
  drawDots(items, 'Entry barrier by profession', x => `#pair-${hs(x.slug)}--${hs(slug)}`);
  const rowsHTML = () => sortItems(items).map(x => `<div class="row"><div class="who"><a href="#pair-${hs(x.slug)}--${hs(slug)}" title="${esc(x.p.name)}">${esc(x.name)}</a>
      <span class="small">${esc(M.s.val(x.r))}${LICd(x.r) ? ' · ' + esc(M.b.val(x.r)) : ''}</span></div>
      <div class="chips">${x.r.r.map((g, ri) => chipHTML(x.slug, slug, ri, g, null, -1)).join('')}</div></div>`).join('');
  $('#rows').innerHTML = rowsHTML();
  $('#ssort').onchange = e => { st.sort = e.target.value; $('#rows').innerHTML = rowsHTML(); };
}

// ---------- pair detail ----------
const val = (v, f = x => esc(x)) => v == null || v === '' || (Array.isArray(v) && !v.length) ? '<span class="small">–</span>' : f(v);
const eur = v => v == null ? null : '€' + Math.round(v).toLocaleString('en');
function kv(label, html, wide) { return `<div${wide ? ' class="wide"' : ''}><dt>${esc(label)}</dt><dd>${html}</dd></div>`; }
async function renderPair(pSlug, cSlug) {
  const v = $('#v-pair'), pi = S.profs.findIndex(p => p.slug === pSlug), ci = S.ctrys.findIndex(c => c.slug === cSlug);
  if (pi < 0 || ci < 0) { v.innerHTML = '<p>Unknown pair.</p>'; return; }
  const p = S.profs[pi], c = S.ctrys[ci], rec = S.pairs[pi * S.ctrys.length + ci];
  v.innerHTML = `<p class="crumbs"><a href="#overview">Overview</a> / <a href="#prof-${hs(pSlug)}">${esc(p.short)}</a> / <a href="#ctry-${hs(cSlug)}">${esc(c.name)}</a></p>
    <h2>${esc(p.name)} — ${esc(c.name)}</h2><p class="loading">Loading the record…</p>`;
  const occ = await loadProf(pSlug);
  if (location.hash !== `#pair-${hs(pSlug)}--${hs(cSlug)}`) return;
  const o = occ[cSlug];
  if (st.regime >= o.regimes.length) st.regime = 0;
  const jump = `<div class="jump">
    <label class="ctl"><span>Same profession in</span><select id="j-c">${S.ctrys.map(x => `<option value="${x.slug}"${x.slug === cSlug ? ' selected' : ''}>${esc(x.name)}</option>`).join('')}</select></label>
    <label class="ctl"><span>Same jurisdiction, profession</span><select id="j-p">${S.profs.map(x => `<option value="${x.slug}"${x.slug === pSlug ? ' selected' : ''}>${esc(x.short)}</option>`).join('')}</select></label></div>`;
  const head = `<p class="crumbs"><a href="#overview">Overview</a> / <a href="#prof-${hs(pSlug)}">${esc(p.short)}</a> / <a href="#ctry-${hs(cSlug)}">${esc(c.name)}</a></p>
    <h2>${esc(p.name)} — ${esc(c.name)}</h2>
    <p class="lede">${esc(M.s.val(rec))}${LICd(rec) ? ` · entry barrier ${esc(M.b.val(rec))}` : ''}.
      ${o.regimes.length} regime${o.regimes.length > 1 ? 's' : ''} recorded.</p>${LICd(rec) ? barrierNote(rec) : ''}
    <p class="ai-note">This record was generated by an AI agent from its research report (below) and has not been checked by hand.
      Before relying on a value, check it against the report and the laws it cites.</p>${jump}
    <dl class="kv">${kv('Legal basis', val(o.legal_basis, a => a.map(x => hl(x)).join('<br>')), true)}
      ${o.neighboring_occupations?.length ? kv('Boundary occupations (excluded)', esc(o.neighboring_occupations.join(' · ')), true) : ''}
      ${o.notes ? kv('Notes', hl(o.notes), true) : ''}</dl>
    <div class="tabs" role="tablist">${o.regimes.map((r, ri) => `<button role="tab" aria-selected="${ri === st.regime}" data-ri="${ri}">
      <span class="badge b-${rec.r[ri][1]}">${esc(TYPE_SHORT[rec.r[ri][1]])}</span><span>${esc(r.name)}</span></button>`).join('')}</div>
    <div id="regime"></div>
    <div class="report" id="report"><p><button id="rep-btn">Show the research report with sources</button>
      <span class="small"> Loads the reports for all ${S.ctrys.length} jurisdictions of this profession (about 0.7 MB).</span></p></div>`;
  v.innerHTML = head;
  const drawRegime = () => {
    const r = o.regimes[st.regime];
    const tracks = r.qualification_tracks || [], acts = r.reserved_activities || [];
    $('#regime').innerHTML = `<dl class="kv">
      ${kv('Regulation type', esc(TYPE[rec.r[st.regime][1]]))}
      ${kv('Regulated entity', val(r.regulated_entity))}
      ${kv('Title protection', r.title_protection ? 'Yes' : 'No')}
      ${kv('Chamber membership', r.chamber_membership_required ? 'Required' + (r.chamber_name ? ': ' + hl(r.chamber_name) : '') + (r.chamber_annual_fee_eur != null ? ` · ${eur(r.chamber_annual_fee_eur)} a year` : '') : r.chamber_membership_required === false ? 'Not required' : '<span class="small">–</span>')}
      ${kv('Authorisation fee', val(eur(r.authorization_fee_eur)))}
      ${kv('Renewal', r.license_renewal_years ? `every ${r.license_renewal_years} years` : '<span class="small">none recorded</span>')}
      ${kv('Other requirements', val(r.other_requirements, a => a.map(x => esc(OTHER[x] || x)).join(' · ')))}
      ${r.other_requirements_misc?.length ? kv('Other requirements (free text)', r.other_requirements_misc.map(x => hl(x)).join('<br>')) : ''}
      ${r.regulated_specializations?.length ? kv('Regulated specialisations', r.regulated_specializations.map(x => hl(x)).join(' · '), true) : ''}
      ${r.license_process_note ? kv('Licensing process', hl(r.license_process_note), true) : ''}
      ${kv('Legal basis', val(r.legal_basis, x => hl(x)), true)}
      ${r.notes ? kv('Notes', hl(r.notes), true) : ''}</dl>
      <h3>Qualification tracks (${tracks.length})</h3>
      ${tracks.length ? `<div class="scroll"><table><thead><tr><th>Track</th><th>Education</th><th>Field</th><th>Practice</th><th>Exam</th><th>Course</th><th>Exam fee</th><th>Open to a newcomer</th><th>Years</th></tr></thead><tbody>
      ${tracks.map(t => `<tr class="${t._m ? 'best' : t._o === 'closed' ? 'shut' : ''}"><td>${hl(t.track_name)}${t.notes ? `<span class="small">${hl(t.notes)}</span>` : ''}</td>
        <td>${val(EDU_FULL[t.education_level])}</td><td>${t.education_field_prescribed ? hl(t.education_field || 'prescribed') : '<span class="small">any</span>'}</td>
        <td class="num">${val(t.practice_years, x => x + ' y')}</td><td>${t.professional_exam_required ? 'Yes' + (t.exam_description ? `<span class="small">${hl(t.exam_description)}</span>` : '') : t.professional_exam_required === false ? 'No' : '–'}</td>
        <td class="num">${val(eur(t.course_cost_eur))}</td><td class="num">${val(eur(t.exam_cost_eur))}</td>
        <td>${t._o ? esc(OPEN_LABEL[t._o]) + (t._pre ? `<span class="small">requires ${esc(o.regimes.find(x => x.slug === t._pre)?.name || t._pre)}</span>` : '') + `<span class="small">${esc(t._why)}</span>` : '<span class="small">–</span>'}</td>
        <td class="num">${val(t._y, fmtY)}</td></tr>`).join('')}
      </tbody></table></div>${tracks.some(t => t._o) ? `<p class="small">Highlighted: the shortest route open to a newcomer, which sets this regime's barrier. Years for a route that requires another licence include the shortest route to that licence (education counted once).</p>` : ''}` : '<p class="small">No qualification track recorded for this regime.</p>'}
      <h3>Reserved activities (${acts.length})</h3>
      ${acts.length ? `<div class="scroll"><table><thead><tr><th>Activity</th><th>Threshold</th><th>Constraint</th><th>Specialisation</th><th>Legal basis</th></tr></thead><tbody>
      ${acts.map(a => `<tr><td>${hl(a.activity)}</td><td>${val(a.threshold, x => hl(x))}</td><td>${val(a.constraint, x => hl(x))}</td><td>${val(a.regulated_specialization, x => hl(x))}</td><td>${val(a.legal_basis, x => hl(x))}</td></tr>`).join('')}
      </tbody></table></div>` : '<p class="small">No reserved activity recorded for this regime.</p>'}`;
    v.querySelectorAll('.tabs button').forEach(b => b.setAttribute('aria-selected', +b.dataset.ri === st.regime));
  };
  drawRegime();
  v.querySelector('.tabs').onclick = e => { const b = e.target.closest('button'); if (b) { st.regime = +b.dataset.ri; drawRegime(); } };
  $('#j-c').onchange = e => { location.hash = `pair-${hs(pSlug)}--${hs(e.target.value)}`; };
  $('#j-p').onchange = e => { location.hash = `pair-${hs(e.target.value)}--${hs(cSlug)}`; };
  $('#rep-btn').onclick = async () => {
    const box = $('#report'); box.innerHTML = '<p class="loading">Loading reports…</p>';
    try { const reps = await loadRep(pSlug); box.innerHTML = `<h3>Research report</h3><div>${md(reps[cSlug] || '*No report.*')}</div>`; }
    catch (err) { box.innerHTML = `<p class="loading">Could not load the report: ${esc(err.message)}</p>`; }
  };
}

// ---------- minimal markdown ----------
function inline(s) {
  let t = esc(s);
  t = t.replace(/`([^`]+)`/g, '<code>$1</code>');
  t = t.replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  t = t.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
  t = t.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/(^|[^*])\*([^*\s][^*]*)\*/g, '$1<em>$2</em>');
  return t;
}
function md(src) {
  const lines = src.replace(/\r/g, '').split('\n'), out = []; let i = 0;
  while (i < lines.length) {
    const l = lines[i];
    if (/^```/.test(l)) { const buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push(`<pre><code>${esc(buf.join('\n'))}</code></pre>`); continue; }
    const h = l.match(/^(#{1,6})\s+(.*)/); if (h) { const n = Math.min(4, h[1].length + 1); out.push(`<h${n}>${inline(h[2])}</h${n}>`); i++; continue; }
    if (/^\s*\|.*\|\s*$/.test(l)) {
      const rows = []; while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) rows.push(lines[i++]);
      const cells = r => r.trim().replace(/^\||\|$/g, '').split('|').map(x => x.trim());
      const body = rows.filter(r => !/^\s*\|[\s:|-]+\|\s*$/.test(r));
      out.push(`<div class="scroll"><table><thead><tr>${cells(body[0]).map(x => `<th>${inline(x)}</th>`).join('')}</tr></thead><tbody>${body.slice(1).map(r => `<tr>${cells(r).map(x => `<td>${inline(x)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`);
      continue;
    }
    if (/^\s*([-*+]|\d+[.)])\s+/.test(l)) {
      const ordered = /^\s*\d/.test(l), items = [];
      while (i < lines.length && (/^\s*([-*+]|\d+[.)])\s+/.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
        const m = lines[i].match(/^\s*([-*+]|\d+[.)])\s+(.*)/);
        if (m) items.push(m[2]); else items[items.length - 1] += ' ' + lines[i].trim();
        i++;
      }
      out.push(`<${ordered ? 'ol' : 'ul'}>${items.map(x => `<li>${inline(x)}</li>`).join('')}</${ordered ? 'ol' : 'ul'}>`); continue;
    }
    if (!l.trim()) { i++; continue; }
    const buf = []; while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\s*\||\s*([-*+]|\d+[.)])\s+)/.test(lines[i])) buf.push(lines[i++]);
    if (!buf.length) { out.push(`<p>${inline(l)}</p>`); i++; continue; }
    out.push(`<p>${inline(buf.join(' '))}</p>`);
  }
  return out.join('\n');
}

// ---------- routing ----------
function show(id) {
  for (const s of ['overview', 'tracks', 'barriers', 'slice', 'pair', 'about']) $('#v-' + s).hidden = s !== id;
  for (const s of ['overview', 'tracks', 'barriers', 'about']) { const a = $('#nav-' + s); if (s === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
  tip.hidden = true;
}
let lastPair = '';
function route() {
  if (!S) return;
  const h = location.hash.slice(1);
  if (h.startsWith('prof-')) { show('slice'); renderProf(sh(h.slice(5))); }
  else if (h.startsWith('ctry-')) { show('slice'); renderCtry(sh(h.slice(5))); }
  else if (h.startsWith('pair-')) {
    const [a, b] = h.slice(5).split('--');
    if (h !== lastPair && !pendingReg) st.regime = 0;
    if (pendingReg != null) { st.regime = pendingReg; pendingReg = null; }
    lastPair = h; show('pair'); renderPair(sh(a), sh(b || '')); scrollTo(0, 0);
  }
  else if (h === 'about') { show('about'); scrollTo(0, 0); }
  else if (h === 'cite' || h.startsWith('about-')) { show('about'); document.getElementById(h)?.scrollIntoView(); }   // anchors inside About
  else if (h === 'barriers') { show('barriers'); renderBarriers(); }
  else if (h === 'tracks' || h.startsWith('tracks-')) {
    const s = sh(h.slice(7));
    if (S.profs.some(p => p.slug === s)) { st.tprof = s; $('#tprof').value = s; }
    show('tracks'); renderTracks();
  }
  else { show('overview'); renderOverview(); renderResults(); }
}
let pendingReg = null;
document.addEventListener('click', e => {
  const a = e.target.closest('a[data-reg]'); if (a) pendingReg = +a.dataset.reg;
  const dot = e.target.closest('#bfig .bd');
  if (dot) { const i = +dot.dataset.i, NC = S.ctrys.length; location.hash = `pair-${hs(S.profs[i / NC | 0].slug)}--${hs(S.ctrys[i % NC].slug)}`; return; }
  const cell = e.target.closest('.cell');
  if (cell) { const i = +cell.dataset.i, NC = S.ctrys.length; location.hash = `pair-${hs(S.profs[i / NC | 0].slug)}--${hs(S.ctrys[i % NC].slug)}`; }
});
addEventListener('hashchange', route);

// ---------- boot ----------
(async () => {
  try {
    S = await getJSON('data/summary.json', n => { $('#figs').textContent = `Loading the dataset… ${mb(n)}`; });
  } catch (err) { $('#figs').textContent = 'Could not load the dataset: ' + err.message; return; }
  S.pairs.forEach((r, i) => { r._p = i / S.ctrys.length | 0; });
  const m = S.meta;
  $('#figs').hidden = true;  // the line under the heading only shows loading progress and errors
  $('#a-run').textContent = m.run; $('#a-model').textContent = m.model;
  $('#a-bmodel').textContent = m.barrier_model; $('#a-bdate').textContent = m.barrier_labelled;
  $('#a-counts').textContent = `${m.n_pairs} pairs, ${m.n_regimes} regimes, ${m.n_tracks} qualification tracks, ${m.n_activities} reserved activities. Explorer built ${m.built}.`;
  $('#metric').innerHTML = Object.entries(M).map(([k, x]) => `<option value="${k}">${esc(x.label)}</option>`).join('');
  const copts = S.ctrys.slice().sort((a, b) => a.name.localeCompare(b.name)).map(c => `<option value="${c.slug}">${esc(c.name)}</option>`).join('');
  $('#hl').innerHTML = '<option value="">None</option>' + copts;
  $('#bref').innerHTML = '<option value="">None</option>' + copts;
  $('#thl').innerHTML = '<option value="">None</option>' + copts;
  $('#tprof').innerHTML = S.profs.slice().sort((a, b) => a.short.localeCompare(b.short)).map(p => `<option value="${p.slug}">${esc(p.short)}</option>`).join('');
  try { const saved = JSON.parse(localStorage.getItem('rp-explorer') || '{}'); for (const k of SAVED) if (saved[k] != null) st[k] = saved[k]; } catch (_) {}
  if (!M[st.metric]) st.metric = 's';                               // e.g. the comparison metric, since removed
  for (const k of SAVED) {
    const el = $('#' + k); el.value = st[k];
    if (el.value !== st[k]) st[k] = el.value;                        // a saved value the select no longer offers
    el.onchange = () => {
      st[k] = el.value;
      try { localStorage.setItem('rp-explorer', JSON.stringify(Object.fromEntries(SAVED.map(x => [x, st[x]])))); } catch (_) {}
      if (k === 'tprof') location.hash = 'tracks-' + hs(st.tprof);
      else if (k[0] === 't') renderTracks();
      else if (k[0] === 'b') renderBarriers(); else renderOverview();
    };
  }
  $('#q').addEventListener('input', onQuery);
  const mx = $('#matrix');
  mx.addEventListener('mouseover', e => { const c = e.target.closest('.cell'); if (c) showTip(e, +c.dataset.i); });
  mx.addEventListener('mousemove', e => { if (!tip.hidden) moveTip(e); });
  mx.addEventListener('mouseleave', () => { tip.hidden = true; });
  ro.observe($('#mwrap'));
  const bf = $('#bfig');
  bf.addEventListener('mouseover', e => { const d = e.target.closest('.bd'); if (d) { showBarrierTip(e, d); focusCountry(d.dataset.c); } });
  bf.addEventListener('mousemove', e => { if (!tip.hidden) moveTip(e); });
  bf.addEventListener('mouseout', e => { if (e.target.closest('.bd') && !e.relatedTarget?.closest?.('.bd')) { tip.hidden = true; focusCountry(null); } });
  bRO.observe(bf.parentElement);
  const tf = $('#tfig');
  tf.addEventListener('mouseover', e => { const a = e.target.closest('a.tr'); if (a && TR?.rows) showTrackTip(e, TR.rows[+a.dataset.k]); });
  tf.addEventListener('mousemove', e => { if (!tip.hidden) moveTip(e); });
  tf.addEventListener('mouseout', e => { if (!e.relatedTarget?.closest?.('a.tr')) tip.hidden = true; });
  tRO.observe(tf.parentElement);
  const repaint = () => { if (!$('#v-overview').hidden) renderOverview(); };
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', repaint);
  new MutationObserver(repaint).observe(document.documentElement, {attributes: true, attributeFilter: ['data-theme']});
  route();
})();
}
