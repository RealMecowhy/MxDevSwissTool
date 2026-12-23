// ODATA BUILDER
// ============================================================
function odataFields() {
  return {
    base: document.getElementById('odata-base').value.trim(),
    entity: document.getElementById('odata-entity').value.trim(),
    filter: document.getElementById('odata-filter').value.trim(),
    select: document.getElementById('odata-select').value.trim(),
    expand: document.getElementById('odata-expand').value.trim(),
    orderby: document.getElementById('odata-orderby').value.trim(),
    top: document.getElementById('odata-top').value.trim(),
    skip: document.getElementById('odata-skip').value.trim(),
    count: document.getElementById('odata-count').value,
    format: document.getElementById('odata-format').value
  };
}

// One slash between the base URL and the entity, however the two were typed.
function odataResource(base, entity) {
  return entity ? base.replace(/\/+$/, '') + '/' + entity.replace(/^\/+/, '') : base;
}

// Pure: the same base+entity+params join used by the colored preview, the
// plain-text copy, and the Test button — one place decides what "the URL" is.
function odataBuildUrl(f) {
  const base = f.base || 'https://your-app.mendixcloud.com/odata/Service/v1';
  const params = [];
  ['filter', 'select', 'expand', 'orderby'].forEach(p => { if (f[p]) params.push(['$' + p, f[p]]); });
  if (f.top) params.push(['$top', f.top]);
  if (f.skip) params.push(['$skip', f.skip]);
  if (f.count) params.push(['$count', f.count]);
  if (f.format) params.push(['$format', f.format]);
  let url = odataResource(base, f.entity);
  if (params.length) url += '?' + params.map(([k, v]) => k + '=' + encodeURIComponent(v)).join('&');
  return url;
}

function odataBuild() {
  const f = odataFields();
  const displayEl = document.getElementById('odata-url-display');
  if (!f.base && !f.entity) { displayEl.innerHTML = '<span style="color:var(--text-muted)">Fill in the fields above...</span>'; return; }
  const params = [];
  ['filter', 'select', 'expand', 'orderby'].forEach(p => { if (f[p]) params.push(['$' + p, f[p]]); });
  if (f.top) params.push(['$top', f.top]);
  if (f.skip) params.push(['$skip', f.skip]);
  if (f.count) params.push(['$count', f.count]);
  if (f.format) params.push(['$format', f.format]);
  const base = f.base || 'https://your-app.mendixcloud.com/odata/Service/v1';
  const shownBase = f.entity ? base.replace(/\/+$/, '') : base;
  let html = '<span class="url-base">' + escHtml(shownBase) + '</span>';
  if (f.entity) html += '<span style="color:var(--text-primary)">' + escHtml(odataResource(base, f.entity).slice(shownBase.length)) + '</span>';
  if (params.length) html += '<span class="url-sep">?</span>' + params.map(([k, v], i) => (i > 0 ? '<span class="url-sep">&amp;</span>' : '') + '<span class="url-param-name">' + k + '</span><span class="url-sep">=</span><span class="url-param-val">' + escHtml(v) + '</span>').join('');
  displayEl.innerHTML = html;
}

function odataCopyUrl() {
  const url = odataBuildUrl(odataFields());
  copyToClipboard(url);
  odataSaveToHistory(url);
}

// ── Visual $filter builder (12.5) ───────────────────────────────────────────
// No live domain model is wired into this tool (unlike Domain Model/QI), so
// attribute names are free text, not picked from real metadata — honest about
// what it actually knows, still saves hand-typing OData operator syntax.
const ODATA_FILTER_FUNCS = { contains: true, startswith: true, endswith: true };
let odataFilterRows = [{ attr: '', op: 'eq', value: '' }];

// Everything here is OData v4, the version Mendix recommends: dates and null are
// plain, an enumeration value is Namespace.Enumeration'Value'. A value typed in
// single quotes is a string whatever it looks like.
const ODATA_STRING = /^'(?:[^']|'')*'$/;
const ODATA_PLAIN = [
  ODATA_STRING,
  /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})?)?$/i,
  /^[a-z_]\w*(\.[a-z_]\w*)+'[^']+'$/i
];

function odataFormatFilterValue(raw) {
  const v = String(raw == null ? '' : raw).trim();
  if (v === '') return v;
  if (/^-?\d+(\.\d+)?$/.test(v)) return v;
  if (/^(true|false|null)$/i.test(v)) return v.toLowerCase();
  if (ODATA_PLAIN.some(re => re.test(v))) return v;
  return odataQuote(v);
}

