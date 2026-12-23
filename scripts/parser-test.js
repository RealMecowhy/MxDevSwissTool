// Unit tests for the shared Mendix log parser (public/js/tools/mendix-log-parser.js).
//
// Runs in plain Node: the module attaches createMendixLogParser to `self`, so we point
// `self` at the global before requiring it. No browser, no build step.
//
// Covers the wave-2 completion criterion "identyczny wynik parsowania na dotychczasowych
// plikach referencyjnych": the new single-pass CSV state machine is compared, record for
// record, against the historical two-pass algorithm (reproduced verbatim below) on both
// synthetic inputs and — when present locally — the real reference export.

const fs = require('fs');
const path = require('path');

// Local corpus files (never committed) are looked up by pattern, so the tests do not depend on
// their exact names.
function localAsset(dirParts, pattern) {
  const dir = path.join(__dirname, '..', '_local_assets', ...dirParts);
  let hit = null;
  try { hit = fs.readdirSync(dir).filter(function (n) { return pattern.test(n); }).sort()[0] || null; } catch (e) { hit = null; }
  return path.join(dir, hit || '(not present)');
}

global.self = global;
require('../public/js/tools/mendix-log-parser.js');
const parser = global.createMendixLogParser();

let passed = 0;
let failed = 0;
function ok(name, cond, detail) {
  if (cond) { passed++; console.log('  ✓ ' + name); }
  else { failed++; console.log('  ✗ ' + name + (detail ? '  — ' + detail : '')); }
}
function eq(name, actual, expected) {
  ok(name, actual === expected, 'expected ' + JSON.stringify(expected) + ', got ' + JSON.stringify(actual));
}

// ── Historical two-pass CSV algorithm (the pre-wave-2 LQE code) ──────────────
function oldParseCSVRow(row) {
  const fields = [];
  let i = 0;
  while (i < row.length) {
    if (row[i] === '"') {
      let field = '';
      i++;
      while (i < row.length) {
        if (row[i] === '"' && i + 1 < row.length && row[i + 1] === '"') { field += '"'; i += 2; }
        else if (row[i] === '"') { i++; break; }
        else { field += row[i]; i++; }
      }
      fields.push(field);
      if (i < row.length && row[i] === ',') i++;
    } else {
      let end = row.indexOf(',', i);
      if (end === -1) end = row.length;
      fields.push(row.substring(i, end));
      i = end + 1;
    }
  }
  return fields;
}
function oldParse(text) {
  const rawLines = text.split('\n');
  const csvRows = [];
  let currentLine = '';
  let insideQuotes = false;
  let skipped = 0;
  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i].replace(/\r$/, '');
    currentLine += (currentLine ? '\n' : '') + line;
    let quoteCount = 0;
    for (let j = 0; j < line.length; j++) if (line[j] === '"') quoteCount++;
    if (quoteCount % 2 !== 0) insideQuotes = !insideQuotes;
    if (!insideQuotes) { csvRows.push(currentLine); currentLine = ''; }
  }
  if (currentLine) csvRows.push(currentLine);
  const records = [];
  for (const row of csvRows) {
    if (row.startsWith('Type,TimeStamp,LogNode,Message')) continue;
    const fields = oldParseCSVRow(row);
    if (fields.length < 4) { if (row.trim()) skipped++; continue; }
    records.push({ timestamp: fields[1], logNode: fields[2], message: fields[3] });
  }
  return { records, skipped };
}

// Compare only the fields LQE's extraction consumes, trimmed on both sides.
function normRec(r) { return { timestamp: (r.timestamp || '').trim(), logNode: (r.logNode || '').trim(), message: r.message || '' }; }
function assertEquivalent(name, text) {
  const oldR = oldParse(text);
  const neu = parser.parse(text);
  const a = oldR.records.map(normRec);
  const b = neu.records.map(normRec);
  let same = a.length === b.length && oldR.skipped === neu.skipped;
  if (same) for (let i = 0; i < a.length; i++) {
    if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) { same = false; break; }
  }
  ok(name, same, 'old={records:' + a.length + ',skipped:' + oldR.skipped + '} new={records:' + b.length + ',skipped:' + neu.skipped + '}');
}

// ── CSV: format detection ───────────────────────────────────────────────────
console.log('\nFormat detection');
eq('CSV header → csv', parser.parse('Type,TimeStamp,LogNode,Message\nTrace,t,N,m').format, 'csv');
eq('cloud line → live', parser.parse('2026-07-14T00:00:01.4 [runtime-container/x]  INFO - Core: hi').format, 'live');
eq('empty → unknown', parser.parse('').format, 'unknown');

// ── CSV: single-pass state machine ──────────────────────────────────────────
console.log('\nCSV parsing');
const csvMultiline = 'Type,TimeStamp,LogNode,Message\n' +
  'Trace,2026-07-15 10:00:00.100,ConnectionBus_Retrieve,"SELECT ""a$b"".""id""\nFROM ""a$b"" WHERE x = ?"\n' +
  'Trace,2026-07-15 10:00:00.200,DataStorage_QueryPlan,"[{""Plan"":{""Node Type"":""Seq Scan""}}]"';
let r = parser.parse(csvMultiline);
eq('two records parsed', r.records.length, 2);
ok('multiline quoted field preserved', r.records[0].message.indexOf('\nFROM') !== -1, JSON.stringify(r.records[0].message));
ok('escaped quotes unescaped', r.records[0].message.indexOf('"a$b"."id"') !== -1, JSON.stringify(r.records[0].message));
eq('logNode captured', r.records[1].logNode, 'DataStorage_QueryPlan');

const csvSkip = 'Type,TimeStamp,LogNode,Message\n' +
  'Trace,2026-07-15 10:00:00.100,Core,"ok"\n' +
  'this row is broken\n' +
  '\n' +
  'Info,2026-07-15 10:00:01.000,Core,"fine"';
r = parser.parse(csvSkip);
eq('valid records kept', r.records.length, 2);
eq('malformed row counted, blank ignored', r.skipped, 1);

const csvNodes = 'Type,TimeStamp,LogNode,Message\n' +
  'Trace,t1,NodeA,"m1"\nDebug,t2,NodeB,"m2"\nWarning,t3,NodeC,"m3"';
r = parser.parse(csvNodes);
eq('multiple nodes: 3 records', r.records.length, 3);
ok('distinct nodes', r.records[0].logNode === 'NodeA' && r.records[2].logNode === 'NodeC');

// ── CSV: equivalence old vs new ─────────────────────────────────────────────
console.log('\nCSV equivalence (old two-pass vs new single-pass)');
assertEquivalent('multiline + escaped quotes', csvMultiline);
assertEquivalent('malformed + blank rows', csvSkip);
assertEquivalent('multiple nodes', csvNodes);
assertEquivalent('CRLF line endings', csvNodes.replace(/\n/g, '\r\n'));
assertEquivalent('trailing newline', csvNodes + '\n');
assertEquivalent('embedded commas in quotes',
  'Type,TimeStamp,LogNode,Message\nTrace,t,Core,"a, b, c",extra-cause');

// ── Live log parsing ────────────────────────────────────────────────────────
console.log('\nLive log parsing');
const live =
  '2026-07-14T00:00:01.4 [runtime-container/x]  INFO - Email: hi\n' +
  '2026-07-14T00:06:27.1 [runtime-container/x]  WARNING - ConnectionBus_Queries: Query executed in 3 seconds and 171 milliseconds: SELECT "t"."id" FROM "t"\n' +
  ' INNER JOIN "u" ON 1=1 WHERE "u"."x" = 5\n' +
  '2026-07-14T00:08:00.0 [runtime-container/x]  ERROR - M2EE: boom\n' +
  '\tat com.mendix.Foo.run(Foo.java:42)\n' +
  'Caused by: java.io.EOFException\n' +
  '2026-07-14T00:09:00.0 [runtime-container/x]  DEBUG - ConnectionBus_Retrieve: SQL@abc123(T1-Cff0001): SELECT "t"."id" FROM "t" WHERE "t"."id" = ?';
r = parser.parse(live);
eq('live format detected', r.format, 'live');
eq('4 log records', r.records.length, 4);
const slow = r.records[1];
ok('slow-query logNode', slow.logNode === 'ConnectionBus_Queries');
ok('slow-query SQL continuation appended', slow.message.indexOf('INNER JOIN') !== -1, JSON.stringify(slow.message));
const m2ee = r.records[2];
ok('stack-trace continuation appended', m2ee.message.indexOf('at com.mendix.Foo') !== -1 && m2ee.message.indexOf('Caused by') !== -1);
ok('SQL@ line captured under ConnectionBus_Retrieve', r.records[3].message.indexOf('SQL@abc123') === 0);
const preamble = parser.parse('garbage before any log line\n' + live);
eq('preamble line counted as skipped', preamble.skipped, 1);

// Foreign log lines (opensaml/AWS SDK/Xerces writing to stdout without the Mendix prefix).
// Measured on the real corpus: 6 of 10 apps carry them, and in myOrder they contaminated
// ~19% of all records — including 130 of 556 extracted queries, whose "runnable SQL" ended
// with `ORDER BY … ASC [JettyServer-14065] INFO org.opensaml…`.
const foreign =
  '2026-08-11T02:06:59.5 [runtime-container/x]  WARNING - ConnectionBus_Queries: Query executed in 10 seconds and 259 milliseconds: SELECT "t"."id" FROM "t" ORDER BY "t"."id" ASC\n' +
  '[JettyServer-13962] INFO org.opensaml.xmlsec.algorithm.AlgorithmSupport - Mapping from algorithm URI http://www.w3.org/2001/04/xmlenc#rsa-oaep-mgf1p to key length not available\n' +
  'WARNING: Supplied DOM uses namespaces, but is not created as namespace-aware\n' +
  '2026-08-11T02:06:59.6 [runtime-container/x]  ERROR - Connector: 404 - file not found';
r = parser.parse(foreign);
eq('foreign lines become their own records', r.records.length, 4);
ok('slow-query SQL stops at the statement',
  r.records[0].message.indexOf('JettyServer') === -1 && r.records[0].message.indexOf('opensaml') === -1,
  JSON.stringify(r.records[0].message));
eq('foreign slf4j logNode is the logger', r.records[1].logNode, 'org.opensaml.xmlsec.algorithm.AlgorithmSupport');
eq('foreign slf4j level', r.records[1].level, 'INFO');
ok('foreign slf4j keeps the thread name', r.records[1].message.indexOf('[JettyServer-13962]') === 0);
eq('foreign line inherits the interrupted record timestamp', r.records[1].timestamp, '2026-08-11T02:06:59.5');
eq('foreign JUL logNode', r.records[2].logNode, 'External');
eq('foreign JUL level is normalized', r.records[2].level, 'WARN');
eq('the Mendix record after them is unaffected', r.records[3].logNode, 'Connector');
// A PostgreSQL detail line inside a stack trace also starts with a level word — it stays a
// continuation, which is why ERROR/WARN/FATAL are absent from the JUL ladder.
const pgDetail = parser.parse(
  '2026-08-11T02:00:00.0 [runtime-container/x]  ERROR - M2EE: boom\n' +
  '\tat com.mendix.Foo.run(Foo.java:42)\n' +
  'ERROR: relation "shipments$order" does not exist');
eq('a PostgreSQL ERROR: detail line is not split off', pgDetail.records.length, 1);
ok('…and stays on the record it belongs to',
  pgDetail.records[0].message.indexOf('relation "shipments$order"') !== -1);

// ── Grafana exports ─────────────────────────────────────────────────────────
// A colleague's Grafana export rendered as ONE entry with 1581 "stack frames": every
// pattern in both parsers is anchored on a timestamp at the start of the line, and a
// Grafana row starts with Grafana's own columns instead.
//
// The fixtures below are built from Grafana's own source, not from a guess:
//   TXT  — inspector/utils/download.ts, downloadLogsModelAsTxt():
//          `row.timeEpochMs + '\t' + dateTime(row.timeEpochMs).toISOString() + '\t' + entry`
//          preceded by one line per meta item when the query reports any.
//   JSON — logs/utils.ts, logRowsToReadableJson(): { line, timestamp (epoch ns), date, fields }
//   CSV  — logs/utils.ts, DownloadFormat.CSV: the data frame with an ISO `Date` column
//          prepended and the labels columns dropped (Loki emits Date,Time,Line,tsNs,id).
console.log('\nGrafana exports');
const gTxt =
  'Total bytes processed: "1.2 GB"\n' +
  '\n\n' +
  '1787755857348\t2026-08-26T14:50:57.348Z\tINFO: MENDIX-LOGGING-HEARTBEAT: Heartbeat number 7\n' +
  '1787755556653\t2026-08-26T14:45:56.653Z\tWARNING - TaskQueue: Found 2 duplicated scheduled events \'CleanUp\'\n' +
  '1787755256937\t2026-08-26T14:40:56.937Z\tERROR - Connector: An error occurred while executing an action\n' +
  '1787755256938\t2026-08-26T14:40:56.938Z\tcom.mendix.systemwideinterfaces.MendixRuntimeException: boom\n' +
  '1787755256939\t2026-08-26T14:40:56.939Z\t\tat com.mendix.core.Core.execute(Core.java:12)\n' +
  '1787755256940\t2026-08-26T14:40:56.940Z\tCaused by: java.io.EOFException';
r = parser.parse(gTxt);
eq('grafana-txt detected', r.format, 'grafana-txt');
eq('one record per row, stack frames folded in', r.records.length, 3);
eq('meta preamble counted as skipped', r.skipped, 1);
eq('timestamp comes from the ISO column', r.records[0].timestamp, '2026-08-26T14:50:57.348Z');
eq('java.util.logging body: level', r.records[0].level, 'INFO');
eq('java.util.logging body: node', r.records[0].logNode, 'MENDIX-LOGGING-HEARTBEAT');
eq('java.util.logging body: message', r.records[0].message, 'Heartbeat number 7');
eq('Mendix body: level normalized', r.records[1].level, 'WARN');
eq('Mendix body: node', r.records[1].logNode, 'TaskQueue');
eq('Mendix body: message', r.records[1].message, 'Found 2 duplicated scheduled events \'CleanUp\'');
ok('a stack trace split across rows lands on its own record',
  r.records[2].message.indexOf('MendixRuntimeException') !== -1 &&
  r.records[2].message.indexOf('at com.mendix.core.Core') !== -1 &&
  r.records[2].message.indexOf('Caused by') !== -1, JSON.stringify(r.records[2].message));
eq('…and does not become extra records', r.records[2].logNode, 'Connector');

// An ordinary message with a colon in it must not be mistaken for a log node.
r = parser.parse('1787755857348\t2026-08-26T14:50:57.348Z\tERROR - Core: Could not connect: timeout after 30s');
eq('node stops at the first token', r.records[0].logNode, 'Core');
eq('the rest of the colons stay in the message', r.records[0].message, 'Could not connect: timeout after 30s');
r = parser.parse('1787755857348\t2026-08-26T14:50:57.348Z\tSomething broke: no level here');
eq('a body with no level gets no invented node', r.records[0].logNode, 'Runtime');
eq('…and keeps the whole text', r.records[0].message, 'Something broke: no level here');

// Some collectors ship the raw line untouched; then the body is a complete Mendix line.
r = parser.parse('1787755857348\t2026-08-26T14:50:57.348Z\t' +
  '2026-08-26T14:50:57.348 [runtime-container/x]  WARNING - ConnectionBus_Queries: Query executed in 300 milliseconds: SELECT 1');
eq('an unstripped Mendix prefix in the body still wins', r.records[0].logNode, 'ConnectionBus_Queries');
ok('…and the SQL survives', r.records[0].message.indexOf('SELECT 1') !== -1);

const gJson = JSON.stringify([
  { line: 'WARNING - TaskQueue: Found 2 duplicated scheduled events', timestamp: '1787755556653000000',
    date: '2026-08-26T14:45:56.653Z', fields: { app: 'myapp' } },
  { line: 'ERROR - Connector: boom', timestamp: '1787755256937000000', fields: { detected_level: 'error' } }
]);
r = parser.parse(gJson);
eq('grafana-json detected', r.format, 'grafana-json');
eq('json rows become records', r.records.length, 2);
eq('json uses the date field', r.records[0].timestamp, '2026-08-26T14:45:56.653Z');
eq('json falls back to epoch nanoseconds', r.records[1].timestamp, '2026-08-26T14:40:56.937Z');
eq('json node', r.records[1].logNode, 'Connector');

// The regression this closes: read positionally as a Studio Pro export, the Loki CSV put
// the entire log line in the LogNode column, the nanosecond count in Message, and the
// labels JSON in Type — and reported three clean records while doing it.
const gCsv =
  '"Date","Time","Line","tsNs","id"\n' +
  '"2026-08-26T14:50:57.348Z","2026-08-26 14:50:57.348","INFO: MENDIX-LOGGING-HEARTBEAT: Heartbeat number 7","1787755857348000000","17ab3c-1"\n' +
  '"2026-08-26T14:45:56.653Z","2026-08-26 14:45:56.653","WARNING - TaskQueue: Found 2 duplicated, quoted ""events""","1787755556653000000","17ab3c-2"';
r = parser.parse(gCsv);
eq('grafana-csv detected', r.format, 'grafana-csv');
eq('csv rows become records', r.records.length, 2);
eq('columns are mapped by name, not position', r.records[1].logNode, 'TaskQueue');
eq('…so the message is the message', r.records[1].message, 'Found 2 duplicated, quoted "events"');
eq('…and the level is a level', r.records[1].level, 'WARN');
eq('…and the time column is the timestamp', r.records[0].timestamp, '2026-08-26T14:50:57.348Z');
// Dataplane column names (severity carries the level when the body does not).
r = parser.parse('timestamp,body,severity\n2026-08-26T14:50:57.348Z,Application started,info');
eq('dataplane columns detected', r.format, 'grafana-csv');
eq('dataplane severity fills the level', r.records[0].level, 'INFO');
eq('dataplane body is the message', r.records[0].message, 'Application started');

// The Studio Pro export must keep winning its own header — it has a Message column, not a
// Line/body one, so the Grafana header check cannot claim it.
eq('Studio Pro CSV is still detected as csv',
  parser.detectFormat('Type,TimeStamp,LogNode,Message\nINFO,07/11/2026 21:21:29,Core,hi'), 'csv');

// An error log of Nginx sits next to the Mendix log on a server on premises. Read as CSV, its
// ", client: " and ", server: " fields became the timestamp and the log node of a record.
const nginxErrorLog =
  '2026/11/23 09:00:00 [error] 1234#1234: *5 connect() failed (111: Connection refused) while connecting to upstream, ' +
  'client: 203.0.113.5, server: shop.example.test, request: "GET / HTTP/1.1", upstream: "http://10.0.0.7:8080/", host: "shop.example.test"\n' +
  '2026/11/23 09:01:00 [warn] 1234#1234: *6 an upstream response is buffered to a temporary file /var/cache/nginx/1 while reading upstream, ' +
  'client: 203.0.113.6, server: shop.example.test\n\n';
eq('an error log of Nginx is detected as such', parser.detectFormat(nginxErrorLog), 'nginx-error');
const nginxParsed = parser.parse(nginxErrorLog);
eq('…its format is said', nginxParsed.format, 'nginx-error');
eq('…it gives no record, so no client address lands in a field', nginxParsed.records.length, 0);
eq('…and every line with content is skipped', nginxParsed.skipped, 2);
eq('…also after blank lines', parser.detectFormat('\n\n' + nginxErrorLog), 'nginx-error');
eq('a Studio Pro CSV is still csv when a line of Nginx follows its header',
  parser.detectFormat('Type,TimeStamp,LogNode,Message\n' + nginxErrorLog), 'csv');
eq('a live log is still live',
  parser.detectFormat('2026-11-23T09:00:00.000000 [runtime-container/a1]   INFO - Core: Mendix Runtime successfully started\n'), 'live');

// ── Reference files (local only; skipped on a clean checkout) ────────────────
console.log('\nReference files (local only)');
function firstExisting(candidates) {
  for (const c of candidates) if (fs.existsSync(c)) return c;
  return null;
}
const la = path.join(__dirname, '..', '_local_assets');
const refCsv = firstExisting([
  path.join(la, 'Console export 2026-07-11_21-30-52.csv'),
  path.join(la, 'FilesForTest', 'Console export 2026-07-11_21-30-52.csv')
]);
if (refCsv) {
  const text = fs.readFileSync(refCsv, 'utf8');
  const oldR = oldParse(text);
  const neu = parser.parse(text);
  eq('reference CSV: format', neu.format, 'csv');
  ok('reference CSV: record count matches old', oldR.records.length === neu.records.length,
    'old=' + oldR.records.length + ' new=' + neu.records.length);
  assertEquivalent('reference CSV: record-for-record equivalence', text);
} else {
  console.log('  – reference CSV absent, skipped (repo hygiene: not committed)');
}
const refLive = localAsset(['FilesForTest'], /^logs_[0-9a-f-]{36}_2026-07-14\.txt$/);
if (fs.existsSync(refLive)) {
  const text = fs.readFileSync(refLive, 'utf8');
  const t0 = Date.now();
  const neu = parser.parse(text);
  const ms = Date.now() - t0;
  eq('reference live: format', neu.format, 'live');
  const slowCount = neu.records.filter(function (x) { return x.logNode === 'ConnectionBus_Queries' && /^Query executed in/.test(x.message); }).length;
  ok('reference live: 1181 slow-query warnings found', slowCount === 1181, 'got ' + slowCount);
  console.log('    (' + (text.length / (1024 * 1024)).toFixed(0) + ' MB → ' + neu.records.length + ' records in ' + ms + ' ms)');
} else {
  console.log('  – reference live log absent, skipped (PII: never committed)');
}

// ── Microflow Tracer extraction (public/js/tools/microflow-tracer.js) ────────
// The module is a plain script that attaches its pure parts to window/self,
// so pointing `window` at the global makes it requireable in Node too.
console.log('\nMicroflow Tracer extraction');
global.window = global;
// The browser gets this from utilities.js, which touches `document` at load and
// so cannot be required here; the one line is kept identical to the original.
global.mtFmtInt = n => (Number(n) || 0).toLocaleString('en-US');
require('../public/js/tools/microflow-tracer.js');
const mftExtract = global.mftExtractExecutions;
const mftTs = global.mtTsToMs;

ok('mtTsToMs parses live ISO with microseconds',
  Math.abs(mftTs('2026-07-17T10:00:00.500250') - mftTs('2026-07-17T10:00:00.000000') - 500.25) < 0.001);
ok('mtTsToMs parses the Studio Pro CSV timestamp, day first as the parser emits it',
  mftTs('11/07/2026 21:21:30') - mftTs('11/07/2026 21:21:29') === 1000);
eq('mtTsToMs reads 27/09/2026 as 27 September, not month 27',
  new Date(mftTs('27/09/2026 20:43:59')).toISOString(), '2026-09-27T20:43:59.000Z');
// Regression: the Nginx analyzer resolves its own access-log date and passes an
// epoch Number to lqeSetTimeWindow, whose filter routes both bounds through this
// helper. Before the type guard that hit `.match` on a Number and threw, which
// killed the "SQL in window" cross-link after the chip had already been drawn.
ok('mtTsToMs passes an epoch Number through unchanged (Nginx cross-link)',
  mftTs(1784268324436) === 1784268324436);
ok('mtTsToMs rejects a non-finite Number instead of throwing',
  isNaN(mftTs(NaN)) && isNaN(mftTs(Infinity)));

const P = '[runtime-container/x]';
const mfLog = [
  '2026-07-17T10:00:00.000000 ' + P + '  DEBUG - MicroflowEngine: [100-1] Starting execution of microflow \'ModA.Parent\'',
  '2026-07-17T10:00:00.100000 ' + P + '  TRACE - MicroflowEngine: [100-1] Executing activity: {"current_activity":{"type":"Start"},"name":"ModA.Parent","type":"Microflow"}',
  '2026-07-17T10:00:00.200000 ' + P + '  TRACE - MicroflowEngine: [100-1] Executing activity: {"current_activity":{"caption":"Call child","type":"SubMicroflow"},"name":"ModA.Parent","type":"Microflow"}',
  '2026-07-17T10:00:00.250000 ' + P + '  DEBUG - MicroflowEngine: [100-1] Starting execution of microflow \'ModA.Child\'',
  '2026-07-17T10:00:00.300000 ' + P + '  TRACE - MicroflowEngine: [100-1] Executing activity: {"current_activity":{"caption":"Retrieve X","type":"RetrieveByXPath"},"name":"ModA.Child","type":"Microflow"}',
  '2026-07-17T10:00:00.700000 ' + P + '  DEBUG - MicroflowEngine: [100-1] Finished execution of microflow \'ModA.Child\'',
  '2026-07-17T10:00:01.000000 ' + P + '  DEBUG - MicroflowEngine: [100-1] Finished execution of microflow \'ModA.Parent\'',
  // second correlation ID, interleaved and never finished (log window cut)
  '2026-07-17T10:00:00.500000 ' + P + '  DEBUG - MicroflowEngine: [200-2] Starting execution of microflow \'ModB.Solo\'',
  // recursion: the same flow starts again while already on the stack
  '2026-07-17T10:00:02.000000 ' + P + '  DEBUG - MicroflowEngine: [300-3] Starting execution of microflow \'ModC.Rec\'',
  '2026-07-17T10:00:02.100000 ' + P + '  DEBUG - MicroflowEngine: [300-3] Starting execution of microflow \'ModC.Rec\'',
  '2026-07-17T10:00:02.200000 ' + P + '  DEBUG - MicroflowEngine: [300-3] Finished execution of microflow \'ModC.Rec\'',
  '2026-07-17T10:00:02.300000 ' + P + '  DEBUG - MicroflowEngine: [300-3] Finished execution of microflow \'ModC.Rec\'',
  // nested (anonymous) flow name normalization
  '2026-07-17T10:00:03.000000 ' + P + '  DEBUG - MicroflowEngine: [400-4] Starting execution of microflow \'ModD.Flow.nested.0f305fb0-28f0-46f8-8c42-06e71e5c3097\'',
  '2026-07-17T10:00:03.500000 ' + P + '  DEBUG - MicroflowEngine: [400-4] Finished execution of microflow \'ModD.Flow.nested.0f305fb0-28f0-46f8-8c42-06e71e5c3097\''
].join('\n');

const mfRecords = parser.parse(mfLog).records;
const mfOut = mftExtract(mfRecords);
eq('6 executions extracted', mfOut.executions.length, 6);
const parent = mfOut.executions.find(e => e.name === 'ModA.Parent');
const child = mfOut.executions.find(e => e.name === 'ModA.Child');
const solo = mfOut.executions.find(e => e.name === 'ModB.Solo');
ok('parent duration 1000 ms', Math.abs(parent.durationMs - 1000) < 0.001, 'got ' + parent.durationMs);
ok('child duration 450 ms', Math.abs(child.durationMs - 450) < 0.001, 'got ' + child.durationMs);
eq('child nests under parent', child.parentId, parent.id);
eq('parent has one child', parent.children.length, 1);
eq('child depth is 1', child.depth, 1);
eq('parent has 2 steps', parent.steps.length, 2);
eq('child step type parsed', child.steps[0].type, 'RetrieveByXPath');
eq('child step caption parsed', child.steps[0].caption, 'Retrieve X');
ok('parent step 1 duration = 100 ms (to next activity)', Math.abs(parent.steps[0].durationMs - 100) < 0.001, 'got ' + parent.steps[0].durationMs);
ok('parent step 2 closes at child start (50 ms)', Math.abs(parent.steps[1].durationMs - 50) < 0.001, 'got ' + parent.steps[1].durationMs);
ok('interleaved corrId stays unfinished', solo.finished === false && solo.durationMs === null);
const recs = mfOut.executions.filter(e => e.name === 'ModC.Rec');
ok('inner recursive call flagged REC', recs.some(e => e.recursive) && !recs[0].recursive);
ok('outer recursive call resolves its own Finished', recs[0].finished && Math.abs(recs[0].durationMs - 300) < 0.001);
const nested = mfOut.executions.find(e => e.name.indexOf('.nested.') !== -1);
eq('nested flow display name normalized', nested.displayName, 'ModD.Flow (nested)');
eq('correlation IDs counted', mfOut.stats.corrIds, 4);
const parentFlow = mfOut.flows.find(f => f.name === 'ModA.Parent');
ok('flow aggregate: 1 call, 1000 ms total', parentFlow.count === 1 && Math.abs(parentFlow.totalMs - 1000) < 0.001);
const recFlow = mfOut.flows.find(f => f.name === 'ModC.Rec');
ok('flow aggregate: recursion counted', recFlow.count === 2 && recFlow.recursions === 1);

// ── MFT: correlation-ID segmentation (numeric requests vs UUID scheduled events) ──
// Both shapes appear in the wild and must key independent call stacks: the same
// microflow running concurrently under a request corrId and a scheduled-event corrId
// must NOT be mistaken for recursion, and each Finished must close its own frame.
console.log('\nMicroflow Tracer: corrId segmentation');
const REQ = '1784268324436-46';                          // numeric — request-driven
const SE  = 'f47ac10b-58cc-4372-a567-0e02b2c3d479';      // UUID — scheduled event
const segLog = [
  '2026-07-17T11:00:00.000000 ' + P + '  DEBUG - MicroflowEngine: [' + REQ + '] Starting execution of microflow \'ModX.Shared\'',
  '2026-07-17T11:00:00.100000 ' + P + '  DEBUG - MicroflowEngine: [' + SE  + '] Starting execution of microflow \'ModX.Shared\'',
  '2026-07-17T11:00:00.300000 ' + P + '  DEBUG - MicroflowEngine: [' + REQ + '] Finished execution of microflow \'ModX.Shared\'',
  '2026-07-17T11:00:00.500000 ' + P + '  DEBUG - MicroflowEngine: [' + SE  + '] Finished execution of microflow \'ModX.Shared\''
].join('\n');
const segOut = mftExtract(parser.parse(segLog).records);
eq('two corrId shapes counted separately', segOut.stats.corrIds, 2);
eq('same flow on two corrIds → two executions', segOut.executions.length, 2);
ok('neither execution flagged recursive (separate stacks)', segOut.executions.every(e => !e.recursive));
const reqExec = segOut.executions.find(e => e.corrId === REQ);
const seExec = segOut.executions.find(e => e.corrId === SE);
ok('request execution closes its own frame (300 ms)', reqExec.finished && Math.abs(reqExec.durationMs - 300) < 0.001, reqExec && reqExec.durationMs);
ok('scheduled-event execution closes its own frame (400 ms)', seExec.finished && Math.abs(seExec.durationMs - 400) < 0.001, seExec && seExec.durationMs);
ok('both are depth-0 roots (no cross-corrId nesting)', reqExec.depth === 0 && seExec.depth === 0 && reqExec.parentId === null && seExec.parentId === null);

// ── MFT: N+1 detection (database retrieves inside a loop) ──
console.log('\nMicroflow Tracer: N+1 detection');
const mftDetectN1 = global.mftDetectNPlusOne;
const n1Log = [
  '2026-07-17T11:00:00.000000 ' + P + '  DEBUG - MicroflowEngine: [n1-1] Starting execution of microflow \'Mod.LoopFlow\'',
  // Loop setup
  '2026-07-17T11:00:00.100000 ' + P + '  TRACE - MicroflowEngine: [n1-1] Executing activity: {"current_activity":{"type":"RetrieveByXPath","caption":"Get List"},"name":"Mod.LoopFlow","type":"Microflow"}',
  // Iteration 1
  '2026-07-17T11:00:00.200000 ' + P + '  TRACE - MicroflowEngine: [n1-1] Executing activity: {"current_activity":{"type":"ListLoop","caption":""},"name":"Mod.LoopFlow","type":"Microflow"}',
  '2026-07-17T11:00:00.250000 ' + P + '  TRACE - MicroflowEngine: [n1-1] Executing activity: {"current_activity":{"type":"RetrieveByXPath","caption":"Get Details"},"name":"Mod.LoopFlow","type":"Microflow"}',
  // Iteration 2
  '2026-07-17T11:00:00.300000 ' + P + '  TRACE - MicroflowEngine: [n1-1] Executing activity: {"current_activity":{"type":"ListLoop","caption":""},"name":"Mod.LoopFlow","type":"Microflow"}',
  '2026-07-17T11:00:00.350000 ' + P + '  TRACE - MicroflowEngine: [n1-1] Executing activity: {"current_activity":{"type":"RetrieveByXPath","caption":"Get Details"},"name":"Mod.LoopFlow","type":"Microflow"}',
  // Iteration 3
  '2026-07-17T11:00:00.400000 ' + P + '  TRACE - MicroflowEngine: [n1-1] Executing activity: {"current_activity":{"type":"ListLoop","caption":""},"name":"Mod.LoopFlow","type":"Microflow"}',
  '2026-07-17T11:00:00.450000 ' + P + '  TRACE - MicroflowEngine: [n1-1] Executing activity: {"current_activity":{"type":"RetrieveByXPath","caption":"Get Details"},"name":"Mod.LoopFlow","type":"Microflow"}',
  // Consecutive DB calls without loop (e.g. poor man's unrolled loop) -> should trigger pass 2
  '2026-07-17T11:00:00.500000 ' + P + '  TRACE - MicroflowEngine: [n1-1] Executing activity: {"current_activity":{"type":"RetrieveByAssociation","caption":"Get Children"},"name":"Mod.LoopFlow","type":"Microflow"}',
  '2026-07-17T11:00:00.550000 ' + P + '  TRACE - MicroflowEngine: [n1-1] Executing activity: {"current_activity":{"type":"RetrieveByAssociation","caption":"Get Children"},"name":"Mod.LoopFlow","type":"Microflow"}',
  '2026-07-17T11:00:00.600000 ' + P + '  TRACE - MicroflowEngine: [n1-1] Executing activity: {"current_activity":{"type":"RetrieveByAssociation","caption":"Get Children"},"name":"Mod.LoopFlow","type":"Microflow"}',
  '2026-07-17T11:00:00.700000 ' + P + '  DEBUG - MicroflowEngine: [n1-1] Finished execution of microflow \'Mod.LoopFlow\''
].join('\n');
const n1Out = mftExtract(parser.parse(n1Log).records);
const n1Count = mftDetectN1(n1Out.executions);
eq('detector finds 2 patterns', n1Count, 2);
const n1Exec = n1Out.executions[0];
ok('execution has nPlusOne array', Array.isArray(n1Exec.nPlusOne) && n1Exec.nPlusOne.length === 2);
const loopN1 = n1Exec.nPlusOne.find(d => d.type === 'RetrieveByXPath' && d.caption === 'Get Details');
ok('loop-aware pass detects 3 iterations', loopN1 && loopN1.count === 3);
ok('loop-aware pass sums duration (150ms total)', loopN1 && Math.abs(loopN1.totalMs - 150) < 0.001);
const consecN1 = n1Exec.nPlusOne.find(d => d.type === 'RetrieveByAssociation' && d.caption === 'Get Children');
ok('consecutive pass detects 3 calls', consecN1 && consecN1.count === 3);

// Shape B (the dominant real-world case): the loop body calls a sub-microflow
// that retrieves. Each iteration's sub-microflow is a SEPARATE child execution
// holding one retrieve, so detection must aggregate over the loop owner's subtree.
const n1SubLog = [
  '2026-07-17T11:10:00.000000 ' + P + '  DEBUG - MicroflowEngine: [n1-2] Starting execution of microflow \'Mod.Parent\'',
  '2026-07-17T11:10:00.050000 ' + P + '  TRACE - MicroflowEngine: [n1-2] Executing activity: {"current_activity":{"type":"ListLoop","caption":""},"name":"Mod.Parent","type":"Microflow"}',
  // iteration 1 → sub-microflow retrieves once
  '2026-07-17T11:10:00.100000 ' + P + '  DEBUG - MicroflowEngine: [n1-2] Starting execution of microflow \'Mod.Child\'',
  '2026-07-17T11:10:00.150000 ' + P + '  TRACE - MicroflowEngine: [n1-2] Executing activity: {"current_activity":{"type":"RetrieveByXPath","caption":"Get One"},"name":"Mod.Child","type":"Microflow"}',
  '2026-07-17T11:10:00.180000 ' + P + '  DEBUG - MicroflowEngine: [n1-2] Finished execution of microflow \'Mod.Child\'',
  // iteration 2
  '2026-07-17T11:10:00.200000 ' + P + '  DEBUG - MicroflowEngine: [n1-2] Starting execution of microflow \'Mod.Child\'',
  '2026-07-17T11:10:00.250000 ' + P + '  TRACE - MicroflowEngine: [n1-2] Executing activity: {"current_activity":{"type":"RetrieveByXPath","caption":"Get One"},"name":"Mod.Child","type":"Microflow"}',
  '2026-07-17T11:10:00.280000 ' + P + '  DEBUG - MicroflowEngine: [n1-2] Finished execution of microflow \'Mod.Child\'',
  // iteration 3
  '2026-07-17T11:10:00.300000 ' + P + '  DEBUG - MicroflowEngine: [n1-2] Starting execution of microflow \'Mod.Child\'',
  '2026-07-17T11:10:00.350000 ' + P + '  TRACE - MicroflowEngine: [n1-2] Executing activity: {"current_activity":{"type":"RetrieveByXPath","caption":"Get One"},"name":"Mod.Child","type":"Microflow"}',
  '2026-07-17T11:10:00.380000 ' + P + '  DEBUG - MicroflowEngine: [n1-2] Finished execution of microflow \'Mod.Child\'',
  '2026-07-17T11:10:00.400000 ' + P + '  DEBUG - MicroflowEngine: [n1-2] Finished execution of microflow \'Mod.Parent\''
].join('\n');
const n1SubOut = mftExtract(parser.parse(n1SubLog).records);
mftDetectN1(n1SubOut.executions);
const parentExec = n1SubOut.executions.find(e => e.name === 'Mod.Parent');
const childExecs = n1SubOut.executions.filter(e => e.name === 'Mod.Child');
const subHit = parentExec && parentExec.nPlusOne.find(d => d.type === 'RetrieveByXPath' && d.caption === 'Get One');
ok('subtree pass flags loop owner (retrieve in sub-microflow ×3)', subHit && subHit.count === 3);
ok('sub-microflow children are not individually flagged', childExecs.length === 3 && childExecs.every(e => e.nPlusOne.length === 0));

// ── MFT: scheduled events & background monitor ──
// A "run" is a depth-0 execution on a UUID correlation ID. Request-driven work
// (numeric corrId) and sub-microflows must stay out of the aggregation.
console.log('\nMicroflow Tracer: background monitor');
const mftBackground = global.mftBuildBackgroundView;
const U = n => String(n).repeat(8) + '-' + String(n).repeat(4) + '-4' + String(n).repeat(3) + '-8' + String(n).repeat(3) + '-' + String(n).repeat(12);
const bgStart = (ts, id, flow) => '2026-07-17T' + ts + ' ' + P + '  DEBUG - MicroflowEngine: [' + id + '] Starting execution of microflow \'' + flow + '\'';
const bgEnd = (ts, id, flow) => '2026-07-17T' + ts + ' ' + P + '  DEBUG - MicroflowEngine: [' + id + '] Finished execution of microflow \'' + flow + '\'';
const bgLog = [
  // four nightly runs, five minutes apart, getting slower over time
  bgStart('10:00:00.000000', U(1), 'Ops.Nightly'),
  bgStart('10:00:00.020000', U(1), 'Ops.Sub'),          // sub-microflow — not a run
  bgEnd('10:00:00.060000', U(1), 'Ops.Sub'),
  bgEnd('10:00:00.100000', U(1), 'Ops.Nightly'),
  bgStart('10:05:00.000000', U(2), 'Ops.Nightly'),
  bgEnd('10:05:00.120000', U(2), 'Ops.Nightly'),
  bgStart('10:10:00.000000', U(3), 'Ops.Nightly'),
  bgEnd('10:10:00.400000', U(3), 'Ops.Nightly'),
  bgStart('10:15:00.000000', U(4), 'Ops.Nightly'),
  bgEnd('10:15:00.500000', U(4), 'Ops.Nightly'),
  // same microflow, request-driven — must not be counted as a background run
  bgStart('10:16:00.000000', '1784268324436-46', 'Ops.Nightly'),
  bgEnd('10:16:00.900000', '1784268324436-46', 'Ops.Nightly'),
  // two runs of the same event overlapping by 5 s
  bgStart('10:20:00.000000', U(5), 'Ops.Overlap'),
  bgStart('10:20:05.000000', U(6), 'Ops.Overlap'),
  bgEnd('10:20:10.000000', U(5), 'Ops.Overlap'),
  bgEnd('10:20:12.000000', U(6), 'Ops.Overlap'),
  // started, never finished (log window ends mid-run)
  bgStart('10:30:00.000000', U(7), 'Ops.Stuck')
].join('\n');
const bgOut = mftBackground(mftExtract(parser.parse(bgLog).records).executions, []);
eq('background: three events aggregated', bgOut.events.length, 3);
eq('background: request-driven runs excluded from events', bgOut.runs, 7);
eq('background: request-driven runs counted separately', bgOut.requestRuns, 1);
const bgNightly = bgOut.events.find(e => e.name === 'Ops.Nightly');
eq('background: four runs of the nightly event', bgNightly.runs, 4);
ok('background: sub-microflow is not an event of its own', !bgOut.events.some(e => e.name === 'Ops.Sub'));
ok('background: min/median/max durations', bgNightly.minMs === 100 && bgNightly.medianMs === 260 && bgNightly.maxMs === 500,
  bgNightly.minMs + '/' + bgNightly.medianMs + '/' + bgNightly.maxMs);
eq('background: median start-to-start interval is the schedule', bgNightly.medianIntervalMs, 300000);
eq('background: slowing runs trend up', bgNightly.trend.dir, 'up');
ok('background: trend compares half-medians (110 → 450)',
  bgNightly.trend.firstHalfMs === 110 && bgNightly.trend.secondHalfMs === 450,
  bgNightly.trend.firstHalfMs + ' → ' + bgNightly.trend.secondHalfMs);
const bgOverlap = bgOut.events.find(e => e.name === 'Ops.Overlap');
eq('background: overlapping runs detected', bgOverlap.overlapCount, 1);
eq('background: overlap duration measured', bgOverlap.overlaps[0].overlapMs, 5000);
eq('background: overlaps totalled across events', bgOut.overlapCount, 1);
const bgStuck = bgOut.events.find(e => e.name === 'Ops.Stuck');
ok('background: unfinished run has no duration stats', bgStuck.unfinished === 1 && bgStuck.medianMs === null);
eq('background: unfinished totalled across events', bgOut.unfinished, 1);
ok('background: events sorted by run count', bgOut.events[0].name === 'Ops.Nightly');
// A single run cannot trend and must not pretend to (data-driven rule).
ok('background: a single run yields no trend', bgStuck.trend === null);
ok('background: a single run yields no interval', bgStuck.medianIntervalMs === null);
// Empty input: no invented events, and the caller can tell there was no engine data.
const bgEmpty = mftBackground([], []);
ok('background: empty input yields no events and no engine data',
  bgEmpty.events.length === 0 && bgEmpty.hasEngineData === false && bgEmpty.errors.length === 0);

// Fallback for INFO-only logs: MicroflowEngine is silent, but background failures
// are not — those are worth surfacing instead of an empty view.
const bgErrLog = [
  '2026-07-17T12:00:00.000000 ' + P + '  ERROR - TaskQueue: Task Sync.UPD_UserData failed',
  '2026-07-17T12:00:01.000000 ' + P + '  ERROR - TaskQueue: Task Sync.UPD_UserData failed',
  '2026-07-17T12:00:02.000000 ' + P + '  WARNING - TaskQueue: Retrying task',
  '2026-07-17T12:00:03.000000 ' + P + '  ERROR - Core: Error executing scheduled event Ops.Nightly',
  '2026-07-17T12:00:04.000000 ' + P + '  ERROR - Jetty: Unrelated request failure'
].join('\n');
const bgErr = mftBackground([], parser.parse(bgErrLog).records);
eq('background fallback: two node groups (queue + scheduled event)', bgErr.errors.length, 2);
eq('background fallback: repeated task failures counted', bgErr.errors[0].count, 2);
eq('background fallback: node name kept', bgErr.errors[0].node, 'TaskQueue');
ok('background fallback: warnings are not failures', !bgErr.errors.some(e => e.count > 2));
ok('background fallback: unrelated ERROR nodes ignored', !bgErr.errors.some(e => e.node === 'Jetty'));
ok('background fallback: scheduled-event ERROR matched by message, not node',
  bgErr.errors.some(e => e.node === 'Core' && e.count === 1));
ok('background fallback: first/last timestamps kept',
  bgErr.errors[0].firstTs === '2026-07-17T12:00:00.000000' && bgErr.errors[0].lastTs === '2026-07-17T12:00:01.000000');

// Reference: real Mendix Cloud log with MicroflowEngine DEBUG+TRACE (local only)
const refTrace = path.join(__dirname, '..', '_local_assets', 'FilesForTest', 'MxCloudApp_RealLogsWithTrace.txt');
if (fs.existsSync(refTrace)) {
  const text = fs.readFileSync(refTrace, 'utf8');
  const recs2 = parser.parse(text).records;
  const t0 = Date.now();
  const out = mftExtract(recs2);
  const ms = Date.now() - t0;
  eq('reference trace: 11137 executions', out.executions.length, 11137);
  const baseNames = new Set(out.executions.map(e => e.name.replace(/\.nested\..*$/, '')));
  eq('reference trace: 254 unique microflows', baseNames.size, 254);
  // Both corrId shapes exist in the wild: numeric (1784268324436-46, request-driven)
  // and UUID (scheduled events / background jobs) — 669 total in this file
  eq('reference trace: 669 correlation IDs', out.stats.corrIds, 669);
  eq('reference trace: 76204 activity records', out.stats.activityRecords, 76204);
  const finished = out.executions.filter(e => e.finished).length;
  console.log('    (' + (text.length / (1024 * 1024)).toFixed(0) + ' MB → ' + out.executions.length + ' executions (' + finished + ' finished) in ' + ms + ' ms)');
  // N+1 detection must fire on the real log (regression guard: the split loop
  // owner delegates its retrieves to sub-microflows, so subtree aggregation is
  // required). This file contains a textbook 3040× RetrieveByXPath in a ListLoop.
  const realN1 = mftDetectN1(out.executions);
  ok('reference trace: N+1 detector fires on real data', realN1 > 0, 'got ' + realN1);
  const worst = out.executions
    .filter(e => e.nPlusOne && e.nPlusOne.length)
    .map(e => e.nPlusOne[0].count)
    .sort((a, b) => b - a)[0] || 0;
  ok('reference trace: worst offender is a large loop (≥1000×)', worst >= 1000, 'worst=' + worst);
  // Background monitor on real data: 312 background runs across 22 distinct
  // events, against 357 request-driven ones — the corrId split is what separates
  // them, and getting it wrong shows up immediately in these counts.
  const bgRef = global.mftBuildBackgroundView(out.executions, recs2);
  eq('reference trace: 312 background runs', bgRef.runs, 312);
  eq('reference trace: 357 request-driven runs', bgRef.requestRuns, 357);
  eq('reference trace: 22 background events', bgRef.events.length, 22);
  const qStats = bgRef.events.find(e => e.name === 'Queues.QueuesStats');
  eq('reference trace: Queues.QueuesStats ran 91 times', qStats.runs, 91);
  ok('reference trace: its median interval is the 5-minute schedule',
    Math.abs(qStats.medianIntervalMs - 300000) < 1000, 'got ' + qStats.medianIntervalMs);
  ok('reference trace: overlapping background runs found', bgRef.overlapCount === 4, 'got ' + bgRef.overlapCount);
} else {
  console.log('  – reference trace log absent, skipped (PII: never committed)');
}

// ── Log Query Extractor aggregation (public/js/tools/log-query-extractor.js) ──
// The module attaches its pure extractor to window; pointing `window` at the global
// (already done above for MFT) makes lqeExtractQueries requireable in Node.
console.log('\nLog Query Extractor aggregation');
require('../public/js/tools/log-query-extractor.js');
const lqeExtract = global.lqeExtractQueries;

const TR = '  TRACE - ';
const lqeLog = [
  // Query A: XPath source + SQL + params + result (row count) + linked plan (via xpathId)
  '2026-07-17T10:00:00.000000 ' + P + TR + 'ConnectionBus_Retrieve: Incoming query of type XPath: [abc001] //Sales.Order[Status=\'Open\']',
  '2026-07-17T10:00:00.010000 ' + P + TR + 'ConnectionBus_Retrieve: SQL@aaa111(T1-Cff01): SELECT "sales$order"."id" FROM "sales$order" WHERE "status" = ?',
  '2026-07-17T10:00:00.020000 ' + P + TR + 'ConnectionBus_Retrieve: SQL@aaa111(T1-Cff01): Select params: \'Open\'',
  '2026-07-17T10:00:00.030000 ' + P + TR + 'ConnectionBus_Retrieve: SQL@aaa111(T1-Cff01): [abc001] Data table (3 row(s))',
  '2026-07-17T10:00:00.040000 ' + P + TR + 'DataStorage_QueryPlan: Query Plan: [abc001] [{"Plan":{"Node Type":"Seq Scan","Total Cost":12.5},"Execution Time":4.2,"Planning Time":0.3}]',
  // Query B: identical statement, different bound value → same signature as A (N+1 duplicate)
  '2026-07-17T10:00:00.050000 ' + P + TR + 'ConnectionBus_Retrieve: SQL@aaa222(T1-Cff01): SELECT "sales$order"."id" FROM "sales$order" WHERE "status" = ?',
  '2026-07-17T10:00:00.060000 ' + P + TR + 'ConnectionBus_Retrieve: SQL@aaa222(T1-Cff01): [def002] Data table (1 row(s))',
  // Query C: UPDATE with inline numeric literals → normalized to ? in the signature.
  // Its own result line carries an xpathId (no plan logged for it), so it is NOT
  // eligible for the unlinked plan below — that must flow to query D instead.
  '2026-07-17T10:00:00.070000 ' + P + TR + 'ConnectionBus_Update: SQL@ccc333(T1-Cff01): UPDATE "sales$order" SET "amount" = 5 WHERE "id" = 42',
  '2026-07-17T10:00:00.080000 ' + P + TR + 'ConnectionBus_Update: SQL@ccc333(T1-Cff01): [aa99bb] Data table (1 row(s))',
  // Slow-query WARNING — full SQL + duration at default log levels, no TRACE needed
  '2026-07-17T10:00:01.000000 ' + P + '  WARNING - ConnectionBus_Queries: Query executed in 3 seconds and 100 milliseconds: SELECT "big"."id" FROM "big"',
  // Query D: no xpathId — receives the unlinked plan below (FIFO, first eligible query wins)
  '2026-07-17T10:00:02.000000 ' + P + TR + 'ConnectionBus_Retrieve: SQL@ddd444(T1-Cff01): SELECT "cust"."name" FROM "cust"',
  '2026-07-17T10:00:02.010000 ' + P + TR + 'DataStorage_QueryPlan: Query Plan: [{"Plan":{"Node Type":"Index Scan","Total Cost":3.1},"Execution Time":1.1}]',
  // Query E: the two shapes real logs use for bound values, which the synthetic
  // fixtures above do not cover — a JSON document as a single parameter (its own
  // commas must not split it) and a third value spilled onto its own line, which
  // the runtime writes WITHOUT the colon after the (Tx-Cyy) part.
  '2026-07-17T10:00:03.000000 ' + P + TR + 'ConnectionBus_Update: SQL@eee555(T1-Cff01): UPDATE "system$backgroundjob" SET "endtime" = ?, "result" = ? WHERE "id" = ?',
  '2026-07-17T10:00:03.010000 ' + P + TR + 'ConnectionBus_Update: SQL@eee555(T1-Cff01): Update params 1-2: 2026-07-17 10:00:03.000, {"body":{"changes":{"1":{"Name":{"value":"a, b"}},"2":{"Name":{"value":"c"}}}}}',
  '2026-07-17T10:00:03.020000 ' + P + TR + 'ConnectionBus_Update: SQL@eee555(T1-Cff01) Update param 3: 7318349405133931'
].join('\n');

const lqeRecs = parser.parse(lqeLog).records;
eq('LQE fixture parsed as live', parser.parse(lqeLog).format, 'live');
const qs = lqeExtract(lqeRecs);
eq('six queries extracted', qs.length, 6);
const qById = id => qs.find(q => q.sqlId === id);
const qA = qById('aaa111'), qB = qById('aaa222'), qC = qById('ccc333'), qD = qById('ddd444');
const qSlow = qs.find(q => q.slowWarning);

// Statement-type classification
eq('SELECT classified', qA.type, 'SELECT');
eq('UPDATE classified', qC.type, 'UPDATE');

// Duplicate detection (N+1): normalized signature groups A and B
eq('duplicate SELECTs share a signature', qA.signature, qB.signature);
ok('both duplicates report dupCount 2', qA.dupCount === 2 && qB.dupCount === 2, 'A=' + qA.dupCount + ' B=' + qB.dupCount);
eq('non-duplicated query has dupCount 1', qC.dupCount, 1);
ok('numeric literals normalized to ? in signature', qC.signature.indexOf('5') === -1 && qC.signature.indexOf('42') === -1, qC.signature);

// Plan linking via xpathId — duration/cost/planning time lifted out of the plan JSON
ok('plan linked by xpathId', qA.xpathId === 'abc001' && qA.queryPlan.length > 0);
eq('execution time from linked plan', qA.duration, '4.200 ms');
eq('total cost from linked plan', qA.cost, 12.5);
eq('planning time from linked plan', qA.planningTime, '0.300 ms');
eq('row count captured from result line', qA.rows, '3');
ok('params parsed off the Select-params line', qA.params.length === 1 && qA.params[0] === '\'Open\'', JSON.stringify(qA.params));

// Bound values as real logs write them (see query E). Both shapes used to be
// mishandled: the JSON document was split on its internal commas into dozens of
// fragments, and the spilled third value was dropped with its whole line because
// that line has no colon after (Tx-Cyy) — leaving a bare `?` in the rebuilt SQL.
const qE = qById('eee555');
eq('spilled "param 3" line is not dropped', qE.params.length, 3);
eq('a JSON parameter survives its own commas whole', qE.params[1],
  '{"body":{"changes":{"1":{"Name":{"value":"a, b"}},"2":{"Name":{"value":"c"}}}}}');
eq('the value after the JSON one is still its own parameter', qE.params[2], '7318349405133931');
eq('every placeholder has a value', (qE.sql.match(/\?/g) || []).length, qE.params.length);

// Unlinked plan (no xpathId) assigned FIFO to the first eligible query; slow warnings never consume one
ok('unlinked plan assigned to first plan-less query', qD.duration === '1.100 ms' && qD.cost === 3.1, qD.duration + '/' + qD.cost);
ok('duplicate B without its own plan stays unlinked', qB.queryPlan === '' && qB.duration === null);

// Slow-query warning ingestion
ok('slow-query warning ingested', !!qSlow && qSlow.duration === '3100 ms', qSlow && qSlow.duration);
ok('slow-query warning did not swallow a plan', qSlow.queryPlan === '');

// ── "By statement" aggregate (wave 15) ───────────────────────────────────────
// Folds executions onto the signature the duplicate detector already computes,
// so the question "which statement costs the most in total" becomes answerable.
// The contract that matters: a total is only ever summed from the executions the
// log actually timed, and a group with none reports null — not 0 ms.
const lqeAgg = global.lqeAggregateByStatement;
const groups = lqeAgg(qs);
eq('by statement: 6 executions fold into 5 statements', groups.length, 5);

const gDup = groups.find(g => g.count === 2);
ok('by statement: A and B share one group', !!gDup);
eq('by statement: duplicate group counts both executions', gDup.count, 2);
eq('by statement: only the timed execution feeds the total', gDup.timedCount, 1);
ok('by statement: total is the measured 4.2 ms, not doubled', Math.abs(gDup.sumMs - 4.2) < 1e-9, gDup.sumMs);
ok('by statement: average is over timed executions only', Math.abs(gDup.avgMs - 4.2) < 1e-9, gDup.avgMs);
eq('by statement: worst execution is the timed one', gDup.worst.sqlId, 'aaa111');

const gUntimed = groups.find(g => g.sample.sqlId === 'ccc333');
eq('by statement: an untimed statement reports null total, not zero', gUntimed.sumMs, null);
eq('by statement: an untimed statement reports null average', gUntimed.avgMs, null);
eq('by statement: an untimed statement reports null max', gUntimed.maxMs, null);
eq('by statement: an untimed group is still represented by its first execution', gUntimed.worst.sqlId, 'ccc333');

eq('by statement: default order is total cost first', groups[0].sumMs, 3100);
eq('by statement: the slow warning is counted as one', groups[0].slowCount, 1);
eq('by statement: statements without a slow warning report zero', gDup.slowCount, 0);
eq('by statement: empty input yields no groups', lqeAgg([]).length, 0);

// ── REST & WS Extractor pairing (public/js/tools/ws-rest-extractor.js) ───────
// Written test-first (wave 4). The pairing contract: requests and responses are
// matched FIFO per (logNode + method + URL); overlapping in-flight requests with
// the same key get an `uncertain` flag because FIFO is an assumption, not a fact.
// The interleave fixture reproduces a REAL case from MxCloudApp_RealLogsWithTrace.txt
// (two POSTs to the same endpoint in flight at once, lines 105699/105704).
console.log('\nREST & WS Extractor pairing');
require('../public/js/tools/ws-rest-extractor.js');
const wsreExtract = global.wsreExtractCalls;

const wsreLog = [
  // (1) Consume happy path — anchor gives corrId + microflow, timeout captured,
  // headers + JSON bodies parsed, duration from the request→response delta.
  '2026-07-17T12:00:00.000000 ' + P + TR + 'MicroflowEngine: [900-1] Executing activity: {"current_activity":{"caption":"Call REST (POST)","type":"CallRest"},"name":"Mod.SendData","type":"Microflow"}',
  '2026-07-17T12:00:00.001000 ' + P + TR + 'REST Consume: Creating http client for api.example.com with timeout = 10s',
  '2026-07-17T12:00:00.001500 ' + P + '  DEBUG - REST Consume: Using a timeout of 10 seconds',
  '2026-07-17T12:00:00.002000 ' + P + TR + 'REST Consume: Request content for POST request to https://api.example.com/rest/send/v1/data HTTP/1.1',
  'Content-Type: application/json',
  'Authorization: (omitted)',
  '{"RequestID":1,"Code":"A"}',
  '2026-07-17T12:00:00.502000 ' + P + TR + 'REST Consume: Response content for POST request to https://api.example.com/rest/send/v1/data',
  'HTTP/1.1 200 OK',
  'Content-Type: application/json;charset=utf-8',
  '{"ok":true}',

  // (2) REAL interleave case — two calls to the SAME method+URL in flight at once
  // (each with its own CallRest anchor), then both responses. FIFO must pair
  // req1→resp1 / req2→resp2 and BOTH calls must carry the uncertainty flag.
  '2026-07-17T12:01:00.000000 ' + P + TR + 'MicroflowEngine: [11111111-1111-4111-8111-111111111111] Executing activity: {"current_activity":{"caption":"Call REST (POST)","type":"CallRest"},"name":"Shipping.SendShipment","type":"Microflow"}',
  '2026-07-17T12:01:00.004000 ' + P + TR + 'MicroflowEngine: [22222222-2222-4222-8222-222222222222] Executing activity: {"current_activity":{"caption":"Call REST (POST)","type":"CallRest"},"name":"Shipping.SendShipment","type":"Microflow"}',
  '2026-07-17T12:01:00.006000 ' + P + TR + 'REST Consume: Request content for POST request to https://api.example.com/rest/ship/v1/shipment HTTP/1.1',
  'Content-Type: application/json',
  '{"shipment":1}',
  '2026-07-17T12:01:00.007000 ' + P + TR + 'REST Consume: Request content for POST request to https://api.example.com/rest/ship/v1/shipment HTTP/1.1',
  'Content-Type: application/json',
  '{"shipment":2}',
  '2026-07-17T12:01:01.148000 ' + P + TR + 'REST Consume: Response content for POST request to https://api.example.com/rest/ship/v1/shipment',
  'HTTP/1.1 200 OK',
  '{"received":1}',
  '2026-07-17T12:01:01.149000 ' + P + TR + 'REST Consume: Response content for POST request to https://api.example.com/rest/ship/v1/shipment',
  'HTTP/1.1 500 Internal Server Error',
  '{"received":2}',

  // (3) Consume without a response (client timeout suspect — 10s timeout known)
  '2026-07-17T12:02:00.000000 ' + P + TR + 'REST Consume: Creating http client for dead.example.com with timeout = 10s',
  '2026-07-17T12:02:00.001000 ' + P + TR + 'REST Consume: Request content for GET request to https://dead.example.com/rest/ping HTTP/1.1',
  'Accept: application/json',

  // (4) SOAP consume (WebServices) — SOAPAction header, XML bodies, own FIFO key
  '2026-07-17T12:03:00.000000 ' + P + TR + 'MicroflowEngine: [900-2] Executing activity: {"current_activity":{"caption":"Call web service \'getHeader\'","type":"CallWebservice"},"name":"Integration.GetInvoiceData","type":"Microflow"}',
  '2026-07-17T12:03:00.050000 ' + P + TR + 'WebServices: Created soap request:',
  '<soapenv:Envelope><soapenv:Body><ns1:HeaderRequest><compCode>C001</compCode></ns1:HeaderRequest></soapenv:Body></soapenv:Envelope>',
  '2026-07-17T12:03:00.060000 ' + P + TR + 'WebServices: Creating http client for soap.example.com with timeout = 10s',
  '2026-07-17T12:03:00.100000 ' + P + TR + 'WebServices: Request content for POST request to https://soap.example.com/Invoices/InvoiceService HTTP/1.1',
  'SOAPAction: "urn:getHeader"',
  'Content-Type: text/xml; charset=UTF-8',
  '<soapenv:Envelope><soapenv:Body><ns1:HeaderRequest><compCode>C001</compCode></ns1:HeaderRequest></soapenv:Body></soapenv:Envelope>',
  '2026-07-17T12:03:00.433000 ' + P + TR + 'WebServices: Response content for POST request to https://soap.example.com/Invoices/InvoiceService',
  'HTTP/1.1 200 OK',
  'content-type: text/xml; charset=utf-8',
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<soapenv:Envelope><soapenv:Body><HeaderResponse/></soapenv:Body></soapenv:Envelope>',

  // (5) REST Publish matched operation — routing noise must be ignored, operation
  // captured, response 200 with body, duration = incoming→outgoing delta
  '2026-07-17T12:04:00.000000 ' + P + TR + 'REST Publish: Incoming request from 127.0.0.1: POST http://app.example.com/rest/calculator/v1/httpRequest?request=42&cost=0',
  'Accept: application/json',
  'traceparent: 00-0123456789abcdef0123456789abcdef-0123456789abcdef-00',
  'Content-Length: 0',
  '2026-07-17T12:04:00.001000 ' + P + TR + 'REST Publish: Path \'calculator/v1/httpRequest\' did not match \'getquotation/quotation\', continuing...',
  '2026-07-17T12:04:00.002000 ' + P + TR + 'REST Publish: Executing operation POST rest/calculator/v1/httpRequest',
  '2026-07-17T12:04:00.003000 ' + P + TR + 'REST Publish: Query parameter \'request\' (microflow parameter \'request\') has value \'42\'',
  '2026-07-17T12:04:00.356000 ' + P + TR + 'REST Publish: Outgoing response:',
  'HTTP/1.1 200',
  'Cache-Control: no-store',
  'Total cost error - Please check the information',

  // (6) REST Publish unmatched → 404 close with reason
  '2026-07-17T12:05:00.000000 ' + P + TR + 'REST Publish: Incoming request from 127.0.0.1: GET http://app.example.com/rest/default/V1/guest-carts',
  'Accept: */*',
  '2026-07-17T12:05:00.002000 ' + P + '  DEBUG - REST Publish: Responding with 404 Not Found, because no operation matches http://app.example.com/rest/default/V1/guest-carts',

  // (7) WS Publish (incoming SOAP) — service name, per-record headers, request data
  // continuation, chunked response, Finished closes the call
  '2026-07-17T12:06:00.000000 ' + P + '  DEBUG - WebServices: Incoming web service request from 127.0.0.1 for service \'AppUser_Create_Update\'',
  '2026-07-17T12:06:00.000500 ' + P + TR + 'WebServices: Incoming web service request data: ',
  '<soapenv:Envelope><soapenv:Body><ns1:Operation><User><Name>x@example.com</Name></User></ns1:Operation></soapenv:Body></soapenv:Envelope>',
  '2026-07-17T12:06:00.001000 ' + P + TR + 'WebServices: Header soapaction: "http://www.example.com/Operation"',
  '2026-07-17T12:06:00.001500 ' + P + TR + 'WebServices: Header Content-Type: text/xml; charset=UTF-8',
  '2026-07-17T12:06:00.363000 ' + P + TR + 'WebServices: [Operation chunk: 1] <?xml version=\'1.0\' encoding=\'UTF-8\'?><soap:Envelope><soap:Body><tns:OperationResponse><Error>false</Error></tns:OperationResponse></soap:Body></soap:Envelope>',
  '2026-07-17T12:06:00.364000 ' + P + '  DEBUG - WebServices: Finished handling web service request for service \'AppUser_Create_Update\'',
  '2026-07-17T12:06:00.368000 ' + P + '  DEBUG - WebServices: Web service request from 127.0.0.1 finished'
].join('\n');

const wsreRecs = parser.parse(wsreLog).records;
const wsreOut = wsreExtract(wsreRecs);
const calls = wsreOut.calls;
eq('8 calls extracted', calls.length, 8);

// (1) Consume happy path
const c1 = calls.find(c => c.url && c.url.indexOf('/rest/send/v1/data') !== -1);
ok('consume call found', !!c1);
eq('consume node', c1.node, 'REST Consume');
eq('consume direction', c1.direction, 'out');
eq('consume method', c1.method, 'POST');
eq('consume status 200', c1.status, 200);
ok('consume duration 500 ms', Math.abs(c1.durationMs - 500) < 0.001, 'got ' + c1.durationMs);
eq('consume timeout captured', c1.timeoutSec, 10);
ok('consume request headers parsed', c1.requestHeaders.some(h => h.name === 'Content-Type' && h.value === 'application/json'), JSON.stringify(c1.requestHeaders));
ok('consume response headers parsed', c1.responseHeaders.some(h => h.name.toLowerCase() === 'content-type'), JSON.stringify(c1.responseHeaders));
eq('consume request body', c1.requestBody, '{"RequestID":1,"Code":"A"}');
eq('consume response body', c1.responseBody, '{"ok":true}');
ok('consume not flagged uncertain', !c1.uncertain);
eq('anchor corrId attached', c1.corrId, '900-1');
eq('anchor microflow attached', c1.microflow, 'Mod.SendData');

// (2) Interleave: FIFO per (method+URL) + uncertainty flag on both
const ship = calls.filter(c => c.url && c.url.indexOf('/rest/ship/v1/shipment') !== -1);
eq('two interleaved calls extracted', ship.length, 2);
eq('FIFO: first request gets first response', ship[0].responseBody, '{"received":1}');
eq('FIFO: second request gets second response', ship[1].responseBody, '{"received":2}');
eq('FIFO: first status 200', ship[0].status, 200);
eq('FIFO: second status 500', ship[1].status, 500);
ok('both interleaved calls flagged uncertain', ship[0].uncertain && ship[1].uncertain);
eq('interleave: first anchor corrId', ship[0].corrId, '11111111-1111-4111-8111-111111111111');
eq('interleave: second anchor corrId', ship[1].corrId, '22222222-2222-4222-8222-222222222222');
ok('durations from own pair (1142/1142 ms)', Math.abs(ship[0].durationMs - 1142) < 0.001 && Math.abs(ship[1].durationMs - 1142) < 0.001,
  ship[0].durationMs + '/' + ship[1].durationMs);

// (3) Unanswered request → no response, timeout suspect
const dead = calls.find(c => c.url && c.url.indexOf('dead.example.com') !== -1);
ok('unanswered call kept', !!dead && dead.status === null);
ok('unanswered call has no duration', dead.durationMs === null);
ok('unanswered call flagged as timeout suspect', dead.timeoutSuspect === true);

// (4) SOAP consume
const soap = calls.find(c => c.node === 'WebServices' && c.direction === 'out');
ok('SOAP consume found', !!soap);
eq('SOAP consume kind', soap.kind, 'soap');
eq('SOAP status 200', soap.status, 200);
ok('SOAP duration 333 ms', Math.abs(soap.durationMs - 333) < 0.001, 'got ' + soap.durationMs);
ok('SOAPAction header kept', soap.requestHeaders.some(h => h.name === 'SOAPAction'));
ok('SOAP request body is the envelope', soap.requestBody.indexOf('<soapenv:Envelope>') === 0);
ok('SOAP response body includes xml prolog line', soap.responseBody.indexOf('<?xml') === 0 && soap.responseBody.indexOf('HeaderResponse') !== -1);
eq('CallWebservice anchor corrId', soap.corrId, '900-2');
eq('CallWebservice anchor microflow', soap.microflow, 'Integration.GetInvoiceData');

// (5) REST Publish matched
const pub = calls.find(c => c.node === 'REST Publish' && c.status === 200);
ok('publish call found', !!pub);
eq('publish direction', pub.direction, 'in');
eq('publish method', pub.method, 'POST');
eq('publish operation captured', pub.operation, 'rest/calculator/v1/httpRequest');
ok('publish routing noise not in headers', !pub.requestHeaders.some(h => /did not match/.test(h.value)));
ok('publish request headers parsed', pub.requestHeaders.some(h => h.name === 'traceparent'));
eq('publish response body', pub.responseBody, 'Total cost error - Please check the information');
ok('publish duration 356 ms', Math.abs(pub.durationMs - 356) < 0.001, 'got ' + pub.durationMs);

// (6) REST Publish 404
const pub404 = calls.find(c => c.node === 'REST Publish' && c.status === 404);
ok('404 publish call found', !!pub404);
eq('404 status text', pub404.statusText, 'Not Found');
ok('404 reason kept', /no operation matches/.test(pub404.responseBody), JSON.stringify(pub404.responseBody));

// (7) WS Publish (incoming SOAP)
const wsIn = calls.find(c => c.node === 'WebServices' && c.direction === 'in');
ok('WS publish call found', !!wsIn);
eq('WS publish service', wsIn.service, 'AppUser_Create_Update');
ok('WS publish request body captured', wsIn.requestBody.indexOf('<soapenv:Envelope>') === 0);
ok('WS publish per-record headers collected', wsIn.requestHeaders.some(h => h.name === 'soapaction'));
ok('WS publish chunked response captured', wsIn.responseBody.indexOf('OperationResponse') !== -1);
eq('WS publish operation from chunk marker', wsIn.operation, 'Operation');
ok('WS publish duration 364 ms', Math.abs(wsIn.durationMs - 364) < 0.001, 'got ' + wsIn.durationMs);

// Stats
ok('stats: total matches', wsreOut.stats.total === 8);
eq('stats: uncertain count', wsreOut.stats.uncertain, 2);
eq('stats: unanswered count', wsreOut.stats.unanswered, 1);

// ── 9.8: per-endpoint "Total Transferred" (wsreEndpointTotals) ───────────────
// Byte size uses .length as a Node fallback (no Blob global) — fine for these
// ASCII fixtures where UTF-8 byte count equals character count.
console.log('\nWSRE — per-endpoint transferred bytes');
const wsreEndpointTotals = global.wsreEndpointTotals;
const wsreEndpointFn = global.wsreEndpoint;
const shipmentCalls = calls.filter(c => wsreEndpointFn(c) === 'https://api.example.com/rest/ship/v1/shipment');
eq('endpoint totals: two calls share the shipment endpoint', shipmentCalls.length, 2);
const totals = wsreEndpointTotals(calls);
const shipmentTotal = totals.get('https://api.example.com/rest/ship/v1/shipment');
ok('endpoint totals: shipment entry present', !!shipmentTotal);
eq('endpoint totals: call count aggregated per endpoint', shipmentTotal.count, 2);
const expectedShipmentBytes = shipmentCalls.reduce((sum, c) => sum + (c.requestBody || '').length + (c.responseBody || '').length, 0);
eq('endpoint totals: bytes summed across calls to the same endpoint', shipmentTotal.bytes, expectedShipmentBytes);
ok('endpoint totals: an endpoint with a single call is not conflated with others',
  totals.get('https://api.example.com/rest/send/v1/data').count === 1);

// ── "By endpoint" aggregate (wave 16) ────────────────────────────────────────
// An integration incident is "endpoint X fires 300× per page open", not
// "call #4172 took 900 ms". Same contract as the Query Extractor's statement
// view: totals are summed only over the calls the log actually timed, and an
// endpoint with no paired response reports null rather than 0 ms.
console.log('\nWSRE — by endpoint');
const wsreAgg = global.wsreAggregateByEndpoint;
const eps = wsreAgg(calls);
const epBy = {};
eps.forEach(function (g) { epBy[g.endpoint] = g; });

const epShip = epBy['https://api.example.com/rest/ship/v1/shipment'];
ok('by endpoint: the two shipment calls fold into one row', !!epShip);
eq('by endpoint: call count', epShip.count, 2);
eq('by endpoint: both calls were timed', epShip.timedCount, 2);
eq('by endpoint: the 500 response is counted as an error', epShip.errors, 1);
ok('by endpoint: total is the sum of both durations',
  Math.abs(epShip.sumMs - (ship[0].durationMs + ship[1].durationMs)) < 0.001, epShip.sumMs);
ok('by endpoint: average is the total over the timed calls',
  Math.abs(epShip.avgMs - epShip.sumMs / 2) < 0.001, epShip.avgMs);
eq('by endpoint: max is the slowest single call', epShip.maxMs, Math.max(ship[0].durationMs, ship[1].durationMs));
eq('by endpoint: uncertain pairings are carried through', epShip.uncertain, 2);

const epDead = epBy['https://dead.example.com/rest/ping'];
ok('by endpoint: the unanswered call still gets a row', !!epDead);
eq('by endpoint: it is counted as having no response', epDead.unanswered, 1);
eq('by endpoint: an endpoint the log never timed reports null total, not zero', epDead.sumMs, null);
eq('by endpoint: ...and null average', epDead.avgMs, null);
eq('by endpoint: ...and is still represented by its own call', epDead.worst.url, 'https://dead.example.com/rest/ping');

eq('by endpoint: every call lands in exactly one group',
  eps.reduce(function (n, g) { return n + g.count; }, 0), calls.length);
ok('by endpoint: default order is total time first',
  eps[0].sumMs === null || eps.every(function (g) { return g.sumMs === null || g.sumMs <= eps[0].sumMs; }),
  JSON.stringify(eps.map(function (g) { return g.sumMs; })));
eq('by endpoint: empty input yields no groups', wsreAgg([]).length, 0);
eq('endpoint totals: empty call list yields an empty map', wsreEndpointTotals([]).size, 0);

// Reference: the same real trace log used by MFT/LQE reference tests (local only)
if (fs.existsSync(refTrace)) {
  const text = fs.readFileSync(refTrace, 'utf8');
  const recs3 = parser.parse(text).records;
  const t0 = Date.now();
  const out = wsreExtract(recs3);
  const ms = Date.now() - t0;
  eq('reference trace: 31 calls', out.calls.length, 31);
  eq('reference trace: 11 REST Consume', out.calls.filter(c => c.node === 'REST Consume').length, 11);
  eq('reference trace: 4 REST Publish', out.calls.filter(c => c.node === 'REST Publish').length, 4);
  eq('reference trace: 6 SOAP consume', out.calls.filter(c => c.node === 'WebServices' && c.direction === 'out').length, 6);
  eq('reference trace: 10 SOAP publish', out.calls.filter(c => c.node === 'WebServices' && c.direction === 'in').length, 10);
  // Two REAL overlaps exist in this file: the interleaved shipment POST pair
  // (REST Consume) and two concurrent AppUser_Create_Update WS publish requests.
  const uncertain = out.calls.filter(c => c.uncertain);
  eq('reference trace: real interleaves flagged (4 uncertain)', uncertain.length, 4);
  eq('reference trace: interleaved consume pair is the shipment POST',
    uncertain.filter(c => /myorderintegration\/v1\/shipment$/.test(c.url)).length, 2);
  eq('reference trace: overlapping WS publish pair flagged',
    uncertain.filter(c => c.service === 'AppUser_Create_Update').length, 2);
  const withAnchor = out.calls.filter(c => c.corrId).length;
  ok('reference trace: anchors attached to consume calls (>= 15)', withAnchor >= 15, 'got ' + withAnchor);
  const answered = out.calls.filter(c => c.direction === 'out' && c.status !== null).length;
  eq('reference trace: every outgoing call got its response', answered, 17);
  console.log('    (' + (text.length / (1024 * 1024)).toFixed(0) + ' MB → ' + out.calls.length + ' calls in ' + ms + ' ms)');
} else {
  console.log('  – reference trace log absent, skipped (PII: never committed)');
}

// ── Log Insights aggregation (public/js/tools/log-viewer.js) ─────────────────
// log-viewer.js is imported by core.js as an ES module (it carries `export
// function init()`), so unlike the other tools it can't be require()d as-is.
// Strip the `export ` keyword and compile the rest in a CommonJS wrapper — the
// pure logExtractInsights + helpers attach to window (pointed at global above).
// The extractor honors the data-driven rule: only categories that occur produce
// a card, and a clean INFO-level log yields zero categories.
console.log('\nLog Insights aggregation');
const lvPath = path.join(__dirname, '..', 'public', 'js', 'tools', 'log-viewer.js');
const lvSrc = fs.readFileSync(lvPath, 'utf8').replace(/^export\s+/gm, '');
const NodeModule = require('module');
const lvModule = new NodeModule(lvPath, module);
lvModule.filename = lvPath;
lvModule.paths = NodeModule._nodeModulePaths(path.dirname(lvPath));
lvModule._compile(lvSrc, lvPath);
const logInsights = global.logExtractInsights;

const insLog = [
  // Access denied — same microflow denied to two users, a third microflow to one
  '2026-07-18T09:00:00.000000 ' + P + '  WARNING - WebUI: User \'a@ex.com\' attempted to execute runtime operation \'OP1\' (microflow call \'Mod.ACT_Secret\') but does not have the required permission.',
  '2026-07-18T09:00:01.000000 ' + P + '  WARNING - WebUI: User \'b@ex.com\' attempted to execute runtime operation \'OP1\' (microflow call \'Mod.ACT_Secret\') but does not have the required permission.',
  '2026-07-18T09:00:02.000000 ' + P + '  WARNING - WebUI: User \'a@ex.com\' attempted to execute runtime operation \'OP9\' (microflow call \'Mod.ACT_Other\') but does not have the required permission.',
  // Missing parameters (WebUI, different problem)
  '2026-07-18T09:00:03.000000 ' + P + '  WARNING - WebUI: The runtime operation \'OP2\' is missing parameters: [CurrentObject]. This might lead to an unresolvable XPath.',
  // Session state bloat — two requests, peak 450
  '2026-07-18T09:00:04.000000 ' + P + '  WARNING - RequestStatistics: Request state size of 315 objects exceeds the threshold of 300 objects.',
  '2026-07-18T09:00:05.000000 ' + P + '  WARNING - RequestStatistics: Request state size of 450 objects exceeds the threshold of 300 objects.',
  // TaskQueue retry loop — Sync.UPD_UserData fails 6× from one queue, plus one other task
  '2026-07-18T09:00:06.000000 ' + P + '   ERROR - TaskQueue: Failed to execute task \'Sync.UPD_UserData(Account=X@1)\' from task queue \'Queues.Schedule\'.',
  '2026-07-18T09:00:07.000000 ' + P + '   ERROR - TaskQueue: Failed to execute task \'Sync.UPD_UserData(Account=X@1)\' from task queue \'Queues.Schedule\'.',
  '2026-07-18T09:00:08.000000 ' + P + '   ERROR - TaskQueue: Failed to execute task \'Sync.UPD_UserData(Account=X@1)\' from task queue \'Queues.Schedule\'.',
  '2026-07-18T09:00:09.000000 ' + P + '   ERROR - TaskQueue: Failed to execute task \'Sync.UPD_UserData(Account=X@1)\' from task queue \'Queues.Schedule\'.',
  '2026-07-18T09:00:10.000000 ' + P + '   ERROR - TaskQueue: Failed to execute task \'Sync.UPD_UserData(Account=X@1)\' from task queue \'Queues.Schedule\'.',
  '2026-07-18T09:00:11.000000 ' + P + '   ERROR - TaskQueue: Failed to execute task \'Sync.UPD_UserData(Account=X@1)\' from task queue \'Queues.Schedule\'.',
  '2026-07-18T09:00:12.000000 ' + P + '   ERROR - TaskQueue: Failed to execute task \'Parking.SmsNotification(Id=9)\' from task queue \'Queues.Sms\'.',
  // Generic per-node error hotspot (SAML_SSO)
  '2026-07-18T09:00:13.000000 ' + P + '   ERROR - SAML_SSO: null',
  '2026-07-18T09:00:14.000000 ' + P + '   ERROR - SAML_SSO: null',
  '2026-07-18T09:00:15.000000 ' + P + '   ERROR - SAML_SSO: null',
  // Below-threshold warnings (Core ×2) must NOT surface as a hotspot by default
  '2026-07-18T09:00:16.000000 ' + P + '  WARNING - Core: minor thing happened',
  '2026-07-18T09:00:17.000000 ' + P + '  WARNING - Core: minor thing happened again',
  // Noise that must be ignored entirely
  '2026-07-18T09:00:18.000000 ' + P + '    INFO - Core: business as usual',
  '2026-07-18T09:00:19.000000 ' + P + '   DEBUG - MicroflowEngine: [1-1] Starting execution of microflow \'Mod.Flow\''
].join('\n');

const insRecs = parser.parse(insLog).records;
const ins = logInsights(insRecs);
const catBy = {};
ins.categories.forEach(function (c) { catBy[c.key] = c; });

eq('insights: stats count errors', ins.stats.errors, 10);
// 3 perm-denied + 1 missing-params + 2 session-bloat + 2 sub-threshold Core = 8
eq('insights: stats count warnings', ins.stats.warnings, 8);

// Access denied
ok('insights: perm-denied category present', !!catBy['perm-denied']);
eq('perm-denied: total count', catBy['perm-denied'].count, 3);
eq('perm-denied: 2 microflows in breakdown', catBy['perm-denied'].items.length, 2);
eq('perm-denied: top microflow is ACT_Secret ×2', catBy['perm-denied'].items[0].label, 'Mod.ACT_Secret');
eq('perm-denied: top microflow count', catBy['perm-denied'].items[0].count, 2);
ok('perm-denied: subtitle names 2 users', /2 user/.test(catBy['perm-denied'].subtitle), catBy['perm-denied'].subtitle);
eq('perm-denied: item filter searches microflow', catBy['perm-denied'].items[0].filter.search, 'Mod.ACT_Secret');

// Missing params is a distinct category (not folded into perm-denied)
ok('insights: missing-params category present', !!catBy['missing-params']);
eq('missing-params: count', catBy['missing-params'].count, 1);

// Session bloat — peak size reported
ok('insights: session-bloat category present', !!catBy['session-bloat']);
eq('session-bloat: count', catBy['session-bloat'].count, 2);
ok('session-bloat: subtitle reports peak 450', /peak 450/.test(catBy['session-bloat'].subtitle), catBy['session-bloat'].subtitle);

// TaskQueue failures — retry loop surfaced
ok('insights: taskqueue-fail category present', !!catBy['taskqueue-fail']);
eq('taskqueue-fail: total failures', catBy['taskqueue-fail'].count, 7);
eq('taskqueue-fail: severity error', catBy['taskqueue-fail'].severity, 'error');
ok('taskqueue-fail: retry loop noted in subtitle', /retry-loop/.test(catBy['taskqueue-fail'].subtitle), catBy['taskqueue-fail'].subtitle);
eq('taskqueue-fail: top task is Sync.UPD_UserData', catBy['taskqueue-fail'].items[0].filter.search, 'Sync.UPD_UserData');
eq('taskqueue-fail: top task count', catBy['taskqueue-fail'].items[0].count, 6);

// Generic per-node hotspot
ok('insights: SAML_SSO error hotspot present', !!catBy['node-error-SAML_SSO']);
eq('SAML_SSO hotspot count', catBy['node-error-SAML_SSO'].count, 3);

// Below-threshold Core warnings must not produce a card by default...
ok('insights: sub-threshold Core warnings suppressed', !catBy['node-warning-Core']);
// ...but a lower threshold surfaces them (data-driven knob)
const insLow = logInsights(insRecs, { warnHotspotMin: 1 });
ok('insights: Core warnings appear at warnHotspotMin=1',
  insLow.categories.some(function (c) { return c.key === 'node-warning-Core' && c.count === 2; }));

// Sorting: error categories rank before warning categories
const firstWarnIdx = ins.categories.findIndex(function (c) { return c.severity === 'warning'; });
const lastErrIdx = ins.categories.map(function (c) { return c.severity; }).lastIndexOf('error');
ok('insights: all error cards sort before warning cards', lastErrIdx < firstWarnIdx, lastErrIdx + '/' + firstWarnIdx);

// ── Slow-query warnings + verbose nodes (wave 15) ────────────────────────────
// Two categories derived from data the tool already had. Their own fixture, so
// the counts asserted above stay untouched.
const insLog2 = [
  // Slow-query warnings: two executions of one statement (differing only in the
  // bound id, so they must group) plus a second statement.
  '2026-07-19T09:00:00.000000 ' + P + '  WARNING - ConnectionBus_Queries: Query executed in 4 seconds and 200 milliseconds: SELECT "sales$order"."id" FROM "sales$order" WHERE "id" = 42',
  '2026-07-19T09:00:01.000000 ' + P + '  WARNING - ConnectionBus_Queries: Query executed in 1100 milliseconds: SELECT "sales$order"."id" FROM "sales$order" WHERE "id" = 77',
  '2026-07-19T09:00:02.000000 ' + P + '  WARNING - ConnectionBus_Queries: Query executed in 900 milliseconds: SELECT "cust"."name" FROM "cust"',
  // A WARNING from the same node that is NOT a slow query must stay a warning,
  // not be swallowed by the slow-query card.
  '2026-07-19T09:00:03.000000 ' + P + '  WARNING - ConnectionBus_Queries: Connection pool is nearly exhausted'
]
  // A node left at TRACE: 30 entries, over the 25-entry floor.
  .concat(Array.from({ length: 30 }, (_, i) =>
    '2026-07-19T09:01:' + String(i % 60).padStart(2, '0') + '.000000 ' + P + '  TRACE - ConnectionBus_Retrieve: SQL@x' + i + '(T1-C1): SELECT 1'))
  // Incidental debug logging: 3 entries, below the floor — must not surface.
  .concat([
    '2026-07-19T09:02:00.000000 ' + P + '   DEBUG - Core: tick',
    '2026-07-19T09:02:01.000000 ' + P + '   DEBUG - Core: tick',
    '2026-07-19T09:02:02.000000 ' + P + '   DEBUG - Core: tick'
  ]).join('\n');

const ins2 = logInsights(parser.parse(insLog2).records);
const catBy2 = {};
ins2.categories.forEach(function (c) { catBy2[c.key] = c; });

ok('insights: slow-queries category present', !!catBy2['slow-queries']);
eq('slow-queries: counts every warning', catBy2['slow-queries'].count, 3);
eq('slow-queries: severity warning', catBy2['slow-queries'].severity, 'warning');
eq('slow-queries: two distinct statements', catBy2['slow-queries'].items.length, 2);
eq('slow-queries: the repeated statement ranks first', catBy2['slow-queries'].items[0].count, 2);
ok('slow-queries: worst duration reported in seconds', /worst 4\.2 s/.test(catBy2['slow-queries'].subtitle), catBy2['slow-queries'].subtitle);
// The filter has to match every execution the card counted, not just the first one
// logged, so it carries the statement with its bound values left out. That the click
// shows as many rows as the card says is checked in the browser test.
eq('slow-queries: the filter names the statement, not one execution',
  catBy2['slow-queries'].items[0].filter.mech, 'slow-query:SELECT "sales$order"."id" FROM "sales$order" WHERE "id" = ?');
eq('slow-queries: offers the Query Extractor cross-link', catBy2['slow-queries'].crossLink, 'log-query-extractor');

// The unrelated warning from the same node must survive as a generic hotspot —
// proving the slow-query card consumed only its own entries.
const ins2Low = logInsights(parser.parse(insLog2).records, { warnHotspotMin: 1 });
const genericCbq = ins2Low.categories.find(function (c) { return c.key === 'node-warning-ConnectionBus_Queries'; });
ok('slow-queries: the non-slow warning is left for the generic hotspot', !!genericCbq);
eq('slow-queries: exactly one warning left unconsumed', genericCbq && genericCbq.count, 1);

ok('insights: verbose-nodes category present', !!catBy2['verbose-nodes']);
eq('verbose-nodes: severity info (a fact, not a problem)', catBy2['verbose-nodes'].severity, 'info');
eq('verbose-nodes: counts only the nodes over the floor', catBy2['verbose-nodes'].count, 30);
eq('verbose-nodes: one qualifying node', catBy2['verbose-nodes'].items.length, 1);
ok('verbose-nodes: names the node and its share',
  /^ConnectionBus_Retrieve\b.*% of the log$/.test(catBy2['verbose-nodes'].items[0].label),
  catBy2['verbose-nodes'].items[0].label);
eq('verbose-nodes: breakdown filters to TRACE/DEBUG of that node', catBy2['verbose-nodes'].items[0].filter.levels, 'TRACE,DEBUG');
ok('verbose-nodes: incidental DEBUG stays below the floor',
  !catBy2['verbose-nodes'].items.some(function (it) { return /^Core\b/.test(it.label); }));

// ...and the floor is a knob, like warnHotspotMin
const ins2Verbose = logInsights(parser.parse(insLog2).records, { verboseMin: 1 });
const vb = ins2Verbose.categories.find(function (c) { return c.key === 'verbose-nodes'; });
eq('verbose-nodes: Core appears at verboseMin=1', vb.items.length, 2);
eq('verbose-nodes: count follows the lowered floor', vb.count, 33);

// Observations sort after problems, however many entries they count
eq('insights: the info card sorts last', ins2.categories[ins2.categories.length - 1].key, 'verbose-nodes');

// Data-driven rule: a clean INFO-level log yields no categories at all
const cleanLog = [
  '2026-07-18T10:00:00.000000 ' + P + '    INFO - Core: started',
  '2026-07-18T10:00:01.000000 ' + P + '    INFO - Jetty: listening',
  '2026-07-18T10:00:02.000000 ' + P + '   DEBUG - Core: tick'
].join('\n');
const cleanIns = logInsights(parser.parse(cleanLog).records);
eq('insights: clean INFO log → zero categories', cleanIns.categories.length, 0);
eq('insights: empty input → zero categories', logInsights([]).categories.length, 0);

// Reference: real INFO-level production log (local only, PII — never committed).
// This is the 14.07 log from the SE/Log-Insights analysis: it carries a genuine
// UPD_UserData retry loop, permission denials and request-state bloat.
const refInfo = localAsset(['FilesForTest'], /^logs_[0-9a-f-]{36}_2026-07-14\.txt$/);
if (fs.existsSync(refInfo)) {
  const text = fs.readFileSync(refInfo, 'utf8');
  const recs4 = parser.parse(text).records;
  const t0 = Date.now();
  const out = logInsights(recs4);
  const ms = Date.now() - t0;
  const by = {};
  out.categories.forEach(function (c) { by[c.key] = c; });
  eq('reference INFO: TaskQueue failures = 118', by['taskqueue-fail'] && by['taskqueue-fail'].count, 118);
  ok('reference INFO: UPD_UserData is the top failing task', /\.UPD_UserData$/.test(by['taskqueue-fail'].items[0].filter.search));
  eq('reference INFO: UPD_UserData failed 103×', by['taskqueue-fail'].items[0].count, 103);
  eq('reference INFO: permission denials = 14', by['perm-denied'] && by['perm-denied'].count, 14);
  eq('reference INFO: session-state bloat warnings = 5', by['session-bloat'] && by['session-bloat'].count, 5);
  eq('reference INFO: SAML_SSO error hotspot = 266', by['node-error-SAML_SSO'] && by['node-error-SAML_SSO'].count, 266);
  console.log('    (' + (text.length / (1024 * 1024)).toFixed(0) + ' MB → ' + out.stats.records + ' records, ' + out.categories.length + ' categories in ' + ms + ' ms)');
} else {
  console.log('  – reference INFO log absent, skipped (PII: never committed)');
}

// ── Correlation ID ranking (public/js/tools/log-viewer.js) ───────────────────
// logExtractCorrelations turns the loaded records into the discoverable ID list
// the Correlation Flow tab ranks. The trap it exists to avoid: a bare UUID match
// on the raw line, which on any log carrying SAML assertions picks up Azure
// tenant/object identifiers that are not correlation IDs at all.
console.log('\nCorrelation ID ranking');
const logCorr = global.logExtractCorrelations;

const corrLog = [
  // Client request (epochMs-counter) — microflow + the queries it triggered
  '2026-07-18T09:00:00.000000 ' + P + '   DEBUG - MicroflowEngine: [1784273164806-115] Starting execution of microflow \'Mod.ACT_Save\'',
  '2026-07-18T09:00:00.200000 ' + P + '   TRACE - OQL: [1784273164806-115] SELECT 1 FROM x',
  '2026-07-18T09:00:00.400000 ' + P + '   TRACE - Plan: [1784273164806-115] plan detail',
  '2026-07-18T09:00:02.000000 ' + P + '   DEBUG - MicroflowEngine: [1784273164806-115] Finished execution of microflow \'Mod.ACT_Save\'',
  // Scheduled event (UUID) — fewer records but it failed
  '2026-07-18T09:00:03.000000 ' + P + '   DEBUG - MicroflowEngine: [c0058190-9090-449e-9dde-cb253bf9826a] Starting execution of microflow \'Queues.FinishedWithErrors\'',
  '2026-07-18T09:00:04.000000 ' + P + '   ERROR - MicroflowEngine: [c0058190-9090-449e-9dde-cb253bf9826a] boom',
  // A SAML claim line: three UUIDs on the record, none of them a correlation ID
  '2026-07-18T09:00:05.000000 ' + P + '    INFO - SAML_SSO: claim tenantid:16d89ce6-c8fe-4ff6-a7b1-a8d9984c05ea objectidentifier:78e3a0e7-2a79-4356-9916-bd3134973c40',
  '2026-07-18T09:00:06.000000 ' + P + '    INFO - Core: no id here at all'
].join('\n');

const lvCorr = logCorr(parser.parse(corrLog).records);
eq('corr: only the runtime\'s bracketed marker counts as an ID', lvCorr.groups.length, 2);
eq('corr: records carrying an ID are counted, the rest are not', lvCorr.withId, 6);
eq('corr: the failing ID ranks first even though it has fewer records', lvCorr.groups[0].id, 'c0058190-9090-449e-9dde-cb253bf9826a');
eq('corr: errors are counted per ID', lvCorr.groups[0].errors, 1);
eq('corr: the microflow name labels the ID', lvCorr.groups[0].flow, 'Queues.FinishedWithErrors');
eq('corr: a client request keeps its epochMs-counter shape verbatim', lvCorr.groups[1].id, '1784273164806-115');
eq('corr: every record under one ID is grouped', lvCorr.groups[1].count, 4);
eq('corr: span is measured first → last', lvCorr.groups[1].spanMs, 2000);
ok('corr: one ID stitches the microflow to the queries it triggered',
  ['MicroflowEngine', 'OQL', 'Plan'].every(function (n) { return lvCorr.groups[1].nodes.indexOf(n) !== -1; }));
ok('corr: a SAML claim UUID is never listed as a correlation ID',
  lvCorr.groups.every(function (g) { return g.id.indexOf('16d89ce6') === -1 && g.id.indexOf('78e3a0e7') === -1; }));

// A production log at INFO carries no correlation IDs at all — the tab has to be
// able to say so rather than render an empty list with no explanation.
const corrNone = logCorr(parser.parse([
  '2026-07-18T09:00:00.000000 ' + P + '    INFO - Core: business as usual',
  '2026-07-18T09:00:01.000000 ' + P + '   ERROR - SAML_SSO: null'
].join('\n')).records);
eq('corr: INFO-level log yields no IDs', corrNone.groups.length, 0);
eq('corr: …and reports how much was scanned so the empty state can explain itself', corrNone.scanned, 2);
eq('corr: nothing loaded is not an error', logCorr([]).groups.length, 0);

// Timestamps are not guaranteed monotonic (multi-file load), and a log with no
// parseable stamp must report no span rather than a fabricated 0 ms.
const corrUnordered = logCorr([
  { ts: '2026-07-18T09:00:09.000000', level: 'INFO', node: 'A', msg: '[req-9001] late' },
  { ts: '2026-07-18T09:00:01.000000', level: 'INFO', node: 'A', msg: '[req-9001] early' }
]);
eq('corr: span is min→max, not first→last in file order', corrUnordered.groups[0].spanMs, 8000);
eq('corr: firstTs follows the earliest stamp, not the first row', corrUnordered.groups[0].firstTs, '2026-07-18T09:00:01.000000');
eq('corr: a group with no parseable timestamp reports no span at all',
  logCorr([{ ts: '', level: 'INFO', node: 'A', msg: '[req-9002] a' }, { ts: '', level: 'INFO', node: 'A', msg: '[req-9002] b' }]).groups[0].spanMs, null);

// ── Gantt time axis (public/js/tools/log-viewer.js) ──────────────────────────
// logGanttAxis resolves entries onto one monotonic epoch axis. It used to anchor
// every entry to a fixed 1970-01-01 from an HH:MM:SS match, which threw the date
// away: a log crossing midnight sorted backwards and the chart bailed out with
// "logs have same timestamp". Three timestamp shapes have to keep working.
console.log('\nGantt time axis');
const ganttAxis = global.logGanttAxis;

const isoAxis = ganttAxis([
  { ts: '2026-07-18T23:59:59.000000' },
  { ts: '2026-07-19T00:00:01.000000' }
]);
ok('gantt: full ISO log crossing midnight moves forward, not backwards',
  isoAxis[1].ms - isoAxis[0].ms === 2000);

const csvAxis = ganttAxis([
  { ts: '18/07/2026 23:59:59' },
  { ts: '19/07/2026 00:00:04' }
]);
ok('gantt: Studio Pro CSV export resolves through mtTsToMs',
  csvAxis.length === 2 && csvAxis[1].ms - csvAxis[0].ms === 5000);

// LOG_PAT_TIME produces date-less stamps; they must still plot, and must carry a
// day offset forward when the clock wraps instead of jumping back 24 hours.
const timeOnlyAxis = ganttAxis([
  { ts: '23:59:58' },
  { ts: '23:59:59' },
  { ts: '00:00:02' }
]);
eq('gantt: time-only log still plots every entry', timeOnlyAxis.length, 3);
ok('gantt: time-only log crossing midnight stays monotonic',
  timeOnlyAxis[2].ms - timeOnlyAxis[1].ms === 3000);

eq('gantt: unparseable stamps are dropped rather than plotted at zero',
  ganttAxis([{ ts: 'not a time' }, { ts: '' }]).length, 0);

// ── Timeline axis (public/js/tools/log-viewer.js) ────────────────────────────
// logAssignMs writes e.ms once per loaded log and is now the single time source
// behind the timeline chart, its drag-selected range and the Gantt. Three things
// must hold: it mutates in place (the chart buckets the very objects the stream
// renders), an unreadable stamp becomes NaN rather than 0 (so it can be excluded
// and disclosed instead of piling up at the start of the axis), and the day carry
// still runs across the list for date-less logs.
console.log('\nTimeline axis');
const assignMs = global.logAssignMs;

const inPlace = [{ ts: '2026-07-18T09:00:00.000000' }, { ts: '2026-07-18T09:00:02.000000' }];
assignMs(inPlace);
ok('timeline: ms is written onto the entries themselves, not onto copies',
  inPlace[0].ms > 0 && inPlace[1].ms - inPlace[0].ms === 2000);

const withGaps = [{ ts: '2026-07-18T09:00:00.000000' }, { ts: 'no stamp at all' }, { ts: '2026-07-18T09:00:05.000000' }];
assignMs(withGaps);
ok('timeline: an unreadable stamp becomes NaN, never 0', Number.isNaN(withGaps[1].ms));
ok('timeline: …and its neighbours are unaffected', withGaps[2].ms - withGaps[0].ms === 5000);

const wrap = [{ ts: '23:59:58' }, { ts: '00:00:01' }];
assignMs(wrap);
ok('timeline: a date-less log crossing midnight still moves forward',
  wrap[1].ms - wrap[0].ms === 3000);

// Re-running must be idempotent: logShowLoaded calls it after every parse, and a
// second file appended to an open log re-runs it over entries that already have ms.
const rerun = [{ ts: '2026-07-18T09:00:00.000000' }, { ts: '2026-07-18T09:00:07.000000' }];
assignMs(rerun);
const firstPass = rerun[0].ms;
assignMs(rerun);
ok('timeline: assigning twice yields the same axis', rerun[0].ms === firstPass && rerun[1].ms - rerun[0].ms === 7000);

// ── Level matrix pivot (public/js/tools/log-viewer.js) ───────────────────────
// logBuildLevelMatrix attaches to window (pointed at global above) when the
// log-viewer module was compiled for the Insights tests. It pivots parsed records
// by log node × severity, honoring the data-driven rule: only levels/nodes that
// occur produce columns/rows. Reuses the insLog distribution asserted above.
console.log('\nLevel matrix pivot');
const logMatrix = global.logBuildLevelMatrix;

const mtx = logMatrix(insRecs);
// Present levels only, in canonical order (no TRACE/CRITICAL in this fixture)
eq('matrix: levels present in canonical order', mtx.levels.join(','), 'DEBUG,INFO,WARN,ERROR');
eq('matrix: grand total = 20 records', mtx.grandTotal, 20);
eq('matrix: node count = 6', mtx.nodeCount, 6);
// Nodes rank by ERROR+CRITICAL volume, then total
eq('matrix: TaskQueue is the top (noisiest-error) node', mtx.nodes[0].node, 'TaskQueue');
eq('matrix: TaskQueue error count = 7', mtx.nodes[0].counts.ERROR, 7);
eq('matrix: SAML_SSO ranks second', mtx.nodes[1].node, 'SAML_SSO');
eq('matrix: SAML_SSO error count = 3', mtx.nodes[1].counts.ERROR, 3);
// Column (level) totals
eq('matrix: WARN column total = 8', mtx.levelTotals.WARN, 8);
eq('matrix: ERROR column total = 10', mtx.levelTotals.ERROR, 10);
eq('matrix: INFO column total = 1', mtx.levelTotals.INFO, 1);
eq('matrix: DEBUG column total = 1', mtx.levelTotals.DEBUG, 1);
// A pure INFO/WARN node keeps its own row and per-level split
const webui = mtx.nodes.find(function (n) { return n.node === 'WebUI'; });
eq('matrix: WebUI WARN count = 4', webui.counts.WARN, 4);
eq('matrix: WebUI has no ERROR bucket', webui.counts.ERROR, undefined);
eq('matrix: WebUI total = 4', webui.total, 4);

// Data-driven rule: empty input → no rows, no columns, nothing to pivot
const emptyMtx = logMatrix([]);
eq('matrix: empty input → 0 grand total', emptyMtx.grandTotal, 0);
eq('matrix: empty input → 0 nodes', emptyMtx.nodes.length, 0);
eq('matrix: empty input → 0 levels', emptyMtx.levels.length, 0);

// Clean INFO/DEBUG log → only those two columns appear
const cleanMtx = logMatrix(parser.parse(cleanLog).records);
eq('matrix: clean log levels = DEBUG,INFO only', cleanMtx.levels.join(','), 'DEBUG,INFO');
eq('matrix: clean log node count = 2', cleanMtx.nodeCount, 2);

// Level normalization + unknown-level rejection + node|logNode fallback
const rawMtx = logMatrix([
  { level: 'WARNING', logNode: 'A' },  // → WARN
  { level: 'FATAL', logNode: 'A' },    // → ERROR
  { level: 'INFO', node: 'B' },        // node (not logNode) still resolves
  { level: 'SOMETHINGWEIRD', logNode: 'C' } // unknown level dropped, node C never appears
]);
eq('matrix: normalized/known levels only → grand total 3', rawMtx.grandTotal, 3);
eq('matrix: unknown-level node C dropped → 2 nodes', rawMtx.nodeCount, 2);
eq('matrix: FATAL normalized into ERROR total', rawMtx.levelTotals.ERROR, 1);
eq('matrix: WARNING normalized into WARN total', rawMtx.levelTotals.WARN, 1);
eq('matrix: present levels canonical-ordered', rawMtx.levels.join(','), 'INFO,WARN,ERROR');
ok('matrix: node field resolves when logNode absent', !!rawMtx.nodes.find(function (n) { return n.node === 'B'; }));

// ── Mendix Error Decoder ruleset (public/js/tools/error-decoder.js) ──────────
// The decoder is a plain script attaching edxDecode to window/self (window is
// already pointed at the global above), so it require()s directly like MFT/WSRE.
// Contract: decode mechanisms only, always expose the matched pattern, and — the
// data-driven rule — return NO match rather than a guess for unknown input.
console.log('\nError Decoder ruleset');
require('../public/js/tools/error-decoder.js');
const edxDecode = global.edxDecode;

function edxIds(text) { return edxDecode(text).matches.map(function (m) { return m.id; }); }
function edxTop(text) { return edxDecode(text).matches[0]; }

// Data-driven rule: unknown / empty input yields zero cards, never a guess.
eq('errdec: empty input → no matches', edxDecode('').matches.length, 0);
eq('errdec: whitespace input → no matches', edxDecode('   \n  ').matches.length, 0);
eq('errdec: unrecognized text → no matches',
  edxDecode('Everything is fine, nothing to see here.').matches.length, 0);

// Each headline signature is recognized.
ok('errdec: unique constraint', edxIds('ERROR: duplicate key value violates unique constraint "account_email_key"').indexOf('pg-unique-violation') !== -1);
ok('errdec: not-null constraint', edxIds('null value in column "name" violates not-null constraint').indexOf('pg-notnull-violation') !== -1);
ok('errdec: foreign key', edxIds('violates foreign key constraint "customer_order_fk"').indexOf('pg-fk-violation') !== -1);
ok('errdec: deadlock', edxIds('ERROR: deadlock detected').indexOf('pg-deadlock') !== -1);
ok('errdec: statement timeout', edxIds('ERROR: canceling statement due to statement timeout').indexOf('pg-statement-timeout') !== -1);
ok('errdec: pool exhausted', edxIds('Cannot get a connection, pool error Timeout waiting for idle object').indexOf('db-pool-exhausted') !== -1);
ok('errdec: nonexistent object', edxIds("Trying to retrieve nonexistent object with id 'Sales.Order_281474976710656'").indexOf('mendix-nonexistent-object') !== -1);
ok('errdec: heap OOM', edxIds('java.lang.OutOfMemoryError: Java heap space').indexOf('oom-heap') !== -1);
ok('errdec: metaspace OOM', edxIds('java.lang.OutOfMemoryError: Metaspace').indexOf('oom-metaspace') !== -1);
ok('errdec: gc overhead OOM', edxIds('java.lang.OutOfMemoryError: GC overhead limit exceeded').indexOf('oom-gc-overhead') !== -1);
ok('errdec: native thread OOM', edxIds('java.lang.OutOfMemoryError: unable to create new native thread').indexOf('oom-native-thread') !== -1);
ok('errdec: jetty EOF', edxIds('org.eclipse.jetty.io.EofException: Early EOF').indexOf('jetty-eof') !== -1);
ok('errdec: socket read timeout', edxIds('java.net.SocketTimeoutException: Read timed out').indexOf('socket-read-timeout') !== -1);
ok('errdec: TLS PKIX', edxIds('sun.security.validator.ValidatorException: PKIX path building failed').indexOf('ssl-pkix') !== -1);
ok('errdec: connection refused', edxIds('java.net.ConnectException: Connection refused').indexOf('connection-refused') !== -1);
ok('errdec: SAML audience', edxIds('SAML assertion invalid: Audience urn:acc:sp is not valid').indexOf('saml-audience') !== -1);
ok('errdec: SAML clock/NotOnOrAfter', edxIds('Assertion Conditions NotOnOrAfter 2026-07-18T09:00:00Z has passed').indexOf('saml-clock') !== -1);
ok('errdec: port in use', edxIds('java.net.BindException: Address already in use').indexOf('port-in-use') !== -1);
ok('errdec: NPE', edxIds('java.lang.NullPointerException').indexOf('npe') !== -1);

// The matched pattern is always exposed (owner contract: user judges the fit).
const uniqTop = edxTop('ERROR: duplicate key value violates unique constraint "account_email_key"');
ok('errdec: matchedText echoes the signature', /account_email_key/.test(uniqTop.matchedText), uniqTop.matchedText);
eq('errdec: card carries category', uniqTop.category, 'Database');
ok('errdec: mechanism is non-empty prose', uniqTop.mechanism.length > 40);
ok('errdec: causes is a non-empty list', Array.isArray(uniqTop.causes) && uniqTop.causes.length >= 2);
ok('errdec: checks is a non-empty list', Array.isArray(uniqTop.checks) && uniqTop.checks.length >= 1);
ok('errdec: at least one check references a tool', uniqTop.checks.some(function (c) { return !!c.tool; }));
ok('errdec: unique-violation check points at LQE', uniqTop.checks.some(function (c) { return c.tool === 'log-query-extractor'; }));

// A real wrapped stack: the specific root cause must outrank the generic wrapper.
const wrapped = [
  'com.mendix.modules.microflowengine.MicroflowException: Error in (sub)microflow call',
  '\tat com.mendix.modules.microflowengine.MicroflowEngine.execute(MicroflowEngine.java:120)',
  'Caused by: java.net.SocketTimeoutException: Read timed out',
  '\tat java.base/java.net.SocketInputStream.socketRead0(Native Method)'
].join('\n');
const wrappedIds = edxIds(wrapped);
ok('errdec: wrapped stack matches both wrapper and root', wrappedIds.indexOf('microflow-exception') !== -1 && wrappedIds.indexOf('socket-read-timeout') !== -1);
eq('errdec: specific root cause ranks first, not the wrapper', edxTop(wrapped).id, 'socket-read-timeout');
ok('errdec: stack trace detected in input', edxDecode(wrapped).input.hasStackTrace);

// Specificity: a specific DB signature outranks a bare NPE when both appear.
const mixed = 'java.lang.NullPointerException\nCaused by: ERROR: deadlock detected';
eq('errdec: DB deadlock outranks NPE', edxTop(mixed).id, 'pg-deadlock');

// ── Rules mined from real production logs (wave 19) ─────────────────────────
// Every signature below was taken verbatim from ERROR/CRITICAL records in the
// reference logs, not from documentation. Before them the decoder recognised
// 10% of that corpus by volume; the four rules that fired were mostly scanner
// 404s — it knew the rare tail and missed everything common.
ok('errdec: runtime request wrapper',
  edxIds("Connector: An error has occurred while handling the request. [User 'a@b.c' with session id 'ff08e210-0000-0000-0000-000000001d27' and roles 'User']")
    .indexOf('mx-request-handler-error') !== -1);
ok('errdec: published REST failure',
  edxIds('REST Publish: An unexpected error occurred while handling REST request').indexOf('mx-rest-publish-failed') !== -1);
ok('errdec: published web service failure',
  edxIds('WebServices: An error occurred processing the webservice request').indexOf('mx-ws-publish-failed') !== -1);
ok('errdec: web service input parameters',
  edxIds("WebServices: Couldn't handle input parameters").indexOf('mx-ws-input-parameters') !== -1);
ok('errdec: task queue failure',
  edxIds("TaskQueue: Failed to execute task 'Sync.UPD_UserData(Account=X@1)' from task queue 'Queues.Schedule'.")
    .indexOf('mx-taskqueue-failed') !== -1);
ok('errdec: request state size',
  edxIds('RequestStatistics: Request state size of 450 objects exceeds the threshold of 300 objects.')
    .indexOf('mx-request-state-size') !== -1);
ok('errdec: FileDocument without a file',
  edxIds('Connector: The Comments.Attachment file could not be found.').indexOf('mx-file-not-found') !== -1);
ok('errdec: blocked file cleanup',
  edxIds('Core: Prevented deletion of one or more files that are still in use').indexOf('mx-file-in-use') !== -1);
ok('errdec: SAML duplicate response',
  edxIds('SAML_SSO: Unable to validate Response. Error: Request has already received a response')
    .indexOf('saml-duplicate-response') !== -1);

// The most frequent line in the whole corpus (4 023×) carries no message at all.
// It is only decodable *with* its log node — a bare "null" must stay unmatched,
// which is what keeps this rule from firing on every NullPointerException.
ok('errdec: SAML null message needs its log node',
  edxIds('SAML_SSO: null').indexOf('saml-empty-error') !== -1);
eq('errdec: a bare "null" is not a SAML error', edxIds('null').length, 0);
ok('errdec: a null-message NPE does not become a SAML error',
  edxIds('java.lang.NullPointerException: null').indexOf('saml-empty-error') === -1);
ok('errdec: the outbound SAML variant is the same family',
  edxIds('SAML_SSO: Error occurred while making request: null').indexOf('saml-empty-error') !== -1);
ok('errdec: ...and it says which leg failed',
  /making a request/i.test(edxTop('SAML_SSO: Error occurred while making request: null').mechanism));

// Ranking: the wrappers must never outrank the cause underneath them.
const handlerWithCause = [
  "Connector: An error has occurred while handling the request. [User 'a@b.c' with roles 'User']",
  'com.mendix.modules.microflowengine.MicroflowException: Error in (sub)microflow call',
  'Caused by: ERROR: deadlock detected'
].join('\n');
eq('errdec: the root cause outranks the request wrapper', edxTop(handlerWithCause).id, 'pg-deadlock');
ok('errdec: ...and the wrapper is still reported alongside it',
  edxIds(handlerWithCause).indexOf('mx-request-handler-error') !== -1);
const samlAndReal = 'SAML_SSO: null\nCaused by: sun.security.validator.ValidatorException: PKIX path building failed';
eq('errdec: an information-free SAML line never outranks a real signature', edxTop(samlAndReal).id, 'ssl-pkix');

// Contract: every new rule carries all three sections and at least one tool link.
['mx-request-handler-error', 'mx-rest-publish-failed', 'mx-ws-publish-failed', 'mx-ws-input-parameters',
 'mx-taskqueue-failed', 'mx-request-state-size', 'mx-file-not-found', 'mx-file-in-use',
 'saml-duplicate-response', 'saml-empty-error'].forEach(function (id) {
  const rule = global.EDX_RULES.filter(function (r) { return r.id === id; })[0];
  ok('errdec: ' + id + ' is registered', !!rule);
  if (!rule) return;
  const m = ['x'];
  ok('errdec: ' + id + ' explains a mechanism', rule.mechanism(m).length > 60);
  ok('errdec: ' + id + ' lists causes as hypotheses', rule.causes(m).length >= 2);
  ok('errdec: ' + id + ' offers checks', rule.checks(m).length >= 1);
  // The decoder is not a fix advisor — no rule may instruct.
  const prose = rule.mechanism(m) + ' ' + rule.causes(m).join(' ') + ' ' + rule.checks(m).map(function (c) { return c.text; }).join(' ');
  ok('errdec: ' + id + ' does not prescribe a fix',
    !/\b(you should|you must|simply add|just add|fix it by)\b/i.test(prose));
});

// A single-line message with no stack still decodes and reports no stack trace.
ok('errdec: single-line message → no stack flag', !edxDecode('java.lang.OutOfMemoryError: Java heap space').input.hasStackTrace);

// ── Wave 9 ruleset expansion (30+ patterns) ──────────────────────────────────
ok('errdec: too many clients', edxIds('FATAL: sorry, too many clients already').indexOf('pg-too-many-clients') !== -1);
ok('errdec: transaction aborted', edxIds('ERROR: current transaction is aborted, commands ignored until end of transaction block').indexOf('pg-transaction-aborted') !== -1);
ok('errdec: value too long', edxIds('ERROR: value too long for type character varying(50)').indexOf('pg-value-too-long') !== -1);
ok('errdec: out of shared memory', edxIds('ERROR: out of shared memory\nHINT: You might need to increase max_locks_per_transaction').indexOf('pg-out-of-shared-memory') !== -1);
ok('errdec: disk full', edxIds('ERROR: could not extend file "base/16400/16490": No space left on device').indexOf('pg-disk-full') !== -1);
ok('errdec: Mendix optimistic lock conflict', edxIds('com.mendix.systemwideinterfaces.connectionbus.data.ConcurrentModificationRuntimeException').indexOf('mendix-concurrent-modification') !== -1);
ok('errdec: StackOverflowError', edxIds('java.lang.StackOverflowError').indexOf('stack-overflow') !== -1);
ok('errdec: plain-Java ConcurrentModificationException', edxIds('java.util.ConcurrentModificationException').indexOf('java-concurrent-modification') !== -1);
ok('errdec: NoClassDefFoundError', edxIds('java.lang.NoClassDefFoundError: com/foo/Bar').indexOf('no-class-def-found') !== -1);
ok('errdec: NoSuchMethodError', edxIds("java.lang.NoSuchMethodError: 'void com.foo.Bar.baz()'").indexOf('no-such-method-error') !== -1);
ok('errdec: UnknownHostException', edxIds('java.net.UnknownHostException: api.example.internal').indexOf('unknown-host') !== -1);
ok('errdec: ruleset has at least 30 patterns', global.EDX_RULES.length >= 30, global.EDX_RULES.length);

// ── 404 static-file / scanner-probe rule (real MxCloud runtime log lines) ─────
ok('errdec: 404 file not found matches',
  edxIds('2026-07-17T00:10:57.791076 [runtime-container/x1y2z]  ERROR - Connector: 404 - file not found for file: magento_version').indexOf('http-404-file-not-found') !== -1);
const edx404 = edxTop('ERROR - Connector: 404 - file not found for file: magento_version');
eq('errdec: 404 rule is categorized Platform', edx404.category, 'Platform');
ok('errdec: 404 mechanism names the requested file', /magento_version/.test(edx404.mechanism), edx404.mechanism);
ok('errdec: 404 flags a known probe name', /classic probe target/.test(edx404.causes[0]), edx404.causes[0]);
ok('errdec: 404 check points at the Nginx analyzer', edx404.checks.some(function (c) { return c.tool === 'nginx-log'; }));
// A URL-encoded scanner path is decoded for display (wp-content%2F... → wp-content/...).
ok('errdec: 404 decodes a %-encoded probe path',
  /wp-content\/plugins/.test(edxTop('ERROR - Connector: 404 - file not found for file: wp-content%2Fplugins%2Fadvanced-text-widget%2Freadme.txt').mechanism));
// Malformed %-encoding must not throw — it falls back to the raw captured name.
ok('errdec: 404 survives malformed %-encoding',
  edxIds('ERROR - Connector: 404 - file not found for file: bad%2').indexOf('http-404-file-not-found') !== -1);
// A non-probe file name still matches the rule but carries no "probe" emphasis.
ok('errdec: 404 without a known probe name omits the emphasis',
  !/classic probe target/.test(edxTop('ERROR - Connector: 404 - file not found for file: brochure2024').causes[0]));
// The attacker-controlled path is HTML-escaped where the card embeds it
// (a no-space payload is captured whole by \S+, so this really exercises escaping).
ok('errdec: 404 escapes an HTML-bearing probe path in the mechanism',
  !/<script>/.test(edxTop('ERROR - Connector: 404 - file not found for file: <script>alert(1)</script>').mechanism));

// ── REST-publish 404 "no operation matches" (real MxCloud DEBUG log line) ─────
const rest404line = '2026-07-17T00:10:59.251887 [runtime-container/x1y2z]  DEBUG - REST Publish: Responding with 404 Not Found, because no operation matches http://shop-test.example.com/rest/default/V1/guest-carts';
ok('errdec: REST-publish 404 matches',
  edxIds(rest404line).indexOf('http-404-rest-no-operation') !== -1);
const edxRest404 = edxTop(rest404line);
eq('errdec: REST-publish 404 is categorized Platform', edxRest404.category, 'Platform');
ok('errdec: REST-publish 404 mechanism names the requested URL', /guest-carts/.test(edxRest404.mechanism), edxRest404.mechanism);
ok('errdec: REST-publish 404 flags a known probe path', /classic probe target/.test(edxRest404.causes[0]), edxRest404.causes[0]);
ok('errdec: REST-publish 404 check points at the Nginx analyzer', edxRest404.checks.some(function (c) { return c.tool === 'nginx-log'; }));
// It must NOT be confused with the static-file 404 (distinct signature/rule).
ok('errdec: REST-publish 404 is not the static-file 404 rule', edxIds(rest404line).indexOf('http-404-file-not-found') === -1);
// A genuine own-API mismatch still matches but carries no probe emphasis.
ok('errdec: REST-publish 404 without a probe path omits the emphasis',
  !/classic probe target/.test(edxTop('REST Publish: Responding with 404 Not Found, because no operation matches https://app.example.com/rest/orders/v2/list').causes[0]));

// Clean stack trace: strips per-line Mendix Cloud log prefixes, leaves raw
// "at ..."/"Caused by:" continuation lines (which never carry one) untouched,
// and drops blank lines — never touches matching (edxDecode doesn't anchor to
// line starts), only readability.
const edxCleanStackTrace = global.edxCleanStackTrace;
const dirtyTrace = [
  "2026-07-18T09:14:22.517 [runtime-container/abc]  ERROR - Connector: com.mendix.systemwideinterfaces.core.UserException: boom",
  "",
  "\tat com.mendix.modules.microflowengine.MicroflowEngine.executeMicroflow(MicroflowEngine.java:120)",
  "Caused by: java.lang.NullPointerException"
].join('\n');
const cleaned = edxCleanStackTrace(dirtyTrace);
ok('errdec: clean strips the cloud log prefix', cleaned.indexOf('com.mendix.systemwideinterfaces.core.UserException: boom') === 0, cleaned);
ok('errdec: clean keeps unprefixed stack frames verbatim', cleaned.indexOf('\tat com.mendix.modules.microflowengine.MicroflowEngine.executeMicroflow(MicroflowEngine.java:120)') !== -1);
ok('errdec: clean drops blank lines', cleaned.split('\n').every(function (l) { return l.trim() !== ''; }));
eq('errdec: clean is a no-op on already-plain text', edxCleanStackTrace('Caused by: java.lang.NullPointerException'), 'Caused by: java.lang.NullPointerException');

// ── Wave 20: platform rules from the second mining pass ──────────────────────
// Every line below is verbatim from the NewLogs corpus (10 production apps,
// 3.1 GB, 10–13.08.2026). The ruleset recognised 75.7% of its 340 863
// ERROR/WARNING records before these rules and 89.7% after.
ok('errdec: autocommitted objects on logout',
  edxIds("Core: Some autocommitted objects still existed on logout for session 'Anonymous_8c483d2b-9242-4b10-9ef1-36e495d960d7'.")
    .indexOf('mx-autocommitted-on-logout') !== -1);
ok('errdec: slow query warning',
  edxIds('ConnectionBus_Queries: Query executed in 6 seconds and 794 milliseconds: SELECT "support$ticket"."id" FROM "support$ticket"')
    .indexOf('mx-slow-query-warning') !== -1);
ok('errdec: slow query states the measured duration',
  /6 s 794 ms/.test(edxTop('ConnectionBus_Queries: Query executed in 6 seconds and 794 milliseconds: SELECT 1').mechanism));
// "1 second"/"1 millisecond" singular must match too.
ok('errdec: slow query handles singular units',
  edxIds('Query executed in 1 second and 1 millisecond: SELECT 1').indexOf('mx-slow-query-warning') !== -1);
ok('errdec: widget missing XPath parameter',
  edxIds("WebUI: The runtime operation 'AbCdEfGhIjKlMnOpQrStUv' is missing parameters: [Search]. This might lead to an unresolvable XPath: '//Support.Team[contains(Name,$Search)]'.")
    .indexOf('mx-widget-missing-parameter') !== -1);
ok('errdec: widget rule names the missing parameter',
  /Search/.test(edxTop("WebUI: The runtime operation 'X' is missing parameters: [Search]. This might lead to an unresolvable XPath: '//A[1]'.").mechanism));
// Both runtime phrasings of the permission refusal are the same family.
ok('errdec: permission refusal (runtime-operation phrasing)',
  edxIds("WebUI: User 'user1@example.com' attempted to execute runtime operation 'ZyXwVuTsRqPoNmLkJiHgFe' (microflow call 'Support.ACT_ShowDetailsPage') but does not have the required permissions")
    .indexOf('mx-microflow-not-permitted') !== -1);
ok('errdec: permission refusal (action-name phrasing)',
  edxIds("WebUI: User 'user2@example.com' attempted to execute the microflow with action name 'Orders_DetailsShow', but does not have the required permissions.")
    .indexOf('mx-microflow-not-permitted') !== -1);
ok('errdec: permission refusal names the microflow',
  /Orders_DetailsShow/.test(edxTop("WebUI: User 'a@b.c' attempted to execute the microflow with action name 'Orders_DetailsShow', but does not have the required permissions.").mechanism));
ok('errdec: TokenReplacer null ID list',
  edxIds('TokenReplacer: requirement failed: Ids should not be null\njava.lang.IllegalArgumentException: requirement failed: Ids should not be null')
    .indexOf('mx-tokenreplacer-null-ids') !== -1);
ok('errdec: malformed email address',
  edxIds("Email: Sending email caused an error: Illegal address\nCaused by: javax.mail.internet.AddressException: Illegal address in string ``''")
    .indexOf('mail-illegal-address') !== -1);
// The real defect behind 147 of these: two addresses concatenated with no separator.
ok('errdec: glued-together addresses are called out',
  /two addresses run together/.test(edxTop("javax.mail.internet.AddressException: Domain contains illegal character in string ``jan.kowalski@example.comanna.nowak@example.com''").causes[0]));
ok('errdec: an empty address string is reported as empty',
  /empty<\/strong>/.test(edxTop("javax.mail.internet.AddressException: Illegal address in string ``''").mechanism));
ok('errdec: import mapping attribute parse failure',
  edxIds("JSON Import: A problem occurred parsing attribute 'Country' of object of type 'Import.OrderTemp'. The value was ''. This isn't allowed by the schema.")
    .indexOf('mx-import-attribute-parse') !== -1);
ok('errdec: import parse failure names attribute and entity',
  /Country[\s\S]*Import\.OrderTemp/.test(edxTop("XML Import: A problem occurred parsing attribute 'Country' of object of type 'Import.OrderTemp'. The value was 'x'.").mechanism));
ok('errdec: XSD validation failure',
  edxIds("XML Import: Error occurred while parsing xml: cvc-complex-type.2.4.a: Invalid content was found starting with element '{\"http://schemas.xmlsoap.org/soap/envelope/\":Header}'.")
    .indexOf('mx-xsd-validation-failed') !== -1);
ok('errdec: XSD complex-type failure suggests the envelope/body mix-up',
  /Header<\/code>/.test(edxTop('cvc-complex-type.2.4.a: Invalid content was found starting with element X.').causes[0]));
ok('errdec: XSD facet failure suggests a facet mismatch',
  /facet/i.test(edxTop("cvc-fractionDigits-valid: Value '1201.9901' has 4 fraction digits, but the number of fraction digits has been limited to 2.").causes[0]));
ok('errdec: SAML artifact resolved to nothing',
  edxIds('SAML_SSO: Error occurred while making request: Nothing was returned for the requested ID.')
    .indexOf('saml-nothing-returned-for-id') !== -1);
ok('errdec: POI missing summary metadata',
  edxIds('org.apache.poi.POIDocument: SummaryInformation property set came back as null')
    .indexOf('poi-summaryinformation-null') !== -1);
ok('errdec: POI variant with the Document prefix',
  edxIds('org.apache.poi.POIDocument: DocumentSummaryInformation property set came back as null')
    .indexOf('poi-summaryinformation-null') !== -1);
// It is noise: it must never outrank a real failure pasted alongside it.
eq('errdec: POI noise never outranks a real error',
  edxTop('org.apache.poi.POIDocument: SummaryInformation property set came back as null\nERROR: deadlock detected').id, 'pg-deadlock');
ok('errdec: POI card says nothing actually failed',
  /Nothing failed/i.test(edxTop('SummaryInformation property set came back as null').mechanism));
ok('errdec: SSO user creation disabled',
  edxIds("UserCommons: User creation is currently disabled due to the inactive status of the 'Allow module to Create users' setting in the Configuration.")
    .indexOf('mx-user-creation-disabled') !== -1);
ok('errdec: missing cachebust token',
  edxIds("Connector: Invalid request for 'manifest.webmanifest': no cachebust query string found.")
    .indexOf('mx-cachebust-missing') !== -1);
ok('errdec: delete-after-download contradiction',
  edxIds("Connector: Deleting files after download, which are also shown in the browser without caching them, will prevent files from being saved after it's been shown in the browser.")
    .indexOf('mx-delete-after-download') !== -1);

// EDX_TOOL_LABELS is a module-scoped const in the decoder's UI half, so it is
// not reachable through `global`; read it from the source instead. Every id it
// labels must also be a real tool in core.js — a check pointing at an id that
// no tool owns (e.g. a sub-feature name like "index-advisor", which lives
// inside the Query Intelligence Suite) renders a button that opens nothing.
const edxSource = require('fs').readFileSync(
  require('path').join(__dirname, '..', 'public', 'js', 'tools', 'error-decoder.js'), 'utf8');
const edxLabelBlock = (edxSource.match(/const EDX_TOOL_LABELS = \{([\s\S]*?)\};/) || [, ''])[1];
const EDX_LABELLED_TOOLS = (edxLabelBlock.match(/'([^']+)':/g) || [])
  .map(function (s) { return s.slice(1, -2); });
ok('errdec: tool-label map was parsed', EDX_LABELLED_TOOLS.length >= 7, EDX_LABELLED_TOOLS.length);
const coreSource = require('fs').readFileSync(
  require('path').join(__dirname, '..', 'public', 'js', 'core.js'), 'utf8');
EDX_LABELLED_TOOLS.forEach(function (id) {
  ok('errdec: labelled tool "' + id + '" is a real tool in core.js',
    coreSource.indexOf("{id:'" + id + "',") !== -1);
});

// The wave-20 rules must satisfy the same contract as every rule before them.
['mx-autocommitted-on-logout', 'mx-slow-query-warning', 'mx-widget-missing-parameter',
 'mx-microflow-not-permitted', 'mx-tokenreplacer-null-ids', 'mail-illegal-address',
 'mx-import-attribute-parse', 'mx-xsd-validation-failed', 'saml-nothing-returned-for-id',
 'poi-summaryinformation-null', 'mx-user-creation-disabled', 'mx-cachebust-missing',
 'mx-delete-after-download'].forEach(function (id) {
  const rule = global.EDX_RULES.filter(function (r) { return r.id === id; })[0];
  ok('errdec: ' + id + ' is registered', !!rule);
  if (!rule) return;
  const m = ['x', 'x', 'x'];
  ok('errdec: ' + id + ' explains a mechanism', rule.mechanism(m).length > 60);
  ok('errdec: ' + id + ' lists causes as hypotheses', rule.causes(m).length >= 2);
  ok('errdec: ' + id + ' offers checks', rule.checks(m).length >= 1);
  const prose = rule.mechanism(m) + ' ' + rule.causes(m).join(' ') + ' ' + rule.checks(m).map(function (c) { return c.text; }).join(' ');
  ok('errdec: ' + id + ' does not prescribe a fix',
    !/\b(you should|you must|simply add|just add|fix it by)\b/i.test(prose));
  // A check may only point at a tool the decoder can actually label — an
  // unlabelled id silently renders no button, so the link would just vanish.
  rule.checks(m).forEach(function (c) {
    if (!c.tool) return;
    ok('errdec: ' + id + ' links only labelled tools (' + c.tool + ')',
      EDX_LABELLED_TOOLS.indexOf(c.tool) !== -1, c.tool);
  });
});

// ── Log & Text Anonymizer — secret masking (public/js/tools/log-anonymizer.js) ─
// The masking rules live in anonymizer-core.js (mtAnonCoreFactory); the chunk loop
// lives inside workerLogic(). The browser ships both to the worker as source text:
// `'var mtAnonCoreFactory = ' + factory.toString() + ';(' + workerLogic.toString() + ')();'`.
// The test assembles the same text, so what is asserted here is what actually
// executes — not a re-implementation.
// This tool decides whether a secret leaves the building, so the important
// assertions are the negative ones: the raw secret must NOT survive anywhere in
// the output.
console.log('\nLog & Text Anonymizer — secret masking');
// Normalize CRLF: a Windows checkout with core.autocrlf smudges this file, and
// the marker search below matches a literal '\n  }\n'.
const anonSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tools', 'log-anonymizer.js'), 'utf8').replace(/\r\n/g, '\n');
const anonStart = anonSrc.indexOf('  function workerLogic() {');
const anonEnd = anonSrc.indexOf('\n  }\n', anonSrc.indexOf('processNextChunk();', anonStart));
ok('anon: workerLogic source located', anonStart !== -1 && anonEnd > anonStart);
require('../public/js/tools/anonymizer-core.js');
ok('anon: core factory is exported', typeof global.mtAnonCoreFactory === 'function');
// The worker must not keep its own copy of the patterns — one place decides
// what a secret looks like, or the export path and the tool drift apart.
ok('anon: workerLogic holds no masking patterns of its own', !/Regex\s*=|addMatches/.test(anonSrc));
const anonWorkerSrc = 'var mtAnonCoreFactory = ' + global.mtAnonCoreFactory.toString() + ';\n' +
  anonSrc.slice(anonStart, anonEnd + 4);

// Minimal worker host: onmessage/postMessage plus the setTimeout the chunk loop uses.
function anonRun(text, overrides) {
  const opts = Object.assign({
    uuid: false, ip: false, email: false, mendixId: false, datetime: false,
    number: false, mac: false, creditcard: false, auth: true,
    consistent: false, keywords: '', customRegex: ''
  }, overrides || {});
  let done = null;
  const fakeSelf = {
    postMessage: function (m) { if (m.type === 'complete') done = m; },
    setTimeout: setTimeout
  };
  const factory = new Function('self', 'setTimeout', anonWorkerSrc + '; return workerLogic;');
  factory(fakeSelf, setTimeout).call(fakeSelf);
  fakeSelf.onmessage({ data: { rawText: text, opts: opts } });
  // The loop defers through setTimeout(…, 0); drain the macrotask queue.
  return new Promise(function (resolve) {
    (function poll() {
      if (!done) return setTimeout(poll, 0);
      // \x01/\x02 wrap every replaced span so the viewer can <mark> it. They are
      // stripped by VirtualTextViewer.getText(), which is what Copy and Download
      // call — so `visible` is the text the user actually walks away with, and
      // that is what these assertions must judge.
      done.visible = done.result.replace(/\x01|\x02/g, '');
      resolve(done);
    })();
  });
}

async function runAnonTests() {
  // 1. AWS access key ID — identified by shape alone.
  let r = await anonRun('cfg loaded key=AKIAIOSFODNN7EXAMPLE region=eu-west-1');
  ok('anon: AWS access key is masked', r.visible.indexOf('AKIAIOSFODNN7EXAMPLE') === -1, r.visible);
  ok('anon: ...and labelled as an AWS key', /\[AWS_KEY\]/.test(r.visible), r.visible);
  ok('anon: surrounding context survives', /region=eu-west-1/.test(r.visible), r.visible);
  // A temporary-credentials prefix counts too.
  r = await anonRun('ASIAY34FZKBOKMUTVV7A');
  ok('anon: temporary (ASIA) key is masked too', /^\[AWS_KEY\]$/.test(r.visible.trim()), r.visible);

  // 2. Password embedded in a URL — only the password goes.
  r = await anonRun('jdbc:postgresql://svc_user:Hunter2Secret@db.internal:5432/app');
  ok('anon: URL password is masked', r.visible.indexOf('Hunter2Secret') === -1, r.visible);
  ok('anon: ...and the host is preserved for diagnosis', /db\.internal:5432\/app/.test(r.visible), r.visible);
  ok('anon: ...and so is the user', /svc_user/.test(r.visible), r.visible);
  // A URL with no credentials must not be touched.
  r = await anonRun('GET https://api.example.com:443/v1/orders');
  eq('anon: a plain URL with a port is left alone', r.visible, 'GET https://api.example.com:443/v1/orders');

  // 3. Cookie headers — value to end of line, header name kept.
  r = await anonRun('Cookie: JSESSIONID=9F8A2B; XSRF-TOKEN=abc123\nnext line');
  ok('anon: cookie value is masked', r.visible.indexOf('JSESSIONID=9F8A2B') === -1, r.visible);
  ok('anon: ...the header name stays readable', /Cookie: \[COOKIE\]/.test(r.visible), r.visible);
  ok('anon: ...and the following line is untouched', /\nnext line/.test(r.visible), r.visible);
  r = await anonRun('Set-Cookie: sid=xyz; HttpOnly');
  ok('anon: Set-Cookie is covered as well', r.visible.indexOf('sid=xyz') === -1 && /Set-Cookie: \[COOKIE\]/.test(r.visible), r.visible);

  // 4. Generic secrets, anchored on the label rather than the value's shape.
  for (const line of ['api_key=abcd1234efgh', 'apiKey: "abcd1234efgh"', 'client_secret=abcd1234efgh',
                      'password = abcd1234efgh', 'AWS_SECRET_ACCESS_KEY=abcd1234efgh']) {
    r = await anonRun(line);
    ok('anon: secret masked in `' + line + '`', r.visible.indexOf('abcd1234efgh') === -1, r.visible);
  }
  r = await anonRun('api_key=abcd1234efgh');
  ok('anon: the label survives so the line stays readable', /api_key=\[SECRET\]/.test(r.visible), r.visible);

  // Precision: a label-shaped word that is not an assignment must not trigger.
  r = await anonRun('Password validation failed for user bob');
  eq('anon: "Password validation failed" is not an assignment', r.visible, 'Password validation failed for user bob');
  r = await anonRun('passwordPolicy applies to all tenants');
  eq('anon: a longer word starting with the label is not an assignment', r.visible, 'passwordPolicy applies to all tenants');

  // 5. The trap that shaped the ruleset: `Authorization:` is deliberately NOT a
  // secret label, because its value starts with "Bearer " — a label-anchored
  // rule would mask the word "Bearer" and leave the token itself in the log.
  r = await anonRun('Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig');
  ok('anon: the bearer token itself is masked', r.visible.indexOf('eyJhbGciOiJIUzI1NiJ9') === -1, r.visible);
  ok('anon: ...and not merely the word Bearer', !/Bearer eyJ/.test(r.visible), r.visible);

  // 6. A JWT inside a cookie must not survive because the cookie rule "won".
  r = await anonRun('Cookie: auth=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.sig; theme=dark');
  ok('anon: a JWT nested in a cookie is masked with the cookie', r.visible.indexOf('eyJhbGciOiJIUzI1NiJ9') === -1, r.visible);
  ok('anon: ...and nothing of the cookie value leaks', r.visible.indexOf('theme=dark') === -1, r.visible);

  // 7. HAR shape: name and value are separate JSON fields, so neither the
  // raw-header nor the label=value rule can see them. A HAR is the densest
  // secret-bearing file a developer shares, and this toolkit analyses HARs.
  r = await anonRun('{"name": "Cookie", "value": "JSESSIONID=9F8A2B; theme=dark"}');
  ok('anon: a Cookie header in HAR/JSON shape is masked', r.visible.indexOf('JSESSIONID=9F8A2B') === -1, r.visible);
  ok('anon: ...and the header name survives so the HAR stays readable',
    /"name": "Cookie", "value": "\[HEADER_SECRET\]"/.test(r.visible), r.visible);
  r = await anonRun('{"name":"x-api-key","value":"abcd1234efgh"}');
  ok('anon: x-api-key in HAR shape is masked', r.visible.indexOf('abcd1234efgh') === -1, r.visible);
  // An innocuous header of the same shape must be left completely alone.
  r = await anonRun('{"name": "User-Agent", "value": "Mozilla/5.0 (Windows NT 10.0)"}');
  eq('anon: a non-sensitive HAR header is untouched', r.visible, '{"name": "User-Agent", "value": "Mozilla/5.0 (Windows NT 10.0)"}');

  // 7b. Cross-category collisions under the REAL default checkboxes. The tests
  // above isolate one rule each, which is exactly why they could not catch this:
  // `scheme://user:pass@host` parses as an e-mail (pass@host), and e-mail masking
  // is on by default, so before the ordering fix the e-mail rule won the tie —
  // labelling a credential [EMAIL] and swallowing the hostname. Caught in a real
  // browser run, not by the unit tests.
  const UI_DEFAULTS = { uuid: true, ip: true, email: true, mendixId: true, mac: true, creditcard: true, auth: true };
  r = await anonRun('jdbc:postgresql://svc_user:Hunter2Secret@db.internal:5432/app', UI_DEFAULTS);
  ok('anon: URL password wins over the e-mail rule that also matches it',
    /\[URL_PASSWORD\]/.test(r.visible), r.visible);
  ok('anon: ...so the hostname is still preserved with e-mail masking on',
    /db\.internal:5432\/app/.test(r.visible), r.visible);
  ok('anon: ...and the password is gone either way', r.visible.indexOf('Hunter2Secret') === -1, r.visible);
  // A real e-mail must still be masked as an e-mail — the fix must not steal it.
  r = await anonRun('user bob@example.com signed in', UI_DEFAULTS);
  ok('anon: a genuine e-mail is still labelled EMAIL',
    /\[EMAIL\]/.test(r.visible) && r.visible.indexOf('bob@example.com') === -1, r.visible);
  // A secret value shaped like an IP/UUID belongs to the secret rule.
  r = await anonRun('password=10.1.2.3', UI_DEFAULTS);
  ok('anon: an IP-shaped secret is labelled SECRET, not IP', /password=\[SECRET\]/.test(r.visible), r.visible);

  // 8. Regression: the pre-existing categories still behave.
  r = await anonRun('user a@b.com from 10.1.2.3', { email: true, ip: true });
  ok('anon: emails still masked', r.visible.indexOf('a@b.com') === -1 && /\[EMAIL\]/.test(r.visible), r.visible);
  ok('anon: IPs still masked', r.visible.indexOf('10.1.2.3') === -1 && /\[IP\]/.test(r.visible), r.visible);
  // Credit cards still gate on Luhn (the `accept` callback, now fed the tail text).
  r = await anonRun('card 4111111111111111 id 4503599627370496', { creditcard: true });
  ok('anon: a Luhn-valid card is masked', r.visible.indexOf('4111111111111111') === -1, r.visible);
  ok('anon: a Luhn-invalid lookalike is left alone', /4503599627370496/.test(r.visible), r.visible);

  // 8. Consistent masking numbers each distinct secret.
  r = await anonRun('a api_key=SECRET_ONE\nb api_key=SECRET_TWO\nc api_key=SECRET_ONE', { consistent: true });
  ok('anon: consistent masking reuses one alias per distinct secret',
    /\[SECRET-1\][\s\S]*\[SECRET-2\][\s\S]*\[SECRET-1\]/.test(r.visible), r.visible);

  // 9. Counted under the auth statistic, so the summary reflects the work.
  r = await anonRun('AKIAIOSFODNN7EXAMPLE api_key=abcd1234efgh');
  eq('anon: both secrets are counted under `auth`', r.stats.auth, 2);

  // 9b. Secrets inside a HAR (wave 44). The Mendix `login` action carries the
  // password in postData.text — JSON inside JSON, so its quotes are escaped —
  // and Chrome writes the file indented, with name and value on separate lines.
  const loginBody = JSON.stringify({ action: 'login', params: { username: 'jan.k', password: 'FAKE, pass;"0001"!' } });
  const harText = JSON.stringify({ log: { entries: [{
    time: 99.123456789012345,
    request: {
      headers: [{ name: 'Cookie', value: 'XASSESSIONID=fake-session-0001; q="fake-session-0002"' }, { name: 'X-Csrf-Token', value: 'fake-csrf-0001' }, { name: 'Accept', value: 'text/html' }],
      cookies: [{ name: 'shopUser', value: 'fake-cookie-0001', path: '/', httpOnly: true }, { name: 'XASSESSIONID', value: 'fake-cookie-0002' }],
      postData: { mimeType: 'application/json', text: loginBody, params: [{ name: 'password', value: 'fake-param-0001' }] }
    }
  }] } }, null, 2);
  for (const shape of [['indented', harText], ['one line', JSON.stringify(JSON.parse(harText))]]) {
    r = await anonRun(shape[1], UI_DEFAULTS);
    ok('anon HAR (' + shape[0] + '): no password, session or token value is left',
      !/FAKE|0001|0002/.test(r.visible), r.visible);
    let har = null;
    try { har = JSON.parse(r.visible).log.entries[0]; } catch (e) { /* asserted below */ }
    ok('anon HAR (' + shape[0] + '): the result is still valid JSON', har !== null, r.visible);
    const login = har ? JSON.parse(har.request.postData.text) : { params: {} };
    ok('anon HAR (' + shape[0] + '): the login body still opens, only the password is replaced',
      login.action === 'login' && login.params.username === 'jan.k' && login.params.password === '[SECRET]', JSON.stringify(login));
    ok('anon HAR (' + shape[0] + '): other headers and timings stay',
      har && har.request.headers[2].value === 'text/html' && har.time > 99, r.visible);
  }
  // A header split by the worker's 256 KB cut must be masked too.
  const harFiller = Array(256 * 1024 - 30).fill('x').join('');
  r = await anonRun(harFiller + '\n    "name": "Cookie",\n    "value": "fake-cookie-0003"\n  }\n' + 'tail');
  ok('anon HAR: a name/value pair is never split between two chunks', r.visible.indexOf('fake-cookie-0003') === -1, r.visible.slice(-120));

  // 9c. Quoted secrets are masked whole, whatever characters they contain.
  for (const c of [
    ['"password":"a b,c;d&e}f"', '"password":"[SECRET]"'],
    ["password='two words'", "password='[SECRET]'"],
    ['{"password":"ab\\"cd","user":"bob"}', '{"password":"[SECRET]","user":"bob"}'],
    ['{"password":"","user":"bob"}', '{"password":"","user":"bob"}'],
    ['{"url":"https://x.example/?password=","next":"kept"}', '{"url":"https://x.example/?password=","next":"kept"}'],
    ['{"text":"user=bob&password=abcd1234"}', '{"text":"user=bob&password=[SECRET]"}'],
    ['{"text":"{\\"q\\":\\"password=abcd1234\\"}"}', '{"text":"{\\"q\\":\\"password=[SECRET]\\"}"}'],
    ['{"isPassword":false,"password":null}', '{"isPassword":false,"password":null}'],
    ['DB_PASSWORD=abcd1234', 'DB_PASSWORD=[SECRET]'],
    ['DatabasePassword: abcd1234', 'DatabasePassword: [SECRET]'],
    ['spring.datasource.password=abcd1234', 'spring.datasource.password=[SECRET]']
  ]) {
    r = await anonRun(c[0]);
    eq('anon secret: ' + c[0], r.visible, c[1]);
  }

  // 9d. Keywords with letters outside ASCII, and shortened IPv6 (wave 44).
  r = await anonRun('Łukasz wysłał Zażółć do ŁUKASZ, a Łukaszewski nie', { keywords: 'Łukasz, Zażółć' });
  eq('anon: keywords starting or ending with a Polish letter are found, longer words are not',
    r.visible, '[REDACTED] wysłał [REDACTED] do [REDACTED], a Łukaszewski nie');
  r = await anonRun('acme and Acme Corp. but not acmeshop', { keywords: 'acme' });
  eq('anon: ASCII keywords keep whole-word matching', r.visible, '[REDACTED] and [REDACTED] Corp. but not acmeshop');
  r = await anonRun('from 2001:db8::ff00:42:8329, fe80::1%eth0 and ::1. Next 2001:db8::7: refused', { ip: true });
  eq('anon: shortened IPv6 is masked', r.visible, 'from [IP], [IP]%eth0 and [IP]. Next [IP]: refused');
  r = await anonRun("at 10:20:30 cast 'x'::text and a::date in Foo::Bar /* :::: ::: */ [::]:8080 ::ffff:10.1.2.3", { ip: true });
  eq('anon: times, casts and scopes are not IPv6', r.visible, "at 10:20:30 cast 'x'::text and a::date in Foo::Bar /* :::: ::: */ [::]:8080 ::ffff:[IP]");

  // 9e. The digits after a decimal point are not an object ID or a card.
  r = await anonRun('{"time": 99.123456789012345, "obj": "17732923532771331"}', UI_DEFAULTS);
  eq('anon: a long decimal fraction is not a Mendix ID', r.visible, '{"time": 99.123456789012345, "obj": "[MENDIX_ID]"}');

  // 10. Plain mode (the export path): the same text the worker produces once
  // the viewer markers are stripped, and no marked copy of the original.
  const plainIn = 'user bob@example.com api_key=abcd1234efgh from 10.1.2.3\nCookie: sid=xyz';
  r = await anonRun(plainIn, UI_DEFAULTS);
  const plainMasker = global.mtAnonCoreFactory().createMasker(Object.assign({}, UI_DEFAULTS));
  const plainOut = plainMasker.maskChunk(plainIn, true);
  eq('anon: plain mode equals the worker result without markers', plainOut.anon, r.visible);
  eq('anon: plain mode builds no marked original', plainOut.raw, '');
  eq('anon: plain mode counts the same replacements', JSON.stringify(plainMasker.stats), JSON.stringify(r.stats));

  // 11. Keywords that begin or end outside A to Z. \b knows only A-Z, digits and the underscore,
  // so these were never found and their count stayed 0.
  const kw = (keywords, text) => { const m = global.mtAnonCoreFactory().createMasker({ keywords: keywords }); return { text: m.maskChunk(text, true).anon, count: m.stats.keywords }; };
  eq('anon keywords: a word that ends with a Polish letter', JSON.stringify(kw('Poznań', 'Oddział Poznań zamówił, Poznań.')), '{"text":"Oddział [REDACTED] zamówił, [REDACTED].","count":2}');
  eq('anon keywords: a word that begins with one', kw('Żabka', 'Firma Żabka i żabka.').text, 'Firma [REDACTED] i [REDACTED].');
  eq('anon keywords: a name that ends with a full stop', kw('Acme S.A.', 'Umowa z Acme S.A. na rok').text, 'Umowa z [REDACTED] na rok');
  eq('anon keywords: a name made of signs', kw('C++', 'written in C++ and C++.').text, 'written in [REDACTED] and [REDACTED].');
  eq('anon keywords: each place is counted once', kw('Łódź', 'Łódź Łódź Łódź').count, 3);
  eq('anon keywords: inside a longer word it is left alone', kw('żabka', 'z żabkami i żabka').text, 'z żabkami i [REDACTED]');
  eq('anon keywords: a plain keyword behaves as before', JSON.stringify(kw('Core,ACME', 'Core: ACME and Cores, core.')), '{"text":"[REDACTED]: [REDACTED] and Cores, [REDACTED].","count":3}');
}

// ── Shared export helpers (public/js/components/exporters.js) ────────────────
// Pure builders attach to window/self; the browser-only download/copy wrappers
// are guarded by `typeof document`, so require() in Node loads just the builders.
console.log('\nExport helpers');
require('../public/js/components/exporters.js');
const toCsv = global.mtExportToCsv;
const toMd = global.mtExportToMarkdown;
const toHtml = global.mtExportToHtml;

const expHeader = ['Type', 'SQL'];
const expRows = [['Retrieve', 'SELECT "a$b"."id" FROM "a$b"'], ['Slow', 'x, "quoted" value']];

const csv = toCsv(expHeader, expRows);
ok('csv: header quoted', csv.split('\r\n')[0] === '"Type","SQL"', csv.split('\r\n')[0]);
ok('csv: embedded quotes doubled', csv.indexOf('""quoted"" value') !== -1, csv);
eq('csv: row count = header + data', csv.split('\r\n').length, 3);
ok('csv: uses CRLF line endings', csv.indexOf('\r\n') !== -1);

const md = toMd(expHeader, expRows);
ok('md: has separator row', md.split('\n')[1] === '|---|---|', md.split('\n')[1]);
ok('md: pipes in cells escaped', toMd(['A'], [['x|y']]).indexOf('x\\|y') !== -1);
ok('md: newlines in cells flattened', toMd(['A'], [['x\ny']]).indexOf('x y') !== -1);

const html = toHtml({ title: 'Q & <Report>', subtitle: 'sub', meta: [{ label: 'Rows', value: 2 }], columns: expHeader, rows: expRows });
ok('html: is a self-contained document', /^<!doctype html>/i.test(html) && html.indexOf('</html>') !== -1);
ok('html: no external resource references', html.indexOf('http://') === -1 && html.indexOf('https://') === -1 && html.indexOf('src=') === -1);
ok('html: title HTML-escaped', html.indexOf('Q &amp; &lt;Report&gt;') !== -1);
ok('html: cell content escaped', html.indexOf('&quot;a$b&quot;') !== -1 || html.indexOf('&quot;quoted&quot;') !== -1);
ok('html: renders a data cell', html.indexOf('<td>Retrieve</td>') !== -1);
ok('html: sections mode renders multiple tables', (function () {
  const h = toHtml({ title: 'Incident', sections: [{ title: 'SQL', columns: ['A'], rows: [['1']] }, { title: 'Microflows', columns: ['B'], rows: [['2']] }] });
  return (h.match(/<h2>/g) || []).length === 2;
})());
ok('html: empty rows → "No rows." not a broken table', toHtml({ title: 'x', columns: ['A'], rows: [] }).indexOf('No rows.') !== -1);

// ── Anonymize before export (mtAnonymizeRows / mtAnonymizeReport) ────────────
console.log('\nExport helpers — anonymize');
const anonRows = global.mtAnonymizeRows([
  ['10:00:01', 1500, 'login of bob@example.com from 10.1.2.3'],
  ['10:00:02', 20, 'object 4503599627370567 changed by bob@example.com'],
  ['10:00:03', null, 'Authorization: Bearer abc.def.ghi-123']
]);
const anonFlat = JSON.stringify(anonRows);
ok('export anon: e-mail, IP, Mendix ID and token are gone',
  !/bob@example\.com|10\.1\.2\.3|4503599627370567|abc\.def/.test(anonFlat), anonFlat);
eq('export anon: one value keeps one alias across rows', anonRows[0][2].match(/\[EMAIL-\d+\]/)[0], anonRows[1][2].match(/\[EMAIL-\d+\]/)[0]);
eq('export anon: timestamps stay', anonRows[0][0] + ' ' + anonRows[2][0], '10:00:01 10:00:03');
ok('export anon: numbers and empty cells pass through untouched', anonRows[0][1] === 1500 && anonRows[2][1] === null);
// A tool that truncates a cell can cut a value in half; the half matches no rule.
eq('export anon: the cut fragment of a truncated cell is dropped',
  global.mtAnonymizeRows([['SELECT x WHERE mail = \'john.smith@exam…']])[0][0], 'SELECT x WHERE mail = [TRUNCATED]…');
eq('export anon: a truncated cell ending in a placeholder keeps it',
  global.mtAnonymizeRows([['from 10.1.2.3…']])[0][0], 'from [IP-1]…');
eq('export anon: a cell that merely ends a sentence is left alone',
  global.mtAnonymizeRows([['Loading… done']])[0][0], 'Loading… done');

// Registration order is a security property (v1.42.0): a secret shaped like a
// UUID, an IP or an e-mail must be taken by the secret rule, or the label says
// "[EMAIL]" over a credential and the rest of the value stays readable. The
// export path runs every category at once, so each collision is checked there.
[
  ['URL password vs e-mail', 'jdbc:postgresql://svc_user:Hunter2Secret@db.internal:5432/app', 'jdbc:postgresql://svc_user:[URL_PASSWORD-1]@db.internal:5432/app'],
  ['secret vs IP', 'password=10.1.2.3', 'password=[SECRET-1]'],
  ['secret vs UUID', 'client_secret=123e4567-e89b-12d3-a456-426614174000', 'client_secret=[SECRET-1]'],
  ['secret vs e-mail', 'api_key=bob@example.com', 'api_key=[SECRET-1]'],
  ['secret vs Mendix ID', 'access_token=4503599627370567', 'access_token=[SECRET-1]'],
  ['cookie vs UUID', 'Cookie: sid=123e4567-e89b-12d3-a456-426614174000; u=bob@example.com', 'Cookie: [COOKIE-1]'],
  ['HAR header vs e-mail', '{"name": "X-Api-Key", "value": "bob@example.com"}', '{"name": "X-Api-Key", "value": "[HEADER_SECRET-1]"}'],
  ['bearer vs JWT', 'Authorization: Bearer eyJhbGciOi.eyJzdWIiOi.c2lnbmF0dXJl', null]
].forEach(function (c) {
  const out = global.mtAnonymizeRows([[c[1]]])[0][0];
  if (c[2] === null) ok('export anon order: ' + c[0], /^Authorization: \[(AUTH_TOKEN|JWT_TOKEN)-1\]$/.test(out) || /^Authorization: Bearer \[JWT_TOKEN-1\]$/.test(out), out);
  else eq('export anon order: ' + c[0], out, c[2]);
});
// The same value outside a secret context still gets its ordinary label.
eq('export anon order: a plain e-mail, IP and UUID keep their own labels',
  global.mtAnonymizeRows([['bob@example.com 10.1.2.3 123e4567-e89b-12d3-a456-426614174000']])[0][0], '[EMAIL-1] [IP-1] [UUID-1]');
// Guard on the source: the secret block is registered before every other rule.
(function () {
  const src = global.mtAnonCoreFactory.toString();
  const first = src.indexOf('addMatches(awsKeyRegex');
  const others = ['uuidRegex', 'ipv4Regex', 'emailRegex', 'macRegex', 'creditCardRegex', 'mendixIdRegex'].map(function (n) { return src.indexOf('addMatches(' + n); });
  ok('anon core: secrets are registered ahead of uuid, ip, e-mail, mac, card and Mendix ID',
    first !== -1 && others.every(function (i) { return i > first; }) && src.indexOf('addMatches(bearerRegex') < Math.min.apply(null, others), first + ' / ' + others.join(','));
})();

const anonRep = global.mtAnonymizeReport({
  title: 'Incident for bob@example.com', subtitle: 'Period: 2026-09-20 10:00:00 UTC  →  2026-09-20 10:00:04 UTC',
  note: 'reported by anna@example.com', meta: [{ label: 'Total rows', value: 2 }],
  sections: [
    { title: 'Log', subtitle: 'from 10.1.2.3', columns: ['Msg'], rows: [['bob@example.com']] },
    { title: 'SQL', columns: ['SQL'], rows: [['WHERE mail = \'bob@example.com\'']] }
  ]
});
const anonRepHtml = toHtml(anonRep.model);
ok('report anon: rows, section subtitle and notes are masked',
  !/anna@example\.com|10\.1\.2\.3/.test(anonRepHtml) && anonRepHtml.split('bob@example.com').length === 3, anonRepHtml.match(/<h1>.*?<\/section>/)[0]);
ok('report anon: the title is left as typed', anonRepHtml.indexOf('<h1>Incident for bob@example.com</h1>') !== -1);
ok('report anon: the period survives', anonRepHtml.indexOf('2026-09-20 10:00:00 UTC') !== -1);
eq('report anon: one alias for one value across sections', anonRep.model.sections[0].rows[0][0], anonRep.model.sections[1].rows[0][0].match(/\[EMAIL-\d+\]/)[0]);
eq('report anon: counts what it replaced', anonRep.total + ' / ' + anonRep.stats.email + ' / ' + anonRep.stats.ip, '4 / 3 / 1');
ok('report anon: the report says it was anonymized', anonRep.model.meta.some(function (m) { return m.label === 'Anonymized' && m.value === '4 values replaced'; }), JSON.stringify(anonRep.model.meta));

// ── Incident Report model builder (mtBuildIncidentReport) ────────────────────
console.log('\nIncident Report builder');
const buildIncident = global.mtBuildIncidentReport;
const secA = { id: 'log-viewer', title: 'Log Viewer — errors', subtitle: '2 errors', columns: ['Time', 'Msg'], rows: [['t1', 'boom'], ['t2', 'bang']], total: 2, firstMs: 1000, lastMs: 5000 };
const secB = { id: 'nginx-log', title: 'Nginx', subtitle: '1 request', columns: ['Time', 'Status'], rows: [['t3', 500]], total: 1, firstMs: 2000, lastMs: 8000 };

const model = buildIncident([secA, null, secB], { title: 'Checkout incident', notes: 'prod, morning' });
eq('incident: null sections dropped', model.sections.length, 2);
eq('incident: title carried', model.title, 'Checkout incident');
ok('incident: subtitle is the auto-summary, starting with the period', /^Period: /.test(model.subtitle), model.subtitle);
eq('incident: notes carried as the separate top-level note (not the subtitle)', model.note, 'prod, morning');
ok('incident: meta lists both source ids', model.meta.some(function (m) { return m.label === 'Sources' && /log-viewer/.test(m.value) && /nginx-log/.test(m.value); }));
ok('incident: total rows summed across sections', model.meta.some(function (m) { return m.label === 'Total rows' && m.value === 3; }));
ok('incident: default window spans min→max of section data', model.meta.some(function (m) { return m.label === 'Time window' && /1970-01-01 00:00:01.*1970-01-01 00:00:08/.test(m.value); }), JSON.stringify(model.meta[0]));

const modelWin = buildIncident([secA], { fromMs: 1500, toMs: 4000 });
ok('incident: explicit window overrides the data span', modelWin.meta.some(function (m) { return m.label === 'Time window' && /00:00:01.*00:00:04/.test(m.value); }));
eq('incident: no sections → empty sections array', buildIncident([], {}).sections.length, 0);

// The built model round-trips through the HTML exporter into a real report.
const incidentHtml = toHtml(model);
ok('incident: renders both section headings', (incidentHtml.match(/<h2>/g) || []).length === 2);
ok('incident: self-contained, no external refs', /^<!doctype html>/i.test(incidentHtml) && !/https?:\/\//.test(incidentHtml));
ok('incident: notes render as a distinct context box in the HTML', incidentHtml.indexOf('class="context"') !== -1 && incidentHtml.indexOf('prod, morning') !== -1);
ok('incident: no notes → no context box', toHtml(buildIncident([secA], {})).indexOf('class="context"') === -1);

// ── Executive summary (mtIncidentSummary) — 9.7: data-driven, no invented metrics ──
console.log('\nIncident Report — executive summary');
const summarize = global.mtIncidentSummary;
const logSecWithLevels = {
  id: 'log-viewer', title: 'Log Viewer', subtitle: '3 entries',
  columns: ['Time', 'Level', 'Node', 'Message'],
  rows: [['t1', 'ERROR', 'Core', 'x'], ['t2', 'WARN', 'Core', 'y'], ['t3', 'CRITICAL', 'Core', 'z']]
};
const lqeSecWithDurations = {
  id: 'log-query-extractor', title: 'LQE', subtitle: '3 queries',
  columns: ['Type', 'Tx-Conn', 'Timestamp', 'Duration (ms)', 'Cost', 'Rows', 'Dup', 'SQL'],
  rows: [['SELECT', 'a', 't', 50, '', '', '', 'x'], ['SELECT', 'a', 't', 1500, '', '', '', 'y'], ['SELECT', 'a', 't', 3000, '', '', '', 'z']]
};
const wsreSecWithErrors = { id: 'ws-rest-extractor', title: 'WSRE', subtitle: '5 calls · 2 with error status', columns: [], rows: [] };
const jvmSecWithDeadlock = {
  id: 'thread-dump', title: 'JVM', subtitle: '',
  columns: ['Metric', 'Value'],
  rows: [['BLOCKED', 1], ['Deadlocks detected', 2], ['Lock chains (waiting on a blocked or waiting holder)', 3]]
};

ok('summary: counts errors+critical from Log Viewer, not warnings',
  summarize([logSecWithLevels], 'W1 → W2').indexOf('2 errors') !== -1);
ok('summary: a capped section reports the errors it counted, not the rows it holds',
  summarize([Object.assign({}, logSecWithLevels, { errors: 40 })], 'W').indexOf('40 errors') !== -1);
ok('summary: counts LQE queries over 1s as slow',
  summarize([lqeSecWithDurations], 'W').indexOf('2 slow queries (>1s)') !== -1);
ok('summary: pulls WSRE failed-call count from its own subtitle',
  summarize([wsreSecWithErrors], 'W').indexOf('2 failed calls') !== -1);
ok('summary: surfaces JVM deadlocks when present',
  summarize([jvmSecWithDeadlock], 'W').indexOf('2 deadlocks') !== -1);
ok('summary: a lock chain is counted apart from a deadlock',
  summarize([jvmSecWithDeadlock], 'W').indexOf('3 lock chains') !== -1);
ok('summary: lock chains alone are no deadlock',
  summarize([{ id: 'thread-dump', title: 'JVM', subtitle: '', columns: ['Metric', 'Value'], rows: [['Deadlocks detected', 0], ['Lock chains (waiting on a blocked or waiting holder)', 1]] }], 'W').indexOf('deadlock') === -1);
eq('summary: always leads with the period', summarize([], 'X → Y'), 'Period: X → Y');
ok('summary: a source with no matching columns contributes no clause',
  summarize([{ id: 'nginx-log', title: 'n', subtitle: '', columns: ['Time', 'Status'], rows: [['t', 500]] }], 'W') === 'Period: W');

// ── Live DB — EXPLAIN live guard (Wave 6, server/livedb.js) ──────────────────
// The whitelist is the first of three safety layers (whitelist + EXPLAIN-without-
// ANALYZE + READ ONLY transaction). Pure, so it unit-tests without a database.
const livedb = require('../server/livedb.js');
ok('livedb: plain SELECT allowed', livedb.isReadOnlySelect('SELECT 1') === true);
ok('livedb: SELECT with whitespace/case allowed', livedb.isReadOnlySelect('  select * from foo where a=1  ') === true);
ok('livedb: read-only WITH…SELECT allowed', livedb.isReadOnlySelect('WITH x AS (SELECT 1) SELECT * FROM x') === true);
ok('livedb: single trailing semicolon allowed', livedb.isReadOnlySelect('SELECT 1;') === true);
ok('livedb: leading block comment allowed', livedb.isReadOnlySelect('/* c */ SELECT 1') === true);
ok('livedb: leading line comment allowed', livedb.isReadOnlySelect('-- c\nSELECT 1') === true);
ok('livedb: leading paren allowed', livedb.isReadOnlySelect('(SELECT 1)') === true);
ok('livedb: DELETE keyword inside a string literal still read-only', livedb.isReadOnlySelect("SELECT * FROM audit WHERE action='DELETE'") === true);
// Comments are cut only outside literals and quoted identifiers.
eq('livedb: a -- inside a literal is data, not a comment', livedb.stripSqlComments("SELECT '--hello' FROM t"), "SELECT '--hello' FROM t");
eq('livedb: a /* inside a literal is data', livedb.stripSqlComments("SELECT '/* x */' FROM t"), "SELECT '/* x */' FROM t");
eq('livedb: a -- inside a quoted identifier is data', livedb.stripSqlComments('SELECT "a--b" FROM t'), 'SELECT "a--b" FROM t');
eq('livedb: an escaped quote does not end the literal', livedb.stripSqlComments("SELECT 'it''s -- fine' FROM t"), "SELECT 'it''s -- fine' FROM t");
eq('livedb: a real comment after a literal is still cut', livedb.stripSqlComments("SELECT 'a' -- note\nFROM t").replace(/\s+/g, ' '), "SELECT 'a' FROM t");
eq('livedb: a real block comment is still cut', livedb.stripSqlComments('SELECT /* c */ 1').replace(/\s+/g, ' '), 'SELECT 1');
ok('livedb: SELECT with a -- literal is read-only', livedb.isReadOnlySelect("SELECT '--hello'") === true);
ok('livedb: CTE with the word update in a literal is accepted', livedb.isReadOnlySelect("WITH x AS (SELECT 'update' AS a) SELECT * FROM x") === true);
ok('livedb: CTE with a real DELETE is still refused', livedb.isReadOnlySelect('WITH d AS (DELETE FROM t RETURNING *) SELECT * FROM d') === false);
ok('livedb: a comment before DELETE does not hide it', livedb.isReadOnlySelect('WITH d AS (/* x */ DELETE FROM t RETURNING *) SELECT * FROM d') === false);
ok('livedb: a literal ending in -- cannot swallow a DELETE after it', livedb.isReadOnlySelect("WITH d AS (SELECT '--' AS a), e AS (DELETE FROM t RETURNING *) SELECT * FROM e") === false);
// ── JDBC placeholders (wave 24) ─────────────────────────────────────────────
// Mendix logs its SQL with `?`, not `$1`, so every query the Log Query Extractor
// hands to "Run EXPLAIN live" used to die on a syntax error. Measured on two
// production logs: 1970/1985 and 1208/1209 statements carry at least one.
const nph = livedb.normalizeParamPlaceholders;
eq('livedb: a single ? becomes $1', nph('SELECT * FROM t WHERE a = ?').sql, 'SELECT * FROM t WHERE a = $1');
eq('livedb: placeholders are numbered in order', nph('SELECT * FROM t WHERE a = ? AND b = ?').sql,
  'SELECT * FROM t WHERE a = $1 AND b = $2');
eq('livedb: the count is reported', nph('SELECT ? , ? , ?').count, 3);
eq('livedb: a query without placeholders is untouched', nph('SELECT 1').sql, 'SELECT 1');
eq('livedb: ...and reports zero', nph('SELECT 1').count, 0);
// A '?' inside a literal is data, not a placeholder.
eq('livedb: ? inside a string literal is left alone', nph("SELECT * FROM t WHERE q = 'why?'").sql,
  "SELECT * FROM t WHERE q = 'why?'");
eq('livedb: ...and is not counted', nph("SELECT * FROM t WHERE q = 'why?'").count, 0);
// Mendix double-quotes every identifier, so identifier handling is not optional.
eq('livedb: ? inside a quoted identifier is left alone', nph('SELECT "od?d" FROM t WHERE a = ?').sql,
  'SELECT "od?d" FROM t WHERE a = $1');
eq('livedb: escaped quotes inside a literal do not end it',
  nph("SELECT * FROM t WHERE a = 'it''s ?' AND b = ?").sql,
  "SELECT * FROM t WHERE a = 'it''s ?' AND b = $2".replace('$2', '$1'));
// An already-numbered query keeps its numbering but still reports a count, so
// runExplain picks GENERIC_PLAN rather than a plain EXPLAIN that would fail.
eq('livedb: existing $n placeholders are counted, not renumbered', nph('SELECT * FROM t WHERE a = $1 AND b = $2').count, 2);
eq('livedb: ...and the text is unchanged', nph('SELECT * FROM t WHERE a = $1').sql, 'SELECT * FROM t WHERE a = $1');
// Real Mendix shape: dollar signs live in table names, and must not be mistaken
// for placeholders.
eq('livedb: a Mendix $ table name is not a placeholder',
  nph('SELECT "sales$ticket"."id" FROM "sales$ticket" WHERE "id" = ?').count, 1);

ok('livedb: multi-statement rejected', livedb.isReadOnlySelect('SELECT 1; DROP TABLE t') === false);
ok('livedb: UPDATE rejected', livedb.isReadOnlySelect('UPDATE t SET a=1') === false);
ok('livedb: DELETE rejected', livedb.isReadOnlySelect('DELETE FROM t') === false);
ok('livedb: DROP rejected', livedb.isReadOnlySelect('DROP TABLE t') === false);
ok('livedb: comment hiding a write rejected', livedb.isReadOnlySelect('/* x */ DROP TABLE t') === false);
ok('livedb: data-modifying CTE rejected', livedb.isReadOnlySelect('WITH d AS (DELETE FROM t RETURNING 1) SELECT * FROM d') === false);
ok('livedb: empty rejected', livedb.isReadOnlySelect('') === false);
ok('livedb: non-string rejected', livedb.isReadOnlySelect(null) === false);

// ── Live DB — Index Advisor (Wave 6 R2, server/livedb.js) ───────────────────
// The advisor's central rule: usage counters are worthless on a cold database,
// structural findings are not. These fixtures pin both halves of that split.
function ixFix(over) {
  return Object.assign({
    schema: 'public', table: 'orders', name: 'idx_a', idxScan: 100,
    indexBytes: 1048576, tableBytes: 10485760, isUnique: false, isPrimary: false,
    isValid: true, keyAtts: 1, am: 'btree', predicate: '', keyColumns: 'customer_id',
    indexdef: 'CREATE INDEX idx_a ON orders (customer_id)'
  }, over || {});
}
function tbFix(over) {
  return Object.assign({
    schema: 'public', table: 'orders', seqScan: 0, seqTupRead: 0,
    idxScan: 1000, liveTuples: 50000, tableBytes: 10485760
  }, over || {});
}
// A warm window: plenty of scans, reset well in the past.
const WARM = { statsSince: '2026-07-01T00:00:00Z', nowMs: Date.parse('2026-07-19T00:00:00Z'), totalIdxScan: 500000, totalSeqScan: 100 };
function advise(indexes, tables, over) {
  return livedb.buildIndexAdvice(Object.assign({ indexes: indexes, tables: tables || [] }, WARM, over || {}));
}

// -- statistics window assessment --
eq('advisor: cold database → no confidence',
  livedb.assessStatsWindow({ totalIdxScan: 8, totalSeqScan: 26, statsSince: '2026-07-19T12:00:00Z', nowMs: Date.parse('2026-07-19T13:00:00Z') }).confidence, 'none');
eq('advisor: warm but young window → low confidence',
  livedb.assessStatsWindow({ totalIdxScan: 90000, totalSeqScan: 10, statsSince: '2026-07-19T00:00:00Z', nowMs: Date.parse('2026-07-19T06:00:00Z') }).confidence, 'low');
eq('advisor: few scans over a long window → low confidence',
  livedb.assessStatsWindow({ totalIdxScan: 200, totalSeqScan: 10, statsSince: '2026-06-01T00:00:00Z', nowMs: Date.parse('2026-07-19T00:00:00Z') }).confidence, 'low');
eq('advisor: long warm window → ok',
  livedb.assessStatsWindow({ totalIdxScan: 500000, totalSeqScan: 100, statsSince: '2026-06-01T00:00:00Z', nowMs: Date.parse('2026-07-19T00:00:00Z') }).confidence, 'ok');
ok('advisor: withheld verdict always explains itself',
  /almost no queries/.test(livedb.assessStatsWindow({ totalIdxScan: 1, totalSeqScan: 1 }).reason));

// -- the cold-copy trap: a restored copy must NOT be told to drop 597 indexes --
const coldAdvice = livedb.buildIndexAdvice({
  indexes: [ixFix({ idxScan: 0 }), ixFix({ name: 'idx_b', idxScan: 0, keyColumns: 'status' })],
  tables: [tbFix({ seqScan: 20, idxScan: 0 })],
  totalIdxScan: 8, totalSeqScan: 26,
  statsSince: '2026-07-19T12:00:00Z', nowMs: Date.parse('2026-07-19T13:00:00Z')
});
eq('advisor: cold DB suppresses every unused-index finding',
  coldAdvice.findings.filter(function (f) { return f.kind === 'unused-index'; }).length, 0);
eq('advisor: cold DB suppresses seq-scan findings too',
  coldAdvice.findings.filter(function (f) { return f.kind === 'seq-scan-heavy'; }).length, 0);

// -- unused indexes, once the window earns it --
const unused = advise([ixFix({ idxScan: 0 })]);
eq('advisor: warm window reports the unused index', unused.findings.length, 1);
eq('advisor: unused index is usage-based, not structural', unused.findings[0].structural, false);
ok('advisor: unused finding warns against reading dev counters',
  unused.findings[0].verify.some(function (v) { return /PRODUCTION/.test(v); }));
ok('advisor: unused finding warns that Studio Pro recreates the index',
  unused.findings[0].verify.some(function (v) { return /Studio Pro/.test(v); }));
// Mendix regenerates association indexes on every deploy — a DROP is temporary.
ok('advisor: Mendix association index carries the deploy warning',
  /recreates it on every deploy/.test(
    advise([ixFix({ idxScan: 0, table: 'eshop$order', name: 'idx_eshop$order_eshop$customer_order' })]).findings[0].mendixNote));
ok('advisor: other Mendix tables still get the Studio Pro note',
  /Studio Pro/.test(advise([ixFix({ idxScan: 0, table: 'eshop$order', name: 'custom_ix' })]).findings[0].mendixNote));
eq('advisor: non-Mendix table gets no Mendix note',
  advise([ixFix({ idxScan: 0, table: 'plain_table', name: 'custom_ix' })]).findings[0].mendixNote, null);
eq('advisor: primary key is never reported as unused',
  advise([ixFix({ idxScan: 0, isPrimary: true, isUnique: true })]).findings.length, 0);
eq('advisor: unique constraint index is never reported as unused',
  advise([ixFix({ idxScan: 0, isUnique: true })]).findings.length, 0);
eq('advisor: tiny unused index is below the noise floor',
  advise([ixFix({ idxScan: 0, indexBytes: 8192 })]).findings.length, 0);
eq('advisor: a scanned index is not reported', advise([ixFix({ idxScan: 1 })]).findings.length, 0);

// -- structural findings survive a cold window --
const coldDup = livedb.buildIndexAdvice({
  indexes: [ixFix({ name: 'idx_a', idxScan: 0 }), ixFix({ name: 'idx_dup', idxScan: 0 })],
  tables: [], totalIdxScan: 2, totalSeqScan: 2
});
eq('advisor: duplicate index reported even on a cold database', coldDup.findings.length, 1);
eq('advisor: duplicate is flagged structural', coldDup.findings[0].kind, 'duplicate-index');
eq('advisor: identical pair reported once, not twice',
  advise([ixFix({ name: 'idx_a' }), ixFix({ name: 'idx_dup' })]).findings.length, 1);

// -- prefix redundancy --
const redundant = advise([
  ixFix({ name: 'idx_narrow', keyColumns: 'customer_id', keyAtts: 1 }),
  ixFix({ name: 'idx_wide', keyColumns: 'customer_id,created_at', keyAtts: 2 })
]);
eq('advisor: prefix index flagged redundant', redundant.findings[0].kind, 'redundant-index');
eq('advisor: the narrow index is the one named', redundant.findings[0].index, 'idx_narrow');
eq('advisor: wider index is not redundant against the narrow one',
  redundant.findings.filter(function (f) { return f.index === 'idx_wide'; }).length, 0);
eq('advisor: non-prefix column order is not redundant',
  advise([ixFix({ name: 'i1', keyColumns: 'created_at', keyAtts: 1 }),
          ixFix({ name: 'i2', keyColumns: 'customer_id,created_at', keyAtts: 2 })]).findings.length, 0);
eq('advisor: unique index is never redundant against a wider one',
  advise([ixFix({ name: 'uq', keyColumns: 'email', keyAtts: 1, isUnique: true }),
          ixFix({ name: 'wide', keyColumns: 'email,tenant', keyAtts: 2 })]).findings.length, 0);
eq('advisor: different access methods are not duplicates',
  advise([ixFix({ name: 'b', am: 'btree' }), ixFix({ name: 'g', am: 'gin' })]).findings.length, 0);
eq('advisor: partial indexes with different predicates are not duplicates',
  advise([ixFix({ name: 'p1', predicate: 'active' }), ixFix({ name: 'p2', predicate: 'NOT active' })]).findings.length, 0);
eq('advisor: same predicate still duplicates',
  advise([ixFix({ name: 'p1', predicate: 'active' }), ixFix({ name: 'p2', predicate: 'active' })]).findings.length, 1);
eq('advisor: indexes on different tables are never compared',
  advise([ixFix({ name: 'x', table: 'orders' }), ixFix({ name: 'y', table: 'invoices' })]).findings.length, 0);
// Expression indexes resolve partially — treating (a, lower(b)) as (a) would be
// a false duplicate against a plain index on a.
eq('advisor: partially resolved expression index is not compared',
  advise([ixFix({ name: 'plain', keyColumns: 'customer_id', keyAtts: 1 }),
          ixFix({ name: 'expr', keyColumns: 'customer_id', keyAtts: 2 })]).findings.length, 0);

// Same column names, but one of the two serves queries the other cannot.
[
  ['a different sort direction', { options: '0 0' }, { options: '0 3' }],
  ['a different operator class', { opclasses: '3124 3126' }, { opclasses: '3124 4217' }],
  ['a different collation', { collations: '0 100' }, { collations: '0 950' }],
  ['INCLUDE columns', { allAtts: 3 }, { allAtts: 2 }]
].forEach(function (c) {
  const two = { keyColumns: 'a,b', keyAtts: 2, allAtts: 2 };
  eq('advisor: ' + c[0] + ' is not a duplicate',
    advise([ixFix(Object.assign({}, two, { name: 'i1' }, c[1])), ixFix(Object.assign({}, two, { name: 'i2' }, c[2]))]).findings.length, 0);
});
eq('advisor: a varchar_pattern_ops index is not a redundant prefix',
  advise([ixFix({ name: 'like', opclasses: '4217' }), ixFix({ name: 'wide', keyColumns: 'customer_id,b', keyAtts: 2, opclasses: '3126 3124' })]).findings.length, 0);
eq('advisor: the same traits still make a redundant prefix',
  advise([ixFix({ name: 'a', opclasses: '3126', options: '0' }), ixFix({ name: 'ab', keyColumns: 'customer_id,b', keyAtts: 2, opclasses: '3126 3124', options: '0 3' })]).findings[0].index, 'a');
eq('advisor: the prefix rule is for btree only',
  advise([ixFix({ name: 'g1', am: 'gist' }), ixFix({ name: 'g2', am: 'gist', keyColumns: 'customer_id,b', keyAtts: 2 })]).findings.length, 0);
eq('advisor: an index of an exclusion constraint is never redundant',
  advise([ixFix({ name: 'ex', am: 'gist', isExclusion: true }), ixFix({ name: 'plain', am: 'gist' })]).findings.map(function (f) { return f.index; }).join(), 'plain');
eq('advisor: an invalid index does not make a working one redundant',
  advise([ixFix({ name: 'works' }), ixFix({ name: 'broken', isValid: false, keyColumns: 'customer_id,b', keyAtts: 2 })]).findings.map(function (f) { return f.kind; }).join(), 'invalid-index');
[[0, 1], [1, 0]].forEach(function (order) {
  const pair = [ixFix({ name: 'orders_pkey', isPrimary: true, isUnique: true, keyColumns: 'id' }), ixFix({ name: 'idx_id', keyColumns: 'id' })];
  eq('advisor: a duplicate of the primary key is found, key listed ' + (order[0] ? 'second' : 'first'),
    advise(order.map(function (i) { return pair[i]; })).findings.map(function (f) { return f.kind + ' ' + f.index; }).join(), 'duplicate-index idx_id');
});

// -- invalid index --
const invalid = advise([ixFix({ isValid: false, idxScan: 0 })]);
eq('advisor: invalid index reported once', invalid.findings.length, 1);
eq('advisor: invalid index outranks unused', invalid.findings[0].kind, 'invalid-index');
eq('advisor: invalid index is structural', invalid.findings[0].structural, true);

// -- sequential scan pressure --
const seqHeavy = advise([], [tbFix({ seqScan: 500, seqTupRead: 25000000, idxScan: 10, liveTuples: 50000 })]);
eq('advisor: seq-scan-heavy table reported', seqHeavy.findings[0].kind, 'seq-scan-heavy');
ok('advisor: seq-scan finding points at EXPLAIN live',
  seqHeavy.findings[0].verify.some(function (v) { return /EXPLAIN live/.test(v); }));
eq('advisor: small table is allowed to be seq-scanned',
  advise([], [tbFix({ seqScan: 500, seqTupRead: 50000, idxScan: 0, liveTuples: 200 })]).findings.length, 0);
eq('advisor: a handful of seq scans is noise',
  advise([], [tbFix({ seqScan: 10, seqTupRead: 500000, idxScan: 0 })]).findings.length, 0);
eq('advisor: index-dominated table is fine',
  advise([], [tbFix({ seqScan: 100, seqTupRead: 5000000, idxScan: 100000 })]).findings.length, 0);

// -- ordering, summary, data-driven empty state --
const mixedIdx = advise([
  ixFix({ name: 'small_unused', idxScan: 0, indexBytes: 1048576 }),
  ixFix({ name: 'big_unused', idxScan: 0, indexBytes: 99999999, keyColumns: 'note', keyAtts: 1 }),
  ixFix({ name: 'broken', isValid: false, keyColumns: 'other', keyAtts: 1 })
]);
eq('advisor: high severity sorts first', mixedIdx.findings[0].severity, 'high');
eq('advisor: within a severity the biggest index wins', mixedIdx.findings[1].index, 'big_unused');
ok('advisor: reclaimable storage is summed and labelled',
  mixedIdx.summary.reclaimableBytes > 99999999 && /MB/.test(mixedIdx.summary.reclaimableLabel));
const clean = advise([ixFix({ idxScan: 500 })], [tbFix()]);
eq('advisor: healthy database yields zero findings', clean.findings.length, 0);
eq('advisor: healthy database still reports what it inspected', clean.summary.indexCount, 1);
eq('advisor: no pg_stat_statements degrades rather than fails',
  livedb.buildIndexAdvice({ indexes: [], tables: [] }).statements.available, false);
eq('advisor: empty input is not an error', livedb.buildIndexAdvice({}).findings.length, 0);

// ── Mendix platform tables are not advice (wave 27.5) ───────────────────────
// The System module is read-only in Studio Pro: an index on System.User cannot
// be added, and the association that generated one cannot be removed. So the
// advisor used to print a DROP INDEX nobody may run beside a "change it on the
// entity in Studio Pro" that is not possible. Measured on a real 11.12
// database: 14 of 14 findings were of that kind — the whole report.
ok('advisor: system$ is a platform table', livedb.isPlatformTable('public.system$user'));
ok('advisor: mendixsystem$ is a platform table', livedb.isPlatformTable('public.mendixsystem$entity'));
ok('advisor: an unqualified platform name is recognised too', livedb.isPlatformTable('system$userrole'));
ok('advisor: an application table is not one', !livedb.isPlatformTable('public.sales$order'));
// The prefix has to be the module, not a substring: a module actually named
// `MySystem` or `SystemHealth` is the user's own and stays in the report.
ok('advisor: a module whose name merely ends in "system" is not platform',
  !livedb.isPlatformTable('public.mysystem$order'));
ok('advisor: a module named SystemHealth is not platform',
  !livedb.isPlatformTable('public.systemhealth$check'));
ok('advisor: an empty table name is not platform', !livedb.isPlatformTable(''));

(function () {
  // Two indexes, both never scanned: one on a platform table, one on the
  // application's own. Only the second may reach the user.
  const mkIndex = function (schema, table, name) {
    return {
      schema: schema, table: table, name: name, indexdef: 'CREATE INDEX ' + name,
      idxScan: 0, indexBytes: 64 * 1024, tableBytes: 128 * 1024,
      isPrimary: false, isUnique: false, isValid: true, keyColumns: ['a']
    };
  };
  const advice = livedb.buildIndexAdvice({
    indexes: [
      mkIndex('public', 'system$userrole', 'idx_system$userrole_name_asc'),
      mkIndex('public', 'sales$order', 'idx_sales$order_status')
    ],
    tables: [],
    totalIdxScan: 500, totalSeqScan: 100,
    statsSince: '2026-01-01T00:00:00Z', nowMs: Date.parse('2026-09-08T00:00:00Z')
  });
  eq('advisor: the platform finding is dropped', advice.findings.length, 1);
  eq('advisor: ...and the application one survives', advice.findings[0].table, 'public.sales$order');
  // The count is what keeps "no findings" from meaning two different things.
  eq('advisor: ...but the count is still reported', advice.summary.platformFindingCount, 1);
  eq('advisor: the headline count follows what is shown', advice.summary.findingCount, 1);
  // Reclaimable storage must describe what the user can actually reclaim.
  eq('advisor: reclaimable storage excludes the dropped finding', advice.summary.reclaimableBytes, 64 * 1024);
})();

// -- table→entity translation in the Error Decoder (fed by the live model) --
// PostgreSQL names tables, developers think in entities. Only active once a
// model has been loaded; with no map the section stays absent (data principle).
const edxMap = global.edxMapTables;
const EDX_TBL = { 'eshop$order': 'eShop.Order', 'eshop$orderline': 'eShop.OrderLine' };
eq('errdec/model: no map loaded → no translation', edxMap('duplicate key in eshop$order', null).length, 0);
eq('errdec/model: table in the message is translated',
  edxMap('ERROR: duplicate key value violates unique constraint on eshop$order', EDX_TBL)[0].entity, 'eShop.Order');
eq('errdec/model: unrelated message translates nothing',
  edxMap('java.lang.OutOfMemoryError: Java heap space', EDX_TBL).length, 0);
eq('errdec/model: matching is case-insensitive',
  edxMap('constraint on ESHOP$ORDER failed', EDX_TBL).length, 1);
// The longer table name must be reported first, otherwise `eshop$orderline`
// gets described as `eShop.Order`.
eq('errdec/model: most specific table first',
  edxMap('violation on eshop$orderline', EDX_TBL)[0].entity, 'eShop.OrderLine');

// Two sources now name tables: the live database (every persistable entity) and
// the deployment model (every entity the client queries, no connection needed).
// Merged, because either alone leaves gaps — and the database wins a clash,
// since it reads the schema that exists rather than the name Mendix would use.
(function () {
  const edxTableMap = global.edxTableMap;
  const savedOps = global.window._mxOpsIndex;
  const savedLive = global.window._mxTableMap;

  global.window._mxOpsIndex = null; global.window._mxTableMap = null;
  eq('errdec/model: neither source loaded → no map', edxTableMap(), null);

  global.window._mxOpsIndex = { byTable: { 'sales$order': 'Sales.Order' } };
  eq('errdec/model: the deployment model alone provides a map',
    edxTableMap()['sales$order'], 'Sales.Order');

  global.window._mxTableMap = { 'sales$invoice': 'Sales.Invoice' };
  eq('errdec/model: both sources merge', Object.keys(edxTableMap()).length, 2);

  global.window._mxTableMap = { 'sales$order': 'Billing.Order' };
  eq('errdec/model: the live database wins a clash',
    edxTableMap()['sales$order'], 'Billing.Order');

  global.window._mxOpsIndex = savedOps; global.window._mxTableMap = savedLive;
})();

// The decoded message is carried on the result so the table section can search
// it. Before this, it searched `matchedText` — the matched signature clipped to
// 240 chars, which for the unique-constraint rule is `ERROR: duplicate key
// value` and never contains a table name. The section could therefore almost
// never appear, model loaded or not.
(function () {
  const decoded = global.edxDecode(
    'ERROR: duplicate key value violates unique constraint on "eshop$order"');
  ok('errdec: the decoded message is carried on the result',
    typeof decoded.input.text === 'string' && /eshop\$order/.test(decoded.input.text));
  ok('errdec: a table in the message is out of reach of matchedText alone',
    decoded.matches.length > 0 && edxMap(decoded.matches[0].matchedText, EDX_TBL).length === 0);
  eq('errdec: ...but is found in the message',
    edxMap(decoded.input.text, EDX_TBL)[0].entity, 'eShop.Order');
})();

// ── Insights "Error mechanisms" card (wave 40) ───────────────────────────────
// Needs the decoder, so it lives here rather than with the other Insights tests
// (which run before error-decoder.js is loaded and therefore never see it).
(function () {
  const recs = parser.parse(insLog + '\n' +
    // Same text as the session-bloat card, but at ERROR: no card takes it, and
    // its mechanism owns a card — so it must not reach this one either.
    '2026-07-18T09:00:20.000000 ' + P + '   ERROR - RequestStatistics: Request state size of 999 objects exceeds the threshold of 300 objects.').records;
  const mc = logInsights(recs).categories.find(function (c) { return c.key === 'error-mechanisms'; });
  ok('mechanisms: card appears when the decoder recognizes a record', !!mc);
  if (!mc) return;
  const byMech = {};
  mc.items.forEach(function (it) { byMech[it.filter.mech] = it; });
  eq('mechanisms: SAML_SSO null grouped under its rule', byMech['saml-empty-error'] && byMech['saml-empty-error'].count, 3);
  eq('mechanisms: unmatched Core warnings kept as one row', byMech['(unrecognized)'] && byMech['(unrecognized)'].count, 2);
  ok('mechanisms: unrecognized row is pinned (always listed)', byMech['(unrecognized)'].pinned === true);
  eq('mechanisms: card counts mechanism + unrecognized only', mc.count, 5);
  eq('mechanisms: an ERROR among them → error severity', mc.severity, 'error');
  ok('mechanisms: records another card took are left out (Access denied, TaskQueue …)',
    recs.filter(function (r) { return /attempted to execute|Failed to execute task/.test(r.message || r.msg); })
      .every(function (r) { return r._edxMech === null; }));
  const own = ['mx-request-state-size', 'mx-widget-missing-parameter', 'mx-taskqueue-failed', 'mx-slow-query-warning'];
  ok('mechanisms: the four skipped ids still exist in the ruleset',
    own.every(function (id) { return global.EDX_RULES.some(function (r) { return r.id === id; }); }));
  ok('mechanisms: mechanisms with their own card never listed',
    own.every(function (id) { return !byMech[id]; }));
  // The stream filter reads the cached id: the card's filter must select
  // exactly the records the card counted — no more, no fewer.
  const set = new Set(mc.filter.mech.split(','));
  eq('mechanisms: card filter selects exactly the counted records',
    recs.filter(function (r) { return set.has(r._edxMech); }).length, mc.count);

  const plain = parser.parse([
    '2026-07-18T09:00:00.000000 ' + P + '   ERROR - Core: something nobody wrote a rule for',
    '2026-07-18T09:00:01.000000 ' + P + '   ERROR - Core: something nobody wrote a rule for'
  ].join('\n')).records;
  ok('mechanisms: no card when nothing is recognized (hotspot card already lists these)',
    !logInsights(plain).categories.some(function (c) { return c.key === 'error-mechanisms'; }));
})();

// ── Live DB — Domain Model from database (Wave 6 R3, server/livedb.js) ──────
// Two facts decide whether the generated diagram is right or merely plausible:
// where the FK column lives (parent's table, NOT association.table_name — they
// differ on Mendix 9) and which side is "one" (the child, because the parent
// holds the FK). Both are pinned here.
const DM_ENTITIES = [
  { id: 'e1', entityName: 'eShop.Category', tableName: 'eshop$category' },
  { id: 'e2', entityName: 'eShop.Product', tableName: 'eshop$product' },
  { id: 'e3', entityName: 'System.Image', tableName: 'system$image', superEntityId: 'e4' },
  { id: 'e4', entityName: 'System.FileDocument', tableName: 'system$filedocument' },
  { id: 'e5', entityName: 'Sales.Tag', tableName: 'sales$tag' }
];
const DM_ATTRS = [
  { entityId: 'e2', attributeName: 'Name', columnName: 'name', type: 30, length: 200 },
  { entityId: 'e2', attributeName: 'Price', columnName: 'price', type: 5, length: 0 },
  { entityId: 'e2', attributeName: 'Active', columnName: 'active', type: 10, length: 0 },
  { entityId: 'e1', attributeName: 'Code', columnName: 'code', type: 3, length: 0 },
  { entityId: 'e9', attributeName: 'Orphan', columnName: 'orphan', type: 30, length: 0 }
];
// Category_Product: FK column lives on the PRODUCT (parent) table.
const DM_COLUMN_ASSOC = {
  associationName: 'eShop.Category_Product', tableName: 'eshop$product',
  parentEntityId: 'e2', childEntityId: 'e1',
  parentColumnName: 'id', childColumnName: 'eshop$category_product'
};
// Mendix 9 shape: table_name names the COLUMN and matches no table at all.
const DM_MX9_ASSOC = {
  associationName: 'System.owner', tableName: 'system$owner',
  parentEntityId: 'e2', childEntityId: 'e1',
  parentColumnName: 'id', childColumnName: 'system$owner'
};
const DM_JUNCTION_ASSOC = {
  associationName: 'Sales.Product_Tag', tableName: 'sales$product_tag',
  parentEntityId: 'e2', childEntityId: 'e5',
  parentColumnName: 'eshop$productid', childColumnName: 'sales$tagid'
};
function dm(assocs, uniqueColumns) {
  return livedb.buildDomainModel({
    entities: DM_ENTITIES, attributes: DM_ATTRS,
    associations: assocs || [], uniqueColumns: uniqueColumns || []
  });
}

// -- entities, attributes, types --
const dmBase = dm();
eq('domain: entities reconstructed', dmBase.stats.entityCount, 5);
eq('domain: module split from Module.Entity', dmBase.entities[0].module, 'eShop');
eq('domain: short name split from Module.Entity', dmBase.entities[0].shortName, 'Category');
eq('domain: attributes attached to their entity',
  dmBase.entities.find(function (e) { return e.name === 'eShop.Product'; }).attributes.length, 3);
eq('domain: orphan attribute row ignored', dmBase.stats.attributeCount, 4);
eq('domain: inheritance resolved to the super entity name',
  dmBase.entities.find(function (e) { return e.name === 'System.Image'; }).superName, 'System.FileDocument');
eq('domain: inherited entities counted', dmBase.stats.inheritedCount, 1);
eq('domain: table→entity map for the Error Decoder', dmBase.tableMap['eshop$product'], 'eShop.Product');
// Type codes, empirically confirmed on Mendix 9.24 and 11.12.
eq('domain: type 30 is String with length', livedb.mxTypeName(30, 200), 'String(200)');
eq('domain: type 30 without length stays String', livedb.mxTypeName(30, 0), 'String');
eq('domain: type 5 is Decimal', livedb.mxTypeName(5, 0), 'Decimal');
eq('domain: type 10 is Boolean', livedb.mxTypeName(10, 0), 'Boolean');
eq('domain: type 20 is DateTime', livedb.mxTypeName(20, 0), 'DateTime');
eq('domain: type 40 is Enum', livedb.mxTypeName(40, 8), 'Enum');
eq('domain: type 0 is AutoNumber', livedb.mxTypeName(0, 0), 'AutoNumber');
eq('domain: unknown type code is surfaced, not guessed', livedb.mxTypeName(99, 0), 'Type99');

// -- column-stored association: direction and FK location --
const dmCol = dm([DM_COLUMN_ASSOC]);
const aCol = dmCol.associations[0];
eq('domain: column storage detected via parent_column_name=id', aCol.storage, 'column');
// The parent holds the FK, so the CHILD is the "1" side. Reversing this flips
// every relationship in the diagram.
eq('domain: child entity is the ONE side', aCol.one, 'eShop.Category');
eq('domain: parent entity is the MANY side', aCol.many, 'eShop.Product');
eq('domain: column association is 1-* without a unique index', aCol.cardinality, '1-*');
eq('domain: FK table is the parent entity table', aCol.table, 'eshop$product');
// Mendix 9: association.table_name is the column name and matches no table.
const aMx9 = dm([DM_MX9_ASSOC]).associations[0];
eq('domain: Mx9 FK table resolved from the parent entity, not table_name', aMx9.table, 'eshop$product');
eq('domain: Mx9 association still directed child→one', aMx9.one, 'eShop.Category');
// A unique index on the FK column makes it 1-1.
eq('domain: unique FK column upgrades 1-* to 1-1',
  dm([DM_COLUMN_ASSOC], ['eshop$product|eshop$category_product']).associations[0].cardinality, '1-1');
eq('domain: a unique index on an unrelated column changes nothing',
  dm([DM_COLUMN_ASSOC], ['eshop$product|name']).associations[0].cardinality, '1-*');

// -- junction-table association --
const aJun = dm([DM_JUNCTION_ASSOC]).associations[0];
eq('domain: junction storage detected', aJun.storage, 'junction');
eq('domain: junction without unique indexes is *-*', aJun.cardinality, '*-*');
eq('domain: junction table name kept', aJun.table, 'sales$product_tag');
eq('domain: junction records both FK columns', aJun.columns.length, 2);
// Unique on the child column means each child links to at most one parent.
const aJunChildU = dm([DM_JUNCTION_ASSOC], ['sales$product_tag|sales$tagid']).associations[0];
eq('domain: unique child column makes it 1-*', aJunChildU.cardinality, '1-*');
eq('domain: with a unique child column the parent is the ONE side', aJunChildU.one, 'eShop.Product');
const aJunParentU = dm([DM_JUNCTION_ASSOC], ['sales$product_tag|eshop$productid']).associations[0];
eq('domain: unique parent column also yields 1-*', aJunParentU.cardinality, '1-*');
eq('domain: with a unique parent column the child is the ONE side', aJunParentU.one, 'Sales.Tag');
eq('domain: both columns unique yields 1-1',
  dm([DM_JUNCTION_ASSOC], ['sales$product_tag|sales$tagid', 'sales$product_tag|eshop$productid']).associations[0].cardinality, '1-1');
// An association whose entity is missing must not invent a node.
eq('domain: association with an unknown entity is dropped',
  dm([{ associationName: 'X.Broken', tableName: 't', parentEntityId: 'zz', childEntityId: 'e1', parentColumnName: 'id', childColumnName: 'c' }]).associations.length, 0);

// -- modules and stats --
const dmFull = dm([DM_COLUMN_ASSOC, DM_JUNCTION_ASSOC]);
eq('domain: modules aggregated', dmFull.stats.moduleCount, 3);
eq('domain: modules sorted by entity count', dmFull.modules[0].name, 'eShop');
eq('domain: cardinality distribution counted', dmFull.stats.cardinality['*-*'], 1);
eq('domain: empty input is not an error', livedb.buildDomainModel({}).stats.entityCount, 0);

// -- projection into the Architecture tool's JSON shape --
const arch = livedb.domainModelToArchJson(dmFull);
eq('domain→arch: every entity projected', arch.entities.length, 5);
eq('domain→arch: entity uses the short name', arch.entities[0].name, 'Category');
eq('domain→arch: attributes carry a rendered type',
  arch.entities.find(function (e) { return e.name === 'Product'; }).attributes.find(function (a) { return a.name === 'Name'; }).type, 'String(200)');
eq('domain→arch: inheritance projected', arch.entities.find(function (e) { return e.name === 'Image'; }).extends, 'System.FileDocument');
eq('domain→arch: association parent is the ONE side',
  arch.associations.find(function (a) { return a.name === 'Category_Product'; }).parent, 'Category');
eq('domain→arch: association child is the MANY side',
  arch.associations.find(function (a) { return a.name === 'Category_Product'; }).child, 'Product');
// Filtering matters: a 338-entity model is unreadable as a single diagram.
const archEshop = livedb.domainModelToArchJson(dmFull, ['eShop']);
eq('domain→arch: module filter narrows entities', archEshop.entities.length, 2);
eq('domain→arch: association kept when both ends survive the filter',
  archEshop.associations.length, 1);
const archSales = livedb.domainModelToArchJson(dmFull, ['Sales']);
eq('domain→arch: association dropped when one end is filtered out',
  archSales.associations.length, 0);

// ── Live DB — seed schema: what the ids of each table are built from ────────
// A fake pg client: the entity has short_id 7, its table also holds a row of a
// specialisation (short_id 9), which must not move the entity's own sequence.
async function runSeedSchemaTests() {
  const own = (7n << 48n) + 130n * 128n + 5n;
  function client(withIdentifiers) {
    return function () {
      this.connect = this.end = async function () {};
      this.query = async function (sql, params) {
        if (/information_schema\.columns/.test(sql) && /mendixsystem\$entityidentifier/.test(sql)) return { rows: [{ n: withIdentifiers ? 3 : 0 }] };
        if (/information_schema\.columns/.test(sql)) {
          return { rows: ['shop$car', 'shop$empty'].map(function (t) { return { table_name: t, column_name: 'id', data_type: 'bigint', is_nullable: 'NO' }; }) };
        }
        if (/entityidentifier/.test(sql)) return { rows: [{ table_name: 'shop$car', short_id: 7, object_sequence: '201' }, { table_name: 'shop$empty', short_id: 8, object_sequence: '1' }] };
        if (/MAX\(id\)/.test(sql)) {
          if (/empty/.test(sql)) return { rows: [{ m: /COALESCE/.test(sql) ? '0' : null }] };
          return { rows: [{ m: params && params.length && params[1] === String(8n << 48n) ? String(own) : String(9n << 48n) }] };
        }
        return { rows: [] };
      };
    };
  }
  const cfg = { host: 'localhost', port: 5432, user: 'u', password: 'p', database: 'd' };
  const res = await livedb.runSeedSchema(client(true), cfg, { tables: ['shop$car', 'shop$empty'] });
  eq('seed schema: each table reports its own entity number, sequence and highest id', JSON.stringify(res.ids), JSON.stringify({
    shop$car: { shortId: '7', objectSequence: '201', maxId: String(own) }, shop$empty: { shortId: '8', objectSequence: '1', maxId: null }
  }));
  const plain = await livedb.runSeedSchema(client(false), cfg, { tables: ['shop$car'] });
  eq('seed schema: without mendixsystem$entityidentifier the entity number stays unknown',
    JSON.stringify(plain.ids), JSON.stringify({ shop$car: { shortId: null, objectSequence: null, maxId: String(9n << 48n) } }));
}

// ── Data Hub v0 — shared loaded-file summary and targets ────────────────────
// The component is an IIFE that skips every DOM branch when `document` is
// undefined, so requiring it in Node yields just the pure builders.
console.log('\nData Hub');
require('../public/js/components/data-hub.js');
const hubSummary = global.mtHubSummary;
const hubTargets = global.mtHubTargets;

// -- summary line --
// Nothing loaded must produce nothing at all (data-driven principle): the bar
// renders an empty shell only if this returns a truthy object.
eq('hub: no source yields no summary', hubSummary(null), null);
eq('hub: a source without a name yields no summary', hubSummary({ text: 'x' }), null);

const hubSrc = {
  name: 'app.log', size: 3 * 1024 * 1024, format: 'live', records: 176986,
  text: 'raw', origin: 'log-viewer', loadedIn: ['log-viewer']
};
const hubS = hubSummary(hubSrc);
eq('hub: summary keeps the file name', hubS.name, 'app.log');
eq('hub: size rendered in MB', hubS.sizeText, '3.0 MB');
eq('hub: record count is thousands-separated', hubS.recordsText, '176,986 records');
eq('hub: live format gets a human label', hubS.formatText, 'Mendix Cloud live log');
eq('hub: summary line joins the parts',
  hubS.line, 'Loaded: app.log · 3.0 MB · 176,986 records · Mendix Cloud live log');
eq('hub: csv format gets its own label',
  hubSummary({ name: 'a.csv', text: 'x', format: 'csv' }).formatText, 'Studio Pro CSV export');
// An unknown/absent format must not invent a label.
eq('hub: unknown format contributes nothing',
  hubSummary({ name: 'a.log', text: 'x', format: 'zzz' }).formatText, '');
eq('hub: a source with only a name still yields a line',
  hubSummary({ name: 'a.log', text: 'x' }).line, 'Loaded: a.log');
// Singular/plural and size units are the kind of detail that silently looks wrong.
eq('hub: one record is singular', hubSummary({ name: 'a', text: 'x', records: 1 }).recordsText, '1 record');
eq('hub: zero records is still reported', hubSummary({ name: 'a', text: 'x', records: 0 }).recordsText, '0 records');
eq('hub: bytes below 1 KB stay bytes', global.mtHubFormatBytes(512), '512 B');
eq('hub: kilobytes rendered with one decimal', global.mtHubFormatBytes(2048), '2.0 KB');
eq('hub: a missing size contributes nothing', hubSummary({ name: 'a', text: 'x' }).sizeText, '');
// The Log Viewer accepts several files at once; the Hub carries one, and says so.
eq('hub: sibling files counted', hubSummary(Object.assign({ siblings: 2 }, hubSrc)).siblings, 2);
eq('hub: no siblings by default', hubS.siblings, 0);

// -- open-in targets --
eq('hub: no source offers no targets', hubTargets(null, 'log-viewer').length, 0);
const hubT = hubTargets(hubSrc, 'log-query-extractor');
eq('hub: all four log tools are offered', hubT.length, 4);
eq('hub: the active tool is flagged as current',
  hubT.filter(t => t.current).map(t => t.id).join(), 'log-query-extractor');
eq('hub: the tool that parsed the file is flagged as loaded',
  hubT.find(t => t.id === 'log-viewer').loaded, true);
eq('hub: an untouched tool is not flagged as loaded',
  hubT.find(t => t.id === 'microflow-tracer').loaded, false);
eq('hub: each target names the global it hands off to',
  hubT.find(t => t.id === 'ws-rest-extractor').fn, 'wsreLoadText');
// current and loaded are independent: the origin tool can also be the active one.
const hubT2 = hubTargets(hubSrc, 'log-viewer');
eq('hub: origin tool is both current and loaded',
  hubT2.find(t => t.id === 'log-viewer').current && hubT2.find(t => t.id === 'log-viewer').loaded, true);
eq('hub: a source with no loadedIn marks nothing as loaded',
  hubTargets({ name: 'a', text: 'x' }, 'log-viewer').filter(t => t.loaded).length, 0);

// ============================================================================
// Excel Converter (.xlsx → JSON / CSV) — public/js/tools/xlsx-converter.js
// ============================================================================
// The tool reads .xlsx with the native DecompressionStream and a hand-written
// XML scanner (no DOMParser, so everything below runs in plain Node). The ZIP
// reader is exercised against a real archive built here with zlib — the same
// bytes Excel would produce — because a reader that only ever sees fixtures
// made by its own writer proves nothing.
console.log('\nExcel Converter');
require('../public/js/tools/xlsx-converter.js');

// The ZIP writer lives in scripts/lib/xlsx-fixture.js — shared with the
// screenshot pipeline, which needs a demo workbook built the same way.
const { buildZip, buildDemoWorkbook } = require('./lib/xlsx-fixture.js');

function toArrayBuffer(buf) {
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
}

// ── XML text decoding ───────────────────────────────────────────────────────
eq('xlsx: plain text passes through untouched', global.xlsDecodeXmlText('Order ID'), 'Order ID');
eq('xlsx: named entities decoded', global.xlsDecodeXmlText('a &amp; b &lt;c&gt;'), 'a & b <c>');
eq('xlsx: decimal and hex character references decoded',
  global.xlsDecodeXmlText('&#65;&#x42;'), 'AB');
// Excel escapes characters that are illegal in XML as _xHHHH_.
eq('xlsx: _xHHHH_ escape decoded to its character',
  global.xlsDecodeXmlText('line_x000D_break'), 'line\rbreak');
// …and escapes a literal "_x000D_" by escaping its underscore first. Decoding
// left to right consumes _x005F_ and leaves the rest as text — if this ever
// regresses, a cell reading "_x000D_" silently becomes a carriage return.
eq('xlsx: an escaped literal escape survives as text',
  global.xlsDecodeXmlText('_x005F_x000D_'), '_x000D_');

// ── Column references ───────────────────────────────────────────────────────
eq('xlsx: column A is index 0', global.xlsColToIndex('A1'), 0);
eq('xlsx: column Z is index 25', global.xlsColToIndex('Z10'), 25);
eq('xlsx: column AA is index 26', global.xlsColToIndex('AA1'), 26);
eq('xlsx: column BC is index 54', global.xlsColToIndex('BC7'), 54);
eq('xlsx: index 0 is column A', global.xlsIndexToCol(0), 'A');
eq('xlsx: index 26 is column AA', global.xlsIndexToCol(26), 'AA');
eq('xlsx: index 701 is column ZZ', global.xlsIndexToCol(701), 'ZZ');
eq('xlsx: column round-trips through both directions',
  global.xlsColToIndex(global.xlsIndexToCol(1000)), 1000);

// ── Date formats ────────────────────────────────────────────────────────────
eq('xlsx: General is not a date format', global.xlsIsDateFormat('General'), false);
eq('xlsx: a numeric format is not a date format', global.xlsIsDateFormat('#,##0.00'), false);
eq('xlsx: a d/m/y format is a date format', global.xlsIsDateFormat('dd/mm/yyyy'), true);
// [Red] and [$-409] are decoration and must not read as month/day tokens…
eq('xlsx: a colour-conditioned numeric format is not a date',
  global.xlsIsDateFormat('[Red]#,##0.00'), false);
eq('xlsx: a locale-tagged numeric format is not a date',
  global.xlsIsDateFormat('[$-409]#,##0'), false);
// …but [h]:mm is an elapsed-time format and must survive the bracket stripping.
eq('xlsx: an elapsed-time format is a date format', global.xlsIsDateFormat('[h]:mm:ss'), true);
eq('xlsx: quoted literals do not create false positives',
  global.xlsIsDateFormat('0.00" days"'), false);

// ── Serial → ISO ────────────────────────────────────────────────────────────
eq('xlsx: a whole serial becomes a bare date', global.xlsSerialToIso(45352, false), '2024-03-01');
eq('xlsx: a fractional serial keeps its time', global.xlsSerialToIso(45353.5, false), '2024-03-02T12:00:00');
eq('xlsx: a sub-day serial is a time of day', global.xlsSerialToIso(0.5, false), '12:00:00');
// Excel counts a 29 February 1900 that never existed; serials below 60 need the
// extra day or every date in the first two months of 1900 lands a day early.
eq('xlsx: serial 1 is 1 January 1900', global.xlsSerialToIso(1, false), '1900-01-01');
eq('xlsx: serial 61 is 1 March 1900', global.xlsSerialToIso(61, false), '1900-03-01');
eq('xlsx: the phantom leap day resolves to a real date',
  global.xlsSerialToIso(60, false), '1900-02-28');
eq('xlsx: the 1904 date system uses its own epoch',
  global.xlsSerialToIso(100, true), '1904-04-10');
eq('xlsx: a non-numeric serial has no date', global.xlsSerialToIso('x', false), null);
eq('xlsx: a negative serial has no date', global.xlsSerialToIso(-5, false), null);
// Floating point noise from Excel must not leak into the seconds field.
eq('xlsx: near-integer serials snap to the second',
  global.xlsSerialToIso(45352.749999997, false), '2024-03-01T18:00:00');

// ── Durations: [h]:mm counts hours past 24 and has no date ──────────────────
{
  const codes = ['[h]:mm', '[hh]:mm:ss', '[mm]:ss', '[ss]', '[$-409][h]:mm;@', 'hh:mm', 'mm:ss', '"[h]"0.0', '[Red]0.00', 'yyyy-mm-dd hh:mm'];
  const xf = global.xlsParseStyles('<styleSheet><numFmts>' + codes.map((c, i) => '<numFmt numFmtId="' + (170 + i) + '" formatCode="' + c.replace(/"/g, '&quot;') + '"/>').join('') +
    '</numFmts><cellXfs>' + codes.map((c, i) => '<xf numFmtId="' + (170 + i) + '"/>').join('') + '<xf numFmtId="46"/><xf numFmtId="45"/><xf numFmtId="14"/></cellXfs></styleSheet>').dateXf;
  eq('xlsx duration: elapsed-time formats, built-in 46 included, are durations and no other is', xf.join(), 'duration,duration,duration,duration,duration,true,true,false,false,true,duration,true,true');
  const cells = (values, date1904) => global.xlsParseSheet('<sheetData><row r="1">' + values.map(v => '<c s="' + v[0] + '"><v>' + v[1] + '</v></c>').join('') + '</row></sheetData>', { dateXf: xf, date1904: date1904 }).rows[0].join();
  const durations = [[0, 1.5], [0, 0.5], [0, 0], [0, 1], [0, 1.1458333333333333], [10, 45352], [0, -0.0625]];
  eq('xlsx duration: hours, minutes and seconds instead of a date in 1900', cells(durations, false), '36:00:00,12:00:00,00:00:00,24:00:00,27:30:00,1088448:00:00,-01:30:00');
  eq('xlsx duration: the 1904 date system does not change it', cells(durations, true), cells(durations, false));
  eq('xlsx duration: dates and times of day stay as they were', cells([[12, 45352], [9, 45353.5], [5, 0.5]], false), '2024-03-01,2024-03-02T12:00:00,12:00:00');
  eq('xlsx duration: read as a number it is the serial again', ['36:00:00', '-01:30:00', '100:00:00'].map(v => global.xlsCoerceCell(v, 'number', false)).join(), '1.5,-0.0625,' + 100 / 24);
}

// ── ISO → Serial (inverse), column type override (11.4) ───────────────────
eq('xlsx: ISO → serial round-trips a whole date', global.xlsIsoToSerial(global.xlsSerialToIso(45352, false), false), 45352);
eq('xlsx: ISO → serial round-trips a date+time', global.xlsIsoToSerial(global.xlsSerialToIso(45353.5, false), false), 45353.5);
eq('xlsx: a bare time of day round-trips', global.xlsIsoToSerial('12:00:00', false), 0.5);
eq('xlsx: an unparseable string has no serial', global.xlsIsoToSerial('not a date', false), null);

eq('xlsx coerce: empty stays empty regardless of target type', global.xlsCoerceCell('', 'number', false), '');
eq('xlsx coerce: null stays null', global.xlsCoerceCell(null, 'date', false), null);
eq('xlsx coerce: number → string', global.xlsCoerceCell(42, 'string', false), '42');
eq('xlsx coerce: numeric text → number', global.xlsCoerceCell('42', 'number', false), 42);
eq('xlsx coerce: a serial number reinterpreted as a date', global.xlsCoerceCell(45352, 'date', false), '2024-03-01');
eq('xlsx coerce: an auto-detected ISO date reinterpreted back as a number is its serial', global.xlsCoerceCell('2024-03-01', 'number', false), 45352);
eq('xlsx coerce: non-numeric text asked for "number" is left as-is, not zeroed', global.xlsCoerceCell('N/A', 'number', false), 'N/A');

const xlsOverrideRows = [['Name', 'Value'], ['A', 45352], ['B', 45353]];
const xlsOverridden = global.xlsOverriddenSheetRows(xlsOverrideRows, true, { 1: 'date' }, false);
eq('xlsx override: the header row is untouched in object/CSV mode', xlsOverridden[0][1], 'Value');
eq('xlsx override: data rows are coerced per the override', xlsOverridden[1][1], '2024-03-01');
eq('xlsx override: no overrides set returns the original rows unchanged', global.xlsOverriddenSheetRows(xlsOverrideRows, true, {}, false), xlsOverrideRows);
const xlsArrayModeRows = [['A', 45352], ['B', 45353]];
const xlsOverriddenArrays = global.xlsOverriddenSheetRows(xlsArrayModeRows, false, { 1: 'date' }, false);
eq('xlsx override: in array mode (no header concept) row 0 is coerced too', xlsOverriddenArrays[0][1], '2024-03-01');

// ── Workbook / rels / shared strings / styles ───────────────────────────────
const wbXml = '<workbook><workbookPr date1904="1"/><sheets>' +
  '<sheet name="Orders &amp; Lines" sheetId="1" r:id="rId3"/>' +
  '<sheet name="Archive" sheetId="2" state="hidden" r:id="rId1"/>' +
  '</sheets></workbook>';
const wb = global.xlsParseWorkbook(wbXml);
eq('xlsx: both sheets found', wb.sheets.length, 2);
// Tab order comes from workbook.xml and is not recoverable from file names —
// sheet1.xml can be the second tab.
eq('xlsx: sheets keep workbook (tab) order', wb.sheets.map(s => s.rid).join(), 'rId3,rId1');
eq('xlsx: entities in a sheet name are decoded', wb.sheets[0].name, 'Orders & Lines');
eq('xlsx: a hidden sheet is flagged', wb.sheets[1].hidden, true);
eq('xlsx: a normal sheet is not flagged hidden', wb.sheets[0].hidden, false);
eq('xlsx: the 1904 date system is picked up', wb.date1904, true);
eq('xlsx: no workbookPr means the 1900 date system',
  global.xlsParseWorkbook('<workbook><sheets/></workbook>').date1904, false);

const rels = global.xlsParseRels(
  '<Relationships><Relationship Id="rId3" Target="worksheets/sheet1.xml"/>' +
  '<Relationship Id="rId1" Target="/xl/worksheets/sheet2.xml"/></Relationships>');
eq('xlsx: relationship targets resolved by id', rels.rId3, 'worksheets/sheet1.xml');
eq('xlsx: an absolute relationship target is preserved', rels.rId1, '/xl/worksheets/sheet2.xml');

const sst = global.xlsParseSharedStrings(
  '<sst><si><t>Order ID</t></si><si><r><t>Ship</t></r><r><t>ped</t></r></si>' +
  '<si/><si><t xml:space="preserve"> pad </t></si></sst>');
eq('xlsx: four shared strings read', sst.length, 4);
// A string styled mid-word is stored as several runs; joining them is the
// difference between "Shipped" and "Ship".
eq('xlsx: rich-text runs are joined into one string', sst[1], 'Shipped');
eq('xlsx: an empty <si/> is an empty string', sst[2], '');
eq('xlsx: preserved whitespace is kept', sst[3], ' pad ');

// cellStyleXfs is a decoy: it looks identical to cellXfs but is NOT what a
// cell's s="N" indexes into. Reading it would shift every style by one and
// turn the first numeric column into 1900-era dates.
const stylesXml = '<styleSheet>' +
  '<numFmts count="1"><numFmt numFmtId="165" formatCode="dd/mm/yyyy hh:mm"/></numFmts>' +
  '<cellStyleXfs count="1"><xf numFmtId="14"/></cellStyleXfs>' +
  '<cellXfs count="4"><xf numFmtId="0"/><xf numFmtId="14"/><xf numFmtId="165"/><xf numFmtId="4"/></cellXfs>' +
  '</styleSheet>';
const styles = global.xlsParseStyles(stylesXml);
eq('xlsx: only cellXfs entries are counted', styles.dateXf.length, 4);
eq('xlsx: the General style is not a date', styles.dateXf[0], false);
eq('xlsx: a built-in date format is a date', styles.dateXf[1], true);
eq('xlsx: a custom date format is a date', styles.dateXf[2], true);
eq('xlsx: a built-in numeric format is not a date', styles.dateXf[3], false);
eq('xlsx: a workbook with no styles yields no date styles',
  global.xlsParseStyles('').dateXf.length, 0);

// ── Sheet parsing ───────────────────────────────────────────────────────────
const sheetXml = '<worksheet><sheetData>' +
  '<row r="3"><c r="A3" t="s"><v>0</v></c><c r="B3" t="s"><v>1</v></c><c r="C3" t="s"><v>2</v></c><c r="D3" t="s"><v>3</v></c><c r="E3" t="s"><v>4</v></c></row>' +
  '<row r="4"><c r="A4"><v>1001</v></c><c r="B4" t="s"><v>5</v></c><c r="C4" s="1"><v>45352</v></c><c r="D4" s="3"><v>1234.5</v></c><c r="E4" t="b"><v>1</v></c></row>' +
  '<row r="5"><c r="A5"><v>1002</v></c><c r="B5" t="inlineStr"><is><t>Inline &lt;Name&gt;</t></is></c><c r="C5" s="2"><v>45353.5</v></c><c r="D5" s="3"><f>D4*2</f><v>2469</v></c><c r="E5" t="b"><v>0</v></c></row>' +
  '<row r="6"><c r="A6"><v>1003</v></c><c r="E6" t="e"><v>#N/A</v></c></row>' +
  '<row r="8"><c r="A8"><v>1004</v></c></row>' +
  '</sheetData><mergeCells count="1"><mergeCell ref="A1:B1"/></mergeCells></worksheet>';
const sheetShared = ['Order ID', 'Customer', 'Placed', 'Amount', 'Shipped', 'ACME'];
const sheet = global.xlsParseSheet(sheetXml, {
  shared: sheetShared, dateXf: styles.dateXf, date1904: false
});

// Data starts at row 3; handing the two blank rows through would make the
// header detector key the JSON by "A", "B", "C".
eq('xlsx: empty leading rows are trimmed', sheet.skippedTop, 2);
eq('xlsx: rows counted from the first non-empty one', sheet.rows.length, 6);
eq('xlsx: shared strings resolved in the header', sheet.rows[0].join('|'),
  'Order ID|Customer|Placed|Amount|Shipped');
eq('xlsx: a plain number stays a number', sheet.rows[1][0], 1001);
eq('xlsx: a date-styled number becomes an ISO date', sheet.rows[1][2], '2024-03-01');
// numFmtId 4 is "#,##0.00" — a number that must NOT be read as a date.
eq('xlsx: a numeric-styled number is left alone', sheet.rows[1][3], 1234.5);
eq('xlsx: TRUE booleans are booleans', sheet.rows[1][4], true);
eq('xlsx: FALSE booleans are booleans', sheet.rows[2][4], false);
eq('xlsx: an inline string is read', sheet.rows[2][1], 'Inline <Name>');
eq('xlsx: a custom date format keeps the time', sheet.rows[2][2], '2024-03-02T12:00:00');
// A converter wants the cached result, not the formula text.
eq('xlsx: a formula cell yields its cached value', sheet.rows[2][3], 2469);
eq('xlsx: an error cell is surfaced verbatim', sheet.rows[3][4], '#N/A');
eq('xlsx: a gap between cells leaves the columns empty', sheet.rows[3][1], undefined);
// Row 7 has no <row> element at all, and must stay a row rather than closing
// the gap — its position is data.
eq('xlsx: an interior empty row is preserved', sheet.rows[4].length, 0);
eq('xlsx: rows after an interior gap keep their values', sheet.rows[5][0], 1004);
eq('xlsx: merged ranges are counted', sheet.merged, 1);

// The serial escape hatch: some pipelines want the raw number back.
const serialSheet = global.xlsParseSheet(sheetXml, {
  shared: sheetShared, dateXf: styles.dateXf, date1904: false, dates: 'serial'
});
eq('xlsx: dates:serial leaves the raw serial number', serialSheet.rows[1][2], 45352);

eq('xlsx: a sheet with no rows parses to nothing',
  global.xlsParseSheet('<worksheet><sheetData/></worksheet>', {}).rows.length, 0);
// A cell with no r= attribute is positional — writers do emit these.
eq('xlsx: cells without a reference fall back to their position',
  global.xlsParseSheet('<worksheet><sheetData><row r="1"><c><v>7</v></c><c><v>8</v></c></row></sheetData></worksheet>', {})
    .rows[0].join('|'), '7|8');
eq('xlsx: a self-closing row is an empty row',
  global.xlsParseSheet('<worksheet><sheetData><row r="1"/><row r="2"><c r="A2"><v>1</v></c></row></sheetData></worksheet>', {})
    .rows.length, 1);

// ── Header names ────────────────────────────────────────────────────────────
eq('xlsx: header cells become field names',
  global.xlsHeaderNames(['Id', 'Name'], 2).join(), 'Id,Name');
eq('xlsx: header names are trimmed',
  global.xlsHeaderNames(['  Id  '], 1)[0], 'Id');
// A blank header still needs an addressable field, and a repeated one must not
// overwrite the first column.
eq('xlsx: a blank header cell falls back to its column letter',
  global.xlsHeaderNames(['Id', '', 'Name'], 3).join(), 'Id,B,Name');
eq('xlsx: duplicate headers are suffixed, never dropped',
  global.xlsHeaderNames(['Name', 'Name', 'Name'], 3).join(), 'Name,Name_2,Name_3');
eq('xlsx: columns past the header row still get names',
  global.xlsHeaderNames(['Id'], 3).join(), 'Id,B,C');

// ── rows → JSON ─────────────────────────────────────────────────────────────
const json = global.xlsRowsToJson(sheet.rows, { mode: 'objects' });
eq('xlsx: the header row is not a record', json.length, 5);
eq('xlsx: values are keyed by header name', json[0]['Order ID'], 1001);
eq('xlsx: dates arrive as ISO strings', json[0].Placed, '2024-03-01');
eq('xlsx: booleans stay booleans in JSON', json[0].Shipped, true);
// Rectangular shape: a missing cell is null, not an absent key — consumers
// should not have to distinguish "no column" from "no value".
eq('xlsx: an empty cell is null', json[2].Customer, null);
eq('xlsx: every record has every key', Object.keys(json[3]).join(), 'Order ID,Customer,Placed,Amount,Shipped');
const jsonArrays = global.xlsRowsToJson(sheet.rows, { mode: 'arrays' });
eq('xlsx: array mode keeps the header row', jsonArrays.length, 6);
eq('xlsx: array mode pads rows to a rectangle', jsonArrays[4].length, 5);
eq('xlsx: array mode nulls the padding', jsonArrays[4][0], null);
eq('xlsx: an empty sheet converts to an empty array',
  global.xlsRowsToJson([], { mode: 'objects' }).length, 0);

// ── rows → CSV ──────────────────────────────────────────────────────────────
const xlsCsv = global.xlsRowsToCsv(sheet.rows, {});
eq('xlsx: CSV starts with the header row', xlsCsv.split('\r\n')[0],
  '"Order ID","Customer","Placed","Amount","Shipped"');
eq('xlsx: CSV renders booleans the way Excel does', xlsCsv.split('\r\n')[1].indexOf('"TRUE"') > -1, true);
eq('xlsx: CSV leaves missing cells empty', xlsCsv.split('\r\n')[3], '"1003","","","","#N/A"');
// The interior blank row keeps its line — dropping it would shift every row
// number below it relative to the workbook.
eq('xlsx: an interior empty row is still a CSV line', xlsCsv.split('\r\n')[4], '"","","","",""');
eq('xlsx: CSV has one line per row plus the header', xlsCsv.split('\r\n').length, 6);
const csvSemi = global.xlsRowsToCsv(sheet.rows, { delimiter: ';' });
// A Polish/German Excel reads ',' as the decimal separator, so ';' is what
// makes a double-click open in columns rather than one mashed field.
eq('xlsx: the delimiter is configurable', csvSemi.split('\r\n')[0],
  '"Order ID";"Customer";"Placed";"Amount";"Shipped"');
eq('xlsx: an empty sheet produces no CSV', global.xlsRowsToCsv([], {}), '');

// The shared exporter grew these options instead of the tool getting its own
// CSV writer — check the original behaviour is untouched.
eq('csv helper: default quoting is unchanged',
  global.mtExportToCsv(['a', 'b'], [['1', '2']]), '"a","b"\r\n"1","2"');
eq('csv helper: minimal quoting leaves clean fields bare',
  global.mtExportToCsv(['a', 'b'], [['1', 'x,y']], { quote: 'minimal' }), 'a,b\r\n1,"x,y"');
eq('csv helper: minimal quoting still quotes embedded newlines',
  global.mtExportToCsv(['a'], [['x\ny']], { quote: 'minimal' }), 'a\r\n"x\ny"');
eq('csv helper: a semicolon delimiter triggers quoting on semicolons',
  global.mtExportToCsv(['a'], [['x;y']], { delimiter: ';', quote: 'minimal' }), 'a\r\n"x;y"');
eq('csv helper: embedded quotes are doubled',
  global.mtExportToCsv(['a'], [['say "hi"']]), '"a"\r\n"say ""hi"""');

// ── ZIP reader + full workbook read (async) ─────────────────────────────────
// DecompressionStream is async, so these run in a promise and the summary
// waits for them.
async function runXlsxAsyncTests() {
  console.log('\nExcel Converter — archive reading');

  const parts = [
    { name: '[Content_Types].xml', data: '<Types/>', store: true },
    { name: 'xl/workbook.xml', data:
      '<workbook><sheets>' +
      '<sheet name="Orders &amp; Lines" sheetId="1" r:id="rId3"/>' +
      '<sheet name="Archive" sheetId="2" state="hidden" r:id="rId1"/>' +
      '</sheets></workbook>' },
    { name: 'xl/_rels/workbook.xml.rels', data:
      '<Relationships>' +
      '<Relationship Id="rId3" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId1" Target="/xl/worksheets/sheet2.xml"/>' +
      '</Relationships>' },
    { name: 'xl/sharedStrings.xml', data:
      '<sst><si><t>Order ID</t></si><si><t>Customer</t></si><si><t>Placed</t></si>' +
      '<si><t>Amount</t></si><si><t>Shipped</t></si>' +
      '<si><t>Zażółć &amp; gęślą jaźń</t></si></sst>' },
    { name: 'xl/styles.xml', data: stylesXml, store: true },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
    { name: 'xl/worksheets/sheet2.xml', data: '<worksheet><sheetData/></worksheet>', store: true }
  ];
  const buf = toArrayBuffer(buildZip(parts));

  // An entry that inflates past the cap is refused mid-stream (review BUG-19).
  // A small cap stands in for the real 512 MB one, so the test stays fast.
  const bomb = require('zlib').deflateRawSync(Buffer.alloc(64 * 1024));
  let bombErr = null;
  try { await global.xlsInflateRaw(new Uint8Array(bomb), 1024); } catch (e) { bombErr = e; }
  ok('zip: an entry that expands past the cap is refused', !!bombErr && /too large/.test(bombErr.message), bombErr && bombErr.message);
  eq('zip: under the cap the same entry inflates in full', (await global.xlsInflateRaw(new Uint8Array(bomb), 1024 * 1024)).length, 64 * 1024);

  const zip = global.xlsOpenZip(buf);
  eq('zip: every entry is listed', zip.names.length, parts.length);
  eq('zip: an entry is found by name', zip.has('xl/workbook.xml'), true);
  eq('zip: a missing entry is reported missing', zip.has('xl/nope.xml'), false);
  const wbText = await zip.text('xl/workbook.xml');
  eq('zip: a deflated entry inflates back to its source', wbText, parts[1].data);
  const ctText = await zip.text('[Content_Types].xml');
  eq('zip: a stored entry is read without inflating', ctText, '<Types/>');

  // Non-ASCII must survive the ZIP → UTF-8 → JSON path intact; this is the
  // single most likely thing to break silently for a Polish user.
  const sstText = await zip.text('xl/sharedStrings.xml');
  eq('zip: UTF-8 content survives decompression',
    sstText.indexOf('Zażółć') > -1, true);

  const book = await global.xlsReadWorkbook(buf, { fileName: 'orders.xlsx' });
  eq('workbook: the file name is carried through', book.fileName, 'orders.xlsx');
  eq('workbook: both sheets are read', book.sheets.length, 2);
  eq('workbook: sheets keep tab order, not file order', book.sheets[0].name, 'Orders & Lines');
  eq('workbook: the hidden sheet is still read and flagged', book.sheets[1].hidden, true);
  eq('workbook: the first sheet has its rows', book.sheets[0].rows.length, 6);
  eq('workbook: a date cell decoded end to end', book.sheets[0].rows[1][2], '2024-03-01');
  eq('workbook: a shared string decoded end to end', book.sheets[0].rows[1][1], 'Zażółć & gęślą jaźń');
  // An absolute rels target ("/xl/worksheets/sheet2.xml") resolves to the same
  // entry as a relative one.
  eq('workbook: an absolute relationship target resolves', book.sheets[1].missing, undefined);
  eq('workbook: an empty sheet reports no rows', book.sheets[1].rows.length, 0);

  // Failure modes must name the problem, not throw a parse error at the user.
  let msg = '';
  try { global.xlsOpenZip(toArrayBuffer(Buffer.from('this is not a zip at all'))); }
  catch (e) { msg = e.message; }
  eq('workbook: a non-ZIP file is rejected by name', /not a valid \.xlsx/i.test(msg), true);

  msg = '';
  const ole = Buffer.alloc(64);
  ole[0] = 0xD0; ole[1] = 0xCF; ole[2] = 0x11; ole[3] = 0xE0;
  try { global.xlsOpenZip(toArrayBuffer(ole)); } catch (e) { msg = e.message; }
  eq('workbook: a legacy .xls is named as such, with the fix',
    /legacy \.xls/i.test(msg) && /Save As/i.test(msg), true);

  msg = '';
  const plainZip = toArrayBuffer(buildZip([{ name: 'readme.txt', data: 'hello' }]));
  try { await global.xlsReadWorkbook(plainZip); } catch (e) { msg = e.message; }
  eq('workbook: a ZIP that is not a workbook says so',
    /not an Excel workbook/i.test(msg), true);

  // The demo workbook the screenshot pipeline builds — asserted here so a
  // broken fixture surfaces in `npm test` rather than as a wrong-looking PNG
  // nobody re-reads.
  const demo = await global.xlsReadWorkbook(toArrayBuffer(buildDemoWorkbook()), { fileName: 'demo.xlsx' });
  eq('demo workbook: three sheets', demo.sheets.length, 3);
  eq('demo workbook: sheet names', demo.sheets.map(s => s.name).join(), 'Products,Categories,Scratch notes');
  eq('demo workbook: the scratch sheet is hidden', demo.sheets[2].hidden, true);
  eq('demo workbook: the leading empty row is trimmed', demo.sheets[0].skippedTop, 1);
  eq('demo workbook: header row intact', demo.sheets[0].rows[0].join('|'),
    'Product code|Name|Category|Price|Updated|Active');
  eq('demo workbook: Polish characters survive', demo.sheets[0].rows[1][1], 'Zażółć gęślą jaźń');
  eq('demo workbook: a date column converts', demo.sheets[0].rows[1][4], '2026-03-01');
  eq('demo workbook: a date-time column keeps its time', demo.sheets[0].rows[2][4], '2026-03-02T09:30:00');
  // The money column is numFmtId 4 — the format most likely to be misread as a
  // date, since it sits right next to one.
  eq('demo workbook: the money column stays numeric', demo.sheets[0].rows[1][3], 129.99);
  eq('demo workbook: a formula yields its cached value', demo.sheets[0].rows[4][3], 1.78);
  eq('demo workbook: booleans survive', demo.sheets[0].rows[3][5], false);
  eq('demo workbook: an empty cell stays empty', demo.sheets[0].rows[5][2], undefined);

  const demoJson = global.xlsRowsToJson(demo.sheets[0].rows, { mode: 'objects' });
  eq('demo workbook: six product records', demoJson.length, 6);
  eq('demo workbook: records keyed by header', demoJson[0]['Product code'], 'PRD-1001');
  eq('demo workbook: a blank cell is null in JSON', demoJson[4].Category, null);
}

// =========================================================================
// DATA FACTORY — SCHEMA IMPORT (DDL / mendixsystem$)
// =========================================================================
// Two things decide whether an imported schema is useful or quietly wrong:
// the DDL splitter (a comma inside numeric(10,2) or CHECK (x IN (1,2)) is NOT
// a column boundary) and the generator inference, where an ordered rule list
// has to resolve real collisions — EmailAddress is an email, not an address;
// PhoneNumber is a phone, not a number; and a name rule must never win over
// an incompatible column type (city_id is an integer, not a city).
console.log('\nData Factory — schema import');
require('../public/js/tools/data-factory-import.js');

// ── DDL: structure ──────────────────────────────────────────────────────────
const ddlSimple = global.dfParseDdl(`
  CREATE TABLE customer (
    id bigint NOT NULL,
    fullname character varying(200),
    emailaddress varchar(255)
  );`);
eq('ddl: one table parsed', ddlSimple.tables.length, 1);
eq('ddl: table name', ddlSimple.tables[0].name, 'customer');
eq('ddl: three columns', ddlSimple.tables[0].columns.length, 3);
eq('ddl: column name', ddlSimple.tables[0].columns[1].name, 'fullname');
eq('ddl: multi-word type kept whole', ddlSimple.tables[0].columns[1].sqlType, 'character varying');
eq('ddl: length captured', ddlSimple.tables[0].columns[1].length, 200);
eq('ddl: NOT NULL captured', ddlSimple.tables[0].columns[0].notNull, true);

// A Mendix table name is quoted because of the `$`; the quotes are not part of
// the identifier and must not leak into the column/field names either.
const ddlMx = global.dfParseDdl('CREATE TABLE public."eshop$order" ("id" bigint, "ordernumber" varchar(20));');
eq('ddl: quoted Mendix table name unquoted', ddlMx.tables[0].name, 'eshop$order');
eq('ddl: schema captured separately', ddlMx.tables[0].schema, 'public');
eq('ddl: quoted column name unquoted', ddlMx.tables[0].columns[1].name, 'ordernumber');

eq('ddl: IF NOT EXISTS tolerated',
  global.dfParseDdl('CREATE TABLE IF NOT EXISTS t (a int);').tables[0].name, 't');

// The splitter must respect parentheses. Splitting on every comma turns three
// columns into five and invents columns called "2)" — the classic failure.
const ddlParens = global.dfParseDdl(`
  CREATE TABLE t (
    price numeric(10,2),
    status integer CHECK (status IN (1, 2, 3)),
    label varchar(50)
  );`);
eq('ddl: a comma inside numeric(p,s) is not a column boundary', ddlParens.tables[0].columns.length, 3);
eq('ddl: precision captured', ddlParens.tables[0].columns[0].precision, 10);
eq('ddl: scale captured', ddlParens.tables[0].columns[0].scale, 2);
eq('ddl: a comma inside CHECK (...) is not a column boundary', ddlParens.tables[0].columns[1].name, 'status');

// Table-level constraints look exactly like columns to a naive parser.
const ddlConstraints = global.dfParseDdl(`
  CREATE TABLE t (
    id uuid,
    owner bigint,
    PRIMARY KEY (id),
    CONSTRAINT fk_owner FOREIGN KEY (owner) REFERENCES other (id),
    UNIQUE (owner)
  );`);
eq('ddl: table-level constraints are not columns', ddlConstraints.tables[0].columns.length, 2);
eq('ddl: PRIMARY KEY (col) marks the column', ddlConstraints.tables[0].columns[0].isPrimary, true);
eq('ddl: a non-key column stays unmarked', ddlConstraints.tables[0].columns[1].isPrimary, false);
eq('ddl: inline PRIMARY KEY marks the column',
  global.dfParseDdl('CREATE TABLE t (id bigint PRIMARY KEY, a int);').tables[0].columns[0].isPrimary, true);

// Comments must go — but only real comments.
eq('ddl: line comment removed',
  global.dfParseDdl('CREATE TABLE t (\n a int, -- the id, really\n b int\n);').tables[0].columns.length, 2);
eq('ddl: block comment removed',
  global.dfParseDdl('CREATE TABLE t (a int, /* b int, */ c int);').tables[0].columns.length, 2);
// A `--` inside a string literal is data, not a comment. Stripping it swallows
// the rest of the line and takes the following columns with it.
const ddlLiteral = global.dfParseDdl("CREATE TABLE t (a varchar(10) DEFAULT 'x--y', b int, c int);");
eq('ddl: -- inside a string literal is not a comment', ddlLiteral.tables[0].columns.length, 3);

eq('ddl: multiple tables parsed',
  global.dfParseDdl('CREATE TABLE a (x int); CREATE TABLE b (y int);').tables.length, 2);

// SQL Server and Oracle: Mendix runs on all three databases, so a DDL export
// will not always be PostgreSQL.
const ddlMssql = global.dfParseDdl('CREATE TABLE [dbo].[Customer] ([Id] bigint, [Name] nvarchar(200), [Active] bit);');
eq('ddl: bracket-quoted table name', ddlMssql.tables[0].name, 'Customer');
eq('ddl: bracket-quoted column name', ddlMssql.tables[0].columns[1].name, 'Name');
const ddlOracle = global.dfParseDdl('CREATE TABLE t (a VARCHAR2(50), b NUMBER(10,0), c NUMBER(10,2));');
eq('ddl: Oracle VARCHAR2 recognised', ddlOracle.tables[0].columns[0].sqlType, 'varchar2');

// `key`, `index` and `period` start a table-level clause only in some dialects;
// in PostgreSQL they are ordinary column names.
eq('ddl: columns named key, index and period survive', global.dfParseDdl(`CREATE TABLE t (
  key varchar(50) NOT NULL, index integer CHECK (index > 0), period daterange, "key2" int, key_code text
);`).tables[0].columns.map(function (c) { return c.name; }).join(), 'key,index,period,key2,key_code');
eq('ddl: key varchar(max) is a column', global.dfParseDdl('CREATE TABLE t (key varchar(max));').tables.length, 1);
eq('ddl: index and period clauses are still not columns', global.dfParseDdl(`CREATE TABLE t (
  a int, b date, c date, KEY (a), KEY idx_a (a), INDEX \`ix\` (\`a\`), KEY date (b), INDEX ix2 NONCLUSTERED (a), KEY k USING BTREE (a), PERIOD FOR SYSTEM_TIME (b, c)
);`).tables[0].columns.map(function (c) { return c.name; }).join(), 'a,b,c');

// Nothing to parse must say so rather than return an empty success.
eq('ddl: input without CREATE TABLE yields no tables', global.dfParseDdl('SELECT 1;').tables.length, 0);
ok('ddl: input without CREATE TABLE explains itself', global.dfParseDdl('SELECT 1;').warnings.length > 0);
ok('ddl: unbalanced parentheses reported, not crashed',
  global.dfParseDdl('CREATE TABLE t (a int,').warnings.length > 0);

// ── SQL type → generator ────────────────────────────────────────────────────
function sqlGen(type, name, extra) {
  const col = Object.assign({ name: name || 'col', sqlType: type, length: 0, precision: 0, scale: 0 }, extra || {});
  return global.dfInferColumn(col).type;
}
eq('type: uuid → UUID', sqlGen('uuid'), 'UUID');
eq('type: varchar → String', sqlGen('varchar'), 'String');
eq('type: text → String', sqlGen('text'), 'String');
eq('type: integer → Integer', sqlGen('integer'), 'Integer');
eq('type: bigint → Number', sqlGen('bigint'), 'Number');
eq('type: numeric with scale → Decimal', sqlGen('numeric', 'col', { precision: 10, scale: 2 }), 'Decimal');
// NUMBER(10,0) is Oracle's integer. Treating it as a decimal produces "12.34"
// where the column only ever holds whole numbers.
eq('type: numeric with zero scale → Integer', sqlGen('numeric', 'col', { precision: 10, scale: 0 }), 'Integer');
// A bare `numeric` is unconstrained arbitrary precision — in practice money.
// Reading its absent precision as "scale 0" turns every price into an integer.
eq('type: numeric without precision → Decimal', sqlGen('numeric'), 'Decimal');
eq('type: boolean → Boolean', sqlGen('boolean'), 'Boolean');
eq('type: SQL Server bit → Boolean', sqlGen('bit'), 'Boolean');
eq('type: timestamp → Date', sqlGen('timestamp'), 'Date');
eq('type: datetime2 → Date', sqlGen('datetime2'), 'Date');
eq('type: jsonb → String', sqlGen('jsonb'), 'String');
eq('type: uniqueidentifier → UUID', sqlGen('uniqueidentifier'), 'UUID');
// An unknown type is a String with a stated reason — never a silent guess.
eq('type: unknown type falls back to String', sqlGen('geography'), 'String');
ok('type: unknown type says why', /geography/i.test(global.dfInferColumn({ name: 'c', sqlType: 'geography' }).note || ''));
// Binary columns are dropped rather than filled with random text: a mock BLOB
// is not data, it is noise that breaks the import it was made for.
eq('type: bytea is not a generator', global.dfInferColumn({ name: 'c', sqlType: 'bytea' }).type, null);
ok('type: bytea is reported as skipped', global.dfInferColumn({ name: 'c', sqlType: 'bytea' }).skip === true);

// ── Name → generator, and the collisions that matter ────────────────────────
eq('name: email → Email', sqlGen('varchar', 'email'), 'Email');
// "emailaddress" contains "address"; the email rule has to win.
eq('name: EmailAddress → Email, not Address', sqlGen('varchar', 'EmailAddress'), 'Email');
// "phonenumber" contains "number"; the phone rule has to win.
eq('name: PhoneNumber → Phone, not Number', sqlGen('varchar', 'PhoneNumber'), 'Phone');
// "companyname" contains "name"; the company rule has to win.
eq('name: CompanyName → Company', sqlGen('varchar', 'CompanyName'), 'Company');
eq('name: first_name → Name', sqlGen('varchar', 'first_name'), 'Name');
eq('name: LastName → Surname', sqlGen('varchar', 'LastName'), 'Surname');
eq('name: FullName → FullName', sqlGen('varchar', 'FullName'), 'FullName');
eq('name: City → City', sqlGen('varchar', 'City'), 'City');
eq('name: Country → Country', sqlGen('varchar', 'Country'), 'Country');
eq('name: StreetLine1 → Address', sqlGen('varchar', 'StreetLine1'), 'Address');
eq('name: IPAddress → IP Address', sqlGen('varchar', 'IPAddress'), 'IP Address');
eq('name: Price → Decimal', sqlGen('numeric', 'Price', { precision: 10, scale: 2 }), 'Decimal');
eq('name: Quantity → Positive value', sqlGen('integer', 'Quantity'), 'Positive value');
// A generic *Name is NOT a person. FullName here would fill a product column
// with "John Smith" — plausible-looking and wrong.
eq('name: ProductName stays a String', sqlGen('varchar', 'ProductName'), 'String');
// Mendix lower-cases and concatenates column names in the DATABASE, so the DDL
// path hands over one unsplittable token. These have no camel-case or
// underscore to tokenise on and must still resolve — this is the main DDL case,
// not an edge case.
eq('name: mainphonenumber (no separators) → Phone', sqlGen('varchar', 'mainphonenumber'), 'Phone');
eq('name: shippingstreet (no separators) → Address', sqlGen('varchar', 'shippingstreet'), 'Address');
eq('name: buyercity (no separators) → City', sqlGen('varchar', 'buyercity'), 'City');
eq('name: emailaddress (no separators) → Email', sqlGen('varchar', 'emailaddress'), 'Email');
eq('name: customername (no separators) → FullName', sqlGen('varchar', 'customername'), 'FullName');
// …while the short words stay strict, or "ip" would claim shippingstreet and
// zipcode, and "tel" would claim hotel.
eq('name: shippingstreet is not an IP address', sqlGen('varchar', 'shippingstreet'), 'Address');
eq('name: zipcode is not an IP address', sqlGen('varchar', 'zipcode'), 'String');
eq('name: hotelname is not a phone number', sqlGen('varchar', 'hotelname'), 'String');
// Substring matching on the whole name is not a near-miss, it is wrong: these
// three are real attribute names from the reference database that a substring
// rule mis-classified. Tokenising the name first is what fixes them.
eq('name: BankAccountOwner is not a City ("accoun"+"towner" contains "town")',
  sqlGen('varchar', 'BankAccountOwner'), 'String');
eq('name: Capacity is not a City ("capa"+"city")', sqlGen('integer', 'Capacity'), 'Integer');
eq('name: Discount is a Decimal, not a count', sqlGen('numeric', 'Discount', { precision: 8, scale: 2 }), 'Decimal');
// A URL is text and is not the organisation that owns it.
eq('name: OrganizationURL stays a String', sqlGen('varchar', 'OrganizationURL'), 'String');
eq('name: organizationurl (no separators) stays a String', sqlGen('varchar', 'organizationurl'), 'String');
eq('name: BuyerPhoneNo → Phone', sqlGen('varchar', 'BuyerPhoneNo'), 'Phone');
// The decisive rule: a name hint may never override the column's type family.
eq('name: city_id is an integer, not a City', sqlGen('integer', 'city_id'), 'Integer');
eq('name: CountryId is an integer, not a Country', sqlGen('bigint', 'CountryId'), 'Number');
eq('name: an email column typed boolean stays Boolean', sqlGen('boolean', 'email_verified'), 'Boolean');
// A primary key is positive by nature; a uuid key is a UUID.
eq('name: numeric primary key → Positive value', sqlGen('bigint', 'id', { isPrimary: true }), 'Positive value');
eq('name: uuid primary key → UUID', sqlGen('uuid', 'id', { isPrimary: true }), 'UUID');

// ── Building a Data Factory schema from a parsed table ──────────────────────
const built = global.dfSchemaFromTable(global.dfParseDdl(`
  CREATE TABLE "eshop$customer" (
    id bigint PRIMARY KEY,
    fullname varchar(200),
    emailaddress varchar(255),
    photo bytea,
    createddate timestamp
  );`).tables[0]);
eq('schema: binary column excluded', built.schema.length, 4);
eq('schema: field names preserved verbatim', built.schema[1].name, 'fullname');
eq('schema: inferred generator applied', built.schema[2].type, 'Email');
eq('schema: skipped column reported', built.skipped.length, 1);
ok('schema: skipped column names the reason', /binary/i.test(built.skipped[0].reason));
// A table with no usable column must produce an explicit note, not an empty
// schema that looks like a successful import.
const allBinary = global.dfSchemaFromTable({ name: 't', columns: [{ name: 'a', sqlType: 'bytea' }] });
eq('schema: a table of only binary columns yields no schema', allBinary.schema.length, 0);
ok('schema: and says so', allBinary.notes.length > 0);

eq('meta: a DDL column keeps its length, precision and scale',
  global.dfParseDdl('CREATE TABLE t (a varchar(12), b numeric(10,3), c numeric, d timestamp(6));').tables[0].columns.map(function (c) {
    const m = global.dfColumnMeta ? global.dfColumnMeta(c) : {};
    return [m.family, m.maxLength, m.numericPrecision, m.numericScale].join('/');
  }).join(' '), 'text/12// exact//10/3 exact/// date///');

// ── Mendix attribute types (mendixsystem$attribute, via /livedb/model) ──────
function mxGen(type, name) {
  return global.dfInferAttribute({ name: name || 'attr', type: type }).type;
}
eq('mx: String(200) → String', mxGen('String(200)'), 'String');
eq('mx: Integer → Integer', mxGen('Integer'), 'Integer');
eq('mx: Long → Integer', mxGen('Long'), 'Integer');
eq('mx: Decimal → Decimal', mxGen('Decimal'), 'Decimal');
eq('mx: Boolean → Boolean', mxGen('Boolean'), 'Boolean');
eq('mx: DateTime → Date', mxGen('DateTime'), 'Date');
eq('mx: AutoNumber → Positive value', mxGen('AutoNumber'), 'Positive value');
eq('mx: name inference works on Mendix types too', mxGen('String(255)', 'EmailAddress'), 'Email');
// Enumeration values are NOT in the database metadata, so the tool must not
// pretend it knows them — it maps to String and says what to do instead.
eq('mx: Enum → String', mxGen('Enum'), 'String');
ok('mx: Enum explains that values are not in the metadata',
  /enumer/i.test(global.dfInferAttribute({ name: 'Status', type: 'Enum' }).note || ''));
// An enum is a closed set of codes, so the name must NOT steer the generator —
// AddressType and CompanyType (both real) would otherwise be filled with
// street addresses and company names.
eq('mx: an enum named AddressType is still text', mxGen('Enum', 'AddressType'), 'String');
eq('mx: an enum named CompanyType is still text', mxGen('Enum', 'CompanyType'), 'String');
eq('mx: Binary is skipped', global.dfInferAttribute({ name: 'Contents', type: 'Binary' }).type, null);
// An attribute code this build has never seen must be surfaced, not guessed.
eq('mx: an unknown Mendix type falls back to String', mxGen('Type77'), 'String');

const entSchema = global.dfSchemaFromEntity({
  name: 'eShop.Customer', shortName: 'Customer', table: 'eshop$customer',
  attributes: [
    { name: 'FullName', type: 'String(200)' },
    { name: 'EmailAddress', type: 'String(255)' },
    { name: 'Contents', type: 'Binary' },
    { name: 'CreatedDate', type: 'DateTime' }
  ]
});
eq('entity: binary attribute excluded from the schema', entSchema.schema.length, 3);
eq('entity: attribute names used as field names', entSchema.schema[0].name, 'FullName');
eq('entity: email attribute inferred', entSchema.schema[1].type, 'Email');
eq('entity: skipped attribute reported', entSchema.skipped.length, 1);
// An entity with no attributes at all is a real shape in Mendix (an empty
// specialization) — it must not render as a successful empty import.
ok('entity: an attribute-less entity is explained',
  global.dfSchemaFromEntity({ name: 'A.B', attributes: [] }).notes.length > 0);

// =========================================================================
// DATA FACTORY — RELATIONAL DB SEED
// =========================================================================
// The relational seed builds a SQL INSERT script from the live schema. Three
// pure pieces decide whether the script is correct: the topological order (a
// parent must be inserted before the child that references it), the FK
// distribution (skew is what makes "some customers have hundreds of orders, some
// none" instead of everyone having the same), and the literal formatting (an
// over-long string or over-precise decimal must be clamped to the real column).
console.log('\nData Factory — relational DB seed');
require('../public/js/tools/data-factory-seed.js');

// ── Topological order ───────────────────────────────────────────────────────
const seedAssoc = [
  { storage: 'column', one: 'S.Customer', many: 'S.Order', cardinality: '1-*', columns: ['customer'] },
  { storage: 'column', one: 'S.Order', many: 'S.OrderLine', cardinality: '1-*', columns: ['order'] },
  { storage: 'junction', one: 'S.Order', many: 'S.Tag', cardinality: '*-*', columns: ['a', 'b'] }
];
const seedTopo = global.seedTopoOrder(['S.OrderLine', 'S.Order', 'S.Customer'], seedAssoc);
ok('topo: the ONE side comes before the MANY side (Customer before Order)',
  seedTopo.order.indexOf('S.Customer') < seedTopo.order.indexOf('S.Order'));
ok('topo: Order before OrderLine', seedTopo.order.indexOf('S.Order') < seedTopo.order.indexOf('S.OrderLine'));
eq('topo: a junction association imposes no ordering', seedTopo.cyclic.length, 0);
// A mutual dependency cannot be ordered — it must be reported, not silently
// dropped, so the caller can warn and fall back to nullable/existing ids.
const seedCyc = global.seedTopoOrder(['A', 'B'], [
  { storage: 'column', one: 'A', many: 'B', columns: ['a'] },
  { storage: 'column', one: 'B', many: 'A', columns: ['b'] }
]);
ok('topo: a mutual dependency is reported as a cycle', seedCyc.cyclic.length > 0);
eq('topo: every node is still returned despite the cycle', seedCyc.order.length, 2);

// ── FK distribution ─────────────────────────────────────────────────────────
const seedParents = []; for (let i = 1; i <= 50; i++) seedParents.push(i);
const seedSkew = global.seedDistribute(seedParents, 500,
  { mode: 'skew', cardinality: '1-*', optional: false, orphanFraction: 0.2, skew: 1.2 }, global.seedRng(42));
eq('distribute: exactly one assignment per child row', seedSkew.length, 500);
ok('distribute: every assignment is a real parent id',
  seedSkew.every(function (x) { return seedParents.indexOf(x) !== -1; }));
const seedSkewStats = global.seedDistributionStats(seedParents, seedSkew);
ok('distribute: a guaranteed orphan fraction really leaves parents with none', seedSkewStats.zero >= 10);
ok('distribute: skew produces a heavy head (max far above the median)',
  seedSkewStats.max > seedSkewStats.median * 3);

const seedUni = global.seedDistribute([1, 2, 3, 4], 400,
  { mode: 'uniform', cardinality: '1-*', optional: false }, global.seedRng(7));
const seedUniStats = global.seedDistributionStats([1, 2, 3, 4], seedUni);
ok('distribute: uniform spreads across every parent (none left at zero)', seedUniStats.zero === 0);

// 1-1 draws without replacement — the FK carries a UNIQUE index.
const seed11 = global.seedDistribute([1, 2, 3, 4, 5], 5,
  { cardinality: '1-1', optional: false }, global.seedRng(1));
const seed11NonNull = seed11.filter(function (x) { return x !== null; });
eq('distribute 1-1: no parent is used twice', new Set(seed11NonNull).size, seed11NonNull.length);
const seed11Short = global.seedDistribute([1, 2], 5,
  { cardinality: '1-1', optional: true, nullFraction: 0 }, global.seedRng(1));
ok('distribute 1-1: children beyond the parent count get null',
  seed11Short.filter(function (x) { return x !== null; }).length <= 2);

// ── Column family + SQL literal ─────────────────────────────────────────────
eq('family: character varying → text', global.seedColumnFamily({ dataType: 'character varying' }), 'text');
eq('family: bigint → bigint', global.seedColumnFamily({ dataType: 'bigint' }), 'bigint');
eq('family: numeric → exact', global.seedColumnFamily({ dataType: 'numeric' }), 'exact');
eq('family: boolean → bool', global.seedColumnFamily({ dataType: 'boolean' }), 'bool');
eq('family: timestamp → date', global.seedColumnFamily({ dataType: 'timestamp without time zone' }), 'date');
eq('family: uuid → uuid', global.seedColumnFamily({ dataType: 'uuid' }), 'uuid');
eq('family: falls back to udt_name when data_type is opaque',
  global.seedColumnFamily({ dataType: '', udtName: 'int8' }), 'bigint');

eq('literal: null → NULL', global.seedSqlLiteral(null, { family: 'text' }), 'NULL');
eq('literal: text is quoted and single-quotes are doubled',
  global.seedSqlLiteral("O'Brien", { family: 'text' }), "'O''Brien'");
eq('literal: a string is clamped to character_maximum_length',
  global.seedSqlLiteral('abcdefghij', { family: 'text', maxLength: 5 }), "'abcde'");
eq('literal: an integer is rounded and unquoted', global.seedSqlLiteral(3.9, { family: 'int' }), '4');
eq('literal: exact honours numeric scale', global.seedSqlLiteral(3.14159, { family: 'exact', numericScale: 2 }), '3.14');
eq('literal: exact with scale 0 is a whole number', global.seedSqlLiteral(3.99, { family: 'exact', numericScale: 0 }), '4');
eq('literal: exact clamps a value that would overflow numeric(precision, scale)',
  global.seedSqlLiteral(9999.99, { family: 'exact', numericScale: 2, numericPrecision: 5 }), '999.99');
eq('literal: exact clamps a negative overflow too',
  global.seedSqlLiteral(-9999.99, { family: 'exact', numericScale: 2, numericPrecision: 5 }), '-999.99');
eq('literal: exact leaves an in-range value untouched when precision is known',
  global.seedSqlLiteral(42.5, { family: 'exact', numericScale: 2, numericPrecision: 5 }), '42.50');
eq('literal: exact without a known precision is not clamped (unbounded numeric)',
  global.seedSqlLiteral(9999.99, { family: 'exact', numericScale: 2 }), '9999.99');
eq('literal: a numeric column without a declared scale keeps the decimals',
  global.seedSqlLiteral(6270.74, { family: 'exact', numericScale: null }), '6270.74');
eq('literal: boolean true', global.seedSqlLiteral(true, { family: 'bool' }), 'true');
eq('literal: boolean false', global.seedSqlLiteral(false, { family: 'bool' }), 'false');
eq('literal: a date value is quoted',
  global.seedSqlLiteral('2020-01-01 12:00:00', { family: 'date' }), "'2020-01-01 12:00:00'");

// A Mendix id is a 64-bit bigint that outgrows 2^53, where a float can no
// longer hold consecutive integers. Routing one through Number() produced the
// same id for several rows and the INSERT died on a unique violation, so the
// id pipeline is BigInt end to end and must stay exact here.
eq('literal: a BigInt id past 2^53 is written exactly',
  global.seedSqlLiteral(9223372036854775807n, { family: 'bigint' }), '9223372036854775807');
eq('literal: consecutive BigInt ids stay distinct past 2^53',
  global.seedSqlLiteral(9223372036854775n + 1n, { family: 'bigint' }), '9223372036854776');
ok('literal: two adjacent BigInt ids do not collapse to one value',
  global.seedSqlLiteral(9223372036854775n, { family: 'bigint' }) !==
  global.seedSqlLiteral(9223372036854776n, { family: 'bigint' }));
eq('literal: a BigInt FK is exact for an int column too',
  global.seedSqlLiteral(9007199254740993n, { family: 'int' }), '9007199254740993');

// ── Id plan ─────────────────────────────────────────────────────────────────
// id = short_id * 2^48 + sequence * 128 + low bits; object_sequence is the next free one.
const planOf = function (info, count, version) {
  if (!global.seedIdPlan) return [];
  const p = global.seedIdPlan(info, count, version);
  return [p.first >> 48n, (p.first & ((1n << 48n) - 1n)) >> 7n, p.step, p.nextSequence].map(String);
};
eq('ids: an empty table starts in the range of its own entity',
  planOf({ shortId: '7', objectSequence: '1', maxId: null }, 10, '11.12.0').join(), '7,1,128,11');
eq('ids: the sequence of the runtime is continued', planOf({ shortId: '7', objectSequence: '201', maxId: String((7n << 48n) + 130n * 128n + 5n) }, 10, '10.24.9').join(), '7,201,128,211');
eq('ids: rows already past the sequence are not hit', planOf({ shortId: '7', objectSequence: '101', maxId: String((7n << 48n) + 500n * 128n + 127n) }, 10, '11.12.0').join(), '7,501,128,511');
eq('ids: on a runtime that was not checked the counter is left alone', planOf({ shortId: '7', objectSequence: '201', maxId: null }, 10, '9.24.23')[3], 'null');
eq('ids: without an entity number they follow the highest id', planOf({ shortId: null, objectSequence: null, maxId: '41' }, 10, '11.12.0').join(), '0,0,1,null');

// (value generation moved to the shared engine — see "generator engine" tests)

// ── INSERT assembly ─────────────────────────────────────────────────────────
const seedIns = global.seedInsertStatement('eshop$order', ['id', 'customer'], [['1', '10'], ['2', 'NULL']]);
ok('insert: table and columns are quoted identifiers',
  seedIns.indexOf('INSERT INTO "eshop$order" ("id", "customer") VALUES') === 0);
ok('insert: every row is present', /\(1, 10\)/.test(seedIns) && /\(2, NULL\)/.test(seedIns));
ok('insert: the statement is terminated', /;\s*$/.test(seedIns));

// =========================================================================
// DATA FACTORY — GENERATOR ENGINE (declarative, parametrized)
// =========================================================================
// The value engine shared by every output. What matters is that PARAMETERS
// actually constrain the value (a Date stays inside its range, a Number inside
// min/max), that the two cross-cutting knobs work (emptyPercent makes holes,
// unique never collides — a duplicate would abort the whole SQL transaction),
// and that weighting a Custom list biases the pick (skew = realism).
console.log('\nData Factory — generator engine');
require('../public/js/tools/data-factory-generators.js');
var gRng = global.dfgRng(20260724);

// ── parameters actually constrain the value ──
var nums = [], i;
for (i = 0; i < 500; i++) nums.push(global.dfgGenerate('Integer', { min: 10, max: 20 }, { rowIndex: i }, gRng));
ok('gen: Number min/max is respected', nums.every(function (n) { return n >= 10 && n <= 20; }));
var dec = global.dfgGenerate('Decimal', { min: 0, max: 100, scale: 2 }, { rowIndex: 0 }, gRng);
ok('gen: Decimal honours scale (≤ 2 places)', /^\d+(\.\d{1,2})?$/.test(String(dec)));

var lo = Date.parse('2025-01-01'), hi = Date.parse('2025-12-31T23:59:59Z');
var dates = [];
for (i = 0; i < 300; i++) dates.push(global.dfgGenerate('Date', { from: '2025-01-01', to: '2025-12-31' }, { rowIndex: i }, gRng));
ok('gen: Date stays inside the given range', dates.every(function (d) { var t = Date.parse(d.replace(' ', 'T') + 'Z'); return t >= lo - 86400000 && t <= hi + 86400000; }));

// ── Boolean % biases the coin ──
var trues = 0;
for (i = 0; i < 2000; i++) if (global.dfgGenerate('Boolean', { truePercent: 90 }, { rowIndex: i }, gRng) === true) trues++;
ok('gen: Boolean truePercent≈90 skews strongly true', trues > 1650 && trues < 1950);

// ── region pools ──
var euCountries = { Poland:1, Germany:1, France:1, Spain:1, Italy:1, Netherlands:1, Sweden:1, Austria:1, Czechia:1, Portugal:1, Denmark:1, Ireland:1, Belgium:1, Norway:1, Finland:1, Greece:1 };
var okEu = true;
for (i = 0; i < 200; i++) if (!euCountries[global.dfgGenerate('Country', { region: 'europe' }, { rowIndex: i }, gRng)]) okEu = false;
ok('gen: Country region=europe stays European', okEu);
var plNames = {};
['Jan','Anna','Piotr','Katarzyna','Andrzej','Małgorzata','Tomasz','Agnieszka','Marcin','Barbara','Krzysztof','Ewa','Paweł','Magdalena','Michał','Joanna'].forEach(function (n) { plNames[n] = 1; });
ok('gen: Name region=polish yields a Polish first name',
  plNames[global.dfgGenerate('Name', { region: 'polish' }, { rowIndex: 0 }, gRng)] === 1);

// ── Pattern mask ──
var pat = global.dfgGenerate('Pattern', { mask: 'ORD-#####' }, { rowIndex: 0 }, gRng);
ok('gen: Pattern fills # with digits and keeps literals', /^ORD-\d{5}$/.test(pat));
var pat2 = global.dfgGenerate('Pattern', { mask: '??-##' }, { rowIndex: 0 }, gRng);
ok('gen: Pattern ? is an uppercase letter', /^[A-Z]{2}-\d{2}$/.test(pat2));

// ── Sequence is sequential AND unique ──
eq('gen: Sequence pads and prefixes', global.dfgGenerate('Sequence', { prefix: 'INV-', start: 1, width: 5 }, { rowIndex: 0 }), 'INV-00001');
eq('gen: Sequence advances with rowIndex', global.dfgGenerate('Sequence', { prefix: 'INV-', start: 1, width: 5 }, { rowIndex: 41 }), 'INV-00042');
var seqSet = {};
for (i = 0; i < 1000; i++) seqSet[global.dfgGenerate('Sequence', { prefix: 'X', start: 0, width: 4 }, { rowIndex: i })] = 1;
eq('gen: Sequence never repeats', Object.keys(seqSet).length, 1000);

// ── Custom list weights bias the pick ──
var wc = { A: 0, B: 0, C: 0 };
for (i = 0; i < 500; i++) wc[global.dfgGenerate('Custom list', { values: ['A', 'B', 'C'], weights: [0, 10, 0] }, { rowIndex: i }, gRng)]++;
ok('gen: a zero-weight value is never picked', wc.A === 0 && wc.C === 0);
eq('gen: the only weighted value is always picked', wc.B, 500);

// ── cross-cutting: emptyPercent + uniqueness ──
var allNull = true;
for (i = 0; i < 100; i++) if (global.dfgGenerate('Name', {}, { emptyPercent: 100, rowIndex: i }, gRng) !== null) allNull = false;
ok('gen: emptyPercent=100 always yields null', allNull);
var noNull = true;
for (i = 0; i < 100; i++) if (global.dfgGenerate('Name', {}, { emptyPercent: 0, rowIndex: i }, gRng) === null) noNull = false;
ok('gen: emptyPercent=0 never yields null', noNull);
var mails = {};
for (i = 0; i < 1000; i++) mails[global.dfgGenerate('Email', {}, { unique: true, rowIndex: i }, gRng)] = 1;
eq('gen: unique e-mails never collide across 1000 rows', Object.keys(mails).length, 1000);
ok('gen: a unique e-mail is still a valid address',
  /^[^@\s]+@[^@\s]+$/.test(global.dfgGenerate('Email', {}, { unique: true, rowIndex: 7 }, gRng)));

// With a column contract and a shared set: unique AND fitting, or an error.
function uniqueRun(gen, params, meta, count) {
  const seen = new Set(), out = [];
  try {
    for (let r = 0; r < count; r++) out.push(global.dfgGenerate(gen, params, { rowIndex: r, unique: true, seen: seen, meta: meta, field: 'col' }, gRng));
  } catch (e) { return { error: e.message, out: out }; }
  return { out: out, distinct: new Set(out.map(String)).size };
}
const uqInt = uniqueRun('Positive value', { max: 1000 }, { family: 'int', dataType: 'integer' }, 1000);
eq('unique: int4 values never repeat', uqInt.distinct, 1000);
ok('unique: ...and stay inside the range of the generator', uqInt.out.every(function (n) { return n >= 1 && n <= 1000; }));
ok('unique: smallint values fit the column', uniqueRun('Integer', { min: 1, max: 900000 }, { family: 'int', dataType: 'smallint' }, 3000)
  .out.every(function (n) { return n >= 1 && n <= 32767; }));
const uqText = uniqueRun('Name', {}, { family: 'text', maxLength: 5 }, 1000);
eq('unique: a short text column gets no duplicates', uqText.distinct, 1000);
ok('unique: ...and no text longer than the column', uqText.out.every(function (t) { return t.length <= 5; }));
const uqDec = uniqueRun('Decimal', { min: 0, max: 5, scale: 4 }, { family: 'exact', numericPrecision: 5, numericScale: 2 }, 501);
eq('unique: decimals differ at the scale the column keeps', uqDec.distinct, 501);
const uqDay = uniqueRun('Date', { from: '2025-01-01', to: '2025-12-31' }, { family: 'date', dataType: 'date' }, 365);
eq('unique: a date column gets different days', uqDay.distinct, 365);
ok('unique: ...without a time part', /^2025-\d\d-\d\d$/.test(uqDay.out[0]));
ok('unique: e-mails that fit keep a valid shape', uniqueRun('Email', {}, { family: 'text', maxLength: 40 }, 500)
  .out.every(function (m) { return m.length <= 40 && /^[^@\s]+@example\.com$/.test(m); }));
[['a boolean', 'Boolean', {}, { family: 'bool' }, 3, 2],
  ['an enumeration', 'Enum', { values: ['New', 'Paid'] }, { family: 'text', maxLength: 10 }, 3, 2],
  ['a one-character text', 'String', {}, { family: 'text', maxLength: 1 }, 100, 36],
  ['a small range', 'Number', { min: 1, max: 5 }, { family: 'int', dataType: 'integer' }, 6, 5]
].forEach(function (c) {
  const res = uniqueRun(c[1], c[2], c[3], c[4]);
  ok('unique: ' + c[0] + ' that runs out of values says so', /"col" is set to unique/.test(res.error || '') && res.out.length === c[5], JSON.stringify(res.error) + ' after ' + res.out.length);
});
eq('fit: a value that is not unique is cut to the column as well',
  global.dfgGenerate('Constant', { value: 'abcdefgh' }, { rowIndex: 0, meta: { family: 'text', maxLength: 3 } }, gRng), 'abc');

// ── metadata for the UI ──
var meta = global.dfgList();
ok('gen: dfgList exposes generators with params', Array.isArray(meta) && meta.length > 15);
ok('gen: Date generator declares from/to params',
  meta.find(function (g) { return g.id === 'Date'; }).params.map(function (p) { return p.key; }).join(',') === 'from,to');
eq('gen: dfgFamily maps Boolean to bool', global.dfgFamily('Boolean'), 'bool');

// =========================================================================
// DATA FACTORY — OUTPUT LAYER (CSV / JSON / XML serializers)
// =========================================================================
console.log('\nData Factory — output layer');
require('../public/js/tools/data-factory-output.js');

var oCols = ['Name', 'Note', 'Active', 'Score'];
var oRows = [['Jane, Ann', 'line1\nline2', true, 3], ['Bob "B"', null, false, null]];

var oCsv = global.dfoCsv(oCols, oRows);
ok('output csv: header present', oCsv.split('\n')[0] === 'Name,Note,Active,Score');
ok('output csv: a comma forces quoting', /"Jane, Ann"/.test(oCsv));
ok('output csv: an embedded quote is doubled', /"Bob ""B"""/.test(oCsv));
ok('output csv: a newline in a field is quoted, not a new row', oCsv.split('\n').length === 4);
ok('output csv: boolean rendered as true/false', /,true,/.test(oCsv) && /,false,/.test(oCsv));

var oJson = JSON.parse(global.dfoJson(oCols, oRows));
eq('output json: one object per row', oJson.length, 2);
eq('output json: values keyed by column', oJson[0].Name, 'Jane, Ann');
eq('output json: boolean preserved as boolean', oJson[0].Active, true);
eq('output json: null preserved as null', oJson[1].Note, null);

var oXml = global.dfoXml(oCols, oRows, { root: 'People', record: 'Person' });
ok('output xml: custom root/record used', /<People>/.test(oXml) && /<Person>/.test(oXml));
ok('output xml: special chars escaped', /Bob &quot;B&quot;|Bob "B"/.test(oXml));
ok('output xml: a null field is an absent node', oXml.indexOf('<Note></Note>') === -1);
ok('output xml: dispatcher routes by format', global.dfoSerialize('json', oCols, oRows) === global.dfoJson(oCols, oRows));

// ── Mendix REST import payload (11.6) ──
var oRest = JSON.parse(global.dfoMendixRest(oCols, oRows, { entityType: 'MyFirstModule.Customer' }));
eq('output mendix-rest: one object per row', oRest.length, 2);
eq('output mendix-rest: every object carries $entityType', oRest[0]['$entityType'], 'MyFirstModule.Customer');
eq('output mendix-rest: attribute fields sit alongside $entityType', oRest[0].Name, 'Jane, Ann');
eq('output mendix-rest: null values are preserved, not dropped', oRest[1].Note, null);
ok('output mendix-rest: $entityType is always the first key (visible at a glance)', Object.keys(oRest[0])[0] === '$entityType');
eq('output mendix-rest: no entityType supplied uses a visible placeholder, never a guess', JSON.parse(global.dfoMendixRest(oCols, oRows, {}))[0]['$entityType'], 'Module.Entity');
ok('output mendix-rest: dispatcher routes to it too', global.dfoSerialize('mendix-rest', oCols, oRows, { entityType: 'X.Y' }) === global.dfoMendixRest(oCols, oRows, { entityType: 'X.Y' }));

// ── The wizard: the whole SQL script from a model and a column contract ─────
{
  const wizSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tools', 'data-factory.js'), 'utf8').replace(/^export\s+/gm, '');
  const fakeEls = { 'dfw-ddl': { value: '' }, 'dfw-ddl-msg': {} };
  const wiz = new Function('document', wizSrc + '\nreturn { dfw: dfw, cols: dfwColsFromEntity, sql: dfwBuildSql, flat: dfwFlatCols };')(
    { getElementById: function (id) { return fakeEls[id] || null; } });
  const dfw = wiz.dfw;
  const col = function (name, dataType, extra) { return Object.assign({ column: name, dataType: dataType, isNullable: name === 'id' ? 'NO' : 'YES', hasDefault: false }, extra || {}); };
  const attr = function (name, type) { return { name: name, column: name.toLowerCase(), type: type }; };
  const vehicle = { name: 'Shop.Vehicle', table: 'shop$vehicle', superName: null, attributes: [attr('Plate', 'String(8)'), attr('submetaobjectname', 'String(255)')] };
  const car = { name: 'Shop.Car', table: 'shop$car', superName: 'Shop.Vehicle', attributes: [attr('Doors', 'Integer'), attr('Fuel', 'Enum')] };
  const trip = { name: 'Shop.Trip', table: 'shop$trip', superName: null, attributes: [attr('Km', 'Decimal')] };
  dfw.model = { meta: { mendixVersion: '11.12.0' }, entities: [vehicle, car, trip],
    associations: [{ storage: 'column', one: 'Shop.Car', many: 'Shop.Trip', cardinality: '1-*', columns: ['shop$trip_car'] }] };
  dfw.detail = {
    columns: {
      shop$vehicle: [col('id', 'bigint'), col('plate', 'character varying', { maxLength: 8 }), col('submetaobjectname', 'character varying', { maxLength: 255 })],
      shop$car: [col('id', 'bigint'), col('doors', 'integer'), col('fuel', 'character varying', { maxLength: 8 })],
      shop$trip: [col('id', 'bigint'), col('km', 'numeric', { numericPrecision: 28, numericScale: 8 }), col('shop$trip_car', 'bigint')]
    },
    uniqueColumns: ['shop$vehicle|plate'], existingIds: {},
    ids: { shop$vehicle: { shortId: '5', objectSequence: '1', maxId: null }, shop$car: { shortId: '6', objectSequence: '1', maxId: null }, shop$trip: { shortId: '7', objectSequence: '301', maxId: null } }
  };
  dfw.mode = 'multi';
  dfw.sel = { 'Shop.Car': { count: 40 }, 'Shop.Trip': { count: 60 } };
  dfw.order = ['Shop.Car', 'Shop.Trip'];
  dfw.order.forEach(function (n) { dfw.colsByEntity[n] = wiz.cols(dfw.model.entities.find(function (e) { return e.name === n; }), dfw.detail); });

  // table → [{ column: literal }]
  const parseInserts = function (sql) {
    const out = {};
    const re = /INSERT INTO "([^"]+)" \(([^)]*)\) VALUES\n([\s\S]*?);\n/g;
    let m;
    while ((m = re.exec(sql + '\n'))) {
      const names = m[2].split(', ').map(function (n) { return n.replace(/"/g, ''); });
      out[m[1]] = m[3].split(',\n').map(function (line) {
        const cells = line.trim().slice(1, -1).split(', '), row = {};
        names.forEach(function (n, i) { row[n] = cells[i]; });
        return row;
      });
    }
    return out;
  };
  let sql = wiz.sql(0, false);
  let t = parseInserts(sql);
  const upper = function (rows) { return Array.from(new Set((rows || []).map(function (r) { return String(BigInt(r.id) >> 48n); }))).join(); };
  eq('wizard: the ids of each entity carry its own number', upper(t.shop$car) + ' ' + upper(t.shop$trip), '6 7');
  const carIds = new Set((t.shop$car || []).map(function (r) { return r.id; }));
  ok('wizard: foreign keys point at the generated rows', t.shop$trip.every(function (r) { return r.shop$trip_car === 'NULL' || carIds.has(r.shop$trip_car); }));
  eq('wizard: a specialised entity gets a row with the same id in the table of its parent',
    (t.shop$vehicle || []).map(function (r) { return r.id; }).join(), (t.shop$car || []).map(function (r) { return r.id; }).join());
  ok('wizard: ...written before its own row', sql.indexOf('INSERT INTO "shop$vehicle"') !== -1 && sql.indexOf('INSERT INTO "shop$vehicle"') < sql.indexOf('INSERT INTO "shop$car"'));
  ok('wizard: ...which names the specialisation', (t.shop$vehicle || [{}]).every(function (r) { return r.submetaobjectname === "'Shop.Car'"; }));
  eq('wizard: ...with unique inherited values', new Set((t.shop$vehicle || []).map(function (r) { return r.plate; })).size, 40);
  eq('wizard: an enumeration without values is NULL, not an empty text', Array.from(new Set(t.shop$car.map(function (r) { return r.fuel; }))).join(), 'NULL');
  ok('wizard: ...and the script names it', /no allowed values were given for Car\.fuel/.test(sql));
  ok('wizard: the counter of the runtime moves past the new ids', /GREATEST\("object_sequence", 361\)\n WHERE "id" = \(SELECT "id" FROM "mendixsystem\$entity" WHERE "table_name" = 'shop\$trip'\)/.test(sql));
  ok('wizard: the script still does not commit', !/^\s*COMMIT/m.test(sql) && /^BEGIN;$/m.test(sql));

  dfw.model.meta.mendixVersion = '9.24.23';
  sql = wiz.sql(0, false);
  ok('wizard: on a runtime that was not checked the counter is not touched, and the script says so', !/UPDATE/.test(sql) && /Mendix 9\.24\.23 counts there is not verified/.test(sql));
  dfw.model.meta.mendixVersion = '11.12.0';
  dfw.sel = { 'Shop.Car': { count: 30 }, 'Shop.Vehicle': { count: 30 } };
  dfw.order = ['Shop.Vehicle', 'Shop.Car'];
  dfw.colsByEntity['Shop.Vehicle'] = wiz.cols(vehicle, dfw.detail);
  sql = wiz.sql(0, false);
  ok('wizard: a generalisation names itself in its own rows', /'Shop\.Vehicle'\)/.test(sql) && /'Shop\.Car'\)/.test(sql));

  // One table: the inherited columns are there for the file formats too.
  dfw.mode = 'single'; dfw.tableName = 'shop$car'; dfw.count = 5; dfw.order = ['_single'];
  dfw.colsByEntity = { _single: wiz.cols(car, dfw.detail) };
  eq('wizard: inherited attributes are offered for review', wiz.flat('_single').map(function (c) { return c.field; }).join(), 'doors,fuel,plate');
  t = parseInserts(wiz.sql(0, false));
  eq('wizard: one specialised table also fills the parent', Object.keys(t).join(), 'shop$vehicle,shop$car');

  // Pasted DDL: the declared sizes reach the script.
  dfw.mode = 'manual'; dfw.model = null; dfw.detail = null; dfw.count = 60;
  fakeEls['dfw-ddl'].value = 'CREATE TABLE shop (id bigint, key varchar(4) NOT NULL, price numeric(8,2), rate numeric(6,4), qty smallint);';
  global.dfwParseDdl();
  t = parseInserts(wiz.sql(0, false));
  const ddlRows = t.shop || [];
  eq('wizard: a DDL column named key reaches the script', Object.keys(ddlRows[0] || {}).join(), 'id,key,price,rate,qty');
  ok('wizard: a DDL text length is respected', ddlRows.every(function (r) { return r.key && r.key.length <= 6; }));
  ok('wizard: a DDL decimal keeps its scale', ddlRows.every(function (r) { return /^\d+\.\d{2}$/.test(r.price); }) && ddlRows.some(function (r) { return !/\.00$/.test(r.price); }));
  ok('wizard: ...and stays inside its precision', ddlRows.every(function (r) { return Number(r.rate) < 100 && /\.\d{4}$/.test(r.rate); }));
  ok('wizard: without a database the script says that the entity number is not known', /WARNING: Mendix keeps a number of the entity/.test(wiz.sql(0, false)));
}

// =========================================================================
// SQL / OQL FORMATTING ENGINE
// =========================================================================
// The old prettifySQL/formatOql both ran a blind `\s+` collapse and `\bKW\b`
// match over the WHOLE input, so a keyword sitting inside a string literal or
// a comment got uppercased and relocated as if it were code. These tests
// pin the failure cases the audit called out by name.
console.log('\nSQL/OQL formatting engine');
require('../public/js/tools/sql-engine.js');

const sqeMasked1 = global.sqeMask("WHERE name = 'ORDER BY' AND x = 1");
eq('mask: one string token extracted', sqeMasked1.tokens.length, 1);
eq('mask: token keeps the keyword verbatim', sqeMasked1.tokens[0].raw, "'ORDER BY'");
ok('mask: masked text has no literal ORDER BY left', sqeMasked1.masked.indexOf('ORDER BY') === -1);
eq('unmask: round-trips to the original string', global.sqeUnmask(sqeMasked1.masked, sqeMasked1.tokens), "WHERE name = 'ORDER BY' AND x = 1");

const sqeMasked2 = global.sqeMask("SELECT 1 -- FROM legacy\nFROM real_table");
eq('mask: line comment extracted as its own token', sqeMasked2.tokens[0].raw, '-- FROM legacy');
ok('mask: FROM inside the comment is not visible to a keyword scan', sqeMasked2.masked.indexOf('FROM legacy') === -1);
ok('mask: FROM in real code still visible', /FROM real_table/.test(sqeMasked2.masked));

const sqeMasked3 = global.sqeMask("/* multi\nline */ SELECT 1");
eq('mask: block comment spans newlines as one token', sqeMasked3.tokens[0].raw, '/* multi\nline */');

const sqeMasked4 = global.sqeMask("SET x = ''''"); // '''' = an escaped single quote inside the literal
eq('mask: doubled-quote escape stays inside the string token', sqeMasked4.tokens[0].raw, "''''");

// ── top-level split ──────────────────────────────────────────────────────
const sqeSplit1 = global.sqeSplitTopLevel('a, b, c');
eq('split: three plain items', sqeSplit1.length, 3);
eq('split: items trimmed', sqeSplit1[1], 'b');

const sqeSplit2 = global.sqeSplitTopLevel("price numeric(10,2), name text");
eq('split: a comma inside parens is not a boundary', sqeSplit2.length, 2);
eq('split: the paren-bearing column stays whole', sqeSplit2[0], 'price numeric(10,2)');

const sqeSplit3 = global.sqeSplitTopLevel('(SELECT a, b FROM t), c');
eq('split: a comma inside a subquery is not a boundary', sqeSplit3.length, 2);

// ── prettify (the real regression target: a keyword hiding in a literal) ──
const sqePrettyOpts = {
  breakKeywords: ['SELECT', 'FROM', 'WHERE', 'GROUP BY', 'ORDER BY', 'JOIN'],
  indentKeywords: ['AND', 'OR'],
  listKeywords: ['SELECT', 'GROUP BY', 'ORDER BY']
};
const sqePretty1 = global.sqePrettify("SELECT a, b FROM t WHERE name = 'ORDER BY' AND x = 1", sqePrettyOpts);
ok('prettify: the literal ORDER BY is not treated as the keyword',
  sqePretty1.indexOf("'ORDER BY'") !== -1 && sqePretty1.split('\n').filter(function (l) { return /^ORDER BY/.test(l.trim()); }).length === 0);
ok('prettify: SELECT columns split one per line', /SELECT\n\s+a,\n\s+b/.test(sqePretty1));
ok('prettify: WHERE starts its own line', /\nWHERE /.test(sqePretty1));

const sqePretty2 = global.sqePrettify('numeric(10,2)', { breakKeywords: [], indentKeywords: [], listKeywords: [] });
eq('prettify: passthrough with no keyword lists configured', sqePretty2, 'numeric(10,2)');

const sqePretty3 = global.sqePrettify("SELECT 1 -- pick the columns\nFROM t", sqePrettyOpts);
ok('prettify: a comment survives formatting unchanged', sqePretty3.indexOf('-- pick the columns') !== -1);

// ── 7.6: configurable indent width + keyword case (SQL Formatter settings) ──
const sqePretty4Space = global.sqePrettify('select a, b from t', Object.assign({}, sqePrettyOpts, { indentSize: 4 }));
ok('prettify: indentSize=4 uses 4-space list indent', /SELECT\n {4}a,\n {4}b/.test(sqePretty4Space));

const sqePrettyLower = global.sqePrettify('SELECT a FROM t WHERE a > 1', Object.assign({}, sqePrettyOpts, { keywordCase: 'lower' }));
ok('prettify: keywordCase=lower lowercases keywords', /^select\n {2}a\nfrom t\nwhere a > 1$/.test(sqePrettyLower));

const sqePrettyPreserve = global.sqePrettify('Select a From t Where a > 1', Object.assign({}, sqePrettyOpts, { keywordCase: 'preserve' }));
ok('prettify: keywordCase=preserve keeps the original casing', sqePrettyPreserve.indexOf('Select') !== -1 && sqePrettyPreserve.indexOf('From') !== -1 && sqePrettyPreserve.indexOf('Where') !== -1);
ok('prettify: keywordCase=preserve still recognizes mixed-case SELECT for list-splitting', /Select\n {2}a/.test(sqePrettyPreserve));

// ── subqueries format recursively; other parens stay inline ──
// A parenthesized group whose content begins with SELECT is a subquery: it is
// pretty-printed on its own, one indent level deeper, with the opening paren on
// the clause line and the closing paren back at the clause indent. Every other
// paren group (function args, an IN value-list, a grouped AND/OR) stays inline,
// its closing paren never misplaced — the original depth-0 guarantee.
const sqePrettySubquery = global.sqePrettify(
  "SELECT id, (SELECT count(*) FROM orders o WHERE o.customer_id = c.id) AS order_count FROM customers c",
  sqePrettyOpts);
ok('prettify: outer SELECT list splits into id + the subquery column',
  /SELECT\n\s+id,\n\s+\(/.test(sqePrettySubquery));
ok('prettify: the subquery body is formatted and indented deeper than its call',
  /\n {2}\(\n {4}SELECT\n {6}count\(\*\)\n {4}FROM orders o\n {4}WHERE o\.customer_id = c\.id\n {2}\) AS order_count/.test(sqePrettySubquery));
ok('prettify: no subquery keyword leaks to the outer (depth-0) column split',
  sqePrettySubquery.split('\n').filter(function (l) { return /^\s*FROM orders/.test(l); }).length === 1);

// A nested IN (SELECT …) opens its paren on the AND line and lays the inner
// query out below — the real readability win over the old one-line behaviour.
const sqePrettyInSub = global.sqePrettify(
  "SELECT a FROM t WHERE a = 1 AND b IN (SELECT x FROM u WHERE u.k = 2)",
  sqePrettyOpts);
ok('prettify: IN-subquery opens its paren on the clause line',
  /\n\s+AND b IN \(\n/.test(sqePrettyInSub));
ok('prettify: IN-subquery inner SELECT/FROM are formatted and indented',
  /\(\n\s+SELECT\n\s+x\n\s+FROM u\n\s+WHERE u\.k = 2\n\s+\)/.test(sqePrettyInSub));

const sqePrettyGrouped = global.sqePrettify("SELECT a FROM t WHERE a = 1 AND (b = 2 OR c = 3)", sqePrettyOpts);
ok('prettify: OR inside a grouped condition does not start its own line',
  sqePrettyGrouped.split('\n').filter(function (l) { return /^\s*OR /.test(l); }).length === 0);
ok('prettify: the grouped condition stays intact on the AND line',
  sqePrettyGrouped.indexOf('AND (b = 2 OR c = 3)') !== -1);

// ── formatting may move whitespace and keyword case, nothing else ──
const sqeFmt = function (sql) { return global.sqePrettify(sql, sqePrettyOpts); };
eq('prettify: two CTEs on one line are both laid out', sqeFmt('WITH a AS (SELECT 1), b AS (SELECT 2) SELECT x FROM a, b'),
  'WITH a AS (\n  SELECT\n    1\n), b AS (\n  SELECT\n    2\n)\nSELECT\n  x\nFROM a, b');
eq('prettify: a trailing -- comment ends its line and stays with its column',
  sqeFmt('SELECT a, -- first\n b,\n c -- third\n, d\nFROM t -- tab\nWHERE x IN (1, -- one\n 2)'),
  'SELECT\n  a, -- first\n  b,\n  c, -- third\n  d\nFROM t -- tab\nWHERE x IN (1, -- one\n  2)');
eq('prettify: a -- comment on its own line stays above its column', sqeFmt('SELECT a,\n -- why b\n b FROM t'), 'SELECT\n  a,\n  -- why b\n  b\nFROM t');
eq('prettify: comments above the query keep their lines', sqeFmt('-- one\n-- two\nSELECT a FROM t'), '-- one\n-- two\nSELECT\n  a\nFROM t');
eq('prettify: a subquery behind a comment is still laid out', sqeFmt('SELECT a FROM ( -- why\n SELECT b FROM u) x'),
  'SELECT\n  a\nFROM (\n  -- why\n  SELECT\n    b\n  FROM u\n) x');
eq('prettify: a column or table named like a keyword is one name', global.sqePrettify('select o.limit, o.end from sales$limit o',
  { breakKeywords: ['SELECT', 'FROM', 'LIMIT'], inlineKeywords: ['END'], listKeywords: ['SELECT'] }), 'SELECT\n  o.limit,\n  o.end\nFROM sales$limit o');
eq('prettify: a stray comma is shown, not repaired', sqeFmt('SELECT a,, b, FROM t'), 'SELECT\n  a,\n  ,\n  b,\nFROM t');
{
  // Everything that must survive: code without whitespace, literals, comments.
  const content = function (sql) {
    const m = global.sqeMask(sql), strings = [], comments = [];
    const code = m.masked.replace(/\0(\d+)\0/g, function (_, i) {
      const t = m.tokens[i];
      if (t.type === 'comment') { comments.push(t.raw.trim()); return ' '; }
      strings.push(t.raw);
      return ' S ';
    });
    return JSON.stringify([code.toLowerCase().match(/[\w.$]+|\S/g), strings, comments]);
  };
  const bits = ['a', 'b.set', "'it''s -- x'", '"order by"', '(SELECT 1)', '( -- why\n SELECT 1, 2)', '-- note, one\n', '/* b, c */', ',', ',', 'SELECT', 'FROM t',
    'WHERE', 'AND', 'GROUP BY', '(', ')', '=', '--\n'];
  let seed = 7, lost = '';
  const rnd = function (n) { // mulberry32
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  // A comma moves in front of a comment, never across code: compared without commas.
  const noCommas = function (s) { return s.replace(/",",/g, ''); };
  for (let k = 0; k < 3000 && !lost; k++) {
    let sql = '';
    for (let n = 3 + rnd(15); n > 0; n--) sql += bits[rnd(bits.length)] + (rnd(4) ? ' ' : '\n');
    if (noCommas(content(sqeFmt(sql))) !== noCommas(content(sql))) lost = sql;
  }
  eq('prettify: 3000 generated queries keep every name, literal and comment', lost, '');
}
eq('minify: a -- comment becomes a block comment, so the rest is not commented out',
  global.sqeMinify('SELECT a, -- first */ x\n b\nFROM t -- end'), 'SELECT a, /* first * / x */ b FROM t /* end */');
eq('terminate: the ; goes on its own line behind a -- comment', global.sqeTerminate('SELECT 1 -- x\n'), 'SELECT 1 -- x\n;');
eq('terminate: ...and right behind anything else', global.sqeTerminate("SELECT '--' ;\n"), "SELECT '--';");

// =========================================================================
// FORMAT VIEW — shared tokenizer / grouping (format-view.js)
// =========================================================================
console.log('\nFormat view — shared tokenizer');
// escHtml touches `document` at load in the browser; a minimal stub matching
// its real behaviour is enough to exercise the rendering here.
if (!global.escHtml) {
  global.escHtml = function (s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  };
}
require('../public/js/tools/format-view.js');

const fvKw = global.fvWords('kw', ['and', 'or', 'not']);
const fvNum = global.fvRe('num', '\\d+(?:\\.\\d+)?');
const fvId = global.fvRe('id', '[A-Za-z_]\\w*');
const fvParen = global.fvRe('paren', '[()]');
const fvMatchers = [global.fvRe('ws', '[ \\t]+'), fvNum, fvKw, fvId, fvParen];

const fvT1 = global.fvTokenize('a and 12', fvMatchers).filter(function (t) { return t.t !== 'ws'; });
eq('fvTokenize: three non-ws tokens', fvT1.length, 3);
eq('fvTokenize: keyword recognised', fvT1[1].t, 'kw');
eq('fvTokenize: number recognised', fvT1[2].t, 'num');

// The word-boundary relaxation: a keyword glued to a DIGIT still splits (a
// number cannot contain letters), but glued to a LETTER stays one identifier.
const fvGlued = global.fvTokenize('1000and', fvMatchers);
eq('fvTokenize: keyword after a digit splits off', fvGlued.length, 2);
eq('fvTokenize: the number half is a number', fvGlued[0].t, 'num');
eq('fvTokenize: the keyword half is a keyword', fvGlued[1].t, 'kw');
const fvLetterGlue = global.fvTokenize('fooand', fvMatchers);
eq('fvTokenize: keyword glued after a letter stays one identifier', fvLetterGlue.length, 1);
eq('fvTokenize: …and is tagged as an identifier, not a keyword', fvLetterGlue[0].t, 'id');

const fvGrp = global.fvTokenize('(a(b))', fvMatchers);
global.fvAssignBrackets(fvGrp);
const fvOpens = fvGrp.filter(function (t) { return t.v === '('; });
const fvCloses = fvGrp.filter(function (t) { return t.v === ')'; });
eq('fvAssignBrackets: outer ( pairs with the last )', fvOpens[0].g, fvCloses[fvCloses.length - 1].g);
eq('fvAssignBrackets: inner ( pairs with the inner )', fvOpens[1].g, fvCloses[0].g);
ok('fvAssignBrackets: the two pairs have distinct group ids', fvOpens[0].g !== fvOpens[1].g);

const fvHtml = global.fvTokensToHtml([{ t: 'kw', v: 'and', g: 3 }, { t: 'ws', v: ' ' }, { t: 'num', v: '1' }]);
ok('fvTokensToHtml: grouped token carries data-g', /<span class="ftok fk-kw" data-g="3">and<\/span>/.test(fvHtml));
ok('fvTokensToHtml: whitespace is emitted raw, no span', fvHtml.indexOf('> <') !== -1);

// =========================================================================
// MICROFLOW EXPRESSION FORMATTER
// =========================================================================
console.log('\nMicroflow Expression Formatter');
require('../public/js/tools/microflow-expression.js');

const mefSimple = global.mefFormat("if ($Customer/Status = 'Active') then $Customer/Email else 'unknown'");
ok('mef: breaks before if/then/else', /^if /.test(mefSimple) && /\nthen /.test(mefSimple) && /\nelse /.test(mefSimple));
ok('mef: the string literal is untouched', mefSimple.indexOf("'Active'") !== -1 && mefSimple.indexOf("'unknown'") !== -1);

const mefNested = global.mefFormat("if (($A > 10) and ($B < 5)) then (if ($C = true) then 1 else 2) else 3");
const mefNestedLines = mefNested.split('\n');
eq('mef: outer if/then/else at depth 0', mefNestedLines[0].indexOf('if ((') === 0, true);
eq('mef: the nested if is indented one level', mefNestedLines[2], '  if ($C = true)');
ok('mef: the nested then/else are indented to match the nested if', mefNestedLines[3].indexOf('  then') === 0 && mefNestedLines[4].indexOf('  else') === 0);
ok('mef: the outer else is back at depth 0', mefNestedLines[5].indexOf('else 3') === 0);

const mefElseIf = global.mefFormat("if (a) then 1 else if (b) then 2 else 3");
ok('mef: else-if is kept as one unit, not split into else + if', /\nelse if \(b\)/.test(mefElseIf));

const mefKeywordInString = global.mefFormat("if ($Status = 'then this') then 1 else 2");
ok('mef: a keyword hiding inside a string literal is not treated as a break point',
  mefKeywordInString.indexOf("'then this'") !== -1 && mefKeywordInString.split('\n').filter(function (l) { return /^\s*then this/.test(l); }).length === 0);

eq('mef: enumeration values, association paths and constants are one name each',
  global.mefFormat('if $Order/Status=Sales.OrderStatus.Open then $Order/Sales.Order_Customer/Sales.Customer/Name else @Mod.Default'),
  'if $Order/Status = Sales.OrderStatus.Open\nthen $Order/Sales.Order_Customer/Sales.Customer/Name\nelse @Mod.Default');
eq('mef: a module named like a keyword is still a name', global.mefFormat('$x = Mod.Kind.Open'), '$x = Mod.Kind.Open');
eq('mef: comments stay whole and a // comment ends its line', global.mefFormat('// if first\nif $a // then why\nthen /* x  y */ 1 else 2'),
  '// if first\nif $a // then why\nthen /* x  y */ 1\nelse 2');
eq('mef: a negative number stays one', global.mefFormat('if $x>-1 then $y*-2 else 3-1'), 'if $x > -1\nthen $y * -2\nelse 3 - 1');
eq('mef: a text literal that spans lines keeps its spaces', global.mefFormat("'a  \n  b'+$c"), "'a  \n  b' + $c");

// The glue-fix: spaces are stripped from the pasted input, and canonical
// spacing plus line breaks must be re-inserted.
const mefGlued = global.mefFormat("if$A/Type='x'and$B>1000.0then'Y'else'Z'");
ok('mef glue-fix: no keyword stays glued to its neighbour',
  /\bif \$A\/Type = 'x' and \$B > 1000\.0\b/.test(mefGlued.replace(/\n/g, ' ')));
ok('mef glue-fix: then/else still break onto their own lines',
  /\nthen 'Y'/.test(mefGlued) && /\nelse 'Z'/.test(mefGlued));

const mefHl = global.mefHighlight(global.mefFormat("if (empty($Customer/Email)) then trim($Customer/Name) else $Customer/Email"));
ok('mef highlight: if/then/else are control tokens', /<span class="ftok fk-ctrl"[^>]*>if<\/span>/.test(mefHl) && /<span class="ftok fk-ctrl"[^>]*>then<\/span>/.test(mefHl));
ok('mef highlight: empty wrapped as a keyword, not a function', /<span class="ftok fk-kw">empty<\/span>/.test(mefHl));
ok('mef highlight: trim wrapped as a Mendix function', /<span class="ftok fk-fn">trim<\/span>/.test(mefHl));
ok('mef highlight: the $Customer path wrapped as a variable', /<span class="ftok fk-var">\$Customer\/Email<\/span>/.test(mefHl));
ok('mef highlight: no leaked mask placeholder', mefHl.indexOf(String.fromCharCode(0)) === -1);

// if/then/else and their parens each get a shared hover group.
const mefGrp = global.mefHighlight(global.mefFormat("if (a) then 1 else 2"));
const mefIf = mefGrp.match(/<span class="ftok fk-ctrl" data-g="(\d+)">if<\/span>/);
const mefThen = mefGrp.match(/<span class="ftok fk-ctrl" data-g="(\d+)">then<\/span>/);
const mefElse = mefGrp.match(/<span class="ftok fk-ctrl" data-g="(\d+)">else<\/span>/);
ok('mef grouping: if/then/else share one hover group', !!mefIf && mefIf[1] === mefThen[1] && mefIf[1] === mefElse[1]);
const mefParens = mefGrp.match(/<span class="ftok fk-paren" data-g="(\d+)">[()]<\/span>/g) || [];
ok('mef grouping: the ( and ) are grouped for bracket matching', mefParens.length === 2);

// =========================================================================
// SQL FORMATTER — tokenizer highlighting (sql.js)
// =========================================================================
console.log('\nSQL Formatter highlighting');
require('../public/js/tools/sql.js');

const sqlHl = global.sqlHighlight("SELECT SUM(a * b) AS total FROM Sales.Customer WHERE Status = 'Active'");
ok('sql highlight: keywords coloured', /<span class="ftok fk-kw">SELECT<\/span>/.test(sqlHl));
ok('sql highlight: functions get their own colour', /<span class="ftok fk-fn">SUM<\/span>/.test(sqlHl));
ok('sql highlight: operators get their own colour', /<span class="ftok fk-op">\*<\/span>/.test(sqlHl));
ok('sql highlight: a column path is one variable token', /<span class="ftok fk-var">Sales\.Customer<\/span>/.test(sqlHl));
ok('sql highlight: string literal coloured, keyword inside it untouched', /<span class="ftok fk-str">'Active'<\/span>/.test(sqlHl));
const sqlParens = (sqlHl.match(/<span class="ftok fk-paren" data-g="\d+">/g) || []);
ok('sql highlight: matching parens grouped for hover', sqlParens.length === 2);

// A keyword hiding inside a literal must not be recoloured as a keyword.
const sqlLitKw = global.sqlHighlight("WHERE name = 'ORDER BY'");
ok('sql highlight: ORDER BY inside a string stays a string, not a keyword',
  /<span class="ftok fk-str">'ORDER BY'<\/span>/.test(sqlLitKw) && sqlLitKw.indexOf('fk-kw">ORDER') === -1);

// =========================================================================
// XPATH FORMATTER — tokenizer highlighting (xpath.js)
// =========================================================================
console.log('\nXPath Formatter highlighting');
require('../public/js/tools/xpath.js');

const xpHl = global.xpathHighlight("[starts-with(Name, 'Test') and Status = 'Active']");
ok('xpath highlight: hyphenated function name spanned whole', /<span class="ftok fk-fn">starts-with<\/span>/.test(xpHl));
ok('xpath highlight: and coloured as a keyword', /<span class="ftok fk-kw">and<\/span>/.test(xpHl));
const xpBrackets = (xpHl.match(/<span class="ftok fk-bracket" data-g="\d+">/g) || []);
ok('xpath highlight: the [ ] constraint brackets are grouped', xpBrackets.length === 2);
eq('xpath format: a variable keeps its $', global.xpathFormat("[Sales.Order_User=$currentUser and Total>-5]"), '[Sales.Order_User = $currentUser and Total > -5]');
eq('xpath format: ...also with a path behind it', global.xpathFormat("//Sales.Order[Sales.Order_Customer=$Ctx/Sales.Ctx_Customer]"), '//Sales.Order[Sales.Order_Customer = $Ctx/Sales.Ctx_Customer]');

// =========================================================================
// JSON TREE — bracket matching (json.js renderJsonTree)
// =========================================================================
console.log('\nJSON tree bracket matching');
require('../public/js/tools/json.js');

const jtHtml = global.renderJsonTree(global.jsonParseNodes('{"a":[1,2]}').root, 0);
const jtOpenObj = jtHtml.match(/data-g="([^"]+)">\{<\/span>/);
ok('json tree: the opening { is a brace tagged with a group id', !!jtOpenObj);
ok('json tree: the { and } (plus the collapsed-placeholder copy) share the group',
  jtHtml.split('data-g="' + jtOpenObj[1] + '"').length - 1 === 3);
const jtOpenArr = jtHtml.match(/data-g="([^"]+)">\[<\/span>/);
ok('json tree: the [ is tagged with a DIFFERENT group id than the {',
  !!jtOpenArr && jtOpenArr[1] !== jtOpenObj[1]);

// =========================================================================
// XPATH — deep-hop detection (7.7)
// =========================================================================
console.log('\nXPath deep-hop detection');
require('../public/js/tools/xpath.js');

eq('xpath hops: a real 2-hop association path is named',
  global.xpathDeepHops("[Mod.A/Mod.B/Attr = '1']").join('>'), 'Mod.A>Mod.B');

// code review fix: a literal '/' inside a string constraint (URL, date, or
// any value containing a slash) must never be split into fake hop segments —
// sqeMask now runs before the bracket content is split on '/'.
eq('xpath hops: a string literal containing slashes yields no fake hops',
  global.xpathDeepHops("[Name = 'a/b/c']").length, 0);
eq('xpath hops: a URL-valued attribute yields no fake hops',
  global.xpathDeepHops("[WebsiteUrl = 'https://example.com/path']").length, 0);
eq('xpath hops: a dd/mm/yyyy-style date string yields no fake hops',
  global.xpathDeepHops("[CreatedDate = '31/12/2026']").length, 0);

// =========================================================================
// JWT DECODER — signature verification helpers (8.3/8.4)
// =========================================================================
console.log('\nJWT Decoder');
require('../public/js/tools/jwt.js');

const jwtB64 = Buffer.from(JSON.stringify({ alg: 'RS256', typ: 'JWT' })).toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
eq('jwt: base64url JSON decodes', global.jwtBase64UrlDecodeJson(jwtB64).alg, 'RS256');
{
  const utf = Buffer.from(JSON.stringify({ name: 'Zażółć gęślą jaźń', emoji: '😀' })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const dec = global.jwtBase64UrlDecodeJson(utf);
  eq('jwt: Polish characters decode as UTF-8', dec && dec.name, 'Zażółć gęślą jaźń');
  eq('jwt: a 4-byte character decodes as UTF-8', dec && dec.emoji, '😀');
}
eq('jwt: malformed base64url returns null, not a throw', global.jwtBase64UrlDecodeJson('not-json-!!!'), null);

ok('jwt: a known claim (exp) gets a title tooltip', /title="[^"]*[Ee]xpiration/.test(global.jwtClaimCell('exp')));
eq('jwt: an unknown claim gets no tooltip wrapper', global.jwtClaimCell('custom_claim'), 'custom_claim');

const jwkA = { kty: 'RSA', kid: 'key-a', n: 'x', e: 'AQAB' };
const jwkB = { kty: 'RSA', kid: 'key-b', n: 'y', e: 'AQAB' };
eq('jwt: JWKS key selected by matching kid', global.jwtSelectJwk({ keys: [jwkA, jwkB] }, { alg: 'RS256', kid: 'key-b' }).kid, 'key-b');
eq('jwt: JWKS falls back to matching kty when no kid matches', global.jwtSelectJwk({ keys: [jwkA, jwkB] }, { alg: 'RS256', kid: 'unknown' }).kid, 'key-a');
eq('jwt: a bare JWK (not a JWKS) is used directly', global.jwtSelectJwk(jwkA, { alg: 'RS256' }).kid, 'key-a');

// A document whose elements are made on first use, for the parts of a tool that only write to it.
// `values` presets element values by id; `run` gets the elements and its result is returned.
function withFakeDocument(values, run) {
  const saved = global.document, els = {};
  const el = id => els[id] || (els[id] = { value: values[id] === undefined ? '' : values[id], innerHTML: '', textContent: '', style: {}, checked: false, addEventListener: () => {}, querySelectorAll: () => [] });
  global.document = { getElementById: el, querySelectorAll: () => [], querySelector: () => null };
  try { return run(el); } finally { global.document = saved; }
}
{
  const part = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const show = payload => withFakeDocument({ 'jwt-input': part({ alg: 'RS256', jwk: { kty: 'RSA' } }) + '.' + part(payload) + '.x' }, el => {
    global.jwtDecode();
    return { header: el('jwt-header-table').innerHTML, claims: el('jwt-payload-table').innerHTML, status: el('jwt-status-banner').innerHTML, line: el('jwt-timeline').innerHTML };
  });
  const now = Math.floor(Date.now() / 1000);
  const roles = show({ realm_access: { roles: ['admin', '<b>'] }, resource_access: { shop: { roles: ['view'] } }, aud: ['a', 'b'], note: null });
  ok('jwt: roles inside objects are readable', roles.claims.indexOf('{&quot;roles&quot;:[&quot;admin&quot;,&quot;&lt;b&gt;&quot;]}') !== -1 && roles.claims.indexOf('{&quot;shop&quot;:{&quot;roles&quot;:[&quot;view&quot;]}}') !== -1 && !/\[object/.test(roles.claims + roles.header), roles.claims);
  const early = show({ iat: now, nbf: now + 600, exp: now + 3600 });
  ok('jwt: a token whose nbf is in the future is not valid yet', /Token Not Valid Yet.*in 10 min/.test(early.status) && !/Token Valid/.test(early.status), early.status);
  ok('jwt: ...also without exp', /Token Not Valid Yet/.test(show({ nbf: now + 600 }).status));
  const noIat = show({ exp: now + 3600 });
  ok('jwt: without iat no issue date and no lifetime is made up', /Token Valid/.test(noIat.status) && /Issued: not in the token/.test(noIat.line) && !/1970|Lifetime|jwt-progress/.test(noIat.line), noIat.line);
  const full = show({ iat: now - 1800, nbf: now - 1800, exp: now + 1800 });
  ok('jwt: a token with every time claim shows its lifetime as before', /Token Valid/.test(full.status) && /Lifetime: 60 min &mdash; 50% remaining/.test(full.line) && /width:50/.test(full.line), full.line);
  const st = (p, t) => global.jwtTimeState(p, t).state;
  eq('jwt: the state around nbf and exp', [99, 100, 200, 201].map(t => st({ nbf: 100, exp: 200 }, t)).join(), 'early,valid,valid,expired');
  eq('jwt: no exp, exp 0, exp in quotes', [{}, { exp: 0 }, { exp: '200' }].map(p => st(p, 201)).join(), 'no-exp,expired,expired');
}

// =========================================================================
// ENCODER / DECODER — auto-detect, recursive decode, binary round-trip (10.1)
// =========================================================================
console.log('\nEncoder / Decoder');
require('../public/js/tools/encoder.js');

// Data-driven rule: only claim a type when decoding actually succeeds and
// produces something — plain prose must never be misdetected.
eq('encoder detect: real Base64 text is recognized', global.encDetectType(Buffer.from('Hello Mendix world').toString('base64')), 'base64');
eq('encoder detect: real URL-encoding is recognized', global.encDetectType('a%20b%2Fc'), 'url');
eq('encoder detect: plain prose is not misdetected as anything', global.encDetectType('The quick brown fox jumps'), null);
eq('encoder detect: short base64-alphabet word stays undetected (ambiguous)', global.encDetectType('Test'), null);
eq('encoder detect: empty input detects nothing', global.encDetectType(''), null);

// Recursive decode: stops as soon as the value stabilizes, never loops forever.
const doubleUrl = encodeURIComponent(encodeURIComponent('a b/c'));
const r1 = global.encDecodeRecursiveValue('url', doubleUrl, 10);
eq('encoder recursive: double URL-encoding fully unwound', r1.result, 'a b/c');
eq('encoder recursive: reports 2 layers for double-encoding', r1.layers, 2);
const r2 = global.encDecodeRecursiveValue('url', 'plain text', 10);
eq('encoder recursive: plain text (nothing to decode) reports 0 layers', r2.layers, 0);
eq('encoder recursive: plain text passes through unchanged', r2.result, 'plain text');

// Binary round-trip: bytes survive encode→decode exactly (the reason the file
// path bypasses the text-based unescape/encodeURIComponent trick).
const rawBytes = new Uint8Array([0, 1, 2, 253, 254, 255, 65, 66, 67]);
const b64 = global.encBytesToBase64(rawBytes);
const roundTrip = global.encBase64ToBytes(b64);
ok('encoder binary round-trip: byte-for-byte identical', roundTrip.length === rawBytes.length && rawBytes.every((b, idx) => roundTrip[idx] === b));

// Pasting never changes the tab: what Encode does next is what the user chose.
{
  const paste = (mode, text) => withFakeDocument({}, el => {
    global.encSetMode(mode);
    el('enc-input').value = text;
    global.encOnInput();
    const r = { auto: el('enc-output').value, status: el('enc-status').textContent };
    global.encEncode();
    r.encoded = el('enc-output').value; r.after = el('enc-status').textContent;
    return r;
  });
  const b64 = Buffer.from('Hello Mendix world').toString('base64');
  eq('encoder paste: Base64-looking text on the URL tab is still URL-encoded', paste('url', b64 + '==').encoded, encodeURIComponent(b64 + '=='));
  eq('encoder paste: %20 on the Base64 tab is still Base64-encoded', paste('base64', 'a%20b').encoded, Buffer.from('a%20b').toString('base64'));
  const other = paste('base64', 'a%20b');
  ok('encoder paste: the other encoding is only named', /looks like URL encoding/.test(other.status) && other.auto === '', other.status);
  const same = paste('base64', b64);
  eq('encoder paste: text in the encoding of the tab is decoded at once', same.auto, 'Hello Mendix world');
  eq('encoder paste: the note about decoding goes away with Encode', same.after, '');
}

// =========================================================================
// TIMESTAMP CONVERTER — epoch-aware parsing, Mendix token preview (10.2)
// =========================================================================
console.log('\nTimestamp Converter');
require('../public/js/tools/timestamp.js');

eq('timestamp parse: 13-digit epoch ms', global.tsParseDate('1716220800000').getTime(), 1716220800000);
eq('timestamp parse: 10-digit epoch s', global.tsParseDate('1716220800').getTime(), 1716220800000);
eq('timestamp parse: ISO 8601 string', global.tsParseDate('2024-05-20T12:00:00Z').getTime(), Date.parse('2024-05-20T12:00:00Z'));
eq('timestamp parse: unparseable input returns null, not a throw', global.tsParseDate('not a date'), null);
eq('timestamp parse: empty input returns null', global.tsParseDate(''), null);

const tsAt = raw => { const d = global.tsParseDate(raw); return d && d.toISOString(); };
eq('timestamp parse: seconds before 2001', tsAt('946684800'), '2000-01-01T00:00:00.000Z');
eq('timestamp parse: the epoch itself', tsAt('0'), '1970-01-01T00:00:00.000Z');
eq('timestamp parse: one day in seconds', tsAt('86400'), '1970-01-02T00:00:00.000Z');
eq('timestamp parse: 10 digits are the last seconds', tsAt('9999999999'), '2286-11-20T17:46:39.000Z');
eq('timestamp parse: 11 digits are the first milliseconds', tsAt('10000000000'), '1970-04-26T17:46:40.000Z');
eq('timestamp parse: 12-digit milliseconds', tsAt('946684800000'), '2000-01-01T00:00:00.000Z');
eq('timestamp parse: negative seconds', tsAt('-86400'), '1969-12-31T00:00:00.000Z');
eq('timestamp parse: negative milliseconds', tsAt('-86400000000'), '1967-04-07T00:00:00.000Z');
eq('timestamp parse: four digits stay a year', global.tsParseDate('2024').getUTCFullYear(), 2024);
eq('timestamp parse: 20240520 is not guessed at', tsAt('20240520'), null);
eq('timestamp parse: 14 digits and more are not guessed at', tsAt('1716220800000000'), null);
{
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tools', 'timestamp.js'), 'utf8').replace(/^export\s+/gm, '');
  const convert = new Function('window', src + '; return tsConvert;')(global);
  const savedTz = process.env.TZ;
  const local = (zone, iso) => {
    process.env.TZ = zone;
    return withFakeDocument({ 'ts-input': iso, 'ts-tz-select': 'UTC' }, el => { convert(); return (/ISO 8601 \(Local\).*?title="Click to copy">([^<]*)/.exec(el('ts-grid').innerHTML) || [])[1]; });
  };
  const got = [local('Europe/Warsaw', '2024-07-01T12:00:00Z'), local('Europe/Warsaw', '2024-01-01T12:00:00Z'), local('America/St_Johns', '2024-07-01T12:00:00Z')];
  if (savedTz === undefined) delete process.env.TZ; else process.env.TZ = savedTz;
  eq('timestamp: the local time has the offset of its own date, in summer and in winter', got.join(' '), '2024-07-01T14:00:00.000+02:00 2024-01-01T13:00:00.000+01:00 2024-07-01T09:30:00.000-02:30');
}

// Data-driven rule: only tokens whose value is unambiguous by construction —
// no EndOf* (Mendix docs don't pin the boundary) and BeginOfCurrentWeek(UTC)
// carries a note rather than being presented as authoritative.
const tokenFixedNow = new Date(2026, 6, 24, 15, 42, 7, 0); // Friday 2026-07-24 15:42:07 local
const tokens = global.tsMendixTokenPreview(tokenFixedNow);
const tokenById = Object.fromEntries(tokens.map(t => [t.token, t]));
eq('mendix tokens: CurrentDateTime is the given instant', tokenById['[%CurrentDateTime%]'].date.getTime(), tokenFixedNow.getTime());
eq('mendix tokens: BeginOfCurrentDay truncates to local midnight', tokenById['[%BeginOfCurrentDay%]'].date.toTimeString().slice(0, 8), '00:00:00');
eq('mendix tokens: BeginOfCurrentHour truncates to the hour', tokenById['[%BeginOfCurrentHour%]'].date.getMinutes(), 0);
eq('mendix tokens: BeginOfCurrentMonth is day 1', tokenById['[%BeginOfCurrentMonth%]'].date.getDate(), 1);
eq('mendix tokens: BeginOfCurrentYear is Jan 1', tokenById['[%BeginOfCurrentYear%]'].date.getMonth(), 0);
eq('mendix tokens: BeginOfCurrentWeek lands on a Monday (ISO-8601)', tokenById['[%BeginOfCurrentWeek%]'].date.getDay(), 1);
ok('mendix tokens: BeginOfCurrentWeek carries a locale caveat, not asserted as authoritative', !!tokenById['[%BeginOfCurrentWeek%]'].note);
ok('mendix tokens: no EndOf* token is fabricated (Mendix docs leave the boundary unspecified)', !tokens.some(t => /EndOf/.test(t.token)));

// =========================================================================
// JAVA REGEX TESTER — Mendix/NL presets, replace preview (10.3)
// =========================================================================
console.log('\nRegex Tester');
require('../public/js/tools/regex.js');

const rxPresets = global.REGEX_PRESETS;
function rxPreset(id) { return rxPresets.find(p => p.id === id); }
ok('regex presets: email accepts a real address', new RegExp(rxPreset('email').pattern).test('dev@mendix.com'));
ok('regex presets: email rejects a bare word', !new RegExp(rxPreset('email').pattern).test('notanemail'));
ok('regex presets: Dutch phone accepts a mobile number', new RegExp(rxPreset('nl-phone').pattern).test('0612345678'));
ok('regex presets: Dutch phone rejects too few digits', !new RegExp(rxPreset('nl-phone').pattern).test('061234'));
ok('regex presets: Dutch BSN accepts 9 digits', new RegExp(rxPreset('nl-bsn').pattern).test('123456789'));
ok('regex presets: Dutch BSN rejects 8 digits', !new RegExp(rxPreset('nl-bsn').pattern).test('12345678'));
ok('regex presets: BSN preset is honest about being format-only, not a checksum', /11-proef/.test(rxPreset('nl-bsn').note));
ok('regex presets: Dutch IBAN accepts NL + 4 letters + 10 digits', new RegExp(rxPreset('nl-iban').pattern).test('NL91ABNA0417164300'));
ok('regex presets: Dutch IBAN rejects a German IBAN', !new RegExp(rxPreset('nl-iban').pattern).test('DE89370400440532013000'));
ok('regex presets: Mendix entity path accepts Module.Entity', new RegExp(rxPreset('mx-entity-path').pattern).test('Sales.Order'));
ok('regex presets: Mendix entity path accepts an association chain', new RegExp(rxPreset('mx-entity-path').pattern).test('Sales.Order_Customer/Sales.Customer'));
ok('regex presets: Mendix entity path rejects a bare word', !new RegExp(rxPreset('mx-entity-path').pattern).test('Order'));

// regexRun is the whole job the Worker does: matches, groups and the replace
// preview from one call, with errors returned instead of thrown.
const rxRun = (pattern, flags, test, extra) => global.regexRun(Object.assign({ pattern: pattern, flags: flags, test: test, isMatchMode: false, replacement: null }, extra || {}));
eq('regex run: group reference substitution', rxRun('(\\w+)@(\\w+)', '', 'dev@mendix', { replacement: '$2:$1' }).replaced, 'mendix:dev');
eq('regex run: no replacement means no replace preview', rxRun('a', '', 'abc').replaced, null);
eq('regex run: an empty replacement removes every match', rxRun('\\d', '', 'a1b22c', { replacement: '' }).replaced, 'abc');
ok('regex run: an invalid pattern reports an error instead of throwing', !!rxRun('(', '', 'abc', { replacement: 'x' }).error);
eq('regex run: every match with its index, without the g flag too', JSON.stringify(rxRun('\\d+', '', 'a1 b22 c333').matches.map(m => [m.index, m.text])), JSON.stringify([[1, '1'], [4, '22'], [8, '333']]));
eq('regex run: numbered groups, an unmatched one stays undefined', JSON.stringify(rxRun('(a)|(b)', 'g', 'b').matches[0].groups), JSON.stringify([undefined, 'b']));
eq('regex run: named groups', JSON.stringify(rxRun('(?<mod>\\w+)\\.(?<ent>\\w+)', 'g', 'Sales.Order').matches[0].named), JSON.stringify({ mod: 'Sales', ent: 'Order' }));
eq('regex run: isMatch mode anchors to the whole string', rxRun('\\d+', 'g', 'abc 123', { isMatchMode: true }).matches.length, 0);
eq('regex run: isMatch mode accepts a full match', rxRun('\\d+', 'g', '123', { isMatchMode: true }).matches.length, 1);
eq('regex run: isMatch mode does not change the replace preview', rxRun('\\d+', 'g', 'abc 123', { isMatchMode: true, replacement: '#' }).replaced, 'abc #');
eq('regex run: zero-length matches do not loop forever', rxRun('x*', 'g', 'ab').matches.length, 3);
{
  const src = fs.readFileSync(path.join(__dirname, '..', 'public', 'js', 'tools', 'regex.js'), 'utf8').replace(/^export\s+/gm, '');
  const render = new Function('window', src + '; return regexRender;')({});
  const shown = (pattern, test, extra) => withFakeDocument({}, el => {
    render(rxRun(pattern, 'g', test, extra), test);
    return el('regex-stats').innerHTML.replace(/<[^>]*>/g, '') + ' | ' + el('regex-matches').innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  });
  eq('regex show: an empty match is a match', shown('\\d*', '', { isMatchMode: true }), '1 match | Match 1 (Index: 0) (empty match)');
  eq('regex show: empty matches are counted and listed with the others', shown('\\d*', 'a1'), '3 matches | Match 1 (Index: 0) (empty match) Match 2 (Index: 1) 1 Match 3 (Index: 2) (empty match)');
  eq('regex show: no match stays no match', shown('\\d+', 'abc'), '0 matches | No matches found');
}
rxPresets.forEach(p => ok('regex run: preset "' + p.id + '" compiles', rxRun(p.pattern, p.flags, 'x').error === null));
// The Worker is built from the function's own source, so it must not lean on
// anything outside itself.
ok('regex run: runs from its source text alone', (new Function('return (' + global.regexRun.toString() + ')({pattern:"a",flags:"",test:"aa",isMatchMode:false,replacement:"b"}).replaced'))() === 'bb');

// =========================================================================
// PASSWORD GENERATOR — strength meter, Mendix Cloud preset charset (10.4)
// =========================================================================
console.log('\nPassword Generator');
require('../public/js/tools/password-generator.js');

eq('pwd entropy: 0 for empty/degenerate input', global.pwdEntropyBits(0, 26), 0);
eq('pwd entropy: length * log2(charset size)', global.pwdEntropyBits(8, 26), 8 * Math.log2(26));
eq('pwd strength label: short/small-charset password is Weak', global.pwdStrengthLabel(20), 'Weak');
eq('pwd strength label: a 20-char full-charset password is Very strong', global.pwdStrengthLabel(global.pwdEntropyBits(20, 95)) , 'Very strong');
ok('pwd crack time: near-zero entropy is near-instant', global.pwdCrackTimeSeconds(1, 1e10) < 1);
eq('pwd duration format: sub-second stays human ("< 1 second")', global.pwdFormatDuration(0.4), '< 1 second');
ok('pwd duration format: a multi-year duration is expressed in years', /years?$/.test(global.pwdFormatDuration(31536000 * 5)));
eq('pwd charset: Mendix Cloud preset (upper+lower+num+spec) is all four sets combined', global.pwdBuildCharset({ up: true, low: true, num: true, spec: true }).length, 26 + 26 + 10 + 29);
eq('pwd charset: no boxes checked yields an empty charset', global.pwdBuildCharset({}), '');

// =========================================================================
// TEXT DIFF — change stats, ignore-whitespace comparison (10.5)
// =========================================================================
console.log('\nText Diff');
require('../public/js/tools/diff.js');

eq('diff normalize: ignoreWs collapses internal runs and trims', global.diffNormalizeLine('  a   b  ', true), 'a b');
eq('diff normalize: ignoreWs off leaves the line untouched', global.diffNormalizeLine('  a   b  ', false), '  a   b  ');

// Data-driven rule: diffStats counts what diffCompare actually classified
// (the 'col' array), not a separate re-derivation that could drift from it.
eq('diff stats: counts added/removed/modified from the aligned column', JSON.stringify(global.diffStats([['equal','x'],['added','y'],['removed','z'],['mod','a','b'],['mod','c','d']])), JSON.stringify({added:1,removed:1,modified:2}));
eq('diff stats: an all-equal diff reports zero changes', JSON.stringify(global.diffStats([['equal','x'],['equal','y']])), JSON.stringify({added:0,removed:0,modified:0}));

// Ignore whitespace: a line differing only by whitespace becomes 'equal'
// instead of a removed+added pair, once compared through the normalized key.
const wsA = ['line one', '  line two  ', 'line three'];
const wsB = ['line one', 'line two', 'line three'];
const withWs = global.computeDiff(wsA, wsB);
const withoutWs = global.computeDiff(wsA, wsB, l => global.diffNormalizeLine(l, true));
ok('diff ignore-ws off: a whitespace-only difference shows as a real change', withWs.some(d => d[0] === 'added' || d[0] === 'removed'));
ok('diff ignore-ws on: a whitespace-only difference is treated as equal', withoutWs.every(d => d[0] === 'equal'));

// Lines shared at the start and the end stay out of the LCS table: two
// 20,000-line texts that differ in five lines are compared, not refused.
const bigA = Array.from({ length: 20000 }, (_, i) => 'line ' + i);
const bigB = bigA.slice();
[10000, 10001, 10050, 10100, 10200].forEach(i => { bigB[i] = 'changed ' + i; });
const bigDiff = global.computeDiff(bigA, bigB);
ok('diff: 20,000 lines with five changed are compared', Array.isArray(bigDiff));
eq('diff: ...five lines removed', bigDiff.filter(d => d[0] === 'removed').length, 5);
eq('diff: ...five lines added', bigDiff.filter(d => d[0] === 'added').length, 5);
eq('diff: ...and the rest equal', bigDiff.filter(d => d[0] === 'equal').length, 19995);
eq('diff: the left side reads back in order', bigDiff.filter(d => d[0] !== 'added').map(d => d[1]).join('\n'), bigA.join('\n'));
eq('diff: the right side reads back in order', bigDiff.filter(d => d[0] !== 'removed').map(d => d[1]).join('\n'), bigB.join('\n'));
eq('diff: a line repeated across the change is not counted twice', JSON.stringify(global.computeDiff(['a', 'a'], ['a'])), JSON.stringify([['equal', 'a'], ['removed', 'a']]));
eq('diff: an insertion in the middle keeps both ends equal', JSON.stringify(global.computeDiff(['a', 'c'], ['a', 'b', 'c'])), JSON.stringify([['equal', 'a'], ['added', 'b'], ['equal', 'c']]));
// Two texts with nothing in common would need a 10,000 x 10,000 table.
const hugeDiff = global.computeDiff(Array.from({ length: 10000 }, (_, i) => 'a' + i), Array.from({ length: 10000 }, (_, i) => 'b' + i));
eq('diff: 10,000 x 10,000 different lines are refused, not allocated', JSON.stringify(hugeDiff), JSON.stringify({ tooLarge: true, linesA: 10000, linesB: 10000 }));
ok('diff: the refusal names both line counts', /10,000 on the left and 10,000 on the right/.test(global.diffTooLargeMessage(hugeDiff)), global.diffTooLargeMessage(hugeDiff));

// =========================================================================
// HTTP STATUS CODES — search (already existed), "In Mendix" column (10.6)
// =========================================================================
console.log('\nHTTP Status Codes');
require('../public/js/tools/http-codes.js');

const httpCodes = global.HTTP_CODES;
eq('http codes: 25 codes total (22 + 303/408/560 from the NewLogs pass)', httpCodes.length, 25);
ok('http codes: every code has a non-empty "In Mendix" note', httpCodes.every(c => c.mendix && c.mendix.trim().length > 0));
ok('http codes: the Mendix note is distinct from the generic description (no duplication)', httpCodes.every(c => c.mendix !== c.desc));
ok('http search: matches by code number', global.httpMatchesSearch(httpCodes.find(c => c.code === 404), '404'));
ok('http search: matches by name', global.httpMatchesSearch(httpCodes.find(c => c.code === 404), 'not found'));
ok('http search: matches Mendix-specific content too (not just the generic desc)', global.httpMatchesSearch(httpCodes.find(c => c.code === 403), 'microflow'));
ok('http search: a non-matching query excludes the code', !global.httpMatchesSearch(httpCodes.find(c => c.code === 404), 'gateway timeout'));

// Coverage of *reality*: every status code below was observed in 7 791 364 real
// requests across ten production Mendix apps. A reference table that silently
// lacks one sends the reader to a search engine, which is the failure this
// tool exists to prevent.
[200, 301, 302, 303, 400, 401, 403, 404, 405, 408, 422, 500, 502, 560].forEach(function (code) {
  ok('http codes: observed-in-production code ' + code + ' has an entry',
    httpCodes.some(c => c.code === code));
});
// 551 occurred exactly once in the corpus — too thin to define, so it is named
// in the 560 entry rather than given a fabricated meaning of its own.
ok('http codes: the one-off 551 is explained in prose, not invented as an entry',
  !httpCodes.some(c => c.code === 551) &&
  /\b551\b/.test(httpCodes.map(c => c.name + c.desc + c.info + c.mendix).join(' ')));

// Structural invariants for every entry, old and new.
httpCodes.forEach(function (c) {
  eq('http codes: ' + c.code + ' category matches its first digit', c.cat, String(c.code)[0]);
  ok('http codes: ' + c.code + ' has name/desc/info', !!(c.name && c.desc && c.info));
});
ok('http codes: no duplicate codes', new Set(httpCodes.map(c => c.code)).size === httpCodes.length);
ok('http codes: listed in ascending order',
  httpCodes.every((c, i) => i === 0 || c.code > httpCodes[i - 1].code));

// The three new entries carry the specific claims the log evidence supports.
ok('http search: "560" is reachable', httpCodes.some(c => global.httpMatchesSearch(c, '560')));
ok('http search: "551" reaches the entry that explains it', httpCodes.some(c => global.httpMatchesSearch(c, '551')));
ok('http search: "sso" reaches the 303 entry',
  httpCodes.filter(c => global.httpMatchesSearch(c, 'sso')).some(c => c.code === 303));
ok('http search: "deep link" reaches the 303 entry',
  httpCodes.filter(c => global.httpMatchesSearch(c, 'deep link')).some(c => c.code === 303));
// 401 is two unrelated problems sharing one code; the entry must separate them.
const http401 = httpCodes.find(c => c.code === 401);
ok('http codes: 401 separates the /xas/ session case from the integration case',
  /xas/.test(http401.mendix) && /odata|rest/i.test(http401.mendix), http401.mendix);
// 560 is not IANA-registered — the entry must say so rather than implying a standard,
// and must send the reader to the runtime log instead of guessing a cause.
const http560 = httpCodes.find(c => c.code === 560);
ok('http codes: 560 is flagged as non-standard', /non-standard|outside the IANA/i.test(http560.desc + http560.info));
ok('http codes: 560 points at the runtime log rather than naming a cause', /runtime log/i.test(http560.mendix));
ok('http codes: 303 is presented as normal traffic, not a fault', /not<\/strong> a problem|normally/i.test(http560 && httpCodes.find(c => c.code === 303).mendix));

// =========================================================================
// API ECONOMICS — real GZIP measurement, $select hint, compare mode (10.7)
// =========================================================================
console.log('\nAPI Economics');
require('../public/js/tools/api-economics.js');

const econPayload = { id: 1, name: 'Order 1', notes: null, tags: [], meta: {}, customer: { id: 2, name: 'Order 1', middleName: null } };
const econTrav = global.apiEconTraverse(econPayload);
eq('api-econ traverse: counts every key occurrence, including nested', econTrav.fieldCounts.name, 2);
eq('api-econ traverse: id is counted at both the top level and inside the nested customer', econTrav.fieldCounts.id, 2);
const econAlwaysEmpty = global.apiEconAlwaysEmptyFields(econTrav.fieldCounts, econTrav.fieldEmptyCounts);
eq('api-econ $select hint: fields empty in every occurrence are flagged', econAlwaysEmpty.join(','), 'meta,middleName,notes,tags');
ok('api-econ $select hint: a field with even one real value is not flagged (name has data)', !econAlwaysEmpty.includes('name'));

async function runApiEconAsyncTests() {
  // Data-driven rule: the size is a real CompressionStream measurement, not
  // the old hardcoded 35% guess — must actually shrink well-compressible JSON.
  const repetitive = JSON.stringify({ items: Array.from({ length: 50 }, () => ({ id: 1, status: 'ACTIVE' })) });
  const gz = await global.apiEconGzipSize(repetitive);
  ok('api-econ gzip: CompressionStream is available in this Node runtime for the test', gz !== null);
  ok('api-econ gzip: a real measurement, smaller than the uncompressed input', gz > 0 && gz < new Blob([repetitive]).size);

  const resultA = await global.apiEconAnalyzePayload(JSON.stringify({ a: 1, b: 2 }));
  const resultB = await global.apiEconAnalyzePayload(JSON.stringify({ a: 1 }));
  ok('api-econ analyze: parses valid JSON and measures all three sizes', resultA.error === null && resultA.minifiedSize > 0 && resultA.gzipSize > 0);
  const invalid = await global.apiEconAnalyzePayload('{not json');
  ok('api-econ analyze: invalid JSON reports an error instead of throwing', !!invalid.error);
  const cmp = global.apiEconCompareSummary(resultA, resultB);
  ok('api-econ compare: payload B (fewer fields) is smaller than A', cmp.minifiedDelta < 0);
}

// =========================================================================
// PERFORMANCE LAB — theme-aware chart colors (10.8, section-A bug fix)
// =========================================================================
console.log('\nPerformance Lab');
require('../public/js/tools/perf-lab.js');

// perf-lab.js reads document.documentElement at call time (not at require
// time), so a minimal stand-in for the theme attribute is enough here —
// restored immediately after so it can't leak into any other section.
const realDocument = global.document;
global.document = { documentElement: { getAttribute: () => 'dark' } };
const darkColors = global.plGetChartColors();
global.document.documentElement.getAttribute = () => 'light';
const lightColors = global.plGetChartColors();
global.document = realDocument;

ok('perf-lab colors: dark and light themes produce different grid colors (bug: was a hardcoded #333 for both)', darkColors.gridColor !== lightColors.gridColor);
ok('perf-lab colors: dark and light themes produce different title colors (bug: was a hardcoded #fff for both, invisible on light)', darkColors.titleColor !== lightColors.titleColor);
eq('perf-lab colors: light-theme title is dark text (readable on a light background)', lightColors.titleColor, '#1a1a1a');
eq('perf-lab colors: dark-theme title is light text (readable on a dark background)', darkColors.titleColor, '#ffffff');

// =========================================================================
// JSON FORMATTER — path breadcrumb + Find in JSON (11.1)
// =========================================================================
console.log('\nJSON Formatter');
require('../public/js/tools/json.js');

eq('json path: bare identifier key uses dot form', global.jsonPathSegment('$.orders[0]', 'customer'), '$.orders[0].customer');
eq('json path: non-identifier key falls back to bracket form', global.jsonPathSegment('$', 'first name'), '$["first name"]');
eq('json path: a quote in the key is escaped', global.jsonPathSegment('$', 'a"b'), '$["a\\"b"]');

const jsonSample = global.jsonParseNodes('{"orders":[{"id":1,"customer":{"name":"Jane Doe","email":"jane@example.com"}},{"id":2,"customer":{"name":"Bob"}}],"count":2}').root;
ok('json find: matches a nested string value and reports its full path', global.jsonFindMatches(jsonSample, 'jane').includes('$.orders[0].customer.name'));
ok('json find: matches a key name too, not just values', global.jsonFindMatches(jsonSample, 'email').includes('$.orders[0].customer.email'));
ok('json find: matches a number leaf by its string form', global.jsonFindMatches(jsonSample, '2').some(function (p) { return p === '$.count' || p === '$.orders[1].id'; }));
eq('json find: case-insensitive', global.jsonFindMatches(jsonSample, 'JANE').length, global.jsonFindMatches(jsonSample, 'jane').length);
eq('json find: empty query matches nothing', global.jsonFindMatches(jsonSample, '').length, 0);
eq('json find: no match returns an empty array, not a thrown error', global.jsonFindMatches(jsonSample, 'zzzznotfound').length, 0);

// The output is built from the input's own tokens: JSON.parse would round the
// ID, drop the zero of 1.10, keep one of the two "id" keys and sort "10" first.
const jsonLossy = '{"id":17732923532771331,"price":1.10,"big":1E400,"id":2,"10":[{"a":1,"a":2}],"n":-0}';
eq('json text: numbers, repeated keys and key order stay as written', global.jsonDocText(jsonLossy, true), jsonLossy);
eq('json text: ...laid out too', global.jsonDocText('{"id":17732923532771331,"e":[],"o":{},"l":[1.10,null]}'),
  '{\n  "id": 17732923532771331,\n  "e": [],\n  "o": {},\n  "l": [\n    1.10,\n    null\n  ]\n}');
{
  const plain = { s: 'a "b" \\ \n \u0105 {[,:]}', n: [1, -2.5, 1e-7], t: [true, false, null], e: [[], {}, [{}]], 'k "x"': '' };
  eq('json text: ordinary JSON comes out exactly as from JSON.stringify', global.jsonDocText(JSON.stringify(plain)), JSON.stringify(plain, null, 2));
  eq('json text: ...minified too', global.jsonDocText(JSON.stringify(plain, null, 3), true), JSON.stringify(plain));
  let threw = '';
  try { global.jsonDocText('{"a":1,}'); } catch (e) { threw = e.name; }
  eq('json text: invalid JSON is refused, never repaired', threw, 'SyntaxError');
}
const jsonNodes = global.jsonParseNodes(jsonLossy);
eq('json tree: every repeated key is reported with its path', jsonNodes.duplicates.join(' '), '$.id $["10"][0].a');
eq('json tree: a clean document reports none', global.jsonParseNodes('{"a":{"b":1},"c":{"b":1}}').duplicates.length, 0);
ok('json tree: shows the number as written, and both values of a repeated key',
  /data-path="\$\.id">17732923532771331</.test(global.renderJsonTree(jsonNodes.root, 0)) && /data-path="\$\.id">2</.test(global.renderJsonTree(jsonNodes.root, 0)));
eq('json find: a long ID is found by all its digits', global.jsonFindMatches(jsonNodes.root, '17732923532771331').join(), '$.id');

// =========================================================================
// XML FORMATTER — namespace-prefix display toggle (11.2)
// =========================================================================
console.log('\nXML Formatter');
require('../public/js/tools/xml.js');

eq('xml ns display: shown as-is by default', global.xmlDisplayName('soap:Envelope'), 'soap:Envelope');
eq('xml ns display: prefix stripped when hidden', global.xmlDisplayName('soap:Envelope', true), 'Envelope');
eq('xml ns display: name without a prefix is unaffected', global.xmlDisplayName('Envelope', true), 'Envelope');
eq('xml ns display: explicit hide=false shows the prefix even if the module default were flipped', global.xmlDisplayName('soap:Envelope', false), 'soap:Envelope');
// (Native document.evaluate()/DOMParser XPath behavior is browser-only — verified via Puppeteer, not here.)

// =========================================================================
// CHARACTER SANITIZER — "Clean" change summary + "Why this matters" (11.3)
// =========================================================================
console.log('\nCharacter Sanitizer');
require('../public/js/tools/char-sanitizer.js');

eq('sanitizer summary: zero changes says so explicitly, not silence', global.csFormatCleanSummary({ mojibake: 0, invisibleControl: 0, xml: 0, nbsp: 0 }), 'No changes — nothing to clean for the selected options.');
eq('sanitizer summary: singular wording for a count of 1', global.csFormatCleanSummary({ mojibake: 1, invisibleControl: 0, xml: 0, nbsp: 0 }), '1 character changed: 1 mojibake character repaired.');
ok('sanitizer summary: plural wording for counts > 1', /2 mojibake characters repaired/.test(global.csFormatCleanSummary({ mojibake: 2, invisibleControl: 0, xml: 0, nbsp: 0 })));
const csMultiSummary = global.csFormatCleanSummary({ mojibake: 1, invisibleControl: 2, xml: 3, nbsp: 4 });
ok('sanitizer summary: multiple categories are all listed', /10 characters changed/.test(csMultiSummary) && /mojibake/.test(csMultiSummary) && /hidden\/control/.test(csMultiSummary) && /invalid XML/.test(csMultiSummary) && /NBSP/.test(csMultiSummary), csMultiSummary);

// Every category the analyzer can actually emit has a "why this matters" tooltip —
// otherwise the Statistics table silently drops the explanation for that row.
const csCategoriesEmitted = ['invisible', 'control', 'xml-invalid', 'mojibake', 'non-ascii'];
csCategoriesEmitted.forEach(function (c) {
  ok('sanitizer why-matters: "' + c + '" has a non-empty tooltip', typeof global.CS_WHY_MATTERS[c] === 'string' && global.CS_WHY_MATTERS[c].length > 20);
});

// UTF-8 text read with the wrong codepage, and correct text that looks like it.
{
  const clean = text => withFakeDocument({ 'char-sanitizer-input': text }, el => {
    ['cs-clean-mojibake', 'cs-opt-mojibake'].forEach(id => { el(id).checked = true; });
    global.sanitizeAnalyze();
    return el('char-sanitizer-output-text').value;
  });
  const read = {
    CP1250: t => new TextDecoder('windows-1250').decode(Buffer.from(t, 'utf8')),
    CP1252: t => new TextDecoder('windows-1252').decode(Buffer.from(t, 'utf8')),
    'ISO-8859-1': t => Buffer.from(t, 'utf8').toString('latin1')
  };
  const letters = 'ąćęłńóśźżĄĆĘŁŃÓŚŹŻ';
  const text = letters + ' ' + Array.from(letters).join(' ') + '\nSą książą, krążą, łódź „JUŻ” TEŻ, BYĆ – WRÓĆ… ŹDŹBŁO; Oś.';
  Object.keys(read).forEach(codepage => {
    eq('sanitizer mojibake: all 18 Polish letters come back from ' + codepage, clean(read[codepage](text)), text);
  });
  ['SMÅ BARN', 'PÅ\u00A0LAND', '«SMÅ» og «PÅ»', '»SMÅ»', '‹PÅ›', 'HYVÄ… ÄLÄ…', 'MANHÃ“', 'ÅÄÖ åäö', 'Zażółć gęślą jaźń', 'São Paulo, CASĂ, VĹČ', 'Grüße, Ärger, Âge'].forEach(t => {
    eq('sanitizer mojibake: correct text stays: ' + t, clean(t), t);
  });
  eq('sanitizer mojibake: the inspector marks what the cleaning repairs', withFakeDocument({ 'char-sanitizer-input': 'HYVÄ… Å»aba' }, el => {
    el('cs-opt-mojibake').checked = true;
    global.sanitizeAnalyze();
    return (el('char-sanitizer-preview').innerHTML.match(/data-cs-index="\d+"/g) || []).join();
  }), 'data-cs-index="6"');
}

// =========================================================================
// MARKDOWN — Mendix snippet library (11.5; "Copy as HTML" already existed)
// =========================================================================
console.log('\nMarkdown');
require('../public/js/tools/markdown.js');

['entity', 'microflow', 'release-notes'].forEach(function (key) {
  ok('markdown snippet: "' + key + '" is registered with non-empty markdown', typeof global.MD_SNIPPETS[key] === 'object' && global.MD_SNIPPETS[key].md.length > 10);
});
eq('markdown snippet insert: empty editor gets no leading blank line', global.mdSnippetInsertText('', '## X\n'), '## X\n');
eq('markdown snippet insert: caret right after a blank line gets no extra blank line', global.mdSnippetInsertText('Some text\n\n', '## X\n'), '## X\n');
eq('markdown snippet insert: caret at end of a single newline gets one more, not two', global.mdSnippetInsertText('Some text\n', '## X\n'), '\n## X\n');
eq('markdown snippet insert: caret mid-paragraph gets a full blank-line separator', global.mdSnippetInsertText('Some text', '## X\n'), '\n\n## X\n');

// Links and images: only http, https, mailto, anchors and relative paths become
// elements; the preview does not fetch an image from another host by itself.
[['https://example.test/a', 'external'], ['HTTP://example.test', 'external'], ['//cdn.example.test/x.png', 'external'],
 ['mailto:dev@example.test', 'mail'], ['#section', 'local'], ['docs/setup.md', 'local'], ['/assets/x.png', 'local'], ['?page=2', 'local'],
 ['javascript:alert(1)', 'blocked'], ['JaVaScRiPt:alert(1)', 'blocked'], [' javascript:alert(1)', 'blocked'], ['java\tscript:alert(1)', 'blocked'],
 ['data:text/html,x', 'blocked'], ['vbscript:x', 'blocked'], ['file:///c:/x', 'blocked']
].forEach(c => eq('markdown url: ' + JSON.stringify(c[0]) + ' is ' + c[1], global.mdUrlKind(c[0]), c[1]));
const mdP = global.parseMarkdown;
eq('markdown: an https link opens in a new tab without an opener', mdP('[docs](https://example.test/a)'), '<a href="https://example.test/a" target="_blank" rel="noopener noreferrer">docs</a>');
ok('markdown: a mailto link is a link', /<a href="mailto:dev@example\.test"/.test(mdP('[mail](mailto:dev@example.test)')));
ok('markdown: an anchor link is a link', /<a href="#top"/.test(mdP('[up](#top)')));
eq('markdown: a javascript link stays as typed', mdP('[x](javascript:alert(1))'), '<p>[x](javascript:alert(1))</p>');
ok('markdown: a data: image stays as typed', !/<img|<a |<button/.test(mdP('![x](data:image/svg+xml,boom)')));
ok('markdown: a relative image is an image', /<img src="assets\/shot\.png" alt="shot">/.test(mdP('![shot](assets/shot.png)')));
ok('markdown: an image on another host is a button, not an image', /<button[^>]*data-src="https:\/\/example\.test\/a\.png"/.test(mdP('![a](https://example.test/a.png)')) && !/<img/.test(mdP('![a](https://example.test/a.png)')));
ok('markdown: ...until that URL is allowed', /<img src="https:\/\/example\.test\/a\.png" alt="a">/.test(mdP('![a](https://example.test/a.png)', u => u === 'https://example.test/a.png')));
ok('markdown: a quote in a URL cannot leave the attribute', !/" onerror=/.test(mdP('![a](https://example.test/a.png" onerror="x)', () => true)));

// Code stays as typed: no other rule reaches into it.
eq('markdown: underscores and stars in inline code are text', mdP('Call `ACT_Order_Save` and `a*b*c`, _now_.'), '<p>Call <code>ACT_Order_Save</code> and <code>a*b*c</code>, <em>now</em>.</p>');
eq('markdown: a code block is not formatted either', mdP('```java\n# x_y_z\n- a\n\n`b`\n```'), '<pre><code># x_y_z\n- a\n\n`b`</code></pre>');
ok('markdown: a code block between single backticks leaves nothing behind', !/\u0000|undefined/.test(mdP('`` ```a``` ``')));
eq('markdown: bold text around code', mdP('**run `MF_A_B` now**'), '<strong>run <code>MF_A_B</code> now</strong>');
ok('markdown: HTML in code is shown, not run', mdP('`<img src=x onerror=1>`').indexOf('<code>&lt;img src=x onerror=1&gt;</code>') !== -1);
ok('markdown: a link in code is text and a script link around code stays blocked', !/<a /.test(mdP('`[x](https://example.test)` [y](javascript:`1`)')));
eq('markdown: text that looks like the place of a code span is only text', mdP('<\u00000> `a`'), '<p>&lt;0&gt; <code>a</code>');
eq('markdown: an empty table cell stays a cell', mdP('| A | B | |\n|---|---|---|\n| 1 | | 3 |\n| | 2 | |\n'),
  '<table><thead><tr><th>A</th><th>B</th><th></th></tr></thead><tbody><tr><td>1</td><td></td><td>3</td></tr><tr><td></td><td>2</td><td></td></tr></tbody></table>');

// =========================================================================
// HAR ANALYZER — waterfall grouping, duplicate-call detection, body decoding (12.1)
// =========================================================================
console.log('\nHAR Analyzer');
require('../public/js/tools/har-analyzer.js');

// harDetectDuplicates: back-to-back identical calls, not just "same group somewhere".
const harNoDups = [
  { action: 'ExecuteAction', detail: 'A', time: 10, startMs: 0 },
  { action: 'ExecuteAction', detail: 'B', time: 10, startMs: 10 },
  { action: 'ExecuteAction', detail: 'A', time: 10, startMs: 20 }
];
eq('duplicate detection: non-adjacent repeats are not flagged', global.harDetectDuplicates(harNoDups).length, 0);

const harWithDups = [
  { action: 'RetrieveByXPath', detail: 'X', time: 15, startMs: 0 },
  { action: 'RetrieveByXPath', detail: 'X', time: 12, startMs: 20 },
  { action: 'RetrieveByXPath', detail: 'X', time: 11, startMs: 45 },
  { action: 'ExecuteAction', detail: 'Y', time: 5, startMs: 60 }
];
const harDups = global.harDetectDuplicates(harWithDups);
eq('duplicate detection: finds one run of 3', harDups.length, 1);
eq('duplicate detection: run count is 3', harDups[0].count, 3);
eq('duplicate detection: span is last.startMs - first.startMs', harDups[0].spanMs, 45);
eq('duplicate detection: wasted time excludes the first call', harDups[0].wastedMs, 23);
eq('duplicate detection: single call never counts as a run', global.harDetectDuplicates([harWithDups[3]]).length, 0);

// harClassify: three Mendix protocols count. Recognising only /xas/ made the tool
// blind to published REST/OData — a HAR from a Mendix 9/10 app serving a React or
// native client rendered "no calls found" while the traffic sat right there.
const harReq = (url, method, body) => ({
  request: { url: url, method: method || 'GET', postData: body ? { text: body } : undefined }
});
const harCls = global.harClassify;

eq('classify: a static asset is still not a Mendix call',
  harCls(harReq('https://app.mendixcloud.com/css/main.css')), null);
const harXas = harCls(harReq('https://app.mendixcloud.com/xas/', 'POST',
  '{"action":"retrieve_by_xpath","params":{"xpath":"//Sales.Order"}}'));
eq('classify: XAS body decoding is unchanged', harXas.action, 'retrieve_by_xpath');
eq('classify: an XAS retrieve is marked as a read', harXas.read, true);

const harRest = harCls(harReq('https://app.mendixcloud.com/rest/orders/v1/orders/42'));
eq('classify: published REST is recognised', harRest.action, 'REST GET');
eq('classify: REST path ids collapse so repeats group together', harRest.detail, '/rest/orders/v1/orders/{id}');
eq('classify: a REST GET counts as a read', harRest.read, true);
eq('classify: a REST POST is not a read',
  harCls(harReq('https://app.mendixcloud.com/rest/orders/v1/orders', 'POST')).read, false);

const harOdata = harCls(harReq("https://app.mendixcloud.com/odata/sales/v1/Orders(guid'8f14e45f')"));
eq('classify: published OData is recognised', harOdata.action, 'OData GET');
eq('classify: OData key predicates collapse to one group', harOdata.detail, '/odata/sales/v1/Orders({id})');

// GUID path segments collapse too — Mendix hands out GUID ids far more often than
// integers, so missing these would leave every call in its own group of one.
eq('classify: GUID path segments collapse',
  global.harApiTemplate('/rest/x/v1/item/3f2504e0-4f89-11d3-9a0c-0305e82c3301'), '/rest/x/v1/item/{id}');
eq('classify: non-id segments are left alone',
  global.harApiTemplate('/rest/orders/v1/orders'), '/rest/orders/v1/orders');

// Newer clients send IDs instead of names. Shapes as built by the client itself:
// 9.24 {action:retrieve, params:{queryId,…}}, 10.24 and 11 {action:runtimeOperation,
// operationId, …} for both microflows and retrieves; only a retrieve has `options`.
const harXasOp = body => harCls(harReq('https://app.example.com/xas/', 'POST', JSON.stringify(body)));
const harQuery = harXasOp({ action: 'retrieve', params: { queryId: 'Qa1', params: {}, options: { amount: 20 } }, changes: {}, objects: [] });
eq('classify: a retrieve with a queryId is named by it', harQuery.detail, 'queryId Qa1');
eq('classify: ...is a read, and holds no XPath to open', [harQuery.read, harQuery.xpath].join(), 'true,false');
const harRunFlow = harXasOp({ action: 'runtimeOperation', operationId: 'Op1', params: {}, validationGuids: [], changes: {}, objects: [] });
eq('classify: a runtimeOperation is named by its operationId', harRunFlow.detail, 'operationId Op1');
eq('classify: ...and without options it is not a read', harRunFlow.read, false);
eq('classify: a runtimeOperation with options is a retrieve',
  harXasOp({ action: 'runtimeOperation', operationId: 'Op2', params: {}, options: {}, changes: {}, objects: [] }).read, true);
eq('classify: only a real XPath can be opened as one', harXas.xpath, true);
eq('classify: a retrieve over an association is named by its path',
  harXasOp({ action: 'retrieve_by_path', params: { id: '1', path: 'Sales.Order_Customer', entity: 'Sales.Order' } }).detail, 'Sales.Order_Customer');
eq('classify: a commit counts the objects it sends',
  harXasOp({ action: 'commit', params: { guids: ['1', '2'] }, changes: {}, objects: [] }).detail, '2 object(s)');

// Duplicates are the same request, not requests that share a name.
const harRuns = ops => global.harDetectDuplicates(ops.map((op, i) => Object.assign({ time: 5, startMs: i * 10 }, op)));
const harFetch = (queryId, params, timing) => harXasOp({ action: 'retrieve', params: { queryId: queryId, params: params, options: {} }, profiledata: timing });
eq('duplicates: four different queries in a row are not one repeated request',
  harRuns(['Qa', 'Qb', 'Qc', 'Qd'].map(q => harFetch(q, {}))).length, 0);
eq('duplicates: one query for four objects is not a repeated request',
  harRuns(['1', '2', '3', '4'].map(g => harFetch('Qa', { CurrentObject: { guid: g } }))).length, 0);
eq('duplicates: the same request twice is one, whatever its timing data',
  harRuns([harFetch('Qa', {}, { t: 1 }), harFetch('Qa', {}, { t: 2 })])[0].count, 2);
eq('duplicates: two records of one REST resource are not a repeated request',
  harRuns(['1', '2'].map(id => harCls(harReq('https://app.example.com/rest/orders/v1/orders/' + id)))).length, 0);
eq('duplicates: ...the same record twice is',
  harRuns(['1', '1'].map(id => harCls(harReq('https://app.example.com/rest/orders/v1/orders/' + id)))).length, 1);
eq('duplicates: calls whose body the capture does not hold are not called identical',
  harRuns([1, 2].map(() => harCls(harReq('https://app.example.com/xas/', 'POST')))).length, 0);

// harGroupByPage: buckets by pageref, preserving first-appearance order; falls back
// to a single unlabeled group (title=null) when the HAR has no `pages` array.
const harPageItems = [
  { action: 'a', detail: '', pageref: 'page_1' },
  { action: 'b', detail: '', pageref: 'page_2' },
  { action: 'c', detail: '', pageref: 'page_1' }
];
const harPages = [{ id: 'page_1', title: 'Home' }, { id: 'page_2', title: 'Detail' }];
const harGrouped = global.harGroupByPage(harPageItems, harPages);
eq('page grouping: two pages, first-appearance order', harGrouped.map(function (g) { return g.pageId; }).join(','), 'page_1,page_2');
eq('page grouping: titles resolved from har.log.pages', harGrouped[0].title, 'Home');
eq('page grouping: items stay in original chronological order within a page', harGrouped[0].items.map(function (x) { return x.action; }).join(','), 'a,c');
const harUngrouped = global.harGroupByPage([{ action: 'a', detail: '' }], []);
eq('page grouping: no pages array → single group with null title', harUngrouped.length, 1);
eq('page grouping: no pages array → title is null, not a guess', harUngrouped[0].title, null);

// harContentText: base64-encoded response content decodes to real UTF-8 bytes
// (not the escape/unescape textual trick, which mangles multi-byte characters).
eq('content decode: plain text passes through', global.harContentText({ text: 'hello' }), 'hello');
eq('content decode: empty content is empty string', global.harContentText(null), '');
const harUtf8Sample = '{"city":"Zürich"}';
const harB64 = Buffer.from(harUtf8Sample, 'utf-8').toString('base64');
eq('content decode: base64-encoded UTF-8 (incl. multi-byte char) decodes correctly', global.harContentText({ text: harB64, encoding: 'base64' }), harUtf8Sample);

// harBarColor: pure classification used to color the waterfall bars.
eq('bar color: retrieve → info', global.harBarColor('RetrieveByXPath'), 'var(--info)');
eq('bar color: execute → accent', global.harBarColor('ExecuteAction'), 'var(--accent)');
eq('bar color: commit → success', global.harBarColor('CommitObjects'), 'var(--success)');
eq('bar color: unknown action → muted, not a guess', global.harBarColor('xas'), 'var(--text-muted)');

// =========================================================================
// DOMAIN MODEL & ARCHITECTURE — module dependency graph (12.2)
// =========================================================================
console.log('\nDomain Model & Architecture — module dependency graph');
require('../public/js/tools/architecture.js');

eq('module of: qualified name', global.archModuleOf('eShop.Customer'), 'eShop');
eq('module of: unqualified name → (none)', global.archModuleOf('Customer'), '(none)');
eq('mermaid id: sanitizes non-alnum', global.archMermaidId('My Module!'), 'm_My_Module_');

const archModel = {
  modules: [{ name: 'eShop', entityCount: 3 }, { name: 'System', entityCount: 10 }, { name: 'Admin', entityCount: 2 }],
  associations: [
    { one: 'eShop.Customer', many: 'eShop.Order' },
    { one: 'eShop.Customer', many: 'System.User' },
    { one: 'eShop.Customer', many: 'System.User' },
    { one: 'Admin.Role', many: 'System.User' }
  ]
};
const archGraph = global.archBuildModuleGraph(archModel);
eq('module graph: one node per module', archGraph.nodes.length, 3);
eq('module graph: same-module association produces no edge', archGraph.edges.filter(function (e) { return e.a === e.b; }).length, 0);
eq('module graph: two distinct cross-module edges', archGraph.edges.length, 2);
const archEdgeES = archGraph.edges.find(function (e) { return (e.a === 'System' && e.b === 'eShop') || (e.a === 'eShop' && e.b === 'System'); });
ok('module graph: repeated cross-module association is counted, not deduped to 1', !!archEdgeES && archEdgeES.count === 2);

const archCode = global.archModuleGraphToMermaid(archGraph);
ok('module mermaid: starts with graph LR', archCode.indexOf('graph LR') === 0);
ok('module mermaid: node label includes entity count', /eShop \(3\)/.test(archCode));
ok('module mermaid: edge label includes cross-module count', /---\|"2"\|/.test(archCode));
ok('module mermaid: empty model shows an explicit placeholder, not a blank diagram', /No modules loaded/.test(global.archModuleGraphToMermaid({ nodes: [], edges: [] })));

const archModelWithEntities = Object.assign({}, archModel, {
  entities: [{ name: 'eShop.Customer' }, { name: 'eShop.Order' }, { name: 'System.User' }, { name: 'Admin.Role' }, { name: 'eShop.Unused' }]
});
const archCounts = global.archEntityAssocCounts(archModelWithEntities);
eq('entity assoc counts: hub entity (appears on both sides of 3 associations) sorts first', archCounts[0].name, 'eShop.Customer');
eq('entity assoc counts: hub entity count', archCounts[0].count, 3);
ok('entity assoc counts: entity absent from any association is absent from the tally', !archCounts.some(function (c) { return c.name === 'eShop.Unused'; }));

const archOrphans = global.archOrphanEntities(archModelWithEntities, archCounts);
eq('orphan entities: entity with zero associations is the only orphan', archOrphans.length, 1);
eq('orphan entities: names the right entity', archOrphans[0], 'eShop.Unused');

// Domain Model Explorer (entity + 1-2 hop neighborhood) — full-shaped fixture
// (archProjectEntities reads shortName/table/attributes, unlike archModelWithEntities above).
const archFullModel = {
  entities: [
    { name: 'eShop.Customer', shortName: 'Customer', module: 'eShop', table: 'eshop$customer', superName: null, attributes: [{ name: 'Name', type: 'String' }] },
    { name: 'eShop.Order', shortName: 'Order', module: 'eShop', table: 'eshop$order', superName: null, attributes: [] },
    { name: 'System.User', shortName: 'User', module: 'System', table: 'system$user', superName: null, attributes: [] },
    { name: 'Admin.Role', shortName: 'Role', module: 'Admin', table: 'admin$role', superName: null, attributes: [] },
    { name: 'eShop.Unrelated', shortName: 'Unrelated', module: 'eShop', table: 'eshop$unrelated', superName: null, attributes: [] }
  ],
  associations: [
    { one: 'eShop.Customer', many: 'eShop.Order', shortName: 'Customer_Order', cardinality: '1-*' },
    { one: 'eShop.Customer', many: 'System.User', shortName: 'Customer_User', cardinality: '1-1' },
    { one: 'Admin.Role', many: 'System.User', shortName: 'Role_User', cardinality: '1-*' }
  ]
};

const archNbr1 = global.archEntityNeighborhood(archFullModel, 'eShop.Customer', 1);
eq('neighborhood radius 1: start + direct neighbors only', archNbr1.size, 3);
ok('neighborhood radius 1: includes the start entity', archNbr1.has('eShop.Customer'));
ok('neighborhood radius 1: does not reach a 2-hop-away entity yet', !archNbr1.has('Admin.Role'));

const archNbr2 = global.archEntityNeighborhood(archFullModel, 'eShop.Customer', 2);
eq('neighborhood radius 2: pulls in the neighbor-of-neighbor', archNbr2.size, 4);
ok('neighborhood radius 2: reaches the 2-hop entity', archNbr2.has('Admin.Role'));

const archNbrIsolated = global.archEntityNeighborhood(archFullModel, 'eShop.Unrelated', 1);
eq('neighborhood: a disconnected entity returns only itself', archNbrIsolated.size, 1);

const archProjByModule = global.archProjectModel(archFullModel, ['eShop']);
eq('project by module: keeps every entity in the module, unrelated ones included', archProjByModule.entities.length, 3);
eq('project by module: drops an association reaching outside the module', archProjByModule.associations.length, 1);

const archProjAll = global.archProjectModel(archFullModel, []);
eq('project by module: empty selection means the whole model, not nothing', archProjAll.entities.length, 5);

const archProjByEntities = global.archProjectEntities(archFullModel, new Set(['eShop.Customer', 'eShop.Order', 'System.User']));
eq('project by entity set: keeps exactly the given entities', archProjByEntities.entities.length, 3);
eq('project by entity set: keeps only associations with both ends inside the set', archProjByEntities.associations.length, 2);
ok('project by entity set: the association reaching outside the set is dropped', !archProjByEntities.associations.some(function (a) { return a.name === 'Role_User'; }));

// Diagram rendering: attribute modes, module colours, focus highlight.
eq('attr mode: explicit "all" wins over the entity count', global.archResolveAttrMode('all', 500), 'all');
eq('attr mode: explicit "none" wins too', global.archResolveAttrMode('none', 1), 'none');
eq('attr mode: auto keeps attributes for a small diagram', global.archResolveAttrMode('auto', 12), 'all');
eq('attr mode: auto drops them one entity past the limit', global.archResolveAttrMode('auto', 13), 'none');

const archDiagJson = {
  entities: [
    { name: 'Customer', fullName: 'eShop.Customer', attributes: [{ name: 'Name', type: 'String(200)' }] },
    { name: 'Order', fullName: 'eShop.Order', attributes: [] },
    { name: 'User', fullName: 'System.User', attributes: [] },
    { name: 'Role', fullName: 'Admin.Role', attributes: [] }
  ],
  associations: [{ name: 'Customer_Order', parent: 'Customer', child: 'Order', type: '1-*' }],
  focus: 'Customer'
};

const archColors = global.archAssignModuleColors(archDiagJson.entities, 'dark');
ok('module colours: System is neutral, not a palette hue', archColors.get('System').fill === archColors.get('Admin.Role') || archColors.get('System').stroke === '#5a5a5a');
ok('module colours: the app module gets a real hue', archColors.get('eShop').stroke !== archColors.get('System').stroke);

const archDiag = global.archBuildClassDiagram(archDiagJson, { theme: 'dark', attrMode: 'all' });
ok('class diagram: still starts with classDiagram', archDiag.indexOf('classDiagram') === 0);
ok('class diagram: entity carries its module style class', /class Customer:::mod_eShop/.test(archDiag));
ok('class diagram: classDef is emitted for a used module', /classDef mod_eShop fill:#/.test(archDiag));
ok('class diagram: classDef carries NO trailing semicolon (mermaid truncates #hex;)', !/classDef [^\n]*;/.test(archDiag));
ok('class diagram: classDef comes after the class declarations, or defineClass finds nothing to style',
  archDiag.indexOf('classDef mod_eShop') > archDiag.indexOf('class Customer'));
ok('class diagram: focus entity gets the highlight class', /cssClass "Customer" archFocus/.test(archDiag));
// defineClass only styles classes that ALREADY carry the name, so a classDef
// emitted before its cssClass silently styles nothing.
ok('class diagram: cssClass precedes its classDef, or the focus style never lands',
  archDiag.indexOf('cssClass "Customer" archFocus') < archDiag.indexOf('classDef archFocus'));
ok('class diagram: the focus classDef is last, so it outranks the module stroke',
  archDiag.indexOf('classDef archFocus') > archDiag.indexOf('classDef mod_eShop'));
ok('class diagram: attributes rendered in "all" mode', /String 200 Name/.test(archDiag));
ok('class diagram: cardinality still emitted', /"1" --> "\*"/.test(archDiag));

const archDiagNone = global.archBuildClassDiagram(archDiagJson, { theme: 'dark', attrMode: 'none' });
ok('class diagram: "none" mode emits no attribute rows', !/String 200 Name/.test(archDiagNone));
ok('class diagram: "none" mode keeps the entities themselves', /class Customer/.test(archDiagNone));
// An empty `{ }` body is "Expecting 'MEMBER', got 'STRUCT_STOP'" and rejects the whole diagram.
ok('class diagram: "none" mode emits NO empty class body (mermaid rejects the whole diagram)', !/\{\s*\}/.test(archDiagNone));
ok('class diagram: an attribute-less entity gets no empty body in "all" mode either', !/\{\s*\}/.test(archDiag));
ok('class diagram: "none" mode keeps associations', /Customer "1" --> "\*" Order/.test(archDiagNone));

const archDiagLight = global.archBuildClassDiagram(archDiagJson, { theme: 'light', attrMode: 'all' });
ok('class diagram: the light theme emits a different palette, not the dark one',
  archDiagLight.match(/classDef mod_eShop [^\n]*/)[0] !== archDiag.match(/classDef mod_eShop [^\n]*/)[0]);

// A hand-pasted model has no fullName, so there is no module to colour by.
const archDiagPlain = global.archBuildClassDiagram({
  entities: [{ name: 'Foo', attributes: [] }], associations: []
}, { theme: 'dark', attrMode: 'all' });
ok('class diagram: a model without fullName degrades to no colours instead of throwing', /class Foo\b/.test(archDiagPlain) && !/:::/.test(archDiagPlain));
ok('class diagram: ...and emits no classDef at all', !/classDef mod_/.test(archDiagPlain));

const archDiagNoFocus = global.archBuildClassDiagram({
  entities: [{ name: 'Foo', fullName: 'M.Foo', attributes: [] }], associations: [], focus: 'NotHere'
}, { theme: 'dark', attrMode: 'all' });
ok('class diagram: a focus naming an entity outside the drawing is ignored, not emitted', !/archFocus/.test(archDiagNoFocus));

// Two modules can both have an Order: two classes, each with its own lines.
const archTwins = {
  entities: [
    { name: 'Sales.Order', shortName: 'Order', module: 'Sales', table: 'sales$order', superName: null, attributes: [{ name: 'Total', type: 'Decimal' }] },
    { name: 'Crm.Order', shortName: 'Order', module: 'Crm', table: 'crm$order', superName: null, attributes: [{ name: 'Subject', type: 'String(50)' }] },
    { name: 'Crm.Sales_Order', shortName: 'Sales_Order', module: 'Crm', table: 'crm$sales_order', superName: 'Crm.Order', attributes: [] },
    { name: 'Sales.Customer', shortName: 'Customer', module: 'Sales', table: 'sales$customer', superName: null, attributes: [] }
  ],
  associations: [
    { one: 'Sales.Customer', many: 'Sales.Order', shortName: 'Order_Customer', cardinality: '1-*' },
    { one: 'Sales.Customer', many: 'Crm.Order', shortName: 'CrmOrder_Customer', cardinality: '1-*' }
  ]
};
const archTwinJson = global.archProjectEntities(archTwins, null);
archTwinJson.focus = 'Crm.Order';
const archTwinCode = global.archBuildClassDiagram(archTwinJson, { theme: 'dark', attrMode: 'all' });
ok('class diagram: entities with one short name are two classes, shown with their module',
  /class Sales_Order_\["Sales\.Order"\]:::mod_Sales \{\n {4}Decimal Total\n {2}\}/.test(archTwinCode) &&
  /class Crm_Order\["Crm\.Order"\]:::mod_Crm \{\n {4}String 50 Subject\n {2}\}/.test(archTwinCode), archTwinCode);
ok('class diagram: ...an id never lands on another entity that has it as its name', /class Sales_Order:::mod_Crm/.test(archTwinCode), archTwinCode);
ok('class diagram: ...each association ends at its own class',
  /Customer "1" --> "\*" Sales_Order_ : Order_Customer/.test(archTwinCode) && /Customer "1" --> "\*" Crm_Order : CrmOrder_Customer/.test(archTwinCode), archTwinCode);
ok('class diagram: ...inheritance and focus too', /Crm_Order <\|-- Sales_Order\n/.test(archTwinCode) && /cssClass "Crm_Order" archFocus/.test(archTwinCode), archTwinCode);
ok('class diagram: a name only one entity has stays short', /class Customer:::mod_Sales/.test(archTwinCode), archTwinCode);

// =========================================================================
// DOMAIN MODEL CANVAS — pure radial layout (arch-canvas.js)
// =========================================================================
console.log('\nDomain Model & Architecture — entity canvas layout');
require('../public/js/tools/arch-canvas.js');

const acModel = {
  entities: [
    { name: 'eShop.Customer', shortName: 'Customer', module: 'eShop', table: 'eshop$customer', attributes: [{ name: 'Name', type: 'String(200)' }, { name: 'Email', type: 'String(100)' }] },
    { name: 'eShop.Order', shortName: 'Order', module: 'eShop', table: 'eshop$order', attributes: [{ name: 'Total', type: 'Decimal' }] },
    { name: 'eShop.OrderLine', shortName: 'OrderLine', module: 'eShop', table: 'eshop$orderline', attributes: [{ name: 'Qty', type: 'Integer' }] },
    { name: 'System.User', shortName: 'User', module: 'System', table: 'system$user', attributes: [{ name: 'Name', type: 'String(100)' }] },
    { name: 'Admin.Role', shortName: 'Role', module: 'Admin', table: 'admin$role', attributes: [] },
    { name: 'eShop.Unreachable', shortName: 'Unreachable', module: 'eShop', table: 'eshop$unreachable', attributes: [] }
  ],
  associations: [
    { one: 'eShop.Customer', many: 'eShop.Order', shortName: 'Customer_Order', cardinality: '1-*', storage: 'column', table: 'eshop$order', columns: ['customer_id'] },
    { one: 'eShop.Order', many: 'eShop.OrderLine', shortName: 'Order_OrderLine', cardinality: '1-*', storage: 'column', table: 'eshop$orderline', columns: ['order_id'] },
    { one: 'eShop.Customer', many: 'System.User', shortName: 'Customer_User', cardinality: '1-1', storage: 'column', table: 'system$user', columns: ['customer_id'] },
    { one: 'Admin.Role', many: 'System.User', shortName: 'Role_User', cardinality: '1-*', storage: 'junction', table: 'admin$role_user', columns: ['role_id', 'user_id'] }
  ]
};

const acHops = global.archHopDistances(acModel.associations, 'eShop.Customer');
eq('hop distances: the focus entity is its own ring 0', acHops.get('eShop.Customer'), 0);
eq('hop distances: a direct association is ring 1', acHops.get('eShop.Order'), 1);
eq('hop distances: a neighbor-of-neighbor is ring 2', acHops.get('eShop.OrderLine'), 2);
eq('hop distances: reachable through two intermediate entities (Customer->User->Role)', acHops.get('Admin.Role'), 2);
ok('hop distances: an entity with no associations at all is absent, not ring Infinity', !acHops.has('eShop.Unreachable'));

const acCollapsed = global.archNodeSize({ shortName: 'Order', attributes: [{ name: 'Total', type: 'Decimal' }] }, false);
const acExpanded = global.archNodeSize({ shortName: 'Order', attributes: [{ name: 'Total', type: 'Decimal' }] }, true);
eq('node size: collapsed height is just the header', acCollapsed.h, global.ARCH_CANVAS.HEADER_H);
ok('node size: expanding grows the height', acExpanded.h > acCollapsed.h);
eq('node size: collapsed and expanded keep the same width (title, not rows, is longer here)', acCollapsed.w, acExpanded.w);

const acLayout = global.archLayoutRadial(acModel, { focus: 'eShop.Customer', expanded: new Set() });
const acById = new Map(acLayout.nodes.map(function (n) { return [n.id, n]; }));
eq('layout: every entity in the model gets a node', acLayout.nodes.length, acModel.entities.length);
eq('layout: focus sits on ring 0', acById.get('eShop.Customer').ring, 0);
eq('layout: direct neighbor sits on ring 1', acById.get('eShop.Order').ring, 1);
eq('layout: neighbor-of-neighbor sits on ring 2', acById.get('eShop.OrderLine').ring, 2);
ok('layout: an entity unreachable from the focus still gets placed, on an outer ring', acById.get('eShop.Unreachable').ring > 2);
ok('layout: no node has a negative coordinate (canvas margin honoured)',
  acLayout.nodes.every(function (n) { return n.x >= 0 && n.y >= 0; }));
ok('layout: width/height cover every node, not just the origin', acLayout.nodes.every(function (n) {
  return n.x + n.w <= acLayout.width && n.y + n.h <= acLayout.height;
}));

function acRectsOverlap(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}
let acOverlap = false;
for (let i = 0; i < acLayout.nodes.length && !acOverlap; i++) {
  for (let j = i + 1; j < acLayout.nodes.length; j++) {
    if (acRectsOverlap(acLayout.nodes[i], acLayout.nodes[j])) { acOverlap = true; break; }
  }
}
ok('layout: no two node rectangles overlap', !acOverlap);

const acLayout2 = global.archLayoutRadial(acModel, { focus: 'eShop.Customer', expanded: new Set() });
eq('layout: deterministic — same input, same coordinates', JSON.stringify(acLayout.nodes.map(function (n) { return [n.id, n.x, n.y]; })),
  JSON.stringify(acLayout2.nodes.map(function (n) { return [n.id, n.x, n.y]; })));

const acLayoutExpanded = global.archLayoutRadial(acModel, { focus: 'eShop.Customer', expanded: new Set(['eShop.Order']) });
const acOrderCollapsed = acById.get('eShop.Order');
const acOrderExpanded = new Map(acLayoutExpanded.nodes.map(function (n) { return [n.id, n]; })).get('eShop.Order');
ok('layout: expanding a node grows its own box', acOrderExpanded.h > acOrderCollapsed.h);
let acOverlapExpanded = false;
for (let i = 0; i < acLayoutExpanded.nodes.length && !acOverlapExpanded; i++) {
  for (let j = i + 1; j < acLayoutExpanded.nodes.length; j++) {
    if (acRectsOverlap(acLayoutExpanded.nodes[i], acLayoutExpanded.nodes[j])) { acOverlapExpanded = true; break; }
  }
}
ok('layout: expanding a node does not introduce an overlap (ring radius grows with it)', !acOverlapExpanded);

const acOverrides = new Map([['eShop.Order', { x: 5, y: 5 }]]);
const acLayoutDragged = global.archLayoutRadial(acModel, { focus: 'eShop.Customer', expanded: new Set(), overrides: acOverrides });
const acOrderDragged = new Map(acLayoutDragged.nodes.map(function (n) { return [n.id, n]; })).get('eShop.Order');
eq('layout: a dragged position overrides the computed one', acOrderDragged.x, 5);
eq('layout: ...on both axes', acOrderDragged.y, 5);
ok('layout: ...and is flagged so the renderer knows not to auto-reflow it', acOrderDragged.overridden);

eq('layout: edges keep only associations where both ends are drawn', acLayout.edges.length, acModel.associations.length);
const acEdge = acLayout.edges.find(function (e) { return e.name === 'Role_User'; });
eq('layout: edge carries the FK/junction facts needed for the details panel', acEdge.storage, 'junction');
eq('layout: ...and the junction table name', acEdge.table, 'admin$role_user');

const acLayoutScoped = global.archLayoutRadial(acModel, { focus: 'eShop.Customer', expanded: new Set(), maxHops: 1 });
eq('layout: maxHops scopes a large model down to a neighborhood', acLayoutScoped.nodes.length, 3); // Customer, Order, User
ok('layout: ...dropping the 2-hop entity', !acLayoutScoped.nodes.some(function (n) { return n.id === 'eShop.OrderLine'; }));
ok('layout: ...and the disconnected one', !acLayoutScoped.nodes.some(function (n) { return n.id === 'eShop.Unreachable'; }));
eq('layout: maxHops also drops edges reaching outside the scoped set', acLayoutScoped.edges.length, 2);
const acTwins = global.archLayoutRadial(archTwins, { focus: 'Sales.Customer', maxHops: 1 });
eq('layout: two entities with one short name are shown with their module',
  acTwins.nodes.map(function (n) { return n.shortName; }).sort().join(), 'Crm.Order,Customer,Sales.Order');

const acAnchor = global.archEdgeAnchor({ x: 100, y: 100, w: 40, h: 20 }, 500, 110);
eq('edge anchor: a target straight to the right leaves from the right edge', acAnchor.x, 140);
eq('edge anchor: ...at the vertical center', acAnchor.y, 110);

// =========================================================================
// QUERY INTELLIGENCE — OQL association-join → SQL JOIN translation (12.3)
// =========================================================================
console.log('\nQuery Intelligence — OQL association joins');
require('../public/js/tools/query-intelligence.js');

const qiJoinOql = 'SELECT c.Name, o.Amount FROM eShop.Customer c INNER JOIN c/eShop.Customer_Order/eShop.Order o WHERE o.Amount > 100';
const qiJoinSql = global.oqlTranslateAssociationJoins(qiJoinOql);
ok('association join: rewrites to a real JOIN keyword', /INNER JOIN eshop\$order o/.test(qiJoinSql));
ok('association join: ON clause references the parent alias id', /ON c\.id = o\./.test(qiJoinSql));
ok('association join: FK column guess is flagged with a verification comment, not presented as fact', /verify the FK column/.test(qiJoinSql));
ok('association join: association name appears in the comment for the reader to check', /Customer_Order/.test(qiJoinSql));
eq('association join: FROM clause (no JOIN keyword) is left untouched by this step', global.oqlTranslateAssociationJoins('FROM eShop.Customer c'), 'FROM eShop.Customer c');

const qiLeftJoin = global.oqlTranslateAssociationJoins('LEFT JOIN c/eShop.Customer_Order/eShop.Order o');
ok('association join: LEFT JOIN keyword preserved', /^LEFT JOIN eshop\$order o ON/.test(qiLeftJoin));

const qiNoAlias = global.oqlTranslateAssociationJoins('JOIN c/eShop.Customer_Order/eShop.Order');
ok('association join: missing target alias falls back to a derived one, not a blank', /ON c\.id = eshop_order\./.test(qiNoAlias));

['duplicates', 'countByAssociation', 'dateRangeFilter'].forEach(function (key) {
  const p = global.OQL_PATTERNS[key];
  ok('OQL pattern "' + key + '" is registered with non-empty OQL and a label', !!p && typeof p.oql === 'string' && p.oql.length > 10 && typeof p.label === 'string');
});
// Names, literals and comments pass through the translator unchanged.
const o2s = global.oqlToSql, s2o = global.oqlFromSql;
eq('oql→sql: C.Name is a column of the alias C, not an entity', o2s('SELECT C.Name FROM Sales.Customer C WHERE C.Age > 1'), 'SELECT C.Name FROM sales$customer C WHERE C.Age > 1');
eq('oql→sql: ...also with AS and for a subquery', o2s('SELECT T.Nr FROM (SELECT O.Nr FROM Sales.Order AS O) AS T'), 'SELECT T.Nr FROM (SELECT O.Nr FROM sales$order AS O) AS T');
eq('oql→sql: a table is translated even when an alias has the name of its module', o2s('SELECT Sales.Nr FROM Sales.Order Sales'), 'SELECT Sales.Nr FROM sales$order Sales');
eq('oql→sql: an entity used without an alias is translated', o2s('SELECT Sales.Customer.Name FROM Sales.Customer'), 'SELECT sales$customer.Name FROM sales$customer');
eq('oql→sql: a literal and a comment are left alone', o2s("SELECT c.Doc -- Sales.Order\nFROM Sales.Customer c WHERE c.Doc = 'Invoice.Final'"),
  "SELECT c.Doc -- Sales.Order\nFROM sales$customer c WHERE c.Doc = 'Invoice.Final'");
const qiAs = o2s('SELECT o.Nr FROM Sales.Customer AS c\nJOIN c/Sales.Order_Customer/Sales.Order AS o');
ok('oql→sql: AS in an association join is not the alias', /\nJOIN sales\$order o ON c\.id = o\.order_customer \/\*/.test(qiAs) && /\*\/$/.test(qiAs), qiAs);
ok('oql→sql: ...and the comment names the association as in the model', qiAs.indexOf("association 'Sales.Order_Customer'") !== -1, qiAs);
const qiOrders = o2s('FROM Sales.Customer c JOIN c/Sales.A/Sales.Order orders LEFT JOIN c/Sales.B/Sales.Line LEFT JOIN c/Sales.C/Sales.Doc d');
ok('oql→sql: an alias that starts like a keyword is read whole, a keyword is no alias',
  /c JOIN sales\$order orders ON c\.id = orders\.a /.test(qiOrders) && / LEFT JOIN sales\$line sales_line ON /.test(qiOrders) && / LEFT JOIN sales\$doc d ON /.test(qiOrders), qiOrders);
eq('sql→oql: a literal is left alone, a quoted table name is translated',
  s2o("SELECT o.nr FROM \"sales$order\" o WHERE o.doc = 'invoice$final'"), "SELECT o.nr FROM Sales.Order o WHERE o.doc = 'invoice$final'");
eq("sql→oql: date_trunc('day', …) becomes one token", s2o("d >= date_trunc('day', CURRENT_TIMESTAMP) AND d < CURRENT_TIMESTAMP"), 'd >= [%BeginOfCurrentDay%] AND d < [%CurrentDateTime%]');
eq("sql→oql: ...and date_trunc('month', …) does not", s2o("date_trunc('month', CURRENT_TIMESTAMP)"), "date_trunc('month', [%CurrentDateTime%])");
ok('OQL pattern "dateRangeFilter" uses only verified Mendix tokens (no invented EndOf*/BeginOfNext*)', !/EndOf|BeginOfNext/.test(global.OQL_PATTERNS.dateRangeFilter.oql));

// =========================================================================
// XPATH FORMATTER — XPath → OQL conversion (12.4)
// =========================================================================
console.log('\nXPath → OQL conversion');
require('../public/js/tools/xpath.js');

const xoSimple = global.xpathToOql("[Status = 'Active']");
eq('xpath→oql: bare constraint gets an honest entity placeholder', xoSimple.oql.indexOf('FROM <Module.Entity> e') !== -1, true);
ok('xpath→oql: bare constraint notes the missing root entity', xoSimple.notes.some(function (n) { return /No root entity/.test(n); }));
ok('xpath→oql: simple comparison translated to alias.Attr', /e\.Status = 'Active'/.test(xoSimple.oql));

const xoRoot = global.xpathToOql("//eShop.Customer[Status = 'Active']");
eq('xpath→oql: root entity recognized when the //Module.Entity prefix is present', xoRoot.notes.length, 0);
ok('xpath→oql: FROM clause uses the real entity', /FROM eShop\.Customer e/.test(xoRoot.oql));
ok('xpath→oql: WHERE clause is correct', /WHERE e\.Status = 'Active'/.test(xoRoot.oql));

const xoAndOr = global.xpathToOql("//eShop.Customer[Status = 'Active' and Age > 18]");
ok('xpath→oql: AND preserved between two conditions', /e\.Status = 'Active' AND e\.Age > 18/.test(xoAndOr.oql));

const xoContains = global.xpathToOql("//eShop.Customer[contains(Name, 'Corp')]");
ok('xpath→oql: contains() becomes a LIKE wildcard on both sides', /e\.Name LIKE '%Corp%'/.test(xoContains.oql));

const xoStartsWith = global.xpathToOql("//eShop.Customer[starts-with(Name, 'Acme')]");
ok('xpath→oql: starts-with() becomes a trailing-wildcard LIKE', /e\.Name LIKE 'Acme%'/.test(xoStartsWith.oql));

const xoHop = global.xpathToOql("//eShop.Customer[Orders/Amount > 100]");
ok('xpath→oql: association hop is flagged, not guessed', xoHop.notes.some(function (n) { return /association hop not translated/.test(n); }));
ok('xpath→oql: untranslated condition fails loudly instead of silently widening the query', /UNTRANSLATED/.test(xoHop.oql) && /#FIX_ME#/.test(xoHop.oql));

const xoNot = global.xpathToOql("//eShop.Customer[not(Status = 'Blocked')]");
ok('xpath→oql: not(...) is flagged, not guessed', xoNot.notes.some(function (n) { return /not\(\.\.\.\) condition/.test(n); }));

eq('xpath→oql: empty input produces empty output, not a placeholder query', global.xpathToOql('').oql, '');

const xoSlashInString = global.xpathToOql("//eShop.Customer[WebsiteUrl = 'https://example.com/path']");
eq('xpath→oql: a slash inside a string literal is never mistaken for an association hop', xoSlashInString.notes.length, 0);
ok('xpath→oql: the URL value survives untouched', /e\.WebsiteUrl = 'https:\/\/example\.com\/path'/.test(xoSlashInString.oql));

const xoTail = global.xpathToOql("//Sales.Order[Status = 'Open']/Sales.Order_Customer/Sales.Customer[Name = 'X']");
ok('xpath→oql: a filter on another entity is not put on the root one', /WHERE e\.Status = 'Open' AND \/\* UNTRANSLATED/.test(xoTail.oql) && !/e\.Name/.test(xoTail.oql), xoTail.oql);
ok('xpath→oql: ...it is named in a note', xoTail.notes.length === 1 && /still selects Sales\.Order: `\/Sales\.Order_Customer\/Sales\.Customer\[Name = 'X'\]`/.test(xoTail.notes[0]), xoTail.notes[0]);
const xoVar = global.xpathToOql('//Sales.Order[contains(Name, $Search) or starts-with(Name, $Search)]');
ok('xpath→oql: a variable is not searched for as text', !/LIKE/.test(xoVar.oql) && xoVar.notes.length === 2, xoVar.oql);
ok('xpath→oql: a condition without brackets is not dropped', /#FIX_ME#/.test(global.xpathToOql("Status = 'Active'").oql));
ok('xpath→oql: the entity is read without the leading //', /FROM Sales\.Order e\nWHERE e\.Nr = 1$/.test(global.xpathToOql('Sales.Order[Nr = 1]').oql));
ok('xpath→oql: a note about a condition on several lines stays a comment',
  global.xpathToOql('//Sales.Order[not(\n  A = 1\n)]').oql.split('\n').every(function (l) { return /^(-- |SELECT |WHERE )/.test(l); }));

// Explain: the advice names the table of the node a Filter stands under.
{
  const qiExplain = plan => {
    const els = { 'sql-explain-input': { value: plan }, 'sql-explain-result': { style: {}, innerHTML: '' } };
    const keptDocument = global.document;
    global.document = { getElementById: id => els[id] };
    try { global.visualizeSqlExplain(); } finally { global.document = keptDocument; }
    return els['sql-explain-result'].innerHTML;
  };
  const qiAdvice = html => Array.from(html.matchAll(/filtering on column <code>(.*?)<\/code> associated with table <strong>(.*?)<\/strong> during a <em>(.*?)<\/em>/g)).map(m => m.slice(1).join(' | '));

  const bitmap = qiExplain([
    'Hash Join  (cost=10.00..500.00 rows=10 width=64) (actual time=0.100..9.000 rows=5 loops=1)',
    '  Hash Cond: (o.customer = c.id)',
    '  ->  Seq Scan on "sales$customer" c  (cost=0.00..90.00 rows=10 width=16) (actual time=0.010..1.000 rows=10 loops=1)',
    '  ->  Hash  (cost=80.00..80.00 rows=5 width=48) (actual time=4.000..4.000 rows=5 loops=1)',
    '        ->  Bitmap Heap Scan on "sales$order" o  (cost=5.00..80.00 rows=5 width=48) (actual time=0.500..3.900 rows=5 loops=1)',
    '              Recheck Cond: (customer = 7)',
    '              Filter: ((o.status)::text = \'Open\'::text)',
    '              Rows Removed by Filter: 95',
    '              ->  Bitmap Index Scan on "idx_sales$order_customer"  (cost=0.00..5.00 rows=100 width=0) (actual time=0.300..0.300 rows=100 loops=1)',
    '                    Index Cond: (customer = 7)'
  ].join('\n'));
  eq('explain: a filter under a Bitmap Heap Scan names its table and column', qiAdvice(bitmap).join('; '), 'status | sales$order | Bitmap Heap Scan');
  ok('explain: ...and so does the share of discarded rows', /95% of rows were discarded by the Filter<\/strong> on <strong>sales\$order<\/strong>/.test(bitmap), bitmap);
  ok('explain: a table read through a bitmap index is not reported as unindexed', /Seq Scan on <code>sales\$customer<\/code><\/strong>/.test(bitmap), bitmap);

  const sortKey = qiExplain('Sort  (cost=1.00..2.00 rows=1 width=8)\n  Sort Key: a.name, (\'<img src=x onerror=alert(1)>\'::text)');
  ok('explain: a sort key from the plan is shown as text', /&lt;img src=x/.test(sortKey) && sortKey.indexOf('<img') === -1, sortKey);

  const others = qiExplain([
    'Nested Loop  (cost=0.00..500.00 rows=10 width=64)',
    '  Join Filter: (a.region = b.region)',
    '  ->  Index Scan using idx_a on public."sales$region" a  (cost=0.00..8.00 rows=1 width=16)',
    '        Index Cond: (id = 1)',
    '        Filter: (NOT a.archived)',
    '  ->  Subquery Scan on b  (cost=0.00..80.00 rows=5 width=48)',
    '        Filter: (b.total > 5)',
    '        ->  HashAggregate  (cost=0.00..70.00 rows=5 width=48)',
    '              Filter: (count(*) > 3)',
    '              ->  Seq Scan on "sales$line"  (cost=0.00..60.00 rows=5 width=48)'
  ].join('\n'));
  eq('explain: a join, a subquery or an aggregate filter is no table filter; the schema is not the table',
    qiAdvice(others).join('; '), 'archived | sales$region | Index Scan');

  // What Mendix logs under DataStorage_QueryPlan: the JSON form behind a prefix.
  const qiJson = 'Query Plan: [3f2504e0-4f89-11d3-9a0c-0305e82c3301] ' + JSON.stringify([{
    Plan: {
      'Node Type': 'Sort', 'Startup Cost': 1, 'Total Cost': 90, 'Plan Rows': 5, 'Plan Width': 8, 'Sort Key': ['o.nr'],
      Plans: [{
        'Node Type': 'Bitmap Heap Scan', 'Relation Name': 'sales$order', Alias: 'o', 'Startup Cost': 1, 'Total Cost': 80, 'Plan Rows': 5, 'Plan Width': 8,
        Filter: "(o.status = 'Open'::text)",
        Plans: [{ 'Node Type': 'Bitmap Index Scan', 'Index Name': 'idx_sales$order_customer', 'Startup Cost': 0, 'Total Cost': 5, 'Plan Rows': 100, 'Plan Width': 0 }]
      }]
    }
  }], null, 2);
  eq('explain: a JSON plan gets the same advice', qiAdvice(qiExplain(qiJson)).join('; '), 'status | sales$order | Bitmap Heap Scan');
  ok('explain: ...the sort included', /sorts data by <code>o\.nr<\/code>/.test(qiExplain(qiJson)));

  ['SELECT o.nr FROM "sales$order" o WHERE o.status = 1 ORDER BY o.nr LIMIT 5', '[{"id": 1}]', 'EXPLAIN ANALYZE\nSELECT * FROM t WHERE (cost=5)'].forEach(text => {
    const html = qiExplain(text);
    ok('explain: not a plan, and called so: ' + text.slice(0, 20), /not a PostgreSQL execution plan/.test(html) && !/analyzed successfully|Glossary/.test(html), html);
  });
  ok('explain: a plan without costs is a plan', /performs a "Seq Scan"/.test(qiExplain('Seq Scan on orders\n  Filter: (id = 1)')));
  ok('explain: a plan that reads no table is still a plan', /analyzed successfully/.test(qiExplain('Result  (cost=0.00..0.01 rows=1 width=4)')));
}

// =========================================================================
// ODATA BUILDER — filter builder, expand paths, URL history (12.5)
// =========================================================================
console.log('\nOData Builder');
require('../public/js/tools/odata.js');

eq('filter value: number stays unquoted', global.odataFormatFilterValue('42'), '42');
eq('filter value: decimal stays unquoted', global.odataFormatFilterValue('3.14'), '3.14');
eq('filter value: boolean stays unquoted and lowercased', global.odataFormatFilterValue('TRUE'), 'true');
eq('filter value: string gets single-quoted', global.odataFormatFilterValue('Alice'), "'Alice'");
eq('filter value: embedded quote is doubled (OData string escape)', global.odataFormatFilterValue("O'Brien"), "'O''Brien'");
// Mendix documentation, Supported OData Operations: in v4 dates and null are plain
// values, an enumeration value carries the name of its type.
eq('filter value: a date is not text', global.odataFormatFilterValue('2026-01-31'), '2026-01-31');
eq('filter value: ...nor is a date with a time', global.odataFormatFilterValue('2026-01-31T10:00:00.000Z'), '2026-01-31T10:00:00.000Z');
eq('filter value: ...or with an offset', global.odataFormatFilterValue('2026-01-31T10:00:00+02:00'), '2026-01-31T10:00:00+02:00');
eq('filter value: null is not text', global.odataFormatFilterValue('null'), 'null');
eq('filter value: an enumeration value keeps its type', global.odataFormatFilterValue("DefaultNamespace.Color'Red'"), "DefaultNamespace.Color'Red'");
eq('filter value: quotes typed around a value make it text', global.odataFormatFilterValue("'42'"), "'42'");
eq('filter value: a text that only starts like a date is text', global.odataFormatFilterValue('2026-01-31 draft'), "'2026-01-31 draft'");
eq('filter builder: the text functions always get a text',
  global.odataBuildFilterExpr([{ attr: 'Code', op: 'contains', value: '2026-01-31' }, { attr: 'Code', op: 'startswith', value: 'NULL' }]),
  "contains(Code,'2026-01-31') and startswith(Code,'NULL')");

const odFilterRows = [
  { attr: 'Name', op: 'eq', value: 'Alice' },
  { attr: 'Age', op: 'gt', value: '18' },
  { attr: 'Email', op: 'contains', value: 'corp.com' },
  { attr: '', op: 'eq', value: 'ignored — no attribute' },
  { attr: 'Ignored', op: 'eq', value: '' }
];
eq('filter builder: comparisons + function form, incomplete rows dropped',
  global.odataBuildFilterExpr(odFilterRows),
  "Name eq 'Alice' and Age gt 18 and contains(Email,'corp.com')");
eq('filter builder: empty row list yields empty string, not "and"', global.odataBuildFilterExpr([]), '');

const odUrl = global.odataBuildUrl({ base: 'https://app.example.com/odata/Svc/v1', entity: 'Customers', filter: "Name eq 'Alice'", select: '', expand: '', orderby: '', top: '10', skip: '', count: '', format: '' });
eq('build URL: entity + $filter + $top, value URL-encoded', odUrl, "https://app.example.com/odata/Svc/v1/Customers?$filter=Name%20eq%20'Alice'&$top=10");

const odParsed = global.odataParseUrl(odUrl);
eq('parse URL: base recovered', odParsed.base, 'https://app.example.com/odata/Svc/v1');
eq('parse URL: entity recovered', odParsed.entity, 'Customers');
eq('parse URL: $filter recovered and decoded', odParsed.filter, "Name eq 'Alice'");
eq('parse URL: $top recovered', odParsed.top, '10');
eq('parse URL round-trips through build again', global.odataBuildUrl(Object.assign({ format: '', count: '' }, odParsed)), odUrl);

const odNoParams = global.odataBuildUrl({ base: 'https://app.example.com/odata/Svc/v1', entity: '', filter: '', select: '', expand: '', orderby: '', top: '', skip: '', count: '', format: '' });
eq('build URL: no entity/params falls back to base URL only', odNoParams, 'https://app.example.com/odata/Svc/v1');
const odSlash = (base, entity) => global.odataBuildUrl({ base: base, entity: entity, filter: '', select: '', expand: '', orderby: '', top: '', skip: '', count: '', format: '' });
eq('build URL: a base URL ending in a slash gives one slash', odSlash('https://app.example.com/odata/Svc/v1/', 'Customers'), 'https://app.example.com/odata/Svc/v1/Customers');
eq('build URL: ...also when the entity starts with one', odSlash('https://app.example.com/odata/Svc/v1/', '/Customers'), 'https://app.example.com/odata/Svc/v1/Customers');
eq('expand builder: a nested path is written the v4 way', global.odataBuildExpandExpr(['Cars', ' Address/City ', '']), 'Cars,Address($expand=City)');
eq('expand builder: a property is named once per level', global.odataBuildExpandExpr(['Orders', 'Orders/Items/Product', 'Orders/Customer']), 'Orders($expand=Items($expand=Product),Customer)');
eq('expand builder: v4 syntax typed by hand is kept', global.odataBuildExpandExpr(['Orders($expand=Items;$top=5)']), 'Orders($expand=Items;$top=5)');

// =========================================================================
// SAML / OIDC DEBUGGER — X.509 certificate parsing + clock-skew hint (12.6)
// =========================================================================
console.log('\nSAML Debugger — X.509 + clock skew');
require('../public/js/tools/saml-debugger.js');

// Synthetic self-signed cert (openssl req -x509 -newkey rsa:2048 -days 365
// -subj "/C=NL/O=MxDevTest/CN=idp.example.com"), not a real IdP — generated
// purely to give the DER walker a real ASN.1 structure to parse. Verified
// against `openssl x509 -noout -subject -issuer -dates` before pasting here.
const samlTestCertB64 = 'MIIDVzCCAj+gAwIBAgIUJGgIt6rFQnUHq9WXkw1P+PnnhHkwDQYJKoZIhvcNAQELBQAwOzELMAkGA1UEBhMCTkwxEjAQBgNVBAoMCU14RGV2VGVzdDEYMBYGA1UEAwwPaWRwLmV4YW1wbGUuY29tMB4XDTI2MDcyNDIxMTg1M1oXDTI3MDcyNDIxMTg1M1owOzELMAkGA1UEBhMCTkwxEjAQBgNVBAoMCU14RGV2VGVzdDEYMBYGA1UEAwwPaWRwLmV4YW1wbGUuY29tMIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAsunyxgFuPobeDljc1v6C0SAzno6AFp8G2L6HGAyU2UmOFozSgrPfgkKk/C9S/Gkn8/o8ezzJIuI0265dlcckuFXj21YPuJD1xy8L3mGr9OfZUrQGcL28bI4uRKle99HoHJU2BPEl/SrMXAlRfB93c/G/W+f4WDipeHwEuszBKYycxJWe6R87c1SLQX5Y5F7c++3tfzdmThqTsXyvoBy6dur3Suo/HpdgjhGGx2EE2N+m64jPoRea9zR5k65w9sO9LcAOUa7cgTipIpKBFzuX47nfYnPRAh5XiyWeSG0DF2hDU48L8QPsQBLtNgjonSKD4/jpUtCSrGc07gy+a7xy3QIDAQABo1MwUTAdBgNVHQ4EFgQUHx/Y3rXDWZZEbsJBrCGi74OdHU0wHwYDVR0jBBgwFoAUHx/Y3rXDWZZEbsJBrCGi74OdHU0wDwYDVR0TAQH/BAUwAwEB/zANBgkqhkiG9w0BAQsFAAOCAQEAN3tFl3ILd9FZSiGiNKWZ4fVQHHmPskSb3FWNM2x+6xGkK26FshtsVr+5M28CreljptXsZHSzr1kRBWkJNarjwEZZ7vE9MyEJ4uLMdQdKHpV2L0Tp5nVNTQDMNYPrbTbGysDWTpBRVqx4HIqbiuj9OXMjB9/iOz9HEM2fkM6NQ3To1Wc3aKcVfSuw8t1Q04/oQxTtsnA4Wu04ykOo27RdIbvOkM2WGmiXqnFdSdsQ+UZ57AJ1hbYWWfAE0RBhq502PfdZXJdrn/K5+waJNZ7Bk8zSe7wa2qewP7pLc5oj6xUCKEQNyWsTpFcd0TC92z1c3h8q8N4ZxqUIpbhrr1FHFA==';

const samlCert = global.x509ParseCertificate(samlTestCertB64);
eq('x509: Issuer matches `openssl x509 -noout -issuer`', samlCert.issuer, 'C=NL, O=MxDevTest, CN=idp.example.com');
eq('x509: Subject matches `openssl x509 -noout -subject`', samlCert.subject, 'C=NL, O=MxDevTest, CN=idp.example.com');
eq('x509: notBefore matches openssl (2026-07-24 21:18:53 UTC)', samlCert.notBefore.toISOString(), '2026-07-24T21:18:53.000Z');
eq('x509: notAfter matches openssl (2027-07-24 21:18:53 UTC, 365 days later)', samlCert.notAfter.toISOString(), '2027-07-24T21:18:53.000Z');
eq('x509: not expired (notAfter is in 2027)', samlCert.isExpired, false);

eq('x509: empty input is not an error, just nothing to show', global.x509ParseCertificate(''), null);
ok('x509: garbage Base64-looking input reports a parse error, not a crash', !!global.x509ParseCertificate('AAAA').error);
ok('x509: invalid Base64 reports an error', !!global.x509ParseCertificate('not-base64!!!').error);

// A validity field whose bytes are not a real date must decode to null, not to an
// Invalid Date that throws when the renderer calls toISOString() on it.
const samlBadTimeBytes = new Uint8Array(Array.from('ZZ0101000000Z').map(function (c) { return c.charCodeAt(0); }));
eq('x509: an unparseable UTCTime decodes to null, not a throwing Invalid Date',
  global.x509DecodeTime(samlBadTimeBytes, { tag: 0x17, valueStart: 0, valueEnd: samlBadTimeBytes.length }), null);

eq('clock skew: NotBefore in the past → no warning', global.samlClockSkewMinutes('2020-01-01T00:00:00Z', Date.now()), null);
eq('clock skew: no NotBefore → no warning', global.samlClockSkewMinutes(null, Date.now()), null);
eq('clock skew: NotBefore 5 minutes in the future → 5', global.samlClockSkewMinutes(new Date(Date.now() + 5 * 60000).toISOString(), Date.now()), 5);
eq('clock skew: unparseable NotBefore → no warning, not NaN', global.samlClockSkewMinutes('not-a-date', Date.now()), null);

// =========================================================================
// MEMORY INSPECTOR — GC log format auto-detection (12.7)
// =========================================================================
console.log('\nMemory Inspector — GC log parsing');
require('../public/js/tools/memory-inspector.js');

const miUnifiedLog = [
  '[2026-07-24T10:15:23.456+0200][123.456s][info][gc] GC(0) Pause Young (Normal) (G1 Evacuation Pause) 512M->128M(2048M) 12.345ms',
  '[2026-07-24T10:16:23.456+0200][183.456s][info][gc] GC(1) Pause Young (Normal) (G1 Evacuation Pause) 600M->150M(2048M) 15.000ms',
  '[2026-07-24T10:20:23.456+0200][423.456s][info][gc] GC(2) Pause Full (System.gc()) 1024M->256M(2048M) 45.678ms'
].join('\n');
const miVerboseLog = [
  '2026-07-24T10:15:23.456+0200: 123.456: [GC (Allocation Failure) [PSYoungGen: 524288K->65536K(611328K)] 1048576K->602112K(2097152K), 0.0234567 secs] [Times: user=0.05 sys=0.01, real=0.02 secs]',
  '2026-07-24T10:15:25.789+0200: 125.789: [Full GC (Ergonomics) [PSYoungGen: 65536K->0K(611328K)] [ParOldGen: 536576K->450000K(1398272K)] 602112K->450000K(2009600K), 0.1234567 secs]'
].join('\n');

eq('GC format: unified (-Xlog:gc) detected', global.miDetectGcFormat(miUnifiedLog), 'unified');
eq('GC format: classic (-verbose:gc) detected', global.miDetectGcFormat(miVerboseLog), 'verbose');
eq('GC format: a jmap histogram is not mistaken for a GC log', global.miDetectGcFormat('   1:       12450      152043000  com.mendix.core.objectmanagement.MendixObjectImpl'), null);

const miUnifiedParsed = global.miParseGcLog(miUnifiedLog);
eq('unified parse: all 3 GC(N) lines parsed (regression: G1 annotation text contains a digit)', miUnifiedParsed.events.length, 3);
eq('unified parse: units normalized to KB (512M -> 524288K)', miUnifiedParsed.events[0].beforeKb, 524288);
eq('unified parse: 3rd event is the Full GC', miUnifiedParsed.events[2].type, 'Full');

const miVerboseParsed = global.miParseGcLog(miVerboseLog);
eq('verbose parse: both lines parsed', miVerboseParsed.events.length, 2);
eq('verbose parse: overall total taken (last K->K(K) triple), not the nested PSYoungGen one', miVerboseParsed.events[0].beforeKb, 1048576);
eq('verbose parse: Full GC line classified as Full', miVerboseParsed.events[1].type, 'Full');
eq('verbose parse: seconds converted to ms', miVerboseParsed.events[0].durationMs, 23.4567);

const miGcSummary = global.miSummarizeGc(miUnifiedParsed.events);
eq('GC summary: 2 Young events counted', miGcSummary.Young.count, 2);
eq('GC summary: max duration is the larger of the two Young pauses', miGcSummary.Young.maxMs, 15);

// The histogram of JDK 9 and later: a module after the class name, and the text of Strings in "[B".
{
  const savedBytes = global.formatBytes, savedFmt = global.mtFmtInt;
  global.formatBytes = n => Math.round(n / 1048576) + ' MB';
  global.mtFmtInt = String;
  const analyze = rows => withFakeDocument({ 'mi-input': ' num     #instances         #bytes  class name (module)\n' + rows.map((r, i) => '   ' + (i + 1) + ':       1000      ' + r[0] * 1048576 + '  ' + r[1]).join('\n') }, el => {
    global.miAnalyze();
    return el('mi-results').innerHTML.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  });
  const jdk21 = analyze([[300, '[B (java.base@21.0.2)'], [90, 'java.lang.String (java.base@21.0.2)']]);
  ok('memory: the text of Strings is seen on JDK 9 and later', /Probability Medium/.test(jdk21) && /Byte arrays [^:]*Strings\) occupy 300 MB/.test(jdk21), jdk21);
  ok('memory: String objects with a module name are recognised', /String objects, not counting their text, occupy 250 MB/.test(analyze([[250, 'java.lang.String (java.base@11.0.14.1)']])));
  ok('memory: character arrays of JDK 8', /Probability Medium.*Character arrays [^:]* occupy 300 MB/.test(analyze([[300, '[C'], [10, '[B']])));
  ok('memory: small arrays raise nothing', /Probability Low/.test(analyze([[20, '[B (java.base@21.0.2)']])));
  ok('memory: large arrays do not lower a leak warning', /Probability High.*Leak Warning/.test(analyze([[300, '[B (java.base@21.0.2)'], [250, 'com.mendix.basis.objectmanagement.MendixObjectImpl']])));
  global.formatBytes = savedBytes; global.mtFmtInt = savedFmt;
}

// =========================================================================
// JVM HEALTH — thread dump comparison + group-by-lock (12.7)
// =========================================================================
console.log('\nJVM Health — thread dump comparison + group-by-lock');
require('../public/js/tools/jvm-health.js');

const jvmDumpBefore = [
  '"pool-1-thread-1" #10 prio=5',
  '   java.lang.Thread.State: RUNNABLE',
  '        at com.mendix.core.Work.run(Work.java:1)',
  '',
  '"pool-1-thread-2" #11 prio=5',
  '   java.lang.Thread.State: BLOCKED (on object monitor)',
  '        at com.mendix.core.Lock.acquire(Lock.java:1)',
  '        - waiting to lock <0x1> (a java.lang.Object)',
  '',
  '"pool-1-thread-3" #12 prio=5',
  '   java.lang.Thread.State: BLOCKED (on object monitor)',
  '        - waiting to lock <0x1> (a java.lang.Object)'
].join('\n');
const jvmDumpAfter = [
  '"pool-1-thread-1" #10 prio=5',
  '   java.lang.Thread.State: BLOCKED (on object monitor)',
  '        - waiting to lock <0x1> (a java.lang.Object)',
  '',
  '"pool-1-thread-2" #11 prio=5',
  '   java.lang.Thread.State: RUNNABLE',
  '        at com.mendix.core.Work.run(Work.java:2)',
  '',
  '"pool-1-thread-4" #13 prio=5',
  '   java.lang.Thread.State: RUNNABLE',
  '        at com.mendix.core.Work.run(Work.java:3)'
].join('\n');

const jvmParsedBefore = global.jvmParseThreadDump(jvmDumpBefore);
eq('thread dump parse: 3 threads found', jvmParsedBefore.all.length, 3);
eq('thread dump parse: 2 blocked', jvmParsedBefore.blocked.length, 2);

const jvmLockGroups = global.jvmGroupByLock(jvmParsedBefore.blocked);
eq('group by lock: one lock group (both blocked threads wait on <0x1>)', jvmLockGroups.length, 1);
eq('group by lock: 2 waiters on that lock', jvmLockGroups[0].waiters.length, 2);
ok('group by lock: waiter names extracted without quotes', jvmLockGroups[0].waiters.indexOf('pool-1-thread-2') !== -1);

// Deadlock or lock chain: only a closed cycle is a deadlock, and it is one without the
// JVM's own "Found N deadlock" line, which the m2ee JSON dump never has.
const jvmTh = (name, waits, holds) => '"' + name + '" #1\n   java.lang.Thread.State: BLOCKED (on object monitor)\n        at a.B.c(B.java:1)\n' +
  '        - waiting to lock <0x' + waits + '> (a java.lang.Object)\n' + (holds ? '        - locked <0x' + holds + '> (a java.lang.Object)\n' : '') + '\n';
const jvmLinks = dump => { const p = global.jvmParseThreadDump(dump); const l = global.jvmFindLockLinks(p.blocked, p.waiting); return l.cycles.map(c => c.map(x => x.waiter).join('>')).join('|') + ' / ' + l.chains.map(x => x.waiter + '>' + x.holder).join('|'); };
eq('locks: two threads waiting for each other are one deadlock', jvmLinks(jvmTh('A', 'a1', 'b2') + jvmTh('B', 'b2', 'a1')), 'A>B / ');
eq('locks: three in a circle are one deadlock', jvmLinks(jvmTh('A', 'a1', 'c3') + jvmTh('B', 'b2', 'a1') + jvmTh('C', 'c3', 'b2')), 'A>B>C / ');
eq('locks: two separate circles are two', jvmLinks(jvmTh('A', 'a1', 'b2') + jvmTh('B', 'b2', 'a1') + jvmTh('C', 'c3', 'd4') + jvmTh('D', 'd4', 'c3')), 'A>B|C>D / ');
eq('locks: a chain that ends at a thread waiting for something else is no deadlock', jvmLinks(jvmTh('A', 'a1') + jvmTh('B', 'e5', 'a1')), ' / A>B');
eq('locks: a thread that waits for a deadlocked one is a chain next to it', jvmLinks(jvmTh('X', 'a1') + jvmTh('A', 'a1', 'b2') + jvmTh('B', 'b2', 'a1')), 'B>A / X>B');
eq('locks: the m2ee JSON dump', jvmLinks(JSON.stringify({ A: ['at a.B.c', '- waiting to lock <0xa1>', '- locked <0xb2>'], B: ['at a.B.d', '- waiting to lock <0xb2>', '- locked <0xa1>'] })), 'A>B / ');
eq('locks: a dump without any', jvmLinks(jvmDumpAfter), ' / ');

// A text without threads gets no verdict.
{
  const verdict = text => withFakeDocument({ 'thread-dump-input': text }, el => {
    global.analyzeThreadDump();
    const h = el('thread-dump-result').innerHTML;
    return [/No threads found/, /looks healthy/, /deadlock\(s\)/].map(r => (r.test(h) ? 'y' : 'n')).join('') + (global.jvmReportSection() ? ' report' : '');
  });
  eq('no dump: plain text', verdict('Hello, this is an e-mail.'), 'ynn');
  eq('no dump: a CSV file with quoted rows', verdict('"id","name"\n"1","Order"'), 'ynn');
  eq('no dump: JSON of another kind', ['{"message":"boom"}', '{"ids":[1,2],"notes":["Save (draft) failed"]}', '{}'].map(verdict).join(), 'ynn,ynn,ynn');
  eq('dump: jstack text without blocked threads', verdict('"main" #1 prio=5\n   java.lang.Thread.State: RUNNABLE\n        at a.B.c(B.java:1)\n'), 'nyn report');
  eq('dump: the JSON of the runtime, frames without "at"', verdict('{"main":["java.base@21.0.2/java.lang.Thread.sleep(Native Method)","com.example.Job.run(Job.java:12)"],"Signal Dispatcher":[]}'), 'nyn report');
  eq('dump: a deadlock the JVM reports is never healthy, also with no BLOCKED thread',
    verdict('"A" #1\n   java.lang.Thread.State: WAITING (parking)\n        at a.B.c(B.java:1)\n\nFound 1 deadlock.\n'), 'nny report');
  const compare = (a, b) => withFakeDocument({ 'thread-dump-input': a, 'thread-dump-compare-input': b }, el => { global.jvmCompareDumpsClick(); return el('thread-dump-compare-result').innerHTML; });
  ok('no dump: nothing to compare', /nothing to compare/.test(compare('abc', 'def')) && /nothing to compare/.test(compare(jvmDumpBefore, 'def')));
  ok('dump: two equal dumps still report no changes', /No thread state changes/.test(compare(jvmDumpBefore, jvmDumpBefore)));
}

const jvmChanges = global.jvmCompareDumps(jvmDumpBefore, jvmDumpAfter);
const jvmChangeByName = {};
jvmChanges.forEach(function (c) { jvmChangeByName[c.name] = c; });
eq('dump compare: thread-1 changed RUNNABLE -> BLOCKED', jvmChangeByName['pool-1-thread-1'].from + '->' + jvmChangeByName['pool-1-thread-1'].to, 'java.lang.Thread.State: RUNNABLE->java.lang.Thread.State: BLOCKED (on object monitor)');
eq('dump compare: thread-3 is gone in the second dump', jvmChangeByName['pool-1-thread-3'].to, '(thread gone)');
eq('dump compare: thread-4 is new in the second dump', jvmChangeByName['pool-1-thread-4'].from, '(new thread)');
eq('dump compare: exactly 4 threads changed (1 flipped, 2 flipped, 3 gone, 4 new — total distinct)', jvmChanges.length, 4);

// =========================================================================
// NGINX LOG ANALYZER — unique IPs per endpoint + Worker-based streaming parse (12.8)
// =========================================================================
console.log('\nNginx Log Analyzer');
global.addEventListener = function () {}; // nginx.js registers a popstate handler at module load
require('../public/js/tools/nginx.js');

const nginxSampleRecords = [
  { url: '/api/orders', ip: '203.0.113.5' },
  { url: '/api/orders', ip: '198.51.100.9' },
  { url: '/api/orders', ip: '203.0.113.5' }, // repeat — not double-counted
  { url: '/api/customers', ip: '203.0.113.5' }
];
eq('unique IPs per URL: two different IPs on the same URL count as 2', JSON.stringify(global.nginxUniqueIpsPerUrl(nginxSampleRecords)), '{"/api/orders":2,"/api/customers":1}');
eq('unique IPs per URL: empty record list yields an empty object', JSON.stringify(global.nginxUniqueIpsPerUrl([])), '{}');

eq('hour derivation: nginx access-log timestamp format', global.nginxDeriveHourStr('24/Jul/2026:10:15:23 +0000'), '24/Jul/2026:10');
eq('hour derivation: ISO/Mendix-style timestamp format', global.nginxDeriveHourStr('2026-07-24T10:15:23'), '2026-07-24 10');
eq('hour derivation: unrecognized format falls back to a 13-char slice, not a crash', global.nginxDeriveHourStr('unrecognized-format-string'), 'unrecognized-'.slice(0, 13));

// The default "main" format of Nginx ends with "$http_x_forwarded_for", not with a response time.
const nxMain = function (tail) { return global.nginxParseLine('10.0.0.2 - - [24/Jul/2026:10:15:23 +0000] "GET /api/orders HTTP/1.1" 200 1234 "-" "Mozilla/5.0" ' + tail); };
eq('main format: a forwarded IPv4 address is no response time', nxMain('"203.0.113.5"').time, null);
eq('main format: nor is a forwarded IPv6 address', nxMain('"2001:db8::7"').time, null);
eq('main format: the client is the forwarded address, not the proxy', nxMain('"203.0.113.5"').ip, '203.0.113.5');
eq('main format: of a chain of proxies, the first address', nxMain('"203.0.113.6, 10.0.0.9"').ip, '203.0.113.6');
eq('main format: IPv6 forwarded', nxMain('"2001:db8::7"').ip, '2001:db8::7');
eq('main format: nothing forwarded keeps the address of the line', nxMain('"-"').ip, '10.0.0.2');
eq('$request_time after the user agent is still read', nxMain('0.250').time, 0.25);
eq('quoted too', nxMain('"0.250"').time, 0.25);
eq('the combined format without either is unchanged', JSON.stringify([nxMain('').ip, nxMain('').time, nxMain('').userAgent]), JSON.stringify(['10.0.0.2', null, 'Mozilla/5.0']));
eq('main format with $request_time added: both are read', JSON.stringify([nxMain('"203.0.113.5" 0.250').ip, nxMain('"203.0.113.5" 0.250').time]), JSON.stringify(['203.0.113.5', 0.25]));
eq('...also when nothing was forwarded', nxMain('"-" 0.350').time, 0.35);
eq('...and without quotes around a chain of addresses', nxMain('203.0.113.6, 10.0.0.9 0.250').time, 0.25);
eq('two servers tried: their times are added up', [nxMain('"0.001, 0.250"').time, nxMain('0.001, 0.250').time].map(t => t.toFixed(3)).join(' '), '0.251 0.251');
eq('a number after an unknown field is no response time', nxMain('"gzip" 1.75').time, null);
const nxDirect = function (addr) { return global.nginxParseLine(addr + ' - - [24/Jul/2026:10:15:23 +0000] "GET /wp-login.php HTTP/1.1" 404 12 "-" "curl/8" "8.8.8.8"').ip; };
eq('a public address the server saw itself is not replaced by a claimed one', nxDirect('198.51.100.66'), '198.51.100.66');
eq('...nor is a public IPv6 one', nxDirect('2001:db8::66'), '2001:db8::66');
eq('behind a private proxy the forwarded address is the client', ['10.0.0.2', '172.31.0.4', '192.168.1.1', '100.64.0.1', '127.0.0.1', '::1', 'fd00::1', 'unix:'].map(nxDirect).join(' '), Array(8).fill('8.8.8.8').join(' '));
eq('172.32 and 100.128 are public', [nxDirect('172.32.0.1'), nxDirect('100.128.0.1')].join(' '), '172.32.0.1 100.128.0.1');

ok('worker threshold: matches the 2 MB convention shared with LQE/MFT/WSRE', global.NGINX_WORKER_THRESHOLD === 2 * 1024 * 1024);

// A missing response time is not 0 ms: the combined format logs one only when the
// log format adds $request_time, and a 0 would pull every average down.
eq('parse: the combined format without a response time has none, not 0',
  global.nginxParseLine('203.0.113.5 - - [24/Jul/2026:10:15:23 +0000] "GET /a HTTP/1.1" 200 12 "-" "Mozilla/5.0"').time, null);
eq('parse: with one it is read', global.nginxParseLine('203.0.113.5 - - [24/Jul/2026:10:15:23 +0000] "GET /a HTTP/1.1" 200 12 "-" "Mozilla/5.0" 0.250').time, 0.25);
eq('parse: a key-value line without response_time_in_seconds has none',
  global.nginxParseLine('2026-08-10T00:00:01.000000 [nginx/x]   request="GET /a HTTP/1.1" status="200"').time, null);
eq('parse: a measured 0.000 stays a measurement',
  global.nginxParseLine('2026-08-10T00:00:01.000000 [nginx/x]   request="GET /a HTTP/1.1" status="200" response_time_in_seconds="0.000"').time, 0);

// ── 404 classification (nginxClassifyTraffic) ────────────────────────────────
// Every path below is verbatim from the NewLogs corpus. The rule it encodes:
// a 404 belongs to a SCANNER, to a browser CONVENTION, or to your own APP —
// and only the last is actionable. In 48 499 real 404s the old inline detector
// flagged 2.9%; this classifier attributes ~96% to scanners and leaves 1.6% in
// the app bucket, which is where the four genuinely broken references sat.
const nxClassify = global.nginxClassifyTraffic;
const nx404 = (url, ip, ua) => ({ status: 404, url: url, ip: ip || '10.0.0.1', userAgent: ua || 'Mozilla/5.0' });

// Only 404s are classified — a 200 to the same path is normal traffic.
eq('classify: non-404 requests are ignored',
  nxClassify([{ status: 200, url: '/wp-login.php', ip: '1.2.3.4', userAgent: 'x' }]).total404, 0);
eq('classify: empty input is not an error', nxClassify([]).total404, 0);

// Scanner detection by path — a Mendix app serves no PHP/JSP/ASP/CGI at all,
// which is what makes this signal honest rather than a guess.
const nxScan = nxClassify([
  nx404('/wp-login.php', '9.9.9.1'), nx404('/cgi-bin/login.cgi', '9.9.9.2'),
  nx404('/realms/master/protocol/openid-connect/auth', '9.9.9.3'),
  nx404('/+CSCOT+/translation-table', '9.9.9.4'), nx404('/_ignition/execute-solution', '9.9.9.5'),
  nx404('/.env', '9.9.9.6'), nx404('/nuclei.svg', '9.9.9.7'), nx404('/graphql', '9.9.9.8')
]);
eq('classify: eight distinct real probe shapes all land in the scanner bucket', nxScan.scanner.requests, 8);
eq('classify: ...and none of them leak into the app bucket', nxScan.app.requests, 0);
ok('classify: the PHP reason explains why it is safe to dismiss',
  /serves none/i.test(nxScan.scanner.paths.filter(p => p.path === '/wp-login.php')[0].reason));

// Scanner detection by user agent, whatever the path.
eq('classify: a known scanner user agent is enough on its own',
  nxClassify([nx404('/', '9.9.9.9', 'Mozilla/5.0 (compatible; Nuclei - Open-source project)')]).scanner.requests, 1);

// Browser/OS conventions are their own bucket — neither a fault nor an attack.
const nxConv = nxClassify([
  nx404('/apple-touch-icon.png', '1.1.1.1'), nx404('/apple-touch-icon-precomposed.png', '1.1.1.2'),
  nx404('/favicon.ico', '1.1.1.3'), nx404('/.well-known/assetlinks.json', '1.1.1.4'),
  nx404('/robots.txt', '1.1.1.5')
]);
eq('classify: browser/OS convention requests are neither scanner nor app', nxConv.convention.requests, 5);
eq('classify: ...and they contribute no scanner sources', nxConv.sources.length, 0);

// The app bucket: the honest default when nothing is proven.
const nxApp = nxClassify([
  nx404('/rest/orderservice/v1/leadtime', '2.2.2.1'),
  nx404('/ui/theme/images/logo_red.png', '2.2.2.2'),
  nx404('/fonts/KFOlCnqEu92Fr1MmEU9fABc4EsA.woff2', '2.2.2.3'),
  nx404('/widgets/AutoCompleteForMendix.js.map', '2.2.2.4')
]);
eq('classify: a real broken app reference stays in the app bucket', nxApp.app.requests, 4);
ok('classify: the app reason says it is most likely yours',
  /your own app/i.test(nxApp.app.paths[0].reason), nxApp.app.paths[0].reason);

// The behavioural pass — this is what shrank the app bucket from 45% to 1.6%
// without maintaining an endless blocklist of probe paths.
const nxSweepIp = '7.7.7.7';
const nxSweep = nxClassify([
  nx404('/wp-login.php', nxSweepIp), nx404('/index.php', nxSweepIp), nx404('/admin/index.php', nxSweepIp),
  nx404('/ZXv3sTuY.htm', nxSweepIp)  // random name, matches no pattern — but same sweep
]);
eq('classify: an unrecognised path from a proven scanner IP is attributed to the sweep', nxSweep.app.requests, 0);
ok('classify: ...and the reason says so explicitly',
  /same source as \d+ confirmed probes/.test(nxSweep.scanner.paths.filter(p => p.path === '/ZXv3sTuY.htm')[0].reason));
// The threshold protects a real user whose bookmark went stale.
const nxFewProbes = nxClassify([
  nx404('/wp-login.php', '8.8.8.8'),                 // 1 probe only — below NGINX_PROBE_MIN
  nx404('/my/old/bookmarked/page', '8.8.8.8')
]);
eq('classify: one stray probe does not condemn that IP\'s other 404s', nxFewProbes.app.requests, 1);

// Sources feed the "Scanner sources" table: ranked, with distinct-path breadth,
// and preferring a concrete pattern reason over the derived one.
const nxSrc = nxClassify([
  nx404('/wp-login.php', '5.5.5.5'), nx404('/index.php', '5.5.5.5'), nx404('/admin.php', '5.5.5.5'),
  nx404('/aaa.htm', '5.5.5.5'), nx404('/.env', '6.6.6.6')
]);
eq('classify: scanner sources are ranked by hits', nxSrc.sources[0].ip, '5.5.5.5');
eq('classify: a source reports how many distinct paths it swept', nxSrc.sources[0].distinctPaths, 4);
ok('classify: a source shows a concrete reason, not the derived "same source" text',
  !/^same source as/.test(nxSrc.sources[0].reason), nxSrc.sources[0].reason);

// A query string must not split one path into many rows.
eq('classify: the query string is stripped before grouping',
  nxClassify([nx404('/wp-login.php?a=1', '3.3.3.1'), nx404('/wp-login.php?a=2', '3.3.3.2')]).scanner.paths.length, 1);
// Missing/odd fields must not throw — real logs carry "-" and empty agents.
ok('classify: survives missing url/userAgent fields',
  nxClassify([{ status: 404, ip: '-' }, { status: '404', url: '/x', ip: '-', userAgent: null }]).total404 === 2);

// nginxStreamParseFile is async (it streams a Blob) — chained into the same
// async sequence as the other async suites below so its assertions land
// before the final pass/fail count is printed, not racing it.
async function runNginxAsyncTests() {
  const line1 = '203.0.113.5 - - [24/Jul/2026:10:15:23 +0000] "GET /api/orders HTTP/1.1" 200 1234 "-" "Mozilla/5.0"';
  const line2 = '198.51.100.9 - - [24/Jul/2026:10:16:00 +0000] "GET /api/orders HTTP/1.1" 200 999 "-" "curl/8.0"';
  const blob = new Blob([line1 + '\n' + line2 + '\n']);
  const result = await global.nginxStreamParseFile(blob, false, 'access', global.nginxParseLine, undefined);
  eq('stream parse: both lines parsed into records', result.records.length, 2);
  eq('stream parse: hourStr derived per record', result.records[0].hourStr, '24/Jul/2026:10');
  eq('stream parse: unique IPs on the shared URL', JSON.stringify(global.nginxUniqueIpsPerUrl(result.records)), '{"/api/orders":2}');

  const errBlob = new Blob(['not an nginx line at all\ngarbage\n']);
  const errResult = await global.nginxStreamParseFile(errBlob, false, 'error', global.nginxParseErrorLine, undefined);
  eq('stream parse (error type): unmatched lines are scanned but not matched', errResult.scanned, 2);
  eq('stream parse (error type): first unmatched line kept as the hint sample', errResult.matched, 0);
  ok('stream parse (error type): sample captured for the format-mismatch hint', errResult.sample.length > 0);
}

// =========================================================================
// NGINX (rtr) ↔ APPLICATION LOG TIMELINE CORRELATOR (Fala 25)
// =========================================================================
// log-viewer.js is required here (not elsewhere in this file) purely for
// window.logExtractCorrelations, which nxCorrBuildRuntimeEvents consumes.
console.log('\nNginx ↔ App Log Timeline Correlator');
require('../public/js/tools/log-viewer.js');
require('../public/js/tools/nginx-correlator.js');

// ── nxCorrTsToMs ──
eq('ts→ms: parses microsecond fraction', global.nxCorrTsToMs('2026-08-10T00:00:04.812837'), Date.parse('2026-08-10T00:00:04Z') + 812.837);
eq('ts→ms: parses without a fraction', global.nxCorrTsToMs('2026-08-10T00:00:04'), Date.parse('2026-08-10T00:00:04Z'));
ok('ts→ms: garbage input is NaN, not a crash', isNaN(global.nxCorrTsToMs('not a timestamp')));
ok('ts→ms: empty input is NaN', isNaN(global.nxCorrTsToMs('')));

// ── nxCorrBuildRuntimeEvents ──
// The corpus this shipped against (ten real apps, NewLogs) runs INFO-and-above
// only — never TRACE/DEBUG — so it never emits a [corrId] bracket anywhere.
// These fixtures cover exactly the two sources that therefore matter in
// practice: bare ERROR/WARNING lines, and (separately) corrId groups when a
// richer log does have them.
const nxcBareRecords = [
  { level: 'ERROR', timestamp: '2026-08-11T00:12:31.139200', logNode: 'Connector', message: '404 - file not found for file: wp-login.php' },
  { level: 'INFO', timestamp: '2026-08-11T00:12:31.200000', logNode: 'Core', message: 'Nothing wrong here' },
  { level: 'WARN', timestamp: '2026-08-11T00:12:36.000000', logNode: 'Scheduler', message: 'Queue backing up' }
];
const nxcBareEvents = global.nxCorrBuildRuntimeEvents(nxcBareRecords, []);
eq('runtime events: INFO lines produce no event', nxcBareEvents.length, 2);
ok('runtime events: ERROR line becomes a point event', nxcBareEvents.some(e => e.kind === 'entry' && e.level === 'ERROR' && /wp-login/.test(e.message)));
ok('runtime events: WARN line becomes a point event too', nxcBareEvents.some(e => e.kind === 'entry' && e.level === 'WARN'));

const nxcGroupRecord = [
  { level: 'DEBUG', timestamp: '2026-08-10T00:05:00.000000', logNode: 'MicroflowEngine', message: '[abc123] Starting execution of microflow \'ACT_Order_Create\'' }
];
const nxcFlowGroups = [{ id: 'abc123', flow: 'ACT_Order_Create', nodes: ['MicroflowEngine'], errors: 0, warnings: 0, count: 1, firstMs: 1000, lastMs: 2000 }];
const nxcMixedEvents = global.nxCorrBuildRuntimeEvents(nxcGroupRecord, nxcFlowGroups);
eq('runtime events: a record already inside a corrId group is not also added as a bare point', nxcMixedEvents.length, 1);
eq('runtime events: the group itself becomes one flow event', nxcMixedEvents[0].kind, 'flow');
eq('runtime events: a group with an unparseable span is dropped rather than crashing', global.nxCorrBuildRuntimeEvents([], [{ id: 'x', firstMs: NaN, lastMs: NaN }]).length, 0);

// ── nxCorrelate ──
const nxcRtr = [
  { rawLine: '2026-08-11T00:12:31.142369 [nginx/x]   request="GET /wp-login.php HTTP/1.1" status="404"', status: 404, method: 'GET', url: '/wp-login.php', time: 0.001, ip: '1.2.3.4' },
  { rawLine: '2026-08-11T00:19:36.000000 [nginx/x]   request="GET /far-away HTTP/1.1" status="200"', status: 200, method: 'GET', url: '/far-away', time: 0.001, ip: '1.2.3.4' },
  { rawLine: 'not-a-timestamp', status: 200, method: 'GET', url: '/no-ts', time: 0, ip: '1.2.3.4' }
];
const nxcEvents = [
  { kind: 'entry', ms: global.nxCorrTsToMs('2026-08-11T00:12:31.139200'), msEnd: global.nxCorrTsToMs('2026-08-11T00:12:31.139200'), level: 'ERROR', node: 'Connector', message: '404 - file not found for file: wp-login.php' }
];
const nxcResult = global.nxCorrelate(nxcRtr, nxcEvents, 3000);
eq('correlate: a request with no parseable timestamp is dropped, not matched', nxcResult.requests.length, 2);
eq('correlate: the near-simultaneous request/event pair links', nxcResult.links.length, 1);
eq('correlate: the distant request does not link within a 3s window', nxcResult.links.some(l => global.nxCorrRequestOf(nxcResult, l).url === '/far-away'), false);
ok('correlate: the linked distance matches the real 3.2ms gap seen in the corpus', nxcResult.links[0].distMs > 3 && nxcResult.links[0].distMs < 4, nxcResult.links[0].distMs);
eq('correlate: default window applies when none is given', global.nxCorrelate(nxcRtr, nxcEvents, undefined).windowMs, 3000);
eq('correlate: empty inputs produce empty output, not a crash', global.nxCorrelate([], [], 1000).links.length, 0);
// A link names the request by its index in the records given, not by its place in
// result.requests (filtered and sorted): out of time order the two differ.
const nxcOutOfOrder = [
  { rawLine: '2026-08-11T10:00:09.000000 [nginx/x]   request="GET /late HTTP/1.1" status="500"', status: 500, method: 'GET', url: '/late', time: 0.001, ip: '1.2.3.4' },
  { rawLine: '2026-08-11T10:00:01.000000 [nginx/x]   request="GET /early HTTP/1.1" status="200"', status: 200, method: 'GET', url: '/early', time: 0.001, ip: '1.2.3.4' }
];
const nxcLateEvent = [{ kind: 'entry', ms: global.nxCorrTsToMs('2026-08-11T10:00:09.001000'), msEnd: global.nxCorrTsToMs('2026-08-11T10:00:09.001000'), level: 'ERROR', node: 'Core', message: 'x' }];
const nxcOoo = global.nxCorrelate(nxcOutOfOrder, nxcLateEvent, 10);
eq('correlate: out of time order, the link still names the request that matched', global.nxCorrRequestOf(nxcOoo, nxcOoo.links[0]).url, '/late');
eq('correlate: ...where reading result.requests by that index would show another one', nxcOoo.requests[nxcOoo.links[0].reqIndex].url, '/early');

// ── Real corpus (when present locally) — the pair that led to this design ──
const nxcRtrFile = localAsset(['FilesForTest', 'NewLogs', 'Bridge'], /^rtr_logs_[0-9a-f-]{36}_2026-08-10\.txt$/);
const nxcAppFile = path.join(path.dirname(nxcRtrFile), path.basename(nxcRtrFile).replace(/^rtr_/, ''));
if (fs.existsSync(nxcRtrFile) && fs.existsSync(nxcAppFile)) {
  const nxcRtrText = fs.readFileSync(nxcRtrFile, 'utf8');
  const nxcAppText = fs.readFileSync(nxcAppFile, 'utf8');
  const nxcRealRtr = nxcRtrText.split(/\r?\n/).filter(Boolean).map(global.nginxParseLine).filter(Boolean);
  const nxcRealParsed = global.createMendixLogParser().parse(nxcAppText);
  const nxcRealCorr = global.logExtractCorrelations(nxcRealParsed.records);
  const nxcRealEvents = global.nxCorrBuildRuntimeEvents(nxcRealParsed.records, nxcRealCorr.groups);
  const nxcRealResult = global.nxCorrelate(nxcRealRtr, nxcRealEvents, 3000);
  ok('real corpus: this app log runs INFO-and-above only, so every runtime event is a bare entry, none a corrId flow',
    nxcRealEvents.length > 0 && nxcRealEvents.every(e => e.kind === 'entry'));
  const nxcWpMatches = nxcRealResult.links.filter(l => global.nxCorrRequestOf(nxcRealResult, l).url === '/wp-login.php');
  ok('real corpus: rtr 404s for /wp-login.php pair up with the app log\'s "file not found" ERROR line', nxcWpMatches.length > 0);
  ok('real corpus: the match distance is a few milliseconds, not a coincidence across the window', nxcWpMatches.every(l => l.distMs < 50));
} else {
  console.log('  (skipped: real corpus not present locally — _local_assets/FilesForTest/NewLogs/Bridge)');
}

// =========================================================================
// HASH GENERATOR — BCrypt verification (12.9)
// =========================================================================
// Fixtures generated with the independent `bcryptjs` library (not this app's
// code) so this is a real cross-implementation check, not just "does my
// code agree with itself". A wrong bcrypt verifier would silently tell
// someone their password does or doesn't match — this had to be checked
// against ground truth before it could ship, not just internally consistent.
console.log('\nHash Generator — BCrypt verification');
require('../public/js/tools/hash.js');

const bcryptVectors = [
  ['', '$2b$10$Am9T0RYjCCum4exhX5c5FuqixCKJvcu7IWmUf9akIZdQkru0o70hy'],
  ['a', '$2b$10$Onqr0rfKXmr.FsqSFtnMYeZVzhgVq/Qqi4s8D7pj.lz.6u.YcwD7O'],
  ['abc', '$2b$10$m2OksgQRzhBIBdr.roMH8ed7VhlEp/VFneoV.41B8sQWlC5nTkVIe'],
  ['password123', '$2b$10$QRrKB1oGDD9shEJKfv36ueW/t4DlCkAhzIXl6gAOTffP1Q1r3Z23e'],
  ['MendixCloud!2026', '$2b$10$9piOgBNZys21FOJ7WqvUSO1gqUFThgehontGnjzXkNjCnC2TTkFXS'],
  ['test', '$2b$04$ejKGb8CBDrRVQc6rXaqSoukPi7W54eu8tDOR807wTzBVdfFWNqipO'],
  ['legacyFormat', '$2a$10$yD1XmCr3edRIfSn7LmthgusARh1wT7rBe/5cqvkFJT2QH7NjUXDbK']
];
bcryptVectors.forEach(([pw, hash]) => {
  ok('bcrypt verify: "' + pw + '" matches its known-good hash (' + hash.slice(0, 7) + '…, from an independent implementation)', global.bcryptVerify(pw, hash).match === true);
});
eq('bcrypt verify: wrong password on a real hash reports no match', global.bcryptVerify('wrongpassword', bcryptVectors[3][1]).match, false);
eq('bcrypt verify: cost 12 (slower, still correct)', global.bcryptVerify('test', '$2b$12$y6x9caHz5tu/TfNL9S0pRed4BzBk7CiH6dPCFUx1gihmMHiBZwWj2').match, true);
// A pathologically high cost (2^cost rounds) would freeze the browser rather than
// finish — refuse it with an honest error instead of running the digest.
ok('bcrypt verify: an impractically high cost is refused, not run', !!global.bcryptVerify('x', '$2b$25$' + 'A'.repeat(53)).error);
ok('bcrypt verify: malformed input reports an honest error, not a crash or a false match', !!global.bcryptVerify('x', 'not-a-hash-at-all').error);
eq('bcrypt parse: rejects an out-of-range cost factor', global.bcryptParseHash('$2b$99$' + 'A'.repeat(53)), null);
eq('bcrypt parse: null for empty input', global.bcryptParseHash(''), null);

// =========================================================================
// DEVELOPER STUDIO — auto-reconnect backoff (12.11)
// =========================================================================
console.log('\nDeveloper Studio — reconnect backoff');
require('../public/js/tools/dev-studio.js');

eq('backoff: 1st attempt is 2s (2^1)', global.dsBackoffDelay(1), 2000);
eq('backoff: 2nd attempt is 4s (2^2)', global.dsBackoffDelay(2), 4000);
eq('backoff: 5th attempt is 32s, capped to 30s', global.dsBackoffDelay(5), 30000);
eq('backoff: stays capped at 30s for a long outage (attempt 20)', global.dsBackoffDelay(20), 30000);
ok('backoff: monotonically non-decreasing up to the cap', global.dsBackoffDelay(3) >= global.dsBackoffDelay(2) && global.dsBackoffDelay(2) >= global.dsBackoffDelay(1));

// ── Handover summary (plan 020) — section building, empty checks, caps ──
console.log('\nDeveloper Studio — handover summary');
{
  const summaryBase = {
    mpr: { projectName: 'Shop', counts: { modules: 3 }, modules: [{ name: 'Sales' }, { name: 'Admin', fromMarketplace: true }],
      security: { securityLevel: 'CheckEverything', enableGuestAccess: true, strictMode: false, adminPasswordSet: false,
        passwordPolicy: { minimumLength: 6 }, userRoles: [{ name: 'Boss', manageAllRoles: true }] } },
    dead: { dead: [
      { qualifiedName: 'Sales.Old', objectType: 'MICROFLOW', module: 'Sales', reason: 'no inbound reference' },
      { qualifiedName: 'Sales.ACT_Run', objectType: 'MICROFLOW', module: 'Sales', reason: 'prefix suggests entry point' },
      { qualifiedName: 'Admin.Unused', objectType: 'PAGE', module: 'Admin', reason: 'no inbound reference' }
    ], uncertain: [] },
    int: { failed: 'MPR read error' },
    mod: { cycles: [], blockers: [] }
  };
  const sum = global.dsSummaryBuild(summaryBase, null, 'C:\\p\\Shop');
  const byTitle = t => sum.sections.find(s => s.title.indexOf(t) === 0);
  eq('summary: title names the project', sum.title, 'Model handover summary — Shop');
  const secRows = byTitle('Project security settings').rows;
  ok('summary: weak password policy is marked', secRows.some(r => r[0] === 'Password minimum length' && r[1] === '6 (weak)'));
  ok('summary: a role that manages all roles is listed', secRows.some(r => r[1] === 'Boss'));
  const deadRows = byTitle('Dead code').rows;
  eq('summary: Marketplace dead code is left out', deadRows.length, 2);
  ok('summary: the entry-point prefix is noted', deadRows.some(r => r[1] === 'ACT_Run' && /entry point/.test(r[3])));
  ok('summary: an empty check is named in the note, not printed as a table',
    !byTitle('To verify') && !byTitle('Module dependency cycles') && /Checked, nothing found: to verify, module dependency cycles, inheritance blockers\./.test(sum.note));
  ok('summary: a failed route is reported as not available', /Not available: integrations \(MPR read error\)/.test(sum.note));
  ok('summary: without a Security Matrix the note says how to add it', /generate it on the Security Matrix tab/.test(sum.note));

  const many = Object.assign({}, summaryBase, { dead: { dead: Array.from({ length: 620 }, (_, i) =>
    ({ qualifiedName: 'Sales.F' + i, objectType: 'MICROFLOW', module: 'Sales', reason: 'no inbound reference' })), uncertain: [] } });
  const capped = global.dsSummaryBuild(many, null, 'x').sections.find(s => s.title.indexOf('Dead code') === 0);
  ok('summary: a long section is capped at 500 rows with a note', capped.rows.length === 500 && /first 500 of 620/.test(capped.note));

  const sec = {
    meta: { binaryVersion: '11.12.2' },
    entityRules: [{ role: 'User', qname: 'Sales.Order', create: true, del: true, xpath: '' },
      { role: 'Guest', qname: 'Sales.Lead', create: false, del: false, xpath: '[Public = true()]' }],
    documentRules: [{ type: 'Page', module: 'Sales', name: 'Landing', roles: ['Guest'], anonRoles: ['Guest'] }],
    highlights: { broadWrite: [0], anonEntity: [1], anonDocument: [0] }
  };
  const secSection = global.dsSummaryBuild(summaryBase, sec, 'x').sections.find(s => s.title.indexOf('Security matrix') === 0);
  ok('summary: Security Matrix shortcuts become rows',
    secSection && secSection.rows.length === 3 &&
    secSection.rows[0].join('|') === 'Broad write access|User|Sales.Order|create + delete with no XPath' &&
    secSection.rows[2].join('|') === 'Anonymous document|Guest|Sales.Landing|Page');

  ok('summary: same project — folder', global.dsSummarySameProject('C:\\Apps\\Shop', 'C:\\Apps\\Shop'));
  ok('summary: same project — .mpr inside, any case/slashes', global.dsSummarySameProject('c:/apps/shop/Shop.mpr', 'C:\\Apps\\Shop\\'));
  ok('summary: a sibling folder sharing a prefix is another project', !global.dsSummarySameProject('C:\\Apps\\Shop-copy', 'C:\\Apps\\Shop'));
  ok('summary: no connected project — no matrix', !global.dsSummarySameProject('C:\\Apps\\Shop', null));
}

// =========================================================================
// OPENAPI / SWAGGER IMPORT — spec → a filled-in request
// =========================================================================
console.log('\nOpenAPI import');
require('../public/js/tools/perf-lab-openapi.js');
// Also loaded here: the last assertions in this block check that an imported
// operation actually feeds the Message Factory, which is the whole point of
// emitting {placeholders} in OpenAPI's own syntax.
require('../public/js/tools/perf-lab-messages.js');

const OAS3 = {
  openapi: '3.0.1',
  info: { title: 'Orders API' },
  servers: [{ url: '/rest/orders/v1' }],
  paths: {
    '/orders/{orderId}': {
      parameters: [{ name: 'orderId', in: 'path', required: true, schema: { type: 'integer' } }],
      get: { summary: 'Read one order', operationId: 'getOrder' },
      put: {
        summary: 'Replace an order',
        parameters: [
          { name: 'validate', in: 'query', required: true, schema: { type: 'boolean' } },
          { name: 'dryRun', in: 'query', required: false, schema: { type: 'boolean' } },
          { name: 'X-Correlation-Id', in: 'header', schema: { type: 'string', format: 'uuid' } }
        ],
        requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/Order' } } } }
      }
    }
  },
  components: {
    schemas: {
      Order: {
        type: 'object',
        properties: {
          orderId: { type: 'integer' },
          status: { type: 'string', enum: ['NEW', 'SHIPPED'] },
          placedAt: { type: 'string', format: 'date-time' },
          reference: { type: 'string', example: 'REF-9000' },
          customer: { $ref: '#/components/schemas/Customer' },
          lines: { type: 'array', items: { $ref: '#/components/schemas/Line' } }
        }
      },
      Customer: {
        type: 'object',
        properties: { email: { type: 'string', format: 'email' }, parent: { $ref: '#/components/schemas/Customer' } }
      },
      Line: {
        allOf: [
          { type: 'object', properties: { sku: { type: 'string' } } },
          { type: 'object', properties: { qty: { type: 'integer' } } }
        ]
      }
    }
  }
};

const p3 = global.ploParseSpec(OAS3, 'https://app.mendixcloud.com/rest/orders/v1/openapi.json');
ok('oas3: parsed', p3.ok, p3.error);
eq('oas3: version detected', p3.version, '3');
eq('oas3: title read', p3.title, 'Orders API');
eq('oas3: every method under a path becomes an operation', p3.operations.length, 2);
// A relative server URL is the Mendix default; the host only exists on the URL
// the document itself was fetched from.
eq('oas3: a relative server url resolves against the spec url', p3.baseUrl, 'https://app.mendixcloud.com/rest/orders/v1');

const put = p3.operations.filter(function (o) { return o.method === 'PUT'; })[0];
const req3 = global.ploOperationRequest(p3, put);
eq('oas3: path parameters stay as placeholders',
  req3.url, 'https://app.mendixcloud.com/rest/orders/v1/orders/{orderId}?validate={validate}');
ok('oas3: an optional query parameter is left out', req3.url.indexOf('dryRun') === -1, req3.url);
ok('oas3: a header parameter is pre-filled', /^[0-9a-f-]{36}$/.test(req3.headers['X-Correlation-Id']), req3.headers['X-Correlation-Id']);
eq('oas3: Content-Type comes from the declared media type', req3.headers['Content-Type'], 'application/json');
eq('oas3: sample is JSON', req3.kind, 'json');

const sample3 = JSON.parse(req3.sample);
eq('oas3: $ref resolved into the body', typeof sample3.orderId, 'number');
eq('oas3: an example in the spec wins over a guess', sample3.reference, 'REF-9000');
eq('oas3: an enum uses its first value', sample3.status, 'NEW');
ok('oas3: date-time format produces a date-time', /^\d{4}-\d{2}-\d{2}T/.test(sample3.placedAt), sample3.placedAt);
ok('oas3: email format produces an email', /@/.test(sample3.customer.email), sample3.customer.email);
// The load-bearing one: Customer.parent points at Customer. A naive walk hangs
// the tab; the guard has to stop and emit null.
eq('oas3: a circular $ref terminates instead of hanging', sample3.customer.parent, null);
eq('oas3: allOf merges both branches', typeof sample3.lines[0].sku + '/' + typeof sample3.lines[0].qty, 'string/number');
eq('oas3: an array sample carries two elements', sample3.lines.length, 2);

// A declared enumeration must become an Enum generator holding exactly the
// allowed values — a Mendix enumeration attribute 400s on anything else, and a
// run against the error path looks fast and means nothing.
ok('oas3: enum values are collected as a hint',
  req3.bodyHints.status && req3.bodyHints.status.enumValues.join(',') === 'NEW,SHIPPED',
  JSON.stringify(req3.bodyHints.status));
eq('oas3: a nested field keeps its declared type',
  req3.bodyHints['customer.email'].family, 'text');
eq('oas3: an array element path uses the [] form',
  !!req3.bodyHints['lines[].qty'], true);

// The two waves have to meet: an imported sample must feed the Message Factory.
const bridged = global.plmAnalyze(req3.sample, req3.url, { url: req3.paramFamilies, body: req3.bodyHints });
const bridgedByPath = {};
bridged.fields.forEach(function (f) { bridgedByPath[f.path] = f; });
eq('import: an enum field becomes an Enum generator', bridgedByPath.status.gen, 'Enum');
eq('import: holding exactly the declared values', (bridgedByPath.status.params.values || []).join(','), 'NEW,SHIPPED');
eq('import: a declared boolean query parameter is not read as a date',
  bridgedByPath['url:validate'].family, 'bool');
ok('import feeds the Message Factory', bridged.fields.length > 0 && !bridged.error, bridged.error);
ok('the imported URL placeholders become fields',
  bridged.fields.some(function (f) { return f.path === 'url:orderId'; }) &&
  bridged.fields.some(function (f) { return f.path === 'url:validate'; }),
  bridged.fields.map(function (f) { return f.path; }).join(', '));

const SWAGGER2 = {
  swagger: '2.0',
  info: { title: 'Legacy' },
  host: 'legacy.example.com',
  basePath: '/api',
  schemes: ['https'],
  consumes: ['application/json'],
  paths: {
    '/customers': {
      post: {
        summary: 'Create',
        parameters: [{ name: 'body', in: 'body', schema: { $ref: '#/definitions/Customer' } }]
      }
    }
  },
  definitions: { Customer: { type: 'object', properties: { name: { type: 'string' }, active: { type: 'boolean' } } } }
};

const p2 = global.ploParseSpec(SWAGGER2, '');
ok('swagger2: parsed', p2.ok, p2.error);
eq('swagger2: version detected', p2.version, '2');
eq('swagger2: base url built from scheme, host and basePath', p2.baseUrl, 'https://legacy.example.com/api');
const req2 = global.ploOperationRequest(p2, p2.operations[0]);
eq('swagger2: the body parameter becomes the sample', JSON.parse(req2.sample).active, true);
eq('swagger2: definitions are resolved', typeof JSON.parse(req2.sample).name, 'string');
eq('swagger2: Content-Type comes from consumes', req2.headers['Content-Type'], 'application/json');

// References to parameters, request bodies and paths, OpenAPI 3.1 type lists.
{
  const doc = {
    openapi: '3.1.0', info: { title: 'T' }, servers: [{ url: 'https://api.example.test' }],
    paths: {
      '/items/{id}': {
        parameters: [{ $ref: '#/components/parameters/Id' }],
        post: {
          parameters: [{ $ref: '#/components/parameters/Since' }, { $ref: '#/components/parameters/Tenant' }, { $ref: '#/components/parameters/Gone' }],
          requestBody: { $ref: '#/components/requestBodies/Item' }
        }
      },
      '/alias': { $ref: '#/components/pathItems/Alias' },
      '/lost': { $ref: 'other.json#/paths/lost' }
    },
    components: {
      parameters: {
        Id: { name: 'id', in: 'path', required: true, schema: { type: ['integer', 'null'] } },
        Since: { name: 'since', in: 'query', required: true, schema: { type: 'string', format: 'date-time' } },
        Tenant: { name: 'X-Tenant', in: 'header', schema: { type: 'string', example: 'north' } }
      },
      requestBodies: { Item: { content: { 'application/json': { schema: { $ref: '#/components/schemas/My%20Item' } } } } },
      pathItems: { Alias: { get: { summary: 'Alias' } } },
      schemas: {
        'My Item': {
          type: ['object', 'null'],
          properties: {
            count: { type: ['integer', 'null'] }, ratio: { type: ['null', 'number'] }, on: { type: ['boolean', 'null'] },
            state: { allOf: [{ $ref: '#/components/schemas/State' }] },
            owner: { anyOf: [{ type: 'null' }, { type: 'integer' }] },
            extra: { $ref: '#/components/schemas/Nowhere' }
          }
        },
        State: { type: ['string', 'null'], enum: ['CLOSED', 'OPEN', null] }
      }
    }
  };
  const parsed = global.ploParseSpec(doc, '');
  const post = global.ploOperationRequest(parsed, parsed.operations[0]);
  eq('openapi: a $ref parameter reaches the URL', post.url, 'https://api.example.test/items/{id}?since={since}');
  eq('openapi: a $ref header parameter reaches the headers', post.headers['X-Tenant'], 'north');
  eq('openapi: a $ref path parameter keeps its type', post.paramFamilies.id, 'number');
  eq('openapi: a $ref request body and 3.1 type lists build a typed sample', post.sample && JSON.stringify(JSON.parse(post.sample)),
    '{"count":1,"ratio":1.5,"on":true,"state":"CLOSED","owner":1,"extra":null}');
  eq('openapi: a 3.1 type list keeps the family for the Message Factory', (post.bodyHints.count || {}).family, 'number');
  eq('openapi: null is not offered as an enum value', ((post.bodyHints.state || {}).enumValues || []).join(','), 'CLOSED,OPEN');
  const notes = post.notes.join(' ');
  ok('openapi: references that lead nowhere are named', notes.indexOf('#/components/parameters/Gone') !== -1 && notes.indexOf('#/components/schemas/Nowhere') !== -1, notes);
  ok('openapi: a $ref path becomes an operation', parsed.operations.some(o => o.method === 'GET' && o.path === '/alias'));
  eq('openapi: a $ref path into another document is named', (parsed.missing || []).join(), 'other.json#/paths/lost');
  const since = global.plmAnalyze(post.sample, post.url, { url: post.paramFamilies, body: post.bodyHints });
  const url = global.plmRender(global.plmCompile({ kind: 'json', source: post.sample, fields: since.fields, seed: 1, urlTemplate: post.url }), 0).url;
  ok('openapi: a date-time query parameter is sent as an ISO date-time', /since=\d{4}-\d\d-\d\dT\d\d%3A\d\d%3A\d\dZ$/.test(url), url);
}

// Thirty schemas that all refer to each other: 13 s and 136 MB before the limit.
{
  const schemas = {};
  const names = Array.from({ length: 30 }, (_, i) => 'S' + i);
  names.forEach(n => {
    schemas[n] = { type: 'object', properties: { id: { type: 'integer' }, many: { type: 'array', items: { $ref: '#/components/schemas/S0' } } } };
    names.forEach(m => { schemas[n].properties[m] = { $ref: '#/components/schemas/' + m }; });
  });
  const web = global.ploParseSpec({ openapi: '3.0.1', paths: { '/x': { post: { requestBody: { content: { 'application/json': { schema: { $ref: '#/components/schemas/S0' } } } } } } }, components: { schemas } }, '');
  const t0 = Date.now();
  const req = global.ploOperationRequest(web, web.operations[0]);
  const ms = Date.now() - t0;
  ok('openapi: mutually recursive schemas finish quickly with a small sample', ms < 2000 && req.sample.length < 200000, ms + ' ms, ' + req.sample.length + ' characters');
  eq('openapi: ...every top-level field is still there, down to the last', JSON.parse(req.sample).S29.id, 1);
  ok('openapi: ...and the import says the sample was cut', /deeper than one sample/.test(req.notes.join(' ')), req.notes.join(' '));
}

// Failure modes: say what is wrong, in terms the user can act on.
ok('yaml input is named as yaml, not "invalid json"',
  /YAML/.test(global.ploParseSpec('openapi: 3.0.0\npaths: {}\n', '').error), global.ploParseSpec('openapi: 3.0.0\n', '').error);
ok('an unrelated JSON document is refused', /not an OpenAPI/.test(global.ploParseSpec('{"hello":"world"}', '').error));
ok('a spec without operations says so', /no operations/.test(global.ploParseSpec('{"openapi":"3.0.0","paths":{}}', '').error));
ok('empty input is refused', !global.ploParseSpec('', '').ok);

// =========================================================================
// MESSAGE FACTORY — sample message → varied traffic
// =========================================================================
console.log('\nMessage Factory');
require('../public/js/tools/perf-lab-messages.js');

const PLM_JSON = JSON.stringify({
  orderId: 1000,
  reference: "REF-1",
  customer: { customerId: 77, email: "a@b.com", vip: true },
  currency: "EUR",
  lines: [{ sku: "SKU-1", qty: 2 }, { sku: "SKU-2", qty: 5 }]
}, null, 2);

function plmFieldsByPath(fields) {
  const m = {};
  fields.forEach(function (f) { m[f.path] = f; });
  return m;
}
function plmSetGen(fields, path, gen, params) {
  const f = plmFieldsByPath(fields)[path];
  if (f) { f.gen = gen; f.params = params || global.dfgDefaults(gen); }
  return f;
}
function plmAllConstant(fields) {
  fields.forEach(function (f) { f.constant = true; });
  return fields;
}

// ── analysis ────────────────────────────────────────────────────────────────
const aJson = global.plmAnalyze(PLM_JSON, '');
eq('json: detected as JSON', aJson.kind, 'json');
ok('json: leaf paths collected', !!plmFieldsByPath(aJson.fields)['customer.email']);
// One config row drives every element of an array — otherwise a 30-line order
// would demand 30 identical rows in the UI.
ok('json: array elements collapse to one row', !!plmFieldsByPath(aJson.fields)['lines[].sku']);
eq('json: that row reports both occurrences', plmFieldsByPath(aJson.fields)['lines[].sku'].occurrences, 2);
eq('json: a number sample is a number family', plmFieldsByPath(aJson.fields)['orderId'].family, 'number');
eq('json: a boolean sample is a bool family', plmFieldsByPath(aJson.fields)['customer.vip'].family, 'bool');
eq('json: the name drives the generator', plmFieldsByPath(aJson.fields)['customer.email'].gen, 'Email');

// ── JSON rendering ──────────────────────────────────────────────────────────
const cJson = global.plmCompile({ kind: 'json', source: PLM_JSON, fields: aJson.fields, seed: 42 });
const m0 = JSON.parse(global.plmRender(cJson, 0).body);
const m1 = JSON.parse(global.plmRender(cJson, 1).body);
ok('json: two requests get two different messages', JSON.stringify(m0) !== JSON.stringify(m1));
ok('json: emails look like emails', /@/.test(m0.customer.email));
// Decision 2: the sample's type is the contract. "REF-1" was a string, so its
// replacement is a string even when a numeric generator produced it.
eq('json: a number stays a number', typeof m0.orderId, 'number');
eq('json: a string stays a string', typeof m0.reference, 'string');
eq('json: a boolean stays a boolean', typeof m0.customer.vip, 'boolean');
plmSetGen(aJson.fields, 'reference', 'Number');
const cCoerce = global.plmCompile({ kind: 'json', source: PLM_JSON, fields: aJson.fields, seed: 42 });
eq('json: a Number generator on a string field still writes a string',
  typeof JSON.parse(global.plmRender(cCoerce, 0).body).reference, 'string');

// Decision 3: config per path, values per slot.
const rendered = JSON.parse(global.plmRender(cJson, 5).body);
ok('json: repeated array elements get different values',
  rendered.lines[0].sku !== rendered.lines[1].sku, JSON.stringify(rendered.lines));

// Constants survive untouched — keys and type discriminators must not drift.
const constFields = JSON.parse(JSON.stringify(aJson.fields));
plmFieldsByPath(constFields)['currency'].constant = true;
const cConst = global.plmCompile({ kind: 'json', source: PLM_JSON, fields: constFields, seed: 7 });
eq('json: a constant field keeps the sample value', JSON.parse(global.plmRender(cConst, 3).body).currency, 'EUR');

// Seeded reproducibility, and independence from neighbouring requests.
const cSeedA = global.plmCompile({ kind: 'json', source: PLM_JSON, fields: aJson.fields, seed: 99 });
const cSeedB = global.plmCompile({ kind: 'json', source: PLM_JSON, fields: aJson.fields, seed: 99 });
eq('json: same seed and index produce the same bytes',
  global.plmRender(cSeedA, 12).body, global.plmRender(cSeedB, 12).body);
ok('json: a different seed produces different bytes',
  global.plmRender(cSeedA, 12).body !== global.plmRender(global.plmCompile({ kind: 'json', source: PLM_JSON, fields: aJson.fields, seed: 100 }), 12).body);

// ── correlation ─────────────────────────────────────────────────────────────
const corrSource = JSON.stringify({ header: { customerId: 1 }, lines: [{ customerId: 9 }, { customerId: 9 }] });
const corr = global.plmAnalyze(corrSource, '');
plmSetGen(corr.fields, 'header.customerId', 'Sequence', { start: 500, step: 1 });
plmSetGen(corr.fields, 'lines[].customerId', global.PLM_SAME_AS, { ref: 'header.customerId' });
const cCorr = global.plmCompile({ kind: 'json', source: corrSource, fields: corr.fields, seed: 3 });
const corrMsg = JSON.parse(global.plmRender(cCorr, 0).body);
eq('correlation: a line copies the header value', corrMsg.lines[0].customerId, corrMsg.header.customerId);
eq('correlation: every occurrence copies it', corrMsg.lines[1].customerId, corrMsg.header.customerId);

// A reference pointing at a field that comes later must still resolve — the
// user should not have to think about document order.
const fwdSource = JSON.stringify({ a: 1, b: 2 });
const fwd = global.plmAnalyze(fwdSource, '');
plmSetGen(fwd.fields, 'a', global.PLM_SAME_AS, { ref: 'b' });
plmSetGen(fwd.fields, 'b', 'Sequence', { start: 10, step: 1 });
const fwdMsg = JSON.parse(global.plmRender(global.plmCompile({ kind: 'json', source: fwdSource, fields: fwd.fields, seed: 1 }), 0).body);
eq('correlation: a forward reference resolves too', fwdMsg.a, fwdMsg.b);

// ── XML ─────────────────────────────────────────────────────────────────────
const PLM_XML = '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">\n' +
  '  <!-- keep me -->\n' +
  '  <soap:Body>\n' +
  '    <Order id="A-1" priority="high">\n' +
  '      <Customer><Email>a@b.com</Email><City>Warsaw</City></Customer>\n' +
  '      <Note><![CDATA[ raw <not> parsed ]]></Note>\n' +
  '      <Line sku="S-1"/>\n' +
  '      <Line sku="S-2"/>\n' +
  '    </Order>\n' +
  '  </soap:Body>\n' +
  '</soap:Envelope>';

const aXml = global.plmAnalyze(PLM_XML, '');
eq('xml: detected as XML', aXml.kind, 'xml');
const xf = plmFieldsByPath(aXml.fields);
ok('xml: element text becomes a field', !!xf['/soap:Envelope/soap:Body/Order/Customer/Email']);
ok('xml: attributes become fields', !!xf['/soap:Envelope/soap:Body/Order/@id']);
ok('xml: a self-closing element\'s attribute is found', !!xf['/soap:Envelope/soap:Body/Order/Line/@sku']);
eq('xml: repeated elements share one config row', xf['/soap:Envelope/soap:Body/Order/Line/@sku'].occurrences, 2);
ok('xml: the name still drives the generator', xf['/soap:Envelope/soap:Body/Order/Customer/Email'].gen === 'Email');

// The load-bearing guarantee: with nothing varying, the output is the input.
// If this ever fails, the tool is corrupting messages that used to work.
const cXmlConst = global.plmCompile({ kind: 'xml', source: PLM_XML, fields: plmAllConstant(JSON.parse(JSON.stringify(aXml.fields))), seed: 1 });
eq('xml: all-constant render is byte-identical to the sample', global.plmRender(cXmlConst, 0).body, PLM_XML);

const cXml = global.plmCompile({ kind: 'xml', source: PLM_XML, fields: aXml.fields, seed: 5 });
const xOut = global.plmRender(cXml, 0).body;
ok('xml: the prologue survives', xOut.indexOf('<?xml version="1.0" encoding="UTF-8"?>') === 0);
ok('xml: comments survive', xOut.indexOf('<!-- keep me -->') !== -1);
ok('xml: CDATA is left alone', xOut.indexOf('<![CDATA[ raw <not> parsed ]]>') !== -1);
ok('xml: namespace prefixes survive', xOut.indexOf('<soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/">') !== -1);
ok('xml: the self-closing form survives', /<Line sku="[^"]*"\/>/.test(xOut));
ok('xml: values actually changed', xOut.indexOf('a@b.com') === -1);
const skus = xOut.match(/<Line sku="([^"]*)"\/>/g);
ok('xml: two Line elements get two different values', skus && skus[0] !== skus[1], String(skus));

// A generated value carrying markup must not be able to break the document.
const ampFields = JSON.parse(JSON.stringify(aXml.fields));
plmSetGen(ampFields, '/soap:Envelope/soap:Body/Order/Customer/City', 'Constant', { value: 'Ben & <Jerry>' });
const ampOut = global.plmRender(global.plmCompile({ kind: 'xml', source: PLM_XML, fields: ampFields, seed: 1 }), 0).body;
ok('xml: generated markup is escaped, not injected', ampOut.indexOf('Ben &amp; &lt;Jerry&gt;') !== -1);

// A kept value is sent as written, whatever JSON.parse or an escape would make of it.
{
  const keepAll = (source) => {
    const a = global.plmAnalyze(source, '');
    return global.plmRender(global.plmCompile({ kind: a.kind, source: source, fields: plmAllConstant(a.fields), seed: 1 }), 0).body;
  };
  const keepJson = '{"id":17732923532771331,"price":1.10,"big":1e400,"text":"a\\/b \\u0142","10":1,"2":[null,true,-0],"e":{},"l":[]}';
  eq('keep: JSON numbers, escapes and key order come out as written', keepAll(keepJson), keepJson);
  eq('keep: the layout of the JSON sample is not sent', keepAll('{\n  "a": "x, y: {z}",\n  "b": [ 1, 2 ]\n}'), '{"a":"x, y: {z}","b":[1,2]}');
  const keepXml = '<a t="1 &lt; 2 &#x142;" q=\'say "hi"\'><b>Ben &amp; Jerry</b><c>5 > 4</c></a>';
  eq('keep: XML entities come out as written', keepAll(keepXml), keepXml);
  eq('keep: the table shows a long id with all its digits', String(global.plmAnalyze('{"id":17732923532771331}', '').fields[0].sample), '17732923532771331');

  const mixed = global.plmAnalyze('{"id":17732923532771331,"note":"x"}', '');
  mixed.fields[0].constant = true;
  const out = global.plmRender(global.plmCompile({ kind: 'json', source: '{"id":17732923532771331,"note":"x"}', fields: mixed.fields, seed: 1 }), 0).body;
  ok('keep: a kept id stays exact next to a generated field', out.indexOf('{"id":17732923532771331,"note":"') === 0 && out.indexOf('"x"') === -1, out);

  const same = global.plmAnalyze('<a><b>Ben &amp; Jerry</b></a>', '');
  plmSetGen(same.fields, '/a/b', global.PLM_SAME_AS, { ref: '' });
  eq('same as: with no field picked the sample is sent as written',
    global.plmRender(global.plmCompile({ kind: 'xml', source: '<a><b>Ben &amp; Jerry</b></a>', fields: same.fields, seed: 1 }), 0).body, '<a><b>Ben &amp; Jerry</b></a>');
}

// A generated date has the form of the date in the sample.
{
  const dates = [
    ['2025-01-30', /^\d{4}-\d\d-\d\d$/],
    ['2025-01-30T10:15:00Z', /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/],
    ['2025-01-30T10:15:00.123+02:00', /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}\+02:00$/],
    ['2025-01-30T10:15', /^\d{4}-\d\d-\d\dT\d\d:\d\d$/],
    ['2025-01-30 10:15:00', /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/]
  ];
  dates.forEach(([sample, form]) => {
    const source = JSON.stringify({ at: sample });
    const a = global.plmAnalyze(source, '');
    const v = JSON.parse(global.plmRender(global.plmCompile({ kind: 'json', source: source, fields: a.fields, seed: 4 }), 0).body).at;
    ok('date: a generated value keeps the form of ' + sample, a.fields[0].gen === 'Date' && form.test(v) && v !== sample && !isNaN(Date.parse(v)), v);
  });
  const x = global.plmAnalyze('<o day="2025-01-30"/>', '');
  const xv = global.plmRender(global.plmCompile({ kind: 'xml', source: '<o day="2025-01-30"/>', fields: x.fields, seed: 4 }), 0).body;
  ok('date: the same in XML', /^<o day="\d{4}-\d\d-\d\d"\/>$/.test(xv), xv);
}

// ── URL templating ──────────────────────────────────────────────────────────
const aUrl = global.plmAnalyze('', '/rest/orders/{orderId}?since={fromDate}');
const uf = plmFieldsByPath(aUrl.fields);
ok('url: placeholders become fields', !!uf['url:orderId'] && !!uf['url:fromDate']);
eq('url: an id placeholder is treated as numeric', uf['url:orderId'].family, 'number');
// Whole words, not substrings: `validate` ends in the letters "date" and is
// usually a flag; `paid` ends in "id" and is not a key. Matching on substrings
// put a timestamp into a boolean query parameter and 400'd every request.
eq('url: "validate" is not a date', global.plmAnalyze('', '/x?v={validate}').fields[0].family, 'text');
eq('url: "paid" is not an id', global.plmAnalyze('', '/x?p={paid}').fields[0].family, 'text');
eq('url: "orderDate" still is a date', global.plmAnalyze('', '/x?d={orderDate}').fields[0].family, 'date');
eq('url: "customer_id" still is a number', global.plmAnalyze('', '/x?c={customer_id}').fields[0].family, 'number');
// A declared type from an API spec always wins over any name rule.
eq('url: a spec-declared type beats the name',
  global.plmAnalyze('', '/x?d={orderDate}', { url: { orderDate: 'number' } }).fields[0].family, 'number');
eq('url: a date placeholder is treated as a date', uf['url:fromDate'].family, 'date');
// Left on the inferred defaults on purpose: a numeric-looking path parameter
// has to produce a number without the user touching anything, or every request
// 404s on a path segment full of words.
const cUrl = global.plmCompile({ kind: 'text', source: '', fields: aUrl.fields, seed: 1, urlTemplate: '/rest/orders/{orderId}?since={fromDate}' });
const u0 = global.plmRender(cUrl, 0).url;
const u1 = global.plmRender(cUrl, 1).url;
ok('url: the placeholder is substituted with a number by default', u0.indexOf('{orderId}') === -1 && /\/rest\/orders\/\d+\?/.test(u0), u0);
ok('url: consecutive requests hit different resources', u0 !== u1, u0 + ' vs ' + u1);
const cUrlEnc = global.plmCompile({ kind: 'text', source: '', fields: [{ path: 'url:q', name: 'q', gen: 'Constant', params: { value: 'a b&c' }, origin: 'url' }], seed: 1, urlTemplate: '/search?q={q}' });
eq('url: values are percent-encoded', global.plmRender(cUrlEnc, 0).url, '/search?q=a%20b%26c');

// A placeholder and a body field routinely share a name. They must stay two
// independent rows, or configuring one silently retunes the other.
const clashSource = JSON.stringify({ orderId: 1 });
const clash = global.plmAnalyze(clashSource, '/orders/{orderId}');
eq('url: a placeholder sharing a body field name stays separate', clash.fields.length, 2);
plmSetGen(clash.fields, 'url:orderId', 'Constant', { value: '777' });
plmSetGen(clash.fields, 'orderId', 'Constant', { value: '42' });
const clashOut = global.plmRender(global.plmCompile({ kind: 'json', source: clashSource, fields: clash.fields, seed: 1, urlTemplate: '/orders/{orderId}' }), 0);
eq('url: the placeholder uses its own generator', clashOut.url, '/orders/777');
// 42 and not "42": the body sample was a number, and the sample's type wins.
eq('url: the body field keeps its own', JSON.parse(clashOut.body).orderId, 42);

// ── failure modes ───────────────────────────────────────────────────────────
const bad = global.plmAnalyze('{ not json', '');
ok('broken JSON is reported, not thrown', bad.error.indexOf('Not valid JSON') === 0, bad.error);
const cBad = global.plmCompile({ kind: 'json', source: '{ not json', fields: [], seed: 1 });
eq('a sample that cannot be parsed is still sent as pasted', global.plmRender(cBad, 0).body, '{ not json');
eq('content type follows the sample kind', global.plmContentType('xml'), 'application/xml');

// =========================================================================
// PERF LAB — load test session engine (histogram + target gate)
// =========================================================================
console.log('\nPerf Lab — session engine');
const perfSession = require('../server/perf-session.js');

// The histogram is what makes an unbounded run possible, so its bin math has to
// be exact: a value must land in the bin whose range contains it, at every
// resolution change.
function inBin(ms) {
  const r = perfSession.histRange(perfSession.histIndex(ms));
  return ms >= r[0] && ms < r[1];
}
ok('hist: 0 ms lands in its own bin', inBin(0));
ok('hist: 42 ms lands in a 1 ms bin', inBin(42));
ok('hist: 99 ms is still 1 ms resolution', inBin(99));
ok('hist: 100 ms crosses into the 5 ms bins', inBin(100) && perfSession.histRange(perfSession.histIndex(100))[1] === 105);
ok('hist: 999 ms is the last 5 ms bin', inBin(999));
ok('hist: 1000 ms crosses into the 50 ms bins', inBin(1000) && perfSession.histRange(perfSession.histIndex(1000))[1] === 1050);
ok('hist: 9999 ms is the last 50 ms bin', inBin(9999));
eq('hist: 300 s and beyond share the overflow bin', perfSession.histIndex(300000), perfSession.histIndex(900000));
[9999, 10001, 25000, 59999, 60000, 120000, 299999].forEach(ms => ok('hist: ' + ms + ' ms lands in its own bin', inBin(ms)));
ok('hist: 10 001 ms is no longer the overflow bin', perfSession.histIndex(10001) !== perfSession.histIndex(300000));
{
  const hh = new Array(611).fill(0);
  for (let i = 0; i < 100; i++) hh[perfSession.histIndex(25000)]++;
  const r = perfSession.histRange(perfSession.histIndex(25000));
  const p99 = perfSession.histPercentile(hh, 100, 99);
  ok('hist: p99 of 25 000 ms samples sits in their bin', p99 >= r[0] && p99 <= r[1], String(p99));
  hh.fill(0); hh[perfSession.histIndex(300000)] = 10;
  eq('hist: a percentile in the overflow bin is its lower bound', perfSession.histPercentile(hh, 10, 99), 300000);
}

// A percentile must fall inside the bin the measurement fell in — that is the
// accuracy the UI promises ("± one bin width"), not a vaguer claim.
const h = new Array(461).fill(0);
for (let i = 1; i <= 100; i++) h[perfSession.histIndex(i)]++;   // 1..100 ms, one each
ok('hist: p50 of 1..100 ms sits within a bin of 50 ms', Math.abs(perfSession.histPercentile(h, 100, 50) - 50) <= 1);
ok('hist: p95 of 1..100 ms sits within a bin of 95 ms', Math.abs(perfSession.histPercentile(h, 100, 95) - 95) <= 1);
ok('hist: p99 of 1..100 ms sits within a bin of 99 ms', Math.abs(perfSession.histPercentile(h, 100, 99) - 99) <= 1);
eq('hist: percentile of an empty run is 0, not NaN', perfSession.histPercentile(new Array(611).fill(0), 0, 95), 0);

// The gate deciding whether a target needs explicit authorization. A false
// "private" verdict here silently lifts the external thread cap.
ok('target gate: localhost is local', perfSession.isPrivateOrLocalHost('localhost'));
ok('target gate: 127.0.0.1 is local', perfSession.isPrivateOrLocalHost('127.0.0.1'));
ok('target gate: ::1 is local', perfSession.isPrivateOrLocalHost('::1'));
ok('target gate: 10.x is private', perfSession.isPrivateOrLocalHost('10.20.30.40'));
ok('target gate: 192.168.x is private', perfSession.isPrivateOrLocalHost('192.168.1.50'));
ok('target gate: 172.16.x is private', perfSession.isPrivateOrLocalHost('172.16.0.9'));
ok('target gate: 172.32.x is NOT private (outside the /12)', !perfSession.isPrivateOrLocalHost('172.32.0.9'));
ok('target gate: a Mendix Cloud host is external', !perfSession.isPrivateOrLocalHost('myapp.mendixcloud.com'));
ok('target gate: 10.evil.com is external, not private (prefix match would be wrong)', !perfSession.isPrivateOrLocalHost('10.evil.com'));
// Only this machine runs without confirmation (review BUG-11): a private
// address is still somebody's server.
ok('target gate: 127.0.0.1 is loopback', perfSession.isLoopbackHost('127.0.0.1'));
ok('target gate: localhost and [::1] are loopback', perfSession.isLoopbackHost('localhost') && perfSession.isLoopbackHost('[::1]'));
ok('target gate: 10.x is NOT loopback', !perfSession.isLoopbackHost('10.20.30.40'));
ok('target gate: 127.evil.com is NOT loopback', !perfSession.isLoopbackHost('127.evil.com'));
(function () {
  let err = null;
  try { perfSession.startSession({ url: 'http://10.20.30.40:8080/rest/x', method: 'GET', concurrency: 1, count: 1 }); }
  catch (e) { err = e; }
  eq('target gate: an unconfirmed run against 10.x is refused with 403', err && err.statusCode, 403);
  ok('...and the refusal says the host is on your network', !!err && /on your network/.test(err.message), err && err.message);
})();
ok('target gate: 172.320.0.1 is not a valid address, so not private', !perfSession.isPrivateOrLocalHost('172.320.0.1'));
ok('target gate: a single-label intranet host counts as local', perfSession.isPrivateOrLocalHost('mxapp-test'));
ok('target gate: a .local host counts as local', perfSession.isPrivateOrLocalHost('mendix-dev.local'));

// =========================================================================
// REST LOAD TESTER — AUTHENTICATION (wave 4)
// =========================================================================
// A published Mendix REST service is protected by a user role, so nearly every
// real run needs credentials. The header is built in ONE pure place and handed
// to whichever engine runs — the browser and the Bridge must send the same
// bytes, or "works in the browser, 401 on the Bridge" becomes a bug hunt.
console.log('\nREST Load Tester — auth header');

eq('auth: none produces no header', global.plAuthHeader({ type: 'none' }).value, null);
eq('auth: no config at all produces no header', global.plAuthHeader(null).value, null);

const basic = global.plAuthHeader({ type: 'basic', username: 'MxAdmin', password: 'secret' });
eq('auth: basic is RFC 7617 base64 of user:pass', basic.value, 'Basic TXhBZG1pbjpzZWNyZXQ=');
eq('auth: a valid basic header reports no error', basic.error, '');

// btoa() throws on anything outside Latin-1, so a Polish password would break
// the run in the browser engine while working on the Bridge. Encoding UTF-8
// bytes first is the fix — and Mendix hashes the UTF-8 bytes too.
eq('auth: a non-ASCII password is encoded as UTF-8, not rejected',
  global.plAuthHeader({ type: 'basic', username: 'jan', password: 'zażółć' }).value,
  'Basic amFuOnphxbzDs8WCxIc=');
eq('auth: a non-ASCII username survives the same way',
  global.plAuthHeader({ type: 'basic', username: 'żółw', password: 'x' }).value,
  'Basic xbzDs8WCdzp4');

// Base64 padding depends on the byte count, so all three residues have to be
// right — a wrong pad character is an invalid header the target rejects.
eq('auth: 3-byte credentials need no padding', global.plAuthHeader({ type: 'basic', username: 'a', password: 'b' }).value, 'Basic YTpi');
eq('auth: 4-byte credentials pad with ==', global.plAuthHeader({ type: 'basic', username: 'ab', password: 'c' }).value, 'Basic YWI6Yw==');
eq('auth: 5-byte credentials pad with =', global.plAuthHeader({ type: 'basic', username: 'abc', password: 'd' }).value, 'Basic YWJjOmQ=');

// An API key is routinely used as the username with an empty password, so only
// a completely empty pair is an error.
ok('auth: a username with an empty password is allowed', !!global.plAuthHeader({ type: 'basic', username: 'apikey', password: '' }).value);
ok('auth: an empty basic pair is refused instead of sending "Basic Og=="', !global.plAuthHeader({ type: 'basic', username: '', password: '' }).value);
ok('auth: the empty pair says what is missing', /username/i.test(global.plAuthHeader({ type: 'basic', username: '', password: '' }).error));
// RFC 7617 splits on the FIRST colon, so a colon in the username silently
// hands part of it to the password field.
ok('auth: a colon in the username is refused, not silently mangled', /colon/i.test(global.plAuthHeader({ type: 'basic', username: 'a:b', password: 'c' }).error));

eq('auth: bearer prefixes the token', global.plAuthHeader({ type: 'bearer', token: 'eyJhbG' }).value, 'Bearer eyJhbG');
// Copying "Bearer eyJ…" straight out of Postman or the docs is the norm.
eq('auth: a token pasted with its prefix is not doubled', global.plAuthHeader({ type: 'bearer', token: 'Bearer eyJhbG' }).value, 'Bearer eyJhbG');
eq('auth: the prefix check is case-insensitive', global.plAuthHeader({ type: 'bearer', token: 'bearer eyJhbG' }).value, 'Bearer eyJhbG');
eq('auth: surrounding whitespace is trimmed', global.plAuthHeader({ type: 'bearer', token: '  eyJhbG \n' }).value, 'Bearer eyJhbG');
ok('auth: an empty bearer token is refused', /token/i.test(global.plAuthHeader({ type: 'bearer', token: '   ' }).error));
// A JWT copied out of a wrapped terminal carries newlines; a header value with
// a CR/LF in it is header injection, and fetch() throws on it anyway.
ok('auth: a token containing a line break is refused', /line break|newline/i.test(global.plAuthHeader({ type: 'bearer', token: 'eyJ\r\nabc' }).error));
ok('auth: a password containing a line break is refused', /line break|newline/i.test(global.plAuthHeader({ type: 'basic', username: 'a', password: 'b\nc' }).error));

// The Authorization header the auth control builds has to win over one typed
// into the Headers box — including a differently-cased key, which would
// otherwise travel as a second, contradictory header.
const merged = global.plApplyAuth({ 'Content-Type': 'application/json', 'authorization': 'Basic old' }, 'Basic new');
eq('auth: merging replaces a differently-cased Authorization key', Object.keys(merged.headers).filter(k => /^authorization$/i.test(k)).length, 1);
eq('auth: the merged value is the one the auth control built', merged.headers.Authorization || merged.headers.authorization, 'Basic new');
ok('auth: merging reports that it replaced a typed header', merged.replaced);
eq('auth: unrelated headers survive the merge', merged.headers['Content-Type'], 'application/json');
ok('auth: nothing to apply leaves the headers untouched', !global.plApplyAuth({ 'X-A': '1' }, null).replaced);

// =========================================================================
// REST LOAD TESTER — RUN SUMMARY (wave 4)
// =========================================================================
// The charts show what happened; the summary says it in words you can paste
// into a ticket. Everything it states has to come from the run — a summary
// that rounds a bad run into a good sentence is worse than no summary.
console.log('\nREST Load Tester — run summary');

function plBucket(sec, n, errs, avg, max, threads) {
  return { sec, n, errs, avg, max, threads };
}

const vmClean = {
  sent: 300, completed: 300, errors: 0, min: 10, max: 90, avg: 42.5,
  p50: 40, p95: 80, p99: 88, rps: 60, elapsedMs: 5000, exact: true,
  statusCounts: { '200': 300 },
  buckets: [plBucket(0, 60, 0, 42, 90, 5), plBucket(1, 60, 0, 42, 88, 5), plBucket(2, 60, 0, 43, 85, 5), plBucket(3, 60, 0, 42, 80, 5), plBucket(4, 60, 0, 43, 82, 5)]
};
const sClean = global.plSummarize(vmClean, { method: 'GET', url: 'http://localhost:8080/rest/orders', mode: 'count', engine: 'server', running: false });

ok('summary: the headline counts the requests', /300 requests/.test(sClean.headline), sClean.headline);
ok('summary: the headline carries the duration', /5\.0 s/.test(sClean.headline), sClean.headline);
ok('summary: the headline carries throughput', /60(\.0)? req\/s/.test(sClean.headline), sClean.headline);
ok('summary: a clean run says so instead of "0.0% errors"', /no errors/i.test(sClean.headline), sClean.headline);
eq('summary: one status is one row', sClean.statuses.length, 1);
eq('summary: the status row carries its share', sClean.statuses[0].pct, 100);
ok('summary: a 200 is not marked as a failure', !sClean.statuses[0].failed);
// Data-driven: one thread level is not a comparison, so there is no table.
eq('summary: a constant-thread run produces no thread-level table', sClean.levels.length, 0);
ok('summary: an exact-percentile run carries no approximation note', !sClean.notes.some(n => /bin width/.test(n)));

// A run whose responses were all rejections measured the rejection path. The
// latency numbers are real but they are not the endpoint's work — with auth
// now one click away, this is the most common way to misread a green-looking run.
const vm401 = {
  sent: 100, completed: 100, errors: 100, min: 2, max: 9, avg: 4, p50: 4, p95: 8, p99: 9,
  rps: 200, elapsedMs: 500, exact: false, statusCounts: { '401': 100 },
  buckets: [plBucket(0, 100, 100, 4, 9, 5)]
};
const s401 = global.plSummarize(vm401, { method: 'GET', url: 'https://app.mendixcloud.com/rest/x', mode: 'count', engine: 'server', running: false });
ok('summary: a 401 status is counted as a failure', s401.statuses[0].failed);
ok('summary: an all-rejected run says the run measured the rejection',
  s401.notes.some(n => /401/.test(n) && /not the endpoint|rejection/i.test(n)), JSON.stringify(s401.notes));
ok('summary: the histogram engine discloses the percentile bin width', s401.notes.some(n => /bin width/.test(n)));

// The payoff of the live thread slider: buckets already carry the thread count,
// so throughput and latency per level fall out of them.
const vmRamp = {
  sent: 900, completed: 900, errors: 0, min: 10, max: 400, avg: 100,
  p50: 80, p95: 300, p99: 390, rps: 90, elapsedMs: 10000, exact: false,
  statusCounts: { '200': 900 },
  buckets: [
    plBucket(0, 50, 0, 40, 60, 5), plBucket(1, 50, 0, 40, 62, 5), plBucket(2, 50, 0, 41, 61, 5),
    plBucket(3, 80, 0, 90, 200, 20),                        // transition second: both levels
    plBucket(4, 100, 0, 160, 380, 20), plBucket(5, 100, 0, 165, 400, 20), plBucket(6, 100, 0, 158, 390, 20)
  ]
};
const sRamp = global.plSummarize(vmRamp, { method: 'POST', url: 'http://localhost:8080/rest/orders', mode: 'continuous', engine: 'server', running: false });
eq('summary: two thread levels produce two rows', sRamp.levels.length, 2);
eq('summary: levels are ordered by thread count', sRamp.levels[0].threads, 5);
// The second the slider moved carries traffic from both levels, so counting it
// in either one invents throughput that never happened at that level.
eq('summary: the transition second is excluded from the level below', sRamp.levels[0].seconds, 3);
eq('summary: the transition second is excluded from the level above', sRamp.levels[1].seconds, 3);
eq('summary: level throughput is requests per counted second', sRamp.levels[0].rps, 50);
eq('summary: level latency is weighted by the requests in each second', sRamp.levels[1].avgMs, 161);
eq('summary: level max latency is the worst second in the level', sRamp.levels[1].maxMs, 400);
// Four times the threads bought twice the throughput at four times the latency:
// that is the knee, and it is a fact about the buckets, not advice.
ok('summary: a knee is reported when threads stopped buying throughput',
  sRamp.notes.some(n => /req\/s/.test(n) && /threads/.test(n) && /latency/i.test(n)), JSON.stringify(sRamp.notes));

// A level with a single counted second is a sample of one — reporting it as a
// throughput measurement would put a number next to noise.
const vmBlip = {
  sent: 200, completed: 200, errors: 0, min: 10, max: 100, avg: 50, p50: 50, p95: 90, p99: 99,
  rps: 50, elapsedMs: 4000, exact: false, statusCounts: { '200': 200 },
  buckets: [plBucket(0, 50, 0, 50, 90, 5), plBucket(1, 50, 0, 50, 90, 5), plBucket(2, 50, 0, 55, 95, 9), plBucket(3, 50, 0, 55, 95, 5)]
};
eq('summary: a level with one usable second is not reported as a level', global.plSummarize(vmBlip, { method: 'GET', url: 'http://x/y', mode: 'count', engine: 'server', running: false }).levels.length, 0);

// Zero completed requests: every derived number would be 0/0. The summary has
// to say "nothing came back" rather than print a wall of zeroes.
const sEmpty = global.plSummarize(
  { sent: 10, completed: 0, errors: 0, min: 0, max: 0, avg: 0, p50: 0, p95: 0, p99: 0, rps: 0, elapsedMs: 800, exact: false, statusCounts: {}, buckets: [] },
  { method: 'GET', url: 'http://localhost:1/y', mode: 'count', engine: 'browser', running: false });
ok('summary: a run with no responses says so', /no responses|nothing came back/i.test(sEmpty.headline), sEmpty.headline);
eq('summary: no responses means no status rows', sEmpty.statuses.length, 0);

// A live run must not be described in the past tense — the numbers are still moving.
const sLive = global.plSummarize(vmClean, { method: 'GET', url: 'http://localhost:8080/x', mode: 'continuous', engine: 'server', running: true });
ok('summary: a running test is described as still running', /running/i.test(sLive.headline), sLive.headline);

// The copyable form is the point of the panel: it has to carry the target and
// the numbers, so a pasted summary stands on its own in a ticket.
const plMd = global.plSummaryMarkdown(sClean);
ok('markdown: carries the target URL', plMd.indexOf('http://localhost:8080/rest/orders') !== -1);
ok('markdown: carries the method', /GET/.test(plMd));
ok('markdown: carries the percentiles', /p95/.test(plMd));
ok('markdown: carries the status breakdown', /200/.test(plMd));
ok('markdown: a thread-level run tabulates the levels', /\| *5 *\|/.test(global.plSummaryMarkdown(sRamp)), global.plSummaryMarkdown(sRamp));

// =========================================================================
// SETTINGS BACKUP — export/import of the keys this app owns (D3)
// =========================================================================
// The app is handed around as a ZIP and stores everything in localStorage, so
// clearing the profile or moving machine used to lose favourites, presets and
// theme with no recovery path. These two functions are that path; the risk to
// guard against is an import trusting whatever a file happens to contain.
console.log('\nSettings backup');
(function () {
  const store = new Map();
  global.localStorage = {
    getItem: k => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: k => store.delete(k)
  };
  // tool-state.js is an ES module (it carries `export function init`), same as
  // log-viewer.js — strip the keyword and compile it in a CommonJS wrapper.
  const tsPath = path.join(__dirname, '..', 'public', 'js', 'components', 'tool-state.js');
  const tsSrc = fs.readFileSync(tsPath, 'utf8').replace(/^export\s+/gm, '');
  const NodeMod = require('module');
  const tsMod = new NodeMod(tsPath, module);
  tsMod.filename = tsPath;
  tsMod.paths = NodeMod._nodeModulePaths(path.dirname(tsPath));
  tsMod._compile(tsSrc, tsPath);

  const exportSettings = global.mtExportSettings;
  const importSettings = global.mtImportSettings;

  store.set('mt-favorites', '["json","jwt"]');
  store.set('mt-theme', 'light');
  store.set('unrelated-app-key', 'must not travel');

  const dump = exportSettings();
  eq('export: stamped with the app id', dump.app, 'mxdev-swiss-tool');
  eq('export: carries a format version for future migrations', dump.format, 1);
  eq('export: picks up a set key', dump.data['mt-favorites'], '["json","jwt"]');
  ok('export: skips keys that were never set', !('perfLabPreset' in dump.data));
  // A shared origin may hold other apps' keys; an export must never scoop them up.
  ok('export: ignores keys this app does not own', !('unrelated-app-key' in dump.data));
  // The Load Tester preset is a saved request (URL, body): out unless asked for.
  store.set('perfLabPreset', '{"url":"https://acc.example.test/rest"}');
  ok('export: leaves the Load Tester preset out by default', !('perfLabPreset' in exportSettings().data));
  eq('export: includes the preset when asked', exportSettings({ includePreset: true }).data.perfLabPreset, '{"url":"https://acc.example.test/rest"}');
  eq('import: a preset in the file is still restored',
    importSettings(JSON.stringify(exportSettings({ includePreset: true }))).imported, 3);
  store.delete('perfLabPreset');

  store.clear();
  const res = importSettings(JSON.stringify(dump));
  ok('import: round-trips', res.ok && res.imported === 2, JSON.stringify(res));
  eq('import: restores the value verbatim', store.get('mt-favorites'), '["json","jwt"]');

  eq('import: rejects non-JSON', importSettings('not json').ok, false);
  eq('import: rejects a file from another app',
    importSettings(JSON.stringify({ app: 'something-else', data: {} })).ok, false);
  eq('import: rejects a newer format rather than guessing',
    importSettings(JSON.stringify({ app: 'mxdev-swiss-tool', format: 99, data: {} })).ok, false);

  // The file is user-supplied: unknown keys are skipped, not written.
  const mixed = importSettings(JSON.stringify({
    app: 'mxdev-swiss-tool', format: 1,
    data: { 'mt-theme': 'dark', 'evil-key': 'x', 'mt-favorites': { not: 'a string' } }
  }));
  eq('import: writes only owned string values', mixed.imported, 1);
  eq('import: counts what it refused', mixed.skipped, 2);
  ok('import: an unowned key never reaches storage', !store.has('evil-key'));

  // A string of valid JSON but the wrong shape would crash startup when read.
  store.clear();
  const shaped = importSettings(JSON.stringify({
    app: 'mxdev-swiss-tool', format: 1,
    data: { 'mt-favorites': '{"a":1}', 'mt-tool-state': 'null', 'tm-chart-groups': '[1]', 'perfLabPreset': '"x"', 'mt-theme': 'dark' }
  }));
  eq('import: wrong-shaped JSON values are refused', shaped.imported, 1);
  eq('import: ...and counted as skipped', shaped.skipped, 4);
  ok('import: a favourites object never reaches storage', !store.has('mt-favorites') && !store.has('mt-tool-state'));
  eq('import: a well-shaped favourites list is accepted', importSettings(JSON.stringify({ app: 'mxdev-swiss-tool', format: 1, data: { 'mt-favorites': '["jwt"]' } })).imported, 1);
  store.set('mt-tool-state', 'null');
  eq('state: a tool-state blob of the wrong shape reads as defaults, not a throw', global.mtStateGet('jwt', 'x', 'dflt'), 'dflt');

  delete global.localStorage;
})();

// ── Service worker: what may reach Cache Storage (audit A01) ────────────────
// The worker runs here against a stand-in `self`, `caches` and `fetch`, so the
// test follows the real fetch handler: which requests it answers at all, and
// which responses it stores. Only the app's own static files may be stored.
function runServiceWorkerTests() {
  console.log('\nService worker — cache allow-list');
  const vm = require('vm');
  const swSrc = fs.readFileSync(path.join(__dirname, '..', 'public', 'service-worker.js'), 'utf8');
  const listeners = {};
  const stored = [];
  let online = true;
  const sandbox = {
    URL: URL, Set: Set, Promise: Promise, console: { warn: function () {} },
    Response: function (body, init) { this.body = body; this.status = init.status; },
    self: { location: { origin: 'http://localhost:8083' }, addEventListener: function (type, fn) { listeners[type] = fn; }, skipWaiting: function () {}, clients: { claim: function () {} } },
    caches: {
      open: function () { return Promise.resolve({ put: function (req) { stored.push(new URL(req.url).pathname); return Promise.resolve(); } }); },
      match: function (req) { return Promise.resolve(req === '/index.html' ? { shell: true } : undefined); }
    },
    fetch: function () {
      return online ? Promise.resolve({ status: 200, type: 'basic', clone: function () { return {}; } }) : Promise.reject(new Error('offline'));
    }
  };
  vm.runInNewContext(swSrc, sandbox);

  // → false when the worker leaves the request to the network, otherwise the response it gave.
  const request = function (url, opts) {
    let answer = false;
    listeners.fetch({
      request: { url: url, method: (opts && opts.method) || 'GET', mode: (opts && opts.mode) || 'cors' },
      respondWith: function (p) { answer = p; }
    });
    return answer;
  };
  const own = 'http://localhost:8083';
  const leftAlone = [
    own + '/openapi/fetch?url=https%3A%2F%2Fapi.example.test%2Fopenapi.json',
    own + '/model/security',
    own + '/prometheus',
    own + '/status',
    own + '/some/route/added/next/year',
    'http://localhost:8090/metrics',
    'http://localhost:8090/js/core.js'
  ].filter(function (u) { return request(u) === false; });
  eq('sw: bridge routes and other origins go to the network untouched', leftAlone.length, 7);
  eq('sw: a POST is never answered', request(own + '/js/core.js', { method: 'POST' }), false);
  ok('sw: the app\'s own files are answered', request(own + '/js/core.js') !== false && request(own + '/logo.png?v=2') !== false && request(own + '/') !== false);

  const nav = request(own + '/anything', { mode: 'navigate' });
  online = false;
  const offlineNav = request(own + '/anything', { mode: 'navigate' });
  const offlineMiss = request(own + '/js/core.js');
  return Promise.all([nav, offlineNav, offlineMiss]).then(function (res) {
    return new Promise(function (resolve) { setTimeout(function () { resolve(res); }, 0); });
  }).then(function (res) {
    eq('sw: only static files were stored — not the navigation to another path', stored.sort().join(' '), '/ /js/core.js /logo.png');
    ok('sw: offline, a navigation gets the app shell', res[1] && res[1].shell === true);
    eq('sw: offline, a file missing from the cache is a 404, not a hang', res[2] && res[2].status, 404);
  });
}

// ── Deployment model (wave 26, server/model-deployment.js) ──────────────────
// Two file shapes carry the same information depending on the Mendix version:
// Mendix 10/11 puts retrieves in `operations.json` under `constants`, Mendix 9
// puts them in `queries.json` with lower-cased field names. Both must produce
// identical normalized rows, or every consumer downstream sees a different
// model depending on which Mendix the user happens to run.
//
// Fixtures are hand-written in the shapes measured on real projects. Nothing is
// copied out of a real application: the values there are entity, page and
// customer names.
const mdep = require('../server/model-deployment.js');

(function () {
  eq('mdep: XPath with a constraint yields the entity',
    mdep.mdEntityFromXPath("//Sales.Order[Sales.Order_Customer='[%CurrentObject%]']"), 'Sales.Order');
  eq('mdep: XPath without a constraint yields the entity',
    mdep.mdEntityFromXPath('//System.User'), 'System.User');
  eq('mdep: leading whitespace is tolerated',
    mdep.mdEntityFromXPath('  //Sales.Order'), 'Sales.Order');
  // Measured 07.09.2026: 1385/1385 XPaths in a 10.24 app and 510/510 in a 9.24
  // app start with `//`. A value that does not is not an XPath we understand,
  // and half an answer would be worse than none.
  eq('mdep: a path without // is not guessed at', mdep.mdEntityFromXPath('Sales.Order'), null);
  eq('mdep: an unqualified name is not an entity', mdep.mdEntityFromXPath('//Order'), null);
  eq('mdep: a non-string is not an entity', mdep.mdEntityFromXPath(null), null);

  // EntityPath is either a lone entity or alternating association/entity
  // segments — measured segment counts are 1, 2, 4 and 6, never odd above one.
  // The last segment is the entity actually retrieved.
  eq('mdep: a lone EntityPath segment is the entity',
    mdep.mdEntityFromPath('Sales.Order'), 'Sales.Order');
  eq('mdep: association/entity resolves to the entity',
    mdep.mdEntityFromPath('Sales.Order_Customer/Sales.Customer'), 'Sales.Customer');
  eq('mdep: a four-segment path resolves to its last entity',
    mdep.mdEntityFromPath('A.B_C/A.C/A.C_D/E.D'), 'E.D');
  eq('mdep: an empty EntityPath is not an entity', mdep.mdEntityFromPath(''), null);

  eq('mdep: table name follows the module$entity convention',
    mdep.mdTableForEntity('Sales.Order'), 'sales$order');
  eq('mdep: table name is lower-cased whole',
    mdep.mdTableForEntity('MDM_Matrix.MatrixData'), 'mdm_matrix$matrixdata');
  eq('mdep: only the module separator becomes $',
    mdep.mdTableForEntity('A.B'), 'a$b');
  eq('mdep: a bare name has no table', mdep.mdTableForEntity('Order'), null);

  // Mendix 10/11 shape.
  const opsRows = mdep.mdNormalizeOperations({
    operations: [
      { operationType: 'retrieve', constants: {
        XPath: '//Sales.Order[Status=\'Open\']', PageName: 'Sales.Overview', WidgetName: 'Sales.Overview.list1' } },
      { operationType: 'retrieve', constants: {
        EntityPath: 'Sales.Order_Customer/Sales.Customer', PageName: 'Sales.Detail', WidgetName: 'Sales.Detail.dv1' } },
      { operationType: 'callMicroflow', constants: { MicroflowName: 'Sales.ACT_Ship' } },
      { operationType: 'create', constants: { ObjectType: 'Sales.Order' } },
      { operationType: 'rollback', constants: {} }
    ]
  });
  eq('mdep: every operation becomes a row', opsRows.length, 5);
  eq('mdep: a retrieve keeps its page', opsRows[0].page, 'Sales.Overview');
  eq('mdep: a retrieve keeps its entity', opsRows[0].entity, 'Sales.Order');
  eq('mdep: an EntityPath retrieve resolves the entity', opsRows[1].entity, 'Sales.Customer');
  // Worth asserting rather than assuming: `callMicroflow` carries no PageName
  // in any Mendix version measured, so this file cannot answer "which screen
  // calls this microflow" — only "this microflow is callable from the client".
  eq('mdep: callMicroflow has a microflow but no page', opsRows[2].microflow, 'Sales.ACT_Ship');
  eq('mdep: callMicroflow really has no page', opsRows[2].page, null);
  eq('mdep: create resolves its ObjectType', opsRows[3].entity, 'Sales.Order');
  eq('mdep: an operation with nothing to resolve still counts', opsRows[4].entity, null);

  // Mendix 9 shape — same information, different file and casing.
  const qRows = mdep.mdNormalizeOperations({
    queries: [
      { xPath: '//Sales.Order[Status=\'Open\']', pageName: 'Sales.Overview', widgetName: 'Sales.Overview.list1', microflow: null },
      { entityPath: 'Sales.Order_Customer/Sales.Customer', pageName: 'Sales.Detail', widgetName: 'Sales.Detail.dv1', microflow: null },
      { xPath: null, entityPath: null, microflow: 'Sales.DS_Orders', pageName: 'Sales.Overview', widgetName: 'Sales.Overview.list2' }
    ]
  });
  eq('mdep: Mendix 9 queries produce the same entity', qRows[0].entity, 'Sales.Order');
  eq('mdep: Mendix 9 queries produce the same page', qRows[0].page, 'Sales.Overview');
  eq('mdep: Mendix 9 EntityPath resolves identically', qRows[1].entity, 'Sales.Customer');
  eq('mdep: a Mendix 9 microflow source is a retrieveByMicroflow', qRows[2].kind, 'retrieveByMicroflow');

  // The point of the normalizer: both shapes must be indistinguishable
  // downstream for the same application content.
  ok('mdep: both Mendix shapes normalize to the same entity+page',
    opsRows[0].entity === qRows[0].entity && opsRows[0].page === qRows[0].page &&
    opsRows[1].entity === qRows[1].entity);

  const idx = mdep.mdBuildIndex(opsRows.concat(qRows));
  eq('mdep: entities are indexed once each', idx.counts.entities, 2);
  eq('mdep: pages are counted distinctly', idx.counts.pages, 2);
  eq('mdep: byEntity collects every touch', idx.byEntity['Sales.Order'].length, 3);
  // byTable maps to the entity NAME, not to the rows — holding the rows twice
  // doubled the payload the browser downloads (1554 KB → 886 KB on a real app).
  eq('mdep: byTable maps a table to its entity name', idx.byTable['sales$order'], 'Sales.Order');
  eq('mdep: byMicroflow indexes client-callable microflows',
    idx.byMicroflow['Sales.ACT_Ship'].length, 1);

  // Missing files are ordinary: which ones exist depends on the Mendix version,
  // and a project never run locally has none. Nothing here may throw.
  eq('mdep: no input yields no rows', mdep.mdNormalizeOperations({}).length, 0);
  eq('mdep: undefined input yields no rows', mdep.mdNormalizeOperations().length, 0);
  eq('mdep: a non-array operations value is ignored',
    mdep.mdNormalizeOperations({ operations: 'nope' }).length, 0);
  eq('mdep: an empty index still reports counts', mdep.mdBuildIndex([]).counts.operations, 0);
  eq('mdep: a null row list is survivable', mdep.mdBuildIndex(null).counts.entities, 0);
})();

// ── MPR reader (plan 006, server/mpr-reader.js) ────────────────────────────
// A .mpr is a SQLite database; its model units are standard BSON. The pure
// layer below the "Reading from disk" divider is what these tests cover: the
// UUID byte order, the array version marker, absent-means-default, the storage
// field aliases, and the two shaping functions.
//
// Fixtures are hand-built in the shapes measured on real projects (Mendix_11_12
// v2 and Web Order Entry v1, 2026-09-09). Nothing is copied out of a real app.
const mpr = require('../server/mpr-reader.js');

(function () {
  // UUID <-> blob is the Microsoft GUID byte-swap: first three groups reversed,
  // last two as-is. The one measured example (a real .mxunit filename).
  eq('mpr: blob -> display uuid swaps the first three groups',
    mpr.blobToUuid(Buffer.from('6773bdfe14f28149815ebac2deecc02d', 'hex')),
    'febd7367-f214-4981-815e-bac2deecc02d');
  eq('mpr: uuid -> blob round-trips',
    mpr.uuidToBlob('febd7367-f214-4981-815e-bac2deecc02d').toString('hex'),
    '6773bdfe14f28149815ebac2deecc02d');
  eq('mpr: a non-16-byte blob is not a uuid', mpr.blobToUuid(Buffer.from('00', 'hex')), null);
  eq('mpr: a malformed uuid is not a blob', mpr.uuidToBlob('not-a-uuid'), null);

  // Model arrays carry an int32 version marker at index 0 — real values from 1.
  ok('mpr: mprArray drops the marker',
    JSON.stringify(mpr.mprArray([3, 'a', 'b'])) === JSON.stringify(['a', 'b']));
  ok('mpr: mprArray on a non-array is empty', mpr.mprArray(null).length === 0);

  // Absent boolean = the Mendix default, not false — Studio Pro omits defaults.
  eq('mpr: absent bool takes the Mendix default', mpr.mprBool({}, 'StrictMode', true), true);
  eq('mpr: present bool wins', mpr.mprBool({ StrictMode: false }, 'StrictMode', true), false);
  eq('mpr: a non-boolean value falls back to the default',
    mpr.mprBool({ StrictMode: 'yes' }, 'StrictMode', false), false);

  // Field alias: an attribute's Type is stored as NewType.
  eq('mpr: reads the NewType alias for Type',
    mpr.mprField({ NewType: { $Type: 'DomainModels$StringAttributeType' } }, 'Type').$Type,
    'DomainModels$StringAttributeType');
  eq('mpr: a direct key still wins over its alias',
    mpr.mprField({ Type: 'direct', NewType: 'aliased' }, 'Type'), 'direct');

  // Security shaping — a set AdminPassword is FLAGGED, never echoed.
  const sec = mpr.mprShapeSecurity({
    $Type: 'Security$ProjectSecurity',
    SecurityLevel: 'CheckEverything',
    AdminPassword: 'hunter2',
    AdminUserName: 'MxAdmin',
    EnableGuestAccess: false,
    PasswordPolicySettings: { MinimumLength: 6, RequireDigit: false },
    UserRoles: [2, {
      $Type: 'Security$UserRole', Name: 'Root', ManageAllRoles: true,
      ModuleRoles: [1, 'MyModule.Administrator', 'System.Administrator']
    }],
    DemoUsers: [2, {
      $Type: 'Security$DemoUserImpl', UserName: 'demo_administrator', Password: 'x',
      UserRoles: [1, 'Administrator']
    }]
  });
  eq('mpr: security level passes through', sec.securityLevel, 'CheckEverything');
  eq('mpr: a set admin password is flagged', sec.adminPasswordSet, true);
  ok('mpr: the admin password value never appears in the shaped output',
    JSON.stringify(sec).indexOf('hunter2') === -1);
  eq('mpr: admin user name surfaces', sec.adminUserName, 'MxAdmin');
  eq('mpr: user role module roles drop the marker', sec.userRoles[0].moduleRoles.length, 2);
  eq('mpr: manageAllRoles surfaces', sec.userRoles[0].manageAllRoles, true);
  eq('mpr: weak password-policy length surfaces', sec.passwordPolicy.minimumLength, 6);
  eq('mpr: an absent password-policy flag is its default (false)',
    sec.passwordPolicy.requireMixedCase, false);
  eq('mpr: a demo user password is flagged, not leaked', sec.demoUsers[0].hasPassword, true);
  ok('mpr: the demo user password value never appears',
    JSON.stringify(sec).indexOf('"x"') === -1 || JSON.stringify(sec.demoUsers).indexOf(':"x"') === -1);
  eq('mpr: an absent Security unit shapes to null-safe defaults',
    mpr.mprShapeSecurity(null).securityLevel, null);

  // Domain-model shaping — entity-level READ is DERIVED from member access
  // (Mendix stores no entity-level flag).
  const dm = mpr.mprShapeDomainModel({
    $Type: 'DomainModels$DomainModel',
    Entities: [3,
      {
        $Type: 'DomainModels$Entity', Name: 'Order',
        MaybeGeneralization: { $Type: 'DomainModels$NoGeneralization', Persistable: true },
        Attributes: [2, {
          $Type: 'DomainModels$Attribute', Name: 'Total',
          NewType: { $Type: 'DomainModels$DecimalAttributeType' }
        }],
        AccessRules: [1, {
          $Type: 'DomainModels$AccessRule', AllowedModuleRoles: [1, 'MyModule.User'],
          XPathConstraint: '', AllowCreate: false, AllowDelete: false,
          DefaultMemberAccessRights: 'ReadOnly', MemberAccesses: [1]
        }]
      },
      {
        $Type: 'DomainModels$Entity', Name: 'Account',
        MaybeGeneralization: { $Type: 'DomainModels$Generalization', Generalization: 'System.User' },
        Attributes: [2],
        AccessRules: [1, {
          $Type: 'DomainModels$AccessRule', AllowedModuleRoles: [1, 'MyModule.Admin'],
          XPathConstraint: "[System.User_X = '[%CurrentUser%]']",
          DefaultMemberAccessRights: 'None',
          MemberAccesses: [3, { $Type: 'DomainModels$MemberAccess', Attribute: 'MyModule.Account.Name', AccessRights: 'ReadWrite' }]
        }]
      }
    ],
    Associations: [3, { $Type: 'DomainModels$Association', Name: 'Order_Customer', Owner: 'Default' }]
  }, 'MyModule');
  eq('mpr: entity qualified name is module.entity', dm.entities[0].qualifiedName, 'MyModule.Order');
  eq('mpr: a NoGeneralization entity reports persistable', dm.entities[0].persistable, true);
  eq('mpr: a NoGeneralization entity has no generalization', dm.entities[0].generalization, null);
  eq('mpr: attribute type is read through the NewType alias',
    dm.entities[0].attributes[0].type, 'DomainModels$DecimalAttributeType');
  eq('mpr: an empty XPath means the rule is unconstrained',
    dm.entities[0].accessRules[0].constrained, false);
  eq('mpr: default ReadOnly with no members grants entity READ',
    dm.entities[0].accessRules[0].read, true);
  eq('mpr: default ReadOnly does not grant entity WRITE',
    dm.entities[0].accessRules[0].write, false);
  eq('mpr: a specialised entity inherits persistable (unknown here)',
    dm.entities[1].persistable, null);
  eq('mpr: the generalization target surfaces', dm.entities[1].generalization, 'System.User');
  eq('mpr: a constrained rule is flagged', dm.entities[1].accessRules[0].constrained, true);
  eq('mpr: a ReadWrite member grants entity WRITE', dm.entities[1].accessRules[0].write, true);
  eq('mpr: accessRuleCount matches', dm.entities[0].accessRuleCount, 1);
  eq('mpr: associations drop the marker and keep the name',
    dm.associations[0].name, 'Order_Customer');
  eq('mpr: an unqualified domain model still yields entity names',
    mpr.mprShapeDomainModel({ Entities: [3, { Name: 'Loose' }] }, null).entities[0].qualifiedName, 'Loose');
})();

// ── Model graph / dead code (plan 007, server/model-graph.js) ──────────────
// A loose "what references what" pass over decoded unit BSON. Fixtures are
// hand-built { id, type, name, moduleName, doc } units with small decoded-BSON
// docs in the shapes measured on real projects (2026-09-09) — a page widget
// action is Forms$FormAction, a microflow call is Microflows$MicroflowCallAction,
// an entity super-type is MaybeGeneralization.$Type DomainModels$Generalization.
const mg = require('../server/model-graph.js');

(function () {
  // The string walker: every QN-shaped string, however deeply nested.
  const found = [];
  mg.mgStringsIn({ a: ['Mod.A', { b: 'Mod.B', c: [{ d: 'Mod.Ent.Attr' }] }], e: 'nota-name', f: 5 }, found);
  ok('mg: the string walker reaches nested arrays and objects',
    found.indexOf('Mod.A') !== -1 && found.indexOf('Mod.B') !== -1 && found.indexOf('Mod.Ent.Attr') !== -1);
  ok('mg: the string walker skips non-QN strings', found.indexOf('nota-name') === -1);

  // Two-unit fixture: Module.A calls Module.B → one 'call' edge.
  const callUnits = [
    { id: 'a', type: 'Microflows$Microflow', name: 'A', moduleName: 'Module', doc: {
      $Type: 'Microflows$Microflow',
      ObjectCollection: { Objects: [2, {
        $Type: 'Microflows$ActionActivity',
        Action: { $Type: 'Microflows$MicroflowCallAction', MicroflowCall: { Microflow: 'Module.B' } }
      }] }
    } },
    { id: 'b', type: 'Microflows$Microflow', name: 'B', moduleName: 'Module', doc: { $Type: 'Microflows$Microflow' } }
  ];
  const callRes = mg.mgExtractRefs(callUnits);
  eq('mg: a microflow call yields exactly one edge', callRes.refs.length, 1);
  eq('mg: the call edge is from A', callRes.refs[0].from, 'Module.A');
  eq('mg: the call edge is to B', callRes.refs[0].to, 'Module.B');
  eq('mg: the call edge kind is "call"', callRes.refs[0].kind, 'call');
  ok('mg: B with a call edge is not dead',
    mg.mgFindDeadAssets(mg.mgCollectElements(callUnits), callRes.refs).dead
      .every(d => d.qualifiedName !== 'Module.B'));
  ok('mg: A with no inbound edge is dead',
    mg.mgFindDeadAssets(mg.mgCollectElements(callUnits), callRes.refs).dead
      .some(d => d.qualifiedName === 'Module.A' && d.reason === 'no inbound reference'));

  // retrieve edge — a RetrieveAction names an entity by qualified name.
  const retrUnits = [
    { id: 'm', type: 'Microflows$Microflow', name: 'Reader', moduleName: 'Sales', doc: {
      $Type: 'Microflows$Microflow',
      ObjectCollection: { Objects: [2, {
        $Type: 'Microflows$ActionActivity',
        Action: { $Type: 'Microflows$RetrieveAction',
          RetrieveSource: { $Type: 'Microflows$DatabaseRetrieveSource', Entity: 'Sales.Order' } }
      }] }
    } },
    { id: 'dm', type: 'DomainModels$DomainModel', name: null, moduleName: 'Sales', doc: {
      $Type: 'DomainModels$DomainModel',
      Entities: [2, { $Type: 'DomainModels$Entity', Name: 'Order',
        MaybeGeneralization: { $Type: 'DomainModels$NoGeneralization', Persistable: true } }]
    } }
  ];
  const retrRes = mg.mgExtractRefs(retrUnits);
  ok('mg: a RetrieveAction produces a retrieve edge to the entity',
    retrRes.refs.some(r => r.to === 'Sales.Order' && r.kind === 'retrieve'));
  ok('mg: an entity with one retrieve edge is not dead',
    mg.mgFindDeadAssets(mg.mgCollectElements(retrUnits), retrRes.refs).dead
      .every(d => d.qualifiedName !== 'Sales.Order'));

  // generalize edge — an entity's MaybeGeneralization names its super-type.
  const genUnits = [
    { id: 'dm', type: 'DomainModels$DomainModel', name: null, moduleName: 'HR', doc: {
      $Type: 'DomainModels$DomainModel',
      Entities: [3,
        { $Type: 'DomainModels$Entity', Name: 'Person',
          MaybeGeneralization: { $Type: 'DomainModels$NoGeneralization', Persistable: true } },
        { $Type: 'DomainModels$Entity', Name: 'Employee',
          MaybeGeneralization: { $Type: 'DomainModels$Generalization', Generalization: 'HR.Person' } }
      ]
    } }
  ];
  const genRes = mg.mgExtractRefs(genUnits);
  ok('mg: a MaybeGeneralization produces a generalize edge',
    genRes.refs.some(r => r.from === 'HR.Employee' && r.to === 'HR.Person' && r.kind === 'generalize'));
  ok('mg: the generalized-over entity is not dead',
    mg.mgFindDeadAssets(mg.mgCollectElements(genUnits), genRes.refs).dead
      .every(d => d.qualifiedName !== 'HR.Person'));
  ok('mg: the leaf entity with no inbound edge is dead',
    mg.mgFindDeadAssets(mg.mgCollectElements(genUnits), genRes.refs).dead
      .some(d => d.qualifiedName === 'HR.Employee'));

  // show_page edge — a ShowPageAction names a page.
  const pageUnits = [
    { id: 'mf', type: 'Microflows$Microflow', name: 'Open', moduleName: 'UI', doc: {
      $Type: 'Microflows$Microflow',
      ObjectCollection: { Objects: [2, {
        $Type: 'Microflows$ActionActivity',
        Action: { $Type: 'Microflows$ShowPageAction',
          PageSettings: { $Type: 'Forms$FormSettings', FormReference: 'UI.HomePage' } }
      }] }
    } },
    { id: 'p1', type: 'Forms$Page', name: 'HomePage', moduleName: 'UI', doc: { $Type: 'Forms$Page' } },
    { id: 'p2', type: 'Forms$Page', name: 'Orphan', moduleName: 'UI', doc: { $Type: 'Forms$Page' } }
  ];
  const pageRes = mg.mgExtractRefs(pageUnits);
  ok('mg: a ShowPageAction produces a show_page edge',
    pageRes.refs.some(r => r.to === 'UI.HomePage' && r.kind === 'show_page'));
  const pageDead = mg.mgFindDeadAssets(mg.mgCollectElements(pageUnits), pageRes.refs).dead;
  ok('mg: a page opened by a ShowPageAction is not dead',
    pageDead.every(d => d.qualifiedName !== 'UI.HomePage'));
  ok('mg: a page with no inbound edge is dead',
    pageDead.some(d => d.qualifiedName === 'UI.Orphan'));

  // A page reachable only from a navigation menu item stays alive.
  const navUnits = [
    { id: 'nav', type: 'Navigation$NavigationDocument', name: null, moduleName: null, doc: {
      $Type: 'Navigation$NavigationDocument',
      Profiles: [2, { $Type: 'Navigation$NavigationProfile',
        Menu: { $Type: 'Menus$MenuItemCollection', Items: [2, {
          $Type: 'Menus$MenuItem',
          Action: { $Type: 'Forms$FormAction', FormSettings: { $Type: 'Forms$FormSettings', Form: 'UI.MenuOnly' } }
        }] } }
      ]
    } },
    { id: 'p', type: 'Forms$Page', name: 'MenuOnly', moduleName: 'UI', doc: { $Type: 'Forms$Page' } }
  ];
  const navRes = mg.mgExtractRefs(navUnits);
  ok('mg: the navigation document references the page',
    navRes.refs.some(r => r.to === 'UI.MenuOnly'));
  ok('mg: a page reachable only from navigation is not dead',
    mg.mgFindDeadAssets(mg.mgCollectElements(navUnits), navRes.refs).dead
      .every(d => d.qualifiedName !== 'UI.MenuOnly'));

  // A scheduled event keeps its microflow alive; a zero-edge microflow does not;
  // an ACT_-prefixed zero-edge microflow is listed with the prefix reason.
  const schedUnits = [
    { id: 'se', type: 'ScheduledEvents$ScheduledEvent', name: 'SE_Nightly', moduleName: 'Jobs', doc: {
      $Type: 'ScheduledEvents$ScheduledEvent', Microflow: 'Jobs.RunNightly'
    } },
    { id: 'mf1', type: 'Microflows$Microflow', name: 'RunNightly', moduleName: 'Jobs', doc: { $Type: 'Microflows$Microflow' } },
    { id: 'mf2', type: 'Microflows$Microflow', name: 'Forgotten', moduleName: 'Jobs', doc: { $Type: 'Microflows$Microflow' } },
    { id: 'mf3', type: 'Microflows$Microflow', name: 'ACT_Manual', moduleName: 'Jobs', doc: { $Type: 'Microflows$Microflow' } }
  ];
  const schedRes = mg.mgExtractRefs(schedUnits);
  ok('mg: a scheduled event produces a schedule edge',
    schedRes.refs.some(r => r.to === 'Jobs.RunNightly' && r.kind === 'schedule'));
  const schedDead = mg.mgFindDeadAssets(mg.mgCollectElements(schedUnits), schedRes.refs).dead;
  ok('mg: a microflow reached by a schedule edge is not dead',
    schedDead.every(d => d.qualifiedName !== 'Jobs.RunNightly'));
  ok('mg: a microflow with zero edges is dead',
    schedDead.some(d => d.qualifiedName === 'Jobs.Forgotten' && d.reason === 'no inbound reference'));
  ok('mg: an ACT_-prefixed zero-edge microflow is listed with the prefix reason',
    schedDead.some(d => d.qualifiedName === 'Jobs.ACT_Manual' && d.reason === 'prefix suggests entry point'));

  // Enumerations and constants are never in `dead` — they go to `uncertain`.
  const enumUnits = [
    { id: 'en', type: 'Enumerations$Enumeration', name: 'Colour', moduleName: 'Look', doc: { $Type: 'Enumerations$Enumeration' } },
    { id: 'co', type: 'Constants$Constant', name: 'ApiKey', moduleName: 'Look', doc: { $Type: 'Constants$Constant' } }
  ];
  const enumRes = mg.mgExtractRefs(enumUnits);
  const enumClass = mg.mgFindDeadAssets(mg.mgCollectElements(enumUnits), enumRes.refs);
  ok('mg: an unreferenced enumeration is uncertain, not dead',
    enumClass.dead.length === 0 &&
    enumClass.uncertain.some(u => u.qualifiedName === 'Look.Colour' && u.objectType === 'ENUMERATION'));
  ok('mg: the uncertain caveat is on constants too',
    enumClass.uncertain.some(u => u.qualifiedName === 'Look.ApiKey' &&
      /verify before deleting/.test(u.reason)));

  // Java / JavaScript actions: unreferenced -> uncertain (code can call them);
  // called from a microflow -> alive.
  const actUnits = [
    { id: 'ja', type: 'JavaActions$JavaAction', name: 'GetIP', moduleName: 'Net', doc: { $Type: 'JavaActions$JavaAction' } },
    { id: 'jb', type: 'JavaActions$JavaAction', name: 'Hash', moduleName: 'Net', doc: { $Type: 'JavaActions$JavaAction' } },
    { id: 'js', type: 'JavaScriptActions$JavaScriptAction', name: 'DeviceInfo', moduleName: 'Net', doc: { $Type: 'JavaScriptActions$JavaScriptAction' } },
    { id: 'mfa', type: 'Microflows$Microflow', name: 'ACT_Login', moduleName: 'Net', doc: {
      $Type: 'Microflows$Microflow',
      ObjectCollection: { Objects: [3, { $Type: 'Microflows$ActionActivity', Action: { $Type: 'Microflows$JavaActionCallAction', JavaAction: 'Net.Hash' } }] }
    } }
  ];
  const actClass = mg.mgFindDeadAssets(mg.mgCollectElements(actUnits), mg.mgExtractRefs(actUnits).refs);
  ok('mg: an unreferenced Java action is uncertain, not dead',
    actClass.dead.every(d => d.qualifiedName !== 'Net.GetIP') &&
    actClass.uncertain.some(u => u.qualifiedName === 'Net.GetIP' && u.objectType === 'JAVA_ACTION' && /verify before deleting/.test(u.reason)));
  ok('mg: an unreferenced JavaScript action is uncertain',
    actClass.uncertain.some(u => u.qualifiedName === 'Net.DeviceInfo' && u.objectType === 'JS_ACTION'));
  ok('mg: a Java action called from a microflow is neither dead nor uncertain',
    actClass.dead.concat(actClass.uncertain).every(d => d.qualifiedName !== 'Net.Hash'));

  // mgResolveModuleNames walks ContainerID up through folders to the module.
  const raw = [
    { id: 'mod', containerId: null, containmentName: null, type: 'Projects$ModuleImpl', name: 'Sales', doc: {} },
    { id: 'fold', containerId: 'mod', containmentName: 'Folders', type: 'Projects$Folder', name: 'Private', doc: {} },
    { id: 'mf', containerId: 'fold', containmentName: 'Documents', type: 'Microflows$Microflow', name: 'X', doc: {} }
  ];
  const resolved = mg.mgResolveModuleNames(raw);
  eq('mg: a microflow nested in a folder resolves to its module',
    resolved.find(u => u.id === 'mf').moduleName, 'Sales');
})();

// ── Model modules (plan 008, server/model-graph.js) ───────────────────────
// The reference walk (mgExtractRefs), collapsed to a directed module graph:
// dependency cycles (Tarjan SCC), topological layers, orphan modules,
// cross-module inheritance blockers, per-module cohesion.
(function () {
  // mgModuleOf
  eq('mg: mgModuleOf splits on the first dot', mg.mgModuleOf('Sales.Order'), 'Sales');
  eq('mg: mgModuleOf leaves a dotless string alone', mg.mgModuleOf('System'), 'System');

  // mgModuleGraph — two element-level refs A.*->B.* collapse to one edge with
  // both kinds; an intra-module ref makes no edge; a module known only from
  // `elements` still appears as a node.
  const mgElems = [
    { qualifiedName: 'A.One' }, { qualifiedName: 'A.Two' },
    { qualifiedName: 'B.Thing' }, { qualifiedName: 'C.Lonely' }
  ];
  const mgRefs = [
    { from: 'A.One', to: 'B.Thing', kind: 'call' },
    { from: 'A.Two', to: 'B.Thing', kind: 'retrieve' },
    { from: 'A.One', to: 'A.Two', kind: 'call' }
  ];
  const graph = mg.mgModuleGraph(mgElems, mgRefs);
  ok('mg: mgModuleGraph keeps a module with no edge as a node', graph.nodes.indexOf('C') !== -1);
  eq('mg: mgModuleGraph collapses cross-module refs to one directed edge', graph.edges.length, 1);
  eq('mg: the collapsed edge is A -> B', graph.edges[0].from + '->' + graph.edges[0].to, 'A->B');
  eq('mg: the collapsed edge counts both refs', graph.edges[0].count, 2);
  ok('mg: the collapsed edge carries both kinds',
    graph.edges[0].kinds.indexOf('call') !== -1 && graph.edges[0].kinds.indexOf('retrieve') !== -1);

  // mgTarjanSCC
  const cyc3 = mg.mgTarjanSCC(['A', 'B', 'C'], [{ from: 'A', to: 'B' }, { from: 'B', to: 'C' }, { from: 'C', to: 'A' }]);
  eq('mg: a 3-module cycle is one SCC', cyc3.length, 1);
  eq('mg: the SCC has all three modules', cyc3[0].slice().sort().join(''), 'ABC');
  eq('mg: a DAG has no SCC',
    mg.mgTarjanSCC(['A', 'B', 'C'], [{ from: 'A', to: 'B' }, { from: 'B', to: 'C' }]).length, 0);
  const selfScc = mg.mgTarjanSCC(['A'], [{ from: 'A', to: 'A' }]);
  ok('mg: a self-edge is a one-module cycle', selfScc.length === 1 && selfScc[0][0] === 'A');

  // mgTopoLayers — A depends on B depends on C -> C is foundational (0)
  const layers = mg.mgTopoLayers(['A', 'B', 'C'], [{ from: 'A', to: 'B' }, { from: 'B', to: 'C' }]);
  eq('mg: the leaf module is layer 2', layers.A, 2);
  eq('mg: the middle module is layer 1', layers.B, 1);
  eq('mg: the foundational module is layer 0', layers.C, 0);
  const cycLayers = mg.mgTopoLayers(['X', 'Y'], [{ from: 'X', to: 'Y' }, { from: 'Y', to: 'X' }]);
  eq('mg: two modules in a cycle share a layer', cycLayers.X, cycLayers.Y);

  // mgOrphanModules
  const orphans = mg.mgOrphanModules(['A', 'B', 'Solo'], [{ from: 'A', to: 'B' }]);
  ok('mg: a module with no edge is an orphan', orphans.indexOf('Solo') !== -1);
  ok('mg: a module with an edge is not an orphan', orphans.indexOf('A') === -1);

  // mgBlockers — generalize across a boundary only
  const blockers = mg.mgBlockers([
    { from: 'HR.Employee', to: 'Core.Person', kind: 'generalize' },
    { from: 'HR.Manager', to: 'HR.Employee', kind: 'generalize' },
    { from: 'Sales.Order', to: 'Core.Person', kind: 'retrieve' }
  ]);
  eq('mg: exactly one cross-module generalization is a blocker', blockers.length, 1);
  eq('mg: the blocker names both modules',
    blockers[0].fromModule + '->' + blockers[0].toModule, 'HR->Core');

  // mgCohesion — 3 intra + 1 inter for module A -> 75%
  const cohesion = mg.mgCohesion([
    { from: 'A.a', to: 'A.b', kind: 'call' },
    { from: 'A.a', to: 'A.c', kind: 'call' },
    { from: 'A.b', to: 'A.c', kind: 'call' },
    { from: 'A.a', to: 'B.x', kind: 'call' }
  ]);
  const aCoh = cohesion.find(c => c.module === 'A');
  eq('mg: module A cohesion is 75%', aCoh.cohesionPct, 75);
  eq('mg: module A has 3 intra edges', aCoh.intra, 3);
  eq('mg: module A has 1 inter edge', aCoh.inter, 1);

  // mgAnalyzeModules — raw units in, full report out. Fixture: a microflow in
  // Ordering calls one in Billing, and a Billing entity generalizes an Ordering
  // entity -> a 2-module cycle AND a blocker.
  const rawUnits = [
    { id: 'mOrd', containerId: null, type: 'Projects$ModuleImpl', name: 'Ordering', doc: {} },
    { id: 'mBil', containerId: null, type: 'Projects$ModuleImpl', name: 'Billing', doc: {} },
    { id: 'mf1', containerId: 'mOrd', type: 'Microflows$Microflow', name: 'Checkout', doc: {
      $Type: 'Microflows$Microflow',
      ObjectCollection: { Objects: [2, {
        $Type: 'Microflows$ActionActivity',
        Action: { $Type: 'Microflows$MicroflowCallAction', MicroflowCall: { Microflow: 'Billing.Charge' } }
      }] }
    } },
    { id: 'mf2', containerId: 'mBil', type: 'Microflows$Microflow', name: 'Charge', doc: { $Type: 'Microflows$Microflow' } },
    { id: 'dmO', containerId: 'mOrd', type: 'DomainModels$DomainModel', name: null, doc: {
      $Type: 'DomainModels$DomainModel',
      Entities: [2, { $Type: 'DomainModels$Entity', Name: 'Order',
        MaybeGeneralization: { $Type: 'DomainModels$NoGeneralization', Persistable: true } }]
    } },
    { id: 'dmB', containerId: 'mBil', type: 'DomainModels$DomainModel', name: null, doc: {
      $Type: 'DomainModels$DomainModel',
      Entities: [2, { $Type: 'DomainModels$Entity', Name: 'Invoice',
        MaybeGeneralization: { $Type: 'DomainModels$Generalization', Generalization: 'Ordering.Order' } }]
    } }
  ];
  const report = mg.mgAnalyzeModules(rawUnits);
  ok('mg: mgAnalyzeModules sees both modules', report.modules.indexOf('Ordering') !== -1 && report.modules.indexOf('Billing') !== -1);
  eq('mg: Ordering<->Billing is detected as one cycle', report.cycles.length, 1);
  eq('mg: the cross-module generalization is a blocker', report.blockers.length, 1);
  eq('mg: the blocker is Billing.Invoice -> Ordering.Order',
    report.blockers[0].from + ' -> ' + report.blockers[0].to, 'Billing.Invoice -> Ordering.Order');
  ok('mg: counts echo the findings', report.counts.cycles === 1 && report.counts.blockers === 1);
})();

// ── Model graph precise / navigation (plan 011, server/model-graph.js) ────
// A precise reference graph (a property value that names an element — never a
// caption), the transitive callers / callees / impact / context queries on it,
// and the database-query-in-a-loop check (PERF02 / PERF03).
(function () {
  let seq = 0;
  const act = (action, extra) => Object.assign({ $ID: 'act' + (++seq), $Type: 'Microflows$ActionActivity', Action: action }, extra || {});
  const call = (qn) => act({ $Type: 'Microflows$MicroflowCallAction', MicroflowCall: { $Type: 'Microflows$MicroflowCall', Microflow: qn } });
  const dbRetrieve = (ent) => act({ $Type: 'Microflows$RetrieveAction', RetrieveSource: { $Type: 'Microflows$DatabaseRetrieveSource', Entity: ent, XpathConstraint: '' } });
  const loop = (objects, list) => ({
    $Type: 'Microflows$LoopedActivity',
    LoopSource: { $Type: 'Microflows$IterableList', ListVariableName: list || 'Items' },
    ObjectCollection: { $Type: 'Microflows$MicroflowObjectCollection', Objects: [3].concat(objects) }
  });
  const flow = (mod, id, name, objects) => ({
    id: id, containerId: mod, type: 'Microflows$Microflow', name: name,
    doc: { $Type: 'Microflows$Microflow', Name: name, ObjectCollection: { $Type: 'Microflows$MicroflowObjectCollection', Objects: [3].concat(objects) } }
  });
  const hex = (n) => 'aa' + String(n).padStart(30, '0');

  // Mod.A calls Mod.B, B retrieves Mod.Order, page Mod.C has a button that
  // runs A (and a title that merely reads "Mod.B"), Mod.Special generalizes
  // Order, Order_Customer links Order and Customer by $ID, Mod.E changes an
  // attribute of Order, Mod.D calls a Java action that does not exist and one in
  // System, and an excluded microflow calls A.
  const raw = [
    { id: 'mod', containerId: null, type: 'Projects$ModuleImpl', name: 'Mod', doc: {} },
    flow('mod', 'a', 'A', [call('Mod.B')]),
    flow('mod', 'b', 'B', [dbRetrieve('Mod.Order')]),
    { id: 'c', containerId: 'mod', type: 'Forms$Page', name: 'C', doc: {
      $Type: 'Forms$Page', Name: 'C',
      Title: { $Type: 'Texts$Text', Items: [2, { $Type: 'Texts$Translation', LanguageCode: 'en_US', Text: 'Mod.B' }] },
      Widgets: [2, { $Type: 'Forms$ActionButton',
        Action: { $Type: 'Forms$MicroflowAction', MicroflowSettings: { $Type: 'Forms$MicroflowSettings', Microflow: 'Mod.A' } } }]
    } },
    flow('mod', 'd', 'D', [
      act({ $Type: 'Microflows$JavaActionCallAction', JavaAction: 'Mod.Ghost' }),
      act({ $Type: 'Microflows$JavaActionCallAction', JavaAction: 'System.VerifyPassword' })
    ]),
    flow('mod', 'e', 'E', [act({ $Type: 'Microflows$ChangeAction', ChangeVariableName: 'o', Commit: 'No',
      Items: [2, { $Type: 'Microflows$ChangeActionItem', Attribute: 'Mod.Order.Total', Value: '' }] })]),
    { id: 'dm', containerId: 'mod', type: 'DomainModels$DomainModel', name: null, doc: {
      $Type: 'DomainModels$DomainModel',
      Entities: [2,
        { $ID: hex(1), $Type: 'DomainModels$Entity', Name: 'Order',
          Attributes: [2, { $ID: hex(11), $Type: 'DomainModels$Attribute', Name: 'Total' }],
          MaybeGeneralization: { $Type: 'DomainModels$NoGeneralization', Persistable: true } },
        { $ID: hex(2), $Type: 'DomainModels$Entity', Name: 'Special',
          MaybeGeneralization: { $Type: 'DomainModels$Generalization', Generalization: 'Mod.Order' } },
        { $ID: hex(3), $Type: 'DomainModels$Entity', Name: 'Customer' }],
      Associations: [2, { $ID: hex(4), $Type: 'DomainModels$Association', Name: 'Order_Customer',
        ParentPointer: hex(1), ChildPointer: hex(3) }]
    } },
    flow('mod', 'x', 'Old', [call('Mod.A')])
  ];
  raw[raw.length - 1].doc.Excluded = true;

  const prep = mg.mgPrepare(raw);
  const g = mg.mgExtractRefsPrecise(prep.units);
  const has = (from, to, kind) => g.refs.some(r => r.from === from && r.to === to && (!kind || r.kind === kind));
  ok('mg011: A -> B is a call', has('Mod.A', 'Mod.B', 'call'));
  ok('mg011: B -> Order is a retrieve', has('Mod.B', 'Mod.Order', 'retrieve'));
  ok('mg011: page C -> A is a button action', has('Mod.C', 'Mod.A', 'action'));
  ok('mg011: Special -> Order is a generalization', has('Mod.Special', 'Mod.Order', 'generalize'));
  ok('mg011: an association reaches both entities through their $IDs',
    has('Mod.Order_Customer', 'Mod.Order', 'associate') && has('Mod.Order_Customer', 'Mod.Customer', 'associate'));
  ok('mg011: an attribute path resolves to its entity', has('Mod.E', 'Mod.Order', 'change'));
  ok('mg011: a caption that reads like a name makes no edge', !has('Mod.C', 'Mod.B'));
  ok('mg011: an excluded document makes no edge', !has('Mod.Old', 'Mod.A'));
  eq('mg011: a reference to a missing element is counted as unresolved', g.unresolved, 1);
  ok('mg011: ... and never emitted as an edge', !g.refs.some(r => r.to === 'Mod.Ghost'));
  eq('mg011: the unresolved sample names its property', g.unresolvedSamples[0] && g.unresolvedSamples[0].prop, 'JavaAction');
  eq('mg011: a System reference is counted apart, not as unresolved', g.system, 1);

  const nav = mg.mgNavPrepare(prep);
  const names = (r) => r.items.map(i => i.qn).sort().join(',');
  eq('mg011: direct callers of B', names(mg.mgCallers(nav, 'Mod.B')), 'Mod.A');
  const allCallersB = mg.mgCallers(nav, 'Mod.B', { depth: 0 });
  const viaPage = allCallersB.items.find(i => i.qn === 'Mod.C');
  ok('mg011: transitive callers of B reach the page', !!viaPage);
  eq('mg011: the page is two hops away, reached via A', viaPage && (viaPage.depth + ' ' + viaPage.via), '2 Mod.A');
  eq('mg011: direct callees of A stop at B', names(mg.mgCallees(nav, 'Mod.A')), 'Mod.B');
  ok('mg011: transitive callees of A reach Order', mg.mgCallees(nav, 'Mod.A', { depth: 0 }).items.some(i => i.qn === 'Mod.Order'));

  const imp = mg.mgImpact(nav, 'Mod.Order');
  eq('mg011: impact of Order — retrieved by B', (imp.byKind.retrieve || []).join(','), 'Mod.B');
  eq('mg011: impact of Order — generalized by Special', (imp.byKind.generalize || []).join(','), 'Mod.Special');
  eq('mg011: impact of Order — changed by E', (imp.byKind.change || []).join(','), 'Mod.E');
  eq('mg011: impact of Order — its association', (imp.byKind.associate || []).join(','), 'Mod.Order_Customer');
  ok('mg011: impact of Order reaches A and the page transitively',
    imp.transitive.some(i => i.qn === 'Mod.A') && imp.transitive.some(i => i.qn === 'Mod.C'));
  eq('mg011: impact byType counts the page', imp.byType.PAGE, 1);

  const ctx = mg.mgContext(nav, 'Mod.Order');
  eq('mg011: context names the element type', ctx.element.objectType, 'ENTITY');
  eq('mg011: context counts the entity attributes', ctx.element.attributes, 1);
  ok('mg011: context lists the generalization and the association it takes part in',
    ctx.participates.some(p => p.kind === 'generalize' && p.from === 'Mod.Special') &&
    ctx.participates.some(p => p.kind === 'associate' && p.from === 'Mod.Order_Customer'));
  eq('mg011: context of a microflow counts its activities', mg.mgContext(nav, 'Mod.B').element.activities, 1);

  const cyc = { index: mg.mgRefIndex([{ from: 'X.a', to: 'X.b', kind: 'call' }, { from: 'X.b', to: 'X.a', kind: 'call' }]) };
  eq('mg011: a call cycle terminates', names(mg.mgCallers(cyc, 'X.a', { depth: 0 })), 'X.b');
  const chain = [];
  for (let i = 0; i < 30; i++) chain.push({ from: 'C.n' + (i + 1), to: 'C.n' + i, kind: 'call' });
  const capped = mg.mgCallers({ index: mg.mgRefIndex(chain) }, 'C.n0', { depth: 0, cap: 10 });
  ok('mg011: the node cap stops the walk and says so', capped.items.length === 10 && capped.truncated === true);

  // PERF02 / PERF03 — a separate module so the loop fixtures stay readable.
  const L = (id, name, objects) => flow('lm', id, name, objects);
  const lraw = [
    { id: 'lm', containerId: null, type: 'Projects$ModuleImpl', name: 'L', doc: {} },
    L('l1', 'InLoop', [loop([dbRetrieve('L.Order')], 'Orders')]),
    L('l2', 'NoLoop', [dbRetrieve('L.Order')]),
    L('l3', 'SplitInLoop', [loop([{ $Type: 'Microflows$ExclusiveSplit', SplitCondition: { $Type: 'Microflows$ExpressionSplitCondition', Expression: 'true' } }, dbRetrieve('L.Order')])]),
    L('l4', 'Nested', [loop([loop([dbRetrieve('L.Order')], 'Inner')], 'Outer')]),
    L('l5', 'AssocInLoop', [loop([act({ $Type: 'Microflows$RetrieveAction', RetrieveSource: { $Type: 'Microflows$AssociationRetrieveSource', AssociationId: 'L.A_B', StartVariableName: 'x' } })])]),
    L('l6', 'DisabledInLoop', [loop([Object.assign(dbRetrieve('L.Order'), { Disabled: true })])]),
    L('l7', 'CallsInLoop', [loop([call('L.Mid')])]),
    L('l8', 'Mid', [call('L.Leaf')]),
    L('l9', 'Leaf', [dbRetrieve('L.Order')]),
    L('l10', 'CycleCaller', [loop([call('L.P')])]),
    L('l11', 'P', [call('L.Q')]),
    L('l12', 'Q', [call('L.P')]),
    L('l13', 'CommitCaller', [loop([call('L.Saver')])]),
    L('l14', 'Saver', [act({ $Type: 'Microflows$ChangeAction', ChangeVariableName: 'o', Commit: 'Yes' })])
  ];
  const lr = mg.mgLoopDbAccess(mg.mgNavPrepare(mg.mgPrepare(lraw)));
  const f = (mf, id) => lr.findings.filter(x => x.microflow === mf && (!id || x.id === id));
  eq('mg011: a database retrieve in a loop is PERF02', f('L.InLoop', 'PERF02').length, 1);
  eq('mg011: PERF02 names the list the loop iterates', f('L.InLoop', 'PERF02')[0].loop, 'Orders');
  eq('mg011: the same retrieve outside a loop is not flagged', f('L.NoLoop').length, 0);
  eq('mg011: a retrieve beside a split inside a loop is PERF02', f('L.SplitInLoop', 'PERF02').length, 1);
  eq('mg011: a retrieve in nested loops is reported once', f('L.Nested', 'PERF02').length, 1);
  eq('mg011: ... under the loop that holds it', f('L.Nested', 'PERF02')[0].loop, 'Inner');
  eq('mg011: an association retrieve in a loop is not flagged', f('L.AssocInLoop').length, 0);
  eq('mg011: a disabled activity in a loop is not flagged', f('L.DisabledInLoop').length, 0);
  const p3 = f('L.CallsInLoop', 'PERF03');
  eq('mg011: a loop calling a sub-flow that retrieves is one PERF03', p3.length, 1);
  eq('mg011: PERF03 reports the call chain', p3[0] && p3[0].chain.join(' -> '), 'L.Mid -> L.Leaf');
  eq('mg011: PERF03 names the entity', p3[0] && p3[0].entity, 'L.Order');
  eq('mg011: a call cycle with no database access terminates without a finding', f('L.CycleCaller').length, 0);
  eq('mg011: a sub-flow that commits is PERF03 too',
    f('L.CommitCaller', 'PERF03').map(x => x.what + ':' + x.chain.join('>')).join(), 'commit:L.Saver');
  eq('mg011: counts add up', lr.counts.PERF02 + '/' + lr.counts.PERF03, '3/2');
})();

// ── Model integrations (plan 014, server/model-integrations.js) ─────────────
// Pure shaping over mprListUnits() output: published REST / OData services,
// consumed REST clients, Business Event channels, and the authentication that
// makes a published service reachable (or not) without sign-in.
//
// Fixtures are hand-built in the shapes measured on Web Order Entry.mpr
// (Mendix 9.24, 2026-09-09): published REST carries AllowedRoles, published
// OData carries AllowedModuleRoles, and model arrays lead with an int32 marker.
const mint = require('../server/model-integrations.js');

(function () {
  // Published OData — AllowedModuleRoles with a real role => authenticated.
  const odAuth = mint.miShapePublishedOData({
    $Type: 'Rest$PublishedOdataServiceImpl', Name: 'MDM', Path: 'mdm/v1',
    ODataVersion: 'OData4', ServiceName: 'MDM', Version: '1.0.0',
    AllowedModuleRoles: [1, 'MyModule.ApiUser'],
    AuthenticationTypes: [1, 'Basic'],
    Resources: [2, {
      $Type: 'Rest$PublishedRestResourceImpl', ExposedName: 'BusinessUnit',
      Path: 'BusinessUnits', DataEntity: { Entity: 'MyModule.BusinessUnit' }
    }]
  });
  eq('mint: OData with an allowed module role is authenticated', odAuth.authenticated, true);
  eq('mint: OData allowed roles drop the array marker', odAuth.allowedRoles.length, 1);
  eq('mint: OData allowed role name surfaces', odAuth.allowedRoles[0], 'MyModule.ApiUser');
  eq('mint: OData entity set exposes its backing entity', odAuth.entitySets[0].entity, 'MyModule.BusinessUnit');
  eq('mint: OData version surfaces', odAuth.odataVersion, 'OData4');

  // Same service, marker-only role list => reachable unauthenticated.
  const odOpen = mint.miShapePublishedOData({
    $Type: 'Rest$PublishedOdataServiceImpl', Name: 'Open', Path: 'open/v1',
    AllowedModuleRoles: [1], AuthenticationTypes: [1]
  });
  eq('mint: OData with a marker-only role list is not authenticated', odOpen.authenticated, false);
  eq('mint: OData with no roles has an empty allowedRoles', odOpen.allowedRoles.length, 0);

  // Published REST — two resources, each operation keeps its microflow name.
  const rest = mint.miShapePublishedRest({
    $Type: 'Rest$PublishedRestService', Name: 'HeartBeat', Path: 'rest/HeartBeat',
    Version: '1.0.0', ServiceName: 'HeartBeat',
    AllowedRoles: [1, 'HeartBeat.HeartBeat'],
    AuthenticationTypes: [1, 'Basic'],
    Resources: [3,
      { $Type: 'Rest$PublishedRestServiceResource', Name: 'check', Operations: [2,
        { $Type: 'Rest$PublishedRestServiceOperation', HttpMethod: 'Post', Path: '', Microflow: 'HeartBeat.HeartBeat' }
      ] },
      { $Type: 'Rest$PublishedRestServiceResource', Name: 'volume', Operations: [2,
        { $Type: 'Rest$PublishedRestServiceOperation', HttpMethod: 'Get', Path: '', Microflow: 'HeartBeat.GenerateVolumeReportNow_REST' }
      ] }
    ]
  });
  eq('mint: published REST lists every resource', rest.resources.length, 2);
  eq('mint: published REST resource names survive', rest.resources[1].name, 'volume');
  eq('mint: published REST operation keeps its microflow', rest.resources[0].operations[0].microflow, 'HeartBeat.HeartBeat');
  eq('mint: published REST operationCount sums the resources', rest.operationCount, 2);
  eq('mint: published REST with an allowed role is authenticated', rest.authenticated, true);
  eq('mint: published REST reads AllowedRoles, not AllowedModuleRoles', rest.allowedRoles[0], 'HeartBeat.HeartBeat');

  const restOpen = mint.miShapePublishedRest({
    $Type: 'Rest$PublishedRestService', Name: 'WSHI_print', Path: 'document/',
    AllowedRoles: [1], AuthenticationTypes: [1],
    Resources: [2, { $Type: 'Rest$PublishedRestServiceResource', Name: 'get', Operations: [2,
      { $Type: 'Rest$PublishedRestServiceOperation', HttpMethod: 'Get', Microflow: 'WebServiceIntegration.WSI_print' }
    ] }]
  });
  eq('mint: published REST with no roles and no auth microflow is unauthenticated', restOpen.authenticated, false);

  // Consumed REST — a BaseUrl backed by a Constant is kept as the reference.
  const consumed = mint.miShapeConsumedRest({
    $Type: 'Rest$ConsumedRestService', Name: 'PricingApi',
    BaseUrl: 'MyModule.PricingApiBaseUrl', AuthenticationScheme: 'CustomHttpHeader',
    Operations: [2, { $Type: 'Rest$ConsumedRestOperation', Name: 'getQuote', HttpMethod: 'GET', Location: '/quote' }]
  });
  eq('mint: consumed REST base URL is preserved verbatim', consumed.baseUrl, 'MyModule.PricingApiBaseUrl');
  eq('mint: consumed REST base URL is recognised as a Constant reference', consumed.baseUrlIsReference, true);
  ok('mint: a real consumed base URL is not flagged as a reference',
    mint.miShapeConsumedRest({ BaseUrl: 'https://api.example.com/v2' }).baseUrlIsReference === false);
  eq('mint: consumed REST operation surfaces', consumed.operations[0].name, 'getQuote');
  eq('mint: consumed REST auth scheme surfaces', consumed.authenticationScheme, 'CustomHttpHeader');

  // miCollect — dispatch on $Type, each in its own bucket, unknowns ignored.
  const collected = mint.miCollect([
    { type: 'Rest$PublishedRestService', doc: { $Type: 'Rest$PublishedRestService', Name: 'R1' } },
    { type: 'Rest$PublishedOdataServiceImpl', doc: { $Type: 'Rest$PublishedOdataServiceImpl', Name: 'O1' } },
    { type: 'Rest$ConsumedRestService', doc: { $Type: 'Rest$ConsumedRestService', Name: 'C1' } },
    { type: 'BusinessEvents$BusinessEventService', doc: { $Type: 'BusinessEvents$BusinessEventService', Name: 'B1', Channels: [2, { Name: 'orders' }] } },
    { type: 'Microflows$Microflow', doc: { $Type: 'Microflows$Microflow', Name: 'NotAnIntegration' } },
    { type: 'Rest$PublishedRestService', doc: null }
  ]);
  eq('mint: miCollect buckets the published REST service', collected.publishedRest.length, 1);
  eq('mint: miCollect buckets the published OData service', collected.publishedOData.length, 1);
  eq('mint: miCollect buckets the consumed REST client', collected.consumedRest.length, 1);
  eq('mint: miCollect buckets the business event service', collected.businessEvents.length, 1);
  eq('mint: miCollect keeps the business event channel', collected.businessEvents[0].channels[0].name, 'orders');
  eq('mint: miCollect ignores a non-integration unit', collected.publishedRest[0].name, 'R1');
  ok('mint: miCollect tolerates a non-array argument',
    JSON.stringify(mint.miCollect(null)) === JSON.stringify({ publishedRest: [], publishedOData: [], publishedSoap: [], consumedRest: [], restCalls: [], businessEvents: [] }));
})();

// ── Review fixes (2026-09-10) — BSON, dead-code coverage, integrations ─────
// The .mpr reader decodes BSON itself (the release ZIP ships no node_modules),
// the dead-code walk covers every unit, published-service auth follows
// "Requires authentication", and outgoing REST calls are inventoried.
(function () {
  // A minimal BSON encoder for fixtures, written from the spec — the decoder
  // must read what any encoder writes.
  const cstr = s => Buffer.concat([Buffer.from(s, 'utf8'), Buffer.from([0])]);
  const i32 = n => { const b = Buffer.alloc(4); b.writeInt32LE(n); return b; };
  const enc = function (obj) {
    const parts = [];
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      const key = cstr(k);
      if (v === null) parts.push(Buffer.from([0x0A]), key);
      else if (typeof v === 'string') { const s = cstr(v); parts.push(Buffer.from([0x02]), key, i32(s.length), s); }
      else if (typeof v === 'boolean') parts.push(Buffer.from([0x08]), key, Buffer.from([v ? 1 : 0]));
      else if (typeof v === 'bigint') { const b = Buffer.alloc(8); b.writeBigInt64LE(v); parts.push(Buffer.from([0x12]), key, b); }
      else if (typeof v === 'number' && Number.isInteger(v)) parts.push(Buffer.from([0x10]), key, i32(v));
      else if (typeof v === 'number') { const b = Buffer.alloc(8); b.writeDoubleLE(v); parts.push(Buffer.from([0x01]), key, b); }
      else if (Buffer.isBuffer(v)) parts.push(Buffer.from([0x05]), key, i32(v.length), Buffer.from([0]), v);
      else if (v instanceof Date) { const b = Buffer.alloc(8); b.writeBigInt64LE(BigInt(v.getTime())); parts.push(Buffer.from([0x09]), key, b); }
      else if (Array.isArray(v)) { const o = {}; v.forEach((x, i) => { o[i] = x; }); parts.push(Buffer.from([0x04]), key, enc(o)); }
      else parts.push(Buffer.from([0x03]), key, enc(v));
    }
    const body = Buffer.concat(parts);
    return Buffer.concat([i32(body.length + 5), body, Buffer.from([0])]);
  };
  const dec = mpr.bsonDecode(enc({
    $Type: 'Microflows$Microflow', Name: 'Zażółć', Excluded: false, Count: 42, Ratio: 1.5,
    Big: 5000000000n, When: new Date(1700000000000), Nothing: null, $ID: Buffer.from('0a0b', 'hex'),
    Items: [3, 'a', { $Type: 'X$Y', Deep: [1] }]
  }));
  eq('bson: a string decodes as UTF-8', dec.Name, 'Zażółć');
  eq('bson: a boolean decodes', dec.Excluded, false);
  eq('bson: an int32 decodes', dec.Count, 42);
  eq('bson: a double decodes', dec.Ratio, 1.5);
  eq('bson: an int64 decodes to a Number', dec.Big, 5000000000);
  eq('bson: a datetime decodes to a Date', dec.When.getTime(), 1700000000000);
  eq('bson: null decodes', dec.Nothing, null);
  eq('bson: binary decodes to lowercase hex', dec.$ID, '0a0b');
  eq('bson: an array keeps its order, version marker included', JSON.stringify(dec.Items), JSON.stringify([3, 'a', { $Type: 'X$Y', Deep: [1] }]));
  const unsupported = Buffer.concat([i32(20), Buffer.from([0x07]), cstr('a'), Buffer.alloc(12), Buffer.from([0])]);
  ok('bson: an unsupported element type throws instead of guessing',
    (function () { try { mpr.bsonDecode(unsupported); return false; } catch (e) { return /unsupported/.test(e.message); } })());
  ok('bson: a truncated document throws',
    (function () { try { mpr.bsonDecode(i32(99).slice(0, 4)); return false; } catch (e) { return true; } })());

  // Dead code — every unit is a source, not a hand-picked list.
  const deadOf = units => mg.mgFindDeadAssets(mg.mgCollectElements(units), mg.mgExtractRefs(units).refs).dead
    .map(d => d.qualifiedName);
  const mf = (mod, name, doc) => ({ id: mod + name, type: 'Microflows$Microflow', name: name, moduleName: mod, doc: Object.assign({ $Type: 'Microflows$Microflow' }, doc || {}) });

  ok('mg: a microflow behind a published REST operation is not dead', deadOf([
    { id: 'svc', type: 'Rest$PublishedRestService', name: 'Api', moduleName: 'Web', doc: {
      $Type: 'Rest$PublishedRestService',
      Resources: [2, { Operations: [2, { $Type: 'Rest$PublishedRestServiceOperation', Microflow: 'Web.GetOrders' }] }] } },
    mf('Web', 'GetOrders')
  ]).indexOf('Web.GetOrders') === -1);

  ok('mg: a microflow set as a role-based home page is not dead', deadOf([
    { id: 'nav', type: 'Navigation$NavigationDocument', name: null, moduleName: null, doc: {
      $Type: 'Navigation$NavigationDocument',
      Profiles: [2, { RoleBasedHomePages: [2, { $Type: 'Navigation$RoleBasedHomePage', Microflow: 'Home.ShowStart' }] }] } },
    mf('Home', 'ShowStart')
  ]).indexOf('Home.ShowStart') === -1);

  ok('mg: an entity mapped only by an import mapping is not dead', deadOf([
    { id: 'im', type: 'ImportMappings$ImportMapping', name: 'IMM_Order', moduleName: 'Api', doc: {
      $Type: 'ImportMappings$ImportMapping', RootMappingElements: [2, { Entity: 'Api.OrderDto' }] } },
    { id: 'dm', type: 'DomainModels$DomainModel', name: null, moduleName: 'Api', doc: {
      $Type: 'DomainModels$DomainModel', Entities: [2, { $Type: 'DomainModels$Entity', Name: 'OrderDto' }] } }
  ]).indexOf('Api.OrderDto') === -1);

  ok('mg: a recursive microflow does not keep itself alive', deadOf([
    mf('Jobs', 'Loop', { ObjectCollection: { Objects: [2, { Action: {
      $Type: 'Microflows$MicroflowCallAction', MicroflowCall: { Microflow: 'Jobs.Loop' } } }] } })
  ]).indexOf('Jobs.Loop') !== -1);

  const exprUnits = [
    mf('Jobs', 'Enqueue', { ObjectCollection: { Objects: [2, { Action: {
      $Type: 'Microflows$JavaActionCallAction',
      ParameterMappings: [2, { Argument: "'Jobs.RunLater'" }, { Argument: "@Cfg.BaseUrl + '/orders'" }] } }] } }),
    mf('Jobs', 'RunLater'),
    { id: 'c', type: 'Constants$Constant', name: 'BaseUrl', moduleName: 'Cfg', doc: { $Type: 'Constants$Constant' } }
  ];
  ok('mg: a microflow named in a string literal is not dead', deadOf(exprUnits).indexOf('Jobs.RunLater') === -1);
  const exprUncertain = mg.mgFindDeadAssets(mg.mgCollectElements(exprUnits), mg.mgExtractRefs(exprUnits).refs).uncertain;
  ok('mg: a constant used as @Module.Name in an expression is not uncertain',
    exprUncertain.every(u => u.qualifiedName !== 'Cfg.BaseUrl'));

  const assocDead = deadOf([
    { id: 'dm', type: 'DomainModels$DomainModel', name: null, moduleName: 'Sales', doc: {
      $Type: 'DomainModels$DomainModel',
      Entities: [3, { $Type: 'DomainModels$Entity', $ID: 'aa', Name: 'Order' }, { $Type: 'DomainModels$Entity', $ID: 'bb', Name: 'Line' }],
      Associations: [2, { $Type: 'DomainModels$Association', Name: 'Line_Order', Parent: 'bb', Child: 'aa' }],
      CrossAssociations: [2, { $Type: 'DomainModels$CrossAssociation', Name: 'Order_Customer', Parent: 'aa', Child: 'Crm.Customer' }] } },
    { id: 'dm2', type: 'DomainModels$DomainModel', name: null, moduleName: 'Crm', doc: {
      $Type: 'DomainModels$DomainModel', Entities: [2, { $Type: 'DomainModels$Entity', $ID: 'cc', Name: 'Customer' }] } }
  ]);
  ok('mg: both ends of an association (by $ID) are not dead',
    assocDead.indexOf('Sales.Order') === -1 && assocDead.indexOf('Sales.Line') === -1);
  ok('mg: the far end of a cross-module association is not dead', assocDead.indexOf('Crm.Customer') === -1);

  eq('mg: a folder is a container, not an element',
    mg.mgCollectElements([{ type: 'Projects$Folder', name: 'Private', moduleName: 'Sales', doc: {} }]).length, 0);
  eq('mg: marketplace modules come from FromAppStore', mg.mgMarketplaceModules([
    { type: 'Projects$ModuleImpl', name: 'Sales', doc: {} },
    { type: 'Projects$ModuleImpl', name: 'Atlas_Core', doc: { FromAppStore: true } }
  ]).join(','), 'Atlas_Core');

  // A Java action is an element, so calling one links the two modules — the
  // Marketplace library a module uses is no longer an "orphan".
  const libUnits = [
    { id: 'mS', containerId: null, type: 'Projects$ModuleImpl', name: 'Sales', doc: {} },
    { id: 'mL', containerId: null, type: 'Projects$ModuleImpl', name: 'Lib', doc: { FromAppStore: true } },
    { id: 'ja', containerId: 'mL', type: 'JavaActions$JavaAction', name: 'DoThing', doc: { $Type: 'JavaActions$JavaAction' } },
    { id: 'm1', containerId: 'mS', type: 'Microflows$Microflow', name: 'Checkout', doc: {
      $Type: 'Microflows$Microflow', ObjectCollection: { Objects: [2, { Action: {
        $Type: 'Microflows$JavaActionCallAction', JavaAction: 'Lib.DoThing' } }] } } }
  ];
  const libReport = mg.mgAnalyzeModules(libUnits);
  eq('mg: a module reached only through a Java action is not an orphan', libReport.orphans.indexOf('Lib'), -1);
  eq('mg: the module edge keeps an element-level sample',
    libReport.edges[0].samples[0].from + ' -> ' + libReport.edges[0].samples[0].to, 'Sales.Checkout -> Lib.DoThing');
  eq('mg: the module report names the marketplace modules', libReport.marketplace.join(','), 'Lib');
  eq('mg: a dead element carries its module',
    mg.mgAnalyzeUnits(libUnits).dead.find(d => d.qualifiedName === 'Sales.Checkout').module, 'Sales');
  const marketCounts = mg.mgAnalyzeUnits(libUnits.concat([
    { id: 'm2', containerId: 'mL', type: 'Microflows$Microflow', name: 'Helper', doc: { $Type: 'Microflows$Microflow' } }
  ])).counts;
  ok('mg: per-kind totals keep the Marketplace share apart (for "X of Y" in the view)',
    marketCounts.elementsByType.MICROFLOW === 2 && marketCounts.elementsByTypeMarketplace.MICROFLOW === 1);

  // Published-service auth = "Requires authentication", i.e. AuthenticationTypes.
  const noAuthWithRoles = mint.miShapePublishedRest({
    Name: 'ShippingCosts', AllowedRoles: [1, 'Web.Api'], AuthenticationTypes: [1] });
  eq('mint: no authentication types means no sign-in, whatever the roles', noAuthWithRoles.authenticated, false);
  const sessionNoRoles = mint.miShapePublishedRest({ Name: 'UserData', AllowedRoles: [1], AuthenticationTypes: [1, 'Session'] });
  eq('mint: an authentication type means sign-in is required', sessionNoRoles.authenticated, true);
  eq('mint: sign-in required with no allowed role is flagged', sessionNoRoles.noRoles, true);
  eq('mint: sign-in with a role is not flagged',
    mint.miShapePublishedRest({ AllowedRoles: [1, 'Web.Api'], AuthenticationTypes: [1, 'Basic'] }).noRoles, false);

  // Mendix 10+ OData: entity sets point at an entity type by $ID.
  const od2 = mint.miShapePublishedOData({
    $Type: 'ODataPublish$PublishedODataService2', Name: 'Movies', Path: 'odata/movies/v1/',
    AuthenticationTypes: [1, 'Basic'], AllowedModuleRoles: [1, 'Data.Api'],
    EntityTypes: [3, { $ID: '01', Entity: 'Data.Movie' }],
    EntitySets: [3, { ExposedName: 'Movies', EntityTypePointer: '01' }]
  });
  eq('mint: an OData v2-format entity set resolves its entity', od2.entitySets[0].entity, 'Data.Movie');
  eq('mint: miCollect buckets the Mendix 10+ OData service',
    mint.miCollect([{ type: 'ODataPublish$PublishedODataService2', doc: { Name: 'X' } }]).publishedOData.length, 1);

  // Published SOAP — the latest version decides.
  const soap = mint.miShapePublishedSoap({ Name: 'WS_Orders', VersionedWebServices: [2,
    { HeaderAuthentication: 'UsernamePassword', Operations: [3] },
    { HeaderAuthentication: 'None', Operations: [3, { Name: 'GetOrders', Microflow: 'Web.WS_GetOrders' }] }
  ] });
  eq('mint: a SOAP service with header authentication None needs no sign-in', soap.authenticated, false);
  eq('mint: a SOAP operation keeps its microflow', soap.operations[0].microflow, 'Web.WS_GetOrders');

  // Outgoing REST calls — credentials are flagged, never copied.
  const call = (cfg) => mint.miShapeRestCall({ $Type: 'Microflows$RestCallAction', HttpConfiguration: cfg }, 'Int.Call');
  const pw = call({ HttpMethod: 'Get', UseHttpAuthentication: true, HttpAuthenticationUserName: "'svc'",
    HttpAuthenticationPassword: "'S3cr3tValue'", CustomLocationTemplate: { Text: 'https://api.example.com/v1/x?y={1}', Parameters: [2, { Expression: '$Id' }] } });
  eq('mint: a literal password in a REST call is flagged', pw.hardcodedCredentials, true);
  ok('mint: the password value never appears in the shaped call', JSON.stringify(pw).indexOf('S3cr3tValue') === -1);
  eq('mint: a literal URL groups by its host', pw.target, 'api.example.com');
  eq('mint: the URL template parameters are listed', pw.locationParams[0], '$Id');
  eq('mint: a password from a variable is not flagged',
    call({ UseHttpAuthentication: true, HttpAuthenticationPassword: '$Settings/Password' }).hardcodedCredentials, false);
  eq('mint: a literal bearer token header is flagged',
    call({ HttpHeaderEntries: [3, { Key: 'Authorization', Value: "'Bearer abc123'" }] }).hardcodedCredentials, true);
  eq('mint: a token built from a variable is not flagged',
    call({ HttpHeaderEntries: [3, { Key: 'Authorization', Value: "'Bearer '+$Token" }] }).hardcodedCredentials, false);
  eq('mint: a "token type" header is not a credential',
    call({ HttpHeaderEntries: [3, { Key: 'X-Snowflake-Authorization-Token-Type', Value: "'KEYPAIR_JWT'" }] }).hardcodedCredentials, false);
  eq('mint: a URL starting with a constant groups by the constant',
    call({ CustomLocationTemplate: { Text: '{1}/orders', Parameters: [2, { Expression: '@Int.BaseUrl' }] } }).target, '@Int.BaseUrl');
  eq('mint: a URL given as a literal parameter groups by its host',
    call({ CustomLocationTemplate: { Text: '{1}', Parameters: [2, { Expression: "'https://aws.example.com/'" }] } }).target, 'aws.example.com');
  const collectedCalls = mint.miCollect([{ type: 'Microflows$Microflow', name: 'Sync', moduleName: 'Int', doc: {
    $Type: 'Microflows$Microflow', ObjectCollection: { Objects: [2, { Action: {
      $Type: 'Microflows$RestCallAction', HttpConfiguration: { HttpMethod: 'Post', CustomLocation: 'https://x.example.com' } } }] } } }]);
  eq('mint: miCollect finds a REST call inside a microflow and names it', collectedCalls.restCalls[0].microflow, 'Int.Sync');
})();

// ── Release packaging guard ─────────────────────────────────────────────────
// The release ZIP (.github/workflows/release.yml) ships server/ without
// node_modules, and the bridge is also what applies updates — a top-level
// require of an npm package makes it die on start for every user who updates.
// Optional packages (pg) must be required lazily, inside the code that needs them.
(function () {
  const fs = require('fs');
  const path = require('path');
  const builtin = new Set(require('module').builtinModules);
  const files = [];
  (function walk(d) {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      if (f.isDirectory()) walk(path.join(d, f.name));
      else if (f.name.endsWith('.js')) files.push(path.join(d, f.name));
    }
  })(path.join(__dirname, '..', 'server'));
  const offenders = [];
  for (const f of files) {
    for (const line of fs.readFileSync(f, 'utf8').split('\n')) {
      const m = /^(?:const|let|var)\s.*\brequire\('([^']+)'\)/.exec(line);
      if (m && m[1][0] !== '.' && m[1].indexOf('node:') !== 0 && !builtin.has(m[1])) offenders.push(path.basename(f) + ' -> ' + m[1]);
    }
  }
  eq('release: server/ requires no npm package at top level', offenders.join(', '), '');
})();

// ── MX Tool Runner (wave 28, server/mx-tool.js) ────────────────────────────
// Pure layer only: version parsing, binary selection, the progress counter and
// JSON validation. No `mx.exe` is spawned here — the impure half is verified by
// the owner against real installations at the wave's STOP checkpoint.
const mxt = require('../server/mx-tool.js');

(function () {
  // Two real version shapes, both measured 07.09.2026: a four-part install
  // directory and a three-part `_MetaData._ProductVersion` from a recent .mpr.
  eq('mxt: four-part install version parses',
    JSON.stringify(mxt.mxParseVersion('10.24.0.61922')),
    JSON.stringify({ full: '10.24.0.61922', major: 10, minor: 24, patch: 0, build: 61922 }));
  eq('mxt: three-part product version parses',
    JSON.stringify(mxt.mxParseVersion('11.12.2')),
    JSON.stringify({ full: '11.12.2', major: 11, minor: 12, patch: 2, build: 0 }));
  eq('mxt: a non-version string is null', mxt.mxParseVersion('main'), null);
  eq('mxt: a null is null', mxt.mxParseVersion(null), null);

  ok('mxt: newer major sorts after older', mxt.mxCompareVersions('11.0.0', '10.24.0.99999') === 1);
  ok('mxt: missing parts count as zero', mxt.mxCompareVersions('11.12', '11.12.0.0') === 0);
  ok('mxt: an unparsable version sorts lowest', mxt.mxCompareVersions('x', '1.0') === -1);

  const inst = [
    { mxPath: 'a\\9.24\\mx.exe', version: '9.24.23.37735', parsed: mxt.mxParseVersion('9.24.23.37735') },
    { mxPath: 'a\\10.24\\mx.exe', version: '10.24.14.90436', parsed: mxt.mxParseVersion('10.24.14.90436') },
    { mxPath: 'a\\11.12\\mx.exe', version: '11.12.2', parsed: mxt.mxParseVersion('11.12.2') }
  ];
  // export-security-overview: needs an 11+ binary; measured 11.12 reads 10.x.
  eq('mxt: an 11 project picks the 11 binary',
    mxt.mxPickBinary(inst, '11.12.0', 'export-security-overview').version, '11.12.2');
  eq('mxt: a 10 project also picks the 11 binary (measured: 11.12 reads 10.24)',
    mxt.mxPickBinary(inst, '10.24.14.90436', 'export-security-overview').version, '11.12.2');
  ok('mxt: a 9 project is refused before anything is spawned',
    /Mendix 10 or newer/.test(mxt.mxPickBinary(inst, '9.24.23.37735', 'export-security-overview').error || ''));
  ok('mxt: no 11+ binary is a clear message, not a crash',
    /needs a Mendix 11/.test(mxt.mxPickBinary(
      [inst[0], inst[1]], '10.24.0.1', 'export-security-overview').error || ''));
  ok('mxt: no installations at all is handled',
    /No Mendix Studio Pro/.test(mxt.mxPickBinary([], '11.0.0', 'export-security-overview').error || ''));
  // show-version works with any binary — used to read a version we could not
  // get from the .mpr directly.
  eq('mxt: show-version picks the newest binary',
    mxt.mxPickBinary(inst, null, 'show-version').version, '11.12.2');

  // The progress counter reads the module name off a stdout line; there is no
  // percentage in the output, so the caller counts distinct names.
  eq('mxt: a module line yields the module name',
    mxt.mxProgressModule("Exporting entity access for module 'Administration'..."), 'Administration');
  eq('mxt: a line without a module is null',
    mxt.mxProgressModule('Starting security export'), null);
  eq('mxt: a non-string is null', mxt.mxProgressModule(42), null);

  // Success is decided by validating the JSON — the exit code is 1 even on a
  // fully successful run (measured 3/3).
  const goodDoc = { entityAccess: [], documentAccess: [], userRoles: [] };
  ok('mxt: a document with the three arrays validates',
    mxt.mxValidateSecurityJson(goodDoc).ok === true);
  ok('mxt: a string is parsed then validated',
    mxt.mxValidateSecurityJson(JSON.stringify(goodDoc)).ok === true);
  ok('mxt: truncated JSON is a reason, not a pass',
    mxt.mxValidateSecurityJson('{"entityAccess":[').ok === false);
  ok('mxt: a missing array is a reason, not a pass',
    /userRoles/.test(mxt.mxValidateSecurityJson({ entityAccess: [], documentAccess: [] }).reason || ''));
  ok('mxt: a JSON array (not object) is rejected',
    mxt.mxValidateSecurityJson('[]').ok === false);

  // Normalisation + highlights against the measured shape (Mendix 11.12
  // export, 08.09.2026). Fixture names are invented — nothing from a real app.
  const sample = {
    entityAccess: [
      { userRole: { name: 'Admin', isAnonymousRole: false, isAdministratorRole: true },
        module: 'Sales', entity: 'Order', XPath: '', canCreate: true, canDelete: true,
        members: [{ name: 'Total', kind: 'Attribute', type: 'Decimal', access: 'ReadWrite' },
                  { name: 'Ref', kind: 'Attribute', type: 'String', access: 'ReadOnly' }] },
      { userRole: { name: 'Clerk', isAnonymousRole: false, isAdministratorRole: false },
        module: 'Sales', entity: 'Order', XPath: '', canCreate: true, canDelete: false,
        members: [{ name: 'Total', kind: 'Attribute', type: 'Decimal', access: 'ReadOnly' }] },
      { userRole: { name: 'Clerk', isAnonymousRole: false, isAdministratorRole: false },
        module: 'Sales', entity: 'Invoice', XPath: "[System.owner='[%CurrentUser%]']",
        canCreate: false, canDelete: true, members: [] },
      { userRole: { name: 'Guest', isAnonymousRole: true, isAdministratorRole: false },
        module: 'Web', entity: 'Signup', XPath: '', canCreate: true, canDelete: false, members: [] }
    ],
    documentAccess: [
      { module: 'Sales', document: 'Order_Overview', documentType: 'Page',
        userRoles: [{ name: 'Admin', isAnonymousRole: false, isAdministratorRole: true },
                    { name: 'Clerk', isAnonymousRole: false, isAdministratorRole: false }] },
      { module: 'Web', document: 'PublicLanding', documentType: 'Page',
        userRoles: [{ name: 'Guest', isAnonymousRole: true, isAdministratorRole: false }] },
      { module: 'Sales', document: 'Unused_MF', documentType: 'Microflow', userRoles: [] }
    ],
    userRoles: [
      { userRole: 'Admin', isAnonymousRole: false, isAdministratorRole: true, moduleRoles: [{ module: 'Sales', moduleRole: 'Administrator' }] },
      { userRole: 'Clerk', isAnonymousRole: false, isAdministratorRole: false, moduleRoles: [] },
      { userRole: 'Guest', isAnonymousRole: true, isAdministratorRole: false, moduleRoles: [] }
    ]
  };
  const norm = mxt.mxNormalizeSecurity(sample);
  eq('mxt: normalize counts entity rules', norm.counts.entityRules, 4);
  eq('mxt: normalize counts document rules', norm.counts.documentRules, 3);
  eq('mxt: normalize counts distinct entities (Order appears twice)', norm.counts.entities, 3);
  eq('mxt: normalize keeps the qualified name', norm.entityRules[0].qname, 'Sales.Order');
  eq('mxt: normalize counts writable members', norm.entityRules[0].write, 1);
  // Drill-down: members kept as [name, kindChar, type, accessChar] tuples.
  eq('mxt: member tuples carry name/kind/type/access',
    JSON.stringify(norm.entityRules[0].m),
    JSON.stringify([['Total', 'a', 'Decimal', 'w'], ['Ref', 'a', 'String', 'r']]));
  eq('mxt: a rule with no members has an empty tuple list', norm.entityRules[2].m.length, 0);
  eq('mxt: read count equals the tuple count', norm.entityRules[0].read, norm.entityRules[0].m.length);
  eq('mxt: normalize trims an empty XPath to falsey', norm.entityRules[0].xpath, '');
  eq('mxt: normalize keeps a real XPath', norm.entityRules[2].xpath, "[System.owner='[%CurrentUser%]']");
  eq('mxt: role admin flag carried through', norm.roles.find(r => r.name === 'Admin').admin, true);
  eq('mxt: role anon flag carried through', norm.roles.find(r => r.name === 'Guest').anon, true);

  // Highlights: broad write = non-admin, no XPath, create OR delete.
  //   Clerk/Order (create, no xpath) -> yes
  //   Clerk/Invoice (delete but HAS xpath) -> no
  //   Guest/Signup (create, no xpath, non-admin) -> yes
  //   Admin/Order -> no (admin)
  eq('mxt: broadWrite finds exactly the unconstrained non-admin writes',
    norm.highlights.broadWrite.length, 2);
  ok('mxt: broadWrite points at Clerk/Order',
    norm.highlights.broadWrite.some(i => norm.entityRules[i].role === 'Clerk' && norm.entityRules[i].entity === 'Order'));
  ok('mxt: broadWrite excludes the XPath-constrained delete',
    !norm.highlights.broadWrite.some(i => norm.entityRules[i].entity === 'Invoice'));
  eq('mxt: anonEntity finds the guest rule', norm.highlights.anonEntity.length, 1);
  eq('mxt: anonDocument finds the guest page', norm.highlights.anonDocument.length, 1);
  eq('mxt: a document nobody can reach is not flagged anonymous',
    norm.documentRules[2].roles.length, 0);

  ok('mxt: a doc missing an array still throws in normalize',
    (function () { try { mxt.mxNormalizeSecurity({ entityAccess: [] }); return false; } catch (e) { return true; } })());
})();

// ── Update version comparison (plan 004, server/lib/version.js) ────────────
const ver = require('../server/lib/version.js');
(function () {
  const c = ver.compareVersions;
  ok('ver: 1.10.0 is newer than 1.9.0 (numeric, not lexical)', c('1.10.0', '1.9.0') > 0);
  ok('ver: 1.9.0 is older than 1.10.0', c('1.9.0', '1.10.0') < 0);
  ok('ver: equal versions compare 0', c('1.58.0', '1.58.0') === 0);
  ok('ver: a leading v is ignored', c('v1.58.0', '1.58.0') === 0);
  ok('ver: a leading V is ignored', c('V2.0.0', '1.9.9') > 0);
  ok('ver: missing trailing parts count as zero', c('1.2', '1.2.0') === 0);
  ok('ver: patch bump is detected', c('1.2.1', '1.2.0') > 0);
  ok('ver: major dominates', c('2.0.0', '1.99.99') > 0);
  ok('ver: a non-numeric part degrades to 0', c('1.x.3', '1.0.3') === 0);
})();

// ── Log tail range (plan 002, server/lib/log-tail.js) ──────────────────────
const lt = require('../server/lib/log-tail.js');
(function () {
  eq('lt: nothing new -> null', lt.computeTailRead(500, 500), null);
  eq('lt: shrunk file -> null (caller handles truncation separately)', lt.computeTailRead(500, 100), null);
  const small = lt.computeTailRead(100, 700);
  eq('lt: a small growth is read whole (start)', small.start, 100);
  eq('lt: a small growth is read whole (length)', small.length, 600);
  eq('lt: a small growth skips nothing', small.skippedBytes, 0);
  const big = lt.computeTailRead(0, 10 * 1024 * 1024, 2 * 1024 * 1024);
  eq('lt: an oversized growth is capped to maxBytes', big.length, 2 * 1024 * 1024);
  eq('lt: an oversized growth reads the tail', big.start, 10 * 1024 * 1024 - 2 * 1024 * 1024);
  eq('lt: an oversized growth reports the skipped middle', big.skippedBytes, 8 * 1024 * 1024);
  eq('lt: garbage sizes -> null', lt.computeTailRead('x', null), null);

  const half = Buffer.from('a\r\nzażó\nb ż').subarray(0, -1); // ends inside the two bytes of "ż"
  const whole = lt.takeWholeLines(half);
  eq('lt: only finished lines are taken', JSON.stringify(whole.lines), '["a","zażó"]');
  eq('lt: the unfinished one is read again from its first byte', half.subarray(whole.bytes).toString().slice(0, 2), 'b ');
  eq('lt: nothing finished yet -> nothing taken', JSON.stringify(lt.takeWholeLines(Buffer.from('half'))), '{"lines":[],"bytes":0}');
  eq('lt: asked for all, the unfinished line is taken too', JSON.stringify(lt.takeWholeLines(Buffer.from('a\nb'), true)), '{"lines":["a","b"],"bytes":3}');
  eq('lt: a full read without a line end does not stall the tail', lt.takeWholeLines(Buffer.alloc(lt.MAX_TAIL_BYTES, 65)).bytes, lt.MAX_TAIL_BYTES);
})();

// ── Self-update script (server/lib/update-script.js) ───────────────────────
const us = require('../server/lib/update-script.js');
(function () {
  const os = require('os');
  const bat = us.buildUpdateScript({ currentVersion: '1.0.0', latestVersion: '1.1.0 & calc', port: 9999, repo: 'o/r', oldWindowPid: 42 });
  ok('us: the script is plain ASCII, cmd reads it in any code page', /^[\x00-\x7f]*$/.test(bat));
  ok('us: it names no path of its own', !/[a-z]:\\/i.test(bat) && /robocopy "%MXDEV_PKG%" "%MXDEV_APP%"/.test(bat));
  eq('us: every robocopy gives up on a locked file', bat.match(/^robocopy .*/gm).filter(l => !/ \/R:\d+ \/W:\d+ /.test(l)).length, 0);
  ok('us: a failed copy puts the old files back and starts the bridge',
    /:copy_failed[\s\S]*robocopy "%MXDEV_BACKUP%"[\s\S]*call :start_bridge/.test(bat));
  ok('us: a version cannot add a command', !/& calc/.test(bat));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mxdev-us-'));
  const put = (rel, text) => { const f = path.join(dir, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, text); };
  put('Mikołaj/app/public/a.js', 'old'); put('Mikołaj/app/mine.txt', 'mine');
  put('pkg/public/a.js', 'new'); put('pkg/public/added.js', 'new');
  const saved = path.join(dir, 'Mikołaj', 'backup');
  us.backupReplacedFiles(path.join(dir, 'pkg'), path.join(dir, 'Mikołaj', 'app'), saved);
  eq('us: the backup holds the replaced files and only those',
    JSON.stringify(fs.readdirSync(saved)) + JSON.stringify(fs.readdirSync(path.join(saved, 'public'))), '["public"]["a.js"]');
  eq('us: with their old content', fs.readFileSync(path.join(saved, 'public', 'a.js'), 'utf8'), 'old');
  fs.rmSync(dir, { recursive: true, force: true });
})();

// ── Running Mendix app (server/lib/runtime-process.js) ─────────────────────
const { deploymentPathOf } = require('../server/lib/runtime-process.js');
(function () {
  const jar = '"C:\\Java\\bin\\javaw.exe" -Xmx1g -jar "C:\\Program Files\\Mendix\\runtimelauncher.jar" ';
  eq('rp: a quoted path', deploymentPathOf(jar + '"C:\\Apps\\My App\\deployment"'), 'C:\\Apps\\My App\\deployment');
  eq('rp: an apostrophe is part of the path', deploymentPathOf(jar + '"C:\\Users\\O\'Brien\\deployment" -x'), 'C:\\Users\\O\'Brien\\deployment');
  eq('rp: Polish letters', deploymentPathOf(jar + '"C:\\Users\\Mikołaj\\deployment\\"'), 'C:\\Users\\Mikołaj\\deployment');
  eq('rp: without quotes', deploymentPathOf('javaw -jar C:\\M\\runtimelauncher.jar C:\\O\'B\\app\\deployment --port 1'), 'C:\\O\'B\\app\\deployment');
  eq('rp: another program', deploymentPathOf('javaw -jar other.jar'), null);
  eq('rp: no command line', deploymentPathOf(null), null);
})();

// ── Self-update package verification (plan 001, server/lib/update-verify.js) ──
const uv = require('../server/lib/update-verify.js');
(function () {
  ok('uv: a plain relative path is safe', uv.isSafeZipEntryName('server/x.js') === true);
  ok('uv: a parent-dir segment is rejected', uv.isSafeZipEntryName('../evil') === false);
  ok('uv: a backslash parent-dir segment is rejected', uv.isSafeZipEntryName('a\\..\\evil') === false);
  ok('uv: an absolute path is rejected', uv.isSafeZipEntryName('/etc/passwd') === false);
  ok('uv: a drive-letter path is rejected', uv.isSafeZipEntryName('C:\\x') === false);
  ok('uv: empty is rejected', uv.isSafeZipEntryName('') === false);

  const crypto = require('crypto');

  // The public key baked into the shipped build must be a real Ed25519 key —
  // a mangled paste would make every signed update fail with "malformed key".
  ok('uv: the bundled RELEASE_PUBLIC_KEY_PEM is a valid Ed25519 key', (function () {
    try {
      const k = crypto.createPublicKey(uv.RELEASE_PUBLIC_KEY_PEM);
      return k.asymmetricKeyType === 'ed25519';
    } catch (e) { return false; }
  })());

  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const pub = publicKey.export({ type: 'spki', format: 'pem' });
  const pkg = Buffer.from('pretend-zip-bytes');
  const goodSig = crypto.sign(null, pkg, privateKey).toString('base64');

  // Every release since v1.59.0 is signed, so an unsigned package is no longer
  // a transition case to wave through — it is refused (review BUG-12).
  eq('uv: no key configured -> refused',
    uv.verifyReleasePackage(pkg, goodSig, '').ok, false);
  eq('uv: key set, no signature -> refused',
    uv.verifyReleasePackage(pkg, '', pub).ok, false);
  ok('uv: the refusal says to download the ZIP manually',
    /download the ZIP manually/i.test(uv.verifyReleasePackage(pkg, '', pub).reason));
  ok('uv: a valid signature verifies',
    uv.verifyReleasePackage(pkg, goodSig, pub).verified === true);
  ok('uv: a signature over different bytes is refused',
    uv.verifyReleasePackage(Buffer.from('tampered'), goodSig, pub).ok === false);
  ok('uv: a wrong-length signature is refused',
    uv.verifyReleasePackage(pkg, Buffer.from('short').toString('base64'), pub).ok === false);
  ok('uv: a malformed public key is refused',
    uv.verifyReleasePackage(pkg, goodSig, 'not a pem').ok === false);
})();

// ── One parser: the shared parser reads what the Log Viewer read (wave 36, BUG-20) ──
// Until v1.68.0 the Log Viewer carried its own parser. Measured on the NewLogs corpus
// the two agreed on 9 of 10 apps; on Intercom the Log Viewer made 266 records the
// shared parser glued onto the record above: container-supervisor lines with a
// timestamp but no level. The Log Viewer's reading is the right one, so its old
// algorithm — reproduced verbatim below — is the reference the shared parser must
// meet, record for record. The one deliberate difference: lines before the first
// record. The viewer made them a "Raw" record; the shared parser counts them as
// skipped, because a file that is not a log must not look parsed to the other tools.
console.log('\nOne parser (shared parser vs the pre-v1.69 Log Viewer parser)');
(function () {
  const OLD_PATTERNS = [
    /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?)\s+\[[^\]]+\]\s+(TRACE|DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL)\s+-\s+([^:\n]+?):\s*(.*)$/i,
    /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:\d{2}|Z)?)\s+(TRACE|DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL)\s+-\s+([^:\n]+?):\s*(.*)$/i,
    /^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:\d{2}|Z)?)\s+(TRACE|DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL)\s+([^:\n]{1,80}):\s*(.*)$/i,
    /^\[?(\d{2}:\d{2}:\d{2}(?:\.\d+)?)\]?\s+(TRACE|DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL)\s+([^:\n]{1,60}):\s*(.*)$/i
  ];
  function oldIsContinuation(line) {
    return /^\s/.test(line)
      || /^(at |java\.|scala\.|com\.|org\.|sun\.|javax\.|net\.)/i.test(line.trim())
      || /^Caused by:/i.test(line.trim())
      || /^\.\.\. \d+ more/.test(line.trim());
  }
  function oldLvParseLive(text) {
    const entries = [];
    let prev = null, lineNum = 0;
    for (const raw of text.split(/\r?\n/)) {
      lineNum++;
      const line = raw.trimEnd();
      if (!line.trim()) continue;
      if (prev && oldIsContinuation(line)) {
        prev.msg += '\n' + line.trim();
        prev.raw += '\n' + line;
        continue;
      }
      let matched = false;
      for (const pat of OLD_PATTERNS) {
        const m = line.match(pat);
        if (m) {
          let [, ts, level, node, msg] = m;
          level = level.toUpperCase();
          if (level === 'WARNING') level = 'WARN';
          prev = { line: lineNum, ts: ts.trim(), level, node: (node || 'Runtime').trim(), msg: (msg || '').trim(), raw: line };
          entries.push(prev);
          matched = true;
          break;
        }
      }
      if (!matched) {
        const m = line.match(/^(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:[+-]\d{2}:\d{2}|Z)?)\s+(.*)$/);
        if (m) {
          let rest = m[2], level = 'INFO', node = 'Platform';
          const sourceMatch = rest.match(/^\[([^\]]+)\]\s+(.*)$/);
          if (sourceMatch) { node = sourceMatch[1]; rest = sourceMatch[2]; }
          const levelMatch = rest.match(/^(TRACE|DEBUG|INFO|WARNING|WARN|ERROR|CRITICAL|ERR|FATAL)[\s:-]+(.*)$/i);
          if (levelMatch) {
            level = levelMatch[1].toUpperCase();
            if (level === 'WARNING') level = 'WARN';
            if (level === 'ERR' || level === 'FATAL') level = 'ERROR';
            rest = levelMatch[2].trim();
          } else if (/error|exception|fail|crashed|unhealthy|\boom|out of memory/i.test(rest)) { // the one rule changed on purpose since: "Headroom" is no error
            level = 'ERROR';
          }
          prev = { line: lineNum, ts: m[1].trim(), level, node, msg: rest, raw: line };
          entries.push(prev);
          matched = true;
        }
      }
      if (!matched) {
        const foreign = parser.foreignRecord(line, prev ? prev.ts : '');
        if (foreign) {
          prev = { line: lineNum, ts: foreign.timestamp, level: foreign.level, node: foreign.logNode, msg: foreign.message, raw: raw };
          entries.push(prev);
        } else if (prev) {
          prev.msg += '\n' + line;
          prev.raw += '\n' + line;
        } else {
          prev = { line: lineNum, ts: '', level: 'INFO', node: 'Raw', msg: line.trim(), raw: line, preamble: true };
          entries.push(prev);
        }
      }
    }
    return entries;
  }

  // What the Log Viewer shows of the shared parser's records — its real mapping.
  function lvEntries(text) {
    const lf = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    return global.logRecordsToEntries(parser.parse(lf).records, lf, 'f');
  }
  function lvView(r) { return global.logRecordsToEntries([r], '', 'f')[0]; }
  // Trailing blanks per line are not something anyone reads; everything else must match.
  function tidy(s) { return s.split('\n').map(x => x.trimEnd()).join('\n'); }
  function view(e) { return { line: e.line, ts: e.ts, level: e.level, node: e.node, msg: e.msg.split('\n').map(s => s.trim()).join('\n').trim(), raw: tidy(e.raw) }; }

  // Returns '' when both sides agree, else a description of the first mismatch.
  function diffParsers(text) {
    const oldE = oldLvParseLive(text).filter(e => !e.preamble);
    const newE = lvEntries(text);
    if (oldE.length !== newE.length) {
      for (let i = 0; i < Math.min(oldE.length, newE.length); i++) {
        if (oldE[i].ts !== newE[i].ts || oldE[i].level !== newE[i].level) {
          return 'count ' + newE.length + ' vs ' + oldE.length + '; first split at old line ' + oldE[i].line + ': ' + oldE[i].raw.slice(0, 120);
        }
      }
      return 'count ' + newE.length + ' vs ' + oldE.length;
    }
    for (let i = 0; i < oldE.length; i++) {
      const a = JSON.stringify(view(newE[i])), b = JSON.stringify(view(oldE[i]));
      if (a !== b) return 'record ' + i + ' (old line ' + oldE[i].line + '): ' + a.slice(0, 200) + ' vs ' + b.slice(0, 200);
    }
    return '';
  }
  function agree(name, text) {
    const d = diffParsers(text);
    ok(name, d === '', d);
  }

  const C = '[runtime-container/4772k]';
  agree('cloud log: records, stack traces, SQL continuation and blank lines', [
    '2026-08-10T13:29:40.100000 ' + C + '  INFO - Core: Mendix Runtime successfully started',
    '2026-08-10T13:29:40.200000 ' + C + '  ERROR - Connector: Something broke',
    '\tat com.mendix.core.Core.execute(Core.java:12)',
    'Caused by: java.lang.IllegalStateException: boom',
    '\t... 12 more',
    '',
    '2026-08-10T13:29:40.300000 ' + C + '  WARNING - ConnectionBus_Queries: (1/1) Query executed in 12 seconds and 3 milliseconds: SELECT "a"',
    'FROM "b"',
    'WHERE "c" = 1'
  ].join('\n'));
  agree('cloud log: container-supervisor lines without a level are records of their own (Intercom)', [
    '2026-08-10T13:29:40.900000 ' + C + '  INFO - Core: shutting down',
    '2026-08-10T13:29:40.933134 ' + C + '   "no auth required"',
    '2026-08-10T13:29:40.933268 ' + C + '   "Send signal to program" program=watchdog signal=terminated',
    '2026-08-10T13:29:41.505978 ' + C + '   "program stopped with status:exit status 0" program=runtime',
    '2026-08-10T13:30:21.778901 ' + C + '   Calculated JVM Memory Configuration: -Xss1M (Total Memory: 8G)',
    '2026-08-10T13:30:21.797864 ' + C + '   Enabling Java Native Memory Tracking',
    '2026-08-10T13:30:22.000000 ' + C + '  INFO - Core: starting'
  ].join('\n'));
  agree('supervisor lines: a pseudo-level (ERR:, WARNING -) is read as the level', [
    '2026-08-10T13:30:21.000000 ' + C + '   ERR: health check timed out',
    '2026-08-10T13:30:21.100000 ' + C + '   WARNING - disk almost full',
    '2026-08-10T13:30:21.200000 ' + C + '   FATAL out of memory'
  ].join('\n'));
  agree('supervisor lines: no level but an error word -> ERROR (the viewer heuristic, now shared)', [
    '2026-08-10T13:30:21.000000 ' + C + '   "program exited with failure" program=runtime',
    '2026-08-10T13:30:21.100000 ' + C + '   container unhealthy, restarting',
    '2026-08-10T13:30:21.200000 ' + C + '   "program exited" program=runtime'
  ].join('\n'));
  {
    // The old viewer read "oom" anywhere in a word, so these are checked against the levels
    // the lines say, not against it.
    const levels = lvEntries([
      '2026-08-10T13:30:21.000000 ' + C + '   Calculated JVM Memory Configuration: -XX:ReservedCodeCacheSize=240M -Xss1M (Total Memory: 8G, Thread Count: 250, Loaded Class Count: 17018, Headroom: 0%)',
      '2026-08-10T13:30:21.100000 ' + C + '   container OOMKilled, restarting',
      '2026-08-10T13:30:21.200000 ' + C + '   oom-killer invoked on the runtime',
      '2026-08-10T13:30:21.300000 ' + C + '   Using a 4G room for the heap'
    ].join('\n')).map(e => e.level).join(' ');
    eq('supervisor lines: "oom" is an error word only at the start of a word (Headroom is no error)', levels, 'INFO ERROR ERROR INFO');
  }
  agree('a timestamped line without a [source] is a Platform record', [
    '2026-08-10 13:30:21.000 buildpack: staging complete',
    '2026-08-10T13:30:22Z Exception while staging'
  ].join('\n'));
  agree('Studio Pro console / on-premises lines: no [source], with and without " - "', [
    '2024-01-15 09:12:34.567  INFO - Core: Mendix Runtime starting',
    '2024-01-15 09:12:35.000  ERROR - Connector: failed',
    '\tat com.mendix.Foo.bar(Foo.java:1)',
    '2024-01-15T09:12:36+02:00 WARNING Core: plain shape without the dash',
    '09:12:37 ERROR Core: time-only shape',
    '[09:12:38] INFO Core: bracketed time-only shape'
  ].join('\n'));
  agree('foreign lines (opensaml, java.util.logging) are records; a PostgreSQL ERROR: detail is not', [
    '2026-08-10T13:29:40.100000 ' + C + '  INFO - Core: before',
    '[JettyServer-13962] INFO org.opensaml.xmlsec.algorithm.AlgorithmSupport - Mapping from x to y',
    'WARNING: Supplied DOM uses namespaces, but is not created as namespace-aware',
    '2026-08-10T13:29:40.200000 ' + C + '  ERROR - ConnectionBus: query failed',
    'org.postgresql.util.PSQLException: ERROR: relation "x" does not exist',
    'ERROR: relation "x" does not exist'
  ].join('\n'));
  agree('CRLF line endings read the same as LF', [
    '2026-08-10T13:29:40.100000 ' + C + '  INFO - Core: a',
    '2026-08-10T13:29:40.200000 ' + C + '   "no auth required"',
    '2026-08-10T13:29:40.300000 ' + C + '  ERROR - Core: b',
    '\tat com.x.Y.z(Y.java:1)'
  ].join('\r\n'));

  // Studio Pro CSV: a row is located by the physical line it starts on, so a quoted
  // multi-line message moves the next row's line number by its length — and CRLF inside
  // the quoted field reads the same as LF.
  const csvText = [
    'Type,TimeStamp,LogNode,Message',
    'Info,2024-01-15 09:00:00,Core,"first"',
    'Error,2024-01-15 09:00:01,Connector,"line one',
    'line two',
    'line three",java.lang.RuntimeException',
    '',
    'Warning,2024-01-15 09:00:02,Core,"third"'
  ].join('\r\n');
  const csvRes = parser.parse(csvText);
  eq('csv: format detected by content', csvRes.format, 'csv');
  eq('csv: record lines are physical lines (2, 3, 7)', csvRes.records.map(r => r.line).join(','), '2,3,7');
  const csvLf = csvText.replace(/\r\n/g, '\n');
  ok('csv: every offset points at its row in the LF-normalized text',
    csvRes.records.every(r => csvLf.substr(r.offset, 5) === ['Info,', 'Error', 'Warni'][csvRes.records.indexOf(r)]));
  eq('csv: CRLF inside a quoted field reads as LF', csvRes.records[1].message, 'line one\nline two\nline three');
  eq('csv: the viewer shows the cause under the message', lvView(csvRes.records[1]).msg, 'line one\nline two\nline three\njava.lang.RuntimeException');
  eq('csv: Warning is WARN, as the viewer always showed it', csvRes.records[2].level, 'WARN');

  // Studio Pro writes MM/dd/yyyy even on a machine whose regional settings say
  // dd.MM.yyyy (checked on pl-PL); every tool shows the date day first (wave 37).
  const spCsv = [
    'Type,TimeStamp,LogNode,Message,Cause',
    'Trace,09/27/2026 20:44:00,MicroflowEngine,[a1b2c3d4] Starting execution of microflow \'Mod.Checkout\',',
    'Trace,09/27/2026 20:44:03,MicroflowEngine,[a1b2c3d4] Finished execution of microflow \'Mod.Checkout\',',
    'Info,2026-09-27 20:44:04,Core,an ISO stamp is left as it is,'
  ].join('\n');
  const spRes = parser.parse(spCsv);
  eq('csv: the timestamp is shown day first', spRes.records[0].timestamp, '27/09/2026 20:44:00');
  eq('csv: a timestamp that is not month-first is left alone', spRes.records[2].timestamp, '2026-09-27 20:44:04');
  eq('csv: the day-first stamp reads as the right instant',
    new Date(global.mtTsToMs(spRes.records[0].timestamp)).toISOString(), '2026-09-27T20:44:00.000Z');
  // The Log Viewer read no CSV date at all until wave 37, so a Studio Pro log had no
  // request durations in Correlation Flow and no window in the Incident Report.
  const spCorr = global.logExtractCorrelations(spRes.records).groups.filter(g => g.id === 'a1b2c3d4')[0];
  eq('csv: Correlation Flow measures a request from a Studio Pro export', spCorr && spCorr.spanMs, 3000);
  const spEntries = global.logRecordsToEntries(spRes.records, spCsv, 'sp.csv');
  eq('csv: the line the viewer searches reads like the row it shows',
    spEntries[0].raw, "27/09/2026 20:44:00  TRACE - MicroflowEngine: [a1b2c3d4] Starting execution of microflow 'Mod.Checkout'");

  const plSample = path.join(__dirname, '..', '_local_assets', 'FilesForTest', 'Studio Pro Console export pl-PL 2026-09-27.csv');
  if (fs.existsSync(plSample)) {
    const plRes = parser.parse(fs.readFileSync(plSample, 'utf8'));
    eq('pl-PL export: first stamp day first', plRes.records[0].timestamp, '27/09/2026 20:43:59');
    ok('pl-PL export: every stamp reads as a time on 27 September',
      plRes.records.length > 50 && plRes.records.every(r => new Date(global.mtTsToMs(r.timestamp)).toISOString().slice(0, 10) === '2026-09-27'));
  } else {
    console.log('  (skipped: pl-PL Studio Pro sample not present locally)');
  }

  const pre = parser.parse('garbage before the log\n2026-08-10T13:29:40.100000 ' + C + '  INFO - Core: a');
  eq('preamble before the first record: skipped, not turned into a record', pre.records.length, 1);
  eq('preamble before the first record: counted as skipped', pre.skipped, 1);

  // The corpus where the two parsers disagreed. Local only — it holds real user data.
  const icDir = path.join(__dirname, '..', '_local_assets', 'FilesForTest', 'NewLogs', 'Intercom');
  if (fs.existsSync(icDir)) {
    fs.readdirSync(icDir).filter(f => /^logs_/.test(f)).forEach(f => {
      agree('NewLogs Intercom ' + f.slice(-14, -4) + ': shared parser == old Log Viewer', fs.readFileSync(path.join(icDir, f), 'utf8'));
    });
  } else {
    console.log('  (skipped: real corpus not present locally — _local_assets/FilesForTest/NewLogs/Intercom)');
  }
})();

// A server that sends the headers and half the body, then drops the socket, used
// to be counted as a clean 200 because the failed read was swallowed.
async function runPerfAbortedBodyTests() {
  const http = require('http');
  const target = http.createServer((q, r) => {
    r.writeHead(200, { 'Content-Length': '1000' });
    r.write('half');
    setTimeout(() => r.socket.destroy(), 20);
  });
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  const started = perfSession.startSession({ url: 'http://127.0.0.1:' + target.address().port + '/', mode: 'count', count: 1, concurrency: 1 });
  let stats;
  for (let i = 0; i < 50; i++) {
    await new Promise(r => setTimeout(r, 100));
    stats = perfSession.getStats(started.sessionId, 0, 0);
    if (!stats.running) break;
  }
  perfSession.stop(started.sessionId);
  target.close();
  eq('perf: a body cut off mid-transfer is one error', stats.errors, 1);
  eq('perf: a cut-off body is not counted as 200', stats.statusCounts['200'], undefined);
  eq('perf: a cut-off body is named in the status table', stats.statusCounts['Aborted body'], 1);

  // fetch() turns these down before anything is sent. A continuous run then went
  // round without ever letting a timer or another route in.
  const refused = (cfg) => { try { perfSession.startSession(Object.assign({ url: 'http://127.0.0.1:9/', mode: 'continuous' }, cfg)); return 'started'; } catch (e) { return e.statusCode + ' ' + e.message; } };
  ok('perf: a header value with "ł" is refused by name', /^400 .*"X-User"/.test(refused({ headers: { 'X-User': 'Michał' } })), refused({ headers: { 'X-User': 'Michał' } }));
  ok('perf: a header name with a space is refused', /^400 .*"X User"/.test(refused({ headers: { 'X User': '1' } })));
  ok('perf: a password in the URL is refused', /^400 .*Authorization/.test(refused({ url: 'http://u:p@127.0.0.1:9/' })));
  const blocked = perfSession.startSession({ url: 'http://127.0.0.1:9/', mode: 'continuous', concurrency: 1 }); // port 9: never sent
  await new Promise(r => setTimeout(r, 50));
  perfSession.stop(blocked.sessionId);
  await new Promise(r => setTimeout(r, 400));
  eq('perf: a run of requests that fail at once can be stopped', perfSession.getStats(blocked.sessionId).session.running, false);

  // The browser engine, with a page and a target that exist only here: 50 requests
  // of 100 ms, one of them 5 s, started 600 s after the page was opened.
  const saved = { document: global.document, fetch: global.fetch, performance: global.performance, Chart: global.Chart };
  const els = {};
  let now = 600000, tileUpdates = 0, sent = 0;
  const el = (id) => els[id] || (els[id] = { value: '', style: {}, dataset: {}, classList: { remove: () => {} } });
  Object.assign(el('pl-url'), { value: 'http://localhost/x' });
  Object.assign(el('pl-method'), { value: 'GET' });
  Object.assign(el('pl-count'), { value: '50' });
  Object.assign(el('pl-concurrency'), { value: '1' });
  Object.assign(el('pl-engine'), { value: 'browser' });
  Object.defineProperty(el('pl-stats-req'), 'innerText', { set: () => { tileUpdates++; } });
  const charts = [];
  const setGlobal = (k, v) => Object.defineProperty(global, k, { value: v, configurable: true, writable: true });
  setGlobal('document', { getElementById: el, documentElement: { getAttribute: () => 'dark' } });
  setGlobal('performance', { now: () => now });
  setGlobal('Chart', class { constructor(ctx, cfg) { this.data = cfg.data; charts.push(this); } update() {} destroy() {} });
  setGlobal('fetch', () => { now += ++sent === 20 ? 5000 : 100; return Promise.resolve({ status: 200 }); });
  global.plStart();
  for (let i = 0; i < 100 && el('pl-status').innerText !== 'Completed.'; i++) await new Promise(r => setTimeout(r, 20));
  Object.keys(saved).forEach(k => setGlobal(k, saved[k]));
  eq('perf: p99 of 50 requests shows the one that took 5 s', el('pl-stats-p99').innerText, '5000.0 ms');
  eq('perf: p50 stays the median', el('pl-stats-p50').innerText, '100.0 ms');
  const points = charts.length ? charts[0].data.datasets[0].data : [];
  eq('perf: the timeline starts at 0 s', points.length && points[0].x, 0);
  eq('perf: ...and ends with the last request', points.length && points[points.length - 1].x, 9.8);
  ok('perf: the live view is not rebuilt for every response', tileUpdates < 10, tileUpdates + ' updates');

  // `mx show-version` ends at once, and its output file closes before it does.
  const outFile = path.join(require('os').tmpdir(), 'mxdev-mxrun-' + process.pid + '.txt');
  const run = await Promise.race([
    mxt.mxRun(process.execPath, ['-e', 'console.log("11.6.0")'], { outFile: outFile }),
    new Promise(r => setTimeout(() => r('never finished'), 5000))
  ]);
  eq('mx: a run that writes to a file finishes', run.code, 0);
  eq('mx: with the whole output in it', fs.readFileSync(outFile, 'utf8').trim(), '11.6.0');
  fs.unlinkSync(outFile);
}

// ── Telemetry: Prometheus text parser (review A17) ──────────────────────────
// An ES module with no imports, so it is loaded as one rather than wrapped.
async function runPrometheusParserTests() {
  console.log('\nTelemetry — Prometheus parser');
  const pm = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'tools', 'telemetry', 'parsers', 'prometheus.js')).href);
  const one = (line) => { const r = pm.tmParsePrometheusTextDetailed(line); const n = Object.keys(r.metrics)[0]; return { name: n, s: n && r.metrics[n][0], rejected: r.rejected }; };

  let r = one('http_x{label="a,b=c"} 3');
  eq('prom: a comma and = inside a label value stay in the value', r.s.labels.label, 'a,b=c');
  r = one('http_x{uri="/api/{id}",method="GET"} 3');
  eq('prom: a } inside a label value stays in the value', r.s.labels.uri, '/api/{id}');
  eq('prom: the label after it is still read', r.s.labels.method, 'GET');
  r = one('x{a="q\\"uote",b="back\\\\slash",c="line\\nbreak"} 1');
  eq('prom: escaped quote', r.s.labels.a, 'q"uote');
  eq('prom: escaped backslash', r.s.labels.b, 'back\\slash');
  eq('prom: escaped newline', r.s.labels.c, 'line\nbreak');
  r = one('job:http_requests:rate5m{job="a"} 0.5');
  eq('prom: a recording-rule name with colons is kept', r.name, 'job:http_requests:rate5m');
  r = one('constructor 7');
  eq('prom: a metric called constructor is just a metric', r.s && r.s.value, 7);
  eq('prom: the result has no prototype', Object.getPrototypeOf(pm.tmParsePrometheusText('a 1')), null);
  ok('prom: NaN is read', Number.isNaN(one('m NaN').s.value));
  eq('prom: +Inf is read', one('m +Inf').s.value, Infinity);
  eq('prom: -Inf is read', one('m -Inf').s.value, -Infinity);
  eq('prom: exponent notation is read', one('m 1.5e3').s.value, 1500);
  r = one('m{a="b"} 12 1700000000000');
  eq('prom: a trailing timestamp is accepted', r.s.value, 12);
  eq('prom: a trailing comma in the labels is accepted', one('m{a="b",} 1').s.labels.a, 'b');
  eq('prom: an empty label set is accepted', one('m{} 4').s.value, 4);
  const mixed = pm.tmParsePrometheusTextDetailed('# HELP x y\n# TYPE x counter\nx 1\r\nthis is not a sample\nx{broken 2\ny{a="unterminated} 3\n\n');
  eq('prom: comments and blank lines are not counted as rejected', mixed.rejected, 3);
  eq('prom: valid lines around the rejected ones are kept', mixed.metrics.x.length, 1);
  eq('prom: a line with a bad value is rejected', one('m abc').rejected, 1);

  // ── A03: a missing measurement is null, not a stand-in ──
  const P = (text) => pm.tmParsePrometheusText(text);
  eq('metric: a label filter with no matching series is null, not the first series',
    pm.tmGetMetricValue(P('jetty_thread_pool_threads{state="idle"} 8'), 'jetty_thread_pool_threads', { state: 'busy' }), null);
  eq('metric: a matching series is returned', pm.tmGetMetricValue(P('t{state="busy"} 3\nt{state="idle"} 8'), 't', { state: 'idle' }), 8);
  eq('metric: NaN is no measurement', pm.tmGetMetricValue(P('process_cpu_usage NaN'), 'process_cpu_usage'), null);
  eq('metric sum: a series with value 0 sums to 0, not "missing"', pm.tmGetMetricSum(P('q{a="x"} 0'), 'q'), 0);
  eq('metric sum: a negative value (-1 = no limit) is skipped', pm.tmGetMetricSum(P('m{area="a"} -1\nm{area="b"} 5'), 'm'), 5);
  eq('metric sum: only negative values is no measurement', pm.tmGetMetricSum(P('m{area="a"} -1'), 'm'), null);

  const dv = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'tools', 'telemetry', 'derive.js')).href);
  const empty = dv.tmDeriveSample(P('# nothing useful\nfoo 1'), null, 1000).sample;
  eq('derive: no threads metric means null, not 10', empty.threadsActive, null);
  eq('derive: no thread limit means null, not 200', empty.threadsMax, null);
  eq('derive: no heap max means null, not 1 GiB', empty.heapMax, null);
  eq('derive: no heap used means null, not 0', empty.heapUsed, null);
  eq('derive: no request counter means null rate, not 0', empty.reqsRate, null);
  eq('derive: no sessions means null, not 0', empty.namedSessions, null);
  const noMax = dv.tmDeriveSample(P('jvm_memory_used_bytes{area="heap"} 104857600\njvm_memory_committed_bytes{area="heap"} 524288000'), null, 1000).sample;
  eq('derive: used heap is read from used', noMax.heapUsed, 100);
  eq('derive: with no max metric the limit stays null', noMax.heapMax, null);
  const noUsed = dv.tmDeriveSample(P('jvm_memory_committed_bytes{area="heap"} 524288000'), null, 1000).sample;
  eq('derive: committed memory is not passed off as used', noUsed.heapUsed, null);
  eq('derive: the first scrape has no rates', dv.tmDeriveSample(P('jetty_requests_total 5'), null, 1000).sample.reqsRate, null);

  // ── A04: latency from the _sum/_count of ONE family, over all its series ──
  const scrape = (a, b, extra) => P(
    'jetty_requests_seconds_sum{uri="/a"} ' + a[0] + '\njetty_requests_seconds_count{uri="/a"} ' + a[1] + '\n' +
    'jetty_requests_seconds_sum{uri="/b"} ' + b[0] + '\njetty_requests_seconds_count{uri="/b"} ' + b[1] + '\n' +
    'jetty_requests_total ' + (a[1] + b[1]) + '\n' + (extra || ''));
  // The other family is deliberately wildly different: if it were mixed in the
  // result would not match the hand calculation.
  const other = (sum, count) => 'http_server_requests_seconds_sum ' + sum + '\nhttp_server_requests_seconds_count ' + count + '\n';
  const d1 = dv.tmDeriveSample(scrape([1, 10], [2, 20], other(900, 3)), null, 0);
  const d2 = dv.tmDeriveSample(scrape([3, 20], [6, 40], other(901, 4)), d1.counters, 10000);
  eq('derive: latency is (Δsum / Δcount) over both endpoints, in ms', d2.sample.avgLatency, 200);   // (9 - 3) s / (60 - 30) = 0.2 s
  eq('derive: the request rate is the count delta per second', d2.sample.reqsRate, 3);              // 30 requests / 10 s
  const d3 = dv.tmDeriveSample(scrape([0.5, 2], [0.5, 2]), d2.counters, 20000);
  eq('derive: a counter that went down is a gap, not a negative or 0 (latency)', d3.sample.avgLatency, null);
  eq('derive: a counter that went down is a gap, not a negative or 0 (rate)', d3.sample.reqsRate, null);
  const d4 = dv.tmDeriveSample(scrape([0.7, 4], [0.7, 4]), d3.counters, 30000);
  eq('derive: the first interval after a reset is measured again', d4.sample.avgLatency, 100);       // 0.4 s / 4
  const noPair = dv.tmDeriveSample(P('jetty_requests_seconds_sum 5\nhttp_server_requests_seconds_count 9'), null, 0);
  const noPair2 = dv.tmDeriveSample(P('jetty_requests_seconds_sum 8\nhttp_server_requests_seconds_count 12'), noPair.counters, 10000);
  eq('derive: a sum without the count of its own family gives no latency', noPair2.sample.avgLatency, null);
  const idle = dv.tmDeriveSample(scrape([3, 20], [6, 40]), d2.counters, 20000);
  eq('derive: an interval with no finished request has no average latency', idle.sample.avgLatency, null);
  eq('derive: ...and a request rate of 0 (it was measured)', idle.sample.reqsRate, 0);

  // OTLP: a metric named like a property of Object is a metric like any other.
  const ot = await import(require('url').pathToFileURL(path.join(__dirname, '..', 'public', 'js', 'tools', 'telemetry', 'parsers', 'otel.js')).href);
  const otp = ot.tmParseOtelMetrics({ resourceMetrics: [{ scopeMetrics: [{ metrics: [{ name: 'constructor', gauge: { dataPoints: [{ asDouble: 1 }] } }, { name: 'toString', gauge: { dataPoints: [{ asDouble: 2 }] } }] }] }] });
  eq('otlp: a metric named constructor does not throw and is read', otp.constructor[0].value, 1);
  eq('otlp: nor one named toString', otp.toString[0].value, 2);
  eq('otlp: the result has no prototype', Object.getPrototypeOf(ot.tmParseOtelMetrics({ resourceMetrics: [] })), null);
}

// ── Logs: what is read, what is refused, what goes with what (wave 47) ──────
console.log('\nLogs: JSON format, unknown files, export, merge');
{
  const k8s = (node, level, message, ms) => JSON.stringify({ node: node, level: level, message: message, timestamp: ms });
  const T = 1679409374607; // the sample of the Mendix documentation
  const text = [k8s('M2EE', 'INFO', 'Added admin request handler', T), k8s('Core', 'ERROR', 'Failed "x"\n\tat a.b.C.d(C.java:1)', T + 5)].join('\n');
  const res = parser.parse(text);
  eq('json log: read as a live log', res.format + ' ' + res.records.length, 'live 2');
  eq('json log: level, node and time come from the keys', [res.records[1].level, res.records[1].logNode, res.records[0].timestamp].join(' '), 'ERROR Core 2023-03-21T14:36:14.607Z');
  eq('json log: a stack trace stays in its record', res.records[1].message.split('\n').length, 2);
  eq('json log: with the time kubectl puts in front', parser.parse('2023-03-21T14:36:15.1Z ' + k8s('Core', 'WARNING', 'a', T)).records[0].level, 'WARN');
  const inGrafana = parser.parse('1679409374607\t2023-03-21T14:36:14.607Z\t' + k8s('Core', 'ERROR', 'boom', T)).records[0];
  eq('json log: inside a Grafana export', inGrafana.level + ' ' + inGrafana.logNode + ' ' + inGrafana.message, 'ERROR Core boom');
  const payload = parser.parse('2026-08-10T13:29:40.1 [runtime-container/a1]  INFO - REST: body\n{"level":"gold","message":"hi"}').records;
  eq('json log: a JSON body under a record is not a record', payload.length + ' ' + payload[0].message.split('\n').length, '1 2');
  const jsonEntries = global.logRecordsToEntries(res.records, text, 'k.log');
  ok('json log: search reads the message as shown', jsonEntries[1].raw.indexOf('Failed "x"\n\tat a.b') !== -1, jsonEntries[1].raw);
  eq('json log: the export gives the lines back', global.logEntriesToText(jsonEntries), text);

  [['a CSV of something else', 'id,name,city,zip\n1,a,b,c'], ['a JSON document', '{\n "level": 2,\n "a": [1, 2, 3, 4]\n}'],
    ['prose', 'Hello, this, is, a note\nand, more, of, it']].forEach(c => {
    const r = parser.parse(c[1]);
    eq('unknown file: ' + c[0] + ' gives no records', r.format + ' ' + r.records.length, 'unknown 0');
  });
  ok('unknown file: the message names the formats', /Studio Pro console export/.test(global.mtLogUnread('unknown')) && global.mtLogUnread('live') === '');
  const lateStart = parser.parse('\tat com.a.B.c(B.java:1)\n'.repeat(80) + '2026-08-10T13:29:40.1 [runtime-container/a1]  INFO - Core: up');
  eq('a log that starts with 80 stack frames is still a log', lateStart.format + ' ' + lateStart.records.length + ' ' + lateStart.skipped, 'live 1 80');
  eq('Studio Pro rows pasted without the header', parser.parse('Trace,07/11/2026 21:21:29,Core,"a, b",').records.length, 1);

  const csv = 'Type,TimeStamp,LogNode,Message,Cause\nWarning,09/05/2026 10:00:00,Core,"SELECT ""a""\n\n  FROM ""b"" x",\nInfo,09/05/2026 10:00:01,Core,two,';
  const csvEntries = global.logRecordsToEntries(parser.parse(csv).records, csv, 'sp.csv');
  const csvBack = global.logEntriesToText(csvEntries);
  eq('Studio Pro export: written back unchanged', csvBack, csv);
  eq('Studio Pro export: 5 September stays 5 September', parser.parse(csvBack).records[0].timestamp, '05/09/2026 10:00:00');
  ok('Studio Pro export: text copied from a row is found by the search', csvEntries[0].raw.indexOf('SELECT "a"') !== -1, csvEntries[0].raw);
  const live = '2026-09-05T09:59:59.5 [runtime-container/a1]  INFO - Core: live';
  const merged = global.logSortByTime(csvEntries.concat(global.logRecordsToEntries(parser.parse(live).records, live, 'cloud.log')));
  eq('merge: a Studio Pro export and a cloud log in one order', merged.map(e => e.file).join(' '), 'cloud.log sp.csv sp.csv');
  const mixed = parser.parse(global.logEntriesToText(merged));
  eq('merge: the export of both reads back in full', mixed.format + ' ' + mixed.records.map(r => r.level + ' ' + r.timestamp.slice(0, 10)).join(', '), 'live INFO 2026-09-05, WARN 2026-09-05, INFO 2026-09-05');
  const at = (file, ts) => ({ file: file, ts: ts });
  eq('merge: an offset counts, and an entry without a date stays behind its neighbour',
    global.logSortByTime([at('a', '2026-01-01T10:00:00+02:00'), at('a', 'x'), at('b', '2026-01-01T09:00:00Z'), at('b', '2026-01-01T07:30:00Z'), at('c', '10:00:00')])
      .map(e => e.file + ' ' + e.ts.slice(11, 16)).join('|'), 'b 07:30|a 10:00|a |b 09:00|c ');
}

console.log('\nREST calls and microflows without an end');
{
  const D = '2026-08-10T10:0';
  const L = (t, node, msg) => D + t + ' [runtime-container/a1]  TRACE - ' + node + ': ' + msg;
  const req = t => L(t, 'REST Consume', 'Request content for GET request to https://api.x/a HTTP/1.1');
  const resp = (t, s) => L(t, 'REST Consume', 'Response content for GET request to https://api.x/a') + '\nHTTP/1.1 ' + s + ' X';
  const run = lines => global.wsreExtractCalls(parser.parse(lines.join('\n')).records).calls;
  const show = calls => calls.map(c => (c.status || '-') + ':' + (c.durationMs === null ? '-' : Math.round(c.durationMs)) + (c.uncertain ? '?' : '')).join(' ');
  const tail = [req('1:00.0'), resp('1:00.2', 200), req('1:10.0'), resp('1:10.2', 500), req('1:20.0'), resp('1:20.2', 200)];
  eq('rest: one call without a response does not shift the next ones', show(run([req('0:00.0')].concat(tail))), '-:-? 200:200? 500:200? 200:200?');
  eq('rest: with a known timeout the next ones are certain',
    show(run([L('0:00.0', 'REST Consume', 'Creating http client for api.x with timeout = 30s'), req('0:00.0')].concat(tail))), '-:- 200:200 500:200 200:200');
  const act = (t, id) => L(t, 'MicroflowEngine', '[' + id + '] Executing activity: {"current_activity":{"type":"CallRest"},"name":"M.F","type":"Microflow"}');
  eq('rest: so they are when the microflow made its next call',
    show(run([act('0:59.0', 'c1'), req('0:59.0'), act('1:00.0', 'c1')].concat(tail.slice(0, 2)))), '-:- 200:200');
  eq('rest: a response to a request from before the log is not given to the next call',
    show(run([L('0:59.0', 'Core', 'log starts'), resp('0:59.5', 500), req('1:00.0'), resp('1:00.2', 200)])), '200:200');
  eq('rest: parallel calls are still first in, first out', show(run([req('1:00.0'), req('1:00.1'), resp('1:00.2', 200), resp('1:00.4', 500)])), '200:200? 500:300?');

  const inc = (t, p) => L(t, 'REST Publish', 'Incoming request from 10.0.0.1: GET /rest/' + p);
  const op = t => L(t, 'REST Publish', 'Executing operation GET M.op');
  const out = (t, s) => L(t, 'REST Publish', 'Outgoing response:') + '\nHTTP/1.1 ' + s + ' X';
  const gone = L('0:30.1', 'REST Publish', 'Responding with 404 Not Found, because no operation matches /rest/gone');
  const pub = run([inc('0:00.0', 'a'), op('0:00.0'), inc('0:30.0', 'gone'), gone, inc('1:00.0', 'b'), op('1:00.0'), out('1:00.2', 200), inc('1:10.0', 'c'), op('1:10.0'), out('1:10.2', 500)]);
  eq('rest publish: one request without a response does not shift the next ones', show(pub), '-:-? 404:100 200:200? 500:200?');
  eq('rest publish: each request keeps its operation', pub.map(c => c.operation || '-').join(' '), 'M.op - M.op M.op');

  const flow = (t, what, name) => L(t, 'MicroflowEngine', '[c1] ' + what + " execution of microflow '" + name + "'");
  const step = (t, type, name) => L(t, 'MicroflowEngine', '[c1] Executing activity: {"current_activity":{"type":"' + type + '"},"name":"' + name + '","type":"Microflow"}');
  const ex = global.mftExtractExecutions(parser.parse([
    flow('0:00.0', 'Starting', 'M.Parent'), step('0:00.0', 'Start', 'M.Parent'), step('0:00.1', 'SubMicroflow', 'M.Parent'),
    flow('0:00.1', 'Starting', 'M.Child'), step('0:00.1', 'Start', 'M.Child'),
    step('0:00.2', 'RetrieveByXPath', 'M.Parent'), step('0:00.3', 'SubMicroflow', 'M.Parent'),
    flow('0:00.3', 'Starting', 'M.Second'), flow('0:00.4', 'Finished', 'M.Second'), flow('0:00.5', 'Finished', 'M.Parent')
  ].join('\n')).records).executions;
  eq('microflows: a child without a Finished record does not take its parent\'s steps', ex.map(e => e.name + ':' + e.steps.length).join(' '), 'M.Parent:4 M.Child:1 M.Second:0');
  eq('microflows: ...nor the next microflow the parent calls', ex[2].parentId, ex[0].id);
}

console.log('\nNginx: operating systems');
eq('nginx: Android, iPhone and Googlebot are what they say', [
  'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36', 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)',
  'Mozilla/5.0 (Linux; Android 6.0.1; Nexus 5X) (compatible; Googlebot/2.1)', 'Mozilla/5.0 (X11; Linux x86_64)', 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'
].map(global.nginxGetOS).join(', '), 'Android, iOS, Bot/Crawler, Linux, Mac OS');

// ── Summary ─────────────────────────────────────────────────────────────────
runXlsxAsyncTests().then(runApiEconAsyncTests).then(runNginxAsyncTests).then(runAnonTests).then(runPerfAbortedBodyTests).then(runPrometheusParserTests).then(runServiceWorkerTests).then(runSeedSchemaTests).then(function () {
  console.log('\n' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed === 0 ? 0 : 1);
}, function (err) {
  console.log('  ✗ async suite crashed — ' + (err && err.stack || err));
  console.log('\n' + passed + ' passed, ' + (failed + 1) + ' failed');
  process.exit(1);
});
