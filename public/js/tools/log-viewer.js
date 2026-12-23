// LOG VIEWER
// ============================================================
let logAllEntries = [], logFilteredEntries = [];
// True once >1 distinct file is loaded (chronological merge) — gates the
// per-row file-origin badge so single-file logs stay uncluttered.
let logMultiFileActive = false;
// Cache of filename → short badge label, so two files sharing a long common
// prefix still render distinguishable abbreviations without recomputing per row.
let logFileBadgeCache = new Map();
function logFileBadgeLabel(file) {
  const key = file || '';
  if (logFileBadgeCache.has(key)) return logFileBadgeCache.get(key);
  const base = key.replace(/\.[^./\\]+$/, '').split(/[\\/]/).pop() || key;
  const label = base.length > 14 ? base.slice(0, 13) + '…' : base;
  logFileBadgeCache.set(key, label);
  return label;
}
// Parser normalizes WARNING -> WARN, so the filter set only needs WARN
let logActiveLevels = new Set(['TRACE','DEBUG','INFO','WARN','ERROR','CRITICAL']);
// Pinned lines for cross-filter navigation. Keyed by file#line (unique across the
// merged multi-file timeline); the value snapshots what the bookmark list shows so
// the map survives filter changes and re-renders independently of logFilteredEntries.
let logBookmarks = new Map();
function logBookmarkKey(e) { return (e.file || '') + '#' + e.line; }
// Quotes a value for safe embedding in an inline-handler argument (mirrors
// logInsightsAttr — file names could in theory carry quotes/backslashes).
function logJsStr(s) { return "'" + String(s == null ? '' : s).replace(/\\/g, '\\\\').replace(/'/g, "\\'") + "'"; }

// What the Data Hub bar tells the other tools this file is. The extension only ever
// distinguished Studio Pro CSV from a live log; a Grafana export is recognized by
// content, so it has to be asked about before the name is trusted.
function logDetectSourceFormat(name, text) {
  const parser = window.createMendixLogParser ? window.createMendixLogParser() : null;
  if (parser) {
    const fmt = parser.detectFormat(text);
    if (fmt.indexOf('grafana-') === 0) return fmt;
  }
  return name.toLowerCase().endsWith('.csv') ? 'csv' : 'live';
}

// Reads a file as text, transparently gunzipping .gz archives (Mendix Cloud log downloads).
// A .gz carries no trustworthy size, and text compresses ~20:1, so a 30 MB download
// can be 600 MB of log — past what one tab can hold as a string. The bytes are
// counted as they are inflated and the read stops at the cap with advice, instead
// of the tab dying silently.
const LOG_MAX_TEXT_BYTES = 512 * 1024 * 1024;
async function logReadFileText(f, maxBytes) {
  if (f.name.toLowerCase().endsWith('.gz')) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('This browser does not support gzip decompression (DecompressionStream)');
    }
    const cap = maxBytes || LOG_MAX_TEXT_BYTES;
    // Read by hand rather than through Response.text(): an error raised inside the
    // pipe comes out of Response as a bare "Failed to fetch", losing the advice.
    const reader = f.stream().pipeThrough(new DecompressionStream('gzip')).getReader();
    const decoder = new TextDecoder('utf-8');
    const parts = [];
    let seen = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      seen += value.length;
      if (seen > cap) {
        reader.cancel().catch(() => {});
        throw new Error(f.name + ' expands to more than ' + Math.round(cap / 1048576) + ' MB of text — too large for one browser tab. ' +
          'Split the file, or download a narrower time range (in Grafana or the Mendix Portal) and open that.');
      }
      parts.push(decoder.decode(value, { stream: true }));
    }
    parts.push(decoder.decode());
    return parts.join('');
  }
  return await f.text();
}
window.logReadFileText = logReadFileText;
function logLoadFiles(files) {
  showLoader('Reading files...');
  (async () => {
    const list = Array.from(files);
    // A log already on screen is replaced, not silently merged into: a second file
    // used to join the first while the Data Hub described only the newcomer. The
    // previous state is kept for Undo / Merge instead (logOfferUndo).
    const prev = logAllEntries.length ? logSnapshot() : null;
    if (prev) logClearState();
    const loaded = [];
    // The Data Hub carries ONE file; with a multi-file drop the last one that
    // actually parsed is shared and the rest are reported as staying here.
    let shareable = null;
    // Files that gave nothing while no log was on screen: what they said there is gone
    // once a log is, so it is repeated as a toast.
    const unread = [];
    // Sequential to keep file order deterministic before the timestamp merge-sort
    for (const f of list) {
      try {
        showLoader('Parsing ' + f.name + '...');
        const text = logLf(await logReadFileText(f));
        const before = logAllEntries.length;
        const parsed = logParseContent(text, f.name);
        const added = logAllEntries.length - before;
        if (added > 0) {
          loaded.push({ text: text, name: f.name, parsed: parsed });
          shareable = {
            name: f.name,
            // .gz reports its compressed size, which would misdescribe the text
            // the other tools receive, so measure the decompressed string.
            size: f.name.toLowerCase().endsWith('.gz') ? text.length : f.size,
            text: text,
            parsed: parsed,
            records: added,
            format: logDetectSourceFormat(f.name, text)
          };
        } else if (!before) {
          unread.push(logUnreadReason(parsed, f.name));
        }
      } catch (err) {
        console.error('Failed to load ' + f.name, err);
        window.mtToast('Could not read "' + f.name + '": ' + err.message, 'error');
      }
    }
    // A file that failed to parse must not cost the log that was on screen.
    if (prev || shareable) unread.forEach(why => window.mtToast(why, 'warning'));
    if (prev && !shareable) { logRestore(prev); hideLoader(); return; }
    // Sharing the decompressed text is what lets the other log tools consume a
    // .gz download at all — only the Log Viewer knows how to unpack one.
    if (shareable && window.mtHub) {
      window.mtHub.setSource(Object.assign({ origin: 'log-viewer', siblings: loaded.length - 1 }, shareable));
    }
    hideLoader();
    if (prev && shareable) logOfferUndo(prev, logReplacedMessage(prev.entries, logFilesLabel(logAllEntries)), loaded);
  })();
}
// Cross-link / Data Hub entry point: parse raw log text as if it were a dropped
// file, mirroring lqeLoadText / mftLoadText / wsreLoadText. It replaces what is on
// screen: appending made the Data Hub's "re-parse the same file" double every
// record (55,248 → 110,496), although its own prompt promises a replace.
function logLoadText(text, filename, parsed) {
  const prev = logAllEntries.length ? logSnapshot() : null;
  if (prev) logClearState();
  logParseContent(text, filename || 'shared.log', parsed);
  hideLoader();
  if (prev) logOfferUndo(prev, logReplacedMessage(prev.entries, filename || 'shared.log'), null);
}
// Re-opening the file already on screen (the Data Hub's "re-parse") loses none of
// the log, only its filters and bookmarks — say that, not "replaced X with X".
function logReplacedMessage(prevEntries, newLabel) {
  const oldLabel = logFilesLabel(prevEntries);
  return oldLabel === newLabel
    ? 'Reloaded ' + newLabel + ' — filters and bookmarks were reset.'
    : 'Replaced ' + oldLabel + ' with ' + newLabel + '.';
}

// ── Undo for the two actions that throw a loaded log away: Clear, and loading over it ──
// The previous entries are kept by reference, not copied, and only the toast's
// buttons hold the snapshot, so the memory goes when the toast does. Any newer
// parse or restore bumps logUndoGen, which turns an older toast's Undo stale.
let logUndoGen = 0;
function logSnapshot() {
  const val = id => document.getElementById(id).value;
  return {
    entries: logAllEntries, multi: logMultiFileActive,
    bookmarks: new Map(logBookmarks), levels: new Set(logActiveLevels),
    search: val('log-search'), from: val('log-time-from'), to: val('log-time-to'),
    node: val('log-node-filter'), date: val('log-date-filter'), mode: logSearchMode,
    hub: window.mtHub ? window.mtHub.getSource() : null
  };
}
function logRestore(s) {
  logClearState();
  logUndoGen++;
  logAllEntries = s.entries;
  logMultiFileActive = s.multi;
  logBookmarks = s.bookmarks;
  logActiveLevels = new Set(s.levels);
  logSyncLevelChips();
  logSetSearchMode(s.mode || 'filter');
  document.getElementById('log-search').value = s.search;
  document.getElementById('log-time-from').value = s.from;
  document.getElementById('log-time-to').value = s.to;
  document.getElementById('log-node-filter').value = s.node;
  logBuildDateFilter();
  document.getElementById('log-date-filter').value = s.date;
  logShowLoaded();
  if (window.mtHub) {
    const now = window.mtHub.getSource();
    if (s.hub) window.mtHub.setSource(s.hub);
    else if (now && now.origin === 'log-viewer') window.mtHub.clear();
  }
}
// "logs_A.txt", or "logs_A.txt (+1 more)" for a merged timeline.
function logFilesLabel(entries) {
  const files = new Set();
  for (const e of entries) files.add(e.file || 'log');
  const first = files.values().next().value || 'log';
  return files.size > 1 ? first + ' (+' + (files.size - 1) + ' more)' : first;
}
function logOfferUndo(snap, message, loaded) {
  const gen = ++logUndoGen;
  const stale = () => gen !== logUndoGen;
  const expired = () => window.mtToast('Nothing to undo — the log has changed since.', 'warning');
  const actions = [{ label: 'Undo', onClick: () => stale() ? expired() : logRestore(snap) }];
  if (loaded && loaded.length) {
    actions.push({ label: 'Merge instead', onClick: () => {
      if (stale()) return expired();
      logRestore(snap);
      loaded.forEach(l => logParseContent(l.text, l.name, l.parsed));
      logShareMerged(loaded[loaded.length - 1]);
    } });
  }
  window.mtToast(message, 'info', { actions: actions, duration: 10000 });
}
// The Data Hub carries one file, so a merged timeline shares its newest file and
// says how many others stay here — the same honest wording as a multi-file drop.
function logShareMerged(last) {
  if (!window.mtHub) return;
  const files = new Set(logAllEntries.map(e => e.file));
  window.mtHub.setSource({
    origin: 'log-viewer', name: last.name, size: last.text.length, text: last.text, parsed: last.parsed,
    records: logAllEntries.filter(e => e.file === last.name).length,
    format: logDetectSourceFormat(last.name, last.text), siblings: files.size - 1
  });
}
function logHandleDrop(e) {
  e.preventDefault();
  document.getElementById('log-container').classList.remove('drag-over');
  const files = Array.from(e.dataTransfer.files).filter(f => {
    const fn = f.name.toLowerCase();
    return fn.endsWith('.log') || fn.endsWith('.txt') || fn.endsWith('.csv') || fn.endsWith('.gz') || f.type === 'text/plain' || f.type === 'text/csv' || f.type === '';
  });
  if (files.length) logLoadFiles(files);
}

// Line endings as the shared parser counts them. Its record offsets point into this
// text, so the viewer has to hold the same string it cut the rows from.
function logLf(text) {
  return text.indexOf('\r') === -1 ? text : text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

// One parser for every log tool (wave 36): the shared parser reads the file, this only
// maps its records onto viewer rows. `raw` — what search, export and the correlation-id
// lookup read — is cut out of the text between one record's offset and the next.
// Grafana exports carry no offsets: one export row is one record, so the record number
// is the only position there is, and the true raw line is Grafana's envelope, which is
// noise to a reader — the row is rebuilt in the shape the rest of the app speaks.
function logRecordsToEntries(records, text, filename) {
  const entries = new Array(records.length);
  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    let msg = r.cause ? r.message + '\n' + r.cause : r.message;
    // Continuation lines lose their indentation, as they always did in the viewer.
    msg = msg.indexOf('\n') === -1 ? msg.trim() : msg.split('\n').map(s => s.trim()).join('\n').trim();
    const level = r.level || 'INFO';
    const node = r.logNode || 'Runtime';
    let raw, src, srcCsv = false;
    if (r.offset === undefined) {
      raw = (r.timestamp ? r.timestamp + '  ' : '') + level + ' - ' + node + ': ' + r.message;
    } else {
      raw = text.slice(r.offset, i + 1 < records.length && records[i + 1].offset !== undefined ? records[i + 1].offset : text.length).trimEnd();
      const isCsv = /^"?[A-Za-z]+"?,/.test(raw);
      if (isCsv || r.json) {
        // In a CSV or JSON line quotes and line breaks are escaped and the date is written
        // another way, so text copied from the row was not found in it. Search reads the
        // record as it is shown; the export needs the line itself.
        src = raw;
        srcCsv = isCsv;
        raw = (r.timestamp ? r.timestamp + '  ' : '') + level + ' - ' + node + ': ' + (r.cause ? r.message + '\n' + r.cause : r.message);
      }
      // Blank lines inside a record are dropped by the parser; drop them from raw too.
      if (raw.indexOf('\n') !== -1) raw = raw.replace(/\n[ \t]*(?=\n)/g, '');
    }
    entries[i] = {
      line: r.line === undefined ? i + 1 : r.line,
      ts: r.timestamp || '', level: level, node: node, msg: msg, raw: raw, file: filename,
      stackLines: (msg.match(/\n/g) || []).length
    };
    if (src !== undefined) { entries[i].src = src; entries[i].srcCsv = srcCsv; }
  }
  return entries;
}
window.logRecordsToEntries = logRecordsToEntries;

// Entries -> a log file the tools can open again, for the export and the hand-offs.
// Studio Pro rows go out as they came in, under the header that says what they are. Next
// to lines of another log a CSV row would not be read, so there it becomes a log line.
function logEntriesToText(entries) {
  if (entries.length && entries.every(e => e.srcCsv)) {
    return 'Type,TimeStamp,LogNode,Message,Cause\n' + entries.map(e => e.src).join('\n');
  }
  return entries.map(e => {
    if (!e.srcCsv) return e.src || e.raw;
    return e.raw.replace(/^(\d{2})\/(\d{2})\/(\d{4}) /, '$3-$2-$1 ');
  }).join('\n');
}
window.logEntriesToText = logEntriesToText;

// Why a file gave no entries.
function logUnreadReason(res, filename) {
  return filename + ': ' + (window.mtLogUnread(res.format) || 'no log entry could be read from this file.');
}

// Returns the shared parser's result, which the Data Hub hands to the other log tools.
// `parsed` — records the Hub already holds for this very text — skips the parse; their
// offsets still fit, because the parser normalizes line endings exactly as logLf does.
function logParseContent(text, filename, parsed) {
  text = logLf(text);
  const res = parsed || window.createMendixLogParser().parse(text);
  const entries = logRecordsToEntries(res.records, text, filename);

  // An unrecognized format used to land as ONE entry with every other line folded into it
  // as a stack frame — a 1581-line Grafana export shown as a single INFO row, reported as
  // a clean parse. The silence was the real bug: a format we cannot read has to say so.
  // Counted from the message, the same way the row's own "Show N frames" toggle counts.
  if (entries.length === 1) {
    const folded = (entries[0].msg.match(/\n/g) || []).length;
    if (folded >= 20) {
      window.mtToast('Only 1 entry was recognized in "' + filename + '", with ' + folded +
        ' lines folded into it. This usually means the file is an export from another tool ' +
        '(Grafana, Kibana, a spreadsheet) rather than a raw Mendix log.', 'warning');
    }
  }

  if (entries.length === 0) {
    const why = logUnreadReason(res, filename);
    // The message takes the place of the rows, so over a loaded log it is a toast.
    if (logAllEntries.length) { window.mtToast(why, 'warning'); return res; }
    document.getElementById('log-virtual-list').innerHTML =
      '<div style="padding:var(--sp-8);text-align:center;color:var(--danger)">' + window.escHtml(why) + '</div>';
    document.getElementById('log-virtual-list').style.display = 'block';
    document.getElementById('log-empty-state').style.display  = 'none';
    return res;
  }

  logAllEntries = [...logAllEntries, ...entries];

  // When logs come from multiple files, merge them chronologically so an
  // incident spanning several files reads as one timeline.
  const distinctFiles = new Set(logAllEntries.map(e => e.file));
  logMultiFileActive = distinctFiles.size > 1;
  if (logMultiFileActive) {
    logSortByTime(logAllEntries);
  }

  logBuildDateFilter();
  logShowLoaded();
  return res;
}

// Sorts merged entries by time, in place. Date.parse is not used: it reads 05/09/2026 as
// 9 May and gives nothing for 27/09/2026. An entry without a full date stays behind the
// one before it in its own file; a file with no date at all goes to the end.
function logSortByTime(entries) {
  const last = new Map();
  entries.forEach(e => {
    if (e._t === undefined) {
      const zone = /([+-])(\d{2}):(\d{2})$/.exec(e.ts);
      const t = mtTsToMs(e.ts) - (zone ? (zone[1] === '-' ? -1 : 1) * (Number(zone[2]) * 60 + Number(zone[3])) * 60000 : 0);
      e._t = !isNaN(t) ? t : last.has(e.file) ? last.get(e.file) : Infinity;
    }
    last.set(e.file, e._t);
  });
  return entries.sort((a, b) => a._t === b._t ? 0 : a._t - b._t);
}
window.logSortByTime = logSortByTime;

// Everything the view needs once logAllEntries holds a log — after a parse, and
// after an Undo puts a previous log back. A newer log also makes any pending Undo
// stale (logUndoGen).
function logShowLoaded() {
  logUndoGen++;
  logAssignMs(logAllEntries);
  logBuildChart();
  logApplyFilters();
  const insTab = document.getElementById('log-tab-insights');
  if (insTab && insTab.style.display !== 'none') logRenderInsights();
  const mtxTab = document.getElementById('log-tab-matrix');
  if (mtxTab && mtxTab.style.display !== 'none') logRenderMatrix();
  logUpdateBookmarkBar();
  document.getElementById('log-stats').style.display = 'flex';
  document.getElementById('log-analyze-btn').style.display = 'inline-flex';
  document.getElementById('log-anon-copy-btn').style.display = 'inline-flex';
  document.getElementById('log-send-anon-btn').style.display = 'inline-flex';
  document.getElementById('log-empty-state').style.display = 'none';
  document.getElementById('log-virtual-list').style.display = 'block';
  logSetDataDependentUI(true);
  logUpdateInsightsCount();
}

