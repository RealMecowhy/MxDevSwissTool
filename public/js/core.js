
// ============================================================
// TOOL REGISTRY
// ============================================================
function showLoader(text, percentage) {
  const el = document.getElementById('global-loader');
  if(el) {
    document.getElementById('global-loader-text').textContent = text || 'Processing...';
    el.style.display = 'flex';
    const track = el.querySelector('.universal-progress-track');
    const bar = document.getElementById('global-loader-bar');
    if (percentage !== undefined && track && bar) {
      track.style.display = 'block';
      bar.style.width = percentage + '%';
      track.setAttribute('aria-valuenow', Math.round(percentage));
      if (percentage >= 100) setTimeout(() => track.style.display = 'none', 500);
    } else if (track) {
      track.style.display = 'none';
      if (bar) bar.style.width = '0%';
    }
  }
}
function hideLoader() {
  const el = document.getElementById('global-loader');
  if(el) el.style.display = 'none';
}

const TOOLS = [

  {id:'home',         label:'Home',                       desc:'All tools overview',                                                              color:'var(--accent)',   icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>', section:''},
  {id:'log-viewer',   label:'Mendix Log Viewer',           desc:'Browse, filter and search Mendix log files with time-range filtering',            color:'var(--info)',     icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>', section:'Diagnostics & Logs'},
  {id:'log-query-extractor', label:'Log Query Extractor',  desc:'Extract, parse and correlate executed SQL queries and XPath from Mendix TRACE logs', color:'#3498db', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/><path d="M3 12h18"/><path d="M3 19h18"/></svg>', section:'Diagnostics & Logs'},
  {id:'microflow-tracer', label:'Microflow Tracer',  desc:'Rebuild microflow executions, activity timelines and call trees from MicroflowEngine DEBUG/TRACE logs', color:'#9b59b6', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="6" y1="3" x2="6" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/></svg>', section:'Diagnostics & Logs'},
  {id:'ws-rest-extractor', label:'REST & WS Extractor',  desc:'Pair REST and SOAP requests with their responses from TRACE logs — headers, payloads, timings and the calling microflow', color:'#16a085', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>', section:'Diagnostics & Logs'},
  {id:'error-decoder', label:'Mendix Error Decoder',  desc:'Decode the mechanism behind a Mendix, Java or PostgreSQL error — what happened, typical causes and how to check which one applies', color:'#e84118', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="11.5"/><line x1="11" y1="14" x2="11.01" y2="14"/></svg>', section:'Diagnostics & Logs'},
  {id:'log-anonymizer', label:'Log & Text Anonymizer',             desc:'Anonymize sensitive data (emails, IPs, UUIDs, custom keywords) from arbitrary text and logs', color:'#e74c3c', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>', section:'Diagnostics & Logs'},
  {id:'nginx-log',    label:'Nginx Log Analyzer',          desc:'Analyze Nginx access logs to find top IPs, URLs, errors, and fetch GeoIP',       color:'#2ea043',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>', section:'Diagnostics & Logs'},
  {id:'telemetry-monitor', label:'Metrics & Telemetry',     desc:'Visualize Mendix Prometheus metrics and explore OpenTelemetry traces/logs locally or from cloud endpoints', color:'#ff9f43', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>', section:'Diagnostics & Logs'},
  {id:'har-analyzer', label:'Client Traffic (HAR)',         desc:'Decode a browser HAR into named Mendix operations to spot client-side N+1 and chatty microflows', color:'#3498db', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><rect x="7" y="12" width="3" height="6"/><rect x="12" y="8" width="3" height="10"/><rect x="17" y="5" width="3" height="13"/></svg>', section:'Diagnostics & Logs'},
  {id:'http-status',  label:'HTTP Status Codes',           desc:'Reference for HTTP status codes with Mendix context',                            color:'var(--info)',     icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>', section:'Diagnostics & Logs'},
  {id:'thread-dump',  label:'JVM Health Analyzer',   desc:'Thread dumps, GC logs and heap histograms — find blocked threads and memory leaks',         color:'var(--danger)',   icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>', section:'Diagnostics & Logs'},
  {id:'incident-report', label:'Incident Report',   desc:'Combine the data loaded across the diagnostics tools into one self-contained HTML report for a time window', color:'#6c5ce7', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/></svg>', section:'Diagnostics & Logs'},
  {id:'json-formatter',label:'JSON Formatter',             desc:'Format, validate and explore JSON with interactive tree view',                    color:'var(--success)',  icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/></svg>',          section:'Data & Format'},
  {id:'api-economics', label:'API Economics',              desc:'Analyze JSON payloads to optimize size and identify redundant fields',          color:'#2ecc71',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="12" y1="1" x2="12" y2="23"></line><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"></path></svg>', section:'Data & Format'},
  {id:'xml-formatter', label:'XML Formatter',              desc:'Format, validate and explore XML with interactive tree view',                     color:'var(--info)',     icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><path d="M8 13l3 3-3 3M16 19h-4"/></svg>',    section:'Data & Format'},
  {id:'char-sanitizer',label:'XML & Text Sanitizer',       desc:'Detect and fix hidden control characters, zero-width spaces, invalid XML tokens, and Mojibake', color:'#e67e22', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>', section:'Data & Format'},
  {id:'sql-formatter', label:'SQL Formatter',              desc:'Format and syntax-highlight SQL queries from Mendix ORM',                        color:'#7c85f3',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M21 12c0 1.66-4 3-9 3s-9-1.34-9-3"/><path d="M3 5v14c0 1.66 4 3 9 3s9-1.34 9-3V5"/></svg>', section:'Data & Format'},
  {id:'microflow-expression',label:'Microflow Expression Formatter', desc:'Pretty-print if/then/else and math expressions from the Mendix Expression editor', color:'#5c9ded', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 18l6-12M6 9h4M6 15h4M17 9l2 2-2 2M17 15l2-2-2-2" stroke-linecap="round" stroke-linejoin="round"/></svg>', section:'Data & Format'},
  {id:'text-diff',     label:'Text Diff',                  desc:'Compare two text blocks with highlighted differences',                           color:'var(--success)',  icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="8" y1="6" x2="21" y2="6"/><line x1="8" y1="12" x2="21" y2="12"/><line x1="8" y1="18" x2="21" y2="18"/><line x1="3" y1="6" x2="3.01" y2="6"/><line x1="3" y1="12" x2="3.01" y2="12"/><line x1="3" y1="18" x2="3.01" y2="18"/></svg>',        section:'Data & Format'},
  {id:'encoder',       label:'Base64 / URL Encoder',       desc:'Encode and decode Base64, URL, and HTML entities',                              color:'#2ecc71',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="3" width="20" height="14" rx="2"/><line x1="8" y1="21" x2="16" y2="21"/><line x1="12" y1="17" x2="12" y2="21"/></svg>',        section:'Data & Format'},
  {id:'md-preview',    label:'Markdown & Table Generator', desc:'Write and preview Markdown documentation and generate markdown tables',          color:'#95a5a6',            icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',            section:'Data & Format'},
  {id:'xpath-builder', label:'XPath Formatter',  desc:'Format and lint XPath queries, flagging index-blocking patterns',                color:'var(--accent)',   icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>',        section:'Data & Format'},
  {id:'query-intelligence', label:'Query Intelligence Suite', desc:'Consolidated OQL/SQL Analyzer, Visualizer, Index Advisor & N+1 Detector',        color:'#3498db',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 3v18h18"/><path d="M18.7 8l-5.1 5.2-2.8-2.7L7 14.3"/></svg>', section:'Mendix Platform'},
  {id:'odata-builder', label:'OData Builder',              desc:'Build OData queries for Published OData Services',                              color:'#2ecc71',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',        section:'Mendix Platform'},

  {id:'architecture',  label:'Domain Model & Architecture',desc:'Generate Class Diagrams (Mermaid) from JSON or pseudocode',                     color:'#5cb85c',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2" ry="2"></rect><line x1="3" y1="9" x2="21" y2="9"></line><line x1="9" y1="21" x2="9" y2="9"></line></svg>', section:'Mendix Platform'},
  {id:'dev-studio',    label:'Developer Studio',           desc:'Connect and sync with local Mendix Studio Pro',                                 color:'#7f8c8d',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path><polyline points="14 2 14 8 20 8"></polyline><line x1="16" y1="13" x2="8" y2="13"></line><line x1="16" y1="17" x2="8" y2="17"></line><polyline points="10 9 9 9 8 9"></polyline></svg>', section:'Mendix Platform'},
  
  {id:'perf-lab',      label:'REST Load Tester',           desc:'Load-test endpoints with a live thread slider and latency tracking',                 color:'#e84393',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline></svg>',        section:'Performance & Testing'},

  {id:'mock-server',   label:'Mock Server & Chaos',         desc:'Simulate API endpoints with custom latency and chaos engineering',              color:'#e67e22',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"></path><polyline points="3.27 6.96 12 12.01 20.73 6.96"></polyline><line x1="12" y1="22.08" x2="12" y2="12"></line></svg>', section:'Performance & Testing'},

  {id:'data-factory',  label:'Data Factory',               desc:'High-Volume Mock Data Generator for performance testing and mock servers',      color:'#f39c12',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 20h16"/><path d="M18 20V6l-4 2V6l-4 2V6l-4 2v12"/><path d="M4 20v-6h4"/><path d="M4 14v-3a1 1 0 0 1 1-1h3"/></svg>', section:'Data & Format'},

  {id:'xlsx-converter',label:'Excel Converter',            desc:'Convert an .xlsx workbook — or one selected sheet — to JSON or CSV, entirely in the browser', color:'#217346', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><line x1="3" y1="9" x2="21" y2="9"/><line x1="9" y1="9" x2="9" y2="21"/></svg>', section:'Data & Format'},

  {id:'jwt-decoder',   label:'JWT Decoder',                desc:'Decode JWT tokens locally \u2013 private, nothing sent externally',             color:'#c792ea',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>', section:'Security & Tokens'},
  {id:'saml-debugger', label:'SAML / OIDC Debugger',       desc:'Decode SAML responses and OIDC id_tokens \u2013 inspect assertions, claims and validity locally', color:'#9b59b6', icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M9 12l2 2 4-4"/><path d="M12 3l7 4v5c0 4.5-3 8-7 9-4-1-7-4.5-7-9V7z"/></svg>', section:'Security & Tokens'},
  {id:'hash-gen',      label:'Hash Generator',             desc:'Generate SHA-256, SHA-512, SHA-1 hashes in-browser',                           color:'#a29bfe',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="4" y1="9" x2="20" y2="9"/><line x1="4" y1="15" x2="20" y2="15"/><line x1="10" y1="3" x2="8" y2="21"/><line x1="16" y1="3" x2="14" y2="21"/></svg>',             section:'Security & Tokens'},
  {id:'password-generator',label:'Password Generator',    desc:'Generate strong random passwords with customizable parameters',                  color:'#e17055',         icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>', section:'Security & Tokens'},
  {id:'regex-tester',  label:'Java Regex Tester (Mendix)', desc:'Test regular expressions for Mendix, with the differences from Java spelled out',                 color:'var(--warning)',  icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>',            section:'Utilities'},
  {id:'timestamp',     label:'Timestamp Converter',        desc:'Convert epoch, ISO 8601 and dates across timezones',                            color:'var(--accent)',   icon:'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',        section:'Utilities'},

];

let currentTool = 'home';
window.currentTool = currentTool;

// ============================================================
// FAVORITES STATE & HELPERS
// ============================================================
let favoriteTools = [];
try {
  const stored = localStorage.getItem('mt-favorites');
  if (stored) favoriteTools = JSON.parse(stored);
  if (!Array.isArray(favoriteTools)) favoriteTools = [];
} catch (e) {
  console.error("Error loading favorites", e);
}

function isFavorite(toolId) {
  return favoriteTools.includes(toolId);
}

function toggleFavorite(toolId) {
  const idx = favoriteTools.indexOf(toolId);
  if (idx > -1) {
    favoriteTools.splice(idx, 1);
  } else {
    favoriteTools.push(toolId);
  }
  try {
    localStorage.setItem('mt-favorites', JSON.stringify(favoriteTools));
  } catch (e) {}
  
  updateFavoritesUI(toolId);
}

function updateSidebarFavorites() {
  document.querySelectorAll('.nav-item').forEach(item => {
    const toolId = item.getAttribute('data-tool');
    if (!toolId || toolId === 'home') return;
    
    let star = item.querySelector('.sidebar-fav-star');
    const active = isFavorite(toolId);
    
    if (active) {
      if (!star) {
        star = document.createElement('span');
        star.className = 'sidebar-fav-star';
        star.innerHTML = '★';
        star.title = 'Favorite';
        star.setAttribute('aria-hidden', 'true');
        const badge = item.querySelector('.nav-badge');
        if (badge) {
          item.insertBefore(star, badge);
        } else {
          item.appendChild(star);
        }
      }
    } else {
      if (star) {
        star.remove();
      }
    }
  });
}

function updateFavoritesUI(toolId) {
  // Update header star button if active
  if (currentTool === toolId) {
    const btn = document.getElementById('header-fav-btn');
    if (btn) {
      const active = isFavorite(toolId);
      btn.classList.toggle('active', active);
      btn.innerHTML = active ? '★' : '☆';
      btn.title = active ? 'Remove from favorites' : 'Add to favorites';
      btn.setAttribute('aria-label', btn.title);
    }
  }

  // Update sidebar
  updateSidebarFavorites();

  // Update home grid
  buildHomeGrid();
}

// ============================================================
// NAVIGATION
// ============================================================
async function navigate(toolId, navEl, initialTab) {
  // Guard: a stale mt-last-tool may reference a removed/merged panel
  if (toolId !== 'home' && !document.getElementById('panel-' + toolId)) {
    toolId = 'home';
    navEl = null;
  }
  // Any manual navigation invalidates a pending cross-tool "← Back" chip;
  // navigateWithReturn() suppresses this for the jump it initiates itself.
  if (!returnChipKeep) hideReturnChip();
  document.querySelectorAll('.tool-panel').forEach(p => p.classList.remove('active'));
  const panel = document.getElementById('panel-' + toolId);
  if (panel) panel.classList.add('active');
  document.querySelectorAll('.nav-item').forEach(n => { n.classList.remove('active'); n.removeAttribute('aria-current'); });
  if (navEl) { navEl.classList.add('active'); navEl.setAttribute('aria-current', 'page'); }
  else { const el = document.querySelector('.nav-item[data-tool="'+toolId+'"]'); if (el) { el.classList.add('active'); el.setAttribute('aria-current', 'page'); } }
  const tool = TOOLS.find(t => t.id === toolId) || {label: toolId, section: ''};
  // The topbar is the single source of tool identity: icon, name and description all come
  // from the registry, so panels carry no header of their own.
  const iconEl = document.getElementById('topbar-icon');
  if (iconEl) {
    iconEl.innerHTML = tool.icon || '';
    iconEl.style.color = tool.color || 'var(--accent)';
  }
  document.getElementById('topbar-title').textContent = tool.label;
  // The browser tab and history carry the tool too, and a screen reader hears the switch.
  document.title = (toolId === 'home') ? 'MxDev Swiss Tool — Developer Toolkit' : tool.label + ' — MxDev Swiss Tool';
  document.getElementById('topbar-subtitle').textContent = (toolId === 'home') ? 'MxDev Swiss Tool v1.80.0' : (tool.desc || '');
  const previousTool = currentTool;
  currentTool = toolId;
  window.currentTool = currentTool;
  
  // Cleanup previous tool (e.g. stop polling intervals)
  if (previousTool && previousTool !== 'home' && toolModules[previousTool] && toolModules[previousTool].cleanup) {
    try { toolModules[previousTool].cleanup(); } catch(e) { console.warn('Cleanup error:', e); }
  }
  
  // Lazy load the tool script if not home
  if (toolId !== 'home') {
    try {
      showLoader(`Loading ${tool.label}...`);
      const module = toolModules[toolId];
      if (module && module.init) {
        module.init();
      }
    } catch (e) {
      // hideLoader() runs in the finally below, so without this the panel looks
      // ready while the tool is dead — the user clicks and nothing responds, with
      // the only evidence in a console they are not looking at.
      console.error(`Failed to load module for tool: ${toolId}`, e);
      if (window.mtToast) {
        window.mtToast(`${tool.label} failed to start: ${e.message}. Reload the page; if it persists, the details are in the browser console.`, 'error');
      }
    } finally {
      hideLoader();
    }
  }
  
  // Toggle help button
  const helpBtn = document.getElementById('topbar-help-btn');
  if (helpBtn) helpBtn.style.display = (toolId === 'home') ? 'none' : 'flex';
  
  // Single star button, owned by the topbar and re-pointed at whatever tool is active.
  const titleBar = document.getElementById('topbar-titlebar');
  if (titleBar) {
    let favBtn = document.getElementById('header-fav-btn');
    if (!favBtn) {
      favBtn = document.createElement('button');
      favBtn.type = 'button';
      favBtn.className = 'header-fav-btn';
      favBtn.id = 'header-fav-btn';
      titleBar.appendChild(favBtn);
    }
    favBtn.onclick = () => toggleFavorite(toolId);
    favBtn.style.display = (toolId === 'home') ? 'none' : '';
    const active = isFavorite(toolId);
    favBtn.classList.toggle('active', active);
    favBtn.innerHTML = active ? '★' : '☆';
    favBtn.title = active ? 'Remove from favorites' : 'Add to favorites';
    favBtn.setAttribute('aria-label', favBtn.title);
  }

  try { localStorage.setItem('mt-last-tool', toolId); } catch(e){}

  // Restore the requested tab (deep link / 8.1 view restore) by clicking its
  // button — reuses each tool's own onclick wiring instead of needing to know
  // its individual setTab() signature, which differs from tool to tool.
  if (initialTab && panel) {
    const tabBtn = panel.querySelector('.tab[data-help-key="' + CSS.escape(initialTab) + '"]') ||
      panel.querySelector('.tab[data-target="' + CSS.escape(initialTab) + '"]');
    if (tabBtn) tabBtn.click();
  }
  mtUpdateHash(toolId, initialTab || null);
}

// ============================================================
// DEEP LINKS (#tool=…&tab=…)
// ============================================================
// Bookmarkable/shareable URLs for a specific tool (and, where the tab button
// carries a stable identifier, a specific tab within it). No tool DATA ever
// goes in the URL — only ids already present in the DOM.
function mtParseHash() {
  const m = location.hash.match(/^#tool=([^&]+)(?:&tab=([^&]+))?/);
  return m ? { tool: decodeURIComponent(m[1]), tab: m[2] ? decodeURIComponent(m[2]) : null } : null;
}

function mtUpdateHash(toolId, tab) {
  try {
    if (toolId === 'home') { history.replaceState(null, '', location.pathname + location.search); return; }
    let hash = '#tool=' + encodeURIComponent(toolId);
    if (tab) hash += '&tab=' + encodeURIComponent(tab);
    history.replaceState(null, '', hash);
  } catch (e) {}
}

// Generic: doesn't need to know each tool's own setTab() — clicking *any*
// `.tab` button in the active panel is how every tool switches tabs, so this
// alone keeps the hash's `tab=` param in sync regardless of which tool is open.
document.addEventListener('click', function (e) {
  const btn = e.target.closest && e.target.closest('.tool-panel.active .tab');
  if (!btn) return;
  const key = btn.getAttribute('data-help-key') || btn.getAttribute('data-target');
  if (key) mtUpdateHash(currentTool, key);
});

// A hash pasted/edited into the address bar of an already-open tab fires
// hashchange without a full reload; our own mtUpdateHash() writes use
// replaceState, which never fires hashchange, so there is no feedback loop.
window.addEventListener('hashchange', function () {
  const parsed = mtParseHash();
  if (!parsed || parsed.tool === currentTool) return;
  const el = document.querySelector('.nav-item[data-tool="' + parsed.tool + '"]');
  navigate(parsed.tool, el, parsed.tab);
});

// ============================================================
// CROSS-TOOL RETURN CHIP
// ============================================================
// Programmatic jumps between tools (LQE "Visualize Plan" → Query Intelligence,
// HAR → XPath Formatter, Log Viewer → Anonymizer) used to strand the user in the
// target tool. navigateWithReturn() shows a floating "← Back to X" pill that
// restores the previous tool; any manual navigation dismisses it.
let returnChipKeep = false;

function navigateWithReturn(toolId) {
  const fromId = currentTool;
  if (fromId === toolId || fromId === 'home') { navigate(toolId, null); return; }
  const fromTool = TOOLS.find(t => t.id === fromId);
  returnChipKeep = true;
  navigate(toolId, null);
  returnChipKeep = false;
  showReturnChip(fromId, fromTool ? fromTool.label : fromId);
}

function showReturnChip(toolId, label) {
  let chip = document.getElementById('return-chip');
  if (!chip) {
    chip = document.createElement('button');
    chip.type = 'button';
    chip.id = 'return-chip';
    chip.className = 'return-chip';
    document.body.appendChild(chip);
  }
  chip.textContent = '← Back to ' + label;
  chip.title = 'Return to ' + label + ' where you came from';
  chip.onclick = () => navigate(toolId, null);
  chip.style.display = '';
}

function hideReturnChip() {
  const chip = document.getElementById('return-chip');
  if (chip) chip.style.display = 'none';
}

// Expose core functions to window for inline HTML handlers
window.navigate = navigate;
window.navigateWithReturn = navigateWithReturn;
window.toggleSidebar = toggleSidebar;
window.toggleTheme = toggleTheme;
window.toggleFavorite = toggleFavorite;
window.showLoader = showLoader;
window.hideLoader = hideLoader;


function toggleSidebar() {
  document.getElementById('app').classList.toggle('collapsed');
  try { localStorage.setItem('mt-sb', document.getElementById('app').classList.contains('collapsed')); } catch(e){}
}

function toggleTheme() {
  const html = document.documentElement;
  const dark = html.getAttribute('data-theme') === 'dark';
  html.setAttribute('data-theme', dark ? 'light' : 'dark');
  document.getElementById('theme-label').textContent = dark ? 'Dark Mode' : 'Light Mode';
  try { localStorage.setItem('mt-theme', dark ? 'light' : 'dark'); } catch(e){}
  // Keep Mermaid diagrams in sync with the active theme. initialize() only
  // affects future renders, so a diagram already on screen has to be redrawn —
  // otherwise it keeps the old palette and can end up invisible (dark-theme
  // edges on the light background).
  if (window.mtMermaidApplyTheme) window.mtMermaidApplyTheme();
  if (window.archRerenderForTheme) window.archRerenderForTheme();
}

// ── Settings backup / restore ───────────────────────────────────────────────
// Deliberately a plain confirm-style panel rather than a tool: this is chrome,
// not analysis. Export writes one JSON file; import replaces the stored keys and
// reloads, because favourites, theme and the sidebar are all read at startup and
// patching each one live would be more code than a reload for the same result.
function mtOpenSettingsBackup() {
  const existing = document.getElementById('mt-settings-modal');
  if (existing) { existing.classList.add('active'); mtSettingsPresetRow(); return; }

  const overlay = document.createElement('div');
  overlay.id = 'mt-settings-modal';
  overlay.className = 'modal-overlay active';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-labelledby', 'mt-settings-title');
  overlay.innerHTML =
    '<div class="modal" style="max-width:520px">' +
      '<div class="modal-header">' +
        '<span id="mt-settings-title" style="font-weight:600">Backup Settings</span>' +
        '<button class="modal-close" type="button" aria-label="Close" onclick="window.mtCloseSettingsBackup()">&times;</button>' +
      '</div>' +
      '<div class="modal-body" style="font-size:0.85rem; line-height:1.55;">' +
        '<p style="margin-top:0">Your favourites, theme, sidebar state and every per-tool setting live in this browser only. ' +
        'Clearing site data, switching browser or moving to another machine loses them. Save them to a file here and restore them there.</p>' +
        '<p style="color:var(--text-muted)"><strong>Settings only.</strong> No log, HAR or database content is ever stored, so none of it is in the file — ' +
        'it holds preferences plus the <em>name</em> and size of the last file each tool opened.</p>' +
        '<div id="mt-settings-preset-row" style="display:none">' +
          '<label style="display:flex; align-items:center; gap:8px; cursor:pointer;"><input type="checkbox" id="mt-settings-preset" aria-describedby="mt-settings-preset-hint"> Include the Load Tester preset (URL, body and sample message)</label>' +
          '<div id="mt-settings-preset-hint" style="font-size:0.72rem; color:var(--text-muted); margin-top:4px;">A saved request, not a preference: it names your environment. Secrets the Anonymizer rules recognise were left out when the preset was saved, and passwords and tokens from Authentication are never stored &mdash; still read the URL and body before sharing the file.</div>' +
        '</div>' +
        '<div style="display:flex; gap:var(--sp-2); margin-top:var(--sp-4); flex-wrap:wrap;">' +
          '<button class="btn btn-primary btn-sm" type="button" onclick="window.mtDownloadSettings()">Save to file</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" onclick="document.getElementById(\'mt-settings-file\').click()">Restore from file…</button>' +
        '</div>' +
      '</div>' +
    '</div>';
  overlay.addEventListener('click', (e) => { if (e.target === overlay) mtCloseSettingsBackup(); });
  document.body.appendChild(overlay);
  mtSettingsPresetRow();
}

// The preset option is offered only when there is a preset, and starts unticked
// on every open.
function mtSettingsPresetRow() {
  const row = document.getElementById('mt-settings-preset-row');
  if (!row) return;
  row.style.display = localStorage.getItem('perfLabPreset') === null ? 'none' : '';
  document.getElementById('mt-settings-preset').checked = false;
}

function mtCloseSettingsBackup() {
  const el = document.getElementById('mt-settings-modal');
  if (el) el.classList.remove('active');
}

function mtDownloadSettings() {
  const presetBox = document.getElementById('mt-settings-preset');
  const payload = window.mtExportSettings({ includePreset: !!(presetBox && presetBox.checked) });
  const stamp = new Date().toISOString().slice(0, 10);
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'mxdev-swiss-tool-settings-' + stamp + '.json';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  window.mtToast('Settings saved to ' + a.download + '.', 'success');
}

function mtImportSettingsFile(files) {
  const file = files && files[0];
  const input = document.getElementById('mt-settings-file');
  if (input) input.value = ''; // so re-picking the same file fires change again
  if (!file) return;
  const reader = new FileReader();
  reader.onerror = () => window.mtToast('Could not read that file.', 'error');
  reader.onload = (e) => {
    const res = window.mtImportSettings(e.target.result);
    if (!res.ok) { window.mtToast(res.error, 'error'); return; }
    if (!res.imported) { window.mtToast('That file contained no settings this version recognises.', 'warning'); return; }
    // Favourites, theme and the sidebar are all applied at startup; reloading is
    // simpler and more reliable than re-applying each one in place.
    window.mtToast('Restored ' + res.imported + ' setting group(s). Reloading…', 'success');
    setTimeout(() => window.location.reload(), 900);
  };
  reader.readAsText(file);
}

window.mtOpenSettingsBackup = mtOpenSettingsBackup;
window.mtCloseSettingsBackup = mtCloseSettingsBackup;
window.mtDownloadSettings = mtDownloadSettings;
window.mtImportSettingsFile = mtImportSettingsFile;

function createHomeCard(tool) {
  const card = document.createElement('div');
  card.className = 'home-tool-card';
  card.onclick = () => navigate(tool.id, null);
  
  const active = isFavorite(tool.id);
  
  card.innerHTML =
    '<button type="button" class="card-fav-btn' + (active ? ' active' : '') + '" title="' + (active ? 'Remove from favorites' : 'Add to favorites') + '" aria-label="' + (active ? 'Remove from favorites' : 'Add to favorites') + '" style="position:absolute;top:16px;right:16px;background:none;border:none;color:var(--text-muted);font-size:1.2rem;cursor:pointer;z-index:2;">' +
      (active ? '<span style="color:var(--accent)">★</span>' : '☆') +
    '</button>' +
    '<div class="home-tool-icon" style="background:var(--bg-elevated); width:50px;height:50px;border-radius:12px;display:flex;align-items:center;justify-content:center;margin-bottom:16px;border:1px solid ' + tool.color + '33">' +
      '<span style="font-size:1.5rem;color:'+tool.color+'">'+tool.icon+'</span>' +
    '</div>' +
    '<div class="home-tool-name">'+tool.label+'</div>' +
    '<div class="home-tool-desc">'+tool.desc+'</div>';
    
  const starBtn = card.querySelector('.card-fav-btn');
  starBtn.onclick = (e) => {
    e.stopPropagation();
    toggleFavorite(tool.id);
  };
  
  return card;
}

function buildHomeGrid() {
  const container = document.getElementById('home-tools-grid');
  if (!container) return;
  container.innerHTML = '';

  const listed = TOOLS.filter(t => t.id !== 'home' && !t.hidden);
  const countEl = document.getElementById('home-tool-count');
  if (countEl) {
    const sections = new Set(listed.map(t => t.section || 'Other'));
    countEl.textContent = listed.length + ' tools across ' + sections.size + ' categories';
  }

  // Render favorites at the very top if any
  const starredTools = TOOLS.filter(t => favoriteTools.includes(t.id));
  if (starredTools.length > 0) {
    const favHeader = document.createElement('div');
    favHeader.className = 'home-section-header';
    favHeader.innerHTML = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="vertical-align:-2px;margin-right:6px"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>Favorites';
    container.appendChild(favHeader);

    const favGrid = document.createElement('div');
    favGrid.className = 'home-grid-group';
    starredTools.forEach(tool => {
      favGrid.appendChild(createHomeCard(tool));
    });
    container.appendChild(favGrid);
  }

  // Fixed section order — must match the sidebar so both build the same mental map
  const SECTION_ORDER = ['Diagnostics & Logs', 'Performance & Testing', 'Data & Format', 'Mendix Platform', 'Security & Tokens', 'Utilities'];
  const sections = [];
  const bySection = {};
  TOOLS.filter(t => t.id !== 'home' && !t.hidden).forEach(tool => {
    const sec = tool.section || 'Other';
    if (!bySection[sec]) { bySection[sec] = []; sections.push(sec); }
    bySection[sec].push(tool);
  });
  sections.sort((a, b) => {
    const ia = SECTION_ORDER.indexOf(a), ib = SECTION_ORDER.indexOf(b);
    return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
  });

  sections.forEach(sec => {
    // Section header
    const header = document.createElement('div');
    header.className = 'home-section-header';
    header.textContent = sec;
    container.appendChild(header);

    // Grid row for this section
    const grid = document.createElement('div');
    grid.className = 'home-grid-group';
    bySection[sec].forEach(tool => {
      grid.appendChild(createHomeCard(tool));
    });
    container.appendChild(grid);
  });
}

import * as apiEconomics from './tools/api-economics.js';
import * as architecture from './tools/architecture.js';
// Side-effect import: the pure radial-layout engine for the entity canvas
// (architecture.js's Explore view). Kept separate so it stays testable
// without mermaid/DOM, same reasoning as the data-factory-* split above.
import './tools/arch-canvas.js';
import * as charSanitizer from './tools/char-sanitizer.js';
import * as dataFactory from './tools/data-factory.js';
// Side-effect import: the declarative generator engine (parametrized value
// generators + region-aware pools). Shared by the flat generator and the
// relational seed; attaches the pure dfg* layer for scripts/parser-test.js.
import './tools/data-factory-generators.js';
// Side-effect import: the output serializers (CSV/JSON/XML) — the format layer
// kept separate from the value engine. Attaches the pure dfo* layer.
import './tools/data-factory-output.js';
// Side-effect import: schema inference from a pasted DDL script or from
// mendixsystem$ via the Bridge — attaches the pure dfParseDdl / dfInfer* layer
// the wizard (data-factory.js) drives directly for its Manual/Single sources.
import './tools/data-factory-import.js';
// Side-effect import: the relational seed maths (topo order, skewed FK
// distribution, SQL literal formatting) the wizard drives for its "Multiple
// linked tables" source. Attaches the pure seed* layer for scripts/parser-test.js.
import './tools/data-factory-seed.js';
// Side-effect import: the Message Factory's pure layer (sample → template →
// varied message). The Bridge `require`s this same file, so the preview in the
// browser and the traffic it sends come from one implementation.
import './tools/perf-lab-messages.js';
// Side-effect import: OpenAPI/Swagger import for the same tool — reads a
// published spec and fills the request, emitting {placeholders} in the syntax
// the Message Factory already understands.
import './tools/perf-lab-openapi.js';
import * as devStudio from './tools/dev-studio.js';
import * as diff from './tools/diff.js';
import * as encoder from './tools/encoder.js';
import * as harAnalyzer from './tools/har-analyzer.js';
import * as hash from './tools/hash.js';
import * as httpCodes from './tools/http-codes.js';
import * as json from './tools/json.js';
import * as jwt from './tools/jwt.js';
import * as logAnonymizer from './tools/log-anonymizer.js';
import * as logViewer from './tools/log-viewer.js';
// Side-effect import: attaches window.createMendixLogParser, shared by the Log Query
// Extractor (main thread + Web Worker) and future log-based tools.
import './tools/mendix-log-parser.js';
import * as logQueryExtractor from './tools/log-query-extractor.js';
import * as microflowTracer from './tools/microflow-tracer.js';
import * as wsRestExtractor from './tools/ws-rest-extractor.js';
import * as incidentReport from './tools/incident-report.js';
// Side-effect import: the Mendix Error Decoder attaches its pure edxDecode plus
// the paste-and-render UI handlers to window (no init(), like the log parser).
import './tools/error-decoder.js';
// Side-effect import: the Index Advisor is a tab of Query Intelligence rather
// than a tool of its own, so it only attaches window.ixaAnalyze / ixaExport.
import './tools/index-advisor.js';
import * as markdown from './tools/markdown.js';
import * as memoryInspector from './tools/memory-inspector.js';
// Side-effect import: the shared interactive layer for the text formatters
// (fvTokenize/fvAssignBrackets/fvTokensToHtml/fvToggleEdit…). Must load before
// microflow-expression.js / sql.js / xpath.js, whose matcher tables call fv* at
// module-eval time.
import './tools/format-view.js';
import * as microflowExpression from './tools/microflow-expression.js';
// Side-effect import: the shared, string/comment-safe SQL/OQL formatting engine
// (sqeMask/sqeUnmask/sqeSplitTopLevel/sqePrettify) — attaches the pure sqe*
// layer for scripts/parser-test.js. Driven by sql.js and query-intelligence.js's
// OQL formatter; must load before either calls it.
import './tools/sql-engine.js';
import * as jvmHealth from './tools/jvm-health.js';
import * as mockServer from './tools/mock-server.js';
import * as nginx from './tools/nginx.js';
// Side-effect import: adds the Nginx panel's "Timeline Correlator" tab
// (window.nxCorrRun/nxCorrelate/…) — companion to nginx.js, not a separate
// tool entry, same pattern as the Data Factory / Perf Lab companion files.
import './tools/nginx-correlator.js';
import * as odata from './tools/odata.js';
import * as passwordGenerator from './tools/password-generator.js';
import * as perfLab from './tools/perf-lab.js';
import * as queryIntelligence from './tools/query-intelligence.js';
import * as regex from './tools/regex.js';
import * as samlDebugger from './tools/saml-debugger.js';
import * as sql from './tools/sql.js';
import * as telemetryMonitor from './tools/telemetry-monitor.js';
import * as timestamp from './tools/timestamp.js';

// Side-effect import: attaches the xls* globals — the Excel Converter reads
// .xlsx with the native DecompressionStream, no library, and exposes its pure
// parsing layer for scripts/parser-test.js.
import './tools/xlsx-converter.js';
import * as xml from './tools/xml.js';
import * as xpath from './tools/xpath.js';

const toolModules = {
  'api-economics': apiEconomics,
  'architecture': architecture,
  'char-sanitizer': charSanitizer,
  'data-factory': dataFactory,
  'dev-studio': devStudio,
  'diff': diff,
  'text-diff': diff,
  'encoder': encoder,
  'har-analyzer': harAnalyzer,
  'hash': hash,
  'hash-gen': hash,
  'http-codes': httpCodes,
  'http-status': httpCodes,
  'json': json,
  'json-formatter': json,
  'jwt': jwt,
  'jwt-decoder': jwt,
  'log-anonymizer': logAnonymizer,
  'log-viewer': logViewer,
  'log-query-extractor': logQueryExtractor,
  'microflow-tracer': microflowTracer,
  'ws-rest-extractor': wsRestExtractor,
  'incident-report': incidentReport,
  'markdown': markdown,
  'md-preview': markdown,
  'memory-inspector': memoryInspector,
  'microflow-expression': microflowExpression,
  'thread-dump': jvmHealth,
  'query-intelligence': queryIntelligence,
  'password-generator': passwordGenerator,
  'mock-server': mockServer,
  'nginx': nginx,
  'nginx-log': nginx,
  'odata': odata,
  'odata-builder': odata,
  'perf-lab': perfLab,
  'regex': regex,
  'regex-tester': regex,
  'saml-debugger': samlDebugger,
  'sql': sql,
  'sql-formatter': sql,
  'telemetry-monitor': telemetryMonitor,
  'timestamp': timestamp,

  'xml': xml,
  'xml-formatter': xml,
  'xpath': xpath,
  'xpath-builder': xpath,
};

import { initCommandPalette } from './components/command-palette.js';
import { initA11y } from './components/a11y.js';
import { initUpdateChecker } from './components/update-checker.js';
import { initWelcome } from './components/welcome.js';
import { initDbConnection } from './components/db-connection.js';
import './tools/utilities.js';
import './tools-help.js';
import './components/virtual-viewer.js';
// Side-effect import: attaches window.createVirtualList, the reusable fixed-height
// virtual row list used by the Log Query Extractor (and future row-heavy tools).
import './components/virtual-list.js';
// Side-effect import: attaches window.mtExport + the pure mtExportTo* builders —
// the shared CSV / Markdown / self-contained-HTML export helpers. The anonymizer
// core comes with it: "Anonymize before export" runs its rules on the cells.
import './tools/anonymizer-core.js';
import './components/exporters.js';
// Side-effect import: attaches window.mtHub — the Data Hub, one loaded log file
// shared across the log tools ("Open in…" instead of a second drag-and-drop).
import './components/data-hub.js';
// Side-effect import: attaches window.mtStateGet/Set/SetFileMeta/GetFileMeta —
// the shared per-tool settings persistence helper (8.1). Metadata only, never
// file content; individual tools opt in from their own code.
import './components/tool-state.js';
// Side-effect import: attaches window.mtToast — the shared transient notification
// replacing alert() across the app, and the surface the global error handler and
// the settings import/export report through.
import './components/toast.js';
// Side-effect import: attaches window.mtConfirm — the in-app yes/no dialog that
// replaced the browser's confirm().
import './components/confirm.js';

// Last resort for anything no local try/catch caught. The app previously had no
// global handler at all, so a render path that threw halfway left a stale or
// half-populated panel and said nothing — indistinguishable from "the tool has
// no results for this file". Announcing it does not fix the failure, but it
// stops the user trusting a screen that is lying to them.
//
// Deliberately quiet about things that are noise rather than defects: the bridge
// being offline is a normal state (the app works without it), and a rejected
// fetch to localhost:9999 fires on every poll while it is down.
const MT_IGNORED_ERRORS = /localhost:9999|ERR_CONNECTION_REFUSED|Failed to fetch|NetworkError|ResizeObserver loop/i;

function initGlobalErrorHandler() {
  let lastMsg = '';
  let lastAt = 0;

  const report = (what, err) => {
    const msg = (err && err.message) || String(err || 'Unknown error');
    if (MT_IGNORED_ERRORS.test(msg)) return;
    // A throw inside a render loop can fire hundreds of times; the toast already
    // collapses identical text, this also stops the churn of building them.
    const now = Date.now();
    if (msg === lastMsg && now - lastAt < 3000) return;
    lastMsg = msg; lastAt = now;
    console.error('[MxDev] ' + what, err);
    if (window.mtToast) {
      window.mtToast('Something went wrong: ' + msg + ' — the tool may be showing stale results. Details are in the browser console (F12).', 'error');
    }
  };

  window.addEventListener('error', (e) => {
    // Resource load failures (a missing icon) surface here too — they have no
    // message and are not actionable for the user, so they are dropped.
    // `e.error` is not always populated even for genuine script errors, so fall
    // back to `e.message`; requiring the Error object dropped those silently.
    // "Script error." is the opaque cross-origin placeholder — nothing to report.
    if (!e.message && !e.error) return;
    if (/^script error\.?$/i.test(e.message || '')) return;
    report('uncaught error', e.error || { message: e.message });
  });
  window.addEventListener('unhandledrejection', (e) => report('unhandled promise rejection', e.reason));
}

function initCore() {
  // Wire this before anything else runs, so a failure during startup is reported
  // rather than leaving a half-built UI.
  initGlobalErrorHandler();
  // Reflect restored theme (set in index.html head) in the toggle label
  const themeLabel = document.getElementById('theme-label');
  if (themeLabel && document.documentElement.getAttribute('data-theme') === 'light') {
    themeLabel.textContent = 'Dark Mode';
  }
  updateSidebarFavorites();
  buildHomeGrid();

  // Deep link: a bookmarked/shared #tool=…&tab=… URL lands directly on that
  // tool instead of Home. Invalid/removed tool ids fall through to navigate()'s
  // own guard, which already redirects to Home.
  const deepLink = mtParseHash();
  if (deepLink) {
    const el = document.querySelector('.nav-item[data-tool="' + deepLink.tool + '"]');
    navigate(deepLink.tool, el, deepLink.tab);
  } else {
    // `mt-last-tool` was written on every navigation and never read — the guard
    // in navigate() even refers to restoring from it. With 38 tools, reopening
    // where you left off is worth the one line. A deep link always wins, and
    // navigate()'s own guard sends a removed/renamed tool id back to Home.
    let last = null;
    try { last = localStorage.getItem('mt-last-tool'); } catch (e) { /* storage blocked */ }
    if (last && last !== 'home') {
      navigate(last, document.querySelector('.nav-item[data-tool="' + last + '"]'));
    }
  }

  initCommandPalette(TOOLS, navigate);
  initA11y();
  initDbConnection();
  if (window.mtHubInit) window.mtHubInit();
  setupResponsiveSidebar();

  // Start global bridge status monitor
  checkBridgeStatus();
  setInterval(checkBridgeStatus, 5000);

  // First-run welcome tour; resolves immediately when already seen. The
  // update check waits for it so the two modals never stack on first launch.
  initWelcome(TOOLS.filter(t => t.id !== 'home' && !t.hidden).length).then(() => {
    // Check for a newer release once the UI has settled; stays silent when
    // offline, snoozed or already up to date.
    setTimeout(initUpdateChecker, 4000);
  });
}

// Auto-collapse the sidebar on narrow viewports, reusing the existing
// manual toggleSidebar()/.collapsed mechanism instead of a separate layout.
//
// `mt-sb` was written on every toggle and never read: this function forced the
// media-query answer on every load, so a user who collapsed the sidebar on a
// wide screen found it expanded again next time. Now the query only decides
// while it matches — below 900px the layout genuinely needs the space — and the
// saved preference wins on wide viewports.
function setupResponsiveSidebar() {
  const app = document.getElementById('app');
  const mq = window.matchMedia('(max-width: 900px)');
  let saved = false;
  try { saved = localStorage.getItem('mt-sb') === 'true'; } catch (e) { /* storage blocked */ }

  const applyState = (e) => {
    app.classList.toggle('collapsed', e.matches || saved);
  };
  mq.addEventListener('change', applyState);
  applyState(mq);
}

// The status line is polled every 5 s and is an aria-live region, so it is only
// written when the state actually changes — reassigning the same text would have
// a screen reader announce "Bridge Offline" twelve times a minute.
function setBridgeText(txt, label) {
  if (txt.textContent !== label) txt.textContent = label;
}

// ── Bridge popover (review UX-08) ────────────────────────────────────────────
// The indicator used to be a label with a tooltip. Offline, the popover says
// what still works, what needs the bridge and how to start it — one place instead
// of each tool's own "is the bridge running?". Online, it says what the bridge
// is doing: version, the OTLP receiver and the log file being tailed.
let mtBridgeLastStatus = null;

function mtBridgePopoverHtml(status) {
  const esc = window.escHtml;
  if (!status) {
    return '<h4>Bridge offline</h4>' +
      '<p>Everything that works on a pasted or dropped file works without it. The bridge is needed for what reads ' +
      'your machine or the network: live logs, Developer Studio, Live DB features, the Mock Server, the REST Load ' +
      'Tester&rsquo;s server engine and the update check.</p>' +
      '<p>' + esc(window.mtBridgeOfflineHint()) + '</p>' +
      '<button type="button" class="btn btn-secondary btn-sm" onclick="window.mtCheckBridgeNow()">Check again</button>';
  }
  const otel = status.otel || {};
  const tailed = status.logFile && status.logFile !== 'Not found';
  const counts = [otel.tracesReceived, otel.logsReceived, otel.metricsReceived].map(n => window.mtFmtInt(n || 0));
  return '<h4>Bridge online</h4>' +
    '<dl>' +
      '<dt>Version</dt><dd>' + esc(status.version || 'unknown') + '</dd>' +
      '<dt>Address</dt><dd>http://localhost:9999</dd>' +
      '<dt>OTLP receiver</dt><dd>' + (otel.error ? 'off &mdash; ' + esc(otel.error) + '</dd>'
        : 'port ' + esc(String(otel.port || '')) + ' &middot; ' + counts[0] + ' traces, ' +
        counts[1] + ' logs, ' + counts[2] + ' metrics (counted, not displayed &mdash; use the Prometheus endpoint)</dd>') +
      '<dt>Log tail</dt><dd>' + (tailed
        ? esc(status.logFile) + ' &middot; ' + window.mtFmtInt(status.logLinesCount || 0) + ' lines buffered'
        : 'no file &mdash; <button type="button" class="btn btn-ghost btn-xs" onclick="window.mtCloseBridgePopover(); window.navigate(\'telemetry-monitor\', null)">set one in Metrics &amp; Telemetry</button>') +
      '</dd>' +
    '</dl>';
}

function mtRenderBridgePopover() {
  const pop = document.getElementById('bridge-popover');
  if (pop && pop.style.display !== 'none') pop.innerHTML = mtBridgePopoverHtml(mtBridgeLastStatus);
}

function mtCloseBridgePopover(returnFocus) {
  const pop = document.getElementById('bridge-popover');
  const btn = document.getElementById('global-bridge-status');
  if (!pop || pop.style.display === 'none') return;
  pop.style.display = 'none';
  if (btn) {
    btn.setAttribute('aria-expanded', 'false');
    if (returnFocus) btn.focus();
  }
}

function mtToggleBridgePopover() {
  const pop = document.getElementById('bridge-popover');
  const btn = document.getElementById('global-bridge-status');
  if (!pop || !btn) return;
  if (pop.style.display !== 'none') { mtCloseBridgePopover(false); return; }
  pop.style.display = '';
  btn.setAttribute('aria-expanded', 'true');
  mtRenderBridgePopover();
}

// Escape and a press anywhere outside close it. Registered once; both are no-ops
// while it is closed.
document.addEventListener('keydown', e => { if (e.key === 'Escape') mtCloseBridgePopover(true); });
document.addEventListener('mousedown', e => {
  const wrap = document.querySelector('.bridge-wrap');
  if (wrap && !wrap.contains(e.target)) mtCloseBridgePopover(false);
});

window.mtBridgePopoverHtml = mtBridgePopoverHtml;
window.mtToggleBridgePopover = mtToggleBridgePopover;
window.mtCloseBridgePopover = mtCloseBridgePopover;
window.mtCheckBridgeNow = () => checkBridgeStatus();

async function checkBridgeStatus() {
  const dot = document.getElementById('global-bridge-dot');
  const txt = document.getElementById('global-bridge-text');
  if (!dot || !txt) return;

  try {
    // /status, not /detect-project: the latter spawns PowerShell for a WMI
    // process query (~1 s, ~80 MB each), which every 5 s kept ~12% of a core busy.
    // The token is picked up here too, so a Bridge started or restarted after the
    // page loaded is usable without a reload.
    const res = await fetch('http://localhost:9999/status', {
      method: 'GET',
      cache: 'no-store'
    });
    if (res.ok) {
      const status = await res.json();
      if (status && status.token) window.BRIDGE_TOKEN = status.token;
      mtBridgeLastStatus = status;
      mtRenderBridgePopover();
      dot.style.background = 'var(--success)';
      dot.style.boxShadow = '0 0 5px var(--success)';
      setBridgeText(txt, 'Bridge Online');
      const dsBridgeInstruction = document.getElementById('ds-troubleshoot-bridge');
      if (dsBridgeInstruction) dsBridgeInstruction.style.display = 'none';
    } else {
      throw new Error('Not OK');
    }
  } catch (e) {
    dot.style.background = 'var(--danger)';
    dot.style.boxShadow = '0 0 5px var(--danger)';
    setBridgeText(txt, 'Bridge Offline');
    mtBridgeLastStatus = null;
    mtRenderBridgePopover();
    const dsBridgeInstruction = document.getElementById('ds-troubleshoot-bridge');
    if (dsBridgeInstruction) dsBridgeInstruction.style.display = 'list-item';
  }
}

// Startup initialization
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initCore);
} else {
  initCore();
}

// ============================================================
// UI Split View Manager
// ============================================================
window.uiSetView = function(splitId, viewMode, btn) {
  const container = document.getElementById(splitId);
  if (!container) return;

  if (btn) {
    const group = btn.closest('.btn-group');
    if (group) {
      group.querySelectorAll('.btn').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-pressed', 'false'); });
      btn.classList.add('active');
      btn.setAttribute('aria-pressed', 'true');
    }
  }

  let leftPane, rightPane;
  if (splitId === 'anonymizer-split') {
      leftPane = container.querySelector('.anonymizer-grid-col-raw');
      rightPane = container.querySelector('.anonymizer-grid-col-output');
  } else {
      leftPane = container.children[0];
      rightPane = container.children[1];
  }

  if (!container.dataset.origGrid) {
      container.dataset.origGrid = window.getComputedStyle(container).gridTemplateColumns || '1fr 1fr';
  }

  if (viewMode === 'split') {
    container.style.gridTemplateColumns = container.dataset.origGrid !== 'none' ? container.dataset.origGrid : '1fr 1fr';
    container.style.gridTemplateRows = '';
    if (leftPane) leftPane.style.display = '';
    if (rightPane) rightPane.style.display = '';
  } else if (viewMode === 'raw') {
    if (splitId === 'anonymizer-split') {
      const isSettingsCollapsed = container.classList.contains('settings-collapsed');
      container.style.gridTemplateColumns = isSettingsCollapsed ? '0px 1fr' : '320px 1fr';
      container.style.gridTemplateRows = '1fr';
    } else {
      container.style.gridTemplateColumns = '1fr';
      container.style.gridTemplateRows = '1fr';
    }
    if (leftPane) leftPane.style.display = '';
    if (rightPane) rightPane.style.display = 'none';
  } else if (viewMode === 'result') {
    if (splitId === 'anonymizer-split') {
      const isSettingsCollapsed = container.classList.contains('settings-collapsed');
      container.style.gridTemplateColumns = isSettingsCollapsed ? '0px 1fr' : '320px 1fr';
      container.style.gridTemplateRows = '1fr';
    } else {
      container.style.gridTemplateColumns = '1fr';
      container.style.gridTemplateRows = '1fr';
    }
    if (leftPane) leftPane.style.display = 'none';
    if (rightPane) rightPane.style.display = '';
  }
};

// ============================================================
