/* Declarative Pipelines lab bench, part 2: event log playground, AUTO CDC lab, modes and triggers. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, esc = S.esc;
  var SC = window.SDP_SCENES, H = window.SDPH, code = H.code, json = H.json, seg = H.seg, onSeg = H.onSeg, table = H.table, fmt = H.fmt;

  // ════════════════════════════════════════════════════════════════ 3 ── event log playground
  // A small but consistent event log: three updates of the retail pipeline.
  var FLOWS = [
    { flow: 'sdp_orders_bronze', type: 'st', inputs: ['files: retail/fact_orders'] },
    { flow: 'sdp_products', type: 'mv', inputs: ['files: retail/dim_product'] },
    { flow: 'sdp_customers', type: 'mv', inputs: ['files: retail/dim_customer'] },
    { flow: 'sdp_orders_silver', type: 'st', inputs: ['sdp_orders_bronze', 'sdp_products'] },
    { flow: 'sdp_orders_quarantine', type: 'st', inputs: ['sdp_orders_bronze', 'sdp_products'] },
    { flow: 'sdp_daily_revenue', type: 'mv', inputs: ['sdp_orders_silver'] },
    { flow: 'sdp_revenue_by_region', type: 'mv', inputs: ['sdp_orders_silver', 'sdp_customers'] }
  ];
  var UPD = [
    { id: 'a1f0', start: '2026-12-01 09:00', state: 'COMPLETED', who: 'you', rows: { sdp_orders_bronze: 10000, sdp_products: 40, sdp_customers: 500, sdp_orders_silver: 9785, sdp_orders_quarantine: 0, sdp_daily_revenue: 2730, sdp_revenue_by_region: 12 },
      dq: { sdp_orders_silver: { dropped: 0, exp: { valid_order_id: [9785, 0], valid_customer: [9785, 0], valid_quantity: [9785, 0], known_product: [9785, 0], valid_discount: [9785, 0] } } } },
    { id: 'b7c2', start: '2026-12-01 09:40', state: 'COMPLETED', who: 'you', rows: { sdp_orders_bronze: 8, sdp_products: 40, sdp_customers: 500, sdp_orders_silver: 3, sdp_orders_quarantine: 4, sdp_daily_revenue: 2732, sdp_revenue_by_region: 12 },
      dq: { sdp_orders_silver: { dropped: 4, exp: { valid_order_id: [7, 0], valid_customer: [6, 1], valid_quantity: [5, 2], known_product: [6, 1], valid_discount: [6, 1] } } } },
    { id: 'c9d4', start: '2026-12-01 10:15', state: 'FAILED', who: 'you', rows: { sdp_orders_bronze: 2, sdp_products: 40, sdp_customers: 500, sdp_orders_quarantine: 0 }, fail: 'sdp_orders_silver' }
  ];
  var EVENTS = (function () {
    var ev = [], t = 0;
    function add(u, time, type, level, flow, msg, details, extra) { ev.push({ id: ev.length + 1, timestamp: u.start.slice(0, 11) + time, event_type: type, level: level, update_id: u.id, flow_name: flow || null, message: msg, details: details, error: extra || null }); }
    UPD.forEach(function (u, k) {
      var m0 = +u.start.slice(14, 16), hh = u.start.slice(11, 13), tm = function (d) { var mm = m0 + d; return hh + ':' + ('0' + mm).slice(-2) + ':00'; };
      add(u, tm(0), 'create_update', 'INFO', null, 'Update ' + u.id + ' started by ' + (k ? 'USER_ACTION' : 'API_CALL') + '.', { create_update: { cause: k ? 'USER_ACTION' : 'API_CALL', full_refresh: false } });
      add(u, tm(0), 'user_action', 'INFO', null, 'User you@example.com started an update.', { user_action: { action: 'START', user_name: 'you@example.com' } });
      add(u, tm(1), 'update_progress', 'INFO', null, 'Update ' + u.id + ' is RUNNING.', { update_progress: { state: 'RUNNING' } });
      if (k === 0) FLOWS.forEach(function (f) { add(u, tm(1), 'flow_definition', 'INFO', f.flow, "Flow '" + f.flow + "' is defined as " + (f.type === 'st' ? 'APPEND' : 'COMPLETE') + '.', { flow_definition: { output_dataset: f.flow, input_datasets: f.inputs, flow_type: f.type === 'st' ? 'APPEND' : 'COMPLETE' } }); });
      FLOWS.forEach(function (f) {
        if (!(f.flow in u.rows) && u.fail !== f.flow) return;
        if (u.fail === f.flow) {
          add(u, tm(3), 'flow_progress', 'ERROR', f.flow, "Flow '" + f.flow + "' has FAILED.", { flow_progress: { status: 'FAILED' } }, "Flow 'sdp_orders_silver' failed to meet the expectation. Violated expectations: 'valid_order_id'.");
          return;
        }
        var d = { flow_progress: { status: 'COMPLETED', metrics: { num_output_rows: u.rows[f.flow] } } };
        var q = u.dq && u.dq[f.flow];
        if (q) d.flow_progress.data_quality = { dropped_records: q.dropped, expectations: Object.keys(q.exp).map(function (n) { return { name: n, dataset: f.flow, passed_records: q.exp[n][0], failed_records: q.exp[n][1] }; }) };
        add(u, tm(f.type === 'mv' && f.inputs[0].indexOf('files') ? 3 : 2), 'flow_progress', q ? 'METRICS' : 'INFO', f.flow, "Flow '" + f.flow + "' has COMPLETED.", d);
      });
      add(u, tm(4), 'update_progress', u.state === 'FAILED' ? 'ERROR' : 'INFO', null, 'Update ' + u.id + ' is ' + u.state + '.', { update_progress: { state: u.state } });
    });
    return ev;
  })();
  var EXTRACT = {
    none: { label: '(no JSON column)', get: null },
    rows: { label: 'details:flow_progress.metrics.num_output_rows', get: function (d) { return d.flow_progress && d.flow_progress.metrics ? d.flow_progress.metrics.num_output_rows : null; } },
    dropped: { label: 'details:flow_progress.data_quality.dropped_records', get: function (d) { return d.flow_progress && d.flow_progress.data_quality ? d.flow_progress.data_quality.dropped_records : null; } },
    state: { label: 'details:update_progress.state', get: function (d) { return d.update_progress ? d.update_progress.state : null; } },
    output: { label: 'details:flow_definition.output_dataset', get: function (d) { return d.flow_definition ? d.flow_definition.output_dataset : null; } }
  };
  SC.push({
    id: 'eventlog', icon: '📜', title: 'Event log playground', sub: 'Query a real-shaped event log of three updates: filter by event type, pull values out of the details JSON, sum expectation metrics, draw the lineage.',
    thumb: '<div class="sd-th"><span>event_log()</span><i>→</i><span class="ok">metrics</span><span class="mv">lineage</span></div>',
    steps: [
      function (el) {
        var box = h(title('Everything the pipeline did is <em>a row</em>', 'Three updates of the retail pipeline: a first load, a bad batch, a failed update. Pick a ready-made question or build your own query. Click a row to see its details JSON.') +
          '<div class="sd-presets" id="lp"><button data-p="history">🕒 update history</button><button data-p="rows">📦 rows per flow, latest good update</button><button data-p="dq">🚦 expectation metrics</button><button data-p="errors">💥 errors</button><button data-p="lineage">🕸️ lineage</button><button data-p="custom" class="sd-on">🛠️ build your own</button></div>' +
          '<div class="sd-qb" id="lqb">SELECT timestamp, event_type, origin.flow_name, level, message, <select id="lx"></select> FROM event_log WHERE event_type = <select id="lt"></select> AND origin.update_id = <select id="lu"></select> AND level = <select id="ll"></select></div>' +
          '<div class="sd-g3" style="margin-top:8px"><div><div id="lsql"></div><div class="sd-scroll" id="lres" style="margin-top:6px;max-height:330px"></div></div><div><span class="sd-lab">details of the selected row</span><div id="ldet"><div class="sd-empty">Click a result row.</div></div></div></div>');
        el.appendChild(box);
        function opts(sel, list) { box.querySelector(sel).innerHTML = list.map(function (o) { return '<option value="' + o[0] + '">' + o[1] + '</option>'; }).join(''); }
        opts('#lx', Object.keys(EXTRACT).map(function (k) { return [k, EXTRACT[k].label]; }));
        opts('#lt', [['*', 'any'], ['create_update', "'create_update'"], ['update_progress', "'update_progress'"], ['flow_definition', "'flow_definition'"], ['flow_progress', "'flow_progress'"], ['user_action', "'user_action'"]]);
        opts('#lu', [['*', 'any']].concat(UPD.map(function (u) { return [u.id, "'" + u.id + "' (" + u.state.toLowerCase() + ')']; })));
        opts('#ll', [['*', 'any'], ['INFO', "'INFO'"], ['METRICS', "'METRICS'"], ['ERROR', "'ERROR'"]]);
        var shown = [];
        function showDetails(e) { box.querySelector('#ldet').innerHTML = json({ id: e.id, timestamp: e.timestamp, event_type: e.event_type, level: e.level, origin: { pipeline_name: 'dbxedu_sdp_you_retail', update_id: e.update_id, flow_name: e.flow_name }, message: e.message, error: e.error, details: e.details }); }
        function bindRows() { box.querySelectorAll('#lres tr[data-i]').forEach(function (tr) { tr.classList.add('sd-click'); tr.onclick = function () { box.querySelectorAll('#lres tr').forEach(function (x) { x.classList.remove('sd-sel'); }); tr.classList.add('sd-sel'); if (shown[+tr.dataset.i]) showDetails(shown[+tr.dataset.i]); }; }); }
        function custom() {
          var x = box.querySelector('#lx').value, t = box.querySelector('#lt').value, u = box.querySelector('#lu').value, l = box.querySelector('#ll').value, ex = EXTRACT[x];
          var where = [];
          if (t !== '*') where.push("event_type = '" + t + "'"); if (u !== '*') where.push("origin.update_id = '" + u + "'"); if (l !== '*') where.push("level = '" + l + "'");
          box.querySelector('#lsql').innerHTML = code('SELECT timestamp, event_type, origin.flow_name, level, message' + (ex.get ? ',\n       ' + ex.label + ' AS value' : '') + '\nFROM event_log(TABLE(sdp_orders_silver))' + (where.length ? '\nWHERE ' + where.join('\n  AND ') : '') + '\nORDER BY timestamp;');
          shown = EVENTS.filter(function (e) { return (t === '*' || e.event_type === t) && (u === '*' || e.update_id === u) && (l === '*' || e.level === l); });
          var cols = ['timestamp', 'event_type', 'flow_name', 'level', 'message'].concat(ex.get ? ['value'] : []);
          box.querySelector('#lres').innerHTML = '<div class="sd-small">' + shown.length + ' rows</div>' + table(cols, shown.map(function (e) { var r = [e.timestamp.slice(11), e.event_type, e.flow_name, e.level, e.message]; if (ex.get) r.push(ex.get(e.details)); return r; }), function (r) { return r[3] === 'ERROR' ? 'sd-bad' : ''; });
          bindRows();
        }
        function preset(p) {
          box.querySelectorAll('#lp button').forEach(function (b) { b.classList.toggle('sd-on', b.dataset.p === p); });
          box.querySelector('#lqb').style.opacity = p === 'custom' ? 1 : 0.35;
          box.querySelector('#ldet').innerHTML = '<div class="sd-empty">Click a result row.</div>';
          if (p === 'custom') return custom();
          var sql, res = '';
          shown = [];
          if (p === 'history') {
            sql = "SELECT origin.update_id, min(timestamp) AS started,\n       max_by(details:update_progress.state, timestamp) AS final_state\nFROM event_log(TABLE(sdp_orders_silver))\nWHERE event_type = 'update_progress'\nGROUP BY origin.update_id\nORDER BY started DESC;";
            res = table(['update_id', 'started', 'final_state'], UPD.slice().reverse().map(function (u) { return [u.id, u.start, u.state]; }), function (r) { return r[2] === 'FAILED' ? 'sd-bad' : ''; });
          } else if (p === 'rows') {
            var good = UPD.filter(function (u) { return u.state === 'COMPLETED'; }).slice(-1)[0];
            sql = "SELECT origin.flow_name,\n       details:flow_progress.metrics.num_output_rows::bigint AS rows_written\nFROM event_log(TABLE(sdp_orders_silver))\nWHERE event_type = 'flow_progress'\n  AND details:flow_progress.status = 'COMPLETED'\n  AND origin.update_id = '" + good.id + "'   -- latest COMPLETED update\nORDER BY origin.flow_name;";
            shown = EVENTS.filter(function (e) { return e.event_type === 'flow_progress' && e.update_id === good.id; });
            res = table(['flow_name', 'rows_written'], shown.map(function (e) { return [e.flow_name, e.details.flow_progress.metrics.num_output_rows]; }));
          } else if (p === 'dq') {
            sql = "SELECT e.dataset, e.name AS expectation,\n       sum(e.passed_records) AS passed, sum(e.failed_records) AS failed\nFROM (\n  SELECT explode(from_json(details:flow_progress.data_quality.expectations,\n    'array<struct<name:string,dataset:string,passed_records:bigint,failed_records:bigint>>')) AS e\n  FROM event_log(TABLE(sdp_orders_silver))\n  WHERE event_type = 'flow_progress'\n)\nGROUP BY ALL ORDER BY failed DESC;";
            var agg = {};
            EVENTS.forEach(function (e) { var q = e.details.flow_progress && e.details.flow_progress.data_quality; if (q) q.expectations.forEach(function (x) { var a = agg[x.name] = agg[x.name] || [x.dataset, x.name, 0, 0]; a[2] += x.passed_records; a[3] += x.failed_records; }); });
            res = table(['dataset', 'expectation', 'passed', 'failed'], Object.keys(agg).map(function (k) { return agg[k]; }).sort(function (a, b) { return b[3] - a[3]; }), function (r) { return r[3] ? 'sd-warn' : ''; }) +
              '<div class="sd-small" style="margin-top:6px">Sums over all updates. The failed update ' + UPD[2].id + ' wrote no metrics: its flow never completed. Rows dropped in total: <b>' + EVENTS.reduce(function (a, e) { var q = e.details.flow_progress && e.details.flow_progress.data_quality; return a + (q ? q.dropped_records : 0); }, 0) + '</b>.</div>';
          } else if (p === 'errors') {
            sql = "SELECT timestamp, origin.update_id, origin.flow_name, message, error\nFROM event_log(TABLE(sdp_orders_silver))\nWHERE level = 'ERROR'\nORDER BY timestamp DESC;";
            shown = EVENTS.filter(function (e) { return e.level === 'ERROR'; });
            res = table(['timestamp', 'update_id', 'flow_name', 'message'], shown.map(function (e) { return [e.timestamp.slice(11), e.update_id, e.flow_name, e.message]; }), function () { return 'sd-bad'; });
          } else if (p === 'lineage') {
            sql = "SELECT details:flow_definition.output_dataset AS output,\n       details:flow_definition.input_datasets AS inputs,\n       details:flow_definition.flow_type AS flow_type\nFROM event_log(TABLE(sdp_orders_silver))\nWHERE event_type = 'flow_definition';";
            shown = EVENTS.filter(function (e) { return e.event_type === 'flow_definition'; });
            res = lineage() + table(['output', 'inputs', 'flow_type'], shown.map(function (e) { var d = e.details.flow_definition; return [d.output_dataset, JSON.stringify(d.input_datasets), d.flow_type]; }));
          }
          box.querySelector('#lsql').innerHTML = code(sql);
          box.querySelector('#lres').innerHTML = res;
          bindRows();
        }
        function lineage() {
          var col = { 'files: retail/fact_orders': 0, 'files: retail/dim_product': 0, 'files: retail/dim_customer': 0 }, nodes = {};
          FLOWS.forEach(function (f) { col[f.flow] = 1 + Math.max.apply(null, f.inputs.map(function (i) { return col[i] || 0; })); });
          var rows = {}, pos = {};
          Object.keys(col).forEach(function (n) { var c = col[n]; rows[c] = (rows[c] || 0) + 1; pos[n] = [10 + c * 165, 10 + (rows[c] - 1) * 42]; });
          var s = '';
          FLOWS.forEach(function (f) { f.inputs.forEach(function (i) { var a = pos[i], b = pos[f.flow]; s += '<path d="M' + (a[0] + 150) + ' ' + (a[1] + 15) + ' C ' + (a[0] + 160) + ' ' + (a[1] + 15) + ', ' + (b[0] - 10) + ' ' + (b[1] + 15) + ', ' + b[0] + ' ' + (b[1] + 15) + '"/>'; }); });
          Object.keys(pos).forEach(function (n) { var p = pos[n], f = FLOWS.filter(function (x) { return x.flow === n; })[0]; s += '<rect class="' + (f ? f.type : 'src') + '" x="' + p[0] + '" y="' + p[1] + '" width="150" height="30"/><text x="' + (p[0] + 6) + '" y="' + (p[1] + 19) + '">' + esc(n.replace('files: retail/', '📂 ').replace('sdp_', '')) + '</text>'; });
          var maxr = Math.max.apply(null, Object.keys(rows).map(function (k) { return rows[k]; }));
          return '<svg class="sd-lin" viewBox="0 0 ' + (10 + 4 * 165) + ' ' + (20 + maxr * 42) + '">' + s + '</svg>';
        }
        box.querySelectorAll('#lp button').forEach(function (b) { b.onclick = function () { preset(b.dataset.p); }; });
        ['#lx', '#lt', '#lu', '#ll'].forEach(function (s) { box.querySelector(s).onchange = function () { preset('custom'); }; });
        box.querySelector('#lt').value = 'flow_progress'; box.querySelector('#lx').value = 'rows';
        preset('custom');
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'sd-eventlog', q: 'You want the number of rows each expectation rejected, summed over the last week. Which events hold that number?',
          options: ["event_type = 'update_progress', in details:update_progress.state", "event_type = 'flow_progress', in details:flow_progress.data_quality.expectations", "event_type = 'flow_definition', in details:flow_definition.input_datasets", "level = 'ERROR' rows only"], correct: 1,
          why: 'Each completed flow writes a flow_progress event whose details contain data_quality: dropped_records and an array of expectations with passed_records and failed_records. Explode the array and sum.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 4 ── AUTO CDC lab
  var CEV = [
    { a: 1, t: 1, op: 'INSERT', id: 1, name: 'Anna', city: 'Budapest', tier: 'Bronze' },
    { a: 2, t: 2, op: 'INSERT', id: 2, name: 'Ben', city: 'Dublin', tier: 'Silver' },
    { a: 3, t: 3, op: 'UPDATE', id: 1, name: 'Anna', city: 'Budapest', tier: 'Silver' },
    { a: 4, t: 5, op: 'UPDATE', id: 2, name: 'Ben', city: 'London', tier: 'Silver' },
    { a: 5, t: 4, op: 'UPDATE', id: 2, name: 'Ben', city: 'Cork', tier: 'Silver' },
    { a: 6, t: 6, op: 'INSERT', id: 3, name: 'Chen', city: 'Berlin', tier: 'Bronze' },
    { a: 7, t: 8, op: 'DELETE', id: 3, name: null, city: null, tier: null },
    { a: 8, t: 9, op: 'UPDATE', id: 1, name: 'Anna', city: 'Vienna', tier: 'Silver' },
    { a: 9, t: 11, op: 'UPDATE', id: 1, name: 'Anna', city: 'Graz', tier: 'Gold' },
    { a: 10, t: 10, op: 'UPDATE', id: 1, name: 'Anna', city: 'Vienna', tier: 'Gold' }
  ];
  function cdcApply(evs, scd, useSeq, useDel) {
    var byKey = {};
    evs.forEach(function (e) { (byKey[e.id] = byKey[e.id] || []).push(e); });
    var out = [];
    Object.keys(byKey).sort().forEach(function (k) {
      var es = byKey[k].slice();
      if (useSeq) es.sort(function (x, y) { return x.t - y.t; });
      var isDel = function (e) { return useDel && e.op === 'DELETE'; };
      if (+scd === 1) {
        var last = es[es.length - 1];
        if (!isDel(last)) out.push([last.id, last.name, last.city, last.tier, 't' + last.t]);
      } else {
        es.forEach(function (e, i) {
          if (isDel(e)) return;
          var nxt = es[i + 1];
          out.push([e.id, e.name, e.city, e.tier, 't' + e.t, nxt ? 't' + nxt.t : null]);
        });
      }
    });
    return out;
  }
  SC.push({
    id: 'autocdc', icon: '🕰️', title: 'AUTO CDC lab', sub: 'Deliver change events one by one, some late. Switch SCD 1 and SCD 2, turn SEQUENCE BY and APPLY AS DELETE WHEN off, and compare with the right answer.',
    thumb: '<div class="sd-th"><span>t5</span><span class="bad">t4 late</span><i>→</i><span class="st">SCD 2</span></div>',
    steps: [
      function (el) {
        var box = h(title('Late events, deletes and <em>history</em>', 'The CRM sends changes. Arrival order (#) is not the true order (t). Deliver events and watch the target table.') +
          '<div class="sd-ctl">' + seg('cs', [['1', 'SCD Type 1'], ['2', 'SCD Type 2']], '2') + '<label><input type="checkbox" id="cseq" checked> SEQUENCE BY changed_at</label><label><input type="checkbox" id="cdel" checked> APPLY AS DELETE WHEN operation = \'DELETE\'</label></div>' +
          '<div class="sd-ctl"><button class="btn acc" id="cnext">📨 deliver next event</button><button class="btn" id="call">📨📨 deliver all</button><button class="btn" id="c0">↺ start over</button><span class="sd-kv">delivered <b id="cn"></b></span></div>' +
          '<div class="sd-g3"><div><span class="sd-lab">target table</span><div id="ctgt"></div><div class="verdict" id="cv"></div></div><div><span class="sd-lab">change feed (arrival order)</span><div class="sd-ev" id="cev"></div><div id="csql" style="margin-top:8px"></div></div></div>');
        el.appendChild(box);
        var n = 0, scd = '2';
        function draw(pop) {
          var seq = box.querySelector('#cseq').checked, del = box.querySelector('#cdel').checked, evs = CEV.slice(0, n);
          box.querySelector('#cn').textContent = n + ' of ' + CEV.length;
          box.querySelector('#cev').innerHTML = CEV.map(function (e, i) {
            var late = CEV.slice(0, i).some(function (x) { return x.id === e.id && x.t > e.t; });
            return '<div class="sd-e' + (i < n ? ' sd-done' : '') + (i === n ? ' sd-next' : '') + (late ? ' sd-late' : '') + '"><span>#' + e.a + '</span><b>t' + e.t + (late ? ' ⚠' : '') + '</b><span><span class="sd-op ' + e.op + '">' + e.op + '</span> id ' + e.id + (e.city ? ' · ' + e.city + ' · ' + e.tier : '') + '</span><span>' + (i < n ? '✓' : '') + '</span></div>';
          }).join('');
          var got = cdcApply(evs, scd, seq, del), right = cdcApply(evs, scd, true, true), rk = right.map(function (r) { return r.join('|'); });
          var cols = scd === '1' ? ['customer_id', 'name', 'city', 'tier', 'changed_at'] : ['customer_id', 'name', 'city', 'tier', '__START_AT', '__END_AT'];
          box.querySelector('#ctgt').innerHTML = table(cols, got, function (r) { return rk.indexOf(r.join('|')) < 0 ? 'sd-bad' : (scd === '2' && r[5] === null ? 'sd-new' : ''); });
          var wrong = got.filter(function (r) { return rk.indexOf(r.join('|')) < 0; }).length + right.filter(function (r) { return got.map(function (g) { return g.join('|'); }).indexOf(r.join('|')) < 0; }).length;
          var v = box.querySelector('#cv');
          if (!n) { v.className = 'verdict'; v.innerHTML = 'Empty target. Deliver the first event.'; }
          else if (wrong) { v.className = 'verdict bad'; v.innerHTML = '❌ Red rows differ from the correct result. ' + (!seq ? 'Without a sequence column the last <b>arriving</b> event wins, so a late, older event overwrites newer data. ' : '') + (!del ? 'Without APPLY AS DELETE WHEN a DELETE event is just another upsert: the customer stays, with NULL values. ' : ''); }
          else { v.className = 'verdict good'; v.innerHTML = scd === '1' ? '✅ One row per key with the values of its highest <span class="mono">changed_at</span>. Deleted keys are gone. No history.' : '✅ Every version is a row. <span class="mono">__START_AT</span> and <span class="mono">__END_AT</span> come from the sequence column; the current version has <span class="mono">__END_AT = NULL</span> (green). A late event is slotted into the right place in the history.'; }
          box.querySelector('#csql').innerHTML = code('CREATE FLOW customers_flow AS\nAUTO CDC INTO customers\nFROM STREAM(customer_changes)\nKEYS (customer_id)\n' + (del ? "APPLY AS DELETE WHEN operation = 'DELETE'\n" : '-- (no delete rule)\n') + (seq ? 'SEQUENCE BY changed_at\n' : '-- (no SEQUENCE BY: not allowed in real AUTO CDC)\n') + 'COLUMNS * EXCEPT (operation)\nSTORED AS SCD TYPE ' + scd + ';');
          if (pop) { var t = box.querySelector('#ctgt table'); if (t) t.classList.add('sd-pop'); }
        }
        onSeg(box, 'cs', function (v) { scd = v; draw(); });
        box.querySelector('#cseq').onchange = function () { draw(); };
        box.querySelector('#cdel').onchange = function () { draw(); };
        box.querySelector('#cnext').onclick = function () { if (n < CEV.length) { n++; draw(true); } };
        box.querySelector('#call').onclick = function () { n = CEV.length; draw(true); };
        box.querySelector('#c0').onclick = function () { n = 0; draw(); };
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'sd-cdc', q: 'In an SCD Type 2 target built by AUTO CDC, how do you select the current version of every customer?',
          options: ['WHERE __START_AT = max(__START_AT)', 'WHERE __END_AT IS NULL', "WHERE operation <> 'DELETE'", 'WHERE is_current = true'], correct: 1,
          why: 'AUTO CDC adds __START_AT and __END_AT. The open version has no end yet, so __END_AT IS NULL. Deleted customers have no open version at all.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 5 ── modes: triggered vs continuous, development vs production
  var ARR = [7, 22, 41, 58, 66, 95, 121, 150, 171], END = 180, ERR = 60;
  function simulate(trig, every, prod, err) {
    var runs = [], done = {}, stopped = null;
    function process(start, dur, fail) {
      var r = { s: start, e: start + dur, fail: fail }; runs.push(r);
      return r;
    }
    if (trig === 'trig') {
      for (var t = every; t <= END; t += every) {
        var fail = err && t <= ERR && ERR < t + 4;
        var r = process(t, 4, fail);
        if (fail && prod) { process(r.e + 1, 4, false); ARR.forEach(function (a) { if (a <= t && done[a] === undefined) done[a] = r.e + 5; }); }
        else if (!fail) ARR.forEach(function (a) { if (a <= t && done[a] === undefined) done[a] = r.e; });
      }
    } else {
      if (err && !prod) { runs.push({ s: 0, e: ERR, fail: false }); runs.push({ s: ERR, e: ERR + 1, fail: true }); stopped = ERR; }
      else if (err && prod) { runs.push({ s: 0, e: ERR, fail: false }); runs.push({ s: ERR, e: ERR + 1, fail: true }); runs.push({ s: ERR + 2, e: END, fail: false }); }
      else runs.push({ s: 0, e: END, fail: false });
      ARR.forEach(function (a) {
        if (stopped !== null && a >= stopped) return;
        var d = a + 1; if (err && prod && a <= ERR + 2 && a + 1 >= ERR) d = ERR + 3; done[a] = d;
      });
    }
    var cmp = runs.reduce(function (s, r) { return s + (Math.min(r.e, END) - r.s); }, 0);
    var lat = ARR.map(function (a) { return done[a] === undefined ? null : done[a] - a; });
    return { runs: runs, done: done, cmp: cmp, lat: lat, stopped: stopped };
  }
  SC.push({
    id: 'modes', icon: '⏱️', title: 'Triggered or continuous, development or production', sub: 'Nine files land in three hours. Choose how the pipeline runs, inject a short outage, and compare latency, compute time and what happens after a failure.',
    thumb: '<div class="sd-th"><span>⏰ triggered</span><i>vs</i><span>♾️ continuous</span><span class="warn">dev</span><span class="ok">prod</span></div>',
    steps: [
      function (el) {
        var box = h(title('Fresh data or <em>cheap compute?</em>', 'Each dot is a file landing. Purple bars are the pipeline running. Green lines show how long each file waited until it was in the tables.') +
          '<div class="sd-ctl"><span class="sd-lab">pipeline mode:</span>' + seg('mt', [['trig', '⏰ triggered'], ['cont', '♾️ continuous']], 'trig') + '<span id="mevery">' + seg('me', [['30', 'every 30 min'], ['60', 'every hour']], '30', 'sm') + '</span></div>' +
          '<div class="sd-ctl"><span class="sd-lab">environment:</span>' + seg('md', [['dev', '🧪 development'], ['prod', '🚀 production']], 'prod') + '<label><input type="checkbox" id="merr"> ⚡ a transient error at minute ' + ERR + ' (storage hiccup)</label></div>' +
          '<div id="mtl"></div><div class="sd-ctl"><span class="sd-lab">now:</span><input type="range" id="mnow" min="0" max="' + END + '" value="' + END + '" style="width:340px"><span class="sd-kv">minute <b id="mnv"></b></span><span class="sd-kv">files in the tables <b id="min"></b></span></div>' +
          '<div class="sd-ctl"><span class="sd-kv">avg wait <b id="mavg"></b></span><span class="sd-kv">worst wait <b id="mmax"></b></span><span class="sd-kv">compute minutes <b id="mcmp"></b></span></div><div class="verdict" id="mv"></div>' +
          '<table class="dt2 mini" style="margin-top:8px;font-size:13px"><tr><th></th><th>🧪 development mode</th><th>🚀 production mode</th></tr><tr><td>after an error</td><td>no automatic retries: you see the error at once</td><td>retries the update, restarts compute on recoverable errors</td></tr><tr><td>classic compute</td><td>kept running between updates for fast iteration</td><td>released when the update ends</td></tr><tr><td>use it for</td><td>building and debugging in the editor</td><td>scheduled and continuous runs</td></tr></table>');
        el.appendChild(box);
        var mode = 'trig', every = 30, env = 'prod';
        function draw() {
          var err = box.querySelector('#merr').checked, r = simulate(mode, every, env === 'prod', err), now = +box.querySelector('#mnow').value;
          box.querySelector('#mevery').style.visibility = mode === 'trig' ? 'visible' : 'hidden';
          var W = 900, x = function (m) { return 30 + m / END * (W - 50); }, s = '';
          s += '<line class="sd-axis" x1="30" y1="120" x2="' + (W - 20) + '" y2="120"/>';
          for (var m = 0; m <= END; m += 30) s += '<text x="' + (x(m) - 6) + '" y="138">' + m + '</text>';
          r.runs.forEach(function (u) { s += '<rect class="sd-cmp' + (u.fail ? ' fail' : '') + '" x="' + x(u.s) + '" y="70" width="' + Math.max(3, x(Math.min(u.e, END)) - x(u.s)) + '" height="26" rx="5"/>'; if (u.fail) s += '<text x="' + (x(u.s) - 4) + '" y="64" style="fill:#bf3b2f">💥 failed</text>'; });
          ARR.forEach(function (a, i) {
            var d = r.done[a], y = 22 + (i % 3) * 14;
            s += '<circle cx="' + x(a) + '" cy="' + y + '" r="5" fill="' + (d !== undefined && d <= now ? '#2f8a57' : a <= now ? '#d1682e' : '#cfc6b0') + '"/>';
            if (a <= now) s += '<line class="sd-lat' + (d === undefined || d > now ? ' wait' : '') + '" x1="' + x(a) + '" y1="' + y + '" x2="' + x(Math.min(d === undefined ? END : d, now)) + '" y2="' + y + '"/>';
          });
          if (r.stopped !== null) s += '<text x="' + (x(r.stopped) + 8) + '" y="112" style="fill:#bf3b2f">stopped: waiting for you to restart it</text>';
          s += '<line class="sd-now" x1="' + x(now) + '" y1="10" x2="' + x(now) + '" y2="124"/>';
          box.querySelector('#mtl').innerHTML = '<svg class="sd-tl" viewBox="0 0 ' + W + ' 145">' + s + '</svg>';
          var lat = r.lat.filter(function (v) { return v !== null; }), lost = r.lat.length - lat.length;
          box.querySelector('#mnv').textContent = now;
          box.querySelector('#min').textContent = ARR.filter(function (a) { return r.done[a] !== undefined && r.done[a] <= now; }).length + ' of ' + ARR.filter(function (a) { return a <= now; }).length;
          box.querySelector('#mavg').textContent = lat.length ? Math.round(lat.reduce(function (a, b) { return a + b; }, 0) / lat.length) + ' min' : '-';
          box.querySelector('#mmax').textContent = lost ? 'never (' + lost + ' files)' : Math.max.apply(null, lat) + ' min';
          box.querySelector('#mcmp').textContent = r.cmp + ' of ' + END;
          var v = box.querySelector('#mv');
          if (err && env === 'dev' && mode === 'cont') { v.className = 'verdict bad'; v.innerHTML = 'Development mode does not retry. The continuous pipeline stops at the error, and every later file waits until somebody restarts it. Production mode would have retried and kept going.'; }
          else if (err && env === 'dev') { v.className = 'verdict bad'; v.innerHTML = 'The update at minute ' + ERR + ' fails and is <b>not retried</b> in development mode. Its files wait for the next scheduled update. In production the update is retried right away.'; }
          else if (err) { v.className = 'verdict good'; v.innerHTML = 'Production mode retries the failed update automatically. The outage costs a few minutes, not a whole schedule interval.'; }
          else if (mode === 'cont') { v.className = 'verdict'; v.innerHTML = 'Continuous: every file is in the tables about a minute after it lands, but compute runs the whole ' + END + ' minutes, even when no file comes.'; }
          else { v.className = 'verdict'; v.innerHTML = 'Triggered: each update processes what has landed, then stops. Compute runs only ' + r.cmp + ' minutes, but a file can wait up to a whole interval. A longer interval saves more and waits longer.'; }
        }
        onSeg(box, 'mt', function (v) { mode = v; draw(); });
        onSeg(box, 'me', function (v) { every = +v; draw(); });
        onSeg(box, 'md', function (v) { env = v; draw(); });
        box.querySelector('#merr').onchange = draw;
        box.querySelector('#mnow').oninput = draw;
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'sd-modes', q: 'A dashboard must show orders within a minute of their arrival, all day. Which settings fit?',
          options: ['Triggered, development mode, scheduled every minute', 'Continuous, production mode', 'Triggered, production mode, scheduled daily', 'Continuous, development mode'], correct: 1,
          why: 'Continuous mode keeps the pipeline running and processes data as it arrives. Production mode retries on errors. Development mode is for building, not for an always-on workload.' }));
      }
    ]
  });
})();
