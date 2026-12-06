/* Lakeflow Jobs storyboard, part 2: Run if, If/else and For each, Quartz cron schedules. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc, J = window.JB;
  var SC = window.JB_SCENES, seg = J.seg, onSeg = J.onSeg, hl = J.hl;

  // ════════════════════════════════════════════════════════════════ 4 ── Run if evaluator
  var CYC = ['S', 'F', 'X', 'U'], NAME = { S: '✓ Succeeded', F: '✗ Failed', X: '⤼ Excluded (skipped)', U: '⇣ Upstream failed' };
  var RES = { run: '<span class="jb-st ok">▶ runs</span>', Upstream: '<span class="jb-st bad">Upstream failed</span>', Excluded: '<span class="jb-st x">Excluded</span>' };
  SC.push({
    id: 'runif', icon: '🚦', title: 'Run if: does the task start?', sub: 'Set the outcome of three upstream tasks and read the answer for all six Run if conditions. Then join two If/else branches.',
    thumb: '<div class="jb-th"><span class="ok">A</span><span class="bad">B</span><span class="x">C</span><i>→</i><span>?</span></div>',
    steps: [
      function (el) {
        var ups = ['S', 'F', 'S'], pick = 'ALL_SUCCESS';
        var box = h(title('Three upstream tasks, <em>six rules</em>', 'Click an upstream task to change how it ended. Click a row to pick the rule of <span class="mono">report</span>.') +
          '<div class="jb-g2"><div><div class="jb-up" id="ru"></div><div class="jb-mt" id="rd"></div></div><div><table class="jb-t" id="rt"></table></div></div><div class="verdict" id="rv"></div>');
        el.appendChild(box);
        function draw() {
          var b = box.querySelector('#ru');
          b.innerHTML = ups.map(function (u, i) { return '<button class="' + u + '" data-i="' + i + '">' + ['ingest_a', 'ingest_b', 'ingest_c'][i] + '<br><b>' + NAME[u] + '</b></button>'; }).join('');
          b.querySelectorAll('button').forEach(function (x) { x.onclick = function () { var i = +x.dataset.i; ups[i] = CYC[(CYC.indexOf(ups[i]) + 1) % 4]; draw(); }; });
          var t = '<tr><th>run_if</th><th>UI name</th><th>report</th></tr>';
          J.RUNIF.forEach(function (r) { t += '<tr data-m="' + r[0] + '" style="cursor:pointer"' + (r[0] === pick ? ' class="jb-hl"' : '') + '><td class="mono">' + r[0] + '</td><td>' + r[1] + '</td><td>' + RES[J.evalRunIf(r[0], ups)] + '</td></tr>'; });
          box.querySelector('#rt').innerHTML = t;
          box.querySelectorAll('#rt tr[data-m]').forEach(function (tr) { tr.onclick = function () { pick = tr.dataset.m; draw(); }; });
          var res = J.evalRunIf(pick, ups);
          box.querySelector('#rd').innerHTML = hl('{"task_key": "report",\n "depends_on": [{"task_key": "ingest_a"},\n                {"task_key": "ingest_b"},\n                {"task_key": "ingest_c"}],\n "run_if": "' + pick + '"}');
          var why = { ALL_SUCCESS: 'needs every upstream task to succeed (the default).', AT_LEAST_ONE_SUCCESS: 'needs one success, whatever the others did.', NONE_FAILED: 'needs no failure and at least one task that ran. Skipped (excluded) upstream tasks are fine.',
            ALL_DONE: 'only needs every upstream task to be finished, whatever the result. Good for clean-up.', AT_LEAST_ONE_FAILED: 'runs only when something failed. Good for an alert or a rollback task.', ALL_FAILED: 'runs only when every upstream task failed.' };
          var v = box.querySelector('#rv');
          v.className = 'verdict ' + (res === 'run' ? 'good' : res === 'Upstream' ? 'bad' : '');
          v.innerHTML = '<b>' + J.RUNIF.filter(function (r) { return r[0] === pick; })[0][1] + '</b> ' + why[pick] + ' Here: report ' + (res === 'run' ? '<b>runs</b>.' : 'does not run, status <b>' + (res === 'Upstream' ? 'Upstream failed' : 'Excluded') + '</b>.');
        }
        draw();
      },
      function (el) {
        var outcome = 'false', bug = false, mode = 'ALL_SUCCESS';
        var box = h(title('Joining two <em>If/else branches</em>', 'The If/else task picks one branch; the other branch is skipped. Which Run if lets <span class="mono">publish</span> run either way?') +
          '<div class="jb-ctl"><span class="jb-lab">has_duplicates</span>' + seg('o', [['true', 'true'], ['false', 'false']], 'false') +
          '<label class="toggle"><input type="checkbox" id="jb2"><span class="sw"></span> dedupe has a bug</label><span class="jb-lab">publish runs if</span><select class="jb-in" id="jm">' +
          J.RUNIF.map(function (r) { return '<option value="' + r[0] + '">' + r[1] + '</option>'; }).join('') + '</select></div><div id="jd"></div><div class="verdict" id="jv"></div>');
        el.appendChild(box);
        function draw() {
          var st = { check: 'Succeeded' };
          st.dedupe = outcome === 'true' ? (bug ? 'Failed' : 'Succeeded') : 'Excluded';
          // publish depends on check (false outcome) and dedupe
          var fromCheck = outcome === 'false' ? 'S' : 'X';
          var r = J.evalRunIf(mode, [fromCheck, J.letter(st.dedupe)]);
          st.publish = r === 'run' ? 'Succeeded' : r;
          var N = [['check', 'check_duplicates', 'If/else condition', 10, 50], ['dedupe', 'drop_duplicates', 'depends on check (true)', 250, 6], ['publish', 'publish_gold', 'check (false) + dedupe', 490, 50]];
          var g = '<path class="jb-e t" d="M170 70 C210 70,210 30,248 30" marker-end="url(#jbah3)"/><text class="jb-el" x="196" y="40">true</text>' +
            '<path class="jb-e f" d="M170 80 C300 110,400 110,488 80" marker-end="url(#jbah3)"/><text class="jb-el" x="320" y="118">false</text>' +
            '<path class="jb-e" d="M410 30 C450 30,450 64,488 66" marker-end="url(#jbah3)"/>';
          N.forEach(function (n) {
            var s = st[n[0]];
            g += '<g class="jb-n ' + s + '"><rect x="' + n[3] + '" y="' + n[4] + '" width="160" height="52"/><text class="jb-tn" x="' + (n[3] + 8) + '" y="' + (n[4] + 17) + '">' + n[1] + '</text><text class="jb-tt" x="' + (n[3] + 8) + '" y="' + (n[4] + 31) + '">' + n[2] + '</text><text class="jb-ts" x="' + (n[3] + 8) + '" y="' + (n[4] + 46) + '" fill="' + J.COL[s] + '">' + J.LBL[s] + (n[0] === 'check' ? ' → ' + outcome : '') + '</text></g>';
          });
          box.querySelector('#jd').innerHTML = '<svg class="jb-dag" style="max-width:760px" viewBox="0 0 660 130"><defs><marker id="jbah3" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#8f897c"/></marker></defs>' + g + '</svg>';
          var v = box.querySelector('#jv'), ok = st.publish === 'Succeeded';
          v.className = 'verdict ' + (ok ? 'good' : 'bad');
          v.innerHTML = 'publish: <b>' + J.LBL[st.publish] + '</b>. ' + (mode === 'NONE_FAILED' ? (ok ? '<b>None failed</b> is the join rule: one branch was skipped, nothing failed, at least one upstream ran.' : 'Right rule, but dedupe failed, so publish must not run.') :
            mode === 'ALL_SUCCESS' ? 'With <b>All succeeded</b> one branch is always skipped, so publish never runs. Try <b>None failed</b>.' :
            mode === 'ALL_DONE' ? (bug && outcome === 'true' ? 'All done runs publish even though dedupe <b>failed</b>: bad data would be published.' : 'It runs, but it would also run after a failure. Too loose for a join.') : 'Flip the outcome and the bug: does this rule always do the right thing?');
        }
        onSeg(box, 'o', function (v) { outcome = v; draw(); });
        box.querySelector('#jb2').onchange = function (e) { bug = e.target.checked; draw(); };
        box.querySelector('#jm').onchange = function (e) { mode = e.target.value; draw(); };
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'jb-runif', q: 'A clean-up task must run after three load tasks finish, even if some of them failed. Which Run if do you set?',
          options: ['All succeeded', 'None failed', 'All done', 'At least one succeeded'], correct: 2,
          why: 'All done only needs every dependency to be finished, whatever the result. None failed and All succeeded would skip the clean-up after a failure.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 5 ── If/else and For each
  var OPS = [['EQUAL_TO', '=='], ['NOT_EQUAL', '!='], ['GREATER_THAN', '>'], ['GREATER_THAN_OR_EQUAL', '>='], ['LESS_THAN', '<'], ['LESS_THAN_OR_EQUAL', '<=']];
  SC.push({
    id: 'branch', icon: '🔀', title: 'If/else and For each', sub: 'Compare a task value the way the condition task does, then loop over inputs with a concurrency setting and watch the timeline.',
    thumb: '<div class="jb-th"><span>bad_rows &gt; 0</span><i>→</i><span class="ok">true</span><span class="x">false</span></div>',
    steps: [
      function (el) {
        var box = h(title('The <em>If/else</em> condition task', 'The left operand is a task value from <span class="mono">quality_check</span>. Type values and watch how the comparison works.') +
          '<div class="jb-ctl"><span class="jb-ref">{{tasks.quality_check.values.bad_rows}}</span><span class="jb-lab">its value</span><input class="jb-in" id="bl" value="12.0" size="8">' +
          '<select class="jb-in" id="bo">' + OPS.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join('') + '</select><input class="jb-in" id="br" value="12" size="8"></div>' +
          '<div class="jb-g2"><div><div class="jb-branch" id="bb"></div><div class="verdict" id="bv"></div></div><div id="bj"></div></div>');
        el.appendChild(box);
        var $ = function (s) { return box.querySelector(s); };
        function num(x) { var t = String(x).trim(); return t !== '' && isFinite(Number(t)) ? Number(t) : NaN; }
        function draw() {
          var l = $('#bl').value, r = $('#br').value, op = $('#bo').value, res, err = '';
          if (op === 'EQUAL_TO' || op === 'NOT_EQUAL') { res = (l === r) === (op === 'EQUAL_TO'); }
          else {
            var a = num(l), b = num(r);
            if (isNaN(a) || isNaN(b)) err = 'a numeric operator needs two numbers: the condition task <b>fails</b>.';
            else res = op === 'GREATER_THAN' ? a > b : op === 'GREATER_THAN_OR_EQUAL' ? a >= b : op === 'LESS_THAN' ? a < b : a <= b;
          }
          $('#bb').innerHTML = '<div class="jb-box' + (res === true ? ' jb-pop' : ' jb-off') + '"><b>true →</b> quarantine_rows<br><span class="jb-small">' + (res === true ? '▶ runs' : 'Excluded') + '</span></div>' +
            '<div class="jb-box' + (res === false ? ' jb-pop' : ' jb-off') + '"><b>false →</b> publish_gold<br><span class="jb-small">' + (res === false ? '▶ runs' : 'Excluded') + '</span></div>';
          var v = $('#bv');
          if (err) { v.className = 'verdict bad'; v.innerHTML = err; }
          else {
            v.className = 'verdict good';
            v.innerHTML = 'Outcome: <b>' + res + '</b>. ' + (op === 'EQUAL_TO' || op === 'NOT_EQUAL' ? '<b>==</b> and <b>!=</b> compare <b>strings</b>: "' + esc(l) + '" vs "' + esc(r) + '". A boolean task value arrives as the string "true" or "false".' : 'Numeric operators compare <b>numbers</b>: ' + num(l) + ' vs ' + num(r) + '.');
          }
          $('#bj').innerHTML = hl('{"task_key": "is_dirty",\n "depends_on": [{"task_key": "quality_check"}],\n "condition_task": {\n   "op": "' + op + '",\n   "left": "{{tasks.quality_check.values.bad_rows}}",\n   "right": "' + r.replace(/"/g, '\\"') + '"}}\n\n{"task_key": "quarantine_rows",\n "depends_on": [{"task_key": "is_dirty",\n                 "outcome": "true"}], …}');
        }
        ['#bl', '#br'].forEach(function (s) { $(s).oninput = draw; });
        $('#bo').onchange = draw;
        draw();
      },
      function (el) {
        var box = h(title('<em>For each</em>: one nested task, many inputs', 'Edit the inputs (a JSON array), set the concurrency, make one iteration fail, then press ▶.') +
          '<div class="jb-g2"><div><div class="jb-small">inputs</div><textarea class="jb-in" id="fi" rows="2" style="width:100%">["EMEA", "North America", "APAC", "LATAM", "EMEA-East", "Nordics"]</textarea></div>' +
          '<div><div class="jb-small">concurrency <b id="fcv">2</b></div><input type="range" id="fc" min="1" max="8" value="2" style="width:100%"><div class="jb-small">this iteration fails <select class="jb-in" id="ff"></select></div></div></div>' +
          '<div class="jb-ctl"><button class="btn acc" id="fp">▶ Run the For each task</button><span class="jb-kv">nested parameter <b>region = <span id="fref">{{input}}</span></b></span><span class="jb-kv">status <b id="fs">–</b></span><span class="jb-kv">elapsed <b id="ft">–</b></span></div>' +
          '<div id="fg"></div><div class="jb-iters" id="fit"></div><div class="verdict" id="fv">Inputs and concurrency decide how long the loop takes. Press ▶.</div>');
        el.appendChild(box);
        var $ = function (s) { return box.querySelector(s); }, items = [], timer = null, now = 0, plan = [];
        function parse() {
          var v;
          try { v = JSON.parse($('#fi').value); } catch (e) { return 'Not valid JSON: ' + e.message; }
          if (!Array.isArray(v)) return 'Inputs must be a JSON array.';
          if (!v.length) return 'The array is empty: the For each task has nothing to do.';
          items = v; return '';
        }
        function label(x) { return typeof x === 'object' && x !== null ? JSON.stringify(x) : String(x); }
        function schedule() {
          var c = +$('#fc').value, slots = [], out = [], fail = $('#ff').value;
          for (var i = 0; i < c; i++) slots.push(0);
          items.forEach(function (it, i) {
            var s = slots.indexOf(Math.min.apply(null, slots)), d = 2 + J.hash(label(it)) % 4;
            out.push({ i: i, it: it, lane: s, t0: slots[s], t1: slots[s] + d, bad: String(i) === fail });
            slots[s] += d;
          });
          return out;
        }
        function draw() {
          var err = parse(), c = +$('#fc').value; $('#fcv').textContent = c;
          $('#fi').classList.toggle('jb-err', !!err);
          if (err) { $('#fv').className = 'verdict bad'; $('#fv').textContent = err; $('#fg').innerHTML = ''; $('#fit').innerHTML = ''; return; }
          var obj = typeof items[0] === 'object' && items[0] !== null;
          $('#fref').textContent = obj ? '{{input.' + (Object.keys(items[0])[0] || 'key') + '}}' : '{{input}}';
          var ff = $('#ff'), keep = ff.value;
          ff.innerHTML = '<option value="">none</option>' + items.map(function (it, i) { return '<option value="' + i + '">' + esc(label(it)) + '</option>'; }).join('');
          ff.value = keep && +keep < items.length ? keep : '';
          plan = schedule();
          var end = Math.max.apply(null, plan.map(function (p) { return p.t1; })), W = 760, X = function (t) { return 70 + t / Math.max(end, 1) * (W - 80); }, lanes = Math.min(c, items.length), g = '';
          for (var l = 0; l < lanes; l++) g += '<text class="lane" x="0" y="' + (22 + l * 30) + '">slot ' + (l + 1) + '</text>';
          plan.forEach(function (p) {
            if (now <= p.t0) return;
            var t1 = Math.min(now, p.t1), done = now >= p.t1;
            g += '<rect class="jb-bar ' + (done ? (p.bad ? 'bad' : 'ok') : 'run') + '" x="' + X(p.t0) + '" y="' + (8 + p.lane * 30) + '" width="' + Math.max(2, X(t1) - X(p.t0) - 2) + '" height="22"/><text class="bl" x="' + (X(p.t0) + 4) + '" y="' + (23 + p.lane * 30) + '">' + esc(label(p.it).slice(0, 14)) + '</text>';
          });
          if (now > 0) g += '<line class="now" x1="' + X(Math.min(now, end)) + '" y1="2" x2="' + X(Math.min(now, end)) + '" y2="' + (lanes * 30 + 6) + '"/>';
          $('#fg').innerHTML = '<svg class="jb-tl" viewBox="0 0 ' + W + ' ' + (lanes * 30 + 12) + '">' + g + '</svg>';
          $('#fit').innerHTML = plan.map(function (p) { var k = obj ? (Object.keys(p.it)[0] || 'key') : null; return '<span>#' + p.i + ' region = ' + esc(obj ? String(p.it[k]) : label(p.it)) + '</span>'; }).join('');
          $('#ft').textContent = now ? Math.min(now, end).toFixed(1) + ' / ' + end + ' min' : end + ' min planned';
          if (now >= end) {
            var bad = plan.filter(function (p) { return p.bad; }).length;
            $('#fs').textContent = bad ? 'FAILED' : 'SUCCESS';
            $('#fv').className = 'verdict ' + (bad ? 'bad' : 'good');
            $('#fv').innerHTML = items.length + ' iterations, concurrency ' + c + ': ' + end + ' minutes. ' + (bad ? '<b>One iteration failed, so the For each task failed</b> and its downstream tasks follow their Run if rules.' : 'Downstream tasks depend on the <b>For each task</b>, never on the nested task.') + ' Raise the concurrency: fewer minutes, more parallel compute.';
          } else if (!now) { $('#fs').textContent = '–'; $('#fv').className = 'verdict'; $('#fv').innerHTML = items.length + ' iterations. Default concurrency is 1: one after the other.'; }
        }
        $('#fp').onclick = function () {
          clearInterval(timer); now = 0; draw();
          var end = Math.max.apply(null, plan.map(function (p) { return p.t1; }));
          $('#fs').textContent = 'RUNNING';
          timer = setInterval(function () { if (!box.isConnected) { clearInterval(timer); return; } now += 0.25; if (now >= end) { now = end; clearInterval(timer); } draw(); }, 90);
        };
        ['#fi', '#fc'].forEach(function (s) { $(s).oninput = function () { clearInterval(timer); now = 0; draw(); }; });
        $('#ff').onchange = function () { clearInterval(timer); now = 0; draw(); };
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'jb-branch', q: 'A task value has_duplicates was set to the Python boolean True. Which If/else condition takes the true branch when there are duplicates?',
          options: ['{{tasks.t.values.has_duplicates}} == "True"', '{{tasks.t.values.has_duplicates}} == true', '{{tasks.t.values.has_duplicates}} > 0', 'has_duplicates == 1'], correct: 1,
          why: 'Boolean task values are serialized as the strings "true" and "false", and == compares strings. "True" with a capital T does not match, and > needs numbers.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 6 ── Quartz cron builder
  var DOWN = { SUN: 1, MON: 2, TUE: 3, WED: 4, THU: 5, FRI: 6, SAT: 7 }, MONN = { JAN: 1, FEB: 2, MAR: 3, APR: 4, MAY: 5, JUN: 6, JUL: 7, AUG: 8, SEP: 9, OCT: 10, NOV: 11, DEC: 12 };
  var FIELDS = [['seconds', 0, 59, null], ['minutes', 0, 59, null], ['hours', 0, 23, null], ['day of month', 1, 31, null], ['month', 1, 12, MONN], ['day of week', 1, 7, DOWN], ['year (optional)', 1970, 2099, null]];
  var PRE = [['0 0 2 * * ?', 'daily 02:00'], ['0 0/15 * * * ?', 'every 15 min'], ['0 30 6 ? * MON-FRI', 'weekdays 06:30'], ['0 0 3 1 * ?', '1st of month'], ['0 30 2 * * ?', '02:30 daily'], ['0 2 * * *', 'unix style ✗']];
  var ZONES = ['UTC', 'Europe/Budapest', 'America/New_York', 'Asia/Tokyo', 'Australia/Sydney'];
  var REFS = [['2026-03-27T12:00:00Z', 'Fri 27 Mar 2026 12:00 UTC (EU clocks change on Sunday)'], ['2026-12-06T10:00:00Z', 'Sun 6 Dec 2026 10:00 UTC']];
  function parseField(txt, f) {
    var min = f[1], max = f[2], names = f[3], out = {};
    txt = txt.trim().toUpperCase();
    if (txt === '*' || txt === '?') return { any: txt };
    if (/[LW#]/.test(txt)) return { err: 'L, W and # are valid Quartz, but this simulator does not evaluate them' };
    var parts = txt.split(',');
    for (var i = 0; i < parts.length; i++) {
      var p = parts[i], step = 1, m = /^(.*)\/(\d+)$/.exec(p);
      if (m) { p = m[1]; step = +m[2]; if (!step) return { err: 'a step of 0' }; }
      var a, b;
      var val = function (x) { if (names && x in names) return names[x]; return /^\d+$/.test(x) ? +x : NaN; };
      if (p === '*') { a = min; b = max; }
      else if (p.indexOf('-') > 0) { var ab = p.split('-'); a = val(ab[0]); b = val(ab[1]); }
      else { a = val(p); b = m ? max : a; }
      if (isNaN(a) || isNaN(b)) return { err: '"' + parts[i] + '" is not a value' };
      if (a < min || b > max || a > b) return { err: parts[i] + ' is outside ' + min + '-' + max };
      for (var v = a; v <= b; v += step) out[v] = 1;
    }
    return { set: Object.keys(out).map(Number).sort(function (x, y) { return x - y; }) };
  }
  var FMT = {};
  function offset(t, tz) {
    var f = FMT[tz] || (FMT[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    var p = {}; f.formatToParts(new Date(t)).forEach(function (x) { p[x.type] = +x.value || x.value; });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - Math.floor(t / 1000) * 1000;
  }
  SC.push({
    id: 'cron', icon: '⏰', title: 'Quartz cron: the next runs', sub: 'Type a Quartz cron expression (seconds first), pick a time zone, and see the next six run times in local time and in UTC.',
    thumb: '<div class="jb-th"><span>0 0 2 * * ?</span><i>→</i><span class="ok">02:00 daily</span></div>',
    steps: [
      function (el) {
        var box = h(title('Build a <em>schedule</em>', 'Quartz has 6 or 7 fields: <b>seconds</b> minutes hours day-of-month month day-of-week [year]. One of the two day fields must be <b>?</b>.') +
          '<div class="jb-ctl">' + PRE.map(function (p) { return '<button class="btn" data-p="' + p[0] + '">' + p[1] + '</button>'; }).join('') + '</div>' +
          '<div class="jb-ctl"><input class="jb-in" id="cx" value="0 0 2 * * ?" size="26" style="font-size:16px"><select class="jb-in" id="cz">' + ZONES.map(function (z) { return '<option>' + z + '</option>'; }).join('') + '</select>' +
          '<span class="jb-lab">from</span><select class="jb-in" id="cn">' + REFS.map(function (r) { return '<option value="' + r[0] + '">' + r[1] + '</option>'; }).join('') + '</select></div>' +
          '<div class="jb-cron" id="cf"></div><div class="jb-g2 jb-mt"><div><div class="jb-box"><h4>next runs</h4><div class="jb-nexts" id="cl"></div></div><div class="verdict" id="cv"></div></div><div id="cj"></div></div>');
        el.appendChild(box);
        var $ = function (s) { return box.querySelector(s); };
        function describe(fs) {
          var one = function (x) { return x.set && x.set.length === 1; }, z = function (n) { return (n < 10 ? '0' : '') + n; };
          var t = one(fs[0]) && one(fs[1]) && one(fs[2]) ? 'at ' + z(fs[2].set[0]) + ':' + z(fs[1].set[0]) + ':' + z(fs[0].set[0]) :
            ['second', 'minute', 'hour'].map(function (n, i) { return fs[i].any ? 'every ' + n : n + ' ' + fs[i].set.slice(0, 6).join(',') + (fs[i].set.length > 6 ? '…' : ''); }).join(', ');
          var dn = ['', 'SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
          var d = fs[5].set ? 'on ' + fs[5].set.map(function (x) { return dn[x]; }).join(',') : fs[3].set ? 'on day ' + fs[3].set.join(',') + ' of the month' : 'every day';
          var m = fs[4].set ? ' in month ' + fs[4].set.join(',') : '';
          return t + ', ' + d + m;
        }
        function draw() {
          var parts = $('#cx').value.trim().split(/\s+/), v = $('#cv'), tz = $('#cz').value;
          $('#cf').innerHTML = FIELDS.map(function (f, i) { return '<label>' + f[0] + '<input class="jb-in" data-i="' + i + '" value="' + esc(parts[i] || '') + '"></label>'; }).join('');
          $('#cf').querySelectorAll('input').forEach(function (inp) {
            inp.onchange = function () { var ps = FIELDS.map(function (f, i) { return (box.querySelector('#cf input[data-i="' + i + '"]').value || '').trim(); }); while (ps.length > 6 && !ps[ps.length - 1]) ps.pop(); $('#cx').value = ps.join(' '); draw(); };
          });
          var fail = function (msg) { v.className = 'verdict bad'; v.innerHTML = msg; $('#cl').innerHTML = '<span class="jb-small">no runs</span>'; $('#cx').classList.add('jb-err'); };
          $('#cx').classList.remove('jb-err');
          $('#cj').innerHTML = hl('{"schedule": {\n   "quartz_cron_expression": "' + esc(parts.join(' ')) + '",\n   "timezone_id": "' + tz + '",\n   "pause_status": "UNPAUSED"}}');
          if (parts.length === 5) return fail('5 fields is <b>Unix cron</b>. Quartz starts with <b>seconds</b>: "0 2 * * *" becomes <b>0 0 2 * * ?</b>.');
          if (parts.length < 6 || parts.length > 7) return fail('Quartz needs 6 or 7 fields, you have ' + parts.length + '.');
          var fs = [];
          for (var i = 0; i < parts.length; i++) { var r = parseField(parts[i], FIELDS[i]); if (r.err) return fail('<b>' + FIELDS[i][0] + '</b>: ' + r.err + '.'); fs.push(r); }
          if (parts.length === 6) fs.push({ any: '*' });
          if (fs[0].any || fs[1].any || fs[2].any) { if (fs[0].any === '?' || fs[1].any === '?' || fs[2].any === '?') return fail('? is only for the day fields.'); }
          var q3 = fs[3].any === '?', q5 = fs[5].any === '?';
          if (q3 === q5) return fail(q3 ? 'Only one of day-of-month and day-of-week may be <b>?</b>.' : 'Set <b>?</b> in day-of-month or in day-of-week: Quartz does not combine both.');
          var start = Date.parse($('#cn').value), out = [], has = function (f, x) { return f.any || f.set.indexOf(x) >= 0; };
          var off0 = offset(start, tz), wall0 = new Date(start + off0), day = Date.UTC(wall0.getUTCFullYear(), wall0.getUTCMonth(), wall0.getUTCDate());
          var H = fs[2].set || range(0, 23), M = fs[1].set || range(0, 59), Sx = fs[0].set || range(0, 59);
          for (var dd = 0; dd < 800 && out.length < 6; dd++) {
            var dt = new Date(day + dd * 864e5), y = dt.getUTCFullYear(), mo = dt.getUTCMonth() + 1, dm = dt.getUTCDate(), dw = dt.getUTCDay() + 1;
            if (!has(fs[4], mo) || !has(fs[6], y) || (!q3 && !has(fs[3], dm)) || (!q5 && !has(fs[5], dw))) continue;
            for (var a = 0; a < H.length && out.length < 6; a++) for (var b = 0; b < M.length && out.length < 6; b++) for (var c = 0; c < Sx.length && out.length < 6; c++) {
              var wall = Date.UTC(y, mo - 1, dm, H[a], M[b], Sx[c]), o1 = offset(wall - offset(wall, tz), tz), utc = wall - o1;
              if (utc > start) out.push([wall, utc, o1, utc + offset(utc, tz) !== wall]);
            }
          }
          var z = function (n) { return (n < 10 ? '0' : '') + n; }, f = function (t) { var d = new Date(t); return ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] + ' ' + d.getUTCFullYear() + '-' + z(d.getUTCMonth() + 1) + '-' + z(d.getUTCDate()) + ' ' + z(d.getUTCHours()) + ':' + z(d.getUTCMinutes()) + ':' + z(d.getUTCSeconds()); };
          if (!out.length) return fail('This expression never fires in the next two years.');
          $('#cl').innerHTML = '<div><b>' + tz + '</b><b>UTC</b></div>' + out.map(function (r) { var dst = r[2] !== out[0][2]; if (r[3]) return '<div class="dst" style="color:#bf3b2f"><span>' + f(r[0]) + '</span><span>⚠ no such local time</span></div>'; return '<div' + (dst ? ' class="dst"' : '') + '><span>' + f(r[0]) + '</span><span>' + f(r[1]) + (dst ? ' ⚑' : '') + '</span></div>'; }).join('');
          var dstMsg = out.some(function (r) { return r[2] !== out[0][2]; }) ? ' ⚑ The UTC time shifts: a daylight-saving change happens in ' + tz + '. The schedule follows the <b>local</b> time.' : '';
          if (out.some(function (r) { return r[3]; })) dstMsg += ' ⚠ On the day the clocks jump forward, this local time does not exist. Avoid schedules between 02:00 and 03:00 in time zones with daylight saving, or use UTC.';
          var gap = out.length > 1 ? (out[1][1] - out[0][1]) / 1000 : 0;
          v.className = 'verdict ' + (gap && gap < 10 ? 'warn' : 'good');
          v.innerHTML = '✓ Runs ' + describe(fs) + ' (' + tz + ').' + dstMsg + (gap && gap < 10 ? ' Runs closer than 10 seconds apart are not possible: Databricks keeps at least 10 seconds between scheduled runs.' : '');
        }
        function range(a, b) { var r = []; for (var i = a; i <= b; i++) r.push(i); return r; }
        box.querySelectorAll('[data-p]').forEach(function (b) { b.onclick = function () { $('#cx').value = b.dataset.p; draw(); }; });
        $('#cx').oninput = draw; $('#cz').onchange = draw; $('#cn').onchange = draw;
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'jb-cron', q: 'Which Quartz cron expression runs a job at 06:30 on weekdays?',
          options: ['30 6 * * 1-5', '0 30 6 ? * MON-FRI', '0 6 30 ? * MON-FRI', '0 30 6 * * MON-FRI'], correct: 1,
          why: 'Quartz fields are seconds, minutes, hours, day-of-month, month, day-of-week. One day field must be ?. The first option is 5-field Unix cron, the third swaps minutes and hours, the last sets both day fields.' }));
      }
    ]
  });
})();
