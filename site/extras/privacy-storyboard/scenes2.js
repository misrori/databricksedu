/* Data privacy storyboard: frames 5-8. De-identification → erasure → evidence → which technique when. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc;
  var SC = window.PRIV_SCENES, sql = window.PRIV.sql, tbl = window.PRIV.tbl;

  // a real SHA-256 (hex), so the hashes match sha2(x, 256) in Databricks SQL
  function sha256(str) {
    var s = unescape(encodeURIComponent(str)), K = [], H = [], i, j, n = 2, c = 0;
    function prime(x) { for (var d = 2; d * d <= x; d++) if (x % d === 0) return false; return true; }
    function frac(x) { return ((x - Math.floor(x)) * 4294967296) | 0; }
    while (c < 64) { if (prime(n)) { if (c < 8) H[c] = frac(Math.pow(n, 1 / 2)); K[c] = frac(Math.pow(n, 1 / 3)); c++; } n++; }
    var nw = (((s.length + 8) >> 6) << 4) + 16, w0 = [];
    for (i = 0; i < nw; i++) w0[i] = 0;
    for (i = 0; i < s.length; i++) w0[i >> 2] |= (s.charCodeAt(i) & 255) << ((3 - i % 4) * 8);
    w0[s.length >> 2] |= 0x80 << ((3 - s.length % 4) * 8);
    w0[nw - 1] = s.length * 8;
    function r(x, b) { return (x >>> b) | (x << (32 - b)); }
    for (j = 0; j < nw; j += 16) {
      var w = w0.slice(j, j + 16), a = H.slice(0);
      for (i = 0; i < 64; i++) {
        if (i >= 16) { var x15 = w[i - 15], x2 = w[i - 2]; w[i] = (w[i - 16] + (r(x15, 7) ^ r(x15, 18) ^ (x15 >>> 3)) + w[i - 7] + (r(x2, 17) ^ r(x2, 19) ^ (x2 >>> 10))) | 0; }
        var e = a[4], t1 = a[7] + (r(e, 6) ^ r(e, 11) ^ r(e, 25)) + ((e & a[5]) ^ (~e & a[6])) + K[i] + w[i];
        var A = a[0], t2 = (r(A, 2) ^ r(A, 13) ^ r(A, 22)) + ((A & a[1]) ^ (A & a[2]) ^ (a[1] & a[2]));
        a = [(t1 + t2) | 0].concat(a); a[4] = (a[4] + t1) | 0; a.pop();
      }
      for (i = 0; i < 8; i++) H[i] = (H[i] + a[i]) | 0;
    }
    return H.map(function (x) { return ('0000000' + (x >>> 0).toString(16)).slice(-8); }).join('');
  }
  window.PRIV.sha256 = sha256;
  function short(hx) { return hx.slice(0, 16) + '…'; }
  function rnd(nb) { var t = ''; for (var i = 0; i < nb; i++) t += String.fromCharCode(Math.floor(Math.random() * 256)); return btoa(t); }

  // ─────────────────────────────────────────────────────────────── 5 · de-identification bench
  var SALT = 's3cr3t-pepper-from-a-secret-scope';
  var VAULT0 = [['anna.kovacs@corp.example', 'tok_4f1c9a20'], ['tom.b@example.org', 'tok_b7e3015d']];
  var LEAKED = ['anna.kovacs@corp.example', 'maya.chen@example.com', 'tom.b@example.org', 'reka.t@example.net', 'john.doe@example.com', 'k.sato@example.jp', 'info@example.com', 'felix.weber@corp.example'];
  SC.push({
    id: 'deid', icon: '🧬', title: 'De-identification bench', sub: 'One e-mail, five techniques. Reversible? Joinable? Still personal data?',
    thumb: '<div class="th-row"><span>maya@…</span><i>→</i><span class="d">***@…</span><span class="b">9f2c…</span><span class="c">tok_…</span></div>',
    steps: [
      function (el) {
        var box = h(title('Put a value <em>on the bench</em>', 'Type an e-mail. Every technique runs on it. Click a row for the SQL.') +
          '<div class="deinp">email = <input id="din" value="maya.chen@example.com" spellcheck="false"><button class="btn" id="dre">🔁 run encryption again</button></div><div id="dtb"></div><div id="dsql" class="mt"></div>');
        el.appendChild(box);
        var vault = VAULT0.slice(), sel = 2, ivSeed = 0;
        function token(v) {
          var hit = vault.filter(function (x) { return x[0] === v; })[0];
          if (!hit) { hit = [v, 'tok_' + sha256('vault' + v + vault.length).slice(0, 8)]; vault.push(hit); }
          return hit[1];
        }
        function draw() {
          var v = box.querySelector('#din').value.trim() || 'maya.chen@example.com';
          var T = [
            ['🎭 masking', esc(v.replace(/^[^@]+/, '***')), "regexp_replace(email, '^[^@]+', '***')", '<span class="nop">no</span>: the local part is gone', '<span class="nop">no</span>: everyone at a domain looks the same', '<span class="mid">usually personal</span>: the rest of the row still points to a person',
              'Keep the domain for analytics; show only what the reader needs.'],
            ['#️⃣ hash, no salt', short(sha256(v)), 'sha2(email, 256)', '<span class="mid">not by design, yes by dictionary</span>', '<span class="yes">yes</span>: same input, same hash, in every table', '<span class="mid">pseudonymous</span>: still personal data',
              'Anyone can hash a list of known e-mails and compare. See the next step.'],
            ['🧂 hash + secret salt', short(sha256(SALT + v)), "sha2(concat(secret('dp', 'salt'), email), 256)", '<span class="nop">no</span>, unless you hold the salt', '<span class="yes">yes</span>, if every table uses the same salt', '<span class="mid">pseudonymous</span>: the salt holder can recompute',
              'Keep the salt in a secret scope, never in a table or notebook.'],
            ['🎟️ tokenization', token(v), 'join to dp.vault.tokens on email', '<span class="yes">yes</span>, for those allowed to read the vault', '<span class="yes">yes</span>: one token per person', '<span class="mid">pseudonymous</span>: the vault links back',
              'The vault table is the crown jewel: a tiny, separately granted table. Delete the vault row and the token points to no one.'],
            ['🔐 encryption', esc(rnd(18 + (ivSeed % 2))) + '…', "base64(aes_encrypt(email, secret('dp', 'aes_key')))", '<span class="yes">yes</span>, with the key: <span class="mono">aes_decrypt</span>', '<span class="nop">no</span>: the default GCM mode adds a random IV, so the output differs every time', '<span class="mid">pseudonymous</span> for key holders',
              'Key from a secret scope (16, 24 or 32 bytes). Rotate keys; losing the key loses the data.'],
            ['📊 aggregate', 'count per domain ≥ 5', "SELECT split(email, '@')[1] AS domain, count(*) FROM … GROUP BY 1 HAVING count(*) >= 5", '<span class="nop">no</span>', '<span class="nop">no</span>', '<span class="yes">can be anonymous</span>: no row is about one person',
              'Only aggregates or generalised data with small groups suppressed can leave GDPR\'s scope. Hashing alone never does.']
          ];
          box.querySelector('#dtb').innerHTML = '<table class="bench"><tr><th>technique</th><th>output</th><th>reversible?</th><th>joinable across tables?</th><th>GDPR</th></tr>' +
            T.map(function (t, i) { return '<tr data-i="' + i + '" class="' + (i === sel ? 'on' : '') + '" style="cursor:pointer"><td><b>' + t[0] + '</b></td><td class="v">' + t[1] + '</td><td>' + t[3] + '</td><td>' + t[4] + '</td><td>' + t[5] + '</td></tr>'; }).join('') + '</table>';
          var t = T[sel];
          var full = sel === 3 ? 'SELECT c.customer_id, t.token\nFROM dp.crm.customers c\nJOIN dp.vault.tokens t ON t.email = c.email;' :
            sel === 5 ? t[2].replace('FROM …', 'FROM dp.crm.customers') + ';' :
            sel === 4 ? 'SELECT customer_id, ' + t[2] + ' AS email_enc\nFROM dp.crm.customers;\n\n-- only for holders of the key\nSELECT cast(aes_decrypt(unbase64(email_enc), secret(\'dp\', \'aes_key\')) AS STRING)\nFROM dp.crm.customers_enc;' :
            'SELECT customer_id, ' + t[2] + ' AS email_x\nFROM dp.crm.customers;';
          box.querySelector('#dsql').innerHTML = '<div class="cols" style="grid-template-columns:1.2fr 1fr;gap:14px"><div>' + sql(full) +
            (sel === 3 ? '<div class="mt">' + tbl(['email', 'token'], vault.map(function (x) { return [esc(x[0]), x[1]]; })) + '<div class="pv-small">dp.vault.tokens: granted to one service principal only</div></div>' : '') +
            '</div><div class="pv-note">' + t[6] + '</div></div>';
          box.querySelectorAll('#dtb tr[data-i]').forEach(function (r) { r.onclick = function () { sel = +r.dataset.i; draw(); }; });
        }
        box.querySelector('#din').oninput = draw;
        box.querySelector('#dre').onclick = function () { ivSeed++; sel = 4; draw(); };
        draw();
      },
      function (el) {
        var box = h(title('Why an <em>unsalted hash</em> is not anonymous', 'You publish a table with <span class="mono">sha2(email, 256)</span>. An attacker has a leaked list of e-mails. Run the dictionary attack.') +
          '<div class="ctrls"><label class="toggle"><input type="checkbox" id="lsalt"><span class="sw"></span> the published hashes use a secret salt</label><button class="btn acc" id="lgo">🕵️ Run the dictionary attack</button></div>' +
          '<div class="leak"><div><div class="pv-small">your "anonymised" table</div><div id="lpub"></div></div><div><div class="pv-small">attacker: sha2() of every leaked e-mail, then a join</div><div id="latk"></div></div></div><div class="banner mt" id="lres" style="display:none"></div>');
        el.appendChild(box);
        var MINE = ['maya.chen@example.com', 'tom.b@example.org', 'k.sato@example.jp', 'z.q.private@example.net'];
        function pub(salt) { return MINE.map(function (m, i) { return { h: sha256((salt ? SALT : '') + m), spend: [1840, 312, 46, 977][i] }; }); }
        function draw(run) {
          var salt = box.querySelector('#lsalt').checked, P = pub(salt);
          box.querySelector('#lpub').innerHTML = tbl(['email_hash', 'total_spend'], P.map(function (p) { return [short(p.h), p.spend]; }));
          if (!run) { box.querySelector('#latk').innerHTML = '<p class="pv-small">' + LEAKED.length + ' leaked e-mails, waiting…</p>'; box.querySelector('#lres').style.display = 'none'; return; }
          var hits = 0;
          box.querySelector('#latk').innerHTML = tbl(['leaked email', 'sha2(…)', 'match?'], LEAKED.map(function (m) {
            var hx = sha256(m), p = P.filter(function (x) { return x.h === hx; })[0];
            if (p) hits++;
            return [esc(m), short(hx), p ? '<b style="color:var(--red)">✓ spend ' + p.spend + '</b>' : '–'];
          }));
          var r = box.querySelector('#lres');
          r.style.display = 'block';
          r.className = 'banner mt ' + (hits ? 'warn' : 'ok');
          r.innerHTML = hits ? '⚠️ <b>' + hits + ' of ' + P.length + '</b> people re-identified in milliseconds. Same input, same hash: anyone with a list of candidates can reverse it. E-mails, phone numbers and IDs are all guessable.'
            : '✓ No matches. Without the secret salt the attacker cannot compute the same hashes. The data is still <b>pseudonymous</b>: whoever holds the salt can.';
        }
        box.querySelector('#lgo').onclick = function () { draw(true); };
        box.querySelector('#lsalt').onchange = function () { draw(false); };
        draw(false);
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'deid1', q: 'A team replaced every e-mail with <span class="mono">sha2(email, 256)</span> and says the table is now anonymous and outside GDPR. Right?',
          options: ['Yes: SHA-256 cannot be reversed', 'No: it is pseudonymous; a dictionary of e-mails reverses it, and the same hash links the person across tables', 'Yes, as long as the column is renamed', 'No, because SHA-256 is encryption'],
          correct: 1, why: 'Hashing is one-way in theory but guessable inputs make it reversible in practice. Pseudonymised data is still personal data under GDPR.' }));
        el.appendChild(api.quiz({ id: 'deid2', q: 'Marketing needs analysts to join on a customer key and, rarely, a privileged job must get the real e-mail back. Which technique fits best?',
          options: ['Masking with <span class="mono">***@domain</span>', 'Unsalted hash', 'Tokenization with a separately granted vault table', 'Aggregation'],
          correct: 2, why: 'Tokens are stable (joinable), reveal nothing, and the vault lets a tightly granted identity map back. Deleting the vault row also helps erasure.' }));
      }
    ]
  });

  // ─────────────────────────────────────────────────────────────── 6 · right to erasure
  var ER = [
    { k: 'start', l: 'Before', sql: "-- v10: Reka (emp_id 5) asks to be forgotten\nSELECT * FROM dp.hr.employees WHERE emp_id = 5;" },
    { k: 'del', l: 'DELETE', sql: "DELETE FROM dp.hr.employees WHERE emp_id = 5;   -- v11" },
    { k: 'tt', l: 'Time travel', sql: "SELECT * FROM dp.hr.employees VERSION AS OF 10\nWHERE emp_id = 5;" },
    { k: 'purge', l: 'REORG … PURGE', sql: "REORG TABLE dp.hr.employees APPLY (PURGE);   -- v12" },
    { k: 'vac', l: 'VACUUM', sql: "-- 7 days later (default retention: 168 hours)\nVACUUM dp.hr.employees;" },
    { k: 'tt2', l: 'Time travel again', sql: "SELECT * FROM dp.hr.employees VERSION AS OF 10\nWHERE emp_id = 5;" }
  ];
  SC.push({
    id: 'erasure', icon: '🧽', title: 'Right to erasure', sub: 'DELETE is only the first step. Deletion vectors, time travel, REORG PURGE, VACUUM, and the copies downstream.',
    thumb: '<div class="th-row"><span class="r">DELETE</span><i>→</i><span class="d">PURGE</span><i>→</i><span class="c">VACUUM</span></div>',
    steps: [
      function (el) {
        var box = h(title('Forget <em>Reka</em>, step by step', 'The table has deletion vectors on. Follow the files, the current table and time travel.') +
          '<div class="tl" id="etl"></div><div class="cgrid"><div><div class="pv-small">files in the table folder</div><div class="files" id="ef"></div><div class="qcards" id="eq"></div></div><div><div id="esql"></div><div class="banner info mt" id="en"></div></div></div>');
        el.appendChild(box);
        var k = 0;
        var NOTES = [
          'Reka\'s row lives in <span class="mono">part-001.parquet</span>, together with other people\'s rows.',
          'With <b>deletion vectors</b> the DELETE does not rewrite the file. It writes a small DV file that marks the row as deleted. Fast, but the bytes are still in part-001.',
          'Time travel reads version 10 with its old file list. <b>Reka is back.</b> Anyone with SELECT can still read her.',
          '<span class="mono">REORG TABLE … APPLY (PURGE)</span> rewrites every file that has deleted rows. part-007 has no Reka. part-001 is no longer in the table, but it is still on storage for old versions.',
          '<span class="mono">VACUUM</span> deletes files that the current version does not use and that are older than the retention period (7 days by default). part-001 is gone for good.',
          'Version 10 needs part-001, which no longer exists, so time travel to it fails. Now the row is physically erased from this table.'
        ];
        function draw() {
          box.querySelector('#etl').innerHTML = ER.map(function (s, i) { return '<button data-i="' + i + '" class="' + (i === k ? 'on' : i < k ? 'done' : '') + '"><span class="n">' + (i + 1) + '</span>' + s.l + '</button>'; }).join('') + '<button id="enx" class="btn acc" style="border-radius:10px">' + (k < ER.length - 1 ? 'Next →' : '↺ Again') + '</button>';
          var dv = k >= 1, purged = k >= 3, vac = k >= 4;
          var f1 = '<div class="pfile' + (vac ? ' gone' : purged ? ' removed' : '') + '"><b>part-001.parquet</b><span class="r">1 Anna</span><span class="r">2 Felix</span><span class="r' + (dv ? ' dv' : '') + '">5 Reka</span>' +
            '<span class="st">' + (vac ? '🗑️ deleted by VACUUM' : purged ? 'removed from the table, still on storage' : dv ? 'row 5 marked by a DV' : 'in v10') + '</span></div>';
          var f2 = '<div class="pfile' + (purged && !vac ? '' : '') + '"><b>part-002.parquet</b><span class="r">3 Maya</span><span class="r">4 Tom</span><span class="r">6 Kenji</span><span class="st">untouched</span></div>';
          var fdv = dv ? '<div class="pfile' + (vac ? ' gone' : purged ? ' removed' : ' new') + '"><b>deletion_vector_…bin</b><span class="r">part-001: row 3 deleted</span><span class="st">' + (vac ? '🗑️ deleted by VACUUM' : purged ? 'no longer needed' : 'added by DELETE') + '</span></div>' : '';
          var f7 = purged ? '<div class="pfile new"><b>part-007.parquet</b><span class="r">1 Anna</span><span class="r">2 Felix</span><span class="st">written by REORG PURGE</span></div>' : '';
          box.querySelector('#ef').innerHTML = f1 + f2 + fdv + f7;
          var cur = k === 0 ? ['bad', '1 row: Reka is in the table'] : ['good', '0 rows'];
          var tt = k < 1 ? ['', '(no older version needed yet)'] : k < 4 ? ['bad', 'VERSION AS OF 10 → 1 row: <b>Reka</b>'] : ['good', 'VERSION AS OF 10 → error: the files of version 10 were vacuumed'];
          if (k === 4) tt = ['good', 'VERSION AS OF 10 → fails: its files are gone'];
          box.querySelector('#eq').innerHTML = '<div class="qcard ' + cur[0] + '"><div class="mono">WHERE emp_id = 5 (current)</div>' + cur[1] + '</div><div class="qcard ' + tt[0] + '"><div class="mono">time travel</div>' + tt[1] + '</div>';
          box.querySelector('#esql').innerHTML = sql(ER[k].sql) + (k === 5 ? '<div class="banner warn mt" style="font-size:13px">Error: the files of version 10 no longer exist (they were vacuumed). Use a newer version.</div>' : '');
          box.querySelector('#en').innerHTML = NOTES[k];
          box.querySelectorAll('#etl [data-i]').forEach(function (b) { b.onclick = function () { k = +b.dataset.i; draw(); }; });
          box.querySelector('#enx').onclick = function () { k = (k + 1) % ER.length; draw(); };
        }
        draw();
      },
      function (el) {
        var box = h(title('<em>Propagate</em> the delete downstream', 'Reka is also in copies built from the table. Change Data Feed carries the delete to them.') +
          '<div class="flowp mt" id="pf"></div><div class="ctrls"><button class="btn acc" id="pgo">▶ Run the downstream MERGE</button><button class="btn" id="prs">↺ Reset</button></div>' +
          '<div class="cols" style="grid-template-columns:1.1fr 1fr;gap:14px"><div>' + sql("-- once, before the deletes you want to propagate\nALTER TABLE dp.hr.employees\n  SET TBLPROPERTIES (delta.enableChangeDataFeed = true);\n\n-- the change since the last run\nSELECT emp_id, _change_type, _commit_version\nFROM table_changes('dp.hr.employees', 11)\nWHERE _change_type = 'delete';\n\nMERGE INTO dp.analytics.staff t\nUSING (SELECT emp_id FROM table_changes('dp.hr.employees', 11)\n       WHERE _change_type = 'delete') d\nON t.emp_id = d.emp_id\nWHEN MATCHED THEN DELETE;") + '</div><div id="pcf"></div></div>');
        el.appendChild(box);
        var done = false;
        function draw() {
          box.querySelector('#pf').innerHTML = '<div class="graph" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><span class="pfile"><b>dp.hr.employees</b><span class="r">Reka: deleted (v11)</span></span><span class="ga">→ CDF →</span>' +
            '<span class="pfile ' + (done ? 'new' : '') + '"><b>dp.analytics.staff</b><span class="r' + (done ? ' dv' : '') + '">5 Reka Toth</span><span class="st">' + (done ? 'deleted by the MERGE' : 'still has Reka') + '</span></span><span class="ga">→</span>' +
            '<span class="pfile ' + (done ? 'new' : '') + '"><b>dp.gold.headcount</b><span class="r">EU: ' + (done ? '2' : '3') + '</span><span class="st">aggregate: recompute</span></span></div>';
          box.querySelector('#pcf').innerHTML = '<div class="pv-small">table_changes(\'dp.hr.employees\', 11)</div>' + tbl(['emp_id', '_change_type', '_commit_version'], [[5, 'delete', 11]]) +
            '<div class="pv-note mt">' + list(['Each downstream copy needs its own DELETE, then its own PURGE and VACUUM.', 'The change feed itself keeps the deleted row as a change record until VACUUM removes old change files.', '-Exports, extracts and ML training sets outside the lakehouse need a process too.', '+Lineage (next frame) tells you which tables to visit.']) + '</div>';
        }
        box.querySelector('#pgo').onclick = function () { done = true; draw(); };
        box.querySelector('#prs').onclick = function () { done = false; draw(); };
        draw();
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'erasure1', q: 'Deletion vectors are on. You ran <span class="mono">DELETE FROM … WHERE customer_id = 42</span>. Is the customer\'s data physically gone?',
          options: ['Yes: DELETE removes the bytes', 'No: the rows are only marked; REORG … APPLY (PURGE) rewrites the files, and VACUUM after the retention period removes the old ones', 'Yes, after OPTIMIZE', 'No, and it can never be removed from Delta'],
          correct: 1, why: 'DELETE with deletion vectors is a soft delete. Purge rewrites, VACUUM removes the old files; until then time travel can bring the rows back.' }));
        el.appendChild(api.quiz({ id: 'erasure2', q: 'Why not run <span class="mono">VACUUM … RETAIN 0 HOURS</span> right after every erasure request?',
          options: ['It is not valid syntax', 'It breaks time travel for everyone and can corrupt running readers and writers; Delta blocks it unless you turn off a safety check', 'It does not delete anything', 'It deletes the current version'],
          correct: 1, why: 'Short retention removes files that running queries or streams may still need. Plan erasure around the normal retention period instead.' }));
      }
    ]
  });

  // ─────────────────────────────────────────────────────────────── 7 · evidence
  function ago(d) { var t = new Date(Date.now() - d * 864e5); return t.toISOString().slice(0, 10) + ' ' + ['09:12', '14:40', '11:05', '16:22', '08:31', '13:57', '10:44', '15:09'][d % 8]; }
  var CL = [
    [1, 'anna@corp.example', 'NOTEBOOK', 'dp.hr.employees', 'national_id', null, null],
    [2, 'payroll-job-sp', 'JOB', 'dp.hr.employees', 'national_id', 'dp.payroll.payslips', 'national_id'],
    [2, 'dp-etl-sp', 'JOB', 'dp.hr.employees', 'email', 'dp.support.tickets_enriched', 'requester_email'],
    [3, 'felix@corp.example', 'DBSQL_QUERY', 'dp.hr.employees', 'email', null, null],
    [4, 'dp-etl-sp', 'PIPELINE', 'dp.hr.employees', 'email', 'dp.crm.contacts', 'email'],
    [5, 'maria@corp.example', 'DASHBOARD_V3', 'dp.hr.employees', 'national_id', null, null],
    [6, 'dp-etl-sp', 'PIPELINE', 'dp.crm.contacts', 'email', 'dp.mkt.newsletter_audience', 'email_hash'],
    [12, 'tom@corp.example', 'NOTEBOOK', 'dp.hr.employees', 'national_id', null, null]
  ];
  var AU = [
    [1, 'anna@corp.example', 'unityCatalog', 'updatePermissions', 'dp.hr.employees', 200],
    [3, 'felix@corp.example', 'unityCatalog', 'getTable', 'dp.hr.employees', 200],
    [4, 'tom@corp.example', 'unityCatalog', 'getTable', 'dp.hr.employees', 403],
    [9, 'anna@corp.example', 'unityCatalog', 'updatePermissions', 'dp.hr.employees', 200]
  ];
  var EVQ = [
    { l: '🔍 Who read national_id last week?', sql: "SELECT event_time, created_by, entity_type\nFROM system.access.column_lineage\nWHERE source_table_full_name = 'dp.hr.employees'\n  AND source_column_name = 'national_id'\n  AND event_date >= current_date() - INTERVAL 7 DAYS\nORDER BY event_time DESC;",
      run: function () { return { head: ['event_time', 'created_by', 'entity_type'], rows: CL.filter(function (r) { return r[4] === 'national_id' && r[0] <= 7; }).map(function (r) { return [ago(r[0]), r[1], r[2]]; }) }; },
      note: 'Column lineage records reads even when nothing is written (target is NULL). Tom\'s read 12 days ago is outside the window. A service principal shows up by its name or application id.' },
    { l: '🌊 Where does employees.email flow?', sql: "SELECT DISTINCT target_table_full_name, target_column_name, entity_type\nFROM system.access.column_lineage\nWHERE source_table_full_name = 'dp.hr.employees'\n  AND source_column_name = 'email'\n  AND target_table_full_name IS NOT NULL;\n-- repeat for each target to follow the next hop",
      run: function () { return { head: ['target_table_full_name', 'target_column_name', 'entity_type'], rows: CL.filter(function (r) { return r[3] === 'dp.hr.employees' && r[4] === 'email' && r[5]; }).map(function (r) { return [r[5], r[6], r[2]]; }) }; },
      graph: true, note: 'One hop per query; the lineage graph in Catalog Explorer shows all hops at once. Every target is a place an erasure request must reach, and a column that may need the same tag.' },
    { l: '🔑 Who changed the grants on employees?', sql: "SELECT event_time, user_identity.email, action_name,\n       request_params['securable_full_name'] AS securable\nFROM system.access.audit\nWHERE service_name = 'unityCatalog'\n  AND action_name = 'updatePermissions'\n  AND request_params['securable_full_name'] = 'dp.hr.employees'\nORDER BY event_time DESC;",
      run: function () { return { head: ['event_time', 'email', 'action_name', 'securable'], rows: AU.filter(function (r) { return r[3] === 'updatePermissions'; }).map(function (r) { return [ago(r[0]), r[1], r[3], r[4]]; }) }; },
      note: 'The audit log records actions (grants, table access, logins), not the values read. Combine it with lineage for "who touched what".' },
    { l: '🚫 Who was denied?', sql: "SELECT event_time, user_identity.email, action_name, response.status_code\nFROM system.access.audit\nWHERE service_name = 'unityCatalog'\n  AND response.status_code <> 200\n  AND event_date >= current_date() - INTERVAL 7 DAYS;",
      run: function () { return { head: ['event_time', 'email', 'action_name', 'status_code'], rows: AU.filter(function (r) { return r[5] !== 200 && r[0] <= 7; }).map(function (r) { return [ago(r[0]), r[1], r[3], r[5]]; }) }; },
      note: 'Denied requests are worth an alert: someone tried to reach data without a grant.' }
  ];
  SC.push({
    id: 'evidence', icon: '🧾', title: 'Evidence', sub: 'Audit log and lineage system tables answer the auditor\'s questions. Click a question, read the SQL, see the answer.',
    thumb: '<div class="th-row"><span class="a">system.access.audit</span><span class="b">column_lineage</span></div>',
    steps: [
      function (el) {
        var box = h(title('Answer the <em>auditor</em>', 'A small fake extract of <span class="mono">system.access.column_lineage</span> and <span class="mono">system.access.audit</span>. Dates are relative to today.') +
          '<div class="evq" id="vq"></div><div class="cgrid"><div id="vsql"></div><div><div id="vres"></div><div id="vg"></div><div class="pv-note mt" id="vn"></div></div></div>');
        el.appendChild(box);
        var q = 0;
        function draw() {
          box.querySelector('#vq').innerHTML = EVQ.map(function (x, i) { return '<button data-i="' + i + '" class="' + (i === q ? 'on' : '') + '">' + x.l + '</button>'; }).join('');
          var x = EVQ[q], r = x.run();
          box.querySelector('#vsql').innerHTML = sql(x.sql);
          box.querySelector('#vres').innerHTML = tbl(r.head, r.rows.map(function (row) { return row.map(function (c) { return c === null ? null : esc(c); }); }));
          box.querySelector('#vg').innerHTML = x.graph ? '<div class="lgraph"><span class="ln">dp.hr.employees.email</span><span class="ga">→</span><div class="branch"><span class="ln">dp.support.tickets_enriched.requester_email</span><span class="ln">dp.crm.contacts.email <span class="ga" style="font-size:20px">→</span> dp.mkt.newsletter_audience.email_hash</span></div></div>' : '';
          box.querySelector('#vn').innerHTML = x.note;
          box.querySelectorAll('#vq button').forEach(function (b) { b.onclick = function () { q = +b.dataset.i; draw(); }; });
        }
        draw();
      },
      function (el) {
        el.appendChild(h(title('Which table <em>answers what</em>') + '<table class="tbl" style="font-size:15px"><tr><th>Question</th><th>System table</th></tr>' +
          '<tr><td>Who changed grants, created a policy, accessed a table?</td><td><span class="mono">system.access.audit</span></td></tr>' +
          '<tr><td>Which tables and columns feed which, and who read a column?</td><td><span class="mono">system.access.table_lineage</span>, <span class="mono">system.access.column_lineage</span></td></tr>' +
          '<tr><td>Where did the scan find personal data?</td><td><span class="mono">system.data_classification.results</span></td></tr>' +
          '<tr><td>What did a table look like, who changed it?</td><td><span class="mono">DESCRIBE HISTORY</span> on the Delta table</td></tr></table>' +
          '<div class="cols mt"><div>' + list(['System tables must be enabled by an admin and granted like any table: grant <span class="mono">system.access</span> to an auditors group, not to everyone.', 'Keep the evidence: system tables have their own retention; copy what you must keep longer.']) + '</div>' +
          '<div class="card sk alt">' + list(['+Schedule the queries as alerts: denied access, reads of tagged columns outside working hours, grants to large groups.', '-The audit log itself contains e-mail addresses and IPs: it is personal data too.']) + '</div></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'evidence', q: 'An erasure request comes in. Which system table helps you find every table that copied the person\'s e-mail?',
          options: ['<span class="mono">system.billing.usage</span>', '<span class="mono">system.access.column_lineage</span>', '<span class="mono">system.compute.clusters</span>', '<span class="mono">information_schema.tables</span>'],
          correct: 1, why: 'Column lineage lists source → target column pairs, so you can follow email into every downstream table.' }));
      }
    ]
  });

  // ─────────────────────────────────────────────────────────────── 8 · which technique when?
  var TOOLS = [['rf', '🚦 row filter'], ['cm', '🎭 column mask'], ['abac', '🏷️ ABAC policy'], ['dv', '🪞 dynamic view'], ['hash', '#️⃣ salted hash'], ['tok', '🎟️ tokenization'], ['enc', '🔐 encryption'], ['del', '🧽 delete + purge']];
  var HINT = { rf: 'a row filter hides whole rows of one table.', cm: 'a column mask changes the values of one column of one table.', abac: 'an ABAC policy matches tags across many tables.', dv: 'a dynamic view is a second, curated object that readers query instead of the table.',
    hash: 'a salted hash is one-way: nobody gets the value back.', tok: 'a token maps back to the value only through the vault.', enc: 'encryption is reversible with the key, but hides no rows and breaks joins.', del: 'delete + purge removes the person for good.' };
  var CARDS = [
    ['rf', 'Regional managers may see only the employees of their own region, in every tool that queries the table.', 'Rows depend on who asks, on one table: a row filter, attached to the table so nothing can bypass it.'],
    ['cm', 'On one table, support agents see the last four characters of the national id; HR sees all of it.', 'Values depend on who asks, on one column: a column mask.'],
    ['abac', 'Every column tagged as an e-mail, in 400 tables across the catalog, must be masked for everyone outside HR, including tables created next month.', 'Many tables, now and later: one policy that matches the tag.'],
    ['dv', 'Give a partner, through Delta Sharing, a curated object: three columns, EU rows only, joined with departments.', 'A view is the curated object: it picks columns, joins and filters, and the partner gets only what it returns.'],
    ['hash', 'Analysts join web clicks to CRM data by e-mail. Nobody ever needs the e-mail back.', 'A salted hash is stable for joins and one-way, as long as the salt stays secret.'],
    ['tok', 'Analysts work with a surrogate key; a small, privileged service must map back to the real address to send a mail.', 'Tokenization: a stable token, and a separately granted vault to map back.'],
    ['enc', 'A compliance team must read passport numbers back, protected by a key kept in a secret scope.', 'Encryption with aes_encrypt / aes_decrypt: reversible only with the key.'],
    ['del', 'A customer uses the right to erasure.', 'DELETE, then REORG … APPLY (PURGE) and VACUUM, in every downstream copy too.']
  ];
  SC.push({
    id: 'which', icon: '🧭', title: 'Which technique when?', sub: 'Eight scenario cards, eight tools. Pick the one that fits best.',
    thumb: '<span style="font-size:48px">🧭</span>',
    steps: [
      function (el) {
        var box = h(title('Pick the <em>tool</em>', 'One card at a time. A wrong pick tells you what that tool does; try again until it fits.') +
          '<div class="sdots" id="wd"></div><div class="scen" id="ws"></div><div class="tools8" id="wt"></div><div class="banner mt" id="wr" style="display:none"></div><div class="ctrls"><button class="btn acc" id="wn" style="display:none">Next card →</button></div>');
        el.appendChild(box);
        var k = 0, res = [];
        function draw() {
          box.querySelector('#wd').innerHTML = CARDS.map(function (_, i) { return '<i class="' + (res[i] === true ? 'r' : res[i] === false ? 'w' : '') + (i === k ? ' c' : '') + '"></i>'; }).join('');
          if (k >= CARDS.length) {
            var ok = res.filter(Boolean).length;
            box.querySelector('#ws').innerHTML = '<span class="k">Done.</span> ' + ok + ' / ' + CARDS.length + ' right at the first try. ' + (ok === CARDS.length ? '🎉' : '');
            box.querySelector('#wt').innerHTML = ''; box.querySelector('#wr').style.display = 'none';
            var n = box.querySelector('#wn'); n.style.display = ''; n.textContent = '↺ Again'; n.onclick = function () { k = 0; res = []; draw(); };
            return;
          }
          var c = CARDS[k];
          box.querySelector('#ws').innerHTML = '<span class="k">' + (k + 1) + ' / ' + CARDS.length + '</span> ' + c[1];
          box.querySelector('#wt').innerHTML = TOOLS.map(function (t) { return '<button data-t="' + t[0] + '">' + t[1] + '</button>'; }).join('');
          box.querySelector('#wr').style.display = 'none'; box.querySelector('#wn').style.display = 'none';
          box.querySelectorAll('#wt button').forEach(function (b) {
            b.onclick = function () {
              var right = b.dataset.t === c[0];
              if (res[k] === undefined) res[k] = right;
              b.classList.add(right ? 'right' : 'wrong');
              var r = box.querySelector('#wr'); r.style.display = 'block'; r.className = 'banner mt ' + (right ? 'ok' : 'warn');
              r.innerHTML = right ? '✓ ' + c[2] : '✗ Not the best fit: ' + HINT[b.dataset.t] + ' Try another one.';
              if (right) {
                box.querySelectorAll('#wt button').forEach(function (x) { x.disabled = true; });
                var n = box.querySelector('#wn'); n.style.display = ''; n.textContent = k < CARDS.length - 1 ? 'Next card →' : 'See the score';
                n.onclick = function () { k++; draw(); };
              }
              box.querySelector('#wd').innerHTML = CARDS.map(function (_, i) { return '<i class="' + (res[i] === true ? 'r' : res[i] === false ? 'w' : '') + (i === k ? ' c' : '') + '"></i>'; }).join('');
            };
          });
        }
        draw();
      },
      function (el) {
        el.appendChild(h(title('The privacy <em>journey</em>') + '<div class="journey">' + [['🔎', 'Find', 'classification, tags'], ['👀', 'Limit', 'filters, masks, ABAC, views'], ['🧬', 'Change', 'mask, hash, tokenize, encrypt'], ['🧽', 'Forget', 'DELETE, PURGE, VACUUM, CDF'], ['🧾', 'Prove', 'audit, lineage']].map(function (c, i) { return '<div class="card sk' + (i % 2 ? ' alt' : '') + '" style="animation-delay:' + i * 0.12 + 's"><b>' + c[0] + '</b><span>' + c[1] + '</span><div class="small">' + c[2] + '</div></div>'; }).join('') + '</div>' +
          '<div class="callout sk thin acc">Grants answer "which tables". Everything on this board answers "which rows, which values, for how long, and can we show it".</div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'which', q: 'Hundreds of tables, new ones every week, and the rule is "mask national IDs for everyone outside HR". What do you build?',
          options: ['A column mask on each table, added in every pipeline', 'A dynamic view per table', 'Governed tags on the columns plus one ABAC column-mask policy on the catalog', 'Encrypt every national ID'],
          correct: 2, why: 'ABAC scales by tag: one policy covers existing and future tables, and classification can help keep the tags complete.' }));
      }
    ]
  });
})();
