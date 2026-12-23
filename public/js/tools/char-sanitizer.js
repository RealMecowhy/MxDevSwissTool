// CHARACTER SANITIZER & MOJIBAKE FIXER LOGIC
// ============================================================

// Polish letters and punctuation in UTF-8, read with a single-byte codepage. The
// sequences come from the codepage tables of the browser. A byte the codepage does
// not define arrives as a C1 control character, like every 80-9F byte in ISO-8859-1.
const CS_MOJIBAKE_MAP = {};
[['CP1250', 'windows-1250'], ['CP1252', 'windows-1252'], ['ISO-8859-1', null]].forEach(([codepage, decoder]) => {
  const names = {
    '„': 'Opening Quote „', '”': 'Closing Quote ”', '–': 'En Dash –', '—': 'Em Dash —',
    '…': 'Ellipsis …', '’': 'Apostrophe ’', '\u00A0': 'NBSP Space'
  };
  Array.from('ąćęłńóśźżĄĆĘŁŃÓŚŹŻ').concat(Object.keys(names)).forEach(c => {
    const bytes = new TextEncoder().encode(c);
    const key = decoder ? new TextDecoder(decoder).decode(bytes) : String.fromCharCode(...bytes);
    if (!CS_MOJIBAKE_MAP[key]) {
      CS_MOJIBAKE_MAP[key] = { rep: c === '\u00A0' ? ' ' : c, desc: `${names[c] || c} (UTF-8 as ${codepage})` };
    }
  });
});
CS_MOJIBAKE_MAP['â€ '] = { rep: '”', desc: 'Closing Quote ” (UTF-8 as CP1252, last byte lost)' };

// Where the text holds a sequence of the map: { index: sequence }. Some correct text
// looks the same and is left alone, because its second character is punctuation:
//   HYVÄ…  a word in capitals never ends in a lower-case Polish letter, nor in Ó
//   «SMÅ»  the » closes a quotation that is open on this line
function csFindMojibake(text) {
  const found = {};
  let before = ''; // the last two characters, repaired
  let quote = false;
  let i = 0;
  while (i < text.length) {
    const char = text[i];
    const key = 'ÄÅÃĂĹâÂ'.includes(char) && [text.slice(i, i + 3), text.slice(i, i + 2)].find(k => CS_MOJIBAKE_MAP[k]);
    if (key) {
      const rep = CS_MOJIBAKE_MAP[key].rep;
      const wordEnd = key.charCodeAt(1) > 0x9F && !/\p{L}/u.test(text[i + key.length] || '');
      const inCapitals = (rep !== rep.toUpperCase() || rep === 'Ó') && /\p{Lu}{2}$/u.test(before);
      if (!(wordEnd && (inCapitals || (quote && '»›'.includes(key[1]))))) {
        found[i] = key;
        before = (before + rep).slice(-2);
        i += key.length;
        continue;
      }
    }
    if (char === '\n') quote = false;
    else if ('«»‹›'.includes(char) && text[i - 1] !== 'Â') quote = !quote;
    before = (before + char).slice(-2);
    i++;
  }
  return found;
}

// C0 Control Names
const CS_CTRL_NAMES = {
  0: 'NUL (Null)', 1: 'SOH (Start of Heading)', 2: 'STX (Start of Text)', 3: 'ETX (End of Text)',
  4: 'EOT (End of Transmission)', 5: 'ENQ (Enquiry)', 6: 'ACK (Acknowledge)', 7: 'BEL (Bell)',
  8: 'BS (Backspace)', 11: 'VT (Vertical Tab)', 12: 'FF (Form Feed)', 14: 'SO (Shift Out)',
  15: 'SI (Shift In)', 16: 'DLE (Data Link Escape)', 17: 'DC1 (Device Control 1)', 18: 'DC2 (Device Control 2)',
  19: 'DC3 (Device Control 3)', 20: 'DC4 (Device Control 4)', 21: 'NAK (Negative Acknowledge)', 22: 'SYN (Synchronous Idle)',
  23: 'ETB (End of Trans. Block)', 24: 'CAN (Cancel)', 25: 'EM (End of Medium)', 26: 'SUB (Substitute)',
  27: 'ESC (Escape)', 28: 'FS (File Separator)', 29: 'GS (Group Separator)', 30: 'RS (Record Separator)',
  31: 'US (Unit Separator)', 127: 'DEL (Delete)'
};

