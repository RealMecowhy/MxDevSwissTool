// JVM HEALTH ANALYZER (Thread Dump + GC & Memory tabs)
// ============================================================
// Extracted from misc-mendix.js (Fala 7.4) — purely mechanical, no behavior
// change. GC & Memory tab logic itself lives in memory-inspector.js
// (window.miAnalyze); this file owns the tab switch and Thread Dump analysis.

function jvmSetTab(tab, el) {
  const panel = document.getElementById('panel-thread-dump');
  if (!panel) return;
  panel.querySelectorAll('.tabs .tab').forEach(t => { t.classList.remove('active'); t.setAttribute('aria-selected', 'false'); });
  if (el) { el.classList.add('active'); el.setAttribute('aria-selected', 'true'); }
  document.getElementById('jvm-tab-threads').style.display = tab === 'threads' ? 'block' : 'none';
  document.getElementById('jvm-tab-memory').style.display = tab === 'memory' ? 'flex' : 'none';
  const btn = document.getElementById('jvm-analyze-btn');
  if (btn) btn.textContent = tab === 'memory' ? 'Analyze Memory Data' : 'Analyze Thread Dump';
}

function jvmAnalyzeActive() {
  const memTab = document.getElementById('jvm-tab-memory');
  if (memTab && memTab.style.display !== 'none') {
    if (window.miAnalyze) window.miAnalyze();
  } else {
    analyzeThreadDump();
  }
}

// Pure: parses a thread dump (m2ee JSON or plain jstack text) into
// {blocked, waiting, runnable, all}. Extracted from analyzeThreadDump so the
// same parsing can drive dump comparison (12.7) without a second copy of this
// logic. `all` captures every thread regardless of state classification —
// blocked/waiting/runnable already silently drop anything that doesn't match
// BLOCKED/WAITING/RUNNABLE (e.g. TIMED_WAITING is real and common), which is
// unchanged pre-existing behavior; `all` exists so comparison doesn't inherit
// that gap for a feature that specifically needs every thread's state.
function jvmParseThreadDump(input) {
  let blocked = [], waiting = [], runnable = [], all = [];
  let currentThread = null, currentTrace = [];

  let m2eeJsonStr = null;
  const marker = "Current JVM Thread Stacktraces:";
  const markerIdx = input.indexOf(marker);

  if (markerIdx !== -1) {
    const bracketIdx = input.indexOf('{', markerIdx);
    if (bracketIdx !== -1) {
      const lastBracketIdx = input.lastIndexOf('}');
      if (lastBracketIdx > bracketIdx) {
         m2eeJsonStr = input.substring(bracketIdx, lastBracketIdx + 1);
      }
    }
  } else if (input.trim().startsWith('{')) {
    const trimmed = input.trim();
    const lastBracketIdx = trimmed.lastIndexOf('}');
    if (lastBracketIdx !== -1) {
       m2eeJsonStr = trimmed.substring(0, lastBracketIdx + 1);
    }
  }

  let parsedAsJson = false;
  if (m2eeJsonStr) {
    try {
      let jsonObj = JSON.parse(m2eeJsonStr);
      // Any other JSON is no thread dump: this one holds lists of stack frames.
      if (!Object.values(jsonObj).some(v => Array.isArray(v) && v.some(l => /^\s*(at\s|-\s|[\w$.\/<>@-]+\([^()]*\)\s*$)/.test(l)))) jsonObj = {};
      for (let threadName in jsonObj) {
        let traceArray = jsonObj[threadName];
        let traceStr = traceArray.join('\n');
        let thread = { name: `"${threadName}"`, trace: traceStr, state: 'UNKNOWN' };

        // Infer state for m2ee dumps
        if (traceStr.includes('waiting to lock') || traceStr.includes('java.lang.Thread.State: BLOCKED')) {
          thread.state = 'BLOCKED';
          blocked.push(thread);
        } else if (traceStr.includes('Unsafe.park') || traceStr.includes('Object.wait') || traceStr.includes('waiting on condition') || traceStr.includes('EPoll.wait')) {
          thread.state = 'WAITING';
          waiting.push(thread);
        } else {
          thread.state = 'RUNNABLE';
          runnable.push(thread);
        }
        all.push(thread);
      }
      parsedAsJson = true;
    } catch (e) {
      console.error("Failed to parse JSON thread dump", e);
    }
  }

  if (!parsedAsJson) {
    const lines = input.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith('"')) {
        if (currentThread) {
          currentThread.trace = currentTrace.join('\n');
          if (currentThread.state.includes('BLOCKED')) blocked.push(currentThread);
          else if (currentThread.state.includes('WAITING')) waiting.push(currentThread);
          else if (currentThread.state.includes('RUNNABLE')) runnable.push(currentThread);
          all.push(currentThread);
        }
        currentThread = { name: line, state: 'UNKNOWN', trace: '' };
        currentTrace = [];
      } else if (line.includes('java.lang.Thread.State:')) {
        if (currentThread) currentThread.state = line.trim();
      } else if (line.trim().startsWith('at ') || line.trim().startsWith('- ')) {
        currentTrace.push(line);
      }
    }
    if (currentThread) {
      currentThread.trace = currentTrace.join('\n');
      if (currentThread.state.includes('BLOCKED')) blocked.push(currentThread);
      else if (currentThread.state.includes('WAITING')) waiting.push(currentThread);
      else if (currentThread.state.includes('RUNNABLE')) runnable.push(currentThread);
      all.push(currentThread);
    }
  }

  return { blocked, waiting, runnable, all };
}

