// ============================================================
// HELP DATABASE & CONTROLLER FOR MXDEV SWISS TOOL
// ============================================================

const TOOLS_HELP = {
  'log-viewer-stream': {
    title: 'Mendix Log Viewer - Log Stream',
    description: 'Tool for rapid analysis, searching, and filtering of Mendix application logs. Instead of opening giant text files in a traditional notepad, you can load them here, filter loggers and error levels, and automatically group (aggregate) identical errors.',
    howToGet: `
      <ul>
        <li><strong>Mendix Cloud:</strong> Log in to the Mendix Portal, go to <em>Environments</em> → select an environment (e.g., Production) → <em>Details</em> → <em>Logs</em> → click <em>Download Log File</em> or download archive logs.</li>
        <li><strong>Studio Pro Console:</strong> the Console log exported from Mendix Studio Pro as a <code>.csv</code> file (<code>Type, TimeStamp, LogNode, Message</code> columns) is also supported — the viewer recognizes the format by content, not by the file extension. Studio Pro writes its dates month first (<code>09/27/2026</code>) whatever your regional settings are; every tool shows them day first (<code>27/09/2026</code>), and search and the date filter use that form.</li>
        <li><strong>Grafana:</strong> logs pulled through Grafana (Loki) export as an <em>envelope</em> — the Mendix line sits in one column with Grafana's own timestamp columns in front of it. All three download buttons are supported and detected by content: <strong>TXT</strong> (<code>epoch ⇥ ISO ⇥ line</code>), <strong>JSON</strong> and <strong>CSV</strong> (data-frame columns, mapped by name). Two things to watch on the Grafana side: selecting specific fields/columns makes the TXT export replace the log line with the label values, so leave the default view or explicitly include the log-line body; and Grafana always prepends its own columns, so no query can make it emit the native Mendix shape.</li>
        <li><strong>Mendix on Kubernetes, JSON format:</strong> logs of an environment with <code>runtimeLogFormatType: json</code> (<code>{"node":&hellip;,"level":&hellip;,"message":&hellip;,"timestamp":&hellip;}</code>, one record per line) are read as they are, also from <code>kubectl logs --timestamps</code> and from inside a Grafana export. Search works on the text shown in the row; <strong>Export Filtered</strong> gives the original lines back.</li>
        <li><strong>A file that is not a log</strong> is not shown as one: the message names the formats that are read. This holds for the Log Viewer, Log Query Extractor, Microflow Tracer and REST &amp; WS Extractor.</li>
        <li><strong>Local Environment:</strong> In your Mendix project folder, logs are located at <code>[project_directory]/deployment/log/log.txt</code>.</li>
        <li><strong>Hybrid Environments (Docker):</strong> Download container logs using the command: <code>docker logs [container_name] > app_log.txt</code>.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Drag and drop the log file (e.g., <code>.txt</code>, <code>.log</code>, <code>.csv</code>, or gzipped <code>.gz</code> archives from Mendix Cloud) directly into the browser window or paste raw log text into the input field. Several files dropped together are merged into one chronological timeline. Loading a file while another log is on screen <strong>replaces</strong> it &mdash; the notice that follows offers <strong>Undo</strong> and <strong>Merge instead</strong>. Once a log is parsed, the <strong>Insights</strong> tab shows how many problem categories it found.</li>
        <li>Use the filters in the toolbar: enter a phrase (e.g., Microflow name), pick log levels or filter by a specific logger name (e.g., <code>ConnectionBus</code>). The level chips (TRACE, DEBUG, INFO, WARN, ERROR, CRITICAL) work like a Grafana legend: a click shows <em>only</em> that level, <strong>Shift</strong>/<strong>Ctrl</strong>+click (Shift+Enter from the keyboard) adds or removes one, and clicking the only active level brings every level back. A level that is switched off has a dashed outline. The stream follows once you pause typing, <strong>Enter</strong> applies the phrase at once.</li>
        <li><strong>Export Filtered</strong> of a Studio Pro CSV gives a <code>.csv</code> with the original rows, so it opens again with the same dates. A mix of a Studio Pro export and other logs is written as plain log lines.</li>
        <li><strong>Filter or Highlight &mdash; two ways to search.</strong> The switch next to the search box decides what a phrase does. <strong>Filter</strong> (the default) hides every line that does not match, so the stream, <strong>Export Filtered</strong>, the <strong>Incident Report</strong> and the counts all narrow to the matches. <strong>Highlight</strong> keeps every line, marks the matches and shows a counter (<code>3 / 47</code>) with arrows to step between them &mdash; use it when you need to read what happened <em>around</em> an error rather than see the error on its own. <strong>Enter</strong> jumps to the next match, <strong>Shift+Enter</strong> to the previous one. In Highlight mode the search deliberately does not narrow the export or the counts, and a note above the stream says so while it applies. Matches are marked wherever they occur &mdash; in the message, the logger name, the timestamp, and inside collapsed stack traces, where the <em>Show N frames</em> toggle reports how many frames matched.</li>
        <li>Narrow down to a specific time window by picking a From / To time (hours, minutes and seconds, e.g. <code>09:00:00</code> &rarr; <code>10:00:00</code>; both ends included) and optionally selecting a date. Without a date the range applies to every day in the log.</li>
        <li><strong>Records over time</strong> &mdash; the strip above the stream plots how many lines were written across the whole log, so a burst (a restart, a retry storm, a runaway loop) shows up as a spike you can see before you read a single line. It has two lanes: the upper one is total volume, the lower one carries only WARN and ERROR on its own scale &mdash; stacked together, a handful of errors would vanish under tens of thousands of INFO lines. Both lanes are drawn twice: dark bars are the whole file and brighter bars the current filter, so after narrowing to ERROR &mdash; or to a range dragged off the chart &mdash; you can still see where the rest of the run's activity and trouble sit. In the severity lane any slice holding at least one warning or error is drawn at a minimum height, so a single error next to a burst of a hundred stays visible instead of rounding away to nothing; hover for the exact counts. <strong>Drag</strong> across the strip to filter to that window (precise to the date, unlike the From / To fields, which match the clock time on every day); <strong>click</strong> to jump the stream to that moment; <strong>hover</strong> for the counts in that slice. The orange band shows which part of the timeline is on screen and follows you as you scroll. Lines whose timestamp cannot be read are left off the chart and counted underneath it.</li>
        <li><strong>Clear all filters</strong> (right-hand end of the filter row) resets the whole stream in one click &mdash; search phrase, log levels, time range, logger name, date, any range dragged off the timeline and any active signature filter. It appears only while at least one filter is set, and it leaves the loaded log alone: use <strong>Clear</strong> in the module bar if you want to unload the file itself &mdash; an <strong>Undo</strong> notice gives it back, bookmarks included, for 10 seconds.</li>
        <li>Click <strong>Aggregate Errors</strong> in the top right corner of the module bar to open a modal with a summary of unique errors and their occurrence statistics (useful for locating error loops).</li>
        <li><strong>Data Hub &mdash; load the file once, use it everywhere:</strong> once a log is parsed, a bar above the stream reports <em>Loaded: file &middot; N records &middot; format</em> together with <strong>Open in&hellip;</strong> buttons for the Log Query Extractor, Microflow Tracer and REST &amp; WS Extractor. One click hands the very same file over &mdash; no second drag-and-drop, and no second parse either: the records the first tool parsed travel with the file. A <code>&check;</code> marks the tools that already received it; <strong>&times;</strong> makes the toolkit forget the file (the tools keep what they parsed). This is also the only way to get a gzipped <code>.gz</code> Mendix Cloud download into the other tools: the Log Viewer unpacks it and shares the decompressed text. When you drop several files at once only the last one is shared &mdash; the bar says so. Sending the file to a tool that already shows other data asks first, because the Query Extractor, Microflow Tracer and REST &amp; WS Extractor have no Undo; the Log Viewer does not ask &mdash; it offers <strong>Undo</strong> after the replace instead.</li>
        <li><strong>Bookmark lines</strong> with the <code>&#9734;</code> star at the start of any row — pinned lines are collected in a bar above the stream that survives every filter change. Click a bookmark to jump straight back to that line (if it is hidden by the current filter, filters are cleared so it can be shown). Ideal for marking the key moments of an incident while you keep filtering around them.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>ConnectionBus errors:</strong> Usually indicate database problems, query timeouts, or attempts to write incomplete objects.</li>
        <li><strong>ActionManager errors:</strong> Indicate a failure in Microflow / Activity execution. Check the Microflow name provided in the log and navigate to it in Mendix Studio Pro.</li>
        <li><strong>Jetty / Connector errors:</strong> Suggest network issues, dropped client HTTP connections, or server response timeouts to a user request.</li>
        <li><strong>Rows whose logger is a Java package name</strong> (e.g. <code>org.opensaml.xmlsec.algorithm.AlgorithmSupport</code>) or the literal <code>External</code> did not come from the Mendix runtime. They were printed to stdout by a library bundled with the app &mdash; opensaml, the AWS SDK, Xerces &mdash; through its own logging framework, so they carry no Mendix log node and no timestamp of their own. They are shown at the time of the runtime record they interrupted, which is accurate to the second but not to the microsecond. Apps using SAML or S3 produce tens of thousands of them per day; they are ordinary library chatter, not application errors.</li>
      </ul>
    `
  },
  'log-viewer-insights': {
    title: 'Mendix Log Viewer - Insights',
    description: 'A triage overview that scans the loaded log for known Mendix problem patterns and shows one card per issue that actually occurs — never an empty report. It works on ordinary production logs (INFO level and above): permission violations, session-state bloat, TaskQueue failures and slow-query warnings all log at WARNING/ERROR, so no DEBUG/TRACE is required. Click any card (or a row in its breakdown) to jump to the Log Stream filtered to exactly those entries.',
    howToGet: `
      <p>Any Mendix log works — the same files you load in the Log Stream tab. Insights reads the records already parsed there, so nothing extra is needed.</p>
      <ul style="margin-top:var(--sp-2); margin-left:var(--sp-4); list-style-type:disc;">
        <li><strong>Standard production logs (INFO+):</strong> permission violations, request-state bloat, TaskQueue failures and per-node error hotspots are all captured — these events log at WARNING/ERROR.</li>
        <li><strong>Background-job run statistics:</strong> if you also need scheduled-event durations and microflow-level detail, raise the relevant log nodes to <code>DEBUG</code>/<code>TRACE</code> — but that is <em>not</em> required for the cards here.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Load a log in the <strong>Log Stream</strong> tab, then switch to <strong>Insights</strong>.</li>
        <li>Read the summary line (entries scanned, error/warning totals, number of problem categories, plus any observations). Cards are sorted with errors first, then warnings, then observations, and by frequency within each.</li>
        <li>Each card shows the count, a one-line summary and a sample message. Click <strong>Breakdown</strong> to expand the per-microflow / per-task / per-message drill-down.</li>
        <li>Click a card header or a breakdown row to open the Log Stream pre-filtered (log node + level + search) to just those entries.</li>
        <li>If no cards appear, the log is clean at WARNING level and above — that is itself a useful result.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Access denied (WebUI):</strong> a user tried to run a microflow/page they lack rights for. A single microflow denied to many users usually means a missing or misconfigured entity/page access rule.</li>
        <li><strong>Request state bloat (RequestStatistics):</strong> a request kept far more objects in session state than the threshold — a common cause of memory pressure and slow pages. The card reports the peak object count observed.</li>
        <li><strong>TaskQueue failures:</strong> background tasks that threw. A single task failing many times is a <em>retry loop</em> (flagged in the card) — typically one poison record; use the breakdown to get the task name and queue, then trace it.</li>
        <li><strong>Error mechanisms:</strong> the warnings and errors no other card took, grouped by what the <strong>Mendix Error Decoder</strong> says caused them rather than by text — a 404 for every file name or a null-ID retrieve for every object is one row, not hundreds. <strong>Decode</strong> on a row opens its first entry in the decoder; a click on the row filters the stream to exactly that mechanism (a banner says so, <strong>Clear Filter</strong> removes it). Entries no rule explains are one <em>unrecognized</em> row, always listed — a large count there means the log is mostly the application's own messages, which the per-node hotspots below break down. Request-state bloat, missing parameters, TaskQueue failures and slow queries keep their own cards and are not repeated here. The card appears only when the decoder recognizes at least one entry.</li>
        <li><strong>Per-node error hotspots:</strong> everything else, bucketed by log node (e.g. <code>SAML_SSO</code>, <code>Connector</code>, <code>WebServices</code>). High <code>Connector</code> 404 counts are often bots probing the public URL — noise, but worth confirming.</li>
        <li><strong>Slow queries (runtime warnings):</strong> <code>ConnectionBus_Queries</code> warnings, grouped by statement, with the worst duration observed. This is the only database signal the runtime gives you at default production log levels — no TRACE needed. <strong>Open in Query Extractor</strong> hands this log to the Log Query Extractor, which shows the full SQL and can total the cost per statement. A click on a statement filters the stream to all its executions, whatever values they carried (a banner says so, <strong>Clear Filter</strong> removes it).</li>
        <li><strong>Nodes logging at TRACE/DEBUG:</strong> an <em>observation</em>, not a problem — it states which log nodes are verbose and what share of the file they account for. On a development environment that is intentional; on production it is the usual answer to “why is this log 60&nbsp;MB and the app slow”. Cards like this are counted separately from problems in the summary line, and a log whose only card is this one is still a clean log.</li>
      </ul>
    `
  },
  'log-viewer-matrix': {
    title: 'Mendix Log Viewer - Levels Matrix',
    description: 'A pivot table of the loaded log: one row per log node, one column per severity that actually occurs, with the entry count in each cell. It answers two questions at a glance — which logger is producing the errors, and which nodes are running at DEBUG/TRACE (i.e. where verbose logging is inflating the file). Every non-empty cell is clickable and drops you into the Log Stream filtered to exactly those entries.',
    howToGet: `
      <p>Any Mendix log works — the same files you load in the Log Stream tab. The matrix counts the records already parsed there, so nothing extra is needed. Rows and columns appear only for the nodes and levels present in the file (a log with no CRITICAL line has no CRITICAL column).</p>
    `,
    howToUse: `
      <ol>
        <li>Load a log in the <strong>Log Stream</strong> tab, then switch to <strong>Levels Matrix</strong>.</li>
        <li>Read down the <strong>ERROR</strong> / <strong>CRITICAL</strong> columns first — nodes are sorted so the loggers with the most errors are at the top.</li>
        <li>Click a <strong>cell</strong> to filter the stream to that node + level; click a <strong>node name</strong> to filter to all levels of that node; click a <strong>column header</strong> to filter to that level across every node.</li>
        <li>The bottom <strong>All nodes</strong> row and the right-hand <strong>Total</strong> column give the per-level and per-node totals.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>A single node dominating ERROR/CRITICAL:</strong> that logger is where to start — e.g. all errors under <code>ConnectionBus</code> points at the database, under <code>Connector</code> at integrations.</li>
        <li><strong>Tens of thousands of TRACE/DEBUG on one node:</strong> that node was left at a verbose level. Either it is intentional (e.g. <code>MicroflowEngine</code> at TRACE to feed the Microflow Tracer) or it is bloating the log and should be turned down.</li>
        <li><strong>A node with only INFO:</strong> healthy — it is logging activity but nothing went wrong there.</li>
      </ul>
    `
  },
  'log-viewer-correlation': {
    title: 'Mendix Log Viewer - Correlation Flow',
    description: 'Visualizes the flow of requests and microflow executions based on correlation IDs in the logs, allowing you to trace a complete transaction across multiple log entries.',
    howToGet: `
      <p><strong>The runtime already writes one.</strong> Set the <code>MicroflowEngine</code> log node to <code>DEBUG</code> and every microflow execution is stamped with a correlation ID; at <code>TRACE</code> the <code>Plan</code>, <code>OQL</code> and <code>XPath</code> records carry the same ID, so one ID ties a microflow to the queries it triggered. Two shapes appear: a UUID for work the runtime starts itself (scheduled events, task queues) and <code>&lt;epochMs&gt;-&lt;counter&gt;</code> for a client request. A log running at <code>INFO</code> carries none &mdash; that is why this tab can look empty on a production log.</p>
      <p style="margin-top:var(--sp-2)">Other sources of an ID you can paste in:</p>
      <ul style="margin-top:var(--sp-2); margin-left:var(--sp-4); list-style-type:disc;">
        <li style="margin-bottom:var(--sp-1)"><strong>Mendix 10+ (OpenTelemetry):</strong> When OpenTelemetry is enabled, Mendix automatically generates a <code>Trace ID</code> for each thread, which acts as a perfect Correlation ID across your entire application.</li>
        <li style="margin-bottom:var(--sp-1)"><strong>Mendix (Legacy/Modules):</strong> For older versions, use modules from the Marketplace that inject a unique key into logs (e.g., <code>[corr_id: xyz]</code>) for every REST/Microflow action.</li>
        <li><strong>NGINX:</strong> NGINX can generate a unique ID for every incoming HTTP request using the <code>$request_id</code> variable. Add it to your <code>log_format</code> in <code>nginx.conf</code>, and pass it to Mendix via the header <code>proxy_set_header X-Request-ID $request_id;</code> so both systems log the same ID.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Switch to the <strong>Correlation Flow</strong> tab. The left column lists every correlation ID found in the loaded log, <strong>ranked by errors first, then by volume</strong>, each labelled with the microflow it belongs to &mdash; so you can find the failing request without knowing its ID.</li>
        <li>Click an ID to see its entries in chronological order, with its span and error count.</li>
        <li>Typing in the box narrows the list (by ID or microflow name). <strong>Track</strong> does something different: it scans every loaded line for that text, so it also works for a session ID, user name or any token that is not a correlation ID.</li>
        <li><strong>Show in Log Stream</strong> hands the ID over to the stream, where the level and time filters apply and the list is unbounded.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Start from the top of the list.</strong> IDs with errors are ranked first, so the request that failed is usually the first row &mdash; no need to ask the user for a timestamp.</li>
        <li><strong>For beginners:</strong> If a user reports an error, find it in the Log Stream, right-click the line and choose <em>Filter by this Correlation ID</em> &mdash; or come here and click the top row. You will see everything that happened during that exact button click.</li>
        <li><strong>Complex transactions:</strong> Helps in debugging transactions that span multiple microflows and integrations by isolating only the logs relevant to a single user action.</li>
        <li><strong>An empty list is an answer too:</strong> it means the log was recorded at a level that does not stamp correlation IDs. Raise <code>MicroflowEngine</code> to <code>DEBUG</code> and reproduce.</li>
      </ul>
    `
  },
  'log-viewer-sequence': {
    title: 'Mendix Log Viewer - Sequence Diagram',
    description: 'Generates a UML sequence diagram based on Mendix log entries, showing the interactions between different components (e.g., ActionManager, ConnectionBus, REST services).',
    howToGet: 'You need logs with sufficient detail, preferably <code>DEBUG</code> or <code>TRACE</code> for relevant loggers like <code>ActionManager</code> or <code>REST_Consume</code>.',
    howToUse: `
      <ol>
        <li>Switch to the <strong>Sequence Diagram</strong> tab.</li>
        <li>Analyze the chronological sequence of events and calls between different system components.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>For beginners:</strong> A visual way to see "what calls what". If your app hangs, check the sequence diagram to see where the last call stopped.</li>
        <li><strong>Architecture:</strong> Useful for spotting unexpected loops (e.g., a microflow calling itself recursively) or missing API calls.</li>
      </ul>
    `
  },
  'log-viewer-gantt': {
    title: 'Mendix Log Viewer - Gantt Chart',
    description: 'Plots the currently filtered log entries on a time axis, so you can see how logging activity is distributed: where it bursts, and where it goes silent. Each bar spans the gap until the next log line.',
    howToGet: 'Any timestamped log works — no special log level required. The chart uses whatever the Log Stream filter is currently showing, so narrow the levels, node or time range first if the log is large (the first 500 filtered entries are plotted).',
    howToUse: `
      <ol>
        <li>Filter the log first on the <strong>Log Stream</strong> tab — the chart follows that filter.</li>
        <li>Switch to the <strong>Gantt Chart</strong> tab.</li>
        <li>Read the bars left to right: position is when the line was logged, width is how long the log stayed silent afterwards.</li>
        <li>Hover any bar for the exact timestamp, the gap in milliseconds, and the message.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>What a wide bar means:</strong> nothing was logged for that long. That is either a genuinely quiet period, or one operation running without logging anything. It is <em>not</em> a measurement of how long that entry's operation took — a single log line carries no duration.</li>
        <li><strong>Where to go for real durations:</strong> if you need per-activity timings, the log must contain <code>MicroflowEngine</code> <code>DEBUG</code>/<code>TRACE</code> records with Starting/Finished pairs. Load the same file into the <strong>Microflow Tracer</strong> — it reconstructs actual execution durations and call trees. For query timings use the <strong>Log Query Extractor</strong>.</li>
        <li><strong>Bursts:</strong> a dense cluster of thin bars is a spike in logging activity. Cross-check it against the <strong>Insights</strong> tab — a burst is often a retry loop or an error storm rather than useful work.</li>
        <li><strong>Logs crossing midnight</strong> are handled: the axis uses full dates when the log format carries them, and keeps time-only logs moving forward when the clock wraps.</li>
      </ul>
    `
  },
  'log-query-extractor': {
    title: 'Log Query Extractor',
    description: 'Extract, parse and correlate executed SQL queries and XPath/OQL from Mendix TRACE logs. This tool converts raw Mendix log outputs into readable, formatted, runnable SQL statements with parameters automatically injected.',
    howToGet: `
      <p>Ensure your application logs contain database trace information. Here is how to configure it:</p>
      <ul>
        <li><strong>Local Studio Pro:</strong> Go to <em>Console</em> → <em>Advanced</em> → <em>Set Log Levels</em>. Set <code>ConnectionBus</code>, <code>DataStorage</code>, and <code>QueryParser</code> to <strong>TRACE</strong>. Perform the actions you want to track, then export the Console log to a CSV or TXT file.</li>
        <li><strong>Mendix Cloud:</strong> Change log levels for <code>ConnectionBus</code>, <code>DataStorage</code>, and <code>QueryParser</code> to <strong>TRACE</strong> in the Environment Details page. Download the logs from the portal.</li>
        <li><strong>No TRACE? Production still works:</strong> at <em>default</em> log levels the Mendix runtime logs a <code>ConnectionBus_Queries</code> <strong>WARNING</strong> for every slow query (&ldquo;Query executed in N seconds&hellip;&rdquo;) with the full SQL. The tool ingests these from both the Studio Pro CSV export and the raw live log downloaded from Mendix Cloud (<code>.txt</code>/<code>.log</code>) — they appear in the list marked with a ⚠ badge and a filled Duration.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Load the exported CSV or TXT log file into the tool &mdash; use <strong>Load TRACE Log</strong> or drag &amp; drop the file onto the query list. The format is detected automatically: the Studio Pro CSV export, the raw Mendix Cloud live log (<code>.txt</code>/<code>.log</code>), an on-premises or local Studio Pro runtime log and Grafana&rsquo;s TXT/JSON/CSV exports are all parsed into runnable SQL, query plans and slow-query warnings. Large files (100&nbsp;MB+) are parsed on a background thread with a progress bar, so the interface never freezes. If some CSV rows are malformed, a <strong>&ldquo;N lines skipped&rdquo;</strong> note appears next to the query counter.</li>
        <li>The tool will automatically group related log entries and extract all SQL queries. They will be listed on the left, displaying their type, transaction connection, execution duration, and estimated cost. Click the <strong>Time / Duration / Cost / Rows</strong> column headers to sort.</li>
        <li><strong>Executions / By statement:</strong> the toggle above the list switches between one row per logged execution and one row per <em>distinct statement</em> &mdash; with the execution count, total time, average and slowest run. Use it when the question is &ldquo;what costs the most&rdquo; rather than &ldquo;which single query was slowest&rdquo;: 4&nbsp;000 executions of a 3&nbsp;ms query outweigh one 400&nbsp;ms query, and only this view shows it. All the filters above still apply, so you can aggregate a time window or a search. A total is summed only from the executions the log actually timed (a logged query plan, or a slow-query warning); where it timed none, the cells read &ldquo;&ndash;&rdquo; and the count still tells you the volume. Clicking a row opens that statement&rsquo;s slowest execution in the detail pane. Exports and the Incident Report follow whichever view you are in.</li>
        <li>The <strong>stats bar</strong> above the list shows the total and average execution time, the slowest query (click it to jump to that query) and the number of duplicated statements &mdash; all recalculated live for the current filters.</li>
        <li><strong>Entity names instead of table names (optional):</strong> if you have loaded a domain model in <strong>Domain Model &amp; Architecture</strong> (<em>Load model from database</em>), the <strong>Table &middot; SQL</strong> column says <code>SELECT eShop.Order</code> instead of <code>SELECT eshop$order</code> &mdash; the names you work in, not the ones PostgreSQL uses. Without a loaded model nothing changes; this is a bonus, never a requirement.</li>
        <li>Statements executed multiple times with different parameters get a <strong>&times;N</strong> badge &mdash; use the <strong>Duplicates only (N+1)</strong> filter to instantly spot N+1 query patterns. Enable <strong>Slow only &gt; X ms</strong> to hide everything below your duration threshold.</li>
        <li><strong>Data Hub &mdash; load the file once, use it everywhere:</strong> after parsing, a bar above the list reports <em>Loaded: file &middot; N records &middot; format</em> with <strong>Open in&hellip;</strong> buttons for the Log Viewer, Microflow Tracer and REST &amp; WS Extractor. One click hands the same file over &mdash; the SQL you are looking at and the microflow that issued it come from one load, not three. A <code>&check;</code> marks tools that already have it.</li>
        <li>Use <strong>Export CSV</strong>, <strong>Copy Markdown</strong> or <strong>Export HTML</strong> (a self-contained, shareable report) in the top bar to take the currently filtered list with you &mdash; e.g. into a ticket, a wiki page or a spreadsheet. <strong>Anonymize exports</strong> replaces e-mail addresses, IPs, UUIDs, Mendix object IDs, tokens and secrets in all three with placeholders (the Log &amp; Text Anonymizer&rsquo;s rules); it is off by default, and the list on screen is not changed.</li>
        <li>Select a query from the list to see its details neatly grouped on the right:
          <ul>
            <li><strong>Runnable SQL:</strong> The final SQL statement with all <code>?</code> parameters substituted, laid out by the same formatter as the <strong>SQL Formatter</strong> tool &mdash; the same clause breaks, indentation, colours and bracket matching on hover, and it follows the indent and keyword-case settings you pick there.</li>
            <li><strong>Source XPath/OQL:</strong> The original Mendix queries that generated the SQL, including intermediate OQL translation. If Developer Studio has loaded a <strong>deployment model</strong>, this tab also names the <strong>screens that query the same entity</strong> &mdash; page and widget. That works at any log level, which matters because the XPath above it is only logged at TRACE: on an ordinary production log this is often the only answer to &ldquo;where does this query come from&rdquo;.</li>
            <li><strong>Parameters:</strong> A table listing the raw values bound to the SQL query.</li>
            <li><strong>Result Data:</strong> The raw output rows returned by the database.</li>
            <li><strong>Query Plan:</strong> The PostgreSQL execution plan in JSON format. Click <strong>Visualize Plan</strong> to open it in the Query Intelligence Explain visualizer with index suggestions &mdash; a floating <strong>&larr; Back</strong> pill returns you straight to the extractor.</li>
            <li><strong>Run EXPLAIN live (optional):</strong> If you have a local/dev PostgreSQL database of the app, fill in the read-only <em>Live database</em> panel below the plan and click <strong>Connect</strong>. Then <strong>Run EXPLAIN live</strong> executes <code>EXPLAIN</code> on the selected <code>SELECT</code> against that database and shows the fresh plan &mdash; no DBeaver, no waiting for a logged plan. This is entirely optional: without a connection the extractor works exactly as before (logged plans and manual paste). The connection is read-only (single <code>SELECT</code> only, <code>EXPLAIN</code> without <code>ANALYZE</code>, inside a <code>READ ONLY</code> transaction with a statement timeout).</li>
            <li><strong>Queries with <code>?</code> placeholders work too.</strong> Mendix logs its SQL with JDBC placeholders rather than PostgreSQL&rsquo;s <code>$1</code>, which is why nearly every statement taken from a real log used to fail with a bare syntax error &mdash; on a production log, 43 of 44 distinct queries. They are rewritten to <code>$1&hellip;$n</code> before planning, and what happens next depends on whether the log also captured the values:
              <ul>
                <li><strong>Values captured</strong> (only at <code>ConnectionBus_Queries</code> TRACE): the plan is for those actual values &mdash; the plan the database really chose.</li>
                <li><strong>No values</strong>: PostgreSQL 16+ plans it generically (<code>EXPLAIN (GENERIC_PLAN)</code>). The plan <em>shape</em> is real, but the row estimates are not value-specific, and the tool says so rather than letting you read them as if they were. On PostgreSQL 15 or older you get a plain explanation of why it cannot be planned, instead of a raw syntax error.</li>
              </ul>
              Substituting <code>NULL</code> for the missing values would have been easier, but it produces a plan for <code>column = NULL</code> &mdash; a different query from the one you are looking at.</li>
          </ul>
        </li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>For beginners:</strong> This tool bridges the gap between what Mendix executes and the underlying database. It allows you to grab a query and immediately paste it into your database client to test it.</li>
        <li><strong>Performance Tuning:</strong> Focus on queries that return a large number of rows, have high cost, or long duration. The Query Plan tab reveals whether the database is using indexes (Index Scan) or performing slow table scans (Seq Scan).</li>
        <li><strong>Duration & Cost:</strong> By setting <code>DataStorage</code> to TRACE, Mendix logs the database query execution plan. This tool parses it to display the exact execution time (Duration) and estimated Cost calculated by PostgreSQL.</li>
        <li><strong>⚠ SLOW (warning) entries:</strong> these queries exceeded the runtime's slow-query threshold and were reported by <code>ConnectionBus_Queries</code> at default log levels. On production they are the cheapest performance signal available &mdash; start your investigation there.</li>
      </ul>
    `
  },
  'microflow-tracer': {
    title: 'Microflow Tracer',
    description: 'Rebuilds microflow executions from Mendix <code>MicroflowEngine</code> logs: execution times, activity-by-activity timelines, and the call tree of sub-microflows. Answers &ldquo;which microflows ran, how long did they take, and where inside them did the time go&rdquo; &mdash; straight from a log file, without instrumenting the app.',
    howToGet: `
      <p>The tool reads <code>MicroflowEngine</code> log records. Two levels unlock two layers of detail:</p>
      <ul>
        <li><strong>DEBUG</strong> &mdash; <em>Starting/Finished execution</em> records: gives the execution list with exact durations (microsecond timestamps). Cheap enough to enable widely.</li>
        <li><strong>TRACE</strong> &mdash; adds <em>Executing activity</em> records: gives the step-by-step timeline (activity type, caption, time per step) and the call tree. Verbose &mdash; enable for a reproduction window, then switch back.</li>
        <li><strong>Local Studio Pro:</strong> <em>Console</em> → <em>Advanced</em> → <em>Set Log Levels</em> → set <code>MicroflowEngine</code> to DEBUG or TRACE, reproduce the scenario, export the console log (CSV or TXT).</li>
        <li><strong>Mendix Cloud:</strong> set the <code>MicroflowEngine</code> log level in Environment Details, reproduce, then download the live log from the portal. Both formats are detected automatically.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Load the log with <strong>Load Log</strong> or drag &amp; drop it onto the list. Large files parse on a background thread with a progress bar.</li>
        <li>The <strong>Executions</strong> view lists every microflow run with its duration, activity-step count and direct sub-microflow calls. Sub-flows are indented under their caller; the <strong>Top-level</strong> checkbox hides them. Click <strong>Time / Duration / Steps / Sub</strong> to sort, use the search box, or enable <strong>Slow only &gt; X ms</strong>.</li>
        <li><strong>Data Hub &mdash; load the file once, use it everywhere:</strong> after parsing, a bar above the list reports <em>Loaded: file &middot; N records &middot; format</em> with <strong>Open in&hellip;</strong> buttons for the Log Viewer, Log Query Extractor and REST &amp; WS Extractor &mdash; one click hands the same file over instead of loading it again. A <code>&check;</code> marks tools that already have it.</li>
        <li>Switch to <strong>By microflow</strong> for the aggregate view: calls, total, average and max duration per microflow &mdash; the fastest way to find hot spots. Click a row to drill into its executions.</li>
        <li>Switch to <strong>Background</strong> for scheduled events, task-queue workers and anything else the runtime starts on its own. Per event you get the number of runs, median/max duration, the median time between starts (<em>Every</em> &mdash; for a scheduled event that is its schedule) and a duration <em>Trend</em>. Click a row to drill into the individual runs.</li>
        <li>Select an execution to open the details:
          <ul>
            <li><strong>Activity Timeline:</strong> each logged activity with its offset from the start, type, caption and the time until the next engine event &mdash; the longest bars are where the time went.</li>
            <li><strong>Call Tree:</strong> the full caller&rarr;callee tree for this correlation ID with durations; click any node to inspect it. Recursive calls are flagged with <strong>REC</strong>.</li>
            <li><strong>Raw:</strong> the reconstructed engine events for copy-paste.</li>
          </ul>
        </li>
        <li><strong>Queries in window</strong> jumps to the Log Query Extractor filtered to the SQL that executed during this execution's time window (engine records carry no transaction ID, so the correlation is temporal). If the extractor is empty, the same file is handed over automatically &mdash; one load powers both tools.</li>
        <li><strong>Show in Log Viewer</strong> goes the other way: it filters the raw log to this execution's correlation ID, so you see everything the runtime logged under the same request &mdash; the ERROR, the stack trace, the surrounding chatter. Unlike the query window this match is exact, not temporal. The Log Stream tab is opened with all levels re-enabled so nothing stays hidden behind a filter, and an empty Log Viewer receives the same file automatically.</li>
        <li><strong>Export CSV</strong> / <strong>Copy Markdown</strong> take the currently filtered list with you.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Hot paths:</strong> sort the aggregate view by <em>Total</em> &mdash; a microflow with moderate average but thousands of calls often costs more than one slow outlier. Then check its timeline for the dominant step.</li>
        <li><strong>N+1 Anti-Pattern:</strong> look for the orange <strong>N+1</strong> badge. This means the tool detected a database retrieve (e.g., <em>RetrieveByXPath</em>) executing multiple times inside a loop. This is a common performance killer — pull the data outside the loop with a single batch retrieve.</li>
        <li><strong>Slow steps:</strong> long <em>RetrieveByXPath</em>/<em>AggregateUsingDatabase</em> steps point at database work &mdash; use <strong>Queries in window</strong> to see the exact SQL. Long <em>JavaAction</em> steps point at custom code, long <em>CallRest/CallWebservice</em> at external services.</li>
        <li><strong>REC badge:</strong> the same microflow was already on the call stack &mdash; intentional recursion is rare in Mendix; verify it terminates and isn't doing N&times; database work.</li>
        <li><strong>Unfinished (…):</strong> no Finished record in the log &mdash; usually the log window simply ends mid-execution, but combined with an ERROR nearby it can mean the microflow died with an exception.</li>
        <li><strong>Steps = 0:</strong> the log has DEBUG but not TRACE &mdash; durations are exact, only the per-activity breakdown is missing.</li>
        <li><strong>Background vs request:</strong> the split is read from the correlation ID &mdash; the runtime numbers request-driven work (<code>1784268324436-46</code>) and gives everything it starts itself a UUID. There is no &ldquo;scheduled event&rdquo; label on the engine lines, so this is the only marker available.</li>
        <li><strong>Every:</strong> a stable median interval is the event's schedule. A value far off the configured interval means runs are being skipped or the schedule drifted; the first/last run timestamps are in the row tooltip.</li>
        <li><strong>Trend (↑/↓):</strong> median of the first half of the runs vs the second half &mdash; a slow creep that no single run reveals. Needs at least 4 timed runs, and only moves off <em>≈</em> beyond &plusmn;20%.</li>
        <li><strong>⇉ overlapping:</strong> a run started while a previous run of the same event was still open. For a <em>scheduled event</em> that means the run overran its interval &mdash; two copies now compete for the same data. For a <em>task-queue worker</em> it is ordinary parallelism.</li>
        <li><strong>No MicroflowEngine records:</strong> run statistics need DEBUG, which production logs rarely have. The view then falls back to the background failures the log <em>does</em> carry (TaskQueue and friends) &mdash; the full task &times; queue breakdown is in Log Viewer &rarr; Insights.</li>
      </ul>
    `
  },
  'ws-rest-extractor': {
    title: 'REST & WS Extractor',
    description: 'Rebuilds outgoing and incoming HTTP/SOAP integration calls from Mendix <code>REST Consume</code>, <code>REST Publish</code> and <code>WebServices</code> TRACE logs. Scattered request and response log entries are paired into complete calls &mdash; method, URL, status, headers, payloads and duration &mdash; and, when <code>MicroflowEngine</code> TRACE is present, each outgoing call is anchored to the microflow that made it, closing the <strong>microflow &rarr; REST &rarr; SQL</strong> chain via cross-links to the Microflow Tracer and Log Query Extractor.',
    howToGet: `
      <p>The tool reads integration log nodes at TRACE level:</p>
      <ul>
        <li><strong><code>REST Consume</code></strong> &mdash; outgoing REST calls made by <em>Call REST service</em> activities: request/response headers and bodies, plus the configured client timeout (&ldquo;Creating http client &hellip; with timeout&rdquo;).</li>
        <li><strong><code>REST Publish</code></strong> &mdash; incoming calls to your published REST services: client IP, headers, matched operation and the outgoing response (including 404s for unmatched paths).</li>
        <li><strong><code>WebServices</code></strong> &mdash; both directions of SOAP: consumed web services (with <code>SOAPAction</code>) and incoming requests to published services.</li>
        <li><strong><code>MicroflowEngine</code> at TRACE (optional but recommended)</strong> &mdash; the <em>CallRest / CallWebservice</em> activity logged just before each outgoing call gives the correlation ID and microflow name, enabling the cross-links.</li>
        <li><strong>Local Studio Pro:</strong> <em>Console</em> &rarr; <em>Advanced</em> &rarr; <em>Set Log Levels</em> &rarr; set the nodes above to TRACE, reproduce the scenario, export the console log (CSV or TXT). <strong>Mendix Cloud:</strong> set the log levels in Environment Details, reproduce, download the live log. Both formats are detected automatically.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Load the log with <strong>Load TRACE Log</strong> or drag &amp; drop it onto the list. Large files parse on a background thread with a progress bar.</li>
        <li>The left list shows every paired call: time, node with direction (<strong>REST&nbsp;&rarr;</strong> outgoing / <strong>REST&nbsp;&larr;</strong> incoming / <strong>SOAP&nbsp;&rarr;</strong> / <strong>SOAP&nbsp;&larr;</strong>), method, status, duration and endpoint. Click <strong>Time / Status / Duration</strong> to sort; filter by direction, protocol, errors or uncertain pairing; use <strong>Slow only &gt; X ms</strong> for latency hunting.</li>
        <li><strong>Calls / By endpoint:</strong> the toggle above the list switches between one row per call and one row per <em>endpoint</em> &mdash; calls, total time, average, slowest call and error count. An integration incident is usually &ldquo;endpoint X fires 300&times; on page open, averaging 700&nbsp;ms&rdquo;, which no per-call list can show. The filters still apply, so you can aggregate just the errors or just the slow calls. Durations exist only for calls whose response was found in the log: an endpoint with none shows &ldquo;&ndash;&rdquo; rather than 0&nbsp;ms, and the &hellip; badge counts the unanswered requests. Clicking a row opens that endpoint&rsquo;s slowest call. Exports and the Incident Report follow whichever view you are in.</li>
        <li>The <strong>stats bar</strong> tracks the visible set: call count, average and slowest duration (click to jump), errors, requests without a response, and uncertain pairings.</li>
        <li>Select a call to inspect it on the right:
          <ul>
            <li><strong>Overview:</strong> method, URL/service, status, duration (request&rarr;response timestamp delta), client timeout, client IP, and &mdash; with the anchor &mdash; the calling microflow and correlation ID.</li>
            <li><strong>Headers:</strong> request and response headers as clean tables.</li>
            <li><strong>Request / Response:</strong> payloads, automatically pretty-printed when they are JSON or XML.</li>
          </ul>
        </li>
        <li><strong>Trace microflow</strong> opens the calling microflow in the Microflow Tracer; <strong>SQL in window</strong> opens the Log Query Extractor filtered to this call's time window; <strong>Show in Log Viewer</strong> filters the raw log to this call's correlation ID, which is where the reason for a failure or timeout actually lives &mdash; the connection error, the stack trace, the retry that followed. All three need the <code>CallRest</code>/<code>CallWebservice</code> anchor from MicroflowEngine TRACE, since the REST records themselves carry no correlation ID. If the target tool is empty, the same file is handed over automatically &mdash; one load powers all four tools.</li>
        <li><strong>Data Hub &mdash; load the file once, use it everywhere:</strong> the bar above the list reports <em>Loaded: file &middot; N records &middot; format</em> with <strong>Open in&hellip;</strong> buttons for the Log Viewer, Log Query Extractor and Microflow Tracer. Where the cross-links above jump to a specific call or time window, these simply push the same file into any tool you want, in any order. A <code>&check;</code> marks tools that already have it.</li>
        <li><strong>Export CSV</strong> / <strong>Copy Markdown</strong> take the currently filtered list with you.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Pairing model:</strong> Mendix logs carry no request IDs, so requests and responses are paired <em>in order, per (log node + method + URL)</em>; REST Publish responses name no URL and are paired in order over all incoming requests. A request that never got a response is left without one and does not shift the calls after it. When two calls to the same endpoint are in flight at once, both get the <strong>⇅ uncertain</strong> badge &mdash; the pairing is the most likely one, not a logged fact.</li>
        <li><strong>⏱ timeout suspects:</strong> a request with a configured client timeout and no logged response usually means the client gave up (timeout) or the log window ended mid-call. Correlate with errors around that timestamp.</li>
        <li><strong>Slow outgoing calls:</strong> the duration is pure wire time of the external service (delta between the logged request and response). A slow microflow whose time sits in a <em>CallRest</em> step is the external system's problem, not your app's &mdash; this view proves it.</li>
        <li><strong>404 on REST Publish:</strong> &ldquo;no operation matches&rdquo; entries reveal clients calling wrong paths &mdash; the full requested URL is kept in the response tab.</li>
        <li><strong>Security note:</strong> TRACE-level integration logs contain real payloads and headers. Treat exported files accordingly &mdash; the Log &amp; Text Anonymizer can scrub them before sharing.</li>
      </ul>
    `
  },
  'error-decoder': {
    title: 'Mendix Error Decoder',
    description: 'Decodes the <strong>mechanism</strong> behind a Mendix, Java or PostgreSQL error message or stack trace. For every known signature it matches, it shows three things: <strong>what happened technically</strong> (certain — it follows directly from the message), <strong>typical causes</strong> (an explicit list of hypotheses) and <strong>how to check which one applies</strong> (a diagnostic checklist that cross-links to the Log Query Extractor, JVM Health Analyzer, Microflow Tracer and others). The ruleset covers the database (PostgreSQL constraints, deadlocks, timeouts, pool exhaustion), the JVM (heap/metaspace/GC/thread exhaustion, class loading), integrations (TLS, DNS, sockets, published REST and web services), authentication (SAML audience, clock skew, replayed responses) and the Mendix platform itself (the runtime&rsquo;s generic request wrapper, task-queue failures, request-state growth, missing FileDocuments, autocommitted objects surviving to logout, slow-query warnings, widget XPaths missing a parameter, refused microflow calls, malformed email recipients, import-mapping and XSD validation failures). Many of those platform rules decode a <em>warning</em> rather than an exception &mdash; the lines an operator scrolls past for months, each of which names a concrete modelling defect. It is deliberately a <em>decoder, not a fix advisor</em>: it never prescribes what to change, always shows you the pattern it matched so you can judge the fit, and — when it does not recognize a message — it says so rather than guessing.',
    howToGet: `
      <ul>
        <li><strong>From a log:</strong> copy an <code>ERROR</code>/<code>CRITICAL</code> line and everything indented under it (the stack trace) from the Mendix log. <strong>Keep the log node</strong> (the <code>SAML_SSO:</code> / <code>REST Publish:</code> part) &mdash; for several signatures it <em>is</em> the identifying half: a line reading just <code>null</code> says nothing, while <code>SAML_SSO: null</code> says which subsystem failed. The Explain chip in the Log Viewer sends it along automatically. In the <strong>Mendix Log Viewer</strong>, an ERROR row carries an <strong>Explain</strong> chip <em>only when the decoder recognizes its signature</em> — clicking it sends the full message here automatically. Rows the decoder cannot yet decode show no chip, so it never leads to a dead end.</li>
        <li><strong>Full stack trace matters:</strong> paste down to the deepest <code>Caused by:</code> line — Mendix wraps the real exception (database, integration, null…) inside a generic <code>MicroflowException</code>, and the decoder keys off that root cause.</li>
        <li><strong>Sources:</strong> the runtime log (Mendix Cloud <em>Environments → Logs</em>, or local <code>deployment/log/log.txt</code>), a support ticket, or an alert message all work — no special log level is required.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Paste the error into the left panel (or arrive via the Log Viewer <strong>Explain</strong> chip) and click <strong>Decode</strong> — matching also runs automatically as you paste.</li>
        <li>Each recognized signature produces a card. Cards are ordered <strong>most specific first</strong>; when several match (a wrapped exception), the deepest/root match sits at the top — read them together.</li>
        <li>Every card shows the <strong>exact pattern it matched</strong> so you can confirm it fits your message before trusting the explanation.</li>
        <li>Work down the card: <strong>What happened technically</strong> is the certain part; <strong>Typical causes</strong> are hypotheses to weigh; <strong>How to check which</strong> is a checklist — use the inline links to jump to the tool that answers each check (e.g. the Log Query Extractor to see the SQL that ran).</li>
        <li><strong>Tables in this message:</strong> a PostgreSQL error names tables (<code>eshop$order</code>), not entities. When a model has been loaded — from a live database in Domain Model &amp; Architecture, or from the <strong>deployment model</strong> in Developer Studio — the card translates them, and names the <strong>screens that query that entity</strong>. The deployment model needs no database connection, only an app that has been run locally once.</li>
        <li>If nothing matches, that is an honest result: the decoder does not invent a cause. Try pasting more of the stack trace, or inspect the message in the Log Viewer.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Decoder, not advisor:</strong> the cards explain <em>why</em> an error occurs and what to <em>check</em> — they never tell you what to change. The fix is your decision once you have confirmed which cause applies.</li>
        <li><strong>Wrapped exceptions:</strong> a <code>MicroflowException</code> card is only the outer layer. The specific card above it (e.g. a unique-constraint or socket-timeout match) is the mechanism that actually failed.</li>
        <li><strong>Matched pattern is evidence, not proof:</strong> the decoder matches on text signatures. Always sanity-check the matched snippet against your real message — a similar-looking message can key the same rule.</li>
        <li><strong>Coverage:</strong> the ruleset covers common database (constraints, deadlocks, timeouts, pool exhaustion), JVM/memory (heap, metaspace, GC, threads), integration (TLS, socket timeouts, connection refused, client disconnects), SAML/SSO and platform errors. Measured against 340 863 real ERROR/WARNING records from ten production apps, it decodes 89.7% of them by volume. Unrecognized ≠ unimportant — it just is not in the ruleset yet. In practice what stays unmatched is a given app&rsquo;s <em>own</em> log nodes, which no general ruleset can cover; that is what the custom-keyword search in the Log Viewer is for.</li>
      </ul>
    `
  },
  'incident-report': {
    title: 'Incident Report',
    description: 'Assembles the data currently loaded across the diagnostics tools into <strong>one self-contained HTML report</strong> for a chosen time window. Each source contributes exactly what it is <strong>currently showing</strong> &mdash; the filtered view you left in the Log Viewer, Log Query Extractor, Microflow Tracer, REST &amp; WS Extractor, Nginx analyzer and HAR analyzer, plus the thread-dump summary from JVM Health &mdash; correlating them side by side so one file tells the whole story of an incident. Fully offline: no external resources, safe to attach to a ticket or email.',
    howToGet: `
      <p>The Incident Report does not read files itself &mdash; it reuses whatever you have already loaded in the other tools. Load your data there first:</p>
      <ul>
        <li><strong>Log Viewer</strong> &mdash; the application log (filter it to the levels/time you care about &mdash; e.g. WARNING/ERROR/CRITICAL &mdash; that filtered view is what the report includes).</li>
        <li><strong>Log Query Extractor</strong> &mdash; a TRACE log or CSV export for the SQL that ran.</li>
        <li><strong>Microflow Tracer</strong> &mdash; a MicroflowEngine DEBUG/TRACE log for the executions.</li>
        <li><strong>REST &amp; WS Extractor</strong> &mdash; a TRACE log for the integration calls.</li>
        <li><strong>Nginx Log Analyzer</strong> &mdash; the access log for HTTP requests / error responses.</li>
        <li><strong>Client Traffic (HAR)</strong> &mdash; a browser capture for the client half of the incident: which Mendix calls the browser actually made, how long each took and how much it transferred.</li>
        <li><strong>JVM Health Analyzer</strong> &mdash; paste and analyze a thread dump for the thread-state summary.</li>
      </ul>
      <p>Only sources that actually hold data are offered; the rest show an “Open &amp; load data” shortcut. When the Data Hub holds a log that an empty log tool (Log Viewer, Query Extractor, Microflow Tracer, REST &amp; WS Extractor) has not seen yet, that source shows <strong>Load from Data Hub</strong> instead: one click fills it from the already-parsed records, without leaving the report. A time window the report filled in by itself widens to take the new source in; one you typed stays as it is.</p>
    `,
    howToUse: `
      <ol>
        <li>Load data in the tools above, then open <strong>Incident Report</strong> (it re-scans every time you open it; use <strong>Refresh sources</strong> after loading more).</li>
        <li>Give the incident a <strong>title</strong> (used for the report heading and the file name).</li>
        <li>Set the <strong>time window</strong> (UTC). It is pre-filled from the span of the loaded data, widened to whole seconds so the last second of data is inside it &mdash; narrow it to focus on the incident, or clear both fields to include everything. Leave one side blank for an open-ended bound. Use <code>YYYY-MM-DD HH:MM:SS</code>; a value that does not fit, or an end before the start, is marked on the field with what it expects.</li>
        <li>Tick which <strong>sources</strong> to include &mdash; the row count next to each reflects that tool&rsquo;s <em>current filter</em> <em>and the time window above</em>, so it is exactly what will land in the report. A source reading &ldquo;<em>X of Y in window</em>&rdquo; is being trimmed by the window, and &ldquo;<em>none in window</em>&rdquo; means it will be left out entirely &mdash; widen the window or press Clear. Add optional <strong>notes</strong> that appear at the top of the report.</li>
        <li>Click <strong>Generate HTML report</strong>. The file downloads immediately and a summary shows exactly what went in. The Log Viewer section lists at most 1,000 entries &mdash; above that, errors and warnings are kept first &mdash; and its error count always covers all of them. Open it in any browser &mdash; it is fully self-contained.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>One window, many angles:</strong> because every section is filtered to the same time window, a spike lines up across the Nginx 5xx responses, the slow SQL, the failing microflow and the blocked threads &mdash; that alignment is the point of the report.</li>
        <li><strong>Data-driven:</strong> a section only appears when its source produced rows for the window; anything ticked but left out is named under &ldquo;Skipped&rdquo; in the summary. An empty report for a window means those tools logged nothing there &mdash; widen the window or confirm the log levels.</li>
        <li><strong>Point-in-time JVM:</strong> a thread dump is a snapshot, so the JVM section is not time-filtered &mdash; it reflects the dump you last analyzed in JVM Health.</li>
        <li><strong>Sensitive data:</strong> the report carries real log content (SQL, payloads, IPs). Tick <strong>Anonymize before export</strong> to replace e-mail addresses, IP and MAC addresses, UUIDs, Mendix object IDs, card numbers, tokens and secrets with placeholders such as <code>[EMAIL-1]</code> in the rows and in your notes &mdash; the same rules as the Log &amp; Text Anonymizer, and the same value gets the same placeholder across the whole report. Timestamps and numbers stay, and so does the title. The line under the box shows how many values of each kind the current window and sources contain, before you download. Names and free text are not recognised, so still read the report before sharing it.</li>
      </ul>
    `
  },
  'nginx-log': {
    title: 'Nginx Log Analyzer',
    description: 'Module for parsing Nginx access and error logs. Helps to instantly check the most popular IP addresses, frequently accessed URLs, HTTP status code breakdown, error frequencies, and geographical location of visitors.',
    howToGet: `
      <ul>
        <li>The standard location for Nginx access logs on Linux systems is <code>/var/log/nginx/access.log</code>.</li>
        <li>You can download this file directly from the VPS / virtual machine where the Mendix app proxy is hosted.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Paste the content of Nginx logs (<em>combined</em> format for access logs) or drag and drop the log file into the tool window (supports plain text and <code>.gz</code> archives). Use the respective "Access Log" or "Error Log" tab. The <strong>Error Log</strong> tab expects the Nginx <code>error.log</code> format (<code>YYYY/MM/DD HH:MM:SS [level] …</code>); if it detects an access log there instead, it shows a hint pointing you to the correct tab.</li>
        <li>Check the <strong>Enable IP Geolocation</strong> option to automatically query a free external API for the country of origin of IPs sending the most requests (runs asynchronously, doesn't block the browser). Each address is sent once per session.</li>
        <li><strong>Parsed Successfully</strong> is the share of lines of the loaded access log that were read as requests; point at it for the counts. A click on a path in the 404 table shows all its requests, with any query string.</li>
        <li>Click <strong>Analyze Logs</strong>. The tool provides two views: <strong>Analyzer</strong> (interactive statistical tables and charts) and <strong>Log Stream</strong> (raw log lines with syntax highlighting).</li>
        <li>In <strong>Log Stream</strong> (Access Log), hover a request row and click <strong>SQL in window</strong> to jump to the Log Query Extractor scoped to that request's time window — connecting a slow front-door response to the database work behind it (needs a TRACE log loaded there).</li>
        <li>Use the global filter toolbar to instantly narrow down results across both views by HTTP status code, specific time ranges, dates, or custom search queries (IP, URL, method).</li>
        <li>The <strong>Timeline Correlator</strong> tab links rtr requests (loaded in Access Log, Mendix Cloud format) to application runtime activity: paste or load the matching application log, set a match window in milliseconds, and click <strong>Correlate</strong>. The runtime side is built from whichever the log actually has &mdash; correlation-ID groups (flow name, nodes touched, error/warning counts) on a TRACE/DEBUG log, and plain ERROR/WARNING lines on an ordinary INFO-level production log, which is the common case and still pairs up perfectly well. A swimlane shows both sides on a shared timeline, and the table below lists every match closest-first, with a button to open the matching runtime activity in the Log Viewer.</li>
        <li>To load a different file or start over, use the <strong>Clear</strong> button to reset the tool's memory and inputs.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>4xx Status Codes:</strong> Frequent 404 (Not Found) or 403 (Forbidden) codes might indicate scanning of your server by bots/malware looking for vulnerabilities.</li>
        <li><strong>404s are three different things, and the tool separates them.</strong> On a public Mendix app the overwhelming majority are internet scanners probing for software you do not run — in 48&nbsp;499 real 404s from ten production apps, about 96% were exactly that. A second group are requests every browser makes on its own (<code>/apple-touch-icon.png</code>, <code>/favicon.ico</code>, <code>/.well-known/…</code>), which are neither an attack nor a fault. What is left — 1.6% in that corpus — are <em>your own</em> broken references, and they are the only ones you can fix. The <strong>404 Not Found</strong> card puts those first, tagged <span style="color:var(--danger)">yours</span>, with the split shown above the list. In the reference corpus that surfaced a dead REST endpoint, a missing theme image, a missing webfont and two undeployed widget source maps that had been invisible underneath the noise.</li>
        <li><strong>Scanner sources</strong> ranks the IPs behind the probe traffic, with the reason and how many <em>distinct</em> paths each one asked for. Path breadth is the giveaway: a real user hits a handful of URLs, while the top source in the reference corpus swept 4&nbsp;676 different paths. Classification uses the path and user agent first, then a second pass that attributes an IP&rsquo;s remaining 404s to the same sweep once it has made at least three confirmed probes — so an unfamiliar path from a proven scanner is not reported to you as a broken link, while a single odd request from an ordinary visitor still is.</li>
        <li><strong>5xx Status Codes:</strong> Indicate a failure in the Mendix backend application (e.g., Mendix server is down or dropped the connection).</li>
        <li><strong>High traffic from a single IP:</strong> If one IP sends thousands of requests per minute, it could be a DoS attack attempt or a looped client script. Consider blocking such IPs at the firewall level.</li>
        <li><strong>p95 / p99 response time:</strong> the slowest-URLs table shows the 95th and 99th percentile next to the average. A healthy average can still hide a slow tail that some users hit on every request — a high p99 with a low average points at intermittent slowness (lock contention, cold cache, GC pauses) rather than a uniformly slow endpoint. The time is read when the log format writes <code>$request_time</code> or <code>$upstream_response_time</code> after the user agent, also behind a forwarded address; requests without one are left out of the averages.</li>
        <li><strong>Client address behind a proxy:</strong> when a line starts with a private address and ends with <code>X-Forwarded-For</code>, the first forwarded address counts as the client. A line that starts with a public address keeps it, because the header can be sent by anyone with any address in it.</li>
        <li><strong>Timeline Correlator matches are time-proximity, not identity.</strong> The rtr log carries no field that identifies a request across logs (checked against ten real apps: no <code>x-request-id</code>, nothing echoing the runtime's own correlation ID) — so "matched within &plusmn;Nms" means exactly that, and never "this is confirmed to be the request that triggered it". Treat a match as a strong lead to open and read, not as proof.</li>
      </ul>
    `
  },
  'xlsx-converter': {
    title: 'Excel Converter (.xlsx &rarr; JSON / CSV)',
    description: 'Converts an Excel workbook &mdash; the whole file or one selected sheet &mdash; into JSON or CSV, replacing the usual route of opening Excel, saving as CSV and then fixing the separator and encoding by hand. Everything is parsed in your browser: the workbook is never uploaded. Useful when preparing an import file for Mendix, diffing a spreadsheet against exported data, or feeding a sheet into the Data Factory or a mock server.',
    howToGet: `
      <p>Any <code>.xlsx</code> or <code>.xlsm</code> workbook &mdash; that is what Excel, LibreOffice, Google Sheets ("Download &rarr; Microsoft Excel") and most Mendix export widgets produce.</p>
      <p style="margin-top:var(--sp-2)"><strong>Not supported:</strong> the legacy binary <code>.xls</code> format (Excel 97&ndash;2003). It is not a ZIP of XML parts and cannot be read without a library. Open it in Excel and use <em>File &rarr; Save As &rarr; Excel Workbook (.xlsx)</em>; the tool tells you this rather than failing with a parse error.</p>
    `,
    howToUse: `
      <ol>
        <li>Drop the workbook onto the tool or use <strong>Load .xlsx File</strong>. Every sheet is listed on the left with its row and column count; hidden sheets are listed too and marked <code>hidden</code>.</li>
        <li>Pick the <strong>Output</strong>: JSON as an array of objects (the first row becomes the field names), JSON as an array of rows (no header), or CSV.</li>
        <li>Set the <strong>Scope</strong>: just the selected sheet, or all sheets. For JSON, "all sheets" produces one object keyed by sheet name; for CSV it produces one file per sheet, because a CSV file is one table by definition.</li>
        <li>For CSV, choose the <strong>Delimiter</strong> and whether to write a <strong>UTF-8 BOM</strong> (see below &mdash; leave it on unless you know you need it off).</li>
        <li><strong>Copy</strong> puts the result on the clipboard, <strong>Download</strong> saves it, and <strong>Open in JSON Formatter</strong> hands the JSON straight to the tree view for exploring.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Delimiter &mdash; use the semicolon for a Polish or German Excel.</strong> Those locales read the comma as the decimal separator, so a comma-separated file opens as one mashed column. The tool does not change your regional settings; it writes the separator you pick.</li>
        <li><strong>UTF-8 BOM &mdash; on by default, and that is deliberate.</strong> Without it, Excel reads a UTF-8 CSV using the local ANSI codepage and mangles every accented character (<code>Zażółć</code> &rarr; <code>ZaÅ¼Ã³Å‚Ä‡</code>). Turn it off only when the consumer is a script or database loader that would choke on the leading marker.</li>
        <li><strong>Dates are read, not guessed.</strong> Excel stores a date as an ordinary number; only the cell's <em>format</em> makes it a date. The tool reads the format table and converts those cells to ISO 8601 (<code>2024-03-01</code>, or with a time when the value carries one). If a column you expected to be a date comes out as a number like <code>45352</code>, that cell is formatted as a number in Excel. Switch <strong>Dates</strong> to <em>Raw Excel serial number</em> when the receiving system wants the number instead.</li>
        <li><strong>Durations stay durations.</strong> A cell with an elapsed-time format such as <code>[h]:mm</code> comes out as hours, minutes and seconds, past 24 hours too: <code>27:30:00</code>.</li>
        <li><strong>Formulas arrive as their last calculated value</strong> &mdash; the cached result Excel saved with the file, not the formula text. A workbook saved without recalculating carries stale values; open and re-save it in Excel if the numbers look wrong.</li>
        <li><strong>Merged cells keep the value in the top-left cell only</strong>, which is how the file itself stores them; the other cells in the range are genuinely empty. The preview notes how many merged ranges a sheet has, so a column of unexpected blanks has an explanation.</li>
        <li><strong>Header quirks are made visible, not silently resolved:</strong> a blank header cell becomes its column letter (<code>C</code>), and a repeated header gets a numbered suffix (<code>Name_2</code>) instead of overwriting the first column.</li>
        <li><strong>Empty leading rows are skipped</strong> so a sheet whose table starts at row 4 still gets a real header. Empty rows <em>inside</em> the data are kept &mdash; their position is part of the data.</li>
      </ul>
    `
  },
  'har-analyzer': {
    title: 'Mendix Client Traffic Analyzer (HAR)',
    description: 'Decodes a browser HAR capture into named Mendix operations. Chrome DevTools shows dozens of identical <code>POST /xas/</code> requests; this tool parses their bodies and groups them by the microflow name, the XPath or, where a newer Mendix client sends no name, the ID of the operation, so you can see <em>what</em> the client did, how many times, and how much it transferred. It also recognises published <code>/rest/</code> and <code>/odata/</code> services, so captures from React or native clients and from integrations are covered too. Ideal for diagnosing a slow or "chatty" page from a HAR a tester sent you — without sitting at their browser.',
    howToGet: `
      <ol>
        <li>Open the page in Chrome/Edge/Firefox and press <strong>F12</strong> to open DevTools, then go to the <strong>Network</strong> tab.</li>
        <li>Enable <strong>Preserve log</strong> and click the clear (<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px"><circle cx="12" cy="12" r="10"/><line x1="4.93" y1="4.93" x2="19.07" y2="19.07"/></svg>) button to start fresh.</li>
        <li>Reproduce the slow interaction (open the page, click the button, etc.).</li>
        <li>Right-click anywhere in the request list and choose <strong>Save all as HAR with content</strong> (or the download icon).</li>
      </ol>
      <p style="margin-top:var(--sp-2)"><strong>⚠ Privacy:</strong> a HAR contains cookies, auth headers and tokens. This tool parses it entirely in your browser and never uploads it — but if you need to share the HAR, scrub it in the Log &amp; Text Anonymizer first.</p>
    `,
    howToUse: `
      <ol>
        <li>Drag the <code>.har</code> file onto the tool or use <strong>Load HAR File</strong>.</li>
        <li>Review the summary cards (total requests vs. Mendix operations, total Mendix time and transfer).</li>
        <li>The <strong>Operations</strong> table groups every Mendix call, slowest first, with call counts: XAS calls by microflow / XPath / operation ID, published REST and OData calls by method and path. The <strong>Detections</strong> panel flags client-side N+1 (the same retrieve or the same endpoint repeated many times), identical requests sent twice in a row, and oversized responses.</li>
        <li>For a <code>retrieve_by_xpath</code> operation, click <strong>XPath</strong> to preview the full query in a popup without leaving the analysis &mdash; from there you can copy it or open it in the XPath Formatter for linting (a floating <strong>&larr; Back</strong> pill brings you straight back to the HAR view).</li>
        <li>Once a HAR is loaded, the <strong>Incident Report</strong> offers it as a source. Its other sections all stop at the server boundary; this one carries the client half of the same incident &mdash; what the browser actually asked for, when, and how much came back &mdash; on the same time window.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Client-side N+1:</strong> the same retrieve firing dozens of times usually means a data grid or list view is fetching row-by-row instead of over an association. Fix it in the page/widget configuration or by retrieving over an association.</li>
        <li><strong><code>queryId</code> / <code>operationId</code>:</strong> newer Mendix clients do not send the XPath or the microflow name, only an ID from the deployed model: <code>retrieve</code> with a <code>queryId</code>, or <code>runtimeOperation</code> with an <code>operationId</code>. The same ID is the same query or action on the page, so its count still means something; click the row in the timeline to see its parameters and response. The name itself is not in the HAR.</li>
        <li><strong>Chatty microflows:</strong> a microflow invoked many times per page load often indicates an on-change or refresh loop. Consider debouncing or consolidating the calls.</li>
        <li><strong>Large responses:</strong> a single response over 1&nbsp;MB points to an unbounded retrieve or a grid without paging — add a limit or amount.</li>
        <li><strong>REST / OData reads:</strong> the same endpoint fetched many times in one page load is the integration-side version of N+1 — usually one call per record where one call for the collection would do. Identifiers in the path (numeric ids and GUIDs, and OData key predicates) are collapsed to <code>{id}</code> so those repeats group together instead of looking like unique calls.</li>
        <li><strong>Note:</strong> exact action names depend on the Mendix client version; when a request body cannot be decoded it is grouped under the generic <code>xas</code> action. Traffic that is neither <code>/xas/</code>, <code>/rest/</code> nor <code>/odata/</code> (static files, CDN assets) is deliberately left out.</li>
      </ul>
    `
  },
  'telemetry-monitor': {
    title: 'Metrics & Telemetry',
    description: 'Advanced console for monitoring performance metrics (Prometheus) and logs/traces (OpenTelemetry) generated by the Mendix application engine. Enables bottleneck diagnostics on Waterfall charts. The charting library is fetched when you open this tool rather than at startup, so the first frame of charts may land a moment after the numbers do.',
    howToGet: `
      <p>To have the Mendix app generate this data, it needs proper configuration:</p>
      <ol>
        <li><strong>Local Diagnostics (Agent Mode):</strong> Start the bridge (<code>Start-MxDevSwissTool.bat</code>, or <code>npm start</code> from the tool folder). It proxies the app's Prometheus metrics, receives OpenTelemetry traces and logs, and connects to the PostgreSQL database (the database metrics part requires the optional <code>pg</code> module: run <code>npm install pg</code> once in the tool directory). The <strong>PostgreSQL Stats</strong> tab uses the same <em>Live database</em> connection as the Query Extractor, Index Advisor, Architecture and Data Factory &mdash; connected in one, it is filled in everywhere; a successful <strong>Connect</strong> loads the stats straight away.</li>
        <li><strong>Live log tail:</strong> enter the path of a Mendix <strong>log file</strong> in <em>Log file to tail live</em> before connecting &mdash; an on-premises runtime log, a file log subscriber, or a log copied from a server. A line shows up once it is written to its end. A local run in Studio Pro writes its log to the Console, not to a file (none of the 13 local projects we checked had one), so there is nothing to tail there: use the OpenTelemetry logs, or export the Console and open it in the Log Viewer.</li>
        <li><strong>Enable OpenTelemetry (Mendix 11.12+):</strong> In Mendix Studio Pro, go to <em>Settings</em> → <em>Configurations</em> → <em>Edit</em>. In the <strong>OpenTelemetry</strong> tab, select:
          <ul>
            <li><strong>Enable OpenTelemetry:</strong> Yes</li>
            <li><strong>Endpoint:</strong> <code>http://127.0.0.1:4318</code> (resolves local DNS issues on Windows)</li>
            <li><strong>Service Name:</strong> e.g., <code>MendixApp</code></li>
            <li><strong>Enable Traces & Logs:</strong> Yes / Yes</li>
          </ul>
          Port 4318 can have one receiver only. If another program holds it, the bridge runs without this part and says so under <strong>Bridge online</strong>; close that program and restart the bridge. No Extra JVM parameters are required! (The Agent natively supports both binary Protobuf and JSON OTLP formats). Metrics sent over OTLP are only counted &mdash; the dashboard takes its metrics from the Prometheus endpoint below.
        </li>
        <li><strong>Enable Metrics in Mendix (Prometheus):</strong> In Mendix Studio Pro, go to <em>Settings</em> → <em>Configurations</em> → add Custom Setting:
          <br>Key: <code>Metrics.Registries</code>, Value: <code>[{"type": "prometheus", "settings": {"step": "10s"}}]</code>.
        </li>
      </ol>
    `,
    howToUse: `
      <ol>
        <li>Pick a <strong>Connection Profile</strong> in the Connection Settings card: <em>Local Agent Prometheus</em> or <em>Local Agent OpenTelemetry</em> (both via the NodeJS bridge), or <em>Direct Prometheus</em> (provide the Prometheus URL and optional API key).</li>
        <li>Click <strong>Connect Agent</strong> (agent profiles) or <strong>Fetch Metrics</strong> (direct mode). Charts for JVM memory usage, database connection pool, and request counts will start updating live.</li>
        <li>Go to the <strong>OTLP Traces (Waterfall)</strong> tab to see waterfall charts of Microflow / SQL executions. Click on individual spans to see details.</li>
        <li>No running Mendix app at hand? Click <strong>Start Sandbox</strong> to explore the dashboard with simulated data.</li>
        <li>Open the <strong>Alert Thresholds</strong> section on the Live Dashboard tab to customize the Warning/Danger levels for heap %, thread-pool % and DB transactions/sec — different apps have different baselines, so these are not fixed. Click <strong>Save Thresholds</strong> to persist your values in this browser, or <strong>Reset to Defaults</strong> to go back to 75%/90% (heap, threads) and 500/1000 tx/s (DB).</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>JVM Heap Memory:</strong> If memory usage constantly increases (staircase chart upwards) and does not drop after Garbage Collection, the application might have a memory leak.</li>
        <li><strong>Database Connection Pool:</strong> If the number of used connections approaches the limit (e.g., 50), subsequent user requests will be blocked waiting for a free connection, drastically slowing down the system.</li>
        <li><strong>Waterfall (Traces):</strong> A long horizontal bar means the longest running activity. If you see dozens of small SQL query bars to the same table underneath, you've detected an <strong>N+1 queries</strong> problem, which should be optimized (e.g., by fetching data at once using an association or modifying a loop).</li>
        <li><strong>Threshold alerts:</strong> rather than eyeballing the charts, a breach of your configured Warning/Danger level is surfaced immediately as a toast, so you catch a leak or pool exhaustion while it is building rather than after it takes the app down. A metric the endpoint does not provide is never alerted on.</li>
        <li><strong>Dashes and gaps are information:</strong> a card shows <strong>&mdash;</strong> and a chart line breaks when the metric was not in the scrape, when a rate has no earlier scrape to compare with, or when a counter went backwards (the runtime restarted). Nothing is filled in with a default, so a flat line means the value really was flat. <em>Avg latency</em> is the change in one metric family&rsquo;s <code>_sum</code> divided by the change in its <code>_count</code> over all its series, and is left empty for an interval in which no request finished.</li>
        <li><strong>Metrics Inventory</strong> lists every metric the endpoint sent and how many lines it could not read.</li>
      </ul>
    `
  },
  'http-status': {
    title: 'HTTP Status Codes',
    description: 'Handy, fully local knowledge base of all HTTP response codes. Each code includes a detailed explanation of its meaning and practical developer tips in the context of system integrations implemented in Mendix (REST, SOAP, OData).',
    howToGet: 'This tool is for reference. It does not require uploading any external data.',
    howToUse: `
      <ol>
        <li>Select a group of codes (e.g., 4xx for client errors, 5xx for server errors).</li>
        <li>Click on the code you are interested in (e.g., <code>401 Unauthorized</code> or <code>504 Gateway Timeout</code>).</li>
        <li>Read the description and developer advice regarding the configuration of the <em>Call REST</em> action in Mendix Studio Pro.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>For beginners:</strong> 4xx means YOU (your Mendix app) made a mistake in the request. 5xx means the TARGET SERVER crashed or failed.</li>
        <li><strong>Integration tip:</strong> Always add error handling for 5xx codes in Mendix to prevent the whole microflow from failing gracefully.</li>
        <li><strong>Codes a Mendix access log actually produces.</strong> The table includes the ones you meet in practice but will not find explained as &ldquo;Mendix&rdquo; anywhere else. <code>303 See Other</code> is usually the single most common non-200 code in a Mendix app (62&nbsp;769× in a ten-app sample) and is <em>normal</em> — it is the SAML module finishing a login and the Deep Link module resolving a <code>/link/…</code> URL. <code>560</code> is not an IANA code at all: it is the Mendix runtime&rsquo;s own, returned on the client endpoint <code>/xas/</code>, and every one of them lines up to the millisecond with an <code>An error has occurred while handling the request</code> line in the runtime log — so a 560 in the access log <em>is</em> a user-visible application error, and the runtime log is where its cause lives.</li>
        <li><strong>401 is two problems wearing one number.</strong> Split your 401s by path before drawing any conclusion: on <code>/xas/</code> it is an expired browser session (background noise, the user simply logs in again), while on <code>/odata/…</code> or <code>/rest/…</code> it is an integration whose credentials or token are wrong — a real fault that will not fix itself.</li>
      </ul>
    `
  },
  'thread-dump': {
    title: 'Thread Dump & GC Analyzer',
    description: 'Used to analyze Java Virtual Machine (JVM) Thread Dumps of a Mendix application and Garbage Collector logs. Helps in diagnosing application hang issues (Deadlock / Thread Starvation) and high CPU usage.',
    howToGet: `
      <ul>
        <li><strong>Local (Studio Pro):</strong> In the bottom Mendix console, click <em>Advanced</em> → <em>Create thread dump</em>.</li>
        <li><strong>Custom Linux Server:</strong> Log in to the server and execute a dump using the JDK tool: <code>jstack [PID_java_process] > thread_dump.txt</code>.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Copy and paste the entire text of the generated thread dump into the text field, or drag and drop a thread dump file directly into the area.</li>
        <li>Click the <strong>Analyze Thread Dump</strong> button.</li>
        <li>Analyze the list of threads grouped by states (RUNNABLE, WAITING, TIMED_WAITING, BLOCKED) and detected blocking threads (monitors).</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Number of BLOCKED threads > 0:</strong> Alarm situation. This means threads are waiting for a lock to be released by another thread. The tool will point out which thread is holding the lock (look for keywords related to database transactions or HTTP requests).</li>
        <li><strong>Deadlock or lock chain:</strong> a deadlock is a closed circle of threads, each waiting for a lock the next one holds; none of them can go on without a restart. A lock chain does not close: it moves on once the thread at its end does, so look at what that thread is doing.</li>
        <li><strong>Threads in RUNNABLE state:</strong> Threads actively executing Java code. If there are very many of them and CPU usage is 100%, check if there is an infinite loop in the code (e.g., faulty recursion in a Microflow or a while loop in a Java Action).</li>
        <li><strong>Garbage Collection (GC) Pauses:</strong> Long pause times (Stop-the-world) visible in GC logs mean the JVM spends too much time cleaning up memory, causing the entire Mendix application to freeze momentarily.</li>
      </ul>
    `
  },
  'json-formatter': {
    title: 'JSON Formatter & Validator',
    description: 'Used for formatting, fixing, syntax validation, and convenient interactive exploration of data structures in JSON format.',
    howToGet: 'JSON data is mostly obtained from request/response headers and bodies of REST services logged in Mendix (after setting the <code>REST_Consume</code> or <code>REST_Publish</code> log level to <code>TRACE</code>).',
    howToUse: `
      <ol>
        <li>Paste unformatted or minified JSON text into the left text field.</li>
        <li>Formatting happens automatically upon data entry (you can also click the <em>Format</em> button). In case of syntax errors, the parser will indicate the exact line and cause of the problem.</li>
        <li>Use the interactive tree view on the right side to collapse and expand deeply nested objects or search for keys.</li>
        <li>Hover any <code>{</code> or <code>[</code> to highlight its matching <code>}</code> / <code>]</code> — handy for seeing where a deeply nested object or array ends.</li>
        <li><strong>Copy</strong> gives you what the output pane shows: the indented text, or the one-line text after <strong>Minify</strong>.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Your values stay as written:</strong> a long Mendix ID such as <code>17732923532771331</code> keeps every digit, <code>1.10</code> keeps its zero, and the keys keep their order. Many other JSON tools round such numbers without saying so.</li>
        <li><strong>Duplicate key:</strong> this badge means that one object holds the same key twice. That is still valid JSON, but most parsers keep only the last value. Hover the badge to see where it is.</li>
        <li><strong>For beginners:</strong> Use this to create JSON snippets for Mendix Import/Export mappings. It helps visualize complex data structures.</li>
        <li><strong>Troubleshooting:</strong> If a REST call fails with a parsing error, paste the payload here. The validator will point exactly to the missing comma or bracket.</li>
      </ul>
    `
  },
  'xml-formatter': {
    title: 'XML Formatter & Validator',
    description: 'Tool for structural validation and formatting of XML documents, most commonly used in SOAP (Web Services) integrations or data import/export in standard enterprise formats.',
    howToGet: 'XML text can be copied from the Mendix console (SOAP service logs after setting the <code>WebServices_Consume</code> log level to <code>TRACE</code>).',
    howToUse: `
      <ol>
        <li>Paste raw XML code into the input field.</li>
        <li>Click <strong>Format XML</strong>. The tool will arrange tags with proper indentation and check if the document is well-formed.</li>
        <li>You can explore the tag tree and copy the formatted XML code with one click. Hover any tag name to highlight its matching opening/closing tag — useful for pairing up long, deeply nested elements. After <strong>Minify</strong>, <strong>Copy</strong> gives you the one-line text.</li>
        <li><strong>Query box (XPath):</strong> type a <strong>W3C XPath 1.0</strong> expression (e.g. <code>//Shipment[Status='InTransit']</code>) to structurally search the document — matching nodes are highlighted, with ↑/↓ to step through them. This is the standard XPath language built for XML documents; it is <em>not</em> the Mendix XPath dialect from the separate <strong>XPath Formatter</strong> tool, which formats database entity constraints and has nothing to do with XML.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Only the layout changes:</strong> the declaration, the DOCTYPE and escaped characters (<code>&amp;amp;</code>, <code>&amp;lt;</code>) stay. An element that holds text or CDATA is kept exactly as written, because a line break added there would become part of its value.</li>
        <li><strong>For beginners:</strong> XML is very strict. A missing closing tag breaks everything. Use this to find structural errors in SOAP responses.</li>
        <li><strong>Mendix Namespaces:</strong> Watch out for namespaces (e.g., <code>xmlns:xsi</code>). They often cause issues during Mendix XML import mappings if not defined correctly.</li>
      </ul>
    `
  },
  'char-sanitizer': {
    title: 'XML & Text Sanitizer',
    description: 'Tool for analyzing and cleaning texts and XML messages from invisible characters, faulty spaces, control codes, and encoding errors (Mojibake), which often cause integration errors in external systems.',
    howToGet: `
      <ul>
        <li>Copy the content of an XML message that bounces off an external system (e.g., from error logs in the Mendix console).</li>
        <li>Copy text (e.g., address, contact details) entered by a user that you suspect contains invisible characters.</li>
        <li>You can also drag and drop a text or XML file directly into the input area.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Paste text or XML into the left text field or drop a file.</li>
        <li>Select detection filters in the bottom panel (e.g., Invisible Spaces, Control Characters, Mojibake).</li>
        <li>In the <strong>Visual Inspector</strong> tab, you will see problematic characters highlighted. Hovering over one shows its name and Unicode code (e.g., <code>U+200B ZERO WIDTH SPACE</code>) and, at the same time, reveals it in the input on the left — the pane scrolls to that exact character and selects it, so you can fix it in place instead of hunting for it.</li>
        <li>In the <strong>Statistics & Issues</strong> tab, you will find a table with a summary and count of specific anomalies. The <strong>Location</strong> column shows the line/column of one occurrence — click it to select that exact spot in the input on the left (scrolled into view); click again to step to the next occurrence when the count is more than one.</li>
        <li>Go to the <strong>Sanitized Output</strong> tab, adjust cleaning rules (e.g., replace NBSP with a regular space, fix specific characters), and copy the cleaned text or download it as a file.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Invisible spaces (e.g., ZWSP, BOM):</strong> Very often pasted accidentally when copying text from a PDF or website. They block XML parsers even if the field looks empty.</li>
        <li><strong>Mojibake (e.g., <code>Ä…</code> for ą, <code>Ĺ‚</code> or <code>Å‚</code> for ł):</strong> Occurs when systems exchange data using different encodings (e.g., database in Windows-1250, and interface in UTF-8). The cleaning restores all Polish letters from UTF-8 that was read as Windows-1250, Windows-1252 or ISO-8859-1. A sequence that is also correct text stays as it is (<code>SMÅ BARN</code>, <code>«SMÅ»</code>), so check the result when a text mixes languages.</li>
        <li><strong>C0 Control Characters (e.g., NUL, BEL, SUB):</strong> Older type control characters. They are not allowed in the XML 1.0 standard and cause immediate rejection of the file by the standard XML parser in Mendix.</li>
        <li><strong>Escaped references (e.g., <code>&amp;#14;</code>, <code>&amp;#x0E;</code>):</strong> A file can be 100% clean at the byte level and still be invalid — an escaped numeric reference to a control character is rejected by every XML parser the moment it is expanded. This is a classic source of "works in the editor, fails in the integration" errors.</li>
        <li><strong>Private Use Area characters (e.g., <code>U+100000</code>):</strong> Codepoints with no defined glyph, invisible in most editors. Technically legal in XML, but almost always injected garbage from an upstream system (scanners, label printers, EDI converters).</li>
      </ul>
    `
  },
  'sql-formatter': {
    title: 'SQL Formatter',
    description: 'Allows for quick beautification and formatting of SQL queries generated automatically by the Mendix Connection Bus. This makes it easier to analyze queries sent to PostgreSQL, Oracle, or SQL Server databases.',
    howToGet: `
      <p>To get SQL queries from a Mendix application:</p>
      <ul>
        <li>Set the log level of the <code>ConnectionBus</code> logger to <code>DEBUG</code> or <code>TRACE</code> in the Mendix console.</li>
        <li>Execute an action in the application and copy the generated SQL query from the console.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Paste a raw, one-line compressed SQL query into the text field — it formats live as you type.</li>
        <li>Keywords such as <code>SELECT</code>, <code>FROM</code>, <code>JOIN</code>, <code>WHERE</code> move to new lines; <code>SELECT</code>/<code>GROUP BY</code>/<code>ORDER BY</code> columns split one per line.</li>
        <li><strong>Indent</strong> (2 or 4 spaces) and <strong>Keywords</strong> case (UPPER / lower / As-Is) in the toolbar control the output style. Names and text values are never changed, and a <code>--</code> comment stays with its line. <strong>Minify</strong> turns <code>--</code> comments into <code>/* */</code>, because on one line they would hide the rest of the query.</li>
        <li>Keywords, functions (<code>SUM</code>, <code>COUNT</code>…), operators, column paths, strings and numbers each get their own colour. Hover any parenthesis to light up its matching partner.</li>
        <li><strong>Edit</strong> turns the formatted output into an editable field so you can tweak it before <strong>Copy</strong>; toggle back to a highlighted view at any time.</li>
        <li><strong>Analyze in Query Intelligence</strong> copies a ready-to-run <code>EXPLAIN ANALYZE &lt;your query&gt;</code> to the clipboard and jumps to the Query Intelligence Suite's Explain tab — run it against your database, then paste the resulting plan there.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>For beginners:</strong> Mendix generates very long, unreadable SQL queries under the hood. Formatting them here helps you see exactly which database tables are being joined.</li>
        <li><strong>Debugging:</strong> If an OQL query fails or is slow, inspect the generated SQL to check if it's hitting the expected indexes.</li>
        <li><strong>Why "Analyze in Query Intelligence" only copies a command:</strong> the Explain tab visualizes an actual <code>EXPLAIN</code> plan, not a bare query — the query itself holds nothing about how the database runs it, so that tab refuses it.</li>
      </ul>
    `
  },
  'microflow-expression': {
    title: 'Microflow Expression Formatter',
    description: 'Pretty-prints a Mendix Expression editor value — the one-line <code>if/then/else</code> and arithmetic expressions used in Decision activities, attribute default values, and Expression widgets — into an indented, syntax-highlighted, readable form.',
    howToGet: 'Copy any expression straight from the Mendix Studio Pro Expression editor (right-click the property &rarr; Copy, or select the text in the editor).',
    howToUse: `
      <ol>
        <li>Paste the expression into the left pane. It formats live as you type (or press <kbd>Ctrl+Enter</kbd>).</li>
        <li>Each <code>if</code> / <code>then</code> / <code>else if</code> / <code>else</code> starts its own line, indented to how deeply it is nested in parentheses — a nested <code>if</code> inside a <code>then</code>-branch reads as an indented block, not a run-on line.</li>
        <li>Highlighting distinguishes <code>$Variables</code> (including association paths like <code>$Customer/Module.Association/Attribute</code>), Mendix built-in functions (<code>trim</code>, <code>max</code>, <code>round</code>, <code>toString</code>, <code>length</code>, date/string helpers…), keywords (<code>and/or/not/empty/true/false/div/mod</code>), operators, <code>[%system%]</code> tokens and string literals. Pasted input that arrived with its spaces stripped (<code>if$A/X='y'and…</code>) is re-spaced automatically.</li>
        <li>Hover an <code>if</code> to light up its matching <code>then</code> and <code>else</code> at the same level; hover any parenthesis to light up its partner.</li>
        <li><strong>Edit</strong> turns the formatted output into an editable field so you can tweak it before <strong>Copy</strong>; toggle back to a highlighted view at any time.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Why indentation, not just line breaks:</strong> a deeply nested <code>if</code> chain is where copy-paste mistakes hide — seeing the nesting as indentation, and hovering an <code>if</code> to highlight its own <code>else</code>, makes it obvious which <code>else</code> belongs to which <code>if</code>.</li>
        <li><strong>String literals are never touched:</strong> a keyword sitting inside a quoted string (e.g. <code>'this is then that'</code>) is protected from being read as code. Names such as <code>Sales.OrderStatus.Open</code>, <code>$Order/Sales.Order_Customer</code> and <code>@Sales.MaxDiscount</code> stay in one piece, and so do comments (<code>//</code> and <code>/* */</code>).</li>
      </ul>
    `
  },
  'text-diff': {
    title: 'Text Diff Utility',
    description: 'Local tool for comparing two pieces of text. Instantly locates and highlights differences (added lines, deleted lines, and changed characters). Useful for comparing configurations, JSON payloads from different environments, or generated files.',
    howToGet: 'Copy the original payload/configuration and the new version you want to compare against.',
    howToUse: `
      <ol>
        <li>Paste the original version of the text into the <strong>Original Text (Left)</strong> field.</li>
        <li>Paste the new (modified) version of the text into the <strong>Modified Text (Right)</strong> field.</li>
        <li>Differences will be generated automatically and marked with colors: red (deleted) and green (added).</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>For beginners:</strong> If an integration worked yesterday but fails today, compare the JSON responses from both days to instantly spot what field changed.</li>
        <li><strong>Configuration sync:</strong> Use this to compare <code>yaml</code> configs between test and production environments to find missing variables.</li>
        <li><strong>Large texts:</strong> The lines both texts start and end with are skipped before comparing, so a big file with a small change compares at once. If the changed part is still too large (about 5,000 &times; 5,000 lines), the tool shows <em>Too many changed lines to compare</em> with both counts &mdash; compare a smaller section. A large changed block is listed as removed and added lines, without the line-by-line <em>Modified</em> pairing.</li>
      </ul>
    `
  },
  'encoder': {
    title: 'Base64 / URL Encoder & Decoder',
    description: 'On-the-fly text encoding converter. Supports Base64 (useful for Basic Authentication and file transfers), URL encoding (needed for building query parameters in GET requests), and HTML entity decoding.',
    howToGet: 'Obtain Base64 strings from API headers (like Basic Auth) or URL parameters that need decoding.',
    howToUse: `
      <ol>
        <li>Select the encoding mode tab: <strong>Base64</strong>, <strong>URL Encode</strong>, <strong>HTML Entities</strong>, or <strong>Hexadecimal</strong>.</li>
        <li>Paste your text into the <strong>Input</strong> field and click <strong>Encode</strong> or <strong>Decode</strong>. Text that fits the selected Base64 or URL tab is decoded as you paste it; when it looks like the other encoding, a line above the fields says so and the tab stays as you chose it.</li>
        <li>Use <strong>Swap</strong> to move the output back to the input (handy for chained conversions), and <strong>Copy</strong> to grab the result.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>For beginners:</strong> URLs cannot contain spaces or special characters. If your REST API call fails because of a space in the query parameter, use URL Encoding.</li>
        <li><strong>Basic Authentication:</strong> It is just Base64 of <code>username:password</code>. You can easily generate or decode it here.</li>
      </ul>
    `
  },
  'md-preview': {
    title: 'Markdown Editor & Table Generator',
    description: 'Interactive Markdown technical documentation editor with live HTML preview. Also includes a Markdown table generator, making it easy to create readable tables without manually typing vertical bars (pipes).',
    howToGet: 'Drag a <code>.md</code> file straight onto the editor, paste existing documentation, or start writing from scratch.',
    howToUse: `
      <ol>
        <li>Type text in Markdown format in the left editor panel. On the right side, you will instantly see the rendered preview of the document.</li>
        <li><strong>Loading a file:</strong> Drop a <code>.md</code>, <code>.markdown</code>, <code>.mdx</code> or <code>.txt</code> file anywhere on the editor panel to load it. Other file types are rejected so a stray image cannot overwrite your text.</li>
        <li><strong>Table Generator:</strong> Build the table in the editable grid &mdash; <em>+ Add Row</em> / <em>+ Add Column</em> to grow it, <em>Reset 3x3</em> to start over. Click any header to rename it, and use its ⇤ / ↔ / ⇥ icon to switch the column between left, center and right alignment.</li>
        <li><strong>Import from Excel:</strong> Copy a range in Excel, Google Sheets or a CSV file and paste it into the grid. The table grows to fit the pasted data, starting from the cell you paste into.</li>
        <li>Copy the ready Markdown table with <em>Copy Markdown</em>, or export the rendered document with <em>Export HTML</em> / <em>Copy HTML</em>.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>For beginners:</strong> Markdown is the standard way developers write documentation. Use this to format text easily without needing Word.</li>
        <li><strong>Tables:</strong> Generating markdown tables manually is painful. Paste your data from a spreadsheet instead of typing pipes by hand &mdash; ideal for structured release notes.</li>
        <li><strong>Links and images:</strong> Only <code>http</code>, <code>https</code>, <code>mailto</code>, <code>#anchor</code> and relative links become links; any other scheme stays as the text you typed. An image on another host shows as <em>External image &mdash; click to load</em>, so opening someone else's document fetches nothing until you ask. <em>Export HTML</em> and <em>Copy HTML</em> contain the images themselves.</li>
      </ul>
    `
  },
  'xpath-builder': {
    title: 'XPath Formatter',
    description: 'Tool assisting in writing, formatting, and validating XPath queries in the Mendix standard. Formats complex constraints into a readable tree and flags patterns that hurt database performance.',
    howToGet: 'Get the XPath query directly from the properties of a <em>Retrieve</em> action from the database in Mendix Studio Pro or from entity Access Rules.',
    howToUse: `
      <ol>
        <li>Paste your XPath query into the editor window.</li>
        <li>Click <strong>Format</strong>. The query is re-laid out from scratch — however it was wrapped when you copied it, the line breaks are recomputed: each predicate <code>[...]</code> gets its own line, <code>and</code>/<code>or</code> start a new line at their nesting level, operators and commas get consistent spacing, and anything short enough stays on a single line. The result is syntax-highlighted — functions, attributes, operators and string literals each get their own colour, and hovering a bracket lights up its partner.</li>
        <li><strong>Edit</strong> turns the formatted output into an editable field so you can tweak it before <strong>Copy</strong>; toggle back to a highlighted view at any time.</li>
        <li>Review the analysis and linter notices below the editor &mdash; they point out index-blocking functions, negations, and deep association hops before they reach production.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>For beginners:</strong> Avoid using <code>contains()</code> or <code>or</code> in your XPath if possible, as they usually cause database performance issues (table scans).</li>
        <li><strong>Deep paths:</strong> Be careful with long XPath associations (e.g. <code>/Module.Entity1/Module.Entity2/Module.Entity3</code>). They translate to multiple SQL JOINs and can slow down your app significantly.</li>
      </ul>
    `
  },
  'query-intelligence-formatter': {
    title: 'OQL Formatter',
    description: 'A tool to format complex Mendix OQL (Object Query Language) queries to improve their readability and structure.',
    howToGet: `
      <ul>
        <li>You can retrieve OQL queries from Mendix application logs by setting the <code>OQL</code> log node to <code>DEBUG</code> level.</li>
        <li>Alternatively, copy OQL queries from the dataset configurations in Report modules.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Paste your raw OQL query into the input field.</li>
        <li>Click <strong>Format</strong> or type/edit the query. It will be formatted and syntax-highlighted automatically.</li>
        <li>Click <strong>Copy</strong> to copy the clean, formatted OQL query back to your clipboard.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>For beginners:</strong> OQL is Mendix\'s version of SQL. Formatting helps you understand what data is being fetched and joined.</li>
        <li><strong>Optimization:</strong> Formatting the query visually exposes missing WHERE clauses that could lead to large data retrievals.</li>
      </ul>
    `
  },
  'query-intelligence-translator': {
    title: 'OQL &rarr; SQL Translator',
    description: 'Translates Mendix OQL query syntax to raw PostgreSQL SQL query syntax, and vice versa. It maps entity paths to standard SQL syntax and replaces Mendix system tokens.',
    howToGet: `
      <ul>
        <li>Copy OQL queries from logs or Mendix Studio Pro microflows (OQL actions).</li>
        <li>Or, copy PostgreSQL queries from database profiling tools to translate back into OQL.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Select the translation direction using the dropdown: <strong>OQL &rarr; SQL (Postgres)</strong> or <strong>SQL &rarr; OQL</strong>.</li>
        <li>Paste the source query into the input field. The translation will happen automatically.</li>
        <li>Copy the translated query from the output field.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Approximate translation:</strong> This tool performs token-level substitution (entity paths <code>Module.Entity</code> &harr; <code>module$entity</code>, CAST type names, and system tokens like <code>[%CurrentDateTime%]</code>). Table aliases, text values and comments are left alone. An association in a <code>JOIN</code> becomes a SQL JOIN with a comment that asks you to check the foreign key column; an association path anywhere else is <strong>not</strong> converted. Always review the output before running it against a real database.</li>
        <li><strong>For beginners:</strong> Helps bridge the gap between database admin tools (SQL) and Mendix logic (OQL).</li>
        <li><strong>Migration:</strong> Useful as a starting point when migrating pure SQL queries into Mendix OQL reporting datasets.</li>
      </ul>
    `
  },
  'query-intelligence-explain': {
    title: 'SQL Explain Plan Visualizer',
    description: 'Analyzes and visualizes PostgreSQL execution plans (EXPLAIN outputs) to help you find bottlenecks, sequence scans, and missing indexes.',
    howToGet: `
      <p>There are two ways to obtain a PostgreSQL execution plan:</p>
      <ul>
        <li>
          <strong>Option 1 (Directly from Mendix Logs - Recommended):</strong>
          <ol>
            <li>In Mendix Studio Pro, go to the <strong>Console</strong>.</li>
            <li>Click on <strong>Advanced</strong> > <strong>Set Log Levels...</strong>.</li>
            <li>Locate the <strong>DataStorage_QueryPlan</strong> log node and set its level to <code>DEBUG</code> or <code>TRACE</code>.</li>
            <li>Run the action that triggers the database query. Mendix will automatically execute an EXPLAIN query and log the resulting plan to the console.</li>
            <li>Copy the logged plan text.</li>
          </ol>
        </li>
        <li>
          <strong>Option 2 (Using a Database Client):</strong>
          <ol>
            <li>Connect to your Mendix PostgreSQL database using a DB client (e.g., pgAdmin, DBeaver).</li>
            <li>Prepend your SQL query with <code>EXPLAIN (ANALYZE, COSTS, VERBOSE, BUFFERS, FORMAT TEXT)</code> (or simply <code>EXPLAIN ANALYZE</code>) and execute it.</li>
            <li>Copy the resulting text output of the execution plan.</li>
          </ol>
        </li>
        <li>
          <strong>Option 3 (EXPLAIN live, optional &mdash; from the Log Query Extractor):</strong> If you have a local/dev database, select a slow <code>SELECT</code> in the Log Query Extractor, open its <strong>Query Plan</strong> tab, connect the read-only <em>Live database</em> panel, and click <strong>Run EXPLAIN live</strong>. The plan lands here automatically. Requires the Observability Bridge; on Mendix Cloud or any environment without database access, use Option 1 or 2 instead.
        </li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Paste the copied PostgreSQL EXPLAIN plan, text or JSON, into the input area. Anything that is not a plan, such as the query itself, is refused.</li>
        <li>Click <strong>Visualize Query Plan</strong>.</li>
        <li>Review the generated visual tree:
          <ul>
            <li><strong style="color:var(--danger)">Seq Scan (Red):</strong> Table scan. Database is reading all rows. Consider adding indexes.</li>
            <li><strong style="color:var(--success)">Index Scan (Green):</strong> Optimal. The database uses an index to locate rows.</li>
          </ul>
        </li>
        <li>Read the <strong>Optimization Suggestions</strong> below the tree. A scanned table is named as the entity it belongs to whenever a model is loaded &mdash; from a live database, or from the <strong>deployment model</strong> in Developer Studio, which needs no connection. With the deployment model the suggestion also lists the <strong>screens that query that entity</strong>, so &ldquo;add an index&rdquo; comes with the pages whose behaviour would change.</li>
      </ol>
    `
  },
  'query-intelligence-schema': {
    title: 'OQL Schema Visualizer',
    description: 'Generates a visual diagram of your Mendix entities and their association relationships directly from an OQL query.',
    howToGet: `
      <p>Paste any OQL query containing <code>FROM</code> and <code>JOIN</code> statements connecting Mendix entities (e.g. <code>MyModule.Customer</code>).</p>
    `,
    howToUse: `
      <ol>
        <li>Paste the OQL query into the query textarea.</li>
        <li>The tool will automatically parse the entity paths (e.g., <code>Module.Entity</code>) and relationships.</li>
        <li>It will render a visual model showing the extracted entities grouped by Mendix Module and connected based on the OQL join conditions.</li>
      </ol>
    `
  },
  'query-intelligence-indexes': {
    title: 'Index Advisor (Live DB)',
    description: 'Reads the PostgreSQL catalogs and statistics of a connected Mendix database and reports duplicate, redundant, invalid and never-scanned indexes, plus tables dominated by sequential scans. Read-only — it inspects <code>pg_index</code> and the <code>pg_stat_*</code> views, never your application data. Findings on Mendix&rsquo;s own tables (<code>system$…</code>, <code>mendixsystem$…</code>) are left out entirely: the System module is read-only in Studio Pro, so nobody can act on them.',
    howToGet: `
      <p>Requires the <strong>Observability Bridge</strong> (<code>Start-MxDevSwissTool.bat</code>, or <code>npm start</code> from the tool folder) and a reachable PostgreSQL database — connect it in the "Live database" panel on the tab. The password is kept in memory for the session only and is never saved.</p>
      <p><strong>Which database matters more than you would think.</strong> Index usage counters live in <code>pg_stat_user_indexes</code> and restart at zero whenever statistics are reset or a dump is restored. On a fresh dev copy every index looks unused. Point the advisor at <strong>production</strong> (or a dev database you have genuinely exercised) before acting on any usage-based finding.</p>
      <p>No database available? Every other Query Intelligence tab keeps working on pasted input, and Log Query Extractor reconstructs query behaviour from <code>ConnectionBus_Queries</code> TRACE logs without any database access at all.</p>
    `,
    howToUse: `
      <ol>
        <li>Connect the database in the "Live database" panel, then press <strong>Analyze indexes</strong>.</li>
        <li>Read the <strong>confidence banner</strong> first. It states how many scans the counters have accumulated and since when. When the window is too thin, usage findings are withheld rather than guessed — "no findings" then means "cannot tell yet", and the banner says so.</li>
        <li>Work through the findings top-down; they are sorted by severity, then by the storage at stake. Each card gives the observation, the evidence behind it, and how to check it — the analysis never assumes it knows your application.</li>
        <li>Findings marked <strong>structural</strong> (duplicate / redundant / invalid indexes) come from the catalog shape alone and hold on any database, warm counters or not. Two indexes are compared only when they agree on method, sort order, operator class, collation and predicate; an index with expressions or <code>INCLUDE</code> columns, or one that enforces a constraint, is never called redundant.</li>
        <li>Treat a <strong>Candidate statement</strong> as a draft to review, not an instruction. For Mendix-managed tables the card says so explicitly: indexes declared on an entity are recreated on every deploy, so a <code>DROP INDEX</code> in SQL is undone by the next release — the real change belongs in the domain model in Studio Pro.</li>
        <li><strong>Mendix&rsquo;s own tables are not reported at all.</strong> An index on <code>system$user</code> or <code>mendixsystem$entity</code> cannot be changed by anyone: the System module is read-only in Studio Pro, so neither the index nor the association that generated it can be touched, and dropping it in SQL is undone by the next deploy. Rather than print advice that cannot be followed, the report leaves those findings out and states how many there were, so &ldquo;no index problems found&rdquo; never has to mean two different things. Your own modules and Marketplace modules are unaffected.</li>
        <li>For a <em>Sequential scans</em> finding, follow it into Log Query Extractor: find the queries against that table and use <strong>Run EXPLAIN live</strong> — a Seq Scan node with a Filter names the column that wants an index.</li>
        <li><em>Sequential scans</em> and <em>Never scanned</em> findings also list the <strong>screens that query the entity</strong>, when Developer Studio has loaded a deployment model. That is the other half of the question: the catalog says a table is scanned, the deployment model says which pages do the scanning.</li>
        <li>Export the findings as CSV, or copy them as Markdown for a ticket.</li>
      </ol>
      <p><strong>pg_stat_statements</strong> adds per-query history when installed. It is absent on most Mendix Cloud databases; the report degrades to catalog-based findings and explains how to enable it.</p>
    `
  },
  'odata-builder': {
    title: 'OData Query Builder',
    description: 'Convenient OData query generator (OData v4) for communicating with Mendix Published OData Services. Structured form fields for filters, sorting, and pagination eliminate syntax errors in hand-written URLs.',
    howToGet: 'Get the base URL of the OData service published in your Mendix application (e.g., <code>https://myapp.mendixcloud.com/odata/v1/</code>) and familiarize yourself with the entity names in the service.',
    howToUse: `
      <ol>
        <li>Enter the service base URL and the resource name (Entity Set).</li>
        <li>Add filters in the builder (e.g., <code>Age gt 18</code>, <code>Status eq 'Active'</code>), select fields to retrieve ($select) and sort order ($orderby).</li>
        <li>In a filter condition numbers, dates (<code>2026-01-31</code>, <code>2026-01-31T10:00:00Z</code>), <code>true</code>, <code>false</code> and <code>null</code> are sent as they are, anything else as text. Put a value in single quotes (<code>'42'</code>) to send it as text. An enumeration value needs its full name: <code>DefaultNamespace.Color'Red'</code>.</li>
        <li>An expand path such as <code>Orders/Items</code> is written the v4 way: <code>Orders($expand=Items)</code>.</li>
        <li>The tool will generate a full, correctly encoded query URL that you can paste into a browser, Postman, or integration configuration in Mendix.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>OData v4 only:</strong> the service must be published as OData 4, the version Mendix recommends. OData 3 (deprecated) writes dates, text search, the count and nested expands differently, so these URLs can fail there. Compare with the service's <em>OData Version</em> setting in Studio Pro.</li>
        <li><strong>For beginners:</strong> OData query syntax is tricky (e.g. using <code>eq</code> instead of <code>=</code>). Use this builder to avoid frustrating syntax errors.</li>
        <li><strong>Performance:</strong> Always use <code>$select</code> to only fetch the columns you need, and <code>$top</code> to limit results, preventing server overload.</li>
      </ul>
    `
  },

  'architecture': {
    title: 'Domain Model & Architecture',
    description: 'Reads a Mendix domain model straight out of a running Postgres database — no <code>.mpr</code> file, no Studio Pro, works on Mendix 9 and 11. That gets you entities, attributes, real cardinality and inheritance for an application you may have no source access to (a handover, a support case, an audit). The working view is an <strong>interactive canvas</strong>: click an entity to see its table name, column names and FK/junction facts in the side panel — none of which Studio Pro shows you — double-click to expand its fields in place, and drag anything that is in your way. Loading a model also publishes a table&rarr;entity map that the Error Decoder and Utilities pick up automatically, so a Postgres error naming <code>eshop$order</code> is reported as <code>eShop.Order</code>. The <strong>Modules view</strong> draws module-to-module coupling for the whole application at once, which Studio Pro cannot show (it renders one module per tab). Two entities with the same name in different modules are two entities in every view, shown as <code>Module.Entity</code>. Any of this can still be turned into a Mermaid class diagram — text, versionable, rendered natively by GitHub and Confluence — for documentation; the canvas is for working, Mermaid is for handing off. You can also skip the database entirely and type entities in pseudo-code, which always uses the Mermaid path. The diagram renderer (3.5&nbsp;MB) is fetched the first time a Mermaid diagram is actually drawn rather than at startup.',
    howToGet: `
      <p><strong>Load the model straight from a running Mendix database</strong> (optional, read-only — needs the Observability Bridge). Mendix keeps its own model metadata in <code>mendixsystem$entity</code>, <code>$attribute</code> and <code>$association</code>, so the database can describe the domain model without Studio Pro or the <code>.mpr</code> file. Works the same on Mendix 9 and 11.</p>
      <p>Without a database, describe entities and relationships in simple pseudo-code instead (or paste a JSON schema with <code>entities</code> / <code>associations</code>) — this path always draws a Mermaid diagram, since the canvas needs the fuller model shape only the database gives you:</p>
      <pre style="background:var(--bg-elevated);padding:var(--sp-2);border-radius:var(--r-sm);font-size:0.78rem">Customer
  Name: String
  Email: String

Order
  Total: Decimal

Customer [1] -- [*] Order : places</pre>
      <p>Supported relation forms: <code>A -> B : label</code> and <code>A [1] -- [*] B : label</code> (cardinalities are shown on the diagram).</p>
    `,
    howToUse: `
      <ol>
        <li><strong>Load and explore:</strong> open "Load the domain model from a live Mendix database", connect, and press <strong>Load model from database</strong>. The model summary that appears — entity/module counts, cardinality breakdown, most-coupled modules, hub and orphan entities — answers most questions about an unfamiliar application before you look at anything else, and the canvas opens automatically centred on the biggest hub.</li>
        <li><strong>Explore one entity and its neighbours:</strong> below the module list, type or pick an entity, choose 1 or 2 hops, and click <strong>Explore</strong>. On the canvas: <strong>click</strong> an entity to select it and fill the <em>Details</em> panel on the left with its table, columns, types and every association (with the FK column or junction table, and which side is "1"); <strong>double-click</strong> to expand or collapse its attributes right on the canvas, one entity at a time — the ring it sits on widens automatically so nothing overlaps; <strong>drag</strong> any entity out of the way, and that position survives expanding or collapsing others. Explore a different entity, or a different focus by double-clicking a fresh one, and drags/expansions reset for the new neighbourhood.</li>
        <li><strong>Details vs. Source (left panel):</strong> Details shows whichever entity is selected, read straight from the live model — this is the answer to "what column is this FK on" / "what's the junction table" that Studio Pro doesn't surface. Source is the JSON feeding the Mermaid path below; switching view mode switches this panel to match automatically.</li>
        <li><strong>Diagram / Modules (Mermaid, for documentation):</strong> <em>Diagram</em> renders whatever is in the Source box as a Mermaid class diagram — pick modules and click <strong>Generate Diagram</strong>, or just switch to this tab after exploring to get the same neighbourhood as a diagram. <em>Modules</em> draws the whole application's module dependency graph — one node per module, one edge per pair with the number of cross-module associations — from the full loaded model regardless of which modules are checked.</li>
        <li><strong>Attributes (Auto / All / None)</strong> controls the <em>Mermaid</em> diagram only — the canvas has its own per-entity double-click expand instead, which scales better. Auto hides attribute rows past 12 entities, since they are what turns a real model into a diagram thousands of pixels wide.</li>
        <li><strong>Split / JSON / Diagram</strong> above the panel controls how much width the right-hand view gets; loading a model jumps straight to full width automatically.</li>
        <li><strong>Reading the colours:</strong> entity fill is its <strong>module</strong> — the legend under the toolbar names the ones in the current picture — and the entity you explored gets a thick orange outline (on the canvas, the selected entity is also outlined, in the accent colour used for search hits). <code>System</code> is always neutral grey: platform infrastructure, not your application's model.</li>
        <li><strong>Navigating:</strong> <strong>scroll to zoom</strong> (towards the cursor), <strong>drag empty space to pan</strong>, and use <strong>&minus; / + / Fit / 1:1</strong> above the panel — the percentage is the current zoom, and it applies identically whether the canvas or a Mermaid diagram is showing. <strong>Find entity</strong> scrolls to a match at whatever zoom you are on.</li>
        <li>Use <strong>Download SVG</strong> to save whatever is currently shown as a vector file, or <strong>Copy Mermaid</strong> to paste the diagram code into project documentation — this always copies the Mermaid text for the current neighbourhood, even while the canvas is what's on screen.</li>
        <li>Switching between light and dark mode redraws the current view (canvas or Mermaid) in the matching palette.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Hub entity:</strong> an entity with an unusually high number of associations. It's where a schema change has the widest blast radius, and often the right place to start reading an unfamiliar model — a good name to type into <strong>Explore</strong>.</li>
        <li><strong>Orphan entity:</strong> an entity with zero associations. Sometimes dead/legacy, sometimes the entry point of an integration boundary (e.g. an import staging table) — worth a second look either way.</li>
        <li><strong>Module coupling count:</strong> the number of cross-module associations between a pair of modules, shown as edges in the Modules view. A high count between two modules you expected to be independent is a sign they're more tightly wired than the module boundary suggests.</li>
        <li><strong>Many colours in one exploration:</strong> the neighbours of an entity being spread across a lot of modules is itself the finding — it means that entity is a crossing point between parts of the application, and a change to it reaches further than its own module.</li>
        <li><strong>A hub's neighbourhood still opens small:</strong> dozens of entities around one hub lay out on a single wide ring in any renderer — that is honest sizing, not a fault. Zoom in on the part you care about, or double-click just the entities you need instead of everything at once; expanding a wide entity (some have 100+ attributes) zooms the view out further for the same reason.</li>
      </ul>
    `
  },
  'dev-studio': {
    title: 'Mendix Developer Studio Connector',
    description: 'Local inspector for a Mendix project running on your machine: <strong>Dashboard</strong> (project and database configuration, live metrics, roles, scheduled events, deployment model, and an offline <code>.mpr</code> reader), <strong>Security Matrix</strong> (every entity and document access rule, per role, exported by <code>mx.exe</code>), <strong>Dead Code</strong> (model elements nothing references), <strong>Integrations</strong> (published REST/OData/SOAP services with their authentication, and the REST calls the app makes) <strong>Modules</strong> (dependency cycles, layers and inheritance blockers) and <strong>Navigate</strong> (transitive callers, callees and impact of any element, and database queries repeated inside loops) &mdash; the last four read straight from the <code>.mpr</code>, offline.',
    howToGet: 'Run your project locally in Mendix Studio Pro and start the local bridge. See the Dashboard tab help for details.',
    howToUse: 'Connect to a project, then switch between the Dashboard, Security Matrix, Dead Code, Integrations, Modules and Navigate tabs. The last four need no running app &mdash; a project folder is enough.'
  },
  'dev-studio-dashboard': {
    title: 'Developer Studio — Dashboard',
    description: 'Local inspector for a Mendix project running on your machine. Via the Observability Bridge it reads the project configuration and presents a dashboard: database settings and live metrics, user roles, request handlers, scheduled events, constants, client bundle size, Java code quality hints, and the deployment model &mdash; the record of which page and which widget issues each query.',
    howToGet: `
      <ul>
        <li>Run your project locally in Mendix Studio Pro.</li>
        <li>Make sure the local bridge is running (<code>Start-MxDevSwissTool.bat</code> or <code>node server/mendix-observability-bridge.js</code>) &mdash; the topbar indicator should show <strong>Bridge Online</strong>. If Node.js is not installed on your machine, the launcher offers to download a portable copy (no admin rights needed).</li>
        <li><strong>Live PostgreSQL metrics only:</strong> this feature requires the optional <code>pg</code> module &mdash; run <code>npm install pg</code> once in the tool directory and restart the bridge. Everything else works without it. The connection details come from the project's <code>deployment/model/config.json</code>; the bridge reads the database password from that file itself, so it never reaches the browser (the configuration shown here has it masked as <code>***</code>).</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>The start screen has two ways in. <strong>Running app:</strong> the list shows the Mendix apps running on this machine when you open the tool &mdash; press <strong>Scan again</strong> after starting one (nothing is scanned in the background) &mdash; or type the project root path (e.g., <code>C:\\Mendix_Projects\\MyApp</code>), then click <strong>Connect to Application</strong>.</li>
        <li><strong>Project file (.mpr) &mdash; no app needed:</strong> enter the project folder or its <code>.mpr</code> and press <strong>Analyze project</strong>. Project File, Dead Code, Integrations, Modules and Navigate run one after another behind one progress bar &mdash; optionally the Security Matrix too, which adds about a minute &mdash; and the result opens as a <strong>Project</strong> with only the model views; <strong>Export handover summary</strong> sits in its header. <strong>Close project</strong> returns to the start screen.</li>
        <li>The dashboard loads: application &amp; database configuration, live PostgreSQL metrics, security roles, request handlers, scheduled events, and application constants.</li>
        <li><strong>Deployment Model:</strong> Mendix writes <code>deployment/model/</code> on every local run or build, and it records which page and which widget issues each retrieve. The card counts what was found; the index itself goes to the query tools, so a table name in a slow query can be named as the screens behind it. If the card says no deployment model was found, run or build the app once in Studio Pro &mdash; that is all it takes. Nothing else in the dashboard depends on it.</li>
        <li><strong>Project File (.mpr):</strong> a fourth model source that needs no database and no local run &mdash; the <code>.mpr</code> is a SQLite database whose model units are BSON, and this reads it directly on Mendix 8&ndash;11. Point it at a <code>.mpr</code> file or the project folder and it reports the format version, Mendix version, module and entity counts, and the project security settings (level, guest access, strict mode, whether an admin password is stored in the model, weak password policy, roles that manage all roles). It reflects the <strong>last saved</strong> state of the project &mdash; unsaved changes in Studio Pro are invisible &mdash; and a property left at its Mendix default is not shown, because Mendix does not store defaults.</li>
        <li><strong>Export summary:</strong> one self-contained HTML page to hand to a client or attach to an audit &mdash; the project security settings, what <strong>Dead Code</strong>, <strong>Integrations</strong> and <strong>Modules</strong> find (cycles and inheritance blockers), and, if you already generated the <strong>Security Matrix</strong> for this project, its three review shortcuts. There is no score: each section is what its own tab shows, capped at 500 rows, with your own modules only (Marketplace modules are left out of dead code and blockers). A check that found nothing is named in the page&rsquo;s note rather than printed as an empty table. It reads the last saved model offline; the file makes no network requests when opened.</li>
      </ol>
    `
  },
  'dev-studio-security': {
    title: 'Developer Studio — Security Matrix',
    description: 'Every entity and document access rule in the project, per user role, with its XPath constraint and how many members each rule can read or write. It is produced by running <code>mx.exe export-security-overview</code> against the project file &mdash; the same model data Studio Pro shows in its own Security overview, in a table you can filter, review and export. This is the one view neither the live database nor the deployment model can give.',
    howToGet: `
      <ul>
        <li>Needs a project built in <strong>Mendix 10 or newer</strong> and a <strong>Studio Pro 11 or newer</strong> installation on this machine (the exporter did not exist before Mendix 11, and an 11.x binary reads 10.x and 11.x projects). Mendix 9 projects use the <strong>Deployment Model</strong> card on the Dashboard tab instead &mdash; the exporter cannot read them.</li>
        <li>The bridge must be running. No PostgreSQL and no <code>pg</code> module are needed &mdash; this reads the project file, not the database.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Click <strong>Generate security matrix</strong>. The export runs on the bridge as a background job that takes <strong>roughly a minute</strong> &mdash; it scales with the number of modules, not the project size, and spends most of that time loading the model before it reports progress. You can leave the tab; the run continues.</li>
        <li>It reflects the <strong>last saved</strong> state of the project. Unsaved edits open in Studio Pro are not in the file yet and will not appear &mdash; save first if you just changed a rule. Studio Pro can stay open; the export does not need it closed.</li>
        <li>The result is cached against the project file's timestamp, so re-opening the matrix for an unchanged project is instant. Touch the project (save a change) and the next run recomputes.</li>
        <li><strong>Entity access / Document access</strong> toggles the two tables. Filter by role, by module, or by typing part of an entity or document name.</li>
        <li><strong>Click an entity row</strong> to see the members that rule covers &mdash; every attribute and association, its type, and whether the role can read it or read and write it. <em>Writable members only</em> narrows the list to what a role can change.</li>
        <li>The three cards at the top are review shortcuts, each computed from the export:
          <ul>
            <li><strong>Broad write access</strong> &mdash; a non-administrator role that can create or delete rows with <em>no</em> XPath constraint. Worth a look: it means that role can create or remove any row of that entity.</li>
            <li><strong>Anonymous entity access</strong> &mdash; any rule granted to an anonymous (guest) role. On a public-facing app some of these are intended; the point is to see the whole list at once.</li>
            <li><strong>Anonymous pages &amp; microflows</strong> &mdash; documents an anonymous role can reach.</li>
          </ul>
          Clicking a card filters the table to just those rows.</li>
        <li><strong>CSV</strong> and <strong>HTML report</strong> export what the filters currently show, through the same exporter the rest of the tool uses. The matrix is a map of your system &mdash; entity, role and endpoint names &mdash; so it stays local until you export it, and nothing is sent anywhere automatically.</li>
        <li>Entities that have <em>no</em> access rule at all are not in this export &mdash; <code>mx.exe</code> lists rules, not entities. Finding those needs the full domain model and is not part of this view yet.</li>
      </ol>
    `
  },
  'dev-studio-deadcode': {
    title: 'Developer Studio — Dead Code',
    description: 'The microflows, nanoflows, pages, snippets and entities that nothing in the model references &mdash; the &ldquo;find unused&rdquo; Studio Pro does not have. It reads the <code>.mpr</code> directly (SQLite + BSON), so it needs no database and no local run.',
    howToGet: `
      <ul>
        <li>The bridge must be running. No PostgreSQL and no Studio Pro are needed &mdash; this reads the project file, not the database. Studio Pro can stay open.</li>
        <li>Works on Mendix 8&ndash;11, both <code>.mpr</code> storage formats.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Point it at a <code>.mpr</code> file or the project folder (a path copied with Explorer&rsquo;s &ldquo;Copy as path&rdquo;, quotes included, works) and press <strong>Analyse</strong>. It lists the elements with no inbound reference, grouped by kind. <strong>Copy list</strong> copies them as a tab-separated table for a spreadsheet or a ticket.</li>
        <li><strong>How the check works.</strong> Every unit in the model &mdash; pages, microflows, layouts, navigation, published services, import/export mappings, Java action definitions &mdash; is scanned for element names, including names inside expressions, XPath and string literals (a <code>'Module.Microflow'</code> handed to a queue or a Java action). Anything named anywhere counts as used, so the check errs toward &ldquo;alive&rdquo;.</li>
        <li><strong>What it cannot see</strong> is outside the model: Java or JavaScript code, a microflow name built at runtime, a page reached only by URL. Review every hit before deleting. A microflow named <code>ACT_</code>, <code>SCH_</code>, <code>WS_</code>, <code>REST_</code> or <code>OData_</code> is tagged &ldquo;prefix suggests entry point&rdquo; &mdash; those names usually mark a flow called from outside the model.</li>
        <li><strong>Marketplace modules are hidden</strong> by default &mdash; their unused parts are not yours to delete, and they come back with the next module update. Tick <em>Include Marketplace modules</em> to see them.</li>
        <li>Only the top of a dead chain is listed: something used only by dead code still counts as used. Delete, analyse again, and the next layer shows up.</li>
        <li><strong>Enumerations, constants and Java / JavaScript actions are listed separately</strong>: nothing in the model uses them, but Java or JavaScript code can without the model showing it &mdash; treat that list as &ldquo;worth checking&rdquo;, not &ldquo;confirmed unused&rdquo;. An unused action of your own is still compiled and upgraded with every Mendix version.</li>
        <li>It reflects the <strong>last saved</strong> state of the project. The bridge reuses its read of a project for up to a minute, so moving between Dead Code, Integrations and Modules is instant; analyse again after that to pick up new saves.</li>
      </ol>
    `
  },
  'dev-studio-integrations': {
    title: 'Developer Studio — Integrations',
    description: 'A model-side inventory of what the app exposes and what it calls out to &mdash; published REST, OData and SOAP services with the microflow behind every operation, every REST call its microflows make, consumed REST documents and Business Event channels &mdash; read straight from the <code>.mpr</code> with <strong>no app running</strong>. It flags services anyone can call without signing in, and REST calls with a password or token typed into the microflow.',
    howToGet: `
      <ul>
        <li>The bridge must be running. No database, no local run and no Studio Pro are needed &mdash; this reads the project file, the same way the Dashboard's <strong>Project File (.mpr)</strong> card does, on Mendix 8&ndash;11.</li>
        <li>Point the field at a <code>.mpr</code> file or the project folder and press <strong>Read</strong>. If you connected to a project the path is filled in for you.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Up to six sections load: <strong>Published REST</strong>, <strong>Published OData</strong>, <strong>Published SOAP</strong>, <strong>Outgoing REST calls</strong>, <strong>Consumed REST services</strong> and <strong>Business Events</strong>. A section with nothing in it is hidden. Consumed SOAP and consumed OData services are not covered.</li>
        <li>Each published service shows its path, version, allowed roles and authentication types, and every operation (or entity set) with the microflow (or entity) behind it.</li>
        <li><strong>no sign-in required</strong> means the service is set to <em>Requires authentication: No</em> (no authentication type selected; for SOAP, header authentication <em>None</em>) &mdash; anyone who can reach the app can call it, and its allowed roles do not apply. Right for a public API; worth confirming otherwise. <strong>no allowed roles</strong> means sign-in is required but no role may call it, so every call is refused.</li>
        <li><strong>Outgoing REST calls</strong> lists every <em>Call REST service</em> activity in a microflow, grouped by where it goes: the host of a literal URL, or the constant or variable the URL starts with. Each line shows the method, the URL template with its <code>{n}</code> parameters, and the microflow.</li>
        <li><strong>credentials in microflow</strong> marks a call whose password, or whose <code>Authorization</code> / API-key / token header, is typed as a literal string in the microflow. It travels with the model into version control and every deployment package &mdash; move it to a constant or a secret store. The value is never read out to this page.</li>
        <li>A URL built from a Constant shows the Constant (<code>@MyModule.BaseUrl</code>), never its resolved per-environment value.</li>
        <li>It reflects the <strong>last saved</strong> state of the project. Unsaved edits open in Studio Pro are not in the file yet.</li>
      </ol>
    `
  },
  'dev-studio-modules': {
    title: 'Developer Studio — Modules',
    description: 'The module dependency graph, made actionable: which modules form a <strong>cycle</strong> (they deploy and version together &mdash; you cannot extract one without the others) and the lightest dependencies inside it, the <strong>topological layer</strong> of each module (foundational vs leaf), modules with <strong>no reference edge either way</strong>, cross-module <strong>inheritance</strong> (the hard blocker for a split), and a per-module <strong>cohesion</strong> figure. Read straight from the <code>.mpr</code> &mdash; no database, no local run.',
    howToGet: `
      <ul>
        <li>The bridge must be running. No PostgreSQL and no Studio Pro are needed &mdash; this reads the project file, on Mendix 8&ndash;11, both <code>.mpr</code> storage formats.</li>
        <li>Point the field at a <code>.mpr</code> file or the project folder and press <strong>Analyse</strong>. If you are connected to a project on the Dashboard tab, the path is filled in for you.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li><strong>This is the behavioural reference graph, not the association diagram</strong> in Domain Model &amp; Architecture. A module edge here means one module <em>calls a microflow or a Java action</em>, <em>retrieves / creates / changes / deletes an entity</em>, <em>opens a page</em>, <em>uses a layout or snippet</em>, <em>has an association to</em> or <em>generalises an entity</em>, or <em>names an element</em> (a parameter typed as another module's entity, for example) in another module. The Architecture tool's Modules diagram draws domain-model associations and is undirected; this one is directed and offline.</li>
        <li><strong>The reference check errs toward showing coupling.</strong> An edge can occasionally rest on a name match alone, so a module can look more entangled than it is. That is the safe direction: a false &ldquo;these are coupled&rdquo; costs a second look, a false &ldquo;these can be split&rdquo; costs a broken separation.</li>
        <li><strong>Dependency cycles</strong> &mdash; modules that reference each other transitively (strongly-connected components). They deploy and version together; none can be extracted without the rest. Under each cycle are its <strong>lightest dependencies</strong>: the module-to-module links with the fewest references, each with an element-level example (<em>which</em> microflow or page makes the link). They are the cheapest places to start untangling. A Marketplace module in a cycle usually means it was customised to use your own modules &mdash; a pain at its next update.</li>
        <li><strong>Inheritance blockers</strong> &mdash; an entity in one module that generalises an entity in another. This is the hard obstacle to separating two modules: breaking a generalization needs a data migration. Only shown when at least one exists.</li>
        <li><strong>Layers</strong> &mdash; the topological layer of each module. <em>Layer 0 (Foundational)</em> references nothing outside itself; each step up depends on the layer below; the top is <em>Leaf</em>. Modules in one cycle share a layer.</li>
        <li><strong>Orphan modules</strong> &mdash; no reference edge in either direction. A pluggable widget, a theme or Java code can still use them without the model showing it, so treat it as &ldquo;no behavioural coupling&rdquo;, not &ldquo;unused&rdquo;.</li>
        <li><strong>Cohesion</strong> &mdash; the share of a module's references that stay inside it (<em>internal ÷ (internal + external)</em>). A low figure means the module's behaviour is entangled with other modules. Listed least-cohesive first.</li>
        <li><strong>Marketplace modules</strong> are left out of layers, orphans, blockers and cohesion by default &mdash; tick <em>Include Marketplace modules</em> to see them. Cycles always show every module in them.</li>
        <li>It reflects the <strong>last saved</strong> state of the project &mdash; unsaved edits in Studio Pro are not in the file yet.</li>
      </ol>
    `
  },
  'dev-studio-navigate': {
    title: 'Developer Studio — Navigate',
    description: 'Callers, callees and impact for any model element, <strong>transitively</strong> &mdash; Studio Pro&rsquo;s <em>Find usages</em> stops after one hop and one direction. Plus the database queries a loop repeats on every pass, including the ones hidden inside a sub-microflow. Read straight from the <code>.mpr</code> &mdash; no database, no local run.',
    howToGet: `
      <ul>
        <li>The bridge must be running. No PostgreSQL and no Studio Pro are needed &mdash; this reads the project file, on Mendix 8&ndash;11, both <code>.mpr</code> storage formats.</li>
        <li>Point the field at a <code>.mpr</code> file or the project folder and press <strong>Analyse</strong>. If you are connected to a project on the Dashboard tab, the path is filled in for you.</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li><strong>Pick an element</strong> &mdash; type part of its name and choose it from the list (microflows, nanoflows, pages, snippets, entities, associations, enumerations, constants, Java actions, layouts, published services&hellip;). Then press one of the four buttons.</li>
        <li><strong>Callers</strong> &mdash; everything that references the element: microflows that call or retrieve it, pages whose buttons or data sources use it, navigation, scheduled events, published services. <strong>Callees</strong> &mdash; everything the element references. With <em>Depth</em> above <em>Direct</em> the walk continues from each result, drawn as an indented tree: an element appears once, under the one it was first reached from.</li>
        <li><strong>Impact</strong> &mdash; what can break when you change or delete the element: all of its callers, at every level. The direct references are grouped by how they use it &mdash; for an entity: who <em>retrieves</em>, <em>creates</em>, <em>changes</em> it, which entities <em>generalize</em> it, its <em>associations</em>, the <em>XPath</em> constraints and <em>parameters</em> typed as it. An attribute of an entity counts as the entity.</li>
        <li><strong>Context</strong> &mdash; one package for a code review or an AI assistant: what the element is (its parameters and activity count for a flow, attributes and generalization for an entity), its direct callers and callees, and the associations and generalizations it takes part in.</li>
        <li>Click any name in a result to ask the same question about it.</li>
        <li><strong>Only a value that names an element counts</strong> &mdash; a call, a retrieve, a button, a data source, a parameter type, an XPath or an expression. A caption or documentation that happens to read like a name does not, and neither do documents excluded from the project. Dead Code deliberately uses a looser check (any name found anywhere keeps an element alive); the two answer different questions.</li>
        <li><strong>Unresolved references</strong> &mdash; a reference property naming something that is not in the model (usually a leftover Studio Pro would flag as an error). A high count means some references could not be followed, so treat the results as a lower bound. References into the <code>System</code> module are counted apart: they are real but have nothing to open.</li>
        <li>A walk stops after <strong>5,000 elements</strong> and says so &mdash; on a large app, transitive impact of a core entity can reach most of the model; lower the depth to see the nearest part.</li>
        <li><strong>Database queries in loops</strong> &mdash; the pre-deploy companion to the Microflow Tracer&rsquo;s log-based N+1 detection. <em>PERF02</em>: a retrieve from the database inside a loop &mdash; one query per iteration. <em>PERF03</em>: a loop calling a sub-microflow that, directly or further down its calls, retrieves from the database or commits &mdash; the same cost, invisible to Studio Pro&rsquo;s Best Practice check because that check looks at one microflow at a time. The chain shows which call leads to the query. Retrieves over an association are left out (often served from memory), and so is a commit directly in a loop, which Studio Pro already flags. The section is hidden when nothing is found.</li>
        <li>It reflects the <strong>last saved</strong> state of the project &mdash; unsaved edits in Studio Pro are not in the file yet.</li>
      </ol>
    `
  },
  'perf-lab': {
    title: 'REST Load Tester',
    description: 'Load-tests a selected endpoint (REST API, SOAP, HTML page) and reports how it behaves under concurrency: response-time percentiles, throughput, status breakdown. Runs either a fixed batch or an open-ended test whose thread count you retune while it is running.',
    howToGet: 'The URL address of the web service (e.g., Published REST Service in Mendix) and optional authorization data (Basic Auth, API tokens).',
    howToUse: `
      <ol>
        <li><strong>Import from OpenAPI / Swagger (fastest start):</strong> paste the URL of your service's <code>openapi.json</code> and press <em>Fetch</em>. The bridge retrieves it (a published Mendix spec usually sends no CORS headers, so the browser cannot read it directly), and picking an operation fills the method, URL, header parameters and a sample body built from the schema &mdash; then hands that sample to the Message Factory automatically. Path and required query parameters arrive as <code>{placeholders}</code>, already varying. Anything the document declares is used instead of guessed: a parameter's type wins over its name (<code>validate</code> is a boolean, not a date), and a field with an <code>enum</code> is generated from exactly that list of values &mdash; a Mendix enumeration attribute rejects everything else, so a random string there would have the whole run measuring validation errors. A <code>$ref</code> is followed within the document; one that points outside it, or to nothing, is left out and named in the message above the operation list. A schema that goes deeper than one sample can hold is cut, and the import says so. JSON documents only; if you have YAML, export or convert it first. The bridge hands back only a document that really is an OpenAPI/Swagger spec, follows redirects only within the host you typed, and refuses link-local addresses such as a cloud metadata endpoint &mdash; if your spec URL redirects to another host, paste that final URL instead.</li>
        <li>Or fill it in by hand: enter the tested URL and select the request method (GET, POST, etc.).</li>
        <li><strong>Authentication:</strong> a published Mendix REST service is protected by a user role, so pick <em>Basic</em> (the Mendix user name and password) or <em>Bearer</em> (a token) instead of hand-writing the header. Both engines send exactly the same <code>Authorization</code> header, and it is built over UTF-8 &mdash; a password with Polish characters works, where the browser's own <code>btoa()</code> would throw. A token pasted as <code>Bearer eyJ&hellip;</code> is not prefixed twice. If your <code>openapi.json</code> is protected too, fill this in <em>before</em> pressing <em>Fetch</em>: the same credentials are forwarded with that request. What you type here wins over an <code>Authorization</code> header in <em>Headers &amp; Body</em>, and it is never written to a preset &mdash; a preset remembers the username and the auth type only.</li>
        <li><strong>Headers & Body:</strong> Specify request headers (e.g., <code>{"Content-Type": "application/json"}</code>) and request body in JSON format.</li>
        <li><strong>Run mode:</strong> <em>Fixed count</em> sends a set number of requests and stops. <em>Continuous</em> keeps sending until you press Stop &mdash; use it when you want to watch the app under sustained pressure rather than score a fixed batch.</li>
        <li><strong>Engine Selection:</strong> Choose <strong>Browser (Fetch)</strong> for a quick check, or <strong>Server (Bridge)</strong> for anything serious (requires the bridge running). A browser allows roughly 6 connections per host, so above that you are measuring the browser's queue rather than your app &mdash; and only the Bridge engine supports continuous runs and live thread changes. One more browser-only tax: a cross-origin JSON request to a URL it has not seen before triggers a CORS preflight, so with varying URLs the browser puts an extra <code>OPTIONS</code> round trip on the wire before every request. The Bridge engine has neither limit.</li>
        <li><strong>Threads slider:</strong> On the Bridge engine you can drag it <em>while the test runs</em>. Threads are added or retired without restarting, and no request is ever aborted mid-flight, so the latency samples stay clean. Watch the <em>Throughput &amp; Threads</em> chart: the point where the orange thread line keeps climbing but the blue throughput bars flatten is the app's knee.</li>
        <li><strong>Targets other than this machine:</strong> only <code>localhost</code> / <code>127.x</code> runs straight away. Anything else requires ticking <em>I am authorized to load-test this target</em> &mdash; including a private address on your network (<code>10.x</code>, <code>192.168.x</code>, an intranet host name), because that is usually a shared test or acceptance server and a mistaken run at 200 threads is an outage for everyone on it. An external target (a Mendix Cloud app, for example) also stays capped at 25 threads. Alternatively start the bridge with <code>MXDEV_ALLOW_EXTERNAL_PERFTEST=true</code>.</li>
        <li><strong>Message Factory &mdash; a different message per request:</strong> sending identical bytes thousands of times measures a cache, not your app. Paste <em>one</em> example message (JSON or XML) and press <em>Analyze sample</em>: every value becomes a row you can point at a generator, with the generator guessed from the field name. Then:
          <ul>
            <li><strong>Keep</strong> pins a field to its sample value, sent exactly as you pasted it &mdash; use it for currencies, type discriminators and anything the receiving contract requires.</li>
            <li><strong>Unique</strong> weaves the request number in, so no two messages collide on a field your entity has a unique constraint on.</li>
            <li><strong>Same as another field&hellip;</strong> copies another field's value inside the same message. Use it when a value repeats &mdash; a customer id in the header and in every line. Without it the message contradicts itself, gets rejected by validation, and you end up measuring the error path: very fast responses that mean nothing.</li>
            <li>An array in the sample is one row, not one per element &mdash; but each element still gets its own value, so a two-line order does not carry the same SKU twice.</li>
            <li>A generated <strong>date</strong> has the form of the ISO date in the sample: date only, or with the time, the fraction and the time zone.</li>
            <li><strong>{placeholders} in the Target URL</strong> vary the path or query too: <code>/rest/orders/{orderId}?since={fromDate}</code>. Essential for GET and DELETE operations, where there is no body to vary.</li>
            <li><strong>Seed</strong> makes a run reproducible: the same seed sends the same sequence of messages, so a failure can be replayed.</li>
          </ul>
          Always press <em>Preview 3 messages</em> before starting &mdash; it renders exactly what the run will send. While the factory is active the static <em>Request Body</em> is ignored, and <code>Content-Type</code> is set from the sample's format unless you set it yourself.</li>
        <li><strong>Presets:</strong> Use <em>Save Preset</em> and <em>Load Preset</em> buttons to store your frequently used test configurations. Loading a preset restores every saved field, including an empty body or empty headers. A preset is saved <strong>without secrets</strong>: values of credential headers become <code>***</code>, and in the URL, the body and the Message Factory sample the Anonymizer&rsquo;s &ldquo;Auth Tokens &amp; Secrets&rdquo; rules apply, plus any query parameter, JSON field or XML element whose name contains <em>token</em>, <em>secret</em>, <em>password</em> or <em>api key</em> &mdash; these become <code>[SECRET]</code>. The message after saving says how many values were left out; fill them in again after loading. <code>{placeholders}</code> in the URL are kept, and the form itself is not changed. A secret under a name the rules do not know (for example <code>"sid"</code>) is saved as typed, so check the URL and body before you save a preset you intend to share. <strong>Backup Settings</strong> leaves the preset out of its file unless you tick the box for it.</li>
        <li>Click <strong>Start Load Test</strong>, then <strong>Stop</strong> whenever you want to end it. After the test, click <strong>Export CSV</strong> to download the raw latency data.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>p50 Response Time (Median):</strong> Average response time for half of the users. Should oscillate below 200 ms.</li>
        <li><strong>p99 Response Time:</strong> 99% of the requests were at least this fast. In a run of fewer than 100 requests it is the slowest request. If p99 is drastically higher than p50 (e.g., 5 seconds vs 100 ms), the Mendix application might have issues with occasional thread blocking, database locking, or long Garbage Collector pauses.</li>
        <li><strong>Throughput &amp; Threads:</strong> Read the two series together. While the app has headroom, throughput rises with the thread count. Once throughput flattens while latency climbs, extra threads are only filling a queue &mdash; that plateau is the app's real capacity, and pushing past it just makes every user wait longer.</li>
        <li><strong>Error Rate:</strong> Appearance of network errors or 5xx statuses under higher load suggests the application has reached its performance limit (e.g., CPU overload or database connection pool exhaustion).</li>
        <li><strong>The ≈ next to Percentiles:</strong> on the Bridge engine percentiles are computed from a fixed-bin histogram, so they are accurate to a bin width (1 ms below 100 ms, 5 ms below 1 s, 50 ms below 10 s, 500 ms below 60 s, 5 s up to the 300 s request timeout). A percentile that lands beyond 300 s is written with a leading <code>≥</code>, because it is a lower bound. A run with no end cannot keep every individual measurement. The browser engine keeps them all, so its percentiles are exact.</li>
        <li><strong>Aborted body:</strong> a response whose headers arrived but whose body was cut off mid-transfer (the server or a proxy dropped the connection) is counted as an error with this status, not as a successful 200.</li>
        <li><strong>Summary &mdash; read this before the charts.</strong> It states the run in one paragraph and copies as Markdown for a ticket. Three things it tells you that the tiles cannot:
          <ul>
            <li><strong>Which path you measured.</strong> If most responses share one failing status, the summary says so &mdash; a run answered <code>401</code> end to end produces beautiful latency numbers, because rejecting a request is fast. Those numbers describe the rejection, not your endpoint.</li>
            <li><strong>Throughput by thread count.</strong> Every second carries the thread count it ran at, so once you have moved the slider each level gets its own row: seconds counted, requests, req/s, average and worst latency. The second in which the count <em>changed</em> is left out of both rows &mdash; it holds traffic from both. A level that only lasted one second is not reported at all: one second is a sample of one.</li>
            <li><strong>Where the knee is.</strong> When a level bought far less throughput than threads while latency climbed, the summary names the ratios (&ldquo;threads ×4 bought ×2 throughput at ×4 latency&rdquo;). That is the capacity limit the <em>Throughput &amp; Threads</em> chart shows visually, stated as numbers you can quote.</li>
          </ul>
        </li>
      </ul>
    `
  },

  'mock-server': {
    title: 'Mock Server & Chaos Engineering',
    description: 'A fully functional local Mock Server that allows you to simulate external API responses and test Chaos Engineering (intentionally introducing network faults). This tool works in tandem with the Mendix Observability Bridge to expose a real HTTP endpoint on your localhost.',
    howToGet: `Before using this tool, you must start the local bridge by running <code>node server/mendix-observability-bridge.js</code> in your terminal. Once running, you can configure your Mendix <em>Call REST</em> actions to send requests to <code>http://localhost:9999/mock</code> &mdash; no authentication header is needed, and any sub-path works too (<code>/mock/orders</code>, <code>/mock/customers</code>), so several REST activities can point at it at once.
      <br><br><strong>The app must run on this machine.</strong> The bridge listens on <code>127.0.0.1</code> only, so it is reachable from a project running locally in Studio Pro. An app deployed to Mendix Cloud or another server cannot reach your laptop &mdash; for those, mock the call in the app itself.`,
    howToUse: `
      <ol>
        <li><strong>Response Payload:</strong> Enter the JSON or XML that you want the simulated API to return to your Mendix application.</li>
        <li><strong>HTTP Status:</strong> This represents the server's response code. It defaults to <code>200 OK</code> (which means the request was successful). You can change this to simulate different scenarios; only codes from 200 to 599 are accepted. Common codes include:
          <ul>
            <li><code>400 Bad Request</code> (Client sent invalid data)</li>
            <li><code>401 Unauthorized</code> (Authentication failed)</li>
            <li><code>404 Not Found</code> (Endpoint doesn't exist)</li>
            <li><code>500 Internal Server Error</code> (Server crashed)</li>
            <li><code>504 Gateway Timeout</code> (Server took too long to respond)</li>
          </ul>
        </li>
        <li><strong>Latency:</strong> Set the base delay in milliseconds (e.g., 200ms) to simulate network travel time.</li>
        <li><strong>Chaos Monkey:</strong> Enable this checkbox to introduce random chaos. When active, some requests will randomly fail with a 500 error or experience huge latency spikes, perfectly mimicking an unstable microservice.</li>
        <li>Click <strong>Activate Responder</strong> to push this configuration to the local bridge server.</li>
        <li>(Optional) Click <strong>Trigger Manual Request</strong> to test the endpoint from your browser before calling it from Mendix.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>What is this for?</strong> You can point your Mendix <em>Call REST</em> actions to <code>http://localhost:9999/mock</code> instead of a real external API. This allows you to safely test how your application behaves under various conditions without needing an internet connection or relying on a third-party server.</li>
        <li><strong>Why is this important?</strong> It teaches you to build resilient applications. If your Mendix app integrates with a CRM system and that CRM goes down or slows down, your app shouldn't crash or freeze. Simulating these failures (Chaos Engineering) ensures you have proper Error Handlers and Timeouts configured in your Mendix REST calls.</li>
      </ul>
    `
  },
  'data-factory': {
    title: 'Data Factory (Mock Data Generator)',
    description: 'Generator of large, realistic test data, driven by a four-step wizard (Source &rarr; Select &rarr; Columns &amp; types &rarr; Output). One source generates a single table (define columns by hand, or read one Mendix entity); another generates several linked tables at once with realistic foreign keys. Each column&rsquo;s generator is parametrized — a Country picks its region, a Date its range, a code its pattern — and any column can carry an empty-value share or a uniqueness guard. Output is CSV / JSON / XML for a single table, or a downloadable <code>.sql</code> <code>INSERT</code> script; the Bridge itself writes nothing.',
    howToGet: 'The tool generates data itself and uploads no files. Manual mode needs nothing. The <em>One table</em> and <em>Multiple linked tables</em> sources read the live model over an optional read-only Live DB connection; on Mendix Cloud without DB access, use Manual (optionally pasting a <code>CREATE TABLE</code> script to pre-fill the columns).',
    howToUse: `
      <ol>
        <li><strong>Step 1 &mdash; Source.</strong> Pick how to generate:
          <ul>
            <li><strong>Manual</strong> — define columns by hand. Optionally paste a <code>CREATE TABLE</code> script to pre-fill them (nothing is executed; the column names, types and sizes are read).</li>
            <li><strong>One table from the database</strong> — read a single Mendix entity&rsquo;s real attributes, the inherited ones included, and generate rows for just that entity.</li>
            <li><strong>Multiple linked tables</strong> — pick several related entities; their foreign keys are filled with a realistic distribution.</li>
          </ul></li>
        <li><strong>Step 2 &mdash; Select.</strong> Manual has nothing to load (paste DDL or continue). For the database sources, connect a read-only Live DB and click <strong>Load entities from database</strong>; search runs across <em>all</em> modules so a big model stays manageable. <em>One table</em> picks a single entity; <em>Multiple</em> ticks several, sets a row count for each, and — for every column-stored association between them — chooses how they link: <strong>Realistic (skewed)</strong> (a few parents get many children, most a handful, a configurable share none) or <strong>Uniform</strong>, optionally linking to rows <strong>already in the database</strong>.</li>
        <li><strong>Step 3 &mdash; Columns &amp; types.</strong> Every column shows its real source type and an inferred <strong>generator</strong> you can change. The <strong>Options</strong> cell renders that generator&rsquo;s parameters — <em>Country/City</em> a region, <em>Date</em> a from/to range, <em>Pattern</em> a mask, <em>Sequence</em> a prefix &amp; counter, <em>Custom list/Enum</em> a value list with optional weights — plus an <strong>empty %</strong> (leave a share of rows NULL) and a <strong>unique</strong> toggle (auto-set for columns with a UNIQUE index). Unique values fit the type and length of the column; when there are not enough different ones, the tool says so instead of repeating a value. It compares only the generated rows, not the rows already in the table, so a clash with an existing row is still possible: the database then refuses the script. For an enum column, type the allowed values or click <strong>Sniff</strong> to pull the real distinct values from the live column; without values the column stays empty (NULL). In Manual mode you add, rename and remove columns freely.</li>
        <li><strong>Step 4 &mdash; Output.</strong> Pick a format. A single table exports to <strong>CSV, JSON, XML or a SQL <code>INSERT</code> script</strong>; a relational set exports to a single linked <strong>SQL</strong> script. The physical column contract is respected (an over-long string or over-precise decimal is clamped), the runtime <code>id</code> is emitted only for SQL, and the preview shows the first rows before you commit to generating. Tick <strong>Reproducible</strong> to get byte-identical data from a fixed seed.</li>
        <li><strong>Running the SQL.</strong> The script opens a transaction with <code>BEGIN</code> and <strong>does not commit</strong>: run it, check the inserted rows, then run <code>COMMIT;</code> yourself when convinced (or <code>ROLLBACK;</code> to discard). With a database source, the ids continue the Mendix sequence of each entity, and the script moves that sequence past the new rows; <strong>stop the Mendix app</strong> first and run only against a dev/test database you can reset — the script header explains why. A specialised entity also gets a row in the table of every generalisation. Inserting bypasses the runtime, so microflows and before-commit logic do not fire. v1 relational scope covers column-stored associations (1-to-many, 1-to-1); junction tables (many-to-many) are out of scope.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Why a guessed generator can be wrong:</strong> in a Mendix model almost every attribute is a <code>String</code>, so the type alone says little and the <em>name</em> decides. A name hint is only accepted when it fits the column type — <code>city_id</code> stays an integer rather than becoming "London" — but a column whose name says nothing falls back to plain random text.</li>
        <li><strong>Columns that are left out:</strong> binary attributes and <code>bytea</code>/<code>BLOB</code> columns are excluded and listed, because random bytes are not test data and would break the import you generated the file for. Add a placeholder by hand if you need one.</li>
        <li><strong>Enumerations:</strong> the values of a Mendix enumeration are not stored in the database metadata, so an enum column starts with an empty value list. Type the allowed values in step 3 (optionally with weights), or click <strong>Sniff</strong> to pull the real <code>SELECT DISTINCT</code> values from the live column — the database will accept any text, but the Mendix app rejects a value outside the enum, so filling the real set matters. A list left empty gives NULL.</li>
        <li><strong>Specialised entities:</strong> Mendix stores one object as a row in its own table and one in the table of each generalisation, all with the same id. The inherited attributes are listed in step 3 and marked with the entity they come from. Check them for <code>System</code> parents: a <code>FileDocument</code> without a real file needs <em>% true</em> of <code>hascontents</code> set to 0, and a random text in <code>password</code> is not a password anybody can log in with.</li>
        <li><strong>Why the relational seed skews the links:</strong> real data is lumpy — a handful of customers place most of the orders and many place none. Assigning each order a customer uniformly at random gives everyone roughly the same count, which is exactly what production data never looks like, so index selectivity and N+1 effects behave differently under test. The skewed distribution reproduces that lumpiness; the summary table after generation shows, per link, how many parents ended up with none, the median, and the max.</li>
        <li><strong>Why it produces a script instead of writing directly, and why the app must be stopped:</strong> the upper 16 bits of a Mendix id are the number of the entity, the rest comes from a sequence the runtime keeps per entity in <code>mendixsystem$entityidentifier</code>. The script reads both, continues the sequence and moves it past the new rows. A running app keeps reserved ids in memory and could give out the same ones, so stop it while the script runs and use a database you can reset. This layout was checked on databases of Mendix 10.0 to 11.12; on an older version the script does not move the sequence and says so. With a pasted <code>CREATE TABLE</code> the number of the entity is not known: ids start at 1, which suits a table that does not belong to a Mendix app. Inserting straight into the tables also bypasses the runtime — microflows, before-commit logic and event handlers do not fire — so the script is something you review and run deliberately, not a hidden write from the tool. That is also why it stops at an open transaction rather than committing: you inspect what landed and run <code>COMMIT;</code> (or <code>ROLLBACK;</code>) yourself.</li>
      </ul>
    `
  },
  'api-economics': {
    title: 'API Economics Optimizer',
    description: 'Tool analyzing JSON data structures sent over REST APIs. Locates unnecessary data transfer overhead: empty properties (null), repeating key names, excessive whitespace, and suggests specific optimizations to save network transfer.',
    howToGet: 'Copy the JSON response body from a tool like Postman or from Mendix logs (at REST log level TRACE).',
    howToUse: `
      <ol>
        <li>Paste the JSON payload into the text field.</li>
        <li>Click the <strong>Analyze API Payload</strong> button.</li>
        <li>Analyze the results: size reduction rate after minification and a list of fields with default/null values that can be excluded in Mendix Export Mapping in Studio Pro to reduce data size.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Redundancy Rate:</strong> If it exceeds 30%, it means your API transmits a lot of repeating information or empty fields. Optimizing export mappings (Export Mapping) in Mendix by unchecking empty attributes will bring immediate improvement in loading times on mobile devices.</li>
      </ul>
    `
  },
  'memory-inspector': {
    title: 'Memory Inspector (JVM Heap Analyzer)',
    description: 'Module for analyzing JVM memory statistics and Garbage Collector logs. Facilitates interpreting RAM usage data and finding potential memory leaks in Mendix applications.',
    howToGet: `
      <ul>
        <li>Garbage Collector logs (GC logs) can be downloaded from the Mendix Cloud administration console (Logs → GC Logs tab).</li>
        <li>Heap dump statistics can be obtained through a JVM diagnostic tool (e.g., <code>jmap -histo [PID]</code>).</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Paste generated memory usage statistics or an excerpt from GC logs into the text field.</li>
        <li>Click <strong>Analyze Memory Data</strong>.</li>
        <li>Browse charts showing the distribution of object types in memory (e.g., strings, Mendix entity objects) and GC pause duration statistics.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>High number of <code>com.mendix.basis.objectmanagement.MendixObjectImpl</code> objects:</strong> Indicates a very large number of objects held in the application's RAM. If this number constantly grows and doesn't fall after a full GC cycle, ensure that in long-running background processes (Scheduled Events) objects are properly cleared from memory or processed in batches (Batching).</li>
      </ul>
    `
  },
  'jwt-decoder': {
    title: 'JWT Token Decoder',
    description: 'Local tool for decoding and inspecting JWT (JSON Web Tokens). Since decoding happens 100% in your browser using JavaScript, confidential data (access tokens) is not sent anywhere. Allows checking token contents, expiration date, and permissions (scopes/roles).',
    howToGet: 'Copy the JWT token from an HTTP header <code>Authorization: Bearer [token_JWT]</code> logged in Mendix or from a user session in the browser.',
    howToUse: `
      <ol>
        <li>Paste the entire JWT token (three parts separated by dots) into the text field.</li>
        <li>The tool will instantly decode the token and show:
          <br>– <strong>Header:</strong> encryption algorithm and token type.
          <br>– <strong>Payload (Claims):</strong> encoded information about the user, their roles, and permissions. Standard claims (<code>iss</code>, <code>sub</code>, <code>aud</code>, <code>exp</code>, <code>nbf</code>, <code>iat</code>, <code>jti</code>…) show an explanation on hover.
          <br>– <strong>Expiration Status:</strong> information whether the token is active, expired or not valid yet (<code>nbf</code> in the future), along with exact date &amp; time.
        </li>
        <li><strong>Verify Signature</strong> (RS256/ES256 only): paste the issuer's public key — a PEM block or a JWK/JWKS JSON — and click Verify. Without a key the signature is shown as <em>not verified</em>, never as a false "OK"; HS256 and other algorithms show an explicit "not supported" message rather than a misleading result.</li>
        <li><strong>Compare with another token:</strong> paste a second token (e.g. the same token after a refresh) to see a claim-by-claim diff, with changed values highlighted.</li>
      </ol>
    `
  },
  'saml-debugger': {
    title: 'SAML / OIDC Debugger',
    description: 'Decodes and inspects SAML Responses/Requests and OIDC id_tokens entirely in your browser. Essential for debugging Single Sign-On (SSO) integrations in Mendix (the SAML SSO and OIDC/OpenID Connect modules) where you must never paste real tokens into public online decoders.',
    howToGet: `
      <ul>
        <li><strong>SAML:</strong> In Chrome/Firefox DevTools open the <strong>Network</strong> tab, enable "Preserve log", and perform a login. Find the POST to your app's ACS endpoint (e.g. <code>/SSO/assertion</code>) and copy the <code>SAMLResponse</code> form field. For the Redirect binding, copy the <code>SAMLRequest</code>/<code>SAMLResponse</code> query parameter from the URL &mdash; URL-encoding and DEFLATE compression are handled automatically.</li>
        <li><strong>OIDC:</strong> Copy the <code>id_token</code> from the token response, or from the Mendix OIDC module logs / browser session. It is a JWT (three dot-separated parts).</li>
      </ul>
    `,
    howToUse: `
      <ol>
        <li>Choose the <strong>SAML Response / Request</strong> or <strong>OIDC id_token</strong> tab.</li>
        <li>Paste the value and click <strong>Decode</strong>.</li>
        <li><strong>SAML:</strong> Review the formatted XML on the left and the parsed summary on the right &mdash; issuer, subject (NameID), audience, the validity window (NotBefore / NotOnOrAfter with live status), attributes, and whether a signature is present.</li>
        <li><strong>OIDC:</strong> Review the decoded header and claims with inline explanations and expiry status.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>"not valid yet" / "expired":</strong> The most common SSO failure is clock skew between the IdP and the Mendix server. If NotBefore is in the future or NotOnOrAfter is in the past by a few minutes, sync the server clocks (NTP).</li>
        <li><strong>Audience mismatch:</strong> The <code>Audience</code> (SAML) or <code>aud</code> (OIDC) must match your app's Entity ID / client_id exactly. A mismatch is rejected even when everything else is valid.</li>
        <li><strong>No signature found:</strong> Mendix's SAML module requires signed assertions/responses by default. If no <code>ds:Signature</code> is present, check the IdP signing configuration.</li>
        <li><strong>Security note:</strong> This tool decodes and inspects only &mdash; it does <strong>not</strong> cryptographically verify the signature. Never trust an assertion based on decoding alone; signature validation happens in the Mendix runtime.</li>
      </ul>
    `
  },
  'hash-gen': {
    title: 'Hash Generator',
    description: 'Local generator of checksums and cryptographic hashes. Supports SHA-256, SHA-512, and SHA-1 (MD5 is deprecated and not available in browser WebCrypto). Useful for verifying file integrity, generating unique object keys, or testing authorization mechanisms in Mendix.',
    howToGet: 'Type the text string, or drag &amp; drop a file onto the input if you need to verify its integrity.',
    howToUse: `
      <ol>
        <li>Enter text in the input field, or drop a file onto it to hash the file contents.</li>
        <li>Hashes for all available cryptographic algorithms will be generated and displayed automatically below.</li>
        <li>Optionally paste an expected hash into the <strong>Compare Hash</strong> field &mdash; the tool marks the matching algorithm with <strong>MATCH</strong> / <strong>MISMATCH</strong>.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>For beginners:</strong> Hashing is a one-way street. It turns any text into a fixed-length string. If even one letter changes, the hash changes completely. Useful for verifying file integrity.</li>
        <li><strong>Security:</strong> MD5 and SHA-1 are considered broken for security purposes. Always use SHA-256 or SHA-512 for hashing sensitive data like passwords or tokens.</li>
      </ul>
    `
  },
  'regex-tester': {
    title: 'Java Regex Tester (Mendix)',
    description: 'Tool for testing the regular expressions you use in Mendix (attribute validation, <code>isMatch()</code> and <code>replaceAll()</code> in microflows). It runs the JavaScript regex engine of your browser, not the Java engine of the Mendix Runtime; most patterns behave the same, and the panel lists the differences that matter.',
    howToGet: 'Prepare a regular expression you want to test (e.g., zip code validator, tax ID) and test text.',
    howToUse: `
      <ol>
        <li>Enter the Regex pattern in the top field (e.g., <code>^\\d{2}-\\d{3}$</code> for Polish zip codes).</li>
        <li>Enter test text in the bottom field.</li>
        <li>The tool highlights the matching fragments, lists every match with its groups, and reports syntax errors as the JavaScript engine sees them.</li>
        <li><strong>Replace:</strong> tick <em>Replace matches with</em> (typing a replacement ticks it for you) to see the result of replacing every match. An empty replacement removes the matches.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Full String Match:</strong> Mendix's <code>isMatch()</code> requires the <strong>entire</strong> text to match the pattern. Enabling "Simulate isMatch()" simulates this by anchoring the pattern.</li>
        <li><strong>Multiline Testing:</strong> Because the tool has the <code>m</code> (multiline) flag enabled by default, it evaluates each line independently. This allows you to conveniently test multiple examples (one per line) simultaneously. To strictly simulate Mendix (which treats the whole multi-line text as a single string block), remove the <code>m</code> flag from the flags input.</li>
        <li><strong>Engine Differences:</strong> This tool uses the browser's JS engine. Possessive quantifiers (<code>.*+</code>) and atomic groups (<code>(?&gt;…)</code>) are reported as errors. <code>\\Q…\\E</code>, <code>\\A</code>, <code>\\z</code> and <code>\\Z</code> are <em>not</em> reported: JavaScript reads them as plain letters, so the pattern quietly matches something else. Inline flags such as <code>(?i)</code> go in the flags field. In a replacement, Java's <code>$0</code> and <code>\${name}</code> are <code>$&amp;</code> and <code>$&lt;name&gt;</code> here.</li>
        <li><strong>Pattern stopped after 2 s:</strong> the pattern backtracks without end on this input &mdash; usually a repeated group inside another repetition, such as <code>(a+)+</code>. The same pattern can hang a microflow in the Mendix Runtime, so rewrite it rather than shortening the test text.</li>
      </ul>
    `
  },
  'timestamp': {
    title: 'Timestamp & Date Converter',
    description: 'Used for quick conversion of timestamps (Unix Timestamp in seconds or milliseconds) to readable calendar dates in various time zones (UTC, user local zone) and vice-versa. Useful for analyzing raw data in the Mendix database, where dates and times are often stored as numbers (Epoch).',
    howToGet: 'Get the numeric timestamp value from the database (e.g., <code>1719878400000</code>) or copy from a system log.',
    howToUse: `
      <ol>
        <li><strong>Convert to Date:</strong> Enter the timestamp value. Up to 10 digits are read as seconds, 11 to 13 digits as milliseconds; a minus sign is a time before 1970, and four digits alone are a year. The tool will instantly calculate and display the calendar date.</li>
        <li><strong>Convert to Timestamp:</strong> Enter a date, for example <code>2024-05-20T12:00:00Z</code>, to get the corresponding Unix Epoch timestamp. The local time carries the offset that applied on that date, summer time included.</li>
      </ol>
    `
  },
  'log-anonymizer': {
    title: 'Log & Text Anonymizer',
    description: 'Anonymizes sensitive data from any arbitrary text, JSON payloads, or Mendix logs before sharing them externally.',
    howToGet: 'Simply paste your Mendix log file content or drag and drop the log file into the tool.',
    howToUse: `
      <ol>
        <li>Select the types of data you want to anonymize (UUIDs, IP addresses, Emails, Mendix IDs, MAC Addresses, Credit Cards, Auth Tokens &amp; Secrets, and optionally timestamps or all standalone numbers).</li>
        <li><strong>What &ldquo;Auth Tokens &amp; Secrets&rdquo; covers:</strong> JWTs (<code>eyJ…</code>), <code>Bearer</code>/<code>Basic</code> values, AWS access key IDs (<code>AKIA…</code>/<code>ASIA…</code>), passwords embedded in URLs (<code>scheme://user:<em>password</em>@host</code>), <code>Cookie</code>/<code>Set-Cookie</code> header values, and secrets written as <code>label = value</code> (<code>api_key</code>, <code>client_secret</code>, <code>password</code>, <code>private_key</code>, <code>aws_secret_access_key</code> and similar). In <strong>HAR files</strong> the same headers are caught too, along with the parsed cookie list and the password a login request carries in its body; the masked file is still valid JSON, so it opens in the HAR analyzer. Only the secret itself is replaced &mdash; the label, header name, URL host and user stay readable, so the log still makes sense afterwards.</li>
        <li><strong>Why the generic ones are matched by their label, not their shape:</strong> an API key has no universal format, so a shape-based rule would either miss most of them or redact half your log. The consequence is worth knowing: a secret stored under an unusual name (<code>myCorpToken=…</code>) is <em>not</em> caught by the built-in rules &mdash; add it as a custom regex or keyword.</li>
        <li>Check "Consistent Masking (Pseudonymization)" to securely map identical values to the same pseudonym across the entire log (e.g. replacing the same email with [EMAIL-1] everywhere) to maintain traceability.</li>
        <li>You can also provide custom keywords (e.g., your company name or secret project names) to be redacted wherever they stand as whole words, upper or lower case, and custom regex patterns (one per line, e.g. <code>ORD-\\d{6}</code>) for internal identifier formats the built-in rules don't know.</li>
        <li>Click Run or enable Auto-run to see the cleaned logs instantly.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Enterprise standard:</strong> Never share raw logs publicly! This tool prevents Data Loss (DLP) by scrubbing personal, authentication, and network data locally in your browser.</li>
        <li><strong>Consistent Masking:</strong> Enables tracking a user session without knowing their actual identity.</li>
        <li><strong>Custom Keywords:</strong> Use this to hide proprietary table names or module names that might reveal your business logic.</li>
        <li><strong>Not exhaustive:</strong> The pattern list above covers the most common secret formats but cannot catch every possible secret shape (e.g. custom-formatted internal tokens). Always review the anonymized output yourself before sharing it externally, and add custom keywords for anything the built-in patterns might miss.</li>
      </ul>
    `
  },
  'password-generator': {
    title: 'Password Generator',
    description: 'Generates secure, complex passwords for database accounts, API keys, or MxAdmin credentials.',
    howToGet: 'Works locally in your browser. No input data required.',
    howToUse: `
      <ol>
        <li>Adjust the password length (default is usually secure enough for most systems).</li>
        <li>Toggle options for Uppercase, Lowercase, Numbers, and Symbols depending on the target system\'s requirements.</li>
        <li>Click Generate and copy the result.</li>
      </ol>
    `,
    interpretation: `
      <ul>
        <li><strong>Mendix Cloud:</strong> When setting up a new environment, use this to generate a 32+ character password for MxAdmin.</li>
        <li><strong>Database integrations:</strong> Some legacy databases have restrictions on certain symbols. You can disable symbols if your connection string fails.</li>
      </ul>
    `
  }
};