// Search, level chips, the time range, the node filter and the date select are
// all no-ops with nothing loaded — the empty Log Viewer used to present the full
// filter bar plus an enabled Export and Clear over zero rows, and clicking Export
// there did nothing at all: no file, no toast, no explanation. Same rule the app
// already applies to Aggregate Errors and the two Anonymize buttons.
function logSetDataDependentUI(hasData) {
  const bar = document.getElementById('log-filter-toolbar');
  if (bar) bar.style.display = hasData ? '' : 'none';
  ['log-export-btn', 'log-clear-btn'].forEach(function (id) {
    const b = document.getElementById(id);
    if (b) b.disabled = !hasData;
  });
  // With a log on screen another file replaces this one (with Undo), so the button
  // says so. It is never the primary action: the empty state's Browse Files is, and
  // once a log is loaded the next step is analysis, not loading another.
  const load = document.getElementById('log-load-btn');
  if (load) {
    load.title = hasData ? 'Load another log in place of this one — Undo and Merge instead are offered afterwards' : '';
    const label = document.getElementById('log-load-label');
    if (label) label.textContent = hasData ? 'Replace Log…' : 'Load Log File';
  }
}
function logBuildDateFilter() {
  // ISO from live logs, day/month/year from a Studio Pro CSV export.
  const dates = [...new Set(logAllEntries.map(e => { const m = e.ts.match(/(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4})/); return m ? m[1] : null; }).filter(Boolean))];
  const sel = document.getElementById('log-date-filter'), cur = sel.value;
  sel.innerHTML = '<option value="">All dates</option>';
  dates.forEach(d => { const o = document.createElement('option'); o.value = d; o.textContent = d; if (d === cur) o.selected = true; sel.appendChild(o); });
}
// Grafana's legend convention, which Mendix developers already know: a click shows
// only that level, Shift/Ctrl/Cmd+click adds or removes it, and clicking the only
// active level brings every level back. A plain toggle made the first instinct —
// "show me the errors" — hide them instead, with the stream looking unchanged.
function logToggleLevel(level, btn, ev) {
  const additive = !!(ev && (ev.shiftKey || ev.ctrlKey || ev.metaKey));
  if (additive) {
    if (logActiveLevels.has(level)) logActiveLevels.delete(level); else logActiveLevels.add(level);
  } else if (logActiveLevels.size === 1 && logActiveLevels.has(level)) {
    logActiveLevels = new Set(LOG_LEVEL_ORDER);
  } else {
    logActiveLevels = new Set([level]);
  }
  logSyncLevelChips();
  logApplyFilters();
}
// Scoped to this tool's own chips: the same .level-filter-btn class dresses the
// Nginx and other tools' chips, whose handlers are their own.
function logSyncLevelChips() {
  document.querySelectorAll('#panel-log-viewer .level-filter-btn[onclick^="logToggleLevel"]').forEach(function (b) {
    const m = /'([A-Z]+)'/.exec(b.getAttribute('onclick'));
    if (m) b.classList.toggle('active', logActiveLevels.has(m[1]));
  });
}
function logToggleAllLevels(val) {
  ['TRACE','DEBUG','INFO','WARN','ERROR','CRITICAL'].forEach(l => {
    const btn = document.querySelector('.level-filter-btn[onclick*="\''+l+'\'"]');
    if (val) { logActiveLevels.add(l); if(btn) btn.classList.add('active'); }
    else { logActiveLevels.delete(l); if(btn) btn.classList.remove('active'); }
  });
  logApplyFilters();
}
// ── SEARCH MODE ───────────────────────────────────────────────────────────
// 'filter' (the default, and how the stream has always worked) drops the lines
// that do not match, so everything on screen is a hit. 'highlight' keeps every
// line, marks the hits and steps between them — which is what you want when the
// question is "what happened around this error", not "show me only this error".
// Stepping between hits only makes sense in highlight mode: under 'filter' the
// next hit is always the next row.
let logSearchMode = 'filter';
let logHitIndices = [];
let logHitCursor = 0;

function logSetSearchMode(mode) {
  if (mode !== 'filter' && mode !== 'highlight') return;
  logSearchMode = mode;
  const f = document.getElementById('log-mode-filter');
  const h = document.getElementById('log-mode-highlight');
  if (f) { f.classList.toggle('active', mode === 'filter'); f.setAttribute('aria-pressed', String(mode === 'filter')); }
  if (h) { h.classList.toggle('active', mode === 'highlight'); h.setAttribute('aria-pressed', String(mode === 'highlight')); }
  logHitCursor = 0;
  logApplyFilters();
}

// Enter steps to the next hit, Shift+Enter to the previous one — the find-bar
// reflex. Only bound in highlight mode; under 'filter' there is nothing to step
// through, so Enter is left alone.
function logSearchKey(ev) {
  if (ev.key !== 'Enter' || logSearchMode !== 'highlight') return;
  ev.preventDefault();
  if (logFilterTimer) logApplyFilters();
  logGotoHit(ev.shiftKey ? -1 : 1);
}

// A time field reports "HH:MM" when the seconds are zero, and the bounds are
// compared as text against the line's HH:MM:SS — where "10:00:00" > "10:00" would
// drop the first second of an upper bound. Padded here so both sides agree.
function logTimeBound(v) {
  v = (v || '').trim();
  return /^\d{2}:\d{2}$/.test(v) ? v + ':00' : v;
}

// Typing in a filter field: the stream is rebuilt once the typing pauses, not per letter.
let logFilterTimer = null;
function logApplyFiltersSoon() {
  clearTimeout(logFilterTimer);
  logFilterTimer = setTimeout(logApplyFilters, 200);
}
window.logApplyFiltersSoon = logApplyFiltersSoon;

function logApplyFilters() {
  clearTimeout(logFilterTimer);
  logFilterTimer = null;
  const search = document.getElementById('log-search').value.toLowerCase();
  const from = logTimeBound(document.getElementById('log-time-from').value);
  const to = logTimeBound(document.getElementById('log-time-to').value);
  const node = document.getElementById('log-node-filter').value.toLowerCase();
  const date = document.getElementById('log-date-filter').value;
  const narrowBySearch = search && logSearchMode === 'filter';
  logFilteredEntries = logAllEntries.filter(e => {
    if (logActiveSignatureKey) {
      const key = logActiveSignatureKey.indexOf(LOG_SLOW_KEY) === 0 ? logSlowQueryKey(e.msg) : logGetSignature(e).key;
      if (key !== logActiveSignatureKey) return false;
    }
    if (logActiveMechanisms && !logActiveMechanisms.has(logMechanismOf(e))) return false;
    if (!logActiveLevels.has(e.level)) return false;
    if (logChartRange) {
      if (typeof e.ms !== 'number' || isNaN(e.ms)) return false;
      if (e.ms < logChartRange.from || e.ms > logChartRange.to) return false;
    }
    if (narrowBySearch && !e.raw.toLowerCase().includes(search)) return false;
    if (node && !e.node.toLowerCase().includes(node)) return false;
    if (date && !e.ts.includes(date)) return false;
    if (from || to) { const m = e.ts.match(/(\d{2}:\d{2}:\d{2})/); if (m) { const t = m[1]; if (from && t < from) return false; if (to && t > to) return false; } }
    return true;
  });
  logCollectHits(search);
  logRender(); logUpdateStats(); logRenderChart();
  const clearBtn = document.getElementById('log-clear-filters-btn');
  if (clearBtn) clearBtn.style.display = logAnyFilterActive() ? 'inline-flex' : 'none';
}
// True when at least one Log Stream filter deviates from its default. Gates the
// "Clear all filters" button so it is only offered when there is something to
// clear. Every filter mutation routes through logApplyFilters, so checking here
// keeps the button in sync with no extra wiring on the individual controls.
function logAnyFilterActive() {
  if (logActiveSignatureKey || logActiveMechanisms) return true;
  if (logChartRange) return true;
  if (logActiveLevels.size !== LOG_LEVEL_ORDER.length) return true;
  return ['log-search', 'log-time-from', 'log-time-to', 'log-node-filter', 'log-date-filter']
    .some(function (id) { const el = document.getElementById(id); return el && el.value.trim() !== ''; });
}

// Indices into logFilteredEntries of the lines that match the search. Only
// populated in highlight mode — under 'filter' every entry in the list is a hit
// and a "1 / all" counter would say nothing.
function logCollectHits(search) {
  logHitIndices = [];
  if (search && logSearchMode === 'highlight') {
    for (let i = 0; i < logFilteredEntries.length; i++) {
      if (logFilteredEntries[i].raw.toLowerCase().includes(search)) logHitIndices.push(i);
    }
  }
  if (logHitCursor >= logHitIndices.length) logHitCursor = 0;
  logUpdateHitNav();
  logUpdateSearchScopeNotice();
}

function logUpdateHitNav() {
  const nav = document.getElementById('log-hit-nav');
  const out = document.getElementById('log-hit-count');
  if (!nav || !out) return;
  const el = document.getElementById('log-search');
  const searching = el && el.value.trim() !== '';
  // Shown with a zero count too: in highlight mode nothing is removed from the
  // stream, so a search that matches nothing looks exactly like no search at all
  // unless the counter says "0 / 0".
  nav.style.display = (logSearchMode === 'highlight' && searching) ? 'inline-flex' : 'none';
  nav.classList.toggle('log-hit-nav-empty', logHitIndices.length === 0);
  out.textContent = logHitIndices.length ? (logHitCursor + 1) + ' / ' + logHitIndices.length : '0 / 0';
}

// Highlight mode takes the search out of logFilteredEntries, which is also what
// Export Filtered, the Incident Report and the counts in the stats bar read. That
// is a real change of meaning, so it is stated on screen rather than left for the
// user to discover from an export that is larger than they expected.
function logUpdateSearchScopeNotice() {
  const note = document.getElementById('log-search-scope-note');
  if (!note) return;
  const el = document.getElementById('log-search');
  const searching = el && el.value.trim() !== '';
  if (logSearchMode !== 'highlight' || !searching || !logAllEntries.length) {
    note.style.display = 'none';
    return;
  }
  note.style.display = 'block';
  note.innerHTML = 'Highlight mode keeps every line, so <strong>Export Filtered</strong>, the '
    + '<strong>Incident Report</strong> and the counts above cover all '
    + window.mtFmtInt(logFilteredEntries.length) + ' line' + (logFilteredEntries.length === 1 ? '' : 's')
    + ' — not just the ' + window.mtFmtInt(logHitIndices.length) + ' match'
    + (logHitIndices.length === 1 ? '' : 'es') + '. Switch to <strong>Filter</strong> to narrow them.';
}

// Pages the infinite-scroll list far enough to put entry `idx` in the DOM and
// returns its row. The list holds one child per loaded entry, in order, so the
// index doubles as the child position.
function logRevealRow(idx) {
  const list = document.getElementById('log-virtual-list');
  let guard = 0;
  while (logScrollState.currentLoaded <= idx && logScrollState.currentLoaded < logFilteredEntries.length && guard++ < 100000) logLoadMore();
  return list && list.children[idx];
}

// Puts a row in the middle of the stream. A very long row near it gets its real height
// only when it is drawn (.log-row-long) and pushes this one away, so the next frames
// check and put it back.
let logCenteredRow = null;
function logCenterRow(row) {
  logCenteredRow = row;
  let checks = 4;
  (function centre() {
    if (row !== logCenteredRow || !row.isConnected) return;
    row.scrollIntoView({ block: 'center', behavior: 'auto' });
    if (checks-- > 0) requestAnimationFrame(centre);
  })();
}

// Steps to the next/previous match and centres it. Scrolls instantly rather than
// smoothly: holding the arrow walks through hits, and queued smooth scrolls
// interrupt one another so you lose track of where you landed.
function logGotoHit(delta) {
  if (!logHitIndices.length) return;
  logHitCursor = (logHitCursor + delta + logHitIndices.length) % logHitIndices.length;
  const row = logRevealRow(logHitIndices[logHitCursor]);
  if (row) {
    const prev = document.querySelector('#log-virtual-list .log-row-hit-current');
    if (prev) prev.classList.remove('log-row-hit-current');
    row.classList.add('log-row-hit-current');
    logCenterRow(row);
  }
  logUpdateHitNav();
}
let logScrollState = {
  batchSize: 1000,
  currentLoaded: 0,
  observer: null
};

function logInitInfiniteScroll() {
  const container = document.getElementById('log-container');
  const list = document.getElementById('log-virtual-list');
  
  if (list) {
    list.style.position = '';
    list.style.top = '';
    list.style.left = '';
    list.style.right = '';
    list.style.transform = '';
  }
  if (container) {
    container.style.position = '';
    container.removeEventListener('scroll', logOnScroll);
  }
  
  const spacer = document.getElementById('log-vs-spacer');
  if (spacer) spacer.remove();
  
  let sentinel = document.getElementById('log-scroll-sentinel');
  if (!sentinel && container) {
    sentinel = document.createElement('div');
    sentinel.id = 'log-scroll-sentinel';
    sentinel.style.minHeight = '10px';
    sentinel.style.width = '100%';
    container.appendChild(sentinel);
  }
  
  if (!logScrollState.observer && container) {
    logScrollState.observer = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting) {
        logLoadMore();
      }
    }, { root: container, rootMargin: '200px' });
  }
  
  if (sentinel && logScrollState.observer) {
    logScrollState.observer.observe(sentinel);
  }
}

function logOnScroll() {}

function logRender() {
  logInitInfiniteScroll();
  
  const list = document.getElementById('log-virtual-list');
  if (list) {
    list.innerHTML = '';
    list.style.display = 'block';
  }
  
  logScrollState.currentLoaded = 0;
  
  const container = document.getElementById('log-container');
  if (container) container.scrollTop = 0;
  
  logLoadMore();
}

// Escapes text to HTML and wraps every hit on `search` in a <mark>. The search
// filter matches e.raw — the whole line: timestamp, level, node and every stack
// frame — so the highlighter has to cover the same ground. It used to mark only
// the first line of the message, which left a search for a node name or a stack
// frame showing rows with nothing marked in them: it read as "search doesn't
// highlight" when the row was, in fact, a genuine hit. Both sides are escaped
// before matching, so a term containing & < > " finds the escaped text instead
// of silently missing it.
function logHighlight(text, search) {
  const safe = escHtml(text);
  if (!search) return safe;
  const re = new RegExp(escRegex(escHtml(search)), 'gi');
  return safe.replace(re, m => '<mark class="log-highlight">' + m + '</mark>');
}

function logLoadMore() {
  if (logScrollState.currentLoaded >= logFilteredEntries.length) return;

  const list = document.getElementById('log-virtual-list');
  const search = document.getElementById('log-search') ? document.getElementById('log-search').value : '';
  
  const start = logScrollState.currentLoaded;
  const end = Math.min(logFilteredEntries.length, start + logScrollState.batchSize);
  
  const rows = logFilteredEntries.slice(start, end);
  logScrollState.currentLoaded = end;

  // In highlight mode the non-matching lines stay — that is the point — but they
  // recede so the hits read at a glance. In filter mode nothing is dimmed,
  // because everything left in the list already matched.
  const needle = logSearchMode === 'highlight' && search ? search.toLowerCase() : '';
  const curHit = logHitIndices.length ? logHitIndices[logHitCursor] : -1;

  const html = rows.map((e, i) => {
    const idx = start + i;
    const dimmed = needle && !e.raw.toLowerCase().includes(needle) ? ' log-row-dimmed' : '';
    const current = idx === curHit ? ' log-row-hit-current' : '';
    const msgParts = e.msg.split('\n');
    const mainLine = msgParts[0];
    const cls = 'row-' + e.level.toLowerCase() + (mainLine.length > 5000 ? ' log-row-long' : '');
    const stackLines = msgParts.slice(1);

    const bmKey = logBookmarkKey(e);
    const isBm = logBookmarks.has(bmKey);
    const bmToggle = '<span class="log-bm-toggle' + (isBm ? ' active' : '') + '" data-bmkey="' + escHtml(bmKey) + '"'
      + ' title="' + (isBm ? 'Remove bookmark' : 'Bookmark this line') + '"'
      + ' onclick="event.stopPropagation();logToggleBookmark(this,' + logJsStr(e.file) + ',' + e.line + ')">'
      + (isBm ? '★' : '☆') + '</span>';

    const mainHtml = logHighlight(mainLine, search);

    // ERROR/CRITICAL rows get an "Explain" chip that hands the full message
    // (headline + stack) to the Mendix Error Decoder. Index is into the current
    // filtered list, which is rebuilt on every filter change, so it stays valid.
    // Only offered when the decoder actually recognizes a signature in this
    // message — otherwise the chip lands on "No known pattern matched", a dead
    // end. Memoized per entry (msg is stable) so filter re-renders stay cheap.
    let showExplain = false;
    if (e.level === 'ERROR' || e.level === 'CRITICAL') {
      if (typeof window.edxDecode !== 'function') {
        showExplain = true; // decoder script not loaded — keep prior behavior
      } else {
        if (e._edxHasMatch === undefined) e._edxHasMatch = window.edxDecode(logDecoderText(e)).matches.length > 0;
        showExplain = e._edxHasMatch;
      }
    }
    const explainChip = showExplain
      ? '<span class="log-explain-chip" onclick="event.stopPropagation();window.logExplainError('+idx+')" title="Decode this error\'s mechanism in the Mendix Error Decoder">Explain</span>'
      : '';

    // When >1 file is loaded (merged chronological timeline), show which file
    // this line came from — badge text is the filename without extension,
    // truncated, so two similarly-named files stay distinguishable via title.
    const fileBadge = logMultiFileActive
      ? '<span class="log-row-file-badge" title="' + escHtml(e.file || '') + '">' + escHtml(logFileBadgeLabel(e.file)) + '</span>'
      : '';

    let stackHtml = '';
    if (stackLines.length > 0) {
      const id = 'st' + (e.file||'').replace(/[^a-z0-9]/gi,'').slice(-10) + e.line;
      // A hit inside a stack frame is a hit the filter already honored, but the
      // stack is collapsed by default — so without saying so on the toggle, the
      // row looks unmarked for the same reason the old highlighter did. Count the
      // frames that match and put it on the label; auto-expanding instead would
      // unfold hundreds of stacks on a common search term.
      const stackMarked = stackLines.map(l => logHighlight(l, search));
      const stackHits = search ? stackMarked.filter(h => h.indexOf('<mark') !== -1).length : 0;
      const preview = stackLines.length + ' frame' + (stackLines.length > 1 ? 's' : '')
        + (stackHits ? ' &middot; ' + stackHits + ' matching' : '');
      stackHtml = '<div style="width:100%; margin-top:4px; padding-left:42px; box-sizing:border-box">'
        + '<span class="log-stack-toggle" onclick="logToggleStack(\''+id+'\')" style="cursor:pointer; font-size:.72rem; color:var(--text-primary); background:var(--bg-elevated); border:1px solid var(--border); padding:3px 8px; border-radius:var(--r-md); font-weight:600; user-select:none; display:inline-block; transition:all 0.2s" onmouseover="this.style.borderColor=\'var(--accent)\'; this.style.color=\'var(--accent)\'" onmouseout="this.style.borderColor=\'var(--border)\'; this.style.color=\'var(--text-primary)\'">&#9654; Show ' + preview + '</span>'
        + '<div id="'+id+'" class="log-stack-body" style="display:none;margin-top:6px;padding:6px 10px;background:var(--bg-overlay);border-radius:4px;border:1px solid var(--border-subtle);font-size:.72rem;color:var(--text-muted);white-space:pre;overflow-x:auto;max-height:350px;overflow-y:auto">'
        + stackMarked.join('\n')
        + '</div></div>';
    }

    return '<div class="log-row '+cls+(isBm ? ' log-row-bookmarked' : '')+dimmed+current+'" style="flex-wrap:wrap" oncontextmenu="logShowRowContextMenu(event,'+idx+')">'
      + bmToggle
      + '<span class="log-row-num">'+e.line+'</span>'
      + fileBadge
      + '<span class="log-row-ts">'+logHighlight(e.ts, search)+'</span>'
      + '<span class="log-row-level">'+logBadge(e.level)+'</span>'
      + '<span class="log-row-node" title="'+escHtml(e.node)+'">'+logHighlight(e.node, search)+'</span>'
      + '<span class="log-row-msg">'+mainHtml+'</span>'
      + explainChip
      + stackHtml
      + '</div>';
  }).join('');
  
  if (list) {
    list.insertAdjacentHTML('beforeend', html);
  }
  
  const sentinel = document.getElementById('log-scroll-sentinel');
  if (sentinel) {
    if (logScrollState.currentLoaded >= logFilteredEntries.length) {
      sentinel.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-muted);font-size:0.75rem">Showing all ' + logFilteredEntries.length + ' results</div>';
    } else {
      sentinel.innerHTML = '<div style="text-align:center;padding:16px;color:var(--text-muted);font-size:0.75rem">Showing ' + logScrollState.currentLoaded + ' of ' + logFilteredEntries.length + ' results. Scroll down to load more.</div>';
    }
  }
}