// Pure. False for a text that is no thread dump: a CSV row can start with a quote
// too, but no thread in it has a state.
function jvmHasThreads(parsed) { return parsed.all.some(t => t.state !== 'UNKNOWN'); }

// ── Group by lock (12.7) — every blocked thread bucketed by the lock id it's
// waiting on, not just the subset already paired into a deadlock cycle below.
// A lock held briefly by a RUNNABLE thread (no deadlock, real contention) is
// invisible in the deadlock list but shows up here as a >1-waiter group.
function jvmGroupByLock(blocked) {
  const groups = new Map();
  blocked.forEach(t => {
    const m = t.trace.match(/waiting to lock <([0-9a-fx]+)>/);
    if (!m) return;
    const lockId = m[1];
    if (!groups.has(lockId)) groups.set(lockId, { lockId, waiters: [] });
    groups.get(lockId).waiters.push(t.name.split('"')[1] || t.name);
  });
  return Array.from(groups.values()).sort((a, b) => b.waiters.length - a.waiters.length);
}

// ── Thread dump comparison (12.7) — state changes between two dumps of the
// SAME running JVM, matched by thread name (the one stable identifier jstack/
// m2ee dumps share across snapshots; thread IDs aren't printed in m2ee dumps).
function jvmThreadKey(name) {
  const m = String(name).match(/^"([^"]*)"/);
  return m ? m[1] : String(name);
}

function jvmCompareDumps(textA, textB) {
  const a = jvmParseThreadDump(textA);
  const b = jvmParseThreadDump(textB);
  const mapA = new Map(a.all.map(t => [jvmThreadKey(t.name), t.state]));
  const mapB = new Map(b.all.map(t => [jvmThreadKey(t.name), t.state]));
  const changes = [];
  mapB.forEach((stateB, name) => {
    const stateA = mapA.get(name);
    if (stateA === undefined) changes.push({ name, from: '(new thread)', to: stateB });
    else if (stateA !== stateB) changes.push({ name, from: stateA, to: stateB });
  });
  mapA.forEach((stateA, name) => {
    if (!mapB.has(name)) changes.push({ name, from: stateA, to: '(thread gone)' });
  });
  return changes;
}