// ============================================================
// MODAL CONTROLLER FUNCTIONS
// ============================================================

function showActiveToolHelp() {
  let toolId = typeof window.currentTool !== 'undefined' ? window.currentTool : 'home';
  if (toolId === 'home') return;

  if (toolId === 'log-viewer') {
    const activeTab = document.querySelector('#panel-log-viewer .tabs .tab.active');
    toolId = (activeTab && activeTab.dataset.helpKey) || 'log-viewer-stream';
  }

  if (toolId === 'query-intelligence') {
    const activeTab = document.querySelector('#panel-query-intelligence .tabs .tab.active');
    toolId = (activeTab && activeTab.dataset.helpKey) || 'query-intelligence-formatter';
  }

  if (toolId === 'thread-dump') {
    const activeTab = document.querySelector('#panel-thread-dump .tabs .tab.active');
    toolId = (activeTab && activeTab.dataset.helpKey) || 'thread-dump';
  }

  if (toolId === 'dev-studio') {
    const activeTab = document.querySelector('#ds-tabs .tab.active');
    toolId = (activeTab && activeTab.dataset.helpKey) || 'dev-studio';
  }

  const helpData = TOOLS_HELP[toolId];
  if (!helpData) {
    window.mtToast('Help for this module is currently under construction.', 'warning');
    return;
  }

  // Populate title
  document.getElementById('help-modal-title').textContent = 'Help: ' + helpData.title;

  // Build body HTML dynamically using premium styled blocks
  let html = '';

  // 1. Description
  html += `
    <div class="help-section">
      <div style="display:flex; align-items:center; gap:var(--sp-2); margin-bottom:var(--sp-2); font-weight:600; color:var(--accent);">
        <span style="display:flex;align-items:center;"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"></circle><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z"></path></svg></span> About this module and its purpose
      </div>
      <p style="color:var(--text-secondary); margin:0; font-size:0.85rem; line-height:1.6;">${helpData.description}</p>
    </div>
  `;

  // 2. How to get/prepare data
  if (helpData.howToGet) {
    html += `
      <div class="help-section" style="background:var(--bg-elevated); padding:var(--sp-4); border-radius:var(--r-md); border:1px solid var(--border);">
        <div style="display:flex; align-items:center; gap:var(--sp-2); margin-bottom:var(--sp-2); font-weight:600; color:var(--info);">
          <span style="display:flex;align-items:center;"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"></path></svg></span> How to obtain / prepare input data
        </div>
        <div style="color:var(--text-secondary); margin:0; font-size:0.85rem; line-height:1.6;">${helpData.howToGet}</div>
      </div>
    `;
  }

  // 3. How to use
  if (helpData.howToUse) {
    html += `
      <div class="help-section">
        <div style="display:flex; align-items:center; gap:var(--sp-2); margin-bottom:var(--sp-2); font-weight:600; color:var(--success);">
          <span style="display:flex;align-items:center;"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"></polygon></svg></span> Step-by-step instructions
        </div>
        <div style="color:var(--text-secondary); margin:0; font-size:0.85rem; line-height:1.6;">${helpData.howToUse}</div>
      </div>
    `;
  }

  // 4. Interpretation (if exists)
  if (helpData.interpretation) {
    html += `
      <div class="help-section" style="background:color-mix(in srgb, var(--warning) 8%, transparent); padding:var(--sp-4); border-radius:var(--r-md); border:1px solid color-mix(in srgb, var(--warning) 30%, transparent);">
        <div style="display:flex; align-items:center; gap:var(--sp-2); margin-bottom:var(--sp-2); font-weight:600; color:var(--warning);">
          <span style="display:flex;align-items:center;"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="20" x2="18" y2="10"></line><line x1="12" y1="20" x2="12" y2="4"></line><line x1="6" y1="20" x2="6" y2="14"></line></svg></span> Result interpretation and developer tips
        </div>
        <div style="color:var(--text-secondary); margin:0; font-size:0.85rem; line-height:1.6;">${helpData.interpretation}</div>
      </div>
    `;
  }

  document.getElementById('help-modal-body').innerHTML = html;

  // Open modal
  const overlay = document.getElementById('help-modal');
  if (overlay) overlay.classList.add('active');
}

function closeHelpModal() {
  const overlay = document.getElementById('help-modal');
  if (overlay) overlay.classList.remove('active');
}

// Add Escape key handler
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeHelpModal();
  }
});


window.showActiveToolHelp = showActiveToolHelp;
window.closeHelpModal = closeHelpModal;
export function init() {}
