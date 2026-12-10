/* Performance storyboard, part 2: shuffle, broadcast hash join, sort-merge join, join types and strategies,
   skew, spill and explosion, Python UDFs and the driver, Photon and serverless, the checklist.
   Every animation runs through Anim(el): it stops by itself when the step changes (el leaves the page). */
(function () {
  'use strict';
  var S = window.Storyboard, title = S.title, list = S.list, esc = S.esc;
  function h(html) { var d = S.h(html); d.className = 'p2'; return d; }
  var P = window.PERF, sql = P.sql, tbl = P.tbl, fmt = P.fmt;
  var SC = window.PERF_SCENES = window.PERF_SCENES || [];
  var NS = 'http://www.w3.org/2000/svg';

  // ═══════════════════════════════════════════════════════════════ toolkit
  var COL = ['#2a6fb0', '#d1682e', '#2f8a57', '#6b4fb3', '#c99a1b', '#1f8a88', '#bf3b2f', '#7a6f5c', '#d4699a', '#4b8f2f', '#9c5a2a', '#3c4fa8', '#a07cc9', '#3fa3a3', '#c7882c', '#5d6470'];
  function pc(i) { return COL[((i % COL.length) + COL.length) % COL.length]; }
  function svg(w, hh, cls) { var s = document.createElementNS(NS, 'svg'); s.setAttribute('viewBox', '0 0 ' + w + ' ' + hh); s.setAttribute('class', 'p2-svg ' + (cls || '')); return s; }
  function E(parent, tag, attrs, text) {
    var e = document.createElementNS(NS, tag);
    for (var k in attrs) if (attrs[k] != null) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    if (parent) parent.appendChild(e);
    return e;
  }
  function at(node, x, y) { node.setAttribute('transform', 'translate(' + x.toFixed(1) + ',' + y.toFixed(1) + ')'); node._x = x; node._y = y; }
  function chip(parent, txt, fill, w, x, y, cls) {
    var g = E(parent, 'g', { 'class': 'p2-chip ' + (cls || '') });
    g._r = E(g, 'rect', { x: -w / 2, y: -11, width: w, height: 22, rx: 7, fill: fill || '#fff' });
    g._t = E(g, 'text', { x: 0, y: 4.5, 'text-anchor': 'middle' }, txt);
    if (x != null) at(g, x, y);
    return g;
  }
  function paint(g, fill, ink) { g._r.setAttribute('fill', fill); g._t.setAttribute('fill', ink || '#fff'); }
  function dot(parent, x, y, r, fill, cls) { var g = E(parent, 'g', { 'class': 'p2-dot ' + (cls || '') }); g._c = E(g, 'circle', { cx: 0, cy: 0, r: r, fill: fill }); at(g, x, y); return g; }
  function boxR(parent, x, y, w, hh, label, cls, sub) {
    E(parent, 'rect', { x: x, y: y, width: w, height: hh, rx: 14, 'class': 'p2-box ' + (cls || '') });
    if (label) E(parent, 'text', { x: x + 12, y: y + 20, 'class': 'p2-lbl' }, label);
    if (sub) E(parent, 'text', { x: x + w - 10, y: y + 20, 'class': 'p2-sub', 'text-anchor': 'end' }, sub);
  }
  function ease(k) { return k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2; }
  function rng(seed) { var s = seed | 0 || 1; return function () { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; return s / 0x7fffffff; }; }
  function pow2(n) { var c = 1; while (c < n) c *= 2; return c; }
  function gbs(b) { return P.bytes(b); }

  // One rAF loop per step. Tweens stop when the step's element is gone, or on reset().
  function Anim(root) {
    var items = [], running = false, gen = 0;
    function loop(now) {
      if (!root.isConnected) { items = []; running = false; return; }
      var keep = [], fin = [];
      for (var i = 0; i < items.length; i++) {
        var a = items[i];
        if (a.g !== gen) continue;
        if (now < a.t0) { keep.push(a); continue; }
        var k = a.d ? Math.min(1, (now - a.t0) / a.d) : 1;
        a.f(a.lin ? k : ease(k), k);
        (k >= 1 ? fin : keep).push(a);
      }
      items = keep;
      fin.forEach(function (a) { if (a.g === gen && a.done) a.done(); });
      if (items.length) requestAnimationFrame(loop); else running = false;
    }
    function add(d, f, delay, done, lin) {
      items.push({ t0: performance.now() + (delay || 0), d: d, f: f || function () { }, done: done, g: gen, lin: lin });
      if (!running) { running = true; requestAnimationFrame(loop); }
    }
    return {
      add: add,
      wait: function (ms, fn) { add(ms, null, 0, fn); },
      move: function (node, x1, y1, d, delay, done, arc) {
        var x0 = null, y0 = null;
        add(d, function (k) {
          if (x0 === null) { x0 = node._x || 0; y0 = node._y || 0; }
          at(node, x0 + (x1 - x0) * k, y0 + (y1 - y0) * k - (arc || 0) * Math.sin(Math.PI * k));
        }, delay, done);
      },
      count: function (elm, from, to, d, f, delay) { add(d, function (k) { elm.textContent = f(from + (to - from) * k); }, delay); },
      reset: function () { gen++; items = []; },
      busy: function () { return items.length > 0; }
    };
  }
  // fly an HTML clone from one element to another inside a position:relative root
  function fly(root, A, from, to, html, ms, done, cls) {
    var r = root.getBoundingClientRect(), a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
    var f = document.createElement('div');
    f.className = 'p2-flyer ' + (cls || '');
    f.innerHTML = html;
    f.style.left = (a.left - r.left) + 'px'; f.style.top = (a.top - r.top) + 'px';
    root.appendChild(f);
    var dx = b.left - a.left, dy = b.top - a.top;
    A.add(ms, function (k) { f.style.transform = 'translate(' + (dx * k).toFixed(1) + 'px,' + (dy * k - 34 * Math.sin(Math.PI * k)).toFixed(1) + 'px)'; }, 0, function () { f.remove(); if (done) done(); });
  }
  function ctrs(items) {
    return '<div class="p2-ctrs">' + items.map(function (c) { return '<div class="p2-ctr ' + (c[2] || '') + '" data-c="' + c[0] + '"><b>' + (c[3] || '0') + '</b><small>' + c[1] + '</small></div>'; }).join('') + '</div>';
  }
  function setC(box, k, txt, cls) {
    var c = box.querySelector('.p2-ctr[data-c="' + k + '"]');
    if (!c) return;
    c.querySelector('b').textContent = txt;
    if (cls != null) c.className = 'p2-ctr ' + cls;
  }
  function q$(box, s) { return box.querySelector(s); }
  function seg(name, opts, cur) {
    return '<span class="p2-seg" data-seg="' + name + '">' + opts.map(function (o) { var v = Array.isArray(o) ? o[0] : o, l = Array.isArray(o) ? o[1] : o; return '<button class="' + (String(v) === String(cur) ? 'on' : '') + '" data-v="' + v + '">' + l + '</button>'; }).join('') + '</span>';
  }
  function onSeg(box, name, fn) {
    var g = box.querySelector('.p2-seg[data-seg="' + name + '"]');
    g.querySelectorAll('button').forEach(function (b) {
      b.onclick = function () { g.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); }); fn(b.dataset.v); };
    });
  }
  function quizStep(head, qs) {
    return function (el, api) {
      el.appendChild(h(title(head || 'Quick check')));
      qs.forEach(function (q) { el.appendChild(api.quiz(q)); });
    };
  }
  function say(box, html) { var s = q$(box, '.p2-say'); if (s) { s.innerHTML = html; s.classList.remove('p2-pulse'); void s.offsetWidth; s.classList.add('p2-pulse'); } }

  // ═══════════════════════════════════════════════════════════════ 1 · shuffle
  var WKEYS = ['ana', 'ben', 'cy', 'dora', 'eve', 'finn'];
  var CK16 = ['cy', 'ben', 'eve', 'ana', 'gus', 'dora', 'jon', 'finn', 'max', 'ivo', 'rosa', 'hana', 'sam', 'nia', 'uma', 'kai'];

  SC.push({
    id: 'shuffle', icon: '🔀', title: 'What a shuffle really does', sub: 'Hash the key, write files by partition, pull them over the network. And how to move less.',
    thumb: '<div class="p2-th"><svg viewBox="0 0 220 110"><g fill="none" stroke="#8f897c" stroke-width="1.5" stroke-dasharray="4 4"><path d="M40 25 C110 25 110 85 180 85"/><path d="M40 85 C110 85 110 25 180 25"/><path d="M40 55 C110 55 110 55 180 55"/></g>' +
      '<rect x="8" y="8" width="54" height="94" rx="10" fill="#fff" stroke="#2c2a26" stroke-width="2"/><rect x="158" y="8" width="54" height="94" rx="10" fill="#fff" stroke="#2c2a26" stroke-width="2"/>' +
      '<circle cx="26" cy="28" r="7" fill="#2a6fb0"/><circle cx="44" cy="28" r="7" fill="#d1682e"/><circle cx="26" cy="55" r="7" fill="#2f8a57"/><circle cx="44" cy="55" r="7" fill="#2a6fb0"/><circle cx="26" cy="82" r="7" fill="#d1682e"/><circle cx="44" cy="82" r="7" fill="#2f8a57"/>' +
      '<circle cx="176" cy="28" r="7" fill="#2a6fb0"/><circle cx="194" cy="28" r="7" fill="#2a6fb0"/><circle cx="176" cy="55" r="7" fill="#2f8a57"/><circle cx="194" cy="55" r="7" fill="#2f8a57"/><circle cx="176" cy="82" r="7" fill="#d1682e"/><circle cx="194" cy="82" r="7" fill="#d1682e"/>' +
      '<text x="110" y="106" text-anchor="middle" font-family="JetBrains Mono" font-size="10" fill="#2c2a26">pmod(hash(key), N)</text></svg></div>',
    steps: [
      // ── 1.1 why rows move
      function (el) {
        var box = h(title('Why rows have to <em>move</em>', 'You ask for the total per customer. Each executor read a random slice of the table, so the rows of <b>ana</b> sit on all four machines. To add them up, every <b>ana</b> row must end up in the same task. Moving rows between machines so that equal keys meet is a <b>shuffle</b>.') +
          '<div class="cols" style="grid-template-columns:1fr 2.6fr;gap:18px"><div>' + sql('SELECT customer, sum(amount)\nFROM sales\nGROUP BY customer') +
          list(['<b>Narrow</b> work (<span class="mono">filter</span>, <span class="mono">select</span>, <span class="mono">withColumn</span>) runs on the rows where they already are. No shuffle.',
            '<b>Wide</b> work (<span class="mono">GROUP BY</span>, <span class="mono">JOIN</span>, <span class="mono">DISTINCT</span>, window functions, a global <span class="mono">ORDER BY</span>) needs equal keys together: a shuffle.',
            'In the plan a shuffle is an <span class="mono">Exchange</span>. It is also a stage boundary.']) +
          '<p class="pf-small">Here we move the raw rows to see the mechanics. Real Spark first adds up each task\'s rows (step 5), then shuffles the small partial sums.</p></div><div>' +
          '<div class="ctrls"><button class="btn acc" id="b1">① hash every key</button><button class="btn" id="b2" disabled>② shuffle</button><button class="btn" id="b3" disabled>③ add up</button><button class="btn" id="b0">↺ again</button></div>' +
          '<div class="pf-stage" id="st"></div><div class="p2-say">24 rows, 6 customers, 4 executors. Click ①.</div></div></div>');
        el.appendChild(box);
        var A = Anim(el), s, rows, phase;
        function build() {
          A.reset(); phase = 0;
          q$(box, '#st').innerHTML = '';
          s = svg(1000, 450); q$(box, '#st').appendChild(s);
          for (var e = 0; e < 4; e++) {
            boxR(s, 18 + e * 246, 12, 226, 108, 'Executor ' + (e + 1), '', 'stage 1 · map');
            boxR(s, 18 + e * 246, 222, 226, 218, 'partition ' + e, 'p2-red', 'stage 2 · reduce');
          }
          E(s, 'rect', { x: 8, y: 136, width: 984, height: 70, rx: 14, 'class': 'p2-net' });
          E(s, 'text', { x: 500, y: 177, 'class': 'p2-nettxt', 'text-anchor': 'middle' }, 'network');
          rows = [];
          for (e = 0; e < 4; e++) for (var j = 0; j < 6; j++) {
            var k = WKEYS[(j * 5 + e * 2) % 6], v = 1 + (e * 13 + j * 7) % 9;
            var g = chip(s, k + ' ' + v, '#fff', 62, 18 + e * 246 + 44 + (j % 3) * 70, 52 + Math.floor(j / 3) * 34);
            g._t.setAttribute('fill', '#2c2a26');
            rows.push({ e: e, k: k, v: v, g: g, p: P.bucket(k, 4) });
          }
          q$(box, '#b1').disabled = false; q$(box, '#b2').disabled = true; q$(box, '#b3').disabled = true;
          say(box, '24 rows, 6 customers, 4 executors. Click ①.');
        }
        q$(box, '#b1').onclick = function () {
          if (phase !== 0) return; phase = 1; this.disabled = true;
          rows.forEach(function (r, i) {
            A.add(260, function (k) { r.g.setAttribute('opacity', 0.4 + 0.6 * k); }, i * 45, function () { paint(r.g, pc(r.p)); });
          });
          var seen = {}, lines = [];
          WKEYS.forEach(function (k) { if (!seen[k]) { seen[k] = 1; lines.push('<span class="p2-k" style="background:' + pc(P.bucket(k, 4)) + '">' + k + '</span> hash = ' + fmt(P.hash(k)) + ' → mod 4 = <b>' + P.bucket(k, 4) + '</b>'); } });
          say(box, 'Every map task computes <span class="mono">pmod(hash(key), 4)</span>. The colour is the partition number:<br>' + lines.join(' · '));
          A.wait(24 * 45 + 300, function () { q$(box, '#b2').disabled = false; });
        };
        q$(box, '#b2').onclick = function () {
          if (phase !== 1) return; phase = 2; this.disabled = true;
          var n = [0, 0, 0, 0], moved = 0;
          rows.forEach(function (r, i) {
            var c = n[r.p]++;
            r.tx = 18 + r.p * 246 + 44 + (c % 3) * 70; r.ty = 262 + Math.floor(c / 3) * 30;
            if (r.e !== r.p) moved++;
            A.move(r.g, r.tx, r.ty, 1000, i * 55, null, 40);
          });
          var empty = [0, 1, 2, 3].filter(function (p) { return n[p] === 0; });
          say(box, '<b>' + moved + ' of 24</b> rows crossed the network to the executor that owns their partition; the rest stayed on their machine. Equal keys now sit together. ' +
            (empty.length ? 'Partition ' + empty.join(', ') + ' got nothing while others got two or more customers: a hash <b>spreads</b> keys, it does not <b>balance</b> them.' : 'With only 6 keys, how evenly they spread is luck: a hash spreads keys, it does not balance them.'));
          A.wait(24 * 55 + 1000, function () { q$(box, '#b3').disabled = false; });
        };
        q$(box, '#b3').onclick = function () {
          if (phase !== 2) return; phase = 3; this.disabled = true;
          for (var p = 0; p < 4; p++) {
            var keys = []; rows.forEach(function (r) { if (r.p === p && keys.indexOf(r.k) < 0) keys.push(r.k); });
            keys.forEach(function (k, gi) {
              var mine = rows.filter(function (r) { return r.p === p && r.k === k; }), sum = 0;
              mine.forEach(function (r) { sum += r.v; });
              mine.forEach(function (r, i) {
                A.move(r.g, 18 + p * 246 + 113, 262 + gi * 34, 700, 100 * gi, i === 0 ? function () {
                  mine.forEach(function (x, xi) { if (xi) x.g.remove(); });
                  r.g._r.setAttribute('x', -80); r.g._r.setAttribute('width', 160);
                  r.g._t.textContent = k + '  Σ = ' + sum + '  (' + mine.length + ' rows)';
                } : null);
              });
            });
          }
          say(box, 'Each reduce task now owns <b>all</b> rows of its keys, so its sums are final. That is the whole point of the shuffle.');
        };
        q$(box, '#b0').onclick = build;
        build();
      },
      // ── 1.2 the partition formula
      function (el) {
        var box = h(title('Which partition does a row go to?', 'Every map task runs the same small formula on the key of every row. Type some keys and change N.') +
          '<div class="ctrls">keys <input class="p2-in" id="ks" style="width:min(460px,90%)" value="ana, ben, cy, 42, 42, null, dora, eve, NULL"> N = ' + seg('n', [4, 8, 16, 200], 8) + '</div>' +
          '<div class="cols" style="grid-template-columns:1.05fr 1fr;gap:18px"><div id="tb"></div><div><div id="strip"></div>' +
          sql('partition = pmod(murmur3_hash(key), N)   -- Spark\n-- N = spark.sql.shuffle.partitions (200 by default on classic)') + '</div></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['<b>Same key, same number</b>: on every machine, in every task, in both tables of a join. That is why the rows of one key meet.',
            '<b>Change N and everything moves</b>: try 4 → 8. The numbers change because the divisor changed.',
            '<b>All nulls land together</b>: Spark\'s hash of a null is just the seed (42), so every null key goes to one partition. With N = 200 that is partition 42. This is the classic cause of one huge partition.']) + '</div><div>' +
          '<div class="callout sk thin">🧮 <b>Toy hash.</b> This page uses a small, readable hash so you can follow the numbers. Spark uses <b>Murmur3</b> with seed 42, and <span class="mono">pmod</span> so the result is never negative. Different numbers, same idea.</div></div></div>');
        el.appendChild(box);
        var N = 8;
        function hv(k) { return /^null$/i.test(k) ? 42 : P.hash(k); }
        function draw() {
          var keys = q$(box, '#ks').value.split(',').map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 14);
          var hits = {};
          q$(box, '#tb').innerHTML = tbl(['key', 'hash(key)', 'pmod(hash, ' + N + ')', 'goes to'], keys.map(function (k) {
            var hh = hv(k), p = hh % N;
            hits[p] = (hits[p] || 0) + 1;
            return ['<span class="mono">' + esc(/^null$/i.test(k) ? 'NULL' : k) + '</span>', '<span class="mono">' + fmt(hh) + (/^null$/i.test(k) ? ' (seed)' : '') + '</span>', '<span class="mono">' + fmt(hh) + ' mod ' + N + '</span>',
              '<span class="p2-k" style="background:' + pc(p) + '">partition ' + p + '</span>'];
          }));
          var cells = '';
          for (var p = 0; p < N; p++) cells += '<i class="' + (hits[p] ? 'on' : '') + '" style="' + (hits[p] ? 'background:' + pc(p) : '') + '" title="partition ' + p + '">' + (N <= 16 ? p : '') + (hits[p] && N <= 16 ? '<b>' + hits[p] + '</b>' : '') + '</i>';
          q$(box, '#strip').innerHTML = '<div class="pf-small">the ' + N + ' shuffle partitions (coloured = gets rows)</div><div class="p2-strip ' + (N > 16 ? 'many' : '') + '">' + cells + '</div>';
        }
        q$(box, '#ks').oninput = draw;
        onSeg(box, 'n', function (v) { N = +v; draw(); });
        draw();
      },
      // ── 1.3 the full shuffle animation
      function (el) {
        var box = h(title('A shuffle, <em>end to end</em>', '40 rows on 4 executors, 4 shuffle partitions. Each dot stands for 5 million rows (about 500 MB). Run the three phases.') +
          '<div class="ctrls"><button class="btn acc" id="p1">① hash</button><button class="btn" id="p2" disabled>② write shuffle files</button><button class="btn" id="p3" disabled>③ fetch over the network</button><button class="btn" id="pa">▶ play all</button><button class="btn" id="p0">↺</button></div>' +
          ctrs([['rows', 'rows shuffled'], ['w', 'shuffle write (local disk)'], ['r', 'shuffle read'], ['net', 'of it over the network', 'bad'], ['blk', 'blocks fetched (M × N = 16)']]) +
          '<div class="pf-stage mt" id="st"></div><div class="p2-say">Phase ① colours each row by its target partition.</div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['<b>Map side</b> (end of stage 1): each task sorts its rows by target partition and writes <b>one shuffle file</b> to its local disk, with one block per target partition.',
            '<b>Reduce side</b> (start of stage 2): reduce task <i>p</i> fetches block <i>p</i> from <b>every</b> map task. Blocks on the same machine are read locally; the rest cross the network.']) + '</div><div>' +
          list(['M map tasks × N partitions = M × N blocks. 400 map tasks × 200 partitions = <b>80,000</b> blocks.', 'In the query profile: the <span class="mono">Exchange</span> operator, with shuffle bytes written and read. The bytes read are what crossed the wire.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, rows, phase, DOT = 5e8;
        var MX = 18, MW = 300, RX = 682, RW = 300;
        function by(i) { return 16 + i * 112; }
        function build() {
          A.reset(); phase = 0;
          ['rows', 'w', 'r', 'net', 'blk'].forEach(function (k) { setC(box, k, k === 'blk' ? '0 / 16' : '0'); });
          q$(box, '#st').innerHTML = ''; s = svg(1000, 466); q$(box, '#st').appendChild(s);
          for (var i = 0; i < 4; i++) {
            boxR(s, MX, by(i), MW, 100, 'Executor ' + (i + 1) + ' · map', '', '');
            for (var p = 0; p < 4; p++) {
              E(s, 'rect', { x: MX + 158 + p * 34, y: by(i) + 26, width: 28, height: 66, rx: 6, 'class': 'p2-bin', stroke: pc(p) });
              E(s, 'text', { x: MX + 172 + p * 34, y: by(i) + 22, 'class': 'p2-sub', 'text-anchor': 'middle' }, 'p' + p);
            }
            boxR(s, RX, by(i), RW, 100, 'Executor ' + (i + 1) + ' · reduce task p' + i, 'p2-red', '');
          }
          E(s, 'rect', { x: 340, y: 10, width: 320, height: 446, rx: 18, 'class': 'p2-net' });
          E(s, 'text', { x: 500, y: 236, 'class': 'p2-nettxt', 'text-anchor': 'middle' }, 'network');
          E(s, 'text', { x: 500, y: 258, 'class': 'p2-sub', 'text-anchor': 'middle' }, 'same 4 machines on both sides');
          s._lines = E(s, 'g', {});
          rows = [];
          for (i = 0; i < 4; i++) for (var j = 0; j < 10; j++) {
            var k = CK16[(i * 10 + j * 3 + i) % 16];
            rows.push({ e: i, k: k, p: P.bucket(k, 4), g: dot(s, MX + 24 + (j % 5) * 25, by(i) + 48 + Math.floor(j / 5) * 26, 8, '#bdb6a6') });
          }
          q$(box, '#p1').disabled = false; q$(box, '#p2').disabled = true; q$(box, '#p3').disabled = true;
          say(box, 'Phase ① colours each row by its target partition.');
        }
        function hashP(done) {
          if (phase !== 0) return; phase = 1; q$(box, '#p1').disabled = true;
          rows.forEach(function (r, i) { A.add(250, function (k) { r.g._c.setAttribute('r', 8 + 3 * Math.sin(Math.PI * k)); }, i * 30, function () { r.g._c.setAttribute('fill', pc(r.p)); }); });
          say(box, '① Each map task computes <span class="mono">pmod(hash(customer), 4)</span> for its rows. Nothing has moved yet.');
          A.wait(40 * 30 + 300, function () { q$(box, '#p2').disabled = false; if (done) done(); });
        }
        function writeP(done) {
          if (phase !== 1) return; phase = 2; q$(box, '#p2').disabled = true;
          var fill = {}, written = 0;
          rows.forEach(function (r, i) {
            var key = r.e + '-' + r.p, n = fill[key] = (fill[key] || 0) + 1;
            r.bin = n;
            A.move(r.g, MX + 172 + r.p * 34, by(r.e) + 92 - 7 - (n - 1) * 7, 600, i * 35, function () { written++; setC(box, 'w', '≈ ' + gbs(written * DOT)); setC(box, 'rows', fmt(written * 5) + 'M'); });
          });
          say(box, '② Each task groups its rows by partition and writes them to <b>local disk</b>: one shuffle file per map task, one block per partition. This is <b>shuffle write</b>.');
          A.wait(40 * 35 + 700, function () { q$(box, '#p3').disabled = false; if (done) done(); });
        }
        function fetchP() {
          if (phase !== 2) return; phase = 3; q$(box, '#p3').disabled = true;
          var nr = [0, 0, 0, 0], read = 0, net = 0, blocks = 0, t = 0;
          for (var p = 0; p < 4; p++) for (var i = 0; i < 4; i++) (function (p, i, delay) {
            var blk = rows.filter(function (r) { return r.p === p && r.e === i; }), local = p === i;
            A.wait(delay, function () {
              var ln = E(s._lines, 'path', { d: 'M' + (MX + 172 + p * 34) + ' ' + (by(i) + 60) + ' C 500 ' + (by(i) + 60) + ', 500 ' + (by(p) + 50) + ', ' + RX + ' ' + (by(p) + 50), 'class': 'p2-fetch' + (local ? ' local' : ''), stroke: pc(p) });
              blocks++; setC(box, 'blk', blocks + ' / 16');
              blk.forEach(function (r, bi) {
                var n = nr[p]++;
                A.move(r.g, RX + 24 + (n % 11) * 25, by(p) + 44 + Math.floor(n / 11) * 22, 700, bi * 40, function () {
                  read++; if (!local) net++;
                  setC(box, 'r', '≈ ' + gbs(read * DOT)); setC(box, 'net', '≈ ' + gbs(net * DOT), 'bad');
                }, local ? 10 : 30);
              });
              A.add(900, function (k) { ln.setAttribute('opacity', 1 - 0.85 * k); }, 300);
            });
          })(p, i, (t++) * 260);
          say(box, '③ Reduce task <i>p</i> asks every map task for block <i>p</i>. Dashed green lines are local reads (same machine). Everything else crosses the network: about three quarters of the data with 4 machines, more with more machines.');
        }
        q$(box, '#p1').onclick = function () { hashP(); };
        q$(box, '#p2').onclick = function () { writeP(); };
        q$(box, '#p3').onclick = fetchP;
        q$(box, '#pa').onclick = function () { build(); hashP(function () { writeP(function () { fetchP(); }); }); };
        q$(box, '#p0').onclick = build;
        build();
      },
      // ── 1.4 how many partitions
      function (el) {
        var box = h(title('How many shuffle partitions?', 'N decides how many reduce tasks there are and how big each one is. Pick a data size and N, then let AQE coalesce.') +
          '<div class="ctrls">shuffle size ' + seg('t', [['2', '2 GB'], ['40', '40 GB'], ['1000', '1 TB']], 2) + ' &nbsp; N = ' + seg('n', [8, 50, 200, 800], 200) +
          ' &nbsp; <label class="toggle"><input type="checkbox" id="aqe"><span class="sw"></span> AQE coalesce (target 64 MB)</label></div>' +
          '<div class="pf-stage" id="st"></div>' + ctrs([['n', 'partitions written'], ['avg', 'avg partition'], ['tasks', 'reduce tasks run'], ['blk', 'shuffle blocks (M × N)']]) +
          '<div class="verdict" id="vd"></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['-<b>Too few, too big</b>: each task gets gigabytes. Sorts and hash tables spill to disk; most cores sit idle.',
            '-<b>Too many, too small</b>: thousands of tasks that each do almost nothing. Scheduling overhead, millions of tiny blocks, tiny output files.',
            '+<b>About 100–200 MB per task</b> is a healthy middle.']) + '</div><div>' +
          list(['<b>AQE coalescing</b> runs after the map side, when the real sizes are known. It merges neighbouring small partitions up to about 64 MB (<span class="mono">spark.sql.adaptive.advisoryPartitionSizeInBytes</span>). It merges; it does not split a partition that is too big (skew handling is separate).',
            'On Databricks, <span class="mono">spark.sql.shuffle.partitions = auto</span> lets the platform pick the starting number from the data. On <b>serverless</b> there is no knob: it is automatic.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), T = 2, N = 200, aqe = false, bars = [], s;
        var MB = 1048576, TARGET = 64 * MB;
        function sizes() { var r = rng(N * 7 + T), tot = T * 1024 * MB, raw = [], sum = 0, i; for (i = 0; i < N; i++) { raw.push(0.45 + r()); sum += raw[i]; } return raw.map(function (x) { return x / sum * tot; }); }
        function groups(sz) { var g = [], cur = [], acc = 0; sz.forEach(function (b, i) { if (cur.length && acc + b > TARGET) { g.push(cur); cur = []; acc = 0; } cur.push(i); acc += b; }); if (cur.length) g.push(cur); return g; }
        function layout(sz, grp, merged, scale) {
          var L = [], W = 984 / (merged ? grp.length : sz.length);
          if (!merged) sz.forEach(function (b, i) { L[i] = { x: 8 + i * W, w: Math.max(0.6, W - (W > 3 ? 1.2 : 0.2)), y: 210 - b * scale, hh: b * scale }; });
          else grp.forEach(function (g, gi) { var acc = 0; g.forEach(function (i) { var hh = sz[i] * scale; L[i] = { x: 8 + gi * W, w: Math.max(0.6, W - (W > 3 ? 1.5 : 0.2)), y: 210 - acc - hh, hh: hh }; acc += hh; }); });
          return L;
        }
        function render(animate) {
          var sz = sizes(), grp = groups(sz), maxB = Math.max.apply(null, sz), maxG = 0;
          grp.forEach(function (g) { var a = 0; g.forEach(function (i) { a += sz[i]; }); maxG = Math.max(maxG, a); });
          var scale = 190 / Math.max(maxB, maxG, TARGET * 1.1);
          var L0 = layout(sz, grp, false, scale), L1 = layout(sz, grp, true, scale), from = aqe ? L0 : L1, to = aqe ? L1 : L0;
          if (!animate) {
            A.reset(); q$(box, '#st').innerHTML = ''; s = svg(1000, 236); q$(box, '#st').appendChild(s);
            var ty = 210 - TARGET * scale;
            E(s, 'line', { x1: 8, x2: 992, y1: ty, y2: ty, 'class': 'p2-target' });
            E(s, 'text', { x: 990, y: ty - 5, 'text-anchor': 'end', 'class': 'p2-sub' }, '64 MB target');
            E(s, 'line', { x1: 8, x2: 992, y1: 210, y2: 210, stroke: '#2c2a26', 'stroke-width': 1.5 });
            E(s, 'text', { x: 8, y: 230, 'class': 'p2-sub' }, aqe ? '' : 'each bar = one shuffle partition');
            bars = sz.map(function (b, i) { var l = to[i]; return E(s, 'rect', { x: l.x, y: l.y, width: l.w, height: Math.max(0.5, l.hh), fill: pc(aqe ? groupOf(grp, i) : i % 2 ? 14 : 0), 'class': 'p2-bar' }); });
          } else {
            bars.forEach(function (b, i) { b.setAttribute('fill', pc(aqe ? groupOf(grp, i) : i % 2 ? 14 : 0)); });
            A.add(1100, function (k) { bars.forEach(function (b, i) { var a = from[i], c = to[i]; b.setAttribute('x', a.x + (c.x - a.x) * k); b.setAttribute('y', a.y + (c.y - a.y) * k); b.setAttribute('width', a.w + (c.w - a.w) * k); }); });
          }
          var tot = T * 1024 * MB, M = Math.ceil(tot / (128 * MB)), tasks = aqe ? grp.length : N, avg = tot / tasks;
          setC(box, 'n', fmt(N)); setC(box, 'avg', gbs(tot / N)); setC(box, 'tasks', fmt(tasks), aqe && grp.length < N ? 'good' : ''); setC(box, 'blk', fmt(M * N));
          var vd = q$(box, '#vd');
          if (avg > 1024 * MB) { vd.className = 'verdict bad'; vd.innerHTML = '🐘 <b>' + gbs(avg) + ' per task.</b> Far too big: expect spill and long tasks. ' + (aqe ? 'AQE cannot help here, it only merges. ' : '') + 'Start with more partitions (or let <span class="mono">auto</span> / serverless choose).'; }
          else if (avg < 16 * MB) { vd.className = 'verdict warn'; vd.innerHTML = '🐜 <b>' + gbs(avg) + ' per task.</b> Thousands of tiny tasks: the overhead is bigger than the work. ' + (aqe ? '' : 'Turn on AQE coalescing and watch the bars stack up.'); }
          else { vd.className = 'verdict good'; vd.innerHTML = '✓ <b>' + gbs(avg) + ' per task</b> across ' + fmt(tasks) + ' tasks. A sensible size.' + (aqe && grp.length < N ? ' AQE merged ' + fmt(N) + ' partitions into ' + fmt(grp.length) + ' tasks.' : ''); }
        }
        function groupOf(grp, i) { for (var g = 0; g < grp.length; g++) if (grp[g].indexOf(i) >= 0) return g; return 0; }
        onSeg(box, 't', function (v) { T = +v; render(false); });
        onSeg(box, 'n', function (v) { N = +v; render(false); });
        q$(box, '#aqe').onchange = function () { aqe = this.checked; render(true); };
        render(false);
      },
      // ── 1.5 how to shuffle less
      function (el) {
        var box = h(title('How we <em>optimize</em> a shuffle', 'More machines or more partitions do not shrink the bytes; they only cut them into more pieces. What helps is moving fewer bytes. Switch the fixes on and watch the Exchanges shrink.') +
          '<div class="cols" style="grid-template-columns:1fr 1.25fr;gap:18px"><div>' + sql("SELECT c.country, sum(o.amount)\nFROM orders o              -- 1 billion rows, 160 B each\nJOIN customers c           -- 200,000 rows, 300 B each\n  ON o.customer_id = c.id\nWHERE o.order_date >= '2026-10-01'\nGROUP BY c.country") +
          '<div class="p2-toggles mt">' +
          '<label class="toggle"><input type="checkbox" data-f="filter"><span class="sw"></span> <b>Filter early</b>: the date filter runs in the scan, before the shuffle (keeps 25%)</label>' +
          '<label class="toggle"><input type="checkbox" data-f="proj"><span class="sw"></span> <b>Read only needed columns</b> (no <span class="mono">SELECT *</span> upstream)</label>' +
          '<label class="toggle"><input type="checkbox" data-f="bc"><span class="sw"></span> <b>Broadcast</b> customers instead of shuffling both sides</label>' +
          '<label class="toggle"><input type="checkbox" data-f="partial"><span class="sw"></span> <b>Partial aggregation</b>: each task sums per country before the Exchange</label></div></div><div>' +
          '<div id="ex"></div><div class="verdict" id="vd"></div></div></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['+Spark already pushes simple filters into the scan, prunes unused columns and pre-aggregates <span class="mono">sum</span> / <span class="mono">count</span>. <b>Don\'t defeat it</b>: a filter inside a Python UDF, a <span class="mono">SELECT *</span> carried to the join, or a filter applied after the join can switch these off.',
            '+<b>Broadcast</b> the small side of a join: the big side does not move at all (next frame).']) + '</div><div>' +
          list(['+<b>Avoid shuffling twice</b>: a <span class="mono">repartition()</span> on a key right before a join on a different key is a wasted shuffle. A join followed by a <span class="mono">GROUP BY</span> on the same key can reuse the partitioning.',
            '+<b>Right-size partitions</b> (previous step) and fix <b>skew</b> (frame 🐘): the bytes are the same, but no task drowns.']) + '</div></div>');
        el.appendChild(box);
        var F = {};
        function calc() {
          var oRows = 1e9 * (F.filter ? 0.25 : 1), oW = F.proj ? 20 : 160, cRows = 2e5, cW = F.proj ? 24 : 300, cSize = cRows * cW;
          var ex = [];
          ex.push(['Exchange · orders by customer_id', F.bc ? 0 : oRows * oW, F.bc ? 'gone: orders stay where they are' : fmt(oRows / 1e6) + 'M rows × ' + oW + ' B']);
          ex.push(['Exchange · customers by id', F.bc ? 0 : cSize, F.bc ? 'gone' : fmt(cRows) + ' rows × ' + cW + ' B']);
          ex.push(['Broadcast · customers to 16 executors', F.bc ? cSize * 16 : 0, F.bc ? gbs(cSize) + ' × 16 copies' + (cSize > 10 * 1048576 ? ' (above 10 MB: Spark needs a hint)' : ' (under 10 MB: automatic)') : 'not used']);
          ex.push(['Exchange · group by country', F.partial ? 2000 * 200 * 32 : oRows * 32, F.partial ? '2,000 tasks × 200 countries × 32 B' : fmt(oRows / 1e6) + 'M joined rows × 32 B']);
          return ex;
        }
        var BASE = 1e9 * 160;
        function draw() {
          var ex = calc(), tot = 0;
          q$(box, '#ex').innerHTML = ex.map(function (e) {
            tot += e[1];
            var w = e[1] ? Math.max(0.6, Math.min(100, e[1] / BASE * 100)) : 0;
            return '<div class="p2-exrow"><div class="p2-exh"><b>' + e[0] + '</b><span>' + (e[1] ? gbs(e[1]) : '—') + '</span></div><div class="p2-exbar"><i style="width:' + w + '%"></i></div><div class="pf-small">' + e[2] + '</div></div>';
          }).join('');
          var vd = q$(box, '#vd'), base = 1e9 * 160 + 2e5 * 300 + 1e9 * 32;
          vd.className = 'verdict ' + (tot < base / 50 ? 'good' : tot < base / 4 ? 'warn' : 'bad');
          vd.innerHTML = 'Total moved: <b>' + gbs(tot) + '</b> (was ' + gbs(base) + ', ' + (base / Math.max(tot, 1) >= 10 ? Math.round(base / Math.max(tot, 1)) + '× less' : Math.round((1 - tot / base) * 100) + '% less') + ').';
        }
        box.querySelectorAll('[data-f]').forEach(function (c) { c.onchange = function () { F[c.dataset.f] = c.checked; draw(); }; });
        draw();
      },
      quizStep('Quick check', [
        { id: 'p2-shuffle1', q: 'A <span class="mono">GROUP BY customer</span> runs on 4 executors with 200 shuffle partitions. Where do the rows of customer <b>ana</b> end up?',
          options: ['On the executor that read them first', 'All in one shuffle partition, number <span class="mono">pmod(hash(\'ana\'), 200)</span>, the same on every machine', 'Spread evenly over the 200 partitions, for balance', 'On the driver, which adds them up'],
          correct: 1, why: 'Every map task applies the same formula, so every <b>ana</b> row computes the same partition number and is fetched by the same reduce task. That is what makes the sum correct, and also why one hot key cannot be spread out.' },
        { id: 'p2-shuffle2', q: 'A query shuffles 400 GB. Which change actually reduces the bytes that cross the network?',
          options: ['Add more workers', 'Raise <span class="mono">spark.sql.shuffle.partitions</span> from 200 to 2,000', 'Filter and select only the needed columns before the join, and broadcast the small dimension', 'Cache the joined result'],
          correct: 2, why: 'More workers or more partitions cut the same 400 GB into more pieces. Only reading fewer rows and columns, or not shuffling a side at all (broadcast), shrinks what moves.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 2 · broadcast hash join
  var PRODS = [[101, 'Shoe'], [205, 'Coat'], [118, 'Hat'], [342, 'Sock'], [77, 'Belt'], [160, 'Scarf'], [409, 'Bag'], [512, 'Cap'], [231, 'Vest'], [640, 'Tie'], [105, 'Shirt'], [388, 'Glove']];
  // a tiny hash table: chaining (classic textbook) or open addressing (what Spark's maps do)
  function HTable(mode, nb) { this.mode = mode; this.nb = nb; this.slots = []; this.n = 0; }
  HTable.prototype.home = function (k) { return P.hash(String(k)) & (this.nb - 1); };
  HTable.prototype.insert = function (k, v) {
    k = String(k);
    var home = this.home(k), cmp = 0, pos = home;
    if (this.mode === 'chain') {
      var ch = this.slots[home] = this.slots[home] || [];
      for (var i = 0; i < ch.length; i++) { cmp++; if (ch[i].k === k) { ch[i].v.push(v); return { pos: home, idx: i, cmp: cmp, dup: true, home: home }; } }
      ch.push({ k: k, v: [v], home: home }); this.n++;
      return { pos: home, idx: ch.length - 1, cmp: cmp, home: home };
    }
    if ((this.n + 1) > this.nb / 2) this.grow();
    home = pos = this.home(k);
    while (this.slots[pos] && this.slots[pos].k !== k) { cmp++; pos = (pos + 1) & (this.nb - 1); }
    if (this.slots[pos]) { this.slots[pos].v.push(v); return { pos: pos, idx: 0, cmp: cmp + 1, dup: true, home: home }; }
    this.slots[pos] = { k: k, v: [v], home: home }; this.n++;
    return { pos: pos, idx: 0, cmp: cmp, home: home };
  };
  HTable.prototype.grow = function () {
    var old = this.slots.filter(Boolean); this.nb *= 2; this.slots = []; this.n = 0; this.grew = true;
    var self = this; old.forEach(function (e) { e.v.forEach(function (v) { self.insert(e.k, v); }); });
  };
  HTable.prototype.probe = function (k) {
    k = String(k);
    var home = this.home(k), path = [];
    if (this.mode === 'chain') {
      var ch = this.slots[home] || [];
      for (var i = 0; i < ch.length; i++) { path.push({ pos: home, idx: i, k: ch[i].k }); if (ch[i].k === k) return { home: home, path: path, hit: ch[i] }; }
      return { home: home, path: path, hit: null };
    }
    var pos = home;
    while (this.slots[pos]) { path.push({ pos: pos, idx: 0, k: this.slots[pos].k }); if (this.slots[pos].k === k) return { home: home, path: path, hit: this.slots[pos] }; pos = (pos + 1) & (this.nb - 1); }
    path.push({ pos: pos, idx: 0, empty: true });
    return { home: home, path: path, hit: null };
  };
  HTable.prototype.stats = function () {
    var longest = 0, sum = 0, cnt = 0, nb = this.nb;
    if (this.mode === 'chain') this.slots.forEach(function (ch) { if (!ch) return; longest = Math.max(longest, ch.length); ch.forEach(function (e, i) { sum += i + 1; cnt++; }); });
    else this.slots.forEach(function (e, pos) { if (!e) return; var d = (pos - e.home + nb) % nb; longest = Math.max(longest, d + 1); sum += d + 1; cnt++; });
    return { longest: longest, avg: cnt ? sum / cnt : 0, load: this.n / nb };
  };
  HTable.prototype.html = function (hide, compact) {
    var self = this, out = '<div class="p2-ht ' + (this.mode === 'open' ? 'open' : '') + (compact ? ' compact' : '') + '">';
    function ent(e, pos) {
      var name = e.v.map(function (x) { return x; }).join(', ');
      var disp = self.mode === 'open' && pos !== e.home;
      return '<span class="p2-he' + (hide === e.k ? ' p2-hide' : '') + (disp ? ' disp' : '') + '" data-k="' + esc(e.k) + '" style="border-color:' + pc(e.home) + ';background:' + pc(e.home) + '1f">' + esc(e.k) + ' → ' + esc(name) + (disp ? ' <small>home ' + e.home + '</small>' : '') + '</span>';
    }
    for (var b = 0; b < this.nb; b++) {
      var c = this.slots[b];
      out += '<div class="p2-hb" data-b="' + b + '"><span class="p2-hbi">' + (this.mode === 'open' ? 'slot ' : 'bucket ') + b + '</span><span class="p2-chain">';
      if (this.mode === 'chain') out += (c || []).map(function (e) { return ent(e, b); }).join('<i class="p2-arr">→</i>');
      else out += c ? ent(c, b) : '<span class="p2-empty">empty</span>';
      out += '</span></div>';
    }
    return out + '</div>';
  };
  function binLow(hh, nb) {
    var bits = Math.round(Math.log(nb) / Math.LN2), b = ('00000000' + (hh & 255).toString(2)).slice(-8);
    return '…' + b.slice(0, 8 - bits) + '<b class="p2-lowbits">' + b.slice(8 - bits) + '</b>';
  }
  function clusterMini(cls) {
    var o = '<div class="p2-mcl ' + (cls || '') + '">';
    for (var i = 0; i < 4; i++) o += '<div class="p2-mex" data-e="' + i + '"><b>Executor ' + (i + 1) + '</b><div class="p2-mbar"><i></i></div><small>0 rows</small></div>';
    return o + '</div>';
  }

  SC.push({
    id: 'bhj', icon: '📡', title: 'Broadcast hash join, in depth', sub: 'The pain is the 200 GB that would move, not the 40 rows. Build the hash table, ship it, probe locally.',
    thumb: '<div class="p2-th"><svg viewBox="0 0 220 110"><rect x="88" y="6" width="44" height="30" rx="7" fill="#fff7e6" stroke="#2c2a26" stroke-width="2"/><g fill="#d1682e"><rect x="95" y="13" width="8" height="8"/><rect x="106" y="13" width="8" height="8"/><rect x="117" y="13" width="8" height="8"/><rect x="95" y="24" width="8" height="8"/></g>' +
      '<g stroke="#d1682e" stroke-width="2" fill="none" stroke-dasharray="3 3"><path d="M110 36 L30 66"/><path d="M110 36 L83 66"/><path d="M110 36 L137 66"/><path d="M110 36 L190 66"/></g>' +
      '<g fill="#fff" stroke="#2c2a26" stroke-width="2"><rect x="8" y="66" width="44" height="38" rx="7"/><rect x="61" y="66" width="44" height="38" rx="7"/><rect x="115" y="66" width="44" height="38" rx="7"/><rect x="168" y="66" width="44" height="38" rx="7"/></g>' +
      '<g fill="#2a6fb0"><circle cx="22" cy="86" r="5"/><circle cx="36" cy="86" r="5"/><circle cx="75" cy="86" r="5"/><circle cx="89" cy="86" r="5"/><circle cx="129" cy="86" r="5"/><circle cx="143" cy="86" r="5"/><circle cx="182" cy="86" r="5"/><circle cx="196" cy="86" r="5"/></g></svg></div>',
    steps: [
      // ── 2.1 the problem: a shuffle join moves the big side
      function (el) {
        var box = h(title('The problem is <em>not</em> the small table', '<b>orders</b>: 2 billion rows, about 200 GB, spread over 4 executors. <b>products</b>: 40 rows. Without a broadcast, Spark joins them with a shuffle join: <b>both</b> sides are shuffled by <span class="mono">hash(product_id)</span>, so equal ids meet. Watch what has to move.') +
          '<div class="ctrls"><button class="btn acc" id="go">▶ Run it as a shuffle join</button><button class="btn" id="rs">↺</button></div>' +
          ctrs([['o', 'orders sent over the network', 'bad'], ['p', 'products sent over the network'], ['w', 'shuffle written to local disk']]) +
          '<div class="banner info mt" id="bn">Big blue dots: orders (each ≈ 2 GB). Small orange squares: products (each 1 row). Colour after hashing = target partition.</div><div class="pf-stage" id="st"></div>' +
          '<div class="cols" style="gap:18px"><div>' + sql('SortMergeJoin [product_id], [id]\n:- Sort [product_id]\n:  +- Exchange hashpartitioning(product_id, 200)  -- ~200 GB\n:     +- Scan orders\n+- Sort [id]\n   +- Exchange hashpartitioning(id, 200)          -- ~4 KB\n      +- Scan products') + '</div><div>' +
          list(['-The orders that hash to a partition owned by another executor <b>must travel</b>: with 4 executors about ¾ of 200 GB, written to disk first, then sent over the wire.',
            '-Then every join task <b>sorts</b> its share of the orders (frame 🪢).',
            '+The 40 product rows moving cost nothing. <b>If only the small side moved, and the big side stayed put…</b> That is exactly the broadcast hash join.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, dots, ran = false, ODOT = 200 * 1073741824 / 96;
        function bx(i) { return 14 + i * 246; }
        function build() {
          A.reset(); ran = false;
          setC(box, 'o', '0 B', 'bad'); setC(box, 'p', '0 B'); setC(box, 'w', '0 B');
          q$(box, '#bn').className = 'banner info mt';
          q$(box, '#bn').innerHTML = 'Big blue dots: orders (each ≈ 2 GB). Small orange squares: products (each 1 row). Colour after hashing = target partition.';
          q$(box, '#st').innerHTML = ''; s = svg(1000, 510); q$(box, '#st').appendChild(s);
          dots = [];
          var r = rng(7);
          for (var i = 0; i < 4; i++) {
            boxR(s, bx(i), 8, 226, 200, 'Executor ' + (i + 1), '', 'scan');
            E(s, 'text', { x: bx(i) + 12, y: 46, 'class': 'p2-sub' }, 'orders ≈ 50 GB');
            E(s, 'text', { x: bx(i) + 12, y: 166, 'class': 'p2-sub' }, 'products: 10 rows');
            boxR(s, bx(i), 298, 226, 204, 'Executor ' + (i + 1), 'p2-red', 'join task p' + i);
            for (var j = 0; j < 24; j++) {
              var pid = 1 + Math.floor(r() * 40);
              dots.push({ o: 1, e: i, p: P.bucket(pid, 4), g: dot(s, bx(i) + 24 + (j % 8) * 25, 60 + Math.floor(j / 8) * 28, 9, '#7d9cc0') });
            }
            for (j = 0; j < 10; j++) {
              var id = i * 10 + j + 1, g = E(s, 'g', { 'class': 'p2-dot' });
              g._c = E(g, 'rect', { x: -5, y: -5, width: 10, height: 10, rx: 2, fill: '#e8a27a' }); at(g, bx(i) + 20 + j * 19, 184);
              dots.push({ o: 0, e: i, p: P.bucket(id, 4), g: g });
            }
          }
          E(s, 'rect', { x: 6, y: 216, width: 988, height: 74, rx: 14, 'class': 'p2-net' });
          E(s, 'text', { x: 500, y: 259, 'class': 'p2-nettxt', 'text-anchor': 'middle' }, 'network');
        }
        q$(box, '#go').onclick = function () {
          if (ran) build();
          ran = true;
          var cnt = [[], [], [], []], wr = 0, on = 0, pn = 0;
          dots.forEach(function (d, i) { A.add(200, null, i * 6, function () { d.g._c.setAttribute('fill', pc(d.p)); }); });
          dots.forEach(function (d, i) {
            var n = cnt[d.p].length; cnt[d.p].push(d);
            var o = cnt[d.p].filter(function (x) { return x.o === d.o; }).length - 1;
            var tx = d.o ? bx(d.p) + 22 + (o % 9) * 23 : bx(d.p) + 18 + (o % 14) * 14.5, ty = d.o ? 340 + Math.floor(o / 9) * 22 : 470 + Math.floor(o / 14) * 14;
            A.move(d.g, tx, ty, 1000, 900 + i * 14 + (d.o ? 0 : 400), function () {
              if (d.o) { wr++; setC(box, 'w', '≈ ' + gbs(wr * ODOT)); }
              if (d.e !== d.p) { if (d.o) { on++; setC(box, 'o', '≈ ' + gbs(on * ODOT), 'bad'); } else { pn++; setC(box, 'p', pn * 100 + ' B'); } }
            }, d.e === d.p ? 8 : 40);
          });
          A.wait(900 + dots.length * 14 + 1600, function () {
            var b = q$(box, '#bn'); b.className = 'banner warn mt p2-pulse';
            b.innerHTML = '⚠️ <b>The ' + pn + ' product rows that moved are not the problem. The ≈ ' + gbs(on * ODOT) + ' of orders that crossed the network are.</b> Plus every order was written to disk and will be sorted. The fix: leave the orders where they are and send the small table to them.';
          });
        };
        q$(box, '#rs').onclick = build;
        build();
      },
      // ── 2.2 build the hash table
      function (el) {
        var box = h(title('B1 · Build the <em>hash table</em>', 'The driver collects the small table (we show 12 of the 40 products) and turns it into an in-memory hash table. For each row: hash the key, keep the low bits of the hash to pick a bucket, store the row there.') +
          '<div class="ctrls"><button class="btn acc" id="nx">+ insert next row</button><button class="btn" id="all">▶ build all</button><button class="btn" id="clr">↺ clear</button>' +
          '&nbsp; buckets ' + seg('nb', [4, 8, 16], 8) + ' &nbsp; collisions ' + seg('mode', [['chain', 'chaining'], ['open', 'open addressing (Spark)']], 'chain') + '</div>' +
          '<div class="p2-build"><div><div class="pf-small">products (build side)</div><div id="pt"></div></div>' +
          '<div><div class="p2-calc" id="calc"><span class="pf-small">Click “insert next row”.</span></div>' + ctrs([['n', 'rows in'], ['lf', 'load factor'], ['lc', 'longest chain'], ['ac', 'compares per hit']]) +
          '<div class="p2-mine"><div>your key <input class="p2-in" id="mk" value="777" style="width:80px"> <button class="btn" id="mi">insert</button></div><div>probe key <input class="p2-in" id="pk" value="342" style="width:80px"> <button class="btn" id="pb">🔍 probe</button></div></div></div>' +
          '<div><div class="pf-small" id="htl">hash table</div><div id="ht"></div></div></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['<b>Why a power of two?</b> Then <span class="mono">hash mod n</span> is just “keep the low bits”: <span class="mono">hash &amp; (n − 1)</span>. One fast instruction instead of a division.',
            '<b>How many buckets?</b> Spark sizes its maps to a power of two of roughly <b>twice the number of keys</b> (load factor about 0.5) and doubles and rehashes when they fill up. Try 4 buckets for 12 rows: long chains, many compares. 16: mostly one compare.',
            '<b>A collision</b> is two keys in one bucket. It is normal. A lookup still compares the <b>actual keys</b>, so it is always correct, just slower when chains are long.']) + '</div><div>' +
          list(['Spark calls the result a <b>HashedRelation</b>. For a single integer-like key (int, long, date…) it builds a <b>LongHashedRelation</b>; when the keys are dense it can even become a plain array indexed by the key. Otherwise an <b>UnsafeHashedRelation</b>: keys and rows as raw bytes in a <span class="mono">BytesToBytesMap</span>.',
            'Spark\'s real maps use <b>open addressing</b> (try the toggle): on a collision they try the next slots instead of building a chain. Rows that share a key are linked to one entry. Same idea: hash → slot → compare keys.',
            'Our numbers come from a toy hash. Spark\'s own hashing differs, the mechanics are the same.']) + '</div></div>');
        box.classList.add('p2-rel');
        el.appendChild(box);
        var A = Anim(el), mode = 'chain', NB = 8, T, next;
        q$(box, '#pt').innerHTML = '<table class="dt2 mini p2-ptab"><tr><th>id</th><th>name</th></tr>' + PRODS.map(function (p, i) { return '<tr data-r="' + i + '"><td class="mono">' + p[0] + '</td><td>' + p[1] + '</td></tr>'; }).join('') + '</table>';
        function reset() { A.reset(); T = new HTable(mode, mode === 'open' ? 32 : NB); next = 0; draw(); q$(box, '#calc').innerHTML = '<span class="pf-small">Click “insert next row”.</span>'; box.querySelectorAll('.p2-ptab tr').forEach(function (r) { r.className = ''; }); }
        function draw(hide) {
          q$(box, '#ht').innerHTML = T.html(hide);
          q$(box, '#htl').innerHTML = 'hash table · ' + T.nb + (T.mode === 'open' ? ' slots (sized by Spark: power of two ≥ 2 × keys)' : ' buckets') + (T.grew ? ' · grew and rehashed' : '');
          var st = T.stats();
          setC(box, 'n', String(T.n)); setC(box, 'lf', st.load.toFixed(2), st.load > 1 ? 'bad' : st.load > 0.75 ? 'warn' : 'good');
          setC(box, 'lc', String(st.longest), st.longest > 2 ? 'bad' : ''); setC(box, 'ac', st.avg.toFixed(2));
          q$(box, '.p2-ctr[data-c="lc"] small').textContent = T.mode === 'open' ? 'longest probe' : 'longest chain';
        }
        function calcHtml(k, res, nb) {
          var hh = P.hash(String(k)), b = hh & (nb - 1), line;
          if (T.mode === 'chain') line = res.dup ? 'same key already there → the row is linked to that entry' : res.idx ? '<b class="p2-bad">collision</b>: bucket ' + b + ' already holds ' + res.idx + ' key' + (res.idx > 1 ? 's' : '') + ' → append to the chain' : 'bucket ' + b + ' is empty → store it';
          else line = res.dup ? 'same key already there → linked' : res.cmp ? '<b class="p2-bad">collision</b>: slot ' + b + ' taken → tried ' + res.cmp + ' more → slot ' + res.pos : 'slot ' + b + ' is free → store it';
          return '<div><b>key</b> = <span class="mono">' + esc(k) + '</span></div>' +
            '<div>hash(' + esc(k) + ') = <span class="mono">' + fmt(hh) + '</span></div>' +
            '<div>in binary = <span class="mono">' + binLow(hh, nb) + '</span></div>' +
            '<div>bucket = hash &amp; (' + nb + ' − 1) = <span class="mono p2-big">' + b + '</span> <span class="pf-small">(= hash mod ' + nb + ')</span></div><div class="p2-cl">' + line + '</div>';
        }
        function insert(k, v, fromEl, done) {
          var nbBefore = T.nb, res = T.insert(k, v);
          q$(box, '#calc').innerHTML = calcHtml(k, res, T.nb) + (T.nb !== nbBefore ? '<div class="p2-cl">table was half full → doubled to ' + T.nb + ' slots, every key rehashed</div>' : '');
          draw(res.dup ? null : String(k));
          var tgt = box.querySelector('.p2-he[data-k="' + String(k).replace(/"/g, '') + '"]');
          if (!fromEl || !tgt) { draw(); if (done) done(); return; }
          fly(box, A, fromEl, tgt, '<span class="p2-he" style="border-color:' + pc(res.home) + '">' + esc(k) + ' → ' + esc(v) + '</span>', 650, function () { draw(); var t2 = box.querySelector('.p2-he[data-k="' + String(k).replace(/"/g, '') + '"]'); if (t2) t2.classList.add('p2-pop'); if (done) done(); });
        }
        function step(done) {
          if (next >= PRODS.length || A.busy()) return;
          var i = next++, row = box.querySelector('.p2-ptab tr[data-r="' + i + '"]');
          box.querySelectorAll('.p2-ptab tr').forEach(function (r) { r.classList.remove('cur'); });
          row.classList.add('cur');
          insert(PRODS[i][0], PRODS[i][1], row, function () { row.classList.remove('cur'); row.classList.add('done'); if (done) done(); });
        }
        q$(box, '#nx').onclick = function () { step(); };
        q$(box, '#all').onclick = function () { function go() { if (next < PRODS.length) step(function () { A.wait(120, go); }); } if (!A.busy()) go(); };
        q$(box, '#clr').onclick = reset;
        q$(box, '#mi').onclick = function () { var k = q$(box, '#mk').value.trim(); if (!k || A.busy()) return; insert(k, 'mine', q$(box, '#mk')); };
        q$(box, '#pb').onclick = function () {
          var k = q$(box, '#pk').value.trim(); if (!k || A.busy()) return;
          draw();
          var pr = T.probe(k), hh = P.hash(k), lines = ['<div><b>probe</b> <span class="mono">' + esc(k) + '</span>: hash = <span class="mono">' + fmt(hh) + '</span> → bucket <span class="mono p2-big">' + pr.home + '</span></div>'];
          q$(box, '#calc').innerHTML = lines.join('');
          var hb = box.querySelector('.p2-hb[data-b="' + pr.home + '"]'); if (hb) hb.classList.add('p2-look');
          pr.path.forEach(function (st, i) {
            A.wait(450 * (i + 1), function () {
              var row = box.querySelector('.p2-hb[data-b="' + st.pos + '"]');
              if (row) row.classList.add('p2-look');
              var e = st.empty ? null : row && row.querySelectorAll('.p2-he')[st.idx];
              if (e) e.classList.add(st.k === String(k) ? 'p2-hitx' : 'p2-cmp');
              lines.push('<div class="p2-cl">' + (st.empty ? 'slot ' + st.pos + ' is empty → stop' : 'compare ' + esc(k) + ' = ' + esc(st.k) + ' ? ' + (st.k === String(k) ? '<b class="p2-good">yes</b>' : 'no')) + '</div>');
              q$(box, '#calc').innerHTML = lines.join('');
            });
          });
          A.wait(450 * (pr.path.length + 1) + 100, function () {
            lines.push('<div class="p2-cl">' + (pr.hit ? '<b class="p2-good">✓ found</b> → ' + esc(pr.hit.v.join(', ')) + ' after ' + pr.path.length + ' compare' + (pr.path.length > 1 ? 's' : '') : '<b class="p2-bad">✗ no match</b> after ' + pr.path.filter(function (x) { return !x.empty; }).length + ' compare(s): an inner join drops the row') + '</div>');
            q$(box, '#calc').innerHTML = lines.join('');
            if (!pr.path.length && hb) hb.classList.add('p2-missx');
          });
        };
        onSeg(box, 'nb', function (v) { NB = +v; if (mode === 'chain') reset(); });
        onSeg(box, 'mode', function (v) { mode = v; box.querySelector('.p2-seg[data-seg="nb"]').classList.toggle('p2-dis', v === 'open'); reset(); });
        reset();
      },
      // ── 2.3 broadcast the hash table
      function (el) {
        var box = h(title('B2 · <em>Broadcast</em> it, torrent style', 'The driver cuts the hash table into blocks. Executors fetch the blocks from the driver <b>and from each other</b>, like BitTorrent, so the driver does not have to send a full copy to hundreds of machines. Each executor keeps <b>one</b> copy, shared by all its tasks.') +
          '<div class="ctrls"><button class="btn acc" id="go">▶ collect, build, broadcast</button><button class="btn" id="rs">↺</button></div>' +
          ctrs([['d', 'sent by the driver'], ['peer', 'sent between executors'], ['tot', 'total moved for the join', 'good'], ['ord', 'orders moved', 'good', '0 B']]) +
          '<div class="pf-stage mt" id="st"></div><div class="p2-say">Products are spread over the executors like any table. First they are collected to the driver.</div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['This is Spark\'s <span class="mono">TorrentBroadcast</span>: blocks of 4 MB by default (<span class="mono">spark.broadcast.blockSize</span>), fetched in random order from whoever already has them.',
            'In the plan: <span class="mono">BroadcastExchange</span> under a <span class="mono">BroadcastHashJoin</span>. No Exchange (shuffle) on the orders side at all.']) + '</div><div>' +
          list(['In open-source Spark the driver collects the rows and builds the hash table. Photon on Databricks can build broadcasts on the executors instead (<b>executor-side broadcast</b>), which takes load off the driver.',
            'Moved here: 4 copies of a ~4 KB table. Compare with the ≈150 GB of the shuffle join.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, CH = 4, KB = 1024;
        var DX = 400, DY = 14, EXX = function (i) { return 20 + i * 246; }, EY = 196;
        function build() {
          A.reset();
          setC(box, 'd', '0 B'); setC(box, 'peer', '0 B'); setC(box, 'tot', '0 B', 'good');
          say(box, 'Products are spread over the executors like any table. First they are collected to the driver.');
          q$(box, '#st').innerHTML = ''; s = svg(1000, 362); q$(box, '#st').appendChild(s);
          boxR(s, DX, DY, 200, 120, '🧠 Driver', 'p2-drv', '');
          s._dslots = [];
          for (var c = 0; c < CH; c++) s._dslots.push(E(s, 'rect', { x: DX + 22 + c * 42, y: DY + 54, width: 34, height: 34, rx: 6, 'class': 'p2-slot' }));
          s._ex = [];
          for (var i = 0; i < 4; i++) {
            boxR(s, EXX(i), EY, 220, 156, 'Executor ' + (i + 1), '', '');
            var sl = [];
            for (c = 0; c < CH; c++) sl.push(E(s, 'rect', { x: EXX(i) + 24 + c * 46, y: EY + 40, width: 36, height: 36, rx: 6, 'class': 'p2-slot' }));
            var part = E(s, 'g', {});
            for (var j = 0; j < 3; j++) { var g = E(part, 'g', {}); g._c = E(g, 'rect', { x: -6, y: -6, width: 12, height: 12, rx: 2, fill: '#e8a27a' }); at(g, EXX(i) + 30 + j * 18, EY + 104); }
            E(s, 'text', { x: EXX(i) + 92, y: EY + 108, 'class': 'p2-sub' }, 'products part ' + (i + 1));
            E(s, 'text', { x: EXX(i) + 12, y: EY + 140, 'class': 'p2-sub' }, '🟦🟦🟦 orders stay here');
            s._ex.push({ slots: sl, has: [], part: part, lbl: E(s, 'text', { x: EXX(i) + 208, y: EY + 20, 'class': 'p2-sub', 'text-anchor': 'end' }, '') });
          }
        }
        function chunkAt(x, y, c) { var g = E(s, 'g', {}); E(g, 'rect', { x: -15, y: -15, width: 30, height: 30, rx: 5, fill: pc(c + 1) }); E(g, 'text', { x: 0, y: 5, 'text-anchor': 'middle', fill: '#fff', 'font-size': 12 }, 'b' + c); at(g, x, y); return g; }
        q$(box, '#go').onclick = function () {
          build();
          var dBytes = 0, pBytes = 0;
          s._ex.forEach(function (ex, i) {
            Array.prototype.slice.call(ex.part.childNodes).forEach(function (g, j) { A.move(g, DX + 40 + i * 36 + j * 6, DY + 100, 800, i * 150 + j * 60, function () { g.remove(); }, 30); });
          });
          A.wait(1300, function () {
            say(box, 'The driver now holds all 40 rows and builds the hash table (previous step). It cuts it into 4 blocks: b0–b3.');
            for (var c = 0; c < CH; c++) (function (c) { A.wait(c * 150, function () { s._dslots[c].style.fill = pc(c + 1); s._dslots[c].setAttribute('class', 'p2-slot on'); }); })(c);
          });
          A.wait(2300, function () {
            say(box, 'Round 1: the driver hands <b>one different block</b> to each executor.');
            s._ex.forEach(function (ex, i) {
              var g = chunkAt(DX + 39 + i * 42, DY + 71, i);
              A.move(g, EXX(i) + 42 + i * 46, EY + 58, 900, i * 120, function () { ex.has.push(i); ex.slots[i].style.fill = pc(i + 1); ex.slots[i].setAttribute('class', 'p2-slot on'); g.remove(); dBytes += KB; setC(box, 'd', dBytes / KB + ' KB'); setC(box, 'tot', (dBytes + pBytes) / KB + ' KB', 'good'); }, 50);
            });
          });
          A.wait(3700, function () {
            say(box, 'Round 2: executors fetch the missing blocks <b>from each other</b>. The driver is no longer the bottleneck.');
            var t = 0;
            s._ex.forEach(function (ex, i) {
              for (var c = 0; c < CH; c++) if (c !== i) (function (c, src, delay) {
                var g = chunkAt(EXX(src) + 42 + c * 46, EY + 58, c);
                A.move(g, EXX(i) + 42 + c * 46, EY + 58, 800, delay, function () {
                  ex.has.push(c); ex.slots[c].style.fill = pc(c + 1); ex.slots[c].setAttribute('class', 'p2-slot on'); g.remove(); pBytes += KB;
                  setC(box, 'peer', pBytes / KB + ' KB'); setC(box, 'tot', (dBytes + pBytes) / KB + ' KB', 'good');
                  if (ex.has.length === CH) ex.lbl.textContent = '✓ full copy';
                }, 70);
              })(c, c, (t++) * 140);
            });
            A.wait(t * 140 + 1000, function () { say(box, '✓ Every executor holds a full copy of the hash table: <b>16 KB moved in total</b>. Not a single order row has moved. Next: the probe.'); });
          });
        };
        q$(box, '#rs').onclick = build;
        build();
      },
      // ── 2.4 probe: stream the local orders through the table
      function (el) {
        var ORD = [[1001, 205], [1002, 999], [1003, 101], [1004, 342], [1005, 118], [1006, 500], [1007, 205], [1008, 77], [1009, 640], [1010, 123], [1011, 409], [1012, 105]];
        var box = h(title('B3 · <em>Probe</em>: the big table streams through', 'Every task on every executor reads <b>its own</b> order rows and looks each one up in the local copy of the hash table: hash the product_id → bucket → compare keys → emit or drop. The join happens right inside the scan stage.') +
          '<div class="ctrls"><button class="btn acc" id="st1">▶ step</button><button class="btn" id="pl">⏩ play</button><button class="btn" id="rs">↺</button> &nbsp; join type ' + seg('jt', [['inner', 'INNER'], ['left', 'LEFT OUTER']], 'inner') + '</div>' +
          ctrs([['pr', 'rows probed'], ['out', 'rows out'], ['net', 'order rows over the network', 'good', '0'], ['mv', 'moved for the whole join', 'good', '≈ 16 KB']]) +
          clusterMini() +
          '<div class="p2-probe mt"><div><div class="pf-small">Executor 1 · task 1 · local orders</div><div id="q"></div></div><div><div class="pf-small">probe</div><div class="p2-calc" id="calc"><span class="pf-small">Press step.</span></div></div>' +
          '<div><div class="pf-small">local copy of the hash table (8 buckets)</div><div id="ht"></div></div><div><div class="pf-small">output</div><div class="p2-out" id="out"></div></div></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['<b>Inner join</b>: an order whose product is not in the table is dropped.', '<b>Left outer join</b> (orders LEFT JOIN products): it is kept with NULLs. The build side must be the right side for this to work, see the last step.']) + '</div><div>' +
          list(['The probe is a streaming pass: no sort, no shuffle, no spill for the big side. Its cost is reading orders, which you had to do anyway.', 'All 4 executors do this at the same time, each on its own quarter of the orders.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), T = new HTable('chain', 8), jt = 'inner', i = 0, outN = 0, playing = false;
        PRODS.forEach(function (p) { T.insert(p[0], p[1]); });
        function reset() {
          A.reset(); i = 0; outN = 0; playing = false;
          q$(box, '#q').innerHTML = ORD.map(function (o, k) { return '<div class="p2-qr" data-i="' + k + '">order ' + o[0] + ' · product <b>' + o[1] + '</b></div>'; }).join('');
          q$(box, '#ht').innerHTML = T.html(null, true);
          q$(box, '#out').innerHTML = ''; q$(box, '#calc').innerHTML = '<span class="pf-small">Press step.</span>';
          setC(box, 'pr', '0'); setC(box, 'out', '0');
          box.querySelectorAll('.p2-mex').forEach(function (m) { m.querySelector('i').style.width = '0%'; m.querySelector('small').textContent = '0 rows'; });
        }
        function one(done) {
          if (i >= ORD.length) { playing = false; if (done) done(); return; }
          var k = i++, o = ORD[k], row = q$(box, '.p2-qr[data-i="' + k + '"]'), lines = [];
          box.querySelectorAll('.p2-hb').forEach(function (b) { b.classList.remove('p2-look'); });
          box.querySelectorAll('.p2-he').forEach(function (b) { b.classList.remove('p2-cmp', 'p2-hitx'); });
          row.classList.add('cur');
          var pr = T.probe(o[1]);
          lines.push('<div>order ' + o[0] + ': product_id = <b class="mono">' + o[1] + '</b></div>');
          q$(box, '#calc').innerHTML = lines.join('');
          A.wait(380, function () {
            lines.push('<div>hash(' + o[1] + ') = <span class="mono">' + fmt(P.hash(String(o[1]))) + '</span> → &amp; 7 → bucket <span class="mono p2-big">' + pr.home + '</span></div>');
            q$(box, '#calc').innerHTML = lines.join('');
            var hb = q$(box, '.p2-hb[data-b="' + pr.home + '"]'); hb.classList.add('p2-look');
            if (!pr.path.length) { lines.push('<div class="p2-cl">bucket is empty</div>'); q$(box, '#calc').innerHTML = lines.join(''); }
            pr.path.forEach(function (st, n) {
              A.wait(360 * (n + 1), function () {
                var e = hb.querySelectorAll('.p2-he')[st.idx];
                if (e) e.classList.add(st.k === String(o[1]) ? 'p2-hitx' : 'p2-cmp');
                lines.push('<div class="p2-cl">' + o[1] + ' = ' + esc(st.k) + ' ? ' + (st.k === String(o[1]) ? '<b class="p2-good">yes</b>' : 'no') + '</div>');
                q$(box, '#calc').innerHTML = lines.join('');
              });
            });
            A.wait(360 * (pr.path.length + 1) + 100, function () {
              var out = q$(box, '#out');
              if (pr.hit || jt === 'left') {
                outN++;
                out.insertAdjacentHTML('afterbegin', '<div class="p2-orow' + (pr.hit ? '' : ' nul') + '">' + o[0] + ' · ' + o[1] + ' · ' + (pr.hit ? esc(pr.hit.v[0]) : 'NULL') + '</div>');
                row.classList.add('done');
              } else row.classList.add('drop');
              row.classList.remove('cur');
              lines.push('<div class="p2-cl">' + (pr.hit ? '<b class="p2-good">✓ emit</b> the joined row' : jt === 'left' ? '<b>no match → emit with NULL</b> (left outer)' : '<b class="p2-bad">✗ no match → drop</b> (inner)') + '</div>');
              q$(box, '#calc').innerHTML = lines.join('');
              setC(box, 'pr', String(k + 1)); setC(box, 'out', String(outN));
              box.querySelectorAll('.p2-mex').forEach(function (m, e) {
                var f = Math.min(1, (k + 1) / ORD.length * (e ? 0.9 + 0.05 * e : 1));
                m.querySelector('i').style.width = (f * 100) + '%'; m.querySelector('small').textContent = '≈ ' + fmt(f * 500) + 'M rows';
              });
              if (done) A.wait(250, done);
            });
          });
        }
        q$(box, '#st1').onclick = function () { if (!A.busy()) one(); };
        q$(box, '#pl').onclick = function () { if (playing || A.busy()) return; playing = true; (function go() { if (playing && i < ORD.length) one(go); else playing = false; })(); };
        q$(box, '#rs').onclick = reset;
        onSeg(box, 'jt', function (v) { jt = v; reset(); });
        reset();
      },
      // ── 2.5 hash partition vs hash bucket
      function (el, api) {
        var box = h(title('Hash <em>partition</em> vs hash <em>bucket</em>', 'Both start from a hash of the key, so they are easy to mix up. They answer two different questions. Type a key.') +
          '<div class="ctrls">key <input class="p2-in" id="k" value="342" style="width:120px"></div>' +
          '<div class="p2-two"><div class="card sk thin"><h4>🔀 hash partition</h4><div class="mono">pmod(hash(key), 200) = <b class="p2-big" id="pp"></b></div><div class="p2-strip many" id="ps"></div>' +
          '<p class="pf-note">“Which <b>task</b>, and so which executor, must this row <b>travel</b> to?” Computed on the map side of a <b>shuffle</b>: sort-merge join, shuffled hash join, GROUP BY. In a broadcast hash join the big side is never hash-partitioned: it stays where it was read.</p></div>' +
          '<div class="card sk thin"><h4>🪣 hash bucket</h4><div class="mono">hash(key) &amp; (64 − 1) = <b class="p2-big" id="bb"></b></div><div class="p2-g64" id="bs"></div>' +
          '<p class="pf-note">“Which <b>slot in the in-memory hash table</b>?” Exists on every executor that holds a copy. Used to build and probe any hash join, broadcast or shuffled. Nothing moves over the network.</p></div></div>' +
          tbl(['', '🔀 hash partition', '🪣 hash bucket'], [['question', 'which task / machine gets the row', 'which slot in memory holds the row'], ['formula', '<span class="mono">pmod(murmur3(key), N)</span>', '<span class="mono">hash &amp; (capacity − 1)</span>'],
            ['how many', 'N = shuffle partitions (200 on classic, or chosen by AQE / auto)', 'a power of two, about 2 × the number of keys'], ['when', 'before the data moves, in the map task', 'while building and probing the hash table'], ['moves data?', 'yes: across the network', 'no: only memory']]));
        el.appendChild(box);
        function draw() {
          var k = q$(box, '#k').value.trim() || '0', hh = P.hash(k), p = hh % 200, b = hh & 63, c = '', d = '';
          q$(box, '#pp').textContent = p; q$(box, '#bb').textContent = b;
          for (var i = 0; i < 200; i++) c += '<i class="' + (i === p ? 'on' : '') + '" style="' + (i === p ? 'background:var(--accent)' : '') + '"></i>';
          for (i = 0; i < 64; i++) d += '<i class="' + (i === b ? 'on' : '') + '">' + (i === b ? b : '') + '</i>';
          q$(box, '#ps').innerHTML = c; q$(box, '#bs').innerHTML = d;
        }
        q$(box, '#k').oninput = draw; draw();
        el.appendChild(api.quiz({ id: 'p2-bhj1', q: 'In a broadcast hash join of 200 GB of orders with a 40-row products table, what crosses the network?',
          options: ['The 200 GB of orders, hash-partitioned by product_id', 'One copy of the small products hash table per executor; the orders stay where they were read', 'Nothing at all', 'Both tables, sorted by product_id'],
          correct: 1, why: 'Only the small side travels, once per executor (torrent-style). The big side is probed where it sits, so there is no Exchange on it. Without the broadcast, it is the big side moving that hurts, not the small one.' }));
      },
      // ── 2.6 when Spark picks it, and when it hurts
      function (el, api) {
        var box = h(title('When does Spark broadcast, and when does it <em>hurt</em>?', 'Query: <span class="mono">orders o [type] JOIN products p ON o.product_id = p.id</span>. Drag the size of products and change the join type.') +
          '<div class="slider">products size <input type="range" id="sz" min="0" max="100" value="22"><b id="szv"></b></div>' +
          '<div class="ctrls">join type ' + seg('jt', [['inner', 'INNER'], ['left', 'LEFT OUTER'], ['semi', 'LEFT SEMI'], ['anti', 'LEFT ANTI'], ['right', 'RIGHT OUTER'], ['full', 'FULL OUTER']], 'inner') +
          ' &nbsp; <label class="toggle"><input type="checkbox" id="hint"><span class="sw"></span> <span class="mono">/*+ BROADCAST(p) */</span></label> <label class="toggle"><input type="checkbox" id="aqe" checked><span class="sw"></span> AQE</label></div>' +
          '<div class="cols" style="grid-template-columns:1.4fr 1fr;gap:18px"><div><ol class="p2-trail" id="tr"></ol><div class="verdict" id="vd"></div></div><div id="mem"></div></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + tbl(['join type', 'build side can be'], [['INNER', 'left or right (the smaller)'], ['LEFT OUTER, LEFT SEMI, LEFT ANTI', 'right only'], ['RIGHT OUTER', 'left only'], ['FULL OUTER', '— no broadcast hash join']]) +
          '<p class="pf-small">Why: the build side cannot know, inside one task, whether one of its rows matched in <i>some other</i> task. So the side whose unmatched rows must be kept has to be the streamed side.</p></div><div>' +
          list(['<span class="mono">spark.sql.autoBroadcastJoinThreshold</span> = 10 MB: compared with the <b>estimated</b> size from table statistics. Good stats (ANALYZE, kept fresh by Predictive Optimization) make it accurate.',
            'On Databricks, AQE can switch to broadcast at runtime with the <b>real</b> size, up to 30 MB (<span class="mono">spark.databricks.adaptive.autoBroadcastJoinThreshold</span>).',
            'On serverless the threshold is not configurable. The hint (<span class="mono">BROADCAST</span>, or <span class="mono">broadcast(df)</span> in Python) is the override.']) + '</div></div>');
        el.appendChild(box);
        var jt = 'inner', MB = 1048576;
        function size() { var v = +q$(box, '#sz').value; return 1024 * Math.pow(20 * 1073741824 / 1024, v / 100); }
        function draw() {
          var b = size(), hint = q$(box, '#hint').checked, aqe = q$(box, '#aqe').checked, L = [], bc = false, how = '';
          q$(box, '#szv').textContent = gbs(b);
          var canRight = { inner: 1, left: 1, semi: 1, anti: 1 }[jt];
          if (!canRight) {
            L.push(['bad', jt === 'full' ? 'FULL OUTER keeps unmatched rows of <b>both</b> sides: there is no broadcast hash join for it.' : 'RIGHT OUTER keeps every products row, so products <b>cannot</b> be the build side. Only orders could, and it is 200 GB.']);
            if (hint) L.push(['warn', 'The hint is ignored: it cannot be honoured for this join type.']);
            L.push(['', '→ Spark uses a <b>sort-merge join</b> (or a shuffled hash join): both sides shuffled.']);
          } else if (b <= 10 * MB) { bc = true; how = 'planned'; L.push(['good', 'Planning: estimated ' + gbs(b) + ' ≤ 10 MB → <b>BroadcastHashJoin</b>. No shuffle at all.']); }
          else if (hint) { bc = true; how = 'hint'; L.push(['warn', 'Planning: ' + gbs(b) + ' > 10 MB, but the <b>hint</b> forces a broadcast. Spark honours it even above the threshold.']); }
          else {
            L.push(['', 'Planning: ' + gbs(b) + ' > 10 MB → <b>sort-merge join</b> planned, both sides shuffled.']);
            if (aqe && b <= 30 * MB) { bc = true; how = 'aqe'; L.push(['good', 'Runtime (AQE): the shuffle map stage reports the real size ' + gbs(b) + ' ≤ 30 MB → switched to <b>broadcast</b>. The shuffle write was already paid, but the sort is skipped and orders are read locally.']); }
            else if (aqe) L.push(['', 'Runtime (AQE): still above 30 MB → stays a sort-merge join.']);
          }
          if (bc) {
            if (b > 8 * 1073741824) L.push(['bad', '💥 Spark refuses to broadcast a table larger than <b>8 GB</b>: the query fails.']);
            else if (b > 1073741824) L.push(['bad', '⚠️ The driver must hold all rows plus the hash table, and every executor a copy: driver or executor <b>out of memory</b>, or a <b>broadcast timeout</b> (<span class="mono">spark.sql.broadcastTimeout</span>, 300 s).']);
            else if (b > 100 * MB) L.push(['warn', 'It works, but every executor spends ' + gbs(b * 1.5) + ' of memory on the copy and the driver is busy building it.']);
            else L.push(['good', 'Cheap: a few copies of a small table instead of moving 200 GB.']);
          }
          q$(box, '#tr').innerHTML = L.map(function (l) { return '<li class="' + l[0] + '">' + l[1] + '</li>'; }).join('');
          var vd = q$(box, '#vd'), boom = bc && b > 1073741824;
          vd.className = 'verdict ' + (!bc ? 'warn' : boom ? 'bad' : 'good');
          vd.innerHTML = !bc ? '🪢 Shuffle join: ≈150 GB of orders cross the network.' : boom ? '📡💥 Broadcast, but the build side is far too big.' : '📡 Broadcast hash join (' + { planned: 'chosen at planning', hint: 'forced by the hint', aqe: 'switched by AQE at runtime' }[how] + ').';
          var dPct = bc ? Math.min(100, b * 2 / (16 * 1073741824) * 100) : 0, ePct = bc ? Math.min(100, b * 1.5 / (8 * 1073741824) * 100) : 0;
          q$(box, '#mem').innerHTML = '<div class="pf-small">memory used by the broadcast</div>' +
            '<div class="p2-memrow"><span>🧠 driver (16 GB)</span><div class="p2-membar ' + (dPct > 60 ? 'hot' : '') + '"><i style="width:' + dPct + '%"></i></div></div>' +
            [1, 2, 3, 4].map(function (e) { return '<div class="p2-memrow"><span>⚙️ executor ' + e + ' (8 GB for execution)</span><div class="p2-membar ' + (ePct > 60 ? 'hot' : '') + '"><i style="width:' + ePct + '%"></i></div></div>'; }).join('') +
            '<p class="pf-small">Illustration: the driver holds the collected rows and the hash table, each executor one copy.</p>';
        }
        q$(box, '#sz').oninput = draw; q$(box, '#hint').onchange = draw; q$(box, '#aqe').onchange = draw;
        onSeg(box, 'jt', function (v) { jt = v; draw(); });
        draw();
        el.appendChild(api.quiz({ id: 'p2-bhj2', q: '<span class="mono">stores (5 MB) LEFT OUTER JOIN orders (2 TB)</span>. Can Spark broadcast the small <b>stores</b> table?',
          options: ['Yes, it is under 10 MB', 'No: in a LEFT OUTER join only the right side (orders) can be the build side, so Spark falls back to a shuffle join', 'Yes, but only with a hint', 'No, outer joins never use hash tables'],
          correct: 1, why: 'Every stores row must appear even without a match, and a build-side row cannot know whether it matched in another task. So stores must be the streamed side. If you really want every order with its store, write <span class="mono">orders LEFT JOIN stores</span>: then stores is on the right and can be broadcast.' }));
      }
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 3 · sort-merge join
  var SMJ_O = [[12, 3, 7, 21, 3, 15, 9, 12], [8, 3, 21, 30, 7, 12, 4, 15]];
  var SMJ_C = [[3, 7, 8, 12, 15], [21, 4, 9, 30, 11]];
  function smjParts() {
    var parts = [0, 1, 2].map(function () { return { o: [], c: [] }; });
    SMJ_O.forEach(function (xs) { xs.forEach(function (k) { parts[P.bucket(String(k), 3)].o.push(k); }); });
    SMJ_C.forEach(function (xs) { xs.forEach(function (k) { parts[P.bucket(String(k), 3)].c.push(k); }); });
    return parts;
  }
  SC.push({
    id: 'smj', icon: '🪢', title: 'Sort-merge join, in depth', sub: 'The default for big ⋈ big: shuffle both sides by key, sort each partition, then walk two sorted lists.',
    thumb: '<div class="p2-th"><svg viewBox="0 0 220 110"><g font-family="JetBrains Mono" font-size="11" text-anchor="middle">' +
      [1, 3, 3, 6, 8].map(function (k, i) { return '<rect x="' + (14 + i * 40) + '" y="14" width="32" height="24" rx="6" fill="' + (k === 3 ? '#d1682e' : '#fff') + '" stroke="#2c2a26" stroke-width="2"/><text x="' + (30 + i * 40) + '" y="30" fill="' + (k === 3 ? '#fff' : '#2c2a26') + '">' + k + '</text>'; }).join('') +
      [2, 3, 5, 6, 9].map(function (k, i) { return '<rect x="' + (14 + i * 40) + '" y="72" width="32" height="24" rx="6" fill="' + (k === 3 ? '#2a6fb0' : '#fff') + '" stroke="#2c2a26" stroke-width="2"/><text x="' + (30 + i * 40) + '" y="88" fill="' + (k === 3 ? '#fff' : '#2c2a26') + '">' + k + '</text>'; }).join('') +
      '</g><path d="M70 40 L70 70" stroke="#2f8a57" stroke-width="3"/><text x="110" y="58" font-family="Caveat" font-size="18" fill="#2f8a57">match!</text></svg></div>',
    steps: [
      // ── 3.1 shuffle both sides
      function (el) {
        var box = h(title('Step 1: shuffle <em>both</em> sides by the same formula', 'orders and customers are both big, so neither can be broadcast. Spark hash-partitions <b>both</b> with <span class="mono">pmod(hash(customer_id), N)</span>, with the same N. Equal keys get the same partition number, so they meet in the same task. Here N = 3.') +
          '<div class="ctrls"><button class="btn acc" id="go">▶ shuffle both sides</button><button class="btn" id="rs">↺</button></div>' +
          '<div class="pf-stage" id="st"></div><div class="p2-say">Top: where the rows were read. Bottom: the 3 join tasks.</div>' +
          '<div class="cols mt" style="gap:18px"><div>' + sql('SELECT o.order_id, c.name\nFROM orders o\nJOIN customers c ON o.customer_id = c.id') + '</div><div>' +
          sql('SortMergeJoin [customer_id], [id], Inner\n:- Sort [customer_id ASC]\n:  +- Exchange hashpartitioning(customer_id, 200)\n:     +- Scan orders\n+- Sort [id ASC]\n   +- Exchange hashpartitioning(id, 200)\n      +- Scan customers') + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, items, ran = false;
        function build() {
          A.reset(); ran = false;
          q$(box, '#st').innerHTML = ''; s = svg(1000, 480); q$(box, '#st').appendChild(s);
          items = [];
          [0, 1].forEach(function (e) {
            boxR(s, 12 + e * 246, 10, 232, 120, 'orders · Executor ' + (e + 1), '', '');
            SMJ_O[e].forEach(function (k, j) { var g = chip(s, String(k), '#fff', 40, 12 + e * 246 + 34 + (j % 4) * 52, 60 + Math.floor(j / 4) * 34); g._t.setAttribute('fill', '#2c2a26'); items.push({ g: g, k: k, side: 'o' }); });
            boxR(s, 508 + e * 246, 10, 232, 120, 'customers · Executor ' + (e + 3), 'p2-blue', '');
            SMJ_C[e].forEach(function (k, j) { var g = chip(s, String(k), '#fff', 40, 508 + e * 246 + 34 + (j % 4) * 52, 60 + Math.floor(j / 4) * 34, 'sq'); g._t.setAttribute('fill', '#2c2a26'); items.push({ g: g, k: k, side: 'c' }); });
          });
          E(s, 'rect', { x: 6, y: 140, width: 988, height: 70, rx: 14, 'class': 'p2-net' });
          E(s, 'text', { x: 500, y: 182, 'class': 'p2-nettxt', 'text-anchor': 'middle' }, 'network');
          for (var p = 0; p < 3; p++) {
            boxR(s, 12 + p * 330, 220, 316, 250, 'join task · partition ' + p, 'p2-red', '');
            E(s, 'text', { x: 12 + p * 330 + 80, y: 262, 'class': 'p2-sub', 'text-anchor': 'middle' }, 'orders');
            E(s, 'text', { x: 12 + p * 330 + 236, y: 262, 'class': 'p2-sub', 'text-anchor': 'middle' }, 'customers');
            E(s, 'line', { x1: 12 + p * 330 + 158, x2: 12 + p * 330 + 158, y1: 248, y2: 460, stroke: '#cfc6b0', 'stroke-dasharray': '4 4' });
          }
        }
        q$(box, '#go').onclick = function () {
          if (ran) build(); ran = true;
          var n = {};
          items.forEach(function (it, i) {
            it.p = P.bucket(String(it.k), 3);
            A.add(200, null, i * 30, function () { paint(it.g, pc(it.p)); });
            var key = it.p + it.side, c = n[key] = (n[key] || 0) + 1;
            var px = 12 + it.p * 330 + (it.side === 'o' ? 22 : 178);
            A.move(it.g, px + 26 + ((c - 1) % 3) * 46, 290 + Math.floor((c - 1) / 3) * 30, 1000, 900 + i * 50, null, 40);
          });
          A.wait(900 + items.length * 50 + 1100, function () {
            say(box, 'Done: every customer_id now sits in one partition, together with its customer row. Look: all the <b>3</b>s and all the <b>12</b>s are side by side. Both tables paid a full shuffle for this.');
          });
        };
        q$(box, '#rs').onclick = build;
        build();
      },
      // ── 3.2 sort each partition
      function (el) {
        var parts = smjParts(), best = 0;
        parts.forEach(function (p, i) { if (p.o.length + p.c.length > parts[best].o.length + parts[best].c.length) best = i; });
        var box = h(title('Step 2: <em>sort</em> each partition by key', 'Inside every join task, both sides are sorted by the join key. Pick a partition (same data as the previous step) and sort it.') +
          '<div class="ctrls">partition ' + seg('p', [0, 1, 2], best) + ' <button class="btn acc" id="go">▶ sort both sides</button></div>' +
          '<div class="pf-stage" id="st"></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['Spark sorts with an external sorter: rows go into memory pages, get sorted by a key prefix, and are written out in order.',
            '-If a partition does not fit in the task\'s memory, the sorter writes <b>sorted runs</b> to local disk (spill) and merges them at the end. It finishes, but slower. Frame 💧 animates this.']) + '</div><div>' +
          list(['Why sort at all? Because two sorted lists can be joined in <b>one pass</b>, without holding either side in a hash table. That is what makes sort-merge join safe for any size.',
            'In the plan: a <span class="mono">Sort</span> under each side of the <span class="mono">SortMergeJoin</span>.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, cur = best, rows;
        function build() {
          A.reset(); q$(box, '#st').innerHTML = ''; s = svg(1000, 230); q$(box, '#st').appendChild(s);
          var pt = parts[cur]; rows = [];
          E(s, 'text', { x: 16, y: 54, 'class': 'p2-lbl' }, 'orders');
          E(s, 'text', { x: 16, y: 170, 'class': 'p2-lbl' }, 'customers');
          [['o', pt.o, 50], ['c', pt.c, 166]].forEach(function (side) {
            side[1].forEach(function (k, j) { var g = chip(s, String(k), pc(cur), 44, 150 + j * 56, side[2], side[0] === 'c' ? 'sq' : ''); rows.push({ g: g, k: k, side: side[0], j: j, y: side[2] }); });
            if (!side[1].length) E(s, 'text', { x: 150, y: side[2] + 4, 'class': 'p2-sub' }, '(no rows in this partition)');
          });
          E(s, 'text', { x: 500, y: 112, 'class': 'p2-sub', 'text-anchor': 'middle' }, 'arrival order: whatever came first from the shuffle');
        }
        q$(box, '#go').onclick = function () {
          build();
          ['o', 'c'].forEach(function (sd) {
            var mine = rows.filter(function (r) { return r.side === sd; }), sorted = mine.slice().sort(function (a, b) { return a.k - b.k || a.j - b.j; });
            sorted.forEach(function (r, rank) { A.move(r.g, 150 + rank * 56, r.y, 900, 300 + rank * 90, null, sd === 'o' ? 34 : -34); });
          });
          A.wait(1800, function () { s.querySelectorAll('.p2-sub')[0] && (s.querySelectorAll('.p2-sub')[s.querySelectorAll('.p2-sub').length - 1].textContent = 'sorted by key: now the merge can walk both lists once'); });
        };
        onSeg(box, 'p', function (v) { cur = +v; build(); });
        build();
      },
      // ── 3.3 the merge: two pointers
      function (el) {
        var L = [1, 3, 3, 4, 6, 6, 8, 9], R = [2, 3, 3, 5, 6, 6, 6, 9, 10];
        var box = h(title('Step 3: the <em>merge</em>, two pointers', 'One partition after the sort. To show duplicates on both sides we join orders with support tickets on customer_id. Spark streams the left side and <b>buffers</b> the run of equal keys on the right side. Step through it.') +
          '<div class="ctrls"><button class="btn acc" id="st1">▶ step</button><button class="btn" id="pl">⏩ play</button><button class="btn" id="bk">◀ back</button><button class="btn" id="rs">↺</button> &nbsp; ' + seg('jt', [['inner', 'INNER'], ['left', 'LEFT OUTER']], 'inner') + '</div>' +
          ctrs([['cmp', 'key compares'], ['out', 'rows out'], ['buf', 'rows in the buffer']]) +
          '<div class="p2-merge mt"><div class="p2-ml"><span class="pf-small">left · orders (streamed)</span><div class="p2-mrow" id="lr"></div></div>' +
          '<div class="p2-ml"><span class="pf-small">right · tickets (buffered)</span><div class="p2-mrow" id="rr"></div></div>' +
          '<div class="p2-say" id="msg"></div></div>' +
          '<div class="cols" style="grid-template-columns:1.3fr 1fr;gap:18px"><div><div class="pf-small">output</div><div class="p2-out wide" id="out"></div></div><div>' +
          list(['<b>left &lt; right</b>: that left key has no partner on the right. Advance left.', '<b>left &gt; right</b>: advance right.',
            '<b>equal</b>: copy the whole run of that key on the right into a buffer, pair the left row with each buffered row, advance left. If the next left row has the same key, reuse the buffer.',
            'Each list is read once. The only memory needed is the buffer of one key\'s run; Spark lets it spill to disk if a run is huge.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), jt = 'inner', evs, at0, playing = false;
        function simulate() {
          var ev = [], i = 0, j = 0, buf = [], bk = null, cmp = 0, out = [];
          function push(msg, kind, emit) { ev.push({ i: i, j: j, buf: buf.slice(), msg: msg, kind: kind, cmp: cmp, out: out.slice(), emit: emit || [] }); }
          while (i < L.length) {
            var lk = L[i];
            if (bk === lk) { var em = buf.map(function (b) { return [i, b]; }); out = out.concat(em); push('left ' + lk + ' has the same key as the buffered run → reuse the buffer, emit ' + buf.length + ' row' + (buf.length > 1 ? 's' : '') + '. No new compares.', 'emit', em); i++; continue; }
            if (bk !== null) { buf = []; bk = null; }
            if (j >= R.length || lk < R[j]) {
              cmp++;
              var e2 = jt === 'left' ? [[i, -1]] : []; out = out.concat(e2);
              push('left ' + lk + ' &lt; right ' + (j < R.length ? R[j] : '(end)') + ' → no partner' + (jt === 'left' ? ', emit with NULL (left outer)' : '') + '. Advance left.', 'lt', e2); i++; continue;
            }
            if (lk > R[j]) { cmp++; push('left ' + lk + ' &gt; right ' + R[j] + ' → advance right.', 'gt'); j++; continue; }
            cmp++; bk = lk;
            var run = []; while (j < R.length && R[j] === lk) { run.push(j); j++; cmp++; }
            buf = run;
            var em2 = buf.map(function (b) { return [i, b]; }); out = out.concat(em2);
            push('equal: ' + lk + ' = ' + lk + ' → buffer the run of ' + lk + ' on the right (' + buf.length + ' row' + (buf.length > 1 ? 's' : '') + '), emit ' + buf.length + ', advance left.', 'eq', em2);
            i++;
          }
          push('left side finished → done. Each list was read once.', 'done');
          return ev;
        }
        function render() {
          var e = evs[at0], lh = '', rh = '';
          L.forEach(function (k, n) { lh += '<span class="p2-mk ' + (n < e.i ? 'past' : n === e.i && e.kind !== 'done' ? 'cur' : '') + '">' + k + '</span>'; });
          R.forEach(function (k, n) { rh += '<span class="p2-mk sq ' + (e.buf.indexOf(n) >= 0 ? 'buf' : '') + (n < e.j && e.buf.indexOf(n) < 0 ? ' past' : '') + (n === e.j && (e.kind === 'lt' || e.kind === 'gt') ? ' cur' : '') + '">' + k + '</span>'; });
          q$(box, '#lr').innerHTML = lh; q$(box, '#rr').innerHTML = rh;
          q$(box, '#msg').innerHTML = '<b>' + (at0 + 1) + '/' + evs.length + '</b> · ' + e.msg;
          setC(box, 'cmp', String(e.cmp)); setC(box, 'out', String(e.out.length)); setC(box, 'buf', String(e.buf.length));
          q$(box, '#out').innerHTML = e.out.map(function (p, n) {
            var isNew = e.emit.some(function (x) { return x[0] === p[0] && x[1] === p[1]; });
            return '<div class="p2-orow' + (p[1] < 0 ? ' nul' : '') + (isNew ? ' fresh' : '') + '">o#' + (p[0] + 1) + ' (' + L[p[0]] + ') ⋈ ' + (p[1] < 0 ? 'NULL' : 't#' + (p[1] + 1) + ' (' + R[p[1]] + ')') + '</div>';
          }).join('');
        }
        function reset() { evs = simulate(); at0 = 0; playing = false; render(); }
        q$(box, '#st1').onclick = function () { playing = false; if (at0 < evs.length - 1) { at0++; render(); } };
        q$(box, '#bk').onclick = function () { playing = false; if (at0 > 0) { at0--; render(); } };
        q$(box, '#pl').onclick = function () {
          if (playing) { playing = false; return; }
          playing = true;
          (function go() { if (!playing) return; if (at0 < evs.length - 1) { at0++; render(); A.wait(900, go); } else playing = false; })();
        };
        q$(box, '#rs').onclick = reset;
        onSeg(box, 'jt', function (v) { jt = v; reset(); });
        reset();
      },
      // ── 3.4 shuffled hash join, Photon
      function (el) {
        var box = h(title('Sort, or hash? <em>Shuffled hash join</em>', 'A shuffled hash join shuffles both sides exactly like sort-merge, so the network cost is the same. Then, per partition, it builds a hash table on the smaller side and probes it with the other: no sort. Race them on one partition.') +
          '<div class="slider">rows per partition (bigger side) <input type="range" id="n" min="3" max="7" step="0.5" value="5"><b id="nv"></b></div>' +
          '<div class="ctrls"><button class="btn acc" id="go">▶ race</button></div>' +
          '<div class="p2-race" id="race"></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + tbl(['', 'sort-merge', 'shuffled hash'], [['shuffle', 'both sides', 'both sides'], ['per partition', 'sort both, then merge', 'build hash table on the smaller side, probe'], ['memory', 'streams; sort and buffer can spill', 'the build side of a partition must fit (Spark\'s version can run out of memory; Photon\'s can spill)'], ['join keys', 'must be sortable', 'must be hashable'], ['default in Spark', '✓ (<span class="mono">spark.sql.join.preferSortMergeJoin = true</span>)', 'when that is false and one side is much smaller, or with a hint']]) + '</div><div>' +
          list(['<b>Photon prefers hash joins.</b> On Databricks it may pick a shuffled hash join at plan time when its cost model says a per-partition hash table is cheaper than sorting. The profile then shows the same Exchanges, but no Sort nodes.',
            'AQE can also turn a sort-merge join into a shuffled hash join when every partition is small enough (<span class="mono">spark.sql.adaptive.maxShuffledHashJoinLocalMapThreshold</span>, off by default in open-source Spark).',
            'Hints: <span class="mono">/*+ MERGE(c) */</span> and <span class="mono">/*+ SHUFFLE_HASH(c) */</span>. Measure before forcing either.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el);
        function n() { return Math.round(Math.pow(10, +q$(box, '#n').value)); }
        function plan() {
          var N = n(), M = Math.round(N / 4), lg = function (x) { return Math.log(Math.max(2, x)) / Math.LN2; };
          return [['🪢 sort-merge', [['sort left', N * lg(N)], ['sort right', M * lg(M)], ['merge', (N + M) * 2]]], ['#️⃣ shuffled hash', [['build (smaller)', M * 4], ['probe', N * 3]]]];
        }
        function draw(run) {
          q$(box, '#nv').textContent = fmt(n()) + ' ⋈ ' + fmt(n() / 4);
          var pl = plan(), tot = pl.map(function (p) { return p[1].reduce(function (a, b) { return a + b[1]; }, 0); }), mx = Math.max.apply(null, tot);
          q$(box, '#race').innerHTML = pl.map(function (p, i) {
            return '<div class="p2-lane"><b>' + p[0] + '</b><div class="p2-track">' + p[1].map(function (ph, k) { return '<i data-w="' + (ph[1] / mx * 100) + '" class="ph' + k + '" title="' + ph[0] + '"><span>' + ph[0] + '</span></i>'; }).join('') + '</div><small>' + fmt(tot[i] / 1e6 * 10) + ' work units</small></div>';
          }).join('');
          if (!run) { box.querySelectorAll('.p2-track i').forEach(function (x) { x.style.width = x.dataset.w + '%'; }); return; }
          A.reset();
          box.querySelectorAll('.p2-track').forEach(function (tr) {
            var ph = Array.prototype.slice.call(tr.querySelectorAll('i')), delay = 0;
            ph.forEach(function (x) { x.style.width = '0%'; var w = +x.dataset.w, d = w / 100 * 3000; A.add(d, function (k) { x.style.width = (w * k) + '%'; }, delay, null, true); delay += d; });
          });
        }
        q$(box, '#n').oninput = function () { draw(false); };
        q$(box, '#go').onclick = function () { draw(true); };
        draw(false);
      },
      quizStep('Quick check', [
        { id: 'p2-smj1', q: 'In the merge phase the left pointer is at key <b>6</b> and the right pointer at key <b>4</b>. What happens next?',
          options: ['Emit a row for 6 ⋈ 4', 'Advance the right pointer: 4 is smaller, and nothing on the left can match it any more', 'Advance the left pointer', 'Restart the right side from the beginning'],
          correct: 1, why: 'Both lists are sorted. The left side is already past 4, so the right row with key 4 can never match: skip it. The pointer with the smaller key always moves.' },
        { id: 'p2-smj2', q: 'One partition of a sort-merge join holds 20 GB, but the task has about 4 GB of memory. What happens?',
          options: ['The query fails with out of memory, always', 'The sort writes sorted runs to local disk (spill) and merges them: slower, but it finishes', 'Spark broadcasts the partition instead', 'The rows that do not fit are dropped'],
          correct: 1, why: 'The external sorter spills. That is why sort-merge join is the safe default for any size. The real fix is smaller or less skewed partitions, so it does not spill at all.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 4 · join types and strategies
  var JC = [[1, 'Ana'], [2, 'Ben'], [3, 'Cy'], [4, 'Dora']];
  var JO = [[10, 2], [11, 2], [12, 3], [13, 5], [14, null]];
  function joinRows(t) {
    var out = [], usedL = {}, usedR = {};
    JC.forEach(function (c) { JO.forEach(function (o, oi) { if (o[1] !== null && o[1] === c[0]) { usedL[c[0]] = 1; usedR[oi] = 1; } }); });
    if (t === 'cross') { JC.forEach(function (c) { JO.forEach(function (o) { out.push([c[0], c[1], o[0], o[1]]); }); }); return out; }
    if (t === 'semi') return JC.filter(function (c) { return usedL[c[0]]; }).map(function (c) { return [c[0], c[1]]; });
    if (t === 'anti') return JC.filter(function (c) { return !usedL[c[0]]; }).map(function (c) { return [c[0], c[1]]; });
    JC.forEach(function (c) {
      var m = JO.filter(function (o) { return o[1] !== null && o[1] === c[0]; });
      m.forEach(function (o) { out.push([c[0], c[1], o[0], o[1]]); });
      if (!m.length && (t === 'left' || t === 'full')) out.push([c[0], c[1], null, null]);
    });
    if (t === 'right' || t === 'full') JO.forEach(function (o, oi) { if (!usedR[oi]) out.push([null, null, o[0], o[1]]); });
    return out;
  }
  var JT = {
    inner: ['INNER JOIN', 'Only pairs that match.', [0, 1, 0]], left: ['LEFT OUTER JOIN', 'Every customer; NULLs where no order matches.', [1, 1, 0]],
    right: ['RIGHT OUTER JOIN', 'Every order; NULLs where no customer matches.', [0, 1, 1]], full: ['FULL OUTER JOIN', 'Everything from both sides, matched where possible.', [1, 1, 1]],
    semi: ['LEFT SEMI JOIN', 'Customers that have at least one order. Only customer columns, each customer once (like EXISTS).', [0, 1, 0]],
    anti: ['LEFT ANTI JOIN', 'Customers with no order at all (like NOT EXISTS).', [1, 0, 0]], cross: ['CROSS JOIN', 'Every customer with every order: 4 × 5 = 20 rows. No condition.', [1, 1, 1]]
  };
  function decide(o) {
    var MB = 1048576, th = 10 * MB, t = o.type, L = [], res = null;
    var bL = { inner: 1, cross: 1, right: 1 }[t], bR = { inner: 1, cross: 1, left: 1, semi: 1, anti: 1 }[t];
    var hL = { inner: 1, cross: 1, right: 1, full: 1 }[t], hR = { inner: 1, cross: 1, left: 1, semi: 1, anti: 1, full: 1 }[t];
    var equi = o.equi && t !== 'cross', innerLike = t === 'inner' || t === 'cross';
    function side(x) { return x === 'l' ? 'left (' + gbs(o.l) + ')' : 'right (' + gbs(o.r) + ')'; }
    L.push(['', equi ? 'The condition has an <b>equality</b> on keys (<span class="mono">a.k = b.k</span>): hash and sort strategies are possible.' : t === 'cross' ? 'A CROSS JOIN has no condition at all.' : 'No equality in the condition (a range or inequality): nothing to hash or sort on. Only nested-loop strategies remain.']);
    if (equi) {
      if (o.hint === 'bl' || o.hint === 'br') {
        var sd = o.hint === 'bl' ? 'l' : 'r', ok = sd === 'l' ? bL : bR;
        if (ok) { L.push(['good', 'Hint <span class="mono">BROADCAST</span> on the ' + side(sd) + ' side, and that side can be built for ' + JT[t][0] + ' → honoured.']); res = ['bhj', sd]; }
        else L.push(['warn', 'Hint <span class="mono">BROADCAST</span> on the ' + side(sd) + ' side cannot be honoured for ' + JT[t][0] + ' (that side must be streamed) → ignored.']);
      } else if (o.hint === 'merge') { L.push(['good', 'Hint <span class="mono">MERGE</span> → sort-merge join.']); res = ['smj']; }
      else if (o.hint === 'shj') {
        if (hR) { L.push(['good', 'Hint <span class="mono">SHUFFLE_HASH</span> on the right side → shuffled hash join.']); res = ['shj', 'r']; }
        else L.push(['warn', 'Hint <span class="mono">SHUFFLE_HASH</span> on the right side cannot be used for ' + JT[t][0] + ' → ignored.']);
      } else if (o.hint === 'nl') {
        if (innerLike) { L.push(['warn', 'Hint <span class="mono">SHUFFLE_REPLICATE_NL</span> → cartesian product, with the condition as a filter.']); res = ['cart']; }
        else L.push(['warn', 'Hint <span class="mono">SHUFFLE_REPLICATE_NL</span> only works for inner joins → ignored.']);
      }
      if (!res) {
        var cand = [];
        if (bL && o.l <= th) cand.push(['l', o.l]); if (bR && o.r <= th) cand.push(['r', o.r]);
        if (cand.length) { cand.sort(function (a, b) { return a[1] - b[1]; }); L.push(['good', 'The ' + side(cand[0][0]) + ' side is estimated ≤ 10 MB and can be built for this join type → broadcast it.']); res = ['bhj', cand[0][0]]; }
        else {
          L.push(['', (bL || bR ? 'No buildable side is under 10 MB' : JT[t][0] + ' has no side that can be broadcast') + ' → <b>sort-merge join</b> (Photon may pick a shuffled hash join instead).']);
          res = ['smj'];
          if (o.aqe) {
            var rc = []; if (bL && o.l <= 30 * MB) rc.push(['l', o.l]); if (bR && o.r <= 30 * MB) rc.push(['r', o.r]);
            if (rc.length) { rc.sort(function (a, b) { return a[1] - b[1]; }); L.push(['good', 'At runtime AQE sees the real size of the ' + side(rc[0][0]) + ' side ≤ 30 MB → switches to a broadcast hash join.']); res = ['bhj', rc[0][0], 'aqe']; }
          }
        }
      }
    } else {
      if (o.hint === 'bl' || o.hint === 'br') {
        var s2 = o.hint === 'bl' ? 'l' : 'r', ok2 = s2 === 'l' ? bL : bR;
        if (ok2) { L.push(['warn', 'Hint <span class="mono">BROADCAST</span> on the ' + side(s2) + ' side → broadcast nested loop join with that side.']); res = ['bnlj', s2]; }
        else L.push(['warn', 'The hinted side cannot be the broadcast side for ' + JT[t][0] + ' → ignored.']);
      } else if (o.hint === 'nl' && innerLike) { L.push(['warn', 'Hint <span class="mono">SHUFFLE_REPLICATE_NL</span> → cartesian product.']); res = ['cart']; }
      if (!res) {
        var c2 = []; if (bL && o.l <= th) c2.push(['l', o.l]); if (bR && o.r <= th) c2.push(['r', o.r]);
        if (c2.length) { c2.sort(function (a, b) { return a[1] - b[1]; }); L.push(['', 'The ' + side(c2[0][0]) + ' side is ≤ 10 MB → <b>broadcast nested loop join</b>: every streamed row is compared with every broadcast row.']); res = ['bnlj', c2[0][0]]; }
        else if (innerLike) { L.push(['bad', 'Both sides are big and it is an inner/cross join → <b>cartesian product</b>: every pair of partitions is compared.']); res = ['cart']; }
        else { L.push(['bad', 'Nothing else applies → broadcast nested loop join as the last resort, broadcasting the smaller side even though it is big. It may run out of memory.']); res = ['bnlj', o.l < o.r ? 'l' : 'r', 'forced']; }
      }
      L.push(['', 'On Databricks, an interval join (<span class="mono">BETWEEN</span>) can use a <span class="mono">RANGE_JOIN</span> hint with a bin size to avoid comparing every pair.']);
    }
    return { trail: L, res: res };
  }
  var STRAT = {
    bhj: ['📡 Broadcast hash join', 'Small side copied to every executor as a hash table; the big side is probed where it is. No shuffle of the big side.', 'good'],
    shj: ['#️⃣ Shuffled hash join', 'Both sides shuffled; a hash table on one side per partition. No sort.', 'warn'],
    smj: ['🪢 Sort-merge join', 'Both sides shuffled and sorted, then merged. Works at any size.', 'warn'],
    bnlj: ['🔁 Broadcast nested loop join', 'One side broadcast, every row compared with every row (rows × rows).', 'bad'],
    cart: ['✖️ Cartesian product', 'Every partition of one side paired with every partition of the other. Quadratic.', 'bad']
  };
  SC.push({
    id: 'joins', icon: '🧭', title: 'Join types and join strategies', sub: 'What you ask for (inner, outer, semi, anti…) versus how Spark runs it (broadcast, hash, sort-merge, nested loop).',
    thumb: '<div class="p2-th"><svg viewBox="0 0 220 110"><circle cx="80" cy="55" r="40" fill="#d1682e" fill-opacity=".35" stroke="#2c2a26" stroke-width="2"/><circle cx="140" cy="55" r="40" fill="#2a6fb0" fill-opacity=".35" stroke="#2c2a26" stroke-width="2"/>' +
      '<text x="62" y="60" font-family="Caveat" font-size="20">L</text><text x="150" y="60" font-family="Caveat" font-size="20">R</text><text x="110" y="60" text-anchor="middle" font-family="Caveat" font-size="18">⋈</text></svg></div>',
    steps: [
      // ── 4.1 join types
      function (el) {
        var box = h(title('Join <em>types</em>: what you ask for', 'Two tiny tables, joined on <span class="mono">c.id = o.customer_id</span>. Pick a type: the diagram, the kept rows and the result update.') +
          '<div class="ctrls">' + seg('t', Object.keys(JT).map(function (k) { return [k, JT[k][0].replace(' JOIN', '')]; }), 'inner') + '</div>' +
          '<div class="p2-jt"><div><svg viewBox="0 0 320 200" class="p2-venn"><defs><clipPath id="p2cR"><circle cx="200" cy="100" r="80"/></clipPath>' +
          '<mask id="p2mR"><rect width="320" height="200" fill="#fff"/><circle cx="200" cy="100" r="80" fill="#000"/></mask><mask id="p2mL"><rect width="320" height="200" fill="#fff"/><circle cx="120" cy="100" r="80" fill="#000"/></mask></defs>' +
          '<circle class="p2-vr" data-r="0" cx="120" cy="100" r="80" mask="url(#p2mR)"/><circle class="p2-vr" data-r="2" cx="200" cy="100" r="80" mask="url(#p2mL)"/><circle class="p2-vr" data-r="1" cx="120" cy="100" r="80" clip-path="url(#p2cR)"/>' +
          '<circle cx="120" cy="100" r="80" fill="none" stroke="#2c2a26" stroke-width="2.5"/><circle cx="200" cy="100" r="80" fill="none" stroke="#2c2a26" stroke-width="2.5"/>' +
          '<text x="78" y="105" class="p2-vt">customers</text><text x="232" y="105" class="p2-vt">orders</text></svg><div id="desc" class="pf-note"></div><div id="sq"></div></div>' +
          '<div><div class="pf-small">customers c</div><div id="tl"></div><div class="pf-small mt">orders o</div><div id="tr"></div></div><div><div class="pf-small" id="rh">result</div><div id="res"></div></div></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['<b>NULL never equals NULL.</b> Order 14 has no customer_id, so it never matches, not even another NULL. It only survives in RIGHT and FULL joins.',
            'SEMI and ANTI return only left columns, and each left row at most once, however many matches it has.']) + '</div><div>' +
          list(['-<span class="mono">NOT IN (subquery)</span> returns nothing if the subquery contains a NULL. <span class="mono">NOT EXISTS</span> / LEFT ANTI behave as you expect.', 'The join type limits which strategies Spark may use. Next step.']) + '</div></div>');
        el.appendChild(box);
        function draw(t) {
          var J = JT[t], rows = joinRows(t), usedL = {}, usedR = {};
          box.querySelectorAll('.p2-vr').forEach(function (c) { c.classList.toggle('on', !!J[2][+c.dataset.r]); });
          q$(box, '.p2-venn').classList.toggle('cross', t === 'cross');
          q$(box, '#desc').innerHTML = '<b>' + J[0] + '</b>: ' + J[1];
          var kw = { inner: 'JOIN', left: 'LEFT JOIN', right: 'RIGHT JOIN', full: 'FULL OUTER JOIN', semi: 'LEFT SEMI JOIN', anti: 'LEFT ANTI JOIN', cross: 'CROSS JOIN' }[t];
          q$(box, '#sq').innerHTML = sql('SELECT ' + (t === 'semi' || t === 'anti' ? 'c.*' : '*') + '\nFROM customers c\n' + kw + ' orders o' + (t === 'cross' ? '' : '\n  ON c.id = o.customer_id'));
          rows.forEach(function (r) { if (r[0] !== null) usedL[r[0]] = 1; if (r[2] != null) usedR[r[2]] = 1; });
          q$(box, '#tl').innerHTML = tbl(['id', 'name'], JC.map(function (c) { return ['<span class="' + (usedL[c[0]] ? 'p2-keep' : 'p2-gone') + '">' + c[0] + '</span>', c[1]]; }));
          q$(box, '#tr').innerHTML = tbl(['order_id', 'customer_id'], JO.map(function (o) { var used = t !== 'semi' && t !== 'anti' && usedR[o[0]]; return ['<span class="' + (used ? 'p2-keep' : 'p2-gone') + '">' + o[0] + '</span>', o[1] === null ? '<i>NULL</i>' : o[1]]; }));
          var head = t === 'semi' || t === 'anti' ? ['c.id', 'c.name'] : ['c.id', 'c.name', 'o.order_id', 'o.customer_id'], show = rows.slice(0, 10);
          q$(box, '#rh').textContent = 'result · ' + rows.length + ' row' + (rows.length === 1 ? '' : 's') + (rows.length > 10 ? ' (first 10)' : '');
          q$(box, '#res').innerHTML = '<div class="wrapx"><table class="dt2 mini p2-rt"><tr>' + head.map(function (x) { return '<th>' + x + '</th>'; }).join('') + '</tr>' +
            show.map(function (r, i) { return '<tr style="animation-delay:' + (i * 70) + 'ms">' + r.map(function (v) { return '<td>' + (v === null ? '<i class="p2-null">NULL</i>' : v) + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>';
        }
        onSeg(box, 't', draw);
        draw('inner');
      },
      // ── 4.2 strategies
      function (el) {
        el.appendChild(h(title('Join <em>strategies</em>: how Spark runs it', 'The same SQL can run five different ways. The type you asked for, the condition and the sizes decide which ones are allowed.') +
          '<div class="p2-strats">' + [
            ['bhj', 'equality', 'not FULL OUTER; build side as the type allows', 'small side only', 'no', 'small side must fit in driver and executor memory'],
            ['shj', 'equality', 'all, including FULL OUTER', 'both sides', 'no', 'one side of each partition must fit in memory'],
            ['smj', 'equality, sortable keys', 'all', 'both sides', 'yes, both', 'low: sort and buffers spill'],
            ['bnlj', 'any condition, or none', 'all (build side as the type allows)', 'small side only', 'no', 'rows × rows compares; broadcast must fit'],
            ['cart', 'any, inner or cross only', 'INNER, CROSS', 'both sides, replicated', 'no', 'quadratic: output can explode']
          ].map(function (r) {
            var st = STRAT[r[0]];
            return '<div class="p2-strat ' + st[2] + '"><h4>' + st[0] + '</h4><p>' + st[1] + '</p><dl><dt>condition</dt><dd>' + r[1] + '</dd><dt>join types</dt><dd>' + r[2] + '</dd><dt>moves</dt><dd>' + r[3] + '</dd><dt>sort</dt><dd>' + r[4] + '</dd><dt>risk</dt><dd>' + r[5] + '</dd></dl></div>';
          }).join('') + '</div>' +
          '<div class="callout sk thin">The order Spark tries for an equi-join, without hints: <b>broadcast hash</b> (a side small enough and allowed) → <b>shuffled hash</b> (only if sort-merge is not preferred, or Photon picks it) → <b>sort-merge</b>. Without an equality: <b>broadcast nested loop</b> → <b>cartesian</b> (inner only) → broadcast nested loop anyway. Hints jump the queue.</div>'));
      },
      // ── 4.3 chooser
      function (el) {
        var SZ = [['1048576', '1 MB'], ['26214400', '25 MB'], ['5368709120', '5 GB'], ['2199023255552', '2 TB']];
        var box = h(title('Be the <em>optimizer</em>', 'Pick the sizes, the condition, the join type and a hint. The trail shows the checks Spark makes, in order.') +
          '<div class="p2-chooser"><div class="ctrls">left side ' + seg('l', SZ, '2199023255552') + '</div><div class="ctrls">right side ' + seg('r', SZ, '1048576') + '</div>' +
          '<div class="ctrls">condition ' + seg('c', [['eq', 'a.k = b.k'], ['ne', 'a.ts BETWEEN b.start AND b.end']], 'eq') + '</div>' +
          '<div class="ctrls">type ' + seg('t', Object.keys(JT).map(function (k) { return [k, JT[k][0].replace(' JOIN', '')]; }), 'inner') + '</div>' +
          '<div class="ctrls">hint ' + seg('h', [['none', 'none'], ['bl', 'BROADCAST(left)'], ['br', 'BROADCAST(right)'], ['merge', 'MERGE'], ['shj', 'SHUFFLE_HASH(right)'], ['nl', 'SHUFFLE_REPLICATE_NL']], 'none') +
          ' <label class="toggle"><input type="checkbox" id="aqe" checked><span class="sw"></span> AQE</label></div></div>' +
          '<div class="cols" style="grid-template-columns:1.3fr 1fr;gap:18px"><ol class="p2-trail" id="tr"></ol><div id="res"></div></div>');
        el.appendChild(box);
        var o = { l: 2199023255552, r: 1048576, equi: true, type: 'inner', hint: 'none', aqe: true };
        function draw() {
          var d = decide(o), st = STRAT[d.res[0]];
          q$(box, '#tr').innerHTML = d.trail.map(function (l, i) { return '<li class="' + l[0] + '" style="animation-delay:' + (i * 120) + 'ms">' + l[1] + '</li>'; }).join('');
          var sideTxt = d.res[1] ? ' · builds / broadcasts the <b>' + (d.res[1] === 'l' ? 'left' : 'right') + '</b> side' : '';
          q$(box, '#res').innerHTML = '<div class="p2-pick ' + st[2] + '"><small>Spark runs</small><b>' + st[0] + '</b><div>' + st[1] + sideTxt + (d.res[2] === 'aqe' ? '<br><i>(planned as sort-merge, switched by AQE at runtime)</i>' : '') + '</div></div>';
        }
        ['l', 'r'].forEach(function (k) { onSeg(box, k, function (v) { o[k] = +v; draw(); }); });
        onSeg(box, 'c', function (v) { o.equi = v === 'eq'; draw(); });
        onSeg(box, 't', function (v) { o.type = v; draw(); });
        onSeg(box, 'h', function (v) { o.hint = v; draw(); });
        q$(box, '#aqe').onchange = function () { o.aqe = this.checked; draw(); };
        draw();
      },
      quizStep('Quick check', [
        { id: 'p2-joins1', q: 'Two 3 TB tables are joined with <span class="mono">FULL OUTER JOIN … ON a.id = b.id</span>. Which strategy will Spark most likely use?',
          options: ['Broadcast hash join', 'Sort-merge join (or a shuffled hash join on Photon)', 'Broadcast nested loop join', 'Cartesian product'],
          correct: 1, why: 'There is an equality, so hash and sort strategies are possible. Neither side is small, and FULL OUTER cannot use a broadcast hash join anyway. Sort-merge is the default; Photon may choose a shuffled hash join.' },
        { id: 'p2-joins2', q: 'Events are joined to a small table of time windows with <span class="mono">e.ts BETWEEN w.start AND w.end</span> and no other condition. What is the risk?',
          options: ['None: Spark sorts both sides by ts', 'With no equality there is nothing to hash or sort on, so Spark falls back to a nested loop: every event is compared with every window', 'Spark refuses to run it', 'It becomes a semi join'],
          correct: 1, why: 'Hash and sort-merge joins need an equality on keys. A pure range condition ends in a broadcast nested loop join (or a cartesian product). On Databricks a RANGE_JOIN hint with a bin size can bucket the intervals.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 5 · skew
  function pct(arr, p) { var a = arr.slice().sort(function (x, y) { return x - y; }); return a[Math.min(a.length - 1, Math.floor(p * (a.length - 1)))]; }
  function secs(s) { return s < 60 ? s.toFixed(1) + ' s' : Math.floor(s / 60) + ' min ' + Math.round(s % 60) + ' s'; }
  SC.push({
    id: 'skew', icon: '🐘', title: 'Skew', sub: 'One hot key makes one partition huge. 199 tasks finish, one runs forever. AQE, clean keys, salting.',
    thumb: '<div class="p2-th"><svg viewBox="0 0 220 110">' + [0, 1, 2, 3, 4, 5, 6].map(function (i) { var w = i === 4 ? 190 : 30 + (i * 13) % 20; return '<rect x="14" y="' + (8 + i * 14) + '" width="' + w + '" height="9" rx="3" fill="' + (i === 4 ? '#bf3b2f' : '#2f8a57') + '"/>'; }).join('') + '<text x="150" y="58" font-size="22">🐘</text></svg></div>',
    steps: [
      // ── 5.1 the straggler
      function (el) {
        var box = h(title('One hot key, one <em>straggler</em>', 'A join on customer_id. One whale customer owns a huge share of the orders, so its partition is much bigger than the others. Drag the skew and run the stage.') +
          '<div class="slider">biggest partition = <input type="range" id="f" min="1" max="100" value="50"><b id="fv"></b> × the median</div>' +
          '<div class="ctrls"><button class="btn acc" id="go">▶ run the stage</button><span class="pf-small">24 of 200 tasks shown · enough cores to run them all at once</span></div>' +
          ctrs([['t', 'stage time'], ['med', 'median task'], ['max', 'max task', 'bad'], ['idle', 'core time spent idle', 'bad']]) +
          '<div class="cols" style="grid-template-columns:1.5fr 1fr;gap:18px"><div class="pf-stage" id="st"></div><div><div class="pf-small">Spark UI · stage · summary metrics for 200 tasks</div><div id="sum"></div>' +
          '<div class="callout sk thin">🔎 <b>The tell-tale:</b> max task time ≫ median. In the Databricks query profile the <b>DATA_SKEW</b> insight says “Data is distributed unevenly”; colour by <b>Time</b> and one task in a join or shuffle stands out.</div>' +
          list(['-More workers do not help: the hot partition is still one task on one core.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, bars, HOT = 17;
        function data() {
          var f = +q$(box, '#f').value, r = rng(11), sz = [];
          for (var i = 0; i < 200; i++) sz.push(100 * (0.8 + 0.4 * r()));
          var med = pct(sz, 0.5); sz[HOT] = Math.max(sz[HOT], med * f);
          return sz;
        }
        function draw() {
          var f = +q$(box, '#f').value; q$(box, '#fv').textContent = f;
          var sz = data(), d = sz.map(function (x) { return x / 50; }), mx = Math.max.apply(null, d), sum = d.reduce(function (a, b) { return a + b; }, 0);
          setC(box, 't', secs(mx)); setC(box, 'med', secs(pct(d, 0.5))); setC(box, 'max', secs(mx), f > 3 ? 'bad' : '');
          setC(box, 'idle', Math.round((1 - sum / (200 * mx)) * 100) + '%', f > 3 ? 'bad' : 'good');
          var cols = ['min', '25th', 'median', '75th', 'max'], ps = [0, 0.25, 0.5, 0.75, 1];
          q$(box, '#sum').innerHTML = '<div class="wrapx"><table class="dt2 mini p2-ui"><tr><th>metric</th>' + cols.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr>' +
            '<tr><td>duration</td>' + ps.map(function (p, i) { return '<td class="' + (i === 4 && f > 3 ? 'p2-bad' : '') + '">' + secs(pct(d, p)) + '</td>'; }).join('') + '</tr>' +
            '<tr><td>shuffle read</td>' + ps.map(function (p, i) { return '<td class="' + (i === 4 && f > 3 ? 'p2-bad' : '') + '">' + gbs(pct(sz, p) * 1048576) + '</td>'; }).join('') + '</tr></table></div>';
          A.reset(); q$(box, '#st').innerHTML = ''; s = svg(1000, 420); q$(box, '#st').appendChild(s);
          bars = [];
          for (var i = 0; i < 24; i++) {
            var y = 8 + i * 17;
            E(s, 'text', { x: 6, y: y + 11, 'class': 'p2-sub' }, 'task ' + (i === HOT ? 137 : i));
            E(s, 'rect', { x: 80, y: y, width: 900, height: 12, rx: 4, fill: '#efe9da' });
            bars.push({ r: E(s, 'rect', { x: 80, y: y, width: 0, height: 12, rx: 4, fill: '#2a6fb0' }), d: d[i === HOT ? HOT : i + (i > HOT ? 30 : 0)] });
          }
          s._clock = E(s, 'text', { x: 990, y: 414, 'text-anchor': 'end', 'class': 'p2-lbl' }, '');
          s._mx = mx;
        }
        q$(box, '#go').onclick = function () {
          draw();
          var mx = s._mx, T = 5000;
          bars.forEach(function (b) {
            var w = b.d / mx * 900;
            A.add(T * b.d / mx, function (k) { b.r.setAttribute('width', w * k); }, 0, function () { b.r.setAttribute('fill', b.d / mx > 0.5 && mx > 10 ? '#bf3b2f' : '#2f8a57'); }, true);
          });
          var med = pct(bars.map(function (b) { return b.d; }), 0.5);
          A.add(T, function (k) { s._clock.textContent = 't = ' + secs(mx * k) + (mx * k > med * 1.3 && mx > med * 3 && k < 1 ? ' · the others are done, one task still runs' : k >= 1 ? ' · stage done' : ''); }, 0, null, true);
        };
        q$(box, '#f').oninput = draw;
        draw();
      },
      // ── 5.2 where skew comes from, quick fixes
      function (el) {
        var KEYS = [['NULL', 30], ['unknown', 10], ['C42 (whale)', 14]];
        for (var i = 0; i < 46; i++) KEYS.push(['C' + (100 + i * 7), 1]);
        var box = h(title('Where skew comes from, and the <em>cheap</em> fixes', 'Rows per shuffle partition for <span class="mono">order_items LEFT JOIN orders ON order_idx</span>. Junk keys pile up: every NULL hashes to the same partition, and so does every “unknown”.') +
          '<div class="ctrls"><label class="toggle"><input type="checkbox" id="fn"><span class="sw"></span> <span class="mono">WHERE order_idx IS NOT NULL</span></label>' +
          '<label class="toggle"><input type="checkbox" id="fu"><span class="sw"></span> drop the <span class="mono">\'unknown\'</span> placeholder</label></div>' +
          '<div class="pf-stage" id="st"></div><div class="verdict" id="vd"></div>' +
          '<div class="cols mt" style="gap:18px"><div><h4 class="p2-h4">The fix order, cheapest first</h4><ol class="p2-ol"><li><b>Let AQE handle it.</b> Skew-join handling is on by default. Check the profile first: maybe it already did (next step).</li>' +
          '<li><b>Fix the keys.</b> NULL or junk keys can never match. Filter them before the join, or handle them separately. One line, often the whole fix.</li>' +
          '<li><b>Broadcast</b> if the other side is small: a broadcast join has no shuffle partitions to be skewed.</li><li><b>Salt</b> a legitimately hot key: the last resort (step 4).</li></ol></div><div>' +
          list(['A LEFT JOIN keeps the NULL-key rows, so they still go somewhere: all into one partition, only to come out unmatched.', '-Do not buy a bigger cluster for skew. You pay for idle cores waiting on one task.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, rects = [], NP = 12, cur = null;
        s = svg(1000, 230); q$(box, '#st').appendChild(s);
        E(s, 'line', { x1: 20, x2: 980, y1: 200, y2: 200, stroke: '#2c2a26', 'stroke-width': 1.5 });
        for (var p = 0; p < NP; p++) { rects.push(E(s, 'rect', { x: 30 + p * 80, y: 200, width: 60, height: 0, rx: 5, fill: pc(p) })); E(s, 'text', { x: 60 + p * 80, y: 218, 'text-anchor': 'middle', 'class': 'p2-sub' }, 'p' + p); }
        var labels = []; for (p = 0; p < NP; p++) labels.push(E(s, 'text', { x: 60 + p * 80, y: 195, 'text-anchor': 'middle', 'class': 'p2-sub' }, ''));
        function draw() {
          var fn = q$(box, '#fn').checked, fu = q$(box, '#fu').checked, sizes = [], who = [];
          for (var p = 0; p < NP; p++) { sizes.push(0); who.push([]); }
          KEYS.forEach(function (k) {
            if (fn && k[0] === 'NULL') return; if (fu && k[0] === 'unknown') return;
            var hh = k[0] === 'NULL' ? 42 : P.hash(k[0]), p = hh % NP; sizes[p] += k[1]; if (k[1] > 2) who[p].push(k[0]);
          });
          var mx = Math.max.apply(null, sizes), med = pct(sizes, 0.5) || 1, from = cur || sizes.map(function () { return 0; });
          cur = sizes;
          A.add(700, function (k) { rects.forEach(function (r, i) { var v = from[i] + (sizes[i] - from[i]) * k, hh = v / 60 * 180; r.setAttribute('y', 200 - hh); r.setAttribute('height', hh); }); });
          labels.forEach(function (t, i) { t.textContent = who[i].join(' + '); t.setAttribute('y', 194 - sizes[i] / 60 * 180); });
          var ratio = mx / med, vd = q$(box, '#vd');
          vd.className = 'verdict ' + (ratio > 5 ? 'bad' : ratio > 2.5 ? 'warn' : 'good');
          vd.innerHTML = 'Biggest partition = <b>' + ratio.toFixed(1) + '×</b> the median. ' + (ratio > 5 ? 'A clear straggler.' : ratio > 2.5 ? 'Better. What is left is a real hot customer: AQE or salting.' : 'Even enough.');
        }
        q$(box, '#fn').onchange = draw; q$(box, '#fu').onchange = draw;
        draw();
      },
      // ── 5.3 AQE skew join
      function (el) {
        var LS = [120, 90, 110, 1400, 100, 95], RS = [80, 70, 90, 85, 75, 90];
        var box = h(title('AQE <em>splits</em> the skewed partition', 'After the shuffle map stage, AQE knows the real size of every partition. Partition 3 of the left side is 1.4 GB, far above the rest. AQE cuts it into pieces and gives each piece its own task, together with a <b>copy</b> of the matching right partition.') +
          '<div class="ctrls"><button class="btn acc" id="go">▶ apply AQE skew join</button><button class="btn" id="rs">↺</button></div>' +
          '<div class="pf-stage" id="st"></div>' + ctrs([['tasks', 'join tasks'], ['big', 'largest task input'], ['t', 'stage time (relative)']]) +
          '<div class="cols mt" style="gap:18px"><div>' + list(['A partition counts as skewed when it is larger than <b>5 × the median</b> (<span class="mono">spark.sql.adaptive.skewJoin.skewedPartitionFactor</span>) <b>and</b> larger than <b>256 MB</b> (<span class="mono">…skewedPartitionThresholdInBytes</span>).',
            'Works for sort-merge and shuffled hash joins, on by default (<span class="mono">spark.sql.adaptive.skewJoin.enabled</span>).']) + '</div><div>' +
          list(['The other side is <b>replicated</b>, not split: each piece still needs every matching row.', 'Only a side whose unmatched rows need no tracking can be split: the left side of inner, left outer, left semi and left anti joins; the right side of inner and right outer joins.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, sc = 200 / 1400, base = 260;
        function colX(i, n) { return 30 + i * (940 / n); }
        function bar(x, mb, fill, label) { var g = E(s, 'g', {}); var hh = Math.max(3, mb * sc); E(g, 'rect', { x: 0, y: -hh, width: 34, height: hh, rx: 4, fill: fill }); if (label) E(g, 'text', { x: 17, y: -hh - 5, 'text-anchor': 'middle', 'class': 'p2-sub' }, label); at(g, x, base); return g; }
        function build() {
          A.reset(); q$(box, '#st').innerHTML = ''; s = svg(1000, 310); q$(box, '#st').appendChild(s);
          E(s, 'line', { x1: 20, x2: 980, y1: base, y2: base, stroke: '#2c2a26', 'stroke-width': 1.5 });
          s._L = []; s._R = []; s._lab = [];
          for (var p = 0; p < 6; p++) {
            var x = colX(p, 6);
            s._L.push(bar(x, LS[p], '#d1682e', LS[p] + ' MB'));
            s._R.push(bar(x + 38, RS[p], '#2a6fb0', ''));
            s._lab.push(E(s, 'text', { x: x + 36, y: base + 20, 'text-anchor': 'middle', 'class': 'p2-sub' }, 'task p' + p));
          }
          E(s, 'text', { x: 990, y: 300, 'text-anchor': 'end', 'class': 'p2-sub' }, 'orange: left side · blue: right side');
          setC(box, 'tasks', '6'); setC(box, 'big', '1.4 GB', 'bad'); setC(box, 't', '100%', 'bad');
        }
        q$(box, '#go').onclick = function () {
          build();
          var order = [0, 1, 2, 'a', 'b', 'c', 'd', 4, 5], n = 9;
          s._L[3].remove(); s._lab[3].remove();
          var pieces = [0, 1, 2, 3].map(function (k) { var g = bar(colX(3, 6), 350, '#d1682e', '350 MB'); at(g, colX(3, 6), base - k * 350 * sc); return g; });
          order.forEach(function (o, i) {
            var x = colX(i, n);
            if (typeof o === 'number') { var p = o; A.move(s._L[p], x, base, 900, 300); A.move(s._R[p], x + 38, base, 900, 300); A.add(900, null, 300, (function (t) { return function () { t.setAttribute('x', x + 36); }; })(s._lab[p])); }
            else {
              var k = 'abcd'.indexOf(o);
              A.move(pieces[k], x, base, 1000, 600 + k * 250, null, 30);
              var copy = k === 0 ? s._R[3] : bar(colX(3, 6) + 38, RS[3], '#2a6fb0', '');
              A.move(copy, x + 38, base, 1000, 900 + k * 250, null, 50);
              A.wait(1900 + k * 250, (function (xx, oo) { return function () { E(s, 'text', { x: xx + 36, y: base + 20, 'text-anchor': 'middle', 'class': 'p2-sub' }, 'task 3' + oo); }; })(x, o));
            }
          });
          A.wait(2800, function () { setC(box, 'tasks', '9'); setC(box, 'big', '350 MB', 'good'); setC(box, 't', '≈ 30%', 'good'); });
        };
        q$(box, '#rs').onclick = build;
        build();
      },
      // ── 5.4 salting
      function (el) {
        var box = h(title('Salting, <em>step by step</em>', 'The last resort for one legitimately hot key. Give its rows a random salt so one hot key becomes N warm keys, and copy the matching row of the other side N times.') +
          '<div class="ctrls">N = ' + seg('n', [2, 3, 4, 6], 4) + ' &nbsp; <button class="btn acc" id="nx">next step ▶</button><button class="btn" id="rs">↺</button></div>' +
          '<div class="cols" style="grid-template-columns:1.5fr 1fr;gap:18px"><div><div class="pf-stage" id="st"></div><div class="p2-say">12 orders of customer C42, the whale. 1 row for C42 in customers.</div></div><div id="code"></div></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['+The hot key is now spread over N tasks.', '-The small side is replicated N times, the query is harder to read, and a GROUP BY on the key needs a second step to combine the N partial results.']) + '</div><div>' +
          list(['Salt only the hot keys if you can (for example <span class="mono">CASE WHEN customer_id IN (…) THEN floor(rand() * N) ELSE 0 END</span>), and check first whether AQE already fixed it.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, N = 4, st, rows, smalls;
        var CODE = [[0, '-- 1. big side: a random salt 0..N-1'], [1, 'WITH o AS ('], [1, '  SELECT *, floor(rand() * N) AS salt FROM orders),'], [0, '-- 2. small side: one copy per salt value'], [2, 'c AS ('], [2, '  SELECT c.*, s.salt FROM customers c'], [2, '  CROSS JOIN (SELECT explode(sequence(0, N - 1)) AS salt) s)'], [0, '-- 3. join on key AND salt'], [3, 'SELECT o.*, c.tier FROM o JOIN c'], [3, '  ON o.customer_id = c.id AND o.salt = c.salt']];
        function code() { q$(box, '#code').innerHTML = '<pre class="code p2-lines">' + CODE.map(function (l) { return '<span class="ln' + (l[0] && l[0] === st ? ' on' : '') + (l[1].indexOf('--') === 0 ? ' cm' : '') + '">' + esc(l[1].replace(/N - 1/, String(N - 1)).replace(/\* N\)/, '* ' + N + ')')) + '</span>'; }).join('\n') + '</pre>'; }
        function build() {
          A.reset(); st = 0; code();
          q$(box, '#st').innerHTML = ''; s = svg(700, 380); q$(box, '#st').appendChild(s);
          boxR(s, 10, 10, 330, 120, 'orders · customer C42', '', '');
          boxR(s, 360, 10, 330, 120, 'customers', 'p2-blue', '');
          for (var p = 0; p < N; p++) boxR(s, 10 + p * (680 / N), 200, 680 / N - 10, 170, 'task ' + p, 'p2-red', '');
          rows = []; var r = rng(5);
          for (var i = 0; i < 12; i++) { var g = chip(s, 'C42', '#bf3b2f', 50, 40 + (i % 6) * 52, 56 + Math.floor(i / 6) * 34); rows.push({ g: g, salt: Math.floor(r() * N) }); }
          smalls = [chip(s, 'C42 · gold', '#2a6fb0', 90, 420, 70, 'sq')];
          say(box, '12 orders of customer C42, the whale. 1 row for C42 in customers. Without salt, all 13 rows go to <b>one</b> task.');
        }
        q$(box, '#nx').onclick = function () {
          if (A.busy()) return;
          if (st === 0) {
            st = 1; code();
            rows.forEach(function (rw, i) { A.add(250, null, i * 60, function () { paint(rw.g, pc(rw.salt + 1)); rw.g._t.textContent = 'C42·' + rw.salt; rw.g._r.setAttribute('x', -28); rw.g._r.setAttribute('width', 56); }); });
            say(box, '① Each order of C42 gets a random salt 0…' + (N - 1) + '. The key is now (C42, salt).');
          } else if (st === 1) {
            st = 2; code();
            for (var k = 1; k < N; k++) smalls.push(chip(s, 'C42 · gold', '#2a6fb0', 90, 420, 70, 'sq'));
            smalls.forEach(function (c, k) { A.move(c, 410 + (k % 3) * 96, 56 + Math.floor(k / 3) * 36, 600, k * 150); });
            smalls.forEach(function (c, k) { A.add(200, null, 700 + k * 100, function () { c._t.textContent = 'C42·' + k + ' gold'; paint(c, pc(k + 1)); }); });
            say(box, '② The C42 row of customers is copied ' + N + ' times, one per salt value. This replication is the price of salting.');
          } else if (st === 2) {
            st = 3; code();
            var cnt = []; for (var p = 0; p < N; p++) cnt.push(0);
            var W = 680 / N;
            rows.forEach(function (rw, i) { var n = cnt[rw.salt]++; A.move(rw.g, 10 + rw.salt * W + 34 + (n % Math.max(1, Math.floor((W - 20) / 58))) * 58, 250 + Math.floor(n / Math.max(1, Math.floor((W - 20) / 58))) * 28, 900, i * 70, null, 40); });
            smalls.forEach(function (c, k) { A.move(c, 10 + k * W + (W - 10) / 2, 352, 900, 300 + k * 120, null, 40); });
            say(box, '③ Shuffle on (key, salt): the C42 rows now land in ' + N + ' different tasks, each with its copy of the customer row. Every order still finds its match.');
          }
        };
        q$(box, '#rs').onclick = build;
        onSeg(box, 'n', function (v) { N = +v; build(); });
        build();
      },
      quizStep('Quick check', [
        { id: 'p2-skew1', q: 'In a stage, the median task takes 4 s and the slowest takes 9 minutes. The rest of the cluster is idle. What is the first thing to check?',
          options: ['Add more workers', 'Whether one key (often NULL or a placeholder) dominates, and whether AQE skew handling kicked in', 'Increase spark.sql.shuffle.partitions to 10,000', 'Cache the input table'],
          correct: 1, why: 'Max ≫ median is skew. All rows of one key go to one task, whatever the cluster size or partition count. Check the hot key and AQE first; filter junk keys; salt only as a last resort.' },
        { id: 'p2-skew2', q: 'How does AQE fix a skewed sort-merge join partition?',
          options: ['It drops the hot key', 'It splits the big partition into several tasks and gives each one a copy of the matching partition of the other side', 'It broadcasts the whole big table', 'It reruns the stage with more memory'],
          correct: 1, why: 'Each piece still needs all matching rows from the other side, so that side is replicated. The work of one huge task becomes several normal ones that run in parallel.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 6 · spill and explosion
  SC.push({
    id: 'spill', icon: '💧', title: 'Spill and row explosion', sub: 'A task outgrows its memory and writes to disk. A join on duplicate keys multiplies rows.',
    thumb: '<div class="p2-th"><svg viewBox="0 0 220 110"><rect x="20" y="10" width="70" height="90" rx="10" fill="#fff" stroke="#2c2a26" stroke-width="2"/><rect x="24" y="30" width="62" height="66" rx="6" fill="#6b4fb3" opacity=".7"/><path d="M90 50 C110 50 110 70 130 70" stroke="#2a6fb0" stroke-width="3" fill="none" stroke-dasharray="4 3"/>' +
      '<ellipse cx="170" cy="40" rx="34" ry="10" fill="#fff" stroke="#2c2a26" stroke-width="2"/><path d="M136 40 L136 88 A34 10 0 0 0 204 88 L204 40" fill="#fff" stroke="#2c2a26" stroke-width="2"/><rect x="146" y="62" width="48" height="8" fill="#6b4fb3" opacity=".6"/><rect x="146" y="74" width="48" height="8" fill="#6b4fb3" opacity=".6"/></svg></div>',
    steps: [
      // ── 6.1 spill animation
      function (el) {
        var box = h(title('Spill: a task <em>outgrows its memory</em>', 'A task sorts its partition (for a sort-merge join, a window, an ORDER BY). Its memory holds 8 blocks. Choose how big the partition is and run it.') +
          '<div class="ctrls">partition = ' + seg('f', [['0.5', '½ × memory'], ['1', '1 ×'], ['2', '2 ×'], ['4', '4 × memory']], 2) + ' <button class="btn acc" id="go">▶ run the task</button></div>' +
          ctrs([['sm', 'spill (memory)'], ['sd', 'spill (disk)'], ['runs', 'sorted runs on disk'], ['t', 'task time']]) +
          '<div class="pf-stage mt" id="st"></div><div class="p2-say">Rows arrive from the shuffle into the task\'s memory.</div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['<b>Spill (memory)</b> is the size of the spilled data as it was in memory; <b>spill (disk)</b> is the same data serialized and compressed on disk, so it is smaller. Both are in the Spark UI.',
            'Every spilled byte is serialized, written, read back and deserialized. Local disk is 10 to 100 times slower than memory.']) + '</div><div>' +
          list(['In the query profile: <b>spilled bytes</b> and the <b>DATA_SPILL</b> insight. In <span class="mono">system.query.history</span>: <span class="mono">spilled_local_bytes</span>.',
            'On <b>serverless</b>, Photon sizes task memory to the data, so at moderate scale you rarely see real spill. Watch the <b>peak memory</b> of the Exchanges instead: it is where spill would start on fixed-size classic compute.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, F = 2, CAP = 8, BLK = 512 * 1048576;
        function build() {
          A.reset(); q$(box, '#st').innerHTML = ''; s = svg(1000, 330); q$(box, '#st').appendChild(s);
          boxR(s, 10, 10, 250, 310, 'incoming rows', '', 'from the shuffle');
          boxR(s, 300, 10, 300, 200, '🧠 task memory', 'p2-mem', '8 blocks');
          s._fill = E(s, 'rect', { x: 312, y: 196, width: 276, height: 0, rx: 6, fill: '#6b4fb3', opacity: 0.15 });
          boxR(s, 640, 10, 350, 310, '💽 local disk', 'p2-disk', '');
          boxR(s, 300, 230, 300, 90, 'sorted output →', 'p2-red', '');
          ['sm', 'sd', 'runs', 't'].forEach(function (k) { setC(box, k, '0'); });
        }
        function memPos(n) { return [345 + (n % 4) * 68, 70 + Math.floor(n / 4) * 56]; }
        q$(box, '#go').onclick = function () {
          build();
          var total = CAP * F, r = rng(3), vals = [], i;
          for (i = 0; i < total; i++) vals.push(10 + Math.floor(r() * 89));
          var chips = vals.map(function (v, k) { var g = chip(s, String(v), '#fff', 46, 50 + (k % 4) * 52, 50 + Math.floor(k / 4) * 32); g._t.setAttribute('fill', '#2c2a26'); return { g: g, v: v }; });
          var t = 0, inMem = [], runs = 0, sm = 0, sd = 0, time = 0, spilled = total > CAP;
          function tick(cb) { A.wait(t, cb); }
          chips.forEach(function (c, k) {
            var slot = inMem.length, p = memPos(slot);
            inMem.push(c);
            A.move(c.g, p[0], p[1], 380, t); t += 140;
            (function (c) { tick(function () { paint(c.g, '#6b4fb3'); time += 1; setC(box, 't', time + ' units'); }); })(c);
            var full = inMem.length === CAP, last = k === total - 1;
            if (full || last) {
              var batch = inMem.slice(); inMem = [];
              t += 400;
              var sorted = batch.slice().sort(function (a, b) { return a.v - b.v; });
              sorted.forEach(function (c2, rank) { var q = memPos(rank); A.move(c2.g, q[0], q[1], 450, t); });
              var fillTo = batch.length / CAP;
              A.add(300, function (kk) { s._fill.setAttribute('height', 180 * fillTo * kk); s._fill.setAttribute('y', 196 - 180 * fillTo * kk); }, t - 400);
              t += 600;
              if (spilled) {
                var run = runs++, ry = 50 + run * 64;
                (function (batch2, ry2, run2, sortedB) {
                  A.wait(t, function () { say(box, 'Memory is full → sort what is there and <b>spill</b> it to disk as sorted run ' + (run2 + 1) + '.'); });
                  sortedB.forEach(function (c3, rank) { A.move(c3.g, 670 + rank * 38, ry2, 600, t + rank * 40, null, 30); A.add(200, null, t + 700, function () { c3.g._r.setAttribute('x', -17); c3.g._r.setAttribute('width', 34); paint(c3.g, '#9a86cf'); }); });
                  A.wait(t + 800, function () { sm += batch2.length * BLK; sd += batch2.length * BLK * 0.35; time += batch2.length * 3; setC(box, 'sm', gbs(sm), 'bad'); setC(box, 'sd', gbs(sd), 'bad'); setC(box, 'runs', String(run2 + 1), 'bad'); setC(box, 't', time + ' units', 'bad'); s._fill.setAttribute('height', 0); });
                })(batch, ry, run, sorted);
                t += 1000;
              }
            }
          });
          A.wait(t + 300, function () {
            if (!spilled) {
              say(box, '✓ Everything fit in memory: sorted in place and streamed out. No spill.');
              chips.slice().sort(function (a, b) { return a.v - b.v; }).forEach(function (c, k) { A.move(c.g, 330 + (k % 8) * 33, 268 + Math.floor(k / 8) * 26, 600, k * 50); });
            } else {
              say(box, 'All rows seen. Now <b>merge</b> the ' + runs + ' sorted runs: read them back from disk, always taking the smallest head. That read-back is the extra time.');
              chips.slice().sort(function (a, b) { return a.v - b.v; }).forEach(function (c, k) { A.move(c.g, 318 + (k % 16) * 17.5, 262 + Math.floor(k / 16) * 22, 500, 200 + k * 45, null, 20); });
              A.wait(200 + total * 45 + 600, function () { time += total * 2; setC(box, 't', time + ' units', 'bad'); say(box, 'Done, but with <b>' + gbs(sm) + '</b> spilled. The same task without spill would take ' + total + ' units, here it took ' + time + '.'); });
            }
          });
        };
        onSeg(box, 'f', function (v) { F = +v; build(); });
        build();
      },
      // ── 6.2 spill fixes and sizing
      function (el) {
        var box = h(title('Will it spill? <em>Size the tasks</em>', 'Rough arithmetic for classic compute: how much data each task gets, against how much memory each task has.') +
          '<div class="slider">shuffle size <input type="range" id="sz" min="1" max="4" step="0.05" value="2.7"><b id="szv"></b></div>' +
          '<div class="ctrls">partitions ' + seg('n', [200, 1000, 4000], 200) + ' &nbsp; worker ' + seg('w', [['8', '8 GB / 4 cores'], ['16', '16 GB / 4 cores'], ['32', '32 GB / 4 cores (memory optimized)']], 16) + '</div>' +
          '<div class="ctrls"><label class="toggle"><input type="checkbox" id="sk"><span class="sw"></span> skew: biggest partition 10 × the median</label></div>' +
          '<div class="p2-vs"><div><small>data per task (in memory, about 2 × the shuffle bytes)</small><div class="p2-membar big" id="b1"><i></i></div><b id="d1"></b></div><div><small>memory per task ≈ (heap − 300 MB) × 0.6 ÷ cores</small><div class="p2-membar big ok" id="b2"><i></i></div><b id="d2"></b></div></div>' +
          '<div class="verdict" id="vd"></div>' +
          '<div class="cols mt" style="gap:18px"><div><h4 class="p2-h4">Fixes, in order</h4><ol class="p2-ol"><li><b>Less data per task</b>: more partitions (or AQE / auto), filter and project earlier.</li><li><b>Fix skew or explosion</b> upstream: one oversized partition spills alone.</li><li><b>More memory per core</b>: a memory-optimized worker type (classic).</li></ol></div><div>' +
          list(['-<b>More workers do not fix spill.</b> They add cores, but each core still gets the same memory. A task too big for its slot stays too big.', 'The numbers are rough: Spark shares one memory region between execution and caching, and in-memory rows are often larger than shuffle bytes.']) + '</div></div>');
        el.appendChild(box);
        var N = 200, W = 16;
        function draw() {
          var GB = 1073741824, size = Math.pow(10, +q$(box, '#sz').value) * GB, sk = q$(box, '#sk').checked;
          q$(box, '#szv').textContent = gbs(size);
          var per = size / N * 2 * (sk ? 10 : 1), mem = (W * 1024 - 300) * 1048576 * 0.6 / 4, mx = Math.max(per, mem);
          q$(box, '#b1 i').style.width = (per / mx * 100) + '%'; q$(box, '#b2 i').style.width = (mem / mx * 100) + '%';
          q$(box, '#b1').classList.toggle('hot', per > mem);
          q$(box, '#d1').textContent = gbs(per); q$(box, '#d2').textContent = gbs(mem);
          var vd = q$(box, '#vd'), r = per / mem;
          vd.className = 'verdict ' + (r > 1 ? 'bad' : r > 0.6 ? 'warn' : 'good');
          vd.innerHTML = r > 1 ? '💧 <b>Spills</b>: each task holds about ' + r.toFixed(1) + '× what fits. ' + (sk ? 'The skewed task is the problem: fix the skew first.' : 'Use more partitions or less data per task.') : r > 0.6 ? 'Close to the edge: little headroom for hash tables and buffers.' : '✓ Fits comfortably.';
        }
        q$(box, '#sz').oninput = draw; q$(box, '#sk').onchange = draw;
        onSeg(box, 'n', function (v) { N = +v; draw(); }); onSeg(box, 'w', function (v) { W = +v; draw(); });
        draw();
      },
      // ── 6.3 explosion calculator
      function (el) {
        var box = h(title('Row <em>explosion</em>: duplicate keys multiply', 'When a key appears several times on <b>both</b> sides, every left row pairs with every right row of that key. The output is left × right, per key.') +
          '<div class="ctrls">presets <button class="btn" data-p="1,6,100000">one-to-many: 1 order × 6 items</button><button class="btn" data-p="1000,1000,1">duplicate-key bug: 1k × 1k</button><button class="btn" data-p="40,25,5000">messy history tables</button></div>' +
          '<div class="slider">left rows per key <input type="range" id="a" min="0" max="3" step="0.05" value="0"><b id="av"></b></div>' +
          '<div class="slider">right rows per key <input type="range" id="b" min="0" max="3" step="0.05" value="0.78"><b id="bv"></b></div>' +
          '<div class="slider">distinct keys <input type="range" id="k" min="0" max="6" step="0.1" value="5"><b id="kv"></b></div>' +
          '<div class="cols" style="grid-template-columns:1fr 1.2fr;gap:18px"><div class="pf-stage" id="st"></div><div>' + ctrs([['in', 'rows in (both sides)'], ['out', 'rows out', 'bad'], ['x', 'multiplier']]) + '<div class="verdict" id="vd"></div>' +
          list(['Spot it: in the profile, colour by <b>Rows</b>; the count jumps at the join. The <b>EXPLODING_JOIN</b> insight says the join produces far more rows than it reads.',
            'Fixes: <b>deduplicate</b> before the join (a duplicate-key bug); <b>pre-aggregate</b> the many-side to one row per key (legitimate fan-out); check that the join uses the <b>full key</b> (a missing column in the ON clause is a classic cause).']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s;
        function v(id) { return Math.round(Math.pow(10, +q$(box, '#' + id).value)); }
        function draw() {
          var a = v('a'), b = v('b'), k = v('k');
          q$(box, '#av').textContent = fmt(a); q$(box, '#bv').textContent = fmt(b); q$(box, '#kv').textContent = fmt(k);
          var inn = k * (a + b), out = k * a * b, x = out / Math.max(1, k * a);
          setC(box, 'in', fmt(inn)); setC(box, 'out', fmt(out), out > inn * 10 ? 'bad' : ''); setC(box, 'x', '× ' + (out / inn).toFixed(out / inn < 10 ? 1 : 0));
          var vd = q$(box, '#vd');
          vd.className = 'verdict ' + (out > inn * 10 ? 'bad' : out > inn * 2 ? 'warn' : 'good');
          vd.innerHTML = 'Per key: ' + fmt(a) + ' × ' + fmt(b) + ' = <b>' + fmt(a * b) + '</b> rows. In total ' + fmt(out) + ' rows ≈ ' + gbs(out * 100) + ' at 100 B a row' + (out > inn * 10 ? ', and all of it flows into the next shuffle.' : '.');
          A.reset(); q$(box, '#st').innerHTML = ''; s = svg(400, 300); q$(box, '#st').appendChild(s);
          var na = Math.min(a, 7), nb = Math.min(b, 7), L = [], R = [], i, j;
          E(s, 'text', { x: 70, y: 22, 'text-anchor': 'middle', 'class': 'p2-sub' }, 'left · key K');
          E(s, 'text', { x: 330, y: 22, 'text-anchor': 'middle', 'class': 'p2-sub' }, 'right · key K');
          var lines = E(s, 'g', {});
          for (i = 0; i < na; i++) L.push([70, 50 + i * (230 / Math.max(1, na - 1 || 1))]);
          for (j = 0; j < nb; j++) R.push([330, 50 + j * (230 / Math.max(1, nb - 1 || 1))]);
          if (na === 1) L[0][1] = 160; if (nb === 1) R[0][1] = 160;
          var n = 0;
          L.forEach(function (p) { R.forEach(function (q) {
            var ln = E(lines, 'line', { x1: p[0], y1: p[1], x2: p[0], y2: p[1], stroke: pc(n % 8), 'stroke-width': 1.6, opacity: 0.75 });
            A.add(260, function (kk) { ln.setAttribute('x2', p[0] + (q[0] - p[0]) * kk); ln.setAttribute('y2', p[1] + (q[1] - p[1]) * kk); }, n * 35); n++;
          }); });
          L.forEach(function (p) { dot(s, p[0], p[1], 9, '#d1682e'); }); R.forEach(function (q) { dot(s, q[0], q[1], 9, '#2a6fb0'); });
          if (a > na) E(s, 'text', { x: 70, y: 296, 'text-anchor': 'middle', 'class': 'p2-sub' }, '… ' + fmt(a) + ' rows');
          if (b > nb) E(s, 'text', { x: 330, y: 296, 'text-anchor': 'middle', 'class': 'p2-sub' }, '… ' + fmt(b) + ' rows');
          E(s, 'text', { x: 200, y: 296, 'text-anchor': 'middle', 'class': 'p2-lbl' }, fmt(a * b) + ' pairs');
        }
        ['a', 'b', 'k'].forEach(function (id) { q$(box, '#' + id).oninput = draw; });
        box.querySelectorAll('[data-p]').forEach(function (bt) { bt.onclick = function () { var p = bt.dataset.p.split(',').map(Number); q$(box, '#a').value = Math.log10(p[0]); q$(box, '#b').value = Math.log10(p[1]); q$(box, '#k').value = Math.log10(p[2]); draw(); }; });
        draw();
      },
      // ── 6.4 explode and pre-aggregate
      function (el) {
        var box = h(title('Shrink <em>before</em> you multiply', 'Two everyday shapes: a one-to-many join followed by an aggregate, and an array column that gets exploded into rows. Compare the rows that flow through the plan.') +
          '<div class="ctrls">' + seg('m', [['ja', 'join, then aggregate'], ['pa', 'pre-aggregate, then join'], ['ex', 'explode the array'], ['hof', 'higher-order functions']], 'ja') + '</div>' +
          '<div class="cols" style="grid-template-columns:1.25fr 1fr;gap:18px"><div><div id="flow"></div><div class="pf-stage mt" id="st"></div></div><div id="code"></div></div>');
        el.appendChild(box);
        var A = Anim(el), FLOWS = {
          ja: [['orders', 10], ['order_items', 60], ['JOIN', 60, 'bad'], ['GROUP BY customer', 2]],
          pa: [['order_items', 60], ['GROUP BY order (pre-aggregate)', 10, 'good'], ['JOIN orders', 10, 'good'], ['GROUP BY customer', 2]],
          ex: [['order_baskets', 10], ['explode(items)', 60, 'bad'], ['GROUP BY order (collect back)', 10]],
          hof: [['order_baskets', 10], ['aggregate / filter / size on the array', 10, 'good']]
        }, CODE = {
          ja: 'SELECT o.customer_idx, SUM(oi.quantity) AS total_units\nFROM orders o\nJOIN order_items oi ON o.order_idx = oi.order_idx\nGROUP BY o.customer_idx      -- 60M rows go through the join',
          pa: 'WITH per_order AS (\n  SELECT order_idx, SUM(quantity) AS order_units\n  FROM order_items GROUP BY order_idx)   -- 60M → 10M\nSELECT o.customer_idx, SUM(po.order_units) AS total_units\nFROM orders o\nJOIN per_order po ON o.order_idx = po.order_idx\nGROUP BY o.customer_idx',
          ex: 'SELECT order_idx, SUM(q) AS total_units\nFROM order_baskets\nLATERAL VIEW explode(quantities) t AS q   -- one row per item\nGROUP BY order_idx',
          hof: 'SELECT order_idx,\n  size(product_idxs)                         AS item_count,\n  aggregate(quantities, 0, (acc, x) -> acc + x) AS total_units,\n  size(filter(quantities, q -> q >= 3))      AS bulk_lines\nFROM order_baskets                           -- rows stay 1 per order'
        };
        function draw(m) {
          var f = FLOWS[m];
          q$(box, '#flow').innerHTML = '<div class="p2-flow">' + f.map(function (s2, i) { return (i ? '<i>→</i>' : '') + '<div class="p2-fn ' + (s2[2] || '') + '"><b>' + s2[0] + '</b><div class="p2-fbar"><span style="width:0%" data-w="' + (s2[1] / 60 * 100) + '"></span></div><small>' + s2[1] + 'M rows</small></div>'; }).join('') + '</div>';
          A.reset();
          box.querySelectorAll('.p2-fbar span').forEach(function (sp, i) { A.add(600, function (k) { sp.style.width = (+sp.dataset.w * k) + '%'; }, i * 250); });
          q$(box, '#code').innerHTML = sql(CODE[m]) + '<p class="pf-note">' + {
            ja: 'Every order fans out to about 6 items, so the join carries 60M rows before the GROUP BY collapses them.',
            pa: 'Same answer. order_items is first reduced to one row per order, so only 10M rows reach the join.',
            ex: 'explode multiplies rows (10M → 60M) and collecting them back needs a shuffle.',
            hof: 'Higher-order functions work inside the array. No extra rows, no extra shuffle.' }[m] + '</p>';
          var s = svg(560, 170); q$(box, '#st').innerHTML = ''; q$(box, '#st').appendChild(s);
          var many = m === 'ja' || m === 'ex';
          [0, 1].forEach(function (r) {
            var y = 30 + r * 80, g = chip(s, 'order ' + (r + 1) + (m === 'ex' || m === 'hof' ? ' [2, 1, 4]' : ''), '#fff', 150, 90, y); g._t.setAttribute('fill', '#2c2a26');
            if (many) for (var c = 0; c < 3; c++) (function (c) {
              var cl = chip(s, (m === 'ex' ? 'q = ' + [2, 1, 4][c] : 'order ' + (r + 1) + ' · item ' + (c + 1)), pc(c + 1), 150, 90, y);
              A.move(cl, 300 + c * 0, y - 22 + c * 22, 700, 700 + r * 300 + c * 160);
            })(c);
            else { var res = chip(s, m === 'hof' ? 'total_units = 7' : 'order_units = 7', '#2f8a57', 150, 90, y); A.move(res, 360, y, 700, 700 + r * 300); }
          });
          E(s, 'text', { x: 300, y: 166, 'class': 'p2-sub', 'text-anchor': 'middle' }, many ? 'each row becomes 3 rows' : 'each row stays one row');
        }
        onSeg(box, 'm', draw);
        draw('ja');
      },
      quizStep('Quick check', [
        { id: 'p2-spill1', q: 'A stage spills 300 GB to disk. Someone proposes doubling the number of workers. Will that stop the spill?',
          options: ['Yes: twice the memory in total', 'Not by itself: each task still gets the same memory per core; you need less data per task (more partitions, less skew) or more memory per core', 'Yes, because spill only happens on the driver', 'No, spill can never be fixed'],
          correct: 1, why: 'Spill is about one task versus its own memory slot. More workers run more tasks at once, but a task that is too big stays too big.' },
        { id: 'p2-spill2', q: 'A join on <span class="mono">customer_id</span> has 1,000 matching rows on each side for one customer. How many output rows does that customer produce?',
          options: ['1,000', '2,000', '1,000,000', '500,000'],
          correct: 2, why: 'Every left row pairs with every right row of the same key: 1,000 × 1,000. Deduplicate or pre-aggregate before the join.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 7 · Python UDFs and the driver
  var RUNGS = [
    ['1', 'Built-in functions', 'FASTEST', 'Spark SQL functions, higher-order functions, a SQL UDF. Runs inside the engine (Photon). No Python at all.',
      'from pyspark.sql import functions as F\n\ndf.withColumn("tier", F.concat(\n    F.upper(F.substring("category", 1, 3)), F.lit("-"),\n    F.when(F.col("list_price") > 500, "A")\n     .when(F.col("list_price") > 100, "B").otherwise("C")))\n\n-- or a SQL UDF: its body is expanded into the plan\nCREATE FUNCTION tier(category STRING, price DOUBLE) RETURNS STRING\nRETURN concat(upper(substr(category, 1, 3)), \'-\',\n  CASE WHEN price > 500 THEN \'A\' WHEN price > 100 THEN \'B\' ELSE \'C\' END);', 'good'],
    ['2', 'Arrow-optimized Python UDF', 'ARROW', 'Same Python function, but rows cross to Python in Arrow batches instead of one pickled row at a time. The operator still leaves Photon.',
      'from pyspark.sql.functions import udf\n\ndef price_band(category, list_price):\n    band = "A" if list_price > 500 else "B" if list_price > 100 else "C"\n    return category[:3].upper() + "-" + band\n\ntier_udf = udf(price_band, "string", useArrow=True)\n# serverless (env v5): Arrow is always on, a plain udf() already batches\n# classic DBR 17.3: Arrow is opt-in, pass useArrow=True', 'warn'],
    ['3', 'pandas UDF', 'VECTORIZED', 'Gets a pandas Series per Arrow batch: use vectorized pandas or NumPy inside. Also outside Photon. For grouped work: applyInPandas.',
      'import pandas as pd\nfrom pyspark.sql.functions import pandas_udf\n\n@pandas_udf("string")\ndef price_band_pd(category: pd.Series, list_price: pd.Series) -> pd.Series:\n    band = pd.cut(list_price, [0, 100, 500, float("inf")], labels=["C", "B", "A"])\n    return category.str[:3].str.upper() + "-" + band.astype(str)\n\n# one pandas DataFrame per group (the group must fit in memory)\ndf.groupBy("store").applyInPandas(fit_model, schema)', 'warn'],
    ['4', 'Pickled Python UDF', 'SLOWEST', 'Every row is pickled, sent to the Python worker, unpickled, computed, pickled back. What a plain udf() gives on classic DBR 17.3 without useArrow.',
      'tier_udf = udf(price_band, "string")   # no useArrow\n# classic DBR 17.3: row-at-a-time pickle\n# in the plan: BatchEvalPython (Arrow UDFs show ArrowEvalPython)', 'bad']
  ];
  SC.push({
    id: 'udf', icon: '🐍', title: 'Python UDFs and the driver', sub: 'Rows leaving the engine for a Python worker, and work that never leaves the driver.',
    thumb: '<div class="p2-th"><svg viewBox="0 0 220 110"><rect x="8" y="20" width="80" height="70" rx="10" fill="#fff" stroke="#2c2a26" stroke-width="2"/><text x="48" y="60" text-anchor="middle" font-family="Caveat" font-size="18">JVM</text>' +
      '<rect x="132" y="20" width="80" height="70" rx="10" fill="#fff7d6" stroke="#2c2a26" stroke-width="2"/><text x="172" y="62" text-anchor="middle" font-size="26">🐍</text>' +
      '<g fill="#d1682e"><circle cx="100" cy="45" r="4"/><circle cx="112" cy="45" r="4"/><circle cx="124" cy="45" r="4"/></g><g fill="#2a6fb0"><circle cx="100" cy="68" r="4"/><circle cx="112" cy="68" r="4"/><circle cx="124" cy="68" r="4"/></g></svg></div>',
    steps: [
      // ── 7.1 the race across the JVM / Python boundary
      function (el) {
        var box = h(title('Where does a <em>UDF</em> run?', 'A UDF (user-defined function) is your own function called on every row. Spark cannot look inside a Python function, so it runs it in a separate <b>Python worker process</b> next to the executor. Every row has to cross over and come back. Race three ways of computing the same column on 60 million rows.') +
          '<div class="ctrls"><button class="btn acc" id="go">▶ race</button><span class="pf-small">speeds are illustrative; the course measured ≈ 10 × more task time for an Arrow UDF than for the built-in, on 60M rows</span></div>' +
          '<div class="pf-stage" id="st"></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['<b>Built-in</b>: the expression is compiled into the engine. Photon runs it on column batches in C++.',
            '<b>Pickled UDF</b>: one row at a time, serialized with pickle, over a local socket, deserialized, computed, and back. Most of the time is spent packing and unpacking.']) + '</div><div>' +
          list(['<b>Arrow UDF / pandas UDF</b>: thousands of rows per trip in Arrow\'s columnar format. Much cheaper crossings, but the Python worker still does the work outside Photon.',
            'The query profile shows <span class="mono">ArrowEvalPython</span> (or <span class="mono">BatchEvalPython</span>) as the costliest operator when a UDF dominates.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, lanes;
        var DEF = [['Built-in expression', 1.0, 'none'], ['Arrow / pandas UDF', 8.5, 'batch'], ['Pickled Python UDF', 22, 'row']];
        function build() {
          A.reset(); q$(box, '#st').innerHTML = ''; s = svg(1000, 420); q$(box, '#st').appendChild(s);
          lanes = DEF.map(function (d, i) {
            var y = 8 + i * 138;
            boxR(s, 14, y, 330, 104, '⚙️ Executor (JVM · Photon)', i === 0 ? 'p2-ph' : '', '');
            boxR(s, 656, y, 330, 104, '🐍 Python worker', i === 0 ? 'p2-off' : 'p2-py', i === 0 ? 'not needed' : '');
            E(s, 'text', { x: 500, y: y + 22, 'text-anchor': 'middle', 'class': 'p2-lbl' }, d[0]);
            E(s, 'line', { x1: 350, x2: 650, y1: y + 52, y2: y + 52, stroke: '#cfc6b0', 'stroke-dasharray': '5 5' });
            E(s, 'rect', { x: 14, y: y + 112, width: 972, height: 12, rx: 6, fill: '#efe9da' });
            var bar = E(s, 'rect', { x: 14, y: y + 112, width: 0, height: 12, rx: 6, fill: i === 0 ? '#2f8a57' : i === 1 ? '#c99a1b' : '#bf3b2f' });
            var txt = E(s, 'text', { x: 330, y: y + 92, 'class': 'p2-sub', 'text-anchor': 'end' }, '0 rows');
            var trips = E(s, 'text', { x: 970, y: y + 92, 'class': 'p2-sub', 'text-anchor': 'end' }, i === 0 ? '' : '0 round trips');
            var core = E(s, 'g', {}); for (var c = 0; c < 8; c++) E(core, 'rect', { x: 30 + c * 20, y: y + 40, width: 14, height: 30, rx: 3, fill: '#d9d1bd', 'class': 'p2-cell' });
            return { y: y, bar: bar, txt: txt, trips: trips, core: core, d: d, n: 0, done: false };
          });
        }
        q$(box, '#go').onclick = function () {
          build();
          var RUN = 10000, unit = 1000;
          lanes.forEach(function (ln, i) {
            var dur = ln.d[1] * unit;
            A.add(Math.min(RUN, dur), function (k, raw) {
              var f = Math.min(dur, RUN) / dur * raw;
              ln.bar.setAttribute('width', 972 * f);
              ln.txt.textContent = fmt(60e6 * f) + ' rows' + (f >= 1 ? ' ✓' : '');
            }, 0, function () { ln.done = true; if (ln.d[1] * unit > RUN) ln.txt.textContent += ' · still running…'; }, true);
            var cells = ln.core.childNodes;
            if (ln.d[2] === 'none') {
              (function pulse(t) { if (t >= dur) return; A.wait(140, function () { for (var c = 0; c < cells.length; c++) cells[c].setAttribute('fill', (Math.floor(t / 140) + c) % 2 ? '#2f8a57' : '#8fd0a8'); pulse(t + 140); }); })(0);
              A.wait(dur + 50, function () { for (var c = 0; c < cells.length; c++) cells[c].setAttribute('fill', '#2f8a57'); });
              return;
            }
            var batch = ln.d[2] === 'batch', gap = batch ? 900 : 260, tripsN = 0;
            (function send(t) {
              if (t >= Math.min(RUN, dur) - 300) return;
              A.wait(gap, function () {
                var g = E(s, 'g', {});
                if (batch) { E(g, 'rect', { x: -26, y: -14, width: 52, height: 28, rx: 5, fill: '#c99a1b' }); E(g, 'text', { x: 0, y: 4, 'text-anchor': 'middle', fill: '#fff', 'font-size': 10 }, '10k rows'); }
                else E(g, 'circle', { r: 6, fill: '#bf3b2f' });
                at(g, 350, ln.y + 42);
                A.move(g, 650, ln.y + 42, batch ? 650 : 200, 0, function () {
                  at(g, 650, ln.y + 66);
                  A.move(g, 350, ln.y + 66, batch ? 650 : 200, batch ? 250 : 40, function () { g.remove(); tripsN += batch ? 1 : 1; ln.trips.textContent = fmt(tripsN * (batch ? 1 : 5000)) + ' round trips' + (batch ? ' (one per batch)' : ' (one per row, sped up)'); });
                });
                send(t + gap);
              });
            })(0);
          });
        };
        build();
      },
      // ── 7.2 the ladder
      function (el) {
        var box = h(title('The UDF <em>ladder</em>: fastest to slowest', 'Before writing a UDF, check whether a built-in already does it: strings, dates, math, arrays, maps, JSON. Click a rung for its code.') +
          '<div class="p2-ladder">' + RUNGS.map(function (r, i) { return '<button class="p2-rung ' + r[5] + (i === 0 ? ' on' : '') + '" data-i="' + i + '"><span class="p2-rn">' + r[0] + '</span><b>' + r[1] + '</b><small>' + r[2] + '</small><span class="p2-rd">' + r[3] + '</span></button>'; }).join('') + '</div>' +
          '<div id="code" class="mt"></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['+Use rung 1 whenever you can. If you really need Python, use rung 2 (Arrow) or 3 (pandas).', '-Rungs 2 to 4 all leave Photon for that operator. Arrow makes the crossing cheaper; it does not bring Photon back.']) + '</div><div>' +
          list(['<b>Unity Catalog Python UDFs</b> (<span class="mono">CREATE FUNCTION … LANGUAGE PYTHON</span>) are governed and shareable like tables, but they still run Python code: the same cost applies.', 'Serverless env v5 always uses Arrow for Python UDFs; on classic DBR 17.3 it is opt-in.']) + '</div></div>');
        el.appendChild(box);
        function show(i) { box.querySelectorAll('.p2-rung').forEach(function (b) { b.classList.toggle('on', +b.dataset.i === i); }); q$(box, '#code').innerHTML = sql(RUNGS[i][4]); }
        box.querySelectorAll('.p2-rung').forEach(function (b) { b.onclick = function () { show(+b.dataset.i); }; });
        show(0);
      },
      // ── 7.3 what the optimizer cannot see
      function (el) {
        var box = h(title('A UDF is a <em>black box</em> to the optimizer', 'The same filter, written two ways. Spark understands <span class="mono">list_price &gt; 500</span>; it knows nothing about what your Python function does.') +
          '<div class="ctrls">' + seg('m', [['b', 'WHERE list_price > 500'], ['u', 'WHERE is_premium(list_price)  -- Python UDF']], 'b') + '</div>' +
          '<div class="cols" style="grid-template-columns:1fr 1fr;gap:18px"><div><div class="pf-small">physical plan</div><div class="p2-plan" id="plan"></div></div><div><div class="pf-small">files read (40 files, min/max of list_price in each)</div><div class="p2-files" id="files"></div>' + ctrs([['f', 'files read'], ['ph', 'task time in Photon']]) + '</div></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['<b>No pushdown, no skipping</b>: a built-in comparison is pushed into the scan and checked against each file\'s min/max, so most files are skipped. A UDF can only run after every row has been read.']) + '</div><div>' +
          list(['<b>Photon falls back</b> for the UDF operator. Data is converted out of Photon\'s columnar format and back around it, and the operator runs in the JVM plus the Python worker.', 'The optimizer also cannot estimate how many rows a UDF filter keeps, so later join choices get worse.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el);
        function draw(m) {
          var u = m === 'u';
          var nodes = u ? [['ph', 'PhotonGroupingAgg', 'sum(revenue) by category'], ['ph', 'PhotonShuffleExchange', ''], ['jvm', 'Filter', 'pythonUDF0 = true'], ['jvm', 'ArrowEvalPython', '[is_premium(list_price)] → Python worker'], ['conv', 'columnar → rows', 'leaving Photon'], ['ph', 'PhotonScan products', 'no pushed filters: reads all 40 files']]
            : [['ph', 'PhotonGroupingAgg', 'sum(revenue) by category'], ['ph', 'PhotonShuffleExchange', ''], ['ph', 'PhotonFilter', 'list_price > 500'], ['ph', 'PhotonScan products', 'PushedFilters: [list_price > 500] · files skipped by min/max']];
          q$(box, '#plan').innerHTML = nodes.map(function (n, i) { return '<div class="p2-pn ' + n[0] + '" style="animation-delay:' + i * 90 + 'ms"><b>' + n[1] + '</b>' + (n[2] ? '<small>' + n[2] + '</small>' : '') + '</div>'; }).join('<i class="p2-up">↑</i>');
          var r = rng(9), html = '', read = 0;
          for (var i = 0; i < 40; i++) { var lo = Math.floor(r() * 700), hi = lo + 40 + Math.floor(r() * 120), hit = u || hi > 500; if (hit) read++; html += '<i class="' + (hit ? 'rd' : 'sk') + '" title="' + lo + '–' + hi + '"></i>'; }
          q$(box, '#files').innerHTML = html;
          A.reset();
          box.querySelectorAll('#files i').forEach(function (f, i) { f.style.opacity = 0; A.add(200, function (k) { f.style.opacity = k; }, i * 18); });
          setC(box, 'f', read + ' / 40', u ? 'bad' : 'good'); setC(box, 'ph', u ? '≈ 10%' : '≈ 100%', u ? 'bad' : 'good');
        }
        onSeg(box, 'm', draw);
        draw('b');
      },
      // ── 7.4 the driver funnel
      function (el) {
        var box = h(title('The driver <em>funnel</em>', 'The driver is one process: it plans, schedules and collects results. <span class="mono">collect()</span> and <span class="mono">toPandas()</span> pull every row into it, and whatever pandas or scikit-learn code follows runs on one driver core while the executors sit idle.') +
          '<div class="ctrls">' + seg('m', [['c', 'pdf = df.toPandas()'], ['a', 'df.groupBy("category").agg(…).toPandas()']], 'c') + ' &nbsp; rows ' + seg('n', [['1e4', '10 thousand'], ['5e7', '50 million'], ['2e9', '2 billion']], '5e7') + ' <button class="btn acc" id="go">▶ run</button></div>' +
          '<div class="pf-stage" id="st"></div><div class="p2-say">Executors hold the data. The driver has 16 GB.</div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['+Collect only what a person could read: a summary, a few hundred rows. Do the heavy work as DataFrame / SQL so it stays on the executors.',
            '+Need pandas semantics at scale? The pandas API on Spark (<span class="mono">pyspark.pandas</span>), a pandas UDF or <span class="mono">applyInPandas</span> keep the work distributed. Spark-native ML: <span class="mono">pyspark.ml</span>.']) + '</div><div>' +
          list(['-<span class="mono">display()</span> is for exploring. Leave it out of production jobs.', '-Serverless autoscaling cannot help: there is nothing to spread. The profile looks quiet while the clock runs.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s, M = 'c', N = 5e7;
        function build() {
          A.reset(); q$(box, '#st').innerHTML = ''; s = svg(1000, 380); q$(box, '#st').appendChild(s);
          s._ex = [];
          for (var i = 0; i < 4; i++) {
            boxR(s, 14, 8 + i * 92, 360, 82, '⚙️ Executor ' + (i + 1), '', '');
            var ds = []; for (var j = 0; j < 12; j++) ds.push(dot(s, 40 + (j % 12) * 26, 8 + i * 92 + 52, 8, '#2a6fb0'));
            s._ex.push({ dots: ds, idle: E(s, 'text', { x: 362, y: 8 + i * 92 + 20, 'text-anchor': 'end', 'class': 'p2-sub' }, '') });
          }
          boxR(s, 640, 60, 340, 260, '🧠 Driver', 'p2-drv', '16 GB');
          E(s, 'rect', { x: 660, y: 270, width: 300, height: 26, rx: 8, fill: '#efe9da' });
          s._mem = E(s, 'rect', { x: 660, y: 270, width: 0, height: 26, rx: 8, fill: '#6b4fb3' });
          s._memt = E(s, 'text', { x: 810, y: 288, 'text-anchor': 'middle', 'class': 'p2-sub', fill: '#fff' }, '');
          s._msg = E(s, 'text', { x: 810, y: 240, 'text-anchor': 'middle', 'class': 'p2-lbl' }, '');
          E(s, 'path', { d: 'M380 40 L630 150 M380 360 L630 230', stroke: '#cfc6b0', 'stroke-width': 2, 'stroke-dasharray': '6 6', fill: 'none' });
          say(box, 'Executors hold the data. The driver has 16 GB.');
        }
        q$(box, '#go').onclick = function () {
          build();
          var bytes = N * 120, frac = Math.min(1.15, bytes / (16 * 1073741824)), arrived = 0;
          if (M === 'c') {
            s._ex.forEach(function (ex, i) { ex.dots.forEach(function (d, j) { A.move(d, 680 + ((i * 12 + j) % 12) * 24, 100 + Math.floor((i * 12 + j) / 12) * 26, 900, i * 200 + j * 40, function () { arrived++; var f = Math.min(1, frac * arrived / 48); s._mem.setAttribute('width', 300 * f); s._mem.setAttribute('fill', frac > 0.8 && arrived > 40 ? '#bf3b2f' : '#6b4fb3'); s._memt.textContent = gbs(bytes * arrived / 48); }, 40); }); });
            A.wait(200 * 3 + 12 * 40 + 1100, function () {
              s._ex.forEach(function (ex) { ex.idle.textContent = 'idle 💤'; });
              if (frac >= 1) { s._msg.textContent = '💥 out of memory'; s._msg.setAttribute('class', 'p2-lbl p2-boom'); say(box, '<b>' + gbs(bytes) + '</b> does not fit in a 16 GB driver: the driver runs out of memory (or the result is refused by <span class="mono">spark.driver.maxResultSize</span>). Bigger drivers only move the cliff.'); }
              else { s._msg.textContent = '1 core busy · pandas'; say(box, 'All ' + fmt(N) + ' rows (' + gbs(bytes) + ') are now on one machine. The pandas code that follows runs on <b>one core</b>; the 4 executors are idle.' + (frac > 0.5 ? ' And the driver is more than half full.' : '')); }
            });
          } else {
            s._ex.forEach(function (ex, i) {
              ex.dots.forEach(function (d, j) { A.move(d, 40, 8 + i * 92 + 52, 600, j * 30, j ? function () { d.remove(); } : null); });
              A.wait(1100, function () { var d = ex.dots[0]; d._c.setAttribute('fill', '#2f8a57'); d._c.setAttribute('r', 10); A.move(d, 700 + i * 60, 160, 900, i * 120, function () { arrived++; s._mem.setAttribute('width', 3); s._memt.textContent = ''; }, 40); });
            });
            A.wait(2600, function () { s._msg.textContent = '18 rows · a few KB'; say(box, 'The executors aggregate in parallel (each task, then a small shuffle). Only the <b>result</b>, a handful of rows, goes to the driver. Then <span class="mono">toPandas()</span> is perfectly fine.'); });
          }
        };
        onSeg(box, 'm', function (v) { M = v; build(); });
        onSeg(box, 'n', function (v) { N = +v; build(); });
        build();
      },
      // ── 7.5 loops, counts and plan bloat
      function (el) {
        var box = h(title('Python loops that launch <em>one job per item</em>', 'Spark is lazy: transformations build a plan, an action (<span class="mono">count()</span>, <span class="mono">collect()</span>, <span class="mono">write</span>) runs it. A Python loop with an action inside runs the whole plan again on every iteration.') +
          '<div class="slider">items in the loop <input type="range" id="n" min="1" max="3" step="0.05" value="2.56"><b id="nv"></b></div><div class="ctrls"><button class="btn acc" id="go">▶ run both</button></div>' +
          '<div class="cols" style="gap:18px"><div>' + sql('# ✗ one Spark job per date: scan, filter, count… 365 times\nresults = []\nfor d in dates:\n    n = spark.table("sales").filter(F.col("day") == d).count()\n    results.append((d, n))') + '</div><div>' +
          sql('# ✓ one job: the engine does the loop, in parallel\ncounts = spark.table("sales").groupBy("day").count()') + '</div></div>' +
          '<div class="pf-stage mt" id="st"></div>' +
          '<div class="cols mt" style="gap:18px"><div>' + list(['-<b>Repeated <span class="mono">count()</span> checks</b> in a job: each one re-runs the plan up to that point (scans, shuffles). Compute once, write it, read the result.',
            '-<b>Plan bloat</b>: <span class="mono">for c in cols: df = df.withColumn(c, …)</span> adds one projection per call; a long loop makes planning itself slow. Use one <span class="mono">withColumns({…})</span> or one <span class="mono">select</span>.']) + '</div><div>' +
          list(['-<span class="mono">dropDuplicates()</span> with no columns compares and shuffles whole rows. Name the key columns.', 'Check plans with <span class="mono">df.explain()</span>: a tall stack of Projects or an unexpected Exchange is the sign.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s;
        function n() { return Math.round(Math.pow(10, +q$(box, '#n').value)); }
        function draw(run) {
          var N = n(); q$(box, '#nv').textContent = fmt(N);
          var per = 1.2 + 0.8, loop = N * per, one = 6;
          A.reset(); q$(box, '#st').innerHTML = ''; s = svg(1000, 170); q$(box, '#st').appendChild(s);
          E(s, 'text', { x: 10, y: 40, 'class': 'p2-lbl' }, 'loop'); E(s, 'text', { x: 10, y: 110, 'class': 'p2-lbl' }, 'groupBy');
          var scale = 860 / Math.max(loop, one);
          var tl = E(s, 'text', { x: 990, y: 40, 'text-anchor': 'end', 'class': 'p2-sub' }, run ? '' : N + ' jobs · ≈ ' + secs(loop));
          var tg = E(s, 'text', { x: 990, y: 110, 'text-anchor': 'end', 'class': 'p2-sub' }, run ? '' : '1 job · ≈ ' + secs(one));
          E(s, 'text', { x: 120, y: 160, 'class': 'p2-sub' }, 'each loop job: ~1.2 s of planning and scheduling + ~0.8 s scan (illustrative)');
          if (!run) return;
          var shown = Math.min(N, 120), w = loop * scale / shown;
          for (var i = 0; i < shown; i++) (function (i) {
            A.wait(i * (2600 / shown), function () { E(s, 'rect', { x: 120 + i * w, y: 24, width: Math.max(1, w * 0.6), height: 26, rx: 2, fill: '#bf3b2f' }); E(s, 'rect', { x: 120 + i * w + w * 0.6, y: 24, width: Math.max(0.5, w * 0.4), height: 26, fill: '#e8c9c4' }); tl.textContent = fmt(Math.round((i + 1) / shown * N)) + ' jobs'; });
          })(i);
          var gb = E(s, 'rect', { x: 120, y: 94, width: 0, height: 26, rx: 4, fill: '#2f8a57' });
          A.add(Math.max(400, 2600 * one / loop), function (k) { gb.setAttribute('width', one * scale * k); }, 0, function () { tg.textContent = '1 job · ≈ ' + secs(one); }, true);
          A.wait(2700, function () { tl.textContent = fmt(N) + ' jobs · ≈ ' + secs(loop); });
        }
        q$(box, '#n').oninput = function () { draw(false); };
        q$(box, '#go').onclick = function () { draw(true); };
        draw(false);
      },
      quizStep('Quick check', [
        { id: 'p2-udf1', q: 'A Python UDF computes a label from two columns. On serverless it already uses Arrow. Why is a built-in expression still about 10× cheaper in task time?',
          options: ['Arrow is disabled on serverless', 'The UDF operator leaves Photon: rows still go to a Python worker and back, even if in batches; the built-in runs inside Photon', 'Built-ins skip rows', 'UDFs run on the driver'],
          correct: 1, why: 'Arrow makes the crossing cheaper, not free, and the Python operator is not Photon. A built-in stays in the vectorized C++ engine end to end.' },
        { id: 'p2-udf2', q: 'A job ends with <span class="mono">pdf = spark.table("events").toPandas()</span> on a 3 billion row table, then pandas code. The cluster has 20 workers. What happens?',
          options: ['The 20 workers run the pandas code in parallel', 'All rows are pulled into the single driver process: likely out of memory, and if not, pandas runs on one core while the workers idle', 'Spark samples the table automatically', 'Serverless autoscaling adds more drivers'],
          correct: 1, why: 'toPandas() materializes everything on the driver. Aggregate or filter with DataFrame / SQL first, and collect only a small result; or use pandas API on Spark / pandas UDFs to stay distributed.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 8 · Photon and serverless
  SC.push({
    id: 'photon', icon: '⚡', title: 'Photon and serverless', sub: 'Column batches through a vectorized C++ engine, what falls back, and what a job needs to run serverless.',
    thumb: '<div class="p2-th"><svg viewBox="0 0 220 110"><g>' + [0, 1, 2, 3, 4, 5].map(function (i) { return '<rect x="' + (30 + i * 0) + '" y="' + (10 + i * 15) + '" width="40" height="12" rx="3" fill="#d1682e" opacity="' + (0.5 + i * 0.08) + '"/>'; }).join('') + '</g>' +
      '<path d="M80 55 L140 55" stroke="#2c2a26" stroke-width="2.5"/><path d="M134 49 L142 55 L134 61" fill="none" stroke="#2c2a26" stroke-width="2.5"/><text x="170" y="66" text-anchor="middle" font-size="34">⚡</text></svg></div>',
    steps: [
      // ── 8.1 row at a time vs vectorized
      function (el) {
        var box = h(title('Row at a time vs <em>column batches</em>', 'Photon is a vectorized engine written in C++, under the same Spark APIs and optimizer. Instead of pushing one row through the operators, it pushes a <b>batch</b> of values, column by column, and runs tight loops the CPU can do several at once (SIMD).') +
          '<div class="ctrls"><button class="btn acc" id="go">▶ run</button><span class="pf-small">filter: <span class="mono">price &gt; 100</span>, then <span class="mono">sum(price)</span></span></div>' +
          '<div class="pf-stage" id="st"></div>' + ctrs([['r', 'rows through · row engine'], ['p', 'rows through · Photon', 'good']]) +
          '<div class="cols mt" style="gap:18px"><div>' + list(['Simplified on purpose. Spark\'s JVM engine is not naive: whole-stage code generation fuses operators into one loop. But it still works row by row on the JVM.',
            'Photon keeps data in columns, processes a batch per call, and uses SIMD instructions: one instruction compares several values at once (we draw 8 lanes).']) + '</div><div>' +
          list(['Default on serverless (cannot be turned off) and on SQL warehouses; opt in per cluster on classic.', 'Nothing to change in your code: the same DataFrame and SQL.']) + '</div></div>');
        el.appendChild(box);
        var A = Anim(el), s;
        var OPS = [['Scan', 130], ['Filter', 380], ['Aggregate', 630]];
        function build() {
          A.reset(); q$(box, '#st').innerHTML = ''; s = svg(1000, 360); q$(box, '#st').appendChild(s);
          [['row engine (JVM)', 20], ['Photon (C++ · columnar)', 190]].forEach(function (ln, li) {
            E(s, 'text', { x: 12, y: ln[1] + 14, 'class': 'p2-lbl' }, ln[0]);
            OPS.forEach(function (o) { E(s, 'rect', { x: o[1], y: ln[1] + 26, width: 170, height: 120, rx: 14, 'class': 'p2-box ' + (li ? 'p2-ph' : '') }); E(s, 'text', { x: o[1] + 85, y: ln[1] + 46, 'text-anchor': 'middle', 'class': 'p2-sub' }, o[0]); });
            E(s, 'rect', { x: 860, y: ln[1] + 26, width: 120, height: 120, rx: 14, 'class': 'p2-box p2-red' });
            E(s, 'text', { x: 920, y: ln[1] + 46, 'text-anchor': 'middle', 'class': 'p2-sub' }, 'sum');
          });
          s._sumR = E(s, 'text', { x: 920, y: 100, 'text-anchor': 'middle', 'class': 'p2-lbl' }, '0');
          s._sumP = E(s, 'text', { x: 920, y: 270, 'text-anchor': 'middle', 'class': 'p2-lbl' }, '0');
          setC(box, 'r', '0'); setC(box, 'p', '0', 'good');
        }
        q$(box, '#go').onclick = function () {
          build();
          var r = rng(21), RUN = 9000, rowN = 0, batN = 0, sumR = 0, sumP = 0;
          (function rowLoop(t) {
            if (t > RUN) return;
            var v = 20 + Math.floor(r() * 180), g = chip(s, String(v), '#fff', 46, 100, 106); g._t.setAttribute('fill', '#2c2a26');
            A.move(g, 215, 106, 350, 0, function () {
              A.move(g, 465, 106, 350, 60, function () {
                if (v <= 100) { paint(g, '#d9d1bd', '#8f897c'); A.add(250, function (k) { g.setAttribute('opacity', 1 - k); }, 0, function () { g.remove(); }); rowN++; setC(box, 'r', fmt(rowN)); return; }
                A.move(g, 715, 106, 350, 60, function () { A.move(g, 920, 130, 300, 40, function () { g.remove(); sumR += v; rowN++; s._sumR.textContent = fmt(sumR); setC(box, 'r', fmt(rowN)); }); });
              });
            });
            A.wait(900, function () { rowLoop(t + 900); });
          })(0);
          (function batchLoop(t) {
            if (t > RUN) return;
            var vals = [], g = E(s, 'g', {}), cells = [];
            for (var i = 0; i < 8; i++) { vals.push(20 + Math.floor(r() * 180)); var c = E(g, 'rect', { x: -22, y: -56 + i * 14, width: 44, height: 12, rx: 2, fill: '#d1682e' }); E(g, 'text', { x: 0, y: -46 + i * 14, 'text-anchor': 'middle', 'font-size': 9.5, fill: '#fff' }, vals[i]); cells.push(c); }
            at(g, 100, 276);
            A.move(g, 215, 276, 450, 0, function () {
              A.move(g, 465, 276, 450, 60, function () {
                cells.forEach(function (c) { c.setAttribute('fill', '#ffe08a'); });
                A.wait(260, function () {
                  var keep = 0;
                  cells.forEach(function (c, i) { if (vals[i] > 100) { c.setAttribute('fill', '#2f8a57'); keep += vals[i]; } else c.setAttribute('fill', '#cfc6b0'); });
                  A.move(g, 715, 276, 450, 260, function () {
                    A.move(g, 920, 290, 350, 60, function () { g.remove(); sumP += keep; batN += 4096; s._sumP.textContent = fmt(sumP); setC(box, 'p', fmt(batN) + ' (8 drawn per batch)', 'good'); });
                  });
                });
              });
            });
            A.wait(1300, function () { batchLoop(t + 1300); });
          })(0);
        };
        build();
      },
      // ── 8.2 coverage
      function (el) {
        var box = h(title('What runs in Photon, what <em>falls back</em>', 'Add things to the query and watch the plan and the share of task time in Photon.') +
          '<div class="p2-toggles"><label class="toggle"><input type="checkbox" data-x="py"><span class="sw"></span> a Python UDF (any kind: pickled, Arrow, pandas)</label><label class="toggle"><input type="checkbox" data-x="sc"><span class="sw"></span> a Scala / Java UDF</label>' +
          '<label class="toggle"><input type="checkbox" data-x="rdd"><span class="sw"></span> a step written with the RDD API (classic only)</label></div>' +
          '<div class="cols" style="grid-template-columns:1fr 1fr;gap:18px"><div><div class="p2-plan" id="plan"></div></div><div><div class="p2-gauge"><svg viewBox="0 0 220 130"><path d="M20 115 A90 90 0 0 1 200 115" fill="none" stroke="#efe9da" stroke-width="22"/><path id="arc" d="M20 115 A90 90 0 0 1 200 115" fill="none" stroke="#d1682e" stroke-width="22" stroke-dasharray="283" stroke-dashoffset="0"/><text x="110" y="108" text-anchor="middle" id="gv" class="p2-gv">100%</text></svg><div class="pf-small">task time in Photon (illustrative)</div></div><div id="ins"></div>' +
          list(['<b>In Photon</b>: scans and writes (including Delta MERGE, UPDATE, DELETE), filters, projections, joins, aggregations, and the shuffle itself (Photon vectorized shuffle).', '<b>Falls back</b>: Python UDFs, Scala and Java UDFs, RDD code, and some less common operators. Only that part of the plan leaves Photon.',
            '<b>How to check</b>: query profile → <b>% of task time in Photon</b>; each operator is labelled with its engine; the <b>COVERAGE_PHOTON</b> insight fires when part of a query left Photon. On classic all-purpose clusters use the Spark UI.']) + '</div></div>');
        el.appendChild(box);
        var X = {};
        function draw() {
          var nodes = [['ph', 'PhotonWriteStage · Delta'], ['ph', 'PhotonGroupingAgg']], pct2 = 97;
          if (X.rdd) { nodes.push(['jvm', 'RDD map (Scala / Python lambdas)']); nodes.push(['conv', 'rows ↔ columnar conversion']); pct2 -= 45; }
          nodes.push(['ph', 'PhotonShuffledHashJoin']);
          if (X.sc) { nodes.push(['jvm', 'Project · scalaUDF(…)']); pct2 -= 20; }
          if (X.py) { nodes.push(['jvm', 'ArrowEvalPython · Python worker']); nodes.push(['conv', 'columnar → rows']); pct2 -= 50; }
          nodes.push(['ph', 'PhotonFilter']); nodes.push(['ph', 'PhotonScan · Delta']);
          pct2 = Math.max(6, pct2);
          q$(box, '#plan').innerHTML = nodes.map(function (n) { return '<div class="p2-pn ' + n[0] + '"><b>' + n[1] + '</b><small>' + (n[0] === 'ph' ? 'Photon' : n[0] === 'jvm' ? 'JVM / Python, not Photon' : '') + '</small></div>'; }).join('<i class="p2-up">↑</i>');
          q$(box, '#arc').setAttribute('stroke-dashoffset', 283 * (1 - pct2 / 100));
          q$(box, '#arc').setAttribute('stroke', pct2 > 80 ? '#2f8a57' : pct2 > 40 ? '#c99a1b' : '#bf3b2f');
          q$(box, '#gv').textContent = pct2 + '%';
          q$(box, '#ins').innerHTML = pct2 < 90 ? '<div class="banner warn mt">⚠️ <b>COVERAGE_PHOTON</b>: part of this query did not run in Photon.</div>' : '<div class="banner ok mt">✓ The whole plan runs in Photon.</div>';
        }
        box.querySelectorAll('[data-x]').forEach(function (c) { c.onchange = function () { X[c.dataset.x] = c.checked; draw(); }; });
        draw();
      },
      // ── 8.3 serverless
      function (el) {
        var CHK = [
          ['rdd', 'Uses <span class="mono">sparkContext</span>, the RDD API or <span class="mono">_jvm</span>', 'fix', 'Serverless runs on Spark Connect: rewrite with DataFrame / SQL.'],
          ['mnt', 'Reads DBFS mounts, raw DBFS paths or <span class="mono">hive_metastore</span> tables', 'fix', 'Serverless reads and writes through Unity Catalog only: migrate to catalog.schema.table.'],
          ['ded', 'Depends on dedicated (single-user) access mode', 'fix', 'Serverless is Standard access mode, isolated by Lakeguard.'],
          ['scala', 'Scala or R notebook', 'classic', 'Not supported on serverless notebooks today.'],
          ['gpu', 'Needs GPUs', 'classic', 'Serverless does not expose GPU instances here.'],
          ['apt', 'Init script with OS packages (apt)', 'classic', 'OS-level setup still needs classic.'],
          ['pip', 'Init script that only pip-installs Python packages', 'ok', 'Use a serverless environment / Workspace Base Environment instead.'],
          ['knobs', 'Hand-tuned executor memory, cores, shuffle partitions', 'ok', 'Not needed: serverless owns resources; AQE and Photon do the tuning.'],
          ['net', 'Private networking with strict egress control', 'classic', 'One of the documented classic exceptions; check current serverless networking options.']
        ];
        var box = h(title('Can this job run on <em>serverless</em>?', 'Serverless is the default for jobs, notebooks, SQL warehouses and declarative pipelines: no node types, starts in seconds, billed per second of work. Tick what your job does.') +
          '<div class="cols" style="grid-template-columns:1.2fr 1fr;gap:18px"><div class="p2-check">' + CHK.map(function (c) { return '<label><input type="checkbox" data-k="' + c[0] + '"> ' + c[1] + '<small data-n="' + c[0] + '"></small></label>'; }).join('') + '</div>' +
          '<div><div class="p2-gates"><div><b>1</b> Standard access mode</div><div><b>2</b> Unity Catalog only</div><div><b>3</b> Spark Connect compatible code</div></div><div class="verdict" id="vd"></div>' +
          '<h4 class="p2-h4">Performance modes (serverless jobs and pipelines)</h4><div class="p2-modes"><div><b>⚡ Performance optimized</b><small>warm, starts fast, scales aggressively. Default; the only mode for notebooks.</small></div><div><b>🐢 Standard</b><small>slower start, conservative scaling, lower bill. Good for nightly batch.</small></div></div></div></div>');
        el.appendChild(box);
        function draw() {
          var fix = [], cls = [];
          CHK.forEach(function (c) {
            var on = q$(box, '[data-k="' + c[0] + '"]').checked, n = q$(box, '[data-n="' + c[0] + '"]');
            n.innerHTML = on ? ' → ' + c[3] : ''; n.className = on ? 'p2-' + c[2] : '';
            if (on && c[2] === 'fix') fix.push(c[0]); if (on && c[2] === 'classic') cls.push(c[0]);
          });
          var vd = q$(box, '#vd');
          vd.className = 'verdict ' + (cls.length ? 'bad' : fix.length ? 'warn' : 'good');
          vd.innerHTML = cls.length ? '🖥️ Stays on <b>classic</b> compute for now (a documented exception).' : fix.length ? '🔧 Can move to serverless after fixing ' + fix.length + ' gate' + (fix.length > 1 ? 's' : '') + '.' : '☁️ Ready for <b>serverless</b>.';
        }
        box.querySelectorAll('[data-k]').forEach(function (c) { c.onchange = draw; });
        draw();
      },
      quizStep('Quick check', [
        { id: 'p2-photon1', q: 'The query profile says 35% of task time was in Photon, and the costliest operator is <span class="mono">ArrowEvalPython</span>. What is the best first move?',
          options: ['Switch Photon off', 'Replace the Python UDF with built-in functions (or a SQL UDF) if possible, so the operator runs in Photon', 'Add more workers', 'Increase the shuffle partitions'],
          correct: 1, why: 'The UDF operator is where the query leaves Photon and spends its time. A built-in expression brings it back into the vectorized engine.' },
        { id: 'p2-photon2', q: 'Which of these blocks a job from running on serverless until the code is changed?',
          options: ['It uses hand-tuned shuffle partitions', 'It calls <span class="mono">sc.parallelize</span> and RDD transformations', 'It pip-installs a Python package', 'It is a scheduled nightly job'],
          correct: 1, why: 'Serverless uses Spark Connect, which has no sparkContext or RDD API. Rewrite with DataFrame / SQL. Python packages go into the serverless environment; tuning knobs are simply not needed.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 9 · recap
  var CHECK = [
    ['📏', 'Measure first', 'Open the query profile. Compare total task time, not only wall time. Find the costliest operator before changing anything.', [['profile', 'query profile'], ['cost', 'cost']]],
    ['📖', 'Read less', 'Healthy file sizes, fresh statistics, liquid clustering on the filter columns, caching where it pays.', [['layout', 'files'], ['stats', 'statistics'], ['clustering', 'clustering'], ['caching', 'caching']]],
    ['🚚', 'Move less', 'Filter and project before the shuffle. Broadcast the small side. Right-size partitions. Never shuffle twice.', [['shuffle', 'shuffle'], ['bhj', 'broadcast'], ['smj', 'sort-merge'], ['joins', 'strategies']]],
    ['⚖️', 'Spread evenly', 'One straggler? Check hot and NULL keys, let AQE split, salt last. Spill or exploding rows? Shrink before you join.', [['skew', 'skew'], ['spill', 'spill & explosion']]],
    ['⚡', 'Compute faster', 'Built-ins instead of Python UDFs, keep work on the executors, stay in Photon, prefer serverless.', [['udf', 'UDFs & driver'], ['photon', 'Photon']]],
    ['💰', 'Check the cost', 'Did the change lower DBUs per run? Tag it, compare it, keep it.', [['cost', 'cost']]]
  ];
  var SYMPTOMS = [
    ['A huge Exchange feeds a join with a small table', 'bhj', 'The small side is probably over the broadcast threshold or its estimate is wrong. Check stats, or hint BROADCAST.'],
    ['Sort nodes and Exchanges on both sides of every join', 'smj', 'Sort-merge joins. Fine for big ⋈ big; check whether a side could be broadcast after filtering.'],
    ['Max task time ≫ median, DATA_SKEW', 'skew', 'A hot key. Check NULL / junk keys and whether AQE split the partition.'],
    ['Spilled bytes > 0, DATA_SPILL', 'spill', 'A task outgrew its memory: less data per task, fix skew or explosion upstream.'],
    ['Rows jump at a join, EXPLODING_JOIN', 'spill', 'Duplicate keys or a missing join column. Dedupe or pre-aggregate first.'],
    ['ArrowEvalPython / BatchEvalPython dominates, low % Photon', 'udf', 'A Python UDF. Replace it with built-ins where you can.'],
    ['Executors idle, one driver thread busy, a quiet profile', 'udf', 'collect(), toPandas() or a Python loop of jobs.'],
    ['A filter on the clustering column still reads every file', 'stats', 'Data skipping is not working: stats, layout, or the filter is hidden in a function.'],
    ['BroadcastNestedLoopJoin or CartesianProduct in the plan', 'joins', 'No equality in the join condition. Add a key, or use a RANGE_JOIN hint for intervals.']
  ];
  SC.push({
    id: 'recap', icon: '🏁', title: 'The checklist', sub: 'Measure, read less, move less, spread evenly, compute faster, check the cost.',
    thumb: '<div class="p2-th p2-thl">' + CHECK.map(function (c) { return '<span>' + c[0] + ' ' + c[1] + '</span>'; }).join('') + '</div>',
    steps: [
      function (el, api) {
        var KEY = 'perfsb-checklist', done = {};
        try { done = JSON.parse(localStorage.getItem(KEY) || '{}') || {}; } catch (e) { done = {}; }
        var box = h(title('The <em>method</em>', 'Work through it in this order: the cheap, automatic wins first, code changes last. Tick what you have checked on your own query; the buttons open the frame that explains it.') +
          '<div class="p2-recap">' + CHECK.map(function (c, i) {
            return '<div class="p2-ri" data-i="' + i + '"><label class="p2-rc"><input type="checkbox" data-i="' + i + '"' + (done[i] ? ' checked' : '') + '><span class="p2-rnum">' + (i + 1) + '</span></label><div class="p2-rt2"><b>' + c[0] + ' ' + c[1] + '</b><p>' + c[2] + '</p><div class="p2-rlinks">' +
              c[3].map(function (l) { return '<button class="btn" data-go="' + l[0] + '">' + l[1] + ' ↗</button>'; }).join('') + '</div></div></div>';
          }).join('') + '</div><div class="verdict" id="vd"></div>');
        el.appendChild(box);
        function upd() {
          var n = 0; box.querySelectorAll('.p2-ri').forEach(function (r) { var on = !!done[r.dataset.i]; r.classList.toggle('done', on); if (on) n++; });
          var vd = q$(box, '#vd'); vd.className = 'verdict ' + (n === CHECK.length ? 'good' : n ? 'warn' : '');
          vd.innerHTML = n === CHECK.length ? '🏁 All six checked. Measure again: the next bottleneck is now the costliest operator.' : n + ' of ' + CHECK.length + ' checked.';
        }
        box.querySelectorAll('input[type=checkbox]').forEach(function (c) { c.onchange = function () { done[c.dataset.i] = c.checked; try { localStorage.setItem(KEY, JSON.stringify(done)); } catch (e) { } upd(); }; });
        box.querySelectorAll('[data-go]').forEach(function (b) { b.onclick = function () { api.openScene(b.dataset.go); }; });
        upd();
      },
      function (el, api) {
        var box = h(title('Symptom → <em>frame</em>', 'You opened a query profile and something looks off. Click the symptom.') +
          '<div class="cols" style="grid-template-columns:1.1fr 1fr;gap:18px"><div class="p2-sym">' + SYMPTOMS.map(function (s, i) { return '<button data-i="' + i + '">' + s[0] + '</button>'; }).join('') + '</div><div id="ans"><div class="pf-small">Pick a symptom on the left.</div></div></div>');
        el.appendChild(box);
        box.querySelectorAll('.p2-sym button').forEach(function (b) {
          b.onclick = function () {
            box.querySelectorAll('.p2-sym button').forEach(function (x) { x.classList.toggle('on', x === b); });
            var s = SYMPTOMS[+b.dataset.i], sc = SC.filter(function (x) { return x.id === s[1]; })[0] || (window.PERF_SCENES || []).filter(function (x) { return x.id === s[1]; })[0];
            q$(box, '#ans').innerHTML = '<div class="p2-pick good"><small>look at</small><b>' + (sc ? sc.icon + ' ' + sc.title : s[1]) + '</b><div>' + s[2] + '</div><button class="btn acc mt" id="og">open that frame ↗</button></div>';
            q$(box, '#og').onclick = function () { api.openScene(s[1]); };
          };
        });
        el.appendChild(api.quiz({ id: 'p2-recap', q: 'A nightly job got slower. What is the right first step?',
          options: ['Double the cluster size', 'Rewrite the slowest-looking code in Scala', 'Open the query profile of the slow run, find the costliest operator and the insight, then pick the matching fix', 'Set spark.sql.shuffle.partitions to 2000'],
          correct: 2, why: 'Measure first. The profile tells you whether it is reading too much, moving too much, skew, spill, a UDF or the driver, and each has a different, usually cheap, fix.' }));
      }
    ]
  });
})();