// Pure. Who waits for a lock that another blocked or waiting thread holds, split in two:
//   cycles — the waits close into a circle (A waits for B, B for A). That is a deadlock,
//            also in a dump without the JVM's own "Found N deadlock" line: the m2ee JSON
//            dump has none, and a paste may be cut off before it.
//   chains — every other such wait. Its holder may still move on.
function jvmFindLockLinks(blocked, waiting) {
  const stuck = [...blocked, ...waiting.filter(t => t.trace.includes('waiting to lock'))];
  const nameOf = t => t.name.split('"')[1] || t.name;
  const linkOf = new Map(); // waiting thread → its one link
  stuck.forEach(t => {
    const lockMatch = t.trace.match(/waiting to lock <([0-9a-fx]+)>/);
    const holder = lockMatch && stuck.find(other => other !== t && other.trace.includes('locked <' + lockMatch[1] + '>'));
    if (holder) linkOf.set(t, { waiter: nameOf(t), holder: nameOf(holder), lock: lockMatch[1], next: holder });
  });
  const cycles = [], inCycle = new Set();
  linkOf.forEach((_, start) => {
    const path = [];
    let t = start;
    while (linkOf.has(t) && !inCycle.has(t) && !path.includes(t)) { path.push(t); t = linkOf.get(t).next; }
    if (!path.includes(t)) return;
    const members = path.slice(path.indexOf(t));
    members.forEach(m => inCycle.add(m));
    cycles.push(members.map(m => linkOf.get(m)));
  });
  return { cycles: cycles, chains: Array.from(linkOf).filter(e => !inCycle.has(e[0])).map(e => e[1]) };
}
window.jvmFindLockLinks = jvmFindLockLinks;

