/* Data privacy storyboard: frames 1-4. Pillars → classify → what do I see? → ABAC at scale.
   scenes2.js adds de-identification, erasure, evidence and "which technique when". */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc;
  var SC = window.PRIV_SCENES = [];
  var GOV = 'https://misrori.github.io/databricksedu/extras/governance-storyboard/';

  // SQL with the same colours as the other boards
  var KW = 'SELECT|FROM|WHERE|GRANT|ON|TO|TABLE|CREATE|OR|REPLACE|VIEW|FUNCTION|RETURNS|RETURN|CASE|WHEN|THEN|ELSE|END|ALTER|SET|ROW|FILTER|COLUMN|COLUMNS|MASK|POLICY|EXCEPT|FOR|TABLES|MATCH|AS|USING|EXISTS|AND|DROP|TAG|UNSET|DELETE|REORG|APPLY|PURGE|VACUUM|RETAIN|HOURS|VERSION|OF|MERGE|INTO|MATCHED|INSERT|VALUES|IS|NOT|NULL|IN|DISTINCT|ORDER|BY|GROUP|DESC|LIMIT|INTERVAL|DAYS|TBLPROPERTIES|BOOLEAN|STRING|JOIN|WITH|COUNT|DESCRIBE|HISTORY';
  var KWRE = new RegExp('\\b(' + KW + ')\\b(?![^<]*<\\/span>)', 'g');
  function sql(txt, cls) {
    return '<pre class="code' + (cls ? ' ' + cls : '') + '">' + esc(txt).replace(/(--[^\n]*)/g, '<span class="cm">$1</span>').replace(KWRE, '<span class="kw">$1</span>') + '</pre>';
  }
  function tbl(head, rows, cls) {
    return '<div class="wrapx"><table class="dt2 mini">' + '<tr>' + head.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr>' +
      (rows.length ? rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + (c === null ? '<i class="nul">NULL</i>' : c) + '</td>'; }).join('') + '</tr>'; }).join('')
        : '<tr><td colspan="' + head.length + '"><i class="nul">0 rows</i></td></tr>') + '</table></div>';
  }
  window.PRIV = { sql: sql, tbl: tbl, GOV: GOV };

  // ─────────────────────────────────────────────────────────────── 1 · pillars
  var BUCKETS = [['p', '🙋 Privacy', 'the person\'s rights, proper use'], ['s', '🔐 Security', 'keep the wrong people out'], ['g', '🧭 Governance', 'owners, rules, tags, one place'], ['c', '📋 Compliance', 'prove it against a law']];
  var PILL = [
    ['p', 'A customer asks which data you hold about her, and you can answer.', 'Privacy: the rights of the person the data is about (access, erasure, objection).'],
    ['s', 'Storage and network traffic are encrypted.', 'Security: it protects the data from outsiders, whoever the data is about.'],
    ['g', 'Every schema and table has an owning group and a description.', 'Governance: someone is responsible for each piece of data.'],
    ['c', 'You show an auditor who read the payroll table last quarter.', 'Compliance: evidence that the rules were followed.'],
    ['p', 'Collect only the columns the purpose needs, and keep them only as long as needed.', 'Privacy: data minimisation and storage limitation are privacy principles.'],
    ['s', 'Jobs sign in with OAuth service principals, not shared passwords.', 'Security: identity and authentication.'],
    ['g', 'Grants go to account groups, defined once in Unity Catalog for every workspace.', 'Governance: one place decides access.'],
    ['c', 'Each control is mapped to an article of GDPR or HIPAA.', 'Compliance: meeting a named law or standard.'],
    ['p', 'Analysts work with a pseudonymous customer key instead of the e-mail.', 'Privacy by design: the analysis works without the identity.'],
    ['s', 'Only the company network or a private link reaches the workspace.', 'Security: network controls.'],
    ['g', 'Sensitive columns carry tags that policies can match.', 'Governance: classification is the metadata that drives the controls.'],
    ['c', 'A record of processing lists each purpose and its retention period.', 'Compliance: GDPR Article 30 asks for this record.']
  ];
  SC.push({
    id: 'pillars', icon: '🏛️', title: 'Privacy, security, governance, compliance', sub: 'Four words that get mixed up. Sort twelve statements into the right bucket.',
    thumb: '<div class="th-grid"><span>🙋 privacy</span><span>🔐 security</span><span>🧭 governance</span><span>📋 compliance</span></div>',
    steps: [
      function (el) {
        var box = h(title('Sort the <em>statements</em>', 'Drag a card into a bucket, or click a card and then a bucket. Then press check.') +
          '<div class="pool2" id="pp"></div><div class="buckets" id="pb"></div><div class="ctrls"><button class="btn acc" id="pck">✓ Check</button><button class="btn" id="prs">↺ Start again</button><span id="pres" class="pv-note"></span></div><div id="pwhy" class="pv-small"></div>');
        el.appendChild(box);
        var at = PILL.map(function () { return null; }), sel = -1, checked = false;
        function card(i) {
          var cls = checked && at[i] ? (at[i] === PILL[i][0] ? ' right' : ' wrong') : '';
          return '<div class="scard' + (i === sel ? ' sel' : '') + cls + '" draggable="true" data-i="' + i + '" title="' + (checked && at[i] ? esc(PILL[i][2]) : '') + '">' + PILL[i][1] + '</div>';
        }
        function draw() {
          box.querySelector('#pp').innerHTML = PILL.map(function (_, i) { return at[i] ? '' : card(i); }).join('') || '<span class="pv-small">All sorted. Press ✓ Check.</span>';
          box.querySelector('#pb').innerHTML = BUCKETS.map(function (b) {
            return '<div class="bucket2 ' + b[0] + '" data-b="' + b[0] + '"><h5>' + b[1] + '<small>' + b[2] + '</small></h5>' + PILL.map(function (_, i) { return at[i] === b[0] ? card(i) : ''; }).join('') + '</div>';
          }).join('');
          box.querySelectorAll('.scard').forEach(function (c) {
            c.onclick = function (e) { e.stopPropagation(); var i = +c.dataset.i; sel = sel === i ? -1 : i; draw(); };
            c.ondragstart = function (e) { e.dataTransfer.setData('text/plain', c.dataset.i); };
          });
          box.querySelectorAll('.bucket2').forEach(function (b) {
            b.onclick = function () { if (sel >= 0) { at[sel] = b.dataset.b; sel = -1; checked = false; draw(); } };
            b.ondragover = function (e) { e.preventDefault(); b.classList.add('over'); };
            b.ondragleave = function () { b.classList.remove('over'); };
            b.ondrop = function (e) { e.preventDefault(); var i = +e.dataTransfer.getData('text/plain'); if (!isNaN(i)) { at[i] = b.dataset.b; sel = -1; checked = false; draw(); } };
          });
          box.querySelector('#pp').ondragover = function (e) { e.preventDefault(); };
          box.querySelector('#pp').ondrop = function (e) { e.preventDefault(); var i = +e.dataTransfer.getData('text/plain'); if (!isNaN(i)) { at[i] = null; checked = false; draw(); } };
        }
        box.querySelector('#pck').onclick = function () {
          checked = true; draw();
          var placed = at.filter(Boolean).length, ok = at.filter(function (b, i) { return b === PILL[i][0]; }).length;
          box.querySelector('#pres').innerHTML = '<b>' + ok + ' / ' + PILL.length + '</b> right' + (placed < PILL.length ? ' (' + (PILL.length - placed) + ' not sorted yet)' : '') + (ok === PILL.length ? ' 🎉' : '. Hover a red card to see why.');
          box.querySelector('#pwhy').innerHTML = at.map(function (b, i) { return b && b !== PILL[i][0] ? '✗ <i>' + PILL[i][1] + '</i> → ' + PILL[i][2] : ''; }).filter(Boolean).join('<br>');
        };
        box.querySelector('#prs').onclick = function () { at = PILL.map(function () { return null; }); sel = -1; checked = false; box.querySelector('#pres').innerHTML = ''; box.querySelector('#pwhy').innerHTML = ''; draw(); };
        draw();
      },
      function (el) {
        el.appendChild(h(title('How the four <em>fit together</em>') + '<div class="cols"><div>' + list([
          '<b>Security</b> keeps attackers out. A perfectly secure platform can still misuse personal data.',
          '<b>Privacy</b> is about the people in the rows: use their data for a stated purpose, show each person only what they need, forget them when asked.',
          '<b>Governance</b> is the machinery in Unity Catalog: owners, groups, grants, tags, filters, masks, policies, lineage.',
          '<b>Compliance</b> is proving it for a named law (GDPR, HIPAA, CCPA…): audit logs, lineage and documented processes.']) + '</div>' +
          '<div class="card sk alt"><h4 class="h4">This board vs the Governance board</h4>' + list(['The <a href="' + GOV + '" target="_blank" rel="noopener">Governance storyboard ↗</a> teaches the mechanics: identities, grants, views, row filters, masks.',
            'This board uses those tools for <b>personal data</b>: find it, limit it, change it, erase it, prove it.',
            '+Rule of thumb: grants decide <i>which tables</i>, privacy controls decide <i>which rows and values</i>.']) + '</div></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'pillars', q: 'All data is encrypted at rest and in transit, and only employees can sign in. Every employee can read every customer\'s e-mail and date of birth. Is that a privacy problem?',
          options: ['No: the data is encrypted, so it is protected', 'Yes: encryption is security; privacy also limits what insiders see and why', 'Only if the data leaves the company', 'No: it is a compliance problem, not a privacy one'],
          correct: 1, why: 'Encryption and sign-in keep outsiders out. Privacy asks whether each insider needs each value for a purpose: least privilege, masks and filters.' }));
      }
    ]
  });

  // ─────────────────────────────────────────────────────────────── 2 · classify
  var CCOLS = [
    { n: 'customer_id', cls: null, v: ['1001', '1002', '1003', '1004'] },
    { n: 'full_name', cls: 'class.name', pv: 'name', v: ['Maya Chen', 'Tom Baker', 'Reka Toth', 'Kenji Sato'] },
    { n: 'email', cls: 'class.email_address', pv: 'email', v: ['maya.chen@example.com', 'tom.b@example.org', 'reka.t@example.net', 'k.sato@example.jp'] },
    { n: 'phone', cls: 'class.phone_number', pv: 'phone', v: ['+1 415 555 0133', '+1 212 555 0177', '+36 20 555 0144', '+81 3 5555 0166'] },
    { n: 'birth_date', cls: 'class.date_of_birth', pv: 'birth_date', v: ['1991-06-30', '1985-01-19', '1993-09-08', '1979-03-14'] },
    { n: 'national_id', cls: 'class.us_ssn', pv: 'national_id', v: ['512-44-7310', '233-18-4402', '590-12-3348', '145-66-2051'] },
    { n: 'country', cls: null, v: ['US', 'US', 'HU', 'JP'] },
    { n: 'support_note', cls: null, pv: 'free_text', gap: true, v: ['call me on +1 415 555 0133', 'invoice please', 'my wife Kate pays', 'ok'] },
    { n: 'lifetime_value', cls: null, v: ['1840.50', '312.00', '977.10', '45.90'] }
  ];
  SC.push({
    id: 'classify', icon: '🔎', title: 'Discover and classify', sub: 'You cannot protect what you have not found. Scan a table, review the tags, add your own.',
    thumb: '<div class="th-row"><span>email</span><span class="b">class.email_address</span><span class="d">pii</span></div>',
    steps: [
      function (el) {
        var box = h(title('Scan <em>dp.crm.customers</em>', 'Press scan. Data classification samples values and tags the columns it is confident about. Click a <span class="tg sys">class.*</span> tag to exclude a wrong detection; click <b>+ pii</b> to add your own governed tag.') +
          '<div class="ctrls"><button class="btn acc" id="csc">🔎 Scan the table</button><button class="btn" id="crs">↺ Reset</button><span id="cst" class="pv-small"></span></div>' +
          '<div id="ct"></div><div class="cols mt" style="grid-template-columns:1fr 1fr;gap:14px"><div><div class="pv-small">SQL you ran</div><div id="clog"></div></div><div><div class="pv-small">what <span class="mono">information_schema.column_tags</span> holds now</div><div id="cinfo"></div></div></div>');
        el.appendChild(box);
        var found = {}, excl = {}, pii = {}, log = [], timer = null;
        function draw() {
          var head = CCOLS.map(function (c, i) {
            var t = '';
            if (found[i]) t += '<span class="tg sys x' + (excl[i] ? ' off' : '') + '" data-x="' + i + '" title="' + (excl[i] ? 'excluded: click to restore' : 'click to exclude this detection') + '">' + c.cls + '</span>';
            if (pii[i]) t += '<span class="tg usr">pii = ' + c.pv2 + '</span>';
            var hot = (found[i] && !excl[i]) || pii[i];
            return '<th class="' + (hot ? 'pii' : '') + '">' + c.n + '<div>' + t + '</div><button class="tg x" data-p="' + i + '" style="border:1px solid #ccc;background:#fff">' + (pii[i] ? '− pii' : '+ pii') + '</button></th>';
          }).join('');
          var body = [0, 1, 2, 3].map(function (r) { return '<tr>' + CCOLS.map(function (c, i) { var hot = (found[i] && !excl[i]) || pii[i]; return '<td class="' + (hot ? 'pii' : '') + '">' + esc(c.v[r]) + '</td>'; }).join('') + '</tr>'; }).join('');
          box.querySelector('#ct').innerHTML = '<div class="wrapx"><table class="dt2 mini"><tr>' + head + '</tr>' + body + '</table></div>';
          box.querySelectorAll('[data-x]').forEach(function (b) { b.onclick = function () { var i = +b.dataset.x; excl[i] = !excl[i]; draw(); }; });
          box.querySelectorAll('[data-p]').forEach(function (b) {
            b.onclick = function () {
              var i = +b.dataset.p, c = CCOLS[i]; c.pv2 = c.pv || 'other';
              pii[i] = !pii[i];
              log.push(pii[i] ? 'SET TAG ON COLUMN dp.crm.customers.' + c.n + ' pii = ' + c.pv2 + ';' : 'UNSET TAG ON COLUMN dp.crm.customers.' + c.n + ' pii;');
              draw();
            };
          });
          box.querySelector('#clog').innerHTML = sql(log.length ? log.slice(-6).join('\n') : '-- nothing yet: click + pii on a column');
          var rows = [];
          CCOLS.forEach(function (c, i) {
            if (found[i] && !excl[i]) rows.push([c.n, c.cls, '<i class="nul">(none)</i>']);
            if (pii[i]) rows.push([c.n, 'pii', c.pv2]);
          });
          box.querySelector('#cinfo').innerHTML = sql("SELECT column_name, tag_name, tag_value\nFROM dp.information_schema.column_tags\nWHERE schema_name = 'crm' AND table_name = 'customers';") +
            '<div style="margin-top:6px">' + tbl(['column_name', 'tag_name', 'tag_value'], rows) + '</div>';
          var nf = Object.keys(found).length, gapTagged = pii[7];
          box.querySelector('#cst').innerHTML = nf ? nf + ' columns detected' + (gapTagged ? '' : ' · ⚠️ look at <b>support_note</b>: free text, no tag') : '';
        }
        box.querySelector('#csc').onclick = function () {
          if (timer) return;
          var order = CCOLS.map(function (c, i) { return c.cls ? i : -1; }).filter(function (i) { return i >= 0; }), k = 0;
          timer = setInterval(function () { if (k >= order.length) { clearInterval(timer); timer = null; return; } found[order[k++]] = true; draw(); }, 350);
        };
        box.querySelector('#crs').onclick = function () { if (timer) { clearInterval(timer); timer = null; } found = {}; excl = {}; pii = {}; log = []; draw(); };
        draw();
      },
      function (el) {
        el.appendChild(h(title('What the scan <em>does and does not</em> do') + '<div class="cols"><div>' + list([
          '<b>Data classification</b> (Unity Catalog) scans catalogs on a schedule and detects classes such as <span class="mono">class.name</span>, <span class="mono">class.email_address</span>, <span class="mono">class.phone_number</span>, <span class="mono">class.date_of_birth</span>, <span class="mono">class.us_ssn</span>. Country ID cards have their own classes.',
          'Results land in <span class="mono">system.data_classification.results</span>. <b>Auto-tagging</b> is a choice per class: when on, detected columns get the <span class="mono">class.*</span> system tag.',
          'You <b>review</b> detections and can exclude a wrong one; the tag is removed and not applied again.',
          'Your own <b>governed tags</b> (here <span class="mono">pii</span>) use <span class="mono">SET TAG</span> / <span class="mono">UNSET TAG</span> (Databricks Runtime 16.1+) or <span class="mono">ALTER TABLE … ALTER COLUMN … SET TAGS (…)</span>.']) + '</div>' +
          '<div class="card sk alt"><h4 class="h4">Gaps a scan leaves</h4>' + list(['-<b>Free text</b>: notes, comments, JSON blobs hide e-mails and phone numbers in a few rows only.',
            '-<b>Quasi-identifiers</b>: birth date + postcode + gender identify most people, though no single column is "PII".',
            '-<b>Files</b> in volumes and the raw landing zone.',
            '+A tag is only metadata. Something has to <b>use</b> it: a policy, a mask, a review. That is the next frame.']) + '</div></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'classify', q: 'Auto-tagging put <span class="mono">class.email_address</span> on <span class="mono">customers.email</span>. Nothing else was done. What can an analyst with SELECT see?',
          options: ['Nothing: tagged columns are hidden automatically', 'The e-mails, as before: a tag protects nothing until a policy or mask uses it', 'Masked e-mails, because system tags imply a mask', 'An error until an admin reviews the tag'],
          correct: 1, why: 'Tags describe data. Protection comes from a row filter, a column mask or an ABAC policy that matches the tag.' }));
      }
    ]
  });

  // ─────────────────────────────────────────────────────────────── 3 · what do I see?
  var EMP = [
    [1, 'Anna Kovacs', 'anna.kovacs@corp.eu', '+36 30 555 0101', 'HU-880412-1234', 'EU', 61200],
    [2, 'Felix Weber', 'felix.weber@corp.eu', '+49 151 555 2020', 'DE-L01X00T47', 'EU', 84500],
    [3, 'Maya Chen', 'maya.chen@corp.eu', '+1 415 555 0133', '512-44-7310', 'US', 97000],
    [4, 'Tom Baker', 'tom.baker@corp.eu', '+1 212 555 0177', '233-18-4402', 'US', 88800],
    [5, 'Reka Toth', 'reka.toth@corp.eu', '+36 20 555 0144', 'HU-930908-5521', 'EU', 70400],
    [6, 'Kenji Sato', 'kenji.sato@corp.eu', '+81 3 5555 0166', 'JP-4471-0093', 'APAC', 79300]
  ];
  var WHO = {
    you: { l: '🧑‍💻 You', s: 'dp_analysts · not in dp_hr_admins', admin: false, mgr: false },
    admin: { l: '🧑‍💻 You, in dp_hr_admins', s: 'dp_analysts + dp_hr_admins', admin: true, mgr: false },
    mgr: { l: '👩‍💼 Maria, a manager', s: 'dp_managers · region EU', admin: false, mgr: true, region: 'EU' }
  };
  var CTL = {
    view: { icon: '🪞', l: 'dynamic view', setup: "CREATE OR REPLACE VIEW dp.hr.employees_v AS\nSELECT emp_id, full_name, email, phone, national_id, region,\n  CASE WHEN is_account_group_member('dp_hr_admins')\n         OR is_account_group_member('dp_managers')\n       THEN salary END AS salary\nFROM dp.hr.employees;\n-- grant SELECT on the view, not on the table",
      on: '-- readers query the view\nSELECT * FROM dp.hr.employees_v;', off: 'DROP VIEW dp.hr.employees_v;' },
    rf: { icon: '🚦', l: 'row filter', setup: "CREATE OR REPLACE FUNCTION dp.sec.region_filter(r STRING)\nRETURNS BOOLEAN\nRETURN is_account_group_member('dp_hr_admins')\n    OR EXISTS (SELECT 1 FROM dp.sec.managers m\n               WHERE m.email = current_user() AND m.region = r);",
      on: 'ALTER TABLE dp.hr.employees\n  SET ROW FILTER dp.sec.region_filter ON (region);', off: 'ALTER TABLE dp.hr.employees DROP ROW FILTER;' },
    mask: { icon: '🎭', l: 'column mask', setup: "CREATE OR REPLACE FUNCTION dp.sec.mask_nid(v STRING)\nRETURNS STRING\nRETURN CASE WHEN is_account_group_member('dp_hr_admins') THEN v\n            ELSE concat('***', right(v, 4)) END;",
      on: 'ALTER TABLE dp.hr.employees\n  ALTER COLUMN national_id SET MASK dp.sec.mask_nid;', off: 'ALTER TABLE dp.hr.employees\n  ALTER COLUMN national_id DROP MASK;' },
    abac: { icon: '🏷️', l: 'ABAC policy', setup: "-- email and phone carry class.email_address / class.phone_number\nCREATE OR REPLACE FUNCTION dp.sec.redact(v STRING)\nRETURNS STRING\nRETURN '[REDACTED]';   -- who is exempt lives in the policy",
      on: "CREATE POLICY redact_contact\nON SCHEMA dp.hr\nCOLUMN MASK dp.sec.redact\nTO `account users` EXCEPT `dp_hr_admins`\nFOR TABLES\nMATCH COLUMNS has_tag('class.email_address')\n           OR has_tag('class.phone_number') AS c\nON COLUMN c;", off: 'DROP POLICY redact_contact ON SCHEMA dp.hr;' }
  };
  function seeAs(w, on) {
    var rows = EMP.filter(function (r) { return !on.rf || w.admin || (w.mgr && r[5] === w.region); });
    return rows.map(function (r) {
      var m = function (v) { return '<span class="mk2">' + v + '</span>'; };
      return [r[0], r[1],
        on.abac && !w.admin ? m('[REDACTED]') : r[2],
        on.abac && !w.admin ? m('[REDACTED]') : r[3],
        on.mask && !w.admin ? m('***' + r[4].slice(-4)) : r[4],
        r[5],
        on.view && !(w.admin || w.mgr) ? null : r[6]];
    });
  }
  SC.push({
    id: 'controls', icon: '👀', title: 'What do I see?', sub: 'One employees table, three people, four controls. Switch them on and off and watch the result and the SQL.',
    thumb: '<div class="th-row"><span class="a">🪞 view</span><span class="c">🚦 filter</span><span class="d">🎭 mask</span><span class="b">🏷️ policy</span></div>',
    steps: [
      function (el) {
        var box = h('<div class="idsw" id="cw"></div><div class="tsw" id="cs"></div><div class="cgrid"><div><div class="qline2" id="cq"></div><div id="cr"></div><div class="applied" id="ca"></div></div>' +
          '<div><div class="sqltabs" id="ctb"></div><div id="csql"></div></div></div>');
        el.appendChild(box);
        var who = 'you', on = { view: false, rf: false, mask: false, abac: false }, tab = 'rf';
        function draw() {
          var w = WHO[who];
          box.querySelector('#cw').innerHTML = '<span class="h4" style="font-size:24px;align-self:center;margin-right:4px">Run as:</span>' + Object.keys(WHO).map(function (k) { return '<button data-w="' + k + '" class="' + (k === who ? 'on' : '') + '">' + WHO[k].l + '<small>' + WHO[k].s + '</small></button>'; }).join('');
          box.querySelector('#cs').innerHTML = Object.keys(CTL).map(function (k) { return '<label class="toggle' + (on[k] ? ' on' : '') + '"><input type="checkbox" data-k="' + k + '"' + (on[k] ? ' checked' : '') + '><span class="sw"></span> ' + CTL[k].icon + ' ' + CTL[k].l + '</label>'; }).join('');
          box.querySelector('#cq').innerHTML = '▶ <b>SELECT * FROM ' + (on.view ? 'dp.hr.employees_v' : 'dp.hr.employees') + '</b> <span class="pv-small">as ' + w.l.replace(/^\S+ /, '') + '</span>';
          var rows = seeAs(w, on);
          box.querySelector('#cr').innerHTML = tbl(['emp_id', 'full_name', 'email', 'phone', 'national_id', 'region', 'salary'], rows).replace(/<td><span class="mk2">/g, '<td class="mk"><span>');
          var a = [];
          if (on.rf) a.push('🚦 ' + rows.length + ' of ' + EMP.length + ' rows: ' + (w.admin ? 'HR admins pass the filter.' : w.mgr ? 'Maria is in <span class="mono">dp.sec.managers</span> for EU.' : 'the function returns FALSE for every row. Deny by default.'));
          if (on.mask) a.push('🎭 national_id: ' + (w.admin ? 'the mask returns the real value for HR admins.' : 'only the last four characters.'));
          if (on.abac) a.push('🏷️ email, phone: ' + (w.admin ? 'dp_hr_admins is in the policy\'s EXCEPT list.' : 'matched by tag, redacted. Nobody touched this table to make it happen.'));
          if (on.view) a.push('🪞 salary: ' + (w.admin || w.mgr ? 'visible through the view.' : 'NULL through the view.') + ' The table\'s filter and masks still apply under the view.');
          if (!a.length) a.push('No control is on: everyone with SELECT sees every row and value. Switch something on above.');
          box.querySelector('#ca').innerHTML = a.map(function (x) { return '<div>' + x + '</div>'; }).join('');
          box.querySelector('#ctb').innerHTML = Object.keys(CTL).map(function (k) { return '<button data-t="' + k + '" class="' + (k === tab ? 'on' : '') + '">' + CTL[k].icon + ' ' + CTL[k].l + '<i>' + (on[k] ? '● on' : '○ off') + '</i></button>'; }).join('');
          var c = CTL[tab];
          box.querySelector('#csql').innerHTML = '<div class="sqlpart"><div class="lbl">setup, once</div>' + sql(c.setup) + '</div>' +
            '<div class="sqlpart"><div class="lbl">' + (on[tab] ? '▶ attach (what is in force now)' : 'attach') + '</div>' + sql(c.on, on[tab] ? '' : 'dimpre') + '</div>' +
            '<div class="sqlpart"><div class="lbl">' + (on[tab] ? 'remove' : '▶ remove (what is in force now)') + '</div>' + sql(c.off, on[tab] ? 'dimpre' : '') + '</div>';
          box.querySelectorAll('[data-w]').forEach(function (b) { b.onclick = function () { who = b.dataset.w; draw(); }; });
          box.querySelectorAll('[data-k]').forEach(function (x) { x.onchange = function () { on[x.dataset.k] = x.checked; tab = x.dataset.k; draw(); }; });
          box.querySelectorAll('[data-t]').forEach(function (b) { b.onclick = function () { tab = b.dataset.t; draw(); }; });
        }
        draw();
      },
      function (el) {
        el.appendChild(h(title('Four controls, <em>side by side</em>') + '<table class="tbl" style="font-size:15px"><tr><th></th><th>Lives on</th><th>Who is exempt</th><th>Reaches new tables?</th><th>Bypass risk</th></tr>' +
          '<tr><td>🪞 dynamic view</td><td>a second object</td><td>CASE WHEN in the view</td><td>no</td><td>readers must not have SELECT on the table</td></tr>' +
          '<tr><td>🚦 row filter</td><td>the table</td><td>logic in the function</td><td>no, one table at a time</td><td>none: every query, the owner\'s too</td></tr>' +
          '<tr><td>🎭 column mask</td><td>a column</td><td>logic in the function</td><td>no</td><td>none</td></tr>' +
          '<tr><td>🏷️ ABAC policy</td><td>catalog / schema / table</td><td><span class="mono">TO … EXCEPT …</span></td><td><b>yes</b>, wherever the tag matches</td><td>an untagged column is not covered</td></tr></table>' +
          '<div class="cols mt"><div>' + list(['Masks run <b>before</b> your WHERE and GROUP BY: you cannot filter around a mask.',
            'One distinct row filter per table and one mask per column must resolve for a user. If several different ones apply, Databricks returns an error instead of guessing.',
            'ABAC needs serverless or Databricks Runtime 16.4+; older clusters cannot read ABAC-secured tables.']) + '</div><div class="card sk alt">' +
          list(['Use <span class="mono">is_account_group_member()</span> in functions and views, not the legacy <span class="mono">is_member()</span>.', 'Keep functions simple SQL: they run on every scan.', 'The mechanics, step by step: <a href="' + GOV + '#rowfilter" target="_blank" rel="noopener">Governance storyboard ↗</a>.']) + '</div></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'controls1', q: 'You must take the mask off <span class="mono">national_id</span> but keep the function for later. Which statement?',
          options: ['<span class="mono">DROP FUNCTION dp.sec.mask_nid</span>', '<span class="mono">ALTER TABLE dp.hr.employees ALTER COLUMN national_id DROP MASK</span>', '<span class="mono">ALTER TABLE dp.hr.employees DROP ROW FILTER</span>', '<span class="mono">REVOKE EXECUTE ON FUNCTION dp.sec.mask_nid</span>'],
          correct: 1, why: 'DROP MASK detaches the mask from the column; the function stays. DROP ROW FILTER is for the row filter, and you cannot drop a function that is still in use as a mask.' }));
        el.appendChild(api.quiz({ id: 'controls2', q: 'The ABAC policy redacts <span class="mono">class.email_address</span> columns for <span class="mono">account users</span> except <span class="mono">dp_hr_admins</span>. Maria is a manager, not an HR admin. What does she see in <span class="mono">email</span>?',
          options: ['The real e-mail, because managers pass the row filter', '<span class="mono">[REDACTED]</span>', 'NULL', 'Only the rows of her region, with real e-mails'],
          correct: 1, why: 'The row filter decides rows; the policy decides values. Maria is in account users and not in the EXCEPT list, so the mask applies to her.' }));
      }
    ]
  });

  // ─────────────────────────────────────────────────────────────── 4 · ABAC at scale
  var POLICY = "CREATE FUNCTION dp.sec.mask_email(v STRING)\nRETURNS STRING\nRETURN regexp_replace(v, '^[^@]+', '***');\n\nCREATE POLICY mask_emails\nON CATALOG dp\nCOLUMN MASK dp.sec.mask_email\nTO `account users` EXCEPT `dp_hr_admins`\nFOR TABLES\nMATCH COLUMNS has_tag_value('pii', 'email') AS e\nON COLUMN e;";
  function startTables() {
    return [
      { n: 'dp.hr.employees', cols: [['full_name', false, 'Anna Kovacs'], ['email', true, 'anna.kovacs@corp.eu']] },
      { n: 'dp.crm.customers', cols: [['email', true, 'maya.chen@example.com'], ['country', false, 'US']] }
    ];
  }
  var NEWT = [
    { n: 'dp.mkt.leads', cols: [['lead_email', false, 'k.sato@example.jp'], ['campaign', false, 'winter-26']] },
    { n: 'dp.support.tickets', cols: [['requester', false, 'tom.b@example.org'], ['subject', false, 'Refund']] }
  ];
  SC.push({
    id: 'abac', icon: '🏷️', title: 'Tags + one policy', sub: 'A new table with a tagged column is masked with no new code. Remove the tag and the value is back.',
    thumb: '<div class="th-row"><span class="d">🏷️ pii=email</span><i>→</i><span class="b">📜 1 policy</span><i>→</i><span>🎭 every table</span></div>',
    steps: [
      function (el) {
        var box = h(title('One policy, <em>many tables</em>', 'The policy below is in force on catalog <span class="mono">dp</span>. Create tables, tag and untag columns, and look at the values as an analyst.') +
          '<div class="cgrid"><div><div class="ctrls"><button class="btn" id="an0">+ CREATE TABLE ' + NEWT[0].n + '</button><button class="btn" id="an1">+ CREATE TABLE ' + NEWT[1].n + '</button></div>' +
          '<div class="ctrls"><label class="toggle"><input type="checkbox" id="apol" checked><span class="sw"></span> policy <span class="mono">mask_emails</span> exists</label>' +
          '<label class="toggle"><input type="checkbox" id="aadm"><span class="sw"></span> view as an HR admin</label></div>' +
          '<div class="tcards2" id="atc"></div><div class="banner info mt" id="anote"></div></div>' +
          '<div><div class="pv-small">in force</div><div id="apsql"></div><div class="pv-small mt">SQL you ran</div><div id="alog"></div></div></div>');
        el.appendChild(box);
        var T = startTables(), log = [], pol = true, adm = false, fresh = '';
        function draw() {
          box.querySelector('#atc').innerHTML = T.map(function (t) {
            return '<div class="tcard2' + (t.n === fresh ? ' fresh' : '') + '"><b>📋 ' + t.n + '</b>' + t.cols.map(function (c, j) {
              var masked = pol && !adm && c[1];
              var v = masked ? c[2].replace(/^[^@]+/, '***') : c[2];
              return '<div class="crow' + (masked ? ' mk' : '') + '">' + c[0] + (c[1] ? ' <span class="tg usr">pii=email</span>' : '') + '<span class="v">' + esc(v) + (masked ? ' 🎭' : '') + '</span>' +
                (c[2].indexOf('@') > 0 ? '<button data-t="' + t.n + '" data-c="' + j + '">' + (c[1] ? 'untag' : 'tag') + '</button>' : '') + '</div>';
            }).join('') + '</div>';
          }).join('');
          box.querySelectorAll('.crow button').forEach(function (b) {
            b.onclick = function () {
              var t = T.filter(function (x) { return x.n === b.dataset.t; })[0], c = t.cols[+b.dataset.c];
              c[1] = !c[1]; fresh = '';
              log.push(c[1] ? 'SET TAG ON COLUMN ' + t.n + '.' + c[0] + ' pii = email;' : 'UNSET TAG ON COLUMN ' + t.n + '.' + c[0] + ' pii;');
              draw();
            };
          });
          var emails = [], untagged = [];
          T.forEach(function (t) { t.cols.forEach(function (c) { if (c[2].indexOf('@') > 0) { emails.push(t.n + '.' + c[0]); if (!c[1]) untagged.push(t.n + '.' + c[0]); } }); });
          var n = emails.length - untagged.length;
          box.querySelector('#anote').innerHTML = adm ? 'HR admins are in the EXCEPT list: they see every value.' : !pol ? 'No policy: tags alone change nothing. Every e-mail is readable.' :
            '<b>' + (pol ? n : 0) + ' of ' + emails.length + '</b> e-mail columns masked.' + (untagged.length ? ' ⚠️ <span class="mono">' + untagged.join(', ') + '</span> hold e-mails but carry no tag, so the policy cannot see them.' : ' Every e-mail column is covered, and nobody wrote a mask per table.');
          box.querySelector('#apsql').innerHTML = sql(POLICY, pol ? '' : 'dimpre');
          box.querySelector('#alog').innerHTML = sql(log.length ? log.slice(-7).join('\n') : '-- create a table or click tag / untag');
          NEWT.forEach(function (t, i) { box.querySelector('#an' + i).disabled = T.some(function (x) { return x.n === t.n; }); });
        }
        NEWT.forEach(function (t, i) {
          box.querySelector('#an' + i).onclick = function () {
            T.push(JSON.parse(JSON.stringify(t))); fresh = t.n;
            log.push('CREATE TABLE ' + t.n + ' (' + t.cols.map(function (c) { return c[0] + ' STRING'; }).join(', ') + ');');
            draw();
          };
        });
        box.querySelector('#apol').onchange = function (e) { pol = e.target.checked; log.push(pol ? '-- CREATE POLICY mask_emails ON CATALOG dp … (as shown)' : 'DROP POLICY mask_emails ON CATALOG dp;'); draw(); };
        box.querySelector('#aadm').onchange = function (e) { adm = e.target.checked; draw(); };
        draw();
      },
      function (el) {
        el.appendChild(h(title('Why tags <em>scale</em>') + '<div class="cols"><div>' + list([
          'The policy sits <b>high</b> (catalog or schema) and matches columns by tag. Tables created tomorrow are covered the moment the column is tagged.',
          'The mask function is plain: <i>how</i> to mask. <i>Who</i> is exempt is in <span class="mono">TO … EXCEPT …</span>.',
          'Tag by hand, in the CREATE TABLE pipeline, or let data classification auto-tag with <span class="mono">class.*</span> and match those tags.',
          'Creating a policy needs <b>MANAGE</b> on the securable (or ownership) and EXECUTE on the function.']) + '</div>' +
          '<div class="card sk alt"><h4 class="h4">Keep it safe</h4>' + list(['+Use <b>governed tags</b>: a tag policy limits allowed values and who may assign them.',
            '-Who can <b>UNSET TAG</b> can switch protection off. Treat tag assignment as a privilege.',
            '-Name does not matter: <span class="mono">lead_email</span> untagged is not masked.',
            '+Watch tags drift: compare classification results with policies regularly.']) + '</div></div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'abac', q: 'A data engineer creates <span class="mono">dp.mkt.leads</span> and tags <span class="mono">lead_email</span> with <span class="mono">pii = email</span>. What else must happen before analysts see it masked?',
          options: ['ALTER TABLE … SET MASK on the new column', 'A new CREATE POLICY for the new table', 'Nothing: the catalog-level policy matches the tag', 'Run OPTIMIZE so the policy notices the table'],
          correct: 2, why: 'The policy on catalog dp matches every column tagged pii = email, in existing and future tables.' }));
      }
    ]
  });
})();
