/* Delta Lake storyboard: data layout. The same 15 orders in three Parquet files, arranged five ways:
   no layout, PARTITIONED BY, Z-ORDER, liquid clustering, and liquid clustering after a key change.
   Shown as rows or as Parquet column chunks with footer statistics; rows move between files when the layout changes.
   Loaded before board.js, which calls window.DLSB_CLUSTER(api). */
(function () {
  'use strict';
  window.DLSB_CLUSTER = function (api) {
    var h = api.h, title = api.title, list = api.list, quiz = api.quiz, esc = api.esc;

    // ---------------------------------------------------------------- the data: 3 days × 5 stores = 15 orders
    var STORES = 'ABCDE'.split(''), DAYS = ['11-01', '11-02', '11-03'];
    var ROWS = [];
    for (var d = 0; d < 3; d++) for (var s = 0; s < 5; s++) ROWS.push({ id: 101 + d * 5 + s, d: d, s: s, a: 20 + ((d * 37 + s * 53 + d * s * 11) % 80) });
    function R(code) { var d = +code[0] - 1, s = STORES.indexOf(code[1]); return ROWS.filter(function (r) { return r.d === d && r.s === s; })[0]; }
    function files(codes) { return codes.map(function (f) { return f.split(' ').map(R); }); }

    var LAYOUTS = {
      none: { label: 'no layout', names: ['part-00000.parquet', 'part-00001.parquet', 'part-00002.parquet'],
        files: files(['2B 1E 1C 1A 3D', '3B 2E 2C 2A 1D', '1B 3E 3C 3A 2D']),
        ddl: 'CREATE TABLE orders (order_id INT, day DATE, store STRING, amount DOUBLE);\n-- three INSERTs, rows in arrival order',
        note: 'Each INSERT brought a mix of days and stores. Every file spans <b>all three days and all five stores</b>, so its min / max can never rule it out.',
        pc: ['+Nothing to set up.', '-Filters skip nothing: every file is read.'] },
      part: { label: 'PARTITIONED BY (day)', names: ['day=2026-11-01/part-0.parquet', 'day=2026-11-02/part-0.parquet', 'day=2026-11-03/part-0.parquet'],
        files: files(['1A 1B 1C 1D 1E', '2A 2B 2C 2D 2E', '3A 3B 3C 3D 3E']), folders: true,
        ddl: 'CREATE TABLE orders (…)\nPARTITIONED BY (day);\n-- one folder per day: day=2026-11-01/, day=2026-11-02/, …',
        note: 'Rigid: one <b>folder</b> per day. A day filter opens one folder (<b>partition pruning</b>). A store filter still reads every folder. In real life every append writes one more small file into every folder it touches.',
        pc: ['+Day filters skip whole folders.', '-Only the partition column helps.', '-Changing it = rewriting the table; many small files if partitions are small.'] },
      z: { label: 'Z-ORDER BY (day, store)', names: ['part-z0.parquet', 'part-z1.parquet', 'part-z2.parquet'],
        files: files(['1A 1B 2A 2B 1C', '1D 2C 2D 3A 3B', '3C 3D 1E 2E 3E']),
        ddl: 'OPTIMIZE orders\nZORDER BY (day, store);\n-- sorts along a Z-shaped curve, rewrites the files',
        note: 'OPTIMIZE … ZORDER BY sorts the rows along a <b>Z-curve</b> of both columns and rewrites the files. Ranges get narrower, but the curve <b>jumps</b>: file 2 still spans all three days.',
        pc: ['+Skipping on several columns.', '-Every run rewrites all the data again.', '-New appends are unordered until the next OPTIMIZE; the keys are not stored with the table.'] },
      liquid: { label: 'CLUSTER BY (day, store)', names: ['part-l0.parquet', 'part-l1.parquet', 'part-l2.parquet'],
        files: files(['1A 1B 1C 2A 2B', '2C 3A 3B 3C 3D', '1D 1E 2D 2E 3E']),
        ddl: 'CREATE TABLE orders (…)\nCLUSTER BY (day, store);   -- or CLUSTER BY AUTO\n\nOPTIMIZE orders;   -- clusters only data not clustered yet',
        note: '<b>Liquid clustering</b> keeps rows that are close in <b>both</b> columns together (a Hilbert curve: no jumps), so every file is a compact block. Simplified here: real file boundaries also depend on data size.',
        pc: ['+Tight ranges on several columns.', '+Incremental: OPTIMIZE only touches new data.', '+Keys are a table property; ALTER TABLE … CLUSTER BY changes them; CLUSTER BY AUTO picks them.'] },
      store: { label: 'CLUSTER BY (store)', names: ['part-s0.parquet', 'part-s1.parquet', 'part-s2.parquet'],
        files: files(['1A 2A 3A 1B 2B', '3B 1C 2C 3C 1D', '2D 3D 1E 2E 3E']),
        ddl: 'ALTER TABLE orders CLUSTER BY (store);\nOPTIMIZE orders FULL;   -- recluster the old files too',
        note: 'Now everyone filters by store. With liquid clustering you only <b>change the key</b>; <span class="mono">OPTIMIZE FULL</span> also reclusters the existing files. Store filters skip well, day filters no longer do.',
        pc: ['+A key change is a metadata change, no forced rewrite.', '-Pick keys from the real queries.'] }
    };
    var QUERIES = [
      ['sE', "WHERE store = 'E'", { s: 4 }],
      ['d1', "WHERE day = '2026-11-01'", { d: 0 }],
      ['both', "WHERE day = '2026-11-01' AND store = 'A'", { d: 0, s: 0 }],
      ['max', 'SELECT max(amount)', { max: true }]
    ];
    function stats(rows) {
      function mm(k) { var v = rows.map(function (r) { return r[k]; }); return [Math.min.apply(0, v), Math.max.apply(0, v)]; }
      return { id: mm('id'), d: mm('d'), s: mm('s'), a: mm('a'), n: rows.length };
    }
    function decide(L, i, q) {
      var st = stats(L.files[i]);
      if (q.max) return { read: false, why: 'footer only: max = ' + st.a[1] };
      var dOk = q.d === undefined || (q.d >= st.d[0] && q.d <= st.d[1]), sOk = q.s === undefined || (q.s >= st.s[0] && q.s <= st.s[1]);
      if (dOk && sOk) return { read: true, why: 'range may match: read' };
      if (L.folders && !dOk) return { read: false, why: 'other folder: pruned' };
      return { read: false, why: (!dOk ? 'day ' : 'store ') + 'outside min…max: skipped' };
    }
    function match(r, q) { return !q.max && (q.d === undefined || r.d === q.d) && (q.s === undefined || r.s === q.s); }

    // move rows smoothly between files when the layout changes (FLIP)
    function flip(root, render) {
      var before = {};
      root.querySelectorAll('[data-rid]').forEach(function (el) { before[el.dataset.rid] = el.getBoundingClientRect(); });
      render();
      root.querySelectorAll('[data-rid]').forEach(function (el) {
        var b = before[el.dataset.rid]; if (!b) return;
        var a = el.getBoundingClientRect(), dx = b.left - a.left, dy = b.top - a.top;
        if (Math.abs(dx) + Math.abs(dy) < 1) return;
        el.style.transition = 'none'; el.style.transform = 'translate(' + dx + 'px,' + dy + 'px)'; el.classList.add('cl-moving');
        requestAnimationFrame(function () { requestAnimationFrame(function () { el.style.transition = 'transform .8s cubic-bezier(.4,.1,.2,1)'; el.style.transform = ''; setTimeout(function () { el.classList.remove('cl-moving'); }, 850); }); });
      });
    }

    function fileCard(L, i, q, view) {
      var rows = L.files[i], st = stats(rows), dec = decide(L, i, q), name = L.names[i], slash = name.indexOf('/');
      var head = '<div class="cl-fh">' + (slash > 0 ? '<span class="cl-folder">📁 ' + esc(name.slice(0, slash + 1)) + '</span>' : '') + '<span class="mono">📦 ' + esc(name.slice(slash + 1)) + '</span>' +
        '<span class="cl-badge ' + (q.max ? 'meta' : dec.read ? 'read' : 'skip') + '">' + (q.max ? '📊 stats only' : dec.read ? '📖 read' : '⏭️ skipped') + '</span></div>';
      var body;
      if (view === 'rows') {
        body = '<table class="cl-t"><tr><th>order_id</th><th>day</th><th>store</th><th>amount</th></tr>' + rows.map(function (r) {
          return '<tr data-rid="r' + r.id + '" class="' + (match(r, q) ? 'cl-m' : '') + '"><td>' + r.id + '</td><td>' + DAYS[r.d] + '</td><td>' + STORES[r.s] + '</td><td>€' + r.a + '</td></tr>';
        }).join('') + '</table>';
      } else {
        var col = function (k, lab, fmt) {
          return '<div class="cl-chunk"><div class="cl-ch">' + lab + '</div>' + rows.map(function (r) { return '<div data-rid="' + k + r.id + '" class="cl-v ' + (match(r, q) ? 'cl-m' : '') + '">' + fmt(r) + '</div>'; }).join('') + '</div>';
        };
        body = '<div class="cl-rg">row group 0 · ' + rows.length + ' rows</div><div class="cl-chunks">' + col('i', 'order_id', function (r) { return r.id; }) + col('d', 'day', function (r) { return DAYS[r.d]; }) +
          col('s', 'store', function (r) { return STORES[r.s]; }) + col('a', 'amount', function (r) { return '€' + r.a; }) + '</div>';
      }
      var foot = '<div class="cl-foot ' + (q.max ? 'hot' : '') + '"><b>footer stats</b> · day <b>' + DAYS[st.d[0]] + '…' + DAYS[st.d[1]] + '</b> · store <b>' + STORES[st.s[0]] + '…' + STORES[st.s[1]] + '</b> · amount ' + st.a[0] + '…<b>' + st.a[1] + '</b> · ' + st.n + ' rows</div>';
      return '<div class="cl-card ' + (q.max ? '' : dec.read ? 'is-read' : 'is-skip') + '">' + head + body + foot + '<div class="cl-why">' + dec.why + '</div></div>';
    }

    function layoutSim(el) {
      var st = { lay: 'none', q: 'sE', view: 'rows' };
      var box = h(title('Three files, <em>five layouts</em>', '15 orders, 5 per Parquet file. Pick a layout and watch the rows move. Then pick a query: which files can Spark skip using only the footer statistics?') + '<div id="clb"></div>');
      el.appendChild(box);
      function render() {
        var L = LAYOUTS[st.lay], q = QUERIES.filter(function (x) { return x[0] === st.q; })[0][2];
        var reads = [0, 1, 2].filter(function (i) { return decide(L, i, q).read; }).length, hits = ROWS.filter(function (r) { return match(r, q); }).length;
        var mx = Math.max.apply(0, ROWS.map(function (r) { return r.a; }));
        var tabs = function (attr, items, cur) { return '<div class="tabs">' + items.map(function (x) { return '<button class="' + (x[0] === cur ? 'on' : '') + '" data-' + attr + '="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('') + '</div>'; };
        var verdict = q.max ? '<div class="verdict good">✅ <b>0 of 3 files read.</b> max(amount) = <b>€' + mx + '</b>: the largest of the three footer maximums. Delta has the same numbers in its log, so it does not even open the footers.</div>' :
          '<div class="verdict ' + (reads === 1 ? 'good' : reads === 3 ? 'bad' : '') + '"><b>' + reads + ' of 3</b> files read · ' + (reads * 5) + ' rows scanned for <b>' + hits + '</b> matching row' + (hits === 1 ? '' : 's') + '.</div>';
        box.querySelector('#clb').innerHTML =
          '<div class="cl-row"><span class="cl-l">layout</span>' + tabs('lay', Object.keys(LAYOUTS).map(function (k) { return [k, LAYOUTS[k].label]; }), st.lay) + '</div>' +
          '<div class="cl-row"><span class="cl-l">query</span>' + tabs('q', QUERIES, st.q) + '</div><div class="cl-row"><span class="cl-l">view</span>' + tabs('view', [['rows', '📋 rows'], ['pq', '📦 Parquet columns']], st.view) + '</div>' +
          '<div class="cl-files3">' + [0, 1, 2].map(function (i) { return fileCard(L, i, q, st.view); }).join('') + '</div>' + verdict +
          '<div class="cols cl-below"><div><pre class="cl-code">' + esc(L.ddl) + '</pre></div><div><p class="cl-note">' + L.note + '</p>' + list(L.pc) + '</div></div>';
      }
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-lay],[data-q],[data-view]'); if (!b) return;
        if (b.dataset.lay) { st.lay = b.dataset.lay; flip(box, render); return; }
        if (b.dataset.q) st.q = b.dataset.q; if (b.dataset.view) st.view = b.dataset.view;
        render();
      });
      render();
    }

    // ---------------------------------------------------------------- what a max() has to read
    var READERS = [
      ['csv', '📄 CSV files', 'Every byte of every file: no statistics, no columns.', 100, 'all 3 files, every column'],
      ['pq', '📦 Parquet, plain read', 'Only the <span class="mono">amount</span> column chunks (column pruning), plus the footers that say where they are.', 30, '3 footers + 3 amount column chunks'],
      ['pqf', '📦 Parquet, footers only', 'With aggregate pushdown the reader opens just the <b>footers</b> and takes the largest max. No column data.', 6, '3 footers, no data pages'],
      ['delta', '🔺 Delta table', 'Spark reads the <span class="mono">_delta_log</span>: every add action already holds min / max / numRecords. <b>No data file is opened at all.</b>', 2, 'only the log']
    ];
    function maxSim(el) {
      var st = { r: 'csv' };
      var box = h(title('<em>SELECT max(amount)</em>: what is read?', 'The same three files, four ways to store them. The bar shows how much is read from storage.') + '<div id="mxb"></div>');
      el.appendChild(box);
      function draw() {
        var r = READERS.filter(function (x) { return x[0] === st.r; })[0], fl = '';
        for (var i = 0; i < 3; i++) {
          var parts = r[0] === 'csv' ? '<i class="cl-p on" style="height:62px"></i>' :
            '<i class="cl-p" title="order_id"></i><i class="cl-p" title="day"></i><i class="cl-p" title="store"></i><i class="cl-p ' + (r[0] === 'pq' ? 'on' : '') + '" title="amount"></i><i class="cl-p foot ' + (r[0] === 'pq' || r[0] === 'pqf' ? 'on' : '') + '" title="footer: min / max"></i>';
          fl += '<div class="cl-file ' + (r[0] === 'delta' ? 'cl-dim' : '') + '"><small>file ' + (i + 1) + '</small>' + parts + '</div>';
        }
        box.querySelector('#mxb').innerHTML = '<div class="tabs">' + READERS.map(function (x) { return '<button class="' + (x[0] === st.r ? 'on' : '') + '" data-r="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
          '<div class="cl-files">' + (r[0] === 'delta' ? '<div class="cl-file cl-log"><small>_delta_log</small><i class="cl-p on" style="height:62px;background:#bfe3b4"></i></div>' : '') + fl + '</div>' +
          '<div class="cl-bar"><i style="width:' + r[3] + '%"></i><span>read: ' + r[4] + '</span></div><p class="lead" style="margin-top:10px">' + r[2] + '</p>' +
          (r[0] === 'pqf' ? '<p class="cl-small">In open-source Spark this is <span class="mono">spark.sql.parquet.aggregatePushdown</span> (off by default). Each footer holds the min and max of every column chunk.</p>' : '') +
          (r[0] === 'delta' ? '<p class="cl-small">This metadata-only answer works for <span class="mono">count(*)</span>, <span class="mono">min</span> and <span class="mono">max</span> on columns with statistics (by default the first 32). Files with deletion vectors have to be read, because their stats may no longer be exact. Try it in the 🧪 simulator: <b>max / min / count</b>.</p>' : '');
      }
      box.addEventListener('click', function (e) { var b = e.target.closest('[data-r]'); if (b) { st.r = b.dataset.r; draw(); } });
      draw();
    }

    return {
      id: 'cluster', icon: '🗂️', title: 'Data layout: partitions, Z-ORDER, liquid', sub: 'Which rows land in which file decides which files a query can skip. Three files, five layouts, and a max() that reads nothing.',
      thumb: '<div class="cl-th"><i style="background:#f6c7a1"></i><i style="background:#a9d3f2"></i><i style="background:#bfe3b4"></i><i style="background:#f6c7a1"></i><i style="background:#a9d3f2"></i><i style="background:#bfe3b4"></i><i style="background:#f6c7a1"></i><i style="background:#a9d3f2"></i><i style="background:#bfe3b4"></i></div>',
      steps: [
        function (el) {
          el.appendChild(h(title('Three generations of <em>data layout</em>', 'Every Parquet file keeps min / max per column in its footer, and Delta copies them into the log. Skipping only works if each file holds a narrow range. Three ways to get there:') +
            '<div class="cmp" style="--n:3"><div class="card sk"><h4>📁 Partitioning</h4>' + list(['<span class="mono">PARTITIONED BY (day)</span>', 'One folder per value (Hive style).', '+Prunes whole folders.', '-One column, fixed forever, small files when values are many.']) + '</div>' +
            '<div class="card sk alt"><h4>🔀 Z-ORDER</h4>' + list(['<span class="mono">OPTIMIZE … ZORDER BY (a, b)</span>', 'Sorts rows along a Z-curve, inside the files.', '+Skipping on several columns.', '-Full rewrite on every run, keys not remembered.']) + '</div>' +
            '<div class="card sk"><h4>💧 Liquid clustering</h4>' + list(['<span class="mono">CLUSTER BY (a, b)</span> or <span class="mono">CLUSTER BY AUTO</span>', 'Hilbert curve, keys stored with the table.', '+Incremental, keys can change any time.', '+The recommended layout for new tables.']) + '</div></div>'));
        },
        layoutSim,
        function (el) {
          el.appendChild(h(title('What is a <em>Hilbert curve</em>?', 'Liquid clustering sorts rows by two or more keys at once. To do that it needs one number per row: the position of the row\'s cell on a Hilbert curve. Build the curve, compare it with Z-order and a plain sort, and see why files stay compact.')));
          var d = document.createElement('div'); el.appendChild(d); window.HilbertExplainer(d);
        },
        function (el) {
          el.appendChild(h(title('New files arrive: where does each row <em>go</em>?', 'Liquid clustering is incremental. New data lands unclustered, then OPTIMIZE decides, row by row, which file it belongs to, and which old files it must not touch. Add new orders, then run OPTIMIZE and watch the four steps.')));
          var d = document.createElement('div'); el.appendChild(d); window.LiquidDemo(d);
        },
        maxSim,
        function (el) {
          el.appendChild(h(title('Quick check')));
          el.appendChild(quiz({ id: 'cluster', q: 'Your queries filter by <b>store</b> today and by <b>store and day</b> next quarter. The table is 2 TB and grows every hour. Which layout?',
            options: ['PARTITIONED BY (store, day)', 'Liquid clustering: CLUSTER BY (store), later ALTER TABLE … CLUSTER BY (store, day)', 'Z-ORDER BY (store) once, never again', 'No layout: Delta skips files anyway'], correct: 1,
            why: 'Liquid clustering keeps file ranges tight on several columns, OPTIMIZE only touches new data, and the keys can be changed without rewriting the table. Partitioning by two columns would create many small folders and lock the layout in.' }));
          var go = h('<div style="margin-top:16px"><button class="btn acc">🧪 Try CLUSTER BY, CLUSTER BY AUTO and OPTIMIZE in the simulator, then open the commits →</button></div>');
          go.querySelector('button').onclick = function () { window.SB.openScene('sim'); };
          el.appendChild(go);
        }
      ]
    };
  };
})();