// Practical, category-level explanation of *why* a detected character is a problem —
// shown as a tooltip in the Statistics table (audit: results were "technical", the
// codepoint name alone doesn't say what actually breaks downstream).
const CS_WHY_MATTERS = {
  'invisible': 'Zero-width and invisible characters render as nothing but are still real characters — they can make exact-match comparisons (XPath/OQL "=" filters, deduplication keys, string equality checks) fail silently even though the text looks identical.',
  'control': 'Control characters are non-printable bytes. They frequently break CSV/log parsers or get rejected outright when the text is later parsed as XML/JSON.',
  'xml-invalid': 'This character is illegal in XML 1.0. Any XML parser — including the Mendix runtime — throws a hard parse error the moment this reaches it, often far from where the bad data actually originated.',
  'mojibake': 'The text was encoded as UTF-8 but decoded using a single-byte codepage (commonly CP1250) somewhere upstream — a sign that encoding metadata was lost or ignored in the pipeline.',
  'non-ascii': 'Flagged for visibility only — many non-ASCII characters (accented letters, e.g. Polish ą/ł) are perfectly valid data. Check case by case before assuming it is a problem.'
};

// Invisible Character Map
const CS_INVISIBLE_MAP = {
  '\u200B': { name: 'Zero-width Space (ZWSP)', label: 'ZWSP' },
  '\uFEFF': { name: 'Byte Order Mark (BOM)', label: 'BOM' },
  '\u200C': { name: 'Zero-width Non-joiner (ZWNJ)', label: 'ZWNJ' },
  '\u200D': { name: 'Zero-width Joiner (ZWJ)', label: 'ZWJ' },
  '\u200E': { name: 'Left-to-Right Mark (LRM)', label: 'LRM' },
  '\u200F': { name: 'Right-to-Left Mark (RLM)', label: 'RLM' },
  '\u2060': { name: 'Word Joiner (WJ)', label: 'WJ' },
  '\u00A0': { name: 'Non-breaking Space (NBSP)', label: 'NBSP' },
  '\u202F': { name: 'Narrow No-Break Space (NNBSP)', label: 'NNBSP' },
  '\u205F': { name: 'Medium Mathematical Space (MMSP)', label: 'MMSP' },
  '\u3000': { name: 'Ideographic Space (Japanese Space)', label: 'IDSP' },
  '\u00AD': { name: 'Soft Hyphen (SHY)', label: 'SHY' },
  '\uFFFC': { name: 'Object Replacement Character', label: 'ORC' },
  '\uFFFD': { name: 'Replacement Character (Invalid byte sequence)', label: 'REPL' }
};

// XML 1.0 valid character test (by full codepoint)
// #x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF]
function csIsValidXmlCp(cp) {
  return cp === 9 || cp === 10 || cp === 13 ||
    (cp >= 0x20 && cp <= 0xD7FF) ||
    (cp >= 0xE000 && cp <= 0xFFFD) ||
    (cp >= 0x10000 && cp <= 0x10FFFF);
}

// Private Use Area / Unicode noncharacter test (by full codepoint).
// These are "valid" XML tokens but almost always garbage injected by integrations.
function csSuspiciousCpLabel(cp) {
  if (cp >= 0xE000 && cp <= 0xF8FF) return 'PUA';
  if (cp >= 0xF0000 && cp <= 0xFFFFD) return 'PUA-A';
  if (cp >= 0x100000 && cp <= 0x10FFFD) return 'PUA-B';
  if (cp >= 0xFDD0 && cp <= 0xFDEF) return 'NONCHAR';
  if ((cp & 0xFFFE) === 0xFFFE) return 'NONCHAR'; // U+xFFFE / U+xFFFF in every plane
  return null;
}

// Match an escaped numeric character reference (&#14; / &#x0E;) at the start of a string.
// Returns { ref, cp } or null.
function csParseCharRef(s) {
  const m = /^&#(x[0-9A-Fa-f]+|[0-9]+);/.exec(s);
  if (!m) return null;
  const num = m[1];
  const cp = (num[0] === 'x' || num[0] === 'X') ? parseInt(num.slice(1), 16) : parseInt(num, 10);
  return { ref: m[0], cp };
}

let csCurrentTab = 'inspector';
let csAnalysisResult = null;
let csLocateCursor = {}; // statKey -> which occurrence "Locate" jumps to next (round-robin)

// Switch tab handler
function sanitizeSwitchTab(tabId) {
  csCurrentTab = tabId;
  const tabs = ['inspector', 'stats', 'output'];
  tabs.forEach(t => {
    const tabEl = document.getElementById('cs-tab-' + t);
    const panelEl = document.getElementById('cs-panel-' + t);
    if (tabEl) { tabEl.classList.toggle('active', t === tabId); tabEl.setAttribute('aria-selected', String(t === tabId)); }
    if (panelEl) {
      panelEl.style.display = (t === tabId) ? 'flex' : 'none';
    }
  });
}