function analyzeThreadDump() {
  const input = document.getElementById('thread-dump-input').value;
  const res = document.getElementById('thread-dump-result');
  if (!input.trim()) {
    res.style.display = 'none';
    return;
  }

  const parsed = jvmParseThreadDump(input);
  const blocked = parsed.blocked, waiting = parsed.waiting, runnable = parsed.runnable;

  const locks = jvmFindLockLinks(blocked, waiting);
  // The JVM's own report also covers java.util.concurrent locks, which leave no
  // "waiting to lock" line for the check above.
  const jvmReported = input.match(/Found (\d+) deadlock/);
  const deadlockCount = Math.max(jvmReported ? parseInt(jvmReported[1], 10) : 0, locks.cycles.length);

  // Stash a lightweight summary for the Incident Report. A thread dump is a
  // point-in-time snapshot (no time window), so the report includes it only when
  // one has actually been analyzed here (data-driven rule).
  window._jvmLastSummary = {
    blocked: blocked.length, waiting: waiting.length, runnable: runnable.length,
    total: blocked.length + waiting.length + runnable.length, deadlocks: deadlockCount,
    lockChains: locks.chains.length,
    blockedThreads: blocked.slice(0, 25).map(function (t) { return (t.name.split('"')[1] || t.name); })
  };

  if (!jvmHasThreads(parsed) && !deadlockCount) {
    res.innerHTML = '<div class="notice notice-warning"><strong>No threads found.</strong> This text does not look like a thread dump: expected the output of <code>jstack</code> or of <code>show_all_thread_stack_traces</code>.</div>';
    res.style.display = 'block';
    return;
  }

  let html = `<div style="display:flex;gap:var(--sp-4);margin-bottom:var(--sp-3)">
    <div class="card" style="flex:1;border-color:var(--danger)"><div class="card-body"><h3 style="color:var(--danger);margin:0">${blocked.length}</h3><div style="font-size:0.8rem">BLOCKED</div></div></div>
    <div class="card" style="flex:1;border-color:var(--warning)"><div class="card-body"><h3 style="color:var(--warning);margin:0">${waiting.length}</h3><div style="font-size:0.8rem">WAITING</div></div></div>
    <div class="card" style="flex:1;border-color:var(--success)"><div class="card-body"><h3 style="color:var(--success);margin:0">${runnable.length}</h3><div style="font-size:0.8rem">RUNNABLE</div></div></div>
  </div>`;

  html += `<div class="card" style="margin-bottom:var(--sp-4); border-left: 4px solid ${blocked.length > 0 || deadlockCount > 0 ? 'var(--danger)' : 'var(--success)'};">
    <div class="card-body">
      <h4 style="margin-top:0; margin-bottom:var(--sp-2)">Analysis Insight</h4>
      <p style="margin:0; font-size:0.9rem; color:var(--text-secondary); line-height:1.5;">`;

  if (blocked.length === 0 && deadlockCount > 0) {
    html += `<strong style="color:var(--danger)">Deadlock.</strong> No thread is in the BLOCKED state, but the threads of the deadlock above cannot go on.`;
  } else if (blocked.length === 0) {
    html += `<strong style="color:var(--success)">System looks healthy.</strong> No blocked threads were detected. <br/>
    &bull; <strong>${runnable.length} RUNNABLE</strong> threads were actively processing work (e.g. handling requests, running microflows).<br/>
    &bull; <strong>${waiting.length} WAITING</strong> threads are idle in thread pools (e.g. database connections, web server) waiting for new tasks. This high number is completely normal.`;
  } else {
    html += `<strong style="color:var(--danger)">Warning: ${blocked.length} blocked threads detected!</strong> This might indicate a severe performance bottleneck.<br/>
    Check the "Blocked Threads" list below. These threads are stuck waiting indefinitely for a resource (like a database lock or an external API response) held by another process.`;
  }
  html += `</p></div></div>`;

  if (locks.chains.length > 0) {
    html += `<div class="notice notice-warning" style="margin-bottom:var(--sp-3)"><strong>⚠️ ${locks.chains.length} lock chain(s)</strong>: a thread waits for a lock held by a thread that is itself blocked or waiting. These waits do not close into a circle, so this is a lead and not a deadlock: look at what the thread at the end of the chain is doing.<ul style="margin-top:4px;padding-left:1.2em">`;
    locks.chains.forEach(d => { html += `<li><code>${escHtml(d.waiter)}</code> waiting for lock held by <code>${escHtml(d.holder)}</code> (lock: ${d.lock})</li>`; });
    html += '</ul></div>';
  }

  if (blocked.length > 0) {
    html += `<h4 style="color:var(--danger);margin-bottom:var(--sp-2)">Blocked Threads</h4>`;
    blocked.forEach(t => {
      html += `<div style="background:var(--bg-elevated);border:1px solid var(--danger-subtle);padding:var(--sp-2);border-radius:var(--r-md);margin-bottom:var(--sp-2);font-family:var(--font-mono);font-size:0.8rem">
        <div style="color:var(--text-primary);font-weight:600">${escHtml(t.name)}</div>
        <div style="color:var(--danger);margin-bottom:var(--sp-1)">${escHtml(t.state)}</div>
        <div style="color:var(--text-muted);white-space:pre-wrap">${escHtml(t.trace)}</div>
      </div>`;
    });
  }

  const lockGroups = jvmGroupByLock(blocked).filter(g => g.waiters.length > 1);
  if (lockGroups.length) {
    html += `<h4 style="margin-top:var(--sp-4);margin-bottom:var(--sp-2)">Lock Contention (grouped)</h4>`;
    lockGroups.forEach(g => {
      html += `<div style="background:var(--bg-elevated);border:1px solid var(--warning-subtle);padding:var(--sp-2);border-radius:var(--r-md);margin-bottom:var(--sp-2);font-size:0.82rem">
        <strong>${g.waiters.length} threads</strong> waiting on lock <code>${escHtml(g.lockId)}</code>:
        <div style="font-family:var(--font-mono);color:var(--text-muted);margin-top:4px">${g.waiters.map(escHtml).join('<br>')}</div>
      </div>`;
    });
  }

  if (deadlockCount > 0) {
    const cycleList = locks.cycles.map(c => '<li>' + c.concat(c[0]).map(d => `<code>${escHtml(d.waiter)}</code>`).join(' → ') + '</li>').join('');
    html = `<div class="notice notice-error" style="margin-bottom:var(--sp-3)"><strong>⚠️ ${deadlockCount} deadlock(s) in this thread dump.</strong> ` +
      (cycleList ? `Each thread waits for a lock the next one holds, so none of them can go on.<ul style="margin-top:4px;padding-left:1.2em">${cycleList}</ul>`
        : 'The JVM reports it at the end of the dump, with the threads and locks involved.') + '</div>' + html;
  }

  res.innerHTML = html;
  res.style.display = 'block';
}

