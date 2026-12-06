/* Lakeflow Jobs storyboard, part 3: event triggers, retries and timeouts, concurrency and queueing, modular jobs. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc, J = window.JB;
  var SC = window.JB_SCENES, seg = J.seg, onSeg = J.onSeg, hl = J.hl;

  // ════════════════════════════════════════════════════════════════ 7 ── file arrival, table update, continuous
  SC.push({
    id: 'events', icon: '📬', title: 'Event triggers: files, tables, always on', sub: 'Drop files, commit to tables, or keep a continuous job running. A simulated clock shows when runs start.',
    thumb: '<svg viewBox="0 0 220 60" width="220"><line x1="5" y1="40" x2="215" y2="40" stroke="#2c2a26" stroke-width="2.5"/><text x="40" y="30" font-size="18">📄</text><text x="120" y="30" font-size="18">📄</text><rect x="62" y="34" width="34" height="12" rx="3" fill="#bfe6cc" stroke="#2c2a26"/><rect x="142" y="34" width="34" height="12" rx="3" fill="#bfe6cc" stroke="#2c2a26"/></svg>',
    steps: [
      function (el) {
        var box = h(title('Something happens, <em>a run starts</em>', 'Press ▶ to start the clock (1 minute per beat), then make things happen. Runs take 3 minutes; the trigger is checked about once a minute.') +
          '<div class="jb-ctl">' + seg('m', [['file', '📄 file arrival'], ['table', '🔺 table update'], ['cont', '♾️ continuous']], 'file') + '<button class="btn acc" id="ep">▶ start the clock</button><button class="btn" id="ex">↺ reset</button></div>' +
          '<div class="jb-ctl" id="ea"></div><div class="jb-ctl" id="es"></div><div id="eg"></div><div class="jb-ctl" id="est"></div><div class="verdict" id="ev"></div>');
        el.appendChild(box);
        var $ = function (s) { return box.querySelector(s); };
        var mode = 'file', t = 0, timer = null, ev = [], runs = [], last = { trig: -99, change: -99, end: -99 }, pend = {}, fileNo = 0, cool = 0, wait = 0, cond = 'any', contFail = false, fails = 0, nextStart = 0, paused = false;
        function reset() { clearInterval(timer); timer = null; t = 0; ev = []; runs = []; last = { trig: -99, change: -99, end: -99 }; pend = {}; fileNo = 0; fails = 0; nextStart = 0; paused = false; $('#ep').textContent = '▶ start the clock'; ui(); draw(); }
        function ui() {
          var a = $('#ea'), s = $('#es');
          if (mode === 'file') {
            a.innerHTML = '<button class="btn" data-a="new">📄 new file lands</button><button class="btn" data-a="burst">📄📄📄 3 files at once</button><button class="btn" data-a="over">✏️ overwrite part_0001.csv</button>';
            s.innerHTML = '<span class="jb-lab">min time between triggers</span>' + seg('cool', [['0', 'off'], ['5', '5 min']], String(cool)) + '<span class="jb-lab">wait after last change</span>' + seg('wait', [['0', 'off'], ['3', '3 min']], String(wait));
          } else if (mode === 'table') {
            a.innerHTML = '<button class="btn" data-a="orders">🔺 commit to orders</button><button class="btn" data-a="customers">🔺 commit to customers</button>';
            s.innerHTML = '<span class="jb-lab">run when</span>' + seg('cond', [['any', 'any table is updated'], ['all', 'all tables are updated']], cond) + '<span class="jb-lab">wait after last change</span>' + seg('wait', [['0', 'off'], ['3', '3 min']], String(wait));
          } else {
            a.innerHTML = '<label class="toggle"><input type="checkbox" id="ecf"' + (contFail ? ' checked' : '') + '><span class="sw"></span> the next runs fail</label><button class="btn" id="epause">⏸ pause the job</button>';
            s.innerHTML = '<span class="jb-small">A continuous job has one active run at a time. When it ends, the next starts within a minute. After failures, restarts back off: 1, 2, 4, 8 minutes…</span>';
          }
          a.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { act(b.dataset.a); }; });
          onSeg(box, 'cool', function (v) { cool = +v; });
          onSeg(box, 'wait', function (v) { wait = +v; });
          onSeg(box, 'cond', function (v) { cond = v; pend = {}; });
          var cf = $('#ecf'); if (cf) cf.onchange = function (e) { contFail = e.target.checked; };
          var pb = $('#epause'); if (pb) pb.onclick = function () { paused = !paused; pb.textContent = paused ? '▶ resume' : '⏸ pause the job'; };
        }
        function act(a) {
          if (!timer) { $('#ev').className = 'verdict warn'; $('#ev').textContent = 'Start the clock first.'; return; }
          if (a === 'new' || a === 'burst') { var n = a === 'burst' ? 3 : 1; for (var i = 0; i < n; i++) { fileNo++; ev.push({ t: t, k: 'new', n: 'part_' + ('000' + fileNo).slice(-4) + '.csv' }); } pend.files = (pend.files || 0) + n; last.change = t; }
          else if (a === 'over') ev.push({ t: t, k: 'over', n: 'part_0001.csv' });
          else { ev.push({ t: t, k: a }); pend[a] = 1; last.change = t; }
          draw();
        }
        function startRun(at, ok, why) { var s0 = Math.max(at, last.end); runs.push({ s: s0, e: s0 + 3, ok: ok, why: why }); last.end = s0 + 3; last.trig = at; }
        function tick() {
          if (!box.isConnected) { clearInterval(timer); return; }
          t += 0.5;
          var check = Math.abs(t - Math.round(t)) < 1e-9;
          if (mode === 'file' && check && pend.files && t - last.change >= wait && t - last.trig >= cool) { startRun(t, true, pend.files + ' new file(s)'); pend = {}; }
          if (mode === 'table' && check && t - last.change >= wait) {
            var ready = cond === 'any' ? (pend.orders || pend.customers) : (pend.orders && pend.customers);
            if (ready) { startRun(t, true, Object.keys(pend).join(' + ') + ' updated'); pend = {}; }
          }
          if (mode === 'cont' && !paused && t >= nextStart && t >= last.end) {
            var ok = !contFail, dur = 4;
            runs.push({ s: t, e: t + dur, ok: ok, why: ok ? 'continuous' : 'failed' }); last.end = t + dur;
            fails = ok ? 0 : fails + 1;
            nextStart = t + dur + (ok ? 0.5 : Math.pow(2, fails - 1));
          }
          if (t >= 60) { clearInterval(timer); timer = null; $('#ep').textContent = '▶ start the clock'; }
          draw();
        }
        function draw() {
          var W = 860, X = function (m) { return 70 + m / 60 * (W - 80); }, g = '';
          for (var m = 0; m <= 60; m += 5) g += '<line class="tick" x1="' + X(m) + '" y1="6" x2="' + X(m) + '" y2="98"/><text class="tkl" x="' + X(m) + '" y="114" text-anchor="middle">' + m + "'" + '</text>';
          g += '<text class="lane" x="0" y="30">' + (mode === 'table' ? 'commits' : mode === 'file' ? 'files' : '') + '</text><text class="lane" x="0" y="80">runs</text>';
          ev.forEach(function (e) {
            var icon = e.k === 'new' ? '📄' : e.k === 'over' ? '✏️' : e.k === 'orders' ? '🟧' : '🟦';
            g += '<text class="ev" x="' + (X(e.t) - 7) + '" y="' + (e.k === 'customers' ? 44 : 30) + '">' + icon + '<title>' + (e.n || e.k) + ' at minute ' + e.t + '</title></text>';
          });
          runs.forEach(function (r) {
            if (r.s > t) { g += '<rect class="jb-bar q" x="' + X(r.s) + '" y="66" width="' + (X(r.e) - X(r.s) - 2) + '" height="22"/>'; return; }
            var e = Math.min(r.e, t);
            g += '<rect class="jb-bar ' + (e < r.e ? 'run' : r.ok ? 'ok' : 'bad') + '" x="' + X(r.s) + '" y="66" width="' + Math.max(2, X(e) - X(r.s) - 2) + '" height="22"><title>' + r.why + '</title></rect>';
          });
          g += '<line class="now" x1="' + X(t) + '" y1="2" x2="' + X(t) + '" y2="100"/>';
          $('#eg').innerHTML = '<svg class="jb-tl" viewBox="0 0 ' + W + ' 120">' + g + '</svg>';
          var over = ev.filter(function (e) { return e.k === 'over'; }).length;
          $('#est').innerHTML = '<span class="jb-kv">clock <b>' + t + ' min</b></span><span class="jb-kv">runs <b>' + runs.length + '</b></span>' +
            (mode === 'file' ? '<span class="jb-kv">new files <b>' + ev.filter(function (e) { return e.k === 'new'; }).length + '</b></span><span class="jb-kv">waiting <b>' + (pend.files || 0) + '</b></span>' : '') +
            (mode === 'table' ? '<span class="jb-kv">updated since last run <b>' + (Object.keys(pend).join(', ') || '–') + '</b></span>' : '') +
            (mode === 'cont' ? '<span class="jb-kv">failures in a row <b>' + fails + '</b></span>' : '');
          var v = $('#ev'), msg = '';
          if (mode === 'file') msg = over ? '✏️ Overwriting a file with the same name started <b>no run</b>: a file arrival trigger reacts to <b>new</b> files only.' : wait ? 'Each new file restarts the 3-minute <b>wait after last change</b>: a burst becomes one run.' : cool ? '<b>Min time between triggers</b> keeps runs at least 5 minutes apart; files that land meanwhile wait.' : 'Files that land within one check end up in the same run. The run itself decides which files are new (Auto Loader or COPY INTO).';
          else if (mode === 'table') msg = cond === 'all' ? 'With <b>all tables</b>, a run starts only after both orders and customers changed since the last run.' : 'With <b>any table</b>, every commit to either table starts a run.';
          else msg = paused ? 'Paused: no new runs. Resume to continue.' : contFail ? 'Failing runs are restarted with a growing delay (exponential backoff), without a limit. Untick to recover.' : 'Back-to-back runs: lowest latency, compute busy all day.';
          v.className = 'verdict'; v.innerHTML = msg;
        }
        $('#ep').onclick = function () {
          if (timer) { clearInterval(timer); timer = null; $('#ep').textContent = '▶ continue'; return; }
          if (t >= 60) reset();
          timer = setInterval(tick, 330); $('#ep').textContent = '⏸ stop the clock';
        };
        $('#ex').onclick = reset;
        onSeg(box, 'm', function (v) { mode = v; reset(); });
        ui(); draw();
      },
      function (el) {
        el.appendChild(h(title('Five ways to start a job') + '<table class="jb-t"><tr><th>trigger</th><th>starts a run when…</th><th>watch out</th></tr>' +
          '<tr><td>👆 manual / API</td><td>someone presses Run now, or the API, CLI or another job calls it</td><td>the default: a job with no trigger only runs on demand</td></tr>' +
          '<tr><td>⏰ scheduled</td><td>a Quartz cron expression fires in the chosen time zone</td><td>seconds come first; one day field must be ?</td></tr>' +
          '<tr><td>📄 file arrival</td><td>new files appear in a Unity Catalog volume or external location</td><td>only new files count; checked about every minute</td></tr>' +
          '<tr><td>🔺 table update</td><td>the watched Unity Catalog tables change (any or all)</td><td>the run-as principal needs SELECT on them</td></tr>' +
          '<tr><td>♾️ continuous</td><td>the previous run ends (one active run at a time)</td><td>failures back off; it never “finishes”</td></tr></table>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'jb-events', q: 'A partner re-uploads orders.csv to the same path every hour, overwriting the old file. The job has a file arrival trigger on that folder. What happens?',
          options: ['A run starts every hour', 'No run starts: overwriting a file with the same name is not a new file', 'The trigger fails with an error', 'A run starts and processes all files again'], correct: 1,
          why: 'File arrival triggers react to new files. Ask the partner to write a new file name each time (for example with a timestamp), which also suits incremental loaders.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 8 ── retries, timeouts, duration warning, notifications
  var OUTC = { ok: ['✓ ok', 3], fail: ['✗ fails', 2], hang: ['🐢 hangs', 12] };
  SC.push({
    id: 'retry', icon: '🔁', title: 'Retries, timeouts and alerts', sub: 'Script what each attempt does, set retries, a timeout and a duration warning, and read the timeline and the notification log.',
    thumb: '<div class="jb-th"><span class="bad">try 1</span><span class="bad">try 2</span><span class="ok">try 3</span></div>',
    steps: [
      function (el) {
        var script = ['fail', 'ok', 'ok', 'ok'], mr = 1, iv = 1, to = 0, rot = false, warn = 0;
        var box = h(title('One task, <em>several attempts</em>', 'Click an attempt to change what it does: ✓ ok (3 min), ✗ fails (2 min), 🐢 hangs (12 min).') +
          '<div class="jb-ctl"><span class="jb-lab">attempts</span><span id="ra"></span></div>' +
          '<div class="jb-ctl"><span class="jb-lab">max retries</span>' + seg('mr', [['0', '0'], ['1', '1'], ['2', '2'], ['3', '3']], '1') + '<span class="jb-lab">retry interval</span>' + seg('iv', [['0', '0'], ['1', '1 min'], ['2', '2 min']], '1') + '</div>' +
          '<div class="jb-ctl"><span class="jb-lab">timeout</span>' + seg('to', [['0', 'none'], ['6', '6 min']], '0') + '<label class="toggle"><input type="checkbox" id="rot"><span class="sw"></span> retry on timeout</label><span class="jb-lab">duration warning</span>' + seg('wa', [['0', 'none'], ['8', '8 min']], '0') + '</div>' +
          '<div id="rg"></div><div class="jb-g2"><div class="jb-log" id="rl"></div><div id="rj"></div></div><div class="verdict" id="rv"></div>');
        el.appendChild(box);
        var $ = function (s) { return box.querySelector(s); };
        function draw() {
          $('#ra').innerHTML = script.map(function (s, i) { return '<button class="btn" data-i="' + i + '" style="margin-right:4px">' + (i + 1) + ': ' + OUTC[s][0] + '</button>'; }).join('');
          $('#ra').querySelectorAll('button').forEach(function (b) { b.onclick = function () { var i = +b.dataset.i, k = ['ok', 'fail', 'hang']; script[i] = k[(k.indexOf(script[i]) + 1) % 3]; draw(); }; });
          var t = 0, bars = [], log = [['0:00', 'n', '📧 on_start: run started']], res = null;
          var mm = function (x) { return Math.floor(x) + ':' + (x % 1 ? '30' : '00'); };
          for (var a = 0; a <= mr; a++) {
            var o = script[Math.min(a, 3)], d = OUTC[o][1], end = t + d, state = o === 'ok' ? 'ok' : o === 'fail' ? 'bad' : 'run';
            if (o === 'hang' && !to) { end = t + d; state = 'ok'; }
            if (to && d > to) { end = t + to; state = 'to'; }
            bars.push([t, end, state, a + 1]);
            log.push([mm(end), state === 'ok' ? 'g' : 'e', 'attempt ' + (a + 1) + ': ' + (state === 'ok' ? 'succeeded' : state === 'to' ? 'TIMED OUT after ' + to + ' min' : 'failed')]);
            if (state === 'ok') { res = 'SUCCESS'; t = end; break; }
            if (state === 'to' && !rot) { res = 'TIMEDOUT'; t = end; log.push([mm(end), 'e', 'no retry: retry on timeout is off']); break; }
            if (a === mr) { res = state === 'to' ? 'TIMEDOUT' : 'FAILED'; t = end; break; }
            t = end + iv;
            if (iv) log.push([mm(end), '', 'waiting ' + iv + ' min before the retry']);
          }
          var total = t;
          if (warn && total > warn) log.push([mm(warn), 'n', '📧 on_duration_warning_threshold_exceeded (run > ' + warn + ' min)']);
          log.sort(function (x, y) { var p = function (s) { var q = s.split(':'); return +q[0] + (q[1] === '30' ? .5 : 0); }; return p(x[0]) - p(y[0]); });
          log.push([mm(total), res === 'SUCCESS' ? 'g' : 'e', res === 'SUCCESS' ? '📧 on_success' : '📧 on_failure: run ' + res]);
          var W = 820, span = Math.max(16, total + 1), X = function (m) { return 60 + m / span * (W - 70); }, g = '';
          for (var m = 0; m <= span; m += 2) g += '<line class="tick" x1="' + X(m) + '" y1="4" x2="' + X(m) + '" y2="44"/><text class="tkl" x="' + X(m) + '" y="58" text-anchor="middle">' + m + "'" + '</text>';
          g += '<text class="lane" x="0" y="30">task</text>';
          bars.forEach(function (b) { g += '<rect class="jb-bar ' + b[2] + '" x="' + X(b[0]) + '" y="12" width="' + Math.max(3, X(b[1]) - X(b[0]) - 1) + '" height="24"/><text class="bl" x="' + (X(b[0]) + 4) + '" y="28">#' + b[3] + '</text>'; });
          if (to) bars.forEach(function (b) { g += '<line class="thr" x1="' + X(b[0] + to) + '" y1="6" x2="' + X(b[0] + to) + '" y2="42" style="stroke:#8a3d8f;stroke-dasharray:2 3"/>'; });
          if (warn) g += '<line class="thr" x1="' + X(warn) + '" y1="2" x2="' + X(warn) + '" y2="46"/><text class="tkl" x="' + (X(warn) + 3) + '" y="10" style="fill:#6b4fb3">warning</text>';
          $('#rg').innerHTML = '<svg class="jb-tl" viewBox="0 0 ' + W + ' 62">' + g + '</svg>';
          $('#rl').innerHTML = log.map(function (l) { return '<div class="' + l[1] + '">' + l[0] + '  ' + l[2] + '</div>'; }).join('');
          $('#rj').innerHTML = hl('{"tasks": [{"task_key": "load_orders",\n   "max_retries": ' + mr + ',\n   "min_retry_interval_millis": ' + iv * 60000 + ',\n   "retry_on_timeout": ' + rot + (to ? ',\n   "timeout_seconds": ' + to * 60 : '') + ',\n   "notebook_task": {…}}],\n "email_notifications": {\n   "on_start": ["you@example.com"],\n   "on_success": ["you@example.com"],\n   "on_failure": ["oncall@example.com"]' +
            (warn ? ',\n   "on_duration_warning_threshold_exceeded":\n       ["oncall@example.com"]},\n "health": {"rules": [{"metric": "RUN_DURATION_SECONDS",\n   "op": "GREATER_THAN", "value": ' + warn * 60 + '}]}}' : '}}'));
          var v = $('#rv');
          v.className = 'verdict ' + (res === 'SUCCESS' ? 'good' : 'bad');
          v.innerHTML = 'Result: <b>' + res + '</b> after ' + total + ' minutes and ' + bars.length + ' attempt(s). ' +
            (res === 'SUCCESS' && bars.length > 1 ? 'A retry hid a <b>transient</b> failure. Retries do not help with bugs or bad data: those fail every time.' :
              res === 'TIMEDOUT' ? 'The timeout stopped a hanging attempt instead of letting it run (and bill) for hours.' :
                script.some(function (s) { return s === 'hang'; }) && !to ? 'Without a timeout a hanging attempt just runs on. Set a timeout.' : res === 'FAILED' ? 'Retries used up: the task fails and the alert goes out.' : 'First attempt, first try.');
        }
        onSeg(box, 'mr', function (x) { mr = +x; draw(); }); onSeg(box, 'iv', function (x) { iv = +x; draw(); });
        onSeg(box, 'to', function (x) { to = +x; draw(); }); onSeg(box, 'wa', function (x) { warn = +x; draw(); });
        $('#rot').onchange = function (e) { rot = e.target.checked; draw(); };
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'jb-retry', q: 'A task sometimes fails because a source API returns HTTP 503 for a minute. Otherwise it is fine. What is the simplest fix?',
          options: ['A repair run every morning', 'Task retries, for example max_retries 3 with a retry interval of a few minutes', 'A longer timeout', 'Run if: All done on the next task'], correct: 1,
          why: 'Retries are made for transient errors: the next attempt starts after the interval and usually succeeds. A timeout limits a hanging attempt; Run if does not re-run anything.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 9 ── concurrency and queueing
  SC.push({
    id: 'queue', icon: '🚥', title: 'Max concurrent runs and the queue', sub: 'A schedule fires every 10 minutes but a run takes longer. Change the limit and the queue and see which runs start, wait or are skipped.',
    thumb: '<div class="jb-th"><span class="ok">run</span><span class="run">queued</span><span class="bad">skipped</span></div>',
    steps: [
      function (el) {
        var dur = 14, mx = 1, q = true;
        var box = h(title('Runs that <em>overlap</em>', 'Seven triggers, one every 10 minutes. Each run takes the time on the slider.') +
          '<div class="jb-ctl"><span class="jb-lab">run takes</span><input type="range" id="qd" min="4" max="30" value="14"><b id="qdv">14 min</b><span class="jb-lab">max concurrent runs</span>' + seg('mx', [['1', '1'], ['2', '2'], ['3', '3']], '1') +
          '<label class="toggle"><input type="checkbox" id="qq" checked><span class="sw"></span> queue runs</label></div><div id="qg"></div><div class="jb-ctl" id="qs"></div><div class="verdict" id="qv"></div><div id="qj"></div>');
        el.appendChild(box);
        var $ = function (s) { return box.querySelector(s); };
        function sim() {
          var trig = [0, 10, 20, 30, 40, 50, 60], active = [], waiting = [], out = [];
          for (var m = 0; m < 600 && (m <= 60 || active.length || waiting.length); m++) {
            active = active.filter(function (x) { return x.e > m; });
            while (waiting.length && active.length < mx) { var w = waiting.shift(); w.s = m; w.e = m + dur; active.push(w); }
            var i = trig.indexOf(m);
            if (i < 0) continue;
            var r = { i: i, t: m }; out[i] = r;
            if (active.length < mx && !waiting.length) { r.s = m; r.e = m + dur; active.push(r); }
            else if (q) waiting.push(r);
            else r.skip = true;
          }
          return out;
        }
        function draw() {
          var r = sim(), end = Math.max.apply(null, r.map(function (x) { return x.e || x.t + 2; })), W = 840, X = function (m) { return 70 + m / Math.max(end, 70) * (W - 80); }, g = '';
          for (var m = 0; m <= Math.max(end, 70); m += 10) g += '<line class="tick" x1="' + X(m) + '" y1="2" x2="' + X(m) + '" y2="' + (r.length * 20 + 4) + '"/><text class="tkl" x="' + X(m) + '" y="' + (r.length * 20 + 18) + '" text-anchor="middle">' + m + "'" + '</text>';
          r.forEach(function (x, k) {
            var y = 4 + k * 20;
            g += '<text class="tkl" x="0" y="' + (y + 13) + '">trigger ' + x.t + "'" + '</text>';
            if (x.skip) { g += '<rect class="jb-bar skip" x="' + X(x.t) + '" y="' + y + '" width="40" height="15"/><text class="bl" x="' + (X(x.t) + 46) + '" y="' + (y + 12) + '" style="fill:#bf3b2f">skipped</text>'; return; }
            if (x.s > x.t) g += '<rect class="jb-bar q" x="' + X(x.t) + '" y="' + y + '" width="' + (X(x.s) - X(x.t)) + '" height="15"/>';
            g += '<rect class="jb-bar ok" x="' + X(x.s) + '" y="' + y + '" width="' + (X(x.e) - X(x.s) - 1) + '" height="15"/>';
          });
          $('#qg').innerHTML = '<svg class="jb-tl" viewBox="0 0 ' + W + ' ' + (r.length * 20 + 24) + '">' + g + '</svg>';
          var sk = r.filter(function (x) { return x.skip; }).length, qd = r.filter(function (x) { return !x.skip && x.s > x.t; }), maxWait = qd.length ? Math.max.apply(null, qd.map(function (x) { return x.s - x.t; })) : 0;
          $('#qs').innerHTML = '<span class="jb-kv">started on time <b>' + r.filter(function (x) { return !x.skip && x.s === x.t; }).length + '</b></span><span class="jb-kv">queued <b>' + qd.length + '</b></span><span class="jb-kv">longest wait <b>' + maxWait + ' min</b></span><span class="jb-kv">skipped <b>' + sk + '</b></span>';
          var v = $('#qv');
          v.className = 'verdict ' + (sk ? 'bad' : maxWait > 20 ? 'warn' : 'good');
          v.innerHTML = sk ? 'Without the queue, a trigger that finds the limit reached is <b>skipped</b> (result <span class="mono">MAXIMUM_CONCURRENT_RUNS_REACHED</span>).' :
            maxWait > 20 ? 'The queue saves every run, but runs take longer than the schedule interval, so the backlog <b>grows</b>. Make runs faster, schedule less often, or allow more concurrent runs if the runs do not write the same data.' :
              qd.length ? 'Queued runs wait for a free slot, then start.' : 'Runs never overlap: each finishes before the next trigger.';
          $('#qj').innerHTML = hl('{"max_concurrent_runs": ' + mx + ',\n "queue": {"enabled": ' + q + '},\n "schedule": {"quartz_cron_expression": "0 0/10 * * * ?",\n              "timezone_id": "UTC"}}');
        }
        $('#qd').oninput = function (e) { dur = +e.target.value; $('#qdv').textContent = dur + ' min'; draw(); };
        onSeg(box, 'mx', function (v) { mx = +v; draw(); });
        $('#qq').onchange = function (e) { q = e.target.checked; draw(); };
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'jb-queue', q: 'max_concurrent_runs is 1 and queueing is off. A scheduled trigger fires while the previous run is still active. What happens to the new run?',
          options: ['It starts anyway', 'It waits in the queue', 'It is skipped', 'The active run is cancelled'], correct: 2,
          why: 'With the limit reached and no queue, the new run is skipped. With queueing on, it would wait until the active run finishes.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 10 ── modular jobs with Run Job
  SC.push({
    id: 'modular', icon: '🧩', title: 'Modular jobs with Run Job', sub: 'A parent job calls a child job with a Run Job task. Break a child task, see the failure travel up, then repair the parent.',
    thumb: '<div class="jb-th"><span>parent</span><i>→</i><span class="bad">Run Job</span><i>→</i><span>child</span></div>',
    steps: [
      function (el) {
        var box = h(title('A job inside a job', 'The task <span class="mono">clean</span> is a <b>Run Job</b> task: it starts the job <span class="mono">lj_clean_child</span> and waits for its result.') +
          '<div class="jb-ctl"><label class="toggle"><input type="checkbox" id="mb" checked><span class="sw"></span> 🐞 child task clean_customers has a bug</label><button class="btn acc" id="mr">▶ Run the parent</button><button class="btn" id="mp" disabled>🩹 Repair the parent run</button></div>' +
          '<div id="md"></div><div class="jb-g2"><div class="jb-hist" id="mh"></div><div id="mj"></div></div><div class="verdict" id="mv">Press ▶.</div>');
        el.appendChild(box);
        var $ = function (s) { return box.querySelector(s); }, st = {}, child = {}, cruns = [], parentRun = 0;
        function draw() {
          var P = [['ingest', 'notebook', 10, 40], ['clean', 'Run Job → lj_clean_child', 230, 40], ['report', 'SQL', 450, 40]];
          var C = [['clean_orders', 200, 150], ['clean_customers', 380, 150]];
          var g = '<path class="jb-e" d="M170 66 L228 66" marker-end="url(#jbah4)"/><path class="jb-e" d="M390 66 L448 66" marker-end="url(#jbah4)"/>' +
            '<rect x="180" y="128" width="380" height="94" rx="14" style="fill:#faf7ef;stroke:#8f897c;stroke-dasharray:6 4"/><text class="jb-tt" x="190" y="144">child job lj_clean_child (its own run, its own history)</text>' +
            '<path class="jb-e" d="M360 176 L378 176" marker-end="url(#jbah4)"/><path class="jb-e" d="M310 92 L310 126" style="stroke-dasharray:3 3"/>';
          P.forEach(function (n) { var s = st[n[0]] || ''; g += '<g class="jb-n ' + s + '"><rect x="' + n[2] + '" y="' + n[3] + '" width="160" height="52"/><text class="jb-tn" x="' + (n[2] + 8) + '" y="' + (n[3] + 17) + '">' + n[0] + '</text><text class="jb-tt" x="' + (n[2] + 8) + '" y="' + (n[3] + 31) + '">' + n[1] + '</text>' + (s ? '<text class="jb-ts" x="' + (n[2] + 8) + '" y="' + (n[3] + 46) + '" fill="' + J.COL[s] + '">' + J.LBL[s] + '</text>' : '') + '</g>'; });
          C.forEach(function (n) { var s = child[n[0]] || ''; g += '<g class="jb-n ' + s + '"><rect x="' + n[1] + '" y="' + n[2] + '" width="160" height="52"/><text class="jb-tn" x="' + (n[1] + 8) + '" y="' + (n[2] + 20) + '">' + n[0] + '</text>' + (s ? '<text class="jb-ts" x="' + (n[1] + 8) + '" y="' + (n[2] + 42) + '" fill="' + J.COL[s] + '">' + J.LBL[s] + '</text>' : '') + '</g>'; });
          $('#md').innerHTML = '<svg class="jb-dag" style="max-width:760px" viewBox="0 0 620 230"><defs><marker id="jbah4" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#8f897c"/></marker></defs>' + g + '</svg>';
          $('#mh').innerHTML = '<div><b>child job runs</b></div>' + (cruns.length ? cruns.map(function (c, i) { return '<div>child run #' + (i + 1) + ' <span class="jb-st ' + (c.ok ? 'ok' : 'bad') + '">' + (c.ok ? 'SUCCESS' : 'FAILED') + '</span><br><span class="jb-small">' + c.note + '</span></div>'; }).join('') : '<div class="jb-small">none yet</div>');
          $('#mj').innerHTML = hl('{"task_key": "clean",\n "depends_on": [{"task_key": "ingest"}],\n "run_job_task": {\n   "job_id": 418772,\n   "job_parameters": {"run_date": "{{job.parameters.run_date}}"}}}');
        }
        function runChild(note) {
          var bug = $('#mb').checked;
          child = { clean_orders: 'Succeeded', clean_customers: bug ? 'Failed' : 'Succeeded' };
          cruns.push({ ok: !bug, note: note + ': clean_orders ran, clean_customers ' + (bug ? 'failed' : 'succeeded') });
          return !bug;
        }
        $('#mr').onclick = function () {
          parentRun++; cruns = cruns.slice(0, 0);
          st = { ingest: 'Succeeded' };
          var ok = runChild('started by parent run #' + parentRun);
          st.clean = ok ? 'Succeeded' : 'Failed'; st.report = ok ? 'Succeeded' : 'Upstream';
          $('#mp').disabled = ok;
          var v = $('#mv'); v.className = 'verdict ' + (ok ? 'good' : 'bad');
          v.innerHTML = ok ? 'The child job ran as its own run; the Run Job task succeeded with it.' : 'The child run failed, so the <b>Run Job task failed</b> and report was <b>Upstream failed</b>. Fix the child (untick 🐞), then repair the parent.';
          draw();
        };
        $('#mp').onclick = function () {
          st.ingest = 'Kept';
          var ok = runChild('started again by the repair of parent run #' + parentRun);
          st.clean = ok ? 'Succeeded' : 'Failed'; st.report = ok ? 'Succeeded' : 'Upstream';
          $('#mp').disabled = ok;
          var v = $('#mv'); v.className = 'verdict ' + (ok ? 'good' : 'bad');
          v.innerHTML = ok ? '🩹 The repair re-ran the Run Job task, which started a <b>new run of the whole child job</b>: clean_orders ran again too. Put retries on the tasks <b>inside</b> the child if re-running everything is expensive.' : 'Still failing: the bug is still in the child.';
          draw();
        };
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'jb-modular', q: 'Two teams own ingestion and reporting. Each wants to test and deploy its part on its own, and the nightly flow must still run in order. What fits best?',
          options: ['One job with 80 tasks that both teams edit', 'Two jobs, and a parent job with Run Job tasks that calls them in order', 'Two jobs with schedules 30 minutes apart', 'A notebook that calls dbutils.notebook.run in a loop'], correct: 1,
          why: 'Run Job tasks let a parent job orchestrate child jobs that teams own, test and deploy separately. Fixed schedule offsets break as soon as one part runs late.' }));
      }
    ]
  });
})();
