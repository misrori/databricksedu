/* Streaming storyboard, part 2: the watermark, output modes batch by batch, which mode for which query,
   streaming joins, monitoring, and the stream lab frame. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc;
  var E = window.StreamEngine, fmt = E.fmt, X0 = window.SSB, code = X0.code, seg = X0.seg, onSeg = X0.onSeg, wtbl = X0.wtbl, tryLab = X0.tryLab;
  var SC = window.STREAM_SCENES;
  var TUMB = { type: 'tumbling', size: 10 };

  // an event-time axis with the windows of one batch, the watermark, and the rows of this batch
  function wmSvg(rec, o) {
    o = o || {};
    var W = 900, x0 = 20, x1 = W - 20, T0 = -10, T1 = 45, X = function (t) { return x0 + (t - T0) / (T1 - T0) * (x1 - x0); };
    var g = '';
    for (var t = -10; t <= 40; t += 10) g += '<line class="tick" x1="' + X(t) + '" y1="26" x2="' + X(t) + '" y2="160"/><text class="tk" x="' + X(t) + '" y="18" text-anchor="middle">' + fmt(t) + '</text>';
    var wm = o.which === 'after' ? rec.wmAfter : rec.wmBefore;
    if (wm > E.NEG / 2) {
      g += '<rect class="wmz" x="' + x0 + '" y="26" width="' + Math.max(0, X(wm) - x0) + '" height="134"/>';
      g += '<line class="wm" x1="' + X(wm) + '" y1="22" x2="' + X(wm) + '" y2="166"/><text class="wmt" x="' + (X(wm) + 6) + '" y="158">watermark ' + fmt(wm) + '</text>';
    }
    (o.allWins || []).forEach(function (w) {
      var st = rec.state.filter(function (s) { return s.start === w.start; })[0], gone = !st && rec.evicted.filter(function (s) { return s.start === w.start; }).length;
      var cls = st ? (w.end <= wm ? 'final' : '') : gone ? 'final' : 'gone';
      var cnt = st ? st.count : gone ? rec.evicted.filter(function (s) { return s.start === w.start; })[0].count : (w.count || '');
      g += '<rect class="wb ' + cls + '" x="' + (X(w.start) + 2) + '" y="86" width="' + (X(w.end) - X(w.start) - 4) + '" height="44"/>';
      g += '<text class="wc" x="' + X(w.start + 5) + '" y="111" text-anchor="middle">' + (cnt === '' ? '' : cnt) + '</text><text class="wt" x="' + X(w.start + 5) + '" y="125" text-anchor="middle">' + (st ? 'open, in state' : gone ? '✅ final, state removed' : w.end <= wm ? "✅ final (earlier)" : "no rows yet") + '</text>';
    });
    g += '<line class="ax" x1="' + x0 + '" y1="60" x2="' + x1 + '" y2="60"/>';
    (o.past || []).forEach(function (e) { g += '<circle class="ev ghost" cx="' + X(e.et) + '" cy="60" r="6"/>'; });
    rec.rows.forEach(function (v) { g += '<circle class="ev ' + (!v.ok ? 'dr' : v.e.at - v.e.et >= 10 ? 'late' : '') + '" cx="' + X(v.e.et) + '" cy="60" r="9"/><text class="evl" x="' + X(v.e.et) + '" y="44" text-anchor="middle">' + fmt(v.e.et) + '</text>'; });
    if (rec.maxEt > E.NEG / 2) g += '<text class="tk" x="' + X(rec.maxEt) + '" y="78" text-anchor="middle">▲ max</text>';
    return '<svg class="tl" viewBox="0 0 ' + W + ' 172">' + g + '</svg>';
  }
  function rowChips(rec) {
    return rec.rows.map(function (v) {
      var late = v.e.at - v.e.et >= 10;
      return '<span class="evc ' + (!v.ok ? 'dr' : late ? 'late' : '') + ' new">' + fmt(v.e.et) + ' <small>' + (!v.ok ? 'dropped: window closed' : late ? (v.e.at - v.e.et) + ' min late, still counted' : 'on time') + '</small></span>';
    }).join('');
  }
  var ALLW = [0, 10, 20, 30].map(function (s) { return { start: s, end: s + 10 }; });

  // ════════════════════════════════════════════════════════════════ 7 ── the watermark
  SC.push({
    id: 'watermark', icon: '💧', title: 'The watermark closes windows', sub: 'Watermark = the latest event time seen minus the delay you allow. Step through five batches and watch windows close.',
    thumb: '<div class="th-axis"><b style="left:10px;width:60px;background:#e7f6ec"></b><b style="left:76px;width:60px"></b><b style="left:142px;width:60px"></b><s style="left:95px"></s><i style="left:40px" class="d"></i><i style="left:110px"></i><i style="left:160px" class="l"></i></div>',
    steps: [
      function (el) {
        var box = h(title('Five batches, <em>one moving line</em>', '10-minute tumbling windows on event_time. Blue: on time. Yellow: late but counted. Red: too late, dropped.') +
          '<div class="ctl"><label class="l">withWatermark delay</label>' + seg('dl', [[5, '5 min'], [10, '10 min'], [20, '20 min']], 10) +
          '<span class="bsel" id="wbs"></span></div><div class="row" id="wkv"></div><div id="wsvg"></div><div class="row" id="wrows"></div><div class="verdict" id="wv"></div>');
        el.appendChild(box);
        var dl = 10, b = 0;
        function draw() {
          var r = E.simulate({ events: E.SCRIPT, win: TUMB, delay: dl, mode: 'append' }), rec = r[b];
          box.querySelector('#wbs').innerHTML = r.map(function (x, i) { return '<button data-b="' + i + '" class="' + (i === b ? 'on' : i < b ? 'past' : '') + '">batch ' + (i + 1) + '</button>'; }).join('');
          box.querySelectorAll('#wbs button').forEach(function (n) { n.onclick = function () { b = +n.dataset.b; draw(); }; });
          box.querySelector('#wkv').innerHTML = '<span class="kv wm">watermark used in this batch <b>' + fmt(rec.wmBefore) + '</b></span><span class="kv">max event time after the batch <b>' + fmt(rec.maxEt) + '</b></span><span class="kv wm">new watermark = ' + fmt(rec.maxEt) + ' − ' + dl + ' min <b>' + fmt(rec.wmAfter) + '</b></span>';
          var past = E.SCRIPT.filter(function (e) { return e.b < b; });
          box.querySelector('#wsvg').innerHTML = wmSvg(rec, { allWins: ALLW, past: past });
          box.querySelector('#wrows').innerHTML = '<span class="note" style="font-size:20px">arriving now:</span> ' + rowChips(rec);
          var msg = [];
          rec.rows.forEach(function (v) { if (!v.ok) msg.push('<b>' + fmt(v.e.et) + '</b> belongs to ' + E.wlabel(v.lost[0]) + ', which ended before the watermark ' + fmt(rec.wmBefore) + ': it is <b>dropped</b>.'); });
          rec.evicted.forEach(function (w) { msg.push('Window <b>' + E.wlabel(w) + '</b> ends at or before the watermark ' + fmt(rec.wmBefore) + ': it is <b>final</b>. Its state is deleted (and in append mode it is written now).'); });
          if (!msg.length) msg.push(b === 0 ? 'First batch: no watermark yet, every row is accepted. After the batch the watermark becomes ' + fmt(rec.wmAfter) + '.' : 'No window ends before the watermark ' + fmt(rec.wmBefore) + ' yet, so all windows stay open in state and late rows for them are still counted.');
          msg.push('<span class="small">The watermark is computed at the <b>end</b> of a batch and used from the next one.</span>');
          var v = box.querySelector('#wv'); v.className = 'verdict ' + (rec.rows.some(function (x) { return !x.ok; }) ? 'bad' : rec.evicted.length ? 'good' : ''); v.innerHTML = msg.join('<br>');
        }
        onSeg(box, 'dl', function (v) { dl = +v; draw(); });
        draw();
      },
      function (el) {
        el.appendChild(h(title('The delay is a <em>trade-off</em>') + '<div class="cols"><div>' +
          code('from pyspark.sql import functions as F\n\n(orders\n   .withWatermark("event_time", "10 minutes")\n   .groupBy(F.window("event_time", "10 minutes"))\n   .count())', 'py') +
          '<table class="dt2 mini mt"><tr><th>delay</th><th>late rows kept</th><th>state</th><th>final result after</th></tr><tr><td>5 min</td><td>fewer</td><td>small</td><td>sooner</td></tr><tr><td>20 min</td><td>more</td><td>bigger</td><td>later</td></tr></table></div><div>' +
          list(['The watermark only moves <b>forward</b>. A late row never pulls it back.', 'It is driven by event times in the data, not by the wall clock. No new data: the watermark does not move and windows stay open.', '-A row is dropped when its window has already closed. With a 10-minute delay, rows up to 10 minutes late are guaranteed to count; later ones may or may not.', '+Pick the delay from how late your data really is (a percentile of arrival − event time).']) + '</div></div>' + tryLab('Change the delay in the stream lab', { delay: 20 })));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'watermark', q: 'Delay 10 minutes. The latest event time seen so far is 10:31. In the next batch, a row with event time 10:06 arrives (10-minute tumbling windows). What happens?',
          options: ['It is counted in 10:00–10:10', 'It is dropped: the watermark is 10:21, so window 10:00–10:10 is already closed', 'It is counted in the window of its arrival', 'The query fails'], correct: 1,
          why: 'Watermark = 10:31 − 10 min = 10:21. Window 10:00–10:10 ended before 10:21, so it was finalized and its state deleted. The late row has nowhere to go and is dropped.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 8 ── output modes
  var MODES = [['append', '➕ append', 'Write a window <b>once</b>, when it is final. Needs a watermark.'],
    ['update', '✏️ update', 'Write only the windows that <b>changed</b> in this batch.'],
    ['complete', '📋 complete', 'Write the <b>whole result</b> every batch. Keeps all state forever.']];
  SC.push({
    id: 'modes', icon: '📤', title: 'Output modes, batch by batch', sub: 'Orders arrive batch by batch. Revenue per store and window: what does the sink table look like in append, update and complete mode?',
    thumb: '<div class="th-modes"><span><b>append</b>once</span><span><b>update</b>changes</span><span><b>complete</b>all</span></div>',
    steps: [
      function (el) {
        var box = h(title('New orders in, <em>three result tables</em> out') +
          '<div class="ctl"><span class="bsel" id="obs"></span><label class="toggle"><input type="checkbox" id="owm" checked><span class="sw"></span> with watermark (10 min)</label><label class="toggle"><input type="checkbox" id="otlon"><span class="sw"></span> 📈 show the timeline</label></div>' +
          '<div class="omtop"><div><div class="lbl2">📥 input: orders <small>(the stream, all rows so far)</small></div><table class="dt2 mini oin" id="oin"></table><div class="small" id="ofn"></div></div>' +
          '<div><div id="okv" class="row" style="gap:6px"></div><div id="ocode" class="ocode"></div><div class="verdict" id="ov" style="margin-top:6px;font-size:15.5px"></div></div></div>' +
          '<div id="otl" class="mt"></div><div id="ores" class="ores"></div><div class="grid3" id="ocols"></div>');
        el.appendChild(box);
        var b = 0;
        var NOTE = [
          '<b>Batch 1.</b> Two orders, two groups: Budapest and Vienna in window 10:00–10:10. <b>update</b> and <b>complete</b> write both rows at once. <b>append</b> writes nothing: these windows could still change.',
          '<b>Batch 2.</b> A Vienna order from 10:04 arrives 12 minutes late, but its window is still open: Vienna 10:00 goes from 1 to 2 orders. Budapest opens 10:10–10:20. <b>update</b> writes only the 2 rows that changed; <b>complete</b> rewrites all 3.',
          '<b>Batch 3.</b> Budapest 10:09 is late too, still counted (watermark 10:05 is before the window end 10:10). <b>update</b>: 2 changed rows. <b>append</b>: still nothing final.',
          '<b>Batch 4.</b> The watermark 10:13 has passed 10:10: both 10:00–10:10 windows are <b>final</b>. <b>append</b> writes them now, once, and Spark deletes their state. The Vienna 10:06 order (€60) is too late and dropped… except in <b>complete</b> mode, which ignores the watermark: there Vienna 10:00 = 3 orders, €100.',
          '<b>Batch 5.</b> Watermark 10:21 closes Budapest 10:10–10:20: <b>append</b> adds it. <b>update</b> writes the one new row. <b>complete</b> rewrites all 7 rows, as in every batch.'
        ];
        var NAMES = { a: 1001, b: 1002, c: 1003, d: 1004, e: 1005, f: 1006, g: 1007, h: 1008, i: 1009, j: 1010, k: 1011 };
        var MODE3 = [['append', '➕ append', 'Writes a group <b>once</b>, when its window is final.'], ['update', '✏️ update', 'Writes only the groups that <b>changed</b> in this batch.'], ['complete', '📋 complete', 'Rewrites the <b>whole result</b> every batch.']];
        var k2 = function (w) { return w.start + '|' + w.key; };
        var HOW = {
          append: ['.outputMode("append")\n.toTable("revenue")', 'The Delta sink <b>appends</b> the output rows. A row is never changed later.'],
          update: ['.outputMode("update")\n.foreachBatch(upsert)   # MERGE', 'The Delta sink cannot update rows. <span class="mono">foreachBatch</span> hands you the output as a normal DataFrame; a <b>MERGE</b> on (window, store) updates or inserts.'],
          complete: ['.outputMode("complete")\n.toTable("revenue")', 'The Delta sink <b>overwrites</b> the whole table with the output, every batch.']
        };
        var mergeOn = true;
        function dupTable(all) {
          var rows = [], seen = {};
          all.slice(0, b + 1).forEach(function (x, i) { x.emitted.forEach(function (w) { rows.push({ w: w, bt: i }); seen[k2(w)] = (seen[k2(w)] || 0) + 1; }); });
          if (!rows.length) return '<div class="empty">empty table</div>';
          var dups = Object.keys(seen).filter(function (k) { return seen[k] > 1; }).length;
          return '<table class="dt2 mini"><tr><th>window</th><th>store</th><th>orders</th><th>revenue</th><th>batch</th></tr>' + rows.map(function (x) {
            var dup = seen[k2(x.w)] > 1;
            return '<tr class="' + (x.bt === b ? 'hl fresh' : '') + (dup ? ' duprow' : '') + '"><td>' + E.wlabel(x.w) + '</td><td>' + x.w.key + '</td><td class="num">' + x.w.count + '</td><td class="num">€' + x.w.sum + '</td><td>' + (x.bt + 1) + (dup ? ' <span class="otag od">duplicate</span>' : '') + '</td></tr>';
          }).join('') + '</table>' + (dups ? '<div class="small" style="color:var(--drop)"><b>' + rows.length + ' rows for ' + Object.keys(seen).length + ' groups</b>: ' + dups + ' group' + (dups > 1 ? 's appear' : ' appears') + ' more than once. A sum over this table counts them twice.</div>' : '');
        }
        function outTable(rows) {
          if (!rows.length) return '<div class="empty">nothing: an empty micro-batch</div>';
          return '<table class="dt2 mini"><tr><th>window</th><th>store</th><th>orders</th><th>revenue</th></tr>' + rows.map(function (w) {
            return '<tr class="hl"><td>' + E.wlabel(w) + '</td><td>' + w.key + '</td><td class="num">' + w.count + '</td><td class="num">€' + w.sum + '</td></tr>';
          }).join('') + '</table>';
        }
        function resultTable(res, wm) {
          var u = res.update[b], prev = b ? res.update[b - 1].sink : [], old = {}; prev.forEach(function (w) { old[k2(w)] = w; });
          var ch = {}; u.emitted.forEach(function (w) { ch[k2(w)] = 1; });
          var inState = {}; u.state.forEach(function (w) { inState[k2(w)] = 1; });
          var rows = u.sink.map(function (w) {
            var o = old[k2(w)], hit = ch[k2(w)], st = inState[k2(w)] ? '<span class="rs open">open · in state</span>' : '<span class="rs fin">final · state dropped</span>';
            var chg = function (a, b2, pre) { return o && a !== b2 && hit ? '<s>' + pre + a + '</s> → <b>' + pre + b2 + '</b>' : pre + b2; };
            return '<tr class="' + (hit ? 'hl fresh' : '') + '"><td>' + E.wlabel(w) + '</td><td>' + w.key + '</td><td class="num">' + chg(o && o.count, w.count, '') + '</td><td class="num">' + chg(o && o.sum, w.sum, '€') + '</td><td>' + (wm ? st : '<span class="rs open">open · in state</span>') + '</td></tr>';
          }).join('');
          return '<div class="lbl2">🧮 result table <small>the full answer of the query so far. Spark keeps the open groups in the state store; the output mode decides which part of it goes to the sink</small></div>' +
            '<table class="dt2 mini rtab"><tr><th>window</th><th>store</th><th>orders</th><th>revenue</th><th>status</th></tr>' + rows + '</table>' +
            (wm && b >= 3 ? '<div class="small">Complete mode ignores the watermark, so its result also counts the late Vienna 10:06 order (Vienna 10:00 = 3, €100).</div>' : '');
        }
        function sinkTable(r, prev, mode) {
          var em = {}; r.emitted.forEach(function (w) { em[k2(w)] = 1; });
          var old = {}; (prev ? prev.sink : []).forEach(function (w) { old[k2(w)] = w; });
          if (!r.sink.length) return '<div class="empty">empty table</div>';
          return '<table class="dt2 mini"><tr><th>window</th><th>store</th><th>orders</th><th>revenue</th></tr>' + r.sink.map(function (w) {
            var o = old[k2(w)], hit = em[k2(w)], chg = function (a, b2, pre) { return o && a !== b2 && hit ? '<s>' + pre + a + '</s> → <b>' + pre + b2 + '</b>' : pre + b2; };
            var cls = hit ? (mode === 'complete' && o && o.count === w.count && o.sum === w.sum ? 'rw' : 'hl fresh') : '';
            return '<tr class="' + cls + '"><td>' + E.wlabel(w) + '</td><td>' + w.key + '</td><td class="num">' + chg(o && o.count, w.count, '') + '</td><td class="num">' + chg(o && o.sum, w.sum, '€') + '</td></tr>';
          }).join('') + '</table>';
        }
        // two clocks: event time on top (windows + watermark), processing time below (batches)
        var prevWm = null, sel = null;
        function info(res, wm) {
          if (!sel) return '';
          var e = E.SCRIPT.filter(function (x) { return x.id === sel; })[0], d = e.at - e.et, ws = Math.floor(e.et / 10) * 10, rec = res.update[e.b];
          var v = rec.rows.filter(function (x) { return x.e.id === sel; })[0], ok = !wm || v.ok;
          var status = !ok ? '<b style="color:var(--drop)">dropped</b> in append and update: its window ' + fmt(ws) + '–' + fmt(ws + 10) + ' ended before the watermark ' + fmt(rec.wmBefore) + '. Complete mode still counts it.' :
            d >= 10 ? '<b style="color:#8a5a00">late, but counted</b>: its window ' + fmt(ws) + '–' + fmt(ws + 10) + ' was still open (watermark ' + fmt(rec.wmBefore) + ').' : '<b style="color:var(--green)">on time</b>, counted in ' + fmt(ws) + '–' + fmt(ws + 10) + '.';
          return '<div class="tinfo"><span class="tid">order ' + NAMES[e.id] + '</span> <span class="tag">' + e.key + '</span> <span class="tag">€' + e.amount + '</span> · happened <b>' + fmt(e.et) + '</b> (event time) · arrived <b>' + fmt(e.at) + '</b> (processing time) · <b>' + d + ' min</b> later · processed in <b>batch ' + (e.b + 1) + '</b> at ' + fmt(E.BATCH_AT[e.b]) + '<br>' + status + '</div>';
        }
        function timeline(res, wm) {
          var u = res.update[b], W = 1000, x0 = 120, x1 = W - 20, T0 = -5, T1 = 52, X = function (t) { return x0 + (t - T0) / (T1 - T0) * (x1 - x0); };
          var yE = 48, yP = 136, g = '';
          // windows on the event-time axis
          [0, 10, 20, 30, 40].forEach(function (s) {
            var fin = wm && s + 10 <= u.wmBefore, open = res.update[b].state.some(function (w) { return w.start === s; });
            g += '<rect x="' + (X(s) + 1) + '" y="' + (yE - 22) + '" width="' + (X(s + 10) - X(s) - 2) + '" height="44" rx="7" class="twin' + (fin ? ' fin' : open ? ' open' : '') + '"/>';
            g += '<text class="tk" x="' + X(s + 5) + '" y="' + (yE - 27) + '" text-anchor="middle">' + fmt(s) + '–' + fmt(s + 10) + (fin ? ' ✅ final' : '') + '</text>';
          });
          // batches on the processing-time axis
          E.BATCH_AT.forEach(function (t, i) {
            var cur = i === b, from = i ? E.BATCH_AT[i - 1] : 0;
            g += '<rect x="' + (X(from) + 1) + '" y="' + (yP - 14) + '" width="' + (X(t) - X(from) - 2) + '" height="28" rx="6" class="tbat' + (cur ? ' now' : i < b ? ' past' : '') + '"/>';
            g += '<text class="tbt' + (cur ? ' now' : '') + '" x="' + X(t) + '" y="' + (yP + 32) + '" text-anchor="middle">▲ batch ' + (i + 1) + ' runs ' + fmt(t) + '</text>';
          });
          g += '<line class="ax" x1="' + x0 + '" y1="' + yE + '" x2="' + x1 + '" y2="' + yE + '"/><line class="ax" x1="' + x0 + '" y1="' + yP + '" x2="' + x1 + '" y2="' + yP + '"/>';
          g += '<text class="lane" x="4" y="' + (yE + 6) + '">event time</text><text class="lane" x="4" y="' + (yE + 24) + '" style="font-size:14px">when it happened</text>';
          g += '<text class="lane" x="4" y="' + (yP + 6) + '">processing</text><text class="lane" x="4" y="' + (yP + 24) + '" style="font-size:14px">when it arrived</text>';
          var verdict = {}; res.update.forEach(function (x) { x.rows.forEach(function (v) { verdict[v.e.id] = v.ok; }); });
          var evs = E.SCRIPT.filter(function (e) { return e.b <= b; });
          evs.forEach(function (e) {
            var cur = e.b === b, late = e.at - e.et >= 10, drop = wm && !verdict[e.id];
            var c = !cur ? 'old' : drop ? 'dr' : late ? 'late' : '';
            g += '<path class="tlk ' + c + (sel === e.id ? ' sel' : '') + '" d="M' + X(e.et) + ' ' + yE + ' L' + X(e.at) + ' ' + yP + '"/>';
          });
          evs.forEach(function (e) {
            var cur = e.b === b, late = e.at - e.et >= 10, drop = wm && !verdict[e.id];
            var c = 'ev ' + (!cur ? 'ghost' : drop ? 'dr' : late ? 'late' : '');
            c += sel === e.id ? ' sel' : '';
            g += '<g class="tpick" data-e="' + e.id + '"><circle class="' + c + '" cx="' + X(e.et) + '" cy="' + yE + '" r="' + (cur ? 8 : 6) + '"/><circle class="' + c + '" cx="' + X(e.at) + '" cy="' + yP + '" r="' + (cur ? 8 : 6) + '"/>' +
              '<circle class="thit" cx="' + X(e.et) + '" cy="' + yE + '" r="12"/><circle class="thit" cx="' + X(e.at) + '" cy="' + yP + '" r="12"/></g>';
            if (cur) g += '<text class="evl" x="' + X(e.et) + '" y="' + (yE + 28) + '" text-anchor="middle">' + fmt(e.et) + ' ' + e.key.slice(0, 3) + '</text>';
          });
          // the watermark: an event-time value, used in this batch; animated from where it was
          var wmLayer = '';
          if (wm && u.wmBefore > E.NEG / 2) {
            wmLayer = '<g class="wmg" id="wmg"><rect class="wmz" x="' + (x0 - X(u.wmBefore)) + '" y="' + (yE - 34) + '" width="' + (X(u.wmBefore) - x0) + '" height="68"/>' +
              '<line class="wm" x1="0" y1="' + (yE - 38) + '" x2="0" y2="' + (yP - 18) + '"/><text class="wmt" x="6" y="' + (yP - 22) + '">watermark ' + fmt(u.wmBefore) + '</text></g>';
          }
          if (wm && u.wmAfter > E.NEG / 2 && u.wmAfter !== u.wmBefore) {
            g += '<line x1="' + X(u.wmAfter) + '" y1="' + (yE - 38) + '" x2="' + X(u.wmAfter) + '" y2="' + (yE + 58) + '" class="wmn"/><text class="wmnt" x="' + (X(u.wmAfter) + 4) + '" y="' + (yE + 56) + '">next watermark ' + fmt(u.wmAfter) + '</text>';
          }
          if (u.maxEt > E.NEG / 2) g += '<text class="tk" x="' + X(u.maxEt) + '" y="' + (yE + 42) + '" text-anchor="middle">▲ max event time ' + fmt(u.maxEt) + '</text>';
          var cap = wm ? 'The watermark is measured on the <b>event-time</b> axis: max event time seen − 10 min. It is computed at the end of a batch and used by the next one. Windows left of it are final.' :
            'No watermark: Spark never knows a window is complete, so every window stays open.';
          box.querySelector('#otl').innerHTML = '<svg class="tl otl" viewBox="0 0 ' + W + ' 182">' + g + wmLayer + '</svg>' + info(res, wm) + '<div class="small" style="margin:0 0 6px">' + cap + (sel ? '' : ' <b>Click a dot</b> to see one order.') + '</div>';
          box.querySelectorAll('#otl .tpick').forEach(function (n) { n.onclick = function () { sel = sel === n.dataset.e ? null : n.dataset.e; draw(); }; });
          var gEl = box.querySelector('#wmg');
          if (gEl) {
            var to = X(u.wmBefore), from = prevWm === null ? to : prevWm;
            gEl.style.transform = 'translateX(' + from + 'px)';
            requestAnimationFrame(function () { requestAnimationFrame(function () { gEl.style.transition = 'transform .9s ease'; gEl.style.transform = 'translateX(' + to + 'px)'; }); });
            prevWm = to;
          } else prevWm = null;
        }
        function draw() {
          var wm = box.querySelector('#owm').checked, delay = wm ? 10 : null, res = {};
          MODE3.forEach(function (m) { res[m[0]] = E.simulate({ events: E.SCRIPT, win: TUMB, delay: delay, mode: m[0], byKey: true }); });
          box.querySelector('#obs').innerHTML = res.update.map(function (x, i) { return '<button data-b="' + i + '" class="' + (i === b ? 'on' : i < b ? 'past' : '') + '">batch ' + (i + 1) + ' <small>' + fmt(E.BATCH_AT[i]) + '</small></button>'; }).join('');
          box.querySelectorAll('#obs button').forEach(function (n) { n.onclick = function () { b = +n.dataset.b; draw(); }; });
          var u = res.update[b];
          box.querySelector('#okv').innerHTML = wm ? '<span class="kv wm">watermark used <b>' + fmt(u.wmBefore) + '</b></span><span class="kv wm">next <b>' + fmt(u.wmAfter) + '</b></span>' : '<span class="kv">no watermark: no window is ever final</span>';
          var verdict = {}; res.update.forEach(function (x) { x.rows.forEach(function (v) { verdict[v.e.id] = v.ok; }); });
          var rows = E.SCRIPT.filter(function (e) { return e.b <= b; }).sort(function (x, y) { return x.b - y.b || x.at - y.at; });
          box.querySelector('#oin').innerHTML = '<tr><th>order_id</th><th>event_time</th><th>arrived</th><th>store</th><th>amount</th><th></th></tr>' + rows.map(function (e) {
            var late = e.at - e.et >= 10, cur = e.b === b, ok = verdict[e.id];
            var tag = !ok && wm ? '<span class="otag od">dropped*</span>' : late ? '<span class="otag ol">' + (e.at - e.et) + ' min late</span>' : '';
            return '<tr data-e="' + e.id + '" class="' + (cur ? 'cur fresh' : 'old') + (sel === e.id ? ' picked' : '') + '"><td>' + NAMES[e.id] + '</td><td><b>' + fmt(e.et) + '</b></td><td>' + fmt(e.at) + '</td><td>' + e.key + '</td><td class="num">€' + e.amount + '</td><td>' + tag + '</td></tr>';
          }).join('');
          box.querySelectorAll('#oin tr[data-e]').forEach(function (n) { n.onclick = function () { sel = sel === n.dataset.e ? null : n.dataset.e; draw(); }; });
          box.querySelector('#ofn').innerHTML = wm && rows.some(function (e) { return !verdict[e.id]; }) ? '* dropped in append and update; complete mode ignores the watermark and counts it.' : '';
          box.querySelector('#ocode').innerHTML = code('(orders' + (wm ? '\n   .withWatermark("event_time", "10 minutes")' : '') + '\n   .groupBy(F.window("event_time", "10 minutes"), "store")\n   .agg(F.count("*").alias("orders"),\n        F.sum("amount").alias("revenue")))', 'py');
          box.querySelector('#ocols').innerHTML = MODE3.map(function (m) {
            var all = res[m[0]], r = all[b];
            if (r.err) return '<div class="mcol bad ' + m[0] + '"><h4>' + m[1] + '</h4><div class="sub2">' + m[2] + '</div><div class="errx">AnalysisException: Append output mode not supported when there are streaming aggregations on streaming DataFrames/DataSets without watermark</div><div class="small">Without a watermark no window is ever final, so append could never write anything. Spark refuses to start.</div></div>';
            var n = r.emitted.length;
            return '<div class="mcol ' + m[0] + '"><h4>' + m[1] + '</h4><div class="sub2">' + m[2] + '</div>' +
              '<div class="lbl">📤 output of batch ' + (b + 1) + ' <small class="wrote2">' + n + ' row' + (n === 1 ? '' : 's') + (m[0] === 'complete' && n ? ', the whole result' : '') + '</small></div>' + outTable(r.emitted) +
              (m[0] === 'update' ? '<label class="toggle mtog"><input type="checkbox" id="omerge"' + (mergeOn ? ' checked' : '') + '><span class="sw"></span> MERGE inside foreachBatch</label>' : '') +
              (m[0] === 'update' && !mergeOn ? '<div class="howw bad"><pre>.outputMode("update")\n.foreachBatch(lambda df, id: df.write.mode("append").saveAsTable("revenue"))</pre><div>No MERGE: every changed group is <b>appended again</b>. The table collects one row per change, so the same (window, store) appears several times. (Plain <span class="mono">.toTable()</span> is not an option either: the Delta sink rejects update mode.)</div></div>' :
                '<div class="howw"><pre>' + esc(HOW[m[0]][0]) + '</pre><div>' + HOW[m[0]][1] + '</div></div>') +
              '<div class="lbl">🔺 Delta table <span class="mono" style="font-size:13px">revenue</span> after batch ' + (b + 1) + '</div>' + (m[0] === 'update' && !mergeOn ? dupTable(all) : sinkTable(r, all[b - 1], m[0])) +
              '<div class="small">groups still in state: <b>' + r.state.length + '</b>' + (m[0] === 'append' ? ' · waiting to be final' : m[0] === 'complete' ? ' · never removed' : '') + '</div></div>';
          }).join('');
          var mg = box.querySelector('#omerge'); if (mg) mg.onchange = function () { mergeOn = this.checked; draw(); };
          box.querySelector('#ores').innerHTML = resultTable(res, wm);
          if (box.querySelector('#otlon').checked) timeline(res, wm); else { box.querySelector('#otl').innerHTML = ''; prevWm = null; }
          box.querySelector('#ov').innerHTML = wm ? NOTE[b] : 'Without a watermark nothing is ever final: <b>append</b> is refused, <b>update</b> and <b>complete</b> keep every group in state forever, and the late Vienna 10:06 order is counted.';
        }
        box.querySelector('#owm').onchange = draw;
        try { box.querySelector('#otlon').checked = localStorage.getItem('streamsb-tl') === '1'; } catch (x) { }
        box.querySelector('#otlon').onchange = function () { try { localStorage.setItem('streamsb-tl', this.checked ? '1' : '0'); } catch (x) { } draw(); };
        draw();
      },
      function (el) {
        el.appendChild(h(title('In a pipeline you <em>declare the result</em>', 'The same revenue per store and window, built two ways. In Lakeflow Spark Declarative Pipelines there is no output mode to pick and no MERGE to write.') +
          '<div class="cols"><div><div class="lbl2">⚙️ Structured Streaming: you wire it</div>' +
          code('def upsert(batch_df, batch_id):          # the output of one batch\n    (DeltaTable.forName(spark, "revenue").alias("t")\n       .merge(batch_df.alias("s"),\n              "t.window = s.window AND t.store = s.store")\n       .whenMatchedUpdateAll()\n       .whenNotMatchedInsertAll()\n       .execute())\n\n(orders.withWatermark("event_time", "10 minutes")\n   .groupBy(F.window("event_time", "10 minutes"), "store")\n   .agg(F.count("*").alias("orders"), F.sum("amount").alias("revenue"))\n .writeStream.outputMode("update")\n   .foreachBatch(upsert)\n   .option("checkpointLocation", chk)\n   .start())', 'py') +
          list(['You choose the output mode, the sink, the checkpoint.', '-For update mode you write and maintain the MERGE yourself.']) + '</div>' +
          '<div><div class="lbl2">🌊 Spark Declarative Pipelines: you declare it</div>' +
          code('CREATE OR REFRESH MATERIALIZED VIEW revenue AS\nSELECT window(event_time, \'10 minutes\') AS window,\n       store,\n       count(*)    AS orders,\n       sum(amount) AS revenue\nFROM orders_bronze\nGROUP BY window(event_time, \'10 minutes\'), store;', 'sql') +
          list(['+The materialized view always equals the <b>result table</b>: the pipeline keeps it correct and refreshes it incrementally when it can. No foreachBatch, no MERGE, no checkpoint to manage.',
            '+A late order simply changes its window at the next update. There is no watermark to tune for correctness.',
            'It is refreshed per pipeline update (triggered or continuous), not per micro-batch.']) + '</div></div>' +
          '<table class="dt2 mini mt"><tr><th>you want</th><th>Structured Streaming</th><th>in a pipeline</th></tr>' +
          '<tr><td>each final window once, appended</td><td>append + watermark</td><td>streaming table with a watermark (append semantics)</td></tr>' +
          '<tr><td>a table that always shows the current numbers</td><td>update + foreachBatch MERGE, or complete</td><td><b>materialized view</b></td></tr>' +
          '<tr><td>upsert change events by key (CDC)</td><td>foreachBatch MERGE</td><td><b>AUTO CDC INTO</b></td></tr>' +
          '<tr><td>write to a table outside the pipeline</td><td>any sink</td><td>a sink with an append flow (Python)</td></tr></table>'));
      },
      function (el) {
        el.appendChild(h(title('Which mode <em>for which sink?</em>') + '<div class="cmp" style="--n:3">' +
          '<div class="card sk"><h4>➕ append</h4>' + list(['Default mode.', 'Delta table, files, Kafka.', '+Each row written once: perfect for a silver or gold table that others read incrementally.', '-Aggregations: a result only after the watermark passes the window end. Latency = window + delay.']) + '</div>' +
          '<div class="card sk alt"><h4>✏️ update</h4>' + list(['Dashboards, alerts, key-value stores.', '+Lowest latency for aggregations: a number as soon as it changes.', '-The Delta sink cannot do it directly: use <span class="mono">foreachBatch</span> with MERGE on the window key.']) + '</div>' +
          '<div class="card sk"><h4>📋 complete</h4>' + list(['Small result tables: a leaderboard, totals per country.', '+Simple: the table is always the full answer (the Delta sink overwrites it).', '-All state kept forever, late rows always counted, the whole table rewritten each batch.']) + '</div></div>' +
          code('def upsert(batch_df, batch_id):           # update mode into Delta\n    (DeltaTable.forName(spark, "window_counts").alias("t")\n       .merge(batch_df.alias("s"), "t.window_start = s.window_start")\n       .whenMatchedUpdateAll().whenNotMatchedInsertAll().execute())\n\n(counts.writeStream.outputMode("update")\n   .foreachBatch(upsert)\n   .option("checkpointLocation", chk).start())', 'py')));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'modes', q: 'A windowed count with a 10-minute watermark runs in update mode. A late row changes a window that is still open. What is written in that batch?',
          options: ['Nothing until the window is final', 'Only the changed window, with its new count', 'The whole result table', 'A second, separate row for the late event'], correct: 1,
          why: 'Update mode writes the rows of the result that changed in this batch. Append would wait until the window is final; complete would rewrite every window.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 9 ── which mode for which query
  var QM = [
    ['select / filter / withColumn (no state)', ['ok', 'Each input row gives one output row, written once.'], ['ok', 'Allowed, and behaves exactly like append: rows never change.'], ['no', 'Not allowed: there is no result table to rewrite, only an endless list of rows.']],
    ['groupBy("store").count(), no watermark', ['no', 'A count can always change, so no row is ever final. Spark rejects the query when it starts.'], ['ok', 'Writes the stores whose count changed. State keeps every store.'], ['ok', 'Rewrites all stores each batch. Fine for a small number of keys.']],
    ['groupBy(window(ts, "10 minutes")) + withWatermark', ['ok', 'Each window written once, after the watermark passes its end. State is cleaned.'], ['ok', 'Changed windows written each batch; the watermark still deletes old state.'], ['ok', 'Allowed, but the watermark is ignored: all windows stay in state forever.']],
    ['session_window(ts, "30 minutes") + withWatermark', ['ok', 'A session is written when it is closed by the watermark.'], ['no', 'Not supported for session windows.'], ['ok', 'Allowed: every session rewritten each batch.']],
    ['stream-stream join', ['ok', 'The only mode for stream-stream joins: matched rows are written once.'], ['no', 'Not supported for stream-stream joins.'], ['no', 'Not supported for stream-stream joins.']],
    ['dropDuplicates(["id", "ts"]) + withWatermark', ['ok', 'The first copy of each key is written once.'], ['ok', 'Allowed: same rows as append.'], ['no', 'Not allowed: there is no aggregation to rewrite.']]
  ];
  SC.push({
    id: 'matrix', icon: '✅', title: 'Which mode is allowed?', sub: 'Guess before you click: the query shape decides which output modes Spark accepts.',
    thumb: '<div style="display:grid;grid-template-columns:repeat(3,36px);gap:5px;font-size:22px;text-align:center"><span>✓</span><span>✓</span><span>✗</span><span>✗</span><span>✓</span><span>✓</span><span>✓</span><span>✓</span><span>✓</span></div>',
    steps: [
      function (el) {
        var box = h(title('Guess, then <em>click the cell</em>', 'Each cell hides whether Spark starts the query. Click to reveal it and the reason.') +
          '<div class="row"><button class="btn" id="mxa">👁 reveal all</button><button class="btn" id="mx0">↺ hide all</button><span class="kv">revealed <b id="mxn">0</b> / ' + QM.length * 3 + '</span></div>' +
          '<table class="matrix mt" id="mx"></table><div class="verdict" id="mxv">Pick a cell.</div>');
        el.appendChild(box);
        var shown = {}, sel = null;
        function draw() {
          box.querySelector('#mx').innerHTML = '<tr><th></th><th>append</th><th>update</th><th>complete</th></tr>' + QM.map(function (q, i) {
            return '<tr><th class="q">' + esc(q[0]) + '</th>' + [1, 2, 3].map(function (k) { var id = i + '-' + k, s = shown[id]; return '<td><button data-c="' + id + '" class="' + (s ? q[k][0] : 'hidden') + (sel === id ? ' sel' : '') + '">' + (s ? (q[k][0] === 'ok' ? '✓' : '✗') : '?') + '</button></td>'; }).join('') + '</tr>';
          }).join('');
          box.querySelectorAll('[data-c]').forEach(function (b) { b.onclick = function () { shown[b.dataset.c] = true; sel = b.dataset.c; draw(); }; });
          box.querySelector('#mxn').textContent = Object.keys(shown).length;
          if (sel) { var p = sel.split('-'), c = QM[+p[0]][+p[1]]; var v = box.querySelector('#mxv'); v.className = 'verdict ' + (c[0] === 'ok' ? 'good' : 'bad'); v.innerHTML = '<b>' + ['', 'append', 'update', 'complete'][+p[1]] + '</b> · <span class="mono">' + esc(QM[+p[0]][0]) + '</span>: ' + c[1]; }
        }
        box.querySelector('#mxa').onclick = function () { QM.forEach(function (q, i) { [1, 2, 3].forEach(function (k) { shown[i + '-' + k] = true; }); }); draw(); };
        box.querySelector('#mx0').onclick = function () { shown = {}; sel = null; box.querySelector('#mxv').className = 'verdict'; box.querySelector('#mxv').textContent = 'Pick a cell.'; draw(); };
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'matrix', q: 'Which query does Spark refuse to start?',
          options: ['A filter in append mode', 'groupBy("country").count() in complete mode', 'groupBy("country").count() without a watermark in append mode', 'A windowed count with a watermark in update mode'], correct: 2,
          why: 'Append writes a row only when it is final. A plain aggregation without a watermark never finalizes anything, so Spark rejects append mode at start-up. Use update or complete, or add event-time windows and a watermark.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 10 ── streaming joins
  // orders and payments, minutes after 10:00; payment must come within 15 minutes of its order; watermark 10 minutes on both sides
  var JB = [
    { o: [['o1', 0], ['o2', 2]], p: [['o1', 4]] },
    { o: [['o3', 10]], p: [['o3', 12]] },
    { o: [['o4', 30]], p: [['o2', 25]] },
    { o: [], p: [['o4', 33]] },
    { o: [['o5', 40]], p: [] }
  ];
  function joinSim(outer) {
    var os = [], ps = [], maxO = E.NEG, maxP = E.NEG, wm = E.NEG, recs = [];
    JB.forEach(function (bt, i) {
      var wmB = wm, out = [], no = bt.o.map(function (x) { return { id: x[0], t: x[1], m: false, b: i }; }), np = bt.p.map(function (x) { return { id: x[0], t: x[1], b: i }; });
      var match = function (o, p) { return o.id === p.id && p.t >= o.t && p.t <= o.t + 15; };
      no.forEach(function (o) { ps.concat(np).forEach(function (p) { if (match(o, p)) { out.push([o, p]); o.m = true; } }); });
      np.forEach(function (p) { os.forEach(function (o) { if (match(o, p)) { out.push([o, p]); o.m = true; } }); });
      os = os.concat(no); ps = ps.concat(np);
      var evO = os.filter(function (o) { return o.t + 15 <= wmB; }), evP = ps.filter(function (p) { return p.t <= wmB; });
      os = os.filter(function (o) { return evO.indexOf(o) < 0; }); ps = ps.filter(function (p) { return evP.indexOf(p) < 0; });
      if (outer) evO.filter(function (o) { return !o.m; }).forEach(function (o) { out.push([o, null]); });
      no.forEach(function (o) { maxO = Math.max(maxO, o.t); }); np.forEach(function (p) { maxP = Math.max(maxP, p.t); });
      if (maxO > E.NEG && maxP > E.NEG) wm = Math.max(wm, Math.min(maxO, maxP) - 10);
      recs.push({ wmB: wmB, wmA: wm, out: out, os: os.slice(), ps: ps.slice(), evO: evO, evP: evP, no: no, np: np });
    });
    return recs;
  }
  SC.push({
    id: 'joins', icon: '🔗', title: 'Streaming joins', sub: 'Stream-static joins keep nothing. Stream-stream joins buffer both sides until the watermark says a match is impossible.',
    thumb: '<div style="display:flex;gap:8px;align-items:center;font-size:36px">🛒<span style="font-family:var(--hand);font-size:30px">⋈</span>💳</div>',
    steps: [
      function (el) {
        var box = h(title('Stream-static: <em>the latest version</em>, every batch', 'Orders stream in; customers is a Delta table. Change a customer\'s tier between batches and see which rows get the new value.') +
          '<div class="row"><button class="btn acc" id="ssn">Next batch →</button><button class="btn" id="ssu">✏️ UPDATE customers SET tier = \'gold\' WHERE id = 7</button><button class="btn" id="ss0">↺</button><span class="kv">customers version <b id="ssv">0</b></span></div>' +
          '<div class="grid2 mt"><div class="box2"><h4>📋 customers (static Delta table)</h4><table class="dt2 mini" id="sst"></table></div><div class="box2"><h4>🔺 enriched orders (sink)</h4><table class="dt2 mini" id="sso"></table></div></div><div class="verdict" id="ssm">Every micro-batch reads the current version of the static table. Nothing is kept in state.</div>');
        el.appendChild(box);
        var b = 0, ver = 0, tier7 = 'silver', out = [];
        var OB = [[['A1', 7], ['A2', 3]], [['A3', 7]], [['A4', 3], ['A5', 7]], [['A6', 7]]];
        function draw() {
          box.querySelector('#ssv').textContent = ver;
          box.querySelector('#sst').innerHTML = '<tr><th>id</th><th>name</th><th>tier</th></tr><tr><td>3</td><td>Anna</td><td>bronze</td></tr><tr class="' + (tier7 === 'gold' ? 'hl' : '') + '"><td>7</td><td>Bence</td><td>' + tier7 + '</td></tr>';
          box.querySelector('#sso').innerHTML = '<tr><th>order</th><th>batch</th><th>customer</th><th>tier</th></tr>' + (out.map(function (r) { return '<tr class="' + (r[3] ? 'hl' : '') + '"><td>' + r[0] + '</td><td>' + r[1] + '</td><td>' + r[2] + '</td><td>' + r[4] + '</td></tr>'; }).join('') || '<tr><td colspan="4" class="empty">empty</td></tr>');
          box.querySelector('#ssn').disabled = b >= OB.length;
        }
        box.querySelector('#ssn').onclick = function () {
          OB[b].forEach(function (o) { out.forEach(function (r) { r[3] = false; }); });
          var fresh = OB[b].map(function (o) { return [o[0], b, o[1], true, o[1] === 7 ? tier7 : 'bronze']; });
          out.forEach(function (r) { r[3] = false; }); out = out.concat(fresh); b++;
          box.querySelector('#ssm').innerHTML = 'Batch ' + (b - 1) + ' joined with customers version ' + ver + '.' + (ver ? ' Orders written <b>before</b> the update still say silver: a stream-static join does not go back and fix old output.' : '');
          draw();
        };
        box.querySelector('#ssu').onclick = function () { if (tier7 === 'gold') return; tier7 = 'gold'; ver++; box.querySelector('#ssm').innerHTML = 'The customers table is now at version 1. The <b>next</b> batch will see gold. Rows already written are not changed.'; draw(); };
        box.querySelector('#ss0').onclick = function () { b = 0; ver = 0; tier7 = 'silver'; out = []; box.querySelector('#ssm').textContent = 'Every micro-batch reads the current version of the static table. Nothing is kept in state.'; draw(); };
        draw();
      },
      function (el) {
        var box = h(title('Stream-stream: <em>both sides wait in state</em>', 'A payment matches its order if it comes within 15 minutes. Watermark 10 minutes on both sides. Step through the batches.') +
          '<div class="ctl"><span class="bsel" id="jbs"></span><label class="toggle"><input type="checkbox" id="jout"><span class="sw"></span> left outer join</label></div>' +
          '<div class="row" id="jkv"></div><div class="jgrid mt"><div class="jbuf"><h5>🛒 orders in state</h5><div id="jo"></div></div><div class="jbuf"><h5>💳 payments in state</h5><div id="jp"></div></div><div class="jbuf"><h5>🔺 written in this batch</h5><div id="jw"></div></div></div><div class="verdict" id="jv"></div>' +
          code('orders.withWatermark("order_time", "10 minutes").join(\n    payments.withWatermark("payment_time", "10 minutes"),\n    F.expr("""o_id = p_id AND\n              payment_time BETWEEN order_time AND order_time + INTERVAL 15 MINUTES"""),\n    "inner")        # or "left_outer"', 'py'));
        el.appendChild(box);
        var b = 0;
        var NOTE = ['o1 and its payment arrive in the same batch: matched at once. o2 has no payment yet, so it <b>waits in state</b>.',
          'o3 matches its payment. o1 stays in state too: another payment for o1 could still come within 15 minutes.',
          'A payment for o2 arrives at 10:25, but o2 was at 10:02: more than 15 minutes later, so <b>no match</b>. The time condition decides.',
          'The watermark (10:15) is now past 10:00 + 15 min, so o1 can never match again: it leaves the state, and so do old payments.',
          'The watermark (10:20) passes 10:02 + 15 min: o2 can never match. Inner join: it is silently removed. Left outer join: <b>now</b> it is written with an empty payment.'];
        function draw() {
          var outer = box.querySelector('#jout').checked, r = joinSim(outer), rec = r[b];
          box.querySelector('#jbs').innerHTML = r.map(function (x, i) { return '<button data-b="' + i + '" class="' + (i === b ? 'on' : i < b ? 'past' : '') + '">batch ' + (i + 1) + '</button>'; }).join('');
          box.querySelectorAll('#jbs button').forEach(function (n) { n.onclick = function () { b = +n.dataset.b; draw(); }; });
          box.querySelector('#jkv').innerHTML = '<span class="note" style="font-size:20px">arriving:</span> ' + rec.no.map(function (o) { return '<span class="evc new">🛒 ' + o.id + ' ' + fmt(o.t) + '</span>'; }).join('') + rec.np.map(function (p) { return '<span class="evc late new">💳 ' + p.id + ' ' + fmt(p.t) + '</span>'; }).join('') + ' <span class="kv wm">watermark in this batch (min of both sides) <b>' + fmt(rec.wmB) + '</b></span>';
          box.querySelector('#jo').innerHTML = rec.os.map(function (o) { return '<div class="jrow' + (o.m ? ' m' : '') + (o.b === b ? ' n' : '') + '"><span>' + o.id + ' ' + fmt(o.t) + '</span><small>' + (o.m ? 'matched' : 'waiting') + ' · until ' + fmt(o.t + 15) + '</small></div>'; }).join('') + rec.evO.map(function (o) { return '<div class="jrow x"><span>' + o.id + ' ' + fmt(o.t) + '</span><small>removed</small></div>'; }).join('') || '<div class="empty">empty</div>';
          box.querySelector('#jp').innerHTML = rec.ps.map(function (p) { return '<div class="jrow' + (p.b === b ? ' n' : '') + '"><span>' + p.id + ' ' + fmt(p.t) + '</span></div>'; }).join('') + rec.evP.map(function (p) { return '<div class="jrow x"><span>' + p.id + ' ' + fmt(p.t) + '</span><small>removed</small></div>'; }).join('') || '<div class="empty">empty</div>';
          box.querySelector('#jw').innerHTML = rec.out.map(function (m) { return '<div class="jrow ' + (m[1] ? 'm' : 'o') + ' n"><span>' + m[0].id + ' ' + fmt(m[0].t) + '</span><span>' + (m[1] ? '💳 ' + fmt(m[1].t) : '💳 NULL') + '</span></div>'; }).join('') || '<div class="empty">nothing</div>';
          box.querySelector('#jv').innerHTML = NOTE[b];
        }
        box.querySelector('#jout').onchange = draw;
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'joins', q: 'In a left outer stream-stream join, an order never gets a payment. When is the order written with a NULL payment?',
          options: ['Immediately, in the batch it arrives', 'Never: outer joins drop unmatched rows', 'When the watermark passes the end of its match interval, so no payment can match it any more', 'Only after the query is stopped'], correct: 2,
          why: 'Spark can only be sure there will be no match once the watermark has passed order_time + 15 minutes. Then it writes the NULL row and removes the order from state. That is why outer stream-stream joins require watermarks and a time bound.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 11 ── monitoring
  SC.push({
    id: 'monitor', icon: '📈', title: 'Is the stream keeping up?', sub: 'Compare inputRowsPerSecond with processedRowsPerSecond in the progress report. If input wins, the backlog and the latency grow.',
    thumb: '<svg viewBox="0 0 220 90" width="220"><path d="M5 70 L60 50 L110 52 L160 30 L215 28" stroke="#2a6fb0" stroke-width="3" fill="none"/><path d="M5 72 L60 56 L110 60 L160 62 L215 64" stroke="#2f8a57" stroke-width="3" fill="none"/><path d="M160 30 L215 28 L215 64 L160 62 Z" fill="rgba(191,59,47,.18)"/></svg>',
    steps: [
      function (el) {
        var box = h(title('Read the <em>progress report</em>', 'processingTime 10 s. The cluster can process about 1,000 rows per second. Change the input rate and run batches.') +
          '<div class="ctl"><label class="l">input rate</label>' + seg('rate', [[300, '300 rows/s'], [800, '800 rows/s'], [1300, '1,300 rows/s']], 800) +
          '<button class="btn acc" id="mn">Run 1 batch</button><button class="btn" id="m5">Run 5</button><button class="btn" id="m0">↺</button></div>' +
          '<div class="grid2"><div><svg class="spark2" id="msp" viewBox="0 0 420 130"></svg><div class="lg2"><span><i style="background:var(--blue)"></i>inputRowsPerSecond</span><span><i style="background:var(--green)"></i>processedRowsPerSecond</span><span><i style="background:rgba(191,59,47,.4)"></i>batch duration over 10 s</span></div><div class="verdict" id="mv"></div></div>' +
          '<div><div class="note" style="font-size:20px">query.lastProgress</div><div class="json" id="mj"></div></div></div>');
        el.appendChild(box);
        var rate = 800, C = 1000, hist = [], t = 0, last = 0;
        function step() {
          var start = Math.max(t, hist.length ? hist[hist.length - 1].end : 0), rows = Math.round(rate * (start - last));
          if (!hist.length) rows = rate * 10;
          var d = 0.5 + rows / C, prevStart = hist.length ? hist[hist.length - 1].start : start - 10;
          hist.push({ id: hist.length, start: start, end: start + d, rows: rows, d: d, inRate: rows / Math.max(0.001, start - prevStart), prRate: rows / d });
          last = start; t = Math.max(start + 10, start + d);
          if (start + d > start + 10) t = start + d;
        }
        function draw() {
          var W = 420, H = 130, n = Math.max(6, hist.length), mx = 1600, Xs = function (i) { return 10 + i / (n - 1) * (W - 20); }, Ys = function (v) { return H - 10 - Math.min(v, mx) / mx * (H - 20); };
          var g = '<line x1="10" y1="' + Ys(C) + '" x2="' + (W - 10) + '" y2="' + Ys(C) + '" stroke="#c9c2b2" stroke-dasharray="4 4"/><text x="' + (W - 12) + '" y="' + (Ys(C) - 4) + '" text-anchor="end" font-size="11" fill="#8f897c">capacity ≈ 1,000 rows/s</text>';
          hist.forEach(function (x, i) { if (x.d > 10) g += '<rect class="bk" x="' + (Xs(i) - 6) + '" y="10" width="12" height="' + (H - 20) + '"/>'; });
          if (hist.length > 1) {
            g += '<path class="in" d="' + hist.map(function (x, i) { return (i ? 'L' : 'M') + Xs(i) + ' ' + Ys(x.inRate); }).join(' ') + '"/>';
            g += '<path class="pr" d="' + hist.map(function (x, i) { return (i ? 'L' : 'M') + Xs(i) + ' ' + Ys(x.prRate); }).join(' ') + '"/>';
          }
          box.querySelector('#msp').innerHTML = g;
          var x = hist[hist.length - 1];
          box.querySelector('#mj').innerHTML = x ? '{\n  <span class="k">"batchId"</span>: ' + x.id + ',\n  <span class="k">"numInputRows"</span>: ' + x.rows + ',\n  <span class="k">"inputRowsPerSecond"</span>: <span class="a">' + x.inRate.toFixed(1) + '</span>,\n  <span class="k">"processedRowsPerSecond"</span>: <span class="a">' + x.prRate.toFixed(1) + '</span>,\n  <span class="k">"durationMs"</span>: { <span class="k">"triggerExecution"</span>: ' + Math.round(x.d * 1000) + ', … },\n  <span class="k">"eventTime"</span>: { <span class="k">"watermark"</span>: <span class="s">"…"</span> },\n  <span class="k">"stateOperators"</span>: [ { <span class="k">"numRowsTotal"</span>: … } ],\n  <span class="k">"sources"</span>: [ { <span class="k">"startOffset"</span>: …, <span class="k">"endOffset"</span>: … } ]\n}' : 'run a batch';
          var v = box.querySelector('#mv');
          if (!x) { v.className = 'verdict'; v.innerHTML = 'Run a few batches.'; return; }
          var behind = x.d > 10;
          v.className = 'verdict ' + (behind ? 'bad' : x.inRate > x.prRate * 0.9 ? 'warn' : 'good');
          v.innerHTML = behind ? 'Batch ' + x.id + ' took <b>' + x.d.toFixed(1) + ' s</b>, longer than the 10 s trigger. Each batch is bigger than the last: input rate (' + Math.round(x.inRate) + '/s) &gt; processed rate (' + Math.round(x.prRate) + '/s). The backlog and the latency keep growing. Scale up, add partitions, or make the work cheaper.' :
            'Batches finish in ' + x.d.toFixed(1) + ' s, within the 10 s interval. processedRowsPerSecond (' + Math.round(x.prRate) + ') is above inputRowsPerSecond (' + Math.round(x.inRate) + '): the stream keeps up.';
        }
        onSeg(box, 'rate', function (v) { rate = +v; });
        box.querySelector('#mn').onclick = function () { step(); draw(); };
        box.querySelector('#m5').onclick = function () { for (var i = 0; i < 5; i++) step(); draw(); };
        box.querySelector('#m0').onclick = function () { hist = []; t = 0; last = 0; draw(); };
        draw();
      },
      function (el) {
        el.appendChild(h(title('Where to look') + '<div class="cols"><div>' +
          code('q = df.writeStream.trigger(availableNow=True).toTable("t")\n\nq.status          # {message, isDataAvailable, isTriggerActive}\nq.lastProgress    # the JSON on the previous step\nq.recentProgress  # the last reports, a list\nspark.streams.active   # every running query\nq.exception()     # why it failed\nq.awaitTermination()', 'py') + '</div><div>' +
          '<table class="dt2 mini"><tr><th>signal</th><th>means</th></tr><tr><td>input &gt; processed rows/s, batch after batch</td><td>falling behind</td></tr><tr><td>triggerExecution &gt; trigger interval</td><td>batches run back to back</td></tr>' +
          '<tr><td>stateOperators.numRowsTotal keeps rising</td><td>state is not cleaned: missing watermark?</td></tr><tr><td>eventTime.watermark stuck</td><td>no new event times arrive</td></tr></table>' +
          list(['The Spark UI has a <b>Structured Streaming</b> tab with the same numbers as charts.', 'A <span class="mono">StreamingQueryListener</span> receives every progress report: send it to your monitoring tool.']) + '</div></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'monitor', q: 'For an hour, every progress report shows inputRowsPerSecond ≈ 1,300 and processedRowsPerSecond ≈ 1,000. What is happening?',
          options: ['Nothing, the numbers are normal', 'The query receives more than it can process: batches grow and latency rises', 'Rows are being dropped as late', 'The watermark is too long'], correct: 1,
          why: 'Processed below input means each batch leaves work for the next one. The backlog grows and so does the end-to-end latency. Add compute, more partitions, or cheaper transformations.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 12 ── the lab
  SC.push({
    id: 'lab', icon: '🧪', title: 'The stream lab', sub: 'Pick a window, a watermark and an output mode, add your own late events, and run the batches.',
    thumb: '<span style="font-size:50px">🧪</span><span class="tag">window</span><span class="tag">watermark</span><span class="tag">mode</span>',
    steps: [function (el) { window.StreamLab.render(el); }]
  });
})();
