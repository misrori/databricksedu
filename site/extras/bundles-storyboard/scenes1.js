/* Bundles storyboard: frames 1-3. anatomy (clickable databricks.yml + include), resources (YAML → API payload → job graph, generate),
   variables (substitution and precedence resolver). */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc, B = window.BD, SC = window.BD_SCENES;
  var USER = 'anna@clinic.example', SP = '6f1c2b0e-1d1a-4c55-9b0e-3f6a3c1d2e7f';

  // ═══════════════════════════════════════════════════════════════ 1 · anatomy
  var MAIN = [
    'bundle:',
    '  name: health_etl',
    '  # databricks_cli_version: a minimum CLI version for the team',
    '',
    'include:',
    '  - resources/*.yml',
    '',
    'variables:',
    '  catalog:',
    '    description: Catalog the course uses',
    '    default: dbacademy',
    '  schema:',
    '    description: Where this target writes',
    '    default: ad_dev',
    '',
    'workspace:',
    '  host: https://dbc-1234abcd-5678.cloud.databricks.com',
    '',
    'sync:',
    '  exclude:',
    '    - tests/fixtures/*.csv',
    '',
    'artifacts:',
    '  health_lib:',
    '    type: whl',
    '    path: .',
    '    build: uv build --wheel',
    '',
    'permissions:',
    '  - group_name: data-engineers',
    '    level: CAN_VIEW',
    '',
    'targets:',
    '  dev:',
    '    mode: development',
    '    default: true',
    '  prod:',
    '    mode: production',
    '    workspace:',
    '      root_path: /Workspace/Shared/.bundle/${bundle.name}/${bundle.target}',
    '    run_as:',
    '      service_principal_name: ' + SP,
    '    variables:',
    '      schema: ad_prod',
    '    presets:',
    '      tags:',
    '        team: clinic-data'
  ];
  // explanation per key path (the longest matching prefix wins)
  var EXPL = {
    'bundle': ['bundle', 'required', 'The identity of the bundle. <b>name</b> is the only required key: it names the deployment folder and appears in <span class="mono">${bundle.name}</span>. Optional: <span class="mono">databricks_cli_version</span>, a version constraint so a teammate with a too old CLI gets a clear error.', ['root', 'job', 'pipe']],
        'include': ['include', 'optional', 'Glob patterns of more YAML files to read. Each file is merged into one configuration. Here the job and the pipeline live in <span class="mono">resources/</span>.', ['job', 'pipe']],
    'variables': ['variables', 'optional', 'Custom variables. Each has a <b>description</b> and usually a <b>default</b>; targets, <span class="mono">BUNDLE_VAR_*</span> and <span class="mono">--var</span> can set other values. Used as <span class="mono">${var.schema}</span>.', ['pipe']],
    'workspace': ['workspace', 'optional', 'Which workspace to deploy to (<b>host</b>) and where the files go (<b>root_path</b>, default <span class="mono">~/.bundle/${bundle.name}/${bundle.target}</span>). Usually set per target.', ['root']],
    'sync': ['sync', 'optional', 'Which local files are uploaded. By default everything not in <span class="mono">.gitignore</span>; <b>include</b>, <b>exclude</b> and <b>paths</b> change that.', ['files', 'skip']],
    'artifacts': ['artifacts', 'optional', 'Things to build before the upload, for example a Python wheel. <span class="mono">bundle deploy</span> runs <b>build</b> and uploads the result to the artifacts folder.', ['whl']],
    'permissions': ['permissions', 'optional', 'Applied to every resource of the bundle (jobs, pipelines, …) and the deployment folder. Groups, users or service principals with a level such as CAN_VIEW, CAN_RUN or CAN_MANAGE.', ['perm']],
    'targets': ['targets', 'optional, but almost always there', 'Named deployment environments. Each target can override any top-level mapping: workspace, variables, resources, run_as, presets. <span class="mono">-t dev</span> picks one.', ['root', 'job', 'pipe']],
    'targets.dev.mode': ['targets.dev.mode', 'optional', '<b>development</b>: names get a <span class="mono">[dev anna]</span> prefix, schedules are paused, pipelines run in development mode. Each developer gets an own copy.', ['job', 'pipe']],
    'targets.dev.default': ['targets.dev.default', 'optional', 'The target used when you leave out <span class="mono">-t</span>. Exactly one target should be the default.', ['root']],
    'targets.prod.mode': ['targets.prod.mode', 'optional', '<b>production</b>: no prefix, and the CLI checks the target is safe (no development pipelines, no cluster override, a shared root_path or a service principal).', ['job', 'pipe']],
    'targets.prod.workspace': ['targets.prod.workspace.root_path', 'override', 'Production files go to a shared folder, not to the home folder of whoever deployed.', ['root']],
    'targets.prod.run_as': ['targets.prod.run_as', 'override', 'The jobs run as this service principal (application ID), so a production job never depends on a person\'s account.', ['job']],
    'targets.prod.variables': ['targets.prod.variables', 'override', 'Target values for variables. In prod <span class="mono">${var.schema}</span> becomes <span class="mono">ad_prod</span>.', ['pipe']],
    'targets.prod.presets': ['targets.prod.presets', 'override', 'Presets change all resources at once: tags, a name prefix, paused triggers, concurrency.', ['job', 'pipe']]
  };
  function paths(lines) {
    var stack = [];
    return lines.map(function (l) {
      if (!l.trim()) return null;
      var ind = l.match(/^\s*/)[0].length, m = /^\s*(?:- )?([\w.\-]+):/.exec(l);
      while (stack.length && stack[stack.length - 1][0] >= ind) stack.pop();
      if (m) stack.push([ind, m[1]]);
      return stack.map(function (s) { return s[1]; }).join('.');
    });
  }
  function explFor(p) {
    var best = null;
    Object.keys(EXPL).forEach(function (k) { if ((p === k || p.indexOf(k + '.') === 0) && (!best || k.length > best.length)) best = k; });
    return best;
  }
  function wsTree(tg) {
    var prod = tg === 'prod', root = prod ? '/Workspace/Shared/.bundle/health_etl/prod' : '/Workspace/Users/' + USER + '/.bundle/health_etl/dev',
      pre = prod ? '' : '[dev anna] ', schema = prod ? 'ad_prod' : 'ad_dev';
    return '<div class="bd-tree">' +
      '<div class="bd-tn h">🗂 Workspace files</div>' +
      '<div class="bd-tn" data-w="root">📁 ' + esc(root) + '</div>' +
      '<div class="bd-tn i1" data-w="files">📁 files/ <small>databricks.yml, resources/, src/ …</small></div>' +
      '<div class="bd-tn i1 off" data-w="skip">🚫 tests/fixtures/*.csv <small>not uploaded</small></div>' +
      '<div class="bd-tn i1" data-w="whl">📦 artifacts/.internal/health_lib-0.1.0-py3-none-any.whl</div>' +
      '<div class="bd-tn i1" data-w="root">🧾 state/ <small>what this deployment created</small></div>' +
      '<div class="bd-tn h">⚙️ Jobs &amp; Pipelines</div>' +
      '<div class="bd-tn" data-w="job">🧩 job <b>' + pre + 'health_ingest</b> <small>' + (prod ? 'runs as the service principal · tag team=clinic-data' : 'runs as you · tag dev=anna · schedule paused') + '</small></div>' +
      '<div class="bd-tn" data-w="pipe">🌊 pipeline <b>' + pre + 'health_silver</b> <small>writes dbacademy.' + schema + (prod ? '' : ' · development mode') + '</small></div>' +
      '<div class="bd-tn i1" data-w="perm">🔑 data-engineers: CAN_VIEW <small>on the job, the pipeline and the folder</small></div>' +
      '</div>';
  }
  SC.push({
    id: 'anatomy', icon: '🧬', title: 'Anatomy of databricks.yml', sub: 'Click any line of a real databricks.yml: it lights up, explains itself, and shows what it becomes in the workspace. Then watch include merge several files into one bundle.',
    thumb: '<div class="bd-th"><span class="k">bundle:</span><span class="k">include:</span><span class="k">variables:</span><span class="k">resources:</span><span class="k">targets:</span></div>',
    steps: [
      function (el) {
        var box = h(title('Click a <em>mapping</em>', 'Every top-level key has one job. Click a line (or press ▶ tour) to see what it does and which part of the workspace it shapes.') +
          '<div class="bd-row"><button class="btn acc" id="atour">▶ tour</button><span class="bd-lab">show the workspace for</span>' + B.seg('tg', [['dev', '-t dev'], ['prod', '-t prod']], 'dev') + '</div>' +
          '<div class="bd-g2"><div class="bd-code bd-click bd-tall" id="ay"></div><div><div class="bd-card bd-expl" id="ae"><b>Click a line on the left.</b><br><span class="bd-small">Keys in orange, references like <span class="bd-refx">${bundle.name}</span> in blue.</span></div><div id="at"></div></div></div>');
        el.appendChild(box);
        var P = paths(MAIN), tg = 'dev', sel = null, tour = null;
        function draw() {
          var cls = {};
          if (sel !== null) { var r = B.blockOf(MAIN, sel); for (var k = r[0]; k <= r[1]; k++) cls[k] = k === sel ? 'hl' : 'hl2'; }
          box.querySelector('#ay').innerHTML = B.yaml(MAIN, { cls: cls });
          box.querySelectorAll('#ay .bd-l').forEach(function (l) { l.onclick = function () { stopTour(); pick(+l.dataset.n); }; });
          box.querySelector('#at').innerHTML = wsTree(tg);
          if (sel !== null) {
            var key = explFor(P[sel] || ''), e = EXPL[key];
            if (e) {
              box.querySelector('#ae').innerHTML = '<div class="bd-eh"><span class="mono">' + e[0] + '</span><span class="bd-badge">' + e[1] + '</span></div><div>' + e[2] + '</div>';
              box.querySelector('#ae').classList.remove('bd-pop'); void box.querySelector('#ae').offsetWidth; box.querySelector('#ae').classList.add('bd-pop');
              e[3].forEach(function (w) { box.querySelectorAll('#at [data-w="' + w + '"]').forEach(function (n) { n.classList.add('glow'); }); });
            }
          }
        }
        function pick(i) {
          if (!P[i]) return;
          sel = i; draw();
          var l = box.querySelector('#ay .bd-l[data-n="' + i + '"]'), c = box.querySelector('#ay');
          if (l) c.scrollTop = Math.max(0, l.offsetTop - c.offsetTop - 60);
        }
        function stopTour() { if (tour) { tour.stop(); tour = null; box.querySelector('#atour').textContent = '▶ tour'; } }
        box.querySelector('#atour').onclick = function () {
          if (tour) { stopTour(); return; }
          var stops = [0, 4, 7, 15, 18, 22, 28, 32, 34, 35, 37, 38, 40, 42, 44];
          this.textContent = '■ stop';
          tour = B.timeline(box, stops.map(function (s, k) { return [k ? 2300 : 50, function () { pick(s); if (s === 37 && tg !== 'prod') { tg = 'prod'; box.querySelector('[data-seg="tg"] [data-v="prod"]').click(); pick(s); } }]; }).concat([[2300, stopTour]]));
        };
        B.onSeg(box, 'tg', function (v) { tg = v; draw(); });
        draw();
      },
      function (el) {
        var FILES = {
          'databricks.yml': ['bundle:', '  name: health_etl', '', 'include:', '  - INCLUDE', '', 'targets:', '  dev:', '    mode: development', '    default: true'],
          'resources/health_ingest.job.yml': ['resources:', '  jobs:', '    health_ingest:', '      name: health_ingest', '      tasks:', '        - task_key: bronze', '          notebook_task:', '            notebook_path: ../src/bronze.py', '        - task_key: silver', '          depends_on:', '            - task_key: bronze', '          pipeline_task:', '            pipeline_id: ${resources.pipelines.health_silver.id}'],
          'resources/health_silver.pipeline.yml': ['resources:', '  pipelines:', '    health_silver:', '      name: health_silver', '      catalog: ${var.catalog}', '      schema: ${var.schema}', '      serverless: true'],
          'resources/variables.yml': ['variables:', '  catalog:', '    default: dbacademy', '  schema:', '    default: ad_dev']
        };
        var box = h(title('<em>include</em>: many files, one bundle', 'The CLI reads databricks.yml, expands the include globs, and merges every matching file into one configuration. Pick a pattern and load the bundle.') +
          '<div class="bd-row"><span class="bd-lab">include:</span>' + B.seg('pat', [['all', 'resources/*.yml'], ['job', 'resources/*.job.yml'], ['none', '(no include)']], 'all') +
          '<label class="bd-chk"><input type="checkbox" id="idup"> also paste the job into variables.yml</label><button class="btn acc" id="iload">▶ load the bundle</button></div>' +
          '<div class="bd-g3"><div><div class="bd-tabs" id="itabs"></div><div class="bd-code bd-mid" id="icode"></div></div>' +
          '<div class="bd-merge" id="imerge"><div class="bd-mh">one merged configuration</div><div id="imb" class="bd-small">Press ▶ load the bundle.</div></div>' +
          '<div><div class="bd-term bd-mid" id="iterm"></div></div></div>');
        el.appendChild(box);
        var pat = 'all', tab = 'databricks.yml', tl = null;
        function patText() { return pat === 'all' ? 'resources/*.yml' : pat === 'job' ? 'resources/*.job.yml' : null; }
        function matches(f) { if (f === 'databricks.yml') return true; if (pat === 'none') return false; if (pat === 'job') return /\.job\.yml$/.test(f); return /^resources\/[^/]+\.yml$/.test(f); }
        function fileLines(f) {
          var l = FILES[f].slice();
          if (f === 'databricks.yml') { if (pat === 'none') l.splice(3, 3); else l[4] = '  - ' + patText(); }
          if (f === 'resources/variables.yml' && box.querySelector('#idup').checked) l = l.concat(['resources:', '  jobs:', '    health_ingest:', '      name: health_ingest_copy']);
          return l;
        }
        function drawTabs() {
          box.querySelector('#itabs').innerHTML = Object.keys(FILES).map(function (f) {
            return '<button data-f="' + f + '" class="' + (f === tab ? 'on ' : '') + (matches(f) ? 'in' : 'out') + '">' + (matches(f) ? '✓ ' : '· ') + f.replace('resources/', 'resources/<wbr>') + '</button>';
          }).join('');
          box.querySelectorAll('#itabs button').forEach(function (b) { b.onclick = function () { tab = b.dataset.f; drawTabs(); }; });
          box.querySelector('#icode').innerHTML = B.yaml(fileLines(tab));
        }
        function load() {
          if (tl) tl.stop();
          var mb = box.querySelector('#imb'), t = box.querySelector('#iterm'), used = Object.keys(FILES).filter(matches), dup = box.querySelector('#idup').checked && matches('resources/variables.yml');
          mb.innerHTML = ''; t.innerHTML = '';
          var fr = [[100, function () { t.innerHTML = B.term(['$ databricks bundle validate']); }]];
          var groups = { bundle: [], include: [], variables: [], resources: [], targets: [] };
          used.forEach(function (f, k) {
            fr.push([650, function () {
              tab = f; drawTabs();
              var chips = [];
              if (f === 'databricks.yml') chips = [['bundle', 'name: health_etl'], ['targets', 'dev']].concat(pat === 'none' ? [] : [['include', patText()]]);
              if (/job/.test(f)) chips = [['resources', 'jobs.health_ingest']];
              if (/pipeline/.test(f)) chips = [['resources', 'pipelines.health_silver']];
              if (/variables/.test(f)) chips = [['variables', 'catalog'], ['variables', 'schema']].concat(dup ? [['resources', 'jobs.health_ingest (again!)']] : []);
              chips.forEach(function (c) { groups[c[0]].push('<span class="bd-chipx bd-fly' + (/again/.test(c[1]) ? ' bad' : '') + '" title="from ' + f + '">' + esc(c[1]) + ' <small>← ' + f.replace('resources/', '') + '</small></span>'); });
              mb.innerHTML = Object.keys(groups).map(function (g) { return '<div class="bd-mg"><b>' + g + ':</b> ' + (groups[g].join('') || '<i class="bd-small">—</i>') + '</div>'; }).join('');
              t.insertAdjacentHTML('beforeend', B.term(['# read ' + f]));
            }]);
          });
          fr.push([700, function () {
            var out;
            if (dup) out = ['!Error: multiple resources have been defined with the same key: health_ingest', '#  resources/health_ingest.job.yml and resources/variables.yml', '# keys must be unique across all included files'];
            else if (!matches('resources/health_ingest.job.yml')) out = ['~Warning: no resources are defined in this bundle', '# the job and pipeline files are never read: the bundle deploys nothing'];
            else if (!matches('resources/health_silver.pipeline.yml')) out = ['!Error: reference does not exist: ${resources.pipelines.health_silver.id}', '#  at resources.jobs.health_ingest.tasks[1].pipeline_task.pipeline_id', '# the pipeline file did not match the include pattern'];
            else if (!matches('resources/variables.yml')) out = ['!Error: reference does not exist: ${var.catalog}'];
            else out = ['Name: health_etl', 'Target: dev', 'Workspace:', '  User: ' + USER, '  Path: /Workspace/Users/' + USER + '/.bundle/health_etl/dev', '', '+Validation OK!'];
            t.insertAdjacentHTML('beforeend', B.term(out)); t.scrollTop = 1e6;
          }]);
          tl = B.timeline(box, fr);
        }
        B.onSeg(box, 'pat', function (v) { pat = v; drawTabs(); box.querySelector('#imb').innerHTML = 'Press ▶ load the bundle.'; box.querySelector('#iterm').innerHTML = ''; });
        box.querySelector('#idup').onchange = function () { drawTabs(); };
        box.querySelector('#iload').onclick = load;
        drawTabs();
        el.appendChild(h('<div class="callout sk thin">A file that does not match <span class="mono">include</span> is still uploaded with the other files (that is <span class="mono">sync</span>), but the CLI never reads it as configuration.</div>'));
      },
      function (el) {
        var Q = [
          ['Do not upload the 300 MB of test CSV files.', 'sync'], ['Build a Python wheel before uploading.', 'artifacts'], ['The schema is ad_dev in dev and ad_prod in prod.', 'variables'],
          ['Production jobs run as a service principal.', 'run_as'], ['Read every file in resources/.', 'include'], ['Give the data-engineers group CAN_VIEW on everything.', 'permissions'],
          ['Tag every job and pipeline with team=clinic-data in one place.', 'presets'], ['Production files go to /Workspace/Shared/…', 'workspace'], ['Refuse to deploy with an old CLI.', 'bundle']
        ];
        var KEYS = ['bundle', 'include', 'variables', 'workspace', 'sync', 'artifacts', 'permissions', 'run_as', 'presets'];
        var box = h(title('Which <em>mapping</em>?', 'Read the need, click the mapping that does it. Nine needs.') + '<div class="bd-need" id="nq"></div><div class="bd-keys" id="nk"></div><div class="verdict" id="nv">Pick a mapping.</div>');
        el.appendChild(box);
        var i = 0, ok = 0;
        function draw() {
          box.querySelector('#nq').innerHTML = i < Q.length ? '<small>' + (i + 1) + ' / ' + Q.length + '</small> ' + Q[i][0] : '🎉 Done: ' + ok + ' / ' + Q.length + ' right first time.';
          box.querySelector('#nk').innerHTML = KEYS.map(function (k) { return '<button class="bd-kb" data-k="' + k + '">' + k + ':</button>'; }).join('');
          box.querySelectorAll('.bd-kb').forEach(function (b) {
            b.onclick = function () {
              if (i >= Q.length) return;
              var v = box.querySelector('#nv');
              if (b.dataset.k === Q[i][1]) {
                if (!b.parentNode.dataset.miss) ok++;
                b.classList.add('right'); v.className = 'verdict good';
                v.innerHTML = '✓ <span class="mono">' + Q[i][1] + ':</span>' + (Q[i][1] === 'run_as' || Q[i][1] === 'presets' || Q[i][1] === 'workspace' ? ' (often set inside a target)' : '');
                i++; setTimeout(function () { if (B.alive(box)) { box.querySelector('#nk').dataset.miss = ''; draw(); } }, 900);
              } else { b.classList.add('wrong'); b.parentNode.dataset.miss = '1'; v.className = 'verdict bad'; v.innerHTML = '✗ Not <span class="mono">' + b.dataset.k + ':</span>. Try again.'; }
            };
          });
        }
        draw();
      },
      B.quizStep([
        { id: 'bd-anat1', q: 'Which single key must every databricks.yml have?', options: ['<span class="mono">targets</span>', '<span class="mono">bundle.name</span>', '<span class="mono">resources</span>', '<span class="mono">workspace.host</span>'], correct: 1,
          why: 'A bundle needs a name. Everything else is optional: the host can come from your profile, and a bundle without resources is valid (it deploys only files).' },
        { id: 'bd-anat2', q: 'databricks.yml has <span class="mono">include: [resources/*.job.yml]</span>. The pipeline is in <span class="mono">resources/silver.pipeline.yml</span> and the job refers to its id. What happens?',
          options: ['The pipeline is found anyway, because all YAML files are read', 'Validation fails: the reference to the pipeline does not exist', 'The job is created without the pipeline task', 'The pipeline is created but not the job'], correct: 1,
          why: 'Only files that match an include pattern are read as configuration. The pipeline is never defined, so <span class="mono">${resources.pipelines…id}</span> cannot be resolved.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 2 · resources
  var PIPE_ID = '7f3a9c2e-51b0-4c1e-a4d2-0c9e8b7a6f13', JOB_ID = 912834;
  function jobYaml(o) {
    var L = ['resources:', '  jobs:', '    health_ingest:', '      name: health_ingest'];
    if (o.sched) L.push('      schedule:', '        quartz_cron_expression: "0 0 3 * * ?"', '        timezone_id: Europe/Budapest');
    if (o.cluster) L.push('      job_clusters:', '        - job_cluster_key: small', '          new_cluster:', '            spark_version: 16.4.x-scala2.12', '            node_type_id: i3.xlarge', '            num_workers: 1');
    L.push('      tasks:', '        - task_key: bronze');
    if (o.cluster) L.push('          job_cluster_key: small');
    L.push('          notebook_task:', '            notebook_path: ../src/bronze.py',
      '        - task_key: silver', '          depends_on:', '            - task_key: bronze', '          pipeline_task:', '            pipeline_id: ' + (o.resolved ? PIPE_ID : '${resources.pipelines.health_silver.id}'));
    if (o.quality) {
      L.push('        - task_key: quality', '          depends_on:', '            - task_key: silver');
      if (o.cluster) L.push('          job_cluster_key: small');
      L.push('          notebook_task:', '            notebook_path: ../src/checks.py');
    }
    L.push('        - task_key: report', '          depends_on:', '            - task_key: silver', '          sql_task:', '            warehouse_id: ${var.warehouse_id}', '            file:', '              path: ../src/report.sql');
    return L;
  }
  var PIPE_Y = ['resources:', '  pipelines:', '    health_silver:', '      name: health_silver', '      catalog: ${var.catalog}', '      schema: ${var.schema}', '      serverless: true', '      root_path: ../src/pipeline', '      libraries:', '        - glob:', '            include: ../src/pipeline/transformations/**'];
  var ROOT = '/Workspace/Users/' + USER + '/.bundle/health_etl/dev';
  function pipePayload() {
    return { name: '[dev anna] health_silver', catalog: 'dbacademy', schema: 'ad_dev', serverless: true, development: true, root_path: ROOT + '/files/src/pipeline',
      libraries: [{ glob: { include: ROOT + '/files/src/pipeline/transformations/**' } }], tags: { dev: 'anna' },
      deployment: { kind: 'BUNDLE', metadata_file_path: ROOT + '/state/metadata.json' } };
  }
  function jobPayload(o) {
    var nb = function (k, p, extra) { var t = { task_key: k }; if (extra) t.depends_on = [{ task_key: extra }]; if (o.cluster) t.job_cluster_key = 'small'; t.notebook_task = { notebook_path: ROOT + '/files/src/' + p, source: 'WORKSPACE' }; return t; };
    var j = { name: '[dev anna] health_ingest' };
    if (o.sched) j.schedule = { quartz_cron_expression: '0 0 3 * * ?', timezone_id: 'Europe/Budapest', pause_status: 'PAUSED' };
    if (o.cluster) j.job_clusters = [{ job_cluster_key: 'small', new_cluster: { spark_version: '16.4.x-scala2.12', node_type_id: 'i3.xlarge', num_workers: 1 } }];
    j.tasks = [nb('bronze', 'bronze'), { task_key: 'silver', depends_on: [{ task_key: 'bronze' }], pipeline_task: { pipeline_id: PIPE_ID } }];
    if (o.quality) j.tasks.push(nb('quality', 'checks', 'silver'));
    j.tasks.push({ task_key: 'report', depends_on: [{ task_key: 'silver' }], sql_task: { warehouse_id: '4b9e1c7d2a3f5e60', file: { path: ROOT + '/files/src/report.sql', source: 'WORKSPACE' } } });
    j.tags = { dev: 'anna' }; j.edit_mode = 'UI_LOCKED';
    j.deployment = { kind: 'BUNDLE', metadata_file_path: ROOT + '/state/metadata.json' };
    if (!o.cluster) j.queue = { enabled: true };
    return j;
  }
  function tasksOf(o) {
    var t = [{ k: 'bronze', ic: '📓', dep: [] }, { k: 'silver', ic: '🌊', dep: ['bronze'] }];
    if (o.quality) t.push({ k: 'quality', ic: '✅', dep: ['silver'] });
    t.push({ k: 'report', ic: '📊', dep: ['silver'] });
    return t;
  }
  function graphSvg(tasks, state, opt) {
    opt = opt || {};
    var lvl = {}; tasks.forEach(function (t) { lvl[t.k] = t.dep.length ? Math.max.apply(null, t.dep.map(function (d) { return lvl[d] + 1; })) : 0; });
    var cols = {}, pos = {}; tasks.forEach(function (t) { var L = lvl[t.k]; cols[L] = (cols[L] || 0) + 1; });
    var seen = {}, maxL = Math.max.apply(null, Object.keys(cols).map(Number)), W = 130 * (maxL + 1) + 20, Hh = 64 * Math.max.apply(null, Object.keys(cols).map(function (k) { return cols[k]; })) + 30;
    tasks.forEach(function (t) { var L = lvl[t.k]; seen[L] = (seen[L] || 0) + 1; pos[t.k] = [16 + L * 130, (Hh / (cols[L] + 1)) * seen[L] - 20]; });
    var edges = '', nodes = '';
    tasks.forEach(function (t) {
      t.dep.forEach(function (d) {
        var a = pos[d], b = pos[t.k];
        edges += '<path class="bd-ge' + (opt.draw ? ' bd-draw' : '') + '" d="M' + (a[0] + 104) + ' ' + (a[1] + 20) + ' C' + (a[0] + 124) + ' ' + (a[1] + 20) + ' ' + (b[0] - 20) + ' ' + (b[1] + 20) + ' ' + b[0] + ' ' + (b[1] + 20) + '" marker-end="url(#bdah)"/>';
      });
      var s = (state && state[t.k]) || '';
      nodes += '<g class="bd-gn ' + s + (opt.draw ? ' bd-popg' : '') + '" transform="translate(' + pos[t.k][0] + ',' + pos[t.k][1] + ')"><rect width="104" height="40" rx="9"/><text x="10" y="17">' + t.ic + ' ' + t.k + '</text><text class="bd-gs" x="10" y="32">' + ({ run: 'running…', ok: 'succeeded', bad: 'failed', up: 'upstream failed', skip: 'skipped', wait: 'pending' }[s] || 'task') + '</text></g>';
    });
    return '<svg class="bd-graph" viewBox="0 0 ' + W + ' ' + Hh + '" style="max-height:' + (Hh + 20) + 'px"><defs><marker id="bdah" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0 L10 5 L0 10 z" fill="#6b665c"/></marker></defs>' + edges + nodes + '</svg>';
  }
  SC.push({
    id: 'resources', icon: '🧩', title: 'YAML → API → job', sub: 'Edit a job and a pipeline resource, then watch the CLI turn them into Jobs and Pipelines API payloads, create the pipeline first, fill in its id, and draw the task graph. Run it, fail it, repair it. Generate YAML from an existing job.',
    thumb: '<div class="bd-th"><span class="k">tasks:</span><i>→</i><span class="j">{ "tasks": [ ] }</span><i>→</i><span>📓→🌊→📊</span></div>',
    steps: [
      function (el) {
        var box = h(title('From <em>YAML</em> to API calls', 'Change the job, then press deploy. The CLI sorts the resources by their references: the pipeline must exist before the job can point at it.') +
          '<div class="bd-row"><label class="bd-chk"><input type="checkbox" id="rq"> add a quality task</label><label class="bd-chk"><input type="checkbox" id="rc"> classic job cluster instead of serverless</label><label class="bd-chk"><input type="checkbox" id="rs"> add a schedule</label><button class="btn acc" id="rgo">▶ bundle deploy</button></div>' +
          '<div class="bd-g3"><div><div class="bd-tabs" id="rtabs"></div><div class="bd-code bd-mid" id="ry"></div></div><div><div class="bd-api" id="rapi">POST …</div><div class="bd-code bd-mid bd-json" id="rj"></div></div><div><div class="bd-mh">the job in the workspace</div><div id="rg" class="bd-gbox"></div><div class="bd-small" id="rn"></div></div></div>');
        el.appendChild(box);
        var tab = 'job', resolved = false, tl = null;
        function o() { return { quality: box.querySelector('#rq').checked, cluster: box.querySelector('#rc').checked, sched: box.querySelector('#rs').checked, resolved: resolved }; }
        function drawLeft(hl) {
          box.querySelector('#rtabs').innerHTML = '<button data-t="job" class="' + (tab === 'job' ? 'on' : '') + '">health_ingest.job.yml</button><button data-t="pipe" class="' + (tab === 'pipe' ? 'on' : '') + '">health_silver.pipeline.yml</button>';
          box.querySelectorAll('#rtabs button').forEach(function (b) { b.onclick = function () { tab = b.dataset.t; drawLeft(); }; });
          var L = tab === 'job' ? jobYaml(o()) : PIPE_Y, cls = {};
          if (hl === 'all') L.forEach(function (_, i) { cls[i] = 'hl2'; });
          if (hl === 'ref') L.forEach(function (l, i) { if (/pipeline_id/.test(l)) cls[i] = 'flip'; });
          box.querySelector('#ry').innerHTML = B.yaml(L, { cls: cls });
        }
        function reset() {
          if (tl) tl.stop(); resolved = false; drawLeft();
          box.querySelector('#rapi').innerHTML = '<span class="bd-small">The calls appear here.</span>'; box.querySelector('#rj').innerHTML = '';
          box.querySelector('#rg').innerHTML = graphSvg(tasksOf(o()), null); box.querySelector('#rn').innerHTML = 'Drawn from <span class="mono">depends_on</span>. Nothing is deployed yet.';
        }
        function typeJson(obj, mark) {
          var lines = B.json(obj, { mark: mark }).split('\n'), pre = box.querySelector('#rj'), fr = [];
          pre.innerHTML = '';
          lines.forEach(function (ln, i) { fr.push([28, function () { pre.insertAdjacentHTML('beforeend', '<div class="bd-jl bd-in">' + ln + '</div>'); if (i % 4 === 0) pre.scrollTop = 1e6; }]); });
          return fr;
        }
        box.querySelector('#rgo').onclick = function () {
          reset();
          var fr = [[200, function () { tab = 'pipe'; drawLeft('all'); box.querySelector('#rapi').innerHTML = '<b>1.</b> <span class="bd-verb">POST</span> /api/2.0/pipelines <span class="bd-small">(the job needs its id)</span>'; }]];
          fr = fr.concat(typeJson(pipePayload(), { development: 'bd-jm', name: 'bd-jm', root_path: 'bd-jm' }));
          fr.push([500, function () { box.querySelector('#rj').insertAdjacentHTML('beforeend', '<div class="bd-resp bd-in">← 200 { "pipeline_id": "' + PIPE_ID + '" }</div>'); box.querySelector('#rj').scrollTop = 1e6; }]);
          fr.push([900, function () { tab = 'job'; resolved = true; drawLeft('ref'); box.querySelector('#rn').innerHTML = '<span class="bd-refx">${resources.pipelines.health_silver.id}</span> is now <span class="mono">' + PIPE_ID.slice(0, 8) + '…</span>'; }]);
          fr.push([1100, function () { drawLeft('all'); box.querySelector('#rapi').innerHTML = '<b>2.</b> <span class="bd-verb">POST</span> /api/2.2/jobs/create'; }]);
          fr = fr.concat(typeJson(jobPayload(o()), { name: 'bd-jm', edit_mode: 'bd-jm', deployment: 'bd-jm', tags: 'bd-jm', schedule: 'bd-jm' }));
          fr.push([400, function () {
            box.querySelector('#rj').insertAdjacentHTML('beforeend', '<div class="bd-resp bd-in">← 200 { "job_id": ' + JOB_ID + ' }</div>'); box.querySelector('#rj').scrollTop = 1e6;
            box.querySelector('#rg').innerHTML = graphSvg(tasksOf(o()), null, { draw: true });
            box.querySelector('#rn').innerHTML = 'Job <b>[dev anna] health_ingest</b> (id ' + JOB_ID + '). Highlighted JSON keys were <b>added by the CLI</b>: the dev prefix and tag, absolute workspace paths, ' + (o().sched ? 'the paused schedule, ' : '') + '<span class="mono">edit_mode: UI_LOCKED</span> and the bundle deployment marker. The UI now says the job is managed by a bundle.';
          }]);
          tl = B.timeline(box, fr);
        };
        ['#rq', '#rc', '#rs'].forEach(function (s) { box.querySelector(s).onchange = reset; });
        reset();
      },
      function (el) {
        var box = h(title('<em>depends_on</em> at run time', 'The graph is the order. Run the job, make a task fail, and see what happens downstream. Then repair the run.') +
          '<div class="bd-row"><span class="bd-lab">make fail:</span>' + B.seg('f', [['none', 'nothing'], ['bronze', 'bronze'], ['quality', 'quality']], 'none') +
          '<span class="bd-lab">report <span class="mono">run_if</span>:</span>' + B.seg('ri', [['ALL_SUCCESS', 'ALL_SUCCESS'], ['ALL_DONE', 'ALL_DONE']], 'ALL_SUCCESS') +
          '<button class="btn acc" id="xrun">▶ run now</button><button class="btn" id="xrep" disabled>🔧 repair run</button></div>' +
          '<div class="bd-g2"><div id="xg" class="bd-gbox"></div><div class="bd-code bd-mid" id="xy"></div></div><div class="verdict" id="xv">Press ▶ run now.</div>');
        el.appendChild(box);
        var fail = 'none', ri = 'ALL_SUCCESS', tl = null, st = {}, T = tasksOf({ quality: true });
        T.forEach(function (t) { if (t.k === 'report') t.dep = ['silver', 'quality']; });
        var Y = ['tasks:', '  - task_key: bronze', '  - task_key: silver', '    depends_on: [{task_key: bronze}]', '  - task_key: quality', '    depends_on: [{task_key: silver}]', '  - task_key: report', '    depends_on:', '      - task_key: silver', '      - task_key: quality', '    run_if: RI'];
        function draw() {
          box.querySelector('#xg').innerHTML = graphSvg(T, st);
          box.querySelector('#xy').innerHTML = B.yaml(Y.map(function (l) { return l.replace('RI', ri); }), { cls: { 10: 'hl' } });
        }
        function run(only) {
          if (tl) tl.stop();
          var order = ['bronze', 'silver', 'quality', 'report'], fr = [];
          if (!only) { st = {}; order.forEach(function (k) { st[k] = 'wait'; }); }
          else only.forEach(function (k) { st[k] = 'wait'; });
          draw();
          (only || order).forEach(function (k) {
            fr.push([350, function () {
              var t = T.filter(function (x) { return x.k === k; })[0], ups = t.dep.map(function (d) { return st[d]; }), anyBad = ups.some(function (u) { return u === 'bad' || u === 'up'; });
              if (anyBad && !(k === 'report' && ri === 'ALL_DONE')) { st[k] = 'up'; draw(); return; }
              st[k] = 'run'; draw();
            }]);
            fr.push([800, function () {
              if (st[k] !== 'run') return;
              st[k] = (k === fail && !only) ? 'bad' : 'ok'; draw();
            }]);
          });
          fr.push([200, function () {
            var v = box.querySelector('#xv'), bad = order.filter(function (k) { return st[k] === 'bad' || st[k] === 'up'; });
            if (!bad.length) { v.className = 'verdict good'; v.innerHTML = only ? '🔧 The repair run re-ran only <b>' + only.join(', ') + '</b>. Succeeded tasks kept their results; the run is now green.' : '✓ All four tasks succeeded, in the order of <span class="mono">depends_on</span>: quality waits for silver, report waits for silver and quality. Tasks without a path between them run in parallel.'; box.querySelector('#xrep').disabled = true; }
            else { v.className = 'verdict bad'; v.innerHTML = '✗ <b>' + fail + '</b> failed. ' + (ri === 'ALL_DONE' && st.report === 'ok' ? 'report still ran: with <span class="mono">run_if: ALL_DONE</span> it runs when its upstream tasks are finished, whatever the result (good for a notification or clean-up task). ' : 'Tasks downstream of it are <b>upstream failed</b> and did not run. ') + 'Press 🔧 repair run.'; box.querySelector('#xrep').disabled = false; }
          }]);
          tl = B.timeline(box, fr);
        }
        B.onSeg(box, 'f', function (v) { fail = v; st = {}; draw(); });
        B.onSeg(box, 'ri', function (v) { ri = v; draw(); });
        box.querySelector('#xrun').onclick = function () { run(null); };
        box.querySelector('#xrep').onclick = function () { run(['bronze', 'silver', 'quality', 'report'].filter(function (k) { return st[k] !== 'ok'; })); };
        draw();
      },
      function (el) {
        var GEN = ['resources:', '  jobs:', '    clinic_visits:', '      name: clinic_visits_nightly', '      schedule:', '        quartz_cron_expression: "0 30 2 * * ?"', '        timezone_id: UTC', '      tasks:', '        - task_key: load_visits', '          notebook_task:', '            notebook_path: ../src/load_visits.py', '        - task_key: visit_stats', '          depends_on:', '            - task_key: load_visits', '          notebook_task:', '            notebook_path: ../src/visit_stats.py', '      queue:', '        enabled: true'];
        var box = h(title('Already built in the UI? <em>Generate</em> the YAML', 'Somebody made a job by hand. Turn it into bundle YAML, then decide: deploy it as a new job, or bind the bundle to the job that exists.') +
          '<div class="bd-row"><button class="btn acc" id="ggen">▶ bundle generate job</button><span class="bd-lab">then</span>' + B.seg('b', [['new', 'deploy -t prod (no bind)'], ['bind', 'deployment bind, then deploy']], 'new') + '<button class="btn" id="gdep" disabled>🚀 go</button></div>' +
          '<div class="bd-g3"><div><div class="bd-mh">Jobs in the workspace</div><div id="gjobs"></div></div><div><div class="bd-term bd-mid" id="gterm"></div></div><div><div class="bd-tabs"><button class="on">resources/clinic_visits.job.yml</button></div><div class="bd-code bd-mid" id="gy"><span class="bd-small">not generated yet</span></div></div></div>' +
          '<div class="verdict" id="gv">The job <b>clinic_visits_nightly</b> (id 812345) was made in the UI. Press ▶ bundle generate job.</div>');
        el.appendChild(box);
        var jobs = [{ id: 812345, n: 'clinic_visits_nightly', by: 'UI', s: '⏰ 02:30' }], tl = null, mode = 'new';
        function drawJobs() {
          box.querySelector('#gjobs').innerHTML = jobs.map(function (j) { return '<div class="bd-job bd-pop' + (j.dup ? ' bad' : '') + '"><b>' + esc(j.n) + '</b><small>id ' + j.id + ' · ' + j.s + ' · ' + (j.by === 'UI' ? 'editable in the UI' : '🔒 managed by bundle health_etl') + '</small></div>'; }).join('');
        }
        box.querySelector('#ggen').onclick = function () {
          if (tl) tl.stop();
          var t = box.querySelector('#gterm'), y = box.querySelector('#gy');
          t.innerHTML = ''; y.innerHTML = '';
          var fr = B.typeInto(t, ['$ databricks bundle generate job --existing-job-id 812345 --key clinic_visits', '# GET /api/2.2/jobs/get?job_id=812345', '# export the two notebooks', '+File successfully saved to src/load_visits.py', '+File successfully saved to src/visit_stats.py', '+Job configuration successfully saved to resources/clinic_visits.job.yml'], 380, function () {
            tl = B.timeline(box, GEN.map(function (l, i) { return [45, function () { y.insertAdjacentHTML('beforeend', '<div class="bd-l bd-in">' + B.yamlLine(l) + '</div>'); }]; }).concat([[100, function () {
              box.querySelector('#gdep').disabled = false;
              box.querySelector('#gv').className = 'verdict'; box.querySelector('#gv').innerHTML = 'The YAML and the notebooks are now files in your bundle. The notebook paths point to the downloaded copies in <span class="mono">src/</span>. The job in the workspace is not changed yet. Pick what happens next and press 🚀 go.';
            }]]));
          });
          tl = fr;
        };
        B.onSeg(box, 'b', function (v) { mode = v; jobs = [{ id: 812345, n: 'clinic_visits_nightly', by: 'UI', s: '⏰ 02:30' }]; drawJobs(); });
        box.querySelector('#gdep').onclick = function () {
          var t = box.querySelector('#gterm'), v = box.querySelector('#gv');
          jobs = [{ id: 812345, n: 'clinic_visits_nightly', by: 'UI', s: '⏰ 02:30' }]; drawJobs();
          var lines = mode === 'bind' ? ['$ databricks bundle deployment bind clinic_visits 812345 -t prod', '~Updating the job with ID 812345 to match the bundle; existing settings will be overwritten.', '+Successfully bound job with an id \'812345\'', '$ databricks bundle deploy -t prod', '# PUT /api/2.2/jobs/reset  job_id=812345', '+Deployment complete!']
            : ['$ databricks bundle deploy -t prod', '# POST /api/2.2/jobs/create', '+Deployment complete!'];
          t.innerHTML = '';
          B.typeInto(t, lines, 420, function () {
            if (mode === 'bind') { jobs[0].by = 'bundle'; v.className = 'verdict good'; v.innerHTML = '✓ One job, same id 812345, same run history, now <b>managed by the bundle</b> (UI locked). From now on, change it in Git and deploy. <span class="mono">deployment unbind</span> gives it back to the UI.'; }
            else { jobs.push({ id: 913377, n: 'clinic_visits_nightly', by: 'bundle', s: '⏰ 02:30', dup: true }); v.className = 'verdict bad'; v.innerHTML = '✗ Now there are <b>two</b> jobs with the same name and the same schedule: every night the visits load twice. generate only writes files; it does not connect the bundle to the old job. Delete the old job, or bind instead.'; }
            drawJobs();
          });
        };
        drawJobs();
        el.appendChild(h('<div class="callout sk thin">Also in the UI: a job\'s <b>⋮ → View as code</b> (YAML) shows the same definition, ready to paste into <span class="mono">resources/</span>. Pipelines have <span class="mono">bundle generate pipeline --existing-pipeline-id</span>; dashboards and apps have their own generate commands.</div>'));
      },
      B.quizStep([
        { id: 'bd-res1', q: 'A job task uses <span class="mono">pipeline_id: ${resources.pipelines.health_silver.id}</span>. Nothing is deployed yet. How does the CLI fill in the id?',
          options: ['You must deploy the pipeline by hand first and paste the id', 'It creates the pipeline first, then puts the new id into the job payload', 'It looks up a pipeline named health_silver in the workspace', 'It leaves the reference for the Jobs service to resolve at run time'], correct: 1,
          why: 'Resource references are resolved at deploy time. Because the job depends on the pipeline, the pipeline is created first and its id is substituted into the job definition.' },
        { id: 'bd-res2', q: 'You run <span class="mono">bundle generate job --existing-job-id 812345</span> and then <span class="mono">bundle deploy</span>. What is in the workspace?',
          options: ['One job: 812345, now managed by the bundle', 'Two jobs: the original 812345 and a new one from the bundle', 'Only the new job: generate deletes the original', 'An error: the job already exists'], correct: 1,
          why: 'generate only writes YAML and source files. To make the bundle manage the existing job, run <span class="mono">bundle deployment bind</span> before deploying.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 3 · variables
  var VDEF = [
    'variables:',
    '  catalog:',
    '    default: dbacademy',
    '  schema:',
    '    default: ad_dev',
    '  alert_email:',
    '    description: Who gets failure e-mails (no default)',
    '  warehouse_id:',
    '    lookup:',
    '      warehouse: Shared Serverless',
    '',
    'targets:',
    '  dev:',
    '    variables:',
    '      alert_email: ${workspace.current_user.userName}',
    '  stage:',
    '    variables:',
    '      schema: ad_stage',
    '  prod:',
    '    variables:',
    '      schema: ad_prod',
    '      alert_email: oncall@clinic.example'
  ];
  var TV = { dev: { alert_email: '${workspace.current_user.userName}' }, stage: { schema: 'ad_stage' }, prod: { schema: 'ad_prod', alert_email: 'oncall@clinic.example' } };
  var DEF = { catalog: 'dbacademy', schema: 'ad_dev' };
  var RUNGS = [['cli', '--var'], ['env', 'BUNDLE_VAR_…'], ['file', 'variable-overrides.json'], ['tgt', 'targets.&lt;t&gt;.variables'], ['def', 'default / lookup']];
  SC.push({
    id: 'variables', icon: '🎚️', title: 'Variables: who wins?', sub: 'Pick a target, set BUNDLE_VAR_x, pass --var, add an overrides file. Watch each variable walk down the precedence ladder and each ${…} in the YAML resolve, or fail with a real error.',
    thumb: '<div class="bd-th col"><span class="j">--var</span><span class="j">BUNDLE_VAR_x</span><span class="j">target</span><span class="j">default</span></div>',
    steps: [
      function (el) {
        var USE = ['resources:', '  pipelines:', '    health_silver:', '      catalog: ${var.catalog}', '      schema: SCHEMAREF', '  jobs:', '    health_ingest:', '      email_notifications:', '        on_failure:', '          - ${var.alert_email}', '      tasks:', '        - task_key: report', '          sql_task:', '            warehouse_id: ${var.warehouse_id}'];
        var box = h(title('The <em>resolver</em>', 'The CLI stops at the first source that has a value: --var, then BUNDLE_VAR_x, then .databricks/bundle/&lt;target&gt;/variable-overrides.json, then the target, then the default or lookup.') +
          '<div class="bd-row"><span class="bd-lab">-t</span>' + B.seg('tg', [['dev', 'dev'], ['stage', 'stage'], ['prod', 'prod']], 'dev') +
          '<label class="bd-inl">export BUNDLE_VAR_<select id="ven"><option>schema</option><option>catalog</option><option>alert_email</option></select>=<input id="vev" size="10" placeholder="(unset)"></label>' +
          '<label class="bd-inl">--var="<input id="vcl" size="16" placeholder="schema=ad_test">"</label>' +
          '<label class="bd-chk"><input type="checkbox" id="vfile"> overrides file {"catalog": "sandbox"}</label></div>' +
          '<div class="bd-row"><span class="bd-lab">break it:</span>' + B.seg('err', [['none', 'no'], ['typo', 'typo ${var.shcema}'], ['cycle', 'a cycle']], 'none') + '<button class="btn acc" id="vgo">▶ bundle validate -o json</button></div>' +
          '<div class="bd-g3"><div class="bd-code bd-mid" id="vdef"></div><div id="vlad" class="bd-ladders"></div><div><div class="bd-code bd-mid" id="vuse"></div></div></div><div class="bd-term" id="vterm" style="min-height:70px"></div>');
        el.appendChild(box);
        var tg = 'dev', err = 'none', tl = null;
        function srcs(name) {
          var cl = {}; (box.querySelector('#vcl').value || '').split(/\s+/).forEach(function (p) { var m = /^([\w]+)=(.*)$/.exec(p); if (m) cl[m[1]] = m[2]; });
          var ev = box.querySelector('#vev').value.trim(), en = box.querySelector('#ven').value;
          return {
            cli: cl[name] !== undefined ? cl[name] : null, env: en === name && ev ? ev : null, file: name === 'catalog' && box.querySelector('#vfile').checked ? 'sandbox' : null,
            tgt: TV[tg][name] !== undefined ? TV[tg][name].replace('${workspace.current_user.userName}', USER) : null,
            def: name === 'warehouse_id' ? '4b9e1c7d2a3f5e60' : DEF[name] !== undefined ? DEF[name] : null
          };
        }
        function resolveAll() { var r = {}; ['catalog', 'schema', 'alert_email', 'warehouse_id'].forEach(function (n) { var s = srcs(n); r[n] = null; RUNGS.some(function (g) { if (s[g[0]] !== null) { r[n] = [g[0], s[g[0]]]; return true; } return false; }); }); return r; }
        function defLines() {
          var L = VDEF.slice();
          if (err === 'cycle') L.splice(2, 1, '    default: ${var.schema}_x'), L.splice(4, 1, '    default: ${var.catalog}_y');
          return L;
        }
        function useLines(res) {
          return USE.map(function (l) {
            l = l.replace('SCHEMAREF', err === 'typo' ? '${var.shcema}' : '${var.schema}');
            if (res) l = l.replace(/\$\{var\.(\w+)\}/g, function (m, n) { return res[n] ? '“' + res[n][1] + '”' : m; });
            return l;
          });
        }
        function ladders(act, done) {
          act = act || {}; done = done || {};
          return ['catalog', 'schema', 'alert_email', 'warehouse_id'].map(function (n) {
            var s = srcs(n);
            return '<div class="bd-lad" data-v="' + n + '"><div class="bd-ladh">${var.' + n + '}</div>' + RUNGS.map(function (g, k) {
              var has = s[g[0]] !== null, cls = '';
              if (done[n] !== undefined) { if (k < done[n]) cls = 'pass'; else if (k === done[n]) cls = has ? 'hit' : 'miss'; }
              else if (act[n] !== undefined) { if (k < act[n]) cls = 'pass'; else if (k === act[n]) cls = has ? 'hit' : 'probe'; }
              return '<div class="bd-rung ' + cls + '"><span>' + g[1] + '</span><b>' + (has ? esc(g[0] === 'def' && n === 'warehouse_id' ? 'lookup → 4b9e…' : s[g[0]]) : '·') + '</b></div>';
            }).join('') + '</div>';
          }).join('');
        }
        function draw() {
          if (tl) tl.stop();
          box.querySelector('#vdef').innerHTML = B.yaml(defLines(), { cls: (function () { var c = {}; defLines().forEach(function (l, i) { if (new RegExp('^  ' + tg + ':').test(l)) { var r = B.blockOf(defLines(), i); for (var k = r[0]; k <= r[1]; k++) c[k] = 'hl2'; } }); return c; })() });
          box.querySelector('#vlad').innerHTML = ladders();
          box.querySelector('#vuse').innerHTML = B.yaml(useLines());
          box.querySelector('#vterm').innerHTML = B.term(['# press ▶ to resolve the configuration for -t ' + tg]);
        }
        box.querySelector('#vgo').onclick = function () {
          draw();
          var res = resolveAll(), names = ['catalog', 'schema', 'alert_email', 'warehouse_id'], act = {}, done = {}, fr = [];
          names.forEach(function (n) {
            var s = srcs(n), k;
            for (k = 0; k < RUNGS.length; k++) {
              (function (k) { fr.push([260, function () { act[n] = k; box.querySelector('#vlad').innerHTML = ladders(act, done); }]); })(k);
              if (s[RUNGS[k][0]] !== null) break;
            }
            (function (k) { fr.push([220, function () { done[n] = Math.min(k, RUNGS.length - 1); box.querySelector('#vlad').innerHTML = ladders(act, done); }]); })(k);
          });
          fr.push([300, function () {
            var final = {}; names.forEach(function (n) { final[n] = res[n] ? RUNGS.map(function (g) { return g[0]; }).indexOf(res[n][0]) : 4; });
            box.querySelector('#vlad').innerHTML = ladders(null, final);
            var t = box.querySelector('#vterm'), missing = names.filter(function (n) { return !res[n]; });
            if (err === 'cycle') { t.innerHTML = B.term(['$ databricks bundle validate -t ' + tg + ' -o json', '!Error: cycle detected in field resolution: variables.catalog.default -> var.schema -> var.catalog', '# a variable may use another variable, but never in a loop']); return; }
            if (err === 'typo') { t.innerHTML = B.term(['$ databricks bundle validate -t ' + tg + ' -o json', '!Error: reference does not exist: ${var.shcema}', '#  at resources.pipelines.health_silver.schema']); return; }
            if (missing.length) { t.innerHTML = B.term(['$ databricks bundle validate -t ' + tg + ' -o json', '!Error: no value assigned to required variable ' + missing[0] + '. Assignment can be done using "--var", by setting the BUNDLE_VAR_' + missing[0] + ' environment variable, or in .databricks/bundle/<target>/variable-overrides.json', '# fix: export BUNDLE_VAR_' + missing[0] + '=… (pick it in the drop-down above)']); return; }
            box.querySelector('#vuse').innerHTML = B.yaml(useLines(res), { cls: { 3: 'flip', 4: 'flip', 9: 'flip', 13: 'flip' } });
            t.innerHTML = B.term(['$ databricks bundle validate -t ' + tg + ' -o json | jq .variables', '{ ' + names.map(function (n) { return '"' + n + '": {"value": "' + res[n][1] + '"}'; }).join(', ') + ' }', '+resolved: ' + names.map(function (n) { return n + ' ← ' + RUNGS.filter(function (g) { return g[0] === res[n][0]; })[0][1].replace('&lt;t&gt;', tg); }).join(' · ')]);
          }]);
          tl = B.timeline(box, fr);
        };
        B.onSeg(box, 'tg', function (v) { tg = v; draw(); });
        B.onSeg(box, 'err', function (v) { err = v; draw(); });
        ['#ven', '#vev', '#vcl', '#vfile'].forEach(function (s) { box.querySelector(s).addEventListener('input', draw); box.querySelector(s).addEventListener('change', draw); });
        draw();
        el.appendChild(h('<div class="callout sk thin">Try: <b>-t stage</b> fails (no alert_email anywhere) until you export <span class="mono">BUNDLE_VAR_alert_email</span>. Then type <span class="mono">schema=ad_test</span> into --var and set BUNDLE_VAR_schema too: --var wins.</div>'));
      },
      function (el) {
        var SUBS = [
          ['${bundle.name}', function (c) { return 'health_etl'; }, 'the bundle name'],
          ['${bundle.target}', function (c) { return c.tg; }, 'the target picked with -t'],
          ['${workspace.current_user.userName}', function (c) { return c.who === 'sp' ? SP : USER; }, 'who deploys (an e-mail, or a service principal\'s application id)'],
          ['${workspace.current_user.short_name}', function (c) { return c.who === 'sp' ? SP.slice(0, 8) + '…' : 'anna'; }, 'a short form, used in the dev prefix'],
          ['${workspace.root_path}', function (c) { return c.tg === 'prod' ? '/Workspace/Shared/.bundle/health_etl/prod' : '/Workspace/Users/' + (c.who === 'sp' ? SP : USER) + '/.bundle/health_etl/' + c.tg; }, 'where this deployment lives'],
          ['${workspace.file_path}', function (c) { return (c.tg === 'prod' ? '/Workspace/Shared/.bundle/health_etl/prod' : '/Workspace/Users/' + (c.who === 'sp' ? SP : USER) + '/.bundle/health_etl/' + c.tg) + '/files'; }, 'the uploaded source files'],
          ['${resources.jobs.health_ingest.id}', function (c) { return c.tg === 'prod' ? '558120' : c.tg === 'stage' ? '301774' : '912834'; }, 'the id of a resource of this bundle (after it is created)'],
          ['${var.schema}', function (c) { return c.tg === 'prod' ? 'ad_prod' : c.tg === 'stage' ? 'ad_stage' : 'ad_dev'; }, 'a custom variable']
        ];
        var box = h(title('Built-in <em>substitutions</em>, and deploy time vs run time', 'Pick who deploys and to which target. Then see the difference between <span class="mono">${…}</span> (filled in once, at deploy) and <span class="mono">{{job.parameters.…}}</span> (filled in at every run).') +
          '<div class="bd-row"><span class="bd-lab">-t</span>' + B.seg('tg', [['dev', 'dev'], ['stage', 'stage'], ['prod', 'prod']], 'dev') + '<span class="bd-lab">deployed by</span>' + B.seg('who', [['anna', '🙋 anna'], ['sp', '🤖 CI service principal']], 'anna') + '</div>' +
          '<div class="wrapx"><table class="tbl xt bd-subs" id="sb"></table></div>' +
          '<div class="bd-g2" style="margin-top:12px"><div><div class="bd-code" id="sy"></div></div><div><div class="bd-row"><label class="bd-inl">run_date=<input id="srd" size="11" value="2026-12-01"></label><button class="btn acc" id="srun">▶ run now with this parameter</button></div><div class="bd-runs" id="sruns"></div></div></div>');
        el.appendChild(box);
        var c = { tg: 'dev', who: 'anna' }, runs = [];
        var JY = ['tasks:', '  - task_key: bronze', '    notebook_task:', '      notebook_path: ../src/bronze.py', '      base_parameters:', '        schema: ${var.schema}             # deploy time', '        run_date: "{{job.parameters.run_date}}"  # run time', 'parameters:', '  - name: run_date', '    default: "{{job.start_time.iso_date}}"'];
        function draw() {
          box.querySelector('#sb').innerHTML = '<tr><th>substitution</th><th>value now</th><th>what it is</th></tr>' + SUBS.map(function (s) { return '<tr><td class="mono"><span class="bd-refx">' + s[0] + '</span></td><td class="mono bd-val bd-pop">' + esc(s[1](c)) + '</td><td>' + s[2] + '</td></tr>'; }).join('');
          box.querySelector('#sy').innerHTML = B.yaml(JY);
          box.querySelector('#sruns').innerHTML = '<div class="bd-mh">deployed job definition</div><div class="bd-small mono">schema = "' + SUBS[7][1](c) + '" (fixed until the next deploy)</div>' + runs.map(function (r) { return '<div class="bd-runc bd-in">run ' + r[0] + ': schema=<b>' + r[2] + '</b> · run_date=<b>' + esc(r[1]) + '</b></div>'; }).join('');
        }
        B.onSeg(box, 'tg', function (v) { c.tg = v; draw(); });
        B.onSeg(box, 'who', function (v) { c.who = v; draw(); });
        box.querySelector('#srun').onclick = function () { runs.unshift([runs.length + 1, box.querySelector('#srd').value || '(default: today)', SUBS[7][1](c)]); runs = runs.slice(0, 4); draw(); };
        draw();
        el.appendChild(h('<div class="callout sk thin">Bundle variables are <b>deployment-time</b> values: changing <span class="mono">schema</span> needs a new deploy. Values that change per run (a date, a file name) belong in <b>job parameters</b>, which you can set with <span class="mono">bundle run --params run_date=…</span> or in the UI.</div>'));
      },
      function (el) {
        var box = h(title('<em>lookup</em> and <em>complex</em> variables', 'Left: a lookup turns a name into an id with one API call. Right: a complex variable holds a whole object, such as a cluster spec.') +
          '<div class="bd-g2"><div><div class="bd-code" id="ly"></div><div class="bd-row"><span class="bd-lab">warehouses in the workspace:</span>' + B.seg('wh', [['one', 'one match'], ['none', 'renamed'], ['two', 'two with that name']], 'one') + '<button class="btn acc" id="lgo">▶ resolve</button></div><div class="bd-term" id="lt" style="min-height:120px"></div></div>' +
          '<div><div class="bd-code" id="cy"></div><div class="bd-row"><span class="bd-lab">-t</span>' + B.seg('ct', [['dev', 'dev'], ['prod', 'prod']], 'dev') + '<label class="bd-chk"><input type="checkbox" id="cbad"> default: i3.xlarge (a single value)</label></div><div class="bd-code bd-json" id="cj"></div></div></div>');
        el.appendChild(box);
        var wh = 'one', ct = 'dev', tl = null;
        var WH = { one: [['4b9e1c7d2a3f5e60', 'Shared Serverless'], ['a1c2e3f4a5b6c7d8', 'BI Large']], none: [['4b9e1c7d2a3f5e60', 'Serverless Shared (new name)'], ['a1c2e3f4a5b6c7d8', 'BI Large']], two: [['4b9e1c7d2a3f5e60', 'Shared Serverless'], ['77d0aa31c9e2b415', 'Shared Serverless'], ['a1c2e3f4a5b6c7d8', 'BI Large']] };
        box.querySelector('#ly').innerHTML = B.yaml(['variables:', '  warehouse_id:', '    description: SQL warehouse for the report', '    lookup:', '      warehouse: Shared Serverless   # a name, not an id']);
        box.querySelector('#lgo').onclick = function () {
          if (tl) tl.stop();
          var t = box.querySelector('#lt'); t.innerHTML = '';
          var list = WH[wh], hits = list.filter(function (w) { return w[1] === 'Shared Serverless'; });
          var lines = ['$ databricks bundle validate', '# GET /api/2.0/sql/warehouses'].concat(list.map(function (w) { return (w[1] === 'Shared Serverless' ? '~  ✓ ' : '   · ') + w[0] + '  ' + w[1]; }));
          lines.push(hits.length === 1 ? '+${var.warehouse_id} = ' + hits[0][0] : hits.length ? '!Error: there are 2 instances of warehouses named \'Shared Serverless\'' : '!Error: warehouse named \'Shared Serverless\' does not exist');
          tl = B.typeInto(t, lines, 330);
        };
        function drawC() {
          var bad = box.querySelector('#cbad').checked;
          var L = ['variables:', '  cluster_spec:', '    type: complex'].concat(bad ? ['    default: i3.xlarge'] : ['    default:', '      spark_version: 16.4.x-scala2.12', '      node_type_id: i3.xlarge', '      num_workers: 1']).concat(['targets:', '  prod:', '    variables:', '      cluster_spec:', '        spark_version: 16.4.x-scala2.12', '        node_type_id: i3.2xlarge', '        num_workers: 4', 'resources:', '  jobs:', '    health_ingest:', '      job_clusters:', '        - job_cluster_key: main', '          new_cluster: ${var.cluster_spec}']);
          var cls = {}; L.forEach(function (l, i) { if (/^  prod:/.test(l) && ct === 'prod') for (var k = i; k < i + 6; k++) cls[k] = 'hl2'; if (/new_cluster/.test(l)) cls[i] = 'hl'; });
          box.querySelector('#cy').innerHTML = B.yaml(L, { cls: cls });
          var cj = box.querySelector('#cj');
          if (bad && ct === 'dev') cj.innerHTML = B.term(['!Error: variable cluster_spec is of type complex, but the value "i3.xlarge" is not a complex value']);
          else cj.innerHTML = '<div class="bd-mh">new_cluster after -t ' + ct + '</div>' + B.json(ct === 'prod' ? { spark_version: '16.4.x-scala2.12', node_type_id: 'i3.2xlarge', num_workers: 4 } : { spark_version: '16.4.x-scala2.12', node_type_id: 'i3.xlarge', num_workers: 1 });
          cj.classList.remove('bd-pop'); void cj.offsetWidth; cj.classList.add('bd-pop');
        }
        B.onSeg(box, 'wh', function (v) { wh = v; box.querySelector('#lt').innerHTML = ''; });
        B.onSeg(box, 'ct', function (v) { ct = v; drawC(); });
        box.querySelector('#cbad').onchange = drawC;
        drawC();
        el.appendChild(h('<div class="callout sk thin">Lookup works for alerts, cluster policies, clusters, dashboards, instance pools, jobs, metastores, notification destinations, pipelines, queries, service principals and warehouses. The name must match <b>exactly one</b> object.</div>'));
      },
      B.quizStep([
        { id: 'bd-var1', q: 'The target sets <span class="mono">schema: ad_stage</span>, CI exports <span class="mono">BUNDLE_VAR_schema=ad_ci</span>, and the command has <span class="mono">--var="schema=ad_pr42"</span>. Which schema is used?',
          options: ['ad_stage', 'ad_ci', 'ad_pr42', 'An error: the value is set twice'], correct: 2, why: 'The order is --var, then BUNDLE_VAR_x, then variable-overrides.json, then the target, then the default. The first one with a value wins.' },
        { id: 'bd-var2', q: 'A variable has no default and the chosen target does not set it. What happens on <span class="mono">bundle deploy</span>?',
          options: ['It becomes an empty string', 'The CLI asks for it interactively', 'Validation fails: no value assigned to the required variable', 'The literal text ${var.x} is deployed'], correct: 2,
          why: 'A variable without a value is an error. Give it a default, set it in the target, or pass it with --var or BUNDLE_VAR_x.' },
        { id: 'bd-var3', q: 'You want each run to process yesterday\'s date. Where does the date belong?', options: ['A bundle variable with a default', 'A job parameter such as {{job.start_time.iso_date}}', 'A target override', 'A complex variable'], correct: 1,
          why: 'Bundle variables are fixed when you deploy. A job parameter is resolved at every run.' }
      ])
    ]
  });
})();