function logToggleStack(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const visible = el.style.display !== 'none';
  el.style.display = visible ? 'none' : 'block';
  const toggle = el.previousElementSibling;
  if (toggle) toggle.innerHTML = (visible ? '&#9654;' : '&#9660;') + toggle.innerHTML.slice(1);
}
function logBadge(l) {
  const m = {TRACE:'badge-trace',DEBUG:'badge-debug',INFO:'badge-info',WARN:'badge-warning',WARNING:'badge-warning',ERROR:'badge-error',CRITICAL:'badge-critical'};
  return '<span class="badge '+(m[l]||'badge-neutral')+'">'+l+'</span>';
}
function logUpdateStats() {
  let e = 0, w = 0, i = 0;
  for (let idx = 0; idx < logFilteredEntries.length; idx++) {
    const lvl = logFilteredEntries[idx].level;
    if (lvl === 'ERROR' || lvl === 'CRITICAL') e++;
    else if (lvl === 'WARN') w++;
    else if (lvl === 'INFO') i++;
  }
  document.getElementById('ls-total').textContent = logAllEntries.length;
  document.getElementById('ls-shown').textContent = logFilteredEntries.length;
  document.getElementById('ls-errors').textContent = e;
  document.getElementById('ls-warnings').textContent = w;
  document.getElementById('ls-info').textContent = i;
}
function logScrollTo(pos) { const c = document.getElementById('log-container'); c.scrollTop = pos==='top'?0:c.scrollHeight; }
// Clear unloads the log, its filters and its bookmarks in one click, so the click is
// forgiven (Undo, 10 s) rather than questioned with a dialog on every deliberate use.
function logClear() {
  const snap = logAllEntries.length ? logSnapshot() : null;
  logClearState();
  if (snap) logOfferUndo(snap, 'Log cleared.', null);
}
function logClearState() {
  logAllEntries=[]; logFilteredEntries=[];
  logInsightsCache = null; logUpdateInsightsCount();
  logMultiFileActive = false; logFileBadgeCache.clear();
  logChartRange = null; logChartAxis = null; logChartBg = null; logChartFg = null;
  const tl = document.getElementById('log-timeline');
  if (tl) tl.style.display = 'none';
  logCloseRowContextMenu();
  document.getElementById('log-virtual-list').innerHTML=''; document.getElementById('log-virtual-list').style.display='none';
  
  const spacer = document.getElementById('log-vs-spacer');
  if (spacer) spacer.remove();
  
  const sentinel = document.getElementById('log-scroll-sentinel');
  if (sentinel) sentinel.innerHTML = '';

  document.getElementById('log-empty-state').style.display='flex'; document.getElementById('log-stats').style.display='none';
  document.getElementById('log-file-input').value=''; document.getElementById('log-date-filter').innerHTML='<option value="">All dates</option>';
  document.getElementById('log-analyze-btn').style.display='none';
  document.getElementById('log-anon-copy-btn').style.display='none';
  document.getElementById('log-send-anon-btn').style.display='none';
  logSetDataDependentUI(false);
  logClearSignatureFilter();
  
  // Clear filters
  document.getElementById('log-search').value = '';
  document.getElementById('log-time-from').value = '';
  document.getElementById('log-time-to').value = '';
  document.getElementById('log-node-filter').value = '';
  logToggleAllLevels(true);
  
  // Clear tabs data
  document.getElementById('log-correlation-id').value = '';
  document.getElementById('log-correlation-output').innerHTML = '<span style="color:var(--text-muted)">Pick a correlation ID from the list, or paste one above.</span>';
  logCorrCache = null; logCorrSelected = null;
  const corrBtn = document.getElementById('log-corr-stream-btn');
  if (corrBtn) corrBtn.style.display = 'none';
  logRenderCorrelations();
  document.getElementById('log-sequence-output').innerHTML = '<div class="empty-output">Sequence diagram will appear here…</div>';
  document.getElementById('log-gantt-output').innerHTML = '<div class="empty-output">Gantt chart will appear here…</div>';
  const insOut = document.getElementById('log-insights-output');
  if (insOut) insOut.innerHTML = '<div class="log-insights-empty"><p style="font-weight:600;margin-bottom:6px">No log loaded yet</p>'
    + '<p style="font-size:0.8rem;color:var(--text-muted)">Insights scans WARNING/ERROR patterns and shows a card for each problem that actually appears. Click a card to filter the stream.</p></div>';

  // Bookmarks & matrix reset with the log
  logBookmarks.clear();
  logUpdateBookmarkBar();
  logRenderMatrix();
}
function logExportFiltered() {
  if (!logFilteredEntries.length) return;
  downloadText(logEntriesToText(logFilteredEntries), logFilteredEntries.every(e => e.srcCsv) ? 'filtered-logs.csv' : 'filtered-logs.txt');
}

// Incident Report source: the stream's current filtered entries (levels, search,
// node, time), optionally narrowed further to [fromMs, toMs]. Returns null when
// nothing qualifies so the report omits the section (data-driven rule).
function logReportSection(fromMs, toMs) {
  if (!logAllEntries.length) return null;
  // WYSIWYG: mirror the stream's current filter (levels, search, node, time), not
  // a fixed warnings/errors subset of the whole file.
  const inWin = [];
  let firstMs = Infinity, lastMs = -Infinity, errors = 0;
  for (let i = 0; i < logFilteredEntries.length; i++) {
    const e = logFilteredEntries[i];
    const ms = mtTsToMs(e.ts);
    if (fromMs != null && !isNaN(ms) && ms < fromMs) continue;
    if (toMs != null && !isNaN(ms) && ms > toMs) continue;
    if (!isNaN(ms)) { if (ms < firstMs) firstMs = ms; if (ms > lastMs) lastMs = ms; }
    if (e.level === 'ERROR' || e.level === 'CRITICAL') errors++;
    inWin.push(e);
  }
  const total = inWin.length;
  if (total === 0) return null;
  // Over the cap, errors get in first, then warnings, then the rest; the rows
  // themselves stay in log order.
  const cap = 1000;
  let picked = inWin;
  if (total > cap) {
    const rank = e => (e.level === 'ERROR' || e.level === 'CRITICAL') ? 0 : (e.level === 'WARN' || e.level === 'WARNING') ? 1 : 2;
    const byRank = [[], [], []];
    inWin.forEach((e, i) => byRank[rank(e)].push(i));
    picked = byRank[0].concat(byRank[1], byRank[2]).slice(0, cap).sort((a, b) => a - b).map(i => inWin[i]);
  }
  const rows = picked.map(e => [e.ts, e.level, e.node, e.msg.split('\n')[0]]);
  return {
    id: 'log-viewer', title: 'Log Viewer — log entries',
    subtitle: total + ' entr' + (total === 1 ? 'y' : 'ies') + ' (current filter) · ' + errors + ' error' + (errors === 1 ? '' : 's') +
      (rows.length < total ? ' · showing ' + rows.length + ', errors and warnings first' : ''),
    columns: ['Time', 'Level', 'Node', 'Message'], rows: rows, total: total, errors: errors,
    firstMs: firstMs === Infinity ? null : firstMs, lastMs: lastMs === -Infinity ? null : lastMs
  };
}

// "Explain" chip on ERROR/CRITICAL rows → hand the full message (headline +
// stack) to the Mendix Error Decoder, with a "← Back" chip to return here.
// What the decoder gets from a log row. The log node travels with the message
// because it is part of the signature for several rules — `SAML_SSO: null` says
// which subsystem failed, while a bare `null` says nothing at all. The parser
// keeps the two apart, so they are rejoined here, in the shape a user pasting
// the line would produce. One helper, used by both the Explain chip's
// recognition test and the hand-off, so the chip never promises a decode the
// decoder will not deliver.
function logDecoderText(e) {
  return e.node ? e.node + ': ' + e.msg : e.msg;
}

function logExplainError(idx) {
  const e = logFilteredEntries[idx];
  if (e) logExplainEntry(e);
}

function logExplainEntry(e) {
  if (window.navigateWithReturn) window.navigateWithReturn('error-decoder');
  else if (window.navigate) window.navigate('error-decoder', null);
  // The decoder's checklist says things like "look for two commits around this
  // timestamp" — so send the timestamp and correlation ID along with the message
  // instead of dropping them here. They are what turns those buttons from a
  // suggestion into navigation.
  const corr = e.raw.match(LOG_CORRID_PAT);
  if (window.edxDecodeText) window.edxDecodeText(logDecoderText(e), { ts: e.ts, corrId: corr ? corr[0] : null });
}

// ============================================================
// ROW CONTEXT MENU — right-click a line → "Filter by this Correlation ID"
// ============================================================
// A dedicated Correlation ID input already exists in the Correlation tab; this
// adds the other half of audit finding #7 — jumping straight from a stream row
// to a filter, without first having to spot/copy the ID by hand. Since parsed
// entries have no structured corrId field, the heuristic is the first
// UUID/GUID-like token on the line (how Mendix request/session IDs usually look).
const LOG_CORRID_PAT = /[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/;

function logShowRowContextMenu(ev, idx) {
  ev.preventDefault();
  logCloseRowContextMenu();
  const e = logFilteredEntries[idx];
  if (!e) return;
  // The runtime's own marker first (bracketed token at the start of the message),
  // falling back to the first UUID on the line. Order matters: a record carrying a
  // SAML assertion holds several UUIDs that are claim values, not correlation IDs.
  const bracketed = String(e.msg || '').match(LOG_CORRID_MSG);
  const bare = e.raw.match(LOG_CORRID_PAT);
  const cid = bracketed ? bracketed[1] : (bare ? bare[0] : null);
  const menu = document.createElement('div');
  menu.id = 'log-row-ctxmenu';
  menu.className = 'log-ctxmenu';
  menu.style.left = ev.pageX + 'px';
  menu.style.top = ev.pageY + 'px';
  menu.onclick = ev2 => ev2.stopPropagation();
  menu.innerHTML = cid
    ? '<div class="log-ctxmenu-item" onclick="logFilterByCorrId(' + logJsStr(cid) + ')">Filter by this Correlation ID<br><span style="font-family:var(--font-mono);font-size:0.7rem;color:var(--text-muted)">' + escHtml(cid) + '</span></div>'
    : '<div class="log-ctxmenu-item log-ctxmenu-disabled">No correlation/request ID-like token found on this line</div>';
  document.body.appendChild(menu);
  setTimeout(() => document.addEventListener('click', logCloseRowContextMenu, { once: true }), 0);
}

function logCloseRowContextMenu() {
  const el = document.getElementById('log-row-ctxmenu');
  if (el) el.remove();
}

// The Insights cards and the row context menu both mean "narrow the stream to
// this". They drive the same search box, so under highlight mode they would set
// the term and narrow nothing — the action would look broken. Carrying a term
// forces filter mode; without one the user's chosen mode is left alone.
function logApplyProgrammaticSearch() {
  const el = document.getElementById('log-search');
  if (el && el.value.trim() && logSearchMode !== 'filter') logSetSearchMode('filter');
  else logApplyFilters();
}

// Reuses the existing search filter — same substring match the Correlation
// tab and the highlighter already rely on — so no new filter dimension is needed.
function logFilterByCorrId(id) {
  logCloseRowContextMenu();
  document.getElementById('log-search').value = id;
  logApplyProgrammaticSearch();
}

// ============================================================
// TIMELINE — records over time, above the stream
// ============================================================
// Answers "when did this log get loud", which nothing else here does: the Levels
// matrix pivots by node and severity with no time axis, and the Gantt measures
// the gap between consecutive lines for at most 500 of them.
//
// Two lanes, not one stack. INFO outnumbers ERROR by two or three orders of
// magnitude in a healthy runtime, so stacking them hides exactly the bars worth
// seeing; the severity lane carries WARN/ERROR alone, on its own scale.
//
// Background is the whole log, foreground the current filter. Drawing only the
// filtered set would throw away the context the chart exists for — after
// narrowing to ERROR you still want to see where those errors sit in the run.
const LOG_TL_H_VOL = 42, LOG_TL_H_SEV = 15, LOG_TL_Y_SEV = 47, LOG_TL_W = 1000;
// Smallest severity bar that is actually a bar. Scaling WARN/ERROR strictly to the
// busiest bucket reproduces, inside the severity lane, the very problem the lane
// exists to avoid: against a burst holding 120 of them, a bucket holding one
// renders 0.12 of 15 units and disappears. Every bucket that has a warning or an
// error is therefore drawn at least this tall, keeping the warn-to-error ratio
// within it. The lane answers "is there trouble here"; the hover tooltip carries
// the exact counts.
// 3 viewBox units ≈ 2.8 rendered pixels in a ~14 px lane: a tick you can see
// without it competing with the bars that carry real counts.
const LOG_TL_SEV_MIN = 3;
let logChartAxis = null;    // {t0, t1, span, epoch, timed, skipped} of the whole log
let logChartBg = null;      // whole-log buckets: the faint background bars
let logChartFg = null;      // current-filter buckets, reused by the hover tooltip
let logChartBuckets = 120;
let logChartRange = null;   // {from, to} in e.ms units — the drag-selected window
let logChartWired = false;
let logChartBandRaf = 0;

// The time range typed into log-time-from/to compares HH:MM:SS as text, which is
// date-blind on purpose — it answers "every day between 09:00 and 10:00". A range
// dragged off the chart means one specific window, so it filters on e.ms instead
// of borrowing those fields, which on a multi-day log would silently select that
// clock hour on every day in it.
function logSetChartRange(from, to) {
  logChartRange = { from: Math.min(from, to), to: Math.max(from, to) };
  logApplyFilters();
}
function logClearChartRange() {
  logChartRange = null;
  logApplyFilters();
}

function logBuildChart() {
  logChartAxis = null;
  logChartBg = null;
  let t0 = Infinity, t1 = -Infinity, timed = 0;
  for (let i = 0; i < logAllEntries.length; i++) {
    const ms = logAllEntries[i].ms;
    if (typeof ms !== 'number' || isNaN(ms)) continue;
    timed++;
    if (ms < t0) t0 = ms;
    if (ms > t1) t1 = ms;
  }
  // Under two timestamped lines, or a log that all happened in the same
  // millisecond, there is no axis to draw — the chart hides rather than render a
  // single meaningless bar.
  if (timed < 2 || t1 <= t0) return;
  logChartAxis = {
    t0: t0, t1: t1, span: t1 - t0,
    // Time-only logs carry ms since midnight plus a day carry, so
    // they stay far below any real epoch value. Anything larger came from a date.
    epoch: t0 > 86400000 * 400,
    timed: timed, skipped: logAllEntries.length - timed
  };
  logChartBg = logChartBucketize(logAllEntries);
}

function logChartBucketize(entries) {
  const n = logChartBuckets, a = logChartAxis;
  const vol = new Array(n).fill(0), warn = new Array(n).fill(0), err = new Array(n).fill(0);
  if (!a) return { vol: vol, warn: warn, err: err, max: 0, sevMax: 0 };
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (typeof e.ms !== 'number' || isNaN(e.ms)) continue;
    let b = Math.floor(((e.ms - a.t0) / a.span) * n);
    if (b < 0) b = 0; else if (b >= n) b = n - 1;
    vol[b]++;
    if (e.level === 'ERROR' || e.level === 'CRITICAL') err[b]++;
    else if (e.level === 'WARN') warn[b]++;
  }
  let max = 0, sevMax = 0;
  for (let i = 0; i < n; i++) {
    if (vol[i] > max) max = vol[i];
    const s = warn[i] + err[i];
    if (s > sevMax) sevMax = s;
  }
  return { vol: vol, warn: warn, err: err, max: max, sevMax: sevMax };
}

// Bar heights for one bucket of the severity lane, as [warn, error]. Proportional
// to the busiest bucket, then lifted to LOG_TL_SEV_MIN as a pair when the two
// together would otherwise round away to nothing — lifting the pair rather than
// each bar keeps the warn-to-error split inside the bucket intact.
function logSevHeights(warn, err, sevMax) {
  if (warn + err === 0) return [0, 0];
  let hW = (warn / sevMax) * LOG_TL_H_SEV;
  let hE = (err / sevMax) * LOG_TL_H_SEV;
  const total = hW + hE;
  if (total < LOG_TL_SEV_MIN) {
    const k = LOG_TL_SEV_MIN / total;
    hW *= k;
    hE *= k;
  }
  return [hW, hE];
}

function logChartTimeLabel(ms, withDate) {
  const p = n => String(n).padStart(2, '0');
  if (logChartAxis && logChartAxis.epoch) {
    // mtTsToMs pins the log's wall clock to UTC so the number does not move with
    // the viewer's timezone. Reading it back with local getters would print an
    // axis offset from the timestamps in the rows right below it, so read UTC.
    const d = new Date(ms);
    const t = p(d.getUTCHours()) + ':' + p(d.getUTCMinutes()) + ':' + p(d.getUTCSeconds());
    return withDate ? p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate()) + ' ' + t : t;
  }
  const t = ((ms % 86400000) + 86400000) % 86400000, s = Math.floor(t / 1000);
  return p(Math.floor(s / 3600)) + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60);
}

