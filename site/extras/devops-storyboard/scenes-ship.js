/* DevOps storyboard, part 4: a Declarative Automation Bundle resolved per target, and a CI/CD pipeline. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, esc = S.esc, D = window.DVH, WS = window.DVWS;
  var SC = window.DV_SCENES;

  // ════════════════════════════════════════════════════════════════ 7 ── bundle resolver
  var YML = [
    'bundle:',
    '  name: retail_project',
    'include:',
    '  - resources/*.yml          # retail_job.yml, retail_pipeline.yml',
    'variables:',
    '  catalog:',
    '    default: dev',
    '  schema:',
    '    default: dbxedu_devops',
    '  notify:',
    '    default: anna@retail.example',
    '  cicd_sp:',
    '    default: 6f1c2b0e-…-0001    # application id',
    'targets:',
    '  dev:',
    '    mode: development',
    '    default: true',
    '  staging:',
    '    presets:',
    '      name_prefix: "[staging] "',
    '      trigger_pause_status: PAUSED',
    '    workspace:',
    '      root_path: /Workspace/Shared/.bundle/${bundle.name}/${bundle.target}',
    '    variables:',
    '      catalog: staging',
    '  prod:',
    '    mode: production',
    '    workspace:',
    '      root_path: /Workspace/Shared/.bundle/${bundle.name}/${bundle.target}',
    '    variables:',
    '      catalog: prod',
    '      notify: data-oncall@retail.example',
    '    run_as:',
    '      service_principal_name: ${var.cicd_sp}',
    '    permissions:',
    '      - group_name: data-engineers',
    '        level: CAN_VIEW',
    '      - service_principal_name: ${var.cicd_sp}',
    '        level: CAN_MANAGE'
  ];
  var JOBY = ['# resources/retail_job.yml', 'resources:', '  jobs:', '    retail_job:', '      name: retail_nightly', '      schedule:', '        quartz_cron_expression: "0 0 3 * * ?"', '        timezone_id: Europe/Budapest', '      email_notifications:', '        on_failure: [${var.notify}]', '      parameters:', '        - {name: catalog, default: ${var.catalog}}', '        - {name: schema, default: ${var.schema}}', '      tasks: [unit_tests, ingest, quality_checks, gold_pipeline]'];
  var TLINES = { dev: [15, 16, 17], staging: [18, 19, 20, 21, 22, 23, 24, 25], prod: [26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39] };
  function resolve(tg, who, ovr, extraTask) {
    var v = { catalog: 'dev', schema: 'dbxedu_devops', notify: 'anna@retail.example', cicd_sp: '6f1c2b0e-…-0001' };
    if (tg === 'staging') v.catalog = 'staging';
    if (tg === 'prod') { v.catalog = 'prod'; v.notify = 'data-oncall@retail.example'; }
    if (ovr) v.catalog = ovr;
    var user = who === 'sp' ? 'retail-cicd (6f1c…)' : 'anna@retail.example';
    var pre = tg === 'dev' ? '[dev ' + (who === 'sp' ? '6f1c2b0e' : 'anna') + '] ' : tg === 'staging' ? '[staging] ' : '';
    return {
      'job name': pre + 'retail_nightly', 'pipeline name': pre + 'retail_gold',
      'catalog.schema': v.catalog + '.' + v.schema,
      'schedule': (tg === 'prod' ? 'UNPAUSED' : 'PAUSED') + ' · 03:00 daily',
      'run_as': tg === 'prod' ? 'service principal ' + v.cicd_sp : user + ' (the deployer)',
      'on_failure email': v.notify,
      'root_path': tg === 'dev' ? '/Workspace/Users/' + (who === 'sp' ? '6f1c2b0e-…' : 'anna@retail.example') + '/.bundle/retail_project/dev' : '/Workspace/Shared/.bundle/retail_project/' + tg,
      'pipeline development': tg === 'dev' ? 'true' : 'false',
      'permissions': tg === 'prod' ? 'data-engineers: CAN_VIEW · retail-cicd: CAN_MANAGE' : 'deployer: CAN_MANAGE',
      'tasks': extraTask ? '5 (+ publish_report)' : '4'
    };
  }
  SC.push({
    id: 'bundle', icon: '📦', title: 'Resolve a bundle per target', sub: 'One databricks.yml, three targets. Pick a target and who deploys, override a variable, validate, then deploy and read the plan.',
    thumb: '<div class="dv-th"><span>databricks.yml</span><i>→</i><span class="run">dev</span><span class="ok">prod</span></div>',
    steps: [
      function (el) {
        var box = h(title('Same files, <em>different targets</em>', 'The highlighted lines are the target you picked. The table is what the CLI would create in the workspace.') +
          '<div class="dv-ctl"><span class="dv-lab">target</span>' + D.seg('tg', [['dev', 'dev'], ['staging', 'staging'], ['prod', 'prod']], 'dev') +
          '<span class="dv-lab">deployed by</span>' + D.seg('who', [['anna', '🙋 anna (laptop)'], ['sp', '🤖 retail-cicd (CI)']], 'anna') +
          '<label>--var="catalog=<input class="dv-in" id="bo" size="8" placeholder="">"</label><label><input type="checkbox" id="bt"> prod typo ${var.cicd_spp}</label><label><input type="checkbox" id="bx"> add a task</label></div>' +
          '<div class="dv-g2"><div><pre class="dv-code dv-yaml" id="by"></pre></div><div><table class="dv-res" id="br"></table>' +
          '<div class="dv-ctl"><button class="btn" id="bv">✔ bundle validate</button><button class="btn acc" id="bd">🚀 bundle deploy</button><button class="btn" id="bz">🗑 bundle destroy</button></div><div class="dv-box dv-plan" id="bp"></div></div></div>');
        el.appendChild(box);
        var tg = 'dev', who = 'anna', tab = 'root', state = WS.bundleState = WS.bundleState || {};
        function cur() { return resolve(tg, who, box.querySelector('#bo').value.trim(), box.querySelector('#bx').checked); }
        function draw(msg) {
          var lines = (tab === 'root' ? YML : JOBY).slice();
          if (box.querySelector('#bt').checked && tab === 'root') lines[33] = '      service_principal_name: ${var.cicd_spp}';
          box.querySelector('#by').innerHTML = '<span class="dv-tabs" style="margin:0 0 6px;display:flex"><button data-y="root"' + (tab === 'root' ? ' class="dv-on"' : '') + '>databricks.yml</button><button data-y="job"' + (tab === 'job' ? ' class="dv-on"' : '') + '>resources/retail_job.yml</button></span>' + D.yaml(lines.join('\n'), tab === 'root' ? TLINES[tg] : []);
          box.querySelectorAll('#by [data-y]').forEach(function (b) { b.onclick = function () { tab = b.dataset.y; draw(); }; });
          var r = cur(), base = resolve('dev', 'anna', '', false);
          box.querySelector('#br').innerHTML = '<tr><th>resolved for -t ' + tg + '</th><th>value</th></tr>' + Object.keys(r).map(function (k) { return '<tr><td>' + k + '</td><td class="v' + (r[k] !== base[k] ? ' chg' : '') + '">' + esc(r[k]) + '</td></tr>'; }).join('');
          var p = box.querySelector('#bp');
          if (msg) { p.innerHTML = msg; return; }
          var dep = state[tg];
          if (!dep) p.innerHTML = '<div class="n">Plan for <b>-t ' + tg + '</b> (nothing deployed there yet):</div><div class="c">+ upload 14 files to ' + esc(r.root_path) + '/files</div><div class="c">+ create job      retail_job → "' + esc(r['job name']) + '"</div><div class="c">+ create pipeline retail_pipeline → "' + esc(r['pipeline name']) + '"</div>';
          else {
            var ch = Object.keys(r).filter(function (k) { return dep[k] !== r[k]; });
            p.innerHTML = '<div class="n">Plan for <b>-t ' + tg + '</b> (already deployed):</div>' + (ch.length ? ch.map(function (k) { return '<div class="u">~ update ' + (/pipeline/.test(k) ? 'pipeline retail_pipeline' : 'job retail_job') + ': ' + k + ' ' + esc(dep[k]) + ' → ' + esc(r[k]) + '</div>'; }).join('') : '<div class="n">= no resource changes (files are synced, jobs keep their ids and run history)</div>');
          }
        }
        D.onSeg(box, 'tg', function (v) { tg = v; draw(); });
        D.onSeg(box, 'who', function (v) { who = v; draw(); });
        ['#bo', '#bt', '#bx'].forEach(function (s) { box.querySelector(s).addEventListener('input', function () { draw(); }); box.querySelector(s).addEventListener('change', function () { draw(); }); });
        function typo() { return box.querySelector('#bt').checked && tg === 'prod' ? '<div class="x">Error: reference does not exist: ${var.cicd_spp}</div><div class="n">Nothing was deployed. validate catches this in the pull request, before anyone deploys.</div>' : null; }
        box.querySelector('#bv').onclick = function () {
          var t = typo(); if (t) { draw(t); return; }
          var r = cur(), warn = tg === 'prod' && who === 'anna' ? '<div class="u">Note: prod runs as the service principal. Deploying from a laptop needs the Service Principal User role on it, and the prod permissions give CAN_MANAGE only to retail-cicd. In practice CI deploys prod.</div>' : '';
          draw('<div class="n">Name: retail_project<br>Target: ' + tg + '<br>Workspace:<br>&nbsp;&nbsp;User: ' + (who === 'sp' ? 'retail-cicd' : 'anna@retail.example') + '<br>&nbsp;&nbsp;Path: ' + esc(r.root_path) + '</div>' + warn + '<div class="c">Validation OK!</div>');
        };
        box.querySelector('#bd').onclick = function () {
          var t = typo(); if (t) { draw(t); return; }
          draw(); var plan = box.querySelector('#bp').innerHTML;
          state[tg] = cur(); WS.deployed[tg] = true;
          draw(plan + '<div class="c">Deployment complete! Press deploy again: the plan becomes "no changes".</div>');
        };
        box.querySelector('#bz').onclick = function () {
          if (!state[tg]) { draw('<div class="n">Nothing deployed to ' + tg + '.</div>'); return; }
          delete state[tg]; WS.deployed[tg] = false;
          draw('<div class="x">- delete job retail_job</div><div class="x">- delete pipeline retail_pipeline</div><div class="x">- delete ' + esc(cur().root_path) + '</div><div class="n">Destroy complete! Plain tables in Unity Catalog stay, but deleting the pipeline also drops the streaming tables and materialized views it created.</div>');
        };
        draw();
      },
      function (el) {
        el.appendChild(h(title('What the <em>mode</em> changes') +
          '<table class="tbl xt"><tr><th></th><th>mode: development</th><th>no mode (+ presets)</th><th>mode: production</th></tr>' +
          '<tr><td><b>Resource names</b></td><td>prefixed <span class="mono">[dev anna]</span></td><td>as written, or <span class="mono">presets.name_prefix</span></td><td>as written</td></tr>' +
          '<tr><td><b>Schedules, triggers</b></td><td>paused</td><td>as written, or <span class="mono">presets.trigger_pause_status</span></td><td>as written</td></tr>' +
          '<tr><td><b>Pipelines</b></td><td><span class="mono">development: true</span></td><td>as written</td><td>development mode not allowed</td></tr>' +
          '<tr><td><b>Where files go</b></td><td>your home folder: <span class="mono">~/.bundle/&lt;name&gt;/dev</span></td><td><span class="mono">workspace.root_path</span></td><td><span class="mono">workspace.root_path</span>, a shared folder</td></tr>' +
          '<tr><td><b>Who it runs as</b></td><td>you</td><td>the deployer, or <span class="mono">run_as</span></td><td><span class="mono">run_as</span>: a service principal</td></tr>' +
          '<tr><td><b>Use it for</b></td><td>each developer\'s own copy</td><td>staging, test</td><td>the real thing</td></tr></table>' +
          '<div class="callout sk thin">Several developers can deploy the same bundle to dev at the same time without clashing: the prefix and the home-folder root path keep their copies apart.</div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'dv-bundle', q: 'Anna deploys the bundle with `-t dev` (mode: development). What is true about the job it creates?',
          options: ['It is named exactly like the prod job and replaces it', 'Its name gets a `[dev anna]` prefix and its schedule is paused', 'It runs as the CI service principal', 'It cannot be run until someone approves it'], correct: 1,
          why: 'Development mode prefixes resource names with the target and user, pauses schedules and triggers, and deploys to the user\'s home folder, so a developer copy never collides with or behaves like production.' }));
      }
    ]
  });

  // ════════════════════════════════════════════════════════════════ 8 ── CI/CD pipeline
  var CHANGES = {
    good: ['✅ a good change', 'add order_size() with tests'],
    unit: ['🐛 bug the unit tests catch', 'order_size uses > 500'],
    data: ['🧨 bug only real data shows', 'join drops orders of new products'],
  };
  SC.push({
    id: 'cicd', icon: '🚦', title: 'CI/CD from push to prod', sub: 'Push a change and watch it travel: unit tests, dev deploy with integration tests, review and merge, staging, an approval gate, prod. Then roll back.',
    thumb: '<div class="dv-th"><span class="ok">test</span><i>→</i><span class="ok">dev</span><i>→</i><span class="run">stg</span><i>→</i><span>prod</span></div>',
    steps: [
      function (el) {
        var box = h(title('Watch a change <em>travel</em>', 'Pick what kind of change you push. Continuous delivery stops before prod for a human; continuous deployment does not.') +
          '<div class="dv-ctl">' + D.seg('mode', [['delivery', '🧑‍⚖️ continuous delivery'], ['deploy', '🤖 continuous deployment']], 'delivery') + '<span class="dv-lab">push:</span>' +
          Object.keys(CHANGES).map(function (k) { return '<button class="btn" data-ch="' + k + '">' + CHANGES[k][0] + '</button>'; }).join('') + '<button class="btn" id="qr">🔙 roll back prod</button></div>' +
          '<div class="dv-pipe" id="qp"></div><div class="dv-envs" id="qe" style="margin-top:10px"></div><pre class="dv-code" id="ql" style="margin-top:10px;height:170px"></pre><div class="verdict" id="qv">Push a change.</div>');
        el.appendChild(box);
        var mode = 'delivery', ver = 3, env = { dev: 'v1.3.0', staging: 'v1.3.0', prod: 'v1.3.0' }, hist = ['v1.2.0', 'v1.3.0'], prodBroken = false, busy = false, waiting = null, stages = [], log = [];
        var DEF = [['push', '⬆ push', 'feature branch'], ['unit', '🧪 unit tests', 'pytest on the runner'], ['dev', '📦 deploy dev', 'bundle deploy -t dev + integration tests'], ['merge', '🔀 review + merge', 'PR approved'], ['stg', '🧪 staging', 'deploy -t staging + smoke run'], ['gate', '🧑‍⚖️ approval', 'environment: production'], ['prod', '🚀 prod', 'bundle deploy -t prod']];
        function draw() {
          box.querySelector('#qp').innerHTML = DEF.map(function (d, i) {
            var s = stages[i] || '', skip = d[0] === 'gate' && mode === 'deploy';
            return (i ? '<span class="dv-sep">›</span>' : '') + '<div class="dv-stage ' + (skip ? 'skip' : s) + '"><b>' + d[1] + '</b><div class="dv-small">' + d[2] + '</div><div class="dv-st">' + (skip ? 'skipped (no gate)' : s === 'run' ? 'running…' : s === 'ok' ? '✓ passed' : s === 'bad' ? '✗ failed' : s === 'wait' ? 'waiting for you' : '') + '</div>' +
              (s === 'wait' ? '<button class="btn acc" data-w="' + d[0] + '">' + (d[0] === 'gate' ? 'approve' : 'approve PR') + '</button>' : '') + '</div>';
          }).join('');
          box.querySelectorAll('[data-w]').forEach(function (b) { b.onclick = function () { if (waiting) { var f = waiting; waiting = null; f(); } }; });
          box.querySelector('#qe').innerHTML = ['dev', 'staging', 'prod'].map(function (e) {
            return '<div class="dv-env" id="qe-' + e + '"><h4>' + { dev: '🧑‍💻 dev', staging: '🧪 staging', prod: '🏭 prod' }[e] + '</h4><div class="dv-ver">' + env[e] + '</div><div class="dv-small">catalog <span class="mono">' + e + '</span>' + (e === 'prod' && prodBroken ? ' · <b style="color:var(--red)">orders missing in gold!</b>' : '') + '</div></div>';
          }).join('');
          box.querySelector('#ql').innerHTML = log.slice(-10).join('\n') || '<span class="dim"># GitHub Actions log</span>';
          box.querySelector('#ql').scrollTop = 9999;
        }
        function v(t, c) { var x = box.querySelector('#qv'); x.innerHTML = t; x.className = 'verdict ' + (c || ''); }
        function flash(e) { var n = box.querySelector('#qe-' + e); if (n) { n.classList.remove('dv-flash'); void n.offsetWidth; n.classList.add('dv-flash'); } }
        function run(kind) {
          if (busy) return;
          busy = true; stages = []; log = []; var nv = 'v1.' + (++ver) + '.0';
          var steps = [
            [0, 500, function () { log.push('<span class="b">$ git push origin feature/x</span>  (' + CHANGES[kind][1] + ')'); return true; }],
            [1, 900, function () { log.push('$ pip install -r requirements-dev.txt && pytest tests -v'); if (kind === 'unit') { log.push('<span class="bad">FAILED tests/test_transforms.py::test_order_size_boundaries</span>', '<span class="bad">1 failed, 11 passed — Error: Process completed with exit code 1.</span>'); v('❌ The unit tests failed in <b>40 seconds</b>, on the runner, before anything was deployed anywhere. The PR cannot be merged. Fix the code and push again.', 'bad'); return false; } log.push('<span class="ok">12 passed in 38.2s</span>'); return true; }],
            [2, 1100, function () { log.push('$ databricks bundle validate -t dev && databricks bundle deploy -t dev', '$ databricks bundle run retail_job -t dev'); env.dev = nv + '-rc'; flash('dev'); if (kind === 'data') { log.push('<span class="ok">integration: row counts OK, unique order_id OK</span>'); log.push('<span class="dim">dev data has no new products, so the bad join is not visible here</span>'); } else log.push('<span class="ok">integration checks: 6/6 passed</span>'); return true; }],
            [3, 0, 'wait'],
            [3, 300, function () { log.push('<span class="b">PR #43 merged into main</span>'); return true; }],
            [4, 1100, function () { log.push('$ databricks bundle deploy -t staging && databricks bundle run retail_job -t staging'); env.staging = nv; flash('staging');
              if (kind === 'data') { log.push('<span class="bad">quality_checks: foreign key product_id → dim_product: 0 orphans, but revenue dropped 12% vs prod</span>', '<span class="bad">smoke test failed: gold row count 4,812 &lt; expected ≥ 5,400</span>'); v('🧪 Staging has <b>prod-like data</b>, and the smoke test compares the gold output with expectations. It caught a bug that unit tests with hand-made rows and small dev data could not see. Prod is untouched.', 'bad'); return false; }
              log.push('<span class="ok">staging smoke run: SUCCESS in 6m 12s</span>'); return true; }],
            [5, 0, 'gate'],
            [6, 1100, function () { log.push('$ git tag ' + nv + ' && databricks bundle deploy -t prod   # as retail-cicd'); env.prod = nv; hist.push(nv); flash('prod'); log.push('<span class="ok">Deployment complete! ' + nv + ' is live.</span>'); v('🚀 ' + nv + ' is in production, deployed by the <b>service principal</b> from the tagged commit. ' + (mode === 'delivery' ? 'A person approved the last step: <b>continuous delivery</b>.' : 'No human step: <b>continuous deployment</b>. Your tests are the only gate.'), 'good'); return true; }]
          ];
          var i = 0;
          (function next() {
            if (i >= steps.length) { busy = false; draw(); return; }
            var s = steps[i++], idx = s[0];
            if (s[2] === 'wait') { stages[idx] = 'wait'; v('👀 Waiting for a reviewer to approve the pull request (branch protection).'); draw(); waiting = function () { stages[idx] = 'ok'; next(); }; return; }
            if (s[2] === 'gate') {
              if (mode === 'deploy') { next(); return; }
              stages[idx] = 'wait'; v('🧑‍⚖️ The <b>production</b> environment in GitHub needs a required reviewer. Nothing reaches prod until someone approves.'); draw(); waiting = function () { stages[idx] = 'ok'; log.push('approved by lead@retail.example'); next(); }; return;
            }
            stages[idx] = 'run'; draw();
            setTimeout(function () {
              var ok = s[2]();
              stages[idx] = ok ? 'ok' : 'bad';
              if (!ok) { busy = false; draw(); return; }
              draw(); next();
            }, s[1]);
          })();
        }
        D.onSeg(box, 'mode', function (m) { mode = m; draw(); });
        box.querySelectorAll('[data-ch]').forEach(function (b) { b.onclick = function () { if (busy) { v('A run is still in progress. Finish it (approve) first.'); return; } run(b.dataset.ch); }; });
        box.querySelector('#qr').onclick = function () {
          if (busy) return;
          if (hist.length < 2) { v('Nothing to roll back to.'); return; }
          var cur = hist.pop(), prev = hist[hist.length - 1];
          log.push('<span class="b">$ git checkout ' + prev + ' && databricks bundle deploy -t prod</span>', '<span class="ok">Deployment complete! prod is back on ' + prev + '</span>');
          env.prod = prev; flash('prod');
          v('🔙 Rollback = <b>deploy the previous tag again</b>. The bundle puts the job and pipeline definitions and the code back to ' + prev + ' (from ' + cur + '). Data written by the bad version is not undone: use Delta time travel or a rerun for that.', 'good');
          draw();
        };
        draw();
      },
      function (el) {
        el.appendChild(h(title('CI, continuous delivery, continuous <em>deployment</em>') +
          '<table class="tbl xt"><tr><th></th><th>What is automatic</th><th>Last step to prod</th></tr>' +
          '<tr><td><b>Continuous integration</b></td><td>every push: build, unit tests, often integration tests; merge to main often</td><td>— (CI ends at a tested main branch)</td></tr>' +
          '<tr><td><b>Continuous delivery</b></td><td>CI + deploy to staging, release always ready</td><td><b>manual</b> approval, then automated deploy</td></tr>' +
          '<tr><td><b>Continuous deployment</b></td><td>everything</td><td><b>automatic</b> when all tests pass</td></tr></table>' +
          '<div class="callout sk thin">The DevOps loop has eight stages: <b>plan → code → build → test → release → deploy → operate → monitor</b>. CI covers the left half (plan to test), CD the right half. <b>DataOps</b> is the same idea applied to data pipelines, with data quality checks as first-class tests.</div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'dv-cicd', q: 'Tests pass, staging is green, and the release waits until a team lead clicks Approve before the production deploy runs. What is this?',
          options: ['Continuous integration only', 'Continuous delivery', 'Continuous deployment', 'A rollback'], correct: 1,
          why: 'Continuous delivery automates everything up to a release-ready state and keeps a manual gate before production. Continuous deployment removes that gate.' }));
      }
    ]
  });
})();
