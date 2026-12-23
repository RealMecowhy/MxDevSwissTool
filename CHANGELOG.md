# Changelog

Every version of MxDev Swiss Tool, newest first.

This records what the [GitHub Releases](https://github.com/RealMecowhy/MxDevSwissTool/releases)
page cannot: **23 of these versions were never published as releases.** They
shipped as commits — most of `v1.19.0`–`v1.30.0` was written offline over four
days in late July and reached users in one batch. Those are marked *(no release
published)*: the feature is in the tool, there is simply no ZIP carrying that
number. Anyone reading the Releases page alone sees a jump from v1.18.1 straight
to v1.30.1 with eleven versions' worth of work unaccounted for.

Dates are release dates where a release exists, commit dates otherwise.

---

## v1.81.0 — 2026-12-23

**Test data, load tests, database advice and the small tools give correct
results.** Fixes only.

The Data Factory needs the new bridge: restart the tool after the update.

### Fixed

**Data Factory**

- **Ids in the SQL script belong to their own entity.** All tables shared one
  counter, so orders could get ids of customers. The script now continues the
  Mendix sequence of each entity. For Mendix 10 and newer it also moves that
  sequence, so the app does not give out the same ids again. When the number of
  the entity is not known, the script says so. As before, use it on a
  development database only.
- **"Unique" gives different values that fit the column.** Numbers could overflow
  an integer column and shortened texts could repeat. When there are not enough
  different values, you get a message.
- **A specialised entity gets its rows in the tables of its generalisations too.**
  An enumeration without values stays empty (NULL), not an empty text.
- **A pasted `CREATE TABLE` keeps columns named `key`, `index` and `period`,** and
  its text lengths and decimal places are respected.

**Database advice**

- **Index Advisor: no longer calls an index redundant when it is not.** It compares
  sort direction, operator class, collation and INCLUDE columns as well. An index
  that repeats the primary key is always found.
- **SQL Explain: names the table and column the filter belongs to,** also for bitmap
  scans and aliases. It reads JSON plans, the form Mendix logs. A text that is not a
  plan is refused instead of "analyzed successfully". A sort key from the plan is
  shown as text and can no longer run as HTML.

**REST Load Tester**

- **p99 of a small run includes the slowest request,** the time axis starts at 0 s,
  and a run of thousands of requests in the browser no longer slows the page down.
- **OpenAPI import: `$ref` in parameters, bodies and paths is followed.** One that the
  document does not contain is named. Types such as `["integer","null"]` stay
  numbers, and schemas that refer to each other no longer freeze the tab.
- **Message Factory: a field set to Keep is sent exactly as pasted.** Long ids, `1.10`
  and `&amp;` changed. A generated date has the form of the ISO date in the sample.

**OData, diagram, HAR**

- **OData Query Builder: dates, `null` and enumeration values are written the way
  Mendix expects,** with one slash before the entity and expands nested the v4 way.
  The tool and its Help now say that it builds OData v4 only.
- **Domain model diagram: two entities with the same name in different modules are two
  boxes,** shown as `Module.Entity`. Find entity also works on the canvas.
- **HAR analyzer: calls of newer Mendix clients are named by their query or operation
  ID.** "Duplicate calls" now means the same request sent again; different operations
  are no longer reported.

**Small tools**

- **JWT Decoder:** roles inside objects (Keycloak) are readable. A token whose `nbf` is
  in the future is "Not Valid Yet". A token without `iat` no longer shows 1970.
- **Timestamp Converter:** the local time shows the offset that applied on that date.
  Seconds before 2001 and negative values are read.
- **Thread dump:** a text that is no thread dump is named as such, and a dump with a
  deadlock is never called healthy.
- **Memory Inspector:** histograms from JDK 9 and later are understood.
- **Excel Converter:** an elapsed time such as `[h]:mm` comes out as `27:30:00`, not as
  a date in 1900.
- **Markdown:** code stays as typed, and an empty table cell stays in its column.
- **Encoder:** pasting never switches the tab. A line above the fields says when the
  text looks like the other encoding.
- **Sanitizer:** all 18 Polish letters are restored, also from Windows-1250. Correct text
  such as `SMÅ BARN` is left alone.
- **Regex Tester:** an empty match counts as a match.

---

## v1.80.0 — 2026-12-23

**Logs: results you can rely on, and a search that does not freeze.**

### Added

- **Logs of Mendix on Kubernetes in JSON format** (`runtimeLogFormatType: json`)
  are read in all log tools, also from `kubectl logs --timestamps` and inside a
  Grafana export. They used to be taken for a CSV, with levels such as
  `{NODE:M2EE`.

### Fixed

- **A file that is not a log is named as such.** Any CSV, JSON or text used to
  give garbage rows. A log that starts with 50 or more lines of a stack trace is
  no longer shown as empty.
- **Log Viewer: typing in the search box no longer freezes the page.** On a 66 MB
  log every letter took up to 1.5 s. The filter now runs when you pause, and one
  very long message no longer slows down the whole list.
- **Log Viewer: Export Filtered of a Studio Pro log keeps its dates.** Opened
  again, 5 September became 9 May. The export is a `.csv` with the original rows.
- **Log Viewer: merged files are in the right order** when one of them is a Studio
  Pro export or carries a time zone offset.
- **Log Viewer: a click on a slow query shows as many rows as the card counts.**
  It showed none when the SQL had several lines.
- **REST & WS Extractor: one request without a response no longer shifts all the
  later ones.** Fast calls showed a minute, and a status 500 stood at the wrong
  call. This holds for outgoing and incoming REST calls.
- **Microflow Tracer: a sub-microflow without an end in the log** no longer takes
  over the next steps of the microflow that called it.
- **Nginx: the Log Stream no longer reloads itself in a loop.** The list jumped to
  the top, and with IP Geolocation on the client addresses were sent out again
  and again. Each address is now sent once per session.
- **Nginx: a click on a path in the 404 table** includes its requests with a query
  string. "Parsed Successfully" counts the lines that could not be read. Android,
  iPhone and bots are no longer counted as Linux or Mac OS.
- **Timeline Correlator: large logs** no longer end with "Maximum call stack size
  exceeded".

---

## v1.79.0 — 2026-12-23

**The update and the local bridge no longer get stuck.** Fixes only.

If the tool sits in a folder with a letter such as "ł" in its path, install this
version by hand once: the update to it is still done by the old version.

### Fixed

- **Update: works in any folder.** With a letter outside ASCII in the path
  (`C:\Users\Mikołaj`) nothing was copied, and the bridge did not start again.
- **Update: a file in use no longer blocks it.** The copy waited for that file
  practically forever and left a mix of two versions. A file that is in use is
  now named before anything changes. If the copy still fails, the old version is
  put back and started, and the dialog says that the update was not applied.
- **Update: the bridge no longer deletes its own download.** It clears the update
  folder 10 seconds after the start, also when an update was already running.
- **Launcher: a download of Node.js that was cut off is not used.** It was picked
  at every start and never ran. The download is now checked against the checksum
  from nodejs.org, and a damaged copy is reported.
- **Developer Studio: finds a running app with "ł" or an apostrophe in its path.**
  A folder that does not exist is an error now, not a project without data.
- **REST Load Tester: a continuous run can always be stopped.** A header with
  "ł" in it, a space in a header name or a password in the URL froze the whole
  bridge. Such a request is refused before the start, with the reason.
- **Security Matrix: no longer runs forever** when the project is being saved or
  Node.js is older than 22.5.
- **Live log tail: a line written in two portions is one line,** and a letter
  such as "ł" is not cut in half. The tail also works on a drive that sends no
  change notifications.
- **The bridge starts when port 4318 is taken.** Only the OpenTelemetry receiver
  stays off, and "Bridge online" says so.

---

## v1.78.0 — 2026-12-23

**The formatters change the layout and nothing else.** Fixes only. Formatted
text used to look right and could still differ from what you pasted.

### Fixed

- **SQL Formatter: the second subquery on a line is no longer lost.** With two
  CTEs, two control characters stood in its place. "Copy for EXPLAIN" in the Log
  Query Extractor uses the same formatter.
- **SQL Formatter: a `--` comment no longer swallows the next column.** It stays
  at the end of its line. Minify writes it as `/* */`, because on one line it
  commented out the rest of the query. The `;` that "Analyze in Query
  Intelligence" adds goes behind such a comment.
- **SQL and OQL Formatter: a name is not a keyword.** `o.offset` and
  `sales$set` were broken over two lines, and `o.End` became `o.END`.
- **JSON Formatter: numbers stay as written.** `17732923532771331` was shown
  and copied as `…332`, under a "Valid JSON" badge, and `1.10` as `1.1`. Keys
  that look like numbers no longer move to the front.
- **JSON Formatter: a key that appears twice is shown twice** and marked with a
  "Duplicate key" badge. The first value used to disappear.
- **XML Formatter: Copy and Minify give valid XML.** `&amp;` and `&lt;` came out
  as `&` and `<`, and the declaration and the DOCTYPE were dropped. Text with
  tags in it, CDATA and spaces inside a value stay as they are.
- **JSON and XML Formatter: Copy after Minify copies the minified text.** It
  copied the indented one.
- **REST & WS Extractor: a copied body is the body that was sent.** An XML body
  was copied with the folding arrows in it, and a JSON body with rounded
  numbers. The Client Traffic Analyzer shows the numbers as sent, too.
- **Microflow Expression Formatter: no spaces inside names.**
  `Sales.OrderStatus.Open` became `Sales . OrderStatus . Open`, and comments
  were taken apart.
- **XPath Formatter: `$currentUser`** no longer becomes `$ currentUser`.
- **OQL ↔ SQL Translator: aliases, text values and comments are left alone.**
  `C.Name` became `c$name` and `'Invoice.Final'` became `'invoice$final'`. In an
  association join, `AS o` gave a table named `AS`, and a join on the same line
  was glued to the word before it.
- **XPath → OQL: a filter on another entity is not put on the first one.** The
  part that cannot be translated is named in a comment and stops the query from
  running. The same goes for `contains(Name, $Search)`, which searched for the
  text "$Search".

---

## v1.77.1 — 2026-12-22

**The parsers no longer show what the input does not say.** Fixes only, from a
review of the parsers and from real logs.

### Fixed

- **PostgreSQL health works on PostgreSQL 17 and later.** The bridge asked for
  `buffers_backend`, which version 17 removed from `pg_stat_bgwriter`, so the
  whole call failed. The column is not asked for there and the screen shows "—".
- **Nginx: an address is no longer read as a response time.** The default `main`
  log format ends with `"$http_x_forwarded_for"`, and `10.1.2.3` became 10.1
  seconds in the slowest URLs. A response time written after that address is read
  now, and when an upstream list holds several (`"0.001, 0.250"`) they are added
  up.
- **Nginx: behind a proxy the client is the forwarded address,** so unique IPs
  and scanner sources count clients. This applies when the line starts with a
  private address. A public address is kept, because anyone can send an
  `X-Forwarded-For` header with any address in it.
- **Nginx: a missing response time is not 0 ms.** Averages and percentiles use
  the timed lines only, and a log without times says so.
- **Nginx: the Timeline Correlator shows the request that matched.** With an
  access log out of time order it showed a different one next to the event.
- **An error log of Nginx is no longer read as a Mendix log.** Its `client:` and
  `server:` fields became the time and the log node of a record. The Log Viewer
  and the Log Query Extractor now say that the Nginx Log Analyzer reads it.
- **Log Viewer: a file it cannot read no longer hides the log on screen.** The
  message took the place of the rows. It is a notice now, also when the file is
  dropped over an open log, where nothing was said at all.
- **A Mendix Cloud start is no longer an error.** "oom" counted inside a word, so
  the buildpack's "Headroom: 0%" line became an ERROR record at every start.
- **Thread dump: a lock chain is not called a deadlock.** Only waits that close
  into a circle are one. The tool finds the circle itself and names its threads,
  because Mendix's own JSON dump lacks the JVM's "Found N deadlock" line. Chains
  are listed apart, on the screen and in the Incident Report.
- **Memory Inspector: no made-up "Old Gen Usage".** A class histogram holds no
  such figure; the card says N/A and points to the GC log or the JVM metrics.
- **OpenTelemetry: a metric named `constructor` or `toString`** no longer stops
  the parser.

---

## v1.77.0 — 2026-12-22

**What is labelled anonymized is anonymized, and a report counts every error.**
Fixes only, found by running the tool on real captures and logs.

### Fixed

- **Anonymizer: secrets inside a HAR.** The password a Mendix login carries in
  its request body stayed readable, because the quotes around it are escaped
  there. In a HAR saved by Chrome the `Cookie`, `Authorization` and token headers
  stayed too: name and value sit on separate lines, which the rule did not
  expect. Both are masked now, together with the parsed cookie list. If you
  shared a HAR anonymized with an earlier version, check it for these.
- **Anonymizer: a masked HAR is valid JSON again.** The long decimals of the
  timings were taken for Mendix object IDs.
- **Anonymizer: a quoted secret is masked whole.** `"password": "two words"` used
  to keep part of the value or all of it. `DB_PASSWORD=`, `DatabasePassword:` and
  similar names now count as secrets.
- **Anonymizer: keywords that start or end with a letter such as Ł or ć** are
  found, and so are shortened IPv6 addresses (`2001:db8::1`).
- **Log Viewer: *Copy anonymized* uses the Anonymizer's rules.** It had five of
  its own and left tokens, passwords and cookies in the copied text. The same
  value now gets the same placeholder (`[EMAIL-1]`), as in the other exports.
- **Incident Report counts every error in the window.** Only the first 1,000 log
  entries were counted, so a report could say "0 errors" while the log had them.
  When there are more entries than that, errors and warnings are kept first.
- **Log Query Extractor and REST & WS Extractor show log text as text.** HTML in
  a statement, a bound parameter or a URL was inserted into the page.
- **Nginx: *Clear* also empties what the Incident Report reads,** and the list of
  dates. Requests of the cleared file could end up in the next report. A stream
  filter that matches nothing now adds nothing, instead of everything.
- **Nginx: the time window works for Mendix Cloud router logs,** in the Incident
  Report and in *SQL in window*.

---

## v1.76.0 — 2026-10-18

*This release also carries v1.75.0, v1.74.0 and v1.73.0 below, which were not
published separately.*

**The small utilities no longer put the session at risk.** Text Diff, the Regex
Tester and the Markdown preview share a tab with whatever logs you have loaded;
none of them can freeze that tab any more, and none does more than it says.

### Fixed

- **Text Diff handles big files with small changes.** The lines both texts start
  and end with are set aside before comparing, so two 20,000-line files that
  differ in a few neighbouring lines compare at once. When the changed part is
  still too large (more than 25 million line pairs, about 5,000 × 5,000 lines)
  the tool says so, with both line counts, instead of freezing the tab. Changes
  scattered across a very large file can still hit that limit: compare a smaller
  section.
- **Text Diff: a large changed block is listed as removed and added lines**
  rather than paired up line by line, which is what used to take seconds.
- **Text Diff: synchronised scrolling was wired again on every visit** to the
  tool, so after twenty visits one scroll did the work twenty times.
- **A regex that backtracks without end is stopped after 2 seconds.** Matching
  runs off the main thread; a pattern such as `(a+)+$` on a long input used to
  freeze the whole tab, and now ends with a message naming the likely cause.
- **Regex Tester says which engine it runs.** It runs the browser's JavaScript
  engine, not Java, and the panel now lists the differences that matter in
  Mendix: possessive quantifiers and atomic groups are errors; `\Q…\E`, `\A`,
  `\z` and `\Z` are silently read as plain letters; inline flags such as `(?i)`
  go in the flags field; Java's `$0` and `${name}` in a replacement are `$&` and
  `$<name>`.
- **Markdown preview: links and images are limited to safe addresses.** Only
  `http`, `https`, `mailto`, anchors and relative paths become links; anything
  else (`javascript:`, `data:`, `file:`) stays as the text you typed. Links open
  without access to the page that opened them.

### Changed

- **Regex replace has its own switch.** *Replace matches with* turns the preview
  on; an empty replacement is now a real one and removes every match. Typing a
  replacement turns the switch on by itself.
- **Markdown preview does not load images from other hosts by itself.** Such an
  image shows as a button, *External image — click to load*. *Export HTML* and
  *Copy HTML* still produce the document with its images.

---

## v1.75.0 — 2026-10-18 *(no release published)*

**What leaves the app is what you meant to share.** Reports and exports can be
anonymized on the way out, a saved request no longer carries its secrets, and
the offline cache holds the app's own files only.

### Added

- **Anonymize before export** in the Incident Report, and **Anonymize exports**
  in the Log Query Extractor (CSV, Markdown and HTML). E-mail addresses, IP and
  MAC addresses, UUIDs, Mendix object IDs, card numbers, tokens and secrets are
  replaced with placeholders such as `[EMAIL-1]`; the same value gets the same
  placeholder across the whole file. Timestamps and numbers stay. Both are off
  by default. The rules are the Log & Text Anonymizer's own — one piece of code
  now serves the tool and the exports. Names and free text are not recognised,
  so a report still needs reading before it is shared.
- **The Incident Report counts before you download.** With the box ticked, a
  line under it says how many values of each kind the current window and
  sources contain, and the report itself states how many were replaced.
- **Backup Settings asks about the Load Tester preset.** The preset is a saved
  request (URL, headers, body, sample message), not a preference, so the backup
  file leaves it out unless you tick *Include the Load Tester preset*. A file
  that contains one is restored as before.

### Fixed

- **A Load Tester preset is saved without secrets.** Only header values were
  masked; a key in the query string, a password in the body or a token in the
  Message Factory sample went to browser storage — and into the backup file —
  as typed. They are now saved as `[SECRET]`, by the Anonymizer's secret rules
  and by name (`token`, `secret`, `password`, `api key` as a query parameter,
  a JSON field or an XML element). The message after saving says how many
  values were left out. `{placeholders}` in the URL are kept and the form is
  not changed. A secret under a name the rules do not know is still saved.
- **The offline cache stores the app's own files and nothing else.** The service
  worker used a list of routes *not* to cache, so every GET route missing from
  it had its response stored: an OpenAPI document fetched through the bridge,
  the project's security model, a Prometheus endpoint on another origin. The
  rule is now the other way round — this origin and a file from the app's own
  list — and everything else goes straight to the network. Entries stored by
  earlier versions are removed when this version activates.

### Removed

- `public/js/worker-anonymizer.js`, an unused copy of the Anonymizer's rules
  that was shipped and cached but never run.

---

## v1.74.0 — 2026-10-18 *(no release published)*

**Telemetry tells the truth: a missing measurement looks like a missing
measurement, and every number on the dashboard has one meaning.** Where the
dashboard used to draw a line it now may show a gap; that is intended.

### Fixed

- **No more invented values.** A scrape without a thread pool showed 10 / 200
  threads, one without a heap limit showed a 1 GiB heap (and could raise a heap
  alert against it), and a missing counter drew a request rate of 0. Each is now
  empty: a dash on the card, a break in the chart line, no alert.
  Heap used is no longer taken from *committed* memory, and a label filter that
  matches no series (asking for *busy* threads and getting the *idle* count) now
  returns nothing instead of the first series.
- **Average latency comes from one metric family.** It is the change in the
  `_sum` divided by the change in the `_count` of the same family (Jetty, else
  the HTTP server timer), over all its series. A counter that goes backwards
  because the runtime restarted is a gap, not a 0 or a negative spike, and an
  interval in which no request finished has no average.
- **The Prometheus parser follows the format.** A comma, `=` or `}` inside a
  label value (`uri="/api/{id}"`), escaped quotes, metric names with `:`, a
  trailing timestamp and `+Inf` are read correctly; a metric named
  `constructor` is just a metric. *Metrics Inventory* reports how many lines it
  could not read.
- **One request per polling channel.** An endpoint slower than its interval used
  to collect a queue of identical requests, and an answer arriving after you had
  changed profile or disconnected still updated the dashboard. A busy channel
  skips its tick, stale answers are dropped, and every poll has a 15 s timeout.
- **`/postgres` gives up.** The statistics route used its own connection
  settings with no connect timeout, so a host that did not answer hung every
  8-second poll. It now shares the 8 s connect timeout of the other Live DB
  routes and caps each statement at 10 s.

### Changed

- **OTLP metrics are counted, not stored.** The Bridge kept up to 50 metric
  payloads (20 MB each) that nothing read. It now answers 200, counts them, and
  the Bridge popover says they are not displayed — the dashboard takes metrics
  from the Prometheus endpoint. The unused `GET /otel/metrics` route is gone.

---

## v1.73.0 — 2026-10-18 *(no release published)*

**Results you can trust: the numbers and ranges now match what actually
happened, plus a handful of small holes closed.**

### Fixed

- **REST Load Tester: a cut-off response is an error.** A server that sent the
  headers and half the body used to be counted as a clean 200. It is now an
  error with the status *Aborted body*.
- **REST Load Tester: percentiles up to the 300 s timeout.** The histogram
  stopped at 10 s, so every slower request looked like exactly 10 s. It now
  resolves 500 ms bins up to 60 s and 5 s bins up to 300 s; a percentile beyond
  that is shown as a lower bound (`≥`).
- **REST Load Tester: a saved preset restores an empty body and empty headers**
  instead of leaving whatever was typed since.
- **Incident Report: the window includes the last second of data.** The
  automatic end was cut to the whole second below the last entry; it is now
  rounded up (and the start down).
- **JWT Decoder reads UTF-8.** Polish letters and emoji in a token's claims no
  longer appear as mojibake.
- **Telemetry Metrics Inventory escapes metric names, labels and values**, so a
  label from an endpoint can no longer inject markup.
- **Mock Server refuses a status outside 200–599** (such as `000`), which used to
  crash the Bridge on the next request, and a failure while answering no longer
  ends the process.
- **A damaged settings backup cannot stop the app from starting.** Values of the
  wrong shape are skipped on import and ignored when read.
- **Live DB: `--` and `/*` inside string literals and quoted identifiers are no
  longer treated as comments** before EXPLAIN. A CTE containing the word
  `update` in a literal is accepted; a real data-modifying CTE is still refused.

### Changed

- **Releases are tested and signed or not published.** The release workflow now
  runs lint and the full test suite before packaging and fails when the signing
  key is missing. CI installs with `npm ci`, and the browser smoke test fails
  instead of skipping when it runs in CI without a browser.

---

## v1.72.0 — 2026-09-27

**Log Viewer Insights: warnings and errors grouped by what caused them.**

### Added

- **Error mechanisms card.** Warnings and errors that no other Insights card
  took are grouped by the Mendix Error Decoder's rule, not by their text, so a
  404 for every file name or a null-ID retrieve for every object is one row.
  Measured on ten apps' logs: a median of 44% fewer rows than grouping by
  message. Each row filters the stream to exactly that mechanism (a banner says
  so) and has *Decode*, which opens its first entry in the Error Decoder.
  Entries no rule explains are one *unrecognized* row that is always listed.
  Request-state bloat, missing parameters, TaskQueue failures and slow queries
  keep their own cards and are not repeated. The card appears only when the
  decoder recognizes at least one entry.

---

## v1.71.0 — 2026-09-27

**Developer Studio: analyse a project file with no app running, and no more
scanning in the background.**

### Added

- **Analyze project.** The start screen has two ways in: *Running app*, as
  before, and *Project file (.mpr) — no app needed*. Give it the project folder
  or its `.mpr` and it runs Project File, Dead Code, Integrations, Modules and
  Navigate one after another behind one progress bar — the Security Matrix too,
  if ticked (about a minute more). The result opens as a *Project*: only the
  model views, the runtime-only cards hidden, and *Export handover summary* in
  its header. A view that fails is listed with its reason; the rest still run.
  Tried on a Mendix 11 project with the matrix (about 100 s) and a 175 MB
  Mendix 9 project without it (39 s).

### Changed

- **Running apps are found when Developer Studio opens and on *Scan again* —
  never on a timer.** It used to look every 3 seconds while unconnected, and
  every look starts a PowerShell process on the bridge. Connecting is always a
  click; the text that promised an automatic connection is gone.

### Fixed

- **Leaving Developer Studio and coming back dropped the connection** and the
  Security Matrix already generated, so a handover summary exported afterwards
  left the matrix out. The connection and the matrix now stay.

---

## v1.70.0 — 2026-09-27

**Studio Pro CSV exports: dates day first, and the Log Viewer reads them.**

### Fixed

- **A Studio Pro CSV export lost its times in the Log Viewer's Correlation Flow
  and in the Incident Report.** The Log Viewer read only ISO timestamps, so a
  request had no duration and the report could not fill its time window. The
  timeline and Gantt already worked through a fallback, which is how the gap
  stayed hidden.
- **The Log Viewer's date filter was always empty for a CSV export.** It
  recognized ISO dates only; it now lists the export's day as well.

### Changed

- **Dates from a Studio Pro CSV export are shown day first: `27/09/2026
  20:43:59`.** Studio Pro writes them month first (`09/27/2026`) whatever the
  Windows regional settings are — checked on a Polish-locale machine, whose own
  short date is `27.09.2026`. Every log tool, the Incident Report, search and
  the date filter use the day-first form.
- One timestamp reader for every log tool, next to the shared parser, instead
  of three copies that had drifted apart (the missing CSV support above was one
  copy falling behind the other two).

---

## v1.69.0 — 2026-09-27

**One parser for every log tool, and a log loaded once is parsed once.** The Log
Viewer used to carry a parser of its own; the two disagreed, and the Query
Extractor, Microflow Tracer and REST & WS Extractor could not read some logs the
Log Viewer could.

### Fixed

- **Container-supervisor lines no longer vanish** in the Query Extractor,
  Microflow Tracer, REST & WS Extractor and the Nginx correlator. Lines like
  `[runtime-container/…] "program exited" program=runtime` carry a timestamp but
  no level; the shared parser glued them onto the record above. On one real app
  that was 266 records across three days. They are records of their own now, and
  one that reports a crash or a failure is an ERROR.
- **On-premises and local Studio Pro runtime logs** (`2024-01-15 09:12:34.567
  INFO - Core: …`, no `[source]` bracket) are read by every log tool. The shared
  parser took such a file for a CSV export: a 21,624-record on-premises log came
  out as 1,175 garbled records. Only the Log Viewer read it correctly before.

### Changed

- **The Log Viewer reads through the shared parser.** Measured on ten production
  apps (1,660,937 records) it shows exactly what it showed before, record for
  record; a test keeps the old algorithm as the reference. Two visible
  differences: a Studio Pro CSV row is numbered by its line in the file, as an
  editor numbers it, and lines before the first log record are skipped instead
  of being shown as one "Raw" entry.
- **"Open in…" hands over the parsed records, not only the text.** The next tool
  builds its view straight from them. Loading a 69 MB TRACE log in the Log
  Viewer, passing it to the Query Extractor, Microflow Tracer and REST & WS
  Extractor and building an Incident Report took about 16.5 s; it now takes
  about 11 s.
- **Incident Report: "Load from Data Hub".** A log tool with nothing loaded no
  longer has to be skipped when the Data Hub holds a log it has not seen: one
  click fills that source from the parsed records, without leaving the report. A
  time window the report filled in by itself widens to take the new source in; a
  window you typed stays as it is.
- Parsing a log takes about 16% longer (7.4 s instead of 6.4 s for 3.1 GB), the
  cost of recognizing the extra line shapes; it is more than repaid by parsing a
  file once instead of once per tool.

---

## v1.68.0 — 2026-09-27

**One wave of accessibility and consistency: every field has a name, every number
reads the same, and no browser dialog is left.** This release also carries
v1.66.0 and v1.67.0, which were never published on their own.

### Accessibility

- **Form fields had no name a screen reader could read.** Of 102 fields visible
  across the tools, 41 had no accessible name at all ("edit text") and 51 were
  named only by their placeholder, which disappears as soon as you type. Every
  field now takes its name from the caption next to it; the 13 with no caption
  got one. A browser test fails if a visible field is ever unnamed again.
- **The tool name is the page heading** (`<h1>`), and the browser tab carries it
  too (*Mendix Log Viewer — MxDev Swiss Tool*), so a tool switch is announced and
  the history is readable.
- **Tab strips are exposed as tabs.** None of the 20 strips had the roles, so the
  selected state most tools already set was ignored by screen readers.
- **No text below 11.5 px.** 34 places were set between 9.3 and 10.9 px — the Data
  Factory step labels among them. The smallest size is now one token, and a test
  fails on anything smaller.

### Changed

- **Numbers read the same everywhere:** `48,499`. The Nginx Analyzer wrote
  `48 499`, the REST Load Tester grouped with spaces, and eight other tools
  followed the machine's locale — so one report could show three formats.
- **Log Viewer time range uses time fields** (hours, minutes, seconds). `9:00`
  can no longer be typed and silently hide every line; an unfinished entry
  filters nothing.
- **Incident Report checks its time window on the field.** A value that does not
  fit `YYYY-MM-DD HH:MM:SS`, or an end before the start, is marked when you leave
  the field, with what it expects written underneath — not only by a message at
  *Generate*, and a reversed window no longer produces an empty report.
- **In-app confirmation instead of the browser's `confirm()`.** Buttons say what
  they do (*Replace*, *Draw all*). The Data Hub now asks only before replacing
  data in a tool that has no Undo; the Log Viewer is not asked twice — it offers
  *Undo* after the replace.
- **The Bridge indicator opens a panel.** Offline: what works without the bridge,
  what needs it and how to start it. Online: version, the OTLP receiver and which
  log file is being tailed. The label no longer wraps on narrow windows.
- **Metrics & Telemetry uses the shared Live database connection.** Its own five
  fields are gone: connect once — in the Query Extractor, Index Advisor,
  Architecture, Data Factory or here — and it is filled in everywhere. A
  successful *Connect* loads the PostgreSQL stats straight away.
- **API Economics moved to Data & Format**, next to the JSON Formatter, instead of
  a section of its own.

### Fixed

- **A host typed in one Live database bar did not show in the others** until the
  connection status changed.
- **Incident Report accepted trailing text in a date** —
  `2026-09-20 10:00:002026-09-20 9:00` was read as its first 19 characters.
- **A log line appended just after the bridge started tailing a file could be
  lost**: the initial read of the file's last lines replaced the buffer when it
  finished, dropping anything read in the meantime. It also read one byte past
  the end it had measured.

### Removed

- **WASM Profiler.** It was hidden from the sidebar and Home and reachable only
  through search — a tool nobody could find is not worth keeping. A saved link
  to it opens Home.

---

## v1.67.0 — 2026-09-27 *(no release published)*

**What the tool keeps, what it may hit, and how much it will hold.**

### Security

- **REST Load Tester presets stored header secrets.** *Save preset* wrote the
  Headers box verbatim into browser storage — and *Backup Settings* exports that
  storage to a file. Values of credential headers (`Authorization`, `Cookie`,
  anything named like a token, secret, API key or password) are now saved as
  `***`; the names stay, so the preset shows what to fill in again. The form itself
  is not touched. The Backup dialog now says the saved request is in the file.
- **A load test against your own network needed no confirmation.** Only external
  hosts asked for the *I am authorized to load-test this target* tick, so 200
  threads could go to a `10.x` or `192.168.x` server — typically a shared test or
  acceptance system — with one click. Now only this machine (`localhost`,
  `127.x`) runs without the tick. The thread ceilings are unchanged.

### Fixed

- **The REST Load Tester defaulted to the browser engine** even with the bridge
  running, and a browser-engine run against another origin fails on every request,
  because a Mendix REST service sends no CORS headers — which reads as a dead
  server. With the bridge online the bridge engine is now the default, and a
  browser-engine run against another origin warns first, offering *Use the Bridge*
  or *Run in browser anyway*.
- **A `.mpr` project stayed in memory for the life of the bridge.** The one-minute
  cache TTL was checked only on the next read, so opening a large project once kept
  it: ~340 MB of heap for a 175 MB `.mpr` (measured), still held a minute later. It
  is now dropped when the TTL runs out — 4 MB of heap left after the same minute.
- **A `.gz` log or an `.xlsx` workbook could take the tab down.** Neither checked
  how much it inflated to; a 30 MB download of plain text can be 600 MB. Both now
  count bytes as they decompress and stop at 512 MB with advice (split the file, or
  export a narrower range) instead of the tab dying.

---

## v1.66.0 — 2026-09-22 *(no release published)*

**Features that looked alive and were not, and a test that catches the next one.**

### Removed

- **The OData Builder's *Test* button.** It called a bridge route that had been
  removed months earlier, so every click failed — while four test suites stayed
  green, because each side was tested and the seam between them was not. *Copy URL*
  plus the REST Load Tester do the same job properly. A new check in the smoke test
  reads every bridge path the frontend calls and fails if the bridge does not serve
  it; it was red on this button before the removal.

### Fixed

- **The Telemetry log path field was ignored.** It was read and then never sent, so
  the live tail only ever looked for a log in the bridge's own folder — where none
  exists. The path you enter is now what the bridge tails (a new `POST /logs/watch`:
  absolute path, an existing `.log` or `.txt` file). Left empty, the tool says so
  instead of showing *Not found*. Worth knowing: a local run in Studio Pro logs to the
  Console, not to a file — none of the 13 local projects checked had one — so the
  tail is for on-premises logs, file log subscribers and logs copied from a server.
- **The SQL Formatter's *Split / Raw / Result* switched the wrong panel.** Its
  container shared an id with the OQL Translator's, so the buttons acted on the
  Translator. The browser smoke test now fails on any duplicated id.
- **Bridge errors reported success.** `sendError` defaulted to HTTP 200, so a failed
  database query looked fine to anything checking the status. Errors are now 500 by
  default, 502 when the database or an upstream fails, 503 when the optional `pg`
  module is missing. Developer Studio reads the message out of the error instead of
  showing a bare *DB Query failed*. An oversized request now actually receives its
  413 — the socket used to be torn down before the answer was written.
- **Telemetry kept polling a database that did not answer**, every 8 seconds, for as
  long as the tab stayed open. A failed background refresh now pauses and says so;
  *Connect & Refresh* resumes it. Database error messages are escaped before display.
- **"Start it with `npm run bridge`"** — six messages named a script that
  `package.json` never had. They now share one wording: start
  `Start-MxDevSwissTool.bat`, or `npm start` from the tool folder.
- **The welcome tour promised "25+ tools".** The number now comes from the tool
  registry.
- The update checker addressed the bridge with relative URLs, which failed under the
  Vite dev server; it now uses the bridge's address like the rest of the app.

---

## v1.65.0 — 2026-09-22

**Security hardening of the local bridge and the Nginx Analyzer.** Nothing new to
learn; everything here closes a way in.

### Security

- **The Nginx Analyzer executed markup from the log.** A `Referer` header or a
  request path is whatever the client sent, and the dashboard tables wrote them
  into the page unescaped — an access log line carrying
  `Referer: <img src=x onerror=…>` ran that script in the tool's page, which holds
  the bridge token. Reproduced before the fix through both fields. Every
  log-derived value in the dashboard, the active-filter chips, the error-log IP
  table and the date filter is now escaped, and the click-to-filter handlers pass
  values through a JS-then-HTML escape instead of a bare quote replacement. The
  browser smoke test loads such a log and fails if the payload runs.
- **The bridge now refuses requests addressed to any other name.** It listened on
  `127.0.0.1` only, but a page on the internet can reach loopback through DNS
  rebinding, and the bridge answered it — `/status` included, which hands out the
  session token. Both ports (9999 and the OTLP collector on 4318) now answer
  **403** unless the `Host` is `localhost`, `127.0.0.1` or `[::1]`. Measured
  before the fix: current Chrome (153) blocks a public page from reaching
  localhost and Firefox (156) asks for permission, so this is hardening for
  older browsers and for anyone who clicked *Allow* — not an open door on an
  up-to-date one.
- **The database password no longer reaches the browser.** `/detect-project`
  returned the project's `config.json` verbatim, password included, and Developer
  Studio sent it back to `/postgres`. The password is now masked (`***`) in that
  answer, and the bridge reads it from `config.json` itself when Developer Studio
  asks for the database metrics.
- **Unsigned updates are refused.** Every release since v1.59.0 is signed, but a
  release with no `.sig` asset was still installed with a warning — so removing
  the signature skipped the check. *Update now* now refuses it and points to the
  manual ZIP.
- **`/openapi/fetch` is no longer a general-purpose fetcher.** It refuses
  link-local addresses (the cloud metadata endpoint), follows redirects only
  within the host you typed, and hands back only a document that is actually an
  OpenAPI/Swagger JSON — anything else is a 502 without the body.
- **The session token is sent only to the bridge.** The page's `fetch` wrapper
  attached it to any URL that merely contained `localhost:9999`, and to
  protocol-relative `//host/…` URLs, which point at another host.

### Fixed

- **The topbar kept a CPU core ~12% busy.** Its 5-second bridge check called
  `/detect-project`, which spawns PowerShell for a WMI process query — measured at
  ~1 s, 81 MB and 0.6 s of CPU per call. It now calls `/status`, and
  `/detect-project` caches its answer for 10 s. The same check now also picks up
  the token, so a bridge started or restarted after the page opened works without
  a reload.
- **One bad Mock Server setting crashed the bridge.** `/mock-config` stored any
  value, and `status: null` took the whole bridge down on the next `/mock` call.
  Values are validated (status like `200` or `404 Not Found`, payload a string,
  delay 0–60 000 ms) and rejected with a 400 the Mock Server tab now shows; a
  route that throws answers 500 instead of stopping the process.
- **The launcher could kill an unrelated program.** It closed every process whose
  `netstat` line contained `9999` — a port like 19999, or a PID with those digits.
  It now matches port 9999 exactly and closes the process only if it is
  `node.exe`; anything else is named and left alone.

---

## v1.64.0 — 2026-09-16

**The Log Viewer gets a time axis, and search stops lying about what it found.**

- **Search highlighted only part of what it matched.** The filter tests the whole
  raw line — timestamp, level, logger and every stack frame — but the highlighter
  marked only the first line of the message. Searching a logger name or a class
  from a stack trace left rows on screen with nothing marked in them, which read
  as "highlighting is broken" when every one of those rows was a genuine hit.
  Matches are now marked wherever the filter found them, and a collapsed stack
  says how many of its frames matched (*Show 12 frames · 3 matching*) instead of
  hiding the evidence. A second defect fell out of the same fix: the old code
  searched for a raw `<` inside text that had already been escaped to `&lt;`, so
  a phrase containing `<`, `>` or `&` could never be highlighted at all. The
  two-character minimum is gone — a one-character search now highlights, as it
  always filtered.
- **Search works two ways now.** The switch beside the box picks between
  **Filter** (the previous behaviour — non-matching lines disappear) and
  **Highlight**, which keeps every line, dims the misses, marks the hits and adds
  a `3 / 47` counter with arrows, Enter and Shift+Enter to step between them. The
  point is reading what happened *around* an error, which filtering makes
  impossible. Stepping only appears in Highlight mode, because under Filter the
  next hit is always the next row. Highlight mode deliberately does not narrow
  **Export Filtered**, the **Incident Report** or the counts — a notice above the
  stream says so while it applies, rather than leaving it to be discovered from
  an export that is bigger than expected. Actions that mean "narrow to this" —
  the Insights cards, *Filter by correlation ID* — force Filter mode, since they
  drive the same box and would otherwise set a phrase and narrow nothing.
- **Records over time.** A strip above the stream plots the whole log's volume on
  a time axis, so a burst — a restart, a retry storm, a runaway loop — is visible
  before you read a single line. Two lanes, not one stack: WARN and ERROR get
  their own lane and their own scale, because under tens of thousands of INFO
  lines a handful of errors is not a visible fraction of anything. Within that
  lane, a slice holding at least one warning or error keeps a minimum height, so
  a single error beside a burst of a hundred does not round away either; exact
  counts are in the hover tooltip. Both lanes are drawn twice — dark bars for the
  whole file, brighter bars for the current filter — so narrowing to ERROR still
  shows where the rest of the run's activity and trouble sit.
- **The chart is a control, not a picture.** Drag across it to filter to that
  window, click to jump the stream to that moment, hover for the counts in a
  slice. Bookmarked lines appear as ticks along the top, so the moments you
  pinned during an incident show their spacing in *time* rather than in rows.
- **Where you are, shown as a band.** An orange band marks which part of the
  timeline is on screen and follows you as you scroll. It is computed from the
  timestamps of the first and last visible rows, not from a scroll percentage:
  rows vary in height and the list pages in a batch at a time, so a proportional
  playhead drifts and then misreports outright.
- **A range dragged off the chart filters on real time, not clock text.** The
  From / To fields compare `HH:MM:SS` as text, which is date-blind by design —
  they answer "every day between 09:00 and 10:00". Borrowing them for a dragged
  range would have silently selected that hour on every day of a multi-day log,
  so the chart's range filters on the parsed timestamp instead. The typed fields
  are unchanged.
- **One time axis for the whole tool.** Timestamps are resolved once per loaded
  log instead of per view, which is also what makes the chart affordable on a
  large file. A line whose timestamp cannot be read is marked unreadable rather
  than placed at zero — it is left off the chart and counted underneath it, so
  the chart never quietly under-reports.

## v1.63.0 — 2026-09-11

**The Log Viewer stops mixing and losing your data, and points at the answer.**
From an in-app UX review; every change was measured before and after with the
same scripted scenario on a real 46 MB, 55,248-record Mendix Cloud log.

- **Loading another file no longer merges it silently into the one on screen.**
  A Studio Pro CSV loaded after a Cloud log used to produce one 56,248-record
  timeline while the Data Hub bar described only the CSV's 1,000 records — and
  *Open in…* handed over only that file. A file loaded over a log now
  **replaces** it, and the notice that follows offers **Undo** and **Merge
  instead** (after a merge the bar says that only one of the files is shared).
  Several files dropped at once are still merged, as before.
- **Re-opening the same file from the Data Hub no longer duplicates it.**
  *Open in → Log Viewer* appended the file a second time — 55,248 records became
  110,496 — although the Hub's own prompt promised a replace. Hand-offs from the
  Microflow Tracer, REST & WS Extractor and the Nginx correlator replace the view
  as well, with Undo.
- **Clear can be undone.** It unloads the log, its filters and its bookmarks in
  one click; an **Undo** notice now gives all of it back for 10 seconds, instead
  of asking "are you sure?" on every deliberate Clear.
- **Level chips work like a Grafana legend.** A click on ERROR used to *hide* the
  errors while the stream looked unchanged (54,204 of 55,248 rows still shown).
  Now a click shows only that level, **Shift/Ctrl+click** (Shift+Enter from the
  keyboard) adds or removes one, and clicking the only active level brings all
  back. A switched-off chip has a dashed outline, so the state no longer depends
  on colour — in grayscale an active CRITICAL chip used to look darker than an
  inactive WARN one. The CRITICAL chip's hard-coded dark-red fill is now a theme
  token.
- **Insights announces itself.** The tab reads *Insights · 15* about 0.6 s after
  the stream appears, counted while the browser is idle; the stream is not
  slower for it (752 ms vs 764 ms to the first rows).
- **One primary action in the empty Log Viewer** — it had two, *Load Log File*
  and *Paste Log Content*. With a log loaded, the toolbar button reads
  *Replace Log…*.
- **Ctrl+K no longer dead-ends.** A search that matches no tool — usually a
  symptom: *slow*, *timeout*, *deadlock*, *500* — suggests the Log Viewer, the
  Error Decoder and the full tool list instead of "No tools found." Searches by
  name (*base64*, *epoch*, *decode*) return exactly what they did.

## v1.62.0 — 2026-09-11

**Navigate: what calls this, what does it call, what breaks if I change it.**
A new Developer Studio tab answers the questions Studio Pro's *Find usages*
cannot — it is one hop and one direction. Pick any element (microflow, page,
entity, association, enumeration, Java action …) and ask for its **callers**,
**callees**, **impact** or **context**, one level or all the way down, drawn as
an indented tree; click a name to ask again from there. **Impact** of an entity
groups its direct users by how they use it — who retrieves, creates, changes
it, which entities generalize it, its associations, XPaths and parameters.
**Context** is one package for a review or an AI assistant: what the element is,
its direct callers and callees, its associations and generalizations.

The graph behind it is **precise**, not the loose one Dead Code uses: only a
property value that names an element counts (a call, a retrieve, a button, a
data source, an attribute path, a pointer by `$ID`, a name inside an XPath or
expression) — a caption or documentation never does, and documents excluded
from the project are skipped. A reference naming something that is not in the
model is counted as **unresolved** (0 on the three real apps checked). On a
4,196-unit Mendix 9 app the graph builds in under a second; every walk stops at
5,000 elements and says so.

**Database queries repeated inside loops.** The same tab lists **PERF02** — a
database retrieve inside a loop, one query per iteration — and **PERF03** — a
loop that calls a microflow which, directly or further down its calls,
retrieves from the database or commits, with the call chain that leads there.
Studio Pro's Best Practice check looks at one microflow at a time and flags
neither. Association retrieves are left out (often served from memory), and so
is a commit directly in a loop, which Studio Pro already reports. On two real
apps it found 173 and 227 such loops in the teams' own modules.

## v1.61.0 — 2026-09-11

**A one-page handover summary of a Mendix model.** The Project File (.mpr) card
gets an **Export summary** button: one self-contained HTML file to hand to a
client, attach to an audit, or keep as a before/after snapshot of a refactor.
It gathers what the model views already find — the project security settings,
**Dead Code** (and the "to verify" list), **Integrations** (every published
service with its sign-in setting, consumed services, outgoing REST targets and
calls with credentials typed in), **Modules** (dependency cycles and
inheritance blockers) — and, when the **Security Matrix** was already generated
for the same project, its three review shortcuts. There is deliberately no
score: each section is the list its tab shows, capped at 500 rows, for your own
modules (Marketplace modules are left out of dead code and blockers). A check
that found nothing is named in the page's note instead of printed as an empty
table. Read offline from the last saved `.mpr`; the file makes no network
requests when opened. Checked on two real projects (Mendix 11.3 and 11.12,
32–38 modules): six sections each, about 4 s for the larger one.

## v1.60.1 — 2026-09-11

**Dead Code lists unused Java and JavaScript actions.** An action nothing in the
model calls is still compiled, and still has to survive every Mendix upgrade.
They join enumerations and constants in the "to verify" list rather than the
dead list — Java or JavaScript code can call an action without the model
showing it. Marketplace modules stay hidden by default (on four real apps, 95%+
of the actions were Marketplace ones; the app's own unused actions were 0–2).

The CI smoke test no longer fails on Linux: it used a `C:\...` path as its
"absolute path that does not exist", which is a relative path on the Ubuntu
runner. It now builds one from the OS temp directory.

## v1.60.0 — 2026-09-10

**Developer Studio reads a `.mpr` project file directly, offline — and three
views build on it.** Until now the tool could describe a Mendix model only when
the app had been run locally (`deployment/model/`), had a reachable database
(`mendixsystem$*`), or opened in Studio Pro (`mx.exe`). A project handed over by
a client and never run on this machine was a blind spot. A `.mpr` is a SQLite
database whose model units are BSON, so a new **Project File (.mpr)** card on
the Dashboard reads it with nothing running, on Mendix 8–11, format v1 (units
inline) and v2 (`mprcontents/*.mxunit`). It reports the format and Mendix
version, module (and Marketplace-module) / entity / microflow / page counts, and
the project security settings: level, guest access, strict mode, whether an
admin password is stored in the model, a weak-password-policy flag, and any role
that manages all roles. Stored passwords surface only as "is set" booleans,
never as values. The reader opens the database read-only and never touches
`_Transaction` (Studio Pro's external-change marker), so Studio Pro can stay
open. It reflects the **last saved** state. New Bridge route `POST /model/mpr`.

It needs **no npm package**: SQLite comes from Node itself (`node:sqlite`,
loaded only when a `.mpr` is read, with a plain message on a Node older than
22.5) and BSON is decoded by a small built-in decoder — the release package
ships no `node_modules`, and the bridge is also what installs updates, so a
dependency here would have stopped it from starting for everyone who updated.
Checked on seven real projects (Mendix 9.24–11.12, both formats): all 21,306
units decode, identically to the reference `bson` library. A new test fails the
build if anything in `server/` ever requires an npm package at load time again.

The model views share one read of a project: the bridge keeps the last one for
a minute (and while the file is unchanged), reads a v2 project's unit files in
parallel, and hands the event loop back while it reads, so a large project no
longer freezes live log tailing and the other tools. A path copied with
Explorer's "Copy as path" (quotes included) is accepted, and the offline screen
now says the model views need no running app.

### Dead Code — model elements that nothing references

Studio Pro has no "find unused", so dead microflows, pages, snippets and
entities accumulate for years. The **Dead Code** tab lists the ones nothing in
the model references, grouped by kind, with **Copy list** for a spreadsheet or a
ticket. Every unit in the model is scanned — pages, microflows, layouts,
navigation, published REST/SOAP/OData services, import/export mappings, Java
action definitions — including names inside expressions, XPath and string
literals (a `'Module.Microflow'` handed to a queue), and both ends of every
association. Anything named anywhere counts as used, so the check errs toward
"alive"; what it cannot see is outside the model (Java/JavaScript code, names
built at runtime), and it says so. Modules installed from the **Marketplace**
are hidden by default — their unused parts are not yours to delete. A microflow
named `ACT_`, `SCH_`, `WS_`, `REST_` or `OData_` is tagged as a likely entry
point; enumerations and constants are listed apart, since Java code can use
them invisibly. New Bridge route `POST /model/dead-code`.

### Integrations — the audit surface, read from the model

"What does this app expose, and what does it call out to?" The **Integrations**
tab answers from the model with no app running: **published REST, OData
(Mendix 9 and 10+ formats) and SOAP** services with the microflow or entity
behind every operation, **every REST call the microflows make** (grouped by
host or by the constant the URL starts with, with the URL template and its
parameters), consumed REST documents and Business Event channels. A published
service set to *Requires authentication: No* is flagged as answering anyone
(its allowed roles then do not apply), one that requires sign-in but allows no
role is flagged too, and so is a REST call with a **password or token typed
straight into the microflow** — the value itself never leaves the bridge. New
Bridge route `POST /model/integrations`.

### Modules — the dependency graph, made actionable

The same reference walk, collapsed to modules, is a *directed* dependency graph
— microflow and Java-action calls, retrieves, page opens, layouts,
associations, generalizations. The **Modules** tab shows **dependency cycles**
(strongly-connected components — modules in one deploy and version together)
with the **lightest dependencies inside each cycle** and an element-level
example of each, the cheapest places to start untangling; the **topological
layer** of each module; **orphan modules**; cross-module **inheritance** (the
hard blocker for a split, since breaking it needs a data migration); and a
per-module **cohesion** figure. Marketplace modules are left out of the lists
unless asked for. It is the behavioural graph read from the `.mpr` — not the
undirected association graph the Architecture tool draws from a live database.
New Bridge route `POST /model/modules`.

## v1.59.0 — 2026-09-09

**Automatic updates are signature-checked now.** The in-app updater used to
download the release ZIP, unpack it and copy it over the running install with
nothing verifying the bytes — which matters most in exactly the locked-down,
proxy-heavy environments this tool is built for: a TLS-terminating corporate
proxy, or a compromised release asset, could serve a malicious package and the
bridge would install it on the next start.

- Every release ZIP is now signed with an **Ed25519** key whose public half
  ships inside the tool. Before *Update now* replaces anything, the bridge
  fetches the detached `.zip.sig`, verifies it against that key, and **aborts on
  a mismatch** — a re-signing proxy cannot forge it. The signing key's private
  half lives only as a GitHub Actions secret.
- Extraction now also **rejects path-traversal entries and symlinks** in the
  package, so a crafted archive can't write outside the update folder.
- The *Download ZIP* manual fallback is unchanged. A release published without a
  signature still installs with a logged warning, so nothing breaks in the
  transition.

## v1.58.1 — 2026-09-09

Reliability and hardening pass on the local bridge — no feature changes.

**Live log tailing no longer stalls or stutters.** The bridge reads the growing
runtime log in three ways now that keep the Log Viewer honest under load:

- The incremental read is **bounded and off the event loop.** It used to
  `Buffer.alloc` and synchronously read the entire delta since the last check —
  and after a log rotation that delta is the whole new file. A large or
  fast-growing log could freeze live streaming, load-test polling and OTEL
  ingest together, or push the bridge to an out-of-memory exit. It now streams
  at most the last 2 MB and says so when it skipped older lines in a burst.
- **A poll backs up `fs.watch`.** `fs.watch` goes silent after a rotation, on
  network drives, and with some editors — and the Log Viewer would just stop
  updating with no error. A 2-second stat poll and a watcher re-arm on rotation
  keep the tail alive.
- **No more duplicated lines.** With the read now asynchronous, two triggers
  landing close together could read the same bytes twice. A single in-flight
  guard makes each stretch of log arrive exactly once.

**The `/prometheus` proxy only proxies a loopback port now.** The `port` query
parameter went straight into the target URL unchecked, so a value like
`80@host` could point the bridge at another host and hand its response back.
The host is fixed to `127.0.0.1`, the port must be a real port number, and the
request has a 5-second timeout and an 8 MB cap so a hung target no longer leaks
a socket.

**Offline view.** The "waiting for a local Mendix app" screen centres its radar
rings correctly and uses the standard monitor glyph.

**For contributors:** a fresh `git clone` on Windows (`core.autocrlf=true`)
smudged `.js` files to CRLF, which broke `npm test` on the anonymizer suite.
`.gitattributes` now pins LF on checkout and the one line-ending-sensitive test
was made tolerant. The bridge's release-version comparison moved into a small
tested module (`server/lib/version.js`).

## v1.58.0 — 2026-09-08

**Security Matrix — attribute drill-down.** Clicking an entity-access row opens
the member list for that rule: every attribute and association it covers, its
type, and whether the role can read it or read and write it. A *Writable
members only* toggle narrows it to what matters when you are looking for
over-broad access.

- The export already carries this per attribute; the matrix now keeps it, as
  compact `[name, kind, type, access]` tuples so the payload for a big app
  stays reasonable (Calculator's went from 155 KB to 320 KB).
- Writable members sort first. The drill-down closes itself when you filter its
  row out of the table or switch to the document view.

**Fixed: multi-line `.notice` boxes rendered as scattered, unreadable words.**
`.notice` was `display: flex` unconditionally — which turns every text run, every
`<strong>` and every `<code>` into a separate flex item and makes `<br>` do
nothing. Any notice with more than one line (the "How to get a Thread Dump"
help, the SQL Explain analysis, several others) came out as words sprayed across
the box. The flex row is now scoped to notices that actually have a leading icon
(`:has(> svg)`); every other notice is ordinary flowing prose again.

## v1.57.0 — 2026-09-08

**Security Matrix in Developer Studio.** A second tab next to the Dashboard.
It runs `mx.exe export-security-overview` against the project file and shows
every entity and document access rule, per user role, with its XPath
constraint and how many members each rule can read or write — the one view
neither the live database nor the deployment model can give.

- **A background job, not a click.** The export took 25–90 s in testing and the
  time tracks module count, not project size (a 34 MB project ran faster than a
  550 KB one). It runs on the bridge; the tab polls it and you can leave.
  Progress is mostly a clock: `mx` spends most of the run loading the model in
  silence, then prints every module in about two seconds.
- **The exit code is ignored.** `mx export-security-overview` returns exit 1 on
  every successful run (measured 3/3). Success is decided by validating the
  JSON — the three arrays it always carries — so a run cut short is reported as
  an error, never a false pass.
- **Result cached** against the `.mpr` file's timestamp and size, in the temp
  directory — never next to your project. Re-opening the matrix for an unchanged
  project is instant; save a change and the next run recomputes.
- **Three review shortcuts, each from the export:** non-admin roles that can
  create or delete with no XPath filter, and every entity rule or document
  reachable by an anonymous role. Clicking a card filters the table.
- **Scope.** Needs a Mendix 10+ project and a Studio Pro 11+ install on the
  machine — the exporter did not exist before Mendix 11 and an 11.x binary
  refuses a 9.x project. A Mendix 9 project gets a clear message pointing at the
  deployment model instead, before anything is spawned. Entities with *no*
  access rule are not in this export (`mx` lists rules, not entities) — finding
  those needs the full domain model and is not in this view yet.
- Export the filtered table to CSV or a self-contained HTML report through the
  shared exporter. Nothing leaves the machine automatically — the matrix is a
  map of the system.
- All `mx.exe` knowledge is in one new file, `server/mx-tool.js`; 37 new tests
  cover version parsing, binary selection, JSON validation and normalisation
  without spawning anything.

**Correction to the plan, forced by measurement:** `_ProductVersion` inside a
recent `.mpr` is a three-part string (`11.12.2`), not the four-part install
version the plan assumed; `mx` writes progress to stderr, not stdout; and the
per-module lines do not stream — they all arrive at the end.

## v1.56.1 — 2026-09-08

**Developer Studio listed every scheduled event as `undefined undefined`.** The
card rendered `Interval` and `Unit` from `deployment/model/metadata.json`, and
neither field is in that file. Surveyed across the 13 local applications that
have one — Mendix 9.24 through 11.12, 84 scheduled events — the only keys ever
present are `Name` and `Description`. So this was not an edge case: every event
in every application read `undefined undefined`, and had since the card
shipped.

- The card now shows the event name and, for the events that carry one, its
  description (24 of those 84 do).
- A closing line says where the missing half is: interval and start time live in
  the model, not in the deployment metadata, so they come from Studio Pro. Better
  than dropping the column and leaving the reader to wonder whether the schedule
  was supposed to be there.

## v1.56.0 — 2026-09-08

**The Index Advisor stops giving advice nobody can follow.** Verifying v1.55.0
against a real PostgreSQL 18.4 database turned up something worse than the thing
being verified: **14 of 14 findings were on Mendix's own tables**, and every one
of them ended in a `DROP INDEX` beside a note saying to change the index on the
entity in Studio Pro instead. Neither is possible. The System module is
read-only there — you cannot add an index to `System.User`, you cannot remove
the association that generated one — and a `DROP INDEX` in SQL is undone by the
next deploy. The entire report was instructions that could not be carried out.

- **Findings on `system$…` and `mendixsystem$…` are dropped server-side**, in
  `buildIndexAdvice`, so they never reach the browser: not in the list, not in
  the CSV/Markdown export, not counted in *Findings*, not counted in
  *Reclaimable*. There is no toggle — there is nothing behind it worth opening.
- **The count survives.** One line states how many were left out and why.
  Without it, "No index problems found" would mean both "your schema is clean"
  and "we found fourteen you may not touch" — the same ambiguity the
  statistics-confidence banner exists to prevent. The empty state now has three
  distinct readings: nothing wrong, cannot tell yet, and **no index problems on
  tables you can change**.
- Your own modules and Marketplace modules are untouched. The prefix is matched
  as a module name, so an application module called `MySystem` or `SystemHealth`
  stays in the report — asserted in tests.

Measured on the same database after the change: 14 findings → 0 shown, 14
reported as excluded, no `DROP INDEX` anywhere in the report.

## v1.55.0 — 2026-09-07

**The screens behind a slow query.** v1.54.0 read the deployment model; this
release spends it. Four tools that could name a *table* can now name the
**pages and widgets that query it** — with no database connection, at any log
level, on every Mendix version from 9 up.

- **Log Query Extractor → Source XPath/OQL** lists the screens that query the
  same entity. This matters most where that pane was empty: XPath is only
  logged at TRACE, so on an ordinary production log "No source available" was
  the entire answer, while `deployment/model/` knows the screens regardless.
- **Query Intelligence → Explain** names the entity behind a scanned table and
  the screens that query it, instead of telling you to go find them.
- **Index Advisor** adds the same list to *Sequential scans* and *Never
  scanned* findings — the catalog says a table is scanned, the deployment model
  says which pages do the scanning. Deliberately not on the structural findings
  (duplicate / redundant / invalid index): those are about the catalog's shape.
- **Error Decoder** merges both table→entity sources (live database and
  deployment model) and names the screens behind the table in the message.

**Two defects this wave exposed, both older than it:**

- **Query Intelligence read every Mendix table name wrong.** The scan-table
  regex was `[a-zA-Z0-9_]+`, and every Mendix table is `module$entity` — so it
  captured `mdm_matrix` out of `mdm_matrix$matrixdata`. The suggestion named a
  table that does not exist, and the entity translation added in v1.44.0 could
  never resolve anything. Fixed, with a regression test on the `$`.
- **"Tables in this message" almost never appeared** in the Error Decoder. It
  searched `matchedText` — the matched signature clipped to 240 characters,
  which for the unique-constraint rule is `ERROR: duplicate key value` and
  carries no table name. It now searches the decoded message, which is what the
  label says it does. The message is carried by reference, not copied.

Verified on a real 11.12 application: a Postgres error naming
`mdm_matrix$matrixdata` now resolves to `MDM_Matrix.MatrixData` and lists the
five screens that query it, across all four tools. 15 browser assertions and 3
unit tests, including the degradation contract — with no model loaded every one
of these tools renders exactly what it rendered in v1.53.0.

## v1.54.0 — 2026-09-07

**The model Mendix already wrote to disk.** A proposal came in to read the
application model through `mx.exe` (Studio Pro's own CLI). Measuring it first
changed the answer: `mx` 9.24 has neither `dump-mpr` nor
`export-security-overview`, `mx` 10.24 has only the first, an 11.x binary
refuses a 9.x `.mpr` outright, a full `dump-mpr` was **62 MB of JSON in 75 s**
from a 412 KB project, and `export-security-overview` **returns exit code 1 on
success** (3 of 3 projects). Meanwhile `deployment/model/` — which Mendix writes
on every local run, which the Bridge already has the path to, and which exists
for every Mendix version — carries the one thing neither the database nor the
log can say: **which page and which widget issues a given query.**

- **New Bridge route `POST /model/deployment`** and `server/model-deployment.js`,
  which normalises the two shapes Mendix uses for the same information: Mendix
  10/11 keeps retrieves in `operations.json` under `constants` (`XPath` /
  `EntityPath`, `PageName`, `WidgetName`), Mendix 9 keeps them in `queries.json`
  under lower-cased names. Both produce identical rows, so a tool downstream
  cannot tell which Mendix the user runs. Measured on five real applications
  (Mendix 9.24 through 11.12): **entity resolution 100% on all 3364 XPaths and
  4073 entity paths**, index built in 12 ms for the largest.
- **Developer Studio shows what was found** — operations, entities, pages,
  microflows, and which file they came from. A project that has never been run
  locally gets one line saying to run it once, not an empty card.
- **`window._mxOpsIndex` published for the query tools**, reached through
  `mxOpsForTable` / `mxPagesForEntity`. Same progressive-enrichment contract as
  the existing table→entity map: with no index loaded they return `null` and
  every caller renders exactly what it renders today. Unlike the table map, this
  one needs no database connection at all.
- `byTable` maps a table to its entity *name* rather than to the rows: holding
  the same rows under two keys serialised every operation twice and cost 668 KB
  of payload on a real application.
- 37 unit tests in `parser-test.js` covering both Mendix shapes, the
  degradation paths, and the cases that must not be guessed at — an XPath
  without leading `//`, an unqualified name, a missing file.

**Not built, and why** (measured, in `_local_assets/MxDevSwissTool-Plan-Warstwa-Modelu-2026-09.md`):
the domain-model diagram from `dump-mpr` (Arch Canvas already does it better),
`mx check`, `mx diff`, and `analyze-mpr` — whose output Mendix's own
documentation says not to build tools on.

## v1.53.0 — 2026-08-26

**Grafana log exports.** A user reported that logs pulled through Grafana render
as a single row. They do: every pattern in both parsers is anchored on a
timestamp at the start of the line, and a Grafana row starts with Grafana's own
columns instead. A 1581-line export therefore matched nothing, became one
synthetic `Raw` INFO entry, and swallowed the other 1580 lines as stack
frames — and reported that as a clean parse.

- **All three Grafana export shapes are read**, and recognised by content rather
  than by file name. The shapes are taken from Grafana's own source, not
  guessed: **TXT** is `epoch ms ⇥ ISO ⇥ line`, hard-coded in
  `downloadLogsModelAsTxt` and optionally preceded by meta lines; **JSON** is an
  array of `{ line, timestamp, date, fields }`; **CSV** is a data frame with an
  ISO `Date` column prepended. The Mendix line is unwrapped from the envelope and
  its timestamp taken from the column, because the collector strips the Mendix
  prefix before shipping to Loki.
- **Grafana CSV is no longer read as a Studio Pro export.** The CSV branch was
  chosen by the `.csv` extension alone and then assumed
  `Type,TimeStamp,LogNode,Message` positionally. A Loki export put the labels
  JSON in the level column, the entire log line in **Log Node**, and a nanosecond
  count in **Message** — and reported three clean records while doing it. Columns
  are now mapped by header name.
- **Stack traces survive the round trip.** Loki stores one frame per log line, so
  each frame arrives as its own export row; they are folded back onto the record
  they belong to instead of becoming hundreds of separate INFO entries.
- **An unreadable file now says so.** When a parse ends as one entry with 20+
  lines folded into it, the viewer names that outcome instead of presenting it as
  a success. The guard is format-agnostic — it catches the next unknown export
  too, not just this one.
- The RFC4180 scanner is now shared by both CSV mappings rather than duplicated.

---

## v1.50.0 — 2026-08-20

**Visual audit, wave 1.** An outside-in UI/UX pass — driven from the running
app and DOM measurements rather than from the source — found that the polish
gap was mostly a handful of systemic defects, not a hundred small ones. This
is the highest impact-to-effort half of that list.

- **Fonts are self-hosted.** Inter and JetBrains Mono were pulled from
  `fonts.googleapis.com` by a `<link>` injected at boot. A cross-origin
  stylesheet is never precached by the service worker, so offline and
  air-gapped sessions — the "restricted enterprise laptop" the Home screen
  targets — silently fell back to Segoe UI + Consolas, and every online boot
  told Google the app had started. Both subsets (latin + latin-ext, so the
  Char Sanitizer's Central-European repair table renders in the UI font) are
  now embedded as woff2 data URIs in `styles/fonts.css`. The single-file
  build grows 1.44 MB → 1.59 MB and makes no external request at all.
- **`--font-mono` no longer starts with a sans-serif.** "Space Grotesk" headed
  the monospace stack. It was never among the loaded fonts so it resolved to
  the next entry — but had anyone installed it locally, every log row, code
  area and aligned column would have lost its grid.
- **Native controls follow the accent.** 38 checkboxes had no styling at all
  and rendered as 13px OS-blue, with the *unchecked* box a filled white square
  that read louder than a checked one on a dark panel. Checkboxes, radios and
  range inputs are now 16px, themed, and correct in both directions.
- **The blue leaks are gone.** Every input in the app focused with an orange
  border and a *blue* glow; the product name on Home and in the welcome modal
  faded into GitHub blue; an orange chip in the Regex tester had a blue border.
  Syntax-highlighting blues are untouched — that palette is its own system.
- **Ctrl+K stopped dropping icons and labels.** The palette rows are a flex
  row whose middle child had no `min-width: 0`, so long descriptions refused
  to shrink and pushed their siblings out: two rows lost their icon entirely,
  their category label was shoved past the container edge, and
  `text-overflow: ellipsis` never fired. Three properties.
- **Toasts moved to the bottom-right.** They were pinned below the 56px
  topbar, which is exactly where `.tool-actions` sits — an error toast covered
  the Export / Clear / Load buttons the message was asking the user to reach
  for.
- **Buttons acknowledge a press.** `.btn` declared `transition: all` but no
  `:active` state existed anywhere in the app. Disabled buttons are now
  desaturated as well as faded, so a disabled `--accent` primary (the Data
  Factory "Next") stops looking clickable.
- **Theme-blind boxes fixed.** The Microflow Tracer's N+1 banner and badge were
  hardcoded Material Orange 50 — a cream box glowing on a black panel — and the
  Telemetry setup command was pale green on 30% black, ~1.9:1 and effectively
  invisible in the light theme. All now use the existing tokens.
- **Leaked Markdown rendered as HTML.** Three lines in the Telemetry config
  guide showed literal `**Protobuf**` and backticks on screen.

---

## v1.51.0 — 2026-08-20

**Visual audit, wave 2.** Consistency and states: what the app shows before there
is anything to show, and what it does when input is wrong.

- **Empty states are a component now, in two deliberate kinds.** A panel is either
  waiting for the *user* (drop a file) or for the *app* (render a diagram), and
  those want opposite treatments — the JSON Formatter had a centred icon block on
  the left and a bare line of grey mono text top-left on the right, in one view.
  `.empty-state` is the input kind: a real dashed drop target with an icon, one
  sentence and its actions. `.empty-output` is the quiet output kind, applied to
  all fourteen "… will appear here" placeholders, in the markup *and* in the JS
  paths that reset them.
- **The Log Viewer said "Drop a log file here" with nothing marking where "here"
  was.** It now has a visible target, and the "How to get this data" block — one
  of four competing blocks of text on that screen — is collapsed behind a summary.
- **Controls that do nothing are no longer offered.** The empty Log Viewer
  presented the whole filter bar (search, six level chips, time range, node,
  date) plus an enabled Export and Clear over zero rows; clicking Export there
  produced no file, no toast, nothing at all. The filter bar is hidden and the two
  data-dependent buttons are disabled until a log is loaded, matching the rule the
  tool already applied to Aggregate Errors. Same for the JSON and XML find bars,
  which offered to search output that did not exist yet.
- **Validation happens at the field.** "Enter a target URL." rendered ~350px below
  the field it was about, while the button that triggered it sat top-right, and the
  field itself got no styling — three places to look. The field is now marked and
  focused, and if it is inside a collapsed `<details>` (the Headers & Body case)
  that section is opened first, because the old message pointed at a field that was
  not even on screen.
- **The JSON parse error became actionable.** The engine reports the exact offset
  and the tool printed it and stopped, which on a 4000-line document leaves the
  user counting characters. The error is now a proper notice with a **Show in
  input** button that puts the caret on the offending character.
- **Native controls, the rest of them.** All 30 `<select>`s carry the class (four
  did not) and get a themed chevron instead of the OS one; range inputs follow the
  accent; and the fourteen `<details>` that had no styling stop opening with the
  browser's default ▶ triangle.
- **One icon system.** The last 15 colour emoji are gone, replaced by icons from
  the same 24×24 stroke set as the rest of the app. Colour emoji render in the OS
  emoji font and cannot be matched to the line weight or colour of an SVG sitting
  next to them.
- `.notice` and `.empty-state` declare their own font instead of inheriting: both
  can be rendered inside monospace containers (the log rows, the JSON output tree),
  and prose at `line-height: 1` in a monospace was the look these components exist
  to remove.

---

## v1.52.0 — 2026-08-20

**Visual audit, wave 3.** Density, hierarchy and the screens that opened on the
wrong thing.

- **Base font 13px → 14px.** Nine pixels was the real reason the app read as
  cramped: `.nav-section-label` rendered at 9.1px, `.form-label` and
  `.btn-secondary` at 9.4px, `#topbar-subtitle` at 9.8px — under the 12px floor
  every modern design system keeps for UI labels. The `@media (width>=2400px)`
  bump to 14px only ever covered ultrawides. Eleven chrome-level tokens were
  raised on top of the base; the density-critical surfaces (log rows, the level
  matrix, tree views, code areas, data grids) keep their sizes, because small is
  correct there. Nothing overflows: swept 12 tools × 2 themes.
- **The level matrix is a heat map.** 27 rows × 6 columns of bare numbers from 2
  to 98 482, with no visual encoding, meant reading every cell to find where it
  was hot. Each non-zero cell is now tinted by its share of its own COLUMN, on a
  log scale — column-wise because the question the table answers is "for this
  severity, which node is responsible?", and a global scale would let
  MicroflowEngine's 76 204 TRACE entries flatten everything else to invisible.
- **Home reads like a product, not a terminal.** Tool names were monospace CAPS
  with letter-spacing at 1.1rem in 200px columns, so three of them wrapped to two
  lines and knocked their descriptions out of alignment; now sans, sentence case,
  and none of the 36 wrap. "Launch Module →" is gone from all 36 cards — 36
  copies of one instruction on cards that are clickable whole — replaced by an
  arrow that appears on hover. The hero drops from 190px to 121px, loses the
  third copy of the product name, gains a tool count, and its gradient is now
  visible in the light theme instead of washing out to an empty grey slab.
- **Zoom moved onto the canvas.** The Architecture visualisation header carried
  five separate control groups; the −/100%/+/Fit/1:1 cluster now floats bottom-
  right over the diagram, where every other canvas tool puts it.
- **Telemetry opens on what to do, not on documentation.** The tab used to open
  into ~800 words of reference with the agent's status as a 10px line in a corner.
  Two steps and a copyable command come first; the reference is one click away.
- **The documented agent command was wrong** — `node mendix-observability-bridge.js`
  in six places, while the file lives in `server/` and both the launcher and
  `npm start` use `server\mendix-observability-bridge.js`. Anyone following the
  instructions got "Cannot find module". Fixed everywhere, including the script
  that would have regenerated the stale copy.
- **Smaller things**: the Log Viewer action bar is grouped by what the buttons do
  rather than being seven undivided peers, and "Anonymize & Copy" / "Anonymize in
  Tool" — which differed by one word and had to be read and compared — became
  "Copy anonymized" and "Open in Anonymizer". Insights count badges shorten past
  10 000 (`176908×` was four times wider than its neighbours and sat on the one
  card that is an observation, not a problem — it also stops using the brand
  accent). Inline `<code>` chips in Help stop splitting their box across lines.

Not done, and why: **skeleton loaders**. The audit called for them on the premise
that a 65 MB parse showed no feedback. Measured on real paint frames, the global
loader does appear before the parse blocks and stays on screen through it (the
spinner is transform-based, so the compositor keeps it moving), and its text
clears contrast in both themes — 20.1:1 dark, 6.1:1 light. The premise was wrong,
so there was nothing to fix.

---

## v1.49.0 — 2026-08-19

**Ultrawide / 4K readability pass.** A DOM-measurement audit across all 37
tools at 3440x1440 (checked with realistic loaded data, not empty states)
found two opposite failure modes on wide monitors: dashboards and
split-editors (Log Viewer, HAR, Nginx, the JSON/XML/SQL formatters) already
benefit from the extra width, but short single-purpose fields, prose, and
KPI tiles just stretched edge-to-edge with nothing to fill them.

- **KPI tiles stop over-growing.** `.grid-3`/`.grid-4` rows that hold
  `.stat-item` cards (Nginx, HAR, Telemetry summaries) now cap each card's
  width via `auto-fit` instead of stretching to fill 3-4 wide columns —
  scoped with `:has()` so the JVM/HTTP chart grids sharing the same classes
  are unaffected.
- **Stat rows top-align.** `.http-grid` no longer stretches every card in a
  row to match its tallest sibling — one card with a long description no
  longer drags five short ones down with it.
- **Error Decoder prose is capped to a readable measure** (~90ch) instead of
  running the full width of the card.
- **Short paste fields stop stretching**: JWT/SAML input, and the Log
  Viewer/Nginx search boxes, are capped to a sane width while whatever
  follows them (tables, decoded claims, dashboards) stays full width.
- **Pure short-field forms are centered** at a comfortable ~1200px instead
  of spreading two panes a thousand empty pixels apart — Password
  Generator, Timestamp Converter, OData Builder, and Hash Generator's
  BCrypt/HMAC sub-forms. Tools whose main input is an arbitrary-size paste
  (JSON/expression/log/payload editors) were deliberately left full width.
- **HAR's waterfall gets a width cap** so the duration bars keep a readable
  scale instead of being compressed into a sliver at the right edge while
  the microflow name sits alone at the left.

All changes are CSS-only (plus five `class=` additions); verified against
the existing 1892-assertion test suite and a fresh screenshot pass at both
1920x1080 (no regression — a couple of the fixes, like top-aligned stat
rows, are net improvements there too) and 3440x1440.

## v1.48.0 — 2026-08-19

**Nginx Log Analyzer — Timeline Correlator.** A new tab links rtr (nginx)
requests to application runtime activity on a shared timeline. The rtr log
carries no correlation ID — checked field by field against ten real apps —
so every match is labelled "within &plusmn;Nms", never a confirmed identity;
that distinction is the whole trust argument for the feature and is stated
wherever a match is shown, not just here.

The runtime side is built from whatever the application log actually has,
not from one assumption: correlation-ID groups (flow name, nodes, error/
warning counts) when the log runs TRACE/DEBUG, and plain ERROR/WARNING
lines when it does not. The second case turned out to be the *normal* one —
checked against the same ten-app corpus, none of them log below INFO in
production, so none ever emit a correlation ID. Building the runtime lane
from correlation-ID groups alone would have made this feature empty-state
on every real log it has ever seen; the fix was building it from both
along with a real example that only the ERROR-line path finds: an rtr 404
for `/wp-login.php` and the application's own "file not found" ERROR line,
3.2 ms apart, with no correlation ID involved at all.

A swimlane shows both sides on one time axis, and the match table below
lists every pair closest-first with a jump to open that activity in the
Log Viewer.

## v1.47.0 — 2026-08-19

Domain Model & Architecture's working view is now an owned, interactive SVG
canvas instead of a static Mermaid picture — the question behind this wave
was "what does a developer actually need this for," and the answer split
into two roles the tool now keeps separate: **exploring** a model (click,
expand, drag, inspect) and **documenting** one (Mermaid text, unchanged,
still the export path for GitHub/Confluence).

- **Click an entity for its real structure.** A new Details panel — reading
  the live model directly, not the stripped `{name,type}` projection Mermaid
  uses — shows the table name, every column name and type, and every
  association with its FK column or junction table and which side is "1".
  None of this is visible in Studio Pro.
- **Double-click to expand attributes in place**, one entity at a time — the
  ring it sits on widens automatically so nothing overlaps, verified down to
  a genuinely enormous case in the reference app: one entity with 174
  attributes expanded cleanly with zero collisions.
- **Drag any entity out of the way.** Positions are kept in an override map
  keyed by entity, so a drag survives expanding or collapsing unrelated
  nodes, and only resets when you explore a different focus entity.
- **Coloured by module**, same palette as the Diagram/Modules Mermaid views,
  with a legend for the modules actually on screen and the focus entity
  outlined in accent.
- Pan, zoom, zoom-to-fit and the light/dark theme redraw are the exact same
  code architecture.js already had for Mermaid — the canvas draws into the
  same container and gets all of it for free.
- Two real bugs caught during verification, not by inspection: an
  **async race** where the Mermaid diagram's own (unawaited) render could
  finish late and silently overwrite an already-drawn canvas, and
  **Modules view clearing the explore state** it wasn't supposed to own
  anymore, which made "peek at Modules, then click Explore" forget where you
  were. Both are now fixed and covered by the manual verification pass.
- New pure, unit-tested layout engine (`arch-canvas.js`, 27 assertions) —
  radial rings by hop distance from the focus entity, deterministic node
  sizing, and a documented decision *not* to try colouring individual
  association lines: the vendored Mermaid's `classDiagram` grammar has no
  `linkStyle` at all, confirmed by reading its parser tables, not assumed.
- **Fixed: Data Factory's generated INSERT statements could assign duplicate
  ids on a mature application.** Mendix ids are 64-bit; once an application's
  ids pass 2^53, a JS `Number` can no longer represent every following
  integer exactly, so `MAX(id) + 1` silently stopped incrementing and every
  generated row after that point got the same id — the INSERT would fail on
  a unique-constraint violation from the second such row on. Id handling
  (`server/livedb.js`'s `runSeedSchema`, and `data-factory.js` /
  `data-factory-seed.js`) now carries ids as `BigInt` end to end instead of
  passing them through `Number()`.

## v1.46.0 — 2026-08-19

Domain Model & Architecture was reported unusable on a real application
(277 entities, 34 modules): the connection panel ate half the window, the JSON
pane held half the width permanently, and the diagram opened at 3% zoom in a
652 × 382 px box. Measured on that same application, with the same module
selected:

| | before | after |
|---|---|---|
| zoom after auto-fit | 3% | 12% |
| diagram panel | 652 × 382 px | 1320 × 698 px |
| diagram canvas height | 13 138 px | 1 522 px |
| connection panel | 449 px (50% of the body) | 34 px, collapsed |
| model summary strip | 220 px | 77 px |

- **The connection form now collapses once a model is loaded**, and the model
  summary moved out of it so it stays on screen — it is the working surface,
  the form is setup you touch once. On a *failed* load the panel stays open,
  because then the form is exactly what you need.
- **Split / JSON / Diagram switch**, reusing the same pane manager seven other
  tools already use. Loading from a database switches to Diagram on its own:
  the JSON is a generated projection at that point, not something being typed.
- **Attributes: Auto / All / None.** Attribute rows are what make a real model
  enormous, and Auto drops them past 12 entities. This, not the extra panel
  width, is what moves the fit percentage.
- **Entities are coloured by module**, with a legend for the modules actually
  on screen, and the explored entity is outlined in accent. `System` is always
  neutral grey — platform infrastructure, not your model. Colours are literal
  hex rather than CSS variables so `Copy Mermaid` still renders in GitHub and
  Confluence; a theme switch therefore regenerates the diagram.
- **Fixed: an entity with no attributes rendered an empty `{ }` class body,
  which mermaid rejects outright** — "Expecting 'MEMBER', got 'STRUCT_STOP'" —
  taking the *whole* diagram down, not just that entity. Latent before (models
  from a database always had attributes) and unavoidable once attributes could
  be hidden.
- Per-association colouring was investigated and **is not possible**: the
  vendored mermaid's `classDiagram` grammar has no `linkStyle`. Relation lines
  got a contrast lift instead; cardinality remains on the edge labels.

## v1.45.0 — 2026-08-19

Domain Model Explorer — the follow-up parked on 10.08 when the module picker
shipped: pick a whole module because it's the only filter available, even
when the actual question is "what touches this one entity."

- **Explore one entity and its neighbors.** Below the module picker, type or
  pick an entity, choose 1 or 2 hops, and the tool draws just that entity
  and what associates to it — no new dependency, no new query, the same
  in-memory model the module picker already projects from. The 150-entity
  size guard that protects "All modules" applies here too, since a 2-hop
  radius around a hub can still be large.
- **Click a neighbor to re-center there.** The result isn't a one-shot
  filter: clicking any entity node in an explored diagram walks the
  neighborhood outward from that entity instead, at the same radius —
  scoped to stay off diagrams drawn from the module picker, where a click
  doing something new would be a surprise.
- Help and README updated; `archProjectModel` (the module-based projector)
  is refactored to share its entity/association-shaping logic with the new
  neighbor-based path (`archProjectEntities`) rather than duplicating it —
  and picked up 3 regression tests in the process, since it had none before.

## v1.44.0 — 2026-08-19

Domain Model & Architecture reframed: the tool was named and documented as a
diagram generator, but three of its four real value props have nothing to do
with drawing a picture — reading a model out of a live Postgres with no
`.mpr`/Studio Pro, publishing a table→entity map the Error Decoder and
Query Intelligence Suite pick up automatically, and a module dependency view
Studio Pro cannot produce (it renders one module per tab). A 150-entity guard
already stops the one mode that genuinely doesn't scale ("draw the whole
model"), so this wave fixes the promise rather than the renderer.

- **Model insights panel.** Loading a model now surfaces, before you draw
  anything: the most-coupled module pairs, the highest-degree ("hub")
  entities, and a count of orphan entities with zero associations — all
  derived client-side from data already in memory, no new queries. Verified
  against a real 338-entity/40-module application: `System.User` (109
  associations) and `Beneficiary.Beneficiary` (47) surfaced as the top hubs,
  `MxModelReflection ↔ System` (18) as the tightest module coupling, and 66
  entities flagged as orphans.
- **Tool renamed** from "Domain Model & Architecture Diagrammer" /
  "... Visualizer" (two different oversold names in help text and README) to
  the plain "Domain Model & Architecture" already used in the sidebar.
- **Help rewritten**: the live-database path now leads instead of appearing
  as step 4, the previously-undocumented Modules view gets its own step, and
  a new interpretation section explains what a hub, an orphan, and a module
  coupling count actually mean for someone reading an unfamiliar model.

## v1.43.2 — 2026-08-18

One parsing bug, reported from the Query Extractor and traced back to the log
parser every log tool shares — plus two display fixes that were already waiting in
the tree.

- **Log lines from bundled libraries no longer get glued onto the record above
  them.** Mendix Cloud interleaves the runtime's own log with anything a bundled
  library prints straight to stdout — opensaml, the AWS SDK, Xerces — and those
  lines carry no Mendix prefix, no container tag and no timestamp. The parser
  treated every unrecognized line as a continuation, which is right for stack
  traces and multi-line query plans and wrong for these: the foreign text was
  appended to whatever record happened to be open. When that record was a
  `ConnectionBus_Queries` slow-query warning, the text landed **inside the SQL**,
  so the Runnable SQL panel ended a statement with
  `ORDER BY … ASC [JettyServer-14065] INFO org.opensaml…` and the SQL formatter
  dutifully rendered the library's `from` as a second `FROM` clause. Measured on
  a production log of 123 883 records: **23 769 records carried foreign text and
  130 of 556 extracted queries had corrupted SQL — now 0 and 0**, with the query
  count itself unchanged. Across the ten-app reference corpus the bug hit **6 of
  10 apps**; the four clean ones use neither SAML nor S3, which is the whole
  pattern. Apps that do are hit hard: ~19% of all records in the worst file.
- **Those lines now appear as their own entries** rather than vanishing —
  filed under the logger that wrote them (`org.opensaml.xmlsec.algorithm.AlgorithmSupport`),
  at their own level, keeping the thread name, and inheriting the timestamp of the
  record they interrupted, since they carry none of their own. Nothing is dropped:
  the skipped-line counter is unchanged on every file in the corpus.

Both parsers were fixed, because there are two: the shared one behind the Query
Extractor, Microflow Tracer and WS/REST Extractor, and the Log Viewer's own. Their
routes into the bug differed — the shared parser treats any unmatched line as a
continuation, the Log Viewer falls through its pattern list into the same glue —
but the corrupted output was identical.

v1.43.0 recorded this defect from the other end without recognising it: three
queries that still could not be planned by "Run EXPLAIN live" were written off as
"SAML log lines the Query Extractor mis-extracts as SQL". They were not
mis-extracted. They were correctly extracted statements with a SAML log line
stapled to the end.

The on-prem log format is a separate, still-open gap: the shared parser does not
recognise it at all (`2026-07-10 11:39:04.612 INFO - Node: msg` — a space instead
of `T`, no container tag), so `detectFormat` falls through to CSV and shreds the
file on commas. The Log Viewer is unaffected; it has its own pattern for that
shape. Left for its own change rather than folded in here.

Two display fixes ride along, unrelated to any of the above:

- **HTTP Status Codes no longer prints its own markup as text.** Three entries — 303,
  401 and 560 — write `<code>` and `<strong>` into their *In Mendix* and *More
  Information* text, because what they are drawing a distinction between is URL paths
  (`/SSO/assertion` vs `/link/…`, `/xas/` vs `/odata/…`), and those have to read as
  code for the sentence to make its point. Both render paths escaped those fields, so
  the reader got a literal `<strong>two unrelated problems that share one code</strong>`
  mid-sentence instead. The two fields that carry markup now render as HTML; `name` and
  `desc`, which carry none, stay escaped. The table is a hardcoded literal in the tool's
  own source and nothing user-supplied reaches it.
- **The JSON Formatter's empty-state icon is drawn from the icon sprite** like every
  other one. It was the last place still carrying a hand-pasted inline SVG, and that
  copy put its two chevrons on `x=2…22` while the page outline they sit on spans
  `x=4…20` — so the brackets crossed and overshot the edges of the document they were
  meant to sit inside. The XML Formatter's identical empty state had been using the
  sprite all along.

---

## v1.43.1 — 2026-08-16

A layout defect in the Nginx Log Analyzer, found while regenerating the README
screenshots — and the reason it went unnoticed for so long is worth recording.

- **Error Log results no longer leak onto the Access Log tab.** The results block
  was nested one level too high in the markup — a sibling of the tab container
  rather than a child of it. Two consequences, both fixed by moving a single
  closing tag: analysing an error log and then switching back to Access Log left
  the error results sitting on screen under the wrong tab, and the emptied input
  container kept its `flex: 1` share, pushing the results down behind **365 px of
  blank space**. The Access Log tab was always nested correctly, which is why only
  one half of the tool showed the bug.
- **README screenshots regenerated against v1.43.x** and reduced to the 24 the
  README actually references — three orphans that no page linked to are gone.

The screenshot pipeline itself had been reporting success while producing wrong
images: it drove a "Gantt" tab the Nginx analyzer has never had (so that shot was
a byte-identical copy of the Access Log one), it skipped the Query Extractor demo
on a fixture path that had moved (so that shot showed an empty tool), and it drove
the Data Factory UI from before the v1.19.0 wizard rewrite (so that shot showed an
empty first step). All three are fixed in the dev-only generator, which is not part
of the shipped package.

---

## v1.43.0 — 2026-08-16

Acting on an external audit — but only on the parts that survived being checked
against the code. Several of its findings were measured and turned out not to be
defects; those are listed at the end so nobody re-opens them.

- **"Run EXPLAIN live" now works on queries taken from a log.** Mendix writes its
  SQL with JDBC `?` placeholders, not PostgreSQL's `$1`, and PostgreSQL cannot
  parse them — so the feature failed on almost everything real while working
  perfectly on hand-typed examples. Measured by SQLSTATE on a production log:
  **43 of 44 distinct queries died with `syntax_error`; now 3 do** — and those
  three are not queries at all, they are SAML log lines the Query Extractor
  mis-extracts as SQL. Placeholders are rewritten, then planned one of three
  ways: with the **actual values** when the log captured them (TRACE only), with
  PostgreSQL 16's `EXPLAIN (GENERIC_PLAN)` when it did not, and plainly when
  there are none. The UI says which kind of plan it is, because a generic plan's
  row estimates are not value-specific. Substituting `NULL` would have been
  easier and would have produced a plan for `column = NULL` — a different query.
- **The Bridge no longer dies silently on a port conflict.** `listen()` failures
  arrive as an event, not an exception; with no listener Node killed the process
  with a raw stack trace and the UI just said "Bridge Offline" forever. Now it
  names the port, the likely cause (an earlier Bridge still running) and the
  command to find the owner.
- **`/project-insights` no longer freezes the Bridge.** Its directory walks were
  synchronous, so scanning `deployment/web` and `javasource` blocked everything
  else the Bridge was doing — live log streaming, load-test polling, OTEL ingest.
  On a 13 000-file tree the old code blocked the event loop for **1 270 ms**; the
  new one leaves it responsive (worst gap **64 ms** while serving 27 concurrent
  requests), with identical results.
- **Long load tests survive a background tab.** Browsers throttle timers in a
  hidden tab to roughly one firing per minute, but the Bridge's dead-man switch
  gave up after 15 s — so switching tabs killed a healthy run with "the browser
  stopped polling for results". The switch now waits 90 s, and the page polls
  immediately on returning so the numbers are current rather than a minute stale.
- **A truncated OTLP timestamp no longer rejects a whole batch of spans.** The
  zero-dependency protobuf decoder read `fixed64` fields without checking the
  buffer length, so a short field threw out of the decoder and turned into HTTP
  400 for the entire request.

Checked and deliberately **not** changed, with the evidence, so they stay closed:
exporting 30 000 rows takes **108 ms** (not the reported 3–8 s freeze); the
virtual list forces an explicit height on every row and its content is
`nowrap`, so rows cannot vary; the cross-tool Data Hub holds log text **by
reference**, so it costs no extra memory and moving it to IndexedDB would add a
copy; the SAML debugger says "signed (ds:Signature present)", never that an
assertion is valid; the Architecture visualizer already guards models over 150
entities. One proposed fix was rejected as incorrect: treating the leading column
of a composite `UNIQUE(a, b)` index as unique would turn a correctly detected
many-to-many into a false one-to-many — `UNIQUE(a, b)` does not make `a` unique.

## v1.42.1 — 2026-08-15

No user-facing change: the application in this ZIP is identical to v1.42.0 apart
from the version string. It exists to carry the CI/release-pipeline fix below to
a tag, which is the only way the new publish action can actually be exercised.

- **The workflows no longer run on the deprecated Node 20 action runtime.** The
  runner had started forcing node24 on `actions/checkout@v4`,
  `actions/setup-node@v4` and `softprops/action-gh-release@v1`, all of which still
  declared node20 — so every run carried a deprecation warning and executed code
  on a runtime it was not built against. Now on the current majors (checkout v7,
  setup-node v7, action-gh-release v3).
- **CI builds on Node 24 instead of 20, which fixed a real mismatch rather than
  just modernising.** `puppeteer` 25 declares `engines.node >= 22.12.0` and
  `vite` 8 `^20.19.0 || >=22.12.0`, so the test suite had been running on a Node
  older than its own toolchain supports.

## v1.42.0 — 2026-08-15

- **The anonymizer now masks the secrets its Help had been promising.** The Help
  listed AWS access keys, generic API keys, passwords embedded in URLs and
  `Cookie`/`Set-Cookie` headers under "Auth Tokens"; the code only ever matched
  JWTs and `Bearer`/`Basic`. In a tool whose job is to decide whether a secret
  leaves the building, an overstated coverage claim is a security problem, not a
  documentation one — someone reads the Help, believes their AWS key was masked,
  and sends the log. All four are now implemented, plus a fifth: the same
  sensitive headers **inside a HAR**, where the name and value sit in separate
  JSON fields and neither the raw-header nor the `label=value` rule could see
  them. A HAR is the densest secret-bearing file a developer shares, and this
  toolkit has an analyzer for it.
- **Only the secret is replaced, not its context.** `Cookie: [COOKIE]`,
  `api_key=[SECRET]`, `scheme://user:[URL_PASSWORD]@host` — the label, header
  name, URL host and user survive, so the log is still diagnosable after
  anonymizing. Generic secrets are matched by their *label* rather than by value
  shape, because an API key has no universal format; the Help now says so
  plainly, including the consequence that a secret under an unusual name needs a
  custom keyword or regex.
- **Fixed: a URL password was labelled `[EMAIL]` and took the hostname with it.**
  `scheme://user:pass@host` parses as an e-mail address (`pass@host`), and e-mail
  masking is on by default, so the e-mail rule won the tie on identical start
  offsets. The password was still masked — no leak — but the label was wrong and
  the hostname the URL rule deliberately preserves was swallowed. Secret rules
  now register ahead of every general-purpose rule. Found by running the real
  Worker in a browser; the unit tests could not see it because each isolates a
  single rule with the other categories switched off.
- **First tests for this tool, ever.** ~35 assertions that execute the stringified
  `workerLogic` — the exact source that ships to the browser — including a group
  that runs with the real default checkboxes to cover cross-category collisions.
  Verified against 2 454 066 lines of production logs plus a HAR, a CSV and an
  XML export: zero false positives.

## v1.41.0 — 2026-08-13

Mined from a new reference corpus: **3.1 GB of production logs from ten Mendix
apps** (340 863 ERROR/WARNING records, 7 791 364 HTTP requests). Every number
below was measured by running the shipped code over that corpus, not estimated.

- **Error Decoder: 43 → 56 rules, coverage 75.7% → 89.7%.** The existing ruleset
  was run over all 340 863 records to find what it missed; grouping the 82 891
  misses by log node showed ~58% were platform signatures with no rule. Thirteen
  new ones close that gap: autocommitted objects surviving to logout (25 301
  records alone), slow-query warnings, widget XPaths missing a parameter, refused
  microflow calls, `Ids should not be null`, malformed email recipients, import
  mapping and XSD validation failures, missing cachebust tokens, and more. Most
  decode a *warning* rather than an exception — the lines an operator scrolls
  past for months, each naming a concrete modelling defect. What stays unmatched
  is deliberate: each app's own custom log nodes, which generalise to no other
  Mendix app. `_local_assets/edx-coverage.js` reproduces the figure.
- **Nginx Analyzer: 404s are classified by whose fault they are.** The bot
  detector was inline in the render function — unmeasurable and untestable — and
  caught 1 415 of 48 499 real 404s (2.9%). It is now a pure
  `nginxClassifyTraffic(records)` splitting them into scanner probes (95.5%),
  browser conventions (2.9%) and **your own broken references (1.6%)** — the only
  fixable group, now listed first and tagged. That surfaced a dead REST endpoint,
  a missing theme image, a missing webfont and two undeployed widget source maps
  that had been invisible under the noise. Classification uses path and user agent,
  then attributes an IP's remaining 404s to the same sweep once it has made three
  confirmed probes — behaviour instead of an ever-growing blocklist, which is what
  shrank the app bucket from 45.4% to 1.6%. **Scanner sources** now also reports
  how many *distinct* paths each IP swept (the top one asked for 4 676).
- **HTTP Status Codes: the codes a Mendix access log actually returns.** Added
  **303** (62 769× in the corpus — SAML SSO and Deep Link completing, and normally
  not a problem), **560** (not IANA-registered but the Mendix runtime's own, on
  `/xas/`; established by correlation — every one lines up to the millisecond with
  an `An error has occurred while handling the request` line in the runtime log)
  and **408**. **401** was rewritten as the two unrelated problems that share it:
  an expired browser session on `/xas/` versus wrong integration credentials on
  `/odata/`–`/rest/`. `551` occurred exactly once in 7.8M requests — too thin to
  define, so it is named in the 560 entry rather than given an invented meaning.

## v1.40.0 — 2026-08-10

- **Frontend architecture documented as it actually is.** `docs/frontend-architecture.md`
  described a migration to global-free ES modules, illustrated by one converted
  tool. It never happened, and after 49 tools it will not: the rewrite explains
  the real shape — `public/` shipped unbuilt, 513 `window` assignments backing
  376 inline handlers, and the rules that follow from both — instead of a plan
  contradicted by every file in the repository.
- **This changelog.**
- **Fixed: `npm start` from the release ZIP failed with `MODULE_NOT_FOUND`.** The
  package shipped `sync-app-version.js` but not `sync-sw-version.js`, and
  `prestart` runs both. Broken from v1.32.0; unnoticed because the `.bat`
  launcher calls `node` directly and skips npm entirely. Found by unpacking the
  published v1.39.0 artifact and running the documented command.

## v1.39.0 — 2026-08-10

- **The application can be operated from the keyboard.** All six built-in dialogs
  plus the command palette were in the tab order *while closed*; none trapped or
  restored focus; Escape closed two of eight; 45 controls (sort headers, filter
  chips) were unreachable. `components/a11y.js` fixes all of it by observation —
  decoration plus one delegated key handler plus a `MutationObserver` — rather
  than by editing ~60 markup sites.
- `--text-muted` failed WCAG AA in both themes (2.8:1); now clears 4.5:1 against
  every background it appears on.
- The theme follows `prefers-color-scheme` until you choose one; `prefers-reduced-motion`
  applies app-wide instead of only to toasts; long parses announce their progress.

## v1.38.0 — 2026-08-10

- **Correlation Flow has the ID list its help had been promising.** The tab was an
  empty box, useful only if you already knew the ID. It now ranks every
  correlation ID in the log — errors first, then volume — each labelled with its
  microflow. IDs are read from the runtime's own bracketed marker, not from any
  UUID on the line, because a log carrying SAML assertions is full of
  identity-provider claim IDs that are not correlation IDs.
- A log with no correlation IDs (the norm at INFO) says so and names the log node
  to raise.

## v1.37.0 — 2026-08-10

- **Error Decoder rules mined from 15 000 real error records** instead of from
  documentation. Measured against five production logs, the decoder recognised
  10% of the volume and only 4 of its 33 rules ever fired. Ten new rules took
  coverage to 91%; what remains unmatched is application logging, deliberately.
- The log node now travels with the message, so `SAML_SSO: null` — the single most
  frequent line in the corpus — no longer arrives as a bare `null`.

## v1.36.0 — 2026-08-10

- **A domain model you can read and navigate.** Diagrams rendered at an effective
  0.07× on a large model, in stale theme colours at 1.3:1 contrast, with no zoom
  and nothing to scroll. Adds wheel zoom, drag-pan, Fit and 1:1, and re-themes on
  toggle. (The measuring bug behind it: `mermaid.init()` is async in v11, so
  everything was sized from a placeholder.)

## v1.35.0 — 2026-08-10

- **Startup payload 5.47 MB → 1.87 MB (−66%).** mermaid and chart.js were loaded
  unconditionally for four tools out of 38; they now arrive on first use. Offline
  precaching is unchanged.
- **`browser-smoke-test.js` joins `npm test`** — the first test that loads
  `index.html`, walks all 37 tools and exercises the cross-tool jumps.

## v1.34.0 — 2026-08-10

- **Context travels with the click.** The Error Decoder receives the timestamp and
  correlation ID of the row it was opened from, so a diagnostic check scopes the
  Query Extractor to ±30 s and the Log Viewer and Tracer to that ID.
- HAR data joins the Incident Report; "By endpoint" view for REST & WS Extractor.

## v1.33.0 — 2026-08-10

- **"What costs the most", not "what was slowest once".** By-statement aggregation
  in the Query Extractor, plus two Insights categories (slow queries grouped by
  statement, log nodes running at TRACE/DEBUG).

## v1.32.0 — 2026-08-10

- **Failures surface instead of being swallowed.** 78 `alert()` calls became
  toasts, plus a global error handler.
- Portable settings (export/import), and offline that actually works — the service
  worker precache went from 8 entries to 81, generated from the filesystem.

## v1.31.0 — 2026-08-10

- **The diagnostic loop closes back to the Log Viewer.** Every cross-link led away
  from it and nothing came back, though the receiving half was already written.
- Fixes to three shipped features, including an N+1 detector that was testing the
  wrong string.

## v1.30.4 — 2026-08-10

- Query preview formatted by the SQL Formatter engine; bound parameters no longer lost.

## v1.30.3 — 2026-08-10 *(no release published)*

- Sanitizer reveals a flagged character in the input, wrapped lines included.

## v1.30.2 — 2026-08-10

- The old bridge window is closed during auto-update; SQL bracket matching.

## v1.30.1 — 2026-07-27

- Anonymizer: Luhn check on card numbers, specific-before-generic match order.

## v1.30.0 — 2026-07-27 *(no release published)*

- REST Load Tester: Basic/Bearer auth and a run summary.

## v1.29.0 — 2026-07-27 *(no release published)*

- Import a published OpenAPI/Swagger operation straight into a load test.

## v1.28.0 — 2026-07-27 *(no release published)*

- **Message Factory** — one sample message becomes a different message per request.

## v1.27.0 — 2026-07-26 *(no release published)*

- **REST Load Tester** with a live thread slider and continuous runs; Mock Server
  unblocked for Mendix callers.

## v1.26.1 — 2026-07-25 *(no release published)*

- Incident Report mirrors each tool's current filter (WYSIWYG) rather than the
  full loaded set.

## v1.26.0 — 2026-07-25 *(no release published)*

- Formatters overhaul: tokenizer highlighting, bracket/if-else and tag matching,
  an Edit view, recursive SQL subqueries.

## v1.25.0 — 2026-07-25 *(no release published)*

- Error Decoder 404 rules; the Log Viewer's Explain chip appears only when the
  decoder actually recognises the signature.

## v1.24.1 — 2026-07-25 *(no release published)*

- Post-review hardening: bcrypt cost guard, SAML certificate dates, seed numeric
  precision.

## v1.24.0 — 2026-07-25 *(no release published)*

- Platform and security depth: HAR waterfall, XPath→OQL, OData filter builder,
  SAML X.509, BCrypt verify, Data Factory FK links, Dev Studio auto-reconnect.

## v1.23.0 — 2026-07-24 *(no release published)*

- Data & Format depth: JSON path/find, XML XPath, Sanitizer clean summary, Excel
  column override, Markdown snippets, Mendix REST payload.

## v1.22.0 — 2026-07-24 *(no release published)*

- The utility tools brought up to the diagnostic tools' level of polish.

## v1.21.0 — 2026-07-24 *(no release published)*

- Sharper diagnostics: Log Viewer correlation ID and badges, Query Extractor
  compare, Error Decoder ruleset, Incident Report summary, REST/WS highlighting.

## v1.20.0 — 2026-07-24 *(no release published)*

- Deep links, per-tool state persistence, JWT signature verification.
- A consistent Ctrl+Enter shortcut and configurable telemetry alert thresholds.

## v1.19.0 — 2026-07-24 *(no release published)*

- **Data Factory 4-step wizard**, unifying manual, single and multi generation.
- String/comment-safe SQL/OQL formatter engine, three SQL Explain detectors, a
  Microflow Expression Formatter, configurable indent and keyword case.

## v1.18.1 — 2026-07-20

- Curated screenshots for the v1.18.0 features.

## v1.18.0 — 2026-07-20

- Live DB Index Advisor, Domain Model, **Data Hub** (load a log once, use it in
  four tools), Scheduled Events Monitor, Excel Converter, Data Factory import.

## v1.17.1 — 2026-07-19

- Help and README for the v1.17.0 features.

## v1.17.0 — 2026-07-19

- Live EXPLAIN, the Microflow Tracer N+1 detector, telemetry modularization,
  nginx p95/p99, command-palette actions.

## v1.16.0 — 2026-07-19

- Log Viewer: levels matrix and line bookmarks.

## v1.15.1 — 2026-07-19 *(no release published)*

- Control heights normalized via `--control-h`; undefined-variable aliases completed.

## v1.15.0 — 2026-07-18

- **Error Decoder**, **Incident Report**, unified exports.

## v1.14.0 — 2026-07-18

- **Log Insights** tab.

## v1.13.0 — 2026-07-18

- **REST & WS Extractor**.

## v1.12.0 — 2026-07-17

- Hardening: aggregation tests, Help coverage lint, a reusable virtual list.

## v1.11.0 — 2026-07-17

- Sanitizer detects escaped control-character references and PUA/noncharacter codepoints.

## v1.10.1 — 2026-07-17

- Form-row button height normalized.

## v1.10.0 — 2026-07-17

- **Microflow Tracer**.

## v1.9.4 — 2026-07-16

- Annotated tags, so `--follow-tags` actually pushes them.

## v1.9.3 — 2026-07-16

- Release guard against untagged version bumps; one-shot `npm run release`.

## v1.9.2 — 2026-07-16

- A hint when a non-error log lands in the Error Log tab.

## v1.9.1 — 2026-07-15 *(no release published)*

- Nginx: Clear no longer breaks the Error Log input layout.

## v1.9.0 — 2026-07-15 *(no release published)*

- **The shared single-pass log parser plus a Web Worker** — the parser all four
  log tools still use.

## v1.8.0 — 2026-07-15 *(no release published)*

- In-place XPath preview and a return chip for cross-tool jumps.

## v1.7.1 — 2026-07-15 *(no release published)*

- Drag & drop log files onto the query list.

## v1.7.0 — 2026-07-15 *(no release published)*

- Query Extractor: stats bar, slow-only filter, export, slow-query warning ingest.

## v1.6.0 — 2026-07-15

- In-app update checker with self-update, and the welcome tour.

## v1.5.0 — 2026-07-15

- The launcher downloads portable Node.js when it is missing.

## v1.4.3 — 2026-07-14

- Release packaging fixes.

## v1.4.2 — 2026-07-14

- The bridge starts without `npm install`.

## v1.4.1 — 2026-07-14

- XPath Formatter reprofiled as a linter; the top bar became the single owner of
  tool identity; Markdown drag & drop.

## v1.3.0 — 2026-07-13

- Security and code-quality audit implemented; README with the full tool list and
  screenshots.

## v1.2.0 — 2026-07-12

- Nginx Analyzer improvements, global filters, UI refactor.

## v1.1.0 — 2026-07-11

- Data Factory preview; screenshots for Mock Server, Nginx and Query Extractor.

## v1.0.0 — 2026-07-11

- First release, with the GitHub Actions release pipeline.