function logRenderChart() {
  const wrap = document.getElementById('log-timeline');
  if (!wrap) return;
  if (!logChartAxis || !logAllEntries.length) { wrap.style.display = 'none'; return; }
  wrap.style.display = 'block';

  // Kept on the module so the hover tooltip can read it: bucketizing per
  // pointermove would walk the whole filtered log on every pixel of mouse travel.
  const fg = logChartBucketize(logFilteredEntries);
  logChartFg = fg;
  // Both lanes scale to the whole log, never to the filtered subset, so filtering
  // visibly shrinks the bars instead of silently rescaling the axis under them.
  const volMax = Math.max(1, logChartBg.max);
  const sevMax = Math.max(1, logChartBg.sevMax);
  const n = logChartBuckets, w = LOG_TL_W / n, gap = w > 3 ? 0.9 : 0.25, bw = (w - gap).toFixed(2);

  const vol = [], sev = [];
  for (let i = 0; i < n; i++) {
    const x = (i * w).toFixed(2);
    const hAll = (logChartBg.vol[i] / volMax) * LOG_TL_H_VOL;
    const hFil = (fg.vol[i] / volMax) * LOG_TL_H_VOL;
    if (hAll > 0) vol.push('<rect x="' + x + '" y="' + (LOG_TL_H_VOL - hAll).toFixed(2) + '" width="' + bw + '" height="' + hAll.toFixed(2) + '" class="log-tl-bar-all"/>');
    if (hFil > 0) vol.push('<rect x="' + x + '" y="' + (LOG_TL_H_VOL - hFil).toFixed(2) + '" width="' + bw + '" height="' + hFil.toFixed(2) + '" class="log-tl-bar-cur"/>');
    // The severity lane gets the same background-and-foreground treatment as the
    // volume lane above it. Without the background silhouette, narrowing the view
    // made every warning and error outside it vanish from the chart while the
    // volume bars stayed — so the chart implied the rest of the run was clean.
    // The silhouette is one neutral bar for warnings and errors together: it says
    // "something severe happened here" without claiming which, and the coloured
    // foreground gives the breakdown for what is actually in view.
    const base = LOG_TL_Y_SEV + LOG_TL_H_SEV;
    const allSev = logSevHeights(logChartBg.warn[i], logChartBg.err[i], sevMax);
    const hAllSev = allSev[0] + allSev[1];
    if (hAllSev > 0) sev.push('<rect x="' + x + '" y="' + (base - hAllSev).toFixed(2) + '" width="' + bw + '" height="' + hAllSev.toFixed(2) + '" class="log-tl-bar-sev-all"/>');
    const cur = logSevHeights(fg.warn[i], fg.err[i], sevMax);
    const hW = cur[0], hE = cur[1];
    if (hW > 0) sev.push('<rect x="' + x + '" y="' + (base - hW).toFixed(2) + '" width="' + bw + '" height="' + hW.toFixed(2) + '" class="log-tl-bar-warn"/>');
    if (hE > 0) sev.push('<rect x="' + x + '" y="' + (base - hW - hE).toFixed(2) + '" width="' + bw + '" height="' + hE.toFixed(2) + '" class="log-tl-bar-err"/>');
  }
  document.getElementById('log-tl-vol').innerHTML = vol.join('');
  document.getElementById('log-tl-sev').innerHTML = sev.join('');

  const multiDay = logChartAxis.span > 86400000;
  document.getElementById('log-tl-a0').textContent = logChartTimeLabel(logChartAxis.t0, multiDay);
  document.getElementById('log-tl-a1').textContent = logChartTimeLabel(logChartAxis.t0 + logChartAxis.span / 2, multiDay);
  document.getElementById('log-tl-a2').textContent = logChartTimeLabel(logChartAxis.t1, multiDay);

  const rangeOut = document.getElementById('log-tl-range');
  const clearBtn = document.getElementById('log-tl-clear');
  if (logChartRange) {
    rangeOut.textContent = logChartTimeLabel(logChartRange.from, multiDay) + ' → ' + logChartTimeLabel(logChartRange.to, multiDay);
    clearBtn.style.display = 'inline-flex';
  } else {
    rangeOut.textContent = '';
    clearBtn.style.display = 'none';
  }

  // Lines the chart cannot place are disclosed rather than dropped in silence —
  // a chart that quietly under-reports is worse than no chart.
  const note = document.getElementById('log-tl-note');
  if (logChartAxis.skipped > 0) {
    note.style.display = 'block';
    note.textContent = window.mtFmtInt(logChartAxis.skipped) + ' line'
      + (logChartAxis.skipped === 1 ? ' has' : 's have') + ' no readable timestamp and '
      + (logChartAxis.skipped === 1 ? 'is' : 'are') + ' not on this chart.';
  } else {
    note.style.display = 'none';
  }

  logRenderChartBookmarks();
  logChartWire();
  // Deferred a frame on purpose: on the first load logShowLoaded only unhides the
  // stream *after* logApplyFilters has run, so measuring here would measure rows
  // that are still display:none and put the band nowhere.
  logChartScheduleBand();
}

// The scroll position is read off the first and last row actually on screen, not
// from a scrollTop percentage: rows vary in height (stack traces, wrapping) and
// the list pages in a batch at a time, so a proportional playhead would drift
// and then lie outright. Binary search finds the first visible row without
// measuring every loaded one.
function logUpdateChartBand() {
  const band = document.getElementById('log-tl-band');
  if (!band) return;
  const container = document.getElementById('log-container');
  const list = document.getElementById('log-virtual-list');
  if (!logChartAxis || !container || !list || !list.children.length) { band.style.display = 'none'; return; }

  const cRect = container.getBoundingClientRect();
  const kids = list.children;
  let lo = 0, hi = kids.length - 1, first = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (kids[mid].getBoundingClientRect().bottom >= cRect.top) { first = mid; hi = mid - 1; }
    else lo = mid + 1;
  }
  if (first < 0) { band.style.display = 'none'; return; }

  let msFrom = null, msTo = null;
  for (let i = first; i < kids.length; i++) {
    if (kids[i].getBoundingClientRect().top > cRect.bottom) break;
    const e = logFilteredEntries[i];
    if (!e || typeof e.ms !== 'number' || isNaN(e.ms)) continue;
    if (msFrom === null) msFrom = e.ms;
    msTo = e.ms;
  }
  if (msFrom === null) { band.style.display = 'none'; return; }

  const a = logChartAxis;
  const l = ((msFrom - a.t0) / a.span) * 100;
  const r = ((msTo - a.t0) / a.span) * 100;
  band.style.display = 'block';
  band.style.left = Math.max(0, Math.min(100, l)) + '%';
  band.style.width = Math.max(0.4, Math.min(100 - l, r - l)) + '%';
}

function logChartScheduleBand() {
  if (logChartBandRaf) return;
  logChartBandRaf = requestAnimationFrame(function () {
    logChartBandRaf = 0;
    logUpdateChartBand();
  });
}

function logChartMsAt(clientX, box) {
  const r = box.getBoundingClientRect();
  const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
  return logChartAxis.t0 + f * logChartAxis.span;
}

function logChartWire() {
  if (logChartWired) return;
  const box = document.getElementById('log-tl-box');
  const container = document.getElementById('log-container');
  if (!box || !container) return;
  logChartWired = true;

  const dragEl = document.getElementById('log-tl-drag');
  const tip = document.getElementById('log-tl-tip');
  let dragging = false, x0 = 0;

  box.addEventListener('pointerdown', function (ev) {
    if (!logChartAxis) return;
    dragging = true;
    x0 = ev.clientX;
    box.setPointerCapture(ev.pointerId);
    const r = box.getBoundingClientRect();
    dragEl.style.display = 'block';
    dragEl.style.left = (x0 - r.left) + 'px';
    dragEl.style.width = '0px';
    tip.style.display = 'none';
  });

  box.addEventListener('pointermove', function (ev) {
    if (!logChartAxis) return;
    const r = box.getBoundingClientRect();
    if (dragging) {
      const a = Math.min(x0, ev.clientX) - r.left, b = Math.max(x0, ev.clientX) - r.left;
      dragEl.style.left = a + 'px';
      dragEl.style.width = (b - a) + 'px';
      return;
    }
    const n = logChartBuckets;
    let bIdx = Math.floor(((logChartMsAt(ev.clientX, box) - logChartAxis.t0) / logChartAxis.span) * n);
    if (bIdx < 0) bIdx = 0; else if (bIdx >= n) bIdx = n - 1;
    const fg = logChartFg;
    if (!fg || !logChartBg) return;
    const bucketMs = logChartAxis.span / n;
    const parts = ['<strong>' + escHtml(logChartTimeLabel(logChartAxis.t0 + bIdx * bucketMs, logChartAxis.span > 86400000)) + '</strong>',
                   window.mtFmtInt(fg.vol[bIdx]) + ' shown &middot; ' + window.mtFmtInt(logChartBg.vol[bIdx]) + ' total'];
    if (fg.warn[bIdx]) parts.push('<span class="log-tl-tip-warn">' + fg.warn[bIdx] + ' WARN</span>');
    if (fg.err[bIdx]) parts.push('<span class="log-tl-tip-err">' + fg.err[bIdx] + ' ERROR</span>');
    tip.innerHTML = parts.join('<br>');
    tip.style.display = 'block';
    tip.style.left = Math.min(r.width - tip.offsetWidth - 4, Math.max(0, ev.clientX - r.left + 14)) + 'px';
  });

  box.addEventListener('pointerleave', function () { tip.style.display = 'none'; });

  box.addEventListener('pointerup', function (ev) {
    if (!dragging || !logChartAxis) return;
    dragging = false;
    dragEl.style.display = 'none';
    // A drag narrower than a few pixels is a click, not a selection — jump to that
    // moment in the stream instead of filtering the log down to nothing.
    if (Math.abs(ev.clientX - x0) < 5) {
      const t = logChartMsAt(ev.clientX, box);
      let idx = -1;
      for (let i = 0; i < logFilteredEntries.length; i++) {
        const e = logFilteredEntries[i];
        if (typeof e.ms === 'number' && !isNaN(e.ms) && e.ms >= t) { idx = i; break; }
      }
      if (idx < 0) idx = logFilteredEntries.length - 1;
      const row = logRevealRow(idx);
      if (row) {
        logCenterRow(row);
        row.classList.add('log-row-flash');
        setTimeout(function () { row.classList.remove('log-row-flash'); }, 1500);
      }
      return;
    }
    logSetChartRange(logChartMsAt(x0, box), logChartMsAt(ev.clientX, box));
  });

  container.addEventListener('scroll', logChartScheduleBand, { passive: true });
  window.addEventListener('resize', logChartScheduleBand);
}

// ============================================================
// LINE BOOKMARKS — pin lines and jump between them across filters
// ============================================================
// Bookmarks live in logBookmarks (file#line → snapshot) so they persist through
// every filter/level change. The star on each row toggles membership; the bar
// below the toolbar lists them chronologically and jumps back to the stream —
// clearing filters first if the target line is currently filtered out.

function logToggleBookmark(el, file, line) {
  const key = (file || '') + '#' + line;
  if (logBookmarks.has(key)) {
    logBookmarks.delete(key);
    if (el) {
      el.classList.remove('active'); el.textContent = '☆'; el.title = 'Bookmark this line';
      const row = el.closest('.log-row'); if (row) row.classList.remove('log-row-bookmarked');
    }
  } else {
    const e = logAllEntries.find(x => x.line === line && (x.file || '') === (file || ''));
    if (!e) return;
    // ms rides along so the timeline can tick the bookmark without re-scanning
    // logAllEntries for it on every redraw.
    logBookmarks.set(key, { line: e.line, file: e.file, ts: e.ts, ms: e.ms, level: e.level, node: e.node, msg: e.msg.split('\n')[0] });
    if (el) {
      el.classList.add('active'); el.textContent = '★'; el.title = 'Remove bookmark';
      const row = el.closest('.log-row'); if (row) row.classList.add('log-row-bookmarked');
    }
  }
  logUpdateBookmarkBar();
}

// Removes one bookmark and syncs any star currently rendered for that line.
function logRemoveBookmark(key) {
  logBookmarks.delete(key);
  document.querySelectorAll('.log-bm-toggle').forEach(function (el) {
    if (el.dataset.bmkey !== key) return;
    el.classList.remove('active'); el.textContent = '☆'; el.title = 'Bookmark this line';
    const row = el.closest('.log-row'); if (row) row.classList.remove('log-row-bookmarked');
  });
  logUpdateBookmarkBar();
  logRenderBookmarks();
}

function logClearBookmarks() {
  logBookmarks.clear();
  document.querySelectorAll('.log-bm-toggle.active').forEach(function (el) {
    el.classList.remove('active'); el.textContent = '☆'; el.title = 'Bookmark this line';
    const row = el.closest('.log-row'); if (row) row.classList.remove('log-row-bookmarked');
  });
  logUpdateBookmarkBar();
}

// Shows/hides the bar (empty ⇒ hidden) and refreshes the count and open list.
function logUpdateBookmarkBar() {
  const bar = document.getElementById('log-bookmarks-bar');
  if (!bar) return;
  const n = logBookmarks.size;
  const list = document.getElementById('log-bookmarks-list');
  if (n === 0) { bar.style.display = 'none'; if (list) list.style.display = 'none'; return; }
  bar.style.display = 'flex';
  const countEl = document.getElementById('log-bm-count');
  if (countEl) countEl.textContent = n;
  if (list && list.style.display !== 'none') logRenderBookmarks();
  logRenderChartBookmarks();
}

// Pinned lines as ticks along the top of the timeline, so the moments you marked
// during an incident show their spacing at a glance — two bookmarks four seconds
// apart read very differently from two an hour apart.
function logRenderChartBookmarks() {
  const g = document.getElementById('log-tl-bm');
  if (!g) return;
  if (!logChartAxis || logBookmarks.size === 0) { g.innerHTML = ''; return; }
  const a = logChartAxis, out = [];
  logBookmarks.forEach(function (b) {
    if (typeof b.ms !== 'number' || isNaN(b.ms)) return;
    const x = ((b.ms - a.t0) / a.span) * LOG_TL_W;
    if (x < 0 || x > LOG_TL_W) return;
    out.push('<rect x="' + Math.max(0, x - 1).toFixed(2) + '" y="0" width="2.5" height="5" class="log-tl-bm-tick"/>');
  });
  g.innerHTML = out.join('');
}

function logToggleBookmarksList() {
  const list = document.getElementById('log-bookmarks-list');
  if (!list) return;
  const show = list.style.display === 'none' || !list.style.display;
  list.style.display = show ? 'block' : 'none';
  if (show) logRenderBookmarks();
}

function logRenderBookmarks() {
  const list = document.getElementById('log-bookmarks-list');
  if (!list) return;
  if (logBookmarks.size === 0) {
    list.innerHTML = '<div style="color:var(--text-muted);font-size:0.78rem;padding:var(--sp-2)">No bookmarks yet. Click the ☆ at the start of a log line to pin it.</div>';
    return;
  }
  const items = Array.from(logBookmarks.entries()).map(function (e) { return { key: e[0], b: e[1] }; });
  items.sort(function (x, y) {
    const mx = mtTsToMs(x.b.ts), my = mtTsToMs(y.b.ts);
    if (!isNaN(mx) && !isNaN(my) && mx !== my) return mx - my;
    return x.b.line - y.b.line;
  });
  list.innerHTML = items.map(function (it) {
    const b = it.b;
    return '<div class="log-bm-item" onclick="logJumpToBookmark(' + logJsStr(it.key) + ')" title="Jump to this line in the stream">'
      + '<span class="log-bm-item-line">L' + b.line + '</span>'
      + '<span class="log-bm-item-ts">' + escHtml(logInsightsShortTs(b.ts)) + '</span>'
      + logBadge(b.level)
      + '<span class="log-bm-item-node" title="' + escHtml(b.node) + '">' + escHtml(b.node) + '</span>'
      + '<span class="log-bm-item-msg">' + escHtml(b.msg) + '</span>'
      + '<span class="log-bm-item-remove" title="Remove bookmark" onclick="event.stopPropagation();logRemoveBookmark(' + logJsStr(it.key) + ')">&times;</span>'
      + '</div>';
  }).join('');
}

// Resets every stream filter — search, levels, time range, node, date and the
// signature filter. Backs both the toolbar's "Clear all filters" button and
// logJumpToBookmark, which needs it to reveal a bookmark the filters are hiding.
// Sets the input values, then defers to logToggleAllLevels(true), which
// re-applies and re-renders. The loaded log itself is untouched (that is logClear).
function logResetStreamFilters() {
  logActiveSignatureKey = null;
  logActiveMechanisms = null;
  logChartRange = null;
  const banner = document.getElementById('log-sig-filter-banner');
  if (banner) banner.style.display = 'none';
  const ids = ['log-search', 'log-time-from', 'log-time-to', 'log-node-filter', 'log-date-filter'];
  ids.forEach(function (id) { const el = document.getElementById(id); if (el) el.value = ''; });
  logToggleAllLevels(true);
}

// Jumps to a bookmarked line in the Log Stream: switch to the stream tab, reveal
// the row (clearing filters if the line is filtered out), page the infinite-scroll
// list up to it, then centre and flash it.
function logJumpToBookmark(key) {
  let idx = logFilteredEntries.findIndex(e => logBookmarkKey(e) === key);
  if (idx < 0) {
    logResetStreamFilters();
    idx = logFilteredEntries.findIndex(e => logBookmarkKey(e) === key);
    if (idx < 0) return;
  }
  const streamTab = document.querySelector('#panel-log-viewer .tabs .tab[data-help-key="log-viewer-stream"]');
  logSetTab('stream', streamTab);
  const row = logRevealRow(idx);
  if (row) {
    logCenterRow(row);
    row.classList.add('log-row-flash');
    setTimeout(function () { row.classList.remove('log-row-flash'); }, 1500);
  }
}

// ============================================================
// ERROR & EXCEPTION SIGNATURE AGGREGATOR
// ============================================================
let logSignatures = [];
let logActiveSignatureKey = null;
// Error-mechanism filter from the Insights "Error mechanisms" card: a Set of
// decoder rule ids (LOG_MECH_UNRECOGNIZED for records no rule explains), or null.
// Shares the signature filter's banner — one "filtering by" banner, one Clear.
let logActiveMechanisms = null;

function logOpenAggregator() {
  const modal = document.getElementById('log-aggregator-modal');
  if (modal) {
    modal.classList.add('active');
    logAnalyzeSignatures();
  }
}