// Clear all inputs/outputs
function sanitizeClearInput() {
  document.getElementById('char-sanitizer-input').value = '';
  document.getElementById('char-sanitizer-preview').innerHTML = '<div class="empty-output">Output will appear here…</div>';
  document.getElementById('char-sanitizer-status').innerHTML = '';
  document.getElementById('char-sanitizer-stats-summary').className = 'notice notice-info';
  document.getElementById('char-sanitizer-stats-summary').textContent = 'Analyze some text to view statistics.';
  document.getElementById('char-sanitizer-stats-table').style.display = 'none';
  document.getElementById('char-sanitizer-output-text').value = '';
  const summaryEl = document.getElementById('cs-clean-summary');
  if (summaryEl) summaryEl.textContent = '';
  csAnalysisResult = null;
  csLocateCursor = {};
  csMirrorStale = true;
  if (csMirror) csMirror.textContent = ''; // don't hold a copy of a cleared file
}

// 1-based {line, col} of a character index, for the Statistics table's Location column.
function csLineCol(text, index) {
  const before = text.slice(0, index);
  const nl = before.lastIndexOf('\n');
  const line = (before.match(/\n/g) || []).length + 1;
  const col = index - (nl === -1 ? -1 : nl);
  return { line, col };
}

// A hidden div holding the same text under the same font and width as the
// input, so a character's pixel offset can be measured instead of estimated.
// Counting newlines is not enough: the textarea soft-wraps, so a minified XML
// pasted as one long line has hundreds of visual rows but a single logical
// one — a line-based estimate then points at the top of the box while the
// character sits far below the visible area.
//
// Laying the text out is the whole cost (~1.4 s for a 1 MB file), so it is
// done once per analysis and reused: hovering across many characters after
// that is free. Rebuilt when the text changes or the pane is resized.
let csMirror = null;
let csMirrorWidth = '';
let csMirrorStale = true;

function csMirrorFor(ta) {
  const cs = getComputedStyle(ta);
  if (csMirror && !csMirrorStale && csMirrorWidth === cs.width) return csMirror;
  if (!csMirror) {
    csMirror = document.createElement('div');
    csMirror.setAttribute('aria-hidden', 'true');
    csMirror.style.position = 'absolute';
    csMirror.style.top = '-9999px';
    csMirror.style.left = '-9999px';
    csMirror.style.visibility = 'hidden';
    csMirror.style.whiteSpace = 'pre-wrap';
    csMirror.style.overflowWrap = 'break-word';
    document.body.appendChild(csMirror);
  }
  ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing',
   'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft',
   'borderTopWidth', 'borderLeftWidth', 'textIndent', 'tabSize'
  ].forEach(p => { csMirror.style[p] = cs[p]; });
  csMirror.style.width = cs.width;
  csMirror.textContent = ta.value;
  csMirrorWidth = cs.width;
  csMirrorStale = false;
  return csMirror;
}

// Pixel offset of the character at `index`, relative to the top of the text.
function csOffsetTopOf(ta, index) {
  const mirror = csMirrorFor(ta);
  const node = mirror.firstChild;
  if (!node) return 0;
  const from = Math.min(index, node.length - 1);
  const range = document.createRange();
  range.setStart(node, Math.max(0, from));
  range.setEnd(node, Math.min(from + 1, node.length));
  return range.getBoundingClientRect().top - mirror.getBoundingClientRect().top;
}

// Selects the occurrence in the raw input textarea and scrolls it into view.
// Textareas have no per-character highlighting, so a real text selection —
// the thing the user can then immediately copy or edit — is the honest
// equivalent of "point at this character". The selection is only painted while
// the textarea has focus, which is why this focuses it.
function csSelectInInput(start, length) {
  const ta = document.getElementById('char-sanitizer-input');
  if (!ta) return;
  ta.focus();
  ta.setSelectionRange(start, start + length);
  // setSelectionRange does not itself scroll a textarea. Centre the occurrence
  // instead of putting it on the first visible line, so the surrounding text
  // that gives it context stays on screen.
  const top = csOffsetTopOf(ta, start);
  ta.scrollTop = Math.max(0, top - ta.clientHeight / 2);
}

// Hovering a highlighted character in the Visual Inspector reveals it in the
// raw input on the left. The two panes scroll independently, so spotting a bad
// character on the right otherwise leaves you hunting for it on the left —
// and for anything past the first screenful the selection was simply out of
// view. Delegated and bound once, because the preview is rebuilt on every
// analysis run.
function csBindPreviewHover() {
  const pane = document.getElementById('char-sanitizer-preview');
  if (!pane || pane._csHoverBound) return;
  pane._csHoverBound = true;
  let timer = null;
  let lastIndex = -1;
  pane.addEventListener('mouseover', (e) => {
    const span = e.target.closest ? e.target.closest('[data-cs-index]') : null;
    if (!span) return;
    const index = parseInt(span.getAttribute('data-cs-index'), 10);
    if (index === lastIndex) return;
    lastIndex = index;
    clearTimeout(timer);
    // Short delay: sweeping the mouse towards one character crosses others on
    // the way, and each of those should not yank the input pane around.
    timer = setTimeout(() => {
      csSelectInInput(index, parseInt(span.getAttribute('data-cs-len'), 10) || 1);
    }, 120);
  });
  pane.addEventListener('mouseleave', () => { clearTimeout(timer); lastIndex = -1; });
}

