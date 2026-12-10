/* Liquid clustering, incremental: new files arrive, and OPTIMIZE decides where every row goes.
   window.LiquidDemo(el) renders an animated simulator into el. Used by the Delta Lake and the Performance storyboards.
   Model: 2 clustering keys (customer_id, order_date) -> 8 ranges each -> a cell -> its Hilbert index -> sort, cut into files.
   Files of one clustering run form a ZCube; OPTIMIZE rewrites unclustered files plus partial (small) ZCubes, never stable ones. */
(function () {
  'use strict';
  var N = 8, CW = 40, GX = 46, GY = 14, FILE = 8, STABLE = 32, CMAX = 800, TMAX = 64, BATCH = 10, MAXB = 4;
  var COLORS = ['#7d9cc0', '#e0a458', '#8fbf7f', '#c58bb5', '#6fb3b8', '#d98c7a', '#a59bd6', '#b8b25e', '#5f9ea0', '#d4a5a5', '#8aa1b1', '#c9a66b'];
  var DAYS = ['Oct 1', 'Oct 9', 'Oct 17', 'Oct 25', 'Nov 2', 'Nov 10', 'Nov 18', 'Nov 26', 'Dec 4'];
  var CSS = [
    '.lqd{font-size:15px}',
    '.lqd-ctrl{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:4px 0 10px}',
    '.lqd-ctrl label{font-size:14px;display:flex;gap:5px;align-items:center;cursor:pointer}',
    '.lqd-ctrl .btn[disabled]{opacity:.45;cursor:default}',
    '.lqd-main{display:grid;grid-template-columns:minmax(260px,400px) minmax(0,1fr);gap:18px;align-items:start}',
    '@media (max-width:820px){.lqd-main{grid-template-columns:1fr}}',
    '.lqd svg{width:100%;height:auto;display:block;font-family:var(--mono,monospace)}',
    '.lqd-ctr{display:grid;grid-template-columns:repeat(auto-fit,minmax(118px,1fr));gap:6px;margin-bottom:10px}',
    '.lqd-ctr div{border:2px solid var(--ink,#222);border-radius:10px;padding:4px 8px;background:#fff;line-height:1.15}',
    '.lqd-ctr b{display:block;font-size:22px;font-family:var(--hand,inherit)}',
    '.lqd-ctr small{font-size:12px;color:#666}',
    '.lqd-ctr .warn{background:#fff3e3;border-color:#d9822b}.lqd-ctr .good{background:#eef7ea}',
    '.lqd-ph{list-style:none;padding:0;margin:0 0 8px;display:grid;gap:4px}',
    '.lqd-ph li{border:1.5px dashed #bbb;border-radius:8px;padding:4px 9px;font-size:14px;color:#777;transition:all .3s}',
    '.lqd-ph li.on{border:2px solid #d9822b;background:#fff3e3;color:#222;transform:translateX(4px)}',
    '.lqd-ph li.done{border-style:solid;border-color:#9cc48e;color:#355e2a}',
    '.lqd-calc{font-family:var(--mono,monospace);font-size:12.5px;background:#fbf8f1;border:1.5px solid #ddd3bd;border-radius:8px;padding:6px 8px;min-height:24px;max-height:150px;overflow:hidden}',
    '.lqd-calc div{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.lqd-calc div:first-child{font-weight:700;color:#b35c00}',
    '.lqd-narr{margin-top:8px;font-size:15px;line-height:1.4}',
    '.lqd-line{margin-top:12px}',
    '.lqd-pulse{animation:lqdp .9s ease-in-out infinite alternate}',
    '@keyframes lqdp{from{stroke-opacity:1}to{stroke-opacity:.25}}',
    '.lqd-new{animation:lqdn .8s ease-out}',
    '@keyframes lqdn{from{opacity:0;transform:scale(.6)}to{opacity:1;transform:scale(1)}}'
  ].join('\n');
  function injectCss() {
    if (document.getElementById('lqd-css')) return;
    var s = document.createElement('style'); s.id = 'lqd-css'; s.textContent = CSS; document.head.appendChild(s);
  }
  // Hilbert curve on an N x N grid (N a power of two): cell (x, y) -> position d on the curve
  function xy2d(x, y) {
    var d = 0, s, rx, ry, t;
    for (s = N / 2; s >= 1; s = s / 2) {
      rx = (x & s) ? 1 : 0; ry = (y & s) ? 1 : 0;
      d += s * s * ((3 * rx) ^ ry);
      if (!ry) { if (rx) { x = N - 1 - x; y = N - 1 - y; } t = x; x = y; y = t; }
    }
    return d;
  }
  var CELL = []; (function () { for (var x = 0; x < N; x++) for (var y = 0; y < N; y++) CELL[xy2d(x, y)] = [x, y]; })();
  function seeded(a) { return function () { a = (a + 0x6D2B79F5) >>> 0; var t = Math.imul(a ^ (a >>> 15), a | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  function day(t) { var d = new Date(Date.UTC(2026, 9, 1 + t)); return d.toUTCString().slice(8, 11) + ' ' + d.getUTCDate(); }

  window.LiquidDemo = function (el) {
    injectCss();
    el.innerHTML = '<div class="lqd">' +
      '<div class="lqd-ctrl"><button class="btn" data-a="ins">➕ New orders arrive (INSERT)</button><button class="btn acc" data-a="opt">🗜️ OPTIMIZE</button>' +
      '<button class="btn" data-a="reset">↺</button><label><input type="checkbox" data-a="curve" checked> Hilbert curve</label>' +
      '<label><input type="checkbox" data-a="slow"> slow motion</label></div>' +
      '<div class="lqd-main"><div><svg data-r="grid" viewBox="0 0 ' + (GX + N * CW + 8) + ' ' + (GY + N * CW + 44) + '"></svg></div>' +
      '<div><div class="lqd-ctr" data-r="ctr"></div><ol class="lqd-ph" data-r="ph">' +
      '<li>1 · Pick the input: new files + partial ZCubes</li><li>2 · Every row gets a position on the Hilbert curve</li>' +
      '<li>3 · Sort by that position, cut into files</li><li>4 · Commit: remove the inputs, add the new files</li></ol>' +
      '<div class="lqd-calc" data-r="calc"></div><div class="lqd-narr" data-r="narr"></div></div></div>' +
      '<div class="lqd-line"><svg data-r="line"></svg></div></div>';
    var $ = function (r) { return el.querySelector('[data-r="' + r + '"]'); };
    var rnd, rows, files, cubes, batch, lastRew, totalRew, busy, act, placed, showCurve = true, slow = false, fileNo, cubeNo, calc, removedTotal;

    function mkRow(c, t) { var x = Math.floor(c * N / CMAX), y = Math.floor(t * N / TMAX); var r = { id: rows.length, c: c, t: t, x: x, y: y, d: xy2d(x, y), file: null }; rows.push(r); return r; }
    function cluster(ids) {
      var sorted = ids.slice().sort(function (a, b) { var A = rows[a], B = rows[b]; return A.d - B.d || A.c - B.c || A.t - B.t; });
      var cube = { id: ++cubeNo, files: [], size: sorted.length };
      cube.stable = cube.size >= STABLE;
      for (var i = 0; i < sorted.length; i += FILE) {
        var f = { id: ++fileNo, rows: sorted.slice(i, i + FILE), cube: cube.id, color: COLORS[(fileNo - 1) % COLORS.length], fresh: true };
        f.rows.forEach(function (r) { rows[r].file = f.id; });
        files.push(f); cube.files.push(f.id);
      }
      cubes.push(cube);
      return cube;
    }
    function reset() {
      rnd = seeded(11); rows = []; files = []; cubes = []; batch = 0; lastRew = 0; totalRew = 0; busy = false; act = {}; placed = []; fileNo = 0; cubeNo = 0; calc = []; removedTotal = 0;
      var ids = [];
      for (var i = 0; i < 48; i++) ids.push(mkRow(Math.floor(rnd() * CMAX), Math.floor(rnd() * 48)).id);
      cluster(ids);
      files.forEach(function (f) { f.fresh = false; });
      narr('Six weeks of orders, clustered by <span class="mono">(customer_id, order_date)</span>: 48 rows in 6 files, written by one clustering run, so they form <b>ZCube 1</b>. ' +
        'Each file holds a short stretch of the Hilbert curve, so its box (its min / max in both keys) is small. Press <b>➕</b> to let new orders arrive.');
    }
    function fileOf(id) { return files.find(function (f) { return f.id === id; }); }
    function cubeOf(id) { return cubes.find(function (c) { return c.id === id; }); }
    function box(f) {
      var cs = f.rows.map(function (r) { return rows[r].c; }), ts = f.rows.map(function (r) { return rows[r].t; });
      return { c0: Math.min.apply(0, cs), c1: Math.max.apply(0, cs), t0: Math.min.apply(0, ts), t1: Math.max.apply(0, ts),
        d0: Math.min.apply(0, f.rows.map(function (r) { return rows[r].d; })), d1: Math.max.apply(0, f.rows.map(function (r) { return rows[r].d; })) };
    }
    var px = function (c) { return GX + c / CMAX * N * CW; }, py = function (t) { return GY + (1 - t / TMAX) * N * CW; };
    var QC0 = 300, QC1 = 399;
    function readsQuery(f) { var b = box(f); return b.c1 >= QC0 && b.c0 <= QC1; }

    function drawGrid() {
      var s = '', x, y;
      s += '<rect x="' + px(QC0) + '" y="' + GY + '" width="' + (px(QC1 + 1) - px(QC0)) + '" height="' + N * CW + '" fill="#dcebfa"/>';
      for (x = 0; x < N; x++) for (y = 0; y < N; y++) {
        var hot = act.row != null && rows[act.row].x === x && rows[act.row].y === y;
        s += '<rect x="' + (GX + x * CW) + '" y="' + (GY + (N - 1 - y) * CW) + '" width="' + CW + '" height="' + CW + '" fill="' + (hot ? '#ffd9a8' : 'none') + '" stroke="#e2dccd"/>';
        if (showCurve) s += '<text x="' + (GX + x * CW + 3) + '" y="' + (GY + (N - 1 - y) * CW + 11) + '" font-size="9" fill="#b0a68f">' + xy2d(x, y) + '</text>';
      }
      if (showCurve) s += '<polyline fill="none" stroke="#c9bfa8" stroke-width="1.6" stroke-dasharray="3 3" points="' + CELL.map(function (p) { return (GX + p[0] * CW + CW / 2) + ',' + (GY + (N - 1 - p[1]) * CW + CW / 2); }).join(' ') + '"/>';
      files.forEach(function (f) {
        var b = box(f), un = f.cube == null, inp = act.input && act.input[f.id], skip = act.skip && act.skip[f.cube];
        var col = un ? '#d9822b' : f.color;
        s += '<rect class="' + (inp ? 'lqd-pulse' : '') + (f.fresh ? ' lqd-new' : '') + '" style="transform-origin:' + px((b.c0 + b.c1) / 2) + 'px ' + py((b.t0 + b.t1) / 2) + 'px" x="' + (px(b.c0) - 5) + '" y="' + (py(b.t1 + 1) - 4) + '" width="' + (px(b.c1) - px(b.c0) + 10) + '" height="' + (py(b.t0) - py(b.t1 + 1) + 8) + '" rx="6" fill="' + (un ? 'none' : col) + '" fill-opacity="' + (skip ? 0.07 : 0.16) + '" stroke="' + col + '" stroke-opacity="' + (skip ? 0.35 : 1) + '" stroke-width="' + (inp ? 3 : 1.8) + '"' + (un ? ' stroke-dasharray="6 4"' : '') + '/>';
      });
      rows.forEach(function (r) {
        var f = fileOf(r.file), un = !f || f.cube == null, skip = f && act.skip && act.skip[f.cube], on = act.row === r.id, done = placed.indexOf(r.id) >= 0;
        var cx = px(r.c + 0.5), cy = py(r.t + 0.5);
        if (on) s += '<line x1="' + cx + '" y1="' + cy + '" x2="' + cx + '" y2="' + (GY + N * CW) + '" stroke="#b35c00" stroke-dasharray="2 2"/><line x1="' + cx + '" y1="' + cy + '" x2="' + GX + '" y2="' + cy + '" stroke="#b35c00" stroke-dasharray="2 2"/>';
        s += '<circle cx="' + cx + '" cy="' + cy + '" r="' + (on ? 7 : 4.3) + '" fill="' + (un ? (done ? '#ffd9a8' : '#fff') : f.color) + '" stroke="' + (un ? '#d9822b' : '#333') + '" stroke-width="' + (on ? 2.5 : 1) + '" opacity="' + (skip ? 0.35 : 1) + '"/>';
      });
      for (x = 0; x <= N; x++) s += '<text x="' + (GX + x * CW) + '" y="' + (GY + N * CW + 13) + '" font-size="9.5" text-anchor="middle" fill="#666">' + (x * CMAX / N) + '</text>';
      for (y = 0; y <= N; y++) s += '<text x="' + (GX - 4) + '" y="' + (GY + (N - y) * CW + 3) + '" font-size="9" text-anchor="end" fill="#666">' + DAYS[y] + '</text>';
      s += '<text x="' + (GX + N * CW / 2) + '" y="' + (GY + N * CW + 28) + '" font-size="10" text-anchor="middle" fill="#333">customer_id → 8 ranges · blue: customer_id 300–399</text>';
      s += '<text x="' + (GX + N * CW / 2) + '" y="' + (GY + N * CW + 41) + '" font-size="10" text-anchor="middle" fill="#333">↑ order_date → 8 ranges · box = one file\'s min…max</text>';
      $('grid').innerHTML = s;
    }
    function drawLine() {
      var L = 112, SW = 8, W = L + 64 * SW + 10, lanes = [], s = '', y;
      cubes.forEach(function (c) { lanes.push({ label: 'ZCube ' + c.id + ' · ' + c.size + ' rows · ' + (c.stable ? 'stable' : 'partial'), files: c.files.map(fileOf), cube: c }); });
      var un = files.filter(function (f) { return f.cube == null; });
      if (un.length) lanes.push({ label: 'not clustered yet', files: un });
      if (placed.length) lanes.push({ label: 'rows being placed', dots: true });
      var H = 26 + lanes.length * 22 + 6;
      s += '<text x="' + L + '" y="11" font-size="10.5" fill="#333">position on the Hilbert curve: 0 … 63 (the number in each cell)</text>';
      for (var i = 0; i <= 64; i += 8) s += '<line x1="' + (L + i * SW) + '" y1="16" x2="' + (L + i * SW) + '" y2="' + (H - 4) + '" stroke="#e2dccd"/><text x="' + (L + i * SW) + '" y="' + (H + 6) + '" font-size="9" text-anchor="middle" fill="#888">' + i + '</text>';
      lanes.forEach(function (ln, k) {
        y = 20 + k * 22;
        var skip = ln.cube && act.skip && act.skip[ln.cube.id], inpLane = ln.cube && !ln.cube.stable && act.input;
        s += '<text x="' + (L - 6) + '" y="' + (y + 12) + '" font-size="10" text-anchor="end" fill="' + (skip ? '#999' : inpLane || (!ln.cube && !ln.dots) ? '#b35c00' : '#333') + '">' + ln.label + '</text>';
        if (ln.dots) placed.forEach(function (id) { var r = rows[id]; s += '<circle class="lqd-new" style="transform-origin:' + (L + r.d * SW + 4) + 'px ' + (y + 8) + 'px" cx="' + (L + r.d * SW + 4) + '" cy="' + (y + 8) + '" r="3.6" fill="#ffd9a8" stroke="#d9822b"/>'; });
        else ln.files.forEach(function (f) {
          var b = box(f), inp = act.input && act.input[f.id];
          s += '<rect class="' + (inp ? 'lqd-pulse' : '') + '" x="' + (L + b.d0 * SW) + '" y="' + (y + 1) + '" width="' + Math.max(SW, (b.d1 - b.d0 + 1) * SW) + '" height="15" rx="3" fill="' + (f.cube == null ? '#fff3e3' : f.color) + '" fill-opacity="' + (skip ? 0.35 : 0.9) + '" stroke="' + (f.cube == null ? '#d9822b' : '#333') + '" stroke-width="' + (inp ? 2.4 : 1) + '"' + (f.cube == null ? ' stroke-dasharray="4 3"' : '') + '/>';
        });
      });
      var svg = $('line'); svg.setAttribute('viewBox', '0 0 ' + W + ' ' + (H + 10)); svg.innerHTML = s;
    }
    function drawCtr() {
      var un = files.filter(function (f) { return f.cube == null; }).length, q = files.filter(readsQuery).length;
      $('ctr').innerHTML = '<div><b>' + files.length + '</b><small>live files</small></div>' +
        '<div class="' + (un ? 'warn' : 'good') + '"><b>' + un + '</b><small>not clustered yet</small></div>' +
        '<div class="' + (q > 3 ? 'warn' : 'good') + '"><b>' + q + ' / ' + files.length + '</b><small>files the blue query opens</small></div>' +
        '<div><b>' + lastRew + '</b><small>rows rewritten by the last OPTIMIZE</small></div>' +
        '<div><b>' + totalRew + '</b><small>rows rewritten in total</small></div>';
      $('calc').innerHTML = calc.length ? calc.slice(0, 7).map(function (c) { return '<div>' + c + '</div>'; }).join('') : '<div style="color:#999;font-weight:400">the calculation for each row shows up here during OPTIMIZE</div>';
    }
    function phase(k) { el.querySelectorAll('.lqd-ph li').forEach(function (li, i) { li.className = k == null ? '' : i < k ? 'done' : i === k ? 'on' : ''; }); }
    function narr(h) { $('narr').innerHTML = h; }
    function draw() {
      drawGrid(); drawLine(); drawCtr();
      el.querySelectorAll('[data-a="ins"],[data-a="opt"],[data-a="reset"]').forEach(function (b) { b.disabled = busy; });
    }
    function wait(ms) { return new Promise(function (res) { setTimeout(res, slow ? ms * 2.2 : ms); }); }
    function alive() { return el.isConnected; }

    function insert() {
      if (batch >= MAXB) { narr('The demo holds four batches. Run <b>OPTIMIZE</b>, or press ↺ to start again.'); return; }
      files.forEach(function (f) { f.fresh = false; });
      var ids = [];
      for (var i = 0; i < BATCH; i++) ids.push(mkRow(Math.floor(rnd() * CMAX), 48 + batch * 4 + Math.floor(rnd() * 4)).id);
      var f = { id: ++fileNo, rows: ids, cube: null, color: '#d9822b', fresh: true };
      ids.forEach(function (r) { rows[r].file = f.id; }); files.push(f); batch++; lastRew = 0;
      phase(null); calc = [];
      narr('<b>' + BATCH + ' new orders</b> landed as one Parquet file, in arrival order: recent dates, but customers from 0 to 799. Its box (dashed) is as wide as the table, so the blue query has to open it. ' +
        'Small writes land unclustered like this. Larger writes can be clustered while they are written, and the rest waits for OPTIMIZE. Add another batch, or run <b>OPTIMIZE</b>.');
      draw();
    }
    function optimize() {
      var newFiles = files.filter(function (f) { return f.cube == null; });
      if (!newFiles.length) { narr('Nothing to do: every file already belongs to a ZCube. On a liquid table OPTIMIZE is cheap when no new data arrived.'); return; }
      busy = true; files.forEach(function (f) { f.fresh = false; });
      var partial = cubes.filter(function (c) { return !c.stable; }), stable = cubes.filter(function (c) { return c.stable; });
      var input = newFiles.concat([].concat.apply([], partial.map(function (c) { return c.files.map(fileOf); })));
      act = { input: {}, skip: {} };
      input.forEach(function (f) { act.input[f.id] = 1; }); stable.forEach(function (c) { act.skip[c.id] = 1; });
      var ids = [].concat.apply([], input.map(function (f) { return f.rows; }));
      calc = []; placed = []; phase(0);
      narr('<b>Step 1 · choose the input.</b> OPTIMIZE reads the log and takes <b>' + newFiles.length + ' file(s) that are not clustered yet</b>' +
        (partial.length ? ' plus the <b>partial ZCube' + (partial.length > 1 ? 's ' : ' ') + partial.map(function (c) { return c.id; }).join(', ') + '</b> (smaller than the size threshold, so it is merged with the new data)' : '') + '. ' +
        (stable.length ? '<b>Stable ZCube' + (stable.length > 1 ? 's ' : ' ') + stable.map(function (c) { return c.id; }).join(', ') + '</b> (greyed out) ' + (stable.length > 1 ? 'are' : 'is') + ' big enough and is <b>not touched</b>. ' : '') +
        'That is what makes liquid clustering incremental. Here a ZCube is stable from ' + STABLE + ' rows; in open-source Delta Lake the default threshold is about 100 GB.');
      draw();
      wait(2600).then(function () {
        if (!alive()) return;
        phase(1);
        narr('<b>Step 2 · a position on the curve for every row.</b> Each clustering key becomes a <b>range number</b> (here 8 ranges per key; the engine samples the values so that each range holds about the same number of rows). ' +
          'The two range numbers name a cell, and the <b>Hilbert curve</b> visits the cells in one line, so each cell has one number. Rows that are close on the curve are close in <b>both</b> keys.');
        var i = 0;
        function nextRow() {
          if (!alive()) return;
          if (i >= ids.length) { act.row = null; draw(); wait(900).then(step3); return; }
          var r = rows[ids[i++]];
          act.row = r.id; placed.push(r.id);
          calc.unshift('customer ' + r.c + ' → range ' + r.x + ' · ' + day(r.t) + ' → range ' + r.y + ' · hilbert(' + r.x + ',' + r.y + ') = ' + r.d);
          draw();
          wait(ids.length > 30 ? 170 : 300).then(nextRow);
        }
        nextRow();
      });
      function step3() {
        if (!alive()) return;
        phase(2);
        var removed = input.length;
        files = files.filter(function (f) { return !act.input[f.id]; });
        cubes = cubes.filter(function (c) { return c.stable; });
        var cube = cluster(ids);
        placed = []; act = { skip: act.skip };
        lastRew = ids.length; totalRew += ids.length; removedTotal += removed;
        calc.unshift('sort ' + ids.length + ' rows by hilbert index → cut every ' + FILE + ' rows → ' + cube.files.length + ' file(s)');
        narr('<b>Step 3 · sort and cut.</b> The ' + ids.length + ' rows are sorted by their position on the curve and cut into files of the target size (here ' + FILE + ' rows). ' +
          'Every new file covers one short stretch of the curve, so its min / max box is small in both keys, and the blue query can skip most of them.');
        draw();
        wait(2600).then(function () {
          if (!alive()) return;
          phase(3);
          narr('<b>Step 4 · commit.</b> One commit <b>removes</b> the ' + removed + ' input file(s) and <b>adds</b> ' + cube.files.length + ' new one(s), with <span class="mono">dataChange: false</span>: the same rows, a new layout. ' +
            'The new files form <b>ZCube ' + cube.id + '</b> with ' + cube.size + ' rows: ' + (cube.stable ? '<b>stable</b>, so later runs leave it alone.' : '<b>partial</b>, so the next OPTIMIZE takes it again together with the next new data.') +
            ' The removed files stay on storage for time travel until VACUUM. On Unity Catalog managed tables, predictive optimization runs this OPTIMIZE for you.');
          busy = false; act = {}; draw();
        });
      }
    }
    el.addEventListener('click', function (e) {
      var b = e.target.closest('[data-a]'); if (!b || b.disabled) return;
      var a = b.dataset.a;
      if (a === 'curve') { showCurve = b.checked; draw(); return; }
      if (a === 'slow') { slow = b.checked; return; }
      if (busy) return;
      if (a === 'ins') insert(); else if (a === 'opt') optimize(); else if (a === 'reset') { reset(); phase(null); draw(); }
    });
    reset(); draw();
  };
})();