function logCloseAggregator() {
  const modal = document.getElementById('log-aggregator-modal');
  if (modal) {
    modal.classList.remove('active');
  }
}

function logAnalyzeSignatures() {
  showLoader('Analyzing error signatures...');
  setTimeout(() => {
    try {
      const sigMap = new Map();
      let exceptionCount = 0;
      let plainMessageCount = 0;

      for (let i = 0; i < logAllEntries.length; i++) {
        const entry = logAllEntries[i];
        
        const isErrorOrWarn = ['ERROR', 'CRITICAL', 'WARN', 'WARNING'].includes(entry.level);
        const hasStackTrace = entry.stackLines > 0;
        if (!isErrorOrWarn && !hasStackTrace) continue;

        const sigInfo = logGetSignature(entry);
        if (sigInfo.type === 'exception') {
          exceptionCount++;
        } else {
          plainMessageCount++;
        }

        if (!sigMap.has(sigInfo.key)) {
          sigMap.set(sigInfo.key, {
            key: sigInfo.key,
            type: sigInfo.type,
            header: sigInfo.header,
            stack: sigInfo.stack,
            count: 0,
            level: entry.level,
            samples: [],
            entries: []
          });
        }

        const group = sigMap.get(sigInfo.key);
        group.count++;
        group.entries.push(entry);
        
        if (group.samples.length < 5) {
          group.samples.push({
            ts: entry.ts,
            line: entry.line,
            raw: entry.raw.split('\n')[0]
          });
        }
      }

      logSignatures = Array.from(sigMap.values());
      logRenderSignatures();
      
      document.getElementById('sig-summary-stats').innerHTML = 
        `Analyzed <strong>${logAllEntries.length}</strong> log entries. Found <strong>${logSignatures.length}</strong> unique error signatures (Exceptions: ${exceptionCount}, Warnings/Messages: ${plainMessageCount}).`;

    } catch (e) {
      console.error(e);
      window.mtToast('Error during log signature analysis: ' + e.message, 'error');
    } finally {
      hideLoader();
    }
  }, 50);
}

function logGetSignature(entry) {
  const msg = entry.msg || '';
  const lines = msg.split('\n');
  let header = lines[0] || '';
  
  header = normalizeString(header);
  
  const stack = [];
  for (let i = 1; i < lines.length; i++) {
    let line = lines[i].trim();
    if (line.startsWith('at ') || line.includes('.java:') || line.includes('.scala:')) {
      line = line.replace(/\.java:\d+/g, '.java:[LINE]')
                 .replace(/\.scala:\d+/g, '.scala:[LINE]')
                 .replace(/:c?\d+\b/g, ':[LINE]')
                 .replace(/\b\d+\b/g, '[NUM]');
      stack.push(line);
    }
    if (stack.length >= 4) break;
  }
  
  if (stack.length > 0) {
    return {
      type: 'exception',
      key: header + '\n' + stack.join('\n'),
      header: header,
      stack: stack
    };
  } else {
    return {
      type: 'message',
      key: header,
      header: header,
      stack: []
    };
  }
}

function normalizeString(str) {
  if (!str) return '';
  return str
    .replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g, '[UUID]')
    .replace(/\b0x[0-9a-fA-F]+\b/g, '[HEX]')
    .replace(/\b\d{15,19}\b/g, '[MENDIX_ID]')
    .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?\b/g, '[DATETIME]')
    .replace(/\b\d{2}:\d{2}:\d{2}(?:\.\d+)?\b/g, '[TIME]')
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, '[EMAIL]')
    .replace(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/g, '[IP]')
    .replace(/\b\d+\b/g, '[NUM]');
}

function logRenderSignatures() {
  const container = document.getElementById('sig-list-container');
  if (!container) return;

  const search = document.getElementById('sig-search').value.toLowerCase().trim();
  const sortVal = document.getElementById('sig-sort').value;
  const typeFilter = document.getElementById('sig-type-filter').value;

  let list = logSignatures.filter(s => {
    if (typeFilter === 'exceptions' && s.type !== 'exception') return false;
    if (typeFilter === 'messages' && s.type !== 'message') return false;

    if (search) {
      const matchHeader = s.header.toLowerCase().includes(search);
      const matchStack = s.stack.some(f => f.toLowerCase().includes(search));
      return matchHeader || matchStack;
    }
    return true;
  });

  list.sort((a, b) => {
    if (sortVal === 'count-desc') {
      return b.count - a.count;
    } else if (sortVal === 'count-asc') {
      return a.count - b.count;
    } else if (sortVal === 'name-asc') {
      return a.header.localeCompare(b.header);
    }
    return 0;
  });

  if (list.length === 0) {
    container.innerHTML = `<div style="padding:var(--sp-8); text-align:center; color:var(--text-secondary)">No signatures found matching the criteria.</div>`;
    return;
  }

  container.innerHTML = list.map((s, idx) => {
    const originalIdx = logSignatures.indexOf(s);
    const id = `sig-${originalIdx}`;
    const badgeClass = s.type === 'exception' ? 'badge-error' : 'badge-warning';
    const firstFrame = s.stack.length > 0 ? s.stack[0] : 'No stack trace';
    const stackTraceHtml = s.stack.length > 0 
      ? s.header + '\n' + s.stack.map(f => '    ' + f).join('\n')
      : s.header;

    const samplesHtml = s.samples.map(sample => {
      return `<li><span style="font-family:var(--font-mono); color:var(--accent)">Line ${sample.line} [${sample.ts}]</span>: <code>${escHtml(sample.raw)}</code></li>`;
    }).join('');

    return `
      <div class="sig-card" style="background:var(--bg-elevated); border:1px solid var(--border); border-radius:var(--r-md); padding:var(--sp-3); margin-bottom:var(--sp-2)">
        <div style="display:flex; align-items:center; gap:var(--sp-3); cursor:pointer" onclick="logToggleSigDetail('${id}')">
          <span class="badge ${badgeClass}" style="font-size:0.85rem; padding:4px 8px; min-width:60px; justify-content:center">${s.count}x</span>
          <div style="flex:1; overflow:hidden">
            <div style="font-family:var(--font-mono); font-size:0.85rem; font-weight:600; text-overflow:ellipsis; overflow:hidden; white-space:nowrap; color:var(--text-primary)" title="${escHtml(s.header)}">${escHtml(s.header)}</div>
            <div style="font-size:0.75rem; color:var(--text-secondary); text-overflow:ellipsis; overflow:hidden; white-space:nowrap">${escHtml(firstFrame)}</div>
          </div>
          <button class="btn btn-secondary btn-sm" style="flex-shrink:0" onclick="event.stopPropagation(); logFilterToSignature(${originalIdx})">Filter Logs</button>
        </div>
        <div id="sig-detail-${id}" style="display:none; margin-top:var(--sp-3); border-top:1px solid var(--border); padding-top:var(--sp-3)">
          <div class="form-label" style="margin-bottom:var(--sp-1)">Exception/Message Signature Pattern:</div>
          <pre style="background:var(--bg-overlay); padding:var(--sp-3); border-radius:var(--r-md); font-family:var(--font-mono); font-size:0.78rem; white-space:pre-wrap; word-break:break-all; color:var(--text-primary); max-height:200px; overflow-y:auto">${escHtml(stackTraceHtml)}</pre>
          
          <div class="form-label" style="margin-top:var(--sp-3); margin-bottom:var(--sp-1)">Sample Occurrences (Top 5):</div>
          <ul style="padding-left:var(--sp-4); font-size:0.78rem; color:var(--text-secondary); display:flex; flex-direction:column; gap:4px">
            ${samplesHtml}
          </ul>
        </div>
      </div>
    `;
  }).join('');
}

function logToggleSigDetail(id) {
  const el = document.getElementById(`sig-detail-${id}`);
  if (el) {
    el.style.display = el.style.display === 'none' ? 'block' : 'none';
  }
}

function logExpandAllSignatures(expand) {
  const list = document.getElementById('sig-list-container');
  if (!list) return;
  const details = list.querySelectorAll('[id^="sig-detail-"]');
  details.forEach(el => {
    el.style.display = expand ? 'block' : 'none';
  });
}

function logFilterToSignature(index) {
  const group = logSignatures[index];
  if (!group) return;
  
  logActiveSignatureKey = group.key;
  logActiveMechanisms = null;
  logShowFilterBanner('Filtering by Signature:', group.header);
  
  logCloseAggregator();
  logApplyFilters();
}

function logClearSignatureFilter() {
  logActiveSignatureKey = null;
  logActiveMechanisms = null;
  document.getElementById('log-sig-filter-banner').style.display = 'none';
  logApplyFilters();
}

function logShowFilterBanner(label, name) {
  document.getElementById('log-sig-filter-label').textContent = label;
  document.getElementById('log-sig-filter-name').textContent = name;
  document.getElementById('log-sig-filter-banner').style.display = 'flex';
}

// ============================================================
// LOG INSIGHTS — curated Mendix problem cards (data-driven)
// ============================================================
// Pure function, attached to window/self so Node tests can require it like the
// MFT/LQE/WSRE extractors. Consumes parser records ({level, logNode|node,
// message|msg, timestamp|ts}) and returns ONLY the problem categories that
// actually occur in the data — no empty cards (data-driven rule). Specialized
// detectors pull structured detail out of known Mendix pain points; everything
// else falls back to per-node error/warning hotspots. Zero new parsing:
// aggregation runs over records already produced by the log parser.

function logInsightsLevel(l) {
  l = (l || '').toUpperCase();
  if (l === 'WARNING') return 'WARN';
  if (l === 'ERR' || l === 'FATAL') return 'ERROR';
  return l;
}

// Collapse a message to a signature so distinct variants can be counted:
// UUIDs, Mendix ids, numbers and quoted literals become '#'.
function logInsightsSignature(msg) {
  return String(msg || '').split('\n')[0]
    .replace(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/g, '#')
    .replace(/'[^']*'/g, "'#'")
    .replace(/\b\d+\b/g, '#')
    .trim().slice(0, 200);
}

// Slow-query warning shape, mirroring LQE_SLOW_QUERY in the Log Query Extractor.
// Duplicated rather than shared because the two tools are independent modules;
// if the runtime ever changes the wording, both need the same edit.
const LOG_SLOW_QUERY = /^Query executed in (?:(\d+) seconds? and )?(\d+) milliseconds?:\s*([\s\S]+)/i;

// Statement identity for grouping slow-query warnings: the same normalization
// the Query Extractor uses for its duplicate detection — identical statements
// differ only in their bound values.
function logSlowQuerySig(sql) {
  return String(sql).replace(/\s+/g, ' ').replace(/\b\d+\b/g, '?').trim().slice(0, 120);
}

function logFmtDurMs(ms) {
  return ms >= 1000 ? +(ms / 1000).toFixed(1) + ' s' : ms + ' ms';
}

// The stream's filter for one row of the slow-query card. It compares statements, as the
// card did when it counted them: a search for the SQL text missed every statement that is
// logged over several lines. Travels in the signature filter's variable, so everything
// that clears that filter clears this one.
const LOG_SLOW_KEY = 'slow-query:';
function logSlowQueryKey(msg) {
  const m = String(msg).match(LOG_SLOW_QUERY);
  return m ? LOG_SLOW_KEY + logSlowQuerySig(m[3]) : null;
}

// Error mechanisms (Insights card 7). A mechanism is the id of the Error
// Decoder's first — most specific — match for a record, given the same text the
// Explain chip hands over (logDecoderText). These four already have a card of
// their own above, with detail the mechanism card could not show.
const LOG_MECH_UNRECOGNIZED = '(unrecognized)';
const LOG_MECH_OWN_CARD = new Set([
  'mx-request-state-size',       // Request state bloat
  'mx-widget-missing-parameter', // Runtime operation missing parameters
  'mx-taskqueue-failed',         // TaskQueue — failed background tasks
  'mx-slow-query-warning'        // Slow queries
]);
const logMechTitles = new Map();

// Mechanism id of one WARN/ERROR/CRITICAL record, LOG_MECH_UNRECOGNIZED when no
// rule explains it, null for other levels, for records another Insights card
// took, or when the decoder is not loaded.
// Cached on the record like _edxHasMatch, so the stream's mechanism filter reads
// what the card counted. The decoder runs every rule over message and stack, and
// a log repeats a few hundred signatures tens of thousands of times — so within
// one pass it runs once per node + Aggregate Errors signature (`memo`).
function logMechanismOf(rec, row, memo) {
  if (rec._edxMech !== undefined) return rec._edxMech;
  row = row || rec;
  const level = logInsightsLevel(row.level);
  if (level !== 'WARN' && level !== 'ERROR' && level !== 'CRITICAL') return null;
  if (typeof window === 'undefined' || typeof window.edxDecode !== 'function') return null;
  const key = memo ? row.node + '|' + logGetSignature(row).key : null;
  let id = key != null ? memo.get(key) : undefined;
  if (id === undefined) {
    const top = window.edxDecode(logDecoderText(row)).matches[0];
    id = top ? top.id : LOG_MECH_UNRECOGNIZED;
    if (top) logMechTitles.set(top.id, top.title);
    if (key != null) memo.set(key, id);
  }
  rec._edxMech = id;
  return id;
}

