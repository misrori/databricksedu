/* Workspace API storyboard, frames 1-2: every client becomes a REST call (layers), build and send a request (request). */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc, A = window.WA, WS = A.WS;
  var SC = window.WA_SCENES = window.WA_SCENES || [];
  var J0 = WS.jobs[0].job_id;

  // ═══════════════════════════════════════════════════════════════ 1 · layers
  var TASKS = [
    ['list', 'List the jobs', 'GET', '/api/2.2/jobs/list', ''],
    ['run', 'Run job ' + J0, 'POST', '/api/2.2/jobs/run-now', '{"job_id": ' + J0 + '}'],
    ['cats', 'List the catalogs', 'GET', '/api/2.1/unity-catalog/catalogs', ''],
    ['create', 'Create a job', 'POST', '/api/2.2/jobs/create', '{"name": "clinic_ingest", "tasks": [{"task_key": "ingest", ...}]}']
  ];
  var SERVICE = { list: 'jobs', run: 'jobs', create: 'jobs', cats: 'uc' };
  var CLIENTS = [
    ['ui', '🖱️', 'Web UI', { list: 'open Jobs & Pipelines', run: 'click ▶ Run now', cats: 'open Catalog Explorer', create: 'Create → Job, fill the form' }],
    ['curl', '🐚', 'curl', { list: 'curl -H "Authorization: Bearer $DATABRICKS_TOKEN" \\\n  "$DATABRICKS_HOST/api/2.2/jobs/list"', run: 'curl -X POST -H "Authorization: Bearer $DATABRICKS_TOKEN" \\\n  "$DATABRICKS_HOST/api/2.2/jobs/run-now" -d \'{"job_id": ' + J0 + '}\'', cats: 'curl -H "Authorization: Bearer $DATABRICKS_TOKEN" \\\n  "$DATABRICKS_HOST/api/2.1/unity-catalog/catalogs"', create: 'curl -X POST ... "$DATABRICKS_HOST/api/2.2/jobs/create" -d @job.json' }],
    ['cli', '⌨️', 'CLI', { list: 'databricks jobs list', run: 'databricks jobs run-now ' + J0, cats: 'databricks catalogs list', create: 'databricks jobs create --json @job.json' }],
    ['sdk', '🐍', 'Python SDK', { list: 'for j in w.jobs.list(): ...', run: 'w.jobs.run_now(job_id=' + J0 + ')', cats: 'for c in w.catalogs.list(): ...', create: 'w.jobs.create(name="clinic_ingest", tasks=[...])' }],
    ['bundle', '📦', 'Bundles', { list: null, run: 'databricks bundle run clinic_job', cats: null, create: 'databricks bundle deploy   # first deploy creates it' }],
    ['tf', '🏗️', 'Terraform', { list: 'data "databricks_jobs" "all" {}', run: null, cats: 'data "databricks_catalogs" "all" {}', create: 'resource "databricks_job" "ingest" { ... }\nterraform apply' }]
  ];
  var NOPE = { bundle: 'Bundles deploy and run the resources they define. They do not browse the workspace.', tf: 'Terraform manages resources and reads data sources. Starting a run is not its job.' };

  function layersStage(el) {
    var box = h(title('Six clients, <em>one API</em>', 'Pick a task, then a client. Watch what leaves the client: the request is the same every time.') +
      '<div class="ctrls wa-seg" id="lt">' + TASKS.map(function (t, i) { return '<button class="btn' + (i ? '' : ' on') + '" data-v="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div>' +
      '<div class="wa-hub" id="lh"><div class="wa-hubcol" id="lc">' + CLIENTS.map(function (c) { return '<button class="wa-client" data-c="' + c[0] + '"><b>' + c[1] + '</b> ' + c[2] + '</button>'; }).join('') + '</div>' +
      '<div class="wa-hubmid"><div class="wa-api" id="lapi"><b>REST API</b><small>https://&lt;workspace&gt;/api/…</small><div class="wa-apichk"><span>🔑 who?</span><span>🧭 which endpoint?</span><span>📋 valid body?</span></div></div></div>' +
      '<div class="wa-hubcol r"><div class="wa-svc" id="sv-jobs">⚙️ Lakeflow Jobs</div><div class="wa-svc" id="sv-uc">🗂️ Unity Catalog</div><div class="wa-svc" id="sv-sql">🏭 SQL warehouses</div><div class="wa-svc" id="sv-ws">📁 Workspace files</div></div></div>' +
      '<div class="ctrls"><button class="btn acc" id="lall">⚡ All clients at once</button><span class="pf-small">or click one client on the left</span></div>' +
      '<div class="wa-two"><div><div class="wa-lab">what you type / do</div><div id="lsrc">' + A.code('# pick a client', 'sh') + '</div></div><div><div class="wa-lab">what goes over the wire</div><div id="lreq"></div></div></div>' +
      '<div class="verdict" id="lv">The web UI, curl, the CLI, the SDK, bundles and Terraform all end up sending HTTPS requests to the same REST API.</div>');
    el.appendChild(box);
    var task = 'list', stage = box.querySelector('#lh');
    function T() { return TASKS.filter(function (t) { return t[0] === task; })[0]; }
    function reqText() { var t = T(); return '<pre class="wa-http"><b>' + t[2] + ' ' + t[3] + '</b>\nHost: ' + WS.short + '\nAuthorization: Bearer ••••••••' + (t[4] ? '\nContent-Type: application/json\n\n' + esc(t[4]) : '') + '</pre>'; }
    function lines() {
      var api = box.querySelector('#lapi'), sv = box.querySelector('#sv-' + SERVICE[task]);
      A.wires(stage, CLIENTS.map(function (c) { return [box.querySelector('[data-c="' + c[0] + '"]'), api, c[3][task] ? '' : 'off']; }).concat([[api, sv, 'hot']]));
      box.querySelectorAll('.wa-svc').forEach(function (s) { s.classList.toggle('on', s === sv); });
      box.querySelectorAll('.wa-client').forEach(function (b) { b.classList.toggle('off', !CLIENTS.filter(function (c) { return c[0] === b.dataset.c; })[0][3][task]); });
    }
    function fire(ids) {
      A.run(box, function (chk, sleep) {
        var api = box.querySelector('#lapi'), sv = box.querySelector('#sv-' + SERVICE[task]), t = T();
        var ok = ids.filter(function (id) { return CLIENTS.filter(function (c) { return c[0] === id; })[0][3][task]; });
        if (ids.length === 1) {
          var c = CLIENTS.filter(function (x) { return x[0] === ids[0]; })[0];
          box.querySelector('#lsrc').innerHTML = c[3][task] ? A.code(c[3][task], c[0] === 'sdk' ? 'py' : 'sh') : A.code('# ' + NOPE[c[0]], 'sh');
          if (!ok.length) { A.say(box.querySelector('#lv'), '🚫 ' + NOPE[c[0]], 'warn'); return; }
        } else box.querySelector('#lsrc').innerHTML = A.code(CLIENTS.filter(function (c) { return c[3][task]; }).map(function (c) { return '# ' + c[2] + '\n' + c[3][task]; }).join('\n'), 'sh');
        box.querySelector('#lreq').innerHTML = '<div class="wa-ghost">…</div>';
        api.classList.remove('stamp');
        return Promise.all(ok.map(function (id, i) {
          return sleep(i * 120).then(function () { return A.hop(stage, box.querySelector('[data-c="' + id + '"]'), api, '<span class="wa-m ' + t[2] + '">' + t[2] + '</span> ' + t[3].replace('/api/', ''), { dur: 900 }); });
        })).then(function () {
          chk(); api.classList.add('stamp');
          box.querySelector('#lreq').innerHTML = reqText();
          return A.hop(stage, api, sv, '⚙️', { dur: 500, arc: 0 });
        }).then(function () {
          chk(); sv.classList.add('flash2'); setTimeout(function () { sv.classList.remove('flash2'); }, 700);
          return A.hop(stage, sv, api, '200 OK', { dur: 500, arc: 0, cls: 'ok' });
        }).then(function () {
          chk();
          A.say(box.querySelector('#lv'), ok.length > 1 ? '✅ ' + ok.length + ' clients, <b>one</b> request: <span class="mono">' + t[2] + ' ' + t[3] + '</span>. The clients differ in how much work they do for you before and after it.'
            : '✅ The ' + CLIENTS.filter(function (c) { return c[0] === ok[0]; })[0][2] + ' sent <span class="mono">' + t[2] + ' ' + t[3] + '</span>. Try another client: same request.', 'good');
        });
      });
    }
    A.pick(box, '#lt button', function (v) { task = v; lines(); box.querySelector('#lreq').innerHTML = reqText(); });
    box.querySelectorAll('.wa-client').forEach(function (b) { b.onclick = function () { fire([b.dataset.c]); }; });
    box.querySelector('#lall').onclick = function () { fire(CLIENTS.map(function (c) { return c[0]; })); };
    [30, 450].forEach(function (ms) { setTimeout(function () { if (box.isConnected) { lines(); box.querySelector('#lreq').innerHTML = reqText(); } }, ms); });
    var ro = window.ResizeObserver ? new ResizeObserver(function () { if (box.isConnected) lines(); else ro.disconnect(); }) : null;
    if (ro) ro.observe(stage);
  }

  var FEATS = [
    ['url', 'builds the URL, headers and JSON body'],
    ['cred', 'finds credentials (env vars, ~/.databrickscfg)'],
    ['oauth', 'gets and refreshes OAuth tokens'],
    ['page', 'follows next_page_token for you'],
    ['wait', 'waits for long operations (runs, warehouses)'],
    ['retry', 'retries 429 / 503 with backoff'],
    ['typed', 'typed objects and error classes'],
    ['pretty', 'tables and -o json for the terminal'],
    ['state', 'remembers what it deployed, updates or deletes it']
  ];
  var TOOLS = {
    curl: { n: '🐚 curl', f: [], stack: ['your shell script', 'curl', 'HTTPS', 'REST API'] },
    cli: { n: '⌨️ CLI', f: ['url', 'cred', 'oauth', 'page', 'wait', 'retry', 'pretty'], stack: ['databricks jobs list', 'Databricks CLI (a Go program)', 'Databricks SDK for Go', 'HTTPS', 'REST API'] },
    sdk: { n: '🐍 SDK', f: ['url', 'cred', 'oauth', 'page', 'wait', 'retry', 'typed'], stack: ['your Python code', 'databricks-sdk (Python)', 'HTTPS', 'REST API'] },
    bundle: { n: '📦 Bundles', f: ['url', 'cred', 'oauth', 'wait', 'retry', 'pretty', 'state'], stack: ['databricks.yml', 'databricks bundle … (part of the CLI)', 'deployment engine + Go SDK', 'HTTPS', 'REST API'] }
  };
  function peel(el) {
    var box = h(title('Peel the <em>layers</em>', 'Pick a tool. Its stack builds from the top, then the list shows what it does for you. curl does nothing for you: that is why it is a good teacher.') +
      '<div class="ctrls wa-seg" id="pt">' + Object.keys(TOOLS).map(function (k, i) { return '<button class="btn' + (i ? '' : ' on') + '" data-v="' + k + '">' + TOOLS[k].n + '</button>'; }).join('') + '</div>' +
      '<div class="wa-two"><div><div class="wa-lab">the stack</div><div class="wa-stack" id="ps"></div></div><div><div class="wa-lab">what it does for you</div><ul class="wa-feats" id="pf"></ul></div></div>' +
      '<div class="callout sk thin" id="pc"></div>');
    el.appendChild(box);
    var NOTE = {
      curl: 'With curl <b>you</b> are the client library: you put the token in the header, follow <span class="mono">next_page_token</span>, poll runs and decide when to retry. Great for learning and quick checks.',
      cli: 'The CLI is a Go program built on the Databricks SDK for Go. Every command maps to one REST endpoint (or a few, for paging and waiting). <span class="mono">--debug</span> shows the requests.',
      sdk: 'The Python SDK has one method per endpoint, generated from the same API spec as the CLI. It returns dataclasses, raises typed errors and pages lazily.',
      bundle: 'Bundles are part of the CLI. They compare <span class="mono">databricks.yml</span> with what they deployed last time and send create, update or delete calls: the same REST API again.'
    };
    function draw(k) {
      A.run(box, function (chk, sleep) {
        var t = TOOLS[k], st = box.querySelector('#ps'), fl = box.querySelector('#pf');
        st.innerHTML = ''; fl.innerHTML = FEATS.map(function (f) { return '<li data-f="' + f[0] + '">' + f[1] + '</li>'; }).join('');
        box.querySelector('#pc').innerHTML = NOTE[k];
        var p = Promise.resolve();
        t.stack.forEach(function (s, i) {
          p = p.then(function () { return sleep(i ? 260 : 60); }).then(function () {
            var d = document.createElement('div'); d.className = 'wa-layer l' + i + (i === t.stack.length - 1 ? ' api' : ''); d.style.marginLeft = (i * 10) + 'px'; d.textContent = s; st.appendChild(d);
          });
        });
        return p.then(function () {
          var q = Promise.resolve();
          FEATS.forEach(function (f) {
            q = q.then(function () { return sleep(140); }).then(function () { fl.querySelector('[data-f="' + f[0] + '"]').classList.add(t.f.indexOf(f[0]) >= 0 ? 'yes' : 'no'); });
          });
          return q;
        });
      });
    }
    A.pick(box, '#pt button', draw);
    draw('curl');
  }

  SC.push({
    id: 'layers', icon: '🧅', title: 'Every client is a REST call', sub: 'The UI, curl, the CLI, the SDK, bundles and Terraform all send the same HTTPS requests. Fire them and compare.',
    thumb: '<div class="wa-th"><span class="e">🖱️</span><span class="e">🐚</span><span class="e">⌨️</span><span class="e">🐍</span><span class="e">📦</span><i>→</i><span class="b">REST API</span></div>',
    steps: [
      layersStage,
      peel,
      A.quizStep('Quick check', [
        { id: 'wa-layers1', q: 'A colleague says: "The CLI can do things the REST API cannot." What is the best answer?', options: ['Right: the CLI talks to the cluster directly over SSH', 'Mostly wrong: CLI commands are wrappers over public REST endpoints, so curl or the SDK can do the same', 'Right: bundles are a CLI-only feature with no API calls behind them', 'Wrong: the CLI is just a shell script around curl'], correct: 1,
          why: 'The CLI (a Go program on the Go SDK) maps each command to REST endpoints. It adds credential discovery, paging, waiting and formatting, but no secret powers. Bundles also end in REST calls.' },
        { id: 'wa-layers2', q: 'Which layer follows <span class="mono">next_page_token</span> for you when you list 300 jobs?', options: ['curl, if you add -L', 'The REST API returns all 300 in one response anyway', 'The CLI and the SDK do; with raw curl you loop yourself', 'Only Terraform'], correct: 2,
          why: 'The REST API returns a page (jobs/list: up to 100 per request, 20 by default) and a token for the next one. The CLI and the SDK iterators keep calling until there is no token left.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 2 · request
  var PRESETS = [
    ['me', '🙋 Who am I?', 'GET', '/api/2.0/preview/scim/v2/Me', ''],
    ['jobs', '📋 List jobs', 'GET', '/api/2.2/jobs/list?limit=5', ''],
    ['page2', '📋 … next page', 'GET', '/api/2.2/jobs/list?limit=5&page_token=' + WS.tok(5), ''],
    ['get', '🔎 Get a job', 'GET', '/api/2.2/jobs/get?job_id=' + J0, ''],
    ['run', '▶ Run a job', 'POST', '/api/2.2/jobs/run-now', '{\n  "job_id": ' + J0 + '\n}'],
    ['status', '⏱ Run status', 'GET', '/api/2.2/jobs/runs/get?run_id=', ''],
    ['cats', '🗂️ List catalogs', 'GET', '/api/2.1/unity-catalog/catalogs', ''],
    ['cat', '🗂️ One catalog', 'GET', '/api/2.1/unity-catalog/catalogs/clinic_qa', ''],
    ['wh', '🏭 Warehouses', 'GET', '/api/2.0/sql/warehouses', '']
  ];
  var AUTHS = [['pat', 'Bearer dapi7c1e••••  (personal access token)'], ['oauth', 'Bearer eyJraWQi••••  (OAuth access token)'], ['none', '— no Authorization header —'], ['bad', 'Bearer dapi0000••••  (revoked token)']];
  var GATES = [['🌐', 'host'], ['🔑', 'auth'], ['🧭', 'route'], ['📋', 'body'], ['⚙️', 'service']];

  function snippets(m, path, body, tokOn) {
    var url = '$DATABRICKS_HOST' + path, b = body.trim(), oneLine = b.replace(/\s*\n\s*/g, ' ');
    var hdr = tokOn ? ' \\\n  -H "Authorization: Bearer $DATABRICKS_TOKEN"' : '';
    var curl = 'curl -s' + (m === 'POST' ? ' -X POST' : '') + hdr + (m === 'POST' ? ' \\\n  -H "Content-Type: application/json" \\\n  -d \'' + oneLine + '\'' : '') + ' \\\n  "' + url + '" | jq .';
    var ps = '$headers = @{ Authorization = "Bearer $env:DATABRICKS_TOKEN" }\nInvoke-RestMethod -Method ' + (m === 'POST' ? 'Post' : 'Get') + ' `\n  -Uri "$env:DATABRICKS_HOST' + path + '" `\n  -Headers $headers' + (m === 'POST' ? ' `\n  -ContentType "application/json" `\n  -Body \'' + oneLine + '\'' : '') + ' | ConvertTo-Json -Depth 10';
    var p = path.split('?')[0], q = path.split('?')[1] || '';
    var cli = 'databricks api ' + m.toLowerCase() + ' "' + path + '"' + (m === 'POST' ? " \\\n  --json '" + oneLine + "'" : '');
    var nice = /jobs\/list/.test(p) ? 'databricks jobs list' : /jobs\/get/.test(p) ? 'databricks jobs get ' + (q.split('=')[1] || '<job_id>') : /run-now/.test(p) ? 'databricks jobs run-now ' + (/(\d+)/.exec(b) || [0, '<job_id>'])[1] + ' --no-wait' : /runs\/get/.test(p) ? 'databricks jobs get-run ' + (q.split('=')[1] || '<run_id>') :
      /catalogs\/\w/.test(p) ? 'databricks catalogs get ' + p.split('/').pop() : /catalogs/.test(p) ? 'databricks catalogs list' : /Me$/.test(p) ? 'databricks current-user me' : /warehouses/.test(p) ? 'databricks warehouses list' : '';
    var typed = /jobs\/list/.test(p) ? 'for job in w.jobs.list():   # all pages\n    print(job.job_id, job.settings.name)' : /jobs\/get/.test(p) ? 'job = w.jobs.get(job_id=' + (q.split('=')[1] || 0) + ')' : /run-now/.test(p) ? 'run = w.jobs.run_now(job_id=' + (/(\d+)/.exec(b) || [0, 0])[1] + ')   # .result() would wait' :
      /runs\/get/.test(p) ? 'run = w.jobs.get_run(run_id=' + (q.split('=')[1] || 0) + ')' : /catalogs\/\w/.test(p) ? 'w.catalogs.get(name="' + p.split('/').pop() + '")' : /catalogs/.test(p) ? 'for c in w.catalogs.list():\n    print(c.name)' : /Me$/.test(p) ? 'me = w.current_user.me()' : /warehouses/.test(p) ? 'for wh in w.warehouses.list():\n    print(wh.id, wh.name, wh.state)' : '';
    var sdk = 'from databricks.sdk import WorkspaceClient\nw = WorkspaceClient()   # reads DATABRICKS_HOST / DATABRICKS_TOKEN\n\n# raw call, exactly this request:\nresp = w.api_client.do("' + m + '", "' + p + '"' + (q ? ', query={' + q.split('&').map(function (kv) { var x = kv.split('='); return '"' + x[0] + '": "' + x[1] + '"'; }).join(', ') + '}' : '') + (m === 'POST' && b ? ', body=' + oneLine : '') + ')' + (typed ? '\n\n# the typed method for it:\n' + typed : '');
    return { curl: curl, ps: ps, cli: cli + (nice ? '\n\n# the friendly command for it:\n' + nice : ''), sdk: sdk };
  }

  function builder(el) {
    var box = h(title('Build a request, <em>watch it travel</em>', 'Pick a preset or edit any field. Press send: the request passes five checks. It stops at the first one it fails, and the status code tells you which.') +
      '<div class="ctrls" id="rp">' + PRESETS.map(function (p) { return '<button class="btn wa-sm" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
      '<div class="wa-req">' +
      '<label>method</label><select id="rm"><option>GET</option><option>POST</option></select>' +
      '<label>host</label><select id="rh"><option value="ok">' + WS.host + '</option><option value="typo">' + WS.host.replace('77b3', '77b8') + '</option></select>' +
      '<label>path</label><input id="ru" spellcheck="false">' +
      '<label>header</label><select id="ra">' + AUTHS.map(function (a) { return '<option value="' + a[0] + '">Authorization: ' + a[1] + '</option>'; }).join('') + '</select>' +
      '<label>body</label><textarea id="rb" spellcheck="false" placeholder="GET has no body"></textarea></div>' +
      '<div class="ctrls"><button class="btn acc" id="rs">📨 Send</button><label class="wa-chk"><input type="checkbox" id="rr"> send 200 of them in one second</label><span class="pf-small" id="rruns"></span></div>' +
      '<div id="rlane"></div>' +
      '<div class="wa-two"><div><div class="wa-lab">request</div><div id="rq"></div></div><div><div class="wa-lab">response</div><div id="rx"><div class="wa-ghost">press send</div></div></div></div>' +
      '<div class="verdict" id="rv">Start with 🙋 Who am I? It is the simplest way to test a token.</div>' +
      '<div class="wa-lab mt">the same request from your laptop</div><div class="wa-tabs" id="rt"><button data-v="curl" class="on">bash + curl</button><button data-v="ps">PowerShell</button><button data-v="cli">Databricks CLI</button><button data-v="sdk">Python SDK</button></div><div id="rcode"></div>');
    el.appendChild(box);
    var L = A.lane(box.querySelector('#rlane'), { gates: GATES }), tab = 'curl', lastRun = null;
    var $ = function (s) { return box.querySelector(s); };
    function snip() {
      var s = snippets($('#rm').value, $('#ru').value.trim(), $('#rb').value, $('#ra').value !== 'none');
      $('#rcode').innerHTML = A.code(s[tab], tab === 'sdk' ? 'py' : 'sh');
      $('#rb').disabled = $('#rm').value === 'GET';
      var m = $('#rm').value, tokv = { pat: 'dapi7c1e••••', oauth: 'eyJraWQi••••', bad: 'dapi0000••••' }[$('#ra').value];
      var host = $('#rh').value === 'ok' ? WS.short : WS.short.replace('77b3', '77b8');
      $('#rq').innerHTML = '<pre class="wa-http"><b>' + m + ' ' + esc($('#ru').value.trim()) + ' HTTP/1.1</b>\nHost: ' + host + (tokv ? '\nAuthorization: Bearer ' + tokv : '') + (m === 'POST' ? '\nContent-Type: application/json\n\n' + esc($('#rb').value) : '') + '</pre>';
    }
    function preset(k) {
      var p = PRESETS.filter(function (x) { return x[0] === k; })[0];
      $('#rm').value = p[2]; $('#ru').value = p[3] + (k === 'status' ? (lastRun || 772041001) : ''); $('#rb').value = p[4];
      snip();
    }
    function gateOf(res) {
      if (res.code === 401 || res.code === 403 || res.code === 429) return 1;
      if (res.body && res.body.error_code === 'ENDPOINT_NOT_FOUND') return 2;
      if (res.body && res.body.error_code === 'MALFORMED_REQUEST') return 3;
      return null;
    }
    function explain(res, path) {
      if (res.code === 200) {
        if (/run-now/.test(path)) return '▶ A run started. Press <b>⏱ Run status</b> now and again in a few seconds: <span class="mono">life_cycle_state</span> goes PENDING → RUNNING → TERMINATED.';
        if (/runs\/get/.test(path)) return 'Poll this until <span class="mono">life_cycle_state</span> is TERMINATED, then read <span class="mono">result_state</span>. (The CLI and <span class="mono">.result()</span> in the SDK do this loop for you.)';
        if (res.body.has_more) return '📄 One page only. <span class="mono">has_more: true</span> and a <span class="mono">next_page_token</span>: send it back as <span class="mono">page_token</span> to get the next page (try <b>… next page</b>).';
        return '✅ 200 OK. The body is JSON: pipe it to <span class="mono">jq</span>, or let the CLI and SDK parse it.';
      }
      var ec = res.body.error_code;
      if (res.code === 401) return '🔑 <b>401</b>: no credential at all. Add <span class="mono">-H "Authorization: Bearer $DATABRICKS_TOKEN"</span>.';
      if (res.code === 403) return '🔑 <b>403</b>: a token was sent but it is not valid (revoked or expired), or you lack permission. Make a new one or run <span class="mono">databricks auth login</span>.';
      if (res.code === 429) return '🐢 <b>429</b>: rate limited. Wait <span class="mono">Retry-After</span> seconds and retry with backoff. The SDK and CLI do this automatically.';
      if (ec === 'ENDPOINT_NOT_FOUND') return '🧭 <b>404 ENDPOINT_NOT_FOUND</b>: no such method + path. Check spelling, the API version (2.0 / 2.1 / 2.2) and GET vs POST.';
      if (ec === 'MALFORMED_REQUEST') return '📋 <b>400 MALFORMED_REQUEST</b>: the body is not a JSON object. Keys need double quotes: <span class="mono">{"job_id": 123}</span>.';
      if (ec === 'CATALOG_DOES_NOT_EXIST') return '⚙️ <b>404</b> from the service: the endpoint exists, the object does not. Read <span class="mono">error_code</span>, not only the status.';
      return '⚙️ <b>' + res.code + ' ' + ec + '</b>: the request reached the service, which rejected a value. Read the <span class="mono">message</span>.';
    }
    function send() {
      var m = $('#rm').value, path = $('#ru').value.trim(), host = $('#rh').value, au = $('#ra').value;
      A.run(box, function (chk, sleep) {
        L.reset(); $('#rs').disabled = true;
        $('#rx').innerHTML = '<div class="wa-ghost">in flight…</div>';
        var label = '<span class="wa-m ' + m + '">' + m + '</span> ' + esc(path.split('?')[0].replace(/^\/api\//, ''));
        if (host !== 'ok') {
          return L.fly(label, { stopAt: 0, cls: 'bad', dur: 1400 }).then(function () {
            chk(); $('#rs').disabled = false;
            $('#rx').innerHTML = '<pre class="wa-http bad">curl: (6) Could not resolve host: ' + WS.short.replace('77b3', '77b8') + '</pre>';
            A.say($('#rv'), '🌐 No HTTP status at all: the name does not resolve, so nothing reached a workspace. Copy the host from your browser address bar, including <span class="mono">https://</span>.', 'bad');
          });
        }
        var res = WS.call(m, path, { auth: au, body: $('#rb').value, rate: $('#rr').checked });
        if (/run-now/.test(path) && res.code === 200) lastRun = res.body.run_id;
        var g = gateOf(res);
        return L.fly(label, { stopAt: g, cls: g === null ? '' : 'bad', dur: 1400 }).then(function () {
          chk();
          return L.fly('<span class="wa-st s' + String(res.code)[0] + '">' + res.code + '</span>', { back: true, stopAt: g, dur: g === null ? 1100 : 600, cls: res.code < 300 ? 'ok' : 'bad' });
        }).then(function () {
          chk(); $('#rs').disabled = false;
          $('#rx').innerHTML = '<div><span class="wa-status s' + String(res.code)[0] + '">' + res.code + ' ' + res.reason + '</span></div><pre class="wa-http dim">' +
            Object.keys(res.headers).map(function (k) { return k + ': ' + res.headers[k]; }).join('\n') + '</pre>' + A.json(res.body);
          A.say($('#rv'), explain(res, path), res.code < 300 ? 'good' : res.code === 429 ? 'warn' : 'bad');
          $('#rruns').textContent = WS.runs.length ? 'runs started: ' + WS.runs.slice(-3).map(function (r) { return r.run_id + ' ' + (WS.runState(r).result_state || WS.runState(r).life_cycle_state); }).join(' · ') : '';
        });
      }).catch(function () { $('#rs').disabled = false; });
    }
    box.querySelectorAll('#rp [data-p]').forEach(function (b) { b.onclick = function () { preset(b.dataset.p); }; });
    ['#rm', '#ru', '#rb', '#ra', '#rh'].forEach(function (s) { $(s).addEventListener('input', snip); $(s).addEventListener('change', snip); });
    box.querySelectorAll('#rt button').forEach(function (b) { b.onclick = function () { box.querySelectorAll('#rt button').forEach(function (x) { x.classList.toggle('on', x === b); }); tab = b.dataset.v; snip(); }; });
    $('#rs').onclick = send;
    preset('me');
  }

  var BROKEN = [
    { req: 'curl -s "$DATABRICKS_HOST/api/2.2/jobs/list"', m: 'GET', p: '/api/2.2/jobs/list', au: 'none', b: '',
      fixes: ['Use POST instead of GET', 'Add -H "Authorization: Bearer $DATABRICKS_TOKEN"', 'Change the version to /api/2.0/'], ok: 1, fixed: { au: 'pat' } },
    { req: 'curl -s -H "Authorization: Bearer $DATABRICKS_TOKEN" \\\n  "$DATABRICKS_HOST/api/2.2/job/list"', m: 'GET', p: '/api/2.2/job/list', au: 'pat', b: '',
      fixes: ['The token is wrong: make a new one', 'The path has a typo: jobs/list', 'Add a JSON body'], ok: 1, fixed: { p: '/api/2.2/jobs/list' } },
    { req: 'curl -s -X POST -H "Authorization: Bearer $DATABRICKS_TOKEN" \\\n  "$DATABRICKS_HOST/api/2.2/jobs/run-now" -d \'{job_id: ' + J0 + '}\'', m: 'POST', p: '/api/2.2/jobs/run-now', au: 'pat', b: '{job_id: ' + J0 + '}',
      fixes: ['Quote the key: {"job_id": ' + J0 + '}', 'Send the job id in the URL with GET', 'Add Content-Type: text/plain'], ok: 0, fixed: { b: '{"job_id": ' + J0 + '}' } },
    { req: 'curl -s -X POST -H "Authorization: Bearer $DATABRICKS_TOKEN" \\\n  "$DATABRICKS_HOST/api/2.2/jobs/run-now" -d \'{"job_id": 999}\'', m: 'POST', p: '/api/2.2/jobs/run-now', au: 'pat', b: '{"job_id": 999}',
      fixes: ['Retry: it is a temporary error', 'Look the id up first: jobs/list?name=clinic_ingest_daily', 'Switch to API version 2.1'], ok: 1, fixed: { b: '{"job_id": ' + J0 + '}' } },
    { req: 'curl -s -H "Authorization: Bearer dapi0000…" \\\n  "$DATABRICKS_HOST/api/2.0/preview/scim/v2/Me"', m: 'GET', p: '/api/2.0/preview/scim/v2/Me', au: 'bad', b: '',
      fixes: ['Use databricks auth login (or a new token)', 'Add Content-Type: application/json', 'Call the account API instead'], ok: 0, fixed: { au: 'oauth' } },
    { req: 'for i in $(seq 1 500); do curl -s ... "$DATABRICKS_HOST/api/2.2/jobs/runs/get?run_id=…"; done', m: 'GET', p: '/api/2.2/jobs/list', au: 'pat', b: '', rate: true,
      fixes: ['Wait Retry-After seconds, back off, poll less often', 'Use a second token to double the limit', 'Switch to POST'], ok: 0, fixed: { rate: false } }
  ];
  function fixit(el) {
    var box = h(title('Fix the <em>broken</em> request', 'Six requests that a colleague sent. Read the status and the error_code, pick the fix. A right fix is re-sent through the gates.') +
      '<div class="wa-score" id="fs"></div><div class="wa-fixes" id="fl"></div>');
    el.appendChild(box);
    var done = {};
    function card(c, i) {
      var res = WS.call(c.m, c.p, { auth: c.au, body: c.b, rate: c.rate });
      return '<div class="wa-fix" data-i="' + i + '">' + A.code(c.req, 'sh') + '<div class="wa-fixres"><span class="wa-status s' + String(res.code)[0] + '">' + res.code + ' ' + res.reason + '</span> <span class="mono wa-ec">' + esc(res.body.error_code) + '</span> <span class="pf-small">' + esc(res.body.message.replace(/ \[ReqId.*\]/, '')) + '</span></div>' +
        '<div class="wa-opts">' + c.fixes.map(function (f, k) { return '<button class="btn wa-sm" data-k="' + k + '">' + esc(f) + '</button>'; }).join('') + '</div><div class="wa-flane"></div><div class="wa-fnote"></div></div>';
    }
    box.querySelector('#fl').innerHTML = BROKEN.map(card).join('');
    function score() { var n = Object.keys(done).length, ok = Object.keys(done).filter(function (k) { return done[k]; }).length; box.querySelector('#fs').innerHTML = '🧰 ' + ok + ' / ' + BROKEN.length + ' fixed' + (n === BROKEN.length ? (ok === BROKEN.length ? ' 🎉 all on the first try' : ' · try the red ones again') : ''); }
    box.querySelectorAll('.wa-fix').forEach(function (cardEl) {
      var i = +cardEl.dataset.i, c = BROKEN[i];
      cardEl.querySelectorAll('.wa-opts button').forEach(function (b) {
        b.onclick = function () {
          var k = +b.dataset.k, right = k === c.ok;
          if (!(i in done)) done[i] = right;
          cardEl.querySelectorAll('.wa-opts button').forEach(function (x) { x.classList.remove('right', 'wrong'); });
          b.classList.add(right ? 'right' : 'wrong');
          var note = cardEl.querySelector('.wa-fnote');
          if (!right) { note.innerHTML = '✗ That would not change the ' + (c.au === 'none' || c.au === 'bad' ? 'credential' : c.rate ? 'rate' : 'request') + ' the error points at. Look at the status code again.'; score(); return; }
          var f = Object.assign({ m: c.m, p: c.p, au: c.au, b: c.b, rate: c.rate }, c.fixed);
          var res = WS.call(f.m, f.p, { auth: f.au, body: f.b, rate: f.rate });
          var L = A.lane(cardEl.querySelector('.wa-flane'), { gates: GATES, cls: 'mini' });
          note.innerHTML = '';
          A.run(cardEl, function (chk) {
            return L.fly('<span class="wa-m ' + f.m + '">' + f.m + '</span>', { dur: 900 }).then(function () { chk(); return L.fly('<span class="wa-st s2">' + res.code + '</span>', { back: true, dur: 700, cls: 'ok' }); })
              .then(function () { chk(); note.innerHTML = '✓ <b>' + res.code + ' ' + res.reason + '</b> after the fix. ' + ['A missing header is always 401.', '404 ENDPOINT_NOT_FOUND means the method + path pair does not exist.', 'MALFORMED_REQUEST: the JSON did not parse.', 'The endpoint was fine; the value was not. Find ids by listing, not by guessing.', '403 with "Invalid access token": the token is revoked or expired.', '429 means slow down, not stop: wait, then retry with growing pauses.'][i]; });
          });
          score();
        };
      });
    });
    score();
  }

  var CODES = [
    ['400', 'MALFORMED_REQUEST', 'fix'], ['401', 'credential not sent', 'fix'], ['403', 'PERMISSION_DENIED', 'fix'], ['404', 'ENDPOINT_NOT_FOUND', 'fix'],
    ['409', 'RESOURCE_ALREADY_EXISTS', 'fix'], ['429', 'REQUEST_LIMIT_EXCEEDED', 'retry'], ['500', 'INTERNAL_ERROR', 'retry'], ['503', 'TEMPORARILY_UNAVAILABLE', 'retry'], ['400', 'INVALID_PARAMETER_VALUE', 'fix']
  ];
  function sorter(el) {
    var box = h(title('Retry it, or <em>fix it?</em>', 'Errors arrive one by one. Decide for each: is retrying the same request a good idea? (4xx: your request is wrong. 429 and 5xx: try again later.)') +
      '<div class="ctrls"><button class="btn acc" id="cg">▶ Start</button><span class="pf-small" id="cs"></span></div>' +
      '<div class="wa-sorter"><div class="wa-bin" data-b="retry"><h5>🔁 retry with backoff</h5><div></div></div><div class="wa-incoming" id="ci"><div class="wa-ghost">press start</div></div><div class="wa-bin" data-b="fix"><h5>🛠 fix the request</h5><div></div></div></div>' +
      '<div class="verdict" id="cv">Tip: a retry is only safe if doing it twice does no harm. <span class="mono">jobs/run-now</span> accepts an <span class="mono">idempotency_token</span> for exactly this reason.</div>');
    el.appendChild(box);
    var i = 0, ok = 0, order = [];
    function show() {
      var ci = box.querySelector('#ci');
      if (i >= order.length) { ci.innerHTML = '<div class="wa-ghost">done</div>'; A.say(box.querySelector('#cv'), '<b>' + ok + ' / ' + order.length + '</b>. Rule: 4xx = change something first (409 means it is already there: use it). 429 and 5xx = wait and retry; the SDK and CLI retry 429 and 503 for you.', ok === order.length ? 'good' : 'warn'); return; }
      var c = order[i];
      ci.innerHTML = '<div class="wa-err wa-drop"><span class="wa-status s' + c[0][0] + '">' + c[0] + '</span><span class="mono">' + c[1] + '</span><div class="wa-opts"><button class="btn wa-sm" data-v="retry">🔁 retry</button><button class="btn wa-sm" data-v="fix">🛠 fix</button></div></div>';
      ci.querySelectorAll('button').forEach(function (b) {
        b.onclick = function () {
          var right = b.dataset.v === c[2]; if (right) ok++;
          var chip = document.createElement('div'); chip.className = 'wa-chip2 ' + (right ? 'right' : 'wrong'); chip.innerHTML = c[0] + ' <small>' + c[1] + '</small>' + (right ? '' : ' ✗');
          box.querySelector('.wa-bin[data-b="' + b.dataset.v + '"] div').appendChild(chip);
          box.querySelector('#cs').textContent = ok + ' right of ' + (i + 1);
          i++; show();
        };
      });
    }
    box.querySelector('#cg').onclick = function () {
      order = CODES.slice().sort(function () { return Math.random() - 0.5; }); i = 0; ok = 0;
      box.querySelectorAll('.wa-bin div').forEach(function (d) { d.innerHTML = ''; }); box.querySelector('#cs').textContent = ''; show();
    };
  }

  SC.push({
    id: 'request', icon: '📨', title: 'Build and send a REST request', sub: 'Method, host, path, header, body. Send it through five checks to a toy workspace and read the status code it stops at.',
    thumb: '<div class="wa-th"><span class="b">POST</span><span>/jobs/run-now</span><i>→</i><span class="g">200</span><span class="r">401</span></div>',
    steps: [
      builder,
      fixit,
      sorter,
      A.quizStep('Quick check', [
        { id: 'wa-req1', q: 'You call <span class="mono">GET /api/2.2/jobs/list</span> and get <b>200</b> with 20 jobs, <span class="mono">"has_more": true</span> and a <span class="mono">next_page_token</span>. You know there are 47 jobs. What next?', options: ['Repeat the same request: the next call returns the next 20', 'Send the same request with page_token=&lt;next_page_token&gt; until has_more is false (or use limit up to 100)', 'Use POST to get all jobs', 'The API cannot return more than 20 jobs'], correct: 1,
          why: 'List endpoints return one page and a token. You pass the token back as <span class="mono">page_token</span>. The CLI and SDK iterators do exactly this loop for you.' },
        { id: 'wa-req2', q: 'A request returns <b>403</b> with <span class="mono">"Invalid access token"</span>. Which statement is true?', options: ['The path is wrong', 'The request reached the workspace with a token that is not valid any more (revoked or expired)', 'The JSON body is malformed', 'The server is down: retry'], correct: 1,
          why: 'No header at all gives 401. A token that is sent but not accepted gives 403. Get a new credential, preferably with <span class="mono">databricks auth login</span> (OAuth), which refreshes itself.' }
      ])
    ]
  });
})();
