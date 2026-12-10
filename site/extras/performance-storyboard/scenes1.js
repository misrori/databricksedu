/* Performance storyboard: frames 1-7 of the "read less" half.
   engine → layout (life of a table's files) → stats → clustering → caching → profile → cost.
   scenes2.js adds shuffles, joins, skew, spill, UDFs, Photon and the recap. Styles: perf1.css (all classes p1-). */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc;
  var P = window.PERF, sql = P.sql, tbl = P.tbl, alive = P.alive, fmt = P.fmt;
  var SC = window.PERF_SCENES = window.PERF_SCENES || [];

  // ──────────────────────────────────────────────────────────── small tools used by every frame
  function ask(api, qs) {
    return function (el) {
      el.appendChild(h(title('Quick check')));
      (qs.length ? qs : [qs]).forEach(function (q, i) { var x = api.quiz(q); if (i) x.style.marginTop = '16px'; el.appendChild(x); });
    };
  }
  function ctr(n, label, cls) { return '<span class="p1-ctr ' + (cls || '') + '"><b>' + n + '</b><small>' + label + '</small></span>'; }
  function rng(seed) { var a = seed >>> 0; return function () { a = (a + 0x6D2B79F5) >>> 0; var t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function ease(k) { return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }
  // requestAnimationFrame loop that dies with its element; fn(dtMs, nowMs) returns false to stop
  function frames(el, fn) {
    var last = null, stopped = false;
    function f(ts) { if (stopped || !alive(el)) return; var dt = last === null ? 0 : ts - last; last = ts; if (fn(dt, ts) === false) return; requestAnimationFrame(f); }
    requestAnimationFrame(f);
    return { stop: function () { stopped = true; } };
  }
  function tween(el, ms, fn, done) {
    var t = 0;
    return frames(el, function (dt) { t += dt; var k = Math.min(1, t / ms); fn(ease(k), k); if (k >= 1) { if (done) done(); return false; } });
  }
  function every(el, ms, fn) { var id = setInterval(function () { if (!alive(el)) { clearInterval(id); return; } fn(); }, ms); return { stop: function () { clearInterval(id); } }; }
  function rel(stage, node) {
    var a = stage.getBoundingClientRect(), b = node.getBoundingClientRect();
    return { x: b.left - a.left + b.width / 2, y: b.top - a.top + b.height / 2, l: b.left - a.left, t: b.top - a.top, w: b.width, h: b.height };
  }
  // a chip that flies from one element to another inside a relatively positioned stage
  function fly(stage, a, b, html, cls, ms) {
    ms = ms || 700;
    return new Promise(function (res) {
      if (!alive(stage) || !a || !b) return res();
      var ra = rel(stage, a), rb = rel(stage, b), d = document.createElement('div');
      d.className = 'p1-fly ' + (cls || ''); d.innerHTML = html;
      d.style.left = ra.x + 'px'; d.style.top = ra.y + 'px'; d.style.transitionDuration = ms + 'ms';
      stage.appendChild(d);
      d.getBoundingClientRect();
      d.style.transform = 'translate(-50%,-50%) translate(' + (rb.x - ra.x) + 'px,' + (rb.y - ra.y) + 'px)';
      setTimeout(function () { d.remove(); res(); }, ms + 20);
    });
  }
  function seg(id, items, on) { return '<span class="p1-seg" id="' + id + '">' + items.map(function (it) { return '<button data-v="' + it[0] + '"' + (String(it[0]) === String(on) ? ' class="on"' : '') + '>' + it[1] + '</button>'; }).join('') + '</span>'; }
  function onSeg(box, id, fn) {
    box.querySelectorAll('#' + id + ' button').forEach(function (b) {
      b.onclick = function () { box.querySelectorAll('#' + id + ' button').forEach(function (x) { x.classList.toggle('on', x === b); }); fn(b.dataset.v); };
    });
  }
  function tog(id, label, on) { return '<label class="toggle p1-tg"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '><span class="sw"></span>' + label + '</label>'; }
  function mb(n) { return n >= 1024 ? (n / 1024).toFixed(n >= 10240 ? 0 : 1) + ' GB' : (n >= 10 ? Math.round(n) : n.toFixed(1)) + ' MB'; }
  function dur(ms) { return ms >= 60000 ? (ms / 60000).toFixed(1) + ' min' : ms >= 1000 ? (ms / 1000).toFixed(1) + ' s' : Math.round(ms) + ' ms'; }

  // ════════════════════════════════════════════════════════════════ 1 ── the Spark engine
  var CAT_PHASES = [
    ['parse', '1 · Parse', 'Unresolved logical plan'],
    ['analyze', '2 · Analyze', 'Analyzed logical plan'],
    ['optimize', '3 · Optimize', 'Optimized logical plan'],
    ['physical', '4 · Plan', 'Physical plan']
  ];
  var CAT = {
    parse: [['agg', 0, "'Aggregate", '[country], [sum(amount)]', 'un'], ['flt', 1, "'Filter", "order_date >= '2025-01-01'", 'un'], ['join', 2, "'Join", 'Inner, cust_id = id', 'un'],
      ['ro', 3, "'UnresolvedRelation", '[orders]', 'un'], ['rc', 3, "'UnresolvedRelation", '[customers]', 'un']],
    analyze: [['agg', 0, 'Aggregate', '[country#21], [sum(amount#3) AS revenue#30]'], ['flt', 1, 'Filter', 'order_date#4 >= DATE 2025-01-01'], ['join', 2, 'Join', 'Inner, (cust_id#2L = id#20L)'],
      ['ro', 3, 'Relation', 'main.shop.orders [order_id#1L, cust_id#2L, amount#3, order_date#4, … 14 columns]'], ['rc', 3, 'Relation', 'main.shop.customers [id#20L, country#21, … 9 columns]']],
    optimize: [['agg', 0, 'Aggregate', '[country], [sum(amount)]'], ['pj', 1, 'Project', '[amount, country]'], ['join', 2, 'Join', 'Inner, (cust_id = id)'],
      ['po', 3, 'Project', '[cust_id, amount]  ← column pruning'], ['flt', 4, 'Filter', 'order_date >= 2025-01-01 AND isnotnull(cust_id)  ← pushed below the join'], ['ro', 5, 'Relation', 'orders: reads 3 of 14 columns'],
      ['pc', 3, 'Project', '[id, country]'], ['fc', 4, 'Filter', 'isnotnull(id)  ← inferred from the join'], ['rc', 5, 'Relation', 'customers: reads 2 of 9 columns']],
    physical: [['agg', 0, 'HashAggregate', 'final sum(amount) by country'], ['ex', 1, 'Exchange', 'hashpartitioning(country)  ← shuffle: a stage boundary', 'ex'], ['pa', 2, 'HashAggregate', 'partial sum(amount) by country'],
      ['join', 3, 'BroadcastHashJoin', 'cust_id = id  (customers is small)', 'bh'], ['flt', 4, 'Filter', 'order_date >= 2025-01-01 AND isnotnull(cust_id)'],
      ['ro', 5, 'Scan parquet orders', 'PushedFilters: [GreaterThanOrEqual(order_date, 2025-01-01)] · ReadSchema: cust_id, amount, order_date', 'sc'],
      ['bx', 4, 'BroadcastExchange', 'one copy of customers to every executor'], ['rc', 5, 'Scan parquet customers', 'ReadSchema: id, country', 'sc']]
  };
  var CAT_TXT = {
    parse: 'The <b>parser</b> turns your SQL or DataFrame code into a tree of operators. Names are just strings here: nothing is checked yet. A typo in a column name survives this step.',
    analyze: 'The <b>analyzer</b> looks up every name in Unity Catalog: tables, columns, types, functions. Each column gets a unique id (<span class="mono">#4</span>). A misspelled column fails here with <span class="mono">UNRESOLVED_COLUMN</span>.',
    optimize: 'The <b>optimizer</b> (Catalyst) rewrites the tree with rules. <b>Predicate pushdown</b> moves the date filter under the join, so fewer rows reach it. <b>Column pruning</b> keeps 3 of 14 columns, so Parquet never fetches the rest. Null checks on join keys are <b>inferred</b>.',
    physical: 'The <b>planner</b> picks how to run each step. The filter is pushed into the <b>Scan</b>, so files and row groups can be skipped using statistics. <span class="mono">customers</span> is small, so it is <b>broadcast</b>. The aggregate runs twice around one <b>Exchange</b> (shuffle). On serverless and SQL warehouses Photon executes these operators; Adaptive Query Execution can still change the plan at runtime.'
  };
  var ORD_COLS = ['order_id', 'cust_id', 'amount', 'order_date', 'status', 'channel', 'store_id', 'currency', 'discount', 'tax', 'shipping', 'notes', 'created_at', 'updated_at'];

  function engineWho(el) {
    var box = h(title('Who does <em>what</em>', 'Your code only describes the work. The <b>driver</b> turns it into a plan and hands out <b>tasks</b>; <b>executors</b> run them, one task per core at a time. Build a plan, then trigger an action.') +
      '<div class="ctrls">' + seg('em', [['classic', '🖥️ Classic cluster'], ['serverless', '☁️ Serverless']], 'classic') + '</div>' +
      '<div class="ctrls"><button class="btn" data-a="filter">df.filter(order_date ≥ 2025)</button><button class="btn" data-a="group">.groupBy("country").sum("amount")</button>' +
      '<button class="btn acc" data-a="run">▶ .count() / display()</button><button class="btn" data-a="reset">↺</button></div>' +
      '<div class="p1-cl" id="cl"></div><div class="p1-narr" id="nr"></div>' +
      '<div class="cols mt"><div>' + list(['A <b>partition</b> is a chunk of data. A <b>task</b> processes one partition on one core.', 'More partitions than cores → tasks run in <b>waves</b>. Fewer → cores sit idle.',
        'Transformations (<span class="mono">filter</span>, <span class="mono">join</span>, <span class="mono">groupBy</span>) are <b>lazy</b>: they only grow the plan. An <b>action</b> (<span class="mono">count</span>, <span class="mono">collect</span>, <span class="mono">write</span>, <span class="mono">display</span>) runs it.']) + '</div>' +
      '<div class="card sk alt" id="sv"></div></div>');
    el.appendChild(box);
    var mode = 'classic', plan = [], busy = false;
    var cl = box.querySelector('#cl'), nr = box.querySelector('#nr');
    function draw() {
      var nEx = mode === 'classic' ? 2 : 3;
      cl.className = 'p1-cl ' + mode;
      cl.innerHTML = '<div class="p1-node p1-client" id="cc"><b>📓 Notebook</b><small>' + (mode === 'classic' ? 'your code; the SparkSession lives on the driver' : 'your code + a thin <b>Spark Connect</b> client') + '</small>' +
        '<div class="p1-lazy" id="lz">' + (plan.length ? plan.map(function (p) { return '<span>' + p + '</span>'; }).join('<i>↓</i>') : '<em>plan: empty</em>') + '</div></div>' +
        '<div class="p1-mg"><div class="p1-mgl">' + (mode === 'classic' ? '🔧 your cluster: you pick node type, workers, autoscaling, Spark configs' : '☁️ serverless: Databricks starts and sizes this for you in seconds') + '</div>' +
        '<div class="p1-node p1-drv" id="dr"><b>🧠 Driver</b><small>Catalyst optimizer · DAG scheduler · task scheduler</small><div class="p1-dst" id="dst">idle</div></div>' +
        '<div class="p1-exs">' + Array.apply(null, Array(nEx)).map(function (_, e) {
          return '<div class="p1-node p1-ex"><b>Executor ' + (e + 1) + '</b><div class="p1-cores">' + [0, 1, 2, 3].map(function (c) { return '<i class="p1-core"></i>'; }).join('') + '</div><small>4 cores · memory · local SSD (disk cache)</small></div>';
        }).join('') + '</div></div>';
      box.querySelector('#sv').innerHTML = mode === 'classic' ?
        '<h4 class="p1-h4">🖥️ Classic compute</h4>' + list(['You choose VM types, worker count and Spark configs.', 'The notebook talks to a driver on your cluster; RDDs and <span class="mono">sparkContext</span> work.', '-You also pay while it sits idle.']) :
        '<h4 class="p1-h4">☁️ Serverless compute</h4>' + list(['Uses <b>Spark Connect</b>: the client sends plans to a remote driver.', 'No node types, no worker counts, no executor or GC tuning. Photon is always on.', '-No RDD API, no <span class="mono">sparkContext</span>, no Py4J calls into the JVM.', '+You pay for the compute seconds used.']);
    }
    function say(t) { nr.innerHTML = t; }
    function runTasks(n, label) {
      return new Promise(function (res) {
        var cores = [].slice.call(cl.querySelectorAll('.p1-core')), dr = cl.querySelector('#dr'), dst = cl.querySelector('#dst'), next = 0, done = 0, r = rng(n * 7 + cores.length);
        dst.textContent = label + ': 0 / ' + n + ' tasks';
        function feed(core) {
          if (!alive(box) || next >= n) return;
          var k = ++next;
          fly(cl, dr, core, 'T' + k, 'task', 420).then(function () {
            if (!alive(box)) return;
            core.classList.add('busy'); core.textContent = k;
            return P.wait(500 + r() * 700 + (k === 3 ? 900 : 0));
          }).then(function () {
            if (!alive(box)) return res();
            core.classList.remove('busy'); core.textContent = '';
            done++; dst.textContent = label + ': ' + done + ' / ' + n + ' tasks';
            if (done === n) res(); else feed(core);
          });
        }
        cores.forEach(function (c, i) { setTimeout(function () { feed(c); }, i * 70); });
      });
    }
    function run() {
      if (busy) return; busy = true;
      var cc = cl.querySelector('#cc'), dr = cl.querySelector('#dr'), dst = cl.querySelector('#dst'), grouped = plan.some(function (p) { return /groupBy/.test(p); });
      var cores = cl.querySelectorAll('.p1-core').length;
      say('The action sends the whole plan to the driver. ' + (mode === 'serverless' ? 'With Spark Connect it travels over the network to a driver Databricks runs for you.' : ''));
      fly(cl, cc, dr, '📜 plan', 'plan', 800).then(function () {
        if (!alive(box)) return;
        dr.classList.add('think'); dst.textContent = 'Catalyst: optimizing…';
        return P.wait(900);
      }).then(function () {
        if (!alive(box)) return;
        dr.classList.remove('think');
        say('<b>Stage 1</b>: 12 files → 12 tasks on ' + cores + ' cores' + (cores < 12 ? ', so they run in <b>two waves</b>.' : ': one wave.') + ' Watch task 3: it is slower, and the stage waits for it.');
        return runTasks(12, 'Stage 1 (scan' + (grouped ? ' + partial sum' : ' + count') + ')');
      }).then(function () {
        if (!alive(box)) return;
        if (!grouped) return;
        say('<b>Shuffle</b>: groupBy needs every row of one country on the same executor, so rows move across the network. That is the stage boundary.');
        cl.classList.add('shuf'); dst.textContent = '⇄ shuffle (Exchange)';
        return P.wait(1300).then(function () {
          if (!alive(box)) return;
          cl.classList.remove('shuf');
          say('<b>Stage 2</b>: 4 tasks, one per group of countries. It could not start before every stage 1 task finished.');
          return runTasks(4, 'Stage 2 (final sum)');
        });
      }).then(function () {
        if (!alive(box)) return;
        dst.textContent = 'done';
        return fly(cl, dr, cc, grouped ? '📊 7 rows' : '🔢 1,204,113', 'res', 700);
      }).then(function () {
        if (!alive(box)) return;
        say('Done. The result went back to the notebook. One action = one job; ' + (grouped ? 'this job had 2 stages and 16 tasks.' : 'this job had 1 stage and 12 tasks (plus a tiny final count).'));
        busy = false;
      });
    }
    onSeg(box, 'em', function (v) { if (busy) return; mode = v; draw(); say(mode === 'serverless' ? 'Same engine, but the driver is remote and sized for you. Nothing to tune; you still decide how much data the query reads and moves.' : 'On classic compute the cluster is yours: you size it, configure it and pay while it is up.'); });
    box.querySelectorAll('[data-a]').forEach(function (b) {
      b.onclick = function () {
        var a = b.dataset.a;
        if (busy) return;
        if (a === 'filter' || a === 'group') {
          var t = a === 'filter' ? 'filter(order_date ≥ 2025)' : 'groupBy(country).sum(amount)';
          if (plan.indexOf(t) < 0) plan.push(t);
          draw(); say('Nothing ran. A transformation only adds a step to the plan. The cores stay empty.');
        } else if (a === 'reset') { plan = []; draw(); say('Plan cleared.'); }
        else { if (!plan.length) plan.push('read orders'); else if (plan[0] !== 'read orders') plan.unshift('read orders'); draw(); run(); }
      };
    });
    draw(); say('Click the two transformation buttons first. Then run an action.');
  }

  function engineCatalyst(el) {
    var box = h(title('Catalyst: from SQL to a <em>physical plan</em>', 'Every SQL query and DataFrame goes through the same four steps on the driver. Step through them and watch the tree change.') +
      '<div class="cols" style="grid-template-columns:1fr 1.25fr;gap:16px"><div>' +
      sql("SELECT c.country, SUM(o.amount) AS revenue\nFROM main.shop.orders o\nJOIN main.shop.customers c ON o.cust_id = c.id\nWHERE o.order_date >= '2025-01-01'\nGROUP BY c.country") +
      '<div class="p1-cols mt" id="oc"></div></div>' +
      '<div><div class="stages" id="ph">' + CAT_PHASES.map(function (p, i) { return '<button data-k="' + p[0] + '"' + (i ? '' : ' class="on"') + '>' + p[1] + '</button>'; }).join('') +
      '<button id="play">▶ play all</button></div><div class="p1-plh" id="plh"></div><div class="p1-tree" id="tr"></div></div></div>' +
      '<div class="p1-narr" id="tx"></div>');
    el.appendChild(box);
    var tr = box.querySelector('#tr'), nodes = {}, cur = null, playing = null;
    var ROW = 38;
    function show(k, first) {
      var spec = CAT[k], prev = cur ? CAT[cur] : null, seen = {};
      cur = k;
      box.querySelectorAll('#ph button[data-k]').forEach(function (b) { b.classList.toggle('on', b.dataset.k === k); });
      box.querySelector('#plh').textContent = CAT_PHASES.filter(function (p) { return p[0] === k; })[0][2];
      spec.forEach(function (n, i) {
        var d = nodes[n[0]];
        if (!d) {
          d = document.createElement('div'); d.className = 'p1-pn'; nodes[n[0]] = d; tr.appendChild(d);
          d.style.top = (i * ROW) + 'px'; d.style.left = (n[1] * 26) + 'px'; d.style.opacity = 0;
        }
        var old = prev && prev.filter(function (x) { return x[0] === n[0]; })[0];
        var changed = !first && (!old || old[2] !== n[2] || old[3] !== n[3] || old[1] !== n[1]);
        d.className = 'p1-pn ' + (n[4] || '') + (changed ? ' chg' : '') + (n[1] ? '' : ' root');
        d.innerHTML = (n[1] ? '<i class="p1-el">└</i>' : '') + '<b>' + esc(n[2]) + '</b> <span>' + esc(n[3]) + '</span>';
        d.getBoundingClientRect();
        d.style.top = (i * ROW) + 'px'; d.style.left = (n[1] * 26) + 'px'; d.style.opacity = 1; d.style.transform = 'none'; d.style.maxWidth = 'calc(100% - ' + (n[1] * 26 + 4) + 'px)'; d.title = n[2] + ' ' + n[3];
        seen[n[0]] = 1;
      });
      Object.keys(nodes).forEach(function (id) { if (!seen[id]) { nodes[id].style.opacity = 0; nodes[id].style.transform = 'scale(.8)'; } });
      tr.style.height = (spec.length * ROW + 6) + 'px';
      var pruned = k === 'optimize' || k === 'physical';
      box.querySelector('#oc').innerHTML = '<div class="pf-small">columns of <span class="mono">orders</span> read from Parquet</div>' + ORD_COLS.map(function (c) {
        var need = c === 'cust_id' || c === 'amount' || c === 'order_date';
        return '<span class="p1-col' + (pruned && !need ? ' off' : '') + (need ? ' need' : '') + '">' + c + '</span>';
      }).join('') + '<div class="pf-small" style="margin-top:4px">' + (pruned ? '<b>3 of 14</b> columns. Parquet is columnar, so the other 11 are never read from storage.' : 'Before optimization every column is still in play.') + '</div>';
      box.querySelector('#tx').innerHTML = CAT_TXT[k];
    }
    box.querySelectorAll('#ph button[data-k]').forEach(function (b) { b.onclick = function () { if (playing) playing.stop(); show(b.dataset.k); }; });
    box.querySelector('#play').onclick = function () {
      if (playing) playing.stop();
      show('parse');
      playing = P.timeline(box, [[1800, function () { show('analyze'); }], [2600, function () { show('optimize'); }], [3200, function () { show('physical'); }]]);
    };
    show('parse', true);
  }

  function engineCodegen(el) {
    var N = 32;
    var LANES = [
      ['it', '🐢 Iterator model', 'one row at a time, one function call per operator per row', 3, 1],
      ['cg', '🔥 Whole-stage codegen (Tungsten)', 'operators fused into one generated JVM loop', 1, 1],
      ['ph', '⚡ Photon', 'vectorized C++: a batch of a column at once, SIMD', 2, 8]
    ];
    var box = h(title('Running the plan: <em>codegen</em> vs <em>Photon</em>', 'Same plan, same 32 rows: <span class="mono">Scan → Filter (amount &gt; 50) → Sum</span>. Press race. Speeds are illustrative; the shape of the difference is real.') +
      '<div class="ctrls"><button class="btn acc" id="go">🏁 Race</button><span class="pf-small">grey = filtered out · green = summed</span></div>' +
      '<div class="p1-race">' + LANES.map(function (l) {
        return '<div class="p1-lane" data-k="' + l[0] + '"><div class="p1-lh"><b>' + l[1] + '</b><small>' + l[2] + '</small></div>' +
          '<div class="p1-ops">' + (l[0] === 'it' ? '<span>Scan</span><span>Filter</span><span>Sum</span>' : l[0] === 'cg' ? '<span class="fused">Scan + Filter + Sum (one loop)</span>' : '<span class="fused vec">PhotonScan → Filter → Agg on column batches</span>') + '</div>' +
          '<div class="p1-cells">' + Array.apply(null, Array(N)).map(function () { return '<i></i>'; }).join('') + '</div>' +
          '<div class="p1-lt"><b>0.0 s</b><small>sum = 0</small></div></div>';
      }).join('') + '</div>' +
      '<div class="cols mt"><div>' + list(['The classic Spark runtime runs on the JVM. <b>Whole-stage code generation</b> fuses a chain of operators into one tight function, which avoids a call per row per operator.',
        '<b>Photon</b> is Databricks\' native engine in C++. It works on <b>columnar batches</b> of thousands of values and uses SIMD instructions; no JVM garbage collection pauses.',
        'Photon is <b>always on</b> for serverless compute and SQL warehouses. On classic compute it is a checkbox.']) + '</div>' +
      '<div class="card sk alt"><h4 class="p1-h4">Where Photon steps aside</h4>' + list(['-Row-at-a-time Python UDFs, RDD code, some Scala/Java UDFs: that operator falls back to the JVM.', 'The query profile shows <b>Tasks time in Photon</b> as a percentage, and marks which operators ran in Photon.', '+Built-in SQL functions keep the work in Photon.']) + '</div></div>');
    el.appendChild(box);
    var vals = [], r = rng(11);
    for (var i = 0; i < N; i++) vals.push(Math.round(r() * 100));
    var anim = null;
    function reset() {
      box.querySelectorAll('.p1-cells i').forEach(function (c, i) { c.className = ''; c.textContent = vals[i % N]; });
      box.querySelectorAll('.p1-lt b').forEach(function (b) { b.textContent = '0.0 s'; });
      box.querySelectorAll('.p1-lt small').forEach(function (b) { b.textContent = 'sum = 0'; });
      box.querySelectorAll('.p1-ops span').forEach(function (s) { s.classList.remove('hot'); });
    }
    box.querySelector('#go').onclick = function () {
      if (anim) anim.stop();
      reset();
      var UNIT = 42, t = 0, state = LANES.map(function () { return { done: 0, sum: 0, fin: false }; });
      anim = frames(box, function (dt) {
        t += dt;
        var allFin = true;
        LANES.forEach(function (l, li) {
          var st = state[li], lane = box.querySelector('.p1-lane[data-k="' + l[0] + '"]');
          if (st.fin) return;
          allFin = false;
          var steps = Math.floor(t / (UNIT * l[3])), rows = Math.min(N, steps * l[4]);
          if (l[0] === 'it') { // show the operator that is "being called"
            var sub = Math.floor(t / UNIT) % 3;
            lane.querySelectorAll('.p1-ops span').forEach(function (s, k) { s.classList.toggle('hot', k === sub); });
            rows = Math.min(N, Math.floor(t / (UNIT * 3)));
          } else lane.querySelector('.p1-ops span').classList.toggle('hot', rows < N);
          var cells = lane.querySelectorAll('.p1-cells i');
          while (st.done < rows) { var v = vals[st.done], pass = v > 50; cells[st.done].className = pass ? 'ok' : 'no'; if (pass) st.sum += v; st.done++; }
          if (l[4] > 1 && st.done < N) for (var j = st.done; j < Math.min(N, st.done + l[4]); j++) cells[j].className = 'batch';
          lane.querySelector('.p1-lt b').textContent = (t / 1000).toFixed(2) + ' s';
          lane.querySelector('.p1-lt small').textContent = 'sum = ' + st.sum;
          if (st.done >= N) { st.fin = true; lane.querySelectorAll('.p1-ops span').forEach(function (s) { s.classList.remove('hot'); }); lane.querySelector('.p1-lt b').textContent = (t / 1000).toFixed(2) + ' s ✓'; }
        });
        return !allFin;
      });
    };
    reset();
  }

  function engineStages(el) {
    var box = h(title('Stages, tasks and <em>slots</em>', 'The physical plan is cut into <b>stages</b> at every shuffle. Each stage runs one task per partition. A live Gantt chart: one row per core.') +
      '<div class="ctrls"><span class="pf-small">cores</span>' + seg('co', [[4, '4'], [8, '8'], [16, '16']], 8) +
      '<span class="pf-small">files / partitions in stage 1</span>' + seg('pa', [[6, '6'], [12, '12'], [48, '48 tiny']], 12) + tog('sg', '🐌 one partition is 4× bigger (straggler)', false) +
      '<button class="btn acc" id="go">▶ Run</button></div>' +
      '<div class="p1-dag" id="dag"></div><div class="p1-gantt" id="gt"></div><div class="p1-gm" id="gm"></div>' +
      '<div class="p1-narr" id="nr"></div>');
    el.appendChild(box);
    var cfg = { co: 8, pa: 12, sg: false }, anim = null;
    function plan() {
      var r = rng(cfg.pa * 31 + 7), tasks = [], WORK = 12 * 1000;
      for (var i = 0; i < cfg.pa; i++) tasks.push({ st: 1, d: 140 + WORK / cfg.pa * (0.8 + r() * 0.4) * (cfg.sg && i === 2 ? 4 : 1) });
      tasks.push({ st: 2, d: 320 }, { st: 2, d: 300 });
      var free = []; for (var c = 0; c < cfg.co; c++) free.push(0);
      function place(t, after) { var best = 0; for (var k = 1; k < free.length; k++) if (free[k] < free[best]) best = k; t.s = Math.max(free[best], after); t.e = t.s + t.d; t.c = best; free[best] = t.e; }
      tasks.filter(function (t) { return t.st === 2; }).concat(tasks.filter(function (t) { return t.st === 1; })).forEach(function (t) { place(t, 0); });
      var barrier = Math.max.apply(null, tasks.map(function (t) { return t.e; }));
      for (var j = 0; j < 4; j++) { var t3 = { st: 3, d: 140 + 600 * (0.9 + r() * 0.2) }; place(t3, barrier); tasks.push(t3); }
      var end = Math.max.apply(null, tasks.map(function (t) { return t.e; }));
      return { tasks: tasks, barrier: barrier, end: end, work: tasks.reduce(function (s, t) { return s + t.d; }, 0) };
    }
    function draw(pl, t) {
      var T = Math.max(9000, pl.end), stg = [1, 2, 3].map(function (s) {
        var ts = pl.tasks.filter(function (x) { return x.st === s; }), done = ts.filter(function (x) { return x.e <= t; }).length;
        return { n: ts.length, done: done, run: ts.filter(function (x) { return x.s <= t && x.e > t; }).length };
      });
      box.querySelector('#dag').innerHTML =
        '<div class="p1-stg s1' + (stg[0].done === stg[0].n ? ' fin' : '') + '"><b>Stage 1</b><small>Scan orders → Filter → partial sum</small><div class="p1-pb"><i style="width:' + (stg[0].done / stg[0].n * 100) + '%"></i></div><span>' + stg[0].done + ' / ' + stg[0].n + ' tasks</span></div>' +
        '<div class="p1-stg s2' + (stg[1].done === stg[1].n ? ' fin' : '') + '"><b>Stage 2</b><small>Scan customers → broadcast</small><div class="p1-pb"><i style="width:' + (stg[1].done / stg[1].n * 100) + '%"></i></div><span>' + stg[1].done + ' / 2 tasks</span></div>' +
        '<div class="p1-arw">⇄<small>Exchange<br>(shuffle)</small></div>' +
        '<div class="p1-stg s3' + (stg[2].done === stg[2].n ? ' fin' : '') + (t < pl.barrier ? ' wait' : '') + '"><b>Stage 3</b><small>final sum by country</small><div class="p1-pb"><i style="width:' + (stg[2].done / stg[2].n * 100) + '%"></i></div><span>' + (t < pl.barrier ? '⏳ waits for stages 1 and 2' : stg[2].done + ' / 4 tasks') + '</span></div>';
      var rows = '';
      for (var c = 0; c < cfg.co; c++) {
        rows += '<div class="p1-gr"><span class="p1-gl">core ' + (c + 1) + '</span><div class="p1-gtrack">' + pl.tasks.filter(function (x) { return x.c === c && x.s <= t; }).map(function (x) {
          var w = Math.min(t, x.e) - x.s;
          return '<i class="st' + x.st + (x.e > t ? ' run' : '') + (x.d > 2600 && x.st === 1 ? ' slow' : '') + '" style="left:' + (x.s / T * 100) + '%;width:' + (w / T * 100) + '%"></i>';
        }).join('') + '</div></div>';
      }
      var bl = t >= pl.barrier ? '<div class="p1-bar" style="left:calc(64px + (100% - 64px) * ' + (pl.barrier / T) + ')"><span>stage boundary</span></div>' : '';
      box.querySelector('#gt').innerHTML = rows + bl + '<div class="p1-now" style="left:calc(64px + (100% - 64px) * ' + (Math.min(t, pl.end) / T) + ')"></div>';
      var wall = Math.min(t, pl.end), busy = pl.tasks.reduce(function (s, x) { return s + Math.max(0, Math.min(t, x.e) - x.s); }, 0);
      box.querySelector('#gm').innerHTML = ctr(dur(wall), 'wall-clock') + ctr(dur(busy), 'total task time') + ctr(wall ? Math.round(busy / (wall * cfg.co) * 100) + '%' : '–', 'cores busy') + ctr(pl.tasks.length, 'tasks');
    }
    function run() {
      if (anim) anim.stop();
      var pl = plan(), t = 0, SPEED = 2.2;
      anim = frames(box, function (dt) {
        t += dt * SPEED; draw(pl, t);
        if (t >= pl.end) {
          var util = Math.round(pl.work / (pl.end * cfg.co) * 100);
          box.querySelector('#nr').innerHTML = (cfg.sg ? '🐌 The big partition kept one core busy while the others waited: <b>the slowest task decides the stage time</b>, and stage 3 could not start before it finished. (Adaptive Query Execution splits skewed partitions in joins; see the Skew frame.) ' : '') +
            (cfg.pa === 48 ? 'With 48 tiny partitions each task pays a fixed overhead (scheduling, opening a file), so total task time grows. ' : '') +
            (cfg.pa < cfg.co ? 'Only ' + cfg.pa + ' partitions for ' + cfg.co + ' cores: some cores never got work in stage 1. ' : '') +
            'Total task time is the sum over all cores; <b>on serverless it is what you pay for</b>, not the wall-clock. Cores were busy ' + util + '% of the time.';
          return false;
        }
      });
    }
    onSeg(box, 'co', function (v) { cfg.co = +v; run(); });
    onSeg(box, 'pa', function (v) { cfg.pa = +v; run(); });
    box.querySelector('#sg').onchange = function (e) { cfg.sg = e.target.checked; run(); };
    box.querySelector('#go').onclick = run;
    box.querySelector('#nr').innerHTML = 'Press run. Then change the number of cores, the number of partitions, and add a straggler.';
    draw(plan(), 0);
  }

  SC.push({
    id: 'engine', icon: '⚙️', title: 'The Spark engine', sub: 'Driver, executors, cores and tasks. Catalyst turns a query into a plan; the plan becomes stages and tasks.',
    thumb: '<div class="p1-th-eng"><span class="d">🧠 driver</span><i>→</i><span class="e"><b class="on"></b><b></b><b class="on"></b><b class="on"></b></span><span class="e"><b class="on"></b><b class="on"></b><b></b><b class="on"></b></span></div>',
    steps: [engineWho, engineCatalyst, engineCodegen, engineStages, function (el, api) {
      ask(api, [{ id: 'p1-engine-stage', q: 'Where does Spark cut a physical plan into <b>stages</b>?',
        options: ['After every Filter', 'At every shuffle (Exchange), where rows must be regrouped by a new key', 'One stage per table that is read', 'One stage per executor'],
        correct: 1, why: 'Inside a stage, every task runs the same pipeline on its own partition with no network traffic. A join or groupBy that needs rows regrouped by a key inserts an Exchange: the next stage starts only when the previous one has written its shuffle output.' },
      { id: 'p1-engine-sc', q: 'Your old notebook calls <span class="mono">spark.sparkContext.parallelize(...)</span>. On serverless compute it fails. Why?',
        options: ['Serverless has no executors', 'Serverless uses Spark Connect: the client sends DataFrame/SQL plans to a remote driver, so sparkContext and RDDs are not available', 'Photon cannot run Python', 'You must set spark.executor.cores first'],
        correct: 1, why: 'Spark Connect decouples your client from the driver. The DataFrame and SQL APIs work; sparkContext, RDDs and Py4J calls into the JVM do not. Rewrite with the DataFrame API.' }])(el);
    }]
  });

  // ════════════════════════════════════════════════════════════════ 2 ── life of a table's files
  var TARGET = 256, SMALL = 64; // MB: autotuned target for a table under 2.56 TB; what the simulator calls "small"
  var WROWS = [
    [[412, 18.5], [87, 120], [903, null], [15, 7.9], [650, 45]],
    [[233, 61], [998, 12], [471, 300], [56, null], [710, 88]],
    [[300, 9.99], [42, 75], [777, 410], [519, 33], [160, 5]]
  ];
  function statsJson(lo, hi, rows, amin, amax, an) {
    return '{\\"numRecords\\":' + rows + ',\\"minValues\\":{\\"customer_id\\":' + lo + (amin !== undefined ? ',\\"amount\\":' + amin : '') + '},\\"maxValues\\":{\\"customer_id\\":' + hi + (amax !== undefined ? ',\\"amount\\":' + amax : '') +
      '},\\"nullCount\\":{\\"customer_id\\":0' + (an !== undefined ? ',\\"amount\\":' + an : '') + '}}';
  }
  function layoutWrite(el) {
    var box = h(title('What a <em>write</em> leaves behind', 'Run an <span class="mono">INSERT</span>. Three tasks write three Parquet files in parallel. While each row goes in, the writer keeps a running min, max and null count. At the end, one JSON commit lists the files <b>and their statistics</b>.') +
      '<div class="ctrls"><button class="btn acc" id="go">▶ INSERT INTO main.shop.orders …</button><span class="pf-small" id="ph">3 tasks × 5 rows</span></div>' +
      '<div class="p1-wr" id="wr"><div class="p1-wcol"><h6>DataFrame partitions (one per task)</h6><div id="src"></div></div>' +
      '<div class="p1-wcol"><h6>📁 main.shop.orders/ <small>(Parquet files)</small></h6><div id="dst"></div></div>' +
      '<div class="p1-wcol"><h6>📁 _delta_log/</h6><div id="log"></div></div></div>' +
      '<div class="cols mt"><div>' + list(['Stats are computed <b>by the writer, at write time</b>. No extra job. They cost a little CPU on every write.',
        'By default Delta collects stats for the <b>first 32 columns</b> of the schema (<span class="mono">delta.dataSkippingNumIndexedCols</span>), or for an explicit list (<span class="mono">delta.dataSkippingStatsColumns</span>).',
        'Each <span class="mono">add</span> action carries <span class="mono">numRecords</span>, <span class="mono">minValues</span>, <span class="mono">maxValues</span> and <span class="mono">nullCount</span>. Long strings are stored as a short prefix.']) + '</div>' +
      '<div class="card sk alt"><h4 class="p1-h4">📖 How a reader uses it</h4>' + list(['A query reads the <b>log</b> first (latest checkpoint + newer JSON commits) to build the snapshot: the list of live files and their stats.', 'It never has to list the folder, and it can rule out files using min/max before opening any of them.', '+Files are <b>immutable</b>. Every change writes new files and a new commit.']) + '</div></div>');
    el.appendChild(box);
    var wr = box.querySelector('#wr'), busy = false;
    function setup() {
      box.querySelector('#src').innerHTML = WROWS.map(function (rows, t) {
        return '<div class="p1-part" data-t="' + t + '"><b>task ' + (t + 1) + '</b>' + rows.map(function (rw, i) { return '<span class="p1-row" data-i="' + i + '">cust ' + rw[0] + ' · ' + (rw[1] === null ? '<i>NULL</i>' : '$' + rw[1]) + '</span>'; }).join('') + '</div>';
      }).join('');
      box.querySelector('#dst').innerHTML = WROWS.map(function (_, t) {
        return '<div class="p1-pq" data-t="' + t + '"><div class="p1-pqn">part-0000' + t + '-…snappy.parquet</div><div class="p1-pqb"></div>' +
          '<div class="p1-pqs"><span>rows <b class="n">0</b></span><span>customer_id <b class="mn">–</b>…<b class="mx">–</b></span><span>amount nulls <b class="nl">0</b></span></div></div>';
      }).join('');
      box.querySelector('#log').innerHTML = '<div class="p1-jf old"><b>…00000.json</b><small>CREATE TABLE: protocol + metaData (schema)</small></div>';
    }
    function go() {
      if (busy) return; busy = true; setup();
      var stats = WROWS.map(function () { return { n: 0, mn: null, mx: null, nl: 0, amin: null, amax: null }; }), finished = 0;
      WROWS.forEach(function (rows, t) {
        var part = box.querySelector('.p1-part[data-t="' + t + '"]'), pq = box.querySelector('.p1-pq[data-t="' + t + '"]');
        var i = 0;
        function nextRow() {
          if (!alive(box)) return;
          if (i >= rows.length) { pq.classList.add('done'); finished++; if (finished === 3) commit(); return; }
          var rw = rows[i], chip = part.querySelector('.p1-row[data-i="' + i + '"]');
          chip.classList.add('gone');
          fly(wr, chip, pq.querySelector('.p1-pqb'), chip.innerHTML, 'row', 650).then(function () {
            if (!alive(box)) return;
            var s = stats[t]; s.n++; s.mn = s.mn === null ? rw[0] : Math.min(s.mn, rw[0]); s.mx = s.mx === null ? rw[0] : Math.max(s.mx, rw[0]);
            if (rw[1] === null) s.nl++; else { s.amin = s.amin === null ? rw[1] : Math.min(s.amin, rw[1]); s.amax = s.amax === null ? rw[1] : Math.max(s.amax, rw[1]); }
            pq.querySelector('.p1-pqb').insertAdjacentHTML('beforeend', '<i></i>');
            ['n', 'mn', 'mx', 'nl'].forEach(function (k) { var b = pq.querySelector('.' + k), v = k === 'n' ? s.n : k === 'nl' ? s.nl : s[k]; if (b.textContent !== String(v)) { b.textContent = v; b.classList.remove('bump'); b.getBoundingClientRect(); b.classList.add('bump'); } });
            i++; setTimeout(nextRow, 120 + t * 40);
          });
        }
        setTimeout(nextRow, t * 180);
      });
      function commit() {
        box.querySelector('#ph').textContent = 'all three files written → now the commit';
        setTimeout(function () {
          if (!alive(box)) return;
          var lines = stats.map(function (s, t) {
            return '<div class="p1-jl">{"add":{"path":"part-0000' + t + '-….parquet","dataChange":true,<br>&nbsp;"stats":"' + statsJson(s.mn, s.mx, s.n, s.amin, s.amax, s.nl) + '"}}</div>';
          }).join('') + '<div class="p1-jl ci">{"commitInfo":{"operation":"WRITE","operationMetrics":{"numFiles":"3","numOutputRows":"15"}}}</div>';
          box.querySelector('#log').insertAdjacentHTML('beforeend', '<div class="p1-jf p1-new"><b>…00001.json</b><small>version 1: three add actions</small>' + lines + '</div>');
          box.querySelector('#ph').innerHTML = '✅ Version 1 committed. The files only became part of the table at this moment: the commit is atomic.';
          busy = false;
        }, 500);
      }
    }
    box.querySelector('#go').onclick = go;
    setup();
    setTimeout(function () { if (alive(box)) go(); }, 700);
  }

  // ---------------------------------------------------------------- the table simulator
  function layoutSim(el) {
    var box = h(title('The table <em>simulator</em>', 'Write, maintain and query one table. Each tile is a Parquet file: wider = bigger. The bar under it is the file\'s <b>min–max range of <span class="mono">customer_id</span></b> (0–999) from its stats. Click a tile to see its <span class="mono">add</span> action.') +
      '<div class="p1-tb">' +
      '<div class="p1-tbg"><h6>✍️ write</h6><button class="btn" data-a="batch">📦 Batch append<small>1 GB from 16 tasks</small></button><button class="btn" data-a="stream">🌊 Micro-batch<small>20 MB from 4 tasks</small></button>' +
      '<button class="btn" data-a="stream10">🌊 ×10<small>ten micro-batches</small></button><button class="btn" data-a="merge">✏️ MERGE<small>changes 3 orders</small></button></div>' +
      '<div class="p1-tbg"><h6>🧰 maintain</h6><button class="btn" data-a="optimize">🗜️ OPTIMIZE</button><button class="btn" data-a="vacuum">🧹 VACUUM</button><button class="btn" data-a="day">⏩ +1 day</button></div>' +
      '<div class="p1-tbg"><h6>⚙️ table settings</h6>' + tog('ow', 'optimized writes') + tog('ac', 'auto compaction') + tog('po', 'predictive optimization') + tog('dv', 'deletion vectors', true) + tog('cl', 'CLUSTER BY (customer_id)') +
      '<button class="btn p1-sm" data-a="managed">🏷️ UC managed defaults</button><button class="btn p1-sm" data-a="reset">↺ reset</button></div>' +
      '<div class="p1-tbg"><h6>🔎 query</h6><span class="mono p1-q">SELECT … WHERE customer_id BETWEEN <input type="number" id="q1" value="400" min="0" max="999"> AND <input type="number" id="q2" value="440" min="0" max="999"></span><button class="btn acc" data-a="query">Run query</button></div>' +
      '</div><div class="p1-kp" id="kp"></div>' +
      '<div class="p1-simg"><div class="p1-fs" id="fs"></div><div class="p1-log" id="lg"></div></div>' +
      '<div class="p1-narr" id="nr"></div>');
    el.appendChild(box);
    var fsEl = box.querySelector('#fs'), st, r, fx, busy = false;
    var ui = { ow: false, ac: false, po: false, dv: true, cl: false };
    function init() {
      r = rng(42);
      st = { files: [], commits: [], ver: 0, clock: 8, seq: 0, poAt: 24, q: null, sel: null };
      st.commits.push({ v: 0, op: 'CREATE TABLE', clock: 8, acts: [['info', 'protocol + metaData: schema (order_id, customer_id, amount, order_ts, …), no files yet']] });
      fx = { merges: [], gone: [] };
    }
    function live() { return st.files.filter(function (f) { return f.st === 'live'; }); }
    function tombs() { return st.files.filter(function (f) { return f.st === 'tomb'; }); }
    function eff(f) { return f.mb * (1 - f.dv / f.rows); }
    function newFile(size, lo, hi, cl) {
      st.seq++;
      var f = { id: st.seq, name: 'part-' + ('0000' + st.seq).slice(-5), mb: size, rows: Math.max(1, Math.round(size * 26000)), lo: lo, hi: hi, st: 'live', dv: 0, cl: !!cl, at: 0 };
      st.files.push(f); return f;
    }
    function wide() { return [Math.floor(r() * 25), 999 - Math.floor(r() * 25)]; }
    function commit(op, acts, params) { st.ver++; st.commits.push({ v: st.ver, op: op, clock: st.clock, acts: acts, params: params || '' }); st.q = null; }
    function clock(c) { var d = Math.floor(c / 24) + 1, hh = Math.floor(c % 24), mm = Math.round((c % 1) * 60); if (mm === 60) { mm = 0; hh++; } return 'day ' + d + ', ' + (hh < 10 ? '0' : '') + hh + ':' + (mm < 10 ? '0' : '') + mm; }
    // ---- operations
    function write(kind) {
      var total = kind === 'batch' ? 1024 : 20, tasks = kind === 'batch' ? 16 : 4, n = ui.ow ? Math.max(1, Math.round(total / TARGET)) : tasks, acts = [], fl = [];
      for (var i = 0; i < n; i++) { var w = wide(), f = newFile(total / n * (ui.ow ? 1 : 0.8 + r() * 0.4), w[0], w[1], false); fl.push(f); acts.push(['add', f, true]); }
      commit(kind === 'batch' ? 'WRITE' : 'STREAMING UPDATE', acts);
      var msg = kind === 'batch' ? (ui.ow ? '📦 <b>Optimized writes</b> shuffled the rows just before writing, so 1 GB landed as <b>' + n + ' files near the 256 MB target</b> instead of one file per task.' : '📦 16 tasks → <b>16 files</b> of about 64 MB. Without optimized writes every task writes its own file.')
        : (ui.ow ? '🌊 One micro-batch → <b>1 file of 20 MB</b>. Optimized writes cannot make a file bigger than the data in the batch, so small files still pile up.' : '🌊 One micro-batch → <b>4 tiny files</b> (~5 MB). Every micro-batch commits at least one new file.');
      msg += ' Each file\'s stats went into commit v' + st.ver + '. Look at the ranges: rows arrive in any customer order, so every file spans almost 0–999.';
      advance(kind === 'batch' ? 1 : 0.25);
      if (ui.ac) msg += autoCompact();
      return msg;
    }
    function binpack(cand, op, params) {
      var groups = [], g = [], s = 0;
      cand.forEach(function (f) { var e = eff(f); if (s + e > TARGET && g.length) { groups.push(g); g = []; s = 0; } g.push(f); s += e; });
      if (g.length) groups.push(g);
      groups = groups.filter(function (x) { return x.length > 1 || x[0].dv; });
      if (!groups.length) return null;
      var acts = [], nIn = 0, nOut = 0;
      groups.forEach(function (gr) {
        var size = gr.reduce(function (a, f) { return a + eff(f); }, 0), lo = Math.min.apply(null, gr.map(function (f) { return f.lo; })), hi = Math.max.apply(null, gr.map(function (f) { return f.hi; }));
        gr.forEach(function (f) { f.st = 'tomb'; f.at = st.clock; acts.push(['remove', f]); });
        var nf = newFile(size, lo, hi, false); acts.push(['add', nf, false]);
        fx.merges.push({ to: [nf.id], from: gr.map(function (f) { return f.id; }) });
        nIn += gr.length; nOut++;
      });
      commit(op, acts, params);
      return [nIn, nOut];
    }
    function autoCompact() {
      var cand = live().filter(function (f) { return f.mb < SMALL; });
      if (cand.length < 4) return '';
      var res = binpack(cand, 'OPTIMIZE', 'auto: true');
      return res ? ' <br>🗜️ <b>Auto compaction</b> ran right after the write, on the same compute: ' + res[0] + ' small files → ' + res[1] + '. Old files got <span class="mono">remove</span> actions (tombstoned), the new one an <span class="mono">add</span> with fresh stats. Its range is the union of the old ranges.' : '';
    }
    function clusterOpt(full, who) {
      var cand = live().filter(function (f) { return full || !f.cl; });
      if (!cand.length) return null;
      var total = cand.reduce(function (a, f) { return a + eff(f); }, 0), k = Math.max(1, Math.round(total / TARGET));
      var lo = Math.min.apply(null, cand.map(function (f) { return f.lo; })), hi = Math.max.apply(null, cand.map(function (f) { return f.hi; })), acts = [], tos = [];
      cand.forEach(function (f) { f.st = 'tomb'; f.at = st.clock; acts.push(['remove', f]); });
      for (var i = 0; i < k; i++) {
        var a = Math.round(lo + (hi - lo + 1) * i / k), b = Math.round(lo + (hi - lo + 1) * (i + 1) / k) - 1;
        var nf = newFile(total / k, a, b, true); acts.push(['add', nf, false]); tos.push(nf.id);
      }
      fx.merges.push({ to: tos, from: cand.map(function (f) { return f.id; }) });
      commit('OPTIMIZE', acts, (full ? 'FULL, ' : '') + 'clusterBy: [customer_id]' + (who ? ', ' + who : ''));
      return [cand.length, k];
    }
    function optimize(who) {
      if (ui.cl) {
        var c = clusterOpt(false, who);
        if (!c) return 'Nothing to cluster: every file is already clustered.';
        return '💧 <b>Clustered OPTIMIZE</b>' + (who ? ' (' + who + ')' : '') + ' took the ' + c[0] + ' <b>unclustered</b> files, sorted their rows by <span class="mono">customer_id</span> and wrote ' + c[1] + ' file' + (c[1] > 1 ? 's' : '') + ' with <b>narrow ranges</b>. Files that were already clustered were left alone: liquid clustering is incremental.' +
          (c[1] === 1 ? ' Only one file came out, so its range is still wide. Clustering needs enough data to split: try a batch append first.' : ' Now run the query again.');
      }
      var cand = live().filter(function (f) { return eff(f) < TARGET * 0.75 || f.dv; });
      var res = cand.length > 1 || (cand.length === 1 && cand[0].dv) ? binpack(cand, 'OPTIMIZE', who ? who : '') : null;
      if (!res) return 'Nothing to compact: there are no small files.';
      return '🗜️ <b>OPTIMIZE</b>' + (who ? ' (' + who + ')' : '') + ' bin-packed ' + res[0] + ' files into ' + res[1] + ', aiming at the target size. Rows marked in deletion vectors were dropped from the rewritten files. <b>But look at the ranges</b>: each new file covers the union of its inputs, so a filter on <span class="mono">customer_id</span> still cannot skip it. Compaction fixes file count, not ranges.';
    }
    function merge() {
      var lv = live();
      if (!lv.length) return 'The table is empty: write something first.';
      var touched = [], pool = lv.slice();
      while (touched.length < Math.min(2, lv.length)) touched.push(pool.splice(Math.floor(r() * pool.length), 1)[0]);
      var acts = [], written = 0;
      if (ui.dv) {
        touched.forEach(function (f) { f.dv += Math.ceil(3 / touched.length); acts.push(['dv', f]); });
        var c = [Math.floor(r() * 1000), Math.floor(r() * 1000), Math.floor(r() * 1000)];
        var nf = newFile(0.1, Math.min.apply(null, c), Math.max.apply(null, c), false); acts.push(['add', nf, true]); written = 0.1;
      } else {
        touched.forEach(function (f) {
          f.st = 'tomb'; f.at = st.clock; acts.push(['remove', f]);
          var nf2 = newFile(f.mb, f.lo, f.hi, f.cl); acts.push(['add', nf2, true]); written += f.mb;
          fx.merges.push({ to: [nf2.id], from: [f.id] });
        });
      }
      commit('MERGE', acts);
      advance(0.25);
      var msg = ui.dv ? '✏️ <b>MERGE with deletion vectors</b>: 3 changed orders sat in ' + touched.length + ' files. Those files stay; each gets a small <b>DV</b> file that marks the old rows as deleted, and the new row versions go into one new tiny file. Written: about 0.1 MB.'
        : '✏️ <b>MERGE without deletion vectors</b>: to change 3 rows, it rewrote ' + touched.length + ' whole files (' + mb(written) + '). The old files are tombstoned.';
      if (ui.ac) msg += autoCompact();
      return msg;
    }
    function vacuum(who) {
      var tb = tombs(), old = tb.filter(function (f) { return st.clock - f.at >= 168; });
      old.forEach(function (f) { f.st = 'gone'; fx.gone.push(f.id); });
      if (old.length) commit('VACUUM END', [['info', 'numDeletedFiles: ' + old.length + ' (files removed from storage)']], who || '');
      var free = old.reduce(function (a, f) { return a + f.mb; }, 0);
      return '🧹 <b>VACUUM</b>' + (who ? ' (' + who + ')' : '') + ': deleted <b>' + old.length + '</b> tombstoned file' + (old.length === 1 ? '' : 's') + ' older than the 7-day retention' + (old.length ? ', freeing ' + mb(free) : '') + '. ' +
        (tb.length - old.length ? (tb.length - old.length) + ' younger tombstones stay, so time travel to recent versions still works. Use ⏩ +1 day to move the clock.' : 'Nothing is waiting.') + ' VACUUM never touches live files.';
    }
    function advance(hours) {
      st.clock += hours;
      if (!ui.po || st.clock < st.poAt) return;
      st.poAt = (Math.floor(st.clock / 24) + 1) * 24 + 3;
      var notes = [], small = live().filter(function (f) { return f.mb < SMALL; }).length, uncl = live().filter(function (f) { return !f.cl; }).length;
      if ((ui.cl && uncl) || small >= 3) { optimize('by predictive optimization'); notes.push(ui.cl ? 'CLUSTERING' : 'COMPACTION'); }
      var before = fx.gone.length; vacuum('by predictive optimization'); if (fx.gone.length > before) notes.push('VACUUM (' + (fx.gone.length - before) + ' files)');
      notes.push('ANALYZE');
      st.poNote = '🤖 <b>Predictive optimization</b> checked the table on its own (serverless, asynchronous) and ran: ' + notes.join(', ') + '.';
    }
    function query() {
      var a = Math.max(0, Math.min(999, +box.querySelector('#q1').value || 0)), b = Math.max(0, Math.min(999, +box.querySelector('#q2').value || 0));
      if (a > b) { var t = a; a = b; b = t; }
      var lv = live();
      if (!lv.length) return 'The table is empty: nothing to read.';
      var read = lv.filter(function (f) { return f.hi >= a && f.lo <= b; });
      st.q = { a: a, b: b, read: read.map(function (f) { return f.id; }) };
      var bytes = read.reduce(function (s, f) { return s + f.mb; }, 0), dvs = read.filter(function (f) { return f.dv; }).length;
      return '🔎 <span class="mono">customer_id BETWEEN ' + a + ' AND ' + b + '</span>: read <b>' + read.length + ' of ' + lv.length + '</b> files (' + mb(bytes) + '). ' +
        (read.length === lv.length ? 'Nothing skipped: every file\'s range overlaps the filter. ' : (lv.length - read.length) + ' files skipped from their min/max alone, without being opened. ') +
        (dvs ? dvs + ' of the files read have a deletion vector, so the reader also loads the DV and hides those rows. ' : '') + 'Tombstoned files are not in the snapshot, so they are never read.';
    }
    // ---- drawing
    function tileW(f) { return Math.round(40 + 14 * Math.log(1 + f.mb / 2) / Math.LN2); }
    function tile(f) {
      var q = st.q && f.st === 'live' ? (st.q.read.indexOf(f.id) >= 0 ? ' qr' : ' qs') : '';
      return '<div class="p1-tile ' + f.st + (f.mb < SMALL ? ' small' : '') + (f.cl ? ' cl' : '') + (f.dv ? ' dv' : '') + (st.sel === f.id ? ' sel' : '') + '" data-id="' + f.id + '" data-q="' + q + '" style="width:' + tileW(f) + 'px">' +
        '<b>' + f.name.slice(5) + '</b><span>' + mb(eff(f)) + '</span><div class="p1-rg"><i style="left:' + (f.lo / 10) + '%;width:' + Math.max(1.5, (f.hi - f.lo + 1) / 10) + '%"></i>' +
        (st.q && f.st === 'live' ? '<u style="left:' + (st.q.a / 10) + '%;width:' + Math.max(0.8, (st.q.b - st.q.a + 1) / 10) + '%"></u>' : '') + '</div>' + (f.dv ? '<em>DV</em>' : '') + '</div>';
    }
    function rawAdd(f, dc) {
      return '{"add":{"path":"' + f.name + '-….c000.snappy.parquet","size":' + Math.round(f.mb * 1048576) + ',"dataChange":' + dc + (f.dv ? ',"deletionVector":{"storageType":"u","pathOrInlineDv":"…","sizeInBytes":34,"cardinality":' + f.dv + '}' : '') +
        ',"stats":"' + statsJson(f.lo, f.hi, f.rows) + '"}}';
    }
    function render() {
      var old = {};
      fsEl.querySelectorAll('.p1-tile').forEach(function (t) { old[t.dataset.id] = { r: rel(fsEl, t), el: t.cloneNode(true) }; });
      var lv = live(), tb = tombs(), targets = {};
      fx.merges.forEach(function (m) { m.to.forEach(function (id) { targets[id] = 1; }); });
      fsEl.innerHTML = '<div class="p1-ln"><div class="p1-lnh">📁 live files in the current snapshot <small>what a query sees</small></div><div class="p1-tiles">' + (lv.length ? lv.map(tile).join('') : '<span class="pf-small">empty table: write something ✍️</span>') + '</div></div>' +
        '<div class="p1-ln tomb"><div class="p1-lnh">🪦 tombstoned <small>removed from the table, still in storage for time travel until VACUUM</small></div><div class="p1-tiles">' + (tb.length ? tb.map(tile).join('') : '<span class="pf-small">none</span>') + '</div></div>';
      fsEl.querySelectorAll('.p1-tile').forEach(function (t) {
        var o = old[t.dataset.id];
        if (!o) { t.classList.add(targets[t.dataset.id] ? 'p1-born' : 'p1-drop'); return; }
        var n = rel(fsEl, t), dx = o.r.l - n.l, dy = o.r.t - n.t;
        if (Math.abs(dx) + Math.abs(dy) > 1) {
          t.style.transition = 'none'; t.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; t.getBoundingClientRect();
          t.style.transition = 'transform .7s cubic-bezier(.3,.7,.3,1)'; t.style.transform = '';
        }
      });
      function ghost(o) { var g = o.el; g.classList.add('p1-ghost'); g.style.left = o.r.l + 'px'; g.style.top = o.r.t + 'px'; g.style.width = o.r.w + 'px'; fsEl.appendChild(g); g.getBoundingClientRect(); return g; }
      fx.merges.forEach(function (m) {
        var tos = m.to.map(function (id) { return fsEl.querySelector('.p1-tile[data-id="' + id + '"]'); });
        m.from.forEach(function (id, i) {
          var o = old[id], t = tos[i % tos.length]; if (!o || !t) return;
          var g = ghost(o), n = rel(fsEl, t);
          g.style.transitionDelay = Math.min(i * 25, 400) + 'ms';
          g.style.transform = 'translate(' + (n.l - o.r.l) + 'px,' + (n.t - o.r.t) + 'px) scale(.6)'; g.style.opacity = '0.15';
          setTimeout(function () { g.remove(); }, 1300);
        });
      });
      fx.gone.forEach(function (id) { var o = old[id]; if (!o) return; var g = ghost(o); g.classList.add('p1-poof'); setTimeout(function () { g.remove(); }, 1000); });
      st.files = st.files.filter(function (f) { return f.st !== 'gone'; });
      fx = { merges: [], gone: [] };
      if (st.q) { // the scan sweep: tiles light up one after another
        fsEl.querySelectorAll('.p1-tile[data-q]').forEach(function (t, i) { var q = t.dataset.q; if (!q) return; t.classList.remove('qr', 'qs'); setTimeout(function () { t.classList.add(q.trim()); }, 60 + i * 45); });
      }
      drawKp(); drawLog();
    }
    function drawKp() {
      var lv = live(), tb = tombs(), tot = lv.reduce(function (a, f) { return a + eff(f); }, 0), small = lv.filter(function (f) { return f.mb < SMALL; }).length;
      var stor = st.files.reduce(function (a, f) { return a + f.mb; }, 0);
      box.querySelector('#kp').innerHTML = ctr('v' + st.ver, 'table version') + ctr(lv.length, 'live files') + ctr(lv.length ? mb(tot / lv.length) : '–', 'avg file size', lv.length && tot / lv.length < SMALL ? 'warn' : '') +
        ctr(small, 'small files', small >= 8 ? 'bad' : '') + ctr(tb.length, 'tombstoned') + ctr(mb(stor), 'in storage') + ctr(clock(st.clock), 'clock') +
        (st.q ? ctr(st.q.read.length + ' / ' + lv.length, 'files read by the query', st.q.read.length > lv.length / 2 ? 'bad' : 'good') : '');
    }
    function actLine(a) {
      var f = a[1];
      if (a[0] === 'add') return '<div class="p1-al add">+ add <b>' + f.name + '</b> · ' + mb(eff(f)) + ' · customer_id ' + f.lo + '–' + f.hi + (a[2] === false ? ' · <i>dataChange: false</i>' : '') + '</div>';
      if (a[0] === 'remove') return '<div class="p1-al rm">− remove <b>' + f.name + '</b>' + '</div>';
      if (a[0] === 'dv') return '<div class="p1-al dvl">◐ remove + add <b>' + f.name + '</b> with a deletion vector (' + f.dv + ' rows hidden)</div>';
      return '<div class="p1-al inf">ℹ ' + a[1] + '</div>';
    }
    function drawLog() {
      var raw = box.querySelector('#raw') && box.querySelector('#raw').checked, sel = st.sel ? st.files.filter(function (f) { return f.id === st.sel; })[0] : null;
      var last = st.commits[st.commits.length - 1], html = '<div class="p1-lgh">📁 _delta_log/ <small>newest first</small><label class="p1-rawt"><input type="checkbox" id="raw"' + (raw ? ' checked' : '') + '> raw JSON</label></div>';
      if (sel) html += '<div class="p1-selb"><b>' + sel.name + '</b> (' + sel.st + ')<pre class="p1-json">' + esc(rawAdd(sel, true)) + '</pre></div>';
      if (raw) {
        var lines = last.acts.slice(0, 7).map(function (a) {
          if (a[0] === 'add') return rawAdd(a[1], a[2] !== false);
          if (a[0] === 'remove') return '{"remove":{"path":"' + a[1].name + '-….c000.snappy.parquet","deletionTimestamp":17' + (650000000 + Math.round(last.clock * 3600)) + '000,"dataChange":false}}';
          if (a[0] === 'dv') return '{"remove":{"path":"' + a[1].name + '-…","dataChange":true}}\n' + rawAdd(a[1], true);
          return '{"' + (/^protocol/.test(a[1]) ? 'metaData' : 'commitInfo') + '":{… ' + a[1] + '}}';
        });
        if (last.acts.length > 7) lines.push('… ' + (last.acts.length - 7) + ' more actions');
        lines.push('{"commitInfo":{"operation":"' + last.op + '"' + (last.params ? ',"operationParameters":{' + esc(last.params) + '}' : '') + '}}');
        html += '<div class="p1-cm new"><div class="p1-cmh"><b>' + ('0000000000000000000' + last.v).slice(-20) + '.json</b></div><pre class="p1-json">' + esc(lines.join('\n')) + '</pre></div>';
      }
      html += st.commits.slice(raw ? -9 : -8, raw ? -1 : undefined).reverse().map(function (c, i) {
        var shown = c.acts.slice(0, 4).map(actLine).join('');
        return '<div class="p1-cm' + (i === 0 && !raw ? ' new' : '') + '"><div class="p1-cmh"><b>…' + ('0000' + c.v).slice(-5) + '.json</b><span class="p1-op ' + c.op.split(' ')[0].toLowerCase() + '">' + c.op + '</span><small>' + clock(c.clock) + (c.params ? ' · ' + esc(c.params) : '') + '</small></div>' + shown +
          (c.acts.length > 4 ? '<div class="p1-al more">… ' + (c.acts.length - 4) + ' more actions</div>' : '') + '</div>';
      }).join('');
      var lg = box.querySelector('#lg'); lg.innerHTML = html;
      lg.querySelector('#raw').onchange = drawLog;
    }
    function say(m) {
      var n = box.querySelector('#nr');
      n.innerHTML = m + (st.poNote ? '<br>' + st.poNote : '');
      st.poNote = null; n.classList.remove('flash'); n.getBoundingClientRect(); n.classList.add('flash');
    }
    function act(a) {
      if (busy) return;
      var m = '';
      if (a === 'batch' || a === 'stream') m = write(a);
      else if (a === 'stream10') {
        busy = true; var k = 0;
        var tmr = every(box, 420, function () { var mm = write('stream'); render(); say('🌊 micro-batch ' + (k + 1) + ' / 10. ' + mm); if (++k >= 10) { tmr.stop(); busy = false; } });
        return;
      }
      else if (a === 'merge') m = merge();
      else if (a === 'optimize') { m = optimize(''); advance(0.5); }
      else if (a === 'vacuum') m = vacuum('');
      else if (a === 'day') { advance(24); m = '⏩ One day later. ' + (tombs().length ? 'Tombstones age: VACUUM deletes them once they are older than 7 days.' : ''); }
      else if (a === 'query') m = query();
      else if (a === 'reset') { init(); m = 'Fresh, empty table.'; }
      else if (a === 'managed') {
        ['ow', 'ac', 'po', 'dv'].forEach(function (k) { ui[k] = true; box.querySelector('#' + k).checked = true; });
        m = '🏷️ A <b>Unity Catalog managed table</b>: optimized writes and auto compaction are on, and predictive optimization runs OPTIMIZE, VACUUM and ANALYZE for you (on by default for accounts created since November 2024). Now repeat the writes and watch.';
      }
      render(); say(m);
    }
    box.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { act(b.dataset.a); }; });
    ['ow', 'ac', 'po', 'dv', 'cl'].forEach(function (k) {
      box.querySelector('#' + k).onchange = function (e) {
        ui[k] = e.target.checked;
        var on = ui[k], m = '';
        if (k === 'cl') {
          commit('CLUSTER BY', [['info', 'metaData: clusteringColumns = ' + (on ? '[customer_id]' : '[]') + ' (no data rewritten)']]);
          if (on) live().forEach(function (f) { f.cl = false; });
          m = on ? '💧 <span class="mono">ALTER TABLE … CLUSTER BY (customer_id)</span>: only the metadata changed. Existing files are not rewritten; the next OPTIMIZE clusters the unclustered data.' : 'Clustering removed (<span class="mono">CLUSTER BY NONE</span>). Files stay as they are.';
        } else if (k === 'po') { if (on) st.poAt = Math.max(st.poAt, st.clock + 1); m = on ? '🤖 Predictive optimization is on. It runs in the background on serverless compute, when it judges maintenance worth it. Here it checks once a day; press ⏩ +1 day.' : 'Predictive optimization off: maintenance is up to you.'; }
        else {
          var prop = { ow: 'delta.autoOptimize.optimizeWrite', ac: 'delta.autoOptimize.autoCompact', dv: 'delta.enableDeletionVectors' }[k];
          commit('SET TBLPROPERTIES', [['info', prop + ' = ' + on]]);
          m = { ow: on ? 'Optimized writes on: rows are shuffled before the write so files land near the target size.' : 'Optimized writes off: one file per task.', ac: on ? 'Auto compaction on: after each write, small files are combined right away, on the same compute.' : 'Auto compaction off.', dv: on ? 'Deletion vectors on: UPDATE, DELETE and MERGE mark rows as deleted instead of rewriting files.' : 'Deletion vectors off: changing one row rewrites its whole file (copy-on-write).' }[k];
        }
        render(); say(m);
      };
    });
    fsEl.onclick = function (e) { var t = e.target.closest('.p1-tile'); if (!t) return; st.sel = st.sel === +t.dataset.id ? null : +t.dataset.id; render(); };
    init(); render();
    say('Try this: <b>🌊 ×10</b> → see the small files. <b>Run query</b>. <b>🗜️ OPTIMIZE</b>, then query again (still reads every file). Switch on <b>CLUSTER BY</b>, append a batch, OPTIMIZE, query. Finally <b>VACUUM</b> and <b>⏩ +1 day</b> a few times.');
  }

  // ---------------------------------------------------------------- maintenance over time
  var MLANES = [
    ['w', '✍️ Writes', 'A streaming job commits a micro-batch every few minutes. Each commit adds at least one file.'],
    ['ow', '🧲 Optimized writes', 'At write time: the writer shuffles rows so each output file lands near the target size, instead of one file per task. Part of the write itself.'],
    ['ac', '🗜️ Auto compaction', 'Right after a write commits, synchronously, on the same compute: combines the small files that piled up. On UC managed tables it runs in the background over the table\'s whole life.'],
    ['po', '🤖 Predictive optimization', 'Asynchronous, on serverless compute billed under a serverless jobs SKU. It decides when OPTIMIZE (compaction and incremental clustering), ANALYZE and VACUUM pay off, and runs them. You verify in system.storage.predictive_optimization_operations_history.'],
    ['va', '🧹 VACUUM', 'Deletes tombstoned files from storage once they are older than the retention (7 days by default). Until then time travel can still read them.']
  ];
  function layoutTime(el) {
    var box = h(title('Who cleans up, and <em>when</em>', 'Nine days of a streaming table. Play it, then switch the helpers off and on. Top: what runs when. Bottom: live file count and storage used.') +
      '<div class="ctrls"><button class="btn acc" id="go">▶ Play 9 days</button>' + tog('tac', 'auto compaction', true) + tog('tpo', 'predictive optimization', true) + '</div>' +
      '<div class="p1-tl" id="tl"></div><div class="cols mt" style="grid-template-columns:1.3fr 1fr"><div class="p1-narr" id="ld">Click a lane name to see what it does.</div><div id="tv"></div></div>');
    el.appendChild(box);
    var W = 900, L = 178, H1 = 30, anim = null;
    function simulate(ac, po) {
      var hrs = 216, small = 0, mid = [], big = 0, tomb = [], out = [], ev = { ow: [], ac: [], po: [], va: [] };
      for (var t = 0; t <= hrs; t++) {
        small += 4; ev.ow.push(t);
        if (ac && small >= 12) { tomb.push([12 * 5, t]); small = 0; mid.push(60); ev.ac.push(t); }
        if (po && t % 48 === 2) {
          var cand = small * 5 + mid.reduce(function (a, b) { return a + b; }, 0);
          if (cand > 0) { tomb.push([cand, t]); big += Math.max(1, Math.round(cand / 256)); small = 0; mid = []; ev.po.push([t, 'OPTIMIZE']); }
        }
        if (po && t % 24 === 4) {
          var before = tomb.length; tomb = tomb.filter(function (x) { return t - x[1] < 168; });
          ev.po.push([t, before > tomb.length ? 'VACUUM' : 'ANALYZE']); if (before > tomb.length) ev.va.push(t);
        }
        var live = small + mid.length + big, data = 20 * t, stor = data + tomb.reduce(function (a, x) { return a + x[0]; }, 0);
        out.push([t, live, stor]);
      }
      return { out: out, ev: ev };
    }
    function x(t) { return L + (W - L - 10) * t / 216; }
    function draw(sim, upto) {
      var lanes = MLANES.map(function (l, i) {
        var y = 10 + i * H1, marks = '';
        if (l[0] === 'w') for (var t = 0; t <= upto; t += 1) marks += '<line x1="' + x(t) + '" x2="' + x(t) + '" y1="' + (y + 6) + '" y2="' + (y + 20) + '" class="mw"/>';
        if (l[0] === 'ow') marks += '<rect x="' + x(0) + '" y="' + (y + 8) + '" width="' + (x(upto) - x(0)) + '" height="10" class="mow" rx="3"/>';
        if (l[0] === 'ac') sim.ev.ac.filter(function (t) { return t <= upto; }).forEach(function (t) { marks += '<circle cx="' + x(t) + '" cy="' + (y + 13) + '" r="4.5" class="mac"/>'; });
        if (l[0] === 'po') sim.ev.po.filter(function (e) { return e[0] <= upto; }).forEach(function (e) { marks += '<rect x="' + (x(e[0]) - 6) + '" y="' + (y + 4) + '" width="12" height="18" rx="3" class="mpo ' + e[1].toLowerCase() + '"><title>' + e[1] + '</title></rect>'; });
        if (l[0] === 'va') sim.ev.va.filter(function (t) { return t <= upto; }).forEach(function (t) { marks += '<text x="' + x(t) + '" y="' + (y + 19) + '" class="mva">🧹</text>'; });
        return '<text x="6" y="' + (y + 18) + '" class="ll" data-l="' + l[0] + '">' + l[1] + '</text>' + marks;
      }).join('');
      var top = 10 + MLANES.length * H1 + 14, ch = 150, pts = sim.out.filter(function (o) { return o[0] <= upto; });
      var maxF = 900, maxS = 9000;
      var pf = pts.map(function (o) { return x(o[0]).toFixed(1) + ',' + (top + ch - Math.min(1, Math.sqrt(o[1] / maxF)) * ch).toFixed(1); }).join(' ');
      var ps = pts.map(function (o) { return x(o[0]).toFixed(1) + ',' + (top + ch - Math.min(1, o[2] / maxS) * ch).toFixed(1); }).join(' ');
      var days = ''; for (var d = 0; d <= 9; d++) days += '<line x1="' + x(d * 24) + '" x2="' + x(d * 24) + '" y1="6" y2="' + (top + ch) + '" class="dg"/>' + (d < 9 ? '<text x="' + (x(d * 24) + 4) + '" y="' + (top + ch + 16) + '" class="dl">day ' + (d + 1) + '</text>' : '');
      var lastP = pts[pts.length - 1] || [0, 0, 0];
      box.querySelector('#tl').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + (top + ch + 24) + '" class="p1-tsvg">' + days + lanes +
        '<text x="6" y="' + (top + 14) + '" class="ll f">live files</text><text x="6" y="' + (top + 32) + '" class="ll s">storage used</text>' +
        '<polyline points="' + ps + '" class="ls"/><polyline points="' + pf + '" class="lf"/>' +
        '<line x1="' + x(upto) + '" x2="' + x(upto) + '" y1="4" y2="' + (top + ch) + '" class="ph"/></svg>';
      box.querySelector('#tv').innerHTML = ctr(lastP[1], 'live files now', lastP[1] > 60 ? 'bad' : 'good') + ctr(mb(lastP[2]), 'storage incl. tombstones') + ctr(sim.ev.ac.filter(function (t) { return t <= upto; }).length, 'auto compactions') + ctr(sim.ev.po.filter(function (e) { return e[0] <= upto; }).length, 'PO runs');
      box.querySelectorAll('.ll[data-l]').forEach(function (t) { t.onclick = function () { var l = MLANES.filter(function (m) { return m[0] === t.dataset.l; })[0]; box.querySelector('#ld').innerHTML = '<b>' + l[1] + '</b>: ' + l[2]; }; });
    }
    function play() {
      if (anim) anim.stop();
      var sim = simulate(box.querySelector('#tac').checked, box.querySelector('#tpo').checked), t = 0;
      anim = frames(box, function (dt) { t = Math.min(216, t + dt * 0.03); draw(sim, Math.floor(t)); return t < 216; });
    }
    box.querySelector('#go').onclick = play;
    box.querySelector('#tac').onchange = play; box.querySelector('#tpo').onchange = play;
    draw(simulate(true, true), 216);
  }

  // ---------------------------------------------------------------- tiny files vs one giant file
  var FSIZES = [1, 4, 16, 64, 256, 1024, 10240];
  function layoutPack(el) {
    var box = h(title('Too small, too big, <em>just right</em>', 'The same 10 GB table, cut into files of different sizes. A reader packs files into tasks of up to ~128 MB and charges a fixed ~4 MB "open cost" per file. Move the slider.') +
      '<div class="slider">file size <input type="range" id="fz" min="0" max="6" value="0" step="1"><b id="fzv"></b></div>' +
      '<div class="p1-pk" id="pk"></div><div class="p1-kp" id="pm"></div><div class="verdict" id="vd"></div>' +
      '<div class="cols mt"><div><h4 class="p1-h4">How to check a real table</h4>' + sql("DESCRIBE DETAIL main.shop.orders;      -- numFiles, sizeInBytes\nDESCRIBE HISTORY main.shop.orders;     -- operationMetrics per commit\n\nSELECT start_time, operation_type, operation_status, usage_quantity\nFROM system.storage.predictive_optimization_operations_history\nWHERE table_name = 'orders'\nORDER BY start_time DESC;   -- COMPACTION, CLUSTERING, VACUUM, ANALYZE") + '</div>' +
      '<div class="card sk alt"><h4 class="p1-h4">The target size, autotuned</h4>' + list(['On UC managed tables the target grows with the table: <b>256 MB</b> under 2.56 TB, rising to <b>1 GB</b> at 10 TB and above.', '-Do not set <span class="mono">delta.targetFileSize</span> out of habit, and do not <span class="mono">repartition(1)</span> before a write.', 'The 128 MB / 4 MB read settings are fixed on serverless; they are shown here to explain the cost.']) + '</div></div>');
    el.appendChild(box);
    function upd() {
      var f = FSIZES[+box.querySelector('#fz').value], total = 10240, n = Math.round(total / f), tasks, perTask = 1;
      if (f >= 128) tasks = n * Math.ceil(f / 128); else { perTask = Math.max(1, Math.floor(128 / (f + 4))); tasks = Math.ceil(n / perTask); }
      var over = n * 4 / (n * 4 + total), readSel = Math.max(total * 0.01, f) ;
      box.querySelector('#fzv').textContent = mb(f) + ' files → ' + fmt(n) + ' file' + (n > 1 ? 's' : '');
      var bins = '', show = Math.min(tasks, 10);
      for (var i = 0; i < show; i++) {
        var segs = '';
        if (f >= 128) segs = '<i class="d" style="width:' + (128 / 132 * 100) + '%"></i><i class="o" style="width:' + (4 / 132 * 100) + '%"></i>';
        else for (var k = 0; k < perTask; k++) segs += '<i class="d" style="width:' + (f / 132 * 100) + '%"></i><i class="o" style="width:' + (4 / 132 * 100) + '%"></i>';
        bins += '<div class="p1-bin"><span>task ' + (i + 1) + '</span><div>' + segs + '</div></div>';
      }
      box.querySelector('#pk').innerHTML = '<div class="pf-small">first ' + show + ' of ' + fmt(tasks) + ' read tasks · <i class="p1-key d"></i> data <i class="p1-key o"></i> per-file open cost</div>' + bins;
      box.querySelector('#pm').innerHTML = ctr(fmt(n), 'files') + ctr(fmt(tasks), 'read tasks') + ctr(Math.round(over * 100) + '%', 'of task bytes = open overhead', over > 0.3 ? 'bad' : over > 0.05 ? 'warn' : 'good') +
        ctr(mb(readSel), 'read for a 1% query on a clustered key', f >= 1024 ? 'bad' : 'good');
      var vd = box.querySelector('#vd');
      vd.className = 'verdict ' + (f <= 4 ? 'bad' : f === 16 ? 'warn' : f <= 1024 ? 'good' : 'bad');
      vd.innerHTML = f <= 4 ? '🐜 Thousands of tiny files: most of each task is overhead (opening files, scheduling), and the log has to track every file.' :
        f === 16 ? 'Better, but still a lot of files and overhead. Auto compaction and OPTIMIZE would merge these.' :
        f === 64 ? 'Reasonable. Still below the target, so compaction would merge them over time.' :
        f <= 1024 ? '✅ Right-sized: few files, little overhead, and enough files that min/max stats can skip most of them.' :
        '🐘 One giant file: one set of min/max stats, so a filter can never skip it; every query opens it, and rewriting it is expensive.';
    }
    box.querySelector('#fz').oninput = upd; upd();
  }

  SC.push({
    id: 'layout', icon: '🗂️', title: "Life of a table's files", sub: 'Writes drop new Parquet files and stats into the log. Small files pile up; compaction, OPTIMIZE and VACUUM reorganise them. A simulator.',
    thumb: '<div class="p1-th-files"><i class="s"></i><i class="s"></i><i class="s"></i><i class="s"></i><i class="s"></i><b>→</b><i class="b"></i><i class="b"></i></div>',
    steps: [layoutWrite, layoutSim, layoutTime, layoutPack, function (el, api) {
      ask(api, [{ id: 'p1-layout-opt', q: 'An unclustered table had 400 small files. After OPTIMIZE it has 12 files, but <span class="mono">WHERE customer_id = 42</span> still reads all 12. Why?',
        options: ['OPTIMIZE forgot to write statistics', 'Compaction concatenates files, so each new file\'s min–max range is the union of the old ones; only clustering narrows the ranges', 'The query cache is stale', 'Data skipping only works on partitioned tables'],
        correct: 1, why: 'Bin-packing fixes file count, not data placement. Rows for customer 42 are still spread everywhere. Cluster by customer_id (liquid clustering) so each file covers a narrow range, then OPTIMIZE.' },
      { id: 'p1-layout-vac', q: 'Right after OPTIMIZE, storage use went <b>up</b>, and a VACUUM today deleted nothing. Why?',
        options: ['VACUUM is broken on managed tables', 'OPTIMIZE wrote new files and only tombstoned the old ones; VACUUM deletes them once they are older than the retention (7 days by default)', 'OPTIMIZE duplicates data on purpose', 'Deletion vectors block VACUUM'],
        correct: 1, why: 'The old files stay in storage so time travel and running readers still work. After the retention period, VACUUM (run by you or by predictive optimization) deletes them.' }])(el);
    }]
  });

  // ════════════════════════════════════════════════════════════════ 3 ── statistics and data skipping
  function dstr(d) { var t = new Date(Date.UTC(2025, 0, 1) + Math.round(d) * 86400000); return t.toISOString().slice(0, 10); }
  var SFILES = (function () {
    var r = rng(7), out = [];
    for (var i = 0; i < 12; i++) {
      var s = Math.max(0, Math.round(i * 30.4 + (r() - 0.5) * 6));
      out.push({ n: 'part-' + ('0000' + i).slice(-5), d0: s, d1: Math.min(364, s + 33 + Math.round(r() * 4)), a0: Math.round(r() * 5), a1: Math.round(420 + r() * 580),
        c0: 3 + Math.round(r() * 40), c1: 9950 + Math.round(r() * 45), nul: r() < 0.5 ? 0 : 1 + Math.round(r() * 40), mb: Math.round(180 + r() * 90) });
    }
    return out;
  })();
  var SFILT = [
    { k: 'd1', sql: "order_date BETWEEN '2025-03-01' AND '2025-03-31'", col: 'd', lo: 59, hi: 89 },
    { k: 'd2', sql: "date_format(order_date, 'yyyy-MM') = '2025-03'", col: 'd', fn: true },
    { k: 'a', sql: 'amount > 900', col: 'a', lo: 900.01, hi: 1e9 },
    { k: 'c', sql: 'customer_id = 4711', col: 'c', lo: 4711, hi: 4711 },
    { k: 'p', sql: "promo_code = 'XMAS'   -- column 41 of 45", col: 'p', nostats: true },
    { k: 'n', sql: 'discount IS NULL', col: 'n', isnull: true }
  ];
  function statsGates(el) {
    var box = h(title('Three kinds of <em>statistics</em>', 'A query passes three checkpoints that use statistics. The first shapes the plan; the other two skip data. Press play and follow 40 files.') +
      '<div class="ctrls"><button class="btn acc" id="go">▶ Play</button><span class="pf-small" id="gs"></span></div>' +
      '<div class="p1-gates" id="gt"><div class="p1-gate g1" style="left:22%"><b>① optimizer</b><small>table &amp; column stats</small></div><div class="p1-gate g2" style="left:45%"><b>② file skipping</b><small>Delta log min/max</small></div>' +
      '<div class="p1-gate g3" style="left:72%"><b>③ row-group skipping</b><small>Parquet footers</small></div><div class="p1-gend">📖 read</div><div class="p1-gplan" id="gp"></div></div>' +
      '<div class="cmp mt" style="--n:3">' +
      '<div class="card sk"><h4>① Table &amp; column stats</h4>' + list(['<b>What</b>: row count, size; per column distinct count, min, max, nulls, lengths.', '<b>Stored</b>: in the catalog. <b>Made by</b>: <span class="mono">ANALYZE TABLE … COMPUTE STATISTICS</span>; predictive optimization runs ANALYZE for UC managed tables.', '<b>Used for</b>: estimating sizes → join order, broadcast or shuffle.']) + '</div>' +
      '<div class="card sk alt"><h4>② Delta file stats</h4>' + list(['<b>What</b>: per file numRecords, min, max, nullCount for the first 32 columns.', '<b>Stored</b>: in each <span class="mono">add</span> action of the Delta log. <b>Made by</b>: the writer, at write time.', '<b>Used for</b>: skipping whole files before reading them (planning time).']) + '</div>' +
      '<div class="card sk"><h4>③ Parquet footer stats</h4>' + list(['<b>What</b>: per row group (a block of rows inside a file) min, max, null count per column.', '<b>Stored</b>: in the footer at the end of each Parquet file.', '<b>Used for</b>: skipping row groups inside a file that is opened anyway.']) + '</div></div>');
    el.appendChild(box);
    var gt = box.querySelector('#gt'), r = rng(5), dots = [], run = null;
    function setup() {
      gt.querySelectorAll('.p1-dot').forEach(function (d) { d.remove(); });
      dots = [];
      for (var i = 0; i < 40; i++) {
        var d = document.createElement('i'); d.className = 'p1-dot';
        d.style.left = (2 + (i % 4) * 2.2) + '%'; d.style.top = (10 + Math.floor(i / 4) * 8) + '%';
        gt.appendChild(d); dots.push({ el: d, pass: [2, 9, 17, 23, 30, 36].indexOf(i) >= 0 });
      }
      box.querySelector('#gp').innerHTML = '';
      box.querySelector('#gs').textContent = '40 files in the table · WHERE order_date = 2025-03-14';
    }
    function play() {
      if (run) run.stop(); setup();
      var kids = [];
      run = P.timeline(box, [
        [300, function () { dots.forEach(function (d, i) { d.el.style.transitionDelay = (i * 12) + 'ms'; d.el.style.left = (19 + (i % 4) * 0.8) + '%'; }); }],
        [900, function () { box.querySelector('#gp').innerHTML = '🧮 plan chosen: <b>broadcast</b> the small <span class="mono">stores</span> table (≈ 40 KB, known from table stats)'; gt.querySelector('.g1').classList.add('on'); box.querySelector('#gs').textContent = '① The optimizer uses table & column stats to pick a plan. Nothing skipped yet.'; }],
        [1200, function () { dots.forEach(function (d, i) { d.el.style.transitionDelay = (i * 10) + 'ms'; d.el.style.left = (42 + (i % 4) * 0.8) + '%'; }); }],
        [1100, function () {
          gt.querySelector('.g2').classList.add('on');
          dots.forEach(function (d, i) { if (!d.pass) { d.el.classList.add('skip'); d.el.style.top = (88 + (i % 3) * 3) + '%'; d.el.style.left = (44 + (i % 12) * 1.6) + '%'; } });
          box.querySelector('#gs').textContent = '② 34 files skipped: their order_date max is before, or min after, 2025-03-14. 6 files remain.';
        }],
        [1300, function () {
          dots.filter(function (d) { return d.pass; }).forEach(function (d, j) {
            d.el.style.opacity = 0;
            for (var k = 0; k < 4; k++) {
              var c = document.createElement('i'); c.className = 'p1-dot rg'; c.style.left = '47%'; c.style.top = d.el.style.top; gt.appendChild(c);
              kids.push({ el: c, pass: (j * 4 + k) % 3 === 0, y: 12 + (j * 4 + k) * 3.2 });
            }
          });
          box.querySelector('#gs').textContent = 'Each remaining file holds 4 row groups.';
        }],
        [200, function () { kids.forEach(function (c, i) { c.el.style.transitionDelay = (i * 15) + 'ms'; c.el.style.left = (69 + (i % 2) * 0.8) + '%'; c.el.style.top = c.y + '%'; }); }],
        [1300, function () {
          gt.querySelector('.g3').classList.add('on');
          kids.forEach(function (c, i) { if (!c.pass) { c.el.classList.add('skip'); c.el.style.top = (88 + (i % 3) * 3) + '%'; c.el.style.left = (72 + (i % 10) * 1.5) + '%'; } });
          box.querySelector('#gs').textContent = '③ Inside the opened files, the footers rule out 16 of 24 row groups.';
        }],
        [1200, function () {
          kids.forEach(function (c, i) { if (c.pass) { c.el.style.left = (93 + (i % 2)) + '%'; c.el.classList.add('read'); } });
          box.querySelector('#gs').innerHTML = '📖 Only <b>8 row groups in 6 files</b> are read and decoded, out of 160 row groups in 40 files.';
        }]
      ]);
    }
    box.querySelector('#go').onclick = play;
    setup(); setTimeout(function () { if (alive(box)) play(); }, 600);
  }

  function statsPlay(el) {
    var box = h(title('Skip files <em>yourself</em>', 'Twelve files of <span class="mono">main.shop.orders</span>, with the stats from the log. Pick a filter: a scanner checks each file\'s min/max and decides read or skip. Or drag the date range.') +
      '<div class="p1-fl" id="fl">' + SFILT.map(function (f, i) { return '<button data-k="' + f.k + '"' + (i ? '' : ' class="on"') + '>' + esc(f.sql) + '</button>'; }).join('') + '</div>' +
      '<div class="slider">custom: order_date from <input type="range" id="c0" min="0" max="364" value="150"> to <input type="range" id="c1" min="0" max="364" value="170"><b id="cv"></b></div>' +
      '<div class="p1-sk" id="sk"></div><div class="p1-kp" id="km"></div><div class="p1-narr" id="nr"></div>');
    el.appendChild(box);
    var cur = SFILT[0], sweep = null;
    function verdict(f, F) {
      if (F.fn) return [true, 'function on the column → stats unusable'];
      if (F.nostats) return [true, 'no stats for column 41 → must read'];
      if (F.isnull) return f.nul ? [true, 'nullCount = ' + f.nul + ' → may contain NULLs'] : [false, 'nullCount = 0 → no NULLs here'];
      var lo = F.col === 'd' ? f.d0 : F.col === 'a' ? f.a0 : f.c0, hi = F.col === 'd' ? f.d1 : F.col === 'a' ? f.a1 : f.c1;
      var show = function (v) { return F.col === 'd' ? dstr(v) : v; };
      if (hi < F.lo) return [false, 'max ' + show(hi) + ' < ' + show(F.lo) + ' → skip'];
      if (lo > F.hi) return [false, 'min ' + show(lo) + ' > ' + show(F.hi) + ' → skip'];
      return [true, 'range ' + show(lo) + ' … ' + show(hi) + ' overlaps → read'];
    }
    function axis(F) { return F.col === 'd' ? [0, 364] : F.col === 'a' ? [0, 1000] : [0, 10000]; }
    function draw(F) {
      var ax = axis(F), span = ax[1] - ax[0];
      var head = F.col === 'd' ? ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'].map(function (m, i) { return '<span style="left:' + (i / 12 * 100) + '%">' + m + '</span>'; }).join('') :
        F.col === 'a' ? [0, 250, 500, 750, 1000].map(function (v) { return '<span style="left:' + (v / 10) + '%">' + v + '</span>'; }).join('') :
          F.col === 'c' ? [0, 2500, 5000, 7500, 10000].map(function (v) { return '<span style="left:' + (v / 100) + '%">' + v + '</span>'; }).join('') : '';
      var colName = { d: 'order_date', a: 'amount', c: 'customer_id', p: 'promo_code', n: 'discount' }[F.col];
      box.querySelector('#sk').innerHTML = '<div class="p1-sr hd"><span class="nm">file</span><div class="p1-ax">' + head + '</div><span class="vd">' + colName + '</span></div>' + SFILES.map(function (f, i) {
        var bar = '';
        if (F.col === 'p') bar = '<i class="nostat">no statistics collected</i>';
        else if (F.col === 'n') bar = '<i class="nullc" style="width:' + (f.nul ? 18 + f.nul : 4) + '%">nullCount ' + f.nul + '</i>';
        else { var lo = F.col === 'd' ? f.d0 : F.col === 'a' ? f.a0 : f.c0, hi = F.col === 'd' ? f.d1 : F.col === 'a' ? f.a1 : f.c1; bar = '<i class="rg" style="left:' + ((lo - ax[0]) / span * 100) + '%;width:' + Math.max(0.8, (hi - lo) / span * 100) + '%"></i>'; }
        var qb = (F.col === 'd' || F.col === 'a' || F.col === 'c') && !F.fn ? '<u style="left:' + ((Math.max(ax[0], F.lo) - ax[0]) / span * 100) + '%;width:' + Math.max(0.6, (Math.min(ax[1], F.hi) - Math.max(ax[0], F.lo)) / span * 100) + '%"></u>' : '';
        return '<div class="p1-sr" data-i="' + i + '"><span class="nm">' + f.n + '</span><div class="p1-ax">' + bar + qb + '</div><span class="vd"></span></div>';
      }).join('');
    }
    function run(F) {
      cur = F; if (sweep) sweep.stop(); draw(F);
      var rows = box.querySelectorAll('.p1-sr[data-i]'), nRead = 0, bytes = 0, i = 0;
      box.querySelector('#km').innerHTML = '';
      box.querySelector('#nr').innerHTML = '<span class="mono">WHERE ' + esc(F.sql) + '</span>';
      sweep = every(box, 110, function () {
        if (i >= rows.length) {
          sweep.stop();
          box.querySelector('#km').innerHTML = ctr(nRead + ' / 12', 'files read', nRead > 6 ? 'bad' : 'good') + ctr(mb(bytes), 'bytes read') + ctr(Math.round((12 - nRead) / 12 * 100) + '%', 'files pruned');
          box.querySelector('#nr').innerHTML += ' → ' + (F.fn ? 'the stats exist but are <b>unusable</b>: the engine would have to apply date_format to min and max. Rewrite it as a range on the bare column (first filter).' :
            F.nostats ? 'Delta only collected stats for the first 32 columns, so nothing can be skipped. See the next step.' :
              F.k === 'c' ? 'every file holds customers from ~0 to ~10,000: the stats are there, but the <b>ranges are too wide</b>. Clustering by customer_id would narrow them.' :
                F.k === 'a' ? 'files whose max amount is below 900 were skipped. Values spread randomly, so most files still overlap.' :
                  F.isnull ? 'files with nullCount = 0 cannot contain a NULL discount, so they are skipped.' :
                    'data arrives in date order, so each file covers about a month: the filter skips almost everything. That is <b>ingestion-time clustering</b>, for free.');
          return;
        }
        var f = SFILES[i], v = verdict(f, F), row = rows[i];
        row.classList.add(v[0] ? 'read' : 'skip'); row.querySelector('.vd').textContent = v[1];
        if (v[0]) { nRead++; bytes += f.mb; }
        i++;
      });
    }
    box.querySelectorAll('#fl button').forEach(function (b) { b.onclick = function () { box.querySelectorAll('#fl button').forEach(function (x) { x.classList.toggle('on', x === b); }); run(SFILT.filter(function (f) { return f.k === b.dataset.k; })[0]); }; });
    function custom() {
      var a = +box.querySelector('#c0').value, b = +box.querySelector('#c1').value; if (a > b) { var t = a; a = b; b = t; }
      box.querySelector('#cv').textContent = dstr(a) + ' … ' + dstr(b);
      return { k: 'x', sql: "order_date BETWEEN '" + dstr(a) + "' AND '" + dstr(b) + "'", col: 'd', lo: a, hi: b };
    }
    var deb = null;
    ['c0', 'c1'].forEach(function (id) { box.querySelector('#' + id).oninput = function () { var F = custom(); box.querySelectorAll('#fl button').forEach(function (x) { x.classList.remove('on'); }); clearTimeout(deb); deb = setTimeout(function () { if (alive(box)) run(F); }, 250); }; });
    custom(); run(SFILT[0]);
  }

  var FIXES = [
    { bad: "WHERE date_format(order_date, 'yyyy-MM') = '2025-03'", good: "WHERE order_date >= DATE'2025-03-01'\n  AND order_date <  DATE'2025-04-01'", b: 12, g: 1, why: 'A function around the column hides it from min/max. A plain range on the column can be compared with the stats. (Performance Insights flags this as statistics that cannot be used.)' },
    { bad: "WHERE CAST(order_id AS STRING) = '1042'", good: 'WHERE order_id = 1042', b: 12, g: 1, why: 'Casting the column has the same effect as a function. Cast the literal instead, or compare with the right type.' },
    { bad: "WHERE promo_code = 'XMAS'   -- column 41: no stats", good: "ALTER TABLE main.shop.orders SET TBLPROPERTIES (\n  'delta.dataSkippingStatsColumns' = 'order_date,customer_id,amount,promo_code');\nANALYZE TABLE main.shop.orders COMPUTE DELTA STATISTICS;  -- recompute for existing files", b: 12, g: 2, why: 'Stats are only collected for the first 32 columns, or for the columns you list. New files get the new stats on write; ANALYZE … COMPUTE DELTA STATISTICS recomputes them for existing files. Predictive optimization can also manage this for UC managed tables.' }
  ];
  function statsFix(el) {
    var box = h(title('Why some filters <em>cannot skip</em>', 'Three real patterns. Press ✨ to rewrite each one and watch the files read drop.') + '<div id="fx"></div>' +
      '<h4 class="p1-h4 mt">Which columns have statistics?</h4><div class="p1-cols2" id="cc"></div><p class="pf-small">The first 32 columns of the schema get stats by default. Put the columns you filter on early in the schema, or list them in <span class="mono">delta.dataSkippingStatsColumns</span>. Clustering keys must be columns with stats.</p>');
    el.appendChild(box);
    var done = {};
    function drawCols() {
      var names = ['order_id', 'customer_id', 'order_date', 'amount', 'status', 'channel'];
      for (var i = names.length; i < 45; i++) names.push(i === 40 ? 'promo_code' : 'col_' + (i + 1));
      box.querySelector('#cc').innerHTML = names.map(function (n, i) {
        var on = done[2] ? (n === 'promo_code' || ['order_date', 'customer_id', 'amount'].indexOf(n) >= 0) : i < 32;
        return '<span class="' + (on ? 'on' : '') + (n === 'promo_code' ? ' pc' : '') + '">' + (i + 1) + ' ' + n + '</span>';
      }).join('');
    }
    box.querySelector('#fx').innerHTML = FIXES.map(function (f, i) {
      return '<div class="p1-fix" data-i="' + i + '"><div class="p1-fsql">' + sql(f.bad) + '</div><button class="btn">✨ rewrite</button>' +
        '<div class="p1-fbar"><i style="width:' + (f.b / 12 * 100) + '%"></i><span>' + f.b + ' / 12 files read</span></div><div class="pf-small p1-fwhy"></div></div>';
    }).join('');
    box.querySelectorAll('.p1-fix').forEach(function (c) {
      c.querySelector('button').onclick = function () {
        var i = +c.dataset.i, f = FIXES[i];
        done[i] = !done[i];
        c.querySelector('.p1-fsql').innerHTML = sql(done[i] ? f.good : f.bad);
        c.querySelector('.p1-fbar i').style.width = ((done[i] ? f.g : f.b) / 12 * 100) + '%';
        c.querySelector('.p1-fbar').classList.toggle('good', !!done[i]);
        c.querySelector('.p1-fbar span').textContent = (done[i] ? f.g : f.b) + ' / 12 files read';
        c.querySelector('.p1-fwhy').innerHTML = done[i] ? f.why : '';
        this.textContent = done[i] ? '↺ undo' : '✨ rewrite';
        drawCols();
      };
    });
    drawCols();
  }

  function statsCbo(el) {
    var box = h(title('Stats for the <em>optimizer</em>', 'Join a 2 TB <span class="mono">orders</span> table with <span class="mono">customers</span> (5 GB), filtered to one small country. Can the filtered side be broadcast? It depends on what the optimizer knows.') +
      '<div class="ctrls">' + tog('an', '<span class="mono">ANALYZE TABLE customers COMPUTE STATISTICS FOR ALL COLUMNS</span>', false) + '</div>' +
      sql("SELECT o.*, c.segment\nFROM orders o JOIN customers c ON o.cust_id = c.id\nWHERE c.country = 'IS'") +
      '<div class="cols mt" style="grid-template-columns:1fr 1fr"><div><div class="pf-small">estimated size of <span class="mono">customers WHERE country = \'IS\'</span></div><div class="p1-est" id="es"><i></i><u><span>broadcast limit</span></u><b></b></div>' +
      '<div class="p1-estx" id="ex"></div></div><div><div class="pf-small">plan the optimizer picks</div><div class="p1-mini" id="pl"></div><div class="p1-kp" id="kk"></div></div></div>' +
      '<div class="callout sk thin">' + list(['Delta always knows each table\'s <b>size</b> from the log. Column statistics add <b>row counts, distinct counts, min/max and nulls</b>, which let the optimizer estimate how many rows survive a filter or a join.',
        '<b>Adaptive Query Execution</b> can still switch to a broadcast join at runtime once it sees the real size after a shuffle stage. That saves the sort and most network reads, but planning the broadcast up front is cheaper.',
        '+For UC managed tables, <b>predictive optimization runs ANALYZE</b> for you. Check with <span class="mono">DESCRIBE EXTENDED customers country</span>.']) + '</div>');
    el.appendChild(box);
    function upd() {
      var on = box.querySelector('#an').checked, es = box.querySelector('#es');
      var w = on ? 6 : 88;
      es.querySelector('i').style.width = w + '%'; es.querySelector('i').className = on ? 'ok' : '';
      es.querySelector('b').textContent = on ? '≈ 4 MB' : '5 GB (no idea how selective the filter is)';
      box.querySelector('#ex').innerHTML = on ? 'Column stats: 50 M rows, <span class="mono">country</span> has 200 distinct values → about 0.5% of rows survive.' : 'Without column stats, the filter does not shrink the estimate: the optimizer assumes the whole table.';
      box.querySelector('#pl').innerHTML = on ?
        '<div class="p1-mn bh">BroadcastHashJoin</div><div class="p1-mrow"><div class="p1-mn">Scan orders <small>stays in place, no shuffle</small></div><div class="p1-mn bx">BroadcastExchange <small>~4 MB to every executor</small></div></div>' :
        '<div class="p1-mn ex">SortMergeJoin</div><div class="p1-mrow"><div class="p1-mn ex">Exchange <small>shuffle 2 TB of orders</small></div><div class="p1-mn ex">Exchange <small>shuffle customers</small></div></div>';
      box.querySelector('#pl').classList.remove('p1-swap'); box.querySelector('#pl').getBoundingClientRect(); box.querySelector('#pl').classList.add('p1-swap');
      box.querySelector('#kk').innerHTML = ctr(on ? '≈ 4 MB' : '≈ 2 TB', 'planned network traffic', on ? 'good' : 'bad') + ctr(on ? '0' : '2', 'shuffles (Exchange)');
    }
    box.querySelector('#an').onchange = upd; upd();
  }

  SC.push({
    id: 'stats', icon: '📊', title: 'Statistics and data skipping', sub: 'Optimizer stats, Delta file stats and Parquet footers. Skip files with a filter; see which filters cannot skip.',
    thumb: '<div class="p1-th-stats"><div><i style="left:5%;width:20%"></i></div><div class="x"><i style="left:30%;width:22%"></i></div><div><i style="left:55%;width:18%"></i></div><u></u></div>',
    steps: [statsGates, statsPlay, statsFix, statsCbo, function (el, api) {
      ask(api, [{ id: 'p1-stats-fn', q: 'The query profile shows <b>Files pruned: 0</b> for <span class="mono">WHERE date_format(order_date, \'yyyy-MM\') BETWEEN \'2024-01\' AND \'2024-12\'</span>, even though the files are ordered by date. What is the first fix?',
        options: ['Run ANALYZE TABLE', 'Rewrite it as a range on the bare column: order_date &gt;= DATE\'2024-01-01\' AND order_date &lt; DATE\'2025-01-01\'', 'Increase the cluster size', 'Cache the table'],
        correct: 1, why: 'The function hides the column from the per-file min/max values. A plain range predicate can be checked against the stats, so files outside 2024 are skipped.' },
      { id: 'p1-stats-32', q: 'A table has 60 columns. Queries filter on <span class="mono">promo_code</span>, column 45, and nothing is ever skipped. What helps?',
        options: ['Nothing: data skipping only works on dates', 'Collect stats for it: list it in delta.dataSkippingStatsColumns (and recompute stats for existing files)', 'Partition by promo_code', 'Run VACUUM'],
        correct: 1, why: 'Delta collects file stats for the first 32 columns by default. Name the columns you filter on in delta.dataSkippingStatsColumns; ANALYZE … COMPUTE DELTA STATISTICS backfills existing files.' }])(el);
    }]
  });

  // ════════════════════════════════════════════════════════════════ 4 ── liquid clustering vs partitioning
  var HEAVY = [120, 333, 512, 640, 802, 915];
  function genPts(seed, n, d0, d1) {
    var r = rng(seed), pts = [];
    for (var i = 0; i < n; i++) {
      var x = r() < 0.3 ? HEAVY[Math.floor(r() * HEAVY.length)] + Math.round((r() - 0.5) * 14) : Math.floor(r() * 1000);
      pts.push({ x: Math.max(0, Math.min(999, x)), y: d0 + r() * (d1 - d0) });
    }
    pts.sort(function (a, b) { return a.y - b.y; });
    return pts;
  }
  function morton(x, y, ymax) { var qx = Math.min(63, Math.floor(x / 1000 * 64)), qy = Math.min(63, Math.floor(y / ymax * 64)), z = 0; for (var b = 0; b < 6; b++) { z |= ((qx >> b) & 1) << (2 * b); z |= ((qy >> b) & 1) << (2 * b + 1); } return z; }
  function hilbert(x, y, ymax) {
    var n = 64, qx = Math.min(63, Math.floor(x / 1000 * n)), qy = Math.min(63, Math.floor(y / ymax * n)), d = 0;
    for (var s = n / 2; s > 0; s = Math.floor(s / 2)) {
      var rx = (qx & s) > 0 ? 1 : 0, ry = (qy & s) > 0 ? 1 : 0;
      d += s * s * ((3 * rx) ^ ry);
      if (ry === 0) { if (rx === 1) { qx = n - 1 - qx; qy = n - 1 - qy; } var t = qx; qx = qy; qy = t; }
    }
    return d;
  }
  function chunk(idx, size) { var g = []; for (var i = 0; i < idx.length; i += size) g.push(idx.slice(i, i + size)); return g; }
  function sortBy(idx, pts, key, ymax) {
    return idx.slice().sort(function (a, b) {
      var A = pts[a], B = pts[b];
      if (key === 'hil') return hilbert(A.x, A.y, ymax) - hilbert(B.x, B.y, ymax) || A.y - B.y;
      if (key === 'z') return morton(A.x, A.y, ymax) - morton(B.x, B.y, ymax) || A.y - B.y;
      if (key === 'y') return A.y - B.y;
      return A.x - B.x;
    });
  }
  var PAL = ['#2a6fb0', '#d1682e', '#2f8a57', '#6b4fb3', '#c99a1b', '#1f8a88', '#bf3b2f', '#8a5a00', '#3f7fbf', '#9b4f96'];
  // the 2-D key space: x = customer_id, y = event_date (days)
  function keySpace(host, opts) {
    var W = 1000, H = 560, X0 = 50, Y0 = 16, PW = 935, PH = 510;
    host.innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="p1-ks"><g class="ax"></g><g class="bx"></g><g class="cv"></g><g class="pt"></g><g class="q"></g></svg>';
    var svg = host.querySelector('svg'), api = {}, state = {};
    function px(x) { return X0 + x / 1000 * PW; }
    function py(y) { return Y0 + y / state.ymax * PH; }
    api.toData = function (cx, cy) { var b = svg.getBoundingClientRect(), sx = (cx - b.left) / b.width * W, sy = (cy - b.top) / b.height * H; return { x: Math.max(0, Math.min(999, (sx - X0) / PW * 1000)), y: Math.max(0, Math.min(state.ymax, (sy - Y0) / PH * state.ymax)) }; };
    api.draw = function (pts, groups, o) {
      state.ymax = o.ymax || 90;
      var axis = '<rect x="' + X0 + '" y="' + Y0 + '" width="' + PW + '" height="' + PH + '" class="frame"/>';
      for (var c = 0; c <= 1000; c += 250) axis += '<text x="' + px(c) + '" y="' + (Y0 + PH + 18) + '" class="tk" text-anchor="middle">' + c + '</text>';
      for (var d = 0; d <= state.ymax; d += 30) axis += '<text x="' + (X0 - 6) + '" y="' + (py(d) + 4) + '" class="tk" text-anchor="end">d' + d + '</text>';
      axis += '<text x="' + (X0 + PW / 2) + '" y="' + (H - 2) + '" class="al" text-anchor="middle">customer_id →</text><text x="12" y="' + (Y0 + PH / 2) + '" class="al" transform="rotate(-90 12 ' + (Y0 + PH / 2) + ')" text-anchor="middle">event_date →</text>';
      svg.querySelector('.ax').innerHTML = axis;
      var gi = {}; groups.forEach(function (g, k) { g.forEach(function (i) { gi[i] = k; }); });
      var q = o.q, read = 0, rowsRead = 0, match = 0, boxes = '';
      groups.forEach(function (g, k) {
        var x0 = 1e9, x1 = -1, y0 = 1e9, y1 = -1;
        g.forEach(function (i) { var p = pts[i]; x0 = Math.min(x0, p.x); x1 = Math.max(x1, p.x); y0 = Math.min(y0, p.y); y1 = Math.max(y1, p.y); });
        var hit = q && x1 >= q.x0 && x0 <= q.x1 && y1 >= q.y0 && y0 <= q.y1;
        if (hit) { read++; rowsRead += g.length; }
        var rx = px(x0) - 3, ry = py(y0) - 3, rw = px(x1) - px(x0) + 6, rh = py(y1) - py(y0) + 6, per = 2 * (rw + rh);
        var cls = (hit ? 'hit' : q ? 'miss' : '') + (o.flash && o.flash[k] ? ' fl' : '') + (o.uncl && o.uncl[k] ? ' un' : '');
        boxes += '<rect x="' + rx.toFixed(1) + '" y="' + ry.toFixed(1) + '" width="' + rw.toFixed(1) + '" height="' + rh.toFixed(1) + '" class="fb ' + cls + '" style="--p:' + per.toFixed(0) + ';animation-delay:' + Math.min(k * 25, 700) + 'ms;stroke:' + PAL[k % PAL.length] + '"/>';
      });
      svg.querySelector('.bx').innerHTML = boxes;
      svg.querySelector('.pt').innerHTML = pts.map(function (p, i) {
        var inside = q && p.x >= q.x0 && p.x <= q.x1 && p.y >= q.y0 && p.y <= q.y1; if (inside) match++;
        return '<circle cx="' + px(p.x).toFixed(1) + '" cy="' + py(p.y).toFixed(1) + '" r="' + (inside ? 4.2 : 3) + '" style="fill:' + PAL[(gi[i] || 0) % PAL.length] + '"' + (inside ? ' class="in"' : '') + '/>';
      }).join('');
      svg.querySelector('.cv').innerHTML = o.curve ? '<polyline class="curve" points="' + o.curve.map(function (i) { return px(pts[i].x).toFixed(1) + ',' + py(pts[i].y).toFixed(1); }).join(' ') + '" style="--p:' + (o.curve.length * 60) + '"/>' : '';
      svg.querySelector('.q').innerHTML = q ? '<rect class="qr" x="' + px(q.x0) + '" y="' + py(q.y0) + '" width="' + Math.max(3, px(q.x1) - px(q.x0)) + '" height="' + Math.max(3, py(q.y1) - py(q.y0)) + '"/>' : '';
      return { files: groups.length, read: read, rowsRead: rowsRead, match: match };
    };
    api.svg = svg;
    return api;
  }
  var LAYOUTS = [
    ['none', 'no layout key', 'Files hold whatever arrived together. Data arrives by date, so each file covers a few days but <b>every customer</b>: free <b>ingestion-time clustering</b> on the date.'],
    ['pdate', 'PARTITIONED BY (event_date)', 'One folder per day: a date filter prunes whole folders, a customer filter reads every folder. On a table this small each folder holds a handful of rows: <b>tiny files</b>.'],
    ['pcust', 'PARTITIONED BY (customer_id)', 'A <b>high-cardinality</b> partition column: hundreds of folders with one or two rows each. The small-file problem by design, and a customer-range filter still opens many folders.'],
    ['z', 'ZORDER BY (customer_id, event_date)', '<span class="mono">OPTIMIZE … ZORDER BY</span> sorts rows along a Z-shaped curve, so each file covers a compact box in both keys. It rewrites the data it orders on every run and is not incremental.'],
    ['liq', 'CLUSTER BY (customer_id, event_date)', '<b>Liquid clustering</b> also arranges rows along a space-filling curve into compact tiles, but <b>incrementally</b> (OPTIMIZE only clusters new data), with up to four keys that you can change later.']
  ];
  var QPRE = [['cust', 'one customer', { x0: 326, x1: 340, y0: 0, y1: 90 }], ['week', 'one week', { x0: 0, x1: 999, y0: 42, y1: 49 }], ['box', 'customers 300–450 in the last month', { x0: 300, x1: 450, y0: 60, y1: 90 }]];
  function layoutGroups(pts, k) {
    var idx = pts.map(function (_, i) { return i; }), m = {};
    if (k === 'none') return chunk(idx, 40);
    if (k === 'pdate' || k === 'pcust') {
      idx.forEach(function (i) { var key = k === 'pdate' ? Math.floor(pts[i].y) : pts[i].x; (m[key] = m[key] || []).push(i); });
      return Object.keys(m).sort(function (a, b) { return a - b; }).map(function (key) { return m[key]; });
    }
    return chunk(sortBy(idx, pts, k === 'z' ? 'z' : 'hil', 90), 40);
  }
  function clusterSpace(el) {
    var box = h(title('Same rows, <em>five layouts</em>', 'Each dot is a row: customer across, date down. Each coloured box is one file: the min–max box its stats describe. Pick a layout and a query; <b>drag on the chart</b> to draw your own query.') +
      '<div class="tabs" id="lt">' + LAYOUTS.map(function (l, i) { return '<button data-k="' + l[0] + '"' + (i ? '' : ' class="on"') + '><span class="mono">' + l[1] + '</span></button>'; }).join('') + '</div>' +
      '<div class="ctrls"><span class="pf-small">query</span>' + seg('qp', QPRE.map(function (q) { return [q[0], q[1]]; }), 'cust') + tog('cv', 'show the sort curve', false) + '</div>' +
      '<div class="p1-ksw"><div id="ks"></div><div><div class="p1-kp p1-kcol" id="km"></div><div class="p1-narr" id="nr"></div></div></div>');
    el.appendChild(box);
    var pts = genPts(3, 600, 0, 90), lay = 'none', q = QPRE[0][2], ks = keySpace(box.querySelector('#ks'));
    function draw() {
      var groups = layoutGroups(pts, lay), curve = null;
      if (box.querySelector('#cv').checked && (lay === 'z' || lay === 'liq' || lay === 'none')) curve = [].concat.apply([], groups);
      var res = ks.draw(pts, groups, { q: q, curve: curve, ymax: 90 });
      var tiny = groups.filter(function (g) { return g.length < 8; }).length;
      box.querySelector('#km').innerHTML = ctr(res.files, 'files', res.files > 60 ? 'bad' : '') + ctr(tiny, 'tiny files (< 8 rows)', tiny > 20 ? 'bad' : 'good') + ctr(res.read + ' / ' + res.files, 'files read', res.read > res.files / 2 ? 'bad' : 'good') +
        ctr(res.rowsRead, 'rows read') + ctr(res.match, 'rows that match') + ctr(res.rowsRead ? Math.round(res.match / res.rowsRead * 100) + '%' : '–', 'useful share of what was read', res.rowsRead && res.match / res.rowsRead > 0.3 ? 'good' : 'warn');
      box.querySelector('#nr').innerHTML = LAYOUTS.filter(function (l) { return l[0] === lay; })[0][2];
    }
    box.querySelectorAll('#lt button').forEach(function (b) { b.onclick = function () { box.querySelectorAll('#lt button').forEach(function (x) { x.classList.toggle('on', x === b); }); lay = b.dataset.k; draw(); }; });
    onSeg(box, 'qp', function (v) { q = QPRE.filter(function (x) { return x[0] === v; })[0][2]; draw(); });
    box.querySelector('#cv').onchange = draw;
    var svg = ks.svg, start = null;
    svg.addEventListener('pointerdown', function (e) { start = ks.toData(e.clientX, e.clientY); svg.setPointerCapture(e.pointerId); });
    svg.addEventListener('pointermove', function (e) {
      if (!start) return; var p = ks.toData(e.clientX, e.clientY);
      q = { x0: Math.min(start.x, p.x), x1: Math.max(start.x, p.x), y0: Math.min(start.y, p.y), y1: Math.max(start.y, p.y) };
      svg.querySelector('.q').innerHTML = '<rect class="qr" x="' + (50 + q.x0 / 1000 * 935) + '" y="' + (16 + q.y0 / 90 * 510) + '" width="' + Math.max(3, (q.x1 - q.x0) / 1000 * 935) + '" height="' + Math.max(3, (q.y1 - q.y0) / 90 * 510) + '"/>';
    });
    svg.addEventListener('pointerup', function () { if (!start) return; start = null; box.querySelectorAll('#qp button').forEach(function (x) { x.classList.remove('on'); }); draw(); });
    draw();
  }

  function clusterIncr(el) {
    var box = h(title('Incremental, and keys can <em>change</em>', 'A clustered table keeps receiving data. Compare what OPTIMIZE rewrites on a liquid table with a Z-ordered one, then change the clustering keys.') +
      '<div class="ctrls">' + seg('tt', [['liq', '💧 liquid: CLUSTER BY'], ['z', '🔀 ZORDER table']], 'liq') + '</div>' +
      '<div class="ctrls"><button class="btn" data-a="add">➕ 5 days of new data</button><button class="btn acc" data-a="opt">🗜️ OPTIMIZE</button>' +
      '<button class="btn" data-a="alter">✏️ ALTER TABLE … CLUSTER BY (event_date)</button><button class="btn" data-a="full">🗜️ OPTIMIZE … FULL</button><button class="btn" data-a="reset">↺</button></div>' +
      '<div class="p1-ksw"><div id="ks"></div><div><div class="p1-kp p1-kcol" id="km"></div><div class="p1-narr" id="nr"></div><div id="sq"></div></div></div>');
    el.appendChild(box);
    var ks = keySpace(box.querySelector('#ks')), tt = 'liq', pts, files, key, rewritten, last, day, flash;
    var Q = { x0: 505, x1: 519, y0: 0, y1: 100 };
    function reset() {
      pts = genPts(9, 480, 0, 60); day = 60; key = 'hil'; rewritten = 0; last = 0; flash = {};
      var idx = pts.map(function (_, i) { return i; });
      files = chunk(sortBy(idx, pts, tt === 'z' ? 'z' : 'hil', 100), 40).map(function (g) { return { g: g, cl: true }; });
    }
    function draw(msg, code) {
      var res = ks.draw(pts, files.map(function (f) { return f.g; }), { q: Q, ymax: 100, flash: flash, uncl: files.map(function (f) { return !f.cl; }) });
      box.querySelector('#km').innerHTML = ctr(res.files, 'files') + ctr(files.filter(function (f) { return !f.cl; }).length, 'unclustered files', files.some(function (f) { return !f.cl; }) ? 'warn' : 'good') +
        ctr(fmt(last), 'rows rewritten by the last command', last > 200 ? 'bad' : '') + ctr(fmt(rewritten), 'rows rewritten in total') + ctr(res.read + ' / ' + res.files, 'files read for one customer');
      if (msg) box.querySelector('#nr').innerHTML = msg;
      box.querySelector('#sq').innerHTML = code ? sql(code) : '';
      flash = {};
    }
    function act(a) {
      var idx, msg = '', code = '';
      if (a === 'reset') { reset(); draw('Fresh table: 480 rows in 12 clustered files.'); return; }
      if (a === 'add') {
        if (day >= 100) { draw('The chart is full. Press ↺ to start again.'); return; }
        var np = genPts(day * 13, 40, day, Math.min(100, day + 5)), base = pts.length;
        pts = pts.concat(np); day += 5; last = 0;
        files.push({ g: np.map(function (_, i) { return base + i; }), cl: false });
        flash[files.length - 1] = 1;
        draw('New rows land as they arrive: one file with a narrow date range but <b>every customer</b> (dashed). A one-customer query must open it until it is clustered.', 'INSERT INTO events SELECT * FROM new_events;');
        return;
      }
      if (a === 'alter') {
        if (tt === 'z') { draw('A Z-ordered table has no clustering keys to alter: you pass the columns to every OPTIMIZE … ZORDER BY instead.'); return; }
        key = 'y'; last = 0;
        draw('Keys changed to <span class="mono">event_date</span>. <b>Nothing was rewritten</b>: existing files keep their layout. New data and the next OPTIMIZE use the new key; OPTIMIZE FULL reclusters everything.', 'ALTER TABLE events CLUSTER BY (event_date);   -- metadata only\n-- ALTER TABLE events CLUSTER BY AUTO;     -- let predictive optimization choose\n-- ALTER TABLE events CLUSTER BY NONE;     -- turn clustering off');
        return;
      }
      if (a === 'opt' || a === 'full') {
        if (tt === 'z' || a === 'full') {
          idx = pts.map(function (_, i) { return i; });
          files = chunk(sortBy(idx, pts, tt === 'z' ? 'z' : key, 100), 40).map(function (g) { return { g: g, cl: true }; });
          files.forEach(function (_, k) { flash[k] = 1; });
          last = pts.length; rewritten += last;
          msg = tt === 'z' ? '🔀 <span class="mono">OPTIMIZE … ZORDER BY</span> re-sorted and rewrote <b>all ' + pts.length + ' rows</b>, including files that were already in order.' : '🗜️ <span class="mono">OPTIMIZE FULL</span> reclustered <b>every row</b> with the current keys. Needed only after a key change, or the first time you cluster existing data.';
          code = tt === 'z' ? 'OPTIMIZE events ZORDER BY (customer_id, event_date);' : 'OPTIMIZE events FULL;';
        } else {
          var un = files.filter(function (f) { return !f.cl; });
          if (!un.length) { draw('Nothing to do: all data is already clustered. OPTIMIZE on a liquid table is cheap when nothing is new.', 'OPTIMIZE events;'); return; }
          idx = [].concat.apply([], un.map(function (f) { return f.g; }));
          files = files.filter(function (f) { return f.cl; });
          var nf = chunk(sortBy(idx, pts, key, 100), 40).map(function (g) { return { g: g, cl: true }; });
          nf.forEach(function (_, k) { flash[files.length + k] = 1; });
          files = files.concat(nf);
          last = idx.length; rewritten += last;
          msg = '💧 Liquid OPTIMIZE clustered only the <b>' + idx.length + ' new rows</b> (' + (key === 'y' ? 'by event_date' : 'by customer_id, event_date') + '). The old files were not touched. Predictive optimization runs this for you on UC managed tables.';
          code = 'OPTIMIZE events;   -- incremental: only unclustered data';
        }
        draw(msg, code);
      }
    }
    onSeg(box, 'tt', function (v) { tt = v; reset(); draw(tt === 'z' ? 'A Z-ordered table. Add data, then OPTIMIZE ZORDER BY and watch the rewrite counter.' : 'A liquid-clustered table. Add data, then OPTIMIZE.'); });
    box.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { act(b.dataset.a); }; });
    reset(); draw('Add new data a few times, then OPTIMIZE. Then switch to the ZORDER table and do the same.', 'CREATE TABLE events (…) CLUSTER BY (customer_id, event_date);');
  }

  var SIZES = [[10, '10 GB'], [100, '100 GB'], [1024, '1 TB'], [10240, '10 TB'], [102400, '100 TB'], [512000, '500 TB'], [1048576, '1 PB']];
  function clusterChoose(el) {
    var box = h(title('Partition, cluster, or <em>neither</em>?', 'Tell the helper about your table. The recommendation follows the course guidance for Unity Catalog managed tables.') +
      '<div class="slider">table size <input type="range" id="sz" min="0" max="6" value="1"><b id="szv"></b></div>' +
      '<div class="ctrls"><span class="pf-small">queries filter mostly on</span>' + seg('fc', [['none', 'nothing in particular'], ['low', 'a low-cardinality column (date, region)'], ['high', 'a high-cardinality column (customer_id)'], ['chg', 'it changes / not sure']], 'high') + '</div>' +
      '<div class="p1-zone"><div class="z1">self-tuning<br><small>&lt; 1 TB: don\'t partition</small></div><div class="z2">liquid clustering<br><small>1–100 TB</small></div><div class="z3">liquid first;<br><small>≥ 100 TB: partitioning possible</small></div><i id="zm"></i></div>' +
      '<div class="verdict" id="rv"></div><div id="rs" class="mt"></div>' +
      '<div class="cols mt"><div>' + list(['Up to <b>four</b> clustering keys; fewer is usually better. Drop one of two highly correlated columns.', 'Good keys: columns in filters, and join or MERGE keys.', 'Clustering keys need statistics (first 32 columns by default).']) + '</div><div>' +
      list(['-Liquid clustering is <b>not compatible</b> with partitioning or ZORDER on the same table.', '<span class="mono">CLUSTER BY AUTO</span> needs a UC managed table with predictive optimization; it picks and evolves keys from your query history.', 'If you do partition: low-cardinality column, at least ~1 GB per partition value.']) + '</div></div>');
    el.appendChild(box);
    var fc = 'high';
    function upd() {
      var s = SIZES[+box.querySelector('#sz').value], g = s[0], v, cls, code;
      box.querySelector('#szv').textContent = s[1];
      var L10 = function (v) { return Math.log(v) / Math.LN10; };
      box.querySelector('#zm').style.left = (g < 1024 ? (L10(g) - 1) / (L10(1024) - 1) * 33.3 : g < 102400 ? 33.3 + (L10(g) - L10(1024)) / 2 * 33.3 : 66.6 + Math.min(1, (L10(g) - L10(102400)) / (L10(1048576) - L10(102400))) * 31) + '%';
      if (fc === 'none') { v = 'No layout key needed. A managed table self-tunes file sizes, and ingestion-time clustering already helps filters on the load timestamp.'; cls = 'good'; code = 'CREATE TABLE sales.events (…);   -- nothing else'; }
      else if (fc === 'chg') { v = 'Let the platform choose: <b>CLUSTER BY AUTO</b> picks keys from the query history and changes them only when the expected skipping gain beats the reclustering cost.'; cls = 'good'; code = 'CREATE TABLE sales.events (…) CLUSTER BY AUTO;'; }
      else if (g < 1024) { v = (fc === 'high' ? '<b>Never partition by a high-cardinality column.</b> ' : '') + 'Under 1 TB: <b>do not partition</b>. If queries filter by a key, add liquid clustering on it.'; cls = 'good'; code = 'CREATE TABLE sales.events (…) CLUSTER BY (' + (fc === 'high' ? 'customer_id' : 'event_date') + ');'; }
      else if (g < 102400) { v = '<b>Liquid clustering</b> on the columns you filter on. Incremental OPTIMIZE (run by predictive optimization) keeps it clustered.'; cls = 'good'; code = 'CREATE TABLE sales.events (…) CLUSTER BY (' + (fc === 'high' ? 'customer_id, event_date' : 'event_date') + ');'; }
      else { v = fc === 'high' ? '<b>Liquid clustering</b>. A high-cardinality column must never be a partition column, even at this size.' : 'At 100 TB and above you <i>may</i> partition by a low-cardinality column with ≥ 1 GB per value, but <b>verify liquid clustering first</b>; the two cannot be combined.'; cls = fc === 'high' ? 'good' : 'warn'; code = fc === 'high' ? 'CREATE TABLE sales.events (…) CLUSTER BY (customer_id, event_date);' : '-- first try:\nCREATE TABLE sales.events (…) CLUSTER BY (event_date, region);\n-- only if proven better:\nCREATE TABLE sales.events (…) PARTITIONED BY (event_month);'; }
      var rv = box.querySelector('#rv'); rv.className = 'verdict ' + cls; rv.innerHTML = v;
      box.querySelector('#rs').innerHTML = sql(code);
    }
    box.querySelector('#sz').oninput = upd;
    onSeg(box, 'fc', function (x) { fc = x; upd(); });
    upd();
  }

  SC.push({
    id: 'clustering', icon: '💧', title: 'Liquid clustering vs partitioning', sub: 'The same rows laid out five ways. Draw a query and count the files it opens. Incremental clustering and key changes.',
    thumb: '<div class="p1-th-ks"><i style="left:6%;top:8%;width:26%;height:38%"></i><i style="left:36%;top:8%;width:24%;height:30%"></i><i style="left:64%;top:10%;width:28%;height:40%"></i><i style="left:6%;top:52%;width:30%;height:38%"></i><i style="left:40%;top:44%;width:24%;height:46%"></i><i style="left:68%;top:56%;width:24%;height:34%"></i><u></u></div>',
    steps: [clusterSpace, function (el) {
      el.appendChild(h(title('What is a <em>Hilbert curve</em>?', 'Two keys, one sort order: the position of each row\'s cell on a Hilbert curve. Compare it with Z-order and a plain sort.')));
      var d = document.createElement('div'); el.appendChild(d); window.HilbertExplainer(d);
    }, clusterIncr, function (el) {
      el.appendChild(h(title('How OPTIMIZE decides where a new row <em>goes</em>', 'Inside one incremental run: which files are the input, how every row gets a position on the Hilbert curve, how the rows are cut into files, and why stable ZCubes are left alone.')));
      var d = document.createElement('div'); el.appendChild(d); window.LiquidDemo(d);
    }, clusterChoose, function (el, api) {
      ask(api, [{ id: 'p1-cl-part', q: 'A 300 GB table is queried by <span class="mono">customer_id</span> (2 million distinct values). A colleague proposes <span class="mono">PARTITIONED BY (customer_id)</span>. What do you suggest?',
        options: ['Good idea: partitions are the fastest way to prune', '<span class="mono">CLUSTER BY (customer_id)</span>: partitioning a high-cardinality column creates millions of tiny folders and files', 'ZORDER BY customer_id every hour', 'Partition by customer_id and also cluster by it'],
        correct: 1, why: 'Partitioning is for very large tables and low-cardinality columns. Liquid clustering handles high-cardinality keys, keeps files right-sized and clusters incrementally. And the two cannot be combined on one table.' },
      { id: 'p1-cl-alter', q: 'You run <span class="mono">ALTER TABLE events CLUSTER BY (region, order_date)</span> on a 50 TB liquid table. What happens to the existing data right away?',
        options: ['The whole table is rewritten immediately', 'Nothing is rewritten: new writes and future OPTIMIZE runs use the new keys; OPTIMIZE FULL reclusters the old data if you want it', 'The command fails until you drop the old keys', 'Old files are deleted'],
        correct: 1, why: 'Changing liquid clustering keys is a metadata change. Data written before keeps its layout until an OPTIMIZE FULL reclusters it.' }])(el);
    }]
  });

  // ════════════════════════════════════════════════════════════════ 5 ── three caches
  var QTXT = { A: 'SELECT country, SUM(amount) FROM orders GROUP BY country', B: 'SELECT product, COUNT(*) FROM orders GROUP BY product' };
  function cachePath(el) {
    var box = h(title('Where does the answer <em>come from</em>?', 'A dashboard on a serverless SQL warehouse. Run queries and watch the request: the result cache first, then the compute, which reads Parquet files from local SSD (disk cache) or from cloud storage.') +
      '<div class="ctrls"><button class="btn acc" data-a="A">▶ Q1: revenue by country</button><button class="btn acc" data-a="B">▶ Q2: orders by product</button>' +
      '<button class="btn" data-a="new">✍️ new data lands in orders</button><button class="btn" data-a="restart">⏹ restart the warehouse</button>' + tog('nr', '<span class="mono">SET use_cached_result = false</span>', false) + '</div>' +
      '<div class="p1-cp" id="cp"><div class="p1-cn u" id="nu"><b>🧑 Dashboard</b><small>sends SQL text</small></div><span class="p1-ca">→</span>' +
      '<div class="p1-cn rc" id="nrc"><b>📦 Result cache</b><small>whole results, keyed by the exact query text</small><div class="p1-slots" id="rcs"></div></div><span class="p1-ca">→</span>' +
      '<div class="p1-cn cpu" id="ncp"><b>⚙️ Warehouse compute</b><small>scan, join, aggregate</small><div class="p1-cst" id="cst">idle</div></div><span class="p1-ca">⇄</span>' +
      '<div class="p1-cn dc" id="ndc"><b>💽 Disk cache</b><small>local SSD copies of Parquet files</small><div class="p1-slots" id="dcs"></div></div><span class="p1-ca">⇄</span>' +
      '<div class="p1-cn os" id="nos"><b>☁️ Cloud storage</b><small>the table\'s files (S3 / ADLS / GCS)</small><div class="p1-slots" id="oss"></div></div></div>' +
      '<div class="p1-narr" id="nar"></div><div class="pf-small mt">what <span class="mono">system.query.history</span> would show</div><div id="hist"></div>');
    el.appendChild(box);
    var cp = box.querySelector('#cp'), files = ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'], disk = {}, rc = {}, ver = 1, hist = [], busy = false;
    function slots() {
      box.querySelector('#rcs').innerHTML = ['A', 'B'].map(function (k) { return rc[k] ? '<span class="' + (rc[k] === ver ? 'ok' : 'stale') + '">' + (k === 'A' ? 'Q1' : 'Q2') + (rc[k] === ver ? '' : ' ✗') + '</span>' : ''; }).join('') || '<em>empty</em>';
      box.querySelector('#dcs').innerHTML = files.filter(function (f) { return disk[f]; }).map(function (f) { return '<span class="ok">' + f + '</span>'; }).join('') || '<em>empty</em>';
      box.querySelector('#oss').innerHTML = files.map(function (f) { return '<span>' + f + '</span>'; }).join('');
      var rows = hist.slice(-6).reverse().map(function (x) { return [x.q, fmt(x.ms), x.frc ? '<b class="p1-t">true</b>' : 'false', x.io, x.rb]; });
      box.querySelector('#hist').innerHTML = tbl(['query', 'total_duration_ms', 'from_result_cache', 'read_io_cache_percent', 'read_bytes'], rows.length ? rows : [['–', '', '', '', '']]);
    }
    function say(t) { box.querySelector('#nar').innerHTML = t; }
    function flash(node, cls) { node.classList.remove('hit', 'miss'); node.getBoundingClientRect(); node.classList.add(cls); }
    function run(k) {
      if (busy) return; busy = true;
      var nu = box.querySelector('#nu'), nrc = box.querySelector('#nrc'), ncp = box.querySelector('#ncp'), ndc = box.querySelector('#ndc'), nos = box.querySelector('#nos'), cst = box.querySelector('#cst');
      var off = box.querySelector('#nr').checked, name = k === 'A' ? 'Q1' : 'Q2';
      fly(cp, nu, nrc, '❓ ' + name, 'q', 550).then(function () {
        if (!alive(box)) return;
        if (!off && rc[k] === ver) {
          flash(nrc, 'hit');
          return fly(cp, nrc, nu, '📊', 'res', 500).then(function () {
            hist.push({ q: name, ms: 140, frc: true, io: '–', rb: '0' }); slots();
            say('📦 <b>Result cache hit.</b> Same text, same table version: the stored result came back without running anything. No query profile exists for this run. ' + (rc.remote ? '' : ''));
            busy = false;
          });
        }
        flash(nrc, 'miss');
        say(off ? 'Result cache bypassed by the session setting: the query really runs.' : rc[k] ? '📦 Miss: the table changed since this result was stored, so the cached result is invalid.' : '📦 Miss: this text has not been run yet.');
        return fly(cp, nrc, ncp, '❓ ' + name, 'q', 450).then(function () {
          if (!alive(box)) return;
          cst.textContent = 'reading files…';
          var warm = 0, total = 0;
          return Promise.all(files.map(function (f, i) {
            return P.wait(i * 160).then(function () {
              if (disk[f]) { warm++; total += 150; return fly(cp, ndc, ncp, '▤ ' + f, 'fast', 380); }
              total += 1200;
              return fly(cp, nos, ndc, '▤ ' + f, 'slow', 1300).then(function () { disk[f] = true; slots(); return fly(cp, ndc, ncp, '▤ ' + f, 'fast', 380); });
            });
          })).then(function () {
            if (!alive(box)) return;
            cst.textContent = 'aggregating…';
            return P.wait(500).then(function () {
              cst.textContent = 'idle';
              if (!off) rc[k] = ver;
              slots();
              return fly(cp, ncp, nu, '📊', 'res', 650).then(function () {
                var ms = 400 + total / 3 + 600, pct = Math.round(warm / files.length * 100);
                hist.push({ q: name, ms: ms, frc: false, io: pct + '%', rb: (files.length * 41) + ' MB' }); slots();
                say((pct === 100 ? '💽 Every file came from the <b>disk cache</b> on local SSD: fast, but the query still ran.' : pct ? '💽 ' + warm + ' files from local SSD, the rest from cloud storage (and now cached).' : '☁️ <b>Cold run</b>: every file came from cloud storage, and a copy was kept on local SSD.') +
                  (off ? '' : ' The result is now in the result cache.'));
                busy = false;
              });
            });
          });
        });
      });
    }
    box.querySelectorAll('[data-a]').forEach(function (b) {
      b.onclick = function () {
        var a = b.dataset.a;
        if (a === 'A' || a === 'B') return run(a);
        if (busy) return;
        if (a === 'new') { ver++; files.push('f' + (files.length + 1)); slots(); say('✍️ A new commit added <b>' + files[files.length - 1] + '</b>. Stored results for this table are now invalid. The disk cache stays valid: Parquet files never change, so a cached copy can never be stale; the new file is simply not cached yet.'); }
        if (a === 'restart') { disk = {}; slots(); say('⏹ Restart: the local SSDs are gone, so the disk cache is empty. The local result cache (in warehouse memory) is gone too, but the <b>remote result cache</b> of serverless warehouses is shared across the workspace and survives restarts for about 24 hours.'); }
      };
    });
    box.querySelector('#nr').onchange = function (e) { say(e.target.checked ? 'Result cache off for this session (a SQL warehouse setting): use this when you benchmark.' : 'Result cache back on.'); };
    slots(); say('Run Q1 twice. Then Q2. Then add data, restart, and try the setting.');
  }

  var CGAME = [
    ['A dashboard tile returns in 120 ms. <span class="mono">from_result_cache = true</span>.', 'rc', 'The whole result was reused: nothing ran.'],
    ['A different query on the same table runs right after. <span class="mono">read_io_cache_percent = 100</span>.', 'dc', 'The files were already on local SSD from the previous query. The query still ran.'],
    ['Classic cluster: <span class="mono">df.cache()</span>, then three actions; the Spark UI Storage tab lists the DataFrame.', 'sc', 'That is the Spark cache: blocks in executor memory, managed by you.'],
    ['First query after the warehouse started. <span class="mono">read_io_cache_percent = 0</span>, <span class="mono">from_result_cache = false</span>.', 'no', 'A cold run: everything came from cloud storage.']
  ];
  function cacheThree(el) {
    var box = h(title('Three caches, <em>side by side</em>') +
      tbl(['', '💽 Disk cache', '📦 Result cache', '🧠 Spark cache'], [
        ['stores', 'copies of remote Parquet <b>files</b> (data)', 'whole query <b>results</b>', 'DataFrame blocks you chose'],
        ['where', 'local SSD of the workers', 'local: warehouse memory · remote: serverless warehouses, shared in the workspace, ~24 h', 'executor memory (and disk)'],
        ['on by', 'automatic on SQL warehouses, serverless and SSD-backed instance types', 'automatic on SQL warehouses', 'you: <span class="mono">.cache()</span>, <span class="mono">.persist()</span>, <span class="mono">CACHE TABLE</span>'],
        ['stale?', 'never: files are immutable; it notices changed files', 'keyed by exact text; invalid once a table changes', 'not refreshed when the data changes; lost when a worker goes'],
        ['serverless', '✅ automatic', '✅ on SQL warehouses (not on serverless notebooks)', '❌ <span class="mono">.cache()</span> is a no-op; <span class="mono">CACHE TABLE</span> raises an error']
      ]) + '<h4 class="p1-h4 mt">Which cache answered?</h4><div class="p1-cg" id="cg"></div>');
    el.appendChild(box);
    box.querySelector('#cg').innerHTML = CGAME.map(function (c, i) {
      return '<div class="p1-cgc" data-i="' + i + '"><p>' + c[0] + '</p><div>' + [['rc', '📦 result'], ['dc', '💽 disk'], ['sc', '🧠 Spark'], ['no', '❄️ none']].map(function (o) { return '<button data-v="' + o[0] + '">' + o[1] + '</button>'; }).join('') + '</div><small></small></div>';
    }).join('');
    box.querySelectorAll('.p1-cgc').forEach(function (c) {
      c.querySelectorAll('button').forEach(function (b) {
        b.onclick = function () {
          var g = CGAME[+c.dataset.i], ok = b.dataset.v === g[1];
          c.querySelectorAll('button').forEach(function (x) { x.classList.toggle('right', x.dataset.v === g[1]); x.classList.toggle('wrong', x === b && !ok); });
          c.querySelector('small').innerHTML = (ok ? '✓ ' : '✗ ') + g[2];
        };
      });
    });
  }

  function cacheBench(el) {
    var box = h(title('When the cache <em>lies</em> to your benchmark', 'You tuned a query and run it five times. What number do you report? Run both ways.') +
      '<div class="ctrls"><button class="btn" id="b1">▶ naive: just run it 5 times</button><button class="btn acc" id="b2">▶ honest: result cache off, median of warm runs</button></div>' +
      '<div class="p1-bench" id="bc"></div><div class="verdict" id="bv">Press a button.</div>' +
      '<div class="cols mt"><div>' + sql("-- on a SQL warehouse, for this session\nSET use_cached_result = false;\n\n-- or make each run's text unique (the cache keys on exact text)\nSELECT /* run 3f1c */ country, SUM(amount) FROM orders GROUP BY country;") + '</div><div>' +
      sql("SELECT statement_id, total_duration_ms, total_task_duration_ms,\n       read_bytes, from_result_cache, read_io_cache_percent\nFROM system.query.history\nWHERE executed_by = current_user()\nORDER BY start_time DESC\nLIMIT 10;") + '</div></div>');
    el.appendChild(box);
    var anim = null;
    function play(vals, tags, verdict, cls) {
      if (anim) anim.stop();
      var bc = box.querySelector('#bc'), max = 7;
      bc.innerHTML = vals.map(function (v, i) { return '<div class="p1-bb"><div class="p1-bbar"><i style="height:0"></i></div><b>–</b><small>run ' + (i + 1) + '</small><em></em></div>'; }).join('');
      box.querySelector('#bv').className = 'verdict'; box.querySelector('#bv').textContent = 'running…';
      var frames2 = vals.map(function (v, i) {
        return [i ? 700 : 200, function () {
          var b = bc.querySelectorAll('.p1-bb')[i];
          b.querySelector('i').style.height = Math.max(2, v / max * 100) + '%'; b.querySelector('i').className = tags[i];
          b.querySelector('b').textContent = v + ' s'; b.querySelector('em').textContent = { cold: '☁️ cold', rc: '📦 result cache', dc: '💽 disk cache' }[tags[i]];
        }];
      });
      frames2.push([800, function () { var v = box.querySelector('#bv'); v.className = 'verdict ' + cls; v.innerHTML = verdict; }]);
      anim = P.timeline(box, frames2);
    }
    box.querySelector('#b1').onclick = function () {
      play([6.8, 0.15, 0.14, 0.16, 0.15], ['cold', 'rc', 'rc', 'rc', 'rc'], '❌ "0.14 s, 48× faster!" Runs 2–5 never executed: the result cache answered. You measured the cache, not your change. Check <span class="mono">from_result_cache</span>.', 'bad');
    };
    box.querySelector('#b2').onclick = function () {
      play([6.8, 2.2, 2.1, 2.3, 2.0], ['cold', 'dc', 'dc', 'dc', 'dc'], '✅ Report the <b>median of the warm runs: 2.15 s</b>, and say the disk cache was warm (or report the cold run separately). Compare <span class="mono">total_task_duration_ms</span> and <span class="mono">read_bytes</span> between versions too: those do not depend on the cache.', 'good');
    };
  }

  SC.push({
    id: 'caching', icon: '🧊', title: 'Three caches', sub: 'Disk cache, result cache and Spark cache. Follow a request; see when a cache helps and when it fools your benchmark.',
    thumb: '<div class="th-row"><span>📦 result</span><i>→</i><span>💽 disk</span><i>→</i><span>☁️ storage</span></div>',
    steps: [cachePath, cacheThree, cacheBench, function (el, api) {
      ask(api, [{ id: 'p1-cache-fast', q: 'After your rewrite, the second run took 0.2 s instead of 9 s. In <span class="mono">system.query.history</span> that run has <span class="mono">from_result_cache = true</span>. What did you prove?',
        options: ['The rewrite made the query 45× faster', 'Nothing about the rewrite: the result cache returned a stored result without running the query', 'The disk cache is working', 'Photon was used'],
        correct: 1, why: 'A result-cache hit skips execution entirely (it does not even have a query profile). Benchmark with the result cache off, and compare task time and bytes read.' },
      { id: 'p1-cache-sl', q: 'On a serverless notebook you add <span class="mono">df.cache()</span> before three actions on the same DataFrame. What happens?',
        options: ['The DataFrame is pinned in memory and the actions get faster', 'No benefit: on serverless .cache() does nothing (CACHE TABLE raises an error); the disk cache already makes repeated scans local', 'The notebook fails at once', 'The result cache stores it'],
        correct: 1, why: 'Manual Spark caching is retired on serverless. Files read once are copied to local SSD automatically, so a rescan is already fast. For an expensive intermediate result that many jobs reuse, write it to a table.' }])(el);
    }]
  });

  // ════════════════════════════════════════════════════════════════ 6 ── reading the query profile
  var PMET = [
    ['Wall-clock duration', 7196, function (v) { return Math.floor(v / 1000) + ' s ' + Math.round(v % 1000) + ' ms'; }, 'What the user waited: scheduling, optimization and execution.'],
    ['Tasks total time', 87000, function (v) { return (v / 60000).toFixed(2) + ' min'; }, 'The sum of every task\'s time across all cores. 87 s ÷ 7.2 s ≈ 12, so about twelve cores worked in parallel. When it is close to the wall-clock, the work went through very few tasks or the driver. On serverless, cost follows this number.'],
    ['Tasks time in Photon', 90, function (v) { return Math.round(v) + '%'; }, 'Share of task time spent in Photon. A low value (say 5%) means an operator left Photon, typically a Python UDF.'],
    ['Rows read', 75015615, function (v) { return fmt(v); }, 'Rows that came out of the scans.'],
    ['Bytes read', 367.35, function (v) { return v.toFixed(2) + ' MB · 0% pruned'; }, 'The funnel badge next to it is the share <b>pruned</b>. 0% on a filtered query means statistics could not skip anything.'],
    ['Files read', 96, function (v) { return Math.round(v) + ' · 0 pruned'; }, 'Every file was opened. Compare with Files pruned after you cluster or fix the filter.'],
    ['Bytes read from cache', 72, function (v) { return Math.round(v) + '%'; }, 'Bytes served from the <b>disk cache</b> on local SSD. This is not the result cache.'],
    ['Bytes spilled to disk', 0, function () { return '0'; }, 'Data that overflowed memory to disk during shuffles, sorts or joins. Above 0 → look for a DATA_SPILL insight.']
  ];
  function profDetails(el) {
    var box = h(title('The <em>details</em> panel', 'Open a query in Query History (or click <b>See performance</b> under a notebook cell) and this is the first thing you see. Click a metric.') +
      '<div class="cols" style="grid-template-columns:1.1fr 1fr"><div class="p1-qp" id="qp"></div><div><div class="p1-narr" id="ex">Click a metric on the left.</div><div class="p1-ratio" id="ra"></div></div></div>' +
      '<div class="callout sk thin">' + list(['The <b>graph</b> is the physical plan, read <b>bottom to top</b>: scans at the bottom, the result at the top. Edges carry row counts.', '<b>Top operators</b> ranks operators by time; you can colour the graph by time, rows or memory.',
        '<b>Performance Insights</b> name common problems (DATA_SKEW, DATA_SPILL, EXPLODING_JOIN, COVERAGE_PHOTON) and an <b>Optimize</b> button asks the assistant for a rewrite.']) + '</div>');
    el.appendChild(box);
    box.querySelector('#qp').innerHTML = '<div class="p1-qph">Query profile · <span class="mono">_bad_rows = _bad_df.count()</span></div>' + PMET.map(function (m, i) { return '<div class="p1-qm" data-i="' + i + '"><span>' + m[0] + '</span><b>0</b></div>'; }).join('');
    tween(box, 1400, function (k) { box.querySelectorAll('.p1-qm').forEach(function (r, i) { r.querySelector('b').textContent = PMET[i][2](PMET[i][1] * k); }); });
    box.querySelectorAll('.p1-qm').forEach(function (r) { r.onclick = function () { box.querySelectorAll('.p1-qm').forEach(function (x) { x.classList.toggle('on', x === r); }); var m = PMET[+r.dataset.i]; box.querySelector('#ex').innerHTML = '<b>' + m[0] + '</b>: ' + m[3]; }; });
    box.querySelector('#ra').innerHTML = '<div class="pf-small">task time vs wall-clock: each square ≈ one busy core</div><div class="p1-cores2">' + Array.apply(null, Array(12)).map(function (_, i) { return '<i style="animation-delay:' + (i * 90) + 'ms"></i>'; }).join('') + '</div>';
  }

  var PSCEN = {
    scan: { name: '🐌 The report that reads everything', ans: 'n1', fix: 'The <b>Scan</b> is 72% of the time and pruned 0% of 730 files. The table is partitioned by <span class="mono">event_date</span> but the report filters <span class="mono">account_key</span>, and every daily file contains every account. Fix: <span class="mono">CLUSTER BY (account_key)</span> and OPTIMIZE; files read drop to a handful.',
      nodes: [['n1', 'Scan main.sales.events', 0, 0, 72, 75e6, 0.4, 1, ['files read: 730', 'files pruned: 0 (0%)', 'bytes read: 184 MB', 'partition filters: none']], ['n2', 'Filter account_key = \'A-1042\'', 0, 1, 9, 1204, 0.1, 1, ['rows in: 75 M', 'rows out: 1,204']],
        ['n3', 'Grouping Aggregate', 0, 2, 4, 31, 0.1, 1, []], ['n4', 'Shuffle', 0, 3, 3, 31, 0.2, 1, ['shuffle bytes: 4 KB']], ['n5', 'Grouping Aggregate', 0, 4, 2, 31, 0.1, 1, []], ['n6', 'Result', 0, 5, 0, 31, 0, 1, []]],
      edges: [['n1', 'n2'], ['n2', 'n3'], ['n3', 'n4'], ['n4', 'n5'], ['n5', 'n6']] },
    shuf: { name: '🔀 The four-table join', ans: 'n8', fix: 'Shuffles take about half the time, and the hottest single operator is the <b>Shuffle of 30 M joined rows by product_idx</b>. Fixes: let the small dimensions (<span class="mono">products</span>, <span class="mono">customers</span>) be broadcast so the big side is not shuffled again, select only the columns you need before the joins, filter early. See the Shuffle and Join frames.',
      nodes: [['n1', 'Scan order_items', 0, 0, 7, 60e6, 0.6, 1, ['rows: 60 M']], ['n2', 'Scan orders', 1, 0, 3, 20e6, 0.3, 1, []], ['n3', 'Scan products', 2, 0, 0.5, 5e4, 0.01, 1, []], ['n4', 'Scan customers', 3, 0, 1, 2e6, 0.05, 1, []],
        ['n5', 'Shuffle', 0, 1, 12, 60e6, 5.5, 1, ['shuffle bytes: 7.9 GB']], ['n6', 'Shuffle', 1, 1, 6, 20e6, 2.1, 1, ['shuffle bytes: 2.4 GB']], ['n7', 'Inner Join', 0, 2, 8, 30.09e6, 1.2, 1, ['shuffled hash join']],
        ['n8', 'Shuffle (product_idx)', 0, 3, 27, 30.09e6, 5.53, 1, ['shuffle bytes: 11.2 GB', 'time: 13.48 s']], ['n9', 'Shuffle', 2, 3, 1, 5e4, 0.02, 1, []], ['n10', 'Inner Join', 1, 4, 7, 12.88e6, 0.9, 1, []],
        ['n11', 'Shuffle', 3, 3, 3, 2e6, 0.4, 1, []], ['n12', 'Inner Join', 2, 5, 5, 4e6, 0.5, 1, []], ['n13', 'Grouping Aggregate', 2, 6, 19, 25, 0.3, 1, ['time: 10.15 s']], ['n14', 'Result', 2, 7, 0.5, 1, 0, 1, []]],
      edges: [['n1', 'n5'], ['n2', 'n6'], ['n5', 'n7'], ['n6', 'n7'], ['n7', 'n8'], ['n3', 'n9'], ['n8', 'n10'], ['n9', 'n10'], ['n4', 'n11'], ['n10', 'n12'], ['n11', 'n12'], ['n12', 'n13'], ['n13', 'n14']] },
    udf: { name: '🐍 The Python UDF', ans: 'n3', fix: '<b>Arrow Eval Python</b> is 94.7% of the task time and runs outside Photon (Tasks time in Photon: 5%). Rows are serialized to a Python worker and back. Fix: express the logic with built-in SQL functions (for example <span class="mono">CASE WHEN</span>) so it stays in Photon. See the UDF frame.',
      nodes: [['n1', 'Scan main.fin.settlements', 0, 0, 2.1, 12e6, 0.3, 1, []], ['n2', 'Arrow Batch Source', 0, 1, 0.4, 12e6, 0.2, 0, []], ['n3', 'Arrow Eval Python', 0, 2, 94.7, 12e6, 1.1, 0, ['output: region, amount, pythonUDF0', 'time: 11.92 min']],
        ['n4', 'Arrow Conversion', 0, 3, 0.2, 12e6, 0.2, 0, []], ['n5', 'Grouping Aggregate', 0, 4, 2.1, 4, 0.1, 1, []], ['n6', 'Result', 0, 5, 0.5, 4, 0, 1, []]],
      edges: [['n1', 'n2'], ['n2', 'n3'], ['n3', 'n4'], ['n4', 'n5'], ['n5', 'n6']] }
  };
  function profFind(el) {
    var box = h(title('Find the <em>bottleneck</em>', 'Three real-looking profiles. Read the graph (bottom to top), colour it, click an operator to open its details, then press 🎯 on the one you would fix first.') +
      '<div class="tabs" id="sc">' + Object.keys(PSCEN).map(function (k, i) { return '<button data-k="' + k + '"' + (i ? '' : ' class="on"') + '>' + PSCEN[k].name + '</button>'; }).join('') + '</div>' +
      '<div class="ctrls"><span class="pf-small">colour by</span>' + seg('cm', [['time', '⏱ time'], ['rows', '≡ rows'], ['mem', '🧠 memory']], 'time') + '<span class="pf-small"><i class="p1-key ph"></i> Photon <i class="p1-key np"></i> not Photon</span></div>' +
      '<div class="p1-pf"><div class="p1-pg" id="pg"></div><div><div class="p1-top" id="tp"></div><div class="p1-nd" id="nd"><span class="pf-small">Click an operator.</span></div></div></div><div class="verdict" id="vd" style="display:none"></div>');
    el.appendChild(box);
    var sc = 'scan', cm = 'time', sel = null;
    function metric(n) { return cm === 'time' ? n[4] : cm === 'rows' ? Math.log10(1 + n[5]) : n[6]; }
    function heat(n) { var mx = Math.max.apply(null, PSCEN[sc].nodes.map(metric)) || 1, v = Math.max(0, Math.min(1, metric(n) / mx)); return 'rgba(209,104,46,' + (0.05 + v * 0.85).toFixed(2) + ')'; }
    function draw() {
      var S2 = PSCEN[sc], maxR = Math.max.apply(null, S2.nodes.map(function (n) { return n[3]; })), maxC = Math.max.apply(null, S2.nodes.map(function (n) { return n[2]; }));
      var NW = 168, NH = 50, GX = 186, GY = 70, W = (maxC + 1) * GX + 20, H = (maxR + 1) * GY + 20, pos = {};
      S2.nodes.forEach(function (n) { pos[n[0]] = { x: 10 + n[2] * GX, y: 10 + (maxR - n[3]) * GY }; });
      var edges = S2.edges.map(function (e) {
        var a = pos[e[0]], b = pos[e[1]], rows = S2.nodes.filter(function (n) { return n[0] === e[0]; })[0][5];
        return '<path class="pe" d="M' + (a.x + NW / 2) + ' ' + a.y + ' C ' + (a.x + NW / 2) + ' ' + (a.y - 30) + ', ' + (b.x + NW / 2) + ' ' + (b.y + NH + 30) + ', ' + (b.x + NW / 2) + ' ' + (b.y + NH) + '" style="stroke-width:' + (1 + Math.log10(1 + rows) * 0.8).toFixed(1) + '"/>' +
          '<text class="pel" x="' + (a.x + NW / 2 + 6) + '" y="' + (a.y - 5) + '">' + (rows >= 1e6 ? (rows / 1e6).toFixed(rows >= 1e7 ? 0 : 2) + ' M' : fmt(rows)) + '</text>';
      }).join('');
      var nodes = S2.nodes.map(function (n) {
        var p = pos[n[0]];
        return '<g class="pnode' + (n[7] ? ' ph' : ' np') + (sel === n[0] ? ' sel' : '') + '" data-id="' + n[0] + '"><rect x="' + p.x + '" y="' + p.y + '" width="' + NW + '" height="' + NH + '" rx="9" style="fill:' + heat(n) + '"/>' +
          '<text x="' + (p.x + 8) + '" y="' + (p.y + 20) + '" class="pn1">' + esc(n[1].length > 24 ? n[1].slice(0, 23) + '…' : n[1]) + '</text><text x="' + (p.x + 8) + '" y="' + (p.y + 38) + '" class="pn2">' + n[4] + '% time · ' + (n[5] >= 1e6 ? (n[5] / 1e6).toFixed(1) + ' M' : fmt(n[5])) + ' rows</text></g>';
      }).join('');
      box.querySelector('#pg').innerHTML = '<svg viewBox="0 0 ' + W + ' ' + H + '" style="max-height:520px">' + edges + nodes + '</svg>';
      box.querySelectorAll('#pg .pnode').forEach(function (g) { g.onclick = function () { sel = g.dataset.id; draw(); detail(); }; });
      var top = S2.nodes.slice().sort(function (a, b) { return b[4] - a[4]; }).slice(0, 5);
      box.querySelector('#tp').innerHTML = '<div class="pf-small">Top operators</div>' + top.map(function (n) { return '<div class="p1-tr"><span>' + esc(n[1]) + '</span><div><i style="width:0" data-w="' + n[4] + '"></i></div><b>' + n[4] + '%</b></div>'; }).join('');
      requestAnimationFrame(function () { box.querySelectorAll('.p1-tr i').forEach(function (i) { i.style.width = i.dataset.w + '%'; }); });
    }
    function detail() {
      var n = PSCEN[sc].nodes.filter(function (x) { return x[0] === sel; })[0];
      box.querySelector('#nd').innerHTML = '<b>' + esc(n[1]) + '</b> <span class="p1-eng ' + (n[7] ? 'ph' : 'np') + '">' + (n[7] ? 'Photon' : 'not Photon') + '</span>' +
        list(['time: ' + n[4] + '% of task time', 'rows out: ' + fmt(n[5]), 'peak memory: ' + n[6] + ' GB'].concat(n[8])) + '<button class="btn acc" id="bn">🎯 This is the bottleneck</button>';
      box.querySelector('#bn').onclick = function () {
        var ok = sel === PSCEN[sc].ans, v = box.querySelector('#vd');
        v.style.display = ''; v.className = 'verdict ' + (ok ? 'good' : 'warn');
        v.innerHTML = ok ? '✅ ' + PSCEN[sc].fix : '🤔 Not the biggest problem. Look at <b>Top operators</b>, then the details of the hottest one: what is unusual about it?';
      };
    }
    box.querySelectorAll('#sc button').forEach(function (b) { b.onclick = function () { box.querySelectorAll('#sc button').forEach(function (x) { x.classList.toggle('on', x === b); }); sc = b.dataset.k; sel = null; box.querySelector('#vd').style.display = 'none'; box.querySelector('#nd').innerHTML = '<span class="pf-small">Click an operator.</span>'; draw(); }; });
    onSeg(box, 'cm', function (v) { cm = v; draw(); });
    draw();
  }

  var QH = [
    ['Monthly revenue report', 41200, 912000, 18.2, 730, 0, 0, 1.1, 'Statistics not used'],
    ['Dashboard tile (cached)', 140, 0, 0, 0, 0, 0, 0, 'from_result_cache'],
    ['Customer 360 join', 95400, 4210000, 64, 2100, 1800, 12.4, 88, 'DATA_SPILL · EXPLODING_JOIN'],
    ['Settlement tiering (UDF)', 70300, 2860000, 3.1, 96, 40, 0, 0.4, 'COVERAGE_PHOTON'],
    ['Region rollup', 38100, 640000, 9.8, 300, 220, 0, 21, 'DATA_SKEW'],
    ['Ad-hoc lookup', 2100, 18000, 0.21, 512, 509, 0, 0, '']
  ];
  var QHC = [['total_duration_ms', 1], ['total_task_duration_ms', 2], ['read_bytes', 3], ['pruned_files / read_files', 9], ['spilled_local_bytes', 6], ['shuffle_read_bytes', 7]];
  function profHistory(el) {
    var box = h(title('Across the workspace: <em>system.query.history</em>', 'One profile explains one query. To find which queries to fix first, rank them all. Click a column to sort.') +
      '<div id="qt"></div>' + sql("SELECT statement_id, executed_by, total_duration_ms, total_task_duration_ms,\n       read_bytes, read_files, pruned_files, spilled_local_bytes, shuffle_read_bytes\nFROM system.query.history\nWHERE start_time >= current_timestamp() - INTERVAL 1 DAY\nORDER BY total_task_duration_ms DESC   -- the cost signal\nLIMIT 20;") +
      '<p class="pf-small">Data lands within minutes. <span class="mono">execution_duration_ms</span> excludes compilation; a large gap between it and <span class="mono">total_duration_ms</span> means planning was slow.</p>');
    el.appendChild(box);
    var key = 2;
    function val(r, k) { return k === 9 ? (r[4] ? r[5] / r[4] : 1) : r[k]; }
    function draw(anim) {
      var old = {};
      box.querySelectorAll('#qt tr[data-q]').forEach(function (t) { old[t.dataset.q] = t.getBoundingClientRect().top; });
      var rows = QH.slice().sort(function (a, b) { return key === 9 ? val(a, key) - val(b, key) : val(b, key) - val(a, key); });
      box.querySelector('#qt').innerHTML = '<div class="wrapx"><table class="dt2 mini p1-qh"><tr><th>query</th>' + QHC.map(function (c) { return '<th data-k="' + c[1] + '" class="' + (c[1] === key ? 'on' : '') + '">' + c[0] + (c[1] === key ? (key === 9 ? ' ▲' : ' ▼') : '') + '</th>'; }).join('') + '<th>insight</th></tr>' +
        rows.map(function (r) {
          return '<tr data-q="' + esc(r[0]) + '"><td>' + r[0] + '</td><td>' + fmt(r[1]) + '</td><td>' + fmt(r[2]) + '</td><td>' + (r[3] ? r[3] + ' GB' : '0') + '</td><td>' + (r[4] ? r[5] + ' / ' + r[4] + (r[5] === 0 ? ' ⚠' : '') : '–') + '</td><td>' + (r[6] ? r[6] + ' GB' : '0') + '</td><td>' + (r[7] ? r[7] + ' GB' : '0') + '</td><td>' + (r[8] ? '<span class="p1-ins">' + r[8] + '</span>' : '') + '</td></tr>';
        }).join('') + '</table></div>';
      box.querySelectorAll('#qt th[data-k]').forEach(function (th) { th.onclick = function () { key = +th.dataset.k; draw(true); }; });
      if (anim) box.querySelectorAll('#qt tr[data-q]').forEach(function (t) {
        var o = old[t.dataset.q]; if (o === undefined) return; var d = o - t.getBoundingClientRect().top; if (!d) return;
        t.style.transition = 'none'; t.style.transform = 'translateY(' + d + 'px)'; t.getBoundingClientRect(); t.style.transition = 'transform .6s cubic-bezier(.3,.7,.3,1)'; t.style.transform = '';
      });
    }
    draw(false);
  }

  SC.push({
    id: 'profile', icon: '🔍', title: 'Reading the query profile', sub: 'The details panel, the operator graph and system.query.history. Find the bottleneck in three profiles.',
    thumb: '<div class="p1-th-prof"><i style="width:72%"></i><i style="width:12%"></i><i style="width:6%"></i><i class="np" style="width:94%"></i></div>',
    steps: [profDetails, profFind, profHistory, function (el, api) {
      ask(api, [{ id: 'p1-prof-task', q: 'A query shows <b>wall-clock 6 s</b> and <b>tasks total time 2.5 min</b>. What does that tell you?',
        options: ['The profile is wrong: task time cannot exceed wall-clock', 'About 25 cores worked in parallel; on serverless you pay for the 2.5 minutes, not the 6 seconds', 'The query spilled to disk', 'The query was served from the result cache'],
        correct: 1, why: 'Task time is summed over all cores. Its ratio to the wall-clock is the effective parallelism, and it is the number that tracks cost.' },
      { id: 'p1-prof-photon', q: 'Tasks time in Photon is <b>5%</b> and the top operator is <span class="mono">Arrow Eval Python</span> at 94%. What do you try first?',
        options: ['A bigger warehouse', 'Rewrite the Python UDF with built-in SQL functions so the work stays in Photon', 'Partition the table', 'Turn off the disk cache'],
        correct: 1, why: 'The UDF moves every row to a Python worker and back, outside Photon. Built-in functions remove that hop; if Python is unavoidable, a vectorized (pandas/Arrow) UDF is the next best option.' }])(el);
    }]
  });

  // ════════════════════════════════════════════════════════════════ 7 ── from DBUs to dollars
  var USAGE = [
    ['nightly_orders_etl', 'JOBS_SERVERLESS', 42.0, 'growth'], ['bi_warehouse', 'SERVERLESS_SQL', 18.5, 'bi'], ['adhoc_backfill', 'JOBS_SERVERLESS', 9.2, null],
    ['churn_notebook', 'INTERACTIVE_SERVERLESS', 6.4, 'ds'], ['adhoc_warehouse', 'SERVERLESS_SQL', 11.0, null], ['ingest_pipeline', 'JOBS_SERVERLESS', 15.3, 'growth']
  ];
  var PRICE = { JOBS_SERVERLESS: 0.35, SERVERLESS_SQL: 0.70, INTERACTIVE_SERVERLESS: 0.95 };
  function costJoin(el) {
    var box = h(title('The <em>one join</em> that makes dollars', '<span class="mono">system.billing.usage</span> counts DBUs. <span class="mono">system.billing.list_prices</span> holds the price per DBU for each SKU. Join them and multiply. (SKU names shortened; prices are made-up examples.)') +
      '<div class="ctrls"><button class="btn acc" id="go">▶ JOIN and multiply</button><span class="pf-small">group by</span>' + seg('gb', [['w', 'workload'], ['t', "custom_tags['team']"]], 'w') + '</div>' +
      '<div class="p1-cj" id="cj"><div><div class="pf-small">system.billing.usage</div><div id="ut"></div></div><div><div class="pf-small">system.billing.list_prices <i>(price_end_time IS NULL)</i></div><div id="pt"></div><div class="p1-jar" id="jar"><b>$0.00</b><small>estimated list cost</small></div></div></div>' +
      '<div id="bars" class="p1-bars"></div>' +
      sql("SELECT COALESCE(u.usage_metadata.job_name, u.usage_metadata.notebook_path,\n                u.billing_origin_product)           AS workload,\n       SUM(u.usage_quantity)                     AS dbus,\n       SUM(u.usage_quantity * p.pricing.default) AS est_cost_usd\nFROM system.billing.usage u\nJOIN system.billing.list_prices p\n  ON u.sku_name = p.sku_name AND u.cloud = p.cloud\n AND p.price_end_time IS NULL                     -- the current price\nWHERE u.usage_date >= current_date() - INTERVAL 7 DAYS\nGROUP BY ALL\nORDER BY est_cost_usd DESC;") +
      '<p class="pf-small">List prices, not your negotiated rate. Billing rows arrive with a lag of an hour or two. For exact history, join on the price\'s start and end time instead of the current price.</p>');
    el.appendChild(box);
    var gb = 'w', costs = USAGE.map(function () { return null; }), busy = false;
    function draw() {
      box.querySelector('#ut').innerHTML = '<div class="wrapx"><table class="dt2 mini p1-ut"><tr><th>usage_metadata (job, warehouse…)</th><th>sku_name</th><th>usage_quantity</th><th>custom_tags</th><th>cost</th></tr>' + USAGE.map(function (u, i) {
        return '<tr data-i="' + i + '"><td>' + u[0] + '</td><td class="mono">' + u[1] + '</td><td>' + u[2].toFixed(1) + '</td><td>' + (u[3] ? '{team: ' + u[3] + '}' : '<i class="nul">{}</i>') + '</td><td class="c">' + (costs[i] === null ? '' : '$' + costs[i].toFixed(2)) + '</td></tr>';
      }).join('') + '</table></div>';
      box.querySelector('#pt').innerHTML = '<div class="wrapx"><table class="dt2 mini p1-pt"><tr><th>sku_name</th><th>pricing.default</th></tr>' + Object.keys(PRICE).map(function (k) { return '<tr data-k="' + k + '"><td class="mono">' + k + '</td><td>$' + PRICE[k].toFixed(2) + '</td></tr>'; }).join('') + '</table></div>';
      bars();
    }
    function bars() {
      var m = {}, order = [];
      USAGE.forEach(function (u, i) { if (costs[i] === null) return; var k = gb === 'w' ? u[0] : (u[3] || '(untagged)'); if (!(k in m)) { m[k] = 0; order.push(k); } m[k] += costs[i]; });
      order.sort(function (a, b) { return m[b] - m[a]; });
      var max = Math.max.apply(null, order.map(function (k) { return m[k]; }).concat([1]));
      box.querySelector('#bars').innerHTML = order.map(function (k) { return '<div class="p1-br' + (k === '(untagged)' ? ' un' : '') + '"><span>' + k + '</span><div><i style="width:' + (m[k] / max * 100) + '%"></i></div><b>$' + m[k].toFixed(2) + '</b></div>'; }).join('') +
        (gb === 't' && m['(untagged)'] ? '<p class="pf-small">⚠ The untagged row is real spend that no team owns. Next step: usage policies.</p>' : '');
    }
    box.querySelector('#go').onclick = function () {
      if (busy) return; busy = true; costs = USAGE.map(function () { return null; }); draw();
      var cj = box.querySelector('#cj'), tot = 0, i = 0;
      (function next() {
        if (!alive(box)) return;
        if (i >= USAGE.length) { busy = false; return; }
        var u = USAGE[i], row = box.querySelector('.p1-ut tr[data-i="' + i + '"]'), pr = box.querySelector('.p1-pt tr[data-k="' + u[1] + '"]');
        row.classList.add('hl'); pr.classList.add('hl');
        fly(cj, pr, row.querySelector('.c'), '× $' + PRICE[u[1]].toFixed(2), 'coin', 650).then(function () {
          if (!alive(box)) return;
          costs[i] = u[2] * PRICE[u[1]]; tot += costs[i];
          row.querySelector('.c').textContent = '$' + costs[i].toFixed(2);
          return fly(cj, row.querySelector('.c'), box.querySelector('#jar'), '🪙', 'coin', 500);
        }).then(function () {
          if (!alive(box)) return;
          box.querySelector('#jar b').textContent = '$' + tot.toFixed(2); box.querySelector('#jar').classList.remove('bump'); box.querySelector('#jar').getBoundingClientRect(); box.querySelector('#jar').classList.add('bump');
          row.classList.remove('hl'); pr.classList.remove('hl'); bars();
          i++; setTimeout(next, 150);
        });
      })();
    };
    onSeg(box, 'gb', function (v) { gb = v; bars(); });
    draw();
  }

  function costTags(el) {
    var box = h(title('Who pays? <em>Usage policies</em> and tags', 'Serverless has no cluster to tag. A <b>serverless usage policy</b> carries <span class="mono">custom_tags</span> and stamps them on the billing rows of the users it is assigned to. Move the day you assign it.') +
      '<div class="slider">policy assigned on <input type="range" id="pd" min="1" max="15" value="15"><b id="pdv"></b></div>' +
      '<div class="p1-days" id="dy"></div><div class="p1-kp" id="dk"></div>' +
      '<div class="cols mt"><div>' + list(['Tags land in <span class="mono">system.billing.usage.custom_tags</span>; <span class="mono">usage_policy_id</span> records which policy applied.', 'A policy tags <b>future</b> usage only. It does not tag classic compute.', '+Keep tag keys few and fixed (team, project, cost_center) so the rollups stay clean.']) + '</div>' +
      '<div>' + sql("SELECT COALESCE(custom_tags['team'], '(untagged)') AS team,\n       SUM(usage_quantity)                    AS dbus\nFROM system.billing.usage\nWHERE product_features.is_serverless\n  AND usage_date >= current_date() - INTERVAL 14 DAYS\nGROUP BY ALL;") + '</div></div>');
    el.appendChild(box);
    var r = rng(21), base = [];
    for (var d = 0; d < 14; d++) base.push({ g: 20 + r() * 10, b: 12 + r() * 6, s: 8 + r() * 8 });
    function upd() {
      var pd = +box.querySelector('#pd').value, un = 0, all = 0;
      box.querySelector('#pdv').textContent = pd > 14 ? 'never' : 'day ' + pd;
      box.querySelector('#dy').innerHTML = base.map(function (x, d) {
        var tagged = pd <= d + 1, share = tagged ? 0.06 : 0.55, tot = x.g + x.b + x.s, u = tot * share, k = (tot - u) / tot;
        un += u; all += tot;
        return '<div class="p1-day"><div class="p1-stk">' + '<i class="un" style="height:' + (u / 50 * 100) + '%"></i><i class="g" style="height:' + (x.g * k / 50 * 100) + '%"></i><i class="b" style="height:' + (x.b * k / 50 * 100) + '%"></i><i class="s" style="height:' + (x.s * k / 50 * 100) + '%"></i></div><small>' + (d + 1) + '</small></div>';
      }).join('') + '<div class="p1-dleg"><span><i class="g"></i>growth</span><span><i class="b"></i>bi</span><span><i class="s"></i>ds</span><span><i class="un"></i>(untagged)</span></div>';
      box.querySelector('#dk').innerHTML = ctr(Math.round(un / all * 100) + '%', 'untagged serverless spend (14 days)', un / all > 0.3 ? 'bad' : 'good') + ctr(Math.round(un) + ' DBU', 'nobody can be charged for');
    }
    box.querySelector('#pd').oninput = upd; upd();
  }

  var TT = [['scan', 'scan (read bytes)', 48], ['shuf', 'shuffle', 36], ['udf', 'Python UDF', 40], ['oth', 'everything else', 12]];
  function costLever(el) {
    var box = h(title('Task time is the <em>early warning</em>', 'Billing data lags an hour or two. <span class="mono">total_task_duration_ms</span> in <span class="mono">system.query.history</span> is there within minutes, and on serverless DBUs follow it. Pull the levers from this board.') +
      '<div class="p1-lv"><div class="slider">files skipped by pruning <input type="range" id="l1" min="0" max="95" value="0"><b id="l1v"></b></div>' +
      '<div class="slider">shuffle bytes cut (broadcast, fewer columns) <input type="range" id="l2" min="0" max="90" value="0"><b id="l2v"></b></div>' +
      '<div class="ctrls">' + tog('l3', 'replace the Python UDF with built-in functions', false) + '<span class="slider">runs per day <input type="range" id="l4" min="1" max="48" value="24" style="width:160px"><b id="l4v"></b></span></div></div>' +
      '<div class="p1-tt" id="tt"></div><div class="p1-kp" id="tk"></div>' +
      '<p class="pf-small">Illustrative model: one run costs $12 at the start, and cost scales with total task time, which is how serverless DBUs behave. Wall-clock assumes 32 cores. Real numbers come from your own query history and billing tables.</p>');
    el.appendChild(box);
    function upd() {
      var p = +box.querySelector('#l1').value / 100, s = +box.querySelector('#l2').value / 100, u = box.querySelector('#l3').checked, n = +box.querySelector('#l4').value;
      box.querySelector('#l1v').textContent = Math.round(p * 100) + '%'; box.querySelector('#l2v').textContent = Math.round(s * 100) + '%'; box.querySelector('#l4v').textContent = n;
      var v = { scan: 48 * (1 - p), shuf: 36 * (1 - s), udf: u ? 4 : 40, oth: 12 }, tot = v.scan + v.shuf + v.udf + v.oth, base = 136;
      box.querySelector('#tt').innerHTML = '<div class="p1-ttb">' + TT.map(function (t) { return '<i class="' + t[0] + '" style="width:' + (v[t[0]] / base * 100) + '%" title="' + t[1] + '">' + (v[t[0]] / base > 0.07 ? t[1] + ' ' + Math.round(v[t[0]]) + ' min' : '') + '</i>'; }).join('') + '</div>' +
        '<div class="p1-ttb ghost"><i style="width:100%">before: 136 task-minutes</i></div>';
      var run = 12 * tot / base;
      box.querySelector('#tk').innerHTML = ctr(fmt(tot * 60000), 'total_task_duration_ms per run', tot < 60 ? 'good' : tot < 110 ? 'warn' : 'bad') + ctr(dur(tot / 32 * 60000), 'wall-clock (≈)') + ctr('$' + run.toFixed(2), 'per run') + ctr('$' + fmt(run * n * 30), 'per month', tot < 60 ? 'good' : '') +
        ctr('−' + Math.round((1 - tot / base) * 100) + '%', 'vs. before', tot < base ? 'good' : '');
    }
    ['l1', 'l2', 'l4'].forEach(function (id) { box.querySelector('#' + id).oninput = upd; });
    box.querySelector('#l3').onchange = upd; upd();
  }

  SC.push({
    id: 'cost', icon: '💰', title: 'From DBUs to dollars', sub: 'usage × list_prices, tags from usage policies, and task time as the early warning. Pull the levers and watch the bill.',
    thumb: '<div class="th-row"><span>DBU</span><i>×</i><span>$ / DBU</span><i>=</i><span>💰</span></div>',
    steps: [costJoin, costTags, costLever, function (el, api) {
      ask(api, [{ id: 'p1-cost-join', q: 'How do you turn serverless usage into an estimated list-price cost?',
        options: ['Read the dollars column of system.billing.usage', 'Join system.billing.usage to system.billing.list_prices on sku_name (and cloud), then SUM(usage_quantity × pricing.default)', 'Multiply wall-clock time by the warehouse size', 'Use DESCRIBE DETAIL'],
        correct: 1, why: 'usage records DBUs, not dollars. list_prices holds the price per DBU per SKU over time. Everything else in cost reporting is what you GROUP BY: workload, user, or custom_tags.' },
      { id: 'p1-cost-proxy', q: 'You want to compare two versions of a serverless query <b>right now</b>; billing data has not landed. Which number do you compare?',
        options: ['Wall-clock duration of one run each', 'total_task_duration_ms from system.query.history', 'The number of files in the table', 'The cluster\'s autoscaling events'],
        correct: 1, why: 'Aggregated task time is available within minutes and tracks serverless DBUs. Wall-clock hides parallelism: 6 s of wall-clock can be 150 s of task time.' }])(el);
    }]
  });
})();