function logExtractInsights(records, opts) {
  opts = opts || {};
  const warnMin = opts.warnHotspotMin != null ? opts.warnHotspotMin : 10;
  // A handful of DEBUG lines is normal; a node left at TRACE is what this looks
  // for, so the per-node floor is deliberately well above incidental logging.
  const verboseMin = opts.verboseMin != null ? opts.verboseMin : 25;
  records = records || [];

  const rows = records.map(function (r) {
    return {
      level: logInsightsLevel(r.level),
      node:  (r.logNode != null ? r.logNode : r.node) || '',
      msg:   String(r.message != null ? r.message : r.msg || ''),
      ts:    (r.timestamp != null ? r.timestamp : r.ts) || ''
    };
  });

  const consumed = new Array(rows.length).fill(false);
  const categories = [];

  let warnings = 0, errors = 0;
  for (let i = 0; i < rows.length; i++) {
    if (rows[i].level === 'WARN') warnings++;
    else if (rows[i].level === 'ERROR' || rows[i].level === 'CRITICAL') errors++;
  }

  function agg() { return { count: 0, firstTs: '', lastTs: '', sample: '', sigs: new Set() }; }
  function bump(a, r) {
    a.count++;
    if (!a.firstTs) a.firstTs = r.ts;
    a.lastTs = r.ts;
    if (!a.sample) a.sample = r.msg.split('\n')[0];
    a.sigs.add(logInsightsSignature(r.msg));
  }
  function finishCat(key, title, severity, a, filter, items, subtitle) {
    return {
      key: key, title: title, severity: severity,
      count: a.count, distinct: a.sigs.size,
      firstTs: a.firstTs, lastTs: a.lastTs, sample: a.sample,
      subtitle: subtitle || '', filter: filter, items: items || []
    };
  }
  function itemsFromMap(map, parentFilter, searchIsLabel) {
    return Array.from(map.entries()).map(function (e) {
      const label = e[0], a = e[1];
      return {
        label: label, count: a.count, sample: a.sample, distinct: a.sigs.size,
        filter: {
          node: parentFilter.node, levels: parentFilter.levels,
          search: searchIsLabel === false ? '' : label
        }
      };
    }).sort(function (x, y) { return y.count - x.count; });
  }

  // ── 1. Access denied — user lacks microflow/entity rights (WebUI WARNING) ──
  {
    const byMf = new Map(); const users = new Set(); const cat = agg();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.node !== 'WebUI' || r.level !== 'WARN') continue;
      const m = r.msg.match(/User '([^']*)' attempted to execute .*?\(microflow call '([^']+)'\)/);
      if (!m) continue;
      consumed[i] = true; bump(cat, r); users.add(m[1]);
      if (!byMf.has(m[2])) byMf.set(m[2], agg());
      bump(byMf.get(m[2]), r);
    }
    if (cat.count > 0) {
      categories.push(finishCat('perm-denied', 'Access denied — user lacks rights', 'warning', cat,
        { node: 'WebUI', levels: 'WARN', search: 'attempted to execute' },
        itemsFromMap(byMf, { node: 'WebUI', levels: 'WARN' }),
        cat.count + ' denied call(s) · ' + users.size + ' user(s) · ' + byMf.size + ' microflow(s)'));
    }
  }

  // ── 2. Runtime operation missing parameters (WebUI WARNING) ──
  {
    const byOp = new Map(); const cat = agg();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (consumed[i] || r.node !== 'WebUI' || r.level !== 'WARN') continue;
      if (!/is missing parameters/.test(r.msg)) continue;
      consumed[i] = true; bump(cat, r);
      const m = r.msg.match(/is missing parameters: \[([^\]]*)\]/);
      const key = m ? m[1] : '(unknown)';
      if (!byOp.has(key)) byOp.set(key, agg());
      bump(byOp.get(key), r);
    }
    if (cat.count > 0) {
      categories.push(finishCat('missing-params', 'Runtime operation missing parameters', 'warning', cat,
        { node: 'WebUI', levels: 'WARN', search: 'is missing parameters' },
        itemsFromMap(byOp, { node: 'WebUI', levels: 'WARN' }, false),
        cat.count + ' occurrence(s) · ' + byOp.size + ' distinct parameter set(s)'));
    }
  }

  // ── 3. Request state bloat — session memory (RequestStatistics WARNING) ──
  {
    const cat = agg(); let maxSize = 0, threshold = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.node !== 'RequestStatistics' || r.level !== 'WARN') continue;
      const m = r.msg.match(/Request state size of (\d+) objects exceeds the threshold of (\d+)/);
      if (!m) continue;
      consumed[i] = true; bump(cat, r);
      maxSize = Math.max(maxSize, parseInt(m[1], 10));
      threshold = parseInt(m[2], 10);
    }
    if (cat.count > 0) {
      categories.push(finishCat('session-bloat', 'Request state bloat (session memory)', 'warning', cat,
        { node: 'RequestStatistics', levels: 'WARN', search: 'Request state size' }, [],
        cat.count + ' request(s) over limit · peak ' + maxSize + ' objects (threshold ' + threshold + ')'));
    }
  }

  // ── 4. TaskQueue — failed background tasks (ERROR); retry loops surface here ──
  {
    const byTask = new Map(); const cat = agg();
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.node !== 'TaskQueue' || (r.level !== 'ERROR' && r.level !== 'CRITICAL')) continue;
      // Task args can contain single quotes (e.g. MailTo='...'), so capture the
      // task name (up to '(' or quote) and the queue name independently rather
      // than with one brittle regex that would drop those failures.
      const tm = r.msg.match(/Failed to execute task '([^'(]+)/);
      if (!tm) continue;
      consumed[i] = true; bump(cat, r);
      const task = tm[1].trim();
      const qm = r.msg.match(/from task queue '([^']+)'/);
      const queue = qm ? qm[1] : '(unknown)';
      const key = task + '  ·  queue ' + queue;
      if (!byTask.has(key)) byTask.set(key, { agg: agg(), task: task });
      bump(byTask.get(key).agg, r);
    }
    if (cat.count > 0) {
      const items = Array.from(byTask.entries()).map(function (e) {
        const a = e[1].agg;
        return { label: e[0], count: a.count, sample: a.sample, distinct: a.sigs.size,
          filter: { node: 'TaskQueue', levels: 'ERROR,CRITICAL', search: e[1].task } };
      }).sort(function (x, y) { return y.count - x.count; });
      const loops = items.filter(function (it) { return it.count >= 5; }).length;
      categories.push(finishCat('taskqueue-fail', 'TaskQueue — failed background tasks', 'error', cat,
        { node: 'TaskQueue', levels: 'ERROR,CRITICAL', search: 'Failed to execute task' }, items,
        cat.count + ' failure(s) · ' + byTask.size + ' task(s)' + (loops ? ' · ' + loops + ' retry-loop(s)' : '')));
    }
  }

  // ── 5. Slow-query warnings (ConnectionBus_Queries WARNING) ──
  // The only database signal available at default production log levels — the
  // Log Query Extractor already treats it as first class, while Insights used to
  // drop it into an anonymous per-node bucket that said nothing about duration.
  {
    const byStmt = new Map(); const cat = agg(); let worstMs = 0;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (consumed[i] || r.node !== 'ConnectionBus_Queries' || r.level !== 'WARN') continue;
      const m = r.msg.match(LOG_SLOW_QUERY);
      if (!m) continue;
      consumed[i] = true; bump(cat, r);
      const ms = (m[1] ? parseInt(m[1], 10) * 1000 : 0) + parseInt(m[2], 10);
      if (ms > worstMs) worstMs = ms;
      const key = logSlowQuerySig(m[3]);
      if (!byStmt.has(key)) byStmt.set(key, { a: agg(), worst: 0 });
      const e = byStmt.get(key);
      bump(e.a, r);
      if (ms > e.worst) e.worst = ms;
    }
    if (cat.count > 0) {
      const items = Array.from(byStmt.entries()).map(function (e) {
        return {
          label: e[0] + '  ·  worst ' + logFmtDurMs(e[1].worst),
          count: e[1].a.count, sample: e[1].a.sample, distinct: e[1].a.sigs.size,
          filter: { node: 'ConnectionBus_Queries', levels: 'WARN', search: '', mech: LOG_SLOW_KEY + e[0] }
        };
      }).sort(function (x, y) { return y.count - x.count; });
      const c = finishCat('slow-queries', 'Slow queries (runtime warnings)', 'warning', cat,
        { node: 'ConnectionBus_Queries', levels: 'WARN', search: '' }, items,
        cat.count + ' slow quer' + (cat.count === 1 ? 'y' : 'ies') + ' · ' + byStmt.size +
        ' distinct statement(s) · worst ' + logFmtDurMs(worstMs));
      c.crossLink = 'log-query-extractor';
      categories.push(c);
    }
  }

  // ── 6. Nodes logging at TRACE/DEBUG — a fact about the log, not a problem ──
  // "Why is my log 60 MB and my app slow" is most often answered by a log node
  // left at TRACE on production. The Levels matrix already counts this; nobody
  // ever stated it as a finding. Phrased as an observation (severity 'info'),
  // because verbose logging in a development environment is intentional.
  {
    const counts = new Map();
    for (let i = 0; i < rows.length; i++) {
      const lv = rows[i].level;
      if (lv !== 'TRACE' && lv !== 'DEBUG') continue;
      const key = rows[i].node || '(unknown)';
      counts.set(key, (counts.get(key) || 0) + 1);
    }
    const loud = new Set();
    counts.forEach(function (n, node) { if (n >= verboseMin) loud.add(node); });
    if (loud.size) {
      // Second pass so the card's own span and sample come from the qualifying
      // nodes only — summing the per-node aggregates would report the first
      // node's last timestamp as the category's.
      const byNode = new Map(); const cat = agg();
      for (let i = 0; i < rows.length; i++) {
        const r = rows[i];
        if (r.level !== 'TRACE' && r.level !== 'DEBUG') continue;
        const key = r.node || '(unknown)';
        if (!loud.has(key)) continue;
        bump(cat, r);
        if (!byNode.has(key)) byNode.set(key, agg());
        bump(byNode.get(key), r);
      }
      const share = function (n) { return rows.length ? Math.round(n / rows.length * 100) : 0; };
      const items = Array.from(byNode.entries()).map(function (e) {
        return {
          label: e[0] + '  ·  ' + share(e[1].count) + '% of the log',
          count: e[1].count, sample: e[1].sample, distinct: e[1].sigs.size,
          filter: { node: e[0], levels: 'TRACE,DEBUG', search: '' }
        };
      }).sort(function (x, y) { return y.count - x.count; });
      categories.push(finishCat('verbose-nodes', 'Nodes logging at TRACE/DEBUG', 'info', cat,
        { node: '', levels: 'TRACE,DEBUG', search: '' }, items,
        cat.count + ' entr' + (cat.count === 1 ? 'y' : 'ies') + ' · ' + share(cat.count) +
        '% of the log · ' + loud.size + ' node(s) at ' + verboseMin + '+ entries'));
    }
  }

  // ── 7. Error mechanisms — WARN/ERROR grouped by what the Error Decoder says ──
  // Text signatures split one mechanism into hundreds of variants (a 404 per
  // file name, a null-id per object); the decoder's rule is the cause they
  // share. Measured on NewLogs: median 44% fewer rows than Insights signatures.
  // Records a card above already took, and mechanisms that own a card above,
  // are left out, so nothing is shown twice (Access denied has no decoder rule
  // and would otherwise sit under "unrecognized"). Records no rule explains
  // stay in, as one visible "unrecognized" row.
  // Only offered when the decoder is loaded and recognizes at least one record.
  {
    const byMech = new Map(); const cat = agg();
    const memo = new Map(); let hasErr = false;
    for (let i = 0; i < rows.length; i++) {
      const r = rows[i];
      if (r.level !== 'WARN' && r.level !== 'ERROR' && r.level !== 'CRITICAL') continue;
      // Marked, not just skipped: the stream's mechanism filter reads this
      // cache, and a record left undecided would be decoded there and land
      // under "unrecognized" — more rows than the card counted.
      if (consumed[i]) { records[i]._edxMech = null; continue; }
      const id = logMechanismOf(records[i], r, memo);
      if (id == null || LOG_MECH_OWN_CARD.has(id)) continue;
      bump(cat, r);
      if (r.level !== 'WARN') hasErr = true;
      if (!byMech.has(id)) byMech.set(id, agg());
      bump(byMech.get(id), r);
    }
    const unrec = byMech.get(LOG_MECH_UNRECOGNIZED);
    const known = byMech.size - (unrec ? 1 : 0);
    if (known > 0) {
      const items = Array.from(byMech.entries())
        .filter(function (e) { return e[0] !== LOG_MECH_UNRECOGNIZED; })
        .map(function (e) {
          return { label: logMechTitles.get(e[0]) || e[0], count: e[1].count, sample: e[1].sample,
            distinct: e[1].sigs.size, mechanism: e[0],
            filter: { node: '', levels: 'WARN,ERROR,CRITICAL', search: '', mech: e[0] } };
        }).sort(function (x, y) { return y.count - x.count; });
      if (unrec) {
        items.push({ label: 'unrecognized', count: unrec.count, sample: unrec.sample,
          distinct: unrec.sigs.size, pinned: true,
          filter: { node: '', levels: 'WARN,ERROR,CRITICAL', search: '', mech: LOG_MECH_UNRECOGNIZED } });
      }
      categories.push(finishCat('error-mechanisms', 'Error mechanisms', hasErr ? 'error' : 'warning', cat,
        { node: '', levels: 'WARN,ERROR,CRITICAL', search: '', mech: Array.from(byMech.keys()).join(',') }, items,
        cat.count + ' entr' + (cat.count === 1 ? 'y' : 'ies') + ' · ' + known + ' mechanism(s) · ' +
        (unrec ? unrec.count : 0) + ' unrecognized'));
    }
  }

  // ── 8. Generic per-node hotspots for everything not captured above ──
  const buckets = new Map();
  for (let i = 0; i < rows.length; i++) {
    if (consumed[i]) continue;
    const r = rows[i];
    const isErr = r.level === 'ERROR' || r.level === 'CRITICAL';
    const isWarn = r.level === 'WARN';
    if (!isErr && !isWarn) continue;
    const bkey = (isErr ? 'E|' : 'W|') + r.node;
    if (!buckets.has(bkey)) buckets.set(bkey, { node: r.node, severity: isErr ? 'error' : 'warning', a: agg(), sigMap: new Map() });
    const b = buckets.get(bkey);
    bump(b.a, r);
    const sig = logInsightsSignature(r.msg);
    if (!b.sigMap.has(sig)) b.sigMap.set(sig, agg());
    bump(b.sigMap.get(sig), r);
  }
  buckets.forEach(function (b) {
    if (b.severity === 'warning' && b.a.count < warnMin) return;
    const levels = b.severity === 'error' ? 'ERROR,CRITICAL' : 'WARN';
    const items = Array.from(b.sigMap.entries()).map(function (e) {
      return { label: e[0], count: e[1].count, sample: e[1].sample, distinct: 1,
        filter: { node: b.node, levels: levels, search: '' } };
    }).sort(function (x, y) { return y.count - x.count; }).slice(0, 8);
    categories.push(finishCat('node-' + b.severity + '-' + b.node,
      b.node + (b.severity === 'error' ? ' — errors' : ' — warnings'), b.severity, b.a,
      { node: b.node, levels: levels, search: '' }, items,
      b.a.count + ' entr' + (b.a.count === 1 ? 'y' : 'ies') + ' · ' + b.sigMap.size + ' distinct message(s)'));
  });

  // Problems first, observations last: an 'info' card states a fact about the
  // log and must never outrank an error, however many entries it counts.
  const sevRank = { error: 0, warning: 1, info: 2 };
  categories.sort(function (x, y) {
    const sr = (sevRank[x.severity] || 0) - (sevRank[y.severity] || 0);
    if (sr) return sr;
    return y.count - x.count;
  });

  return { categories: categories, stats: { records: rows.length, warnings: warnings, errors: errors, categories: categories.length } };
}

// ============================================================
// LEVEL MATRIX — LogNode × level pivot (data-driven)
// ============================================================
// Pure function, attached to window/self so Node tests require it like the
// other extractors. Consumes parser records ({level, logNode|node}) and returns
// only the levels and nodes that actually occur — no empty rows/columns
// (data-driven rule). Zero new parsing: it counts records the log parser already
// produced. Nodes rank by ERROR+CRITICAL volume so the noisiest logger floats up.

const LOG_LEVEL_ORDER = ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'CRITICAL'];

function logMatrixLevel(l) {
  l = (l || '').toUpperCase();
  if (l === 'WARNING') return 'WARN';
  if (l === 'ERR' || l === 'FATAL') return 'ERROR';
  return l;
}

function logBuildLevelMatrix(records) {
  records = records || [];
  const nodeMap = new Map();       // node → { node, counts:{level:n}, total }
  const levelTotals = {};
  const present = new Set();
  let grandTotal = 0;

  for (let i = 0; i < records.length; i++) {
    const r = records[i];
    const level = logMatrixLevel(r.level);
    if (LOG_LEVEL_ORDER.indexOf(level) === -1) continue; // ignore unknown levels
    const node = ((r.logNode != null ? r.logNode : r.node) || 'Runtime') || 'Runtime';
    if (!nodeMap.has(node)) nodeMap.set(node, { node: node, counts: {}, total: 0 });
    const row = nodeMap.get(node);
    row.counts[level] = (row.counts[level] || 0) + 1;
    row.total++;
    levelTotals[level] = (levelTotals[level] || 0) + 1;
    present.add(level);
    grandTotal++;
  }

  const levels = LOG_LEVEL_ORDER.filter(l => present.has(l));
  const nodes = Array.from(nodeMap.values());
  nodes.sort(function (a, b) {
    const ae = (a.counts.ERROR || 0) + (a.counts.CRITICAL || 0);
    const be = (b.counts.ERROR || 0) + (b.counts.CRITICAL || 0);
    if (be !== ae) return be - ae;
    if (b.total !== a.total) return b.total - a.total;
    return a.node.localeCompare(b.node);
  });

  return { levels: levels, nodes: nodes, levelTotals: levelTotals, grandTotal: grandTotal, nodeCount: nodes.length };
}

// Renders the pivot table. Honors the data-driven rule: no log → guidance;
// otherwise one row per node, one column per level that occurs. Every non-zero
// cell is clickable and hands node+level to logInsightFilter (jumps to the
// Stream pre-filtered); zero cells are inert. Error/critical columns are tinted.
function logRenderMatrix() {
  const out = document.getElementById('log-matrix-output');
  if (!out) return;

  if (!logAllEntries.length) {
    out.innerHTML = '<div class="log-insights-empty">'
      + '<p style="font-weight:600;margin-bottom:6px">No log loaded yet</p>'
      + '<p style="font-size:0.8rem;color:var(--text-muted)">The Levels matrix pivots the loaded log by log node × severity so you can see, at a glance, which logger is producing the errors and which nodes are running at DEBUG/TRACE. Load a log in the <strong>Log Stream</strong> tab; then click any cell to filter the stream to exactly those entries.</p></div>';
    return;
  }

  const m = logBuildLevelMatrix(logAllEntries);
  if (m.grandTotal === 0) {
    out.innerHTML = '<div class="log-insights-empty"><p style="font-weight:600">No leveled entries to pivot</p></div>';
    return;
  }

  const levelClass = { TRACE: 'lm-trace', DEBUG: 'lm-debug', INFO: 'lm-info', WARN: 'lm-warn', ERROR: 'lm-error', CRITICAL: 'lm-critical' };

  const head = '<div class="log-insights-summary">Pivot of <strong>' + m.grandTotal + '</strong> entr' + (m.grandTotal === 1 ? 'y' : 'ies') + ' · '
    + '<strong>' + m.nodeCount + '</strong> log node' + (m.nodeCount === 1 ? '' : 's') + ' × <strong>' + m.levels.length + '</strong> level' + (m.levels.length === 1 ? '' : 's')
    + ' · <span style="color:var(--text-muted)">click a cell to filter the stream</span></div>';

  let thead = '<tr><th class="lm-node-th">Log node</th>';
  m.levels.forEach(function (l) {
    thead += '<th class="lm-lvl-th ' + (levelClass[l] || '') + '" onclick="logInsightFilter(\'\',' + logJsStr(l) + ',\'\')" title="Filter the stream to all ' + l + ' entries">' + l + '</th>';
  });
  thead += '<th class="lm-total-th">Total</th></tr>';

  // Heat per COLUMN, not per row or globally. The question this table answers is
  // "for this severity, which node is responsible?", and only column scaling
  // answers it: globally, MicroflowEngine's 76 204 TRACE entries would flatten
  // every other cell to invisible, and per row every row would get one full-heat
  // cell, which says nothing. Log scale because the counts span 2 … 98 482.
  //
  // levelVar is spelled out rather than built from the level name: the level is
  // WARN but the token is --log-warning, so `'--log-' + l.toLowerCase()` yields an
  // undefined custom property for that one column and color-mix silently drops the
  // whole declaration — WARN would be the only column with no heat.
  const levelVar = {
    TRACE: '--log-trace', DEBUG: '--log-debug', INFO: '--log-info',
    WARN: '--log-warning', ERROR: '--log-error', CRITICAL: '--log-critical'
  };
  const colMax = {};
  m.levels.forEach(function (l) {
    colMax[l] = m.nodes.reduce(function (mx, row) { return Math.max(mx, row.counts[l] || 0); }, 0);
  });
  function heat(level, c) {
    const mx = colMax[level] || 0;
    const v = levelVar[level];
    if (c <= 0 || mx <= 0 || !v) return '';
    const t = Math.log(c + 1) / Math.log(mx + 1);
    return ' style="background:color-mix(in srgb, var(' + v + ') ' + Math.round(8 + 42 * t) + '%, transparent)"';
  }

  const body = m.nodes.map(function (row) {
    let tr = '<tr><td class="lm-node" onclick="logInsightFilter(' + logJsStr(row.node) + ',\'\',\'\')" title="Filter the stream to node ' + escHtml(row.node) + '">' + escHtml(row.node) + '</td>';
    m.levels.forEach(function (l) {
      const c = row.counts[l] || 0;
      if (c === 0) { tr += '<td class="lm-cell lm-zero">·</td>'; return; }
      tr += '<td class="lm-cell ' + (levelClass[l] || '') + '"' + heat(l, c) + ' onclick="logInsightFilter(' + logJsStr(row.node) + ',' + logJsStr(l) + ',\'\')" title="Filter to ' + escHtml(row.node) + ' · ' + l + ' (' + c + ')">' + c + '</td>';
    });
    tr += '<td class="lm-cell lm-total" onclick="logInsightFilter(' + logJsStr(row.node) + ',\'\',\'\')">' + row.total + '</td></tr>';
    return tr;
  }).join('');

  let tfoot = '<tr class="lm-foot"><td class="lm-node">All nodes</td>';
  m.levels.forEach(function (l) {
    const c = m.levelTotals[l] || 0;
    tfoot += '<td class="lm-cell ' + (levelClass[l] || '') + '" onclick="logInsightFilter(\'\',' + logJsStr(l) + ',\'\')">' + c + '</td>';
  });
  tfoot += '<td class="lm-cell lm-total">' + m.grandTotal + '</td></tr>';

  out.innerHTML = head
    + '<div class="log-matrix-wrap"><table class="log-matrix"><thead>' + thead + '</thead>'
    + '<tbody>' + body + '</tbody>'
    + '<tfoot>' + tfoot + '</tfoot></table></div>';
}

// ============================================================
// ADVANCED LOG INTELLIGENCE (Correlation, Sequence, Gantt)
// ============================================================

function logSetTab(tabId, el) {
  document.querySelectorAll('#panel-log-viewer .tabs .tab').forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
  if (el) { el.classList.add('active'); el.setAttribute('aria-selected', 'true'); }

  const tabs = ['stream', 'insights', 'matrix', 'correlation', 'sequence', 'gantt'];
  tabs.forEach(t => {
    const pane = document.getElementById('log-tab-' + t);
    if (pane) pane.style.display = (t === tabId) ? 'flex' : 'none';
  });
  if (tabId === 'insights') logRenderInsights();
  if (tabId === 'matrix') logRenderMatrix();
  if (tabId === 'correlation') logRenderCorrelations();
}

