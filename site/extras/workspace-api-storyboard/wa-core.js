/* Workspace API storyboard: shared helpers and a small toy workspace (window.WA).
   code(text, lang)       highlighted bash / python / json in a <pre class="code">
   json(obj)              pretty JSON with colours
   tbl(head, rows)        a small table
   run(box, fn)           run an async animation; a newer run on the same box (or leaving the step) stops the older one
   lane(el, opts)         a laptop ⇄ workspace wire with gates; .fly(label, opts) animates a packet along it
   WS                     the toy workspace: WS.call(method, path, {auth, body, rate}) answers like the REST API */
(function () {
  'use strict';
  var esc = window.Storyboard.esc;
  var STOP = { stop: true };

  // ------------------------------------------------------------ highlighting
  var PYKW = 'from|import|for|in|if|else|elif|def|return|print|while|with|as|try|except|raise|None|True|False|and|or|not|break|lambda';
  var SHKW = 'export|curl|databricks|jq|column|brew|pip|echo|for|do|done|then|fi|if|while|sleep';
  function code(txt, lang, cls) {
    var kw = lang === 'py' ? PYKW : lang === 'sh' ? SHKW : '';
    var re = new RegExp('((?<![\\w$&])#[^\\n]*)|("(?:[^"\\\\\\n]|\\\\.)*"|\'(?:[^\'\\\\\\n]|\\\\.)*\')' + (kw ? '|\\b(' + kw + ')\\b' : '|(\\b_no_kw_\\b)') + '|(\\b\\d+(?:\\.\\d+)?\\b)', 'g');
    var html = esc(txt).replace(re, function (m, c, s, k, n) {
      if (c) return '<span class="cm">' + c + '</span>';
      if (s) return '<span class="st">' + s + '</span>';
      if (k) return '<span class="kw">' + k + '</span>';
      if (n) return '<span class="nu">' + n + '</span>';
      return m;
    });
    return '<pre class="code wa-code' + (cls ? ' ' + cls : '') + '">' + html + '</pre>';
  }
  function jsonHtml(obj, indent) {
    var t = typeof obj === 'string' ? obj : JSON.stringify(obj, null, indent === undefined ? 2 : indent);
    return esc(t).replace(/("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?\b)/g, function (m, s, colon, b, n) {
      if (s) return colon ? '<span class="wa-jk">' + s + '</span>' + colon : '<span class="wa-js">' + s + '</span>';
      if (b) return '<span class="wa-jb">' + b + '</span>';
      if (n) return '<span class="wa-jn">' + n + '</span>';
      return m;
    });
  }
  function json(obj, cls) { return '<pre class="wa-json' + (cls ? ' ' + cls : '') + '">' + jsonHtml(obj) + '</pre>'; }
  function tbl(head, rows, cls) {
    return '<div class="wa-scroll"><table class="wa-tbl ' + (cls || '') + '"><tr>' + head.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr>' +
      (rows.length ? rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('')
        : '<tr><td colspan="' + head.length + '"><i>no rows</i></td></tr>') + '</table></div>';
  }

  // ------------------------------------------------------------ animation runner
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function run(box, fn) {
    var id = box._waGen = (box._waGen || 0) + 1;
    function chk() { if (!box.isConnected || box._waGen !== id) throw STOP; }
    function sleep(ms) { return wait(ms).then(chk); }
    var p = Promise.resolve().then(function () { return fn(chk, sleep); });
    p.catch(function (e) { if (e !== STOP) setTimeout(function () { throw e; }); });
    return p;
  }
  function cancel(box) { box._waGen = (box._waGen || 0) + 1; }
  function quizStep(head, qs) {
    return function (el, api) {
      el.appendChild(window.Storyboard.h(window.Storyboard.title(head || 'Quick check')));
      qs.forEach(function (q) { el.appendChild(api.quiz(q)); });
    };
  }
  function say(el, html, cls) { if (!el) return; el.className = 'verdict' + (cls ? ' ' + cls : ''); el.innerHTML = html; el.classList.remove('wa-pulse'); void el.offsetWidth; el.classList.add('wa-pulse'); }
  function pick(box, sel, fn) {
    box.querySelectorAll(sel).forEach(function (b) {
      b.addEventListener('click', function () {
        box.querySelectorAll(sel).forEach(function (x) { x.classList.toggle('on', x === b); });
        fn(b.dataset.v, b);
      });
    });
  }

  // ------------------------------------------------------------ the wire
  /* lane(el, {left, right, gates:[[icon,label], ...]}) builds:
     [💻 left] ───gate───gate───gate─── [☁️ right]
     fly(label, {back, cls, stopAt (gate index), dur}) -> Promise */
  function lane(el, o) {
    o = o || {};
    var gates = o.gates || [];
    el.innerHTML = '<div class="wa-lane' + (o.cls ? ' ' + o.cls : '') + '"><div class="wa-end l">' + (o.left || '💻<small>laptop</small>') + '</div>' +
      '<div class="wa-track"><div class="wa-rail"></div>' + gates.map(function (g, i) {
        return '<div class="wa-gate" data-g="' + i + '" style="left:' + ((i + 1) / (gates.length + 1) * 100) + '%"><b>' + g[0] + '</b><small>' + g[1] + '</small></div>';
      }).join('') + '</div><div class="wa-end r">' + (o.right || '☁️<small>workspace</small>') + '</div></div>';
    var track = el.querySelector('.wa-track');
    function gateEl(i) { return el.querySelector('.wa-gate[data-g="' + i + '"]'); }
    function reset() { el.querySelectorAll('.wa-gate').forEach(function (g) { g.classList.remove('ok', 'bad', 'hot'); }); el.querySelectorAll('.wa-pkt').forEach(function (p) { p.remove(); }); }
    function fly(label, f) {
      f = f || {};
      var dur = f.dur || 900, back = !!f.back;
      var p = document.createElement('div');
      p.className = 'wa-pkt ' + (f.cls || '') + (back ? ' back' : '');
      p.innerHTML = label;
      if (!back) p.style.top = (f.row || 0) * 26 + 'px';
      track.appendChild(p);
      var W = track.offsetWidth, pw = p.offsetWidth;
      var stopFrac = f.stopAt !== undefined && f.stopAt !== null ? (f.stopAt + 1) / (gates.length + 1) : null;
      var from = back ? W - pw : 0, to = back ? 0 : (stopFrac !== null ? Math.max(0, stopFrac * W - pw - 6) : W - pw);
      if (back && stopFrac !== null) from = Math.min(W - pw, stopFrac * W);
      var d = stopFrac !== null && !back ? dur * stopFrac : dur;
      p.style.left = from + 'px';
      var gtimers = [];
      gates.forEach(function (_, i) {
        var gx = (i + 1) / (gates.length + 1) * W, frac = Math.abs(gx - from) / Math.max(1, Math.abs(to - from));
        var passes = back ? gx < from : gx < to + pw + 8;
        if (passes && f.light !== false) gtimers.push(setTimeout(function () { var g = gateEl(i); if (g && !back) { g.classList.add('hot'); setTimeout(function () { g.classList.remove('hot'); g.classList.add('ok'); }, 220); } }, frac * d));
      });
      if (p.animate) p.animate([{ left: from + 'px' }, { left: to + 'px' }], { duration: d, easing: 'cubic-bezier(.45,.05,.4,1)', fill: 'forwards' });
      else p.style.left = to + 'px';
      return wait(d + 30).then(function () {
        if (stopFrac !== null && !back) { var g = gateEl(f.stopAt); if (g) { g.classList.remove('ok', 'hot'); g.classList.add('bad'); } p.classList.add('wa-shake'); }
        if (!f.keep) setTimeout(function () { if (p.parentNode) p.classList.add('gone'); setTimeout(function () { p.remove(); }, 400); }, f.linger || 500);
        return p;
      });
    }
    return { fly: fly, reset: reset, gate: gateEl, el: el };
  }

  // ------------------------------------------------------------ chips that hop between any two elements of a stage
  // positions in the stage's own (unscaled) pixels, so a scaled window (the pop-in animation, zoom) does not skew them
  function scaleOf(stage) { var a = stage.getBoundingClientRect(); return stage.offsetWidth ? a.width / stage.offsetWidth || 1 : 1; }
  function centerIn(stage, el) {
    var a = stage.getBoundingClientRect(), b = el.getBoundingClientRect(), k = scaleOf(stage);
    return [(b.left - a.left + b.width / 2) / k, (b.top - a.top + b.height / 2) / k];
  }
  /* hop(stage, fromEl, toEl, html, {cls, dur, keep}) : stage must be position:relative */
  function hop(stage, from, to, html, o) {
    o = o || {};
    var p = document.createElement('div');
    p.className = 'wa-hop ' + (o.cls || '');
    p.innerHTML = html;
    stage.appendChild(p);
    var A = centerIn(stage, from), B = centerIn(stage, to), w = p.offsetWidth, hh = p.offsetHeight, dur = o.dur || 800;
    var x0 = A[0] - w / 2, y0 = A[1] - hh / 2, x1 = B[0] - w / 2, y1 = B[1] - hh / 2;
    p.style.left = '0px'; p.style.top = '0px';
    var mid = 'translate(' + ((x0 + x1) / 2) + 'px,' + (Math.min(y0, y1) - (o.arc === undefined ? 18 : o.arc)) + 'px)';
    if (p.animate) p.animate([{ transform: 'translate(' + x0 + 'px,' + y0 + 'px)', opacity: 0.2 }, { transform: mid, opacity: 1, offset: 0.5 }, { transform: 'translate(' + x1 + 'px,' + y1 + 'px)', opacity: 1 }],
      { duration: dur, easing: 'ease-in-out', fill: 'forwards' });
    else p.style.transform = 'translate(' + x1 + 'px,' + y1 + 'px)';
    return wait(dur + 20).then(function () {
      if (!o.keep) { p.classList.add('gone'); setTimeout(function () { p.remove(); }, 380); }
      return p;
    });
  }
  /* wires(stage, [[fromEl, toEl, cls], ...]) draws curved lines under the stage content */
  function wires(stage, pairs) {
    var svg = stage.querySelector('svg.wa-wires');
    if (!svg) { svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'wa-wires'); stage.insertBefore(svg, stage.firstChild); }
    var k = scaleOf(stage);
    svg.setAttribute('width', stage.offsetWidth); svg.setAttribute('height', stage.offsetHeight);
    svg.innerHTML = pairs.map(function (p) {
      if (!p[0] || !p[1]) return '';
      var a = centerIn(stage, p[0]), b = centerIn(stage, p[1]), ra = { width: p[0].offsetWidth, height: p[0].offsetHeight }, rb = { width: p[1].offsetWidth, height: p[1].offsetHeight };
      var horiz = Math.abs(b[0] - a[0]) > Math.abs(b[1] - a[1]);
      if (horiz) { a[0] += (b[0] > a[0] ? 1 : -1) * ra.width / 2; b[0] -= (b[0] > a[0] ? 1 : -1) * rb.width / 2; }
      else { a[1] += (b[1] > a[1] ? 1 : -1) * ra.height / 2; b[1] -= (b[1] > a[1] ? 1 : -1) * rb.height / 2; }
      var c = horiz ? 'C' + ((a[0] + b[0]) / 2) + ' ' + a[1] + ' ' + ((a[0] + b[0]) / 2) + ' ' + b[1] : 'C' + a[0] + ' ' + ((a[1] + b[1]) / 2) + ' ' + b[0] + ' ' + ((a[1] + b[1]) / 2);
      return '<path class="' + (p[2] || '') + '" d="M' + a[0] + ' ' + a[1] + ' ' + c + ' ' + b[0] + ' ' + b[1] + '"/>';
    }).join('');
  }
  /* typeInto(el, text, chk, sleep, cps) types text into el.textContent */
  function typeInto(el, text, sleep, ms) {
    var i = 0;
    function step() { if (i >= text.length) return Promise.resolve(); el.textContent += text.charAt(i++); return sleep(ms || 18).then(step); }
    return step();
  }

  // ------------------------------------------------------------ the toy workspace
  var HOST = 'https://dbc-4f2a9c1e-77b3.cloud.databricks.com';
  var USER = 'maya@clinic.example';
  var NAMES = ['clinic_ingest_daily', 'lab_results_silver', 'patient_visits_gold', 'claims_reconcile', 'pharmacy_stock_sync', 'appointments_bronze',
    'billing_export_nightly', 'device_readings_stream', 'ward_capacity_report', 'triage_model_score', 'referrals_dedup', 'insurance_eligibility',
    'staff_rota_load', 'radiology_index', 'consent_audit', 'vaccination_summary', 'readmission_features', 'er_wait_times', 'supplier_invoices',
    'discharge_letters_nlp', 'bed_forecast_train', 'dq_checks_clinic', 'gdpr_erasure_requests', 'monthly_kpi_pack', 'lab_turnaround',
    '[dev maya] clinic_ingest_daily', '[dev maya] lab_results_silver'];
  var JOBS = NAMES.map(function (n, i) {
    return { job_id: 518200 + i * 7 + (i % 3), creator_user_name: i % 4 === 1 ? 'clinic-cicd (service principal)' : USER, created_time: 1765100000000 + i * 86400000, settings: { name: n, max_concurrent_runs: 1 } };
  });
  var CATALOGS = [
    { name: 'clinic_dev', catalog_type: 'MANAGED_CATALOG', owner: 'data-platform', comment: 'Development: small synthetic data' },
    { name: 'clinic_stage', catalog_type: 'MANAGED_CATALOG', owner: 'data-platform', comment: 'Release tests, prod-like volume' },
    { name: 'clinic_prod', catalog_type: 'MANAGED_CATALOG', owner: 'data-platform', comment: 'Production. Writes by service principals only' },
    { name: 'main', catalog_type: 'MANAGED_CATALOG', owner: 'admins', comment: 'Default catalog' },
    { name: 'samples', catalog_type: 'DELTASHARING_CATALOG', owner: 'System user', comment: 'Databricks sample data' },
    { name: 'system', catalog_type: 'SYSTEM_CATALOG', owner: 'System user', comment: 'System catalog (auto-created)' }
  ];
  var WH = [{ id: '7a1f0c2d9e3b4a56', name: 'Serverless Starter Warehouse', state: 'RUNNING', cluster_size: 'Small', enable_serverless_compute: true },
    { id: '3c9e1b7f20d84e11', name: 'reporting-wh', state: 'STOPPED', cluster_size: 'Medium', enable_serverless_compute: true }];
  var runs = [], nextRun = 772041001;
  function tok(off) { return btoa(JSON.stringify({ offset: off })).replace(/=+$/, ''); }
  function untok(t) { try { return JSON.parse(atob(t)).offset | 0; } catch (e) { return -1; } }
  function err(code, ec, msg) { return { code: code, body: { error_code: ec, message: msg } }; }
  function reqId() { return Math.random().toString(16).slice(2, 10) + '-' + Math.random().toString(16).slice(2, 6); }
  var REASON = { 200: 'OK', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found', 409: 'Conflict', 429: 'Too Many Requests', 500: 'Internal Server Error', 503: 'Service Unavailable' };
  function runState(r) {
    var s = (Date.now() - r.t0) / 1000;
    if (s < 3) return { life_cycle_state: 'PENDING', state_message: 'Waiting for compute' };
    if (s < 9) return { life_cycle_state: 'RUNNING', state_message: 'In run' };
    return { life_cycle_state: 'TERMINATED', result_state: r.fail ? 'FAILED' : 'SUCCESS', state_message: r.fail ? 'Task ingest failed' : '' };
  }
  /* call(method, pathWithQuery, {auth: 'pat'|'oauth'|'none'|'bad', body: string, rate: bool, host: bool}) */
  function call(m, full, o) {
    o = o || {};
    var res = route(m, full, o);
    res.reason = REASON[res.code] || '';
    res.headers = { 'content-type': 'application/json', 'x-request-id': reqId() };
    if (res.code === 429) res.headers['retry-after'] = '2';
    return res;
  }
  function route(m, full, o) {
    if (o.rate) return err(429, 'REQUEST_LIMIT_EXCEEDED', 'Too many requests. Please wait a moment and try again.');
    var q = {}, path = full.split('?')[0];
    (full.split('?')[1] || '').split('&').forEach(function (kv) { if (kv) { var p = kv.split('='); q[decodeURIComponent(p[0])] = decodeURIComponent(p[1] || ''); } });
    if (!/^\/api\//.test(path)) return err(404, 'ENDPOINT_NOT_FOUND', 'No API found for \'' + m + ' ' + path + '\'');
    if (o.auth === 'none') return err(401, '401', 'Credential was not sent or was of an unsupported type for this API. [ReqId: ' + reqId() + ']');
    if (o.auth === 'bad') return err(403, '403', 'Invalid access token. [ReqId: ' + reqId() + ']');
    var body = null;
    if (m === 'POST' || m === 'PATCH') {
      try { body = o.body && o.body.trim() ? JSON.parse(o.body) : {}; } catch (e) { return err(400, 'MALFORMED_REQUEST', 'Invalid JSON given in the body of the request - expected a map'); }
      if (typeof body !== 'object' || Array.isArray(body) || body === null) return err(400, 'MALFORMED_REQUEST', 'Invalid JSON given in the body of the request - expected a map');
    }
    var k = m + ' ' + path;
    if (k === 'GET /api/2.0/preview/scim/v2/Me') return { code: 200, body: { id: '4417009923311578', userName: USER, displayName: 'Maya Chen', active: true, emails: [{ value: USER, primary: true }] } };
    if (k === 'GET /api/2.2/jobs/list') {
      var lim = q.limit ? +q.limit : 20;
      if (!(lim >= 1 && lim <= 100)) return err(400, 'INVALID_PARAMETER_VALUE', 'limit must be between 1 and 100');
      var off = q.page_token ? untok(q.page_token) : 0;
      if (off < 0) return err(400, 'INVALID_PARAMETER_VALUE', 'Invalid page_token');
      var list = JOBS.filter(function (j) { return !q.name || j.settings.name === q.name; });
      var page = list.slice(off, off + lim), more = off + lim < list.length;
      var b = { jobs: page, has_more: more };
      if (more) b.next_page_token = tok(off + lim);
      if (off > 0) b.prev_page_token = tok(Math.max(0, off - lim));
      return { code: 200, body: b };
    }
    if (k === 'GET /api/2.2/jobs/get') {
      if (!q.job_id) return err(400, 'INVALID_PARAMETER_VALUE', 'Missing required field: job_id');
      var j = JOBS.filter(function (x) { return String(x.job_id) === q.job_id; })[0];
      if (!j) return err(400, 'INVALID_PARAMETER_VALUE', 'Job ' + q.job_id + ' does not exist.');
      return { code: 200, body: { job_id: j.job_id, creator_user_name: j.creator_user_name, settings: { name: j.settings.name, tasks: [{ task_key: 'ingest', notebook_task: { notebook_path: '/Workspace/Users/' + USER + '/clinic/ingest' } }], max_concurrent_runs: 1 } } };
    }
    if (k === 'POST /api/2.2/jobs/run-now') {
      if (body.job_id === undefined) return err(400, 'INVALID_PARAMETER_VALUE', 'Missing required field: job_id');
      var jj = JOBS.filter(function (x) { return x.job_id === +body.job_id; })[0];
      if (!jj) return err(400, 'INVALID_PARAMETER_VALUE', 'Job ' + body.job_id + ' does not exist.');
      var r = { run_id: nextRun++, job_id: jj.job_id, t0: Date.now(), fail: /claims/.test(jj.settings.name) };
      runs.push(r);
      return { code: 200, body: { run_id: r.run_id, number_in_job: r.run_id } };
    }
    if (k === 'GET /api/2.2/jobs/runs/get') {
      var rr = runs.filter(function (x) { return String(x.run_id) === q.run_id; })[0];
      if (!rr) return err(400, 'INVALID_PARAMETER_VALUE', 'Run ' + (q.run_id || '(missing)') + ' does not exist.');
      return { code: 200, body: { job_id: rr.job_id, run_id: rr.run_id, state: runState(rr), run_page_url: HOST + '/jobs/' + rr.job_id + '/runs/' + rr.run_id } };
    }
    if (k === 'POST /api/2.2/jobs/create') {
      if (!body.name) return err(400, 'INVALID_PARAMETER_VALUE', 'Missing required field: name');
      var nj = { job_id: 518400 + JOBS.length, creator_user_name: USER, created_time: Date.now(), settings: { name: body.name } };
      JOBS.push(nj);
      return { code: 200, body: { job_id: nj.job_id } };
    }
    if (k === 'GET /api/2.1/unity-catalog/catalogs') return { code: 200, body: { catalogs: CATALOGS } };
    var cm = /^\/api\/2\.1\/unity-catalog\/catalogs\/([^/]+)$/.exec(path);
    if (m === 'GET' && cm) {
      var c = CATALOGS.filter(function (x) { return x.name === cm[1]; })[0];
      return c ? { code: 200, body: c } : err(404, 'CATALOG_DOES_NOT_EXIST', 'Catalog \'' + cm[1] + '\' does not exist.');
    }
    if (k === 'GET /api/2.0/sql/warehouses') return { code: 200, body: { warehouses: WH } };
    return err(404, 'ENDPOINT_NOT_FOUND', 'No API found for \'' + m + ' ' + path.replace(/^\/api/, '') + '\'');
  }
  var WS = { host: HOST, short: HOST.replace('https://', ''), user: USER, jobs: JOBS, catalogs: CATALOGS, warehouses: WH, runs: runs, call: call, runState: runState, reason: REASON, tok: tok };

  window.WA = { esc: esc, code: code, json: json, jsonHtml: jsonHtml, tbl: tbl, wait: wait, run: run, cancel: cancel, STOP: STOP, quizStep: quizStep, say: say, pick: pick, lane: lane, hop: hop, wires: wires, typeInto: typeInto, WS: WS,
    DOCS: 'https://docs.databricks.com/aws/en/', API: 'https://docs.databricks.com/api/workspace/' };
})();
