/* Ingestion storyboard: getting data into Unity Catalog tables with Lakeflow Connect.
   One real simulator per frame, then a quick check. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc;
  var SC = window.IG_SCENES = [];

  // ---------------------------------------------------------------- helpers
  var KW = /\b(CREATE|OR|REPLACE|REFRESH|STREAMING|TABLE|AS|SELECT|FROM|STREAM|WHERE|INSERT|INTO|VALUES|COPY|FILEFORMAT|FORMAT_OPTIONS|COPY_OPTIONS|IF|NOT|EXISTS|MERGE|WITH|SCHEMA|EVOLUTION|USING|ON|WHEN|MATCHED|THEN|UPDATE|SET|DELETE|AND|BY|SOURCE|QUALIFY|ORDER|DESC|OVER|PARTITION|CAST|LATERAL|VIEW|import|from|True|False|None)\b/g;
  function code(src) {
    var s = esc(src).replace(/(--[^\n]*|#[^\n]*)/g, '<span class="cm">$1</span>');
    s = s.replace(/('[^'\n]*'|"[^"\n]*")(?![^<]*<\/span>)/g, '<span class="st">$1</span>');
    s = s.replace(KW, function (m) { return '<span class="kw">' + m + '</span>'; });
    return '<div class="ig-code"><pre class="code">' + s + '</pre></div>';
  }
  function seg(name, opts, cur) {
    return '<span class="ig-segb" data-seg="' + name + '">' + opts.map(function (o) {
      return '<button data-v="' + o[0] + '"' + (String(o[0]) === String(cur) ? ' class="ig-on"' : '') + '>' + o[1] + '</button>';
    }).join('') + '</span>';
  }
  function onSeg(box, name, fn) {
    box.querySelectorAll('[data-seg="' + name + '"] button').forEach(function (b) {
      b.onclick = function () {
        box.querySelectorAll('[data-seg="' + name + '"] button').forEach(function (x) { x.classList.toggle('ig-on', x === b); });
        fn(b.dataset.v);
      };
    });
  }
  function chk(id, label, on) { return '<label class="ig-chk"><input type="checkbox" id="' + id + '"' + (on ? ' checked' : '') + '> ' + label + '</label>'; }
  function cell(v, cls) {
    if (v === null || v === undefined) return '<td class="ig-null' + (cls ? ' ' + cls : '') + '">NULL</td>';
    return '<td' + (cls ? ' class="' + cls + '"' : '') + '>' + esc(v) + '</td>';
  }
  function fmt(n) { return n.toLocaleString('en-US'); }
  function quizStep(q) { return function (el, api) { el.appendChild(h(title('Quick check'))); el.appendChild(api.quiz(q)); }; }

  // ════════════════════════════════════════════════════════════════ 1 ── the ingestion menu
  var RUNGS = [
    ['🔌', 'Managed connector', 'SaaS apps and databases. UI or API setup, a pipeline does the rest.'],
    ['📂', 'Standard connector', 'Files in cloud storage (Auto Loader, COPY INTO, read_files) and message buses (Kafka, Kinesis).'],
    ['⬆️', 'Upload files (Add data)', 'A file from your laptop into a volume or straight into a table.'],
    ['🤝', 'Partner Connect', 'A partner tool (Fivetran, Qlik, Informatica…) for sources with no native connector.'],
    ['🛠️', 'Custom and other', 'Lakehouse Federation, Open Sharing and Marketplace, Zerobus, your own API or JDBC code.']
  ];
  var MSRC = [
    ['saas', '🏢 Salesforce / Workday (SaaS app)'], ['db', '🗄️ SQL Server / PostgreSQL database'], ['files', '📂 Files in cloud storage (S3, ADLS, GCS)'],
    ['events', '📨 Kafka / Kinesis events'], ['laptop', '💻 A CSV on my laptop'], ['niche', '🧩 A niche app with no connector'],
    ['wh', '🏛️ Another warehouse I only want to query'], ['partner', '🎁 A partner\'s dataset']
  ];
  function recommend(src, freq, chg) {
    var r = { layer: 0, tool: '', mode: '', why: '', code: '' };
    var inc = freq === 'cont' ? 'streaming' : freq === 'once' ? 'batch (one full load)' : 'incremental batch';
    if (src === 'saas') {
      r.tool = 'Managed SaaS connector → ingestion pipeline → streaming tables';
      r.mode = freq === 'once' ? 'batch: the first run is a full snapshot' : 'incremental batch: only changed records after the first full load';
      r.why = 'The connector calls the app\'s API for you: authentication through a Unity Catalog connection, paging, API limits, incremental cursors' + (chg === 'upd' ? ', updates and deletes' : '') + '. No gateway is needed. Schedule the ingestion pipeline or run it as a task in a job.';
      r.code = '-- no code: Data Ingestion → Salesforce → pick objects → destination catalog.schema\n-- the result is a pipeline that writes streaming tables, e.g.\nSELECT * FROM main.crm_bronze.account;';
    } else if (src === 'db') {
      r.tool = 'Managed database connector: ingestion gateway + ingestion pipeline';
      r.mode = freq === 'once' ? 'batch: an initial snapshot (but the connector can keep going)' : 'incremental: change data capture (CDC) from the database log';
      r.why = 'The ingestion gateway runs on classic compute close to the database, reads ' + (chg === 'upd' ? 'inserts, updates and deletes' : 'new rows') + ' from the change log and stages them in a volume. A serverless ingestion pipeline applies them to streaming tables. The database is read once, gently.';
      r.code = '-- set up in the UI or with the API / a bundle:\n--   connection (UC) → gateway (classic) → staging volume\n--   → ingestion pipeline (serverless) → streaming tables';
    } else if (src === 'files') {
      r.layer = 1;
      if (freq === 'once') {
        r.tool = 'read_files + CREATE TABLE AS (CTAS)'; r.mode = 'batch';
        r.why = 'One load, no state needed. Re-running it reads every file again, which is fine for a one-off.';
        r.code = "CREATE OR REPLACE TABLE orders_bronze AS\nSELECT *, _metadata.file_name AS source_file\nFROM read_files('/Volumes/shop/raw/orders/', format => 'csv', header => true);";
      } else {
        r.tool = freq === 'cont' ? 'Auto Loader, continuously (streaming table or readStream)' : 'Streaming table with Auto Loader (or COPY INTO)';
        r.mode = freq === 'cont' ? 'streaming' : 'incremental batch: only new files, scheduled';
        r.why = 'Auto Loader remembers every file it loaded in a checkpoint and scales to millions of files. COPY INTO is the simple SQL option for thousands of files.' + (chg === 'upd' ? ' Files only append: land changes in bronze as they are, then apply them with MERGE INTO or AUTO CDC downstream.' : '');
        r.code = "CREATE OR REFRESH STREAMING TABLE orders_bronze" + (freq === 'daily' ? "\nSCHEDULE EVERY 1 DAY" : '') + "\nAS SELECT *, _metadata.file_name AS source_file\nFROM STREAM read_files('/Volumes/shop/raw/orders/', format => 'csv');";
      }
    } else if (src === 'events') {
      r.layer = 1; r.tool = 'Kafka / Kinesis source in a streaming table or Structured Streaming';
      r.mode = freq === 'cont' ? 'streaming' : 'incremental batch (availableNow / scheduled refresh)';
      r.why = 'A message bus is a stream already. Read it with offsets in a checkpoint; the value usually arrives as base64 or binary and is decoded in bronze.' + (chg === 'upd' ? ' Events describing changes are applied later with MERGE or AUTO CDC.' : '');
      r.code = "CREATE OR REFRESH STREAMING TABLE clicks_bronze AS\nSELECT CAST(value AS STRING) AS raw, timestamp\nFROM STREAM read_kafka(bootstrapServers => 'broker:9092', subscribe => 'clicks');";
    } else if (src === 'laptop') {
      r.layer = 2; r.tool = 'Add data → Upload files (to a volume or as a new table)'; r.mode = 'batch, by hand';
      r.why = freq === 'once' ? 'Perfect for a one-off file: drag and drop, check the preview, create the table.' : 'Uploading by hand every ' + (freq === 'cont' ? 'minute' : 'day') + ' is not a pipeline. Let the source write the file to cloud storage or a volume, and load it with Auto Loader.';
      r.code = "-- after uploading to a volume:\nSELECT * FROM read_files('/Volumes/shop/raw/uploads/targets.csv', format => 'csv', header => true);";
    } else if (src === 'niche') {
      r.layer = freq === 'cont' ? 4 : 3; r.tool = freq === 'cont' ? 'Zerobus (direct write API) or your own streaming code' : 'Partner Connect (e.g. Fivetran), else custom API code in a job';
      r.mode = freq === 'cont' ? 'streaming (the app pushes events)' : inc;
      r.why = freq === 'cont' ? 'If the app can push events, Zerobus writes them straight into a table without a message bus. Otherwise write a small Python job.' : 'No managed connector: check Partner Connect first. Your own Python that calls the API is the last resort: you own paging, retries and state.';
      r.code = freq === 'cont' ? '# the app sends records to the Zerobus endpoint of a table\n# (SDK call, no Kafka in between)' : '# a Python task in a Lakeflow job\nrows = call_api(since=last_cursor)\nspark.createDataFrame(rows).write.mode("append").saveAsTable("app_bronze")';
    } else if (src === 'wh') {
      r.layer = 4; r.tool = 'Lakehouse Federation: query it in place'; r.mode = 'no copy (query time)';
      r.why = 'If you only want to query, do not copy: a foreign catalog in Unity Catalog points to the other system. ' + (freq !== 'once' ? 'If queries get slow or frequent, materialize the hot tables with a scheduled load.' : '');
      r.code = "SELECT * FROM pg_sales.public.orders   -- a foreign catalog\nWHERE order_date >= '2026-11-01';";
    } else {
      r.layer = 4; r.tool = 'Databricks Marketplace / Open Sharing (Delta Sharing)'; r.mode = 'no copy (shared live)';
      r.why = 'The provider shares tables; you mount them as a catalog. The data stays live with the provider and nothing is copied.';
      r.code = "SELECT * FROM partner_weather.daily.city_temperature LIMIT 10;";
    }
    return r;
  }
  SC.push({
    id: 'menu', icon: '🧭', title: 'The ingestion menu', sub: 'Pick a source, how often and what changes. See which Lakeflow Connect option fits, from most managed to most custom.',
    thumb: '<div class="ig-th"><span class="c">🔌 managed</span><span>📂 files</span><span>⬆️ upload</span><span>🛠️ custom</span></div>',
    steps: [
      function (el) {
        var st = { src: 'files', freq: 'daily', chg: 'ins' };
        var box = h(title('Where does the data <em>come from?</em>') + '<div class="ig-g2b"><div><div class="ig-srcs" id="ms">' + MSRC.map(function (s) { return '<button data-k="' + s[0] + '">' + s[1] + '</button>'; }).join('') + '</div>' +
          '<div class="ig-ctl mt"><span class="ig-lab">how often</span>' + seg('freq', [['once', 'once'], ['daily', 'daily'], ['cont', 'continuously']], st.freq) + '</div>' +
          '<div class="ig-ctl"><span class="ig-lab">changes</span>' + seg('chg', [['ins', 'new rows only'], ['upd', 'updates and deletes too']], st.chg) + '</div></div>' +
          '<div><div class="ig-small">most managed (top) → most custom (bottom)</div><div class="ig-ladder" id="ml">' + RUNGS.map(function (l) { return '<div class="ig-rung"><b>' + l[0] + ' ' + l[1] + '</b> · ' + l[2] + '</div>'; }).join('') + '</div>' +
          '<div id="mr"></div></div></div>');
        el.appendChild(box);
        function draw() {
          box.querySelectorAll('#ms button').forEach(function (b) { b.classList.toggle('ig-on', b.dataset.k === st.src); });
          var r = recommend(st.src, st.freq, st.chg);
          box.querySelectorAll('#ml .ig-rung').forEach(function (n, i) { n.classList.toggle('ig-lit', i === r.layer); });
          box.querySelector('#mr').innerHTML = '<div class="ig-verd good ig-pop"><b>' + r.tool + '</b><br><span class="ig-mode">' + r.mode + '</span> ' + r.why + '</div>' + code(r.code);
        }
        box.querySelectorAll('#ms button').forEach(function (b) { b.onclick = function () { st.src = b.dataset.k; draw(); }; });
        onSeg(box, 'freq', function (v) { st.freq = v; draw(); });
        onSeg(box, 'chg', function (v) { st.chg = v; draw(); });
        draw();
      },
      function (el) {
        el.appendChild(h(title('Three ways to move data', 'The method is about <em>what each run reads</em>, not about the tool.') +
          '<table class="ig-t ig-wrapt" style="font-size:13.5px"><tr><th></th><th>batch</th><th>incremental batch</th><th>streaming</th></tr>' +
          '<tr><td>each run reads</td><td>everything</td><td>only what is new since last time</td><td>new data, continuously</td></tr>' +
          '<tr><td>remembers state</td><td>no</td><td>yes (loaded files, checkpoint, cursor)</td><td>yes (checkpoint)</td></tr>' +
          '<tr><td>typical tools</td><td>CTAS + read_files, spark.read</td><td>COPY INTO, Auto Loader availableNow, scheduled streaming table</td><td>Auto Loader, Kafka, continuous pipeline</td></tr>' +
          '<tr><td>latency</td><td>hours</td><td>minutes to hours</td><td>seconds</td></tr></table>' +
          '<div class="callout sk thin">Whatever the path, the result is a <b>Unity Catalog</b> table (usually your bronze layer), and raw files live in <b>volumes</b>: <span class="mono">/Volumes/&lt;catalog&gt;/&lt;schema&gt;/&lt;volume&gt;/…</span></div>'));
      },
      quizStep({ id: 'ig-menu', q: 'A team needs 25 PostgreSQL tables in the lakehouse every hour, including updates and deletes. The database sits in a private network. What fits best?',
        options: ['A nightly CTAS over a JDBC read', 'A managed database connector: an ingestion gateway near the database plus an ingestion pipeline', 'Upload CSV exports with Add data', 'Lakehouse Federation, because it copies the data'], correct: 1,
        why: 'The database connector reads the change log through a gateway that runs inside the reachable network, so only changes travel. Federation queries in place and copies nothing; uploads and nightly full reads miss the hourly need.' })
    ]
  });

  // ════════════════════════════════════════════════════════════════ 2 ── the loader lab
  var LDR = [
    ['ctas', '📦 CTAS + read_files', "CREATE OR REPLACE TABLE o_ctas AS\nSELECT * FROM read_files('/Volumes/shop/raw/orders/')"],
    ['ins', '➕ INSERT INTO … read_files', "INSERT INTO o_ins\nSELECT * FROM read_files('/Volumes/shop/raw/orders/')"],
    ['copy', '📋 COPY INTO', "COPY INTO o_copy FROM '/Volumes/shop/raw/orders/'\nFILEFORMAT = CSV"],
    ['auto', '🌊 Auto Loader (streaming table)', "CREATE OR REFRESH STREAMING TABLE o_auto\nAS SELECT * FROM STREAM read_files('/Volumes/shop/raw/orders/')"]
  ];
  SC.push({
    id: 'loaders', icon: '📂', title: 'Run it again: the loader lab', sub: 'One landing folder, four loaders. Land files, add a column, overwrite a file, delete a checkpoint: who re-reads, who duplicates, who fails?',
    thumb: '<div class="ig-th"><span class="bad">INSERT: dupes</span><span class="ok">COPY: new</span><span class="ok">Auto: new</span><span class="y">CTAS: all</span></div>',
    steps: [
      function (el) {
        var box = h(title('Same folder, <em>four loaders</em>', 'Every file holds 1,000 orders. Land files, then run one loader or all four, again and again.') +
          '<div class="ig-ctl"><button class="btn" id="lnew">📄 a new file lands</button><button class="btn" id="lcol">📄 a file with a new column (coupon)</button><button class="btn" id="lover">✏️ part_1.csv is overwritten</button>' +
          '<button class="btn acc" id="lall">▶ run all four</button><button class="btn" id="lrst">↺ start over</button></div>' +
          '<div class="ig-box"><h4>📁 /Volumes/shop/raw/orders/</h4><div class="ig-files" id="lfiles"></div></div>' +
          '<div class="ig-ctl"><span class="ig-lab">COPY INTO options</span>' + chk('lforce', "'force' = 'true'", false) + chk('lmerge', "'mergeSchema' = 'true'", false) + '</div>' +
          '<div class="ig-g4" id="lcards"></div><div class="ig-verd" id="lv"></div>');
        el.appendChild(box);
        var st;
        function T() { return { chunks: [], cols: false, hist: [], read: [], err: '', ran: false }; }
        function reset() {
          st = { files: [{ n: 'part_1.csv', v: 1, x: false }, { n: 'part_2.csv', v: 1, x: false }], ctas: T(), ins: T(), copy: T(), auto: T(), copyDone: {}, ck: { seen: {}, batch: 0 } };
          st.ctas.created = st.ins.created = false;
        }
        reset();
        function key(f) { return f.n + '@' + f.v; }
        function anyX(files) { return files.some(function (f) { return f.x; }); }
        function totals(t) {
          var seen = {}, tot = 0, dup = 0;
          t.chunks.forEach(function (c) { tot += 1000; if (seen[c]) dup += 1000; seen[c] = 1; });
          return [tot, dup];
        }
        function run(k) {
          var t = st[k], files = st.files.slice(); t.err = ''; t.read = []; t.skipped = []; t.ran = true;
          if (k === 'ctas') {
            t.chunks = files.map(key); t.read = files.map(function (f) { return f.n; }); t.cols = anyX(files);
            t.hist.push('CREATE OR REPLACE TABLE AS SELECT · ' + fmt(files.length * 1000) + ' rows');
          } else if (k === 'ins') {
            if (t.hist.length && anyX(files) && !t.cols) { t.err = '[INSERT_COLUMN_ARITY_MISMATCH] too many data columns: coupon is not in o_ins. Nothing written.'; return; }
            if (!t.hist.length) t.cols = anyX(files);
            files.forEach(function (f) { t.chunks.push(key(f)); t.read.push(f.n); });
            t.hist.push('WRITE (append) · ' + fmt(files.length * 1000) + ' rows');
          } else if (k === 'copy') {
            var force = box.querySelector('#lforce').checked, merge = box.querySelector('#lmerge').checked;
            var todo = files.filter(function (f) { return force || !st.copyDone[f.n]; });
            t.skipped = files.filter(function (f) { return todo.indexOf(f) < 0; }).map(function (f) { return f.n; });
            if (todo.some(function (f) { return f.x; }) && !t.cols && !merge) { t.err = '[COPY_INTO_SCHEMA_MISMATCH_WITH_TARGET_TABLE] the files have a column coupon that o_copy does not. Set mergeSchema. Nothing loaded.'; return; }
            todo.forEach(function (f) { t.chunks.push(key(f)); t.read.push(f.n); st.copyDone[f.n] = 1; if (f.x) t.cols = true; });
            t.hist.push('COPY INTO · ' + fmt(todo.length * 1000) + ' rows' + (force ? ' (force)' : ''));
          } else {
            var newF = files.filter(function (f) { return !st.ck.seen[f.n]; });
            t.skipped = files.filter(function (f) { return newF.indexOf(f) < 0; }).map(function (f) { return f.n; });
            var evolved = newF.some(function (f) { return f.x; }) && !t.cols;
            newF.forEach(function (f) { t.chunks.push(key(f)); t.read.push(f.n); st.ck.seen[f.n] = 1; if (f.x) t.cols = true; });
            if (newF.length) { st.ck.batch++; t.hist.push('STREAMING UPDATE · ' + fmt(newF.length * 1000) + ' rows'); }
            t.note = evolved ? 'New column coupon: the stream stopped once, saved the new schema and restarted (the pipeline retries for you).' : '';
          }
        }
        function draw() {
          var lastRead = {};
          ['ctas', 'ins', 'copy', 'auto'].forEach(function (k) { st[k].read.forEach(function (n) { lastRead[n] = 1; }); });
          box.querySelector('#lfiles').innerHTML = st.files.map(function (f) {
            return '<span class="ig-fchip' + (f.x ? ' ig-x' : f.v > 1 ? ' ig-v2' : '') + '">' + f.n + (f.x ? ' +coupon' : '') + (f.v > 1 ? ' (v' + f.v + ', changed)' : '') + '</span>';
          }).join('');
          box.querySelector('#lcards').innerHTML = LDR.map(function (l) {
            var t = st[l[0]], tt = totals(t);
            var chips = t.read.map(function (n) { return '<span class="ig-fchip ig-rd">' + n + '</span>'; }).join('') + (t.skipped || []).map(function (n) { return '<span class="ig-fchip ig-sk">' + n + '</span>'; }).join('');
            var extra = '';
            if (l[0] === 'auto') {
              var b = st.ck.batch, seen = Object.keys(st.ck.seen);
              extra = '<div class="ig-ckpt">_checkpoint/<br>offsets/' + (b ? '0…' + (b - 1) : '(empty)') + ' · commits/' + (b ? '0…' + (b - 1) : '(empty)') + '<br>file state: <b>' + (seen.length ? seen.join(', ') : 'none') + '</b></div>' +
                '<button class="btn" data-ck="1" style="font-size:12.5px;padding:2px 8px;margin-top:4px">🗑️ delete the checkpoint</button>';
            }
            return '<div class="ig-ldr"><h4>' + l[1] + '</h4><div class="ig-st">' + esc(l[2]).replace(/\n/g, '<br>') + '</div>' +
              '<button class="btn" data-run="' + l[0] + '" style="font-size:13px;padding:3px 10px">▶ run</button>' +
              '<div class="ig-small" style="margin-top:4px">last run read:</div><div class="ig-files" style="min-height:22px">' + (chips || '<span class="ig-empty">' + (t.err ? 'run failed' : t.ran ? 'nothing new' : 'not run yet') + '</span>') + '</div>' +
              (t.err ? '<div class="ig-err">' + esc(t.err) + '</div>' : '') +
              '<div><span class="ig-big">' + fmt(tt[0]) + '</span> rows' + (tt[1] ? ' · <span class="ig-dupn">' + fmt(tt[1]) + ' duplicates</span>' : '') + (t.cols ? ' · <span class="mono" style="font-size:12px">+coupon</span>' : '') + '</div>' +
              (t.note ? '<div class="ig-small">' + t.note + '</div>' : '') + extra +
              '<div class="ig-hist">' + (t.hist.length ? t.hist.slice(-3).map(function (x, i) { return 'v' + (t.hist.length - Math.min(3, t.hist.length) + i + (l[0] === 'ctas' ? 0 : 1)) + ' ' + x; }).join('<br>') : 'DESCRIBE HISTORY: (no table yet)') + '</div></div>';
          }).join('');
          box.querySelectorAll('[data-run]').forEach(function (b) { b.onclick = function () { run(b.dataset.run); verdict(b.dataset.run); draw(); }; });
          var ck = box.querySelector('[data-ck]');
          if (ck) ck.onclick = function () { st.ck = { seen: {}, batch: 0 }; box.querySelector('#lv').className = 'ig-verd bad'; box.querySelector('#lv').innerHTML = 'Checkpoint deleted. Auto Loader has <b>forgotten every file</b>: the next run loads all of them again into the same table. Never delete a checkpoint to "fix" a stream.'; draw(); };
        }
        function verdict(k) {
          var v = box.querySelector('#lv'), t = k ? st[k] : null;
          if (t && t.err) { v.className = 'ig-verd bad'; v.innerHTML = 'The run failed and wrote nothing. ' + (k === 'copy' ? 'Tick mergeSchema and run again.' : 'INSERT INTO has no memory and no schema evolution here.'); return; }
          var d = ['ctas', 'ins', 'copy', 'auto'].map(function (x) { return totals(st[x]); });
          v.className = 'ig-verd ' + (d[1][1] || d[2][1] || d[3][1] ? 'warn' : 'good');
          v.innerHTML = 'Rows: CTAS <b>' + fmt(d[0][0]) + '</b> · INSERT <b>' + fmt(d[1][0]) + '</b> · COPY INTO <b>' + fmt(d[2][0]) + '</b> · Auto Loader <b>' + fmt(d[3][0]) + '</b>. CTAS always rebuilds from every file; INSERT appends every file again; COPY INTO and Auto Loader only read files they have not seen (by name: an overwritten file is skipped).';
        }
        box.querySelector('#lnew').onclick = function () { st.files.push({ n: 'part_' + (st.files.length + 1) + '.csv', v: 1, x: false }); draw(); };
        box.querySelector('#lcol').onclick = function () { st.files.push({ n: 'part_' + (st.files.length + 1) + '.csv', v: 1, x: true }); draw(); };
        box.querySelector('#lover').onclick = function () { st.files[0].v++; draw(); };
        box.querySelector('#lall').onclick = function () { ['ctas', 'ins', 'copy', 'auto'].forEach(run); var e = ['ctas', 'ins', 'copy', 'auto'].filter(function (k) { return st[k].err; }); if (e.length) verdict(e[0]); else verdict(); draw(); };
        box.querySelector('#lrst').onclick = function () { reset(); box.querySelector('#lv').className = 'ig-verd'; box.querySelector('#lv').innerHTML = 'Two files are waiting. Run the loaders.'; draw(); };
        box.querySelector('#lv').innerHTML = 'Two files are waiting. Run the loaders.';
        draw();
      },
      function (el) {
        el.appendChild(h(title('What each loader remembers') + '<table class="ig-t ig-wrapt" style="font-size:13.5px"><tr><th></th><th>CTAS + read_files</th><th>INSERT INTO … SELECT</th><th>COPY INTO</th><th>Auto Loader / streaming table</th></tr>' +
          '<tr><td>re-run reads</td><td>all files (rebuilds)</td><td>all files (appends!)</td><td>new files only</td><td>new files only</td></tr>' +
          '<tr><td>state lives in</td><td>nothing</td><td>nothing</td><td>the target table\'s log</td><td>the checkpoint (RocksDB)</td></tr>' +
          '<tr><td>idempotent</td><td>yes (replace)</td><td><b>no</b></td><td>yes</td><td>yes</td></tr>' +
          '<tr><td>new column</td><td>re-inferred</td><td>fails</td><td><span class="mono">mergeSchema</span></td><td>evolution modes</td></tr>' +
          '<tr><td>reload on purpose</td><td>—</td><td>—</td><td><span class="mono">\'force\' = \'true\'</span></td><td>full refresh / new checkpoint</td></tr>' +
          '<tr><td>scale</td><td>small</td><td>small</td><td>thousands of files</td><td>millions of files</td></tr></table>' +
          '<div class="callout sk thin">A changed file with the <b>same name</b> is not loaded again by COPY INTO or Auto Loader (by default). Land new data as new files.</div>'));
      },
      quizStep({ id: 'ig-loaders', q: 'Auto Loader has loaded 40 files. Someone deletes its checkpoint folder and the job runs again. What happens?',
        options: ['Nothing: the table remembers the files', 'All 40 files are loaded again and the table gets duplicates', 'The job fails until the checkpoint is restored', 'Only the newest file is loaded'], correct: 1,
        why: 'The list of loaded files lives in the checkpoint, not in the table. Without it Auto Loader starts from scratch and appends everything again.' })
    ]
  });

  // ════════════════════════════════════════════════════════════════ 3 ── read_files options playground
  var PRESETS = {
    suppliers: { file: 'suppliers.csv', text: 'supplier_id|supplier_name|country|rating|since\nS01|Nordic Paper AB|SE|4.6|2019-04-01\nS02|Danube Ceramics|HU|4.1|2021-09-15\nS03|"Lisboa Textiles, Lda"|PT|3.8|2020-01-20\nS04|Alpine Glassworks|AT||2023-06-30' },
    products: { file: 'products.csv', text: 'product_id,product_name,category,unit_price,launched_on\n101,Trail Mug,Kitchen,12.50,2025-03-01\n102,"Desk Lamp, LED",Home,34.90,2025-04-15\n103,Notebook A5,Books,$4.20,2025-05-02\n104,Phone Stand,Electronics,n/a,2025-05-20\n105,Water Bottle,Kitchen,18.00,20/06/2025' },
    prices: { file: 'price_list.csv', text: 'product_id;valid_from;list_price;currency\n1;2026-10-01;12.90;EUR\n2;2026-10-01;4.50;EUR\n3;2026-10-01;19,90;EUR\n4;2026-10-01;129.00;EUR' }
  };
  function parseCsv(text, sep) {
    var rows = [], row = [], f = '', q = false, i = 0, c, any = false;
    for (; i < text.length; i++) {
      c = text[i];
      if (q) { if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c; continue; }
      if (c === '"' && f === '') { q = true; any = true; }
      else if (c === sep) { row.push(f); f = ''; any = true; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(f); if (row.length > 1 || row[0] !== '') rows.push(row); row = []; f = ''; any = false; }
      else { f += c; any = true; }
    }
    if (any || f !== '' || row.length) { row.push(f); if (row.length > 1 || row[0] !== '') rows.push(row); }
    return rows;
  }
  function validDate(v) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v); if (!m) return false; var d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])); return d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3]; }
  function fits(v, t) {
    t = t.toUpperCase();
    if (t === 'STRING') return true;
    if (t === 'INT') return /^[+-]?\d+$/.test(v) && Math.abs(+v) <= 2147483647;
    if (t === 'BIGINT' || t === 'LONG') return /^[+-]?\d+$/.test(v);
    if (t === 'DOUBLE' || t === 'FLOAT' || /^DECIMAL/.test(t)) return /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v);
    if (t === 'BOOLEAN') return /^(true|false)$/i.test(v);
    if (t === 'DATE') return validDate(v);
    if (t === 'TIMESTAMP') return validDate(v.slice(0, 10)) && /^\d{4}-\d{2}-\d{2}([ T]\d{2}:\d{2}(:\d{2})?)?$/.test(v);
    return true;
  }
  function inferType(vals) {
    var nn = vals.filter(function (v) { return v !== ''; });
    if (!nn.length) return 'STRING';
    var order = ['INT', 'BIGINT', 'DOUBLE', 'BOOLEAN', 'DATE', 'TIMESTAMP'];
    for (var i = 0; i < order.length; i++) if (nn.every(function (v) { return fits(v, order[i]); })) return order[i];
    return 'STRING';
  }
  function convert(v, t) {
    t = t.toUpperCase();
    if (t === 'INT' || t === 'BIGINT' || t === 'LONG') return String(parseInt(v, 10));
    if (t === 'DOUBLE' || t === 'FLOAT') return String(parseFloat(v));
    if (t === 'BOOLEAN') return v.toLowerCase();
    return v;
  }
  function parseDDL(s) {
    var out = [];
    s.split(',').forEach(function (p) { var m = /^\s*`?([\w]+)`?\s+([\w()]+)\s*$/.exec(p); if (m) out.push([m[1], m[2].toUpperCase()]); });
    return out;
  }
  SC.push({
    id: 'options', icon: '🎛️', title: 'read_files options playground', sub: 'Raw CSV on the left, options in the middle, the table you get on the right. Find out what header, sep, schema, schemaHints and rescuedDataColumn really do.',
    thumb: '<div class="ig-th"><span>sep</span><span>header</span><span>schema</span><span class="y">_rescued_data</span></div>',
    steps: [
      function (el) {
        var st = { preset: 'products', sep: ',', header: 'false', infer: 'true', useSchema: false, ddl: 'product_id INT, product_name STRING, category STRING, unit_price DOUBLE, launched_on DATE', hints: '', rescue: true, mode: 'PERMISSIVE' };
        var box = h(title('One file, <em>many tables</em>', 'Start with the defaults (comma, no header). Then fix the options until the table looks right, and watch where bad values go.') +
          '<div class="ig-g3" style="grid-template-columns:0.9fr 0.95fr 1.45fr"><div><div class="ig-ctl" style="margin-top:0"><span class="ig-lab">file</span>' + seg('pre', [['suppliers', 'suppliers |'], ['products', 'products ,'], ['prices', 'price list ;']], st.preset) + '</div>' +
          '<textarea class="ig-ta" id="ota" spellcheck="false" wrap="off"></textarea><div class="ig-small">Edit the text: the table updates as you type.</div></div>' +
          '<div><div class="ig-opt"><span>sep</span>' + seg('sep', [[',', ' , '], ['|', ' | '], [';', ' ; ']], st.sep) +
          '<span>header</span>' + seg('hdr', [['false', 'false'], ['true', 'true']], st.header) +
          '<span>inferColumnTypes</span>' + seg('inf', [['true', 'true'], ['false', 'false']], st.infer) +
          '<span>schema</span>' + chk('osch', 'explicit schema', false) + '<span></span><input class="ig-in" id="oddl">' +
          '<span>schemaHints</span><input class="ig-in" id="ohint" placeholder="e.g. unit_price DOUBLE">' +
          '<span>rescuedDataColumn</span>' + chk('ores', '_rescued_data <small id="oresn"></small>', true) +
          '<span>mode</span>' + seg('mode', [['PERMISSIVE', 'PERMISSIVE'], ['DROPMALFORMED', 'DROPMAL…'], ['FAILFAST', 'FAILFAST']], st.mode) + '</div></div>' +
          '<div><div id="oout"></div><div id="ov"></div><div id="osql"></div></div></div>');
        el.appendChild(box);
        var ta = box.querySelector('#ota'), ddl = box.querySelector('#oddl'), hint = box.querySelector('#ohint');
        ta.value = PRESETS[st.preset].text; ddl.value = st.ddl;
        function draw() {
          st.useSchema = box.querySelector('#osch').checked; var rEl = box.querySelector('#ores');
          if (st.useSchema) { rEl.disabled = false; rEl.checked = st.rescue; } else { rEl.disabled = true; rEl.checked = true; }
          box.querySelector('#oresn').textContent = st.useSchema ? '' : '(auto)'; st.ddl = ddl.value; st.hints = hint.value;
          ddl.disabled = !st.useSchema; hint.disabled = st.useSchema; box.querySelector('[data-seg="inf"]').style.opacity = st.useSchema ? .4 : 1;
          var file = PRESETS[st.preset].file, path = '/Volumes/shop/raw/' + file;
          var rows = parseCsv(ta.value, st.sep), names, data, cols, rescueOn;
          if (!rows.length) { box.querySelector('#oout').innerHTML = '<div class="ig-empty">empty file</div>'; return; }
          var width = rows[0].length;
          if (st.header === 'true') { names = rows[0].map(function (n, i) { return n.trim() === '' ? '_c' + i : n.trim(); }); data = rows.slice(1); }
          else { names = rows[0].map(function (_, i) { return '_c' + i; }); data = rows; }
          if (st.useSchema) {
            cols = parseDDL(st.ddl); rescueOn = st.rescue;
            if (!cols.length) { box.querySelector('#oout').innerHTML = '<div class="ig-err">[PARSE_SYNTAX_ERROR] the schema string is not valid DDL</div>'; return; }
          } else {
            var hints = {}; parseDDL(st.hints).forEach(function (p) { hints[p[0].toLowerCase()] = p[1]; });
            cols = names.map(function (n, i) {
              var vals = data.map(function (r) { return r[i] === undefined ? '' : r[i]; });
              return [n, hints[n.toLowerCase()] || (st.infer === 'true' ? inferType(vals) : 'STRING'), !!hints[n.toLowerCase()]];
            });
            rescueOn = true;
          }
          var out = [], lost = 0, resc = 0, dropped = 0, fail = '';
          data.forEach(function (r, ri) {
            var row = [], bad = {}, nbad = 0, badCells = {};
            cols.forEach(function (c, i) {
              var v = r[i];
              if (v === undefined || v === '') { row.push(null); return; }
              if (fits(v, c[1])) row.push(convert(v, c[1]));
              else { row.push(null); bad[st.header === 'true' && !st.useSchema ? c[0] : c[0]] = v; badCells[i] = 1; nbad++; }
            });
            var extra = r.length > cols.length;
            if (extra && rescueOn) { for (var j = cols.length; j < r.length; j++) { bad[st.header === 'true' && names[j] ? names[j] : '_c' + j] = r[j]; nbad++; } }
            if (nbad && !rescueOn || (extra && !rescueOn)) {
              if (st.mode === 'FAILFAST') { if (!fail) fail = 'Malformed record found in record ' + (ri + 1) + ': ' + r.join(st.sep); return; }
              if (st.mode === 'DROPMALFORMED') { dropped++; return; }
              lost += nbad;
            }
            if (nbad && rescueOn) { bad._file_path = path; resc += nbad; }
            out.push({ row: row, bad: nbad ? bad : null, cells: badCells });
          });
          var html;
          if (fail) html = '<div class="ig-err">[MALFORMED_RECORD_IN_PARSING] FAILFAST: ' + esc(fail) + '<br>The whole query fails, no rows.</div>';
          else {
            html = '<div class="ig-wrap"><table class="ig-t"><tr>' + cols.map(function (c) { return '<th>' + esc(c[0]) + '<small>' + c[1] + (c[2] ? ' · hint' : '') + '</small></th>'; }).join('') + (rescueOn ? '<th class="ig-resc">_rescued_data<small>STRING</small></th>' : '') + '</tr>' +
              out.map(function (o) {
                return '<tr>' + o.row.map(function (v, i) { return cell(v, o.cells[i] ? 'ig-bad' : ''); }).join('') + (rescueOn ? (o.bad && rescueOn ? '<td class="ig-resc">' + esc(JSON.stringify(o.bad)) + '</td>' : '<td class="ig-null">NULL</td>') : '') + '</tr>';
              }).join('') + '</table></div>';
          }
          box.querySelector('#oout').innerHTML = html;
          var v = box.querySelector('#ov'), msgs = [];
          if (cols.length === 1 && width === 1 && ta.value.indexOf(st.sep === ',' ? '|' : ',') >= 0) msgs.push('Only <b>one column</b>: the separator is wrong for this file.');
          if (st.header === 'false' && data.length && data[0].some(function (x) { return /[a-z]_[a-z]|^[a-z_]+$/.test(x); })) msgs.push('The header line became a <b>data row</b> and columns are named _c0, _c1…: set <span class="mono">header => true</span>.');
          if (!st.useSchema && st.infer === 'true' && cols.some(function (c) { return c[1] === 'STRING' && !c[2] && data.some(function (r) { return /^[$\d]/.test(r[cols.indexOf(c)] || ''); }); })) msgs.push('A column that should be a number or date was inferred as <b>STRING</b>: one value does not fit, so the whole column falls back. Pin it with <span class="mono">schemaHints</span>.');
          if (resc) msgs.push('<b>' + resc + '</b> value(s) did not fit and were kept in <span class="mono">_rescued_data</span> (the column itself is NULL).');
          if (lost) msgs.push('<b style="color:var(--red)">' + lost + ' value(s) silently became NULL</b>: explicit schema without a rescued data column. The original text is lost.');
          if (dropped) msgs.push('<b>' + dropped + '</b> malformed row(s) dropped (DROPMALFORMED).');
          if (!msgs.length) msgs.push('Clean: every value fits its column.');
          v.className = 'ig-verd ' + (lost || fail ? 'bad' : msgs[0].indexOf('Clean') === 0 ? 'good' : 'warn'); v.innerHTML = msgs.join(' ');
          var opts = ["format => 'csv'"];
          if (st.sep !== ',') opts.push("sep => '" + st.sep + "'");
          if (st.header === 'true') opts.push('header => true');
          if (st.useSchema) { opts.push("schema => '" + st.ddl + "'"); if (st.rescue) opts.push("rescuedDataColumn => '_rescued_data'"); }
          else { if (st.infer === 'false') opts.push('inferColumnTypes => false'); if (st.hints.trim()) opts.push("schemaHints => '" + st.hints.trim() + "'"); }
          if (st.mode !== 'PERMISSIVE') opts.push("mode => '" + st.mode + "'");
          box.querySelector('#osql').innerHTML = code("SELECT * FROM read_files(\n  '" + path + "',\n  " + opts.join(',\n  ') + ')');
        }
        onSeg(box, 'pre', function (v) { st.preset = v; ta.value = PRESETS[v].text; draw(); });
        onSeg(box, 'sep', function (v) { st.sep = v; draw(); });
        onSeg(box, 'hdr', function (v) { st.header = v; draw(); });
        onSeg(box, 'inf', function (v) { st.infer = v; draw(); });
        onSeg(box, 'mode', function (v) { st.mode = v; draw(); });
        box.querySelector('#osch').onchange = draw; box.querySelector('#ores').onchange = function () { st.rescue = this.checked; draw(); };
        ta.oninput = draw; ddl.oninput = draw; hint.oninput = draw;
        draw();
      },
      function (el) {
        el.appendChild(h(title('The options that matter for CSV') + '<table class="ig-t ig-wrapt" style="font-size:13.5px"><tr><th>option</th><th>default</th><th>what it does</th></tr>' +
          '<tr><td>sep</td><td>,</td><td>the delimiter; wrong value = one big column</td></tr><tr><td>header</td><td>false</td><td>first line holds the names; without it columns are _c0, _c1…</td></tr>' +
          '<tr><td>inferColumnTypes</td><td>true</td><td>infer INT, DOUBLE, DATE… from all values; false = every column STRING</td></tr>' +
          '<tr><td>schema</td><td>—</td><td>you give every column and type: no inference pass, but no automatic _rescued_data either</td></tr>' +
          '<tr><td>schemaHints</td><td>—</td><td>pin the type of a few columns, infer the rest</td></tr><tr><td>rescuedDataColumn</td><td>_rescued_data when inferring</td><td>values that do not fit, as JSON with _file_path</td></tr>' +
          '<tr><td>mode</td><td>PERMISSIVE</td><td>DROPMALFORMED drops bad rows, FAILFAST fails the query</td></tr></table>' +
          code("-- read a rescued value back and repair it\nSELECT coalesce(unit_price, CAST(replace(_rescued_data:unit_price, '$', '') AS DOUBLE)) AS unit_price_fixed\nFROM products_bronze;")));
      },
      quizStep({ id: 'ig-options', q: 'You read a CSV with read_files and an explicit schema. A price column holds "$4.20" in one row. You did not set rescuedDataColumn. What do you get?',
        options: ['The query fails', 'price is NULL in that row and "$4.20" is lost', 'price is NULL and "$4.20" is kept in _rescued_data', 'price is the string "$4.20"'], correct: 1,
        why: 'With an explicit schema the rescued data column is only added when you ask for it. In the default PERMISSIVE mode the value that does not fit becomes NULL, and without a rescue column the original text is gone.' })
    ]
  });

  // ════════════════════════════════════════════════════════════════ 4 ── schema evolution modes
  var EMODES = [
    ['addNewColumns', 'addNewColumns', 'default without a schema: stop once, save the new schema, include the column after a restart'],
    ['rescue', 'rescue', 'the schema never changes; new columns go to _rescued_data'],
    ['failOnNewColumns', 'failOnNewColumns', 'stop and stay stopped until you change the schema or remove the file'],
    ['none', 'none', 'default when you pass a schema: new columns are ignored, silently']
  ];
  SC.push({
    id: 'evolve', icon: '🧬', title: 'Schema evolution modes', sub: 'An Auto Loader stream of sensor readings. A file with a new column arrives. Pick a mode, run, restart, and see the schema location and the table change.',
    thumb: '<div class="ig-th"><span class="bad">stream failed</span><i>→</i><span class="ok">+firmware</span></div>',
    steps: [
      function (el) {
        var box = h(title('A new column <em>arrives</em>', 'Readings land as JSON files with 2 rows each. The stream runs with <span class="mono">availableNow</span>: it processes what is new, then stops.') +
          '<div class="ig-ctl"><span class="ig-lab">mode</span>' + seg('em', EMODES.map(function (m) { return [m[0], m[1]]; }), 'addNewColumns') + '</div>' +
          '<div class="ig-small" id="emd"></div>' +
          '<div class="ig-ctl"><button class="btn" id="ef1">📄 file lands</button><button class="btn" id="ef2">📄 file with a NEW column firmware</button><button class="btn" id="ef3">📄 file with temperature "n/a"</button>' +
          '<button class="btn acc" id="erun">▶ run</button><button class="btn" id="erst">↺ start over</button></div>' +
          '<div class="ig-g2" style="grid-template-columns:minmax(0,1fr) minmax(0,1.25fr)"><div><div class="ig-box"><h4>📁 landing/readings/</h4><div class="ig-files" id="efiles"></div></div>' +
          '<div class="ig-status mt" id="estat"></div>' +
          '<div class="ig-box mt"><h4>🧬 _schemas/ (schemaLocation)</h4><div class="ig-schema" id="esch"></div><div id="efix"></div></div></div>' +
          '<div><div id="etbl"></div><div id="ecode"></div></div></div>');
        el.appendChild(box);
        var st;
        function reset() { st = { mode: 'addNewColumns', files: [{ n: 'r_001.json', k: 'base', done: false }], schemas: [['device_id BIGINT', 'event_ts STRING', 'temperature DOUBLE']], rows: [], status: ['', 'Not started. One file is waiting.'], fails: 0, seq: 0 }; }
        reset();
        function hasFw() { return st.schemas[st.schemas.length - 1].some(function (c) { return c.indexOf('firmware') === 0; }); }
        function mkRows(f) {
          var out = [];
          for (var i = 0; i < 2; i++) {
            st.seq++;
            var r = { device_id: 100 + (st.seq % 7), event_ts: '2026-11-03 09:' + String(10 + st.seq).slice(-2) + ':00', temperature: +(18 + (st.seq * 1.7) % 6).toFixed(1), firmware: undefined, resc: null, file: f.n };
            if (f.k === 'fw') {
              var fwv = 'v2.' + (st.seq % 3);
              if (hasFw()) r.firmware = fwv;
              else if (st.mode === 'rescue') r.resc = { firmware: fwv };
            }
            if (f.k === 'bad' && i === 0) { r.temperature = null; r.resc = { temperature: 'n/a' }; }
            if (r.resc) r.resc._file_path = '…/readings/' + f.n;
            out.push(r);
          }
          return out;
        }
        function run() {
          var todo = st.files.filter(function (f) { return !f.done; });
          if (!todo.length) { st.status = ['ok', 'SUCCEEDED · nothing new to process (0 files).']; return; }
          var newCol = todo.some(function (f) { return f.k === 'fw'; }) && !hasFw();
          if (newCol && st.mode === 'addNewColumns') {
            if (st.pending) {
              /* restarted after the schema was saved: cannot happen, schema already has the column */
            }
            st.schemas.push(st.schemas[st.schemas.length - 1].concat(['firmware STRING']));
            st.status = ['fail', 'FAILED · UnknownFieldException: new column firmware found. The new schema was saved to _schemas/' + (st.schemas.length - 1) + '. Restart the stream to continue.'];
            st.fails++; return;
          }
          if (newCol && st.mode === 'failOnNewColumns') {
            st.status = ['fail', 'FAILED · UnknownFieldException: new column firmware. The stream will fail on every run until you change the schema or remove the file.'];
            st.fails++; return;
          }
          var n = 0;
          todo.forEach(function (f) { st.rows = st.rows.concat(mkRows(f)); f.done = true; n++; });
          st.status = ['ok', 'SUCCEEDED · batch processed ' + n + ' file(s), ' + n * 2 + ' rows appended.' + (newCol && st.mode === 'none' ? ' firmware was ignored: nobody was told.' : '')];
        }
        function draw() {
          box.querySelector('#emd').innerHTML = '<b>' + st.mode + '</b>: ' + EMODES.filter(function (m) { return m[0] === st.mode; })[0][2] + '.';
          box.querySelector('#efiles').innerHTML = st.files.map(function (f) { return '<span class="ig-fchip' + (f.k === 'fw' ? ' ig-x' : f.k === 'bad' ? ' ig-v2' : '') + (f.done ? ' ig-rd' : '') + '">' + f.n + (f.k === 'fw' ? ' +firmware' : f.k === 'bad' ? ' "n/a"' : '') + (f.done ? ' ✓' : '') + '</span>'; }).join('');
          var s = box.querySelector('#estat'); s.className = 'ig-status ' + st.status[0]; s.innerHTML = st.status[1];
          box.querySelector('#erun').textContent = st.status[0] === 'fail' ? '↻ restart the stream' : '▶ run (availableNow)';
          box.querySelector('#esch').innerHTML = st.schemas.map(function (sc, i) { return '<div' + (i === st.schemas.length - 1 ? ' class="ig-cur"' : '') + '>_schemas/' + i + ' : ' + sc.join(', ') + '</div>'; }).join('');
          var fx = box.querySelector('#efix');
          fx.innerHTML = st.mode === 'failOnNewColumns' && st.status[0] === 'fail' ? '<div class="ig-ctl"><button class="btn" id="eadd">✍️ add firmware to the schema by hand</button><button class="btn" id="erm">🗑️ remove the file</button></div>' : '';
          if (fx.querySelector('#eadd')) {
            fx.querySelector('#eadd').onclick = function () { st.schemas.push(st.schemas[st.schemas.length - 1].concat(['firmware STRING'])); st.status = ['', 'Schema changed by hand. Restart the stream.']; draw(); };
            fx.querySelector('#erm').onclick = function () { st.files = st.files.filter(function (f) { return f.done || f.k !== 'fw'; }); st.status = ['', 'File removed from the landing folder. Restart the stream.']; draw(); };
          }
          var fw = hasFw(), rows = st.rows.slice(-8);
          box.querySelector('#etbl').innerHTML = '<div class="ig-small">readings_bronze · ' + st.rows.length + ' rows' + (st.rows.length > 8 ? ' (last 8 shown)' : '') + '</div><div class="ig-wrap"><table class="ig-t"><tr><th>device_id</th><th>event_ts</th><th>temperature</th>' + (fw ? '<th class="ig-newc">firmware</th>' : '') + '<th class="ig-resc">_rescued_data</th></tr>' +
            (rows.length ? rows.map(function (r) { return '<tr>' + cell(r.device_id) + cell(r.event_ts) + cell(r.temperature, r.temperature === null ? 'ig-bad' : '') + (fw ? cell(r.firmware === undefined ? null : r.firmware, 'ig-newc') : '') + (r.resc ? '<td class="ig-resc">' + esc(JSON.stringify(r.resc)) + '</td>' : '<td class="ig-null">NULL</td>') + '</tr>'; }).join('') : '<tr><td colspan="5" class="ig-null">no rows yet</td></tr>') + '</table></div>';
          box.querySelector('#ecode').innerHTML = code('(spark.readStream.format("cloudFiles")\n   .option("cloudFiles.format", "json")\n   .option("cloudFiles.schemaLocation", ckpt + "/schema")\n   .option("cloudFiles.schemaEvolutionMode", "' + st.mode + '")\n   .load("/Volumes/shop/raw/readings/")\n .writeStream.option("checkpointLocation", ckpt)\n   .trigger(availableNow=True)\n   .toTable("readings_bronze"))');
        }
        function add(k) { st.files.push({ n: 'r_' + String(st.files.length + 1).padStart(3, '0') + '.json', k: k, done: false }); draw(); }
        onSeg(box, 'em', function (v) { st.mode = v; if (st.status[0] === 'fail') st.status = ['', 'Mode changed. Run again.']; draw(); });
        box.querySelector('#ef1').onclick = function () { add('base'); };
        box.querySelector('#ef2').onclick = function () { add('fw'); };
        box.querySelector('#ef3').onclick = function () { add('bad'); };
        box.querySelector('#erun').onclick = function () { run(); draw(); };
        box.querySelector('#erst').onclick = function () { var m = st.mode; reset(); st.mode = m; draw(); };
        draw();
      },
      function (el) {
        el.appendChild(h(title('Modes at a glance') + '<table class="ig-t ig-wrapt" style="font-size:13.5px"><tr><th>schemaEvolutionMode</th><th>stream when firmware appears</th><th>table schema</th><th>the firmware values</th></tr>' +
          '<tr><td>addNewColumns</td><td>fails once, then works after a restart</td><td>+ firmware</td><td>in the new column (older rows NULL)</td></tr>' +
          '<tr><td>rescue</td><td>keeps running</td><td>unchanged</td><td>in _rescued_data</td></tr>' +
          '<tr><td>failOnNewColumns</td><td>fails until you act</td><td>unchanged</td><td>not loaded</td></tr>' +
          '<tr><td>none</td><td>keeps running</td><td>unchanged</td><td>dropped, silently</td></tr></table>' +
          list(['A type mismatch ("n/a" in a DOUBLE) never adds a column: the value goes to _rescued_data in every mode.', 'In a Lakeflow pipeline or a job with retries, the addNewColumns restart happens on its own.', 'Pin types you know with cloudFiles.schemaHints; infer the rest with cloudFiles.inferColumnTypes.'])));
      },
      quizStep({ id: 'ig-evolve', q: 'An Auto Loader stream uses the default mode and no explicit schema. A file brings a new column. What happens on this run?',
        options: ['The column is ignored', 'The stream stops with an error, the new schema is saved, and after a restart the column is loaded', 'The column goes to _rescued_data and the stream continues', 'The stream keeps failing until you edit the schema'], correct: 1,
        why: 'Without a schema the default is addNewColumns: the stream fails once on purpose, writes the evolved schema to the schema location, and includes the column when it restarts.' })
    ]
  });

  // ════════════════════════════════════════════════════════════════ 5 ── JSON shape lab
  var EVENTS = [
    { event_id: 'e1', event_type: 'add_to_cart', device: { os: 'iOS', app_version: '5.2.1' }, geo: { city: 'Vienna', country: 'AT' }, items: [{ product_id: 3, qty: 1, price: 12.5 }, { product_id: 7, qty: 2, price: 4.2 }] },
    { event_id: 'e2', event_type: 'page_view', device: { os: 'Android', app_version: '5.1.0' }, geo: { city: 'Budapest', country: 'HU' }, items: [] },
    { event_id: 'e3', event_type: 'purchase', device: { os: 'iOS', app_version: '5.2.1' }, geo: { city: 'Berlin', country: 'DE' }, items: [{ product_id: 12, qty: 1, price: 89.5 }], experiment: { name: 'blue_button', variant: 'B' } },
    { event_id: 'e4', event_type: 'login', device: { os: 'Web', app_version: null }, geo: { city: 'Paris', country: 'FR' } }
  ];
  function jget(o, path) {
    var parts = path.replace(/\[(\d+)\]/g, '.$1').split('.'), cur = o;
    for (var i = 0; i < parts.length; i++) { if (cur === null || cur === undefined) return undefined; cur = cur[parts[i]]; }
    return cur;
  }
  function sqlType(v) { return typeof v === 'number' ? (Number.isInteger(v) ? 'BIGINT' : 'DOUBLE') : typeof v === 'boolean' ? 'BOOLEAN' : Array.isArray(v) ? 'ARRAY<' + (v.length ? sqlType(v[0]) : 'STRING') + '>' : v && typeof v === 'object' ? 'STRUCT<' + Object.keys(v).sort().map(function (k) { return k + ': ' + sqlType(v[k]); }).join(', ') + '>' : 'STRING'; }
  var JPATHS = [['device.os', 'STRING'], ['items[0].price', 'DOUBLE'], ['geo.city', 'STRING'], ['experiment.variant', 'STRING'], ['#items', 'INT']];
  SC.push({
    id: 'json', icon: '🧩', title: 'JSON shape lab', sub: 'Decode a Kafka-style payload, then query the same events as STRING, STRUCT and VARIANT. Finish with explode vs explode_outer.',
    thumb: '<div class="ig-th"><span>STRING</span><span class="c">STRUCT</span><span class="y">VARIANT</span></div>',
    steps: [
      function (el) {
        var stage = 0;
        var box = h(title('Step 0: the payload is <em>base64</em>', 'Events from a message bus often arrive wrapped: metadata columns plus a <span class="mono">value</span> that is base64 text. Decode it in two steps.') +
          '<div class="ig-ctl"><button class="btn" id="jb1">unbase64(value)</button><button class="btn" id="jb2">CAST(… AS STRING)</button><button class="btn" id="jb0">↺</button></div><div id="jout"></div><div id="jsql"></div>');
        el.appendChild(box);
        function b64(s) { return btoa(unescape(encodeURIComponent(s))); }
        function hex(s) { var o = ''; for (var i = 0; i < Math.min(s.length, 18); i++) o += s.charCodeAt(i).toString(16).toUpperCase().padStart(2, '0'); return "X'" + o + "…'"; }
        function draw() {
          var head = ['key', 'topic', 'offset', stage === 0 ? 'value <small>STRING (base64)</small>' : stage === 1 ? 'unbase64(value) <small>BINARY</small>' : 'raw <small>STRING (JSON)</small>'];
          box.querySelector('#jout').innerHTML = '<div class="ig-wrap"><table class="ig-t"><tr>' + head.map(function (x) { return '<th>' + x + '</th>'; }).join('') + '</tr>' + EVENTS.map(function (e, i) {
            var j = JSON.stringify(e), v = stage === 0 ? b64(j).slice(0, 60) + '…' : stage === 1 ? hex(j) : j;
            return '<tr><td>' + b64('session-' + (40 + i)) + '</td><td>shop.web</td><td>' + (1200 + i) + '</td><td class="ig-pop" style="white-space:normal;word-break:break-all;max-width:640px">' + esc(v) + '</td></tr>';
          }).join('') + '</table></div>';
          var sql = stage === 0 ? "SELECT key, topic, offset, value\nFROM read_files('/Volumes/shop/raw/kafka/', format => 'json')" : stage === 1 ? 'SELECT unbase64(value) AS value_bin   -- BINARY: bytes, not text yet\nFROM web_events_raw' : 'SELECT CAST(unbase64(value) AS STRING) AS raw   -- readable JSON text\nFROM web_events_raw';
          box.querySelector('#jsql').innerHTML = code(sql) + (stage === 2 ? '<div class="ig-verd good">Now <span class="mono">raw</span> is a JSON string. Keep it in bronze as it is, then choose how to query it: next step.</div>' : '');
        }
        box.querySelector('#jb1').onclick = function () { stage = Math.max(stage, 1); draw(); };
        box.querySelector('#jb2').onclick = function () { if (stage >= 1) stage = 2; else { stage = 0; } draw(); if (stage < 2) box.querySelector('#jsql').insertAdjacentHTML('beforeend', '<div class="ig-verd bad">Decode first: CAST of the base64 text gives the same base64 text back.</div>'); };
        box.querySelector('#jb0').onclick = function () { stage = 0; draw(); };
        draw();
      },
      function (el) {
        var st = { rep: 'STRING', path: 'device.os', sample: 'e1' };
        var box = h(title('STRING, STRUCT or <em>VARIANT?</em>', 'The same four events. Pick a representation and a path. Watch the type, the NULLs and the errors.') +
          '<div class="ig-ctl"><span class="ig-lab">column type</span>' + seg('rep', [['STRING', 'STRING'], ['STRUCT', 'STRUCT'], ['VARIANT', 'VARIANT']], st.rep) +
          '<span class="ig-lab" style="margin-left:10px">path</span><span class="ig-paths" id="jp">' + JPATHS.map(function (p) { return '<button data-p="' + p[0] + '">' + (p[0] === '#items' ? 'number of items' : p[0]) + '</button>'; }).join('') + '</span></div>' +
          '<div id="jsamp"></div><div class="ig-g2" style="grid-template-columns:1.1fr 1fr"><div id="jres"></div><div id="jcode"></div></div><div id="jv"></div>');
        el.appendChild(box);
        function expr() {
          var p = st.path;
          if (st.rep === 'STRING') return p === '#items' ? 'json_array_length(raw:items)' : 'raw:' + p;
          if (st.rep === 'STRUCT') return p === '#items' ? 'array_size(s.items)' : p === 'items[0].price' ? 'try_element_at(s.items, 1).price' : 's.' + p;
          return p === '#items' ? 'array_size(CAST(v:items AS ARRAY<VARIANT>))' : 'v:' + p + '::' + JPATHS.filter(function (x) { return x[0] === p; })[0][1];
        }
        function draw() {
          box.querySelectorAll('#jp button').forEach(function (b) { b.classList.toggle('ig-on', b.dataset.p === st.path); });
          var sample = EVENTS.filter(function (e) { return e.event_id === st.sample; })[0];
          var schema = sqlType(sample);
          box.querySelector('#jsamp').innerHTML = st.rep === 'STRUCT' ? '<div class="ig-ctl"><span class="ig-lab">schema_of_json from sample</span>' + seg('smp', [['e1', 'event e1'], ['e3', 'event e3']], st.sample) + '<span class="mono" style="font-size:11.5px">' + esc(schema) + '</span></div>' : '';
          if (st.rep === 'STRUCT') onSeg(box, 'smp', function (v) { st.sample = v; draw(); });
          var err = '', vals, type;
          if (st.rep === 'STRUCT' && st.path !== '#items' && jget(sample, st.path.replace(/\[\d+\].*/, '')) === undefined) err = '[FIELD_NOT_FOUND] No such struct field ' + st.path.split('.')[0] + ' in ' + Object.keys(sample).sort().join(', ') + '. The schema came from a sample without it: the key was dropped when parsing.';
          vals = EVENTS.map(function (e) {
            if (st.path === '#items') return Array.isArray(e.items) ? e.items.length : null;
            var v = jget(e, st.path); return v === undefined ? null : v;
          });
          type = st.rep === 'STRING' ? 'STRING' : st.path === '#items' ? 'INT' : JPATHS.filter(function (x) { return x[0] === st.path; })[0][1];
          var out = vals.map(function (v) { return v === null ? null : st.rep === 'STRING' ? String(v) : v; });
          box.querySelector('#jres').innerHTML = err ? '<div class="ig-err">' + esc(err) + '</div>' : '<table class="ig-t"><tr><th>event_id</th><th>' + esc(expr()) + '<small>' + type + '</small></th></tr>' + EVENTS.map(function (e, i) { return '<tr>' + cell(e.event_id) + cell(out[i] === null ? null : (type === 'STRING' && st.rep !== 'STRING' ? out[i] : out[i])) + '</tr>'; }).join('') + '</table>';
          var colDef = st.rep === 'STRING' ? 'raw  -- STRING' : st.rep === 'STRUCT' ? "from_json(raw, '" + schema + "') AS s" : 'parse_json(raw) AS v';
          box.querySelector('#jcode').innerHTML = code((st.rep === 'STRUCT' ? "-- schema_of_json('<sample>') gave the schema\n" : '') + 'SELECT event_id, ' + expr() + '\nFROM (SELECT ' + colDef + '\n      FROM web_events_bronze)');
          var notes = { STRING: 'Colon paths on a STRING always return <b>STRING</b>: cast them yourself. A missing key (experiment, items of e4) is just NULL. Flexible, but every query parses the text again.',
            STRUCT: 'Typed and fast, with dot paths. But the schema is fixed: keys that were not in the sample are <b>not there</b>. Try experiment.variant with sample e1, then e3. (try_element_at is 1-based and returns NULL for an empty array instead of failing.)',
            VARIANT: 'Keeps every key, stored in an efficient binary form. Paths return VARIANT; <span class="mono">::TYPE</span> casts. Missing keys are NULL, no error. Best default for changing JSON.' };
          var v = box.querySelector('#jv'); v.className = 'ig-verd ' + (err ? 'bad' : 'good'); v.innerHTML = notes[st.rep];
        }
        onSeg(box, 'rep', function (v) { st.rep = v; draw(); });
        box.querySelectorAll('#jp button').forEach(function (b) { b.onclick = function () { st.path = b.dataset.p; draw(); }; });
        draw();
      },
      function (el) {
        var fn = 'explode';
        var box = h(title('One row per item: <em>explode</em>', 'e2 has an empty array, e4 has no items at all. Who survives?') +
          '<div class="ig-ctl">' + seg('ex', [['explode', 'explode'], ['explode_outer', 'explode_outer']], fn) + '</div><div class="ig-g2"><div id="xres"></div><div id="xcode"></div></div><div id="xv"></div>');
        el.appendChild(box);
        function draw() {
          var rows = [];
          EVENTS.forEach(function (e) {
            var a = e.items;
            if (a && a.length) a.forEach(function (it) { rows.push([e.event_id, '{product_id: ' + it.product_id + ', qty: ' + it.qty + ', price: ' + it.price + '}', it.price]); });
            else if (fn === 'explode_outer') rows.push([e.event_id, null, null]);
          });
          box.querySelector('#xres').innerHTML = '<table class="ig-t"><tr><th>event_id</th><th>item<small>STRUCT</small></th><th>item.price<small>DOUBLE</small></th></tr>' + rows.map(function (r) { return '<tr' + (r[1] === null ? ' class="ig-upd"' : '') + '>' + cell(r[0]) + cell(r[1]) + cell(r[2]) + '</tr>'; }).join('') + '</table>';
          box.querySelector('#xcode').innerHTML = code('SELECT s.event_id, item, item.price\nFROM web_events_struct\nLATERAL VIEW ' + (fn === 'explode' ? 'explode' : 'OUTER explode') + '(s.items) t AS item\n-- or: SELECT s.event_id, ' + fn + '(s.items) AS item FROM web_events_struct');
          var v = box.querySelector('#xv'); v.className = 'ig-verd ' + (fn === 'explode' ? 'warn' : 'good');
          v.innerHTML = '<b>' + rows.length + ' rows</b> from 4 events. ' + (fn === 'explode' ? 'e2 (empty array) and e4 (NULL) <b>disappeared</b>: explode makes zero rows for them.' : 'Every event keeps at least one row: e2 and e4 get a NULL item.');
        }
        onSeg(box, 'ex', function (v) { fn = v; draw(); });
        draw();
      },
      quizStep({ id: 'ig-json', q: 'Events are parsed with from_json and a schema built by schema_of_json from one sample event. Later events carry a new key promo. What happens when you query s.promo?',
        options: ['It returns NULL for old events and the value for new ones', 'The query fails: promo is not a field of the struct', 'promo is moved to _rescued_data', 'from_json adds the field automatically'], correct: 1,
        why: 'A STRUCT has exactly the fields of its schema. Keys outside it are dropped when parsing, and referencing a missing field is an error. VARIANT (or a STRING with colon paths) would keep the new key.' })
    ]
  });

  // ════════════════════════════════════════════════════════════════ 6 ── MERGE INTO
  var TGT0 = [[1, 'Ann', 'Vienna', 'Gold'], [2, 'Bob', 'Berlin', 'Silver'], [3, 'Cy', 'Paris', 'Bronze'], [4, 'Dora', 'Madrid', 'Silver'], [5, 'Emil', 'Prague', 'Bronze'], [6, 'Fay', 'Dublin', 'Gold']];
  var SRC0 = [[2, 'Bob', 'Munich', 'Silver', 'UPDATE', 11, 120], [3, 'Cy', 'Paris', 'Bronze', 'DELETE', 12, null], [7, 'Gus', 'Milan', 'Bronze', 'INSERT', 13, 40], [8, 'Hal', 'Warsaw', 'Silver', 'DELETE', 14, 0]];
  var SRCDUP = [2, 'Bob', 'Munich', 'Gold', 'UPDATE', 15, 150];
  SC.push({
    id: 'merge', icon: '🔀', title: 'MERGE INTO upsert simulator', sub: 'A target table, a batch of changes, and the WHEN clauses you choose. Run it and see every row that was updated, inserted, deleted or skipped.',
    thumb: '<div class="ig-th"><span class="y">updated</span><span class="ok">inserted</span><span class="bad">deleted</span></div>',
    steps: [
      function (el) {
        var box = h(title('Apply a change batch <em>atomically</em>') +
          '<div class="ig-g2" style="grid-template-columns:1fr 1.2fr"><div>' +
          '<div class="ig-small"><b>source</b>: customer_changes (one batch)</div><div id="msrc"></div>' +
          '<div class="ig-ctl">' + chk('mdup', 'two rows for id 2', false) + chk('mxtra', 'extra column loyalty_points', false) + '</div>' +
          '<div class="ig-small" style="margin-top:6px"><b>clauses</b> (in this order)</div>' +
          '<div id="mcl"></div>' +
          '<div class="ig-ctl">' + chk('mswap', 'put UPDATE before DELETE', false) + chk('mdd', 'deduplicate the source (latest sequence_num)', false) + chk('mevo', 'WITH SCHEMA EVOLUTION', false) + '</div>' +
          '<div class="ig-ctl"><button class="btn acc" id="mrun">▶ run MERGE</button><button class="btn" id="mrst">↺ reset target</button></div></div>' +
          '<div><div class="ig-small"><b>target</b>: customers <span id="mver"></span></div><div id="mtgt"></div><div id="mmet"></div><div id="msql"></div></div></div>');
        el.appendChild(box);
        var CL = [['c_del', "WHEN MATCHED AND s.operation = 'DELETE' THEN DELETE", true], ['c_upd', 'WHEN MATCHED THEN UPDATE SET *', true], ['c_ins', "WHEN NOT MATCHED AND s.operation != 'DELETE' THEN INSERT *", true], ['c_nbs', 'WHEN NOT MATCHED BY SOURCE THEN DELETE', false]];
        box.querySelector('#mcl').innerHTML = CL.map(function (c) { return '<div>' + chk(c[0], '<span class="mono" style="font-size:12px">' + c[1] + '</span>', c[2]) + '</div>'; }).join('');
        var st;
        function reset() { st = { rows: TGT0.map(function (r) { return { v: r.slice(), ex: {}, tag: '' }; }), evo: [], ver: 1, metrics: null, err: '' }; }
        function exOf(r) { return { operation: r[4], sequence_num: r[5], loyalty_points: r[6] }; }
        reset();
        function src() {
          var s = SRC0.slice(); if (box.querySelector('#mdup').checked) s.splice(1, 0, SRCDUP);
          if (box.querySelector('#mdd').checked) { var best = {}; s.forEach(function (r) { if (!best[r[0]] || r[5] > best[r[0]][5]) best[r[0]] = r; }); s = s.filter(function (r) { return best[r[0]] === r; }); }
          return s;
        }
        function on(id) { return box.querySelector('#' + id).checked; }
        function sql() {
          var xtra = on('mxtra'), dd = on('mdd');
          var cls = CL.filter(function (c) { return on(c[0]); }).map(function (c) { return c[1]; });
          if (on('mswap')) { var a = cls.indexOf(CL[0][1]), b = cls.indexOf(CL[1][1]); if (a >= 0 && b >= 0) { cls[a] = CL[1][1]; cls[b] = CL[0][1]; } }
          return 'MERGE ' + (on('mevo') ? 'WITH SCHEMA EVOLUTION ' : '') + 'INTO customers t\nUSING ' + (dd ? '(SELECT * FROM customer_changes\n       QUALIFY row_number() OVER (PARTITION BY id\n               ORDER BY sequence_num DESC) = 1) s' : 'customer_changes s') + '\nON t.id = s.id\n' + cls.join('\n') + ';' + (xtra ? '\n-- source columns: id, name, city, tier, operation, sequence_num, loyalty_points' : '');
        }
        function run() {
          var s = src(), xtra = on('mxtra'), evo = on('mevo');
          var order = ['c_del', 'c_upd']; if (on('mswap')) order = ['c_upd', 'c_del'];
          var matched = order.filter(on), live = st.rows.filter(function (r) { return r.tag !== 'del' && r.tag !== 'skip'; });
          st.rows = live.map(function (r) { return { v: r.v, ex: r.ex, tag: '' }; });
          var ids = {}; s.forEach(function (r) { ids[r[0]] = (ids[r[0]] || 0) + 1; });
          if (matched.length && st.rows.some(function (r) { return ids[r.v[0]] > 1; })) {
            st.err = '[DELTA_MULTIPLE_SOURCE_ROW_MATCHING_TARGET_ROW_IN_MERGE] Cannot perform Merge as multiple source rows matched and attempted to modify the same target row (id 2). Nothing was changed.'; st.metrics = null; return;
          }
          st.err = '';
          if (evo) ['operation', 'sequence_num'].concat(xtra ? ['loyalty_points'] : []).forEach(function (c) { if (st.evo.indexOf(c) < 0) st.evo.push(c); });
          var m = { upd: 0, del: 0, ins: 0 }, seen = {};
          s.forEach(function (r) {
            var t = st.rows.filter(function (x) { return x.v[0] === r[0]; })[0];
            seen[r[0]] = 1;
            if (t) {
              for (var i = 0; i < matched.length; i++) {
                var c = matched[i];
                if (c === 'c_del' && r[4] === 'DELETE') { t.tag = 'del'; m.del++; return; }
                if (c === 'c_upd') { t.v = r.slice(0, 4); t.ex = exOf(r); t.tag = 'upd'; m.upd++; return; }
              }
            } else if (on('c_ins')) {
              if (r[4] === 'DELETE') { st.rows.push({ v: r.slice(0, 4), ex: exOf(r), tag: 'skip' }); return; }
              st.rows.push({ v: r.slice(0, 4), ex: exOf(r), tag: 'ins' }); m.ins++;
            } else st.rows.push({ v: r.slice(0, 4), ex: exOf(r), tag: 'skip' });
          });
          if (on('c_nbs')) st.rows.forEach(function (t) { if (!seen[t.v[0]] && t.tag === '') { t.tag = 'del'; m.del++; } });
          st.metrics = m; st.ver++;
        }
        function draw() {
          var s = src(), xtra = on('mxtra');
          box.querySelector('#msrc').innerHTML = '<table class="ig-t"><tr><th>id</th><th>name</th><th>city</th><th>tier</th><th>operation</th><th>seq</th>' + (xtra ? '<th class="ig-newc">loyalty_points</th>' : '') + '</tr>' +
            s.map(function (r) { var dup = s.filter(function (x) { return x[0] === r[0]; }).length > 1; return '<tr' + (dup ? ' class="ig-dup"' : '') + '>' + r.slice(0, 6).map(function (v) { return cell(v); }).join('') + (xtra ? cell(r[6], 'ig-newc') : '') + '</tr>'; }).join('') + '</table>';
          var lab = { upd: 'updated', ins: 'inserted', del: 'deleted', skip: 'source row skipped (not inserted)', '': 'untouched' };
          box.querySelector('#mver').innerHTML = '· version ' + st.ver;
          box.querySelector('#mtgt').innerHTML = '<table class="ig-t"><tr><th>id</th><th>name</th><th>city</th><th>tier</th>' + st.evo.map(function (c) { return '<th class="ig-newc">' + c + '</th>'; }).join('') + '<th></th></tr>' +
            st.rows.map(function (r) { return '<tr class="' + (r.tag ? 'ig-' + r.tag : '') + '">' + r.v.map(function (v) { return cell(v); }).join('') + st.evo.map(function (c) { var x = r.ex[c]; return cell(x === undefined ? null : x, 'ig-newc'); }).join('') + '<td style="font-family:var(--body);text-decoration:none">' + lab[r.tag] + '</td></tr>'; }).join('') + '</table>';
          var mm = box.querySelector('#mmet');
          if (st.err) mm.innerHTML = '<div class="ig-err">' + esc(st.err) + '</div>';
          else if (st.metrics) {
            var m = st.metrics;
            mm.innerHTML = '<div class="ig-verd good">num_affected_rows <b>' + (m.upd + m.del + m.ins) + '</b> · num_updated_rows <b>' + m.upd + '</b> · num_deleted_rows <b>' + m.del + '</b> · num_inserted_rows <b>' + m.ins + '</b>' +
              (xtra && !on('mevo') ? '<br>loyalty_points was <b>ignored</b>: SET * and INSERT * only fill the target\'s columns.' : '') + (st.evo.length && on('mevo') ? '<br>Schema evolved: <b>' + st.evo.join(', ') + '</b> added (NULL in rows the MERGE did not touch). SET * brought the helper columns too: select only the columns you want in USING.' : '') +
              (on('mswap') && on('c_del') ? '<br>UPDATE came first, so id 3 (operation DELETE) was <b>updated, not deleted</b>: the first matching WHEN MATCHED clause wins.' : '') + '</div>';
          } else mm.innerHTML = '';
          box.querySelector('#msql').innerHTML = code(sql());
        }
        box.querySelector('#mrun').onclick = function () { run(); draw(); };
        box.querySelector('#mrst').onclick = function () { reset(); draw(); };
        box.querySelectorAll('input[type=checkbox]').forEach(function (c) { c.onchange = draw; });
        draw();
      },
      function (el) {
        el.appendChild(h(title('MERGE rules worth remembering') + list([
          'ON decides matched or not matched. Each source row may match <b>at most one</b> target row, and each target row may be changed by at most one source row: deduplicate the source first.',
          'WHEN clauses are tried top to bottom; the first one whose condition is true wins. Put the conditional DELETE before the plain UPDATE.',
          '+WHEN NOT MATCHED BY SOURCE handles target rows missing from the source: use it only when the source is a full snapshot.',
          'UPDATE SET * and INSERT * map columns by name. Extra source columns are ignored unless you write MERGE WITH SCHEMA EVOLUTION.',
          '+The whole MERGE is one Delta commit: one new version, all or nothing.'])));
      },
      quizStep({ id: 'ig-merge', q: 'A change batch has two UPDATE rows for customer 42, and customer 42 exists in the target. Your MERGE has WHEN MATCHED THEN UPDATE SET *. What happens?',
        options: ['The later row wins', 'The earlier row wins', 'The MERGE fails because several source rows match one target row', 'Customer 42 is updated twice, creating a duplicate'], correct: 2,
        why: 'Delta refuses to guess: several source rows matching one target row is an error and nothing is committed. Keep the latest change per key first, for example with QUALIFY row_number() … = 1.' })
    ]
  });

  // ════════════════════════════════════════════════════════════════ 7 ── managed connectors
  SC.push({
    id: 'connectors', icon: '🏭', title: 'Managed connectors: SaaS vs database', sub: 'Change a row in Salesforce or SQL Server, then follow it through the connection, the gateway, the staging volume and the ingestion pipeline into a streaming table.',
    thumb: '<div class="ig-th"><span>🗄️ DB</span><i>→</i><span class="y">gateway</span><i>→</i><span class="c">pipeline</span></div>',
    steps: [
      function (el) {
        var st;
        var box = h(title('Follow one change <em>end to end</em>') +
          '<div class="ig-ctl"><span class="ig-lab">source</span>' + seg('ck', [['saas', '🏢 Salesforce (SaaS)'], ['db', '🗄️ SQL Server (database)']], 'db') + '</div>' +
          '<div class="ig-flow" id="cflow"></div>' +
          '<div class="ig-ctl"><button class="btn" id="cins">➕ insert a row</button><button class="btn" id="cupd">✏️ update a row</button><button class="btn" id="cdel">🗑️ delete a row</button>' +
          '<button class="btn acc" id="crun">▶ run the ingestion pipeline</button><button class="btn" id="crst">↺</button></div>' +
          '<div class="ig-g3"><div class="ig-box"><h4 id="csrch"></h4><div id="csrc"></div></div><div class="ig-box"><h4 id="cmidh"></h4><div class="ig-log" id="cmid"></div></div><div class="ig-box"><h4>🌊 main.sales_bronze.customers</h4><div id="ctgt"></div></div></div>' +
          '<div class="ig-verd" id="cv"></div>');
        el.appendChild(box);
        var NAMES = ['Acme GmbH', 'Birch Ltd', 'Corvo SpA', 'Delta Foods', 'Elm & Co', 'Fjord AS', 'Garnet SA'];
        function reset(kind) {
          st = { kind: kind || (st ? st.kind : 'db'), src: [[1, 'Acme GmbH', 'Vienna'], [2, 'Birch Ltd', 'Leeds'], [3, 'Corvo SpA', 'Turin']], next: 4, log: [], staged: 0, tgt: [], tags: {}, runs: 0, cursor: 0, act: -1, tick: 0 };
        }
        reset('db');
        function nodes() {
          var db = st.kind === 'db';
          return [['src', db ? '🗄️ SQL Server' : '🏢 Salesforce', db ? 'change tracking / CDC on' : 'REST / Bulk API', ''],
            ['conn', '🔑 UC connection', 'credentials, governed', ''],
            ['gw', '🚪 Ingestion gateway', db ? 'classic compute, in your network; runs all the time' : 'not needed for SaaS', db ? 'cls' : 'off'],
            ['vol', '📦 Staging volume', db ? 'snapshots + changes, in UC' : 'not needed for SaaS', db ? '' : 'off'],
            ['pipe', '⚙️ Ingestion pipeline', 'serverless, scheduled or in a job', 'svl'],
            ['st', '🌊 Streaming tables', 'your catalog.schema', 'svl']];
        }
        function change(op) {
          var s = st.src, row;
          if (op === 'ins') { row = [st.next, NAMES[(st.next - 1) % NAMES.length], ['Lyon', 'Graz', 'Porto', 'Oslo'][st.next % 4]]; st.next++; s.push(row); }
          else if (op === 'upd') { if (!s.length) return; row = s[st.tick % s.length]; row[2] = ['Munich', 'Brno', 'Cork', 'Ghent', 'Bari'][st.tick++ % 5]; }
          else { if (!s.length) return; row = s.splice(0, 1)[0]; }
          st.log.push({ op: op === 'ins' ? 'INSERT' : op === 'upd' ? 'UPDATE' : 'DELETE', row: row.slice(), staged: st.kind === 'db', fresh: true });
          st.act = st.kind === 'db' ? 3 : 0;
          msg(st.kind === 'db' ? 'The gateway read the change from the database log and <b>staged</b> it in the volume. The target does not change until the pipeline runs.' : 'The change is in Salesforce. Nothing moves until the pipeline <b>asks the API</b> for records changed since its cursor.', '');
        }
        function runPipe() {
          st.runs++;
          var tagged = {};
          if (st.runs === 1) {
            st.tgt = st.src.map(function (r) { return r.slice(); }); st.tgt.forEach(function (r) { tagged[r[0]] = 'ins'; });
            st.log.forEach(function (l) { l.fresh = false; });
            msg('First run: a full <b>snapshot</b> of the source (' + st.tgt.length + ' rows). From now on only changes travel.', 'good');
          } else {
            var pend = st.log.filter(function (l) { return l.fresh; });
            pend.forEach(function (l) {
              var i = st.tgt.findIndex(function (r) { return r[0] === l.row[0]; });
              if (l.op === 'DELETE') { if (i >= 0) { tagged[l.row[0]] = 'del'; } }
              else if (i >= 0) { st.tgt[i] = l.row.slice(); tagged[l.row[0]] = 'upd'; }
              else { st.tgt.push(l.row.slice()); tagged[l.row[0]] = 'ins'; }
              l.fresh = false;
            });
            msg('Incremental run: <b>' + pend.length + '</b> change(s) applied' + (pend.length ? ' (inserts, updates and deletes, in order)' : ': nothing new, nothing to do') + '. ' + (st.kind === 'db' ? 'The database was not queried again: the pipeline read the staging volume.' : 'The pipeline asked the API for records modified since its last cursor.'), 'good');
          }
          st.tags = tagged; st.act = 4;
        }
        function msg(t, cls) { var v = box.querySelector('#cv'); v.className = 'ig-verd ' + cls; v.innerHTML = t; }
        function draw() {
          var ns = nodes();
          box.querySelector('#cflow').innerHTML = ns.map(function (n, i) { return '<div class="ig-node ' + n[3].replace('off', 'ig-off') + (i === st.act || (st.act === 4 && i === 5) || (st.act === 3 && i === 2) ? ' ig-act' : '') + '"><b>' + n[1] + '</b>' + n[2] + '</div>' + (i < ns.length - 1 ? '<span class="ig-arr">→</span>' : ''); }).join('');
          box.querySelector('#csrch').textContent = st.kind === 'db' ? '🗄️ dbo.customers' : '🏢 Account';
          box.querySelector('#csrc').innerHTML = '<table class="ig-t"><tr><th>id</th><th>name</th><th>city</th></tr>' + st.src.map(function (r) { return '<tr>' + r.map(function (v) { return cell(v); }).join('') + '</tr>'; }).join('') + '</table>';
          box.querySelector('#cmidh').textContent = st.kind === 'db' ? '📦 staged changes (volume)' : '📜 records changed since the cursor';
          box.querySelector('#cmid').innerHTML = st.log.length ? st.log.slice(-8).map(function (l) { return '<div' + (l.fresh ? ' class="ig-new"' : '') + '>' + l.op + ' id=' + l.row[0] + ' ' + esc(l.row[1]) + (l.op === 'DELETE' ? '' : ', ' + l.row[2]) + (l.fresh ? ' · pending' : ' · applied') + '</div>'; }).join('') : '<span class="ig-empty">no changes yet</span>';
          box.querySelector('#ctgt').innerHTML = st.runs ? '<table class="ig-t"><tr><th>id</th><th>name</th><th>city</th></tr>' + st.tgt.map(function (r) { var t = st.tags[r[0]]; return '<tr class="' + (t ? 'ig-' + t : '') + '">' + r.map(function (v) { return cell(v); }).join('') + '</tr>'; }).join('') + '</table><div class="ig-small">pipeline updates: ' + st.runs + '</div>' : '<span class="ig-empty">empty: the pipeline has not run yet</span>';
          // rows deleted in this run are shown struck through once, then removed
          st.tgt = st.tgt.filter(function (r) { return st.tags[r[0]] !== 'del'; });
        }
        onSeg(box, 'ck', function (v) { reset(v); msg(v === 'db' ? 'Database path: a gateway near the database reads the change log continuously and stages changes; a serverless pipeline applies them.' : 'SaaS path: no gateway. The serverless pipeline calls the app\'s API directly with the credentials of the UC connection.', ''); draw(); });
        box.querySelector('#cins').onclick = function () { change('ins'); draw(); };
        box.querySelector('#cupd').onclick = function () { change('upd'); draw(); };
        box.querySelector('#cdel').onclick = function () { change('del'); draw(); };
        box.querySelector('#crun').onclick = function () { runPipe(); draw(); };
        box.querySelector('#crst').onclick = function () { reset(); msg('Start over: the target is empty.', ''); draw(); };
        msg('Database path: a gateway near the database reads the change log continuously and stages changes; a serverless pipeline applies them. Run the pipeline once for the initial snapshot.', '');
        draw();
      },
      function (el) {
        el.appendChild(h(title('Why a gateway for databases?') + '<div class="ig-g2"><div>' + list([
          '+<b>Network</b>: databases sit in private networks. The gateway runs on classic compute where it can reach them.',
          '+<b>Load on the source</b>: the gateway reads the change log once and stages it; pipelines read the volume, not the database.',
          '+<b>Deletes and updates</b>: CDC / change tracking gives every change in order, so the streaming tables stay exact.',
          'SaaS apps need no gateway: their API is public, and the API limits already protect the source.']) + '</div><div>' +
          '<table class="ig-t ig-wrapt" style="font-size:13px"><tr><th></th><th>SaaS connector</th><th>database connector</th></tr><tr><td>reads</td><td>the app\'s API</td><td>the database change log</td></tr><tr><td>gateway</td><td>no</td><td>yes, classic compute</td></tr><tr><td>pipeline</td><td>serverless</td><td>serverless</td></tr><tr><td>lands as</td><td>streaming tables</td><td>streaming tables</td></tr><tr><td>runs</td><td>schedule or job task</td><td>gateway always on, pipeline scheduled</td></tr></table>' +
          '<div class="callout sk thin">No managed connector for your source? Try <b>Partner Connect</b> (Fivetran and others) before writing your own code.</div></div></div>'));
      },
      quizStep({ id: 'ig-connectors', q: 'Why does a managed database connector use an ingestion gateway while a Salesforce connector does not?',
        options: ['Salesforce data is smaller', 'The gateway reaches databases inside private networks and reads their change log once, so the source is not queried by every pipeline', 'The gateway converts SQL to Python', 'Gateways are only needed for deletes'], correct: 1,
        why: 'The gateway runs on classic compute close to the database, captures changes from its log and stages them in a volume. SaaS apps are reached through their public API, which already limits the load.' })
    ]
  });

  // ════════════════════════════════════════════════════════════════ 8 ── where bronze ends
  var CARDS = [
    ['Add _metadata.file_name as source_file', 'b', 'Lineage of the raw load: which file each row came from.'],
    ['Add current_timestamp() as ingest_time', 'b', 'When the row arrived. Pure bookkeeping, no business logic.'],
    ['Keep the raw JSON payload as STRING or VARIANT', 'b', 'Bronze keeps the source as it is, so you can always re-derive later layers.'],
    ['Decode the base64 Kafka value into a string', 'b', 'Lossless and mechanical: the same data, just readable. Often a second bronze step.'],
    ['Keep values that do not fit in _rescued_data', 'b', 'Nothing is lost at ingest; fixing them is a later job.'],
    ['Load every file exactly once (Auto Loader)', 'b', 'Append-only, incremental ingestion is what bronze is for.'],
    ['Repair "$4.20" from _rescued_data and cast to DOUBLE', 's', 'Cleaning and typing values is silver work.'],
    ['Drop TEST and CANCELLED orders', 's', 'Filtering by business rules makes silver, the trusted version of the data.'],
    ['Deduplicate on order_id', 's', 'Bronze may hold duplicates (re-sent files); silver has one row per key.'],
    ['Join orders with customers and products', 's', 'Conforming and enriching entities happens in silver.'],
    ['Apply CDC changes with MERGE / AUTO CDC', 's', 'Turning a change feed into the current state of a table is silver.'],
    ['Daily revenue per region', 'g', 'Aggregates for a business question are gold.'],
    ['Top 10 products per month for the dashboard', 'g', 'A consumer-shaped table built for one use: gold.']
  ];
  SC.push({
    id: 'bronze', icon: '🥉', title: 'Where does bronze end?', sub: 'Thirteen things a team wants to do with freshly ingested data. Put each one in bronze, silver or gold, then check.',
    thumb: '<div class="ig-th"><span style="background:#e8c39e">bronze</span><span style="background:#dfe3e8">silver</span><span style="background:#f5dc8a">gold</span></div>',
    steps: [
      function (el) {
        var pick = {}, checked = false;
        var box = h(title('Sort the work <em>into layers</em>', 'Ingestion ends where bronze ends. Click B, S or G on every card, then check.') +
          '<div class="ig-ctl"><button class="btn acc" id="bchk">✓ check</button><button class="btn" id="brst">↺</button><span id="bsc" class="ig-lab"></span></div><div id="bv" style="margin-bottom:8px"></div><div class="ig-cards" id="bc"></div>');
        el.appendChild(box);
        function draw() {
          box.querySelector('#bc').innerHTML = CARDS.map(function (c, i) {
            var p = pick[i], ok = checked && p === c[1], bad = checked && p !== c[1];
            return '<div class="ig-card' + (ok ? ' ig-right' : bad ? ' ig-wrong' : '') + '">' + esc(c[0]) + '<br><span class="ig-lay">' + ['b', 's', 'g'].map(function (l) { return '<button class="' + l + (p === l ? ' ig-on' : '') + '" data-i="' + i + '" data-l="' + l + '">' + l.toUpperCase() + '</button>'; }).join('') + '</span>' +
              (checked ? '<div class="ig-why">' + (ok ? '✓ ' : '✗ ' + { b: 'Bronze', s: 'Silver', g: 'Gold' }[c[1]] + ': ') + c[2] + '</div>' : '') + '</div>';
          }).join('');
          box.querySelectorAll('.ig-lay button').forEach(function (b) { b.onclick = function () { pick[+b.dataset.i] = b.dataset.l; checked = false; draw(); }; });
          var n = Object.keys(pick).length;
          box.querySelector('#bsc').textContent = checked ? CARDS.filter(function (c, i) { return pick[i] === c[1]; }).length + ' / ' + CARDS.length + ' right' : n + ' / ' + CARDS.length + ' sorted';
        }
        box.querySelector('#bchk').onclick = function () {
          checked = true; draw();
          var ok = CARDS.filter(function (c, i) { return pick[i] === c[1]; }).length, v = box.querySelector('#bv');
          v.className = 'ig-verd ' + (ok === CARDS.length ? 'good' : 'warn');
          v.innerHTML = ok === CARDS.length ? 'All right. Bronze = the source as it arrived, plus lineage columns, loaded once. Everything that interprets the data starts in silver.' : 'Rule of thumb: if a step <b>changes or drops</b> what the source said, it is not bronze.';
        };
        box.querySelector('#brst').onclick = function () { pick = {}; checked = false; box.querySelector('#bv').innerHTML = ''; draw(); };
        draw();
      },
      quizStep({ id: 'ig-bronze', q: 'Which step belongs in a bronze table built by an ingestion job?',
        options: ['Removing orders with status TEST', 'Adding _metadata.file_name and an ingestion timestamp', 'Keeping only the latest row per order_id', 'Revenue per day and region'], correct: 1,
        why: 'Bronze keeps the data as it arrived and adds lineage columns. Filtering, deduplicating and aggregating interpret the data, which is silver and gold work.' })
    ]
  });
})();
