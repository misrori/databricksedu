/* Lakeflow storyboard: Connect gets data in, Spark Declarative Pipelines transform it, Jobs orchestrate everything.
   One small simulator per frame. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc;
  var SC = window.LF_SCENES = [];

  // ---------------------------------------------------------------- helpers
  var KW = /\b(CREATE|OR|REFRESH|STREAMING|TABLE|MATERIALIZED|VIEW|AS|SELECT|FROM|STREAM|WHERE|GROUP BY|JOIN|ON|CONSTRAINT|EXPECT|VIOLATION|DROP|ROW|COPY INTO|FILEFORMAT|COPY_OPTIONS|REPLACE|IF|NOT|EXISTS|from|import|def|return|for|in|if|else|True|False|None)\b/g;
  function code(src) {
    var s = esc(src).replace(/(--[^\n]*|#[^\n]*)/g, '<span class="cm">$1</span>');
    s = s.replace(/('[^'\n]*'|"[^"\n]*")(?![^<]*<\/span>)/g, '<span class="st">$1</span>');
    s = s.replace(KW, function (m) { return '<span class="kw">' + m + '</span>'; });
    return '<pre class="code">' + s + '</pre>';
  }
  function seg(name, opts, cur) {
    return '<span class="lf-segb" data-seg="' + name + '">' + opts.map(function (o) {
      return '<button data-v="' + o[0] + '"' + (String(o[0]) === String(cur) ? ' class="lf-on"' : '') + '>' + o[1] + '</button>';
    }).join('') + '</span>';
  }
  function onSeg(box, name, fn) {
    box.querySelectorAll('[data-seg="' + name + '"] button').forEach(function (b) {
      b.onclick = function () {
        box.querySelectorAll('[data-seg="' + name + '"] button').forEach(function (x) { x.classList.toggle('lf-on', x === b); });
        fn(b.dataset.v);
      };
    });
  }
  function hm(x) { var hh = Math.floor(x), mm = Math.round((x - hh) * 60); if (mm === 60) { hh++; mm = 0; } return (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm; }

  // ════════════════════════════════════════════════════════════════ 1 ── the family
  var PRODS = [
    ['c', '🔌 Lakeflow Connect', 'get data in', ['Managed connectors: SaaS apps (Salesforce, Workday, ServiceNow) and databases (SQL Server, PostgreSQL)', 'Files from cloud storage: Auto Loader, COPY INTO, read_files', 'Lands raw data as tables in Unity Catalog']],
    ['p', '🌊 Spark Declarative Pipelines', 'transform it, declaratively', ['You write the tables (SQL or Python), not the steps', 'The pipeline builds the graph, runs it in order, incrementally', 'Expectations for data quality, AUTO CDC for SCD 1 and 2']],
    ['j', '🕸️ Lakeflow Jobs', 'orchestrate everything', ['A DAG of tasks: notebooks, pipelines, SQL, dashboards, dbt, Python', 'Triggers: schedule, file arrival, table update, continuous', 'Parameters, branches, loops, retries and repair runs']]
  ];
  var SCEN = [
    ['Sync Salesforce accounts into the lakehouse every hour', 'c', 'A <b>managed SaaS connector</b>: you pick the objects, it creates an ingestion pipeline that loads them incrementally into streaming tables. No API code to write.'],
    ['Replicate 40 tables from SQL Server, with every change', 'c', 'A <b>database connector</b>: an ingestion gateway reads the change log (CDC) and an ingestion pipeline applies the changes to streaming tables.'],
    ['Pick up new JSON files from a volume as they land', 'cp', 'File ingestion is part of Lakeflow Connect (standard connectors). Written as <span class="mono">STREAM read_files(...)</span> in a streaming table, it is Auto Loader running inside a <b>pipeline</b>.'],
    ['Clean orders bronze → silver → gold with quality rules', 'p', 'Declare three tables and their <b>expectations</b>. The pipeline works out the order, processes only new rows, and records the rule violations.'],
    ['Keep a customer dimension as SCD Type 2', 'p', '<span class="mono">AUTO CDC INTO ... STORED AS SCD TYPE 2</span> in a pipeline: ordering by a sequence column and the history rows are handled for you.'],
    ['Every night: a notebook, then a pipeline, then a dashboard refresh', 'j', 'Three different kinds of work in a fixed order on a schedule: that is a <b>job</b> with a notebook task, a pipeline task and a dashboard task.'],
    ['Start as soon as another team\'s table is updated', 'j', 'A <b>table update trigger</b> on a job. No empty runs, no runs that start too early.'],
    ['After a failure, re-run only the failed step', 'j', 'A <b>repair run</b> re-runs only the failed tasks and their dependents. Successful tasks keep their results.']
  ];
  SC.push({
    id: 'family', icon: '🗺️', title: 'The Lakeflow family', sub: 'Three products, three jobs to do: get data in, transform it, orchestrate everything. Click a scenario to see who does it.',
    thumb: '<div class="lf-th"><span class="c">Connect</span><i>→</i><span class="p">Pipelines</span><i>+</i><span class="j">Jobs</span></div>',
    steps: [
      function (el) {
        var box = h(title('Who does <em>what?</em>', 'Lakeflow is the data engineering family of Databricks. Click a scenario: the product that handles it lights up.') +
          '<div class="lf-scen" id="fs">' + SCEN.map(function (s, i) { return '<button data-i="' + i + '">' + s[0] + '</button>'; }).join('') + '</div>' +
          '<div class="lf-flowrow mt" id="ff"><div class="lf-n"><b>🏢 Sources</b>apps, databases, files</div><span class="lf-a">→</span><div class="lf-n c" data-p="c"><b>🔌 Connect</b>ingest</div><span class="lf-a">→</span>' +
          '<div class="lf-n"><b>🥉 bronze</b>raw tables</div><span class="lf-a">→</span><div class="lf-n p" data-p="p"><b>🌊 Pipelines</b>transform</div><span class="lf-a">→</span><div class="lf-n"><b>🥈🥇 silver, gold</b>clean, aggregated</div><span class="lf-a">→</span><div class="lf-n"><b>📊 🤖</b>BI, ML, apps</div></div>' +
          '<div class="lf-umb" id="fu"><span class="lf-ul">🕸️ Lakeflow Jobs runs and schedules all of it, plus notebooks, SQL, dashboards and ML</span></div>' +
          '<div class="lf-prods" id="fp">' + PRODS.map(function (p) { return '<div class="lf-prod ' + p[0] + '" data-p="' + p[0] + '"><h4>' + p[1] + '</h4><div class="lf-tagline">' + p[2] + '</div><ul>' + p[3].map(function (x) { return '<li>' + x + '</li>'; }).join('') + '</ul></div>'; }).join('') + '</div>' +
          '<div class="verdict" id="fv">Pick a scenario above.</div>');
        el.appendChild(box);
        function lit(ps) {
          box.querySelectorAll('[data-p]').forEach(function (n) { n.classList.toggle('lf-lit', ps.indexOf(n.dataset.p) >= 0); });
          box.querySelector('#fu').classList.toggle('lf-lit', ps.indexOf('j') >= 0);
        }
        lit('cpj');
        box.querySelectorAll('#fs button').forEach(function (b) {
          b.onclick = function () {
            var s = SCEN[+b.dataset.i];
            box.querySelectorAll('#fs button').forEach(function (x) { x.classList.toggle('lf-on', x === b); });
            lit(s[1]);
            box.querySelector('#fv').innerHTML = '<b>' + s[1].split('').map(function (k) { return { c: 'Lakeflow Connect', p: 'Spark Declarative Pipelines', j: 'Lakeflow Jobs' }[k]; }).join(' + ') + '.</b> ' + s[2];
            box.querySelector('#fv').className = 'verdict good';
          };
        });
      },
      function (el) {
        el.appendChild(h(title('Side by side') + '<table class="dt2 mini" style="font-size:14px"><tr><th></th><th>🔌 Lakeflow Connect</th><th>🌊 Spark Declarative Pipelines</th><th>🕸️ Lakeflow Jobs</th></tr>' +
          '<tr><td><b>Job to do</b></td><td>get data in</td><td>turn raw data into clean tables</td><td>run work in order, on time</td></tr>' +
          '<tr><td><b>You write</b></td><td>almost nothing: pick a source and objects, or one <span class="mono">read_files</span> query</td><td>table definitions: SQL or Python files in a folder</td><td>a DAG of tasks with dependencies</td></tr>' +
          '<tr><td><b>Who decides the order</b></td><td>the connector</td><td><b>the pipeline</b>, from table references</td><td><b>you</b>, with "depends on" edges</td></tr>' +
          '<tr><td><b>Incremental state</b></td><td>managed for you</td><td>checkpoints per flow, managed for you</td><td>none of its own: tasks bring their own</td></tr>' +
          '<tr><td><b>Result</b></td><td>streaming tables in Unity Catalog</td><td>streaming tables, materialized views</td><td>job runs with status per task</td></tr>' +
          '<tr><td><b>Older names</b></td><td>(Auto Loader, COPY INTO stay)</td><td>Delta Live Tables (DLT)</td><td>Workflows</td></tr></table>' +
          '<div class="callout sk thin">They nest: a managed connector creates an <b>ingestion pipeline</b>; a pipeline can ingest files with Auto Loader; and a <b>job</b> can run both, as a pipeline task next to notebooks, SQL and dashboards.</div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'lf-family', q: 'Which Lakeflow product decides the order in which bronze, silver and gold tables are refreshed when they are defined in one pipeline?',
          options: ['Lakeflow Jobs, from the task dependencies you draw', 'Spark Declarative Pipelines, from the table references in the code', 'Lakeflow Connect', 'Unity Catalog'], correct: 1,
          why: 'Inside a pipeline you never write "run bronze first". The pipeline reads which table each query reads from and builds the dependency graph itself. Jobs order tasks; a whole pipeline is one task there.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 2 ── imperative vs declarative
  var RESP = [
    ['Create the target tables', 'you', 'eng'],
    ['Run bronze before silver before gold', 'you', 'eng'],
    ['Remember which rows were already processed', 'you', 'eng'],
    ['Retry and restart after a failure', 'you', 'eng'],
    ['Check data quality and count bad rows', 'you', 'eng'],
    ['Add a new table in the middle of the flow', 'you', 'eng'],
    ['Write the transformation logic', 'you', 'you']
  ];
  SC.push({
    id: 'declarative', icon: '⚖️', title: 'Steps or declarations?', sub: 'The same medallion flow as notebooks wired in a job, or as a pipeline. Flip the switch and count who does the work.',
    thumb: '<div class="lf-th"><span class="bad">you: 7</span><i>vs</i><span class="ok">you: 1</span></div>',
    steps: [
      function (el) {
        var box = h(title('Who is <em>responsible?</em>', 'Same three tables. Imperative: notebooks that run commands, ordered by you. Declarative: you only say what each table is.') +
          '<div class="lf-ctl">' + seg('mode', [['imp', '📓 notebooks + a job (imperative)'], ['dec', '🌊 a pipeline (declarative)']], 'imp') + '<span class="lf-kv">things you own <b id="dn"></b></span></div>' +
          '<div class="lf-g2"><table class="lf-resp" id="dt"></table><div id="dc"></div></div>');
        el.appendChild(box);
        var mode = 'imp';
        var IMP = '# notebook 1: bronze  (job task 1)\ndf = (spark.readStream.format("cloudFiles")\n        .option("cloudFiles.format", "json")\n        .load("/Volumes/shop/raw/orders/"))\n(df.writeStream\n   .option("checkpointLocation", "/Volumes/shop/chk/bronze")\n   .trigger(availableNow=True)\n   .toTable("orders_bronze"))\n\n# notebook 2: silver  (job task 2, depends on 1)\n# ... its own checkpoint, filter bad rows, count them yourself\n\n# notebook 3: gold  (job task 3, depends on 2)\nspark.sql("CREATE OR REPLACE TABLE daily_revenue AS ...")';
        var DEC = '-- transformations/orders.sql: the whole flow\nCREATE OR REFRESH STREAMING TABLE orders_bronze\nAS SELECT * FROM STREAM read_files(\n  \'/Volumes/shop/raw/orders/\', format => \'json\');\n\nCREATE OR REFRESH STREAMING TABLE orders_silver (\n  CONSTRAINT valid_id EXPECT (order_id IS NOT NULL) ON VIOLATION DROP ROW)\nAS SELECT * FROM STREAM(orders_bronze);\n\nCREATE OR REFRESH MATERIALIZED VIEW daily_revenue\nAS SELECT date(order_ts) AS d, sum(amount) AS revenue\nFROM orders_silver GROUP BY ALL;';
        function draw() {
          var k = mode === 'imp' ? 1 : 2, n = RESP.filter(function (r) { return r[k] === 'you'; }).length;
          box.querySelector('#dn').textContent = n + ' of ' + RESP.length;
          box.querySelector('#dt').innerHTML = RESP.map(function (r) { return '<tr><td>' + r[0] + '</td><td style="text-align:right"><span class="lf-who ' + r[k] + ' lf-pop">' + (r[k] === 'you' ? '🙋 you' : '⚙️ the pipeline') + '</span></td></tr>'; }).join('');
          box.querySelector('#dc').innerHTML = code(mode === 'imp' ? IMP : DEC) + '<div class="lf-small">' + (mode === 'imp' ? 'Plus a job with three tasks and two dependency edges, three checkpoint folders, and your own quality counters.' : 'One file, or one file per table. Start the pipeline: it builds the graph and runs it.') + '</div>';
        }
        onSeg(box, 'mode', function (v) { mode = v; draw(); });
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'lf-declarative', q: 'You add a new table between silver and gold in a pipeline. What else must you change so that it runs in the right order?',
          options: ['Add a dependency edge in the job', 'Nothing: the pipeline reads the new table\'s references and puts it in the graph', 'Rename the files so they sort in the right order', 'Create a checkpoint folder for it'], correct: 1,
          why: 'In a declarative pipeline the order comes from which tables each query reads. File names and file order do not matter, and checkpoints are managed for you.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 3 ── a pipeline is a folder
  var BASEF = [
    { f: 'bronze_orders.sql', name: 'orders_bronze', type: 'st', reads: ['📂 orders/'], code: "CREATE OR REFRESH STREAMING TABLE orders_bronze\nAS SELECT * FROM STREAM read_files(\n  '/Volumes/shop/raw/orders/', format => 'json');" },
    { f: 'customers.sql', name: 'customers', type: 'mv', reads: ['📂 customers/'], code: "CREATE OR REFRESH MATERIALIZED VIEW customers\nAS SELECT * FROM read_files(\n  '/Volumes/shop/raw/customers/', format => 'csv');" },
    { f: 'daily_revenue.sql', name: 'daily_revenue', type: 'mv', reads: ['orders_silver'], code: "CREATE OR REFRESH MATERIALIZED VIEW daily_revenue\nAS SELECT date(order_ts) AS d, sum(amount) AS revenue\nFROM orders_silver\nGROUP BY ALL;" },
    { f: 'orders_silver.py', name: 'orders_silver', type: 'st', reads: ['orders_bronze'], code: "from pyspark import pipelines as dp\n\n@dp.table\n@dp.expect_or_drop(\"valid_id\", \"order_id IS NOT NULL\")\ndef orders_silver():\n    return spark.readStream.table(\"orders_bronze\")" }
  ];
  var EXTRA = { f: 'top_customers.sql', name: 'top_customers', type: 'mv', reads: ['orders_silver', 'customers'], code: "CREATE OR REFRESH MATERIALIZED VIEW top_customers\nAS SELECT c.name, sum(o.amount) AS spent\nFROM orders_silver o JOIN customers c ON o.customer_id = c.id\nGROUP BY ALL;" };
  var BAD = { f: 'vip_orders.sql', name: 'vip_orders', type: 'mv', reads: ['orders_clean'], code: "CREATE OR REFRESH MATERIALIZED VIEW vip_orders\nAS SELECT * FROM orders_clean   -- no file defines orders_clean\nWHERE amount > 1000;" };
  var PSTEPS = ['📄 read every file', '🔎 find table references', '🕸️ build the graph', '✅ validate', '▶ update the tables in order'];
  SC.push({
    id: 'folder', icon: '📁', title: 'A pipeline is a folder of transformations', sub: 'Drop SQL and Python files in a folder, in any order. Start it: the pipeline builds the graph itself.',
    thumb: '<div class="lf-th"><span>📄 b.sql</span><span>📄 a.py</span><i>→</i><span class="p">graph</span></div>',
    steps: [
      function (el) {
        var box = h(title('You write files, <em>it builds the graph</em>', 'The files are sorted by name, not by flow: daily_revenue comes before orders_silver. Press Dry run or Start.') +
          '<div class="lf-ctl"><button class="btn" id="pdry">🧪 Dry run</button><button class="btn acc" id="pgo">▶ Start</button><button class="btn" id="padd">＋ add top_customers.sql</button><button class="btn" id="pbad">＋ add a file with a typo</button><button class="btn" id="p0">↺</button></div>' +
          '<div class="lf-steps" id="pst"></div>' +
          '<div style="display:grid;grid-template-columns:380px 1fr;gap:14px;align-items:start"><div><div class="lf-tree" id="ptree"></div><div id="pcode" class="mt lf-codew"></div></div><div><div id="pgraph"></div><div class="verdict" id="pv"></div></div></div>');
        el.appendChild(box);
        var files, sel, state, phase;
        function reset() { files = BASEF.slice(); sel = 'orders_silver.py'; state = 'idle'; phase = -1; }
        reset();
        function graphOf() {
          var names = {}; files.forEach(function (f) { names[f.name] = f; });
          var srcs = {}, missing = [];
          files.forEach(function (f) { f.reads.forEach(function (r) { if (r.indexOf('📂') === 0) srcs[r] = 1; else if (!names[r]) missing.push([r, f]); }); });
          var depth = {};
          function d(n) { if (depth[n] !== undefined) return depth[n]; var f = names[n]; if (!f) return 1; var m = 0; f.reads.forEach(function (r) { m = Math.max(m, r.indexOf('📂') === 0 ? 0 : d(r)); }); return (depth[n] = m + 1); }
          files.forEach(function (f) { d(f.name); });
          return { names: names, srcs: Object.keys(srcs), missing: missing, depth: depth };
        }
        function drawGraph(g, ran) {
          var cols = {}; g.srcs.forEach(function (s) { (cols[0] = cols[0] || []).push({ id: s, label: s, type: 'src' }); });
          files.forEach(function (f) { var c = g.depth[f.name]; (cols[c] = cols[c] || []).push({ id: f.name, label: f.name, type: f.type, file: f.f }); });
          g.missing.forEach(function (m) { if (!cols[0].some(function (x) { return x.id === m[0]; })) cols[0].push({ id: m[0], label: m[0], type: 'miss' }); });
          var pos = {}, W = 170, Hn = 50, maxc = 0;
          Object.keys(cols).forEach(function (c) { maxc = Math.max(maxc, +c); cols[c].forEach(function (n, i) { pos[n.id] = { x: 10 + c * (W + 40), y: 34 + i * (Hn + 22), n: n }; }); });
          var Hh = Math.max.apply(null, Object.keys(cols).map(function (c) { return cols[c].length; })) * (Hn + 22) + 40, g2 = '';
          var heads = ['sources', 'bronze', 'silver', 'gold', 'gold+'];
          for (var c = 0; c <= maxc; c++) g2 += '<text class="lf-colh" x="' + (10 + c * (W + 40)) + '" y="18">' + (c === 0 ? 'sources' : 'step ' + c + ' · ' + (heads[c] || '')) + '</text>';
          files.forEach(function (f) { f.reads.forEach(function (r) { var a = pos[r], b = pos[f.name]; if (!a || !b) return; g2 += '<path class="lf-ge' + (a.n.type === 'miss' ? ' lf-bad' : '') + '" d="M' + (a.x + W) + ' ' + (a.y + Hn / 2) + ' C ' + (a.x + W + 25) + ' ' + (a.y + Hn / 2) + ', ' + (b.x - 25) + ' ' + (b.y + Hn / 2) + ', ' + b.x + ' ' + (b.y + Hn / 2) + '" marker-end="url(#lfah)"/>'; }); });
          Object.keys(pos).forEach(function (id) {
            var p = pos[id], n = p.n, cls = n.type === 'miss' ? 'lf-miss' : n.type + (ran && n.type !== 'src' ? ' lf-ran' : '');
            g2 += '<rect class="lf-gn ' + cls + '" x="' + p.x + '" y="' + p.y + '" width="' + W + '" height="' + Hn + '"/>';
            g2 += '<text class="lf-gt" x="' + (p.x + 10) + '" y="' + (p.y + 21) + '">' + esc(n.label) + '</text><text class="lf-gs" x="' + (p.x + 10) + '" y="' + (p.y + 39) + '">' + (n.type === 'st' ? 'streaming table' : n.type === 'mv' ? 'materialized view' : n.type === 'src' ? 'files in a volume' : '❓ not defined anywhere') + (ran && n.type !== 'src' && n.type !== 'miss' ? ' · ✓ updated' : '') + '</text>';
          });
          return '<svg class="lf-graph" viewBox="0 0 ' + ((maxc + 1) * (W + 40)) + ' ' + Hh + '"><defs><marker id="lfah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#8f897c"/></marker></defs>' + g2 + '</svg>';
        }
        function draw() {
          var sorted = files.slice().sort(function (a, b) { return a.f < b.f ? -1 : 1; });
          box.querySelector('#ptree').innerHTML = '<div class="lf-dir">📁 my_pipeline/</div><div class="lf-dir">&nbsp;&nbsp;📁 transformations/</div>' + sorted.map(function (f) {
            return '<div class="lf-f' + (f.f === sel ? ' lf-on' : '') + (f === EXTRA && files.indexOf(EXTRA) >= 0 && f.f !== sel ? ' lf-new' : '') + (f === BAD ? ' lf-badf' : '') + '" data-f="' + f.f + '">&nbsp;&nbsp;&nbsp;&nbsp;📄 ' + f.f + ' <small>' + f.type.toUpperCase() + '</small></div>';
          }).join('');
          box.querySelectorAll('#ptree [data-f]').forEach(function (n) { n.onclick = function () { sel = n.dataset.f; draw(); }; });
          var cur = files.filter(function (f) { return f.f === sel; })[0] || files[0];
          box.querySelector('#pcode').innerHTML = code(cur.code);
          var g = graphOf(), err = g.missing.length > 0;
          box.querySelector('#pst').innerHTML = PSTEPS.map(function (s, i) {
            var c = phase < 0 ? '' : (err && i === 3) ? 'lf-err' : (err && i > 3) ? '' : i <= phase ? 'lf-done' : '';
            return '<span class="' + c + '">' + (i + 1) + '. ' + s + '</span>';
          }).join('');
          var v = box.querySelector('#pv');
          if (state === 'idle') { box.querySelector('#pgraph').innerHTML = '<div class="lf-empty" style="padding:40px 10px">No graph yet. The pipeline builds it when you press 🧪 Dry run or ▶ Start.</div>'; v.className = 'verdict'; v.innerHTML = 'Click a file to read it. Notice: no file says what runs first.'; return; }
          box.querySelector('#pgraph').innerHTML = drawGraph(g, state === 'run' && !err);
          if (err) { v.className = 'verdict bad'; v.innerHTML = '❌ <b>Table or view not found: orders_clean</b>, referenced in vip_orders.sql. The pipeline stops at validation, <b>before any data moves</b>: no table was updated. Fix the name (orders_silver) and start again.'; return; }
          var order = {}; files.forEach(function (f) { (order[g.depth[f.name]] = order[g.depth[f.name]] || []).push(f.name); });
          var ord = Object.keys(order).sort().map(function (k) { return order[k].join(' + '); }).join(' → ');
          v.className = 'verdict good';
          v.innerHTML = state === 'dry' ? '🧪 <b>Dry run</b>: the code is parsed and the graph is checked, but no data is processed. Order found: <b>' + ord + '</b>.' :
            '▶ <b>Update finished.</b> Order: <b>' + ord + '</b>. Tables in the same step run in parallel. Streaming tables read only new data; materialized views are kept correct.';
        }
        box.querySelector('#pdry').onclick = function () { state = 'dry'; phase = 3; draw(); };
        box.querySelector('#pgo').onclick = function () { state = 'run'; phase = 4; draw(); };
        box.querySelector('#padd').onclick = function () { if (files.indexOf(EXTRA) < 0) files.push(EXTRA); sel = EXTRA.f; if (state !== 'idle') phase = state === 'run' ? 4 : 3; draw(); };
        box.querySelector('#pbad').onclick = function () { if (files.indexOf(BAD) < 0) files.push(BAD); sel = BAD.f; draw(); };
        box.querySelector('#p0').onclick = function () { reset(); draw(); };
        draw();
      },
      function (el) {
        el.appendChild(h(title('You focus on the <em>transformation</em>') + '<div class="cmp" style="--n:2">' +
          '<div class="card sk"><h4>🙋 You write</h4>' + list(['One query per table, in <b>SQL or Python</b> files (mixed in one pipeline).', '<span class="mono">STREAM</span> / <span class="mono">readStream</span> for a streaming table, a plain read for a materialized view.', 'Expectations next to the table they protect.', 'Settings once: default catalog and schema, serverless compute, configuration values such as a source path.']) + '</div>' +
          '<div class="card sk alt"><h4>⚙️ The pipeline does</h4>' + list(['Finds the references and builds the <b>graph</b>.', 'Validates it (dry run) before touching data.', 'Runs tables in order, in parallel where it can.', 'Keeps checkpoints, retries in production mode, records everything in the <b>event log</b>.']) + '</div></div>' +
          '<div class="callout sk thin">The <b>Lakeflow Pipelines Editor</b> shows the files, the graph and a data preview side by side. Schedule the pipeline itself, or run it as a <b>pipeline task in a job</b>.</div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'lf-folder', q: 'One file of a pipeline reads a table that no file defines. What happens when you start it?',
          options: ['The other tables are updated, only that one fails', 'Validation fails before any data is processed', 'The missing table is created empty', 'The pipeline waits until the table appears'], correct: 1,
          why: 'The pipeline builds and validates the whole graph first. A reference it cannot resolve stops the update before any table is touched. A dry run catches it without even starting compute for the data.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 4 ── ST, MV, temp view
  var DS = [
    { label: 'update 1', src: [[1, 'HU', 50], [2, 'AT', 30], [3, 'HU', 20]], fresh: [0, 1, 2], note: 'First update. The streaming table reads all three rows once. The materialized view computes the totals. The temporary view is used inside the update and not stored.' },
    { label: 'update 2: 2 new rows', src: [[1, 'HU', 50], [2, 'AT', 30], [3, 'HU', 20], [4, 'AT', 40], [5, 'HU', 10]], fresh: [3, 4], note: 'Two rows were appended. The streaming table reads <b>only rows 4 and 5</b>. The materialized view is refreshed, incrementally when it can be.' },
    { label: 'update 3: row 2 corrected', src: [[1, 'HU', 50], [2, 'AT', 300], [3, 'HU', 20], [4, 'AT', 40], [5, 'HU', 10]], fresh: [], fix: 1, note: 'Row 2 was corrected from 30 to 300. The materialized view is <b>correct again</b> (AT = 340). The streaming table already read row 2: it keeps 30. A streaming read expects appends; by default it even stops on such a change unless told to skip change commits.' }
  ];
  SC.push({
    id: 'datasets', icon: '🧱', title: 'Streaming table, materialized view, view', sub: 'Three kinds of datasets in a pipeline, three different answers to: what does an update read?',
    thumb: '<div class="lf-th"><span class="c">ST: new rows</span><span class="p">MV: correct</span></div>',
    steps: [
      function (el) {
        var box = h(title('What does <em>each update</em> read?') + '<div class="lf-ctl">' + seg('u', DS.map(function (d, i) { return [i, d.label]; }), 0) + '</div>' +
          '<div class="lf-g3"><div class="lf-box"><h4>📥 source: orders</h4><table class="lf-t" id="ds"></table></div>' +
          '<div class="lf-box"><h4>🌊 streaming table</h4><div class="lf-small">CREATE STREAMING TABLE ... FROM STREAM(orders)</div><table class="lf-t" id="dst"></table><div class="lf-small" id="dstn"></div></div>' +
          '<div class="lf-box"><h4>🧮 materialized view</h4><div class="lf-small">CREATE MATERIALIZED VIEW ... sum(amount) GROUP BY country</div><table class="lf-t" id="dmv"></table><div class="lf-small mt">🫥 a <b>temporary view</b> would hold the same query, but only inside the update: nothing is stored or published.</div></div></div>' +
          '<div class="verdict" id="dv"></div>');
        el.appendChild(box);
        function draw(k) {
          var d = DS[k], st = {};
          for (var i = 0; i <= k; i++) DS[i].fresh.forEach(function (j) { st[j] = DS[i].src[j]; });
          box.querySelector('#ds').innerHTML = '<tr><th>id</th><th>country</th><th>amount</th></tr>' + d.src.map(function (r, i) { return '<tr class="' + (d.fresh.indexOf(i) >= 0 || d.fix === i ? 'lf-hl' : '') + '"><td>' + r[0] + '</td><td>' + r[1] + '</td><td class="lf-r">' + r[2] + '</td></tr>'; }).join('');
          box.querySelector('#dst').innerHTML = '<tr><th>id</th><th>country</th><th>amount</th></tr>' + Object.keys(st).map(function (j) { var r = st[j], stale = d.fix === +j; return '<tr class="' + (d.fresh.indexOf(+j) >= 0 ? 'lf-hl' : stale ? 'lf-stale' : '') + '"><td>' + r[0] + '</td><td>' + r[1] + '</td><td class="lf-r">' + r[2] + (stale ? ' ≠ 300' : '') + '</td></tr>'; }).join('');
          box.querySelector('#dstn').textContent = 'rows read in this update: ' + d.fresh.length;
          var agg = {}; d.src.forEach(function (r) { agg[r[1]] = (agg[r[1]] || 0) + r[2]; });
          box.querySelector('#dmv').innerHTML = '<tr><th>country</th><th>revenue</th></tr>' + Object.keys(agg).sort().map(function (c) { return '<tr class="lf-hl"><td>' + c + '</td><td class="lf-r">' + agg[c] + '</td></tr>'; }).join('');
          box.querySelector('#dv').innerHTML = d.note;
        }
        onSeg(box, 'u', function (v) { draw(+v); });
        draw(0);
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'lf-datasets', q: 'A gold table joins orders with a customer table that is sometimes corrected. Which dataset type keeps it right?',
          options: ['Streaming table', 'Materialized view', 'Temporary view', 'Either: they behave the same'], correct: 1,
          why: 'A materialized view is kept correct on every refresh, including updates and deletes in its sources. A streaming table processes each source row once and does not revisit rows it already read.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 5 ── Lakeflow Connect chooser
  var LAYERS = [['🔌', 'Managed connectors', 'SaaS apps and databases. Fully managed, incremental, CDC-aware'], ['📂', 'Standard connectors', 'files in cloud storage (Auto Loader, COPY INTO, read_files), Kafka, Kinesis'],
    ['⬆️', 'Upload / Add data', 'one-off CSV, JSON or Excel files into a table or a volume'], ['🤝', 'Partner Connect', 'Fivetran and others, for sources not covered natively'], ['🛠️', 'Custom code', 'JDBC or REST in a notebook: you own paging, retries, incrementality']];
  var SRC = [
    ['☁️ Salesforce, Workday, ServiceNow', 0, 'A <b>managed SaaS connector</b>. Store the credentials in a Unity Catalog <b>connection</b>, pick the objects, and it creates an <b>ingestion pipeline</b> that writes streaming tables. It runs serverless, no gateway needed.'],
    ['🗄️ SQL Server or PostgreSQL', 0, 'A <b>managed database connector</b>. An <b>ingestion gateway</b> reads the change log (CDC) continuously; an <b>ingestion pipeline</b> applies the changes to streaming tables, as SCD 1 or 2.'],
    ['📁 JSON / CSV files landing in a volume', 1, 'A <b>streaming table with Auto Loader</b>: <span class="mono">CREATE OR REFRESH STREAMING TABLE ... AS SELECT * FROM STREAM read_files(...)</span>. Only new files are read, at any scale. <span class="mono">COPY INTO</span> also works for thousands of files.'],
    ['📨 Kafka or Kinesis', 1, 'A <b>standard connector</b>: read the topic as a stream (in a pipeline or a notebook) into a bronze streaming table.'],
    ['📊 One Excel file from a colleague', 2, 'The <b>Upload / Add data</b> UI: it creates a table (or puts the file in a volume) in a few clicks. Not for anything that repeats.'],
    ['🧩 A niche SaaS tool with no connector', 3, '<b>Partner Connect</b> (for example Fivetran) if the company already uses one, otherwise <b>custom code</b> as the last resort.']
  ];
  SC.push({
    id: 'connect', icon: '🔌', title: 'Lakeflow Connect: getting data in', sub: 'Pick a source. Start from the most managed option that fits and move down only when you must.',
    thumb: '<div class="lf-th"><span class="c">🔌 managed</span><span>📂 files</span><span>⬆️ upload</span></div>',
    steps: [
      function (el) {
        var box = h(title('Which ingestion option <em>for this source?</em>') + '<div class="lf-g2"><div><div class="lf-scen" id="cs" style="flex-direction:column">' + SRC.map(function (s, i) { return '<button data-i="' + i + '">' + s[0] + '</button>'; }).join('') + '</div><div class="verdict" id="cv">Pick a source.</div></div>' +
          '<div><div class="lf-small" style="margin-bottom:4px">from most managed (top) to most custom (bottom)</div><div class="lf-layers" id="cl">' + LAYERS.map(function (l) { return '<div class="lf-layer"><b>' + l[0] + ' ' + l[1] + '</b><br>' + l[2] + '</div>'; }).join('') + '</div></div></div>' +
          '<div class="callout sk thin">Whatever the path, the data should land in <b>Unity Catalog</b> tables, with files in volumes: <span class="mono">/Volumes/&lt;catalog&gt;/&lt;schema&gt;/&lt;volume&gt;/</span>.</div>');
        el.appendChild(box);
        box.querySelectorAll('#cs button').forEach(function (b) {
          b.onclick = function () {
            var s = SRC[+b.dataset.i];
            box.querySelectorAll('#cs button').forEach(function (x) { x.classList.toggle('lf-on', x === b); });
            box.querySelectorAll('#cl .lf-layer').forEach(function (n, i) { n.classList.toggle('lf-lit', i === s[1]); });
            box.querySelector('#cv').className = 'verdict good'; box.querySelector('#cv').innerHTML = s[2];
          };
        });
      },
      function (el) {
        el.appendChild(h(title('What a managed connector <em>creates</em>') + '<div class="lf-flowrow">' +
          '<div class="lf-n"><b>🏢 Source</b>app or database</div><span class="lf-a">→</span><div class="lf-n c lf-lit"><b>🔑 Connection</b>credentials as a UC object</div><span class="lf-a">→</span>' +
          '<div class="lf-n"><b>🚪 Gateway</b>databases only: reads the change log</div><span class="lf-a">→</span><div class="lf-n c lf-lit"><b>⚙️ Ingestion pipeline</b>which objects to sync</div><span class="lf-a">→</span><div class="lf-n p lf-lit"><b>🌊 Streaming tables</b>in your catalog and schema</div></div>' +
          '<div class="cols mt"><div>' + list(['+Incremental after the first full load: only changes travel.', '+Schema changes and deletes are handled by the connector.', '+The ingestion pipeline is a pipeline: schedule it, or run it as a task in a job.']) + '</div><div>' +
          code("-- the simplest Connect path: files, as a streaming table\nCREATE OR REFRESH STREAMING TABLE bronze_orders\nAS SELECT *, _metadata.file_name AS source_file\nFROM STREAM read_files('/Volumes/shop/raw/orders/',\n                       format => 'json');") + '</div></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'lf-connect', q: 'You must keep 30 SQL Server tables in sync, including updates and deletes. What do you set up?',
          options: ['A nightly CTAS over a JDBC read', 'A managed database connector: ingestion gateway + ingestion pipeline', 'COPY INTO from the database', 'Upload / Add data once a day'], correct: 1,
          why: 'The database connector reads the change log through the ingestion gateway and applies inserts, updates and deletes incrementally. A nightly full JDBC read is the custom, last-resort option.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 6 ── three loaders, run twice
  SC.push({
    id: 'rerun', icon: '📂', title: 'Run it again: which loader re-reads?', sub: 'CTAS, COPY INTO and a streaming table with Auto Loader on the same folder. Land files, run all three, land more, run again.',
    thumb: '<div class="lf-th"><span class="bad">CTAS: all</span><span class="ok">COPY: new</span><span class="ok">ST: new</span></div>',
    steps: [
      function (el) {
        var box = h(title('Same folder, <em>three loaders</em>', 'Every file holds 1,000 rows.') +
          '<div class="lf-ctl"><button class="btn" id="rn">📄 a new file lands</button><button class="btn" id="rx">📄 a file with a new column (coupon)</button><button class="btn acc" id="rr">▶ run all three</button><button class="btn" id="r0">↺</button></div>' +
          '<div class="lf-box"><h4>📁 /Volumes/shop/raw/orders/</h4><div class="lf-files" id="rf"></div></div><div class="lf-g3 mt" id="rl"></div><div class="verdict" id="rv"></div>');
        el.appendChild(box);
        var st;
        function reset() { st = { files: [{ n: 'part_1.json', x: false }, { n: 'part_2.json', x: false }], runs: 0, ctas: { rows: 0, read: [], x: false }, copy: { done: {}, rows: 0, read: [], x: false }, auto: { done: {}, rows: 0, read: [], x: false } }; }
        reset();
        var LD = [['ctas', '📦 CTAS + read_files', 'CREATE OR REPLACE TABLE ... AS SELECT * FROM read_files(...)'], ['copy', '📋 COPY INTO', "COPY INTO bronze FROM '...' ... COPY_OPTIONS ('mergeSchema' = 'true')"], ['auto', '🌊 streaming table (Auto Loader)', 'CREATE OR REFRESH STREAMING TABLE ... FROM STREAM read_files(...)']];
        function draw() {
          box.querySelector('#rf').innerHTML = st.files.map(function (f) { var seen = st.copy.done[f.n]; return '<span class="lf-fchip' + (f.x ? ' lf-xcol' : !seen && st.runs ? ' lf-newf' : '') + '">' + f.n + (f.x ? ' +coupon' : '') + '</span>'; }).join('');
          box.querySelector('#rl').innerHTML = LD.map(function (l) {
            var s = st[l[0]];
            var schema = !s.x ? '' : l[0] === 'ctas' ? 'Schema inferred again from all files: <b>coupon</b> appears.' : l[0] === 'copy' ? '<b>mergeSchema</b> added the coupon column to the table.' : 'Auto Loader detected <b>coupon</b> and evolved the schema (it restarts once to pick it up; a pipeline retries for you). Values that do not fit the schema go to <span class="mono">_rescued_data</span>.';
            return '<div class="lf-ldr"><h4>' + l[1] + '</h4><div class="lf-small mono" style="font-size:11.5px">' + esc(l[2]) + '</div>' +
              '<div class="lf-small mt">read in the last run</div><div class="lf-read">' + (s.read.length ? s.read.map(function (n) { return '<span class="lf-r1">' + n + '</span>'; }).join('') : '<span>nothing</span>') + '</div>' +
              '<div><span class="lf-big">' + (s.rows / 1000).toLocaleString() + 'k</span> rows in the table</div>' + (schema ? '<div class="lf-small mt">' + schema + '</div>' : '') + '</div>';
          }).join('');
        }
        box.querySelector('#rn').onclick = function () { st.files.push({ n: 'part_' + (st.files.length + 1) + '.json', x: false }); draw(); };
        box.querySelector('#rx').onclick = function () { st.files.push({ n: 'part_' + (st.files.length + 1) + '.json', x: true }); draw(); };
        box.querySelector('#rr').onclick = function () {
          st.runs++;
          st.ctas.read = st.files.map(function (f) { return f.n; }); st.ctas.rows = st.files.length * 1000; st.ctas.x = st.files.some(function (f) { return f.x; });
          ['copy', 'auto'].forEach(function (k) {
            var s = st[k]; s.read = [];
            st.files.forEach(function (f) { if (!s.done[f.n]) { s.done[f.n] = 1; s.read.push(f.n); s.rows += 1000; if (f.x) s.x = true; } });
          });
          var nNew = st.copy.read.length;
          box.querySelector('#rv').className = 'verdict ' + (nNew ? 'good' : 'warn');
          box.querySelector('#rv').innerHTML = 'Run ' + st.runs + ': CTAS re-read <b>all ' + st.files.length + '</b> files and rebuilt the table. COPY INTO and the streaming table read <b>' + nNew + '</b> new file' + (nNew === 1 ? '' : 's') + (nNew ? '' : ': nothing to do, 0 rows inserted. They are idempotent') + '. Same rows in all three tables, very different work.';
          draw();
        };
        box.querySelector('#r0').onclick = function () { reset(); box.querySelector('#rv').className = 'verdict'; box.querySelector('#rv').innerHTML = 'Two files are waiting. Press ▶ run all three.'; draw(); };
        box.querySelector('#rv').innerHTML = 'Two files are waiting. Press ▶ run all three.';
        draw();
      },
      function (el) {
        el.appendChild(h(title('Which one when') + '<table class="dt2 mini" style="font-size:14px"><tr><th></th><th>CTAS + read_files</th><th>COPY INTO</th><th>Streaming table / Auto Loader</th></tr>' +
          '<tr><td>re-run</td><td>reads <b>all</b> files</td><td>only <b>new</b> files</td><td>only <b>new</b> files</td></tr><tr><td>state</td><td>none</td><td>kept in the target table</td><td>a checkpoint, managed for you</td></tr>' +
          '<tr><td>scale</td><td>small, one-off</td><td>thousands of files</td><td><b>millions</b> of files</td></tr><tr><td>schema drift</td><td>re-inferred</td><td><span class="mono">mergeSchema</span></td><td>evolution modes, hints, <span class="mono">_rescued_data</span></td></tr></table>' +
          '<div class="callout sk thin">Add <span class="mono">_metadata.file_name</span> and <span class="mono">current_timestamp()</span> to every bronze table: you will always know which file a row came from, and when.</div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'lf-rerun', q: 'COPY INTO has loaded part_1 and part_2. You run the same COPY INTO again, with no new files. What happens?',
          options: ['Both files are loaded again: duplicates', '0 rows are inserted: already-loaded files are skipped', 'The table is replaced', 'It fails because the files were already loaded'], correct: 1,
          why: 'COPY INTO is idempotent: it remembers which files it loaded and skips them. Use the force option only when you really want to reload.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 7 ── a job: DAG, failure, repair
  var TASKS = [
    { id: 'A', name: 'Ingest_orders', kind: 'ingestion pipeline', deps: [], x: 0, y: 0 },
    { id: 'B', name: 'Ingest_customers', kind: 'notebook', deps: [], x: 0, y: 1 },
    { id: 'C', name: 'Clean_Data', kind: 'pipeline task', deps: ['A', 'B'], x: 1, y: 0.5 },
    { id: 'D', name: 'Aggregate', kind: 'SQL', deps: ['C'], x: 2, y: 0 },
    { id: 'N', name: 'Notify', kind: 'notebook · run if', deps: ['C'], x: 2, y: 1 },
    { id: 'E', name: 'Report', kind: 'dashboard', deps: ['D'], x: 3, y: 0 }
  ];
  SC.push({
    id: 'jobs', icon: '🕸️', title: 'Lakeflow Jobs: a DAG of tasks', sub: 'Make a task fail, see who is skipped, then repair only what failed. Change when the Notify task runs.',
    thumb: '<div class="lf-th"><span class="ok">A</span><i>→</i><span class="bad">C</span><i>→</i><span>D</span></div>',
    steps: [
      function (el) {
        var box = h(title('Run, fail, <em>repair</em>') +
          '<div class="lf-ctl"><label class="toggle"><input type="checkbox" id="jf"><span class="sw"></span> Clean_Data has a bug</label><span class="lf-lab">Notify runs if</span>' + seg('ri', [['ok', 'All succeeded'], ['done', 'All done'], ['fail', 'At least one failed']], 'fail') + '</div>' +
          '<div class="lf-ctl"><button class="btn acc" id="jr">▶ Run now</button><button class="btn" id="jp" disabled>🩹 Repair run</button><span class="lf-kv">run <b id="jn">–</b></span></div>' +
          '<div id="jd"></div><div class="verdict" id="jv">Press ▶ Run now.</div>');
        el.appendChild(box);
        var stat = {}, runs = 0, runIf = 'fail', lastFailed = false;
        function exec(repair) {
          var bug = box.querySelector('#jf').checked, prev = stat; stat = {};
          TASKS.forEach(function (t) {
            if (repair && prev[t.id] === 'Succeeded' || repair && prev[t.id] === 'Kept') { stat[t.id] = 'Kept'; return; }
            var ups = t.deps.map(function (d) { return stat[d]; });
            var allOk = ups.every(function (s) { return s === 'Succeeded' || s === 'Kept'; }), anyFail = ups.some(function (s) { return s === 'Failed' || s === 'Upstream'; });
            if (t.id === 'N') {
              var go = runIf === 'ok' ? allOk : runIf === 'done' ? true : anyFail;
              stat[t.id] = go ? 'Succeeded' : (runIf === 'ok' ? 'Upstream' : 'Excluded'); return;
            }
            if (!allOk) { stat[t.id] = 'Upstream'; return; }
            stat[t.id] = t.id === 'C' && bug ? 'Failed' : 'Succeeded';
          });
          lastFailed = stat.C === 'Failed';
        }
        var LBL = { Succeeded: '✓ Succeeded', Failed: '✗ Failed', Upstream: 'Upstream failed', Kept: '↺ not re-run', Excluded: 'Excluded (condition not met)' };
        function draw() {
          var W = 180, Hn = 56, gx = 46, gy = 30, X = function (t) { return 10 + t.x * (W + gx); }, Y = function (t) { return 10 + t.y * (Hn + gy); }, g = '';
          TASKS.forEach(function (t) { t.deps.forEach(function (d) { var a = TASKS.filter(function (x) { return x.id === d; })[0]; g += '<path class="lf-de" d="M' + (X(a) + W) + ' ' + (Y(a) + Hn / 2) + ' C ' + (X(a) + W + 24) + ' ' + (Y(a) + Hn / 2) + ', ' + (X(t) - 24) + ' ' + (Y(t) + Hn / 2) + ', ' + X(t) + ' ' + (Y(t) + Hn / 2) + '" marker-end="url(#lfah2)"/>'; }); });
          TASKS.forEach(function (t) {
            var s = stat[t.id] || '';
            g += '<rect class="lf-tk ' + s + '" x="' + X(t) + '" y="' + Y(t) + '" width="' + W + '" height="' + Hn + '"/><text class="lf-tn" x="' + (X(t) + 10) + '" y="' + (Y(t) + 20) + '">' + t.name + '</text><text class="lf-tt" x="' + (X(t) + 10) + '" y="' + (Y(t) + 35) + '">' + t.kind + '</text>' +
              (s ? '<text class="lf-ts" x="' + (X(t) + 10) + '" y="' + (Y(t) + 50) + '" fill="' + { Succeeded: '#2f8a57', Failed: '#bf3b2f', Upstream: '#8f897c', Kept: '#2a6fb0', Excluded: '#8f897c' }[s] + '">' + LBL[s] + '</text>' : '');
          });
          box.querySelector('#jd').innerHTML = '<svg class="lf-dag" viewBox="0 0 ' + (4 * (W + gx)) + ' ' + (2 * (Hn + gy) + 10) + '"><defs><marker id="lfah2" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#8f897c"/></marker></defs>' + g + '</svg>';
          box.querySelector('#jn').textContent = runs ? runs : '–';
          box.querySelector('#jp').disabled = !lastFailed;
        }
        function say(repair) {
          var v = box.querySelector('#jv');
          if (lastFailed) { v.className = 'verdict bad'; v.innerHTML = (repair ? 'The repair ran Clean_Data again, and it still fails: fix the bug first (turn the switch off). ' : 'Clean_Data <b>failed</b>. Aggregate and Report never start: <b>Upstream failed</b>. ') + 'Notify: <b>' + LBL[stat.N] + '</b>. Fix the code and press 🩹 Repair run.'; }
          else if (repair) { v.className = 'verdict good'; v.innerHTML = '🩹 <b>Repair run</b>: Ingest_orders and Ingest_customers kept their results and were <b>not re-run</b>. Only Clean_Data and the tasks after it ran. Less time, less money.'; }
          else { v.className = 'verdict good'; v.innerHTML = 'All tasks without dependencies started <b>in parallel</b>; each other task started when its upstream tasks finished. Notify: <b>' + LBL[stat.N] + '</b>.'; }
        }
        box.querySelector('#jr').onclick = function () { runs++; exec(false); draw(); say(false); };
        box.querySelector('#jp').onclick = function () { exec(true); draw(); say(true); };
        onSeg(box, 'ri', function (v) { runIf = v; });
        draw();
      },
      function (el) {
        el.appendChild(h(title('The building blocks') + '<div class="cols"><div><table class="dt2 mini" style="font-size:14px"><tr><th>block</th><th>what it is</th></tr>' +
          '<tr><td><b>Job</b></td><td>a named workflow: tasks, triggers, parameters, notifications, permissions</td></tr>' +
          '<tr><td><b>Task</b></td><td>notebook, Python script or wheel, SQL, dashboard, <b>pipeline</b>, dbt, Run Job, If/else, For each</td></tr>' +
          '<tr><td><b>Depends on</b></td><td>the edges of the DAG. No dependency = runs in parallel</td></tr>' +
          '<tr><td><b>Run if</b></td><td>All succeeded (default), All done, At least one failed, …</td></tr>' +
          '<tr><td><b>Compute</b></td><td>serverless, a job cluster, or a SQL warehouse for SQL and dashboards</td></tr></table></div><div>' +
          list(['+Repair run: only the failed tasks and their dependents run again.', '+Retries and timeouts per task; notifications on start, success, failure.', '-Production jobs on an all-purpose cluster: use serverless or a job cluster.', 'Max concurrent runs is 1 by default.']) + '</div></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'lf-jobs', q: 'Task 3 of a 5-task chain failed and you fixed the code. What is the cheapest way to finish the run?',
          options: ['Run the whole job again', 'Repair run: tasks 3, 4 and 5 run, tasks 1 and 2 keep their results', 'Delete and recreate the job', 'Run only task 3 by hand, then tasks 4 and 5 by hand'], correct: 1,
          why: 'A repair run re-runs only the failed tasks and their dependents, inside the same job run, so the history stays together and the successful tasks are not executed again.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 8 ── triggers over a day
  var FILES = [9.2, 9.67, 14.08, 20.5], UPD = [6, 18];
  var TRG = [['cron2', '⏰ schedule 02:00'], ['cron6', '⏰ every 6 hours'], ['file', '📄 file arrival'], ['table', '🔺 table update'], ['cont', '♾️ continuous'], ['man', '👆 manual']];
  SC.push({
    id: 'triggers', icon: '⏰', title: 'When does a job run?', sub: 'One day, four files arriving at random times, an upstream table updated twice. Pick a trigger and count the runs.',
    thumb: '<svg viewBox="0 0 220 60" width="220"><line x1="5" y1="40" x2="215" y2="40" stroke="#2c2a26" stroke-width="2.5"/><circle cx="60" cy="40" r="6" fill="#c99a1b"/><circle cx="130" cy="40" r="6" fill="#c99a1b"/><rect x="64" y="14" width="10" height="16" rx="3" fill="#d1682e"/><rect x="134" y="14" width="10" height="16" rx="3" fill="#d1682e"/></svg>',
    steps: [
      function (el) {
        var box = h(title('Pick a <em>trigger</em>', 'Yellow: a file lands. Blue: the upstream table is updated. Orange: the job runs. Hollow orange: a run that found nothing new.') +
          '<div class="lf-ctl">' + seg('tg', TRG, 'cron6') + '<button class="btn" id="tman" style="display:none">👆 Run now</button></div><div id="tsv"></div><div class="row" id="tst"></div><div class="verdict" id="tv"></div>');
        el.appendChild(box);
        var kind = 'cron6', manual = [];
        var NOTE = { cron2: 'Once a night. Files from today wait until tomorrow 02:00. Fine when data arrives at <b>known</b> times and a daily answer is enough.', cron6: 'Every 6 hours, whether or not data came. Some runs find nothing (<b>empty runs</b>), and a file can wait almost 6 hours.',
          file: 'A run starts shortly after each new file in a volume or external location (checked about every minute). No empty runs, no waiting: best when files come at <b>unpredictable</b> times.', table: 'A run starts right after the upstream Unity Catalog table is updated: never too early, never empty. Use it to chain work owned by different teams.',
          cont: 'A new run starts as soon as the previous one ends: always on, lowest latency, compute all day. For streaming-style workloads.', man: 'Only when someone (or the API, or another orchestrator) starts it. Good for ad hoc runs and testing. Press 👆 Run now.' };
        function runsOf() {
          if (kind === 'cron2') return [2]; if (kind === 'cron6') return [0, 6, 12, 18];
          if (kind === 'file') return FILES.map(function (f) { return f + 1 / 60; }); if (kind === 'table') return UPD.map(function (u) { return u + 1 / 60; });
          if (kind === 'man') return manual.slice(); return [];
        }
        function draw() {
          var W = 900, x0 = 90, x1 = W - 14, X = function (t) { return x0 + t / 24 * (x1 - x0); }, g = '', runs = runsOf();
          for (var t = 0; t <= 24; t += 3) g += '<line class="lf-tick" x1="' + X(t) + '" y1="16" x2="' + X(t) + '" y2="128"/><text class="lf-tkl" x="' + X(t) + '" y="146" text-anchor="middle">' + hm(t) + '</text>';
          g += '<text class="lf-lane" x="4" y="38">files</text><text class="lf-lane" x="4" y="72">table</text><text class="lf-lane" x="4" y="110">runs</text>';
          [34, 68, 106].forEach(function (y) { g += '<line class="lf-ax" x1="' + x0 + '" y1="' + y + '" x2="' + x1 + '" y2="' + y + '"/>'; });
          FILES.forEach(function (f) { g += '<circle class="lf-file" cx="' + X(f) + '" cy="34" r="7"><title>file at ' + hm(f) + '</title></circle>'; });
          UPD.forEach(function (u) { g += '<circle class="lf-tbl" cx="' + X(u) + '" cy="68" r="7"><title>table updated at ' + hm(u) + '</title></circle>'; });
          var input = kind === 'table' ? UPD : FILES, prev = -1, empty = 0, waits = [];
          if (kind === 'cont') g += '<rect class="lf-cont" x="' + X(0) + '" y="96" width="' + (X(24) - X(0)) + '" height="20" rx="5"/>';
          runs.forEach(function (r) {
            var got = input.filter(function (f) { return f > prev && f <= r; });
            if (!got.length) empty++;
            got.forEach(function (f) { waits.push(r - f); g += '<line class="lf-wait" x1="' + X(f) + '" y1="' + (kind === 'table' ? 68 : 34) + '" x2="' + X(r) + '" y2="98"/>'; });
            g += '<rect class="lf-run' + (got.length ? '' : ' lf-emptyrun') + '" x="' + (X(r) - 5) + '" y="96" width="10" height="20" rx="3"><title>run at ' + hm(r) + '</title></rect>';
            prev = r;
          });
          var left = kind === 'cont' ? 0 : input.filter(function (f) { return f > prev; }).length;
          box.querySelector('#tsv').innerHTML = '<svg class="lf-day" viewBox="0 0 ' + W + ' 154">' + g + '</svg>';
          var maxW = waits.length ? Math.max.apply(null, waits) : 0;
          box.querySelector('#tst').innerHTML = kind === 'cont' ? '<span class="lf-kv">runs <b>back to back, all day</b></span><span class="lf-kv">wait <b>minutes</b></span><span class="lf-kv">compute <b>always on</b></span>' :
            '<span class="lf-kv">runs <b>' + runs.length + '</b></span><span class="lf-kv">empty runs <b>' + empty + '</b></span><span class="lf-kv">longest wait <b>' + (waits.length ? hm(maxW) : '–') + '</b></span><span class="lf-kv">not processed today <b>' + left + '</b></span>';
          box.querySelector('#tv').innerHTML = NOTE[kind];
          box.querySelector('#tman').style.display = kind === 'man' ? '' : 'none';
        }
        onSeg(box, 'tg', function (v) { kind = v; draw(); });
        box.querySelector('#tman').onclick = function () { var nxt = [10, 15, 21, 23].filter(function (x) { return manual.indexOf(x) < 0; })[0]; if (nxt !== undefined) manual.push(nxt); draw(); };
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'lf-triggers', q: 'Files land in a volume a few times a day at unpredictable times. Which trigger avoids both empty runs and long waits?',
          options: ['A schedule every 5 minutes', 'File arrival', 'Continuous', 'Manual'], correct: 1,
          why: 'A file arrival trigger starts a run shortly after new files appear in the volume or external location. A 5-minute schedule wakes up hundreds of times for nothing; continuous keeps compute running all day.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 9 ── parameters and task values
  SC.push({
    id: 'params', icon: '🎛️', title: 'Parameters and task values', sub: 'One job for dev and prod, one notebook for every country, and a branch decided by a value from an earlier task.',
    thumb: '<div class="lf-th"><span>{{job.parameters.env}}</span><i>→</i><span class="ok">prod</span></div>',
    steps: [
      function (el) {
        var box = h(title('Values flow <em>through the job</em>') +
          '<div class="lf-ctl"><span class="lf-lab">env</span>' + seg('env', [['dev', 'dev'], ['prod', 'prod']], 'dev') + '<span class="lf-lab">countries</span>' + seg('cty', [['2', '["HU","AT"]'], ['4', '["HU","AT","CZ","PL"]']], '2') +
          '<span class="lf-lab">Clean_Data finds bad records</span>' + seg('bad', [['0', '0'], ['5', '5']], '5') + '</div><div id="pp"></div>');
        el.appendChild(box);
        var env = 'dev', cty = 2, bad = 5;
        function draw() {
          var C = ['HU', 'AT', 'CZ', 'PL'].slice(0, cty), cat = 'shop_' + env, br = bad > 0;
          box.querySelector('#pp').innerHTML =
            '<div class="lf-g2"><div class="lf-box"><h4>🎛️ job parameters</h4><div>env = <span class="lf-res">' + env + '</span> · countries = <span class="lf-res">' + JSON.stringify(C) + '</span></div>' +
            '<div class="lf-small mt">every task can reference them, for example a task parameter catalog = <span class="lf-ref">shop_{{job.parameters.env}}</span> → <span class="lf-res">' + cat + '</span></div></div>' +
            '<div class="lf-box"><h4>🧹 Clean_Data <small style="font-family:var(--body);font-size:13px;color:var(--soft)">notebook task</small></h4>' + code('catalog = dbutils.widgets.get("catalog")      # "' + cat + '"\nbad = count_bad_rows(f"{catalog}.raw.orders")  # ' + bad + '\ndbutils.jobs.taskValues.set(key="bad_records", value=bad)') + '</div></div>' +
            '<div class="lf-box mt"><h4>🔀 If/else task</h4><div><span class="lf-ref">{{tasks.Clean_Data.values.bad_records}} &gt; 0</span> → <span class="lf-res">' + bad + ' &gt; 0 = ' + br + '</span></div>' +
            '<div class="lf-branch mt"><div class="lf-box' + (br ? ' lf-pop' : ' lf-off') + '"><b>true →</b> Fix_Bad_Records ' + (br ? '▶ runs' : '(not run)') + '</div><div class="lf-box' + (!br ? ' lf-pop' : ' lf-off') + '"><b>false →</b> Aggregate_Records ' + (!br ? '▶ runs' : '(not run)') + '</div></div></div>' +
            '<div class="lf-box mt"><h4>🔁 For each task</h4><div>inputs <span class="lf-ref">{{job.parameters.countries}}</span> → one run of the nested notebook per item, with parameter country = <span class="lf-ref">{{input}}</span></div><div class="lf-iter">' + C.map(function (c) { return '<span>' + c + ' · ' + cat + '</span>'; }).join('') + '</div><div class="lf-small">a concurrency setting decides how many iterations run at once</div></div>' +
            '<div class="callout sk thin">Same code for dev and prod, for 2 countries or 20: only the values change. Never hard-code catalog names in task notebooks.</div>';
        }
        onSeg(box, 'env', function (v) { env = v; draw(); });
        onSeg(box, 'cty', function (v) { cty = +v; draw(); });
        onSeg(box, 'bad', function (v) { bad = +v; draw(); });
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'lf-params', q: 'A cleaning task counts bad rows. A later step must only run when that count is above zero. What do you use?',
          options: ['A job parameter set by hand before each run', 'A task value set with dbutils.jobs.taskValues.set, read by an If/else task', 'A For each task', 'Run if: All done'], correct: 1,
          why: 'Task values pass small results from one task to later ones. The If/else task compares {{tasks.Clean_Data.values.bad_records}} > 0 and runs only the matching branch.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 10 ── all three together
  var TOG = [
    ['⏰ 02:00', -1, 'The job <b>nightly_shop</b> starts on its schedule. It has three tasks in a row.', [0]],
    ['🔌 Ingestion', 0, 'Task 1 runs the <b>ingestion pipeline</b> of a managed Salesforce connector: only the changes since last night land in bronze streaming tables.', [0]],
    ['🌊 Transform', 1, 'Task 2 is a <b>pipeline task</b>: the declarative pipeline updates bronze → silver → gold in the order of its graph, checks the expectations and writes everything to its event log.', [1]],
    ['📊 Publish', 2, 'Task 3 refreshes a <b>dashboard</b> (or runs SQL on a warehouse) from the gold tables.', [2]],
    ['🔍 Next morning', 3, 'Something looks wrong? Each product has its own place to look.', [0, 1, 2]]
  ];
  SC.push({
    id: 'together', icon: '🔄', title: 'All three in one night', sub: 'A job runs a Connect ingestion, a declarative pipeline and a dashboard refresh. Step through one night and see where to look next morning.',
    thumb: '<div class="lf-th"><span class="j">⏰ job</span><i>→</i><span class="c">🔌</span><i>→</i><span class="p">🌊</span><i>→</i><span>📊</span></div>',
    steps: [
      function (el) {
        var box = h(title('One job, <em>three products</em>') + '<div class="lf-ctl"><button class="btn acc" id="tn">Next step →</button><button class="btn" id="t0">↺</button><span class="lf-kv">step <b id="tk"></b></span></div>' +
          '<div class="lf-umb lf-lit" style="margin-top:0"><span class="lf-ul">🕸️ job nightly_shop · schedule 02:00 · serverless</span><div class="lf-run3 mt" id="tt"></div></div><div class="verdict" id="tv"></div><div class="lf-look" id="tl"></div>');
        el.appendChild(box);
        var T3 = [['🔌 1 · ingest_salesforce', 'pipeline task: the connector\'s ingestion pipeline', 'c'], ['🌊 2 · shop_pipeline', 'pipeline task: bronze → silver → gold', 'p'], ['📊 3 · refresh_dashboard', 'dashboard task on a SQL warehouse', '']];
        var LOOK = [['🕸️ Job run page', 'every task, its status, duration and output; repair from here'], ['🌊 Pipeline graph and event log', 'rows per table, expectation pass / fail counts, update history'], ['🗂️ Unity Catalog lineage', 'which tables and dashboards depend on which: the impact of a change']];
        var k = 0;
        function draw() {
          var s = TOG[k];
          box.querySelector('#tk').textContent = (k + 1) + ' / ' + TOG.length + ' · ' + s[0];
          box.querySelector('#tt').innerHTML = T3.map(function (t, i) { return '<div class="lf-tsk' + (i === s[1] ? ' lf-act' : i < s[1] || k === 4 ? ' lf-fin' : '') + '"><h5>' + t[0] + '</h5><div class="lf-small">' + t[1] + '</div>' + (i < s[1] || k === 4 ? '<div class="lf-small" style="color:var(--green)">✓ succeeded</div>' : i === s[1] ? '<div class="lf-small" style="color:var(--accent)">▶ running</div>' : '') + '</div>'; }).join('');
          box.querySelector('#tv').innerHTML = s[2];
          box.querySelector('#tl').innerHTML = k === 4 ? LOOK.map(function (l) { return '<div class="lf-box lf-pop"><h4 style="font-size:21px">' + l[0] + '</h4><div class="lf-small">' + l[1] + '</div></div>'; }).join('') : '';
          box.querySelector('#tn').disabled = k >= TOG.length - 1;
        }
        box.querySelector('#tn').onclick = function () { if (k < TOG.length - 1) k++; draw(); };
        box.querySelector('#t0').onclick = function () { k = 0; draw(); };
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'lf-together', q: 'In this nightly job, where do you see how many rows an expectation dropped in orders_silver?',
          options: ['On the job run page only', 'In the pipeline\'s data quality metrics and event log', 'In Unity Catalog lineage', 'Nowhere: dropped rows are not counted'], correct: 1,
          why: 'The job shows that the pipeline task succeeded or failed. The pipeline itself records per-table row counts and expectation results in its UI and event log.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 11 ── which tool when
  var WQ = [
    ['Replicate 40 tables from SQL Server, with every change', 'c', 'A managed database connector: gateway + ingestion pipeline.'],
    ['Clean JSON orders and drop rows without an id', 'p', 'A streaming table with an expectation ON VIOLATION DROP ROW.'],
    ['Every night: a notebook, then a pipeline, then a dashboard', 'j', 'A job with three tasks and dependencies, on a schedule.'],
    ['Re-run only the task that failed', 'j', 'A repair run of the job.'],
    ['Keep an SCD Type 2 history of customers', 'p', 'AUTO CDC INTO ... STORED AS SCD TYPE 2 in a pipeline.'],
    ['Pull Workday data without writing any code', 'c', 'A managed SaaS connector.']
  ];
  SC.push({
    id: 'which', icon: '🧭', title: 'Which tool when?', sub: 'Six situations from the three courses. Pick Connect, Pipelines or Jobs.',
    thumb: '<div class="lf-th"><span class="c">C</span><span class="p">P</span><span class="j">J</span><i>?</i></div>',
    steps: [
      function (el) {
        var box = h(title('Connect, Pipelines <em>or Jobs?</em>') + '<div id="wq"></div>');
        el.appendChild(box);
        var i = 0, ok = 0;
        function draw() {
          var q = box.querySelector('#wq');
          if (i >= WQ.length) {
            q.innerHTML = '<div class="verdict good">Done: <b>' + ok + ' / ' + WQ.length + '</b>. Connect brings data in, Pipelines turn it into tables, Jobs decide when and in which order everything runs.</div><div class="row mt"><button class="btn" id="wa">↺ again</button></div>';
            q.querySelector('#wa').onclick = function () { i = 0; ok = 0; draw(); }; return;
          }
          q.innerHTML = '<div class="lf-small">situation ' + (i + 1) + ' of ' + WQ.length + '</div><div class="lf-q">' + WQ[i][0] + '</div><div class="lf-scen"><button data-a="c">🔌 Lakeflow Connect</button><button data-a="p">🌊 Spark Declarative Pipelines</button><button data-a="j">🕸️ Lakeflow Jobs</button></div><div id="wv"></div>';
          q.querySelectorAll('[data-a]').forEach(function (b) {
            b.onclick = function () {
              var right = b.dataset.a === WQ[i][1]; if (right) ok++;
              q.querySelectorAll('[data-a]').forEach(function (x) { x.disabled = true; if (x.dataset.a === WQ[i][1]) x.classList.add('lf-ok'); });
              if (!right) b.classList.add('lf-no');
              q.querySelector('#wv').innerHTML = '<div class="verdict ' + (right ? 'good' : 'bad') + '">' + (right ? '✓ ' : '✗ ') + WQ[i][2] + '</div><div class="row mt"><button class="btn acc" id="wn">next →</button></div>';
              q.querySelector('#wn').onclick = function () { i++; draw(); };
            };
          });
        }
        draw();
      }
    ]
  });
})();