// Click handler for a Statistics row's Location cell: jumps to the next
// occurrence of that exact character/issue (round-robin), so a count of 4
// is browsable one click at a time instead of only ever showing the first.
// csLocateCursor[key] holds the index of the occurrence CURRENTLY selected —
// absent until the first click, so the counter always matches what the
// textarea just selected (Ctrl+F "match N of M" semantics), never a preview
// of the next click.
function csJumpToOccurrence(statKey) {
  if (!csAnalysisResult) return;
  const list = csAnalysisResult.occurrences[statKey];
  if (!list || !list.length) return;
  const has = Object.prototype.hasOwnProperty.call(csLocateCursor, statKey);
  const cur = has ? (csLocateCursor[statKey] + 1) % list.length : 0;
  csLocateCursor[statKey] = cur;
  const occ = list[cur];
  csSelectInInput(occ.index, occ.length);
  renderStatsTable(); // refreshes the "i/N" counter on the clicked row
}

// Load a rich sample text with problems.
// U+100000 (PUA-B) is written as the surrogate pair uDBC0+uDC00 — jshint can't
// parse code-point escapes (backslash-u-braces) despite esversion 2022.
function sanitizeLoadSample() {
  const sampleText = `<?xml version="1.0" encoding="UTF-8"?>
<root>
  <!-- This file contains hidden errors, non-breaking spaces, and mojibake -->
  <record id="1">
    <status>Active\u200B</status> <!-- Contains invisible ZWSP (Zero Width Space) at the end -->
    <address>Main Street\u00A0100/12</address> <!-- Non-breaking space (NBSP) between street and number -->
    <name>John Doe</name>
    <description>User data \u00C4\u2026 and \u0139\u201A was encoded incorrectly: \u0102\u0142 and \u0139\u013D.</description> <!-- Polish mojibake -->
    <notes>Warning! Bell character\u0007 and end of file character\u001A are not allowed in XML 1.0.</notes> <!-- Control characters C0 -->
    <reference>LS&#14;102192\uDBC0\uDC00</reference> <!-- Escaped control char reference + Private Use Area char U+100000: invisible at byte level, rejected by XML parsers -->
  </record>
</root>`;
  document.getElementById('char-sanitizer-input').value = sampleText;
  sanitizeAnalyze();
}

