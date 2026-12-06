/* DevOps storyboard, part 3: a fake workspace behind an HTTP request builder, authentication flows, a CLI terminal. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, esc = S.esc, D = window.DVH;
  var SC = window.DV_SCENES;

  // ---------------------------------------------------------------- the fake workspace (shared by the frames)
  var HOST = 'https://adb-1234567890123456.7.azuredatabricks.net';
  var WS = window.DVWS = {
    host: HOST, user: 'anna@retail.example',
    catalogs: [
      { name: 'dev', owner: 'data-platform', comment: 'Development: small anonymized data' },
      { name: 'staging', owner: 'data-platform', comment: 'Staging: prod-like data for release tests' },
      { name: 'prod', owner: 'data-platform', comment: 'Production. Write access: service principals only' },
      { name: 'main', owner: 'admins', comment: 'Default catalog' },
      { name: 'samples', owner: 'System user', comment: 'Databricks sample data' }
    ],
    jobs: [
      { job_id: 815, name: 'dbxedu_dv_quality_checks', creator: 'anna@retail.example', fail: false },
      { job_id: 802, name: 'retail_nightly', creator: 'retail-cicd (service principal)', fail: false },
      { job_id: 790, name: '[dev anna] retail_nightly', creator: 'anna@retail.example', fail: true }
    ],
    runs: [], next: 5551001, idem: {}, t0: Date.now(), deployed: {}
  };
  function now() { return Date.now(); }
  function job(id) { return WS.jobs.filter(function (j) { return j.job_id === id; })[0]; }
  function runOf(id) { return WS.runs.filter(function (r) { return r.run_id === id; })[0]; }
  function runNow(jobId, params, token) {
    if (token && WS.idem[token]) return { run: runOf(WS.idem[token]), again: true };
    var j = job(jobId);
    var r = { run_id: WS.next++, job_id: jobId, created: now(), params: params || {}, fail: j.fail, number_in_job: WS.runs.filter(function (x) { return x.job_id === jobId; }).length + 1, cancelled: false };
    WS.runs.push(r);
    if (token) WS.idem[token] = r.run_id;
    return { run: r, again: false };
  }
  function runState(r) {
    var s = (now() - r.created) / 1000;
    if (r.cancelled) return ['TERMINATED', 'CANCELED', 'CANCELED'];
    if (s < 4) return ['PENDING', null, 'QUEUED'];
    if (s < 12) return ['RUNNING', null, 'RUNNING'];
    return ['TERMINATED', r.fail ? 'FAILED' : 'SUCCESS', 'TERMINATED'];
  }
  function runJson(r) {
    var st = runState(r), j = job(r.job_id);
    var o = { job_id: r.job_id, run_id: r.run_id, run_name: j.name, number_in_job: r.number_in_job,
      state: { life_cycle_state: st[0] }, status: { state: st[2] },
      start_time: Math.floor(r.created), run_page_url: HOST + '/jobs/' + r.job_id + '/runs/' + r.run_id };
    if (st[1]) { o.state.result_state = st[1]; o.state.state_message = st[1] === 'FAILED' ? 'Task quality_checks failed with message: AssertionError: 2 checks failed.' : '';
      o.status.termination_details = { code: st[1] === 'SUCCESS' ? 'SUCCESS' : st[1] === 'CANCELED' ? 'USER_CANCELED' : 'RUN_EXECUTION_ERROR', type: st[1] === 'SUCCESS' ? 'SUCCESS' : st[1] === 'CANCELED' ? 'SUCCESS' : 'CLIENT_ERROR' }; }
    if (Object.keys(r.params).length) o.job_parameters = Object.keys(r.params).map(function (k) { return { name: k, value: String(r.params[k]) }; });
    return o;
  }
  function err(code, ec, msg) { return { code: code, body: { error_code: ec, message: msg } }; }
  // one HTTP call against the fake workspace -> {code, body}
  function call(method, path, auth, bodyText) {
    if (auth === 'none') return err(401, 'UNAUTHENTICATED', 'Credential was not sent or was of an unsupported type for this API.');
    if (auth === 'expired') return err(403, '403', 'Invalid access token.');
    var q = {}, p = path.split('?');
    if (p[1]) p[1].split('&').forEach(function (kv) { var a = kv.split('='); q[decodeURIComponent(a[0])] = decodeURIComponent(a[1] || ''); });
    var route = method + ' ' + p[0];
    var body = {};
    if (method === 'POST') {
      try { body = bodyText.trim() ? JSON.parse(bodyText) : {}; } catch (e) { return err(400, 'MALFORMED_REQUEST', 'Could not parse request object: ' + e.message.split('\n')[0]); }
    }
    switch (route) {
      case 'GET /api/2.1/unity-catalog/catalogs':
        return { code: 200, body: { catalogs: WS.catalogs.map(function (c) { return { name: c.name, owner: c.owner, comment: c.comment, catalog_type: c.name === 'samples' ? 'SYSTEM_CATALOG' : 'MANAGED_CATALOG' }; }) } };
      case 'GET /api/2.2/jobs/list':
        var js = WS.jobs.filter(function (j) { return !q.name || j.name === q.name; });
        var lim = q.limit ? +q.limit : 20;
        return { code: 200, body: { jobs: js.slice(0, lim).map(function (j) { return { job_id: j.job_id, creator_user_name: j.creator, settings: { name: j.name } }; }), has_more: js.length > lim } };
      case 'POST /api/2.2/jobs/run-now':
        if (body.job_id === undefined) return err(400, 'INVALID_PARAMETER_VALUE', 'Missing required field: job_id');
        if (!job(+body.job_id)) return err(400, 'INVALID_PARAMETER_VALUE', 'Job ' + body.job_id + ' does not exist.');
        var rr = runNow(+body.job_id, body.job_parameters, body.idempotency_token);
        return { code: 200, body: { run_id: rr.run.run_id, number_in_job: rr.run.number_in_job }, again: rr.again };
      case 'GET /api/2.2/jobs/runs/get':
        var r = runOf(+q.run_id);
        if (!q.run_id) return err(400, 'INVALID_PARAMETER_VALUE', 'Missing required field: run_id');
        if (!r) return err(400, 'INVALID_PARAMETER_VALUE', 'Run ' + q.run_id + ' does not exist.');
        return { code: 200, body: runJson(r) };
      case 'POST /api/2.2/jobs/runs/cancel':
        var rc = runOf(+body.run_id);
        if (!rc) return err(400, 'INVALID_PARAMETER_VALUE', 'Run ' + body.run_id + ' does not exist.');
        if (runState(rc)[0] !== 'TERMINATED') rc.cancelled = true;
        return { code: 200, body: {} };
      case 'GET /api/2.0/preview/scim/v2/Me':
        return { code: 200, body: { userName: WS.user, displayName: 'Anna Kovacs', active: true } };
    }
    return err(404, 'ENDPOINT_NOT_FOUND', "No API found for '" + method + ' ' + p[0].replace(/^\/api/, '') + "'");
  }
  WS.call = call; WS.runState = runState; WS.runNow = runNow; WS.runJson = runJson; WS.job = job; WS.runOf = runOf;

  // ════════════════════════════════════════════════════════════════ 4 ── HTTP request builder
  var PRE = [
    ['cat', 'List catalogs', 'GET', '/api/2.1/unity-catalog/catalogs', ''],
    ['jobs', 'List jobs', 'GET', '/api/2.2/jobs/list?limit=20', ''],
    ['run', 'Run a job now', 'POST', '/api/2.2/jobs/run-now', '{\n  "job_id": 815,\n  "job_parameters": {"table": "fact_orders"}\n}'],
    ['idem', 'Run now, idempotent', 'POST', '/api/2.2/jobs/run-now', '{\n  "job_id": 815,\n  "idempotency_token": "release-1.4.0-smoke"\n}'],
    ['get', 'Get a run', 'GET', '/api/2.2/jobs/runs/get?run_id=', ''],
    ['cancel', 'Cancel a run', 'POST', '/api/2.2/jobs/runs/cancel', '{"run_id": }'],
    ['me', 'Who am I?', 'GET', '/api/2.0/preview/scim/v2/Me', '']
  ];
  function snippets(m, path, body) {
    var url = path.split('?')[0], q = path.split('?')[1] || '', bj = null;
    try { bj = body.trim() ? JSON.parse(body) : null; } catch (e) { bj = null; }
    var params = {};
    if (q) q.split('&').forEach(function (kv) { var a = kv.split('='); params[a[0]] = a[1]; });
    var curl = 'curl -s -X ' + m + ' "$DATABRICKS_HOST' + path + '" \\\n  -H "Authorization: Bearer $DATABRICKS_TOKEN"' + (m === 'POST' ? ' \\\n  -H "Content-Type: application/json" \\\n  -d \'' + (bj ? JSON.stringify(bj) : body.replace(/\s+/g, ' ')) + '\'' : '');
    var py = 'import os, requests\n\nHOST = os.environ["DATABRICKS_HOST"]\nTOKEN = os.environ["DATABRICKS_TOKEN"]\n\nresp = requests.' + m.toLowerCase() + '(\n    f"{HOST}' + url + '",\n    headers={"Authorization": f"Bearer {TOKEN}"},\n' +
      (q ? '    params=' + JSON.stringify(params).replace(/"(\d+)"/g, '$1') + ',\n' : '') + (m === 'POST' ? '    json=' + (bj ? JSON.stringify(bj) : '{...}') + ',\n' : '') + '    timeout=30,\n)\nresp.raise_for_status()      # 4xx / 5xx -> exception\nprint(resp.json())';
    var cli, sdk;
    var rid = params.run_id || (bj && bj.run_id) || '<run_id>';
    if (/catalogs$/.test(url)) { cli = 'databricks catalogs list'; sdk = 'for c in w.catalogs.list():\n    print(c.name)'; }
    else if (/jobs\/list$/.test(url)) { cli = 'databricks jobs list' + (params.name ? ' --name ' + params.name : ''); sdk = 'for j in w.jobs.list(' + (params.name ? 'name="' + params.name + '"' : '') + '):\n    print(j.job_id, j.settings.name)'; }
    else if (/run-now$/.test(url)) { var jid = bj && bj.job_id !== undefined ? bj.job_id : '<job_id>'; cli = (bj && bj.job_parameters ? "databricks jobs run-now --json '" + JSON.stringify({ job_id: jid, job_parameters: bj.job_parameters }) + "'" : 'databricks jobs run-now ' + jid) + ' --no-wait'; sdk = 'waiter = w.jobs.run_now(job_id=' + jid + (bj && bj.job_parameters ? ', job_parameters=' + JSON.stringify(bj.job_parameters) : '') + (bj && bj.idempotency_token ? ', idempotency_token="' + bj.idempotency_token + '"' : '') + ')\nprint(waiter.run_id)          # .result() would wait for the end'; }
    else if (/runs\/get$/.test(url)) { cli = 'databricks jobs get-run ' + rid; sdk = 'run = w.jobs.get_run(run_id=' + rid + ')\nprint(run.state.life_cycle_state, run.state.result_state)'; }
    else if (/runs\/cancel$/.test(url)) { cli = 'databricks jobs cancel-run ' + rid; sdk = 'w.jobs.cancel_run(run_id=' + rid + ')'; }
    else if (/Me$/.test(url)) { cli = 'databricks current-user me'; sdk = 'print(w.current_user.me().user_name)'; }
    else { cli = '# no CLI command for this path\ndatabricks api ' + m.toLowerCase() + ' ' + path.replace(/^\/api/, '/api'); sdk = '# any endpoint: the low-level client\nw.api_client.do("' + m + '", "' + path + '")'; }
    return { curl: curl, py: py, cli: cli, sdk: 'from databricks.sdk import WorkspaceClient\nw = WorkspaceClient()        # host + credentials from env or ~/.databrickscfg\n\n' + sdk };
  }
  SC.push({
    id: 'http', icon: '📡', title: 'Send a REST request', sub: 'Pick a method and an endpoint, add a token or not, edit the body, send. A small fake workspace answers, and its job runs move from PENDING to TERMINATED.',
    thumb: '<div class="dv-th"><span class="run">POST /jobs/run-now</span><i>→</i><span class="ok">200</span></div>',
    steps: [
      function (el) {
        var box = h(title('Talk to the workspace <em>over HTTP</em>', 'Every button in the UI, every CLI command and every SDK call ends up as one of these requests.') +
          '<div class="dv-ctl" id="hp"></div>' +
          '<div class="dv-g2w"><div><div class="dv-req">' +
          '<span>method</span><div class="dv-url"><select class="dv-sel" id="hm"><option>GET</option><option>POST</option></select><span class="dv-mono">' + HOST.replace('https://', '') + '</span></div>' +
          '<span>path</span><input class="dv-in" id="hu" style="width:100%">' +
          '<span>token</span><select class="dv-sel" id="ht"><option value="pat">Authorization: Bearer dapi7f3c… (PAT)</option><option value="oauth">Authorization: Bearer eyJraWQ… (OAuth, 1 h)</option><option value="none">no Authorization header</option><option value="expired">Bearer dapi0000… (expired PAT)</option></select>' +
          '<span>body</span><textarea class="dv-in" id="hb" placeholder="GET requests have no body"></textarea></div>' +
          '<div class="dv-ctl"><button class="btn acc" id="hs">📨 Send</button><label><input type="checkbox" id="ha"> poll every 2 s</label><span class="dv-small">Runs in this workspace:</span><span class="dv-runs" id="hr"><span>none</span></span></div>' +
          '<div id="hx"></div></div>' +
          '<div><div id="hw"></div></div></div>');
        el.appendChild(box);
        var auto = null, last = null;
        box.querySelector('#hp').innerHTML = '<span class="dv-lab">try:</span>' + PRE.map(function (p) { return '<button class="btn" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('');
        function preset(k) {
          var p = PRE.filter(function (x) { return x[0] === k; })[0], lr = WS.runs[WS.runs.length - 1];
          box.querySelector('#hm').value = p[2];
          box.querySelector('#hu').value = p[3] + (k === 'get' ? (lr ? lr.run_id : '5551001') : '');
          box.querySelector('#hb').value = k === 'cancel' ? '{"run_id": ' + (lr ? lr.run_id : 5551001) + '}' : p[4];
          snip();
        }
        box.querySelectorAll('#hp [data-p]').forEach(function (b) { b.onclick = function () { preset(b.dataset.p); }; });
        var tb = D.tabs(box, '#hx', [['curl', 'curl'], ['py', 'Python requests'], ['cli', 'Databricks CLI'], ['sdk', 'Python SDK']], function (t) {
          var s = snippets(box.querySelector('#hm').value, box.querySelector('#hu').value, box.querySelector('#hb').value);
          return D.code(s[t]).replace('max-height:330px', '');
        });
        function snip() { tb.redraw(); }
        ['#hm', '#hu', '#hb'].forEach(function (s) { box.querySelector(s).addEventListener('input', snip); box.querySelector(s).addEventListener('change', snip); });
        function drawRuns() {
          box.querySelector('#hr').innerHTML = WS.runs.length ? WS.runs.slice(-5).map(function (r) {
            var st = runState(r);
            return '<span title="job ' + r.job_id + '">' + r.run_id + ' <span class="dv-pill ' + (st[1] === 'SUCCESS' ? 'ok' : st[1] ? 'bad' : st[0] === 'RUNNING' ? 'run' : 'wait') + '">' + (st[1] || st[0]) + '</span></span>';
          }).join('') : '<span>none</span>';
        }
        function send(silent) {
          var m = box.querySelector('#hm').value, u = box.querySelector('#hu').value.trim(), t = box.querySelector('#ht').value, b = box.querySelector('#hb').value;
          var res = call(m, u, t, b);
          last = { m: m, u: u, t: t, b: b };
          var auth = t === 'none' ? '' : 'Authorization: Bearer ' + (t === 'pat' ? 'dapi7f3c••••••••' : t === 'oauth' ? 'eyJraWQiOi••••••••' : 'dapi0000••••••••') + '\n';
          var reqTxt = '<span class="b">' + m + ' ' + esc(u) + ' HTTP/1.1</span>\nHost: ' + HOST.replace('https://', '') + '\n' + esc(auth) + (m === 'POST' ? 'Content-Type: application/json\n\n' + esc(b) : '');
          var cls = res.code < 300 ? 's2' : res.code < 500 ? 's4' : 's5';
          var reason = { 200: 'OK', 400: 'Bad Request', 401: 'Unauthorized', 403: 'Forbidden', 404: 'Not Found' }[res.code];
          var note = res.code === 200 ? (res.again ? '♻️ Same <b>idempotency_token</b> as before: the workspace returned the <b>existing</b> run instead of starting a second one. Safe to retry after a network error.' :
            /run-now/.test(u) ? '▶ A new run was created. It starts PENDING. Send <b>Get a run</b> (or tick poll) to watch it move to RUNNING and TERMINATED.' : /runs\/get/.test(u) ? 'Read <span class="mono">state.life_cycle_state</span> until it is TERMINATED, then <span class="mono">result_state</span> tells you SUCCESS or FAILED.' : 'GET only reads. Send it 10 times, nothing changes: GET is <b>safe</b> and idempotent.') :
            res.code === 401 ? 'No credentials: the workspace does not know who you are.' : res.code === 403 ? 'A token was sent, but it is expired or revoked. Create a new one (or let OAuth refresh it).' : res.code === 404 ? 'Typo in the path, wrong API version, or wrong method for this path.' : 'The request reached the API but a field is missing or wrong. Read <span class="mono">message</span>.';
          box.querySelector('#hw').innerHTML = '<div class="dv-small">request</div><pre class="dv-code" style="max-height:150px">' + reqTxt + '</pre>' +
            '<div style="text-align:center;font-family:var(--hand);font-size:20px;color:var(--soft)">⇣ ' + (res.code < 300 ? 'response' : 'error response') + '</div>' +
            '<div><span class="dv-status ' + cls + '">' + res.code + ' ' + reason + '</span> <span class="dv-small">Content-Type: application/json</span></div>' +
            '<pre class="dv-code" style="margin-top:4px;max-height:250px">' + D.json(res.body) + '</pre><div class="verdict ' + (res.code < 300 ? 'good' : 'bad') + '">' + note + '</div>';
          drawRuns();
          if (!silent) snip();
        }
        box.querySelector('#hs').onclick = function () { send(); };
        box.querySelector('#ha').onchange = function (e) {
          if (auto) { clearInterval(auto); auto = null; }
          if (e.target.checked) auto = setInterval(function () { if (!document.body.contains(box)) { clearInterval(auto); return; } drawRuns(); if (last && /runs\/get/.test(last.u)) send(true); }, 2000);
        };
        preset('cat');
        send();
        box.querySelector('#hw').insertAdjacentHTML('beforeend', '<div class="verdict">Now try: <b>no token</b> · a typo in the path · <b>Run a job now</b> twice · <b>Run now, idempotent</b> twice · <b>Get a run</b> a few seconds later · job <span class="mono">790</span> fails.</div>');
      },
      function (el) {
        el.appendChild(h(title('Read an HTTP exchange <em>like a pro</em>') +
          '<table class="tbl xt"><tr><th>Part</th><th>Example</th><th>What it means</th></tr>' +
          '<tr><td><b>Method</b></td><td class="mono">GET · POST · PATCH · DELETE</td><td>GET reads (safe, repeatable). POST creates or triggers (a new run each time). PATCH changes part of an object. DELETE removes.</td></tr>' +
          '<tr><td><b>URL</b></td><td class="mono">https://&lt;host&gt;/api/2.2/jobs/list?limit=20</td><td>workspace host + API version + resource + query parameters</td></tr>' +
          '<tr><td><b>Headers</b></td><td class="mono">Authorization: Bearer &lt;token&gt;</td><td>who you are. Content-Type: application/json for a JSON body</td></tr>' +
          '<tr><td><b>Body</b></td><td class="mono">{"job_id": 815}</td><td>the input of POST / PATCH, as JSON</td></tr>' +
          '<tr><td><b>Status code</b></td><td class="mono">200 · 400 · 401 · 403 · 404 · 429 · 500</td><td>2xx worked · 4xx your request is wrong (401 no or bad credentials, 403 not allowed, 404 no such path, 429 slow down) · 5xx server problem, retry later</td></tr>' +
          '<tr><td><b>Response body</b></td><td class="mono">{"run_id": 5551001}</td><td>JSON. Errors have <span class="mono">error_code</span> and <span class="mono">message</span></td></tr></table>' +
          '<div class="callout sk thin"><b>Idempotent</b> = doing it twice has the same effect as doing it once. GET, PUT and DELETE are idempotent; POST usually is not, so <span class="mono">jobs/run-now</span> accepts an <span class="mono">idempotency_token</span>: retry with the same token and you get the same run back.</div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'dv-http', q: 'A deploy script calls `POST /api/2.2/jobs/run-now`, the network drops, and the script retries. How do you make sure the job does not run twice?',
          options: ['Use GET instead of POST', 'Send the same `idempotency_token` in both requests', 'Add `?limit=1` to the URL', 'Use a PAT instead of OAuth'], correct: 1,
          why: 'With an idempotency token the workspace returns the run that the first request created instead of starting a second one. Run-now must stay a POST because it changes state.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 5 ── authentication flows
  var FLOWS = {
    pat: { name: 'Personal access token', actors: ['🙋 You (browser)', '🏢 Workspace', '💻 Script / CLI'],
      msgs: [[0, 1, 'Settings → Developer → Access tokens → Generate'], [1, 0, 'dapi7f3c… (shown once!)'], [0, 2, 'save: ~/.databrickscfg or DATABRICKS_TOKEN'], [2, 1, 'GET /api/… Authorization: Bearer dapi…'], [1, 2, '200 OK, acting as you']],
      facts: [['Who logs in', 'a person, once, in the UI'], ['Token', 'a long random string <span class="mono">dapi…</span>'], ['Lifetime', 'you choose (for example 90 days); admins can cap it'], ['Stored in', '<span class="mono">~/.databrickscfg</span> (token = …) or env <span class="mono">DATABRICKS_TOKEN</span>'], ['Good for', 'quick tests, legacy tools. Treat it like a password.']] },
    u2m: { name: 'OAuth user-to-machine (U2M)', actors: ['🙋 You', '💻 CLI / SDK', '🔐 Workspace OAuth', '🏢 Workspace API'],
      msgs: [[0, 1, 'databricks auth login --host …'], [1, 2, 'open browser: /oidc/v1/authorize'], [0, 2, 'log in with SSO, approve'], [2, 1, 'authorization code → localhost'], [1, 2, 'POST /oidc/v1/token (code)'], [2, 1, 'access token (1 h) + refresh token'], [1, 3, 'Bearer eyJ… (access token)'], [1, 2, 'after 1 h: refresh, no browser']],
      facts: [['Who logs in', 'a person, in the browser, with SSO / MFA'], ['Token', 'short-lived OAuth access token + refresh token'], ['Lifetime', 'access token 1 hour, refreshed automatically'], ['Stored in', 'profile in <span class="mono">~/.databrickscfg</span> (auth_type = databricks-cli), tokens in <span class="mono">~/.databricks/token-cache.json</span>'], ['Good for', 'people on a laptop: CLI, SDK, IDE. Recommended over PATs.']] },
    m2m: { name: 'OAuth machine-to-machine (M2M)', actors: ['🛡️ Admin', '🤖 CI runner (service principal)', '🔐 Workspace OAuth', '🏢 Workspace API'],
      msgs: [[0, 3, 'create service principal retail-cicd'], [3, 0, 'OAuth secret: client id + secret'], [0, 1, 'store as CI secrets'], [1, 2, 'POST /oidc/v1/token client_credentials'], [2, 1, 'access token (1 h)'], [1, 3, 'Bearer eyJ…, acting as retail-cicd'], [1, 2, 'after 1 h: new token with the secret']],
      facts: [['Who logs in', 'nobody: a service principal (a non-human identity)'], ['Token', 'OAuth access token from client id + client secret'], ['Lifetime', 'access token 1 hour; the secret lives until it expires or is deleted'], ['Stored in', 'CI secrets → env <span class="mono">DATABRICKS_CLIENT_ID</span>, <span class="mono">DATABRICKS_CLIENT_SECRET</span>'], ['Good for', 'CI/CD, scheduled automation, production deploys']] }
  };
  SC.push({
    id: 'auth', icon: '🔐', title: 'PAT vs OAuth', sub: 'Step through how a personal access token, OAuth for users and OAuth for service principals get a token. Then move the clock and see which calls still work.',
    thumb: '<div class="dv-th"><span>PAT</span><span class="run">U2M</span><span class="ok">M2M</span></div>',
    steps: [
      function (el) {
        var box = h(title('Who logs in, and <em>with what?</em>', 'Pick a method and press ▶ next message. The arrows are the real exchanges, simplified.') +
          '<div class="dv-ctl">' + D.seg('fl', [['pat', '🔑 PAT'], ['u2m', '🙋 OAuth U2M'], ['m2m', '🤖 OAuth M2M']], 'pat') + '<button class="btn acc" id="an">▶ next message</button><button class="btn" id="aa">show all</button></div>' +
          '<div class="dv-g2w"><div class="dv-seq" id="aq"></div><div id="af"></div></div>');
        el.appendChild(box);
        var fl = 'pat', k = 0;
        function draw() {
          var f = FLOWS[fl], n = f.actors.length;
          var html = '<div class="dv-actors" style="grid-template-columns:repeat(' + n + ',1fr)">' + f.actors.map(function (a) { var p = a.split(' '); return '<div><b>' + p[0] + '</b>' + p.slice(1).join(' ') + '</div>'; }).join('') + '</div><div class="dv-msgs">';
          f.msgs.forEach(function (m, i) {
            var a = (m[0] + 0.5) / n * 100, b = (m[1] + 0.5) / n * 100, l = Math.min(a, b), w = Math.abs(a - b);
            html += '<div class="dv-msg' + (i >= k ? ' dv-hide' : '') + (i === k - 1 ? ' dv-now' : '') + '"><div class="dv-ar ' + (b > a ? 'r' : 'l') + '" style="left:' + l + '%;width:' + w + '%"></div><div class="dv-ml" style="left:' + (l + w / 2) + '%">' + (i + 1) + '. ' + esc(m[2]) + '</div></div>';
          });
          box.querySelector('#aq').innerHTML = html + '</div>';
          box.querySelector('#af').innerHTML = '<div class="dv-box"><h4>' + f.name + '</h4><table class="dv-res">' + f.facts.map(function (x) { return '<tr><th style="width:110px;font-size:17px">' + x[0] + '</th><td>' + x[1] + '</td></tr>'; }).join('') + '</table></div>';
        }
        D.onSeg(box, 'fl', function (v) { fl = v; k = 0; draw(); });
        box.querySelector('#an').onclick = function () { k = Math.min(FLOWS[fl].msgs.length, k + 1); draw(); };
        box.querySelector('#aa').onclick = function () { k = FLOWS[fl].msgs.length; draw(); };
        draw();
      },
      function (el) {
        var box = h(title('Move the <em>clock</em>', 'Three scripts call the API at the time on the clock. Jump forward and call again.') +
          '<div class="dv-ctl"><span class="dv-lab">clock:</span><b class="dv-kv" id="ck"></b><button class="btn" data-dt="1">+1 hour</button><button class="btn" data-dt="24">+1 day</button><button class="btn" data-dt="720">+30 days</button><button class="btn" data-dt="2160">+90 days</button>' +
          '<button class="btn acc" id="cc">📨 call the API</button><button class="btn" id="cr">🗑 revoke / delete all credentials</button><button class="btn" id="c0">↺</button>' +
          '<label>PAT lifetime <select class="dv-sel" id="cl"><option value="30">30 days</option><option value="90" selected>90 days</option></select></label></div>' +
          '<div id="cb"></div><pre class="dv-code" id="co" style="height:190px"></pre>');
        el.appendChild(box);
        var t, st, log;
        function reset() { t = 0; st = { pat: { exp: 90 * 24, ok: true }, u2m: { acc: 1, ok: true }, m2m: { acc: 1, ok: true } }; log = []; }
        reset();
        function bar(name, left, total, color, txt) { return '<div class="dv-life"><b>' + name + '</b><div class="dv-bar"><i style="width:' + Math.max(0, Math.min(100, left / total * 100)) + '%;background:' + color + '"></i></div><span class="dv-small">' + txt + '</span></div>'; }
        function draw() {
          box.querySelector('#ck').textContent = 'day ' + Math.floor(t / 24) + ', ' + (t % 24) + ':00';
          var pl = st.pat.exp - t, ul = st.u2m.acc - t, ml = st.m2m.acc - t;
          box.querySelector('#cb').innerHTML = bar('🔑 PAT', st.pat.ok ? pl : 0, +box.querySelector('#cl').value * 24, 'var(--gold)', !st.pat.ok ? 'revoked' : pl > 0 ? Math.ceil(pl / 24) + ' days left' : 'expired') +
            bar('🙋 U2M access', st.u2m.ok ? ul : 0, 1, 'var(--blue)', !st.u2m.ok ? 'logged out' : ul > 0 ? 'valid' : 'expired (refresh ok)') +
            bar('🤖 M2M access', st.m2m.ok ? ml : 0, 1, 'var(--green)', !st.m2m.ok ? 'secret deleted' : ml > 0 ? 'valid' : 'expired (secret ok)');
          box.querySelector('#co').innerHTML = log.slice(-9).join('\n') || '<span class="dim"># press 📨 call the API</span>';
        }
        box.querySelectorAll('[data-dt]').forEach(function (b) { b.onclick = function () { t += +b.dataset.dt; draw(); }; });
        box.querySelector('#cl').onchange = function () { st.pat.exp = +box.querySelector('#cl').value * 24; draw(); };
        box.querySelector('#c0').onclick = function () { reset(); box.querySelector('#cl').value = '90'; draw(); };
        box.querySelector('#cr').onclick = function () { st.pat.ok = st.u2m.ok = st.m2m.ok = false; log.push('<span class="w">admin: PAT revoked, user session revoked, service principal secret deleted</span>'); draw(); };
        box.querySelector('#cc').onclick = function () {
          var d = 'day ' + Math.floor(t / 24) + ' ' + (t % 24) + ':00  ';
          log.push(d + (st.pat.ok && t < st.pat.exp ? '<span class="ok">PAT  → 200 OK</span>' : '<span class="bad">PAT  → 403 Invalid access token. Generate a new PAT and update every place that stores it.</span>'));
          if (!st.u2m.ok) log.push(d + '<span class="bad">U2M  → no valid session: run databricks auth login again</span>');
          else if (t < st.u2m.acc) log.push(d + '<span class="ok">U2M  → 200 OK</span>');
          else { st.u2m.acc = t + 1; log.push(d + '<span class="u">U2M  → token expired, refreshed silently with the refresh token</span> <span class="ok">→ 200 OK</span>'); }
          if (!st.m2m.ok) log.push(d + '<span class="bad">M2M  → invalid_client: the secret was deleted. Create a new secret, update the CI secret.</span>');
          else if (t < st.m2m.acc) log.push(d + '<span class="ok">M2M  → 200 OK</span>');
          else { st.m2m.acc = t + 1; log.push(d + '<span class="u">M2M  → token expired, new token from client id + secret</span> <span class="ok">→ 200 OK</span>'); }
          draw();
        };
        draw();
      },
      function (el) {
        el.appendChild(h(title('One config, <em>every tool</em>', 'The CLI, the SDKs, Terraform and the VS Code extension all read the same settings ("unified authentication"), in this order: explicit arguments, environment variables, then a profile in <span class="mono">~/.databrickscfg</span>.') +
          '<div class="dv-g2"><pre class="dv-code"><span class="cm"># ~/.databrickscfg</span>\n[DEFAULT]                       <span class="cm"># PAT profile</span>\nhost  = ' + HOST + '\ntoken = dapi7f3c…\n\n[dev]                           <span class="cm"># OAuth U2M, from: databricks auth login --profile dev</span>\nhost      = ' + HOST + '\nauth_type = databricks-cli\n\n[cicd]                          <span class="cm"># OAuth M2M, a service principal</span>\nhost          = ' + HOST + '\nclient_id     = 6f1c…\nclient_secret = dose…</pre>' +
          '<pre class="dv-code"><span class="cm"># the same, as environment variables (CI)</span>\nexport DATABRICKS_HOST=' + HOST + '\nexport DATABRICKS_TOKEN=dapi7f3c…           <span class="cm"># PAT</span>\n<span class="cm"># or</span>\nexport DATABRICKS_CLIENT_ID=6f1c…\nexport DATABRICKS_CLIENT_SECRET=dose…     <span class="cm"># M2M</span>\n\n<span class="cm"># pick a profile</span>\ndatabricks jobs list -p dev\nexport DATABRICKS_CONFIG_PROFILE=dev\nw = WorkspaceClient(profile="dev")\n\n<span class="cm"># inside a Databricks notebook: nothing to set</span>\nw = WorkspaceClient()</pre></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'dv-auth', q: 'A GitHub Actions workflow must deploy to production every night. Which credential should it use?',
          options: ['The PAT of the lead engineer, stored as a GitHub secret', 'OAuth M2M with a service principal: client id and secret stored as GitHub secrets', 'OAuth U2M with `databricks auth login` in the workflow', 'No credential: GitHub is trusted by Databricks'], correct: 1,
          why: 'Automation should not depend on a person. A service principal has its own identity and permissions, and M2M OAuth gives it short-lived tokens. U2M needs a browser; a personal PAT breaks when the person leaves.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 6 ── CLI terminal
  var CHIPS = ['databricks --version', 'databricks jobs list', 'databricks auth login --host ' + HOST, 'databricks auth profiles', 'databricks auth describe', 'databricks current-user me', 'databricks catalogs list',
    'databricks jobs run-now 815', 'databricks jobs get-run 5551001', 'databricks fs ls dbfs:/Volumes/dev/retail/landing', 'databricks secrets list-scopes',
    'databricks bundle validate -t dev', 'databricks bundle deploy -t dev', 'databricks bundle summary -t dev', 'databricks bundle run retail_job -t dev', 'databricks bundle deploy -t prod', 'databricks bundle destroy -t dev --auto-approve', 'clear'];
  function pad(s, n) { s = String(s); return s + new Array(Math.max(1, n - s.length + 1)).join(' '); }
  var BUNDLE_T = {
    dev: { mode: 'development', prefix: '[dev anna] ', root: '/Workspace/Users/anna@retail.example/.bundle/retail_project/dev', cat: 'dev', sched: 'PAUSED', runas: 'anna@retail.example' },
    staging: { mode: '', prefix: '[staging] ', root: '/Workspace/Shared/.bundle/retail_project/staging', cat: 'staging', sched: 'PAUSED', runas: 'anna@retail.example' },
    prod: { mode: 'production', prefix: '', root: '/Workspace/Shared/.bundle/retail_project/prod', cat: 'prod', sched: 'UNPAUSED', runas: 'retail-cicd (service principal)' }
  };
  WS.BUNDLE_T = BUNDLE_T;
  SC.push({
    id: 'cli', icon: '⌨️', title: 'The Databricks CLI', sub: 'A terminal connected to the fake workspace. Log in, list catalogs and jobs, start a run, and validate, deploy, run and destroy a bundle.',
    thumb: '<div class="dv-th"><span class="dark">$ databricks bundle deploy -t dev</span></div>',
    steps: [
      function (el) {
        var box = h(title('Type, <em>don\'t click</em>', 'Click a chip to fill the prompt, or type. ↑ recalls history. Start without logging in to see the error first.') +
          '<div class="dv-chipsx" id="cx"></div><div class="dv-term" id="ct"></div><div class="verdict" id="cv">Not logged in. Most commands fail until you run <span class="mono">databricks auth login</span> (OAuth) or <span class="mono">databricks configure</span> (PAT).</div>');
        el.appendChild(box);
        var term = box.querySelector('#ct'), hist = [], hi = 0, prompt = null;
        var S2 = { auth: false, profiles: [], scopes: ['retail'] };
        box.querySelector('#cx').innerHTML = CHIPS.map(function (c) { return '<button>' + esc(c) + '</button>'; }).join('');
        box.querySelectorAll('#cx button').forEach(function (b) { b.onclick = function () { var i = term.querySelector('input'); i.value = b.textContent; i.focus(); }; });
        function out(s) { var inl = term.querySelector('.dv-inl'); var d = document.createElement('div'); d.innerHTML = s; term.insertBefore(d, inl); term.scrollTop = term.scrollHeight; }
        function later(lines, ms, done) { var i = 0; (function nx() { if (i >= lines.length) { if (done) done(); return; } out(lines[i++]); setTimeout(nx, ms); })(); }
        function verdict(t, c) { var v = box.querySelector('#cv'); v.innerHTML = t; v.className = 'verdict ' + (c || ''); }
        var NOAUTH = '<span class="e">Error: default auth: cannot configure default credentials, please check https://docs.databricks.com/en/dev-tools/auth.html#databricks-client-unified-authentication to configure credentials for your preferred authentication method.</span>';
        function flag(a, f) { var i = a.indexOf(f); return i >= 0 ? a[i + 1] : null; }
        function exec(line) {
          var a = line.trim().split(/\s+/);
          if (!line.trim()) return;
          if (a[0] === 'clear') { term.querySelectorAll('div:not(.dv-inl)').forEach(function (d) { d.remove(); }); return; }
          if (a[0] !== 'databricks') { out('<span class="e">zsh: command not found: ' + esc(a[0]) + '</span>'); return; }
          var c = a[1], sub = a[2];
          if (c === '--version' || c === '-v') { out('Databricks CLI v1.2.1'); return; }
          if (!c || c === '-h' || c === 'help' || c === '--help') { out('Usage:\n  databricks [command]\n\n<span class="b">Workspace</span>   workspace, repos, secrets, fs\n<span class="b">Compute/Jobs</span> jobs, pipelines, clusters\n<span class="b">Unity Catalog</span> catalogs, schemas, tables, volumes\n<span class="b">Developer</span>   bundle, sync, api\n<span class="b">Auth</span>        auth login | profiles | describe | token, configure, current-user'); return; }
          if (c === 'auth' && sub === 'login') {
            var host = flag(a, '--host') || HOST, prof = flag(a, '--profile') || flag(a, '-p') || 'DEFAULT';
            later(['Opening ' + esc(host) + '/oidc/v1/authorize?… in your browser', '<span class="d">… waiting for you to log in (SSO) …</span>', 'Profile <span class="b">' + esc(prof) + '</span> was successfully saved'], 450, function () {
              S2.auth = true; if (S2.profiles.indexOf(prof) < 0) S2.profiles.push(prof);
              verdict('✅ Logged in with <b>OAuth U2M</b>. The profile in <span class="mono">~/.databrickscfg</span> has <span class="mono">auth_type = databricks-cli</span>; tokens are cached and refreshed for you.', 'good');
            });
            return;
          }
          if (c === 'configure') { out('Databricks host: <span class="d">(press Enter for ' + HOST + ')</span>'); prompt = 'host'; return; }
          if (c === 'auth' && sub === 'profiles') { out(pad('Name', 12) + pad('Host', 60) + 'Valid'); (S2.profiles.length ? S2.profiles : []).forEach(function (p) { out(pad(p, 12) + pad(HOST, 60) + '<span class="p">YES</span>'); }); if (!S2.profiles.length) out('<span class="d">(no profiles yet)</span>'); return; }
          if (c === 'auth' && sub === 'describe') { if (!S2.auth) { out(NOAUTH); return; } out('Host: ' + HOST + '\nUser: ' + WS.user + '\nAuthenticated with: ' + (S2.pat ? 'pat' : 'databricks-cli') + '\n-----\nCurrent configuration:\n  ✓ host: ' + HOST + ' (from ~/.databrickscfg config file)\n  ✓ profile: ' + S2.profiles[0] + '\n  ✓ auth_type: ' + (S2.pat ? 'pat' : 'databricks-cli')); return; }
          if (!S2.auth) { out(NOAUTH); verdict('❌ No credentials found: no env vars, no profile. Run <span class="mono">databricks auth login --host …</span> first.', 'bad'); return; }
          var o = flag(a, '-o') || flag(a, '--output');
          if (c === 'current-user' && sub === 'me') { out(D.json({ userName: WS.user, displayName: 'Anna Kovacs', active: true }).replace(/<[^>]+>/g, '')); return; }
          if (c === 'catalogs' && sub === 'list') {
            if (o === 'json') { out(esc(JSON.stringify(WS.catalogs.map(function (x) { return { name: x.name, comment: x.comment }; }), null, 2))); return; }
            out('<span class="b">' + pad('Name', 10) + pad('Type', 18) + 'Comment</span>'); WS.catalogs.forEach(function (x) { out(pad(x.name, 10) + pad(x.name === 'samples' ? 'SYSTEM_CATALOG' : 'MANAGED_CATALOG', 18) + esc(x.comment)); }); return;
          }
          if (c === 'jobs' && sub === 'list') {
            if (o === 'json') { out(esc(JSON.stringify(WS.jobs.map(function (j) { return { job_id: j.job_id, settings: { name: j.name } }; }), null, 2))); return; }
            out('<span class="b">' + pad('ID', 8) + 'Name</span>'); WS.jobs.forEach(function (j) { out(pad(j.job_id, 8) + esc(j.name)); }); return;
          }
          if (c === 'jobs' && sub === 'run-now') {
            var id = +a[3];
            if (!WS.job(id)) { out('<span class="e">Error: Job ' + esc(a[3] || '') + ' does not exist.</span>'); return; }
            var r = WS.runNow(id, {}, null).run;
            if (a.indexOf('--no-wait') >= 0) { out(esc(JSON.stringify({ run_id: r.run_id, number_in_job: r.number_in_job }))); verdict('Started run ' + r.run_id + ' and returned at once. Check it with <span class="mono">databricks jobs get-run ' + r.run_id + '</span>.', 'good'); return; }
            out('<span class="d">Run ' + r.run_id + ' started: ' + HOST + '/jobs/' + id + '/runs/' + r.run_id + '</span>');
            var ticks = 0, iv = setInterval(function () {
              var stt = WS.runState(r); ticks++;
              out('<span class="d">' + stt[0] + (stt[1] ? ' ' + stt[1] : '') + '</span>');
              if (stt[0] === 'TERMINATED' || ticks > 20) { clearInterval(iv); out(esc(JSON.stringify({ run_id: r.run_id, state: { life_cycle_state: stt[0], result_state: stt[1] } }, null, 1))); verdict(stt[1] === 'SUCCESS' ? '✅ Without <span class="mono">--no-wait</span> the CLI waits for the run to finish: handy in CI.' : '❌ The run failed, and the CLI exits with an error: a CI step running it fails too.', stt[1] === 'SUCCESS' ? 'good' : 'bad'); }
            }, 2000);
            return;
          }
          if (c === 'jobs' && sub === 'get-run') { var rr = WS.runOf(+a[3]); if (!rr) { out('<span class="e">Error: Run ' + esc(a[3] || '') + ' does not exist.</span>'); return; } out(esc(JSON.stringify(WS.runJson(rr), null, 2))); return; }
          if (c === 'fs' && sub === 'ls') { out('part_0001.csv\npart_0002.csv\norders_dirty.csv'); return; }
          if (c === 'fs' && sub === 'cp') { out(esc(a[3] || '') + ' -> ' + esc(a[4] || '')); return; }
          if (c === 'secrets' && sub === 'list-scopes') { out('<span class="b">' + pad('Scope', 14) + 'Backend Type</span>'); S2.scopes.forEach(function (s) { out(pad(s, 14) + 'DATABRICKS'); }); return; }
          if (c === 'secrets' && sub === 'create-scope') { S2.scopes.push(a[3] || 'new_scope'); return; }
          if (c === 'secrets' && sub === 'put-secret') { return; }
          if (c === 'workspace' && sub === 'list') { out('<span class="b">' + pad('ID', 18) + pad('Type', 10) + 'Path</span>\n' + pad('1287346501', 18) + pad('DIRECTORY', 10) + '/Users/anna@retail.example/retail_project\n' + pad('1287346577', 18) + pad('NOTEBOOK', 10) + '/Users/anna@retail.example/scratch'); return; }
          if (c === 'repos' && sub === 'list') { out('<span class="b">' + pad('ID', 18) + pad('Branch', 22) + 'Path</span>\n' + pad('4417702', 18) + pad('feature/order-size', 22) + '/Workspace/Users/anna@retail.example/retail_project\n' + pad('4417999', 18) + pad('main', 22) + '/Workspace/Shared/retail_project_prod'); return; }
          if (c === 'bundle') {
            var tg = flag(a, '-t') || flag(a, '--target') || 'dev', T = BUNDLE_T[tg];
            if (sub === 'init') { later(['Template to use: <span class="b">default-python</span>', 'Unique name for this project: retail_project', '✨ Your new project has been created in the \'retail_project\' directory!'], 350); return; }
            if (!T) { out('<span class="e">Error: ' + esc(tg) + ': no such target. Available targets: dev, staging, prod</span>'); return; }
            if (sub === 'validate') { out('Name: retail_project\nTarget: ' + tg + '\nWorkspace:\n  Host: ' + HOST + '\n  User: ' + WS.user + '\n  Path: ' + T.root + '\n\n<span class="p">Validation OK!</span>'); verdict('validate resolves variables and targets and checks the YAML against the schema, <b>without</b> changing the workspace.', 'good'); return; }
            if (sub === 'deploy') {
              later(['Uploading bundle files to ' + T.root + '/files...', 'Deploying resources...', 'Updating deployment state...', '<span class="p">Deployment complete!</span>'], 380, function () {
                WS.deployed[tg] = true;
                verdict(tg === 'dev' ? '✅ Deployed to <b>dev</b> in development mode: the job is named <span class="mono">[dev anna] retail_nightly</span>, its schedule is paused, it runs as you.' : tg === 'prod' ? '⚠️ It worked, but in a real team <b>people do not deploy to prod from a laptop</b>: the prod target gives CAN_MANAGE only to the CI service principal, and the job runs as that principal. Let CI do it.' : '✅ Deployed to staging.', tg === 'prod' ? '' : 'good');
              });
              return;
            }
            if (sub === 'summary') {
              if (!WS.deployed[tg]) { out('<span class="w">Warning: nothing deployed to target ' + tg + ' yet</span>'); }
              out('Name: retail_project\nTarget: ' + tg + '\nResources:\n  Jobs:\n    retail_job:\n      Name: ' + T.prefix + 'retail_nightly\n      URL:  ' + HOST + '/jobs/' + (tg === 'prod' ? 802 : 790) + '\n  Pipelines:\n    retail_pipeline:\n      Name: ' + T.prefix + 'retail_gold\n      URL:  ' + HOST + '/pipelines/9c1e…'); return;
            }
            if (sub === 'run') {
              if (!WS.deployed[tg]) { out('<span class="e">Error: resource retail_job is not deployed. Run databricks bundle deploy -t ' + tg + ' first.</span>'); return; }
              later(['Run URL: ' + HOST + '/jobs/790/runs/' + (WS.next++), '', '<span class="d">' + new Date().toTimeString().slice(0, 8) + ' "' + T.prefix + 'retail_nightly" RUNNING</span>', '<span class="d">… unit_tests SUCCESS · ingest SUCCESS · quality_checks SUCCESS · gold_pipeline SUCCESS</span>', '<span class="p">"' + T.prefix + 'retail_nightly" TERMINATED SUCCESS</span>'], 500);
              return;
            }
            if (sub === 'destroy') {
              if (a.indexOf('--auto-approve') < 0) { out('The following resources will be deleted:\n  delete job retail_job\n  delete pipeline retail_pipeline\n\nAll files and directories at the following location will be deleted: ' + T.root + '\n\n<span class="w">Would you like to proceed? [y/n]: add --auto-approve to skip this question</span>'); return; }
              later(['Deleting files...', '<span class="p">Destroy complete!</span>'], 350, function () { WS.deployed[tg] = false; });
              return;
            }
          }
          out('<span class="e">Error: unknown command "' + esc(a.slice(1, 3).join(' ')) + '" for "databricks"</span>');
        }
        function promptInput(v) {
          if (prompt === 'host') { out(esc(v || HOST)); out('Personal access token: '); prompt = 'token'; return; }
          if (prompt === 'token') { out('<span class="d">' + (v ? '•'.repeat(Math.min(24, v.length)) : '(empty)') + '</span>'); prompt = null; if (!v) { out('<span class="e">Error: token is required</span>'); return; } S2.auth = true; S2.pat = true; if (S2.profiles.indexOf('DEFAULT') < 0) S2.profiles.push('DEFAULT'); verdict('🔑 Saved a <b>PAT</b> profile (host + token) to <span class="mono">[DEFAULT]</span> in ~/.databrickscfg. Works, but a PAT is a long-lived secret: prefer <span class="mono">auth login</span>.', 'good'); }
        }
        term.innerHTML = '<div class="d"># a fresh laptop: the CLI is installed, nothing is configured</div><div class="dv-inl"><span class="p">anna@laptop ~/retail_project $</span><input autocomplete="off" spellcheck="false"></div>';
        var inp = term.querySelector('input');
        inp.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') {
            var v = inp.value; inp.value = '';
            if (prompt) { promptInput(v.trim()); return; }
            out('<span class="p">$</span> ' + esc(v)); if (v.trim()) { hist.push(v); hi = hist.length; }
            try { exec(v); } catch (ex) { out('<span class="e">' + esc(String(ex)) + '</span>'); }
          } else if (e.key === 'ArrowUp') { if (hi > 0) { hi--; inp.value = hist[hi]; } e.preventDefault(); }
          else if (e.key === 'ArrowDown') { if (hi < hist.length - 1) { hi++; inp.value = hist[hi]; } else { hi = hist.length; inp.value = ''; } e.preventDefault(); }
          e.stopPropagation();
        });
        term.addEventListener('click', function () { inp.focus(); });
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'dv-cli', q: 'Which command checks a bundle\'s configuration for the prod target without changing anything in the workspace?',
          options: ['databricks bundle deploy -t prod --dry', 'databricks bundle validate -t prod', 'databricks bundle summary', 'databricks jobs list -t prod'], correct: 1,
          why: '`bundle validate` loads databricks.yml and the included files, resolves variables and the target, and reports errors. `deploy` uploads files and creates or updates resources.' }));
      }
    ]
  });
})();
