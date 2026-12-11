/* Bundles storyboard: frames 4-6. targets (overrides merged key by key), modes (development vs production), deploy (lifecycle, redeploy, state). */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc, B = window.BD, SC = window.BD_SCENES;
  var USER = 'anna@clinic.example', SP = '6f1c2b0e-1d1a-4c55-9b0e-3f6a3c1d2e7f';
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  // ═══════════════════════════════════════════════════════════════ 4 · targets
  var TOP = {
    name: 'health_ingest',
    job_clusters: [{ job_cluster_key: 'main', new_cluster: { spark_version: '16.4.x-scala2.12', node_type_id: 'i3.xlarge', num_workers: 1 } }],
    tasks: [
      { task_key: 'bronze', job_cluster_key: 'main', notebook_task: { notebook_path: '../src/bronze.py' } },
      { task_key: 'silver', depends_on: [{ task_key: 'bronze' }], pipeline_task: { pipeline_id: '${resources.pipelines.health_silver.id}' } },
      { task_key: 'report', depends_on: [{ task_key: 'silver' }], timeout_seconds: 1800, sql_task: { warehouse_id: '${var.warehouse_id}' } }
    ]
  };
  var OVR = {
    dev: null,
    stage: { job_clusters: [{ job_cluster_key: 'main', new_cluster: { num_workers: 2 } }] },
    prod: {
      schedule: { quartz_cron_expression: '0 0 3 * * ?', timezone_id: 'UTC', pause_status: 'UNPAUSED' },
      job_clusters: [{ job_cluster_key: 'main', new_cluster: { node_type_id: 'i3.2xlarge', num_workers: 6 } }],
      tasks: [{ task_key: 'report', timeout_seconds: 3600 }, { task_key: 'publish', depends_on: [{ task_key: 'report' }], notebook_task: { notebook_path: '../src/publish.py' } }]
    }
  };
  function keyOf(o) { return o && typeof o === 'object' ? (o.task_key !== undefined ? 'task_key' : o.job_cluster_key !== undefined ? 'job_cluster_key' : null) : null; }
  function leaves(o, p, out) {
    if (o && typeof o === 'object') {
      if (Array.isArray(o)) o.forEach(function (x) { var k = keyOf(x); leaves(x, p + '[' + (k ? x[k] : '?') + ']', out); });
      else Object.keys(o).forEach(function (k) { leaves(o[k], p + '.' + k, out); });
    }
    out[p] = 1; return out;
  }
  // merge override into base; prov[path] = 'chg' (overridden) | 'add' (only in the target)
  function merge(base, ov, p, prov) {
    var r = clone(base);
    Object.keys(ov).forEach(function (k) {
      var a = r[k], b = ov[k], pp = p + '.' + k;
      if (Array.isArray(a) && Array.isArray(b) && b.length && keyOf(b[0])) {
        b.forEach(function (it) {
          var kk = keyOf(it), m = a.filter(function (x) { return x[kk] === it[kk]; })[0], ip = pp + '[' + it[kk] + ']';
          if (m) { a[a.indexOf(m)] = merge(m, it, ip, prov); delete prov[ip + '.' + kk]; }
          else { a.push(clone(it)); Object.keys(leaves(it, ip, {})).forEach(function (q) { prov[q] = 'add'; }); }
        });
      } else if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) r[k] = merge(a, b, pp, prov);
      else { var had = a !== undefined; r[k] = clone(b); Object.keys(leaves(b, pp, {})).forEach(function (q) { prov[q] = had ? 'chg' : 'add'; }); }
    });
    return r;
  }
  // YAML lines with a path per line
  function ylines(o, ind, p, out) {
    out = out || []; var sp = new Array(ind + 1).join(' ');
    Object.keys(o).forEach(function (k) {
      var v = o[k], pp = p + '.' + k;
      if (Array.isArray(v)) {
        out.push({ t: sp + k + ':', p: pp });
        v.forEach(function (it) {
          var kk = keyOf(it), ip = pp + '[' + (kk ? it[kk] : '?') + ']', sub = [];
          ylines(it, ind + 4, ip, sub);
          if (sub.length) { sub[0].t = sp + '  - ' + sub[0].t.trim(); sub[0].p = sub[0].p; sub[0].item = ip; }
          out.push.apply(out, sub);
        });
      } else if (v && typeof v === 'object') { out.push({ t: sp + k + ':', p: pp }); ylines(v, ind + 2, pp, out); }
      else out.push({ t: sp + k + ': ' + (typeof v === 'string' && /[ *?]/.test(v) ? JSON.stringify(v) : v), p: pp });
    });
    return out;
  }
  function provCls(l, prov) {
    if (prov[l.p]) return prov[l.p];
    if (l.item && prov[l.item]) return prov[l.item];
    // a container whose children were all added
    var kids = Object.keys(prov).filter(function (q) { return q.indexOf(l.p + '.') === 0 || q.indexOf(l.p + '[') === 0; });
    if (kids.length && kids.every(function (q) { return prov[q] === 'add'; }) && !TOPLEAVES[l.p]) return 'add';
    return '';
  }
  var TOPLEAVES = leaves(TOP, '', {});
  function finalJob(tg, prov) {
    var j = OVR[tg] ? merge(TOP, OVR[tg], '', prov || {}) : clone(TOP);
    return j;
  }
  SC.push({
    id: 'targets', icon: '🎯', title: 'Target overrides, merged', sub: 'One job at the top level, a few lines per target. Press merge and watch the final job assemble key by key: inherited, overridden, added. Tasks and job clusters merge by their key.',
    thumb: '<div class="bd-th"><span>resources</span><i>+</i><span class="k">targets.prod</span><i>=</i><span class="j">final job</span></div>',
    steps: [
      function (el) {
        var box = h(title('Merge <em>key by key</em>', 'Left: the job in resources/. Middle: what the target adds. Right: what bundle validate -t &lt;target&gt; -o json shows. Grey = inherited, orange = overridden, green = added by the target.') +
          '<div class="bd-row"><span class="bd-lab">-t</span>' + B.seg('tg', [['dev', 'dev'], ['stage', 'stage'], ['prod', 'prod']], 'prod') + '<button class="btn acc" id="mgo">▶ merge</button><span class="bd-leg"><i class="inh"></i>inherited <i class="chg"></i>overridden <i class="add"></i>added</span></div>' +
          '<div class="bd-g3"><div><div class="bd-mh">resources.jobs.health_ingest</div><div class="bd-code bd-tall" id="mt"></div></div><div><div class="bd-mh" id="mvh"></div><div class="bd-code bd-tall" id="mo"></div></div><div><div class="bd-mh">final job for this target</div><div class="bd-code bd-tall" id="mr"></div></div></div><div class="verdict" id="mv">Press ▶ merge.</div>');
        el.appendChild(box);
        var tg = 'prod', tl = null;
        function ovLines() {
          var o = OVR[tg];
          if (!o) return [{ t: '# (no resources: block)', p: '' }];
          return [{ t: 'targets:', p: '' }, { t: '  ' + tg + ':', p: '' }, { t: '    resources:', p: '' }, { t: '      jobs:', p: '' }, { t: '        health_ingest:', p: '' }].concat(ylines(o, 10, ''));
        }
        function paint(id, L, cls) { box.querySelector(id).innerHTML = B.yaml(L.map(function (l) { return l.t; }), { cls: cls || {} }); }
        function draw() {
          if (tl) tl.stop();
          paint('#mt', ylines(TOP, 0, ''));
          box.querySelector('#mvh').textContent = 'targets.' + tg + ' overrides';
          paint('#mo', ovLines());
          box.querySelector('#mr').innerHTML = '';
          box.querySelector('#mv').className = 'verdict'; box.querySelector('#mv').innerHTML = 'Press ▶ merge.';
        }
        box.querySelector('#mgo').onclick = function () {
          draw();
          var prov = {}, fin = finalJob(tg, prov), R = ylines(fin, 0, ''), T = ylines(TOP, 0, ''), O = ovLines(), out = box.querySelector('#mr'), fr = [];
          R.forEach(function (l) {
            fr.push([110, function () {
              var c = provCls(l, prov) || 'inh';
              out.insertAdjacentHTML('beforeend', '<div class="bd-l bd-in ' + c + '">' + B.yamlLine(l.t) + '</div>');
              var src = c === 'inh' ? T : O, idx = -1;
              src.forEach(function (x, i) { if (x.p === l.p && x.p) idx = i; });
              box.querySelectorAll('#mt .bd-l, #mo .bd-l').forEach(function (n) { n.classList.remove('hl'); });
              if (idx >= 0) { var n = box.querySelector((c === 'inh' ? '#mt' : '#mo') + ' .bd-l[data-n="' + idx + '"]'); if (n) n.classList.add('hl'); }
            }]);
          });
          fr.push([300, function () {
            box.querySelectorAll('#mt .bd-l, #mo .bd-l').forEach(function (n) { n.classList.remove('hl'); });
            var n = Object.keys(prov).filter(function (q) { return prov[q] === 'chg'; }).length, a = Object.keys(prov).filter(function (q) { return prov[q] === 'add'; }).length;
            var v = box.querySelector('#mv'); v.className = 'verdict good';
            v.innerHTML = tg === 'dev' ? 'dev has no resource overrides: the final job is the top-level job (mode: development still adds the prefix and pauses schedules — next frame).' :
              '✓ ' + n + ' value(s) overridden, ' + a + ' added. ' + (tg === 'prod' ? 'The <b>report</b> task kept its sql_task and depends_on and only took the new timeout: tasks are matched by <span class="mono">task_key</span>. <b>publish</b> has a new key, so it is appended. In job cluster <b>main</b>, spark_version is inherited while node type and workers come from prod.' : 'Job cluster <b>main</b> is matched by <span class="mono">job_cluster_key</span>: only num_workers changes, spark_version and node_type_id are kept.');
          }]);
          tl = B.timeline(box, fr);
        };
        B.onSeg(box, 'tg', function (v) { tg = v; draw(); });
        draw();
      },
      function (el) {
        var MODEP = { dev: '[dev anna] ', stage: '', prod: '' };
        var box = h(title('Three targets, <em>side by side</em>', 'The same bundle resolved three times. Cells that differ from dev are marked. This is what you check before a release with <span class="mono">bundle validate -t prod -o json</span>.') +
          '<div class="bd-row"><button class="btn acc" id="sgo">▶ resolve all three</button><label class="bd-chk"><input type="checkbox" id="sonly"> show only rows that differ</label></div><div class="wrapx"><table class="tbl xt bd-cmp" id="st"></table></div>' +
          '<div class="bd-g3" style="margin-top:12px" id="s3"></div>');
        el.appendChild(box);
        function rows() {
          var f = {}; ['dev', 'stage', 'prod'].forEach(function (t) { f[t] = finalJob(t); });
          function cl(t) { return f[t].job_clusters[0].new_cluster; }
          return [
            ['job name', function (t) { return MODEP[t] + 'health_ingest'; }],
            ['cluster', function (t) { return cl(t).node_type_id + ' × ' + cl(t).num_workers; }],
            ['schedule', function (t) { return f[t].schedule ? '03:00 UTC · ' + f[t].schedule.pause_status : '—'; }],
            ['tasks', function (t) { return f[t].tasks.map(function (x) { return x.task_key; }).join(' → '); }],
            ['report timeout', function (t) { return f[t].tasks.filter(function (x) { return x.task_key === 'report'; })[0].timeout_seconds + ' s'; }],
            ['${var.schema}', function (t) { return { dev: 'ad_dev', stage: 'ad_stage', prod: 'ad_prod' }[t]; }],
            ['root_path', function (t) { return t === 'prod' ? '/Workspace/Shared/.bundle/health_etl/prod' : '~/.bundle/health_etl/' + t; }],
            ['runs as', function (t) { return t === 'prod' ? 'service principal ' + SP.slice(0, 8) + '…' : t === 'stage' ? 'the deployer (CI)' : 'anna'; }],
            ['mode', function (t) { return { dev: 'development', stage: '(none)', prod: 'production' }[t]; }]
          ];
        }
        function draw(anim) {
          var only = box.querySelector('#sonly').checked, R = rows();
          box.querySelector('#st').innerHTML = '<tr><th></th><th>dev</th><th>stage</th><th>prod</th></tr>' + R.filter(function (r) { return !only || r[1]('dev') !== r[1]('stage') || r[1]('dev') !== r[1]('prod'); }).map(function (r, i) {
            return '<tr' + (anim ? ' class="bd-in" style="animation-delay:' + (i * 120) + 'ms"' : '') + '><td><b>' + r[0] + '</b></td>' + ['dev', 'stage', 'prod'].map(function (t) { var v = r[1](t); return '<td class="mono' + (t !== 'dev' && v !== r[1]('dev') ? ' bd-diff' : '') + '">' + esc(v) + '</td>'; }).join('') + '</tr>';
          }).join('');
          box.querySelector('#s3').innerHTML = ['dev', 'stage', 'prod'].map(function (t) {
            var prov = {}, L = ylines(finalJob(t, prov), 0, '');
            return '<div><div class="bd-mh">-t ' + t + '</div><div class="bd-code bd-mid">' + L.map(function (l) { var c = provCls(l, prov); return '<div class="bd-l ' + (c || '') + '">' + B.yamlLine(l.t) + '</div>'; }).join('') + '</div></div>';
          }).join('');
        }
        box.querySelector('#sgo').onclick = function () { draw(true); };
        box.querySelector('#sonly').onchange = function () { draw(false); };
        draw(false);
      },
      function (el) {
        var TRAPS = {
          typo: ['task_key typo', ['targets:', '  prod:', '    resources:', '      jobs:', '        health_ingest:', '          tasks:', '            - task_key: reprot', '              timeout_seconds: 3600']],
          place: ['jobs: in the wrong place', ['targets:', '  prod:', '    jobs:', '      health_ingest:', '        tasks:', '          - task_key: report', '            timeout_seconds: 3600']],
          key: ['a new resource key', ['targets:', '  prod:', '    resources:', '      jobs:', '        health_ingest_prod:', '          schedule:', '            quartz_cron_expression: "0 0 3 * * ?"', '            timezone_id: UTC']]
        };
        var box = h(title('Three ways an override <em>misses</em>', 'Each one looks right in a code review. Pick a trap and see what the merge really does.') +
          '<div class="bd-row">' + B.seg('tr', Object.keys(TRAPS).map(function (k) { return [k, TRAPS[k][0]]; }), 'typo') + '</div>' +
          '<div class="bd-g2"><div class="bd-code" id="ty"></div><div><div class="bd-term" id="tt" style="min-height:90px"></div><div id="tj"></div></div></div><div class="verdict" id="tv"></div>');
        el.appendChild(box);
        function show(k) {
          box.querySelector('#ty').innerHTML = B.yaml(TRAPS[k][1], { cls: k === 'typo' ? { 6: 'hl' } : k === 'place' ? { 2: 'hl' } : { 4: 'hl' } });
          var t = box.querySelector('#tt'), j = box.querySelector('#tj'), v = box.querySelector('#tv');
          t.innerHTML = ''; j.innerHTML = '';
          if (k === 'typo') {
            B.typeInto(t, ['$ databricks bundle validate -t prod', '+Validation OK!', '$ databricks bundle deploy -t prod', '!Error: … task "reprot": one task type (notebook_task, sql_task, …) must be set'], 380);
            j.innerHTML = '<div class="bd-mh">tasks after the merge</div>' + '<div class="bd-chips"><span class="bd-chipx">bronze</span><span class="bd-chipx">silver</span><span class="bd-chipx">report <small>1800 s</small></span><span class="bd-chipx bad bd-fly">reprot <small>new, no task type!</small></span></div>';
            v.className = 'verdict bad'; v.innerHTML = 'No key matched, so the CLI <b>appended a fourth task</b> instead of changing report. Validation may pass; the Jobs API rejects the task, or worse, an override with a full task spec silently adds a duplicate step.';
          } else if (k === 'place') {
            B.typeInto(t, ['$ databricks bundle validate -t prod', '~Warning: unknown field: jobs', '#   at targets.prod', '+Validation OK!'], 380);
            j.innerHTML = '<div class="bd-mh">report timeout in prod</div><div class="bd-chips"><span class="bd-chipx">1800 s <small>unchanged</small></span></div>';
            v.className = 'verdict bad'; v.innerHTML = 'Overrides of resources go under <span class="mono">targets.&lt;t&gt;.resources.jobs…</span>. Unknown fields are only a <b>warning</b>, so the override is ignored and nothing fails. Read the warnings in CI, or fail on them.';
          } else {
            B.typeInto(t, ['$ databricks bundle deploy -t prod', '# create job health_ingest', '# create job health_ingest_prod', '+Deployment complete!'], 380);
            j.innerHTML = '<div class="bd-mh">jobs in prod</div><div class="bd-chips"><span class="bd-chipx">health_ingest <small>4 tasks, no schedule</small></span><span class="bd-chipx bad bd-fly">health_ingest_prod <small>a schedule and no tasks</small></span></div>';
            v.className = 'verdict bad'; v.innerHTML = 'A key that does not exist at the top level is a <b>new resource</b> that lives only in prod. Use the same resource key (<span class="mono">health_ingest</span>) to override; change <span class="mono">name:</span> if you want a different display name.';
          }
        }
        B.onSeg(box, 'tr', show);
        show('typo');
      },
      B.quizStep([
        { id: 'bd-tg1', q: 'Top level: task <span class="mono">report</span> with <span class="mono">sql_task</span> and <span class="mono">timeout_seconds: 1800</span>. Target prod: <span class="mono">tasks: [{task_key: report, timeout_seconds: 3600}]</span>. What does prod get?',
          options: ['A report task with only timeout_seconds: the sql_task is gone', 'A report task with the sql_task and a 3600 s timeout', 'Two report tasks', 'An error: report is defined twice'], correct: 1,
          why: 'Tasks are merged by task_key, and inside the task the keys are merged one by one: the target value wins, everything else is inherited.' },
        { id: 'bd-tg2', q: 'How do you see the final configuration of the prod target, with all overrides and variables applied?',
          options: ['<span class="mono">databricks bundle deploy -t prod --dry-run</span>', '<span class="mono">databricks bundle validate -t prod -o json</span>', '<span class="mono">databricks jobs get</span> before deploying', 'Read databricks.yml carefully'], correct: 1,
          why: '<span class="mono">bundle validate -o json</span> prints the fully resolved configuration for the target without changing anything in the workspace.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 5 · modes
  SC.push({
    id: 'modes', icon: '🚦', title: 'Development vs production mode', sub: 'Flip the mode and presets and watch the deployed job and pipeline change: name prefix, paused schedule, concurrent runs, tags, root path, lock. Let two developers deploy at once. Then run the production checks.',
    thumb: '<div class="bd-th col"><span class="k">mode: development</span><span>[dev anna] job ⏸</span><span class="j">mode: production</span></div>',
    steps: [
      function (el) {
        var box = h(title('What a <em>mode</em> changes', 'The YAML of the job does not change. The mode and the presets of the target change what gets deployed.') +
          '<div class="bd-row"><span class="bd-lab">mode</span>' + B.seg('m', [['development', 'development'], ['none', '(no mode)'], ['production', 'production']], 'development') + '</div>' +
          '<div class="bd-row"><span class="bd-lab">presets</span><label class="bd-chk"><input type="checkbox" id="pp"> name_prefix: "[stage] "</label><label class="bd-chk"><input type="checkbox" id="pt"> trigger_pause_status: UNPAUSED</label><label class="bd-chk"><input type="checkbox" id="pc"> jobs_max_concurrent_runs: 1</label><label class="bd-chk"><input type="checkbox" id="pg"> tags: {team: clinic-data}</label></div>' +
          '<div class="bd-row"><span class="bd-lab">the job itself</span><label class="bd-chk"><input type="checkbox" id="pj"> schedule.pause_status: PAUSED</label></div>' +
          '<div class="bd-g2"><div class="bd-res" id="mj"></div><div class="bd-res" id="mp"></div></div><div class="verdict" id="mv"></div>');
        el.appendChild(box);
        var m = 'development', prev = {};
        function calc() {
          var c = function (id) { return box.querySelector(id).checked; }, dev = m === 'development';
          var prefix = c('#pp') ? '[stage] ' : dev ? '[dev anna] ' : '';
          var pause = c('#pj') ? 'PAUSED (set on the job)' : c('#pt') ? 'UNPAUSED (preset)' : dev ? 'PAUSED (development mode)' : 'UNPAUSED';
          var tags = []; if (dev) tags.push('dev: anna'); if (c('#pg')) tags.push('team: clinic-data');
          return {
            'name': prefix + 'health_ingest', 'schedule 03:00': pause, 'concurrent runs': c('#pc') ? '1 (preset)' : dev ? 'allowed (development mode)' : 'as written (default 1)',
            'tags': tags.join(', ') || '—', 'pipeline name': prefix + 'health_silver', 'pipeline development': dev ? 'true' : 'false',
            'root_path': m === 'production' ? '/Workspace/Shared/.bundle/health_etl/prod (set by you)' : '~/.bundle/health_etl/<target>', 'deployment lock': dev ? 'off' : 'on',
            '--cluster-id override': dev ? 'allowed' : m === 'production' ? 'refused' : 'allowed'
          };
        }
        function card(keys, v, ttl) {
          return '<div class="bd-mh">' + ttl + '</div>' + keys.map(function (k) {
            var ch = prev[k] !== undefined && prev[k] !== v[k];
            var sw = /schedule/.test(k) ? '<span class="bd-sw ' + (/^PAUSED/.test(v[k]) ? 'off' : 'on') + '"><i></i></span>' : '';
            return '<div class="bd-kv' + (ch ? ' bd-flash' : '') + '"><span>' + k + '</span><b>' + sw + esc(v[k]) + '</b></div>';
          }).join('');
        }
        function draw() {
          var v = calc();
          box.querySelector('#mj').innerHTML = card(['name', 'schedule 03:00', 'concurrent runs', 'tags', 'deployment lock', '--cluster-id override'], v, '🧩 deployed job');
          box.querySelector('#mp').innerHTML = card(['pipeline name', 'pipeline development', 'root_path'], v, '🌊 deployed pipeline · 📁 files');
          prev = v;
          var x = box.querySelector('#mv');
          x.className = 'verdict'; x.innerHTML = m === 'development' ? 'Development mode makes a <b>personal, harmless copy</b>: your prefix, paused triggers, no lock. A preset or a value on the job itself wins over the mode default.' :
            m === 'production' ? 'Production mode adds <b>no</b> changes to names or schedules. Instead it <b>checks</b> the target is safe (step 3), and refuses development pipelines and cluster overrides.' :
              'Without a mode, the resources deploy exactly as written. Presets let a stage or test target add a prefix or pause triggers without development mode.';
        }
        B.onSeg(box, 'm', function (v) { m = v; draw(); });
        ['#pp', '#pt', '#pc', '#pg', '#pj'].forEach(function (s) { box.querySelector(s).onchange = draw; });
        draw();
        el.appendChild(h('<div class="callout sk thin">Order: <b>a setting on the resource</b> &gt; <b>presets</b> &gt; <b>mode defaults</b>. That is why the job\'s own <span class="mono">pause_status</span> beats the preset.</div>'));
      },
      function (el) {
        var box = h(title('Two developers, <em>one bundle</em>', 'Anna and Ben both run <span class="mono">bundle deploy -t dev</span> at the same moment. Try it with development mode, then with a shared root_path and no mode.') +
          '<div class="bd-row">' + B.seg('c', [['dev', 'mode: development (default root_path)'], ['shared', 'no mode, root_path: /Workspace/Shared/…/dev']], 'dev') + '<button class="btn acc" id="dgo">▶ both deploy</button></div>' +
          '<div class="bd-two"><div class="bd-dev" id="da"><b>🙋 Anna</b><small>src/bronze.py v2 (her fix)</small><div class="bd-term" id="ta"></div></div><div class="bd-ws" id="dw"><div class="bd-mh">workspace</div><div id="dwb"></div></div><div class="bd-dev" id="db"><b>🙋 Ben</b><small>src/bronze.py v7 (his experiment)</small><div class="bd-term" id="tb"></div></div></div>' +
          '<div class="verdict" id="dv">Press ▶ both deploy.</div>');
        el.appendChild(box);
        var c = 'dev', tl = null;
        function ws(items) { box.querySelector('#dwb').innerHTML = items.map(function (x) { return '<div class="bd-wsi bd-in ' + (x[1] || '') + '">' + x[0] + '</div>'; }).join(''); }
        function packet(fromId, cls) {
          var st = box.querySelector('.bd-two'), a = box.querySelector(fromId).getBoundingClientRect(), b = box.querySelector('#dw').getBoundingClientRect(), r = st.getBoundingClientRect();
          var p = document.createElement('i'); p.className = 'bd-pkt ' + cls;
          p.style.left = (a.left - r.left + a.width / 2) + 'px'; p.style.top = (a.top - r.top + 30) + 'px'; st.appendChild(p);
          requestAnimationFrame(function () { requestAnimationFrame(function () { p.style.transform = 'translate(' + (b.left - a.left + b.width / 2 - a.width / 2) + 'px,' + (b.top - a.top + 40) + 'px)'; p.style.opacity = '0.2'; }); });
          setTimeout(function () { if (p.parentNode) p.parentNode.removeChild(p); }, 900);
        }
        box.querySelector('#dgo').onclick = function () {
          if (tl) tl.stop();
          var ta = box.querySelector('#ta'), tb = box.querySelector('#tb'); ta.innerHTML = ''; tb.innerHTML = ''; ws([]);
          var fr = [[100, function () { ta.innerHTML = B.term(['$ bundle deploy -t dev']); tb.innerHTML = B.term(['$ bundle deploy -t dev']); }]];
          if (c === 'dev') {
            fr.push([500, function () { packet('#da', 'a'); packet('#db', 'b'); }]);
            fr.push([800, function () { ws([['📁 /Users/anna@…/.bundle/health_etl/dev <small>bronze.py v2</small>', 'a'], ['📁 /Users/ben@…/.bundle/health_etl/dev <small>bronze.py v7</small>', 'b']]); }]);
            fr.push([700, function () { ws([['📁 /Users/anna@…/.bundle/health_etl/dev <small>bronze.py v2</small>', 'a'], ['📁 /Users/ben@…/.bundle/health_etl/dev <small>bronze.py v7</small>', 'b'], ['🧩 [dev anna] health_ingest ⏸', 'a'], ['🧩 [dev ben] health_ingest ⏸', 'b']]);
              ta.insertAdjacentHTML('beforeend', B.term(['+Deployment complete!'])); tb.insertAdjacentHTML('beforeend', B.term(['+Deployment complete!'])); }]);
            fr.push([200, function () { var v = box.querySelector('#dv'); v.className = 'verdict good'; v.innerHTML = '✓ Two separate copies: own folder, own state, own prefixed job. Nobody overwrote anybody.'; }]);
          } else {
            fr.push([400, function () { ta.insertAdjacentHTML('beforeend', B.term(['# acquire deploy.lock'])); packet('#da', 'a'); ws([['🔒 state/deploy.lock <small>held by anna</small>', 'a']]); }]);
            fr.push([500, function () { tb.insertAdjacentHTML('beforeend', B.term(['!Error: Failed to acquire deployment lock: deploy lock acquired by anna@clinic.example. Use --force-lock to override'])); }]);
            fr.push([800, function () { ws([['📁 /Shared/.bundle/health_etl/dev <small>bronze.py v2</small>', 'a'], ['🧩 health_ingest <small>(no prefix)</small>', 'a']]); ta.insertAdjacentHTML('beforeend', B.term(['+Deployment complete!'])); }]);
            fr.push([900, function () { tb.insertAdjacentHTML('beforeend', B.term(['$ bundle deploy -t dev   # tries again', '+Deployment complete!'])); packet('#db', 'b'); }]);
            fr.push([700, function () { ws([['📁 /Shared/.bundle/health_etl/dev <small>bronze.py <b>v7</b> — Anna\'s v2 is gone</small>', 'b bad'], ['🧩 health_ingest <small>now runs Ben\'s code</small>', 'b bad']]);
              var v = box.querySelector('#dv'); v.className = 'verdict bad'; v.innerHTML = '✗ One folder, one state, one job. The lock stopped them from writing at the <b>same</b> moment, but Ben\'s second deploy simply replaced Anna\'s work. Shared root paths are for one deployer: CI.'; }]);
          }
          tl = B.timeline(box, fr);
        };
        B.onSeg(box, 'c', function (v) { c = v; box.querySelector('#dwb').innerHTML = ''; box.querySelector('#ta').innerHTML = ''; box.querySelector('#tb').innerHTML = ''; });
      },
      function (el) {
        var box = h(title('Production <em>checks</em>', 'Set up a prod target, then deploy it. Production mode refuses targets that could depend on one person or mix with development.') +
          '<div class="bd-form">' +
          '<label>run_as <select id="cra"><option value="sp">service_principal_name: 6f1c…</option><option value="user">user_name: anna@clinic.example</option><option value="none">(not set)</option></select></label>' +
          '<label>workspace.root_path <select id="crp"><option value="shared">/Workspace/Shared/.bundle/${bundle.name}/prod</option><option value="user">/Workspace/Users/anna@clinic.example/.bundle/…</option><option value="none">(not set: the deployer\'s home)</option></select></label>' +
          '<label class="bd-chk"><input type="checkbox" id="cpe" checked> permissions: defined</label><label class="bd-chk"><input type="checkbox" id="cpd"> pipeline has development: true</label>' +
          '<label class="bd-chk"><input type="checkbox" id="cgb"> git.branch: main, but you are on feature/x</label><label class="bd-chk"><input type="checkbox" id="ccl"> deploy with --cluster-id 0101-abc</label><label class="bd-chk"><input type="checkbox" id="cfo"> add --force</label>' +
          '</div><button class="btn acc" id="cgo">▶ bundle deploy -t prod</button><div class="bd-checks" id="cl"></div><div class="verdict" id="cv"></div>');
        el.appendChild(box);
        var tl = null;
        box.querySelector('#cgo').onclick = function () {
          if (tl) tl.stop();
          var g = function (id) { return box.querySelector(id); }, ra = g('#cra').value, rp = g('#crp').value, sp = ra === 'sp';
          var CH = [
            ['pipelines are not in development mode', !g('#cpd').checked, 'a target with \'mode: production\' cannot deploy a pipeline with development: true'],
            ['current Git branch matches git.branch', !g('#cgb').checked || g('#cfo').checked, 'not on the production branch (\'feature/x\' ≠ \'main\'); use --force to override', g('#cgb').checked && g('#cfo').checked ? 'skipped with --force' : ''],
            ['no cluster override', !g('#ccl').checked, '--cluster-id is not allowed in production mode'],
            ['run_as is a service principal', sp, sp ? '' : 'no service principal: the path and permission checks below apply', '', !sp],
            ['root_path is not a user\'s folder', sp || rp === 'shared', 'root_path must not be user-specific in production mode: set workspace.root_path to a shared path', sp ? 'not needed with a service principal' : ''],
            ['run_as and permissions are set', sp || (ra !== 'none' && g('#cpe').checked), 'production mode needs run_as and permissions to be set explicitly', sp ? 'not needed with a service principal' : '']
          ];
          var ul = g('#cl'); ul.innerHTML = ''; g('#cv').className = 'verdict'; g('#cv').innerHTML = '';
          var fr = [], failed = false;
          CH.forEach(function (c, i) {
            fr.push([450, function () {
              var soft = c[4], ok = c[1];
              ul.insertAdjacentHTML('beforeend', '<div class="bd-ck bd-in ' + (ok ? 'ok' : soft ? 'warn' : 'bad') + '"><span>' + (ok ? '✓' : soft ? '!' : '✗') + '</span><b>' + c[0] + '</b>' + (c[3] ? '<small>' + c[3] + '</small>' : !ok ? '<small>' + esc(c[2]) + '</small>' : '') + '</div>');
              if (!ok && !soft) failed = true;
            }]);
          });
          fr.push([300, function () {
            var v = g('#cv');
            if (failed) { v.className = 'verdict bad'; v.innerHTML = '✗ Deploy refused. Nothing was uploaded or changed.'; }
            else { v.className = 'verdict good'; v.innerHTML = '✓ Deployment complete! Names without a prefix, schedules as written' + (sp ? ', jobs running as the service principal.' : '. It works, but the jobs run as ' + (ra === 'user' ? 'anna' : 'the deployer') + ': Databricks recommends a service principal for production.'); }
          }]);
          tl = B.timeline(box, fr);
        };
      },
      B.quizStep([
        { id: 'bd-mode1', q: 'In a target with <span class="mono">mode: development</span>, the job has <span class="mono">schedule: {…, pause_status: UNPAUSED}</span> written on it. What does the deployed schedule do?',
          options: ['It is paused, development mode always wins', 'It runs: a value set on the resource wins over the mode default', 'The deploy fails', 'It runs only for the developer'], correct: 1,
          why: 'Development mode pauses schedules by default. A preset overrides the mode, and a value on the resource overrides both.' },
        { id: 'bd-mode2', q: 'Why does production mode with a person in <span class="mono">run_as</span> insist on a shared <span class="mono">root_path</span>?',
          options: ['Shared folders are faster', 'So there is exactly one copy of the production deployment, not one per person who deploys', 'Users cannot write to their home folder', 'It does not: root_path is ignored in production'], correct: 1,
          why: 'The default root path is the deployer\'s home folder. In production, two people deploying would create two copies (two state files, two sets of jobs).' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 6 · deploy
  var ROOT = '/Workspace/Users/' + USER + '/.bundle/health_etl/dev';
  var LOCAL = ['databricks.yml', 'resources/health_ingest.job.yml', 'resources/health_silver.pipeline.yml', 'src/bronze.py', 'src/report.sql', 'src/pipeline/transformations/silver.sql', 'tests/test_bronze.py'];
  SC.push({
    id: 'deploy', icon: '🚀', title: 'Validate, deploy, run, destroy', sub: 'Run the lifecycle against a toy workspace: files upload one by one to root_path, the state records each resource, a run walks the tasks, destroy cleans up. Then redeploy after edits, renames and removals, and see what the state does.',
    thumb: '<div class="bd-th"><span class="k">validate</span><i>→</i><span class="j">deploy</span><i>→</i><span>run</span><i>→</i><span class="bad">destroy</span></div>',
    steps: [
      function (el) {
        var box = h(title('The <em>lifecycle</em>', 'Press the commands in order (or out of order, to see what happens).') +
          '<div class="bd-row"><button class="btn" data-c="validate">✔ validate</button><button class="btn acc" data-c="deploy">🚀 deploy</button><button class="btn" data-c="run">▶ run health_ingest</button><button class="btn" data-c="summary">📋 summary</button><button class="btn" data-c="destroy">🗑 destroy</button><label class="bd-chk"><input type="checkbox" id="lch"> edit src/bronze.py</label></div>' +
          '<div class="bd-two bd-life"><div class="bd-dev" id="lloc"><b>💻 your folder</b><div id="llf"></div></div><div class="bd-arrowcol">⇢</div><div class="bd-ws" id="lws"><b>☁️ workspace</b><div id="lwf"></div></div></div>' +
          '<div class="bd-term bd-mid" id="lt"></div>');
        el.appendChild(box);
        var st = { deployed: false, files: {}, job: null, pipe: null, runs: 0, ver: 1, dver: 0 }, busy = false;
        function drawL(hl) {
          box.querySelector('#llf').innerHTML = LOCAL.map(function (f, i) { return '<div class="bd-f' + (hl === i ? ' up' : '') + (f === 'src/bronze.py' && st.ver > st.dver && st.deployed ? ' chg' : '') + '" data-i="' + i + '">' + (/\.yml$/.test(f) ? '📄' : /tests/.test(f) ? '🧪' : '📝') + ' ' + f + '</div>'; }).join('');
          var w = '';
          if (st.deployed || Object.keys(st.files).length) {
            w += '<div class="bd-f h">📁 …/.bundle/health_etl/dev/</div><div class="bd-f i1">📁 files/</div>' + Object.keys(st.files).map(function (f) { return '<div class="bd-f i2 ' + (st.files[f] === 'new' ? 'bd-in' : '') + '">' + f + '</div>'; }).join('');
            if (st.deployed) w += '<div class="bd-f i1">🧾 state/ <small>' + (st.job ? 'jobs.health_ingest → ' + st.job + ' · pipelines.health_silver → ' + st.pipe.slice(0, 8) + '…' : '') + '</small></div>';
          }
          if (st.pipe) w += '<div class="bd-f h bd-in">🌊 [dev anna] health_silver</div>';
          if (st.job) w += '<div class="bd-f h bd-in">🧩 [dev anna] health_ingest <small>' + (st.runs ? st.runs + ' run(s)' : 'no runs yet') + '</small></div>';
          box.querySelector('#lwf').innerHTML = w || '<div class="bd-small">nothing from this bundle yet</div>';
        }
        function out(lines, ms, done) { return B.typeInto(box.querySelector('#lt'), lines, ms || 260, done); }
        var CMD = {
          validate: function (done) { out(['$ databricks bundle validate -t dev', 'Name: health_etl', 'Target: dev', 'Workspace:', '  User: ' + USER, '  Path: ' + ROOT, '+Validation OK!'], 160, done); },
          deploy: function (done) {
            var first = !st.deployed, changed = first ? LOCAL.slice() : (st.ver > st.dver ? ['src/bronze.py'] : []);
            var fr = [[50, function () { box.querySelector('#lt').insertAdjacentHTML('beforeend', B.term(['$ databricks bundle deploy -t dev', 'Uploading bundle files to ' + ROOT + '/files...'])); }]];
            changed.forEach(function (f) { fr.push([230, function () { drawL(LOCAL.indexOf(f)); st.files[f] = 'new'; drawL(LOCAL.indexOf(f)); }]); });
            if (!changed.length) fr.push([200, function () { box.querySelector('#lt').insertAdjacentHTML('beforeend', B.term(['# no file changed: nothing to upload'])); }]);
            fr.push([300, function () { Object.keys(st.files).forEach(function (k) { st.files[k] = 'old'; }); box.querySelector('#lt').insertAdjacentHTML('beforeend', B.term(['Deploying resources...'].concat(first ? ['# create pipeline health_silver', '# create job health_ingest'] : ['# no resource changes']))); }]);
            fr.push([500, function () { if (first) { st.pipe = '7f3a9c2e-51b0-4c1e-a4d2-0c9e8b7a6f13'; st.job = 912834; } st.deployed = true; st.dver = st.ver; drawL(); box.querySelector('#lt').insertAdjacentHTML('beforeend', B.term(['Updating deployment state...', '+Deployment complete!'])); box.querySelector('#lt').scrollTop = 1e6; }]);
            fr.push([50, done]);
            B.timeline(box, fr);
          },
          run: function (done) {
            if (!st.job) { out(['$ databricks bundle run -t dev health_ingest', '!Error: job health_ingest is not deployed: run bundle deploy first'], 200, done); return; }
            st.runs++;
            out(['$ databricks bundle run -t dev health_ingest', 'Run URL: https://dbc-1234abcd-5678.cloud.databricks.com/jobs/912834/runs/' + (77001 + st.runs), '"[dev anna] health_ingest" RUNNING', '  bronze   SUCCESS', '  silver   SUCCESS (pipeline update: 2 tables refreshed)', '  report   SUCCESS', '+"[dev anna] health_ingest" TERMINATED SUCCESS'], 380, function () { drawL(); done(); });
          },
          summary: function (done) {
            if (!st.deployed) { out(['$ databricks bundle summary -t dev', 'Name: health_etl', 'Resources: (nothing deployed yet)'], 150, done); return; }
            out(['$ databricks bundle summary -t dev', 'Name: health_etl', 'Target: dev', 'Resources:', '  Jobs:', '    health_ingest:', '      Name: [dev anna] health_ingest', '      URL:  https://dbc-1234abcd-5678.cloud.databricks.com/jobs/912834', '  Pipelines:', '    health_silver:', '      Name: [dev anna] health_silver'], 120, done);
          },
          destroy: function (done) {
            if (!st.deployed) { out(['$ databricks bundle destroy -t dev', 'No active deployment found to destroy!'], 200, done); return; }
            out(['$ databricks bundle destroy -t dev --auto-approve', 'The following resources will be deleted:', '  delete job health_ingest', '  delete pipeline health_silver', 'All files and directories at the following location will be deleted: ' + ROOT, '+Destroy complete!', '# tables written to dbacademy.ad_dev by plain notebook tasks stay; check before you destroy a pipeline that owns tables'], 300, function () {
              st = { deployed: false, files: {}, job: null, pipe: null, runs: 0, ver: st.ver, dver: 0 }; drawL(); done();
            });
          }
        };
        box.querySelectorAll('[data-c]').forEach(function (b) {
          b.onclick = function () { if (busy) return; busy = true; box.querySelectorAll('[data-c]').forEach(function (x) { x.disabled = true; }); CMD[b.dataset.c](function () { busy = false; if (B.alive(box)) box.querySelectorAll('[data-c]').forEach(function (x) { x.disabled = false; }); }); };
        });
        box.querySelector('#lch').onchange = function () { st.ver++; drawL(); };
        drawL();
      },
      function (el) {
        var EDITS = [
          ['nm', 'change the job\'s <span class="mono">name:</span> to health_daily_ingest', 'update'], ['key', 'rename the resource key health_ingest → daily_ingest', 'recreate'],
          ['rm', 'delete the health_cleanup job from the YAML', 'delete'], ['src', 'edit src/bronze.py', 'file'], ['new', 'add a new job health_backfill', 'create']
        ];
        var box = h(title('Redeploy: what does the CLI <em>do</em>?', 'The state maps each resource key to an id in the workspace. Edit the bundle, deploy, and watch every key get updated, re-created, deleted or left alone.') +
          '<div class="bd-form">' + EDITS.map(function (e) { return '<label class="bd-chk"><input type="checkbox" data-e="' + e[0] + '"> ' + e[1] + '</label>'; }).join('') + '</div>' +
          '<button class="btn acc" id="rgo">🚀 bundle deploy</button> <button class="btn" id="rrs">↺ start again</button>' +
          '<div class="bd-g2"><div><div class="bd-mh">plan</div><div id="rp" class="bd-plan"></div></div><div><div class="bd-mh">state: key → id</div><table class="tbl xt bd-state" id="rs"></table></div></div><div class="verdict" id="rv"></div>');
        el.appendChild(box);
        var state;
        function reset() { state = [['jobs.health_ingest', '912834', 'health_ingest', 41], ['jobs.health_cleanup', '912901', 'health_cleanup', 12], ['pipelines.health_silver', '7f3a9c2e…', 'health_silver', 41]]; draw(); box.querySelector('#rp').innerHTML = '<span class="bd-small">Pick edits and deploy.</span>'; box.querySelector('#rv').innerHTML = ''; box.querySelectorAll('[data-e]').forEach(function (c) { c.checked = false; }); }
        function draw(cls) {
          cls = cls || {};
          box.querySelector('#rs').innerHTML = '<tr><th>key</th><th>id</th><th>name</th><th>runs</th></tr>' + state.map(function (r) { return '<tr class="' + (cls[r[0]] || '') + '"><td class="mono">' + r[0] + '</td><td class="mono">' + r[1] + '</td><td>' + r[2] + '</td><td>' + r[3] + '</td></tr>'; }).join('');
        }
        box.querySelector('#rgo').onclick = function () {
          var on = {}; box.querySelectorAll('[data-e]').forEach(function (c) { on[c.dataset.e] = c.checked; });
          var P = [], plan = box.querySelector('#rp'); plan.innerHTML = '';
          function find(k) { return state.filter(function (r) { return r[0] === k; })[0]; }
          if (on.src) P.push(['file', '⇪ upload src/bronze.py', 'only the file changes; the job already points at its path', function () { }]);
          if (on.key) P.push(['del', '− delete job health_ingest (912834)', 'the old key is gone from the YAML…', function () { state = state.filter(function (r) { return r[0] !== 'jobs.health_ingest'; }); }],
            ['add', '+ create job daily_ingest', '…and a new key appeared: a new job with a new id and an empty run history', function () { state.unshift(['jobs.daily_ingest', '913950', on.nm ? 'health_daily_ingest' : 'health_ingest', 0]); }]);
          else if (on.nm) P.push(['upd', '~ update job health_ingest: name', 'same key, so the same job (912834) is updated in place; runs are kept', function () { var r = find('jobs.health_ingest'); if (r) r[2] = 'health_daily_ingest'; }]);
          if (on.rm) P.push(['del', '− delete job health_cleanup (912901)', 'it is in the state but no longer in the YAML', function () { state = state.filter(function (r) { return r[0] !== 'jobs.health_cleanup'; }); }]);
          if (on['new']) P.push(['add', '+ create job health_backfill', 'a key that is not in the state yet', function () { state.push(['jobs.health_backfill', '913961', 'health_backfill', 0]); }]);
          if (!P.length) P.push(['same', '= no changes', 'the configuration matches the state', function () { }]);
          var fr = [];
          P.forEach(function (p) {
            fr.push([600, function () {
              plan.insertAdjacentHTML('beforeend', '<div class="bd-pl ' + p[0] + ' bd-in"><b>' + p[1] + '</b><small>' + p[2] + '</small></div>');
              p[3](); var cls = {}; state.forEach(function (r) { if ((p[0] === 'add' && r[3] === 0 && p[1].indexOf(r[0].split('.')[1]) >= 0) || (p[0] === 'upd' && r[0] === 'jobs.health_ingest')) cls[r[0]] = 'bd-flashrow'; }); draw(cls);
            }]);
          });
          fr.push([300, function () {
            var v = box.querySelector('#rv');
            if (on.key) { v.className = 'verdict bad'; v.innerHTML = '⚠️ Renaming a <b>key</b> is a delete plus a create: the job id changes, the old run history goes with the old job, and anything that pointed at 912834 breaks. Rename the <span class="mono">name:</span> field instead, or keep the key.'; }
            else { v.className = 'verdict good'; v.innerHTML = '✓ The deploy makes the workspace match the YAML: keys in the state but not in the YAML are deleted, new keys are created, the rest are updated in place.'; }
          }]);
          B.timeline(box, fr);
        };
        box.querySelector('#rrs').onclick = reset;
        reset();
      },
      function (el) {
        var ITEMS = {
          'local/.databricks/bundle/dev/': 'A local cache: the last sync snapshot and the downloaded copy of the state. Git-ignored and safe to delete; the next deploy downloads the state again.',
          'files/': 'Your source files as uploaded by sync. Jobs and pipelines point at paths in here.',
          'artifacts/': 'Built artifacts, for example wheels from the artifacts mapping.',
          'state/': 'The deployment state: which resource key belongs to which id, and deployment metadata. This is what makes a redeploy an update instead of a second copy. Current CLIs (1.x) deploy with the <b>direct deployment engine</b>, which keeps its own JSON state here; older CLIs drove Terraform and kept a <span class="mono">terraform.tfstate</span> instead. Either way: it lives in the workspace, and you never edit it by hand.',
          'state/deploy.lock': 'Exists only while a deploy or destroy runs (not in development mode). A second deploy to the same target waits for nobody: it fails until the lock is gone.'
        };
        var SCN = {
          laptop: ['deploy from a new laptop (no local .databricks/)', ['# local cache missing: download state from ' + ROOT + '/state', '~ update job health_ingest (912834)', '+Deployment complete!'], 'good', '✓ The state lives in the workspace, so any machine (or CI) that deploys to the same target updates the same job.'],
          wipe: ['someone deletes the remote state/ folder', ['# no state found: every resource looks new', '+ create job health_ingest (913990)', '+ create pipeline health_silver', '+Deployment complete!'], 'bad', '✗ Now there are two jobs and two pipelines with the same names: the old ones are no longer known to the bundle. Never edit or delete state by hand; use <span class="mono">bundle deployment bind</span> to re-attach existing resources.'],
          ui: ['someone edits the job in the UI', ['~ update job health_ingest (912834): reset to the YAML', '+Deployment complete!'], 'bad', '⚠️ The next deploy overwrites the UI edit with what is in Git. That is why bundle-managed jobs are locked in the UI by default.']
        };
        var box = h(title('Where things <em>live</em>', 'Click a folder to see what it holds. Then try three things that happen in real teams.') +
          '<div class="bd-g2"><div><div class="bd-tree" id="wt">' +
          '<div class="bd-tn h">💻 your laptop</div><div class="bd-tn" data-k="local/.databricks/bundle/dev/">📁 .databricks/bundle/dev/</div>' +
          '<div class="bd-tn h">☁️ ' + esc(ROOT) + '</div>' + ['files/', 'artifacts/', 'state/', 'state/deploy.lock'].map(function (k) { return '<div class="bd-tn ' + (k.indexOf('/') < k.length - 1 ? 'i1' : '') + '" data-k="' + k + '">' + (k === 'state/deploy.lock' ? '🔒 ' : '📁 ') + k + '</div>'; }).join('') +
          '</div><div class="bd-card" id="wi">Click a folder.</div></div>' +
          '<div><div class="bd-row">' + B.seg('sc', Object.keys(SCN).map(function (k) { return [k, SCN[k][0]]; }), '') + '</div><div class="bd-term" id="wtt" style="min-height:110px"></div><div class="verdict" id="wv"></div></div></div>');
        el.appendChild(box);
        box.querySelectorAll('#wt [data-k]').forEach(function (n) { n.onclick = function () { box.querySelectorAll('#wt [data-k]').forEach(function (x) { x.classList.toggle('glow', x === n); }); var c = box.querySelector('#wi'); c.innerHTML = '<b class="mono">' + n.dataset.k + '</b><br>' + ITEMS[n.dataset.k]; c.classList.remove('bd-pop'); void c.offsetWidth; c.classList.add('bd-pop'); }; });
        B.onSeg(box, 'sc', function (k) {
          var s = SCN[k], t = box.querySelector('#wtt'), v = box.querySelector('#wv'); t.innerHTML = ''; v.className = 'verdict'; v.innerHTML = '';
          B.typeInto(t, ['$ databricks bundle deploy -t dev'].concat(s[1].map(function (l) { return l[0] === '+' || l[0] === '~' || l[0] === '#' ? l : '#' + l; })), 380, function () { v.className = 'verdict ' + s[2]; v.innerHTML = s[3]; });
        });
      },
      B.quizStep([
        { id: 'bd-dep1', q: 'You rename the resource key <span class="mono">health_ingest</span> to <span class="mono">daily_ingest</span> and deploy. What happens to the job?',
          options: ['It is updated in place and keeps its id', 'The old job is deleted and a new job with a new id is created', 'Both jobs exist side by side', 'The deploy fails because the key changed'], correct: 1,
          why: 'The state maps keys to ids. A missing key means delete, a new key means create. To rename what people see, change the <span class="mono">name:</span> field.' },
        { id: 'bd-dep2', q: 'Where does the CLI keep the deployment state that makes a second deploy an update?',
          options: ['Only in the local .databricks folder', 'In the workspace, under the target\'s root_path (state/)', 'In Git', 'In the job\'s description'], correct: 1,
          why: 'The state is stored in the workspace next to the files, so every machine and CI runner that deploys to the target sees the same state. The local folder is a cache.' }
      ])
    ]
  });
})();