// Run main character analysis
function sanitizeAnalyze() {
  const raw = document.getElementById('char-sanitizer-input').value;
  csMirrorStale = true; // the text changed, so the measuring mirror must be rebuilt

  // Hide empty state overlay if there is text
  const overlay = document.querySelector('#panel-char-sanitizer .empty-state-overlay');
  if (overlay) {
    overlay.style.display = raw ? 'none' : 'flex';
  }

  if (!raw) {
    sanitizeClearInput();
    return;
  }

  // Read options
  const optInvisible = document.getElementById('cs-opt-invisible').checked;
  const optControl = document.getElementById('cs-opt-control').checked;
  const optXml = document.getElementById('cs-opt-xml').checked;
  const optMojibake = document.getElementById('cs-opt-mojibake').checked;
  const optNonAscii = document.getElementById('cs-opt-nonascii').checked;
  const optShowMarkers = document.getElementById('cs-opt-show-markers').checked;

  const stats = {};
  const issues = [];
  const occurrences = {}; // statKey -> [{index, length}, …], for "locate in input"

  // Highlighting engine variables
  let htmlPreview = '';
  const maxPreviewLength = 50000;
  let isCapped = raw.length > maxPreviewLength;
  let renderLength = isCapped ? maxPreviewLength : raw.length;

  const mojibake = optMojibake ? csFindMojibake(raw) : {};

  // We iterate using codepoints / index to handle Mojibake, control characters, and surrogates
  let i = 0;
  while (i < raw.length) {
    let char = raw[i];
    let code = raw.charCodeAt(i);
    let nextCode = (i + 1 < raw.length) ? raw.charCodeAt(i + 1) : 0;
    
    let matchedIssue = null; // { category, name, label, matchLength, visualRepl }

    // 1. Check for Mojibake (multi-char sequence check first)
    if (mojibake[i]) {
      const seq = mojibake[i];
      matchedIssue = {
        category: 'mojibake',
        name: CS_MOJIBAKE_MAP[seq].desc,
        label: `MOJI:${CS_MOJIBAKE_MAP[seq].rep}`,
        matchLength: seq.length,
        visualRepl: seq
      };
    }

    // 1.5 Escaped numeric character references to invalid XML 1.0 characters (&#14; / &#x0E;)
    // Byte-level such a file looks clean (plain ASCII), but every XML parser rejects it on expansion.
    if (!matchedIssue && optXml && char === '&') {
      const refInfo = csParseCharRef(raw.slice(i, i + 12));
      if (refInfo && !csIsValidXmlCp(refInfo.cp)) {
        const ctrlName = CS_CTRL_NAMES[refInfo.cp] || `U+${refInfo.cp.toString(16).toUpperCase()}`;
        matchedIssue = {
          category: 'xml-invalid',
          name: `Escaped reference to a character not allowed in XML 1.0: ${refInfo.ref} = ${ctrlName}`,
          label: `XML-REF:${refInfo.ref}`,
          matchLength: refInfo.ref.length,
          visualRepl: refInfo.ref
        };
      }
    }

    // 2. Check for Single character issues
    if (!matchedIssue) {
      const charStr = raw[i];
      const cp = raw.codePointAt(i);
      const suspiciousLabel = csSuspiciousCpLabel(cp);

      if (optInvisible && CS_INVISIBLE_MAP[charStr]) {
        matchedIssue = {
          category: 'invisible',
          name: CS_INVISIBLE_MAP[charStr].name,
          label: CS_INVISIBLE_MAP[charStr].label,
          matchLength: 1,
          visualRepl: charStr
        };
      } else if (optXml && ((code >= 0 && code <= 31 && code !== 9 && code !== 10 && code !== 13) || code === 0xFFFE || code === 0xFFFF)) {
        // XML invalid character (specifically C0 controls or non-characters)
        const ctrlName = CS_CTRL_NAMES[code] || `U+${code.toString(16).toUpperCase()}`;
        matchedIssue = {
          category: 'xml-invalid',
          name: `Not allowed XML 1.0 character: ${ctrlName}`,
          label: `XML-ERR:0x${code.toString(16).toUpperCase()}`,
          matchLength: 1,
          visualRepl: charStr
        };
      } else if (optInvisible && suspiciousLabel) {
        // Private Use Area / noncharacter codepoints (incl. astral planes, e.g. U+100000)
        const cpHex = 'U+' + cp.toString(16).toUpperCase();
        matchedIssue = {
          category: 'invisible',
          name: suspiciousLabel === 'NONCHAR'
            ? `Unicode noncharacter (${cpHex})`
            : `Private Use Area character (${cpHex}) — undefined glyph, almost always injected garbage`,
          label: suspiciousLabel,
          matchLength: cp > 0xFFFF ? 2 : 1,
          visualRepl: String.fromCodePoint(cp)
        };
      } else if (optControl && ((code >= 0 && code <= 31 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159))) {
        // General C0/C1 control characters
        const ctrlName = CS_CTRL_NAMES[code] || `C1 Control 0x${code.toString(16).toUpperCase()}`;
        matchedIssue = {
          category: 'control',
          name: `Control character: ${ctrlName}`,
          label: `CTRL:0x${code.toString(16).toUpperCase()}`,
          matchLength: 1,
          visualRepl: charStr
        };
      } else if (optNonAscii && code > 127) {
        // General non-ASCII
        matchedIssue = {
          category: 'non-ascii',
          name: `Non-ASCII character (U+${code.toString(16).toUpperCase()})`,
          label: `U+${code.toString(16).toUpperCase()}`,
          matchLength: 1,
          visualRepl: charStr
        };
      }
    }

    // 3. Process the match
    if (matchedIssue) {
      const matchText = raw.slice(i, i + matchedIssue.matchLength);

      // Update statistics
      const statKey = `${matchedIssue.category}|${matchedIssue.name}|${matchedIssue.label}|${matchText}`;
      stats[statKey] = (stats[statKey] || 0) + 1;
      // Every occurrence's position, so the Statistics table can point back at
      // the input instead of only reporting an aggregate count.
      (occurrences[statKey] || (occurrences[statKey] = [])).push({ index: i, length: matchedIssue.matchLength });

      // Add to issues list
      issues.push({
        index: i,
        length: matchedIssue.matchLength,
        char: matchText,
        hex: Array.from(matchText).map(c => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' '),
        category: matchedIssue.category,
        name: matchedIssue.name,
        label: matchedIssue.label
      });

      // Append HTML highlight for visual preview (if within render cap)
      if (i < renderLength) {
        let displayStr = matchedIssue.label;
        
        // Custom visual representations
        if (matchedIssue.category === 'mojibake') {
          const mapRep = CS_MOJIBAKE_MAP[matchText];
          if (optShowMarkers) {
            displayStr = `${escHtml(matchText)}[→${mapRep.rep}]`;
          } else {
            displayStr = escHtml(matchText);
          }
        } else if (matchedIssue.category === 'invisible') {
          // Zero-width and PUA/noncharacter codepoints MUST show a label to be visible
          const isZeroWidth = (matchText === '\u200B' || matchText === '\uFEFF' || matchText === '\u200C' || matchText === '\u200D' || matchText === '\u200E' || matchText === '\u200F' || matchText === '\u2060' || matchText === '\u00AD' || !CS_INVISIBLE_MAP[matchText]);
          if (optShowMarkers || isZeroWidth) {
            displayStr = `[${matchedIssue.label}]`;
          } else {
            displayStr = escHtml(matchText);
          }
        } else if (matchedIssue.category === 'xml-invalid' && matchedIssue.matchLength > 1) {
          // Escaped character reference \u2014 the offending text is plain visible ASCII, keep it
          displayStr = escHtml(matchText);
        } else {
          // Controls and XML errors
          displayStr = optShowMarkers ? `[${matchedIssue.label}]` : '';
        }

        const cssClass = `char-highlight char-${matchedIssue.category}`;
        htmlPreview += `<span class="${cssClass}" data-cs-index="${i}" data-cs-len="${matchedIssue.matchLength}" data-tooltip="${escHtml(matchedIssue.name)} (${escHtml(matchedIssue.label)})">${displayStr}</span>`;
      }

      // Advance loop index
      i += matchedIssue.matchLength;
    } else {
      // Normal character
      if (i < renderLength) {
        htmlPreview += escHtml(char);
      }
      i++;
    }
  }

  // Handle preview cap warning
  if (isCapped) {
    htmlPreview += `\n\n<div class="jt-error" style="display:block;margin-top:var(--sp-3)">Preview truncated to 50,000 characters. The whole text (${window.mtFmtInt(raw.length)} characters) was analyzed.</div>`;
  }

  // Render Visual Preview
  document.getElementById('char-sanitizer-preview').innerHTML = htmlPreview || '<span style="color:var(--text-muted)">Empty text...</span>';
  csBindPreviewHover();

  // Build Stats Tab
  csAnalysisResult = { raw, issues, stats, occurrences };
  csLocateCursor = {};
  renderStatsTable();

  // Update badge and status
  const badgeContainer = document.getElementById('char-sanitizer-status');
  if (issues.length === 0) {
    badgeContainer.innerHTML = '<span class="badge badge-success">&#10003; Clean text</span>';
  } else {
    badgeContainer.innerHTML = `<span class="badge badge-error">&#10007; Issues found: ${issues.length}</span>`;
  }

  // Auto update sanitized output tab
  sanitizeOutput();
}