// Insights is computed when its tab opens, but the tab has to say how many problems
// there are before anyone opens it. The result is cached per loaded entry array
// (the array is replaced on every load) and counted while the browser is idle —
// 571 ms on a 55,248-record log, so never on the path that renders the stream.
let logInsightsCache = null;
function logInsightsFor(entries) {
  if (!logInsightsCache || logInsightsCache.entries !== entries) {
    logInsightsCache = { entries: entries, result: logExtractInsights(entries) };
  }
  return logInsightsCache.result;
}
function logUpdateInsightsCount() {
  const badge = document.getElementById('log-insights-count');
  if (!badge) return;
  badge.textContent = '';
  const entries = logAllEntries;
  if (!entries.length) return;
  const run = function () {
    if (entries !== logAllEntries) return;
    const n = logInsightsFor(entries).categories.filter(function (c) { return c.severity !== 'info'; }).length;
    badge.textContent = n ? ' · ' + n : '';
  };
  if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 1000 });
  else setTimeout(run, 0);
}

// Builds the Insights problem-card overview from the loaded records. Honors the
// data-driven rule: empty log → guidance; loaded but no WARN/ERROR patterns →
// an explicit "clean" state; otherwise one card per category that occurs.
function logRenderInsights() {
  const out = document.getElementById('log-insights-output');
  if (!out) return;

  if (!logAllEntries.length) {
    out.innerHTML = '<div class="log-insights-empty">'
      + '<p style="font-weight:600;margin-bottom:6px">No log loaded yet</p>'
      + '<p style="font-size:0.8rem;color:var(--text-muted)">Insights scans WARNING/ERROR patterns (permission violations, session-state bloat, TaskQueue failures, slow-query warnings, error mechanisms the Error Decoder recognizes, per-node error hotspots) and shows a card for each problem that actually appears — nothing more. It also states one fact about the log itself: which log nodes are running at TRACE/DEBUG.</p></div>';
    return;
  }

  const result = logInsightsFor(logAllEntries);
  const cats = result.categories;

  // Observations ('info') are not problems, so they are counted separately —
  // a log whose only card says "these nodes log at TRACE" is still a clean log.
  const problems = cats.filter(function (c) { return c.severity !== 'info'; }).length;
  const notes = cats.length - problems;

  const head = '<div class="log-insights-summary">Scanned <strong>' + result.stats.records + '</strong> entries · '
    + '<span style="color:var(--log-error)">' + result.stats.errors + ' errors</span> · '
    + '<span style="color:var(--log-warning)">' + result.stats.warnings + ' warnings</span> · '
    + '<strong>' + problems + '</strong> problem categor' + (problems === 1 ? 'y' : 'ies')
    + (notes ? ' · <strong>' + notes + '</strong> observation' + (notes === 1 ? '' : 's') : '') + '</div>';

  const cleanNote = '<div class="log-insights-empty" style="margin-top:var(--sp-4)">'
    + '<p style="font-weight:600;margin-bottom:6px">No WARNING/ERROR patterns found</p>'
    + '<p style="font-size:0.8rem;color:var(--text-muted)">This log is clean at WARNING level and above. If you expected background-job or microflow detail, raise the relevant log nodes to DEBUG/TRACE and reproduce the scenario.</p></div>';

  if (cats.length === 0) {
    out.innerHTML = head + cleanNote;
    return;
  }

  const cards = cats.map(function (c, i) {
    // 'info' used --accent, the brand colour and the loudest thing on the tab,
    // for the card that is explicitly not a problem. --info reads as a note.
    const sevColor = c.severity === 'error' ? 'var(--log-error)'
      : (c.severity === 'info' ? 'var(--info)' : 'var(--log-warning)');
    const span = (c.firstTs && c.lastTs && c.firstTs !== c.lastTs)
      ? '<span class="log-insights-span" title="First → last occurrence">' + escHtml(logInsightsShortTs(c.firstTs)) + ' → ' + escHtml(logInsightsShortTs(c.lastTs)) + '</span>' : '';
    // A pinned item (the mechanism card's "unrecognized" row) is always listed,
    // however far down the count order puts it — hiding it would overstate
    // how much of the log the rules explain.
    const shown = (c.items || []).slice(0, 12);
    (c.items || []).slice(12).forEach(function (it) { if (it.pinned) shown.push(it); });
    const itemsHtml = (c.items && c.items.length) ? '<div class="log-insights-items" id="log-insights-items-' + i + '" style="display:none">'
      + shown.map(function (it) {
          const decode = it.mechanism
            ? '<button class="btn btn-ghost btn-sm log-insights-decode" onclick="event.stopPropagation();logInsightsDecode(' + logJsStr(it.mechanism) + ')" title="Open the first of these entries in the Mendix Error Decoder">Decode</button>' : '';
          return '<div class="log-insights-item" onclick="logInsightFilter(' + logInsightsAttr(it.filter) + ')" title="Filter the stream to these entries">'
            + '<span class="log-insights-item-count" title="' + it.count + ' entries">' + logInsightsCount(it.count) + '×</span>'
            + '<span class="log-insights-item-label">' + escHtml(it.label) + '</span>' + decode + '</div>';
        }).join('')
      + (c.items.length > shown.length ? '<div style="font-size:0.72rem;color:var(--text-muted);padding:4px 8px">…and ' + (c.items.length - shown.length) + ' more</div>' : '')
      + '</div>' : '';
    const toggle = (c.items && c.items.length)
      ? '<button class="btn btn-ghost btn-sm log-insights-toggle" onclick="event.stopPropagation();logInsightsToggle(' + i + ')">Breakdown (' + c.items.length + ')</button>' : '';
    const cross = (c.crossLink && LOG_INSIGHT_TOOLS[c.crossLink])
      ? '<button class="btn btn-ghost btn-sm" onclick="event.stopPropagation();logInsightsOpenTool(\'' + c.crossLink + '\')" title="' + LOG_INSIGHT_TOOLS[c.crossLink].title + '">' + LOG_INSIGHT_TOOLS[c.crossLink].label + '</button>' : '';

    return '<div class="log-insights-card" style="border-left:3px solid ' + sevColor + '">'
      + '<div class="log-insights-card-head" onclick="logInsightFilter(' + logInsightsAttr(c.filter) + ')" title="Filter the stream to these entries">'
      +   '<span class="log-insights-count" style="background:' + sevColor + '" title="' + c.count + ' entries">' + logInsightsCount(c.count) + '×</span>'
      +   '<div style="flex:1;min-width:0">'
      +     '<div class="log-insights-title">' + escHtml(c.title) + '</div>'
      +     '<div class="log-insights-sub">' + escHtml(c.subtitle) + '</div>'
      +     (c.sample ? '<div class="log-insights-sample" title="' + escHtml(c.sample) + '">' + escHtml(c.sample) + '</div>' : '')
      +   '</div>'
      +   span
      + '</div>'
      + ((toggle || cross) ? '<div class="log-insights-actions">' + toggle + cross + '</div>' : '')
      + itemsHtml
      + '</div>';
  }).join('');

  out.innerHTML = head + (problems === 0 ? cleanNote : '') + '<div class="log-insights-grid">' + cards + '</div>';
}

// Cross-links an Insights card can offer. A card names the tool; the label and
// tooltip live here so the pure extractor stays free of UI copy.
const LOG_INSIGHT_TOOLS = {
  'log-query-extractor': {
    label: 'Open in Query Extractor',
    title: 'Open the Log Query Extractor on this log — it reads the same slow-query warnings and shows the full SQL, with a By-statement view for total cost'
  }
};

// Hands the loaded log over to another tool, with the same fallback every other
// cross-link uses: if the target has nothing, give it this file so one load
// powers both. The full log goes over, not the filtered view — the target needs
// the lines the current level filter happens to be hiding.
function logInsightsOpenTool(toolId) {
  if (window.navigateWithReturn) window.navigateWithReturn(toolId);
  if (toolId === 'log-query-extractor' && window.lqeLoadText &&
      window.lqeHasData && !window.lqeHasData() && logAllEntries.length) {
    window.lqeLoadText(logEntriesToText(logAllEntries));
  }
}

function logInsightsShortTs(ts) {
  const m = String(ts).match(/(\d{2}:\d{2}:\d{2})/);
  return m ? m[1] : ts;
}

// A count badge is a label, not a figure to read digit by digit. "176908×" was
// four times wider than its neighbours and broke the row's rhythm — and it sat
// on the one card that is an observation rather than a problem, so the widest,
// loudest element on the tab was also the least actionable. The exact number is
// still one hover away.
function logInsightsCount(n) {
  if (!isFinite(n)) return String(n);
  if (n >= 1000000) return (n / 1000000).toFixed(n < 10000000 ? 1 : 0).replace(/\.0$/, '') + 'M';
  if (n >= 10000) return Math.round(n / 1000) + 'k';
  return String(n);
}

// Serializes a filter object into an inline-handler argument list, safely quoted.
// Two escapes, in this order: JavaScript first (the string literal the handler
// will parse), then HTML (the double-quoted attribute the browser unescapes
// before it ever sees JavaScript). The HTML half matters as soon as a filter
// carries a double quote — a slow-query breakdown searches on raw SQL such as
// SELECT "sales$order"…, which without it closes the onclick attribute early
// and the click throws a SyntaxError instead of filtering.
function logInsightsAttr(f) {
  const q = function (s) {
    return "'" + String(s == null ? '' : s)
      .replace(/\\/g, '\\\\').replace(/'/g, "\\'")
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;') + "'";
  };
  return q(f.node) + ',' + q(f.levels) + ',' + q(f.search) + (f.mech ? ',' + q(f.mech) : '');
}

// "Decode" on a mechanism row: the first entry of that mechanism goes to the
// Error Decoder exactly as the stream's Explain chip would send it.
function logInsightsDecode(id) {
  const e = logAllEntries.find(function (x) { return x._edxMech === id; });
  if (e) logExplainEntry(e);
}

function logInsightsToggle(i) {
  const el = document.getElementById('log-insights-items-' + i);
  if (el) el.style.display = el.style.display === 'none' ? 'block' : 'none';
}

// Card/item click → jump to the Log Stream tab with matching filters applied.
// `mech` comes from the mechanism card (comma-separated decoder rule ids) and from a row of
// the slow-query card (one statement); every other card clears what an earlier click left.
function logInsightFilter(node, levels, search, mech) {
  if (mech && mech.indexOf(LOG_SLOW_KEY) === 0) {
    logActiveMechanisms = null;
    logActiveSignatureKey = mech;
    logShowFilterBanner('Filtering by slow query:', mech.slice(LOG_SLOW_KEY.length));
  } else if (mech) {
    const ids = mech.split(',');
    logActiveSignatureKey = null;
    logActiveMechanisms = new Set(ids);
    logShowFilterBanner('Filtering by mechanism:', ids.length === 1
      ? (ids[0] === LOG_MECH_UNRECOGNIZED ? 'unrecognized by the Error Decoder' : (logMechTitles.get(ids[0]) || ids[0]))
      : 'all ' + ids.length + ' on the Error mechanisms card');
  } else if (logActiveMechanisms || (logActiveSignatureKey || '').indexOf(LOG_SLOW_KEY) === 0) {
    logActiveMechanisms = null;
    if ((logActiveSignatureKey || '').indexOf(LOG_SLOW_KEY) === 0) logActiveSignatureKey = null;
    if (!logActiveSignatureKey) document.getElementById('log-sig-filter-banner').style.display = 'none';
  }

  const levelSet = (levels || '').split(',').map(function (s) { return s.trim().toUpperCase(); }).filter(Boolean)
    .map(function (l) { return l === 'WARNING' ? 'WARN' : l; });

  ['TRACE', 'DEBUG', 'INFO', 'WARN', 'ERROR', 'CRITICAL'].forEach(function (l) {
    const on = levelSet.length === 0 || levelSet.indexOf(l) !== -1;
    const btn = document.querySelector('.level-filter-btn[onclick*="\'' + l + '\'"]');
    if (on) { logActiveLevels.add(l); if (btn) btn.classList.add('active'); }
    else { logActiveLevels.delete(l); if (btn) btn.classList.remove('active'); }
  });

  document.getElementById('log-node-filter').value = node || '';
  document.getElementById('log-search').value = search || '';

  const streamTab = document.querySelector('#panel-log-viewer .tabs .tab[data-help-key="log-viewer-stream"]');
  logSetTab('stream', streamTab);
  logApplyProgrammaticSearch();
}

// ── Correlation IDs you can discover, not ones you must already know (C5) ──
//
// The runtime writes the correlation ID as a bracketed token at the START of the
// message — `MicroflowEngine: [<id>] Starting execution of microflow '…'` — and
// repeats it on the Plan/OQL/XPath records emitted while that execution runs, so
// one ID stitches a microflow to the queries it triggered.
//
// Anchoring on that bracket rather than on a bare UUID anywhere in the line is
// what keeps the list honest: an application log that carries SAML assertions is
// full of UUIDs (Azure tenant and object identifiers, claim values) which are not
// correlation IDs at all, and ranking those would bury the real ones.
//
// Two shapes occur in the wild and both are accepted verbatim: a UUID (work the
// runtime starts itself — scheduled events, task queues) and `<epochMs>-<counter>`
// (a client request). Same token MFT keys its executions by.
const LOG_CORRID_MSG = /^\[([^\]\s]{4,64})\]\s/;

// The DEBUG record that names the microflow behind an ID. An ID on its own is
// unreadable; the microflow name is what makes the list scannable.
const LOG_CORR_MF = /^\[[^\]\s]+\]\s+(?:Starting|Finished) execution of microflow '([^']+)'/;

// Rows rendered before the list asks the user to narrow it. A 69 MB TRACE log
// holds tens of thousands of IDs; nobody scrolls past the first screenful.
const LOG_CORR_LIST_CAP = 200;
// Entries rendered for one flow. The Log Stream (one click away) is the place
// for the unbounded list — it is virtualized, this pane is not.
const LOG_CORR_FLOW_CAP = 500;

// Result of the last scan, keyed by the entry count it was built from, so
// filtering as the user types does not re-scan the whole log on every keystroke.
let logCorrCache = null;
// The ID whose flow is on screen — drives the row highlight in the list.
let logCorrSelected = null;

// Pure: group loaded entries by correlation ID. Returns the ranking plus the two
// numbers the empty state needs — how much was scanned and how much carried an ID.
function logExtractCorrelations(entries) {
  const list = entries || [];
  const map = new Map();
  let withId = 0;

  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    // Accepts both shapes, like logExtractInsights: the viewer's own entries
    // (ts/node/msg) and raw parser records (timestamp/logNode/message).
    const e = {
      level: logInsightsLevel(r.level),
      node: (r.logNode != null ? r.logNode : r.node) || '',
      msg: String(r.message != null ? r.message : r.msg || ''),
      ts: (r.timestamp != null ? r.timestamp : r.ts) || ''
    };
    const m = e.msg.match(LOG_CORRID_MSG);
    if (!m) continue;
    withId++;

    let g = map.get(m[1]);
    if (!g) {
      g = { id: m[1], count: 0, errors: 0, warnings: 0, nodes: [], flow: null,
            firstTs: e.ts, lastTs: e.ts, spanMs: null, firstMs: NaN, lastMs: NaN };
      map.set(m[1], g);
    }
    g.count++;
    g.lastSeenTs = e.ts;

    if (e.level === 'ERROR' || e.level === 'CRITICAL') g.errors++;
    else if (e.level === 'WARN') g.warnings++;

    if (e.node && g.nodes.indexOf(e.node) === -1) g.nodes.push(e.node);
    if (!g.flow) {
      const mf = e.msg.match(LOG_CORR_MF);
      if (mf) g.flow = mf[1];
    }

    const ms = mtTsToMs(e.ts);
    if (!isNaN(ms)) {
      if (isNaN(g.firstMs) || ms < g.firstMs) { g.firstMs = ms; g.firstTs = e.ts; }
      if (isNaN(g.lastMs) || ms > g.lastMs) { g.lastMs = ms; g.lastTs = e.ts; }
    }
  }

  const groups = Array.from(map.values());
  groups.forEach(function (g) {
    // No parseable timestamp anywhere in the group: fall back to file order for
    // the endpoints and report no span at all rather than a fabricated 0 ms.
    if (isNaN(g.firstMs)) { g.lastTs = g.lastSeenTs; g.spanMs = null; }
    else g.spanMs = g.lastMs - g.firstMs;
    delete g.lastSeenTs;
  });

  // Errors first — the ID worth opening is the one that failed — then volume,
  // then the ID itself so the order is stable across runs.
  groups.sort(function (a, b) {
    return (b.errors - a.errors) || (b.count - a.count) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });

  return { groups: groups, scanned: list.length, withId: withId };
}

function logCorrelations() {
  if (!logCorrCache || logCorrCache.scanned !== logAllEntries.length) {
    logCorrCache = logExtractCorrelations(logAllEntries);
  }
  return logCorrCache;
}

function logCorrSpanLabel(g) {
  if (g.spanMs == null) return '';
  if (g.spanMs < 1) return 'instant';
  return logFmtDurMs(Math.round(g.spanMs));
}

function logCorrRow(g, selected) {
  const badge = g.errors
    ? '<span class="badge badge-error" style="flex-shrink:0">' + g.errors + ' ERR</span>'
    : (g.warnings ? '<span class="badge badge-warning" style="flex-shrink:0">' + g.warnings + ' WARN</span>' : '');
  const span = logCorrSpanLabel(g);
  const meta = [g.count + ' record' + (g.count === 1 ? '' : 's')]
    .concat(span ? [span] : [])
    .concat([g.nodes.slice(0, 3).join(', ') + (g.nodes.length > 3 ? ' +' + (g.nodes.length - 3) : '')]);

  return '<div class="log-corr-row' + (selected ? ' selected' : '') + '" onclick="logSelectCorrelation(' + logJsStr(g.id) + ')" title="' + escHtml(g.id) + '">'
    + '<div class="log-corr-row-head">'
    + '<span class="log-corr-row-title">' + escHtml(g.flow || 'Correlation ID') + '</span>' + badge
    + '</div>'
    + '<div class="log-corr-row-id">' + escHtml(g.id) + '</div>'
    + '<div class="log-corr-row-meta">' + escHtml(meta.join(' · ')) + '</div>'
    + '</div>';
}

