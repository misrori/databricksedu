/* Workspace API storyboard, frames 5-6: the Python SDK (sdk), the Statement Execution API (statement). */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, esc = S.esc, A = window.WA, WS = A.WS;
  var SC = window.WA_SCENES = window.WA_SCENES || [];
  var J0 = WS.jobs[0].job_id;

  // ═══════════════════════════════════════════════════════════════ 5 · sdk
  function repr(j) { return 'BaseJob(job_id=' + j.job_id + ', creator_user_name=\'' + j.creator_user_name.replace(' (service principal)', '') + '\', settings=JobSettings(name=\'' + j.settings.name + '\', …))'; }
  function lazy(el) {
    var box = h(title('An iterator that <em>pages lazily</em>', '<span class="mono">w.jobs.list()</span> returns a generator. Nothing is sent until you ask for the first item; a new page is fetched only when the current one runs out.') +
      '<div class="ctrls"><span class="pf-small">limit (page size):</span><span class="wa-seg" id="ll"><button class="btn wa-sm" data-v="5">5</button><button class="btn wa-sm on" data-v="10">10</button><button class="btn wa-sm" data-v="20">20</button></span>' +
      '<button class="btn" id="lnext">next(it)</button><button class="btn" id="lthree">for … break after 3</button><button class="btn acc" id="lall">list(it): all of them</button><button class="btn" id="lreset">↺ new iterator</button></div>' +
      '<div id="lcode"></div><div id="llane"></div>' +
      '<div class="wa-two"><div><div class="wa-lab">buffer inside the iterator (the current page)</div><div class="wa-buf" id="lbuf"><div class="wa-ghost">empty: no request sent yet</div></div></div>' +
      '<div><div class="wa-lab">what your code got</div><div class="wa-got" id="lgot"></div></div></div>' +
      '<div class="verdict" id="lv">Requests sent: 0</div>');
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); };
    var L = A.lane($('#llane'), { left: '🐍<small>python</small>', gates: [] });
    var st;
    function reset() { A.cancel(box); st = { lim: st ? st.lim : 10, buf: [], off: 0, more: true, started: false, reqs: 0, got: 0, done: false }; L.reset(); $('#lbuf').innerHTML = '<div class="wa-ghost">empty: no request sent yet</div>'; $('#lgot').innerHTML = ''; code(); A.say($('#lv'), 'Requests sent: 0. Creating the iterator sent nothing.'); }
    function code(hl) {
      $('#lcode').innerHTML = A.code('it = iter(w.jobs.list(limit=' + st.lim + '))   # a generator: no request yet\njob = next(it)                          # first page is fetched here\nprint(job.job_id, job.settings.name)    # a typed object, not a dict', 'py');
    }
    function drawBuf(fresh) {
      $('#lbuf').innerHTML = st.buf.length ? st.buf.map(function (j, i) { return '<span class="wa-card' + (fresh ? ' wa-drop' : '') + '" style="animation-delay:' + (fresh ? i * 40 : 0) + 'ms">' + j.job_id + '</span>'; }).join('') : '<div class="wa-ghost">' + (st.more ? 'page used up' : 'no more pages') + '</div>';
    }
    function fetchPage(chk) {
      var path = '/api/2.2/jobs/list?limit=' + st.lim + (st.off ? '&page_token=' + WS.tok(st.off) : '');
      var res = WS.call('GET', path, { auth: 'pat' });
      st.reqs++;
      return L.fly('GET jobs/list' + (st.off ? '?page_token=…' : '?limit=' + st.lim), { dur: 650 }).then(function () { chk(); return L.fly(res.body.jobs.length + ' jobs' + (res.body.has_more ? ' + token' : ''), { back: true, dur: 550, cls: 'ok' }); })
        .then(function () { chk(); st.buf = res.body.jobs.slice(); st.off += res.body.jobs.length; st.more = !!res.body.has_more; drawBuf(true); });
    }
    function nextItem(chk, sleep) {
      if (st.done) return Promise.resolve(false);
      var p = Promise.resolve();
      if (!st.buf.length) {
        if (!st.more) { st.done = true; $('#lgot').insertAdjacentHTML('beforeend', '<div class="wa-gotl bad">StopIteration</div>'); return Promise.resolve(false); }
        p = fetchPage(chk);
      }
      return p.then(function () {
        if (!st.buf.length) { st.done = true; return false; }
        var j = st.buf.shift(); st.got++;
        drawBuf(false);
        var g = $('#lgot'); g.insertAdjacentHTML('beforeend', '<div class="wa-gotl wa-drop" title="' + esc(repr(j)) + '"><b>' + st.got + '.</b> ' + esc(repr(j)) + '</div>'); g.scrollTop = g.scrollHeight;
        A.say($('#lv'), 'Requests sent: <b>' + st.reqs + '</b> · items received: <b>' + st.got + '</b>' + (st.buf.length ? ' · ' + st.buf.length + ' still buffered, no request needed for them' : st.more ? ' · buffer empty: the next item costs a request' : ' · that was the last page'));
        return sleep(110).then(function () { return true; });
      });
    }
    A.pick(box, '#ll button', function (v) { st.lim = +v; reset(); });
    $('#lnext').onclick = function () { A.run(box, function (chk, sleep) { return nextItem(chk, sleep); }); };
    $('#lthree').onclick = function () {
      reset();
      A.run(box, function (chk, sleep) {
        var n = 0;
        function loop() { return nextItem(chk, sleep).then(function (ok) { n++; if (ok && n < 3) return loop(); }); }
        return loop().then(function () { A.say($('#lv'), '<b>break</b> after 3 items: <b>' + st.reqs + ' request</b>, no matter how many jobs exist. Lazy paging is why <span class="mono">for job in w.jobs.list(): … break</span> is cheap.', 'good'); });
      });
    };
    $('#lall').onclick = function () {
      reset();
      A.run(box, function (chk, sleep) {
        function loop() { return nextItem(chk, sleep).then(function (ok) { if (ok) return loop(); }); }
        return loop().then(function () { A.say($('#lv'), '<span class="mono">list(it)</span> drained every page: <b>' + st.reqs + ' requests</b> for ' + st.got + ' jobs. A bigger <span class="mono">limit</span> (max 100 for jobs) means fewer requests.', 'good'); });
      });
    };
    $('#lreset').onclick = reset;
    reset();
  }

  function waiter(el) {
    var box = h(title('<em>run_now().result()</em>: waiting for you', 'run_now returns at once with a Wait object. .result() polls runs/get, sleeping a little longer each time (1 s, 2 s, … up to 10 s, plus jitter), until the run is TERMINATED or SKIPPED.') +
      '<div class="ctrls"><span class="pf-small">the run will</span><span class="wa-seg" id="wo"><button class="btn wa-sm on" data-v="ok">succeed</button><button class="btn wa-sm" data-v="fail">fail in a task</button><button class="btn wa-sm" data-v="ie">hit INTERNAL_ERROR</button></span>' +
      '<label class="wa-chk"><input type="checkbox" id="wt"> timeout=timedelta(seconds=20)</label><button class="btn acc" id="wg">▶ run the script</button></div>' +
      '<div class="wa-two"><div><div id="wc"></div><div class="wa-clock" id="wk">t = 0 s</div></div><div><div class="wa-states" id="wsx"><span data-s="PENDING">PENDING</span><span data-s="RUNNING">RUNNING</span><span data-s="TERMINATING">TERMINATING</span><span data-s="TERMINATED">TERMINATED</span></div><div id="wl"></div><div class="wa-polls" id="wp"></div></div></div>' +
      '<div class="verdict" id="wv">Press ▶.</div>');
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); }, out = 'ok';
    var CODE = 'from datetime import timedelta\nfrom databricks.sdk import WorkspaceClient\nfrom databricks.sdk.service.jobs import RunResultState\n\nw = WorkspaceClient()\nwaiter = w.jobs.run_now(job_id=' + J0 + ')          # POST run-now, returns at once\nrun = waiter.result(TIMEOUT)                         # polls runs/get\nprint(run.state.life_cycle_state, run.state.result_state)\nif run.state.result_state != RunResultState.SUCCESS:\n    raise SystemExit(f"run failed: {run.run_page_url}")';
    function code(line) {
      var t = CODE.replace('TIMEOUT', $('#wt').checked ? 'timeout=timedelta(seconds=20)' : '').split('\n');
      $('#wc').innerHTML = '<pre class="code wa-code">' + t.map(function (l, i) { return '<span class="wa-ln' + (i === line ? ' hl' : '') + '">' + esc(l) + '</span>'; }).join('\n') + '</pre>';
    }
    var L = A.lane($('#wl'), { left: '🐍', gates: [], cls: 'mini' });
    function state(s) { box.querySelectorAll('#wsx span').forEach(function (x) { x.classList.toggle('on', x.dataset.s === s); x.classList.toggle('bad', x.dataset.s === s && (out === 'ie' || out === 'fail') && s === 'TERMINATED'); }); }
    A.pick(box, '#wo button', function (v) { out = v; });
    $('#wt').onchange = function () { code(-1); };
    $('#wg').onclick = function () {
      A.run(box, function (chk, sleep) {
        var t = 0, tmo = $('#wt').checked ? 20 : 1200, runId = 772049000 + Math.floor(Math.random() * 900);
        var plan = out === 'ie' ? [[0, 'PENDING'], [6, 'RUNNING'], [14, 'INTERNAL_ERROR']] : [[0, 'PENDING'], [6, 'RUNNING'], [31, 'TERMINATING'], [34, 'TERMINATED']];
        function stAt(x) { var s = plan[0][1]; plan.forEach(function (p) { if (x >= p[0]) s = p[1]; }); return s; }
        $('#wp').innerHTML = ''; state(''); L.reset();
        code(5);
        return L.fly('POST run-now', { dur: 600 }).then(function () { chk(); return L.fly('{"run_id": ' + runId + '}', { back: true, dur: 500, cls: 'ok' }); }).then(function () {
          chk(); code(6); state('PENDING');
          var attempt = 0;
          function poll() {
            attempt++;
            var nap = Math.min(attempt, 10) + Math.round(Math.random() * 10) / 10;
            if (t + nap > tmo) { t = tmo; $('#wk').textContent = 't = ' + t + ' s'; return 'timeout'; }
            t = Math.round((t + nap) * 10) / 10; $('#wk').textContent = 't = ' + t + ' s  (attempt ' + attempt + ', slept ' + nap + ' s)';
            var s = stAt(t);
            return sleep(200 + nap * 45).then(function () { return L.fly('GET runs/get', { dur: 380 }); }).then(function () {
              chk(); $('#wp').insertAdjacentHTML('beforeend', '<span class="wa-poll ' + s.toLowerCase() + '" title="t = ' + t + ' s">' + s.slice(0, 4) + '</span>');
              state(s === 'INTERNAL_ERROR' ? '' : s);
              if (s === 'TERMINATED' || s === 'INTERNAL_ERROR') return s;
              return poll();
            });
          }
          return poll();
        }).then(function (end) {
          chk();
          if (end === 'timeout') { code(6); A.say($('#wv'), '⏱ <span class="mono">TimeoutError: timed out after 0:00:20</span>. The <b>run keeps going</b> in the workspace: only your script stopped waiting. Catch it, or cancel the run with <span class="mono">w.jobs.cancel_run(run_id)</span>.', 'warn'); return; }
          if (end === 'INTERNAL_ERROR') { code(6); A.say($('#wv'), '💥 <span class="mono">OperationFailed: failed to reach TERMINATED or SKIPPED, got RunLifeCycleState.INTERNAL_ERROR</span>. An internal error is raised as an exception by <span class="mono">.result()</span>.', 'bad'); return; }
          code(out === 'fail' ? 9 : 7);
          A.say($('#wv'), out === 'fail' ? '⚠️ <span class="mono">.result()</span> returned normally: the run <b>did</b> reach TERMINATED, with <span class="mono">result_state = FAILED</span>. Waiting is not the same as checking. Always test <span class="mono">result_state</span> (the last two lines).' :
            '✅ <span class="mono">TERMINATED SUCCESS</span> after ' + t + ' s and ' + $('#wp').children.length + ' polls. The waits grow so a long run does not hammer the API.', out === 'fail' ? 'warn' : 'good');
        });
      });
    };
    code(-1);
  }

  function retries(el) {
    var box = h(title('<em>429</em>: back off and retry', 'A loop calls <span class="mono">jobs/get</span> twelve times as fast as it can. The workspace allows a burst, then answers 429 with Retry-After. Compare a hand-written requests loop with the SDK.') +
      '<div class="ctrls wa-seg" id="rk"><button class="btn on" data-v="raw">requests + raise_for_status()</button><button class="btn" data-v="sdk">WorkspaceClient</button></div><div id="rc"></div>' +
      '<div class="ctrls"><button class="btn acc" id="rg">▶ run</button><span class="wa-clock" id="rtk">t = 0.0 s</span></div>' +
      '<div class="wa-bars" id="rb"></div><div class="verdict" id="rv">Press ▶.</div>' +
      '<div class="wa-lab mt">HTTP status → SDK exception (from databricks.sdk.errors)</div>' +
      A.tbl(['status', 'error_code (examples)', 'exception', 'SDK retries?'], [['400', 'INVALID_PARAMETER_VALUE', 'InvalidParameterValue (a BadRequest)', 'no'], ['401', '', 'Unauthenticated', 'no'], ['403', 'PERMISSION_DENIED', 'PermissionDenied', 'no'],
        ['404', 'RESOURCE_DOES_NOT_EXIST', 'NotFound / ResourceDoesNotExist', 'no'], ['409', 'RESOURCE_ALREADY_EXISTS', 'ResourceAlreadyExists', 'no'], ['429', 'REQUEST_LIMIT_EXCEEDED', 'TooManyRequests', '<b>yes</b>, honours Retry-After'], ['503', 'TEMPORARILY_UNAVAILABLE', 'TemporarilyUnavailable', '<b>yes</b>']]));
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); }, kind = 'raw';
    var CODES = {
      raw: 'import os, requests\nhost, token = os.environ["DATABRICKS_HOST"], os.environ["DATABRICKS_TOKEN"]\nfor job_id in job_ids:          # 12 ids\n    r = requests.get(f"{host}/api/2.2/jobs/get", params={"job_id": job_id},\n                     headers={"Authorization": f"Bearer {token}"})\n    r.raise_for_status()           # 429 -> HTTPError, the script dies\n    print(r.json()["settings"]["name"])',
      sdk: 'from databricks.sdk import WorkspaceClient\nw = WorkspaceClient()             # retry_timeout_seconds defaults to 300\nfor job_id in job_ids:          # 12 ids\n    job = w.jobs.get(job_id=job_id)  # 429 / 503: wait, then retry\n    print(job.settings.name)'
    };
    function code() { $('#rc').innerHTML = A.code(CODES[kind], 'py'); }
    A.pick(box, '#rk button', function (v) { kind = v; code(); $('#rb').innerHTML = ''; });
    $('#rg').onclick = function () {
      A.run(box, function (chk, sleep) {
        var tokens = 5, t = 0, bars = $('#rb'); bars.innerHTML = '';
        var i = 0, attempts = 0;
        function bar(cls, txt) { var b = document.createElement('span'); b.className = 'wa-bar ' + cls; b.innerHTML = txt; bars.appendChild(b); return b; }
        function call() {
          if (i >= 12) return Promise.resolve('done');
          attempts++;
          t = Math.round((t + 0.1) * 10) / 10; $('#rtk').textContent = 't = ' + t.toFixed(1) + ' s';
          if (tokens > 0) { tokens--; bar('ok wa-drop', '200<small>#' + (i + 1) + '</small>'); i++; return sleep(120).then(call); }
          bar('bad wa-drop', '429<small>#' + (i + 1) + '</small>');
          if (kind === 'raw') return Promise.resolve('crash');
          var w = bar('wait', '⏳ 2 s');
          return sleep(900).then(function () { t += 2; tokens = 4; w.innerHTML = 'slept 2 s'; $('#rtk').textContent = 't = ' + t.toFixed(1) + ' s'; return call(); });
        }
        return call().then(function (r) {
          chk();
          if (r === 'crash') A.say($('#rv'), '💥 <span class="mono">requests.exceptions.HTTPError: 429 Client Error: Too Many Requests</span> after ' + i + ' jobs. A hand-written client has to read <span class="mono">Retry-After</span>, sleep and retry itself (and give up some time).', 'bad');
          else A.say($('#rv'), '✅ All 12 jobs in ' + t.toFixed(1) + ' s and ' + attempts + ' attempts. The SDK saw 429, waited what <span class="mono">Retry-After</span> asked, and retried. Your code never noticed. It gives up after <span class="mono">retry_timeout_seconds</span> (300 s by default).', 'good');
        });
      });
    };
    code();
  }

  function creator(el) {
    var box = h(title('Create a job <em>the typed way</em>', 'Fill the form. On the left, the SDK code with dataclasses from <span class="mono">databricks.sdk.service.jobs</span>; on the right, the JSON they become. Run it twice: the script is idempotent by name.') +
      '<div class="wa-form"><label>name <input id="cn" value="ad_clinic_ingest" spellcheck="false"></label>' +
      '<label>task <select id="ct"><option value="nb">notebook task</option><option value="sql">SQL file task (on a warehouse)</option></select></label>' +
      '<label>compute <select id="cc"><option value="sl">serverless (no cluster spec)</option><option value="jc">job cluster</option></select></label>' +
      '<label class="wa-chk"><input type="checkbox" id="cs"> daily schedule, paused</label></div>' +
      '<div class="wa-two"><div><div class="wa-lab">python (copy it)</div><div id="cpy"></div></div><div><div class="wa-lab">what jobs/create receives (JSON)</div><div id="cjs"></div></div></div>' +
      '<div class="ctrls"><button class="btn acc" id="cg">▶ run the script</button></div><div id="clane"></div><div class="verdict" id="cv">The first run creates the job; the second finds it by name and resets its settings.</div>');
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); }, made = {};
    var L = A.lane($('#clane'), { left: '🐍', gates: [] });
    function cfg() { return { n: $('#cn').value.trim() || 'ad_clinic_ingest', t: $('#ct').value, c: $('#cc').value, s: $('#cs').checked }; }
    function py(c) {
      var task = c.t === 'nb' ? '        notebook_task=jobs.NotebookTask(\n            notebook_path="/Workspace/Users/' + WS.user + '/clinic/ingest"),\n'
        : '        sql_task=jobs.SqlTask(\n            file=jobs.SqlTaskFile(path="/Workspace/Users/' + WS.user + '/clinic/kpis.sql"),\n            warehouse_id=wh.id),\n';
      return 'from databricks.sdk import WorkspaceClient\nfrom databricks.sdk.service import jobs' + (c.c === 'jc' ? ', compute' : '') + '\n\nw = WorkspaceClient()\n' +
        (c.t === 'sql' ? 'wh = next(iter(w.warehouses.list()))      # pick a SQL warehouse\n' : '') +
        'fields = dict(\n    name="' + c.n + '",\n    tasks=[jobs.Task(\n        task_key="ingest",\n' + task + (c.c === 'jc' && c.t === 'nb' ? '        job_cluster_key="main",\n' : '') + '    )],\n' +
        (c.c === 'jc' && c.t === 'nb' ? '    job_clusters=[jobs.JobCluster(\n        job_cluster_key="main",\n        new_cluster=compute.ClusterSpec(spark_version="15.4.x-scala2.12",\n                                        node_type_id="i3.xlarge", num_workers=1))],\n' : '') +
        (c.s ? '    schedule=jobs.CronSchedule(quartz_cron_expression="0 0 6 * * ?",\n                               timezone_id="Europe/Budapest",\n                               pause_status=jobs.PauseStatus.PAUSED),\n' : '') +
        ')\n\nfound = list(w.jobs.list(name=fields["name"]))   # exact-name filter\nif found:\n    job_id = found[0].job_id\n    w.jobs.reset(job_id=job_id, new_settings=jobs.JobSettings(**fields))\nelse:\n    job_id = w.jobs.create(**fields).job_id\nprint(f"{w.config.host}/jobs/{job_id}")';
    }
    function body(c) {
      var t = { task_key: 'ingest' };
      if (c.t === 'nb') t.notebook_task = { notebook_path: '/Workspace/Users/' + WS.user + '/clinic/ingest' };
      else t.sql_task = { file: { path: '/Workspace/Users/' + WS.user + '/clinic/kpis.sql' }, warehouse_id: WS.warehouses[0].id };
      var b = { name: c.n, tasks: [t] };
      if (c.c === 'jc' && c.t === 'nb') { t.job_cluster_key = 'main'; b.job_clusters = [{ job_cluster_key: 'main', new_cluster: { spark_version: '15.4.x-scala2.12', node_type_id: 'i3.xlarge', num_workers: 1 } }]; }
      if (c.s) b.schedule = { quartz_cron_expression: '0 0 6 * * ?', timezone_id: 'Europe/Budapest', pause_status: 'PAUSED' };
      return b;
    }
    function draw() {
      var c = cfg();
      $('#cpy').innerHTML = A.code(py(c), 'py');
      $('#cjs').innerHTML = A.json(body(c));
      $('#cc').disabled = c.t === 'sql';
    }
    ['#cn', '#ct', '#cc', '#cs'].forEach(function (s) { $(s).addEventListener('input', draw); $(s).addEventListener('change', draw); });
    $('#cg').onclick = function () {
      var c = cfg();
      A.run(box, function (chk) {
        L.reset();
        var exists = made[c.n];
        return L.fly('GET jobs/list?name=' + esc(c.n.slice(0, 18)), { dur: 650 }).then(function () { chk(); return L.fly(exists ? '1 job' : '0 jobs', { back: true, dur: 500, cls: 'ok' }); })
          .then(function () { chk(); return L.fly(exists ? 'POST jobs/reset' : 'POST jobs/create', { dur: 700, cls: exists ? 'warn' : '' }); })
          .then(function () {
            chk();
            if (!exists) { var r = WS.call('POST', '/api/2.2/jobs/create', { auth: 'pat', body: JSON.stringify(body(c)) }); made[c.n] = r.body.job_id; }
            return L.fly(exists ? '{}' : '{"job_id": ' + made[c.n] + '}', { back: true, dur: 500, cls: 'ok' });
          }).then(function () {
            chk();
            A.say($('#cv'), exists ? '♻️ Found <b>' + esc(c.n) + '</b> (job ' + made[c.n] + ') and <b>reset</b> it: its settings are replaced by yours, the job id and run history stay. Run again: still one job.' :
              '✅ Created job <b>' + made[c.n] + '</b>. Press ▶ again: no duplicate. (Without the name check, every run would create another job with the same name.)', 'good');
          });
      });
    };
    draw();
  }

  SC.push({
    id: 'sdk', icon: '🐍', title: 'The Python SDK at work', sub: 'One call, several requests: lazy paging, run_now().result() polling a run, retries on 429, typed classes for creating a job.',
    thumb: '<div class="wa-th col"><span class="mono">w.jobs.run_now(…).result()</span><span class="mono">PENDING → RUNNING → TERMINATED</span></div>',
    steps: [
      lazy,
      waiter,
      retries,
      creator,
      A.quizStep('Quick check', [
        { id: 'wa-sdk1', q: '<span class="mono">w.jobs.run_now(job_id=…).result()</span> returns, and <span class="mono">run.state.result_state</span> is <span class="mono">FAILED</span>. What happened?', options: ['The SDK has a bug: result() must raise on failure', 'The run reached TERMINATED, so waiting succeeded; the run itself failed and your code must check result_state', 'The run is still running', 'The token expired during the wait'], correct: 1,
          why: '.result() waits for a terminal life-cycle state (TERMINATED or SKIPPED) and raises only for states like INTERNAL_ERROR or on timeout. A task failure is TERMINATED + FAILED: check it.' },
        { id: 'wa-sdk2', q: 'A script does <span class="mono">for j in w.jobs.list(): if j.settings.name == "x": break</span> in a workspace with 5,000 jobs. The match is the 3rd job. How many requests?', options: ['250: all pages are loaded first', 'One page request (plus none for the rest)', 'One per job: 5,000', 'Zero: the SDK caches the list'], correct: 1,
          why: 'The list methods are generators. They fetch a page when the buffer is empty, so breaking early stops further requests.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 6 · statement
  var WTS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
  function timeline(el) {
    var box = h(title('Submit, <em>wait a bit</em>, then poll', 'POST /api/2.0/sql/statements holds the connection open up to <span class="mono">wait_timeout</span>. If the query finishes in time you get the rows in the same response; otherwise you get a <span class="mono">statement_id</span> and poll.') +
      '<div class="wa-form"><label>warehouse <select id="sw"><option value="run">RUNNING</option><option value="stop">STOPPED (has to start)</option></select></label>' +
      '<label>query takes <select id="sq"><option value="2">2 s</option><option value="18">18 s</option><option value="70">70 s</option></select></label>' +
      '<label>wait_timeout <input type="range" id="st" min="0" max="10" value="2"> <b id="stv" class="mono">"10s"</b></label>' +
      '<label>on_wait_timeout <select id="so"><option>CONTINUE</option><option>CANCEL</option></select></label></div>' +
      '<div class="ctrls"><button class="btn acc" id="sg">▶ execute</button><span class="wa-clock" id="sk">t = 0 s</span></div>' +
      '<div class="wa-tlx" id="sx"></div>' +
      '<div class="wa-two"><div><div class="wa-lab">request body</div><div id="sb"></div></div><div><div class="wa-lab">last response</div><div id="sr"><div class="wa-ghost">…</div></div></div></div>' +
      '<div class="verdict" id="sv">Press ▶ execute.</div>');
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); };
    function wt() { return WTS[+$('#st').value]; }
    function req() { return { warehouse_id: WS.warehouses[0].id, statement: 'SELECT department, count(*) AS visits FROM clinic_dev.ad_dev.visits GROUP BY department', wait_timeout: wt() + 's', on_wait_timeout: $('#so').value }; }
    function upd() { $('#stv').textContent = '"' + wt() + 's"'; $('#sb').innerHTML = A.json(req()); }
    ['#sw', '#sq', '#st', '#so'].forEach(function (s) { $(s).addEventListener('input', upd); });
    $('#sg').onclick = function () {
      A.run(box, function (chk, sleep) {
        var start = $('#sw').value === 'stop' ? 8 : 0, q = +$('#sq').value, done = start + q, W = wt(), cancel = $('#so').value === 'CANCEL', id = '01f0d6a2-' + Math.random().toString(16).slice(2, 6) + '-1c3e-9b7a-4d2e8f6a0b11';
        var horizon = Math.max(done, W) + 6, x = $('#sx'), poll = 5;
        x.innerHTML = '<div class="wa-tl-row"><span class="wa-tl-h">warehouse / statement</span><div class="wa-tl-bar" id="tb"></div></div><div class="wa-tl-row"><span class="wa-tl-h">your client</span><div class="wa-tl-bar cl" id="tc"></div></div><div class="wa-tl-ov"><div class="wa-tl-cur" id="tcur"></div></div><div class="wa-tl-ax" id="tax"></div>';
        var pct = function (s) { return Math.min(100, s / horizon * 100) + '%'; };
        $('#tax').innerHTML = [0, Math.round(horizon / 4), Math.round(horizon / 2), Math.round(horizon * 3 / 4), Math.round(horizon)].map(function (s) { return '<span style="left:' + pct(s) + '">' + s + ' s</span>'; }).join('');
        function seg(bar, a, b, cls, txt) { var d = document.createElement('div'); d.className = 'wa-seg2 ' + cls; d.style.left = pct(a); d.style.width = 'calc(' + pct(b - a) + ' - 2px)'; d.innerHTML = '<span>' + txt + '</span>'; $(bar).appendChild(d); return d; }
        function mark(a, txt, cls) { var d = document.createElement('div'); d.className = 'wa-mark ' + (cls || ''); d.style.left = pct(a); d.innerHTML = '<span>' + txt + '</span>'; $('#tc').appendChild(d); }
        var events = [], resp = null, end = done;
        var holdEnd = W === 0 ? 0 : Math.min(done, W);
        events.push([0, function () { mark(0, 'POST'); if (holdEnd > 0) seg('#tc', 0, holdEnd, 'hold', 'connection held'); }]);
        if (start) events.push([0, function () { seg('#tb', 0, start, 'pend', 'PENDING: starting'); }]);
        else events.push([0, function () { seg('#tb', 0, 0.6, 'pend', ''); }]);
        var canceledAt = null;
        if (done <= W && W > 0) {
          events.push([start, function () { seg('#tb', start || 0.6, done, 'runn', 'RUNNING'); }]);
          events.push([done, function () { mark(done, '200: SUCCEEDED + rows', 'ok'); resp = 'ok'; }]);
        } else {
          var st0 = W < start ? 'PENDING' : 'RUNNING';
          if (W >= start) events.push([start, function () { seg('#tb', start || 0.6, cancel ? W : done, 'runn', 'RUNNING'); }]);
          if (cancel) {
            canceledAt = W; end = W;
            events.push([W, function () { mark(W, '200: CANCELED', 'bad'); seg('#tb', W, W + 2, 'canc', 'CANCELED'); resp = 'cancel'; }]);
          } else {
            events.push([W, function () { mark(W, '200: ' + st0 + ' + id', 'warn'); }]);
            if (W < start) events.push([start, function () { seg('#tb', start, done, 'runn', 'RUNNING'); }]);
            var tp = W + poll, n = 0;
            while (tp < done) { (function (tt) { events.push([tt, function () { mark(tt, 'GET', 'poll'); }]); })(tp); tp += poll; n++; }
            end = tp;
            events.push([tp, function () { mark(tp, 'GET: SUCCEEDED + rows', 'ok'); resp = 'poll'; }]);
          }
        }
        if (!canceledAt) events.push([done, function () { seg('#tb', done, done + 1.5, 'succ', '✓'); }]);
        events.sort(function (a, b) { return a[0] - b[0]; });
        var clock = 0, p = Promise.resolve(), scale = 70;
        events.forEach(function (e) {
          p = p.then(function () { var dt = Math.max(0, e[0] - clock); clock = e[0]; $('#tcur').style.left = pct(clock); $('#sk').textContent = 't = ' + clock + ' s'; return sleep(Math.min(1400, dt * scale) + 60); }).then(function () { $('#tcur').style.left = pct(e[0]); $('#sk').textContent = 't = ' + e[0] + ' s'; e[1](); });
        });
        return p.then(function () {
          chk();
          var rows = [['Cardiology', '1284'], ['Oncology', '806'], ['Pediatrics', '1517']];
          var ok = { statement_id: id, status: { state: 'SUCCEEDED' }, manifest: { format: 'JSON_ARRAY', schema: { column_count: 2, columns: [{ name: 'department', type_name: 'STRING', position: 0 }, { name: 'visits', type_name: 'LONG', position: 1 }] }, total_chunk_count: 1, total_row_count: 3, truncated: false }, result: { chunk_index: 0, row_offset: 0, row_count: 3, data_array: rows } };
          if (resp === 'cancel') { $('#sr').innerHTML = A.json({ statement_id: id, status: { state: 'CANCELED' } }); A.say($('#sv'), '🛑 <span class="mono">on_wait_timeout: CANCEL</span> stopped the statement after ' + W + ' s. Good for interactive tools that must answer fast; never for long ETL.', 'warn'); return; }
          $('#sr').innerHTML = A.json(ok);
          if (resp === 'ok') A.say($('#sv'), '✅ Finished in ' + done + ' s, within the ' + W + ' s wait: <b>one request</b>, rows inline. Note: every value in <span class="mono">data_array</span> is a string, even <span class="mono">visits</span>; the manifest tells you the type.', 'good');
          else A.say($('#sv'), '🔁 The first response came at ' + W + ' s with a <span class="mono">statement_id</span> and state ' + (W < start ? 'PENDING' : 'RUNNING') + '. The client polled <span class="mono">GET /api/2.0/sql/statements/{id}</span> every ' + poll + ' s until SUCCEEDED. ' + (W === 0 ? '<span class="mono">"0s"</span> means fully asynchronous: submit now, collect later.' : 'The query kept running after the timeout because on_wait_timeout is CONTINUE.'), 'good');
        });
      });
    };
    upd();
  }

  function chunks(el) {
    var box = h(title('Big results: <em>chunks and links</em>', 'Pick a result size and a disposition. INLINE returns JSON rows in the API responses (up to 25 MiB). EXTERNAL_LINKS returns short-lived presigned URLs to files in cloud storage.') +
      '<div class="wa-form"><label>rows <select id="kr"><option value="2000">2,000 (~0.2 MiB)</option><option value="120000">120,000 (~12 MiB)</option><option value="3000000">3,000,000 (~300 MiB)</option></select></label>' +
      '<label>disposition <select id="kd"><option>INLINE</option><option>EXTERNAL_LINKS</option></select></label>' +
      '<label>format <select id="kf"><option>JSON_ARRAY</option><option>ARROW_STREAM</option><option>CSV</option></select></label></div>' +
      '<div class="ctrls"><button class="btn acc" id="kg">▶ fetch the result</button></div>' +
      '<div class="wa-three" id="kst"><div class="wa-node" id="kn1">🐍<small>client</small></div><div class="wa-node" id="kn2">🏭<small>/api/2.0/sql/statements</small></div><div class="wa-node" id="kn3">🪣<small>cloud storage</small></div></div>' +
      '<div class="wa-lab">chunks</div><div class="wa-chunks" id="kc"></div>' +
      '<div class="wa-two"><div><div class="wa-lab">what the client sends</div><div id="klog" class="wa-log"></div></div><div><div class="wa-lab">last response (shortened)</div><div id="kres"></div></div></div>' +
      '<div class="verdict" id="kv">Press ▶.</div>');
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); }, stage = $('#kst');
    function sync() {
      var inl = $('#kd').value === 'INLINE';
      Array.prototype.forEach.call($('#kf').options, function (o) { o.disabled = inl && o.value !== 'JSON_ARRAY'; });
      if (inl) $('#kf').value = 'JSON_ARRAY';
    }
    $('#kd').onchange = sync;
    $('#kg').onclick = function () {
      A.run(box, function (chk, sleep) {
        var rows = +$('#kr').value, disp = $('#kd').value, fmt = $('#kf').value, mib = rows / 10000, id = '01f0d6a2-77c1';
        $('#kc').innerHTML = ''; $('#klog').innerHTML = ''; $('#kres').innerHTML = '';
        A.wires(stage, [[$('#kn1'), $('#kn2')], [$('#kn2'), $('#kn3'), disp === 'INLINE' ? 'off' : '']]);
        function log(t) { $('#klog').insertAdjacentHTML('beforeend', '<div class="wa-drop">' + t + '</div>'); }
        log('<b>POST</b> /api/2.0/sql/statements <span class="pf-small">disposition=' + disp + ', format=' + fmt + '</span>');
        return A.hop(stage, $('#kn1'), $('#kn2'), 'POST', { dur: 650 }).then(function () {
          chk();
          if (disp === 'INLINE' && mib > 25) {
            return A.hop(stage, $('#kn2'), $('#kn1'), '<span class="wa-st s4">FAILED</span>', { dur: 600, cls: 'bad' }).then(function () {
              chk(); $('#kres').innerHTML = A.json({ statement_id: id, status: { state: 'FAILED', error: { error_code: 'BAD_REQUEST', message: 'Inline byte limit exceeded (result is larger than 25 MiB). Use EXTERNAL_LINKS.' } } });
              A.say($('#kv'), '❌ ~' + Math.round(mib) + ' MiB does not fit INLINE (limit 25 MiB): the statement fails and is canceled. Use <b>EXTERNAL_LINKS</b>, or reduce with <span class="mono">row_limit</span> / <span class="mono">byte_limit</span> (then <span class="mono">manifest.truncated</span> is true).', 'bad');
            });
          }
          var per = disp === 'INLINE' ? 4 : 64, n = Math.max(1, Math.ceil(mib / per)), shown = Math.min(n, 12);
          $('#kc').innerHTML = Array.apply(null, Array(shown)).map(function (_, i) { return '<span class="wa-chunk" data-i="' + i + '">' + i + '</span>'; }).join('') + (n > shown ? '<span class="pf-small">… ' + n + ' chunks in all</span>' : '');
          var rowsPer = Math.ceil(rows / n);
          var first = { statement_id: id, status: { state: 'SUCCEEDED' }, manifest: { format: fmt, total_chunk_count: n, total_row_count: rows, truncated: false }, result: { chunk_index: 0, row_offset: 0, row_count: rowsPer } };
          if (disp === 'INLINE') first.result.data_array = [['Cardiology', '2026-12-01', '…'], '…'];
          else first.result.external_links = [{ chunk_index: 0, row_offset: 0, row_count: rowsPer, external_link: 'https://…s3.amazonaws.com/…/chunk0?X-Amz-Signature=…', expiration: '2026-12-11T10:29:41Z' }];
          if (n > 1) first.result.next_chunk_index = 1, first.result.next_chunk_internal_link = '/api/2.0/sql/statements/' + id + '/result/chunks/1?row_offset=' + rowsPer;
          var k = 0;
          function getChunk(i) {
            var c = $('#kc [data-i="' + i + '"]');
            var p = i === 0 ? A.hop(stage, $('#kn2'), $('#kn1'), '200 + chunk 0', { dur: 550, cls: 'ok' }).then(function () { $('#kres').innerHTML = A.json(first); })
              : (log('<b>GET</b> …/statements/' + id + '/result/chunks/' + i), A.hop(stage, $('#kn1'), $('#kn2'), 'GET chunk ' + i, { dur: 420 }).then(function () { chk(); return A.hop(stage, $('#kn2'), $('#kn1'), disp === 'INLINE' ? 'rows' : 'link', { dur: 420, cls: 'ok' }); }));
            return p.then(function () {
              chk();
              if (disp === 'EXTERNAL_LINKS') {
                log('<b>GET</b> presigned URL of chunk ' + i + ' <span class="pf-small">(no Authorization header!)</span>');
                return A.hop(stage, $('#kn1'), $('#kn3'), 'GET file', { dur: 500 }).then(function () { chk(); return A.hop(stage, $('#kn3'), $('#kn1'), fmt === 'ARROW_STREAM' ? '🏹 arrow' : fmt === 'CSV' ? '📄 csv' : '{ } json', { dur: 500, cls: 'ok' }); });
              }
            }).then(function () { chk(); if (c) c.classList.add('got'); k++; });
          }
          var q = Promise.resolve();
          for (var i = 0; i < shown; i++) (function (ii) { q = q.then(function () { return getChunk(ii); }); })(i);
          return q.then(function () {
            chk();
            A.say($('#kv'), disp === 'INLINE' ? '✅ ' + n + ' chunk' + (n > 1 ? 's' : '') + ' of JSON rows through the API. Follow <span class="mono">next_chunk_internal_link</span> until it is missing. After the last chunk is fetched the statement is closed.' :
              '✅ ' + n + ' chunk' + (n > 1 ? 's' : '') + ': each API call returns a presigned URL, and the bytes come straight from cloud storage. Do <b>not</b> send your Databricks token to that URL (it already carries temporary credentials), and fetch it before it expires (a new GET of the chunk gives a new URL). Chunk sizes here are illustrative.', 'good');
          });
        });
      });
    };
    sync();
  }

  var PATIENTS = [['P-1001', 'cardio', 'Maya Chen'], ['P-1002', 'onco', 'Tom Baker'], ['P-1003', 'cardio', 'Reka Toth'], ['P-1004', 'peds', 'Kenji Sato'], ['P-1005', 'onco', 'Ana Ruiz']];
  function params(el) {
    var box = h(title('Parameters, <em>not string glue</em>', 'An internal tool asks for a department and runs SQL through the API. Type a normal value, then try the classic attack.') +
      '<div class="ctrls"><label>department: <input id="pi" value="cardio" spellcheck="false" class="wa-in"></label><button class="btn wa-sm" id="px">try: x\' OR \'1\'=\'1</button><button class="btn acc" id="pg">▶ run both</button></div>' +
      '<div class="wa-two"><div><div class="wa-lab">❌ f-string</div><div id="p1"></div><div id="p1r"></div></div><div><div class="wa-lab">✅ named parameter</div><div id="p2"></div><div id="p2r"></div></div></div>' +
      '<div class="verdict" id="pv">Parameter markers are <span class="mono">:name</span> in the SQL, with a <span class="mono">parameters</span> list in the request (type defaults to STRING).</div>');
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); };
    function draw() {
      var v = $('#pi').value;
      $('#p1').innerHTML = A.code('sql = f"SELECT * FROM visits WHERE dept = \'{dept}\'"\n# sent statement:\n# SELECT * FROM visits WHERE dept = \'' + v + '\'\nw.statement_execution.execute_statement(\n    warehouse_id=wh_id, statement=sql)', 'py');
      $('#p2').innerHTML = A.code('from databricks.sdk.service.sql import StatementParameterListItem as P\nw.statement_execution.execute_statement(\n    warehouse_id=wh_id,\n    statement="SELECT * FROM visits WHERE dept = :dept",\n    parameters=[P(name="dept", value=dept)])', 'py') + A.json({ statement: 'SELECT * FROM visits WHERE dept = :dept', parameters: [{ name: 'dept', value: v }] });
    }
    function rowsFor(v, injected) {
      if (injected) return PATIENTS;
      return PATIENTS.filter(function (p) { return p[1] === v; });
    }
    $('#pi').oninput = draw;
    $('#px').onclick = function () { $('#pi').value = "x' OR '1'='1"; draw(); };
    $('#pg').onclick = function () {
      var v = $('#pi').value, inj = /'\s*or\s*'?1'?\s*=\s*'?1/i.test(v), broken = !inj && v.indexOf("'") >= 0;
      A.run(box, function (chk, sleep) {
        $('#p1r').innerHTML = ''; $('#p2r').innerHTML = '';
        return sleep(300).then(function () {
          chk();
          $('#p1r').innerHTML = broken ? '<div class="verdict bad">PARSE_SYNTAX_ERROR: the quote in the value broke the SQL</div>' : A.tbl(['id', 'dept', 'name'], rowsFor(v, inj).map(function (r) { return [r[0], r[1], r[2]]; }), inj ? 'leak' : '');
          return sleep(500);
        }).then(function () {
          chk();
          $('#p2r').innerHTML = A.tbl(['id', 'dept', 'name'], rowsFor(v, false).map(function (r) { return [r[0], r[1], r[2]]; }));
          A.say($('#pv'), inj ? '🚨 The f-string turned the input into SQL: <b>every patient</b> came back. With a parameter the input stays a value: no department is literally called <span class="mono">x\' OR \'1\'=\'1</span>, so 0 rows.' : '✅ Same result for a normal value. The difference shows only when someone types something nasty, so always use parameters.', inj ? 'bad' : 'good');
        });
      });
    };
    draw();
  }

  SC.push({
    id: 'statement', icon: '🧾', title: 'Run SQL over REST', sub: 'The Statement Execution API: POST with wait_timeout, PENDING → RUNNING → SUCCEEDED, polling, result chunks, external links, parameters.',
    thumb: '<div class="wa-th"><span class="b">POST</span><span>/sql/statements</span><i>→</i><span>PENDING</span><span>RUNNING</span><span class="g">SUCCEEDED</span></div>',
    steps: [
      timeline,
      chunks,
      params,
      A.quizStep('Quick check', [
        { id: 'wa-st1', q: 'You POST a statement with <span class="mono">"wait_timeout": "10s"</span>. The query needs 40 s. What do you get after 10 s (default on_wait_timeout)?', options: ['An error: the timeout was too short', 'A response with the statement_id and state PENDING or RUNNING; the query continues and you poll GET /api/2.0/sql/statements/{id}', 'The first 10 seconds of rows', 'Nothing until the query finishes'], correct: 1,
          why: 'wait_timeout (0 or 5–50 s) is how long the POST waits. With the default CONTINUE the statement keeps running; you poll by id. With CANCEL it would be canceled.' },
        { id: 'wa-st2', q: 'A report needs 2 GB of query results in Arrow format. Which settings?', options: ['INLINE + JSON_ARRAY', 'INLINE + ARROW_STREAM', 'EXTERNAL_LINKS + ARROW_STREAM, then download each chunk\'s presigned URL without the Authorization header', 'Split the query into 100 queries of 20 MB'], correct: 2,
          why: 'INLINE is limited to 25 MiB and JSON_ARRAY. EXTERNAL_LINKS supports ARROW_STREAM and CSV, and the bytes come directly from cloud storage through short-lived URLs.' }
      ])
    ]
  });
})();
