/* DevOps storyboard, part 1: shared helpers, the testing pyramid and a pytest runner. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, esc = S.esc;
  var SC = window.DV_SCENES = [];

  // ---------------------------------------------------------------- helpers shared by all parts
  var KW = /\b(def|return|import|from|as|assert|class|for|in|if|elif|else|None|True|False|with|yield|try|except|raise|lambda|SELECT|FROM|WHERE|GROUP BY|CREATE|OR|REFRESH|MATERIALIZED|VIEW|TABLE|AS|ON|run|uses|name|with|steps|env|jobs)\b/g;
  function code(src, cls) {
    var s = esc(src).replace(/(#[^\n]*)/g, '<span class="cm">$1</span>');
    s = s.replace(/('[^'\n]*'|"[^"\n]*")(?![^<]*<\/span>)/g, '<span class="st">$1</span>');
    s = s.replace(/\b(def|return|import|from|assert|class|for|in|if|elif|else|None|True|False|with|yield|try|except|raise|lambda)\b(?![^<]*<\/span>)/g, '<span class="kw">$1</span>');
    return '<pre class="dv-code' + (cls ? ' ' + cls : '') + '">' + s + '</pre>';
  }
  function yaml(src, hl) {
    // simple YAML highlighter: keys, comments, ${...} references
    var s = esc(src).split('\n').map(function (line, i) {
      var l = line.replace(/(#.*)$/, '<span class="cm">$1</span>');
      l = l.replace(/^(\s*-?\s*)([A-Za-z_][\w.-]*):/, '$1<span class="kw">$2</span>:');
      l = l.replace(/(\$\{[^}]+\})/g, '<span class="nu">$1</span>');
      return hl && hl.indexOf(i + 1) >= 0 ? '<span class="hl">' + l + '</span>' : l;
    }).join('\n');
    return s;
  }
  function seg(name, opts, cur) {
    return '<span class="dv-seg" data-seg="' + name + '">' + opts.map(function (o) {
      return '<button data-v="' + o[0] + '"' + (String(o[0]) === String(cur) ? ' class="dv-on"' : '') + '>' + o[1] + '</button>';
    }).join('') + '</span>';
  }
  function onSeg(box, name, fn) {
    box.querySelectorAll('[data-seg="' + name + '"] button').forEach(function (b) {
      b.onclick = function () {
        box.querySelectorAll('[data-seg="' + name + '"] button').forEach(function (x) { x.classList.toggle('dv-on', x === b); });
        fn(b.dataset.v);
      };
    });
  }
  function json(o) {
    return esc(JSON.stringify(o, null, 2)).replace(/(&quot;[^&]*?&quot;)(\s*:)/g, '<span class="kw">$1</span>$2')
      .replace(/: (&quot;.*?&quot;)/g, ': <span class="st">$1</span>').replace(/: (-?\d+(\.\d+)?|true|false|null)/g, ': <span class="nu">$1</span>');
  }
  function tabs(box, sel, names, render) {
    var el = box.querySelector(sel), cur = names[0][0];
    function draw() {
      el.innerHTML = '<div class="dv-tabs">' + names.map(function (n) { return '<button data-t="' + n[0] + '"' + (n[0] === cur ? ' class="dv-on"' : '') + '>' + n[1] + '</button>'; }).join('') + '</div><div class="dv-tabbody"></div>';
      el.querySelectorAll('.dv-tabs button').forEach(function (b) { b.onclick = function () { cur = b.dataset.t; draw(); }; });
      el.querySelector('.dv-tabbody').innerHTML = render(cur);
    }
    draw();
    return { redraw: draw, set: function (t) { cur = t; draw(); } };
  }
  window.DVH = { code: code, yaml: yaml, seg: seg, onSeg: onSeg, json: json, tabs: tabs };

  // ════════════════════════════════════════════════════════════════ 1 ── testing pyramid
  var TESTS = [
    ['order_size(499.99) returns "medium"', 'u', 'One function, a few rows built in the test, no tables. Runs in milliseconds.'],
    ['clean_orders drops TEST and CANCELLED rows from a 6-row DataFrame', 'u', 'Still one function in isolation. The input DataFrame is created inside the test.'],
    ['The schema of parse_raw_orders output matches the contract', 'u', 'assertSchemaEqual on the output of one function: a unit test.'],
    ['The ingest task writes orders_silver and the row count matches the landed file', 'i', 'Two components together: the ingest code and a real table in the dev catalog.'],
    ['Every product_id in orders_silver exists in dim_product', 'i', 'A data check across two tables after the pipeline ran: an integration test (also a data quality check).'],
    ['The pipeline update fails when an expectation ON VIOLATION FAIL UPDATE is broken', 'i', 'Expectations run inside the pipeline with real data: integration level.'],
    ['The whole nightly job runs in staging on prod-sized data and the dashboard shows numbers', 'e', 'The whole system end to end, in a prod-like environment. Slow and expensive, so you have few of these.'],
    ['After deploy to prod, a smoke run of the job finishes in under 20 minutes', 'e', 'End-to-end check of the real system after a release: system level.']
  ];
  var LAY = { u: 'Unit', i: 'Integration', e: 'System / end-to-end' };
  SC.push({
    id: 'pyramid', icon: '🔺', title: 'The testing pyramid', sub: 'Sort tests into unit, integration and system. Then build a test suite and watch its run time and cost.',
    thumb: '<div class="dv-pyr" style="width:170px"><div class="dv-lay s" style="padding:2px"><small>system</small></div><div class="dv-lay i" style="padding:2px"><small>integration</small></div><div class="dv-lay u" style="padding:2px"><small>unit</small></div></div>',
    steps: [
      function (el) {
        var box = h(title('Where does each test <em>belong?</em>', 'Pick a level for each test. The pyramid fills as you go. Wide at the bottom: many fast tests. Narrow at the top: few slow ones.') +
          '<div class="dv-g2w"><div class="dv-scn" id="ps"></div><div><div class="dv-pyr" id="pp"></div><div class="verdict" id="pv">8 tests to place.</div></div></div>');
        el.appendChild(box);
        var ans = {};
        function draw() {
          box.querySelector('#ps').innerHTML = TESTS.map(function (t, i) {
            var a = ans[i], st = a ? (a === t[1] ? ' ok' : ' no') : '';
            return '<div class="dv-row' + st + '"><div>' + t[0] + (a ? '<small>' + (a === t[1] ? '✓ ' : '✗ It is <b>' + LAY[t[1]].toLowerCase() + '</b>. ') + t[2] + '</small>' : '') + '</div>' +
              seg('t' + i, [['u', 'unit'], ['i', 'integration'], ['e', 'system']], a || '') + '</div>';
          }).join('');
          TESTS.forEach(function (t, i) { onSeg(box, 't' + i, function (v) { ans[i] = v; draw(); }); });
          var chips = { u: [], i: [], e: [] };
          Object.keys(ans).forEach(function (i) { if (ans[i] === TESTS[i][1]) chips[ans[i]].push('#' + (+i + 1)); });
          box.querySelector('#pp').innerHTML = [['e', 's', 'slow · costly · few'], ['i', 'i', 'minutes · real tables'], ['u', 'u', 'milliseconds · many']].map(function (l) {
            return '<div class="dv-lay ' + l[1] + '"><b>' + LAY[l[0]] + '</b><span class="dv-small">' + l[2] + '</span><div class="dv-chips">' + chips[l[0]].map(function (c) { return '<span>' + c + '</span>'; }).join('') + '</div></div>';
          }).join('');
          var n = Object.keys(ans).length, ok = Object.keys(ans).filter(function (i) { return ans[i] === TESTS[i][1]; }).length, v = box.querySelector('#pv');
          v.className = 'verdict' + (n === 8 ? (ok === 8 ? ' good' : ' bad') : '');
          v.innerHTML = n < 8 ? (8 - n) + ' tests left to place. ' + ok + ' right so far.' : ok === 8 ? '✅ All 8 right. Rule of thumb: if the test builds its own tiny DataFrame and calls one function, it is a unit test. If it needs real tables, a pipeline or a job, it is higher up.' : ok + ' of 8 right. Read the notes under the red rows and try again.';
        }
        draw();
      },
      function (el) {
        var box = h(title('Build a <em>test suite</em>', 'Every pull request runs the whole suite. Change the mix and watch the feedback time and the monthly compute bill for 200 pull requests.') +
          '<div class="dv-g2"><div id="cc"></div><div id="cr"></div></div>');
        el.appendChild(box);
        var n = { u: 40, i: 6, e: 1 }, COST = { u: [0.4, 0], i: [45, 0.03], e: [600, 0.9] };
        function draw() {
          box.querySelector('#cc').innerHTML = [['u', 'unit tests', '0.4 s each, no cluster'], ['i', 'integration tests', '45 s each, real tables'], ['e', 'system tests', '10 min each, full job']].map(function (r) {
            return '<div class="dv-count"><span>' + r[1] + '<br><small class="dv-small">' + r[2] + '</small></span><button data-k="' + r[0] + '" data-d="-1">−</button><b>' + n[r[0]] + '</b><button data-k="' + r[0] + '" data-d="1">+</button><span></span></div>';
          }).join('') + '<div class="dv-ctl"><button class="btn" id="cp">pyramid 60 / 8 / 1</button><button class="btn" id="ci">ice-cream cone 5 / 10 / 12</button></div>';
          box.querySelectorAll('#cc button[data-k]').forEach(function (b) { b.onclick = function () { n[b.dataset.k] = Math.max(0, Math.min(99, n[b.dataset.k] + (+b.dataset.d) * (b.dataset.k === 'u' ? 5 : 1))); draw(); }; });
          box.querySelector('#cp').onclick = function () { n = { u: 60, i: 8, e: 1 }; draw(); };
          box.querySelector('#ci').onclick = function () { n = { u: 5, i: 10, e: 12 }; draw(); };
          var secs = n.u * COST.u[0] + n.i * COST.i[0] + n.e * COST.e[0];
          var usd = 200 * (n.i * COST.i[1] + n.e * COST.e[1]);
          var mins = secs / 60, cone = n.e > n.i || n.i > n.u;
          box.querySelector('#cr').innerHTML = '<div class="dv-box"><h4>Feedback per pull request</h4><div class="dv-meter"><i style="width:' + Math.min(100, mins / 1.5) + '%;background:' + (mins > 30 ? 'var(--red)' : mins > 10 ? 'var(--gold)' : 'var(--green)') + '"></i></div><div class="dv-small">' + (mins < 1 ? Math.round(secs) + ' seconds' : mins.toFixed(1) + ' minutes') + ' until the developer knows if the change is good</div>' +
            '<h4 class="mt" style="margin-top:10px">Compute for 200 PRs a month</h4><div class="dv-meter"><i style="width:' + Math.min(100, usd / 30) + '%"></i></div><div class="dv-small">about $' + Math.round(usd) + ' (illustrative prices)</div>' +
            '<h4 style="margin-top:10px">Shape</h4><div class="dv-pyr">' + [['e', 's'], ['i', 'i'], ['u', 'u']].map(function (l) { return '<div class="dv-lay ' + l[1] + '" style="width:' + Math.max(12, Math.min(96, 10 + n[l[0]] * (l[0] === 'u' ? 1.4 : 7))) + '%"><b>' + n[l[0]] + '</b></div>'; }).join('') + '</div></div>' +
            '<div class="verdict ' + (cone ? 'bad' : 'good') + '">' + (cone ? '🍦 An <b>ice-cream cone</b>: most checks are slow and expensive, so developers wait and the bill grows. Push logic down into small functions you can unit test.' : '🔺 A healthy <b>pyramid</b>: most bugs are caught by fast unit tests; a few integration tests check that the parts fit; one system test proves the whole job works.') + '</div>';
        }
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'dv-pyr', q: 'A test reads the real `orders_silver` table in the dev catalog after the pipeline ran and checks that `order_id` is unique. What kind of test is it?',
          options: ['A unit test', 'An integration test (a data quality check on real output)', 'A system test of the whole platform', 'Not a test, only monitoring'], correct: 1,
          why: 'It needs the pipeline and a real table, so it is above the unit level. It checks one output, not the full end-to-end business flow, so it is an integration test.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 2 ── pytest runner
  // the functions under test, in JS, with switchable bugs
  function orderSize(a, bug) { if (a === null) return 'unknown'; if (bug ? a > 500 : a >= 500) return 'large'; if (a >= 100) return 'medium'; return 'small'; }
  function netAmount(q, p, d, bug) { return Math.round((bug ? q * p : q * p * (1 - d)) * 100) / 100; }
  function cleanOrders(rows, bug) {
    var seen = {}, out = [];
    rows.forEach(function (r) {
      var st = bug === 'trim' ? r.status.toUpperCase() : r.status.trim().toUpperCase();
      if (['COMPLETED', 'OPEN'].indexOf(st) < 0 || !(r.quantity > 0)) return;
      if (bug !== 'dedupe') { if (seen[r.order_id]) return; seen[r.order_id] = 1; }
      out.push(r.order_id);
    });
    return out;
  }
  var CLEAN_IN = [{ order_id: 1, status: 'COMPLETED', quantity: 2 }, { order_id: 2, status: ' open', quantity: 1 }, { order_id: 3, status: 'TEST', quantity: 1 },
    { order_id: 4, status: 'CANCELLED', quantity: 3 }, { order_id: 5, status: 'COMPLETED', quantity: -1 }, { order_id: 1, status: 'COMPLETED', quantity: 2 }];
  var PT = [
    { name: 'test_order_size_boundaries', file: 'test_transforms.py', fn: 'size', run: function (b) {
      var ins = [99.99, 100, 499.99, 500, null], exp = ['small', 'medium', 'medium', 'large', 'unknown'];
      var act = ins.map(function (a) { return orderSize(a, b.size); });
      return { act: ins.map(function (a, i) { return 'Row(net_amount=' + (a === null ? 'None' : (Number.isInteger(a) ? a.toFixed(1) : String(a))) + ", size='" + act[i] + "')"; }),
        exp: ins.map(function (a, i) { return 'Row(net_amount=' + (a === null ? 'None' : (Number.isInteger(a) ? a.toFixed(1) : String(a))) + ", size='" + exp[i] + "')"; }) };
    } },
    { name: 'test_net_amount_applies_discount', file: 'test_transforms.py', fn: 'net', run: function (b) {
      var ins = [[2, 15, 0.1], [1, 650, 0], [3, 30, 0.25]], exp = [27.0, 650.0, 67.5];
      return { act: ins.map(function (r) { return 'Row(net_amount=' + netAmount(r[0], r[1], r[2], b.net).toFixed(1) + ')'; }), exp: exp.map(function (x) { return 'Row(net_amount=' + x.toFixed(1) + ')'; }) };
    } },
    { name: 'test_clean_orders_drops_bad_rows', file: 'test_transforms.py', fn: 'clean', run: function (b) {
      var act = cleanOrders(CLEAN_IN, b.clean), exp = [1, 2];
      return { act: act.map(function (x) { return 'Row(order_id=' + x + ')'; }), exp: exp.map(function (x) { return 'Row(order_id=' + x + ')'; }) };
    } },
    { name: 'test_parse_schema', file: 'test_transforms.py', fn: 'parse', run: function (b) {
      var exp = 'order_id BIGINT, order_date DATE, quantity INT, discount DOUBLE, status STRING';
      var act = b.parse ? 'order_id BIGINT, order_date DATE, quantity STRING, discount DOUBLE, status STRING' : exp;
      return { schema: true, act: [act], exp: [exp] };
    } },
    { name: 'test_not_null_check_counts_nulls', file: 'test_quality.py', fn: null, run: function () { return { act: ['failed_rows=2'], exp: ['failed_rows=2'] }; } }
  ];
  var FNS = [
    ['size', 'order_size(col)', 'large ≥ 500, medium ≥ 100, else small, NULL → unknown', [['', 'correct'], ['1', 'bug: > 500']]],
    ['net', 'add_net_amount(orders, products)', 'quantity × unit_price × (1 − discount), rounded to 2', [['', 'correct'], ['1', 'bug: forgets the discount']]],
    ['clean', 'clean_orders(df)', 'keep COMPLETED and OPEN, quantity > 0, one row per order_id', [['', 'correct'], ['trim', 'bug: no trim()'], ['dedupe', 'bug: no dedupe']]],
    ['parse', 'parse_raw_orders(raw)', 'CSV strings → typed columns', [['', 'correct'], ['1', 'bug: quantity stays STRING']]]
  ];
  SC.push({
    id: 'pytest', icon: '🧪', title: 'Run pytest', sub: 'Four PySpark transforms and five tests. Put a bug in a function, run pytest, read the failure, fix it, run again.',
    thumb: '<div class="dv-th"><span class="ok">4 passed</span><span class="bad">1 failed</span></div>',
    steps: [
      function (el) {
        var box = h(title('Break it, <em>catch it</em>, fix it', 'The left side is <span class="mono">src/retail_etl/transforms.py</span>. Switch on a bug, then press ▶ pytest. The tests really run against the functions.') +
          '<div class="dv-g2"><div><div id="tf"></div><div class="dv-box" style="margin-top:4px"><div class="dv-small" style="margin-bottom:3px">tests/ (collected by name: <span class="mono">test_*.py</span> files, <span class="mono">test_*</span> functions)</div><div id="tl"></div></div></div>' +
          '<div><div class="dv-ctl"><button class="btn acc" id="tr">▶ pytest</button><label><input type="checkbox" id="tv" checked> -v</label><label><input type="checkbox" id="tx"> -x (stop at first failure)</label><label>-k <input class="dv-in" id="tk" size="10" placeholder="order_size"></label></div>' +
          '<pre class="dv-code" id="to" style="min-height:300px;max-height:380px"><span class="dim"># retcode = pytest.main(["tests", "-v", "-p", "no:cacheprovider"])\n# press ▶ pytest</span></pre><div class="verdict" id="tvv">No run yet.</div></div></div>');
        el.appendChild(box);
        var bugs = { size: '', net: '', clean: '', parse: '' }, timer = null;
        function drawF() {
          box.querySelector('#tf').innerHTML = FNS.map(function (f) {
            return '<div class="dv-fn' + (bugs[f[0]] ? ' bug' : '') + '"><div class="dv-fh"><span>' + f[1] + '</span>' + seg('f' + f[0], f[3], bugs[f[0]]) + '</div><div class="dv-fd">' + f[2] + '</div></div>';
          }).join('');
          FNS.forEach(function (f) { onSeg(box, 'f' + f[0], function (v) { bugs[f[0]] = v; drawF(); }); });
        }
        function drawT(res) {
          box.querySelector('#tl').innerHTML = PT.map(function (t, i) {
            var r = res && res[i];
            return '<div class="dv-tst"><span class="dv-small">' + t.file + '::</span>' + t.name + '<span class="dv-res">' + (r ? '<span class="dv-pill ' + (r === 'PASSED' ? 'ok' : r === 'FAILED' ? 'bad' : 'off') + '">' + r + '</span>' : '') + '</span></div>';
          }).join('');
        }
        drawF(); drawT();
        box.querySelector('#tr').onclick = function () {
          if (timer) clearInterval(timer);
          var verbose = box.querySelector('#tv').checked, stopx = box.querySelector('#tx').checked, k = box.querySelector('#tk').value.trim();
          var sel = PT.map(function (t) { return !k || t.name.indexOf(k) >= 0; });
          var nsel = sel.filter(Boolean).length;
          var lines = ['<span class="b">============== test session starts ==============</span>', 'platform linux -- Python 3.12, pytest-8.3.4', 'rootdir: retail_project, configfile: pytest.ini', 'collected ' + PT.length + ' items' + (nsel < PT.length ? ' / ' + (PT.length - nsel) + ' deselected / ' + nsel + ' selected' : ''), ''];
          var res = [], fails = [], stopped = false, passed = 0, dots = { 'test_transforms.py': '', 'test_quality.py': '' };
          PT.forEach(function (t, i) {
            if (!sel[i]) { res[i] = 'deselected'; return; }
            if (stopped) { res[i] = 'not run'; return; }
            var o = t.run(bugs), ok = o.act.join('|') === o.exp.join('|');
            res[i] = ok ? 'PASSED' : 'FAILED';
            if (ok) passed++; else { fails.push([t, o]); if (stopx) stopped = true; }
            if (verbose) lines.push('tests/' + t.file + '::' + t.name + ' ' + (ok ? '<span class="ok">PASSED</span>' : '<span class="bad">FAILED</span>'));
            else dots[t.file] += ok ? '<span class="ok">.</span>' : '<span class="bad">F</span>';
          });
          if (!verbose) Object.keys(dots).forEach(function (f) { if (dots[f]) lines.push('tests/' + f + ' ' + dots[f]); });
          if (fails.length) {
            lines.push('', '<span class="b">============== FAILURES ==============</span>');
            fails.forEach(function (fo) {
              var t = fo[0], o = fo[1];
              lines.push('<span class="bad">______ ' + t.name + ' ______</span>');
              if (o.schema) {
                lines.push('<span class="bad">E   PySparkAssertionError: [DIFFERENT_SCHEMA] Schemas do not match.</span>', '<span class="dim">E   --- actual</span>', '<span class="bad">E   ! ' + o.act[0] + '</span>', '<span class="dim">E   +++ expected</span>', '<span class="ok">E   ! ' + o.exp[0] + '</span>');
              } else {
                var diff = 0, n = Math.max(o.act.length, o.exp.length);
                for (var j = 0; j < n; j++) if (o.act[j] !== o.exp[j]) diff++;
                lines.push('<span class="bad">E   PySparkAssertionError: [DIFFERENT_ROWS] Results do not match: ( ' + (100 * diff / n).toFixed(5) + ' % )</span>', 'E   *** actual ***');
                for (j = 0; j < o.act.length; j++) lines.push((o.act[j] !== o.exp[j] ? '<span class="bad">E   ! ' : 'E     ') + esc(o.act[j]) + (o.act[j] !== o.exp[j] ? '</span>' : ''));
                lines.push('E   *** expected ***');
                for (j = 0; j < o.exp.length; j++) lines.push((o.act[j] !== o.exp[j] ? '<span class="ok">E   ! ' : 'E     ') + esc(o.exp[j]) + (o.act[j] !== o.exp[j] ? '</span>' : ''));
              }
            });
            lines.push('<span class="b">============== short test summary info ==============</span>');
            fails.forEach(function (fo) { lines.push('FAILED tests/' + fo[0].file + '::' + fo[0].name); });
            if (stopped) lines.push('<span class="bad">!!!!!!!! stopping after 1 failures !!!!!!!!</span>');
          }
          var sum = (fails.length ? fails.length + ' failed, ' : '') + passed + ' passed' + (nsel < PT.length ? ', ' + (PT.length - nsel) + ' deselected' : '');
          lines.push('<span class="' + (fails.length ? 'bad' : 'ok') + ' b">============== ' + sum + ' in ' + (2.1 + passed * 0.6 + fails.length * 0.8).toFixed(2) + 's ==============</span>');
          lines.push('', '<span class="dim">&gt;&gt;&gt; retcode</span>', String(fails.length ? 1 : nsel ? 0 : 5), '<span class="dim">&gt;&gt;&gt; assert retcode == 0, "Unit tests failed"</span>');
          if (fails.length) lines.push('<span class="bad">AssertionError: Unit tests failed</span>');
          var out = box.querySelector('#to'), i = 0, v = box.querySelector('#tvv');
          out.innerHTML = ''; drawT(); v.className = 'verdict'; v.textContent = 'running…';
          timer = setInterval(function () {
            if (i >= lines.length) {
              clearInterval(timer); timer = null; drawT(res);
              v.className = 'verdict ' + (fails.length ? 'bad' : nsel ? 'good' : '');
              v.innerHTML = !nsel ? 'No test matched <span class="mono">-k ' + esc(k) + '</span>: pytest exits with code 5 ("no tests collected").' : fails.length ? '❌ retcode 1. In a notebook task the <span class="mono">assert</span> raises, so the <b>job task fails</b> and the deploy step never starts. Read the <b>actual</b> vs <b>expected</b> rows, fix the function, run again.' : '✅ retcode 0. Every selected test passed, the assert is silent, the job continues.';
              return;
            }
            out.innerHTML += lines[i++] + '\n'; out.scrollTop = out.scrollHeight;
          }, 70);
        };
      },
      function (el) {
        el.appendChild(h(title('What a <em>good unit test</em> looks like', 'Arrange, act, assert. Tiny input built inside the test, one call, one comparison.') +
          '<div class="dv-g2">' + code('# tests/test_transforms.py\nfrom pyspark.testing.utils import assertDataFrameEqual\nfrom retail_etl import transforms\n\ndef test_order_size_boundaries(spark):        # spark: a fixture\n    # arrange: the edge cases, written by hand\n    df = spark.createDataFrame(\n        [(99.99,), (100.0,), (499.99,), (500.0,), (None,)],\n        "net_amount DOUBLE")\n    # act: call the function under test\n    actual = df.select("net_amount",\n        transforms.order_size("net_amount").alias("size"))\n    # assert: compare with the expected rows\n    expected = spark.createDataFrame(\n        [(99.99, "small"), (100.0, "medium"), (499.99, "medium"),\n         (500.0, "large"), (None, "unknown")],\n        "net_amount DOUBLE, size STRING")\n    assertDataFrameEqual(actual, expected)') +
          '<div>' + code('# tests/conftest.py: shared by every test file\nimport pytest\n\n@pytest.fixture(scope="session")\ndef spark():\n    from pyspark.sql import SparkSession\n    return SparkSession.builder.getOrCreate()') +
          '<div class="callout sk thin">' + S.list(['+test the <b>edges</b>: 100 and 500 exactly, NULL, negative', '+one behaviour per test, a name that says it', '+explicit schema strings: <span class="mono">"net_amount DOUBLE"</span>, so types match', '-no reading of real tables in a unit test', '-row order does not matter: <span class="mono">assertDataFrameEqual</span> ignores it unless <span class="mono">checkRowOrder=True</span>']) + '</div></div></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'dv-pytest', q: 'A notebook task runs `retcode = pytest.main([...])`. One test fails. What makes the job task fail?',
          options: ['pytest raises an exception by itself', 'Nothing: the task succeeds unless you check `retcode`, for example `assert retcode == 0`', 'Databricks reads the pytest cache', 'The `-v` flag'], correct: 1,
          why: '`pytest.main` returns an exit code (0 = all passed, 1 = some failed, 5 = no tests collected). It does not raise. Without an assert or an explicit raise, the notebook cell ends normally and the task is green.' }));
      }
    ]
  });
})();