// ── Compare button wiring (12.7) ────────────────────────────────────────────
function jvmCompareDumpsClick() {
  const a = document.getElementById('thread-dump-input').value;
  const b = document.getElementById('thread-dump-compare-input').value;
  const out = document.getElementById('thread-dump-compare-result');
  if (!a.trim() || !b.trim()) {
    out.innerHTML = '<div class="notice notice-warning">Paste both dumps — the main dump above (as "before") and the second dump below (as "after").</div>';
    out.style.display = 'block';
    return;
  }
  if (![a, b].every(t => jvmHasThreads(jvmParseThreadDump(t)))) {
    out.innerHTML = '<div class="notice notice-warning">No threads found in at least one of the two texts, so there is nothing to compare.</div>';
    out.style.display = 'block';
    return;
  }
  const changes = jvmCompareDumps(a, b);
  if (!changes.length) {
    out.innerHTML = '<div class="notice notice-success">No thread state changes between the two dumps.</div>';
    out.style.display = 'block';
    return;
  }
  let html = `<div style="font-size:0.75rem;font-weight:700;text-transform:uppercase;color:var(--text-muted);margin-bottom:var(--sp-2)">${changes.length} thread(s) changed state</div>`;
  html += '<table class="jwt-claim-table" style="width:100%"><tr><th style="text-align:left">Thread</th><th style="text-align:left">Before</th><th style="text-align:left">After</th></tr>';
  changes.forEach(c => {
    const toColor = /BLOCKED/.test(c.to) ? 'var(--danger)' : /gone/.test(c.to) ? 'var(--text-muted)' : 'var(--text)';
    html += `<tr><td style="font-family:var(--font-mono)">${escHtml(c.name)}</td><td style="font-family:var(--font-mono);color:var(--text-muted)">${escHtml(c.from)}</td><td style="font-family:var(--font-mono);color:${toColor}">${escHtml(c.to)}</td></tr>`;
  });
  html += '</table>';
  out.innerHTML = html;
  out.style.display = 'block';
}

// ============================================================


// --- AUTO-GENERATED ESM EXPORTS ---
window.jvmSetTab = jvmSetTab;
window.jvmAnalyzeActive = jvmAnalyzeActive;
window.analyzeThreadDump = analyzeThreadDump;
window.jvmCompareDumpsClick = jvmCompareDumpsClick;

// Exposed for scripts/parser-test.js (pure functions, no DOM).
window.jvmParseThreadDump = jvmParseThreadDump;
window.jvmHasThreads = jvmHasThreads;
window.jvmGroupByLock = jvmGroupByLock;
window.jvmCompareDumps = jvmCompareDumps;
// Incident Report source: the last analyzed thread dump. Point-in-time, so the
// fromMs/toMs window is accepted for a uniform signature but not applied. Returns
// null until a dump has been analyzed in the JVM Health tool (data-driven rule).
window.jvmReportSection = function() {
  const s = window._jvmLastSummary;
  if (!s || !s.total) return null;
  const rows = [
    ['BLOCKED', s.blocked], ['WAITING', s.waiting], ['RUNNABLE', s.runnable],
    ['Total threads', s.total], ['Deadlocks detected', s.deadlocks],
    ['Lock chains (waiting on a blocked or waiting holder)', s.lockChains]
  ];
  if (s.blockedThreads && s.blockedThreads.length) {
    rows.push(['Blocked threads', s.blockedThreads.join(', ') + (s.blocked > s.blockedThreads.length ? ', …' : '')]);
  }
  return {
    id: 'thread-dump', title: 'JVM Health — thread dump summary',
    subtitle: 'Point-in-time snapshot (not time-filtered) · ' + s.blocked + ' blocked, ' + s.waiting + ' waiting, ' + s.runnable + ' runnable',
    columns: ['Metric', 'Value'], rows: rows, total: s.total, firstMs: null, lastMs: null
  };
};

export function init() {
  const tdInput = document.getElementById('thread-dump-input');
  if (tdInput) {
    tdInput.addEventListener('dragover', (e) => {
      e.preventDefault();
      tdInput.style.borderColor = 'var(--accent)';
    });
    tdInput.addEventListener('dragleave', (e) => {
      e.preventDefault();
      tdInput.style.borderColor = '';
    });
    tdInput.addEventListener('drop', (e) => {
      e.preventDefault();
      tdInput.style.borderColor = '';
      if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
        const file = e.dataTransfer.files[0];
        const reader = new FileReader();
        reader.onload = (event) => {
          tdInput.value = event.target.result;
          analyzeThreadDump();
        };
        reader.readAsText(file);
      }
    });
  }
}
