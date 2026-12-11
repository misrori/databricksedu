/* Workspace API storyboard, frames 7-8: VS Code extension and Databricks Connect (vscode), recap. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, esc = S.esc, A = window.WA, WS = A.WS;
  var SC = window.WA_SCENES = window.WA_SCENES || [];

  // ═══════════════════════════════════════════════════════════════ 7 · vscode
  var ACTS = [
    ['edit', '✏️ edit ingest.py', 'Editing, linting, git and unit tests without Spark all happen on the laptop. Nothing is sent.'],
    ['sync', '🔄 sync files', 'The extension (or <span class="mono">databricks bundle sync</span>) copies changed files to your folder in the workspace, so notebooks and jobs there see your latest code.'],
    ['deploy', '🚀 deploy the bundle', '<span class="mono">databricks bundle deploy -t dev</span>: files go to <span class="mono">.bundle/…/files</span>, then REST calls create or update the job. The job now exists in the workspace.'],
    ['run', '▶ run the job', '<span class="mono">databricks bundle run -t dev clinic_job</span>: one POST run-now; the code runs on <b>workspace compute</b>. VS Code only shows the status and the link.'],
    ['wf', '☁️ run file as workflow', 'The extension uploads the file and runs it as a one-off job run on Databricks. Output comes back into VS Code.'],
    ['connect', '🔌 Databricks Connect', 'Your Python runs <b>on the laptop</b>. Each DataFrame action sends a query plan to remote compute, which reads the data and sends back only the result.'],
    ['udf', '🧪 a Python UDF via Connect', 'The UDF body is serialized and executed <b>on the remote compute</b>, next to the data. Its Python dependencies must exist there too.'],
    ['pandas', '🐼 pandas on the result', 'After <span class="mono">toPandas()</span> the data is a local pandas DataFrame: plotting and printing run on the laptop (keep the result small).']
  ];
  function where(el) {
    var box = h(title('What runs <em>where?</em>', 'Click an action. The glowing box is where the code executes; the chips show what crosses the network.') +
      '<div class="ctrls">' + ACTS.map(function (a) { return '<button class="btn wa-sm" data-a="' + a[0] + '">' + a[1] + '</button>'; }).join('') + '</div>' +
      '<div class="wa-where" id="vw"><div class="wa-side lap"><h5>💻 laptop · VS Code</h5><div class="wa-box" id="v-ed">📝 editor · git</div><div class="wa-box" id="v-py">🐍 local Python (+ Databricks Connect)</div><div class="wa-box" id="v-cli">⌨️ extension → Databricks CLI</div></div>' +
      '<div class="wa-gap"></div>' +
      '<div class="wa-side ws"><h5>☁️ workspace</h5><div class="wa-box" id="v-files">📁 /Workspace/Users/…/.bundle/clinic/dev/files</div><div class="wa-box" id="v-jobs">⚙️ Lakeflow Jobs</div><div class="wa-box" id="v-comp">🖥️ compute (serverless / cluster)</div><div class="wa-box" id="v-uc">🗂️ Unity Catalog tables</div></div></div>' +
      '<div class="verdict" id="vv">Start with ✏️, then 🚀 and ▶, then 🔌.</div>');
    el.appendChild(box);
    var st = box.querySelector('#vw'), $ = function (s) { return box.querySelector(s); };
    function glow(ids) { box.querySelectorAll('.wa-box').forEach(function (b) { b.classList.toggle('exec', ids.indexOf(b.id) >= 0); }); }
    function go(a) {
      var act = ACTS.filter(function (x) { return x[0] === a; })[0];
      A.run(box, function (chk, sleep) {
        A.say($('#vv'), act[2]);
        var H = function (f, t, txt, o) { return A.hop(st, $('#' + f), $('#' + t), txt, o).then(function () { chk(); }); };
        switch (a) {
          case 'edit': glow(['v-ed']); return sleep(200);
          case 'sync': glow(['v-ed']); return H('v-ed', 'v-files', '📄 ingest.py').then(function () { return H('v-ed', 'v-files', '📄 utils.py'); }).then(function () { glow(['v-files']); });
          case 'deploy': glow(['v-cli']); return H('v-cli', 'v-files', '📦 files').then(function () { return H('v-cli', 'v-jobs', 'POST jobs/create'); }).then(function () { glow(['v-jobs']); return H('v-jobs', 'v-cli', '{"job_id": …}', { cls: 'ok' }); });
          case 'run': glow(['v-cli']); return H('v-cli', 'v-jobs', 'POST run-now').then(function () { return H('v-jobs', 'v-comp', '▶ task'); }).then(function () { glow(['v-comp']); return H('v-comp', 'v-uc', 'read / write'); })
            .then(function () { return H('v-uc', 'v-comp', 'rows', { cls: 'ok' }); }).then(function () { return H('v-jobs', 'v-cli', 'TERMINATED SUCCESS', { cls: 'ok' }); });
          case 'wf': glow(['v-cli']); return H('v-ed', 'v-files', '📄 ingest.py').then(function () { return H('v-cli', 'v-jobs', 'runs/submit'); }).then(function () { glow(['v-comp']); return H('v-comp', 'v-uc', 'read'); }).then(function () { return H('v-comp', 'v-py', '📜 output', { cls: 'ok' }); });
          case 'connect': glow(['v-py']); return sleep(300).then(function () { return H('v-py', 'v-comp', '🌳 plan (gRPC)'); }).then(function () { glow(['v-py', 'v-comp']); return H('v-comp', 'v-uc', 'scan'); }).then(function () { return H('v-uc', 'v-comp', 'rows'); }).then(function () { return H('v-comp', 'v-py', '🏹 Arrow result', { cls: 'ok' }); }).then(function () { glow(['v-py']); });
          case 'udf': glow(['v-py']); return H('v-py', 'v-comp', '🌳 plan + 🥒 UDF').then(function () { glow(['v-comp']); return H('v-uc', 'v-comp', 'rows'); }).then(function () { return sleep(400); }).then(function () { return H('v-comp', 'v-py', '🏹 result', { cls: 'ok' }); });
          case 'pandas': glow(['v-py']); return sleep(200);
        }
      });
    }
    box.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { box.querySelectorAll('[data-a]').forEach(function (x) { x.classList.toggle('on', x === b); }); go(b.dataset.a); }; });
  }

  var LINES = [
    ['from databricks.connect import DatabricksSession', 'local', 'An import: local.'],
    ['spark = DatabricksSession.builder.serverless().getOrCreate()', 'session', 'Opens a Spark Connect session to serverless compute (or use a cluster_id from your profile). Auth: the same unified lookup as the CLI.'],
    ['df = spark.read.table("clinic_dev.ad_dev.visits")', 'plan', 'Adds a <b>Read</b> node to the plan. Nothing is read yet.'],
    ['df = df.filter("dept = \'cardio\'")', 'plan', 'Adds a <b>Filter</b>. Still lazy: no network traffic.'],
    ['agg = df.groupBy("doctor").count()', 'plan', 'Adds an <b>Aggregate</b>. Three lines of Spark, zero requests.'],
    ['pdf = agg.toPandas()', 'action', 'An <b>action</b>: the whole plan goes to the server as one message. The server optimizes and runs it next to the data, and streams back Arrow batches.'],
    ['print(pdf.head())', 'local', 'pandas and print run locally on the result you got back.']
  ];
  function trip(el) {
    var box = h(title('A DataFrame\'s <em>round trip</em>', 'Step through the script as Databricks Connect runs it. Watch the plan grow on the laptop, and count when the network is actually used.') +
      '<div class="ctrls"><button class="btn acc" id="tn">▶ next line</button><button class="btn" id="tr">↺ restart</button><span class="wa-clock" id="tc">round trips: 0</span></div>' +
      '<div class="wa-two"><div><div id="tcode"></div></div><div class="wa-trip" id="tst"><div class="wa-node big" id="tl">💻 laptop<div class="wa-plan" id="tp"><i>plan: empty</i></div><div class="wa-pdf" id="tpd"></div></div><div class="wa-node big" id="tw">🖥️ remote compute<div class="wa-stages2" id="tsg"></div></div></div></div>' +
      '<div class="verdict" id="tv">Press ▶ next line.</div>');
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); }, i = 0, trips = 0, plan = [];
    function code() { $('#tcode').innerHTML = '<pre class="code wa-code">' + LINES.map(function (l, k) { return '<span class="wa-ln' + (k === i - 1 ? ' hl' : '') + (k < i - 1 ? ' done' : '') + '">' + esc(l[0]) + '</span>'; }).join('\n') + '</pre>'; }
    function drawPlan() { $('#tp').innerHTML = plan.length ? plan.slice().reverse().map(function (p, k) { return '<span class="wa-pn' + (k === 0 ? ' wa-drop' : '') + '">' + p + '</span>'; }).join('') : '<i>plan: empty</i>'; }
    function reset() { A.cancel(box); i = 0; trips = 0; plan = []; code(); drawPlan(); $('#tpd').innerHTML = ''; $('#tsg').innerHTML = ''; $('#tc').textContent = 'round trips: 0'; A.say($('#tv'), 'Press ▶ next line.'); $('#tn').disabled = false; }
    $('#tr').onclick = reset;
    $('#tn').onclick = function () {
      if (i >= LINES.length) return;
      var l = LINES[i++]; code();
      $('#tn').disabled = true;
      A.run(box, function (chk, sleep) {
        A.say($('#tv'), l[2]);
        var st = $('#tst'), p = sleep(150);
        if (l[1] === 'session') p = A.hop(st, $('#tl'), $('#tw'), '🤝 session', { dur: 600 }).then(function () { chk(); return A.hop(st, $('#tw'), $('#tl'), 'ok', { dur: 500, cls: 'ok' }); }).then(function () { trips++; });
        if (l[1] === 'plan') p = p.then(function () { plan.push(/read/.test(l[0]) ? '📖 Read visits' : /filter/.test(l[0]) ? '🔎 Filter dept = cardio' : 'Σ Aggregate count by doctor'); drawPlan(); });
        if (l[1] === 'action') p = A.hop(st, $('#tl'), $('#tw'), '🌳 plan (' + plan.length + ' nodes)', { dur: 800 }).then(function () {
          chk(); trips++;
          var sg = $('#tsg'), q = Promise.resolve();
          ['optimize', 'scan + filter', 'shuffle', 'aggregate'].forEach(function (s) { q = q.then(function () { return sleep(350); }).then(function () { sg.insertAdjacentHTML('beforeend', '<span class="wa-drop">' + s + '</span>'); }); });
          return q;
        }).then(function () { chk(); return A.hop(st, $('#tw'), $('#tl'), '🏹 Arrow batch', { dur: 600, cls: 'ok' }); }).then(function () { chk(); return A.hop(st, $('#tw'), $('#tl'), '🏹 Arrow batch', { dur: 500, cls: 'ok' }); })
          .then(function () { chk(); $('#tpd').innerHTML = A.tbl(['doctor', 'count'], [['dr_kovacs', '412'], ['dr_lee', '388'], ['dr_osei', '301']]); });
        if (l[1] === 'local' && /print/.test(l[0])) p = p.then(function () { $('#tpd').insertAdjacentHTML('beforeend', '<div class="pf-small">printed in your VS Code terminal</div>'); });
        return p.then(function () {
          chk(); $('#tc').textContent = 'round trips: ' + trips; $('#tn').disabled = i >= LINES.length;
          if (i >= LINES.length) A.say($('#tv'), '✅ 7 lines, <b>' + trips + ' round trips</b> (open the session, run the plan). Spark is lazy, so Connect only talks to the server on actions: <span class="mono">show, collect, count, toPandas, write</span>. Breakpoints work on every line, because the Python runs in your local debugger.', 'good');
        });
      }).catch(function () { $('#tn').disabled = false; });
    };
    reset();
  }

  function extension(el) {
    var box = h(title('The extension <em>drives the CLI</em>', 'A sketch of the Databricks panel in VS Code. Every button runs a Databricks CLI command (the extension ships its own CLI) and shows its output.') +
      '<div class="wa-vsc"><div class="wa-vside"><div class="wa-vh">DATABRICKS</div>' +
      '<div class="wa-vsec"><b>CONFIGURATION</b><div>🌐 ' + WS.short.slice(0, 22) + '…</div><div>🔐 OAuth (databricks-cli)</div><div>🎯 target: <select id="xt"><option>dev</option><option>prod</option></select></div><div>🖥️ serverless</div></div>' +
      '<div class="wa-vsec"><b>BUNDLE RESOURCE EXPLORER</b><div>⚙️ Jobs</div><div class="wa-vres">clinic_job <button id="xr" title="run">▶</button></div><div>🔀 Pipelines</div><div class="wa-vres">clinic_pipeline <button id="xp" title="run">▶</button></div></div>' +
      '<div class="wa-vsec"><b>BUNDLE VARIABLES</b><div class="mono">catalog = <span id="xc">clinic_dev</span></div></div>' +
      '<div class="ctrls"><button class="btn wa-sm" id="xd">☁️ Deploy</button><button class="btn wa-sm" id="xv">✓ Validate</button></div></div>' +
      '<div class="wa-vmain"><div class="wa-vtab">OUTPUT · Databricks Bundle Logs</div><div class="wa-term tall" id="xo"><div class="wa-tl dim">waiting for a click…</div></div></div></div>' +
      '<div class="verdict" id="xv2">The same commands work in the VS Code terminal. The extension adds the explorer, one-click actions and Databricks Connect debugging.</div>');
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); };
    function t() { return $('#xt').value; }
    function pre() { return t() === 'dev' ? '[dev maya] ' : ''; }
    $('#xt').onchange = function () { $('#xc').textContent = t() === 'dev' ? 'clinic_dev' : 'clinic_prod'; A.say($('#xv2'), t() === 'prod' ? '🎯 Target <b>prod</b>: mode production, no <span class="mono">[dev …]</span> prefix, schedules active, and it should deploy as a service principal. In real projects CI/CD deploys prod, not your laptop.' : '🎯 Target <b>dev</b>: development mode adds the <span class="mono">[dev maya]</span> prefix and pauses schedules.', t() === 'prod' ? 'warn' : ''); };
    function out(lines) {
      A.run(box, function (chk, sleep) {
        var o = $('#xo'); o.innerHTML = '';
        var p = Promise.resolve();
        lines.forEach(function (l) { p = p.then(function () { return sleep(l[2] || 260); }).then(function () { var e = document.createElement('div'); e.className = 'wa-tl ' + (l[1] || ''); e.textContent = l[0]; o.appendChild(e); o.scrollTop = o.scrollHeight; }); });
        return p;
      });
    }
    var stamp = function (s) { return '2026-12-11 10:2' + s + ' '; };
    $('#xv').onclick = function () { out([['> databricks bundle validate --target ' + t(), 'b'], ['Name: clinic'], ['Target: ' + t()], ['Workspace:'], ['  Host: ' + WS.host], ['  User: ' + WS.user], ['  Path: /Workspace/Users/' + WS.user + '/.bundle/clinic/' + t()], [''], ['Validation OK!', 'ok']]); };
    $('#xd').onclick = function () { out([['> databricks bundle deploy --target ' + t(), 'b'], ['Uploading bundle files to /Workspace/Users/' + WS.user + '/.bundle/clinic/' + t() + '/files...', '', 500], ['Deploying resources...', '', 700], ['Updating deployment state...', '', 500], ['Deployment complete!', 'ok', 400]]); };
    $('#xr').onclick = function () { out([['> databricks bundle run --target ' + t() + ' clinic_job', 'b'], ['Run URL: ' + WS.host + '/jobs/518400/runs/772051234', '', 500], [stamp(0) + '"' + pre() + 'clinic_job" RUNNING', '', 900], [stamp(1) + '"' + pre() + 'clinic_job" TERMINATED SUCCESS', 'ok', 1200]]); };
    $('#xp').onclick = function () { out([['> databricks bundle run --target ' + t() + ' clinic_pipeline', 'b'], ['Update URL: ' + WS.host + '/pipelines/9f3c…/updates/4b1e…', '', 500], [stamp(0) + 'update_progress INFO "Update 4b1e… is INITIALIZING."', '', 700], [stamp(0) + 'update_progress INFO "Update 4b1e… is RUNNING."', '', 900], [stamp(1) + 'update_progress INFO "Update 4b1e… is COMPLETED."', 'ok', 1100]]); };
  }

  SC.push({
    id: 'vscode', icon: '💻', title: 'VS Code and Databricks Connect', sub: 'What runs on the laptop and what runs in the workspace: sync, bundle deploy and run from the IDE, and a DataFrame plan sent to remote compute.',
    thumb: '<div class="wa-th"><span>💻 laptop</span><i>⇄</i><span class="b">☁️ workspace</span></div>',
    steps: [
      where,
      trip,
      extension,
      A.quizStep('Quick check', [
        { id: 'wa-vs1', q: 'With Databricks Connect you run <span class="mono">df = spark.read.table("t").filter(...)</span> in VS Code and set a breakpoint on the next line. Where is the table data at that moment?', options: ['Copied to the laptop by read.table', 'Still in cloud storage: the lines only built a plan; data is read on the remote compute when an action runs', 'In the VS Code extension\'s cache', 'In the bundle\'s files folder'], correct: 1,
          why: 'Spark is lazy and Connect sends plans, not data. Only actions (show, collect, toPandas, write…) run the plan remotely, and only the result comes back.' },
        { id: 'wa-vs2', q: 'You press ▶ next to a job in the Bundle Resource Explorer. Where does the job\'s code run?', options: ['In the VS Code Python interpreter', 'On workspace compute, as a job run; VS Code shows status and output', 'In a Docker container on the laptop', 'In the browser'], correct: 1,
          why: 'The extension runs <span class="mono">databricks bundle run</span>, which calls run-now. The run happens in the workspace like any job run.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 8 · recap
  var TOOLS = [['curl', '🐚 curl'], ['cli', '⌨️ CLI'], ['sdk', '🐍 SDK'], ['bundle', '📦 bundle'], ['connect', '🔌 Connect'], ['sqlapi', '🧾 SQL Statement API']];
  var CASES = [
    ['Check that a new token works, right now, from a terminal.', ['cli', 'curl'], '<span class="mono">databricks current-user me</span> or a curl to <span class="mono">/api/2.0/preview/scim/v2/Me</span>.'],
    ['A nightly Python script lists failed runs and posts them to a chat channel.', ['sdk'], 'Logic, loops and typed objects: the SDK (it pages and retries for you).'],
    ['Deploy the same job to dev, stage and prod from Git.', ['bundle'], 'Bundles: the job is code in databricks.yml, with one target per environment.'],
    ['Step through PySpark code with breakpoints in VS Code.', ['connect'], 'Databricks Connect: local Python and debugger, remote Spark.'],
    ['A small web app shows a KPI from a SQL warehouse.', ['sqlapi', 'sdk'], 'The Statement Execution API (directly or via <span class="mono">w.statement_execution</span>).'],
    ['Call an endpoint that has no CLI command yet.', ['cli', 'curl', 'sdk'], '<span class="mono">databricks api get|post …</span>, curl, or <span class="mono">w.api_client.do(…)</span>.'],
    ['Start a job from a shell script and wait until it finishes.', ['cli'], '<span class="mono">databricks jobs run-now &lt;id&gt;</span> waits by default (polling the run), then prints the run as JSON: check <span class="mono">result_state</span>.'],
    ['See exactly which HTTP requests a command sends.', ['cli', 'curl'], '<span class="mono">--debug</span> on any CLI command; or write the curl yourself.']
  ];
  function chooser(el) {
    var box = h(title('Pick the <em>right tool</em>', 'Eight situations. Click the tool you would use (some have more than one good answer).') + '<div class="wa-score" id="ks"></div><div class="wa-cases" id="kc"></div>');
    el.appendChild(box);
    var res = {};
    box.querySelector('#kc').innerHTML = CASES.map(function (c, i) {
      return '<div class="wa-case" data-i="' + i + '"><div>' + (i + 1) + '. ' + c[0] + '</div><div class="wa-opts">' + TOOLS.map(function (t) { return '<button class="btn wa-sm" data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('') + '</div><div class="wa-fnote"></div></div>';
    }).join('');
    function score() { var n = Object.keys(res).length, ok = Object.keys(res).filter(function (k) { return res[k]; }).length; box.querySelector('#ks').innerHTML = '🧭 ' + ok + ' / ' + n + ' right' + (n === CASES.length ? (ok === n ? ' · 🎉 all eight' : ' · see the notes') : ''); }
    box.querySelectorAll('.wa-case').forEach(function (c) {
      var i = +c.dataset.i;
      c.querySelectorAll('button').forEach(function (b) {
        b.onclick = function () {
          var good = CASES[i][1].indexOf(b.dataset.t) >= 0;
          if (!(i in res)) res[i] = good;
          c.querySelectorAll('button').forEach(function (x) { x.classList.remove('right', 'wrong'); if (CASES[i][1].indexOf(x.dataset.t) >= 0 && !good) x.classList.add('right'); });
          b.classList.add(good ? 'right' : 'wrong');
          c.querySelector('.wa-fnote').innerHTML = (good ? '✓ ' : '✗ Better: ') + CASES[i][2];
          score();
        };
      });
    });
    score();
  }

  var CHEAT = [
    ['Who am I?', 'GET /api/2.0/preview/scim/v2/Me', 'curl -s -H "Authorization: Bearer $DATABRICKS_TOKEN" "$DATABRICKS_HOST/api/2.0/preview/scim/v2/Me" | jq .', 'databricks current-user me', 'w.current_user.me().user_name'],
    ['List jobs', 'GET /api/2.2/jobs/list', 'curl -s -H "Authorization: Bearer $DATABRICKS_TOKEN" "$DATABRICKS_HOST/api/2.2/jobs/list?limit=100" | jq -r \'.jobs[] | [.job_id, .settings.name] | @tsv\'', 'databricks jobs list', '[(j.job_id, j.settings.name) for j in w.jobs.list()]'],
    ['Run a job', 'POST /api/2.2/jobs/run-now', 'curl -s -X POST -H "Authorization: Bearer $DATABRICKS_TOKEN" "$DATABRICKS_HOST/api/2.2/jobs/run-now" -d \'{"job_id": 123}\'', 'databricks jobs run-now 123', 'w.jobs.run_now(job_id=123).result()'],
    ['Run status', 'GET /api/2.2/jobs/runs/get', 'curl -s -H "Authorization: Bearer $DATABRICKS_TOKEN" "$DATABRICKS_HOST/api/2.2/jobs/runs/get?run_id=456" | jq .state', 'databricks jobs get-run 456', 'w.jobs.get_run(run_id=456).state'],
    ['List catalogs', 'GET /api/2.1/unity-catalog/catalogs', 'curl -s -H "Authorization: Bearer $DATABRICKS_TOKEN" "$DATABRICKS_HOST/api/2.1/unity-catalog/catalogs" | jq -r \'.catalogs[] | [.name, .catalog_type] | @tsv\' | column -t', 'databricks catalogs list', '[c.name for c in w.catalogs.list()]'],
    ['List warehouses', 'GET /api/2.0/sql/warehouses', 'curl -s -H "Authorization: Bearer $DATABRICKS_TOKEN" "$DATABRICKS_HOST/api/2.0/sql/warehouses" | jq -r \'.warehouses[] | [.id, .name, .state] | @tsv\'', 'databricks warehouses list', '[(x.id, x.name, x.state) for x in w.warehouses.list()]'],
    ['Run SQL', 'POST /api/2.0/sql/statements', 'curl -s -X POST -H "Authorization: Bearer $DATABRICKS_TOKEN" "$DATABRICKS_HOST/api/2.0/sql/statements" -d \'{"warehouse_id": "<id>", "statement": "SELECT 1", "wait_timeout": "30s"}\'', 'databricks api post /api/2.0/sql/statements --json \'{"warehouse_id": "<id>", "statement": "SELECT 1"}\'', 'w.statement_execution.execute_statement(warehouse_id=wh_id, statement="SELECT 1", wait_timeout="30s")'],
    ['Any endpoint', 'METHOD /api/…', 'curl -s -X <METHOD> -H "Authorization: Bearer $DATABRICKS_TOKEN" "$DATABRICKS_HOST/api/…"', 'databricks api get /api/…', 'w.api_client.do("GET", "/api/…")']
  ];
  function cheat(el) {
    var box = h(title('The <em>cheat sheet</em>', 'Click a row: it lights up the one REST call behind all three columns. Click ⧉ to copy a cell.') +
      '<div id="chl"></div><div class="wa-scroll"><table class="wa-tbl wa-cheat"><tr><th>task</th><th>curl</th><th>CLI</th><th>SDK (w = WorkspaceClient())</th></tr>' +
      CHEAT.map(function (r, i) { return '<tr data-i="' + i + '"><td><b>' + r[0] + '</b><small class="mono">' + esc(r[1]) + '</small></td>' + [2, 3, 4].map(function (k) { return '<td><code>' + esc(r[k]) + '</code><button class="wa-copy" data-i="' + i + '" data-k="' + k + '" title="copy">⧉</button></td>'; }).join('') + '</tr>'; }).join('') +
      '</table></div><div class="callout sk thin">Before any of these: <span class="mono">export DATABRICKS_HOST="https://&lt;your-workspace&gt;"</span> and either <span class="mono">export DATABRICKS_TOKEN="&lt;token&gt;"</span> (curl needs it) or <span class="mono">databricks auth login --host …</span> (CLI and SDK).</div>');
    el.appendChild(box);
    var L = A.lane(box.querySelector('#chl'), { left: '🐚 ⌨️ 🐍', gates: [['🔑', 'auth'], ['🧭', 'route']] });
    box.querySelectorAll('.wa-cheat tr[data-i]').forEach(function (tr) {
      tr.onclick = function (e) {
        if (e.target.classList.contains('wa-copy')) return;
        box.querySelectorAll('.wa-cheat tr').forEach(function (x) { x.classList.toggle('on', x === tr); });
        var r = CHEAT[+tr.dataset.i], m = r[1].split(' ')[0];
        A.run(box, function (chk) { L.reset(); return L.fly('<span class="wa-m ' + m + '">' + m + '</span> ' + esc(r[1].split(' ')[1].replace('/api/', '')), { dur: 800 }).then(function () { chk(); return L.fly('<span class="wa-st s2">200</span>', { back: true, dur: 600, cls: 'ok' }); }); });
      };
    });
    box.querySelectorAll('.wa-copy').forEach(function (b) {
      b.onclick = function () {
        var t = CHEAT[+b.dataset.i][+b.dataset.k];
        try { navigator.clipboard.writeText(t).then(function () { b.textContent = '✓'; setTimeout(function () { b.textContent = '⧉'; }, 1200); }, function () { b.textContent = '✗'; }); } catch (e) { b.textContent = '✗'; }
      };
    });
  }

  SC.push({
    id: 'recap', icon: '🗺️', title: 'Recap: which tool when', sub: 'Eight situations to match with curl, the CLI, the SDK, bundles, Databricks Connect or the SQL API, and the copyable cheat sheet.',
    thumb: '<div class="wa-th col"><span>🐚 curl · ⌨️ CLI · 🐍 SDK</span><span>📦 bundles · 🔌 Connect · 🧾 SQL API</span></div>',
    steps: [
      chooser,
      cheat,
      A.quizStep('Final check', [
        { id: 'wa-rc1', q: 'What do the CLI, the Python SDK, the VS Code extension and bundles have in common?', options: ['They all need a cluster to be running', 'They are all clients of the same workspace REST API and share the unified authentication settings', 'They all run your code on the laptop', 'They all store tokens in the bundle'], correct: 1,
          why: 'All of them end in HTTPS requests to /api/… and look up credentials the same way: explicit config, environment variables, ~/.databrickscfg, then the notebook runtime.' },
        { id: 'wa-rc2', q: 'A script must create a job only if it does not exist yet, and update it otherwise. Which approach is right with the SDK?', options: ['Call w.jobs.create every time; the API rejects duplicates', 'Look it up with w.jobs.list(name=…); reset it if found, create it otherwise (or manage it with a bundle)', 'Delete all jobs first', 'Use databricks api post with --force'], correct: 1,
          why: 'Job names are not unique: create always makes a new job. Check by name and reset, or let a bundle track the job in its deployment state.' },
        { id: 'wa-rc3', q: 'Which statement about <span class="mono">databricks api get /api/2.2/jobs/list</span> is true?', options: ['It returns all jobs, like databricks jobs list', 'It sends one request and prints the raw JSON page; you follow next_page_token yourself', 'It needs a separate login', 'It only works inside a notebook'], correct: 1,
          why: 'The <span class="mono">api</span> command is a raw HTTP client with the CLI\'s authentication: no paging, no table.' }
      ])
    ]
  });
})();
