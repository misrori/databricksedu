/* Delta Lake storyboard: data layout. Hive-style partitioning → Z-ORDER → liquid clustering, on one small table,
   and why a max() never has to read the data. Loaded before board.js, which calls window.DLSB_CLUSTER(api). */
(function () {
  'use strict';
  window.DLSB_CLUSTER = function (api) {
    var h = api.h, title = api.title, list = api.list, quiz = api.quiz, esc = api.esc;

    // ---------------------------------------------------------------- the data: 8 days × 6 stores, one row each
    var DAYS = 8, STORES = 'ABCDEF'.split(''), N = DAYS * STORES.length, PER_FILE = 8;
    var COLORS = ['#f6c7a1', '#a9d3f2', '#bfe3b4', '#e2c6f0', '#f5e09a', '#f2b8c6', '#b8e6e1', '#d7cfa6', '#c9d1f5', '#f0cfa8'];
    function day(d) { return '11-0' + (d + 1); }
    function amount(d, s) { return 20 + ((d * 37 + s * 53 + d * s * 11) % 80); }
    var CELLS = []; for (var d0 = 0; d0 < DAYS; d0++) for (var s0 = 0; s0 < STORES.length; s0++) CELLS.push({ d: d0, s: s0, a: amount(d0, s0) });
    // the order rows arrived in: six daily appends, every one with a mix of days and stores
    var ARRIVAL = CELLS.map(function (c, i) { return { c: c, k: (i * 29 + 7) % N }; }).sort(function (x, y) { return x.k - y.k; }).map(function (x) { return x.c; });
    function morton(x, y) { var z = 0; for (var i = 0; i < 3; i++) { z |= ((x >> i) & 1) << (2 * i + 1); z |= ((y >> i) & 1) << (2 * i); } return z; }
    function hilbert(n, x, y) {
      var d = 0;
      for (var s = n / 2; s >= 1; s = s / 2) {
        var rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0;
        d += s * s * ((3 * rx) ^ ry);
        if (ry === 0) { if (rx === 1) { x = s - 1 - x; y = s - 1 - y; } var t = x; x = y; y = t; }
      }
      return d;
    }
    function chunk(rows) { var out = []; for (var i = 0; i < rows.length; i += PER_FILE) out.push(rows.slice(i, i + PER_FILE)); return out; }

    var LAYOUTS = {
      none: { label: 'no layout', files: function () { return chunk(ARRIVAL).map(function (r, i) { return { name: 'part-0000' + i + '.parquet', rows: r }; }); },
        ddl: 'CREATE TABLE sales (day DATE, store STRING, amount DOUBLE);\n-- six daily INSERTs, rows in arrival order',
        note: 'Every append brings a mix of days and stores, so <b>every file spans almost every day and every store</b>. The min / max stats cannot rule a file out: most filters read everything.',
        pros: ['+Nothing to set up.'], cons: ['-Filters on day or store skip almost nothing.'] },
      part: { label: 'PARTITIONED BY (day)', files: function () {
          var out = [];
          chunk(ARRIVAL).forEach(function (batch, b) {
            for (var d = 0; d < DAYS; d++) { var r = batch.filter(function (c) { return c.d === d; }); if (r.length) out.push({ name: 'day=2026-' + day(d) + '/part-' + b + '.parquet', rows: r, folder: d }); }
          });
          return out;
        },
        ddl: 'CREATE TABLE sales (day DATE, store STRING, amount DOUBLE)\nPARTITIONED BY (day);\n-- one folder per value: day=2026-11-01/, day=2026-11-02/, …',
        note: 'One <b>folder per day</b>. A filter on <span class="mono">day</span> opens one folder and ignores the rest (<b>partition pruning</b>). A filter on <span class="mono">store</span> still reads every folder. And six appends left <b>many tiny files</b>: one per day per append.',
        pros: ['+Day filters prune whole folders.'], cons: ['-Only the partition column helps.', '-Many small files when partitions are small.', '-Changing the column means rewriting the table.'] },
      z: { label: 'Z-ORDER BY (day, store)', files: function () {
          return chunk(CELLS.slice().sort(function (x, y) { return morton(x.d, x.s) - morton(y.d, y.s); })).map(function (r, i) { return { name: 'part-z' + i + '.parquet', rows: r }; });
        },
        ddl: 'OPTIMIZE sales\nZORDER BY (day, store);\n-- rewrites the files along a Z-shaped curve',
        note: 'OPTIMIZE … ZORDER BY sorts the rows along a <b>Z-curve</b> of both columns, then writes new files. Each file now covers a small block of days <b>and</b> stores, so both filters can skip files.',
        pros: ['+Skipping on several columns.'], cons: ['-Every run rewrites <b>all</b> the data again (not incremental).', '-New appends are not ordered until the next OPTIMIZE.', '-The columns are not stored with the table: every job must repeat them.'] },
      liquid: { label: 'CLUSTER BY (day, store)', files: function () {
          return chunk(CELLS.slice().sort(function (x, y) { return hilbert(8, x.d, x.s) - hilbert(8, y.d, y.s); })).map(function (r, i) { return { name: 'part-l' + i + '.parquet', rows: r }; });
        },
        ddl: 'CREATE TABLE sales (day DATE, store STRING, amount DOUBLE)\nCLUSTER BY (day, store);   -- or CLUSTER BY AUTO\n\nOPTIMIZE sales;   -- clusters only data that is not clustered yet',
        note: '<b>Liquid clustering</b> groups rows along a <b>Hilbert curve</b>: compact blocks with no jumps, so file ranges are tight on both columns. The keys are a <b>table property</b>, OPTIMIZE is <b>incremental</b>, and you can change the keys later without rewriting the table.',
        pros: ['+Skipping on several columns, tight ranges.', '+Incremental: OPTIMIZE touches only new data.', '+Keys can change: ALTER TABLE … CLUSTER BY.', '+CLUSTER BY AUTO picks the keys from your queries.'], cons: ['-Not combined with partitioning or Z-ORDER on the same table.'] },
      lstore: { label: 'CLUSTER BY (store)', files: function () {
          return chunk(CELLS.slice().sort(function (x, y) { return x.s - y.s || x.d - y.d; })).map(function (r, i) { return { name: 'part-s' + i + '.parquet', rows: r }; });
        },
        ddl: 'ALTER TABLE sales CLUSTER BY (store);\nOPTIMIZE sales FULL;   -- recluster the existing data too',
        note: 'The queries changed: everyone filters by store now. With liquid clustering you just <b>change the key</b>. New data is clustered by store from the next OPTIMIZE; <span class="mono">OPTIMIZE FULL</span> also reclusters the old files. Now one file = one store.',
        pros: ['+A key change is a metadata change, no forced rewrite.'], cons: ['-Day filters lose their skipping: pick keys from the real queries.'] }
    };
    var QUERIES = [
      ['d2', "WHERE day = '2026-11-03'", { d: [2, 2] }],
      ['sC', "WHERE store = 'C'", { s: [2, 2] }],
      ['both', "WHERE day = '2026-11-03' AND store = 'C'", { d: [2, 2], s: [2, 2] }],
      ['rng', "WHERE day BETWEEN '2026-11-01' AND '2026-11-02'", { d: [0, 1] }],
      ['max', 'SELECT max(amount)', { max: true }]
    ];
    function evaluate(files, q, layout) {
      return files.map(function (f, i) {
        var ds = f.rows.map(function (c) { return c.d; }), ss = f.rows.map(function (c) { return c.s; });
        var b = { d0: Math.min.apply(0, ds), d1: Math.max.apply(0, ds), s0: Math.min.apply(0, ss), s1: Math.max.apply(0, ss) };
        var read = !q.max && (!q.d || (b.d1 >= q.d[0] && b.d0 <= q.d[1])) && (!q.s || (b.s1 >= q.s[0] && b.s0 <= q.s[1]));
        var why = q.max ? 'stats only' : read ? 'range may match' : layout === 'part' && q.d && (b.d1 < q.d[0] || b.d0 > q.d[1]) ? 'folder pruned' : 'skipped by min / max';
        return { f: f, i: i, b: b, read: read, why: why };
      });
    }

    // ---------------------------------------------------------------- the grid
    function grid(ev, q, lay) {
      var CW = 54, CH = 40, x0 = 54, y0 = 30, W = x0 + DAYS * CW + 10, H = y0 + STORES.length * CH + 30, g = '';
      var owner = {}; ev.forEach(function (e) { e.f.rows.forEach(function (c) { owner[c.d + ',' + c.s] = e; }); });
      for (var d = 0; d < DAYS; d++) g += '<text x="' + (x0 + d * CW + CW / 2) + '" y="20" text-anchor="middle" class="cl-ax">' + day(d) + '</text>';
      STORES.forEach(function (s, i) { g += '<text x="' + (x0 - 12) + '" y="' + (y0 + i * CH + CH / 2 + 5) + '" text-anchor="end" class="cl-ax">' + s + '</text>'; });
      CELLS.forEach(function (c) {
        var e = owner[c.d + ',' + c.s], hit = (!q.d || (c.d >= q.d[0] && c.d <= q.d[1])) && (!q.s || (c.s >= q.s[0] && c.s <= q.s[1])) && !q.max;
        var x = x0 + c.d * CW, y = y0 + c.s * CH;
        g += '<rect x="' + (x + 2) + '" y="' + (y + 2) + '" width="' + (CW - 4) + '" height="' + (CH - 4) + '" rx="6" fill="' + COLORS[e.i % COLORS.length] + '" opacity="' + (q.max ? 0.35 : e.read ? 1 : 0.18) + '" class="cl-cell"><title>' + day(c.d) + ' · store ' + STORES[c.s] + ' · €' + c.a + ' · ' + esc(e.f.name) + '</title></rect>';
        g += '<text x="' + (x + CW / 2) + '" y="' + (y + CH / 2 + 4) + '" text-anchor="middle" class="cl-num" opacity="' + (q.max ? 0.5 : e.read ? 1 : 0.35) + '">' + (e.i + 1) + '</text>';
        if (hit) g += '<rect x="' + (x + 2) + '" y="' + (y + 2) + '" width="' + (CW - 4) + '" height="' + (CH - 4) + '" rx="6" class="cl-hit"/>';
      });
      if (ev.length <= 10 && !q.max) ev.filter(function (e) { return e.read; }).forEach(function (e) {
        g += '<rect x="' + (x0 + e.b.d0 * CW) + '" y="' + (y0 + e.b.s0 * CH) + '" width="' + ((e.b.d1 - e.b.d0 + 1) * CW) + '" height="' + ((e.b.s1 - e.b.s0 + 1) * CH) + '" class="cl-box" stroke="' + COLORS[e.i % COLORS.length] + '"/>';
      });
      if (lay === 'part') for (var fd = 0; fd <= DAYS; fd++) g += '<line x1="' + (x0 + fd * CW) + '" y1="' + (y0 - 4) + '" x2="' + (x0 + fd * CW) + '" y2="' + (y0 + STORES.length * CH + 4) + '" class="cl-fold"/>';
      g += '<text x="' + (x0 + DAYS * CW / 2) + '" y="' + (H - 4) + '" text-anchor="middle" class="cl-ax">day →   (each cell = one row, the number = the file it is in)</text>';
      return '<svg viewBox="0 0 ' + W + ' ' + H + '" class="cl-grid">' + g + '</svg>';
    }

    function layoutSim(el) {
      var st = { lay: 'none', q: 'd2' };
      var box = h(title('Same 48 rows, <em>five layouts</em>', 'Eight days × six stores. Pick a layout, then a query. Bright files must be read, faded ones are skipped.') + '<div id="clb"></div>');
      el.appendChild(box);
      function draw() {
        var L = LAYOUTS[st.lay], files = L.files(), qq = QUERIES.filter(function (x) { return x[0] === st.q; })[0], q = qq[2], ev = evaluate(files, q, st.lay);
        var read = ev.filter(function (e) { return e.read; }), rowsRead = read.reduce(function (a, e) { return a + e.f.rows.length; }, 0);
        var match = CELLS.filter(function (c) { return (!q.d || (c.d >= q.d[0] && c.d <= q.d[1])) && (!q.s || (c.s >= q.s[0] && c.s <= q.s[1])); }).length;
        var mx = Math.max.apply(0, CELLS.map(function (c) { return c.a; }));
        var lays = Object.keys(LAYOUTS).map(function (k) { return '<button class="' + (k === st.lay ? 'on' : '') + '" data-lay="' + k + '">' + LAYOUTS[k].label + '</button>'; }).join('');
        var qs = QUERIES.map(function (x) { return '<button class="' + (x[0] === st.q ? 'on' : '') + '" data-q="' + x[0] + '">' + esc(x[1]) + '</button>'; }).join('');
        var fileList = ev.length > 12 ? '<div class="cl-small">' + ev.length + ' files in ' + DAYS + ' folders (' + read.length + ' read). The tiny files are the price of partitioning a small table.</div>' :
          '<table class="tbl xt cl-ft"><tr><th>file</th><th>day min…max</th><th>store min…max</th><th></th></tr>' + ev.map(function (e) {
            return '<tr class="' + (e.read ? '' : 'cl-skip') + '"><td><i class="cl-sw" style="background:' + COLORS[e.i % COLORS.length] + '"></i>' + (e.i + 1) + '</td><td>' + day(e.b.d0) + '…' + day(e.b.d1) + '</td><td>' + STORES[e.b.s0] + '…' + STORES[e.b.s1] + '</td><td>' + (e.read ? '<b>read</b>' : e.why) + '</td></tr>';
          }).join('') + '</table>';
        var verdict = q.max ? '<div class="verdict good">✅ <b>0 of ' + files.length + ' files read.</b> max(amount) = <b>€' + mx + '</b> comes straight from the <span class="mono">maxValues</span> in the Delta log, whatever the layout. Layout matters for filters, not for this.</div>' :
          '<div class="verdict ' + (read.length <= files.length / 3 ? 'good' : 'bad') + '"><b>' + read.length + ' of ' + files.length + '</b> files read · <b>' + rowsRead + '</b> rows scanned for <b>' + match + '</b> matching row(s).</div>';
        box.querySelector('#clb').innerHTML = '<div class="cl-row"><span class="cl-l">layout</span><div class="tabs">' + lays + '</div></div><div class="cl-row"><span class="cl-l">query</span><div class="tabs">' + qs + '</div></div>' +
          '<div class="cols"><div>' + grid(ev, q, st.lay) + verdict + '</div><div><pre class="cl-code">' + esc(L.ddl) + '</pre><p class="cl-note">' + L.note + '</p>' + list(L.pros.concat(L.cons)) + fileList + '</div></div>';
      }
      box.addEventListener('click', function (e) {
        var b = e.target.closest('[data-lay]'); if (b) { st.lay = b.dataset.lay; draw(); return; }
        var q = e.target.closest('[data-q]'); if (q) { st.q = q.dataset.q; draw(); }
      });
      draw();
    }

    // ---------------------------------------------------------------- what a max() has to read
    var READERS = [
      ['csv', '📄 CSV files', 'Every byte of every file: there are no statistics and no columns.', 100, 'all 6 files, every column'],
      ['pq', '📦 Parquet, plain read', 'Only the <span class="mono">amount</span> column chunks (column pruning), plus the footers that say where they are.', 30, '6 footers + 6 amount column chunks'],
      ['pqf', '📦 Parquet, footers only', 'With aggregate pushdown the reader opens just the <b>footers</b> and combines their min / max statistics. No column data.', 4, '6 footers, no data pages'],
      ['delta', '🔺 Delta table', 'Spark reads the <span class="mono">_delta_log</span>: every add action already holds min / max / numRecords. <b>No data file is opened at all.</b>', 1, 'only the log']
    ];
    function maxSim(el) {
      var st = { r: 'csv' };
      var box = h(title('<em>SELECT max(amount)</em>: what is read?', 'Same six files, four ways to store them. The bar is how much is read from storage.') + '<div id="mxb"></div>');
      el.appendChild(box);
      function draw() {
        var r = READERS.filter(function (x) { return x[0] === st.r; })[0];
        var files = ''; for (var i = 0; i < 6; i++) {
          var parts = r[0] === 'csv' ? '<i class="cl-p on" style="height:62px"></i>' :
            '<i class="cl-p ' + (r[0] === 'pq' ? '' : '') + '" title="day"></i><i class="cl-p" title="store"></i><i class="cl-p ' + (r[0] === 'pq' ? 'on' : '') + '" title="amount"></i><i class="cl-p foot ' + (r[0] === 'pq' || r[0] === 'pqf' ? 'on' : '') + '" title="footer: min / max"></i>';
          files += '<div class="cl-file ' + (r[0] === 'delta' ? 'cl-dim' : '') + '"><small>file ' + (i + 1) + '</small>' + parts + '</div>';
        }
        box.querySelector('#mxb').innerHTML = '<div class="tabs">' + READERS.map(function (x) { return '<button class="' + (x[0] === st.r ? 'on' : '') + '" data-r="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
          '<div class="cl-files">' + (r[0] === 'delta' ? '<div class="cl-file cl-log"><small>_delta_log</small><i class="cl-p on" style="height:62px;background:#bfe3b4"></i></div>' : '') + files + '</div>' +
          '<div class="cl-bar"><i style="width:' + r[3] + '%"></i><span>read: ' + r[4] + '</span></div><p class="lead" style="margin-top:10px">' + r[2] + '</p>' +
          (r[0] === 'pqf' ? '<p class="cl-small">In open-source Spark this is <span class="mono">spark.sql.parquet.aggregatePushdown</span> (off by default). The footer of each file holds the min and max of every column chunk.</p>' : '') +
          (r[0] === 'delta' ? '<p class="cl-small">This metadata-only answer works for <span class="mono">count(*)</span>, <span class="mono">min</span> and <span class="mono">max</span> on columns with statistics (by default the first 32). Files with deletion vectors have to be read, because their stats may no longer be exact. Try it in the 🧪 simulator: <b>max / min / count</b>.</p>' : '');
      }
      box.addEventListener('click', function (e) { var b = e.target.closest('[data-r]'); if (b) { st.r = b.dataset.r; draw(); } });
      draw();
    }

    return {
      id: 'cluster', icon: '🗂️', title: 'Data layout: partitions, Z-ORDER, liquid', sub: 'Where rows land decides which files a query can skip. One table, five layouts, and a max() that reads nothing.',
      thumb: '<div class="cl-th"><i style="background:#f6c7a1"></i><i style="background:#f6c7a1"></i><i style="background:#a9d3f2"></i><i style="background:#a9d3f2"></i><i style="background:#f6c7a1"></i><i style="background:#f6c7a1"></i><i style="background:#a9d3f2"></i><i style="background:#a9d3f2"></i><i style="background:#bfe3b4"></i><i style="background:#bfe3b4"></i><i style="background:#e2c6f0"></i><i style="background:#e2c6f0"></i></div>',
      steps: [
        function (el) {
          el.appendChild(h(title('Three generations of <em>data layout</em>', 'Delta keeps min / max per file. Skipping only works if each file holds a narrow range. Three ways to get there:') +
            '<div class="cmp" style="--n:3"><div class="card sk"><h4>📁 Partitioning</h4>' + list(['<span class="mono">PARTITIONED BY (day)</span>', 'One folder per value (Hive style).', '+Prunes whole folders.', '-One column, fixed forever, small files when values are many.']) + '</div>' +
            '<div class="card sk alt"><h4>🔀 Z-ORDER</h4>' + list(['<span class="mono">OPTIMIZE … ZORDER BY (a, b)</span>', 'Sorts rows along a Z-curve, inside the files.', '+Skipping on several columns.', '-Full rewrite on every run, keys not remembered.']) + '</div>' +
            '<div class="card sk"><h4>💧 Liquid clustering</h4>' + list(['<span class="mono">CLUSTER BY (a, b)</span> or <span class="mono">CLUSTER BY AUTO</span>', 'Hilbert curve, keys stored with the table.', '+Incremental, keys can change any time.', '+The recommended layout for new tables.']) + '</div></div>'));
        },
        layoutSim,
        maxSim,
        function (el) {
          el.appendChild(h(title('Quick check')));
          el.appendChild(quiz({ id: 'cluster', q: 'Your queries filter by <b>store</b> today and by <b>store and day</b> next quarter. The table is 2 TB and grows every hour. Which layout?',
            options: ['PARTITIONED BY (store, day)', 'Liquid clustering: CLUSTER BY (store), later ALTER TABLE … CLUSTER BY (store, day)', 'Z-ORDER BY (store) once, never again', 'No layout: Delta skips files anyway'], correct: 1,
            why: 'Liquid clustering keeps file ranges tight on several columns, OPTIMIZE only touches new data, and the keys can be changed without rewriting the table. Partitioning by two columns would create many small folders and lock the layout in.' }));
        }
      ]
    };
  };
})();