function odataQuote(v) {
  return "'" + v.replace(/'/g, "''") + "'";
}

function odataBuildFilterExpr(rows) {
  return (rows || [])
    .filter(r => r.attr && r.attr.trim() && String(r.value == null ? '' : r.value).trim() !== '')
    .map(r => {
      const attr = r.attr.trim();
      // The functions search a text, also when it looks like a number or a date.
      const text = String(r.value).trim();
      if (ODATA_FILTER_FUNCS[r.op]) return r.op + '(' + attr + ',' + (ODATA_STRING.test(text) ? text : odataQuote(text)) + ')';
      return attr + ' ' + r.op + ' ' + odataFormatFilterValue(text);
    })
    .join(' and ');
}

function odataSyncFilterExpr() {
  document.getElementById('odata-filter').value = odataBuildFilterExpr(odataFilterRows);
  odataBuild();
}

window.odataAddFilterRow = function () {
  odataFilterRows.push({ attr: '', op: 'eq', value: '' });
  odataRenderFilterRows();
};
window.odataRemoveFilterRow = function (idx) {
  odataFilterRows.splice(idx, 1);
  if (!odataFilterRows.length) odataFilterRows.push({ attr: '', op: 'eq', value: '' });
  odataRenderFilterRows();
  odataSyncFilterExpr();
};
window.odataUpdateFilterRow = function (idx, field, value) {
  odataFilterRows[idx][field] = value;
  odataSyncFilterExpr();
};

function odataRenderFilterRows() {
  const box = document.getElementById('odata-filter-rows');
  if (!box) return;
  const opts = ['eq', 'ne', 'gt', 'ge', 'lt', 'le', 'contains', 'startswith', 'endswith'];
  box.innerHTML = odataFilterRows.map((r, i) => `
    <div style="display:flex;gap:6px;margin-bottom:4px;align-items:center">
      <input class="input input-mono input-sm" style="flex:1" placeholder="Attribute" value="${escHtml(r.attr)}" oninput="window.odataUpdateFilterRow(${i},'attr',this.value)">
      <select aria-label="Filter operator" class="select select-sm" style="width:110px" onchange="window.odataUpdateFilterRow(${i},'op',this.value)">
        ${opts.map(o => `<option value="${o}"${r.op === o ? ' selected' : ''}>${o}</option>`).join('')}
      </select>
      <input class="input input-mono input-sm" style="flex:1" placeholder="Value" title="Numbers, dates (2026-01-31), true, false and null are sent as they are, anything else as text. Put the value in single quotes to send it as text." value="${escHtml(r.value)}" oninput="window.odataUpdateFilterRow(${i},'value',this.value)">
      <button type="button" class="btn btn-ghost btn-xs" onclick="window.odataRemoveFilterRow(${i})" title="Remove condition">&times;</button>
    </div>`).join('');
}

// ── $expand path builder (12.5) ─────────────────────────────────────────────
// A "tree of navigation properties" would need real association metadata,
// which this tool has no connection to — this is honestly a path LIST builder
// instead: each entry is one (optionally nested, e.g. "Orders/Items") expand
// path. OData v4 nests them as Orders($expand=Items) and allows a navigation
// property once per level, so paths with the same start are merged.
let odataExpandPaths = [''];

window.odataAddExpandPath = function () {
  odataExpandPaths.push('');
  odataRenderExpandPaths();
};
window.odataRemoveExpandPath = function (idx) {
  odataExpandPaths.splice(idx, 1);
  if (!odataExpandPaths.length) odataExpandPaths.push('');
  odataRenderExpandPaths();
  odataSyncExpandExpr();
};
window.odataUpdateExpandPath = function (idx, value) {
  odataExpandPaths[idx] = value;
  odataSyncExpandExpr();
};

function odataBuildExpandExpr(paths) {
  const tree = new Map();
  paths.map(p => p.trim()).filter(Boolean).forEach(p => {
    let node = tree;
    (p.includes('(') ? [p] : p.split('/').filter(Boolean)).forEach(name => {
      if (!node.has(name)) node.set(name, new Map());
      node = node.get(name);
    });
  });
  const print = node => [...node].map(([name, sub]) => name + (sub.size ? '($expand=' + print(sub) + ')' : '')).join(',');
  return print(tree);
}

function odataSyncExpandExpr() {
  document.getElementById('odata-expand').value = odataBuildExpandExpr(odataExpandPaths);
  odataBuild();
}

function odataRenderExpandPaths() {
  const box = document.getElementById('odata-expand-rows');
  if (!box) return;
  box.innerHTML = odataExpandPaths.map((p, i) => `
    <div style="display:flex;gap:6px;margin-bottom:4px;align-items:center">
      <input class="input input-mono input-sm" style="flex:1" placeholder="Orders or Orders/Items" value="${escHtml(p)}" oninput="window.odataUpdateExpandPath(${i},this.value)">
      <button type="button" class="btn btn-ghost btn-xs" onclick="window.odataRemoveExpandPath(${i})" title="Remove">&times;</button>
    </div>`).join('');
}

// ── URL history (12.5) — last 10, via the shared toolState chokepoint ───────
const ODATA_TOOL_ID = 'odata-builder';
const ODATA_HISTORY_MAX = 10;

function odataSaveToHistory(url) {
  if (!url) return;
  let hist = window.mtStateGet(ODATA_TOOL_ID, 'urlHistory', []) || [];
  hist = hist.filter(u => u !== url);
  hist.unshift(url);
  hist = hist.slice(0, ODATA_HISTORY_MAX);
  window.mtStateSet(ODATA_TOOL_ID, 'urlHistory', hist);
  odataRenderHistory();
}

// Reverses odataBuildUrl for a stored URL — pure, no DOM — so field
// repopulation and its tests don't depend on the input elements existing.
function odataParseUrl(url) {
  const out = { base: '', entity: '', filter: '', select: '', expand: '', orderby: '', top: '', skip: '', count: '', format: '' };
  const qIdx = url.indexOf('?');
  const pathPart = qIdx === -1 ? url : url.slice(0, qIdx);
  const query = qIdx === -1 ? '' : url.slice(qIdx + 1);
  const lastSlash = pathPart.lastIndexOf('/');
  if (lastSlash > 'https://'.length) {
    out.base = pathPart.slice(0, lastSlash);
    out.entity = pathPart.slice(lastSlash + 1);
  } else {
    out.base = pathPart;
  }
  if (query) {
    query.split('&').forEach(pair => {
      const eq = pair.indexOf('=');
      if (eq === -1) return;
      const k = decodeURIComponent(pair.slice(0, eq));
      const v = decodeURIComponent(pair.slice(eq + 1));
      if (k === '$filter') out.filter = v;
      else if (k === '$select') out.select = v;
      else if (k === '$expand') out.expand = v;
      else if (k === '$orderby') out.orderby = v;
      else if (k === '$top') out.top = v;
      else if (k === '$skip') out.skip = v;
      else if (k === '$count') out.count = v;
      else if (k === '$format') out.format = v;
    });
  }
  return out;
}

window.odataLoadFromHistory = function (url) {
  if (!url) return;
  const f = odataParseUrl(url);
  document.getElementById('odata-base').value = f.base;
  document.getElementById('odata-entity').value = f.entity;
  document.getElementById('odata-filter').value = f.filter;
  document.getElementById('odata-select').value = f.select;
  document.getElementById('odata-expand').value = f.expand;
  document.getElementById('odata-orderby').value = f.orderby;
  document.getElementById('odata-top').value = f.top;
  document.getElementById('odata-skip').value = f.skip;
  document.getElementById('odata-count').value = f.count;
  document.getElementById('odata-format').value = f.format;
  odataFilterRows = [{ attr: '', op: 'eq', value: '' }];
  odataExpandPaths = f.expand.includes('(') ? [f.expand] : f.expand.split(',');
  odataRenderFilterRows();
  odataRenderExpandPaths();
  odataBuild();
};

function odataRenderHistory() {
  const sel = document.getElementById('odata-history');
  if (!sel) return;
  const hist = window.mtStateGet(ODATA_TOOL_ID, 'urlHistory', []) || [];
  sel.innerHTML = '<option value="">Recent URLs…</option>' +
    hist.map(u => `<option value="${escHtml(u)}">${escHtml(u.length > 90 ? u.slice(0, 90) + '…' : u)}</option>`).join('');
  sel.style.display = hist.length ? '' : 'none';
}

// ============================================================


// --- AUTO-GENERATED ESM EXPORTS ---
window.odataBuild = odataBuild;
window.odataCopyUrl = odataCopyUrl;

// Exposed for scripts/parser-test.js (pure functions, no DOM).
window.odataBuildUrl = odataBuildUrl;
window.odataBuildFilterExpr = odataBuildFilterExpr;
window.odataBuildExpandExpr = odataBuildExpandExpr;
window.odataFormatFilterValue = odataFormatFilterValue;
window.odataParseUrl = odataParseUrl;

export function init() {
  odataRenderFilterRows();
  odataRenderExpandPaths();
  odataRenderHistory();
}