// Render Stats Table
function renderStatsTable() {
  const summaryEl = document.getElementById('char-sanitizer-stats-summary');
  const tableEl = document.getElementById('char-sanitizer-stats-table');
  const bodyEl = document.getElementById('char-sanitizer-stats-body');

  if (!csAnalysisResult || csAnalysisResult.issues.length === 0) {
    summaryEl.className = 'notice notice-success';
    summaryEl.innerHTML = '<strong>Congratulations!</strong> No suspicious or hidden characters found in the text.';
    tableEl.style.display = 'none';
    bodyEl.innerHTML = '';
    return;
  }

  summaryEl.className = 'notice notice-warning';
  summaryEl.innerHTML = `Detected <strong>${csAnalysisResult.issues.length}</strong> problematic characters (unique types: ${Object.keys(csAnalysisResult.stats).length}).`;

  let html = '';
  for (const key in csAnalysisResult.stats) {
    const parts = key.split('|');
    const category = parts[0];
    const name = parts[1];
    const label = parts[2];
    const matchText = parts[3];
    const count = csAnalysisResult.stats[key];

    // Format character column for visualization
    let charVisual = escHtml(matchText);
    if (category === 'invisible' && (matchText === '\u200B' || matchText === '\uFEFF' || matchText === '\u200C' || matchText === '\u200D' || matchText === '\u200E' || matchText === '\u200F' || matchText === '\u2060' || matchText === '\u00AD' || !CS_INVISIBLE_MAP[matchText])) {
      charVisual = `<span style="color:var(--text-muted);font-style:italic">[Invisible]</span>`;
    }

    const hexCodes = Array.from(matchText).map(c => 'U+' + c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')).join(' ');

    // Location: click to select that exact occurrence in the input on the left
    // (and scroll to it); a second click steps to the next occurrence, so a
    // count of 4 is browsable one at a time instead of only ever showing the first.
    const occList = csAnalysisResult.occurrences[key] || [];
    const cursor = csLocateCursor[key] || 0;
    const shown = occList[cursor % occList.length] || occList[0];
    const pos = shown ? csLineCol(csAnalysisResult.raw, shown.index) : null;
    const locationCell = pos
      ? `<button type="button" class="btn btn-ghost btn-xs" data-stat-key="${escHtml(key)}" style="font-family:var(--font-mono);font-size:0.72rem" title="Click to select this occurrence in the input on the left">
           Ln ${pos.line}, Col ${pos.col}${occList.length > 1 ? ` <span style="color:var(--text-muted)">(${(cursor % occList.length) + 1}/${occList.length})</span>` : ''}
         </button>`
      : '';

    const why = CS_WHY_MATTERS[category];
    const whyIcon = why ? `<span class="cs-why-icon" title="${escHtml(why)}">&#9432;</span>` : '';

    html += `<tr style="border-bottom:1px solid var(--border)">
      <td style="padding:var(--sp-2);font-family:var(--font-mono);font-weight:bold">${charVisual}</td>
      <td style="padding:var(--sp-2);font-family:var(--font-mono);font-size:0.75rem">${hexCodes}</td>
      <td style="padding:var(--sp-2)"><span class="badge" style="background:var(--bg-hover);color:var(--text-primary)">${category.toUpperCase()}</span>${whyIcon}</td>
      <td style="padding:var(--sp-2)">${escHtml(name)}</td>
      <td style="padding:var(--sp-2);text-align:right;font-weight:bold">${count}</td>
      <td style="padding:var(--sp-2)">${locationCell}</td>
    </tr>`;
  }

  bodyEl.innerHTML = html;
  tableEl.style.display = 'table';
  bodyEl.querySelectorAll('[data-stat-key]').forEach(btn => {
    btn.addEventListener('click', () => csJumpToOccurrence(btn.getAttribute('data-stat-key')));
  });
}

// Pure: turns the per-category change counts from sanitizeOutput()'s cleaning pass
// into a one-line human summary. Zero changes says so explicitly — never silence.
function csFormatCleanSummary(counts) {
  const total = counts.mojibake + counts.invisibleControl + counts.xml + counts.nbsp;
  if (total === 0) return 'No changes — nothing to clean for the selected options.';
  const parts = [];
  if (counts.mojibake) parts.push(counts.mojibake + ' mojibake character' + (counts.mojibake === 1 ? '' : 's') + ' repaired');
  if (counts.invisibleControl) parts.push(counts.invisibleControl + ' hidden/control character' + (counts.invisibleControl === 1 ? '' : 's') + ' removed');
  if (counts.xml) parts.push(counts.xml + ' invalid XML token' + (counts.xml === 1 ? '' : 's') + ' stripped');
  if (counts.nbsp) parts.push(counts.nbsp + ' NBSP' + (counts.nbsp === 1 ? '' : 's') + ' replaced with a normal space');
  return total + ' character' + (total === 1 ? '' : 's') + ' changed: ' + parts.join(', ') + '.';
}

// Generate Sanitized Output
function sanitizeOutput() {
  const summaryEl = document.getElementById('cs-clean-summary');
  if (!csAnalysisResult) {
    document.getElementById('char-sanitizer-output-text').value = '';
    if (summaryEl) summaryEl.textContent = '';
    return;
  }

  const cleanInvisible = document.getElementById('cs-clean-invisible').checked;
  const cleanMojibake = document.getElementById('cs-clean-mojibake').checked;
  const cleanXml = document.getElementById('cs-clean-xml').checked;
  const cleanNbsp = document.getElementById('cs-clean-nbsp').checked;

  let text = csAnalysisResult.raw;
  const counts = { mojibake: 0, invisibleControl: 0, xml: 0, nbsp: 0 };

  // 1. Repair Mojibake
  if (cleanMojibake) {
    let repaired = '', last = 0;
    Object.entries(csFindMojibake(text)).forEach(([index, seq]) => {
      repaired += text.slice(last, index) + CS_MOJIBAKE_MAP[seq].rep;
      last = Number(index) + seq.length;
      counts.mojibake++;
    });
    text = repaired + text.slice(last);
  }

  // 1.5 Strip escaped numeric references to invalid XML 1.0 characters (&#14; / &#x0E;)
  if (cleanXml) {
    text = text.replace(/&#(x[0-9A-Fa-f]+|[0-9]+);/g, (m, num) => {
      const cp = (num[0] === 'x' || num[0] === 'X') ? parseInt(num.slice(1), 16) : parseInt(num, 10);
      if (csIsValidXmlCp(cp)) return m;
      counts.xml++;
      return '';
    });
  }

  // 2. Perform character-by-character replacements
  let cleanedText = '';
  let i = 0;
  while (i < text.length) {
    let char = text[i];
    let code = text.charCodeAt(i);

    let stripChar = false;
    let replacementChar = null;

    // Check NBSP replacement
    if (cleanNbsp && char === '\u00A0') {
      replacementChar = ' ';
      counts.nbsp++;
    }

    // Check general invisible characters (ZWSP, BOM, etc.)
    if (!replacementChar && cleanInvisible && CS_INVISIBLE_MAP[char] && char !== '\u00A0') {
      stripChar = true;
      counts.invisibleControl++;
    }

    // Check Private Use Area / noncharacter codepoints (incl. astral planes)
    if (!replacementChar && !stripChar && cleanInvisible && csSuspiciousCpLabel(text.codePointAt(i))) {
      stripChar = true;
      counts.invisibleControl++;
    }

    // Check invalid XML 1.0 tokens
    if (!replacementChar && !stripChar && cleanXml) {
      // XML 1.0 criteria: #x9 | #xA | #xD | [#x20-#xD7FF] | [#xE000-#xFFFD] | [#x10000-#x10FFFF]
      const isValidXml = (code === 9 || code === 10 || code === 13 || 
                          (code >= 32 && code <= 55295) || 
                          (code >= 57344 && code <= 65533) || 
                          (code >= 65536 && code <= 1114111));
      
      // Keep valid surrogate pairs!
      let isSurrogate = false;
      if (code >= 0xD800 && code <= 0xDBFF) {
        if (i + 1 < text.length) {
          let nextCode = text.charCodeAt(i + 1);
          if (nextCode >= 0xDC00 && nextCode <= 0xDFFF) {
            isSurrogate = true;
          }
        }
      }

      if (!isValidXml && !isSurrogate) {
        stripChar = true;
        counts.xml++;
      }
    }

    // Check other control characters
    if (!replacementChar && !stripChar && cleanInvisible) {
      const isControl = ((code >= 0 && code <= 31 && code !== 9 && code !== 10 && code !== 13) || (code >= 127 && code <= 159));
      if (isControl) {
        stripChar = true;
        counts.invisibleControl++;
      }
    }

    if (replacementChar !== null) {
      cleanedText += replacementChar;
      i++;
    } else if (stripChar) {
      // Just skip this character (or skip surrogate pair)
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < text.length) {
        let nextCode = text.charCodeAt(i + 1);
        if (nextCode >= 0xDC00 && nextCode <= 0xDFFF) {
          i += 2;
          continue;
        }
      }
      i++;
    } else {
      // Keep character (or surrogate pair)
      if (code >= 0xD800 && code <= 0xDBFF && i + 1 < text.length) {
        let nextCode = text.charCodeAt(i + 1);
        if (nextCode >= 0xDC00 && nextCode <= 0xDFFF) {
          cleanedText += text.slice(i, i + 2);
          i += 2;
          continue;
        }
      }
      cleanedText += char;
      i++;
    }
  }

  document.getElementById('char-sanitizer-output-text').value = cleanedText;
  if (summaryEl) summaryEl.textContent = csFormatCleanSummary(counts);
}

