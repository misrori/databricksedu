/* Lakeflow Jobs storyboard, part 1: shared helpers, the DAG builder and runner, compute, parameters. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc;
  var SC = window.JB_SCENES = [];

  // ---------------------------------------------------------------- shared helpers (also used by scenes2.js, scenes3.js)
  function seg(name, opts, cur) {
    return '<span class="jb-seg" data-seg="' + name + '">' + opts.map(function (o) {
      return '<button data-v="' + o[0] + '"' + (String(o[0]) === String(cur) ? ' class="jb-on"' : '') + '>' + o[1] + '</button>';
    }).join('') + '</span>';
  }
  function onSeg(box, name, fn) {
    box.querySelectorAll('[data-seg="' + name + '"] button').forEach(function (b) {
      b.onclick = function () {
        box.querySelectorAll('[data-seg="' + name + '"] button').forEach(function (x) { x.classList.toggle('jb-on', x === b); });
        fn(b.dataset.v);
      };
    });
  }
  // tiny highlighter for JSON, YAML and Python snippets
  function hl(src) {
    var s = esc(src);
    s = s.replace(/(#[^\n]*)/g, '<span class="c">$1</span>');
    s = s.replace(/("[^"\n]*")(\s*:)/g, '<span class="k">$1</span>$2');
    s = s.replace(/(:\s*)("[^"\n]*")/g, '$1<span class="s">$2</span>');
    s = s.replace(/^(\s*-?\s*)([a-z_]+)(:)/gm, '$1<span class="k">$2</span>$3');
    s = s.replace(/\b(true|false|null|\d+)\b(?![^<]*>)/g, '<span class="n">$1</span>');
    return '<pre class="jb-code">' + s + '</pre>';
  }
  var RUNIF = [['ALL_SUCCESS', 'All succeeded'], ['AT_LEAST_ONE_SUCCESS', 'At least one succeeded'], ['NONE_FAILED', 'None failed'],
    ['ALL_DONE', 'All done'], ['AT_LEAST_ONE_FAILED', 'At least one failed'], ['ALL_FAILED', 'All failed']];
  // ups: array of 'S' succeeded, 'F' failed, 'U' upstream failed, 'X' excluded/skipped -> 'run' | 'Upstream' | 'Excluded'
  function evalRunIf(mode, ups) {
    var n = ups.length, s = ups.filter(function (x) { return x === 'S'; }).length, f = ups.filter(function (x) { return x === 'F' || x === 'U'; }).length, ok;
    if (!n) return 'run';
    if (mode === 'ALL_SUCCESS') ok = s === n;
    else if (mode === 'AT_LEAST_ONE_SUCCESS') ok = s > 0;
    else if (mode === 'NONE_FAILED') ok = f === 0 && s > 0;
    else if (mode === 'ALL_DONE') ok = true;
    else if (mode === 'AT_LEAST_ONE_FAILED') ok = f > 0;
    else ok = f === n;
    if (ok) return 'run';
    if (f > 0 && (mode === 'ALL_SUCCESS' || mode === 'AT_LEAST_ONE_SUCCESS' || mode === 'NONE_FAILED')) return 'Upstream';
    return 'Excluded';
  }
  var LBL = { Pending: 'pending', Running: '● running', Succeeded: '✓ Succeeded', Failed: '✗ Failed', Upstream: 'Upstream failed', Excluded: 'Excluded (skipped)', Kept: '↺ kept, not re-run', TimedOut: '⏱ Timed out', Queued: 'queued' };
  var COL = { Succeeded: '#2f8a57', Failed: '#bf3b2f', Upstream: '#b0574b', Excluded: '#8f897c', Kept: '#2a6fb0', Running: '#7a5a00', TimedOut: '#8a3d8f', Pending: '#8f897c', Queued: '#8f897c' };
  function letter(s) { return s === 'Succeeded' || s === 'Kept' ? 'S' : s === 'Failed' || s === 'TimedOut' ? 'F' : s === 'Upstream' ? 'U' : s === 'Excluded' ? 'X' : null; }
  function hash(s) { var x = 7; for (var i = 0; i < s.length; i++) x = (x * 31 + s.charCodeAt(i)) % 9973; return x; }
  window.JB = { seg: seg, onSeg: onSeg, hl: hl, RUNIF: RUNIF, evalRunIf: evalRunIf, LBL: LBL, COL: COL, letter: letter, hash: hash };

  // ════════════════════════════════════════════════════════════════ 1 ── DAG builder, runner and repair
  var PRESETS = {
    nightly: [['ingest_orders', []], ['ingest_customers', []], ['silver_orders', ['ingest_orders', 'ingest_customers']], ['gold_revenue', ['silver_orders']],
      ['gold_by_region', ['silver_orders']], ['alert_on_failure', ['gold_revenue', 'gold_by_region'], 'AT_LEAST_ONE_FAILED']],
    sequence: [['bronze', []], ['silver', ['bronze']], ['gold', ['silver']]],
    fanout: [['ingest', []], ['report_emea', ['ingest']], ['report_na', ['ingest']], ['report_apac', ['ingest']]],
    funnel: [['load_web', []], ['load_shop', []], ['load_app', []], ['combine', ['load_web', 'load_shop', 'load_app']]]
  };
  SC.push({
    id: 'dag', icon: '🕸️', title: 'Build a DAG, run it, repair it', sub: 'Add tasks, draw dependencies (cycles are refused), plant a bug, run the job, then repair only what failed.',
    thumb: '<div class="jb-th"><span class="ok">ingest</span><i>→</i><span class="bad">silver</span><i>→</i><span class="x">gold</span></div>',
    steps: [
      function (el) {
        var box = h(title('Draw the graph, then <em>run it</em>', 'Click a task to edit it. Press 🔗, click the upstream task, then the downstream task. Plant a 🐞, run, fix it, repair.') +
          '<div class="jb-ctl"><span class="jb-lab">start from</span>' + seg('pre', [['nightly', 'nightly'], ['sequence', 'sequence'], ['fanout', 'fan-out'], ['funnel', 'funnel']], 'nightly') +
          '<input class="jb-in" id="dn" placeholder="new_task_key" size="14"><button class="btn" id="da">＋ task</button><button class="btn" id="dc">🔗 draw a dependency</button></div>' +
          '<div class="jb-g21"><div><div id="dsv"></div><div class="jb-hint" id="dh"></div>' +
          '<div class="jb-ctl"><button class="btn acc" id="dr">▶ Run now</button><button class="btn" id="dp" disabled>🩹 Repair run</button><span class="jb-kv">job run <b id="dres">–</b></span></div>' +
          '<div class="verdict" id="dv">Plant a bug (select a task, tick 🐞), then press ▶ Run now.</div></div>' +
          '<div><div class="jb-ctl">' + seg('tab', [['task', 'task'], ['json', 'JSON'], ['yaml', 'YAML'], ['hist', 'runs']], 'task') + '</div><div id="dside"></div></div></div>');
        el.appendChild(box);
        var $ = function (s) { return box.querySelector(s); };
        var tasks = [], st = {}, rem = {}, sel = null, connect = false, from = null, running = false, timer = null, hist = [], runNo = 0, repairNo = 0, tab = 'task', canRepair = false;
        function load(name) {
          tasks = PRESETS[name].map(function (p) { return { k: p[0], d: p[1].slice(), r: p[2] || 'ALL_SUCCESS', bug: false }; });
          if (name === 'nightly') tasks[2].bug = true;
          st = {}; hist = []; runNo = 0; sel = tasks[name === 'nightly' ? 2 : 0].k; canRepair = false; from = null; connect = false;
          $('#dres').textContent = '–'; say('Press ▶ Run now. ' + (name === 'nightly' ? 'silver_orders has a 🐞 planted.' : 'Plant a 🐞 first if you want a failure.'), '');
          draw();
        }
        function T(k) { return tasks.filter(function (t) { return t.k === k; })[0]; }
        function kids(k) { return tasks.filter(function (t) { return t.d.indexOf(k) >= 0; }).map(function (t) { return t.k; }); }
        function pathTo(a, b, seen) {               // a path a -> ... -> b following dependencies downstream
          if (a === b) return [a];
          seen = seen || {}; if (seen[a]) return null; seen[a] = 1;
          var ks = kids(a);
          for (var i = 0; i < ks.length; i++) { var p = pathTo(ks[i], b, seen); if (p) return [a].concat(p); }
          return null;
        }
        function desc(k, acc) { acc = acc || {}; kids(k).forEach(function (c) { if (!acc[c]) { acc[c] = 1; desc(c, acc); } }); return acc; }
        function depth(k, memo) { memo = memo || {}; if (k in memo) return memo[k]; var t = T(k); memo[k] = t.d.length ? 1 + Math.max.apply(null, t.d.map(function (d) { return depth(d, memo); })) : 0; return memo[k]; }
        function dur(t) { return 2 + hash(t.k) % 3; }
        function say(msg, cls) { var v = $('#dv'); v.className = 'verdict' + (cls ? ' ' + cls : ''); v.innerHTML = msg; }
        function hint(msg) { $('#dh').innerHTML = msg || ''; }

        function draw() {
          var memo = {}, cols = {}, W = 156, H = 54, GX = 44, GY = 16, pos = {};
          tasks.forEach(function (t) { var d = depth(t.k, memo); (cols[d] = cols[d] || []).push(t.k); });
          var nc = Object.keys(cols).length, nr = Math.max.apply(null, Object.keys(cols).map(function (c) { return cols[c].length; }).concat([1]));
          var VW = Math.max(1, nc) * (W + GX) - GX + 20, VH = nr * (H + GY) - GY + 20;
          Object.keys(cols).forEach(function (c) { var n = cols[c].length; cols[c].forEach(function (k, i) { pos[k] = [10 + c * (W + GX), 10 + (VH - 20 - n * (H + GY) + GY) / 2 + i * (H + GY)]; }); });
          var g = '';
          tasks.forEach(function (t) {
            t.d.forEach(function (d) {
              var a = pos[d], b = pos[t.k]; if (!a || !b) return;
              var x1 = a[0] + W, y1 = a[1] + H / 2, x2 = b[0], y2 = b[1] + H / 2;
              g += '<path class="jb-e" d="M' + x1 + ' ' + y1 + ' C' + (x1 + 24) + ' ' + y1 + ',' + (x2 - 24) + ' ' + y2 + ',' + (x2 - 2) + ' ' + y2 + '" marker-end="url(#jbah)"/>';
            });
          });
          tasks.forEach(function (t) {
            var p = pos[t.k], s = st[t.k] || '', cls = 'jb-n ' + s + (t.k === sel ? ' sel' : '') + (t.k === from ? ' from' : '');
            g += '<g class="' + cls + '" data-k="' + t.k + '"><rect x="' + p[0] + '" y="' + p[1] + '" width="' + W + '" height="' + H + '"/>' +
              '<text class="jb-tn" x="' + (p[0] + 9) + '" y="' + (p[1] + 18) + '">' + esc(t.k.length > 18 ? t.k.slice(0, 17) + '…' : t.k) + '</text>' +
              '<text class="jb-tt" x="' + (p[0] + 9) + '" y="' + (p[1] + 33) + '">' + (t.r === 'ALL_SUCCESS' ? 'notebook' : 'run if: ' + RUNIF.filter(function (r) { return r[0] === t.r; })[0][1]) + '</text>' +
              (s ? '<text class="jb-ts" x="' + (p[0] + 9) + '" y="' + (p[1] + 48) + '" fill="' + COL[s] + '">' + LBL[s] + '</text>' : '') +
              (t.bug ? '<text class="jb-bug" x="' + (p[0] + W - 22) + '" y="' + (p[1] + 20) + '">🐞</text>' : '') + '</g>';
          });
          $('#dsv').innerHTML = '<svg class="jb-dag" style="max-width:' + Math.round(VW * 1.05) + 'px" viewBox="0 0 ' + VW + ' ' + VH + '"><defs><marker id="jbah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#8f897c"/></marker></defs>' + g + '</svg>';
          $('#dsv').querySelectorAll('g.jb-n').forEach(function (n) { n.onclick = function () { clickTask(n.dataset.k); }; });
          $('#dp').disabled = running || !canRepair;
          $('#dr').disabled = running;
          $('#dc').classList.toggle('acc', connect);
          side();
        }
        function clickTask(k) {
          if (running) return;
          if (connect) {
            if (!from) { from = k; hint('Upstream: <b>' + k + '</b>. Now click the task that should wait for it.'); draw(); return; }
            addEdge(from, k); from = null; connect = false; draw(); return;
          }
          sel = k; tab = 'task'; box.querySelectorAll('[data-seg="tab"] button').forEach(function (b) { b.classList.toggle('jb-on', b.dataset.v === 'task'); }); draw();
        }
        function structural() { st = {}; canRepair = false; $('#dres').textContent = '–'; }
        function addEdge(up, down) {
          var t = T(down);
          if (up === down) { hint('✗ A task cannot depend on itself.'); return; }
          if (t.d.indexOf(up) >= 0) { hint(down + ' already depends on ' + up + '.'); return; }
          var p = pathTo(down, up);
          if (p) { hint('✗ Refused: that makes a <b>cycle</b> ' + p.concat([down]).join(' → ') + '. A DAG is <b>acyclic</b>.'); say('The Jobs UI and API refuse a dependency that closes a loop: there would be no task to start with.', 'bad'); return; }
          t.d.push(up); structural(); hint('✓ ' + down + ' now depends on ' + up + '.');
        }
        function side() {
          var sd = $('#dside');
          if (tab === 'json') {
            var o = { name: 'dbxedu_lj_nightly', tasks: tasks.map(function (t) {
              var x = { task_key: t.k };
              if (t.d.length) x.depends_on = t.d.map(function (d) { return { task_key: d }; });
              if (t.r !== 'ALL_SUCCESS') x.run_if = t.r;
              x.notebook_task = { notebook_path: '/Users/you/lj_tasks/' + t.k };
              return x;
            }) };
            sd.innerHTML = hl(JSON.stringify(o, null, 1)) + '<div class="jb-small jb-mt">What <b>View as code → JSON</b> shows. No compute block: the tasks run on serverless.</div>'; return;
          }
          if (tab === 'yaml') {
            var y = 'resources:\n  jobs:\n    lj_nightly:\n      name: dbxedu_lj_nightly\n      tasks:\n';
            tasks.forEach(function (t) {
              y += '        - task_key: ' + t.k + '\n';
              if (t.d.length) { y += '          depends_on:\n'; t.d.forEach(function (d) { y += '            - task_key: ' + d + '\n'; }); }
              if (t.r !== 'ALL_SUCCESS') y += '          run_if: ' + t.r + '\n';
              y += '          notebook_task:\n            notebook_path: ../src/' + t.k + '.py\n';
            });
            sd.innerHTML = hl(y) + '<div class="jb-small jb-mt">The same job as a Declarative Automation Bundle resource (<b>Edit as YAML</b> shows the job part).</div>'; return;
          }
          if (tab === 'hist') {
            sd.innerHTML = '<div class="jb-hist">' + (hist.length ? hist.slice().reverse().map(function (r) {
              return '<div><b>' + r.name + '</b> <span class="jb-st ' + r.cls + '">' + r.res + '</span><br><span class="jb-small">' + r.ran + '</span></div>';
            }).join('') : '<div class="jb-small">No runs yet.</div>') + '</div><div class="jb-small jb-mt">A repair is not a new run: it is added to the history of the run it repairs.</div>'; return;
          }
          var t = T(sel);
          if (!t) { sd.innerHTML = '<div class="jb-small">Click a task.</div>'; return; }
          sd.innerHTML = '<div class="jb-box"><h4>' + esc(t.k) + '</h4><div class="jb-small">depends on</div><div>' +
            (t.d.length ? t.d.map(function (d) { return '<span class="jb-chip">' + esc(d) + '<button data-rm="' + d + '" title="remove">✕</button></span>'; }).join('') : '<span class="jb-small">nothing: starts at once</span>') +
            '</div><div class="jb-small jb-mt">run if</div><select class="jb-in" id="dri"' + (t.d.length ? '' : ' disabled') + '>' + RUNIF.map(function (r) { return '<option value="' + r[0] + '"' + (r[0] === t.r ? ' selected' : '') + '>' + r[1] + '</option>'; }).join('') + '</select>' +
            '<div class="jb-mt"><label class="toggle"><input type="checkbox" id="dbug"' + (t.bug ? ' checked' : '') + '><span class="sw"></span> 🐞 this task has a bug</label></div>' +
            '<div class="jb-mt"><button class="btn" id="ddel">🗑 delete task</button></div></div>';
          sd.querySelectorAll('[data-rm]').forEach(function (b) { b.onclick = function () { if (running) return; t.d = t.d.filter(function (x) { return x !== b.dataset.rm; }); structural(); draw(); }; });
          sd.querySelector('#dri').onchange = function (e) { t.r = e.target.value; draw(); };
          sd.querySelector('#dbug').onchange = function (e) { t.bug = e.target.checked; draw(); };
          sd.querySelector('#ddel').onclick = function () {
            if (running || tasks.length < 2) return;
            tasks = tasks.filter(function (x) { return x !== t; }); tasks.forEach(function (x) { x.d = x.d.filter(function (d) { return d !== t.k; }); });
            sel = tasks[0].k; structural(); draw();
          };
        }
        function start(repair) {
          if (running) return;
          var rerun = {};
          if (repair) {
            tasks.forEach(function (t) { if (st[t.k] === 'Failed' || st[t.k] === 'TimedOut') { rerun[t.k] = 1; var dd = desc(t.k); Object.keys(dd).forEach(function (k) { rerun[k] = 1; }); } });
            tasks.forEach(function (t) { if (rerun[t.k]) st[t.k] = 'Pending'; else if (st[t.k] === 'Succeeded') st[t.k] = 'Kept'; });
            repairNo++;
          } else { st = {}; tasks.forEach(function (t) { st[t.k] = 'Pending'; }); runNo++; repairNo = 0; }
          running = true; canRepair = false; hint('');
          say(repair ? '🩹 Repair of run #' + runNo + ': re-running ' + Object.keys(rerun).join(', ') + '. The other tasks keep their results.' : 'Run #' + runNo + ' started. Tasks with no upstream start at once, in parallel.', 'warn');
          tick(repair, Object.keys(rerun).length);
          timer = setInterval(function () { tick(repair, Object.keys(rerun).length); }, 650);
        }
        function tick(repair, nre) {
          if (!box.isConnected) { clearInterval(timer); return; }
          tasks.forEach(function (t) { if (st[t.k] === 'Running') { rem[t.k]--; if (rem[t.k] <= 0) st[t.k] = t.bug ? 'Failed' : 'Succeeded'; } });
          var changed = true;
          while (changed) {
            changed = false;
            tasks.forEach(function (t) {
              if (st[t.k] !== 'Pending') return;
              var ups = t.d.map(function (d) { return letter(st[d]); });
              if (ups.some(function (u) { return u === null; })) return;
              var r = evalRunIf(t.r, ups);
              if (r === 'run') { st[t.k] = 'Running'; rem[t.k] = dur(t); } else { st[t.k] = r; changed = true; }
            });
          }
          var done = tasks.every(function (t) { return letter(st[t.k]) !== null; });
          if (done) finish(repair, nre); else draw();
        }
        function finish(repair, nre) {
          clearInterval(timer); running = false;
          var leaves = tasks.filter(function (t) { return !kids(t.k).length; });
          var leafBad = leaves.some(function (t) { var l = letter(st[t.k]); return l === 'F' || l === 'U'; });
          var anyFail = tasks.some(function (t) { return st[t.k] === 'Failed'; });
          var res = leafBad ? 'FAILED' : anyFail ? 'SUCCESS_WITH_FAILURES' : 'SUCCESS', cls = leafBad ? 'bad' : anyFail ? 'warn' : 'ok';
          canRepair = anyFail;
          var ran = repair ? nre + ' task(s) re-run, ' + tasks.filter(function (t) { return st[t.k] === 'Kept'; }).length + ' kept' : tasks.filter(function (t) { var s = st[t.k]; return s === 'Succeeded' || s === 'Failed'; }).length + ' of ' + tasks.length + ' tasks executed';
          hist.push({ name: repair ? 'Run #' + runNo + ' · repair ' + repairNo : 'Run #' + runNo, res: res, cls: cls, ran: ran });
          $('#dres').textContent = res;
          var failed = tasks.filter(function (t) { return st[t.k] === 'Failed'; }).map(function (t) { return t.k; });
          var up = tasks.filter(function (t) { return st[t.k] === 'Upstream'; }).map(function (t) { return t.k; });
          var ex = tasks.filter(function (t) { return st[t.k] === 'Excluded'; }).map(function (t) { return t.k; });
          var msg = '';
          if (failed.length) msg += '<b>' + failed.join(', ') + '</b> failed. ';
          if (up.length) msg += up.join(', ') + ': <b>Upstream failed</b>, they never started. ';
          if (ex.length) msg += ex.join(', ') + ': <b>Excluded</b>, its run-if condition was not met. ';
          if (res === 'SUCCESS_WITH_FAILURES') msg += 'Every <b>leaf</b> task succeeded, so the run is <b>Succeeded with failures</b>. ';
          if (failed.length) msg += 'Untick 🐞 on the failed task (the "fix"), then press 🩹 Repair run.';
          else if (repair) msg = '🩹 Repaired. Only the failed task and its downstream tasks ran again, inside the same run. ' + msg;
          else msg = msg || 'Every task succeeded.';
          say(msg, cls === 'ok' ? 'good' : cls === 'warn' ? 'warn' : 'bad');
          draw();
        }
        onSeg(box, 'pre', function (v) { if (!running) load(v); });
        onSeg(box, 'tab', function (v) { tab = v; side(); });
        $('#da').onclick = function () {
          if (running) return;
          var k = $('#dn').value.trim();
          if (!/^[A-Za-z0-9_-]{1,40}$/.test(k)) { hint('✗ A task key uses letters, digits, _ and - only.'); return; }
          if (T(k)) { hint('✗ Task keys are unique inside a job.'); return; }
          tasks.push({ k: k, d: [], r: 'ALL_SUCCESS', bug: false }); sel = k; $('#dn').value = ''; structural();
          hint('Added ' + k + '. It has no dependency yet, so it would start at once. Press 🔗 to connect it.'); draw();
        };
        $('#dc').onclick = function () { if (running) return; connect = !connect; from = null; hint(connect ? 'Click the <b>upstream</b> task first.' : ''); draw(); };
        $('#dr').onclick = function () { start(false); };
        $('#dp').onclick = function () { start(true); };
        load('nightly');
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'jb-dag', q: 'ingest succeeded, silver failed, gold was Upstream failed. You fix silver and press Repair run. What runs?',
          options: ['The whole job, from ingest', 'silver and gold, inside the same job run; ingest keeps its result', 'Only silver; gold must be started by hand', 'A new job run with a new run ID that starts from silver'], correct: 1,
          why: 'A repair run re-runs the failed tasks and the tasks that depend on them. Successful tasks are not executed again, and the repair is recorded in the history of the original run.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 2 ── compute for a task
  var CMP = [
    ['slp', '⚡ Serverless · performance optimized', 0.4, 10, 1.3],
    ['sls', '🐢 Serverless · standard', 5, 11, 1.0],
    ['job', '🧱 Job compute (classic job cluster)', 5, 11, 1.15],
    ['ap', '🧑‍💻 All-purpose cluster', 0, 11, 2.1],
    ['wh', '🏛️ SQL warehouse (serverless)', 0.2, 9, 1.2]
  ];
  var TTYPES = [['nb', 'Notebook (Python)'], ['py', 'Python script / wheel'], ['sql', 'SQL file or query'], ['dash', 'Dashboard'], ['pipe', 'Pipeline']];
  var OK = { nb: ['slp', 'sls', 'job', 'ap'], py: ['slp', 'sls', 'job', 'ap'], sql: ['wh'], dash: ['wh'], pipe: [] };
  SC.push({
    id: 'compute', icon: '🖥️', title: 'Which compute runs the task?', sub: 'Pick a task type, a workload and a compute. See start-up time, a relative cost and what the job JSON says.',
    thumb: '<div class="jb-th"><span class="ok">serverless</span><span>job compute</span><span class="bad">all-purpose</span></div>',
    steps: [
      function (el) {
        var box = h(title('Compute is chosen <em>per task</em>', 'The numbers are illustrative, to compare the options. Your real costs depend on the workload and the price list.') +
          '<div class="jb-ctl"><span class="jb-lab">task type</span>' + seg('tt', TTYPES, 'nb') + '</div>' +
          '<div class="jb-ctl"><span class="jb-lab">workload</span>' + seg('wl', [['night', 'nightly batch, nobody waits'], ['sla', 'every 15 min, results due in 5 min'], ['dev', 'I am still developing it']], 'night') + '</div>' +
          '<div class="jb-g2"><div class="jb-opts" id="co"></div><div id="cr"></div></div>');
        el.appendChild(box);
        var tt = 'nb', wl = 'night', cp = 'sls';
        function draw() {
          var ok = OK[tt];
          if (ok.length && ok.indexOf(cp) < 0) cp = ok[0];
          box.querySelector('#co').innerHTML = CMP.map(function (c) {
            return '<button data-c="' + c[0] + '" class="' + (c[0] === cp && ok.length ? 'jb-on' : '') + (ok.indexOf(c[0]) < 0 ? ' jb-no' : '') + '">' + c[1] + '</button>';
          }).join('');
          box.querySelectorAll('#co button').forEach(function (b) { b.onclick = function () { if (OK[tt].indexOf(b.dataset.c) >= 0) { cp = b.dataset.c; draw(); } }; });
          var r = box.querySelector('#cr');
          if (!ok.length) {
            r.innerHTML = '<div class="verdict">A <b>pipeline task</b> has no compute setting in the job. The pipeline itself decides: serverless or its own classic cluster, set in the pipeline settings.</div>' +
              hl('{"task_key": "refresh_silver",\n "pipeline_task": {"pipeline_id": "1a2b…", "full_refresh": false}}');
            return;
          }
          var c = CMP.filter(function (x) { return x[0] === cp; })[0], startup = c[2], run = c[3];
          if (cp === 'ap' && wl !== 'dev') startup = 0;
          var total = startup + run, W = 420, sc = W / 20;
          var late = wl === 'sla' && total > 5 + 6;
          var notes = {
            slp: 'Starts in seconds and runs faster. Costs a bit more per run. Right for <b>time-sensitive</b> work.',
            sls: 'Standard mode: cheaper, but the start can take <b>several minutes</b> (often 4 to 6). Fine when nobody waits.',
            job: 'A cluster created for this run and deleted after it. You choose node types, init scripts, GPUs. Start-up waits for cloud VMs.',
            ap: 'Shared, interactive, billed at the higher all-purpose rate and kept running between runs. <b>Not for production jobs.</b>',
            wh: 'SQL and dashboard tasks run on a SQL warehouse. A serverless warehouse starts in seconds and stops when idle.'
          };
          var json = { slp: '{"performance_target": "PERFORMANCE_OPTIMIZED",\n "tasks": [{"task_key": "t",\n   "notebook_task": {"notebook_path": "…"}}]}',
            sls: '{"performance_target": "STANDARD",\n "tasks": [{"task_key": "t",\n   "notebook_task": {"notebook_path": "…"}}]}',
            job: '{"job_clusters": [{"job_cluster_key": "etl",\n   "new_cluster": {"spark_version": "…", "num_workers": 2}}],\n "tasks": [{"task_key": "t", "job_cluster_key": "etl",\n   "notebook_task": {"notebook_path": "…"}}]}',
            ap: '{"tasks": [{"task_key": "t",\n   "existing_cluster_id": "0612-…",\n   "notebook_task": {"notebook_path": "…"}}]}',
            wh: '{"tasks": [{"task_key": "t",\n   "sql_task": {"warehouse_id": "4f1e…",\n     "file": {"path": "/Workspace/…/report.sql"}}}]}' };
          var good = (wl === 'night' && (cp === 'sls' || cp === 'job' || cp === 'wh')) || (wl === 'sla' && (cp === 'slp' || cp === 'wh')) || (wl === 'dev' && cp === 'ap');
          var cls = cp === 'ap' && wl !== 'dev' ? 'bad' : late ? 'bad' : good ? 'good' : 'warn';
          r.innerHTML = '<div class="jb-box"><svg class="jb-tl" viewBox="0 0 ' + (W + 90) + ' 60"><text class="lane" x="0" y="26">one run</text>' +
            '<rect class="jb-bar wait" x="80" y="10" width="' + Math.max(2, startup * sc) + '" height="22"/><rect class="jb-bar ok" x="' + (80 + startup * sc) + '" y="10" width="' + run * sc + '" height="22"/>' +
            '<text class="bl" x="' + (84 + startup * sc) + '" y="25">run ' + run + ' min</text>' + (startup >= 1 ? '<text class="bl" x="84" y="25">start ' + startup + '</text>' : '') +
            '<text class="tkl" x="80" y="52">0</text><text class="tkl" x="' + (80 + 10 * sc) + '" y="52">10 min</text><text class="tkl" x="' + (60 + 20 * sc) + '" y="52">20 min</text></svg>' +
            '<div class="jb-small">relative cost per run</div><div class="jb-meter"><i style="width:' + Math.round(c[4] / 2.2 * 100) + '%"></i></div>' +
            '<div class="jb-small jb-mt">' + notes[cp] + (cp === 'ap' && wl !== 'dev' ? ' (Shown already running: someone pays for it all day.)' : '') + '</div></div>' +
            '<div class="verdict ' + cls + '">' + (cls === 'good' ? '✓ A good fit for this workload.' : late ? '✗ Too slow: the start-up alone eats the 5-minute window.' : cp === 'ap' ? '✗ Use serverless or job compute for scheduled work.' : '~ It works, but there is a better fit.') + '</div>' + hl(json[cp]);
        }
        onSeg(box, 'tt', function (v) { tt = v; draw(); });
        onSeg(box, 'wl', function (v) { wl = v; draw(); });
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'jb-compute', q: 'A nightly job runs at 02:00 and must be done by 07:00. Nobody waits for it. You want the lowest cost without managing clusters. What do you choose?',
          options: ['An all-purpose cluster that stays on', 'Serverless with performance optimized on', 'Serverless in standard mode', 'A SQL warehouse for the Python notebooks'], correct: 2,
          why: 'Standard serverless is the cost-efficient mode: the start can take a few minutes, which does not matter for a nightly batch. Performance optimized is for time-sensitive runs; all-purpose clusters are for development.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 3 ── parameter resolver
  var STARTS = [['2026-12-06T01:30:00Z', 'Sun 6 Dec 2026, 01:30 UTC'], ['2026-12-31T23:59:30Z', 'Thu 31 Dec 2026, 23:59 UTC'], ['2027-03-01T09:05:00Z', 'Mon 1 Mar 2027, 09:05 UTC']];
  SC.push({
    id: 'params', icon: '🎛️', title: 'Which value does the task see?', sub: 'Job parameters, task parameters, run-time overrides, widget defaults and {{dynamic references}}, resolved live.',
    thumb: '<div class="jb-th"><span>{{job.start_time.iso_date}}</span><i>→</i><span class="ok">2026-12-06</span></div>',
    steps: [
      function (el) {
        var jp = [['catalog', 'dbxedu_dev'], ['env', 'dev'], ['run_date', '{{job.start_time.iso_date}}']];
        var tp = [['env', 'prod'], ['region', 'EMEA'], ['out_table', '{{job.parameters.catalog}}.reports.revenue_{{job.parameters.env}}'], ['bad_rows', '{{tasks.quality_check.values.bad_rows}}'], ['attempt', '{{task.execution_count}}']];
        var widgets = [['region', 'ALL'], ['threshold', '100'], ['env', 'dev']];
        var reads = ['catalog', 'env', 'run_date', 'region', 'threshold', 'out_table', 'bad_rows', 'attempt'];
        var box = h(title('From settings to <em>widget values</em>', 'Edit any value. The task is <span class="mono">build_report</span>; an upstream task <span class="mono">quality_check</span> set a task value.') +
          '<div class="jb-g3"><div class="jb-box"><h4>🎛️ job parameters</h4><div id="pj"></div><div class="jb-small jb-mt">Run now with different settings:</div><input class="jb-in" id="po" placeholder="env=prod, region=APAC" style="width:100%"></div>' +
          '<div class="jb-box"><h4>🧩 task parameters</h4><div class="jb-small">task <b>build_report</b></div><div id="pt"></div></div>' +
          '<div class="jb-box"><h4>🌍 run context</h4><div class="jb-small">job start time</div><select class="jb-in" id="ps">' + STARTS.map(function (s) { return '<option value="' + s[0] + '">' + s[1] + '</option>'; }).join('') + '</select>' +
          '<div class="jb-small jb-mt">task value <span class="mono">bad_rows</span> set by quality_check</div><input class="jb-in" id="pb" value="42" size="6">' +
          '<div class="jb-small jb-mt">execution of this task</div>' + seg('pe', [['1', '1st'], ['2', '2nd (retry)'], ['3', '3rd']], '1') + '</div></div>' +
          '<div class="jb-g2 jb-mt"><div>' + '<div class="jb-small">notebook <b>build_report</b></div><div id="pn"></div></div><div><table class="jb-t" id="pr"></table></div></div>');
        el.appendChild(box);
        var $ = function (s) { return box.querySelector(s); }, exe = 1;
        function rows(arr, id) {
          $(id).innerHTML = arr.map(function (p, i) { return '<div style="display:flex;gap:4px;margin:3px 0"><input class="jb-in" data-i="' + i + '" data-f="0" value="' + esc(p[0]) + '" size="8"><input class="jb-in" data-i="' + i + '" data-f="1" value="' + esc(p[1]) + '" style="flex:1;min-width:0"></div>'; }).join('');
          $(id).querySelectorAll('input').forEach(function (inp) { inp.oninput = function () { arr[+inp.dataset.i][+inp.dataset.f] = inp.value; draw(); }; });
        }
        function finalJob() {
          var out = {}, src = {};
          jp.forEach(function (p) { if (p[0].trim()) { out[p[0].trim()] = p[1]; src[p[0].trim()] = 'job parameter'; } });
          $('#po').value.split(',').forEach(function (kv) { var m = /^\s*([\w.-]+)\s*=\s*(.*?)\s*$/.exec(kv); if (m) { out[m[1]] = m[2]; src[m[1]] = 'run override'; } });
          return [out, src];
        }
        function resolve(val, ctx, depthN) {
          var errs = [];
          var s = String(val).replace(/\{\{\s*([^{}]+?)\s*\}\}/g, function (all, ref) {
            var p = ref.split('.'), ns = p[0], d = new Date(ctx.start), z = function (n) { return (n < 10 ? '0' : '') + n; };
            if (ns === 'job') {
              if (p[1] === 'id' && p.length === 2) return '764512';
              if (p[1] === 'name' && p.length === 2) return 'dbxedu_lj_report';
              if (p[1] === 'run_id' && p.length === 2) return '918273645';
              if (p[1] === 'repair_count' && p.length === 2) return '0';
              if (p[1] === 'start_time' && p.length === 3) {
                var a = p[2], wd = d.getUTCDay() || 7;
                var m = { iso_date: d.getUTCFullYear() + '-' + z(d.getUTCMonth() + 1) + '-' + z(d.getUTCDate()), year: String(d.getUTCFullYear()), month: String(d.getUTCMonth() + 1), day: String(d.getUTCDate()),
                  hour: String(d.getUTCHours()), minute: String(d.getUTCMinutes()), second: String(d.getUTCSeconds()), iso_weekday: String(wd), is_weekday: String(wd <= 5), timestamp_ms: String(d.getTime()) };
                m.iso_datetime = m.iso_date + 'T' + z(d.getUTCHours()) + ':' + z(d.getUTCMinutes()) + ':' + z(d.getUTCSeconds()) + '+00:00';
                if (a in m) return m[a];
              }
              if (p[1] === 'parameters' && p.length === 3) {
                if (p[2] in ctx.job) return depthN < 3 ? resolve(ctx.job[p[2]], ctx, depthN + 1).v : ctx.job[p[2]];
                errs.push('no job parameter "' + p[2] + '"'); return all;
              }
              errs.push('{{' + ref + '}} is not a valid job reference'); return all;
            }
            if (ns === 'task') {
              if (p[1] === 'name' && p.length === 2) return 'build_report';
              if (p[1] === 'run_id' && p.length === 2) return '55501' + ctx.exe;
              if (p[1] === 'execution_count' && p.length === 2) return String(ctx.exe);
              if (p[1] === 'notebook_path' && p.length === 2) return '/Users/you/lj_tasks/build_report';
              errs.push('{{' + ref + '}} is not a valid task reference'); return all;
            }
            if (ns === 'tasks') {
              if (p[1] !== 'quality_check') { errs.push('no upstream task "' + p[1] + '"'); return all; }
              if (p[2] === 'values' && p.length === 4) { if (p[3] === 'bad_rows') return ctx.bad; errs.push('quality_check set no task value "' + p[3] + '"'); return all; }
              if (p[2] === 'result_state' && p.length === 3) return 'success';
              if (p[2] === 'run_id' && p.length === 3) return '55490';
              errs.push('{{' + ref + '}} is not a valid tasks reference'); return all;
            }
            if (ns === 'workspace') { if (p[1] === 'id') return '1234567890123456'; if (p[1] === 'url') return 'https://dbc-1234.cloud.databricks.com'; errs.push('not a workspace reference'); return all; }
            return all;     // unknown namespace: kept as a literal string
          });
          return { v: s, errs: errs };
        }
        function draw() {
          var fj = finalJob(), job = fj[0], jsrc = fj[1], ctx = { job: job, start: $('#ps').value, bad: $('#pb').value, exe: exe };
          var tmap = {}; tp.forEach(function (p) { if (p[0].trim()) tmap[p[0].trim()] = p[1]; });
          var wmap = {}; widgets.forEach(function (w) { wmap[w[0]] = w[1]; });
          var keys = reads.slice();
          Object.keys(job).concat(Object.keys(tmap)).forEach(function (k) { if (keys.indexOf(k) < 0) keys.push(k); });
          var out = '<tr><th>widget</th><th>value the task sees</th><th>from</th></tr>';
          keys.forEach(function (k) {
            var raw, src, note = '';
            if (k in job) { raw = job[k]; src = jsrc[k]; if (k in tmap) note = ' <span class="jb-small">(task value <s>' + esc(tmap[k]) + '</s> loses)</span>'; }
            else if (k in tmap) { raw = tmap[k]; src = 'task parameter'; }
            else if (k in wmap) { raw = wmap[k]; src = 'widget default'; }
            else { out += '<tr><td class="mono">' + k + '</td><td><span class="jb-bad">error: widget not defined</span></td><td class="jb-small">nobody sets it</td></tr>'; return; }
            var r = resolve(raw, ctx, 0);
            out += '<tr' + (k in job && k in tmap ? ' class="jb-hl"' : '') + '><td class="mono">' + esc(k) + '</td><td>' + (r.errs.length ? '<span class="jb-bad">' + esc(r.errs[0]) + '</span>' : '<span class="jb-res">' + esc(r.v) + '</span>') + note + '</td><td class="jb-small">' + src + '</td></tr>';
          });
          $('#pr').innerHTML = out;
          $('#pn').innerHTML = hl('dbutils.widgets.text("region", "ALL")      # default if nobody passes it\ndbutils.widgets.text("threshold", "100")\ndbutils.widgets.text("env", "dev")\n\ncatalog  = dbutils.widgets.get("catalog")\nout      = dbutils.widgets.get("out_table")\nbad_rows = int(dbutils.widgets.get("bad_rows"))\n# or, without a parameter:\n# dbutils.jobs.taskValues.get(taskKey="quality_check",\n#     key="bad_rows", default=0)');
        }
        rows(jp, '#pj'); rows(tp, '#pt');
        $('#po').oninput = draw; $('#ps').onchange = draw; $('#pb').oninput = draw;
        onSeg(box, 'pe', function (v) { exe = +v; draw(); });
        draw();
      },
      function (el) {
        el.appendChild(h(title('The rules you just saw') + '<div class="cols"><div>' +
          list(['+A <b>job parameter</b> is pushed down to every task. If a task parameter has the same key, the <b>job parameter wins</b>.', '+<b>Run now with different settings</b> (or a repair) can override job parameters, or add new ones, for one run.',
            '+A widget default is used only when nobody passes that key.', '-A notebook that reads a widget nobody defines fails with an error.']) + '</div><div>' +
          list(['+<span class="mono">{{job.start_time.iso_date}}</span> and the other time values are in <b>UTC</b>.', '+<span class="mono">{{tasks.&lt;task&gt;.values.&lt;key&gt;}}</span> reads a task value set by an upstream task.',
            '+<span class="mono">{{task.execution_count}}</span> counts runs of this task, retries and repairs included.', '-A misspelled namespace like <span class="mono">{{jobs.id}}</span> is not resolved: it stays literal text.']) + '</div></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'jb-params', q: 'The job parameter env = "dev". Task t1 has a task parameter env = "prod". You press Run now without changes. What does dbutils.widgets.get("env") return in t1?',
          options: ['"prod": the task parameter is more specific', '"dev": a job parameter overrides a task parameter with the same key', 'Both, as a list', 'An error: duplicate keys are not allowed'], correct: 1,
          why: 'Job parameters are pushed down to all tasks and take precedence over task parameters with the same key. To get "prod" for one run, override the job parameter when you start the run.' }));
      }
    ]
  });
})();
