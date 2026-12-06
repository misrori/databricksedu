/* Declarative Pipelines lab bench, part 1: shared helpers, the pipeline run simulator, the expectations lab. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, esc = S.esc;
  var SC = window.SDP_SCENES = [];

  // ---------------------------------------------------------------- helpers (shared with scenes2.js)
  var KW = /\b(CREATE|OR|REFRESH|STREAMING|TABLE|MATERIALIZED|VIEW|TEMPORARY|AS|SELECT|FROM|STREAM|WHERE|GROUP BY|JOIN|LEFT|ON|CONSTRAINT|EXPECT|VIOLATION|DROP|ROW|FAIL|UPDATE|AUTO CDC INTO|FLOW|KEYS|APPLY AS DELETE WHEN|SEQUENCE BY|COLUMNS|EXCEPT|STORED AS SCD TYPE|AND|NOT|NULL|IS|IN|BETWEEN|ORDER BY|DESC|LIMIT|count|sum|explode|from_json)\b/g;
  function code(src, cls) {
    var s = esc(src).replace(/(--[^\n]*)/g, '<span class="cm">$1</span>');
    s = s.replace(/('[^'\n]*')(?![^<]*<\/span>)/g, '<span class="st">$1</span>');
    s = s.replace(KW, function (m) { return '<span class="kw">' + m + '</span>'; });
    return '<pre class="code ' + (cls || 'sd-sql') + '">' + s + '</pre>';
  }
  function json(obj) {
    var s = esc(JSON.stringify(obj, null, 2));
    s = s.replace(/(&quot;|")([^"\n]*?)\1(\s*:)/g, '<span class="k">"$2"</span>$3')
      .replace(/:\s("[^"\n]*")/g, ': <span class="s">$1</span>')
      .replace(/:\s(-?\d+(\.\d+)?|true|false|null)/g, ': <span class="n">$1</span>');
    return '<pre class="sd-json">' + s + '</pre>';
  }
  function seg(name, opts, cur, cls) {
    return '<span class="sd-seg ' + (cls || '') + '" data-seg="' + name + '">' + opts.map(function (o) {
      return '<button data-v="' + o[0] + '"' + (String(o[0]) === String(cur) ? ' class="sd-on"' : '') + '>' + o[1] + '</button>';
    }).join('') + '</span>';
  }
  function onSeg(box, name, fn) {
    box.querySelectorAll('[data-seg="' + name + '"] button').forEach(function (b) {
      b.onclick = function () {
        box.querySelectorAll('[data-seg="' + name + '"] button').forEach(function (x) { x.classList.toggle('sd-on', x === b); });
        fn(b.dataset.v);
      };
    });
  }
  function cell(v) { return v === null || v === undefined ? '<td class="sd-null">NULL</td>' : '<td>' + esc(v) + '</td>'; }
  function table(cols, rows, rowCls) {
    return '<table class="dt2 mini"><tr>' + cols.map(function (c) { return '<th>' + esc(c) + '</th>'; }).join('') + '</tr>' +
      (rows.length ? rows.map(function (r, i) { return '<tr class="' + (rowCls ? rowCls(r, i) || '' : '') + '" data-i="' + i + '">' + r.map(cell).join('') + '</tr>'; }).join('')
        : '<tr><td colspan="' + cols.length + '" class="sd-null">(no rows)</td></tr>') + '</table>';
  }
  function fmt(n) { return Number(n).toLocaleString('en-US'); }
  window.SDPH = { code: code, json: json, seg: seg, onSeg: onSeg, table: table, fmt: fmt, cell: cell };

  // ════════════════════════════════════════════════════════════════ 1 ── pipeline run simulator
  var RUN_SRC = {
    'bronze.sql': "CREATE OR REFRESH STREAMING TABLE orders_bronze\nAS SELECT *, _metadata.file_name AS source_file\nFROM STREAM read_files('${source}/orders', format => 'json');",
    'silver.sql': "CREATE OR REFRESH STREAMING TABLE orders_silver\nAS SELECT o.*, p.unit_price\nFROM STREAM(orders_bronze) o\nLEFT JOIN products p ON o.product_id = p.product_id\nWHERE o.status <> 'TEST';",
    'gold.sql': "CREATE OR REFRESH MATERIALIZED VIEW daily_revenue\nAS SELECT order_date, count(*) AS orders, sum(amount) AS revenue\nFROM orders_silver\nGROUP BY order_date;",
    'products.sql': "CREATE OR REFRESH MATERIALIZED VIEW products\nAS SELECT * FROM read_files('${source}/products', format => 'json');"
  };
  SC.push({
    id: 'run', icon: '▶️', title: 'Run the pipeline', sub: 'Land files, run incrementally or with a full refresh, and watch what each streaming table and materialized view really processes.',
    thumb: '<div class="sd-th"><span>📄📄</span><i>→</i><span class="st">ST +1,000</span><i>→</i><span class="mv">MV ⟳</span></div>',
    steps: [
      function (el) {
        var box = h(title('A folder of files becomes <em>a graph that runs</em>', 'Four files define four datasets. Land order files, press Run, and read the numbers on each node. Then try a full refresh, with and without old files.') +
          '<div class="sd-ctl"><button class="btn" id="rland">🛬 land an order file</button><button class="btn acc" id="rrun">▶ Run (incremental)</button><button class="btn" id="rfull">⟳ Run with full refresh</button>' +
          '<button class="btn" id="rdel">🗑 source deletes its oldest file</button><button class="btn" id="r0">↺ reset</button></div>' +
          '<div class="sd-ctl"><label><input type="checkbox" id="rprot"> <span class="mono">pipelines.reset.allowed = false</span> on orders_bronze</label></div>' +
          '<div class="sd-box"><span class="sd-lab">📂 ${source}/orders/</span> <span class="sd-small">green = already in the bronze checkpoint</span><div class="sd-files" id="rfiles"></div></div>' +
          '<div class="sd-pipe" id="rpipe"></div>' +
          '<div class="sd-g3"><div><span class="sd-lab">Update history</span><div class="sd-scroll" id="rhist"></div></div><div><span class="sd-lab">📁 transformations/</span> ' +
          '<span id="rtabs"></span><div id="rcode" style="margin-top:6px"></div></div></div><div class="verdict" id="rv"></div>');
        el.appendChild(box);
        var st, fileSel = 'bronze.sql';
        function fresh() {
          st = { files: [], next: 1, ckpt: {}, bronze: [], silverOff: 0, silver: 0, gold: 0, upd: 0, hist: [], last: null };
          land(); land();
        }
        function land() {
          var n = st.next++, rows = 1000, test = 18 + (n * 7) % 9;
          st.files.push({ name: 'part_' + ('000' + n).slice(-4) + '.json', rows: rows, test: test, days: 6 + (n % 3), gone: false, isNew: true });
        }
        function goldRows() { var d = 0; st.bronze.forEach(function (b) { if (b.inSilver) d += b.days; }); return Math.min(d, 400); }
        function run(full) {
          var prot = box.querySelector('#rprot').checked, rec = { n: ++st.upd, kind: full ? 'full refresh' : 'incremental', b: 0, s: 0, g: '', note: '' };
          var lost = 0;
          if (full && !prot) {
            st.ckpt = {}; st.bronze = []; st.silverOff = 0; st.silver = 0;
          }
          if (full && prot) { st.silverOff = 0; st.silver = 0; st.bronze.forEach(function (b) { b.inSilver = false; }); }
          // bronze: read files not in the checkpoint and still present
          st.files.forEach(function (f) {
            if (!st.ckpt[f.name] && !f.gone) { st.ckpt[f.name] = 1; st.bronze.push({ file: f.name, rows: f.rows, test: f.test, days: f.days, inSilver: false }); rec.b += f.rows; }
          });
          if (full && !prot) st.files.forEach(function (f) { if (f.gone) lost += f.rows; });
          // silver: only bronze rows it has not read yet
          st.bronze.forEach(function (b) { if (!b.inSilver) { b.inSilver = true; rec.s += b.rows - b.test; st.silver += b.rows - b.test; } });
          var g = goldRows(); rec.g = g + ' rows'; st.gold = g;
          rec.note = full ? (prot ? 'bronze kept (protected); silver and gold rebuilt from bronze' : (lost ? '⚠ ' + fmt(lost) + ' rows lost: their files are gone' : 'everything re-read from the files')) : (rec.b ? 'only the new files' : 'nothing new: 0 rows read');
          rec.lost = lost; st.hist.unshift(rec); st.last = rec;
          st.files.forEach(function (f) { f.isNew = false; });
          draw(true);
        }
        function bronzeRows() { return st.bronze.reduce(function (a, b) { return a + b.rows; }, 0); }
        function node(cls, name, type, count, delta, dcls) {
          return '<div class="sd-node ' + cls + '"><h5>' + name + '</h5><div class="sd-type">' + type + '</div><div class="sd-count">' + count + '</div><div class="sd-delta ' + dcls + '">' + delta + '</div></div>';
        }
        function draw(ran) {
          box.querySelector('#rfiles').innerHTML = st.files.map(function (f) {
            return '<span class="sd-file' + (f.gone ? ' sd-gone' : st.ckpt[f.name] ? ' sd-read' : '') + (f.isNew ? ' sd-newf' : '') + '">📄 ' + f.name + ' · ' + fmt(f.rows) + '</span>';
          }).join('') || '<span class="sd-empty">empty folder</span>';
          var L = st.last, b = L ? L.b : 0, s = L ? L.s : 0;
          var pending = st.files.filter(function (f) { return !st.ckpt[f.name] && !f.gone; }).length;
          box.querySelector('#rpipe').innerHTML =
            node('src', '📂 order files', 'JSON in a volume', st.files.filter(function (f) { return !f.gone; }).length + ' files', pending ? pending + ' not read yet' : 'all read', pending ? 'up' : 'zero') + '<span class="sd-arrow">→</span>' +
            node('st', 'orders_bronze', 'streaming table · append', fmt(bronzeRows()), L ? (b ? '+' + fmt(b) + ' this update' : '+0 this update') : 'not run yet', L ? (L.lost ? 'lost' : b ? 'up' : 'zero') : 'zero') + '<span class="sd-arrow">→</span>' +
            node('st', 'orders_silver', 'streaming table · append', fmt(st.silver), L ? (s ? '+' + fmt(s) + ' (TEST rows filtered)' : '+0 this update') : 'not run yet', L ? (s ? 'up' : 'zero') : 'zero') + '<span class="sd-arrow">→</span>' +
            node('mv', 'daily_revenue', 'materialized view', L ? fmt(st.gold) + ' days' : '0', L ? '⟳ refreshed: result = query over all ' + fmt(st.silver) + ' silver rows' : 'not run yet', L ? 're' : 'zero');
          box.querySelector('#rhist').innerHTML = table(['#', 'type', 'bronze read', 'silver read', 'gold', 'note'], st.hist.map(function (r) { return [r.n, r.kind, fmt(r.b), fmt(r.s), r.g, r.note]; }),
            function (r, i) { return st.hist[i].lost ? 'sd-bad' : i === 0 && ran ? 'sd-new' : ''; });
          box.querySelector('#rtabs').innerHTML = seg('rf', Object.keys(RUN_SRC).map(function (k) { return [k, k]; }), fileSel, 'sm');
          onSeg(box, 'rf', function (v) { fileSel = v; box.querySelector('#rcode').innerHTML = code(RUN_SRC[v]); });
          box.querySelector('#rcode').innerHTML = code(RUN_SRC[fileSel]);
          var v = box.querySelector('#rv');
          if (!L) { v.className = 'verdict'; v.innerHTML = 'Two files are waiting. Nothing has run: the tables are empty. Press <b>▶ Run</b>.'; }
          else if (L.lost) { v.className = 'verdict bad'; v.innerHTML = '❌ A full refresh <b>empties the streaming table and its checkpoint</b>, then re-reads the source. The deleted file is not there any more, so its rows are gone for good. Tick <span class="mono">pipelines.reset.allowed = false</span> to protect bronze.'; }
          else if (L.kind === 'full refresh') { v.className = 'verdict good'; v.innerHTML = L.note + '. A full refresh recomputes everything: right after a logic change, expensive on big tables.'; }
          else if (!L.b) { v.className = 'verdict'; v.innerHTML = 'Run again with no new files: the checkpoint knows every file, so the streaming tables read <b>0 rows</b>. The materialized view is still refreshed, but nothing changed.'; }
          else { v.className = 'verdict good'; v.innerHTML = 'Bronze read <b>only the files that were not in its checkpoint</b> (' + fmt(L.b) + ' rows). Silver read only the new bronze rows. The materialized view always shows the result of its query over <b>all</b> silver rows: on serverless it is refreshed incrementally when that is cheaper.'; }
        }
        box.querySelector('#rland').onclick = function () { land(); draw(); };
        box.querySelector('#rrun').onclick = function () { run(false); };
        box.querySelector('#rfull').onclick = function () { run(true); };
        box.querySelector('#rdel').onclick = function () { var f = st.files.filter(function (x) { return !x.gone; })[0]; if (f) { f.gone = true; } draw(); };
        box.querySelector('#r0').onclick = function () { fresh(); draw(); };
        fresh(); draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'sd-run', q: 'The source system keeps order files for 7 days only. Somebody starts a full refresh of the pipeline. What happens to orders_bronze?',
          options: ['Nothing: a full refresh only recomputes materialized views', 'It is emptied and rebuilt from the files that still exist, so older orders are lost', 'It keeps its rows and only reads new files', 'The full refresh fails because files are missing'], correct: 1,
          why: 'A full refresh truncates streaming tables, clears their checkpoints and re-reads the source. Rows whose files are gone cannot come back. Set <span class="mono">pipelines.reset.allowed = false</span> on such tables.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 2 ── expectations lab
  var RULES = [
    { id: 'valid_order_id', expr: 'order_id IS NOT NULL', f: function (r) { return r[0] !== null; } },
    { id: 'valid_customer', expr: 'customer_id IS NOT NULL', f: function (r) { return r[1] !== null; } },
    { id: 'valid_quantity', expr: 'quantity BETWEEN 1 AND 20', f: function (r) { return r[2] !== null && r[2] >= 1 && r[2] <= 20; } },
    { id: 'valid_discount', expr: 'discount BETWEEN 0 AND 0.5', f: function (r) { return r[3] !== null && r[3] >= 0 && r[3] <= 0.5; } }
  ];
  var BATCHES = {
    clean: [[101, 12, 2, 0], [102, 31, 1, 0.1], [103, 7, 3, 0], [104, 9, 3, 0.25], [105, 44, 5, 0], [106, 4, 1, 0.25], [107, 3, 2, 0], [108, 5, 1, 0.1]],
    dirty: [[201, 12, 2, 0], [202, null, 1, 0.1], [203, 7, 0, 0], [204, 9, 3, 0.75], [205, null, 25, 0], [206, 4, 1, 0.25], [207, 3, 2, 0], [208, 5, -1, 0.6], [209, 8, 4, 0.1], [210, 6, 1, 0]],
    broken: [[301, 12, 2, 0], [null, 31, 1, 0.1], [303, 7, 3, 0], [304, null, 3, 0.25], [305, 44, 5, 0]]
  };
  SC.push({
    id: 'expect', icon: '🚦', title: 'Expectations lab', sub: 'Pick warn, drop or fail for each rule, run a batch, and see the target, the dropped rows, a failed update and the metrics the event log records.',
    thumb: '<div class="sd-th"><span class="warn">warn</span><span class="bad">drop</span><span class="bad">fail</span><i>→</i><span>📊</span></div>',
    steps: [
      function (el) {
        var box = h(title('Warn, drop or <em>fail?</em>', 'Every rule is checked on every row. The action decides what happens to a row that breaks it. Choose actions, pick a batch, press Run update.') +
          '<div class="sd-g2"><div class="sd-box"><h4>Rules on orders_silver</h4><div id="xrules"></div><div class="sd-ctl" style="margin-top:6px"><label><input type="checkbox" id="xq"> also write a quarantine table (rows that break a DROP rule)</label></div></div>' +
          '<div><div id="xsql"></div></div></div>' +
          '<div class="sd-ctl"><span class="sd-lab">batch:</span>' + seg('xb', [['clean', '✅ 8 clean rows'], ['dirty', '🧪 10 rows, 5 bad'], ['broken', '💥 5 rows, one without order_id']], 'dirty') +
          '<button class="btn acc" id="xrun">▶ Run update</button><button class="btn" id="x0">↺ reset table</button></div>' +
          '<div class="sd-g2"><div><span class="sd-lab">incoming batch</span><div id="xin"></div></div><div><span class="sd-lab">result</span><div id="xout"></div></div></div>' +
          '<div class="sd-g2"><div><span class="sd-lab">event log: flow_progress details</span><div id="xlog"></div></div><div><span class="sd-lab">orders_silver after all updates</span><div id="xtot"></div></div></div>');
        el.appendChild(box);
        var act = { valid_order_id: 'fail', valid_customer: 'drop', valid_quantity: 'drop', valid_discount: 'warn' }, batch = 'dirty', total = 0, quar = 0, upd = 0, lastRes = null;
        function drawRules() {
          box.querySelector('#xrules').innerHTML = RULES.map(function (r) {
            return '<div class="sd-rule"><div><b class="mono">' + r.id + '</b><br><code>' + r.expr + '</code></div><div>' + seg('a_' + r.id, [['warn', 'warn'], ['drop', 'drop'], ['fail', 'fail']], act[r.id], 'sm') + '</div></div>';
          }).join('');
          RULES.forEach(function (r) { onSeg(box, 'a_' + r.id, function (v) { act[r.id] = v; drawSql(); drawIn(); }); });
          drawSql();
        }
        function drawSql() {
          var lines = RULES.map(function (r) { return '  CONSTRAINT ' + r.id + ' EXPECT (' + r.expr + ')' + (act[r.id] === 'drop' ? ' ON VIOLATION DROP ROW' : act[r.id] === 'fail' ? ' ON VIOLATION FAIL UPDATE' : ''); });
          box.querySelector('#xsql').innerHTML = code('CREATE OR REFRESH STREAMING TABLE orders_silver (\n' + lines.join(',\n') + '\n)\nAS SELECT * FROM STREAM(orders_bronze);');
        }
        function broken(r) { return RULES.filter(function (x) { return !x.f(r); }); }
        function drawIn() {
          var rows = BATCHES[batch];
          box.querySelector('#xin').innerHTML = '<table class="dt2 mini"><tr><th>order_id</th><th>customer_id</th><th>quantity</th><th>discount</th><th>breaks</th></tr>' + rows.map(function (r) {
            var b = broken(r), worst = b.some(function (x) { return act[x.id] === 'fail'; }) ? 'sd-bad' : b.some(function (x) { return act[x.id] === 'drop'; }) ? 'sd-bad' : b.length ? 'sd-warn' : '';
            return '<tr class="' + worst + '">' + r.map(cell).join('') + '<td>' + b.map(function (x) { return '<span class="sd-chip sd-c-' + act[x.id] + '">' + x.id.replace('valid_', '') + ' · ' + act[x.id] + '</span>'; }).join('') + '</td></tr>';
          }).join('') + '</table>';
        }
        function runUpdate() {
          var rows = BATCHES[batch]; upd++;
          var failRows = rows.filter(function (r) { return broken(r).some(function (x) { return act[x.id] === 'fail'; }); });
          var exps = RULES.map(function (x) { var f = rows.filter(function (r) { return !x.f(r); }).length; return { name: x.id, dataset: 'orders_silver', passed_records: rows.length - f, failed_records: f }; });
          if (failRows.length) {
            var rule = broken(failRows[0]).filter(function (x) { return act[x.id] === 'fail'; })[0];
            lastRes = { failed: true };
            box.querySelector('#xout').innerHTML = '<div class="sd-banner bad">💥 <b>Update ' + upd + ' FAILED.</b> Row ' + esc(JSON.stringify(failRows[0])) + ' violates <b>' + rule.id + '</b> (FAIL UPDATE). The flow wrote <b>nothing</b>: the micro-batch is rolled back and the checkpoint does not move. Fix the data or the rule, then run again: the same rows are read again.</div>';
            box.querySelector('#xlog').innerHTML = json({ event_type: 'flow_progress', level: 'ERROR', origin: { flow_name: 'orders_silver', update_id: 'u' + upd }, details: { flow_progress: { status: 'FAILED' } },
              error: { exceptions: [{ message: "[EXPECTATION_VIOLATION.VERBOSITY_ALL] Flow 'orders_silver' failed to meet the expectation. Violated expectations: '" + rule.id + "'." }] } });
          } else {
            var kept = [], dropped = [], warned = 0;
            rows.forEach(function (r) {
              var b = broken(r), d = b.filter(function (x) { return act[x.id] === 'drop'; });
              if (d.length) dropped.push(r.concat([d.map(function (x) { return x.id; }).join(', ')])); else { kept.push(r); if (b.length) warned++; }
            });
            total += kept.length; if (box.querySelector('#xq').checked) quar += dropped.length;
            lastRes = { kept: kept.length };
            box.querySelector('#xout').innerHTML = '<div class="sd-banner ok">✅ <b>Update ' + upd + ' COMPLETED.</b> ' + kept.length + ' rows written' + (warned ? ' (' + warned + ' with a warning, kept as they are)' : '') + ', ' + dropped.length + ' dropped.</div>' +
              (dropped.length ? '<div class="sd-small" style="margin-top:6px">Dropped rows' + (box.querySelector('#xq').checked ? ' (now in <b>orders_quarantine</b>)' : ' (gone: only their count is kept)') + ':</div>' + table(['order_id', 'customer_id', 'quantity', 'discount', 'dropped by'], dropped) : '');
            box.querySelector('#xlog').innerHTML = json({ event_type: 'flow_progress', level: 'METRICS', origin: { flow_name: 'orders_silver', update_id: 'u' + upd },
              details: { flow_progress: { status: 'COMPLETED', metrics: { num_output_rows: kept.length }, data_quality: { dropped_records: dropped.length, expectations: exps } } } });
          }
          box.querySelector('#xtot').innerHTML = '<span class="sd-kv">orders_silver <b>' + total + ' rows</b></span> ' + (box.querySelector('#xq').checked || quar ? '<span class="sd-kv">orders_quarantine <b>' + quar + ' rows</b></span>' : '') +
            '<div class="sd-small" style="margin-top:6px">Every expectation counts its own failures, so a row that breaks two rules is counted twice in <span class="mono">expectations</span> but once in <span class="mono">dropped_records</span>.</div>';
        }
        onSeg(box, 'xb', function (v) { batch = v; drawIn(); });
        box.querySelector('#xrun').onclick = runUpdate;
        box.querySelector('#x0').onclick = function () { total = 0; quar = 0; upd = 0; box.querySelector('#xout').innerHTML = box.querySelector('#xlog').innerHTML = box.querySelector('#xtot').innerHTML = ''; };
        drawRules(); drawIn();
        box.querySelector('#xout').innerHTML = '<div class="sd-empty">Press ▶ Run update.</div>';
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'sd-expect', q: 'A rule is declared as <span class="mono">CONSTRAINT valid_email EXPECT (email LIKE \'%@%\')</span> with no ON VIOLATION clause. A batch has 3 rows without an @. What happens?',
          options: ['The 3 rows are dropped', 'The update fails', 'The 3 rows are written, and the event log records 3 failed records for valid_email', 'The rows are moved to a quarantine table automatically'], correct: 2,
          why: 'Without ON VIOLATION the expectation only warns: the rows are kept and counted. Quarantine tables are never automatic: you build them yourself with the inverse condition.' }));
      }
    ]
  });
})();
