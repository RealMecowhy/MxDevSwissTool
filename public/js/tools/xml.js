// XML FORMATTER
// ============================================================
let xmlLastDoc = null;
let xmlNodeIdMap = new WeakMap();
let xmlIdCounter = 0;
let xmlHideNamespaces = false;
let xmlXPathResults = [];
let xmlXPathIndex = -1;
// Copy hands over what the output pane shows: the minified text after Minify.
let xmlShowsMinified = false;

// ── parsing and serializing ─────────────────────────────────────────────────
// The DOM holds decoded values and forgets the XML declaration and the DOCTYPE,
// so writing it back means escaping again and taking those two from the source.
function xmlParse(raw) {
  const doc = new DOMParser().parseFromString(raw, 'application/xml');
  const parserError = doc.getElementsByTagName('parsererror');
  if (parserError.length > 0) throw new Error(parserError[0].textContent);
  return doc;
}
function xmlDeclaration(raw) {
  const m = /^\s*(<\?xml\s[^>]*\?>)/.exec(raw);
  return m ? m[1] : '';
}
function xmlDoctype(raw) {
  const m = /<!DOCTYPE[^>[]*(?:\[[\s\S]*?\]\s*)?>/.exec(raw);
  return m ? m[0] : '';
}
function xmlEscText(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;');
}
function xmlEscAttr(s) {
  return xmlEscText(s).replace(/"/g, '&quot;').replace(/\t/g, '&#9;').replace(/\n/g, '&#10;');
}

// The children to lay out on their own lines, or null when the whitespace in
// this element belongs to its content and the element has to stay as written:
// it holds text or CDATA, only spaces (`<sep> </sep>`), or xml:space="preserve".
function xmlLayoutChildren(node) {
  const kids = Array.from(node.childNodes);
  if (node.getAttribute('xml:space') === 'preserve') return null;
  if (kids.some(c => c.nodeType === 4 || (c.nodeType === 3 && c.nodeValue.trim()))) return null;
  if (kids.length === 1 && kids[0].nodeType === 3 && kids[0].nodeValue.indexOf('\n') === -1) return null;
  return kids.filter(c => c.nodeType !== 3);
}
function xmlOpenTag(node) {
  return '<' + node.nodeName + Array.from(node.attributes).map(a => ' ' + a.name + '="' + xmlEscAttr(a.value) + '"').join('');
}
// The node as written: no whitespace added or removed.
function xmlVerbatim(node) {
  if (node.nodeType === 3) return xmlEscText(node.nodeValue);
  if (node.nodeType === 4) return '<![CDATA[' + node.nodeValue + ']]>';
  if (node.nodeType === 8) return '<!--' + node.nodeValue + '-->';
  if (node.nodeType === 7) return '<?' + node.nodeName + ' ' + node.nodeValue + '?>';
  if (node.nodeType !== 1) return '';
  if (!node.childNodes.length) return xmlOpenTag(node) + ' />';
  return xmlOpenTag(node) + '>' + Array.from(node.childNodes).map(xmlVerbatim).join('') + '</' + node.nodeName + '>';
}
function serializeXmlPretty(node, depth) {
  const kids = node.nodeType === 1 ? xmlLayoutChildren(node) : null;
  if (!kids) return xmlVerbatim(node);
  if (!kids.length) return xmlOpenTag(node) + ' />';
  const i = '  '.repeat(depth), ni = '  '.repeat(depth + 1);
  return xmlOpenTag(node) + '>\n' +
    kids.map(c => ni + serializeXmlPretty(c, depth + 1)).join('\n') +
    '\n' + i + '</' + node.nodeName + '>';
}
function serializeXmlMin(node) {
  const kids = node.nodeType === 1 ? xmlLayoutChildren(node) : null;
  if (!kids) return xmlVerbatim(node);
  if (!kids.length) return xmlOpenTag(node) + ' />';
  return xmlOpenTag(node) + '>' + kids.map(serializeXmlMin).join('') + '</' + node.nodeName + '>';
}
// A whole document as text. Throws on XML that does not parse. Shared with the
// HAR Analyzer and the REST & WS Extractor.
function xmlDocText(raw, minify) {
  const parts = Array.from(xmlParse(raw).childNodes).map(n =>
    n.nodeType === 10 ? xmlDoctype(raw) : (minify ? serializeXmlMin(n) : serializeXmlPretty(n, 0)));
  return [xmlDeclaration(raw)].concat(parts).filter(Boolean).join(minify ? '' : '\n');
}
// The same document as the highlighted, collapsible tree.
function xmlDocHtml(raw, doc) {
  const line = s => s ? '<span class="xml-cdata">' + escHtml(s) + '</span>' : '';
  const parts = Array.from((doc || xmlParse(raw)).childNodes).map(n =>
    n.nodeType === 10 ? line(xmlDoctype(raw)) : renderXmlTree(n, 0));
  return [line(xmlDeclaration(raw))].concat(parts).filter(Boolean).join('\n');
}

function xmlResetInteractiveState() {
  xmlLastDoc = null;
  xmlNodeIdMap = new WeakMap();
  xmlIdCounter = 0;
  xmlXPathResults = [];
  xmlXPathIndex = -1;
  const countEl = document.getElementById('xml-xpath-count');
  if (countEl) countEl.textContent = '';
  // Nothing rendered means nothing to query — the XPath bar used to offer a
  // search over output that did not exist yet.
  const bar = document.getElementById('xml-find-bar');
  if (bar) bar.style.display = 'none';
}

function xmlFormat() {
  xmlShowsMinified = false;
  const raw = document.getElementById('xml-input').value.trim();
  if (!raw) {
    document.getElementById('xml-tree-output').innerHTML = '<div class="empty-output">Output will appear here…</div>';
    document.getElementById('xml-status').innerHTML = '';
    xmlResetInteractiveState();
    return;
  }
  try {
    const xmlDoc = xmlParse(raw);
    document.getElementById('xml-status').innerHTML = '<span class="badge badge-success">&#10003; Valid XML</span>';
    xmlLastDoc = xmlDoc;
    xmlNodeIdMap = new WeakMap();
    xmlIdCounter = 0;
    document.getElementById('xml-tree-output').innerHTML = xmlDocHtml(raw, xmlDoc);
    addXmlToggleListeners();
    const xfBar = document.getElementById('xml-find-bar');
    if (xfBar) xfBar.style.display = '';
    const xpathInput = document.getElementById('xml-xpath-input');
    if (xpathInput && xpathInput.value.trim()) xmlXPathEval();
  } catch(e) {
    document.getElementById('xml-status').innerHTML = '<span class="badge badge-error">&#10007; Invalid</span>';
    document.getElementById('xml-tree-output').innerHTML = '<div class="jt-error">Parse error: ' + escHtml(e.message) + '</div>';
    xmlResetInteractiveState();
  }
}

function xmlMinify() {
  try {
    const raw = document.getElementById('xml-input').value.trim();
    if (!raw) return;
    document.getElementById('xml-tree-output').innerHTML = '<span class="jt-str">' + escHtml(xmlDocText(raw, true)) + '</span>';
    xmlShowsMinified = true;
  } catch(e) {
    document.getElementById('xml-tree-output').innerHTML = '<div class="jt-error">Parse error: ' + escHtml(e.message) + '</div>';
  }
}

// `verbatim`: an ancestor holds text, so nothing may move onto its own line.
function renderXmlTree(node, depth, verbatim) {
  const i = '  '.repeat(depth), ni = '  '.repeat(depth+1);
  const brO = '<span class="xml-bracket">&lt;</span>';
  const brC = '<span class="xml-bracket">&gt;</span>';
  const brS = '<span class="xml-bracket">/&gt;</span>';
  const brE = '<span class="xml-bracket">&lt;/</span>';
  
  if (node.nodeType === 3) {
    const l = node.nodeValue.trim().toLowerCase();
    const cls = l && !isNaN(Number(l)) ? 'jt-num' : (l === 'true' || l === 'false' ? 'jt-bool' : 'jt-str');
    return '<span class="' + cls + '">' + escHtml(xmlEscText(node.nodeValue)) + '</span>';
  }
  if (node.nodeType === 4) {
    return '<span class="xml-cdata">' + brO + '![CDATA[' + escHtml(node.nodeValue) + ']]' + brC + '</span>';
  }
  if (node.nodeType === 8) {
    return '<span class="xml-comment">' + brO + '!--' + escHtml(node.nodeValue) + '--' + brC + '</span>';
  }
  if (node.nodeType === 7) {
    return '<span class="xml-cdata">' + brO + '?' + escHtml(node.nodeName + ' ' + node.nodeValue) + '?' + brC + '</span>';
  }
  if (node.nodeType === 1) {
    const xid = 'xid' + (xmlIdCounter++);
    xmlNodeIdMap.set(node, xid);
    const name = xmlDisplayName(node.nodeName);
    let attrs = '';
    for (let j = 0; j < node.attributes.length; j++) {
      const attr = node.attributes[j];
      if (xmlHideNamespaces && (attr.name === 'xmlns' || attr.name.indexOf('xmlns:') === 0)) continue;
      attrs += ' <span class="xml-attr-name">' + escHtml(xmlDisplayName(attr.name)) + '</span>=<span class="xml-attr-val">"' + escHtml(xmlEscAttr(attr.value)) + '"</span>';
    }
    const layout = verbatim ? null : xmlLayoutChildren(node);
    const children = layout || Array.from(node.childNodes);
    let inner;
    if (children.length === 0) {
      inner = brO + '<span class="xml-tag">' + name + '</span>' + attrs + ' ' + brS;
    } else if (!layout) {
      inner = brO + '<span class="xml-tag">' + name + '</span>' + attrs + brC +
        children.map(c => renderXmlTree(c, depth, true)).join('') +
        brE + '<span class="xml-tag">' + name + '</span>' + brC;
    } else {
      const id = 'xmln' + Math.random().toString(36).slice(2);
      // `data-g` links the opening tag name to its matching closing tag name
      // (and the collapsed-placeholder copy) so hovering one highlights the
      // pair — same fvBindMatch/.ft-hi mechanism as the text formatters.
      const tagName = '<span class="xml-tag" data-g="' + id + '">' + name + '</span>';
      const openingTag = brO + tagName + attrs + brC;
      const closingTag = brE + tagName + brC;
      inner = '<span class="jt-collapse" data-target="' + id + '">▼</span>' + openingTag +
        '<span id="' + id + '-placeholder" class="jt-placeholder" style="display:none">... ' + closingTag + '</span>' +
        '<span id="' + id + '" class="jt-children">\n' +
        children.map(c => ni + renderXmlTree(c, depth + 1)).filter(s => s.trim() !== '').join('\n') +
        '\n' + i + closingTag + '</span>';
    }
    return '<span class="xml-node" data-xid="' + xid + '">' + inner + '</span>';
  }
  return '';
}
function xmlDisplayName(name, hide) {
  const h = hide === undefined ? xmlHideNamespaces : hide;
  if (!h) return name;
  const idx = name.indexOf(':');
  return idx === -1 ? name : name.slice(idx + 1);
}

function addXmlToggleListeners() {
  document.querySelectorAll('#xml-tree-output .jt-collapse').forEach(el => {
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

// --- XPath evaluator (11.2): native document.evaluate, zero dependencies ---
function xmlExpandAncestors(el) {
  let node = el.parentElement;
  while (node && node.id !== 'xml-tree-output') {
    if (node.classList && node.classList.contains('jt-children') && node.style.display === 'none') {
      node.style.display = '';
      const p = document.getElementById(node.id + '-placeholder');
      if (p) p.style.display = 'none';
      const toggle = document.querySelector('.jt-collapse[data-target="' + node.id + '"]');
      if (toggle) toggle.textContent = '▼';
    }
    node = node.parentElement;
  }
}
function xmlXPathEval() {
  const input = document.getElementById('xml-xpath-input');
  const q = input ? input.value.trim() : '';
  document.querySelectorAll('#xml-tree-output .jt-find-match').forEach(el => el.classList.remove('jt-find-match', 'jt-find-current'));
  xmlXPathResults = [];
  xmlXPathIndex = -1;
  const countEl = document.getElementById('xml-xpath-count');
  if (!q || !xmlLastDoc) { if (countEl) countEl.textContent = ''; return; }
  let result;
  try {
    result = xmlLastDoc.evaluate(q, xmlLastDoc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null);
  } catch(e) {
    if (countEl) countEl.textContent = 'Invalid XPath';
    return;
  }
  const nodes = [];
  for (let i = 0; i < result.snapshotLength; i++) nodes.push(result.snapshotItem(i));
  // Only element nodes are rendered as their own tree node (data-xid) — attribute/text
  // matches are real matches too, just not individually highlightable in this tree view.
  xmlXPathResults = nodes.map(n => xmlNodeIdMap.get(n)).filter(id => id !== undefined);
  if (!xmlXPathResults.length) {
    if (countEl) countEl.textContent = nodes.length ? (nodes.length + ' match(es), not shown (not element nodes)') : 'No matches';
    return;
  }
  xmlXPathResults.forEach(xid => {
    const el = document.querySelector('#xml-tree-output .xml-node[data-xid="' + xid + '"]');
    if (el) el.classList.add('jt-find-match');
  });
  xmlXPathNav(1);
}
function xmlXPathNav(delta) {
  if (!xmlXPathResults.length) return;
  if (xmlXPathIndex >= 0) {
    const prevEl = document.querySelector('#xml-tree-output .xml-node[data-xid="' + xmlXPathResults[xmlXPathIndex] + '"]');
    if (prevEl) prevEl.classList.remove('jt-find-current');
  }
  xmlXPathIndex = (xmlXPathIndex + delta + xmlXPathResults.length) % xmlXPathResults.length;
  const el = document.querySelector('#xml-tree-output .xml-node[data-xid="' + xmlXPathResults[xmlXPathIndex] + '"]');
  if (el) { el.classList.add('jt-find-current'); xmlExpandAncestors(el); el.scrollIntoView({block:'center'}); }
  const countEl = document.getElementById('xml-xpath-count');
  if (countEl) countEl.textContent = (xmlXPathIndex + 1) + '/' + xmlXPathResults.length;
}
// --- Namespace prefix toggle (11.2) ---
function xmlToggleNamespaces() {
  const cb = document.getElementById('xml-hide-ns');
  xmlHideNamespaces = !!(cb && cb.checked);
  xmlFormat();
}

function xmlCopyOutput() {
  try {
    const raw = document.getElementById('xml-input').value.trim();
    if (raw) {
      copyToClipboard(xmlDocText(raw, xmlShowsMinified));
      return;
    }
  } catch(e) {}
  copyToClipboard(document.getElementById('xml-tree-output').innerText);
}

function xmlExpandAll() {
  document.querySelectorAll('#xml-tree-output .jt-children').forEach(e => {
    e.style.display = '';
    const p = document.getElementById(e.id + '-placeholder');
    if (p) p.style.display = 'none';
  });
  document.querySelectorAll('#xml-tree-output .jt-collapse').forEach(e => {
    e.textContent = '▼';
  });
}

function xmlCollapseAll() {
  document.querySelectorAll('#xml-tree-output .jt-children').forEach((e, i) => {
    if (i > 0) {
      e.style.display = 'none';
      const p = document.getElementById(e.id + '-placeholder');
      if (p) p.style.display = 'inline';
    }
  });
  document.querySelectorAll('#xml-tree-output .jt-collapse').forEach((e, i) => {
    if (i > 0) {
      e.textContent = '▶';
    }
  });
}

// ============================================================


// --- AUTO-GENERATED ESM EXPORTS ---
window.xmlFormat = xmlFormat;
window.xmlMinify = xmlMinify;
window.renderXmlTree = renderXmlTree;
window.xmlDocText = xmlDocText;
window.xmlDocHtml = xmlDocHtml;
window.addXmlToggleListeners = addXmlToggleListeners;
window.xmlCopyOutput = xmlCopyOutput;
window.xmlExpandAll = xmlExpandAll;
window.xmlCollapseAll = xmlCollapseAll;
window.xmlXPathEval = xmlXPathEval;
window.xmlXPathNav = xmlXPathNav;
window.xmlToggleNamespaces = xmlToggleNamespaces;
window.xmlDisplayName = xmlDisplayName;

export function init() {
  // Hover-match each opening tag with its closing tag — delegated on the
  // (persistent) tree container, so it survives re-renders. Reuses fvBindMatch.
  const tree = document.getElementById('xml-tree-output');
  if (tree && typeof fvBindMatch === 'function') fvBindMatch(tree);
}