// Copy Sanitized Output
function sanitizeCopyOutput() {
  const txt = document.getElementById('char-sanitizer-output-text').value;
  if (!txt) return;
  copyToClipboard(txt);
  
  // Show notification feedback on the button
  const statusEl = document.getElementById('char-sanitizer-status');
  const oldHTML = statusEl.innerHTML;
  statusEl.innerHTML = '<span class="badge badge-success">&#10003; Copied to clipboard!</span>';
  setTimeout(() => {
    statusEl.innerHTML = oldHTML;
  }, 2000);
}

// Download Sanitized Output as file
function sanitizeDownloadOutput() {
  const txt = document.getElementById('char-sanitizer-output-text').value;
  if (!txt) return;
  
  // Try to figure out if it was XML
  const isXml = txt.trim().startsWith('<');
  const filename = isXml ? 'cleansed_message.xml' : 'cleansed_text.txt';
  
  downloadText(txt, filename);
}


// --- AUTO-GENERATED ESM EXPORTS ---
window.sanitizeSwitchTab = sanitizeSwitchTab;
window.sanitizeClearInput = sanitizeClearInput;
window.sanitizeLoadSample = sanitizeLoadSample;
window.sanitizeAnalyze = sanitizeAnalyze;
window.renderStatsTable = renderStatsTable;
window.sanitizeOutput = sanitizeOutput;
window.csFormatCleanSummary = csFormatCleanSummary;
window.csFindMojibake = csFindMojibake;
window.CS_MOJIBAKE_MAP = CS_MOJIBAKE_MAP;
window.CS_WHY_MATTERS = CS_WHY_MATTERS;
window.sanitizeCopyOutput = sanitizeCopyOutput;
window.sanitizeDownloadOutput = sanitizeDownloadOutput;

export function init() {}
