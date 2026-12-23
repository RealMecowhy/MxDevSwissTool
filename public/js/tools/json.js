// JSON FORMATTER
// ============================================================
let jsonLastParsed = null;
let jsonPathElements = new Map();
let jsonFindResults = [];
let jsonFindIndex = -1;
// Copy hands over what the output pane shows: the minified text after Minify.
let jsonShowsMinified = false;

// ── reading without loss ────────────────────────────────────────────────────
// JSON.parse() is used to validate, never as the source of the output: it rounds
// numbers a double cannot hold (17732923532771331 → …332), turns 1.10 into 1.1,
// keeps only the last of two equal keys and moves keys like "10" to the front.
// The output is built from the tokens of the input instead.
function jsonTokens(raw) {
  JSON.parse(raw);
  return raw.match(/"[^"\\]*(?:\\.[^"\\]*)*"|[{}[\],:]|[^\s{}[\],:"]+/g);
}
// A document as text, laid out like JSON.stringify(value, null, 2) or on one
// line. Throws on JSON that does not parse. Shared with the HAR Analyzer and the
// REST & WS Extractor.
function jsonDocText(raw, minify) {
  const tokens = jsonTokens(raw);
  const out = [];
  let depth = 0;
  const nl = function () { return minify ? '' : '\n' + '  '.repeat(depth); };
  for (let k = 0; k < tokens.length; k++) {
    const t = tokens[k];
    if (t === '{' || t === '[') {
      if (tokens[k + 1] === '}' || tokens[k + 1] === ']') { out.push(t, tokens[++k]); continue; }
      depth++;
      out.push(t, nl());
    } else if (t === '}' || t === ']') {
      depth--;
      out.push(nl(), t);
    } else if (t === ',') {
      out.push(t, nl());
    } else if (t === ':') {
      out.push(minify ? ':' : ': ');
    } else {
      out.push(t[0] === '"' && t.indexOf('\\') !== -1 ? JSON.stringify(JSON.parse(t)) : t);
    }
  }
  return out.join('');
}
// A document as nodes for the tree and for Find: {type:'object', entries:[[key,
// node]…]}, {type:'array', items}, {type:'string', value}, and {type:'number' |
// 'boolean' | 'null', value} with the value as written. `duplicates` collects
// the path of every key an object repeats.
function jsonParseNodes(raw) {
  const tokens = jsonTokens(raw);
  const duplicates = [];
  const path = [];
  let k = 0;
  function read() {
    const t = tokens[k++];
    if (t === '{') {
      const entries = [], seen = new Set();
      while (tokens[k] !== '}') {
        const key = JSON.parse(tokens[k]);
        k += 2;
        path.push(key);
        if (seen.has(key)) duplicates.push(path.reduce(jsonPathStep, '$'));
        seen.add(key);
        entries.push([key, read()]);
        path.pop();
        if (tokens[k] === ',') k++;
      }
      k++;
      return { type: 'object', entries: entries };
    }
    if (t === '[') {
      const items = [];
      while (tokens[k] !== ']') {
        path.push(items.length);
        items.push(read());
        path.pop();
        if (tokens[k] === ',') k++;
      }
      k++;
      return { type: 'array', items: items };
    }
    if (t[0] === '"') return { type: 'string', value: JSON.parse(t) };
    return { type: t === 'null' ? 'null' : (t === 'true' || t === 'false' ? 'boolean' : 'number'), value: t };
  }
  return { root: read(), duplicates: duplicates };
}
function jsonPathStep(path, key) {
  return typeof key === 'number' ? path + '[' + key + ']' : jsonPathSegment(path, key);
}
function jsonDuplicatesBadge(duplicates) {
  if (!duplicates.length) return '';
  const shown = duplicates.slice(0, 10).join(', ') + (duplicates.length > 10 ? ', …' : '');
  return ' <span class="badge badge-warning" title="' + escHtml('Repeated: ' + shown + '. Most parsers keep only the last value.') + '">' +
    (duplicates.length === 1 ? 'Duplicate key' : duplicates.length + ' duplicate keys') + '</span>';
}

function jsonResetInteractiveState() {
  jsonLastParsed = null;
  jsonPathElements = new Map();
  jsonFindResults = [];
  jsonFindIndex = -1;
  const bc = document.getElementById('json-breadcrumb');
  if (bc) bc.style.display = 'none';
  const countEl = document.getElementById('json-find-count');
  if (countEl) countEl.textContent = '';
  // Nothing rendered means nothing to search. The find bar sat above an empty
  // pane offering to search output that did not exist yet.
  const bar = document.getElementById('json-find-bar');
  if (bar) bar.style.display = 'none';
}

function jsonFormat() {
  jsonShowsMinified = false;
  const raw = document.getElementById('json-input').value.trim();
  if (!raw) { document.getElementById('json-tree-output').innerHTML = '<div class="empty-output">Output will appear here…</div>'; document.getElementById('json-status').innerHTML=''; jsonResetInteractiveState(); return; }
  try {
    const parsed = jsonParseNodes(raw);
    document.getElementById('json-status').innerHTML = '<span class="badge badge-success">&#10003; Valid JSON</span>' + jsonDuplicatesBadge(parsed.duplicates);
    document.getElementById('json-tree-output').innerHTML = renderJsonTree(parsed.root, 0);
    addJsonToggleListeners();
    jsonLastParsed = parsed.root;
    jsonBuildPathIndex();
    const bc = document.getElementById('json-breadcrumb');
    if (bc) bc.style.display = 'none';
    const bar = document.getElementById('json-find-bar');
    if (bar) bar.style.display = '';
    jsonFind();
  } catch(e) {
    document.getElementById('json-status').innerHTML = '<span class="badge badge-error">&#10007; Invalid</span>';
    document.getElementById('json-tree-output').innerHTML = jsonRenderParseError(e.message);
    jsonResetInteractiveState();
  }
}

// The engine hands us the exact offset ("...at position 4192 (line 118 column 7)")
// and the tool used to print it and stop there — on a 4000-line document that
// leaves the user counting characters. Offer to put the caret on it instead.
function jsonRenderParseError(message) {
  const at = /position (\d+)/.exec(message);
  const where = /line (\d+) column (\d+)/.exec(message);
  const place = where ? 'Line ' + where[1] + ', column ' + where[2] : (at ? 'Offset ' + at[1] : '');
  return '<div class="notice notice-error" style="align-items:flex-start">' +
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" ' +
      'stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/>' +
      '<line x1="12" y1="16" x2="12.01" y2="16"/></svg>' +
    '<div>' +
      '<div style="font-weight:600">Invalid JSON</div>' +
      (place ? '<div style="font-size:0.78rem;margin-top:2px">' + escHtml(place) + '</div>' : '') +
      '<div style="font-size:0.78rem;color:var(--text-secondary);margin-top:2px">' + escHtml(message) + '</div>' +
      (at ? '<button class="btn btn-secondary btn-xs" style="margin-top:var(--sp-2)" ' +
            'onclick="window.jsonRevealError(' + at[1] + ')">Show in input</button>' : '') +
    '</div></div>';
}

function jsonRevealError(pos) {
  const ta = document.getElementById('json-input');
  if (!ta) return;
  ta.focus();
  const end = Math.min(pos + 1, ta.value.length);
  ta.setSelectionRange(Math.max(0, pos), end);
  // A textarea does not scroll to the selection on its own. Measuring the line
  // height off the computed style is close enough to land the caret on screen.
  const before = ta.value.slice(0, pos).split('\n').length - 1;
  const lh = parseFloat(getComputedStyle(ta).lineHeight) || 16;
  ta.scrollTop = Math.max(0, (before * lh) - (ta.clientHeight / 2));
}
function jsonMinify() {
  try { document.getElementById('json-tree-output').innerHTML = '<span class="jt-str">'+escHtml(jsonDocText(document.getElementById('json-input').value, true))+'</span>'; jsonResetInteractiveState(); jsonShowsMinified = true; }
  catch(e) { document.getElementById('json-tree-output').innerHTML = '<div class="jt-error">'+escHtml(e.message)+'</div>'; jsonResetInteractiveState(); }
}
// JSON path segment, jQuery/jsonpath-style: $.orders[0].customer.name (bracket form for keys that aren't bare identifiers)
function jsonPathSegment(path, key) {
  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(key)) return path + '.' + key;
  return path + '["' + key.replace(/\\/g,'\\\\').replace(/"/g,'\\"') + '"]';
}
// `node` comes from jsonParseNodes.
function renderJsonTree(node, depth, path) {
  path = path === undefined ? '$' : path;
  const i = '  '.repeat(depth), ni = '  '.repeat(depth+1);
  const pAttr = ' data-path="'+escHtml(path)+'"';
  if (node.type==='null') return '<span class="jt-null"'+pAttr+'>null</span>';
  if (node.type==='boolean') return '<span class="jt-bool"'+pAttr+'>'+node.value+'</span>';
  if (node.type==='number') return '<span class="jt-num"'+pAttr+'>'+node.value+'</span>';
  if (node.type==='string') return '<span class="jt-str"'+pAttr+'>"'+escHtml(node.value)+'"</span>';
  if (node.type==='array') {
    const val = node.items;
    if (!val.length) return '<span class="jt-null"'+pAttr+'>[]</span>';
    const id='jtn'+Math.random().toString(36).slice(2);
    return '<span class="jt-node"'+pAttr+'><span class="jt-collapse" data-target="'+id+'">▼</span>'+jsonBrace(id,'[') +
      '<span id="'+id+'-placeholder" class="jt-placeholder" style="display:none">... '+jsonBrace(id,']')+'</span>' +
      '<span id="'+id+'" class="jt-children">\n' +
      val.map((v,idx)=>ni+renderJsonTree(v,depth+1,path+'['+idx+']')+(idx<val.length-1?',':'')).join('\n') +
      '\n' + i + jsonBrace(id,']')+'</span></span>';
  }
  const entries=node.entries; if (!entries.length) return '<span class="jt-null"'+pAttr+'>{}</span>';
  const id='jtn'+Math.random().toString(36).slice(2);
  return '<span class="jt-node"'+pAttr+'><span class="jt-collapse" data-target="'+id+'">▼</span>'+jsonBrace(id,'{') +
    '<span id="'+id+'-placeholder" class="jt-placeholder" style="display:none">... '+jsonBrace(id,'}')+'</span>' +
    '<span id="'+id+'" class="jt-children">\n' +
    entries.map(([k,child],idx)=>{
      const childPath = jsonPathSegment(path, k);
      return ni+'<span class="jt-key" data-path="'+escHtml(childPath)+'">"'+escHtml(k)+'"</span>: '+renderJsonTree(child,depth+1,childPath)+(idx<entries.length-1?',':'');
    }).join('\n') +
    '\n' + i + jsonBrace(id,'}')+'</span></span>';
}
// A bracket span tagged with its node id so the opening `{`/`[` and its matching
// closing `}`/`]` (and the collapsed-placeholder copy) share a hover group —
// fvBindMatch lights them together, the same mechanism the text formatters use.
function jsonBrace(id, ch) {
  return '<span class="jt-brace" data-g="'+id+'">'+ch+'</span>';
}
function addJsonToggleListeners() {
  document.querySelectorAll('.jt-collapse').forEach(el => {
    el.onclick = function() {
      const targetId = this.dataset.target;
      const t = document.getElementById(targetId);
      const p = document.getElementById(targetId + '-placeholder');
      if (t) {
        const isCollapsed = t.style.display === 'none';
        t.style.display = isCollapsed ? '' : 'none';
        if (p) p.style.display = isCollapsed ? 'none' : 'inline';
        this.textContent = isCollapsed ? '▼' : '▶';
      }
    };
  });
}
function jsonCopyOutput() {
  try {
    const raw = document.getElementById('json-input').value.trim();
    if (raw) {
      copyToClipboard(jsonDocText(raw, jsonShowsMinified));
      return;
    }
  } catch(e) {}
  copyToClipboard(document.getElementById('json-tree-output').innerText);
}
function jsonExpandAll() {
  document.querySelectorAll('.jt-children').forEach(e => {
    e.style.display = '';
    const p = document.getElementById(e.id + '-placeholder');
    if (p) p.style.display = 'none';
  });
  document.querySelectorAll('.jt-collapse').forEach(e => {
    e.textContent = '▼';
  });
}
function jsonCollapseAll() {
  document.querySelectorAll('.jt-children').forEach((e, i) => {
    if (i > 0) {
      e.style.display = 'none';
      const p = document.getElementById(e.id + '-placeholder');
      if (p) p.style.display = 'inline';
    }
  });
  document.querySelectorAll('.jt-collapse').forEach((e, i) => {
    if (i > 0) {
      e.textContent = '▶';
    }
  });
}

// --- Breadcrumb (11.1): click any node to see its JSON path ---
function jsonTreeClick(e) {
  const el = e.target.closest('[data-path]');
  const bc = document.getElementById('json-breadcrumb');
  if (!el || !bc) return;
  bc.textContent = el.getAttribute('data-path');
  bc.style.display = '';
}

// --- Find in JSON (11.1) ---
function jsonBuildPathIndex() {
  jsonPathElements = new Map();
  document.querySelectorAll('#json-tree-output [data-path]').forEach(el => {
    const p = el.getAttribute('data-path');
    if (!jsonPathElements.has(p)) jsonPathElements.set(p, []);
    jsonPathElements.get(p).push(el);
  });
}
// Pure: collects every path whose key name or leaf value contains `query` (case-insensitive). No DOM.
// `node` comes from jsonParseNodes.
function jsonFindMatches(node, query, path) {
  path = path === undefined ? '$' : path;
  const q = String(query).toLowerCase();
  if (!q) return [];
  let results = [];
  if (node.type === 'array') {
    node.items.forEach((v, idx) => { results = results.concat(jsonFindMatches(v, query, path+'['+idx+']')); });
  } else if (node.type === 'object') {
    node.entries.forEach(([k, child]) => {
      const childPath = jsonPathSegment(path, k);
      if (k.toLowerCase().indexOf(q) !== -1) results.push(childPath);
      results = results.concat(jsonFindMatches(child, query, childPath));
    });
  } else if (node.value.toLowerCase().indexOf(q) !== -1) {
    results.push(path);
  }
  return results;
}
function jsonExpandAncestors(el) {
  let node = el.parentElement;
  while (node && node.id !== 'json-tree-output') {
    if (node.classList && node.classList.contains('jt-children') && node.style.display === 'none') {
      node.style.display = '';
      const p = document.getElementById(node.id + '-placeholder');
      if (p) p.style.display = 'none';
      const toggle = document.querySelector('.jt-collapse[data-target="'+node.id+'"]');
      if (toggle) toggle.textContent = '▼';
    }
    node = node.parentElement;
  }
}
function jsonFind() {
  const input = document.getElementById('json-find-input');
  const q = input ? input.value.trim() : '';
  document.querySelectorAll('#json-tree-output .jt-find-match').forEach(el => el.classList.remove('jt-find-match','jt-find-current'));
  jsonFindResults = [];
  jsonFindIndex = -1;
  const countEl = document.getElementById('json-find-count');
  if (!q || !jsonLastParsed) { if (countEl) countEl.textContent = ''; return; }
  jsonFindResults = Array.from(new Set(jsonFindMatches(jsonLastParsed, q)));
  jsonFindResults.forEach(p => { (jsonPathElements.get(p) || []).forEach(el => el.classList.add('jt-find-match')); });
  if (!jsonFindResults.length) { if (countEl) countEl.textContent = 'No matches'; return; }
  jsonFindNav(1);
}
function jsonFindNav(delta) {
  if (!jsonFindResults.length) return;
  if (jsonFindIndex >= 0) {
    (jsonPathElements.get(jsonFindResults[jsonFindIndex]) || []).forEach(el => el.classList.remove('jt-find-current'));
  }
  jsonFindIndex = (jsonFindIndex + delta + jsonFindResults.length) % jsonFindResults.length;
  const els = jsonPathElements.get(jsonFindResults[jsonFindIndex]) || [];
  els.forEach(el => el.classList.add('jt-find-current'));
  if (els[0]) { jsonExpandAncestors(els[0]); els[0].scrollIntoView({block:'center'}); }
  const countEl = document.getElementById('json-find-count');
  if (countEl) countEl.textContent = (jsonFindIndex+1) + '/' + jsonFindResults.length;
}

// ============================================================


// --- AUTO-GENERATED ESM EXPORTS ---
window.jsonFormat = jsonFormat;
window.jsonMinify = jsonMinify;
window.jsonDocText = jsonDocText;
window.jsonParseNodes = jsonParseNodes;
window.renderJsonTree = renderJsonTree;
window.jsonPathSegment = jsonPathSegment;
window.jsonFindMatches = jsonFindMatches;
window.addJsonToggleListeners = addJsonToggleListeners;
window.jsonCopyOutput = jsonCopyOutput;
window.jsonExpandAll = jsonExpandAll;
window.jsonCollapseAll = jsonCollapseAll;
window.jsonFind = jsonFind;
window.jsonFindNav = jsonFindNav;
window.jsonRevealError = jsonRevealError;

export function init() {
  const pane = document.getElementById('json-output-pane');
  if (pane) pane.onclick = jsonTreeClick;
  // Hover-match `{`/`}` and `[`/`]` pairs — delegated on the (persistent) tree
  // container, so it keeps working across re-renders. Reuses fvBindMatch/.ft-hi.
  const tree = document.getElementById('json-tree-output');
  if (tree && typeof fvBindMatch === 'function') fvBindMatch(tree);
}