// Data-driven: no log → guidance; a log without correlation IDs → why it has
// none and what to change; otherwise the ranked list.
function logRenderCorrelations() {
  const out = document.getElementById('log-correlation-list');
  if (!out) return;

  if (!logAllEntries.length) {
    out.innerHTML = '<div class="log-insights-empty" style="margin:var(--sp-6) auto">'
      + '<p style="font-weight:600;margin-bottom:6px">No log loaded yet</p>'
      + '<p style="font-size:0.8rem;color:var(--text-muted)">This tab lists the correlation IDs the runtime recorded, ranked by errors and volume, so you can find the request that failed instead of having to know its ID first. Load a log in the <strong>Log Stream</strong> tab.</p></div>';
    return;
  }

  const res = logCorrelations();
  if (!res.groups.length) {
    out.innerHTML = '<div class="log-insights-empty" style="margin:var(--sp-6) auto">'
      + '<p style="font-weight:600;margin-bottom:6px">No correlation IDs in this log</p>'
      + '<p style="font-size:0.8rem;color:var(--text-muted)">The runtime stamps a correlation ID on <strong>MicroflowEngine</strong> records at DEBUG level, and on the Plan/OQL/XPath records at TRACE. A log running at INFO carries none — raise MicroflowEngine to DEBUG and reproduce the scenario. The box above still works for any other token you have: paste a session ID, request ID or user name to see every line that mentions it.</p></div>';
    return;
  }

  // The box doubles as the filter, but picking a row writes that ID into it —
  // which would then narrow the list to the one row just clicked and strand the
  // user there. A value that IS the current selection filters nothing.
  const raw = (document.getElementById('log-correlation-id').value || '').trim();
  const q = raw === logCorrSelected ? '' : raw.toLowerCase();
  const matching = q
    ? res.groups.filter(function (g) {
        return g.id.toLowerCase().indexOf(q) !== -1 || (g.flow || '').toLowerCase().indexOf(q) !== -1;
      })
    : res.groups;

  const head = '<div class="log-corr-head">' + res.groups.length + ' correlation ID'
    + (res.groups.length === 1 ? '' : 's') + ' · ' + res.withId + ' of ' + res.scanned + ' records carry one'
    + (q ? ' · <strong>' + matching.length + '</strong> match the filter' : '') + '</div>';

  if (!matching.length) {
    out.innerHTML = head + '<div class="log-corr-note">No correlation ID matches that text. Clear the filter to see all of them, or press <strong>Track</strong> to scan every line for it as free text.</div>';
    return;
  }

  const shown = matching.slice(0, LOG_CORR_LIST_CAP);
  const more = matching.length - shown.length;
  out.innerHTML = head
    + shown.map(function (g) { return logCorrRow(g, g.id === logCorrSelected); }).join('')
    + (more ? '<div class="log-corr-note">' + more + ' more not shown — narrow the list with the filter above.</div>' : '');
}

function logSelectCorrelation(id) {
  document.getElementById('log-correlation-id').value = id;
  logGenerateCorrelation();
}

// Typing filters the list. A value that is exactly a known correlation ID also
// renders its flow straight away, so pasting an ID still works in one step;
// anything else waits for Track, which scans every line as free text.
function logCorrelationInput() {
  const v = document.getElementById('log-correlation-id').value.trim();
  const known = logAllEntries.length && logCorrelations().groups.some(function (g) { return g.id === v; });
  if (known) { logGenerateCorrelation(); return; }
  logCorrSelected = null;
  logRenderCorrelations();
}

function logGenerateCorrelation() {
  const cid = document.getElementById('log-correlation-id').value.trim();
  const out = document.getElementById('log-correlation-output');
  const btn = document.getElementById('log-corr-stream-btn');
  if (!cid) {
    out.innerHTML = '<span style="color:var(--warning)">Enter a correlation ID, or pick one from the list.</span>';
    logCorrSelected = null;
    if (btn) btn.style.display = 'none';
    logRenderCorrelations();
    return;
  }

  const matched = logAllEntries.filter(e => e.raw.includes(cid));
  logCorrSelected = cid;
  logRenderCorrelations();
  if (matched.length === 0) {
    out.innerHTML = '<span style="color:var(--text-muted)">No logs found for this Correlation ID.</span>';
    if (btn) btn.style.display = 'none';
    return;
  }
  if (btn) btn.style.display = '';

  const g = logAllEntries.length ? logCorrelations().groups.find(function (x) { return x.id === cid; }) : null;
  const facts = [ '<strong>' + matched.length + '</strong> log entries' ];
  if (g) {
    const span = logCorrSpanLabel(g);
    if (span) facts.push('span ' + escHtml(span));
    if (g.errors) facts.push('<span style="color:var(--log-error)">' + g.errors + ' error' + (g.errors === 1 ? '' : 's') + '</span>');
    if (g.flow) facts.push('microflow <strong>' + escHtml(g.flow) + '</strong>');
  }

  let html = `<div style="margin-bottom:var(--sp-1)">ID <code>${escHtml(cid)}</code></div>`
    + `<div style="margin-bottom:var(--sp-4);color:var(--text-secondary)">${facts.join(' &middot; ')}</div>`;

  const shown = matched.slice(0, LOG_CORR_FLOW_CAP);
  html += '<div style="display:flex;flex-direction:column;gap:var(--sp-2)">';
  shown.forEach((e) => {
    html += `<div style="padding:var(--sp-2);border-left:2px solid var(--accent);background:var(--bg-base);border-radius:0 var(--r-sm) var(--r-sm) 0;">
      <div style="font-size:0.75rem;color:var(--text-secondary);margin-bottom:4px">${escHtml(e.ts)} &mdash; Node: <strong>${escHtml(e.node)}</strong> &mdash; Level: ${logBadge(e.level)}</div>
      <div style="white-space:pre-wrap">${escHtml(e.msg)}</div>
    </div>`;
  });
  html += '</div>';
  if (matched.length > shown.length) {
    html += '<div class="log-corr-note" style="margin-top:var(--sp-3)">Showing the first ' + shown.length + ' of ' + matched.length
      + ' entries. <strong>Show in Log Stream</strong> opens the full, scrollable list.</div>';
  }
  out.innerHTML = html;
}

function logGenerateSequence() {
  const out = document.getElementById('log-sequence-output');
  if (logFilteredEntries.length === 0) {
    out.innerHTML = '<span style="color:var(--warning)">No logs in current filter.</span>';
    return;
  }
  
  const maxEntries = 100;
  const entries = logFilteredEntries.slice(0, maxEntries);
  
  let html = `<div style="display:flex;flex-direction:column;gap:var(--sp-1);width:100%;max-width:800px;position:relative">`;
  html += `<div style="text-align:center;margin-bottom:var(--sp-4);color:var(--text-muted);font-size:0.8rem">Showing sequence flow for first ${entries.length} visible logs</div>`;
  
  const nodes = [...new Set(entries.map(e => e.node))];
  
  html += `<div style="display:flex;margin-bottom:var(--sp-4);border-bottom:2px solid var(--border)">`;
  nodes.forEach(n => {
    html += `<div style="flex:1;text-align:center;font-weight:600;padding:var(--sp-2);position:relative">
      ${escHtml(n)}
      <div style="position:absolute;left:50%;top:100%;bottom:-1000px;width:1px;background:var(--border);transform:translateX(-50%);z-index:0"></div>
    </div>`;
  });
  html += `</div>`;
  
  entries.forEach((e, i) => {
    const nodeIdx = nodes.indexOf(e.node);
    const leftPerc = (nodeIdx / nodes.length) * 100 + (100 / nodes.length / 2);
    
    html += `<div style="display:flex;align-items:center;position:relative;z-index:1;margin-bottom:var(--sp-3)">
      <div style="width:100px;font-size:0.75rem;color:var(--text-muted);text-align:right;padding-right:var(--sp-2)">${escHtml(e.ts.split(' ')[1] || e.ts)}</div>
      <div style="flex:1;position:relative;height:24px;">
        <div style="position:absolute;left:${leftPerc}%;transform:translate(-50%, -50%);top:50%;width:12px;height:12px;border-radius:50%;background:var(--accent);border:2px solid var(--bg-elevated)"></div>
        <div style="position:absolute;left:calc(${leftPerc}% + 15px);top:50%;transform:translateY(-50%);font-size:0.75rem;background:var(--bg-base);padding:2px 6px;border-radius:var(--r-sm);border:1px solid var(--border);white-space:nowrap;max-width:300px;overflow:hidden;text-overflow:ellipsis" title="${escHtml(e.msg.split('\n')[0])}">${escHtml(e.msg.split('\n')[0])}</div>
      </div>
    </div>`;
  });
  
  html += '</div>';
  out.innerHTML = html;
}

// Resolves the entries onto one monotonic epoch axis for the Gantt. Entries can
// carry three timestamp shapes: full ISO (cloud, Studio Pro console, on-premises), the Studio
// Pro CSV export the shared parser emits, or a time-only stamp from a time-only line.
// Only the last one has to be synthesised — and it is the one that used to break
// the chart: anchoring every entry to a fixed 1970-01-01 threw the date away, so a
// log crossing midnight sorted backwards and reported "logs have same timestamp".
// Carrying a day offset forward when the clock jumps back keeps the axis monotonic.
// Writes e.ms onto every entry, in place, once per loaded log. The day-offset
// carry is why this has to run over the whole list in order rather than per
// entry: a time-only log has no date to anchor to, so midnight is only visible
// as the clock jumping backwards. An unreadable timestamp gets NaN — never 0 —
// so time-based views can leave it out instead of parking it at the epoch.
function logAssignMs(entries) {
  let dayOffset = 0;
  let prevTimeOnly = -1;
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    let ms = mtTsToMs(e.ts);
    if (isNaN(ms)) {
      const m = String(e.ts).match(/^\[?(\d{2}):(\d{2}):(\d{2})(?:\.(\d+))?/);
      if (m) {
        const hh = parseInt(m[1], 10), mm = parseInt(m[2], 10), ss = parseInt(m[3], 10);
        const t = ((hh * 60 + mm) * 60 + ss) * 1000 +
                  (m[4] ? parseInt(m[4].padEnd(3, '0').slice(0, 3), 10) : 0);
        if (prevTimeOnly >= 0 && t < prevTimeOnly) dayOffset += 86400000;
        prevTimeOnly = t;
        ms = t + dayOffset;
      } else {
        ms = NaN;
      }
    }
    e.ms = ms;
  }
  return entries;
}

// The Gantt's own view of the axis: the entries whose time could be read.
// In the app ms is already assigned for the whole log (logShowLoaded), and this
// leaves it alone — re-deriving it for a 500-entry slice would restart the
// day-offset carry and could disagree with the timeline and the stream. Entries
// that arrive without ms get it here, so the function still stands on its own.
function logGanttAxis(entries) {
  if (entries.length && typeof entries[0].ms !== 'number') logAssignMs(entries);
  return entries.filter(e => typeof e.ms === 'number' && !isNaN(e.ms));
}

function logGenerateGantt() {
  const out = document.getElementById('log-gantt-output');
  if (logFilteredEntries.length < 2) {
    out.innerHTML = '<span style="color:var(--warning)">Not enough logs to generate timeline (need at least 2).</span>';
    return;
  }
  
  const maxEntries = 500;
  const entries = logFilteredEntries.slice(0, maxEntries);

  const parsed = logGanttAxis(entries);

  if (parsed.length < 2) {
    out.innerHTML = '<span style="color:var(--warning)">Could not parse time from logs.</span>';
    return;
  }
  
  const t0 = parsed[0].ms;
  const tEnd = parsed[parsed.length - 1].ms;
  const totalDuration = tEnd - t0;
  
  if (totalDuration <= 0) {
    out.innerHTML = '<span style="color:var(--warning)">Total duration is zero (logs have same timestamp).</span>';
    return;
  }
  
  // The bar measures the gap to the NEXT log line, which is all a generic log can
  // support — an arbitrary entry carries no duration of its own. Saying "gap" is
  // the honest label: a wide bar means nothing was logged for that long, which is
  // either a quiet period or one un-instrumented operation running. For real
  // per-activity durations the log needs MicroflowEngine DEBUG/TRACE records —
  // that is the Microflow Tracer's job, and the note below points there.
  let html = `<div style="margin-bottom:var(--sp-4);color:var(--text-muted);font-size:0.8rem">Timeline for ${parsed.length} entries. Total span: ${totalDuration}ms. Each bar is the gap until the next log line — a wide bar means the log went quiet, not that one operation took that long.</div>`;

  html += '<div style="display:flex;flex-direction:column;gap:2px">';
  parsed.forEach((e, i) => {
    const elapsed = e.ms - t0;
    const perc = (elapsed / totalDuration) * 100;

    // Gap to the next entry — see the note above on why this is not a duration.
    let gap = 0;
    if (i < parsed.length - 1) {
       gap = parsed[i+1].ms - e.ms;
    }
    const widthPerc = Math.max((gap / totalDuration) * 100, 0.5); // min 0.5%

    html += `<div style="display:flex;align-items:center;font-size:0.75rem;font-family:var(--font-mono)">
      <div style="width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="${escHtml(e.node)}: ${escHtml(e.msg.split('\n')[0])}">${escHtml(e.node)}</div>
      <div style="flex:1;position:relative;height:16px;background:var(--bg-base);margin:0 var(--sp-2)">
         <div style="position:absolute;left:${perc}%;width:${widthPerc}%;height:100%;background:var(--accent);min-width:2px;border-radius:2px" title="Time: ${escHtml(e.ts)}\nGap to next line: ${gap}ms\nMsg: ${escHtml(e.msg.split('\n')[0])}"></div>
      </div>
      <div style="width:60px;text-align:right" title="Gap to the next log line">${gap}ms</div>
    </div>`;
  });
  html += '</div>';
  
  out.innerHTML = html;
}

function logAnonymizeAndCopy() {
  if (!logFilteredEntries.length) {
    window.mtToast('No logs to anonymize.', 'warning');
    return;
  }
  showLoader('Anonymizing logs...');
  // Same rules as every other export (anonymizer-core.js). Deferred so the
  // loader is painted before the masking blocks the thread.
  setTimeout(() => {
    try {
      const rows = window.mtAnonymizeRows(logFilteredEntries.map(e => [e.raw]));
      copyToClipboard(rows.map(r => r[0]).join('\n'));
      window.mtToast(`Anonymized and copied ${rows.length} filtered log entries to clipboard!`, 'success');
    } finally {
      hideLoader();
    }
  }, 50);
}

function logSendToAnonymizer() {
  if (!logFilteredEntries.length) {
    window.mtToast('No logs to send.', 'warning');
    return;
  }
  showLoader('Preparing logs for anonymization...');
  // Defer the heavy join to let the browser paint the loader first
  setTimeout(() => {
    const rawText = logEntriesToText(logFilteredEntries);
    window.pendingAnonymizerText = rawText;
    window.navigateWithReturn('log-anonymizer');
    // Don't hideLoader — anonymizeProcess will take over and manage the loader
  }, 50);
}

function logOpenPasteModal() {
  const modal = document.getElementById('log-paste-modal');
  if (modal) {
    document.getElementById('log-paste-input').value = '';
    modal.classList.add('active');
  }
}

function logClosePasteModal() {
  const modal = document.getElementById('log-paste-modal');
  if (modal) {
    modal.classList.remove('active');
  }
}

function logSubmitPaste() {
  const text = document.getElementById('log-paste-input').value;
  if (!text || !text.trim()) {
    window.mtToast('Please paste some logs first.', 'warning');
    return;
  }
  logClosePasteModal();
  logParseContent(text, 'clipboard-paste.txt');
}


// Data Hub: does this tool currently show something of its own? Used to warn
// before a one-click hand-off from another tool silently replaces it.
function logHasData() { return logAllEntries.length > 0; }

// --- AUTO-GENERATED ESM EXPORTS ---
window.logHasData = logHasData;
window.logLoadFiles = logLoadFiles;
window.logLoadText = logLoadText;
window.logHandleDrop = logHandleDrop;
window.logParseContent = logParseContent;
window.logBuildDateFilter = logBuildDateFilter;
window.logToggleLevel = logToggleLevel;
window.logToggleAllLevels = logToggleAllLevels;
window.logApplyFilters = logApplyFilters;
window.logSetSearchMode = logSetSearchMode;
window.logSearchKey = logSearchKey;
window.logGotoHit = logGotoHit;
window.logAssignMs = logAssignMs;
window.logClearChartRange = logClearChartRange;
window.logBuildChart = logBuildChart;
window.logRenderChart = logRenderChart;
window.logResetStreamFilters = logResetStreamFilters;
window.logRender = logRender;
window.logToggleStack = logToggleStack;
window.logBadge = logBadge;
window.logUpdateStats = logUpdateStats;
window.logScrollTo = logScrollTo;
window.logClear = logClear;
window.logExportFiltered = logExportFiltered;
window.logExplainError = logExplainError;
window.logReportSection = logReportSection;
window.logFileBadgeLabel = logFileBadgeLabel;
window.logShowRowContextMenu = logShowRowContextMenu;
window.logCloseRowContextMenu = logCloseRowContextMenu;
window.logFilterByCorrId = logFilterByCorrId;
window.logToggleBookmark = logToggleBookmark;
window.logRemoveBookmark = logRemoveBookmark;
window.logClearBookmarks = logClearBookmarks;
window.logToggleBookmarksList = logToggleBookmarksList;
window.logRenderBookmarks = logRenderBookmarks;
window.logJumpToBookmark = logJumpToBookmark;
window.logBuildLevelMatrix = logBuildLevelMatrix;
window.logRenderMatrix = logRenderMatrix;
window.logOpenAggregator = logOpenAggregator;
window.logCloseAggregator = logCloseAggregator;
window.logAnalyzeSignatures = logAnalyzeSignatures;
window.logGetSignature = logGetSignature;
window.normalizeString = normalizeString;
window.logRenderSignatures = logRenderSignatures;
window.logToggleSigDetail = logToggleSigDetail;
window.logExpandAllSignatures = logExpandAllSignatures;
window.logFilterToSignature = logFilterToSignature;
window.logClearSignatureFilter = logClearSignatureFilter;
window.logExtractInsights = logExtractInsights;
window.logRenderInsights = logRenderInsights;
window.logInsightFilter = logInsightFilter;
window.logInsightsToggle = logInsightsToggle;
window.logInsightsOpenTool = logInsightsOpenTool;
window.logInsightsDecode = logInsightsDecode;
window.logSetTab = logSetTab;
window.logGenerateCorrelation = logGenerateCorrelation;
window.logExtractCorrelations = logExtractCorrelations;
window.logRenderCorrelations = logRenderCorrelations;
window.logSelectCorrelation = logSelectCorrelation;
window.logCorrelationInput = logCorrelationInput;
window.logGenerateSequence = logGenerateSequence;
window.logGenerateGantt = logGenerateGantt;
window.logGanttAxis = logGanttAxis;
window.logAnonymizeAndCopy = logAnonymizeAndCopy;
window.logSendToAnonymizer = logSendToAnonymizer;
window.logOpenPasteModal = logOpenPasteModal;
window.logClosePasteModal = logClosePasteModal;
window.logSubmitPaste = logSubmitPaste;

export function init() {}
