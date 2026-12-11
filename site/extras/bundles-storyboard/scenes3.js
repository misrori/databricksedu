/* Bundles storyboard: frames 7-9. templates (bundle init → the generated tree; a custom template rendered live),
   cicd (GitHub Actions: PR, main, release; OAuth M2M vs workload identity federation; the workflow file), recap. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, list = S.list, esc = S.esc, B = window.BD, SC = window.BD_SCENES;

  // ═══════════════════════════════════════════════════════════════ 7 · templates
  var TPL = {
    'default-python': { d: 'a job, a Lakeflow pipeline and a Python package, with tests', q: [['project_name', 'Unique name for this project', 'health_etl'], ['include_job', 'Include a job that runs a notebook', 'yes'], ['include_pipeline', 'Include an ETL pipeline', 'yes'], ['include_python', 'Include a sample Python package', 'yes'], ['serverless', 'Use serverless compute', 'yes'], ['default_catalog', 'Default catalog for dev and prod', 'dbacademy'], ['personal_schemas', 'Use a personal schema for each user in dev', 'yes']] },
    'default-sql': { d: 'SQL files run on a SQL warehouse by a job', q: [['project_name', 'Unique name for this project', 'health_sql'], ['http_path', 'HTTP path of a SQL warehouse', '/sql/1.0/warehouses/4b9e1c7d2a3f5e60'], ['default_catalog', 'Default catalog', 'dbacademy'], ['personal_schemas', 'Use a personal schema for each user in dev', 'yes']] },
    'dbt-sql': { d: 'a dbt project and a job with a dbt task', q: [['project_name', 'Unique name for this project', 'health_dbt'], ['http_path', 'HTTP path of a SQL warehouse', '/sql/1.0/warehouses/4b9e1c7d2a3f5e60'], ['default_catalog', 'Default catalog', 'dbacademy'], ['personal_schemas', 'Use a personal schema for each user in dev', 'yes']] },
    'default-minimal': { d: 'only databricks.yml and the folders, no sample code', q: [['project_name', 'Unique name for this project', 'health_min'], ['default_catalog', 'Default catalog', 'dbacademy']] },
    'pydabs': { d: 'like default-python, but resources are defined in Python', q: [['project_name', 'Unique name for this project', 'health_py'], ['include_job', 'Include a job', 'yes'], ['include_pipeline', 'Include an ETL pipeline', 'yes']] }
  };
  function treeFor(t, a) {
    var n = a.project_name || 'my_project', F = [['📄', 'databricks.yml', 'the bundle: name, include, variables, targets dev and prod'], ['📄', 'README.md', 'how to deploy and run it'], ['📄', '.gitignore', 'keeps .databricks/, .venv and builds out of Git']];
    var y = function (k) { return a[k] !== 'no'; };
    if (t === 'default-python' || t === 'pydabs') {
      F.push(['📄', 'pyproject.toml', 'Python project, dev dependencies (pytest, databricks-connect), uv']);
      F.push(['📁', '.vscode/', 'settings for the Databricks extension']);
      if (t === 'pydabs') F.push(['🐍', 'resources/__init__.py', 'load_resources(): jobs and pipelines as Python objects']);
      if (y('include_job')) F.push(t === 'pydabs' ? ['🐍', 'resources/sample_job.py', 'the job, in Python'] : ['📄', 'resources/sample_job.job.yml', 'a job: notebook task' + (y('include_pipeline') ? ', then the pipeline' : '') + (y('include_python') ? ', then a Python wheel task' : '')]);
      if (y('include_pipeline')) F.push(t === 'pydabs' ? ['🐍', 'resources/' + n + '_etl.py', 'the pipeline, in Python'] : ['📄', 'resources/' + n + '_etl.pipeline.yml', 'a Lakeflow pipeline, serverless' ]);
      if (y('include_job')) F.push(['📓', 'src/sample_notebook.ipynb', 'the notebook the job runs']);
      if (y('include_pipeline')) F.push(['📁', 'src/' + n + '_etl/transformations/', 'the pipeline\'s tables, one file each']);
      if (y('include_python') && t === 'default-python') F.push(['🐍', 'src/' + n + '/main.py', 'package code, built into a wheel']);
      F.push(['🧪', 'tests/', 'pytest tests (conftest.py gives them a Spark session)'], ['📁', 'fixtures/', 'small test data files']);
    } else if (t === 'default-sql') {
      F.push(['📄', 'resources/' + n + '_sql.job.yml', 'a job with SQL tasks on the warehouse'], ['🗒', 'src/orders_raw.sql', 'a SQL file the job runs'], ['🗒', 'src/orders_daily.sql', 'a second step'], ['🔍', 'scratch/exploration.ipynb', 'a place to try things, not deployed as a task']);
    } else if (t === 'dbt-sql') {
      F.push(['📄', 'dbt_project.yml', 'the dbt project'], ['📄', 'profile_template.yml', 'dbt connection profiles'], ['📄', 'resources/' + n + '.job.yml', 'a job with a dbt task'], ['📁', 'src/models/', 'dbt models']);
    } else {
      F.push(['📁', 'resources/', 'empty: add your jobs and pipelines here'], ['📁', 'src/', 'empty']);
    }
    return F;
  }
  function genYml(t, a) {
    var n = a.project_name || 'my_project', ps = a.personal_schemas !== 'no';
    return ['bundle:', '  name: ' + n, '', 'include:', '  - resources/*.yml', '  - resources/*/*.yml', '', 'variables:', '  catalog:', '    description: The catalog to use', '  schema:', '    description: The schema to use', '',
      'targets:', '  dev:', '    mode: development', '    default: true', '    workspace:', '      host: https://dbc-1234abcd-5678.cloud.databricks.com', '    variables:', '      catalog: ' + (a.default_catalog || 'main'), '      schema: ' + (ps ? '${workspace.current_user.short_name}' : 'dev'),
      '  prod:', '    mode: production', '    workspace:', '      host: https://dbc-1234abcd-5678.cloud.databricks.com', '      root_path: /Workspace/Users/anna@clinic.example/.bundle/${bundle.name}/${bundle.target}', '    variables:', '      catalog: ' + (a.default_catalog || 'main'), '      schema: prod', '    permissions:', '      - user_name: anna@clinic.example', '        level: CAN_MANAGE'];
  }
  SC.push({
    id: 'templates', icon: '🌱', title: 'bundle init and templates', sub: 'Pick a template, answer its questions, and watch the project grow file by file. Then write your own template and see the Go template render live as you type.',
    thumb: '<div class="bd-th col"><span class="j">$ databricks bundle init</span><span>📁 resources/ 📁 src/ 🧪 tests/</span></div>',
    steps: [
      function (el) {
        var box = h(title('<em>bundle init</em>, question by question', 'A template is a folder of files with blanks, plus a list of questions. Your answers fill the blanks and decide which files exist.') +
          '<div class="bd-row">' + B.seg('t', Object.keys(TPL).map(function (k) { return [k, k]; }), 'default-python') + '</div><div class="bd-small" id="td"></div>' +
          '<div class="bd-g2"><div><div class="bd-term bd-mid" id="tt"></div><div class="bd-ask" id="ta"></div></div><div><div class="bd-mh" id="th">project tree</div><div class="bd-tree bd-mid" id="tr"></div></div></div>' +
          '<div id="ty"></div>');
        el.appendChild(box);
        var t = 'default-python', i = 0, ans = {}, tl = null;
        function start() {
          if (tl) tl.stop();
          i = 0; ans = {};
          box.querySelector('#td').innerHTML = '<b>' + t + '</b>: ' + TPL[t].d;
          box.querySelector('#tt').innerHTML = B.term(['$ databricks bundle init ' + t]);
          box.querySelector('#tr').innerHTML = '<span class="bd-small">empty folder</span>'; box.querySelector('#ty').innerHTML = '';
          ask();
        }
        function ask() {
          var q = TPL[t].q[i], a = box.querySelector('#ta');
          if (!q) { a.innerHTML = ''; grow(); return; }
          var yn = /^(yes|no)$/.test(q[2]);
          a.innerHTML = '<div class="bd-q bd-in"><b>' + q[1] + '</b> <small class="mono">(' + q[0] + ')</small><div class="bd-row">' + (yn ? '<button class="btn" data-a="yes">yes</button><button class="btn" data-a="no">no</button>' : '<input class="bd-txt" id="tin" value="' + esc(q[2]) + '"><button class="btn acc" data-a="__in">↵ enter</button>') + '</div></div>';
          a.querySelectorAll('[data-a]').forEach(function (b) {
            b.onclick = function () {
              var v = b.dataset.a === '__in' ? (a.querySelector('#tin').value.trim() || q[2]) : b.dataset.a;
              if (q[0] === 'project_name') v = v.replace(/[^\w]/g, '_');
              ans[q[0]] = v;
              box.querySelector('#tt').insertAdjacentHTML('beforeend', B.term([q[1] + ': ' + v]));
              i++; ask();
            };
          });
          var inp = a.querySelector('#tin'); if (inp) inp.onkeydown = function (e) { if (e.key === 'Enter') a.querySelector('[data-a="__in"]').click(); };
        }
        function grow() {
          var F = treeFor(t, ans), tr = box.querySelector('#tr'), n = ans.project_name;
          tr.innerHTML = '<div class="bd-tn h">📁 ' + esc(n) + '/</div>';
          box.querySelector('#tt').insertAdjacentHTML('beforeend', B.term(['', '+✨ Your new project has been created in the \'' + n + '\' directory!']));
          var fr = F.map(function (f) { return [260, function () { tr.insertAdjacentHTML('beforeend', '<div class="bd-tn i1 bd-grow"><span>' + f[0] + ' ' + esc(f[1]) + '</span><small>' + f[2] + '</small></div>'); tr.scrollTop = 1e6; }]; });
          fr.push([400, function () {
            box.querySelector('#ty').innerHTML = '<div class="bd-mh">the generated databricks.yml (shortened)</div><div class="bd-code bd-in">' + B.yaml(genYml(t, ans), { cls: { 21: 'hl' } }) + '</div>' +
              '<div class="callout sk thin">Look at line 22: with personal schemas, every developer writes to a schema named after them in dev. Next steps: <span class="mono">cd ' + esc(n) + ' &amp;&amp; databricks bundle deploy -t dev</span>. The exact questions and files change between CLI versions; the idea does not.</div>';
          }]);
          tl = B.timeline(box, fr);
        }
        B.onSeg(box, 't', function (v) { t = v; start(); });
        start();
      },
      function (el) {
        var SCHEMA = ['{', '  "welcome_message": "Clinic data team bundle template",', '  "properties": {', '    "project_name": {', '      "type": "string",', '      "description": "Project name",', '      "default": "clinic_project",', '      "pattern": "^[a-z_]+$",', '      "order": 1', '    },', '    "include_pipeline": {', '      "type": "string",', '      "enum": ["yes", "no"],', '      "description": "Add a Lakeflow pipeline?",', '      "default": "yes",', '      "order": 2', '    },', '    "catalog": {', '      "type": "string",', '      "default": "dbacademy",', '      "order": 3', '    }', '  },', '  "success_message": "Done: cd {{.project_name}}"', '}'];
        var TMPL = ['bundle:', '  name: {{.project_name}}', '', 'include:', '  - resources/*.yml', '', 'variables:', '  catalog:', '    default: {{.catalog}}', '', 'targets:', '  dev:', '    mode: development', '    default: true', '    workspace:', '      host: {{workspace_host}}', '  prod:', '    mode: production', '    workspace:', '      root_path: /Workspace/Shared/.bundle/${bundle.name}/prod', '    run_as:', '      service_principal_name: 6f1c2b0e-1d1a-4c55-9b0e-3f6a3c1d2e7f', '{{if eq .include_pipeline "yes"}}', '# the pipeline is in resources/{{.project_name}}.pipeline.yml', '{{end}}'];
        var box = h(title('Your own <em>template</em>', 'A custom template is a schema of questions plus a template/ folder of Go templates. Type answers on the left; watch databricks.yml and the tree render.') +
          '<div class="bd-g3"><div><div class="bd-tabs"><button class="on">databricks_template_schema.json</button></div><div class="bd-code bd-mid bd-json">' + SCHEMA.map(function (l) { return '<div class="bd-l">' + esc(l).replace(/(&quot;|")([\w_]+)("):/g, '<span class="bd-key">"$2"</span>:') + '</div>'; }).join('') + '</div>' +
          '<div class="bd-form"><label>project_name <input class="bd-txt" id="cp" value="clinic_visits"></label><label>include_pipeline <select id="ci"><option>yes</option><option>no</option></select></label><label>catalog <input class="bd-txt" id="cc" value="dbacademy"></label></div><div class="bd-small" id="cerr"></div></div>' +
          '<div><div class="bd-tabs"><button class="on">template/{{.project_name}}/databricks.yml.tmpl</button></div><div class="bd-code bd-mid" id="ct"></div></div>' +
          '<div><div class="bd-mh">output</div><div class="bd-tree" id="cout"></div><div class="bd-code bd-mid" id="cr"></div></div></div>' +
          '<div class="callout sk thin">Use it with <span class="mono">databricks bundle init ./clinic-template</span> or straight from Git: <span class="mono">databricks bundle init https://github.com/clinic/dab-templates --template-dir bundles/etl</span>. A file can drop itself with <span class="mono">{{skip "…"}}</span>; helpers such as <span class="mono">{{workspace_host}}</span>, <span class="mono">{{user_name}}</span> and <span class="mono">{{short_name}}</span> come from the CLI.</div>');
        el.appendChild(box);
        function render(a) {
          var out = [], on = true;
          TMPL.forEach(function (l) {
            var m = /^\{\{if eq \.(\w+) "(\w+)"\}\}$/.exec(l);
            if (m) { on = a[m[1]] === m[2]; return; }
            if (l === '{{end}}') { on = true; return; }
            if (!on) return;
            out.push(l.replace(/\{\{\.(\w+)\}\}/g, function (x, k) { return '\u0001' + a[k] + '\u0002'; }).replace('{{workspace_host}}', '\u0001https://dbc-1234abcd-5678.cloud.databricks.com\u0002'));
          });
          return out;
        }
        function draw() {
          var a = { project_name: box.querySelector('#cp').value.trim(), include_pipeline: box.querySelector('#ci').value, catalog: box.querySelector('#cc').value.trim() || 'dbacademy' };
          var bad = !/^[a-z_]+$/.test(a.project_name);
          box.querySelector('#cerr').innerHTML = bad ? '<span class="bd-bad">✗ project_name must match ^[a-z_]+$ — bundle init would ask again.</span>' : '';
          if (bad) a.project_name = 'clinic_project';
          box.querySelector('#ct').innerHTML = TMPL.map(function (l) { return '<div class="bd-l">' + (/^\{\{(if|end)/.test(l) ? '<span class="bd-tpl">' + esc(l) + '</span>' : B.yamlLine(l)) + '</div>'; }).join('');
          box.querySelector('#cr').innerHTML = render(a).map(function (l) { return '<div class="bd-l">' + B.yamlLine(l).replace(/\u0001([^\u0002]*)\u0002/g, '<span class="bd-fill">$1</span>') + '</div>'; }).join('');
          box.querySelector('#cout').innerHTML = '<div class="bd-tn h">📁 ' + esc(a.project_name) + '/</div><div class="bd-tn i1">📄 databricks.yml</div>' + (a.include_pipeline === 'yes' ? '<div class="bd-tn i1 bd-grow">📄 resources/' + esc(a.project_name) + '.pipeline.yml</div><div class="bd-tn i1 bd-grow">📁 src/transformations/</div>' : '<div class="bd-tn i1 off">resources/…pipeline.yml <small>{{skip}}: not generated</small></div>') + '<div class="bd-tn i1">📄 README.md</div>';
        }
        ['#cp', '#ci', '#cc'].forEach(function (s) { box.querySelector(s).addEventListener('input', draw); box.querySelector(s).addEventListener('change', draw); });
        draw();
      },
      B.quizStep([
        { id: 'bd-tpl1', q: 'Your platform team wants every new project to start with the same targets, run_as service principal and folder layout. What do they build?',
          options: ['A shared databricks.yml that everyone copies by hand', 'A custom bundle template (databricks_template_schema.json + template/ folder) used with bundle init', 'A Terraform module', 'A notebook that writes files'], correct: 1,
          why: 'A custom template asks the project-specific questions and renders the same structure every time, from a local folder or a Git URL.' },
        { id: 'bd-tpl2', q: 'Which default template gives you a job, a Lakeflow pipeline, a Python package and pytest tests?', options: ['default-minimal', 'default-sql', 'default-python', 'dbt-sql'], correct: 2,
          why: 'default-python is the full starter. default-minimal is empty, default-sql runs SQL files on a warehouse, dbt-sql wraps a dbt project.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 8 · cicd
  var LANES = {
    pr: ['🔀 pull_request → main', 'clinic-cicd-stage', [['checkout', 'actions/checkout'], ['python', 'setup Python + uv sync'], ['unit', 'pytest tests/unit'], ['cli', 'databricks/setup-cli'], ['validate', 'bundle validate -t stage']]],
    main: ['⬆ push to main', 'clinic-cicd-stage', [['checkout', 'actions/checkout'], ['cli', 'databricks/setup-cli'], ['deploy', 'bundle deploy -t stage'], ['smoke', 'bundle run -t stage health_ingest'], ['check', 'pytest tests/integration']]],
    rel: ['🏷 release v1.4.0', 'clinic-cicd-prod', [['checkout', 'checkout the tag'], ['cli', 'databricks/setup-cli'], ['gate', 'environment: production (reviewer approves)'], ['validate', 'bundle validate -t prod'], ['deploy', 'bundle deploy -t prod']]]
  };
  SC.push({
    id: 'cicd', icon: '🏭', title: 'CI/CD with GitHub Actions', sub: 'Open a pull request, merge it, publish a release. Watch each workflow run its steps, see a failing test stop the line, and compare OAuth M2M secrets with workload identity federation for the production service principal.',
    thumb: '<div class="bd-th"><span class="k">PR</span><i>→</i><span class="j">main → stage</span><i>→</i><span>🏷 prod</span></div>',
    steps: [
      function (el) {
        var box = h(title('Three triggers, <em>three workflows</em>', 'Each event runs one workflow. A red step stops its workflow, and the next event is blocked until the line is green again.') +
          '<div class="bd-row"><span class="bd-lab">break:</span><label class="bd-chk"><input type="checkbox" id="bu"> a unit test</label><label class="bd-chk"><input type="checkbox" id="by"> a typo in databricks.yml</label><label class="bd-chk"><input type="checkbox" id="bs"> the stage smoke run</label></div>' +
          '<div class="bd-row"><button class="btn acc" data-ev="pr">🔀 open PR #42</button><button class="btn" data-ev="main" disabled>⬆ merge to main</button><button class="btn" data-ev="rel" disabled>🏷 publish release v1.4.0</button><button class="btn" id="crs">↺ start again</button></div>' +
          '<div id="cl"></div><div class="bd-envs" id="ce"></div><div class="bd-term" id="ct" style="height:130px"></div><div class="verdict" id="cv">Open the pull request.</div>');
        el.appendChild(box);
        var st, busy = false, env;
        function reset() { st = { pr: {}, main: {}, rel: {} }; env = { stage: 'v1.3.0', prod: 'v1.3.0' }; busy = false; box.querySelector('#ct').innerHTML = ''; gate('pr'); draw(); box.querySelector('#cv').className = 'verdict'; box.querySelector('#cv').innerHTML = 'Open the pull request.'; }
        function gate(next) { box.querySelectorAll('[data-ev]').forEach(function (b) { b.disabled = b.dataset.ev !== next; }); }
        function draw() {
          box.querySelector('#cl').innerHTML = Object.keys(LANES).map(function (k) {
            var L = LANES[k];
            return '<div class="bd-lane"><div class="bd-lh"><b>' + L[0] + '</b><small>auth: ' + L[1] + '</small></div><div class="bd-steps">' + L[2].map(function (s, i) {
              var c = st[k][s[0]] || '';
              return (i ? '<span class="bd-sep">›</span>' : '') + '<div class="bd-step ' + c + '"><b>' + s[0] + '</b><small>' + s[1] + '</small><em>' + ({ run: '⏳', ok: '✓', bad: '✗', skip: 'skipped', wait: '⏸ waiting' }[c] || '') + '</em></div>';
            }).join('') + '</div></div>';
          }).join('');
          box.querySelector('#ce').innerHTML = ['stage', 'prod'].map(function (e) { return '<div class="bd-env" id="env-' + e + '"><b>' + (e === 'stage' ? '🧪 stage' : '🏭 prod') + '</b><span>' + env[e] + '</span><small>schema ad_' + e + '</small></div>'; }).join('');
        }
        function log(l) { var t = box.querySelector('#ct'); t.insertAdjacentHTML('beforeend', B.term(l)); t.scrollTop = 1e6; }
        function fails(k, s) {
          var u = box.querySelector('#bu').checked, y = box.querySelector('#by').checked, sm = box.querySelector('#bs').checked;
          if (k === 'pr' && s === 'unit' && u) return ['!FAILED tests/unit/test_cleaning.py::test_age_is_non_negative', '!1 failed, 17 passed in 4.21s'];
          if (k === 'pr' && s === 'validate' && y) return ['!Error: unknown field: depend_on', '!Error: reference does not exist: ${var.shcema}'];
          if (k === 'main' && s === 'smoke' && sm) return ['!"health_ingest" TERMINATED FAILED: task silver: expectation valid_visit_date failed for 312 rows'];
          return null;
        }
        var CMDS = { checkout: '$ git checkout', python: '$ uv sync --dev', unit: '$ pytest tests/unit -q', cli: '# databricks CLI installed', validate: null, deploy: null, smoke: '$ databricks bundle run -t stage health_ingest', check: '$ pytest tests/integration -q', gate: '# waiting for a required reviewer of the production environment' };
        function run(k) {
          if (busy) return; busy = true; gate('');
          var steps = LANES[k][2], i = 0;
          log(['#── ' + LANES[k][0] + ' ──']);
          (function next() {
            if (!B.alive(box)) return;
            if (i >= steps.length) { busy = false; done(k, true); return; }
            var s = steps[i][0];
            if (s === 'gate') {
              st[k][s] = 'wait'; draw(); log([CMDS.gate]);
              box.querySelector('#cv').className = 'verdict'; box.querySelector('#cv').innerHTML = '🧑‍⚖️ The <b>production</b> environment has a required reviewer. <button class="btn acc" id="capp">approve deployment</button>';
              box.querySelector('#capp').onclick = function () { st[k][s] = 'ok'; draw(); log(['+approved by lead@clinic.example']); i++; box.querySelector('#cv').innerHTML = ''; next(); };
              return;
            }
            st[k][s] = 'run'; draw();
            setTimeout(function () {
              if (!B.alive(box)) return;
              var f = fails(k, s), cmd = CMDS[s] || ('$ ' + steps[i][1].replace('bundle', 'databricks bundle'));
              log([cmd]);
              if (f) {
                log(f); st[k][s] = 'bad'; for (var j = i + 1; j < steps.length; j++) st[k][steps[j][0]] = 'skip'; draw(); busy = false; done(k, false, s); return;
              }
              if (s === 'deploy') { var e = k === 'rel' ? 'prod' : 'stage'; env[e] = k === 'rel' ? 'v1.4.0' : 'main@9c1e2f7'; log(['+Deployment complete!']); draw(); var n = box.querySelector('#env-' + e); if (n) n.classList.add('bd-flash'); }
              else if (s === 'unit') log(['+18 passed in 4.02s']); else if (s === 'validate') log(['+Validation OK!']); else if (s === 'smoke') log(['+"health_ingest" TERMINATED SUCCESS']); else if (s === 'check') log(['+6 passed']);
              st[k][s] = 'ok'; draw(); i++; next();
            }, 700);
          })();
        }
        function done(k, ok, s) {
          var v = box.querySelector('#cv');
          if (!ok) {
            v.className = 'verdict bad';
            v.innerHTML = k === 'pr' ? '✗ The required check failed, so branch protection keeps <b>merge</b> disabled. Fix it on the branch (untick the break), push, and the PR runs again.' : '✗ Stage is red. Nobody publishes a release from a red main: fix forward with a new PR. Prod still runs v1.3.0.';
            gate(k === 'pr' ? 'pr' : 'main');
            if (k === 'main') { box.querySelector('[data-ev="main"]').disabled = false; }
            return;
          }
          v.className = 'verdict good';
          if (k === 'pr') { v.innerHTML = '✓ Tests and validate are green. Merge it.'; gate('main'); }
          else if (k === 'main') { v.innerHTML = '✓ Stage runs the new code and the smoke run passed. Publish a release when you are ready.'; gate('rel'); }
          else { v.innerHTML = '🚀 v1.4.0 is in prod, deployed by the <b>clinic-cicd-prod</b> service principal, not by a person. Rolling back = re-run the release workflow for v1.3.0.'; gate(''); }
        }
        box.querySelectorAll('[data-ev]').forEach(function (b) { b.onclick = function () { var k = b.dataset.ev; st[k] = {}; if (k === 'main') st.rel = {}; run(k); }; });
        box.querySelector('#crs').onclick = reset;
        reset();
      },
      function (el) {
        var FLOW = {
          m2m: [['run', 'gh', 'read secrets DATABRICKS_CLIENT_ID and DATABRICKS_CLIENT_SECRET'], ['run', 'tok', 'POST /oidc/v1/token  grant_type=client_credentials (id + secret)'], ['tok', 'run', 'access token, valid ~1 hour'], ['run', 'api', 'Authorization: Bearer … → bundle deploy -t prod'], ['api', 'run', '200 OK, Deployment complete!']],
          wif: [['run', 'gh', 'request an OIDC token (permissions: id-token: write)'], ['gh', 'run', 'signed JWT · iss token.actions.githubusercontent.com · sub repo:clinic/health-etl:environment:production'], ['run', 'tok', 'POST /oidc/v1/token  grant_type=token-exchange (the GitHub JWT)'], ['tok', 'tok', 'federation policy of the service principal: issuer ✓ subject ✓ audience ✓'], ['tok', 'run', 'access token, valid ~1 hour'], ['run', 'api', 'Authorization: Bearer … → bundle deploy -t prod'], ['api', 'run', '200 OK, Deployment complete!']]
        };
        var YML = {
          m2m: ['deploy-prod:', '  runs-on: ubuntu-latest', '  environment: production', '  env:', '    DATABRICKS_HOST: ${{ vars.DATABRICKS_HOST }}', '    DATABRICKS_CLIENT_ID: ${{ secrets.DATABRICKS_CLIENT_ID }}', '    DATABRICKS_CLIENT_SECRET: ${{ secrets.DATABRICKS_CLIENT_SECRET }}', '  steps:', '    - uses: actions/checkout@v4', '    - uses: databricks/setup-cli@main', '    - run: databricks bundle deploy -t prod'],
          wif: ['deploy-prod:', '  runs-on: ubuntu-latest', '  environment: production', '  permissions:', '    id-token: write', '    contents: read', '  env:', '    DATABRICKS_AUTH_TYPE: github-oidc', '    DATABRICKS_HOST: ${{ vars.DATABRICKS_HOST }}', '    DATABRICKS_CLIENT_ID: ${{ vars.DATABRICKS_CLIENT_ID }}', '  steps:', '    - uses: actions/checkout@v4', '    - uses: databricks/setup-cli@main', '    - run: databricks bundle deploy -t prod']
        };
        var COLS = [['run', '🏃 GitHub runner'], ['gh', '🐙 GitHub (secrets / OIDC)'], ['tok', '🔑 Databricks token endpoint'], ['api', '☁️ workspace API']];
        var box = h(title('How CI <em>signs in</em> as the service principal', 'Both end with a short-lived OAuth token. The difference: with federation there is no long-lived secret to store, leak or rotate.') +
          '<div class="bd-row">' + B.seg('a', [['m2m', 'OAuth M2M (client secret)'], ['wif', 'workload identity federation (GitHub OIDC)']], 'wif') + '<label class="bd-chk"><input type="checkbox" id="wbad"> run it from a branch without the production environment</label><button class="btn acc" id="wgo">▶ sign in</button></div>' +
          '<div class="bd-g2"><div><div class="bd-seq" id="wq"></div></div><div><div class="bd-tabs"><button class="on">.github/workflows/release.yml</button></div><div class="bd-code" id="wy"></div></div></div><div class="verdict" id="wv"></div>');
        el.appendChild(box);
        var a = 'wif', tl = null;
        function head() { return '<div class="bd-seqh">' + COLS.map(function (c) { return '<span>' + c[1] + '</span>'; }).join('') + '</div>'; }
        function row(m, bad) {
          var ci = function (k) { return COLS.map(function (c) { return c[0]; }).indexOf(k); }, a1 = ci(m[0]), b1 = ci(m[1]), lo = Math.min(a1, b1), hi = Math.max(a1, b1);
          var self = a1 === b1;
          return '<div class="bd-msg bd-in' + (bad ? ' bad' : '') + '"><div class="bd-arr ' + (b1 < a1 ? 'l' : self ? 's' : 'r') + '" style="grid-column:' + (lo + 1) + ' / span ' + (self ? 1 : hi - lo + 1) + '"><span>' + esc(m[2]) + '</span></div></div>';
        }
        function draw() {
          if (tl) tl.stop();
          box.querySelector('#wq').innerHTML = head();
          box.querySelector('#wy').innerHTML = B.yaml(YML[a], { cls: a === 'wif' ? { 3: 'hl', 4: 'hl', 7: 'hl' } : { 5: 'hl', 6: 'hl' } });
          box.querySelector('#wv').className = 'verdict'; box.querySelector('#wv').innerHTML = '';
        }
        box.querySelector('#wgo').onclick = function () {
          draw();
          var q = box.querySelector('#wq'), bad = box.querySelector('#wbad').checked, F = FLOW[a].slice(), fr = [];
          if (bad && a === 'wif') { F = F.slice(0, 3).concat([['tok', 'tok', 'federation policy: subject repo:clinic/health-etl:ref:refs/heads/feature-x ✗ does not match'], ['tok', 'run', '401: token exchange rejected']]); F[1] = ['gh', 'run', 'signed JWT · sub repo:clinic/health-etl:ref:refs/heads/feature-x']; }
          F.forEach(function (m, i) { fr.push([650, function () { q.insertAdjacentHTML('beforeend', row(m, bad && a === 'wif' && i >= 3)); }]); });
          fr.push([300, function () {
            var v = box.querySelector('#wv');
            if (a === 'wif' && bad) { v.className = 'verdict good'; v.innerHTML = '✓ Rejected, as it should be. The federation policy trusts only tokens whose subject is the <b>production environment</b> of this repository, so a feature branch cannot deploy to prod, and there is no secret it could steal.'; }
            else if (a === 'm2m' && bad) { v.className = 'verdict bad'; v.innerHTML = '⚠️ With a secret, the token endpoint cannot tell where the request comes from. Protection depends on GitHub: keep the secret as an <b>environment</b> secret of production (not a repository secret), so other branches cannot read it. Rotate it regularly.'; }
            else { v.className = 'verdict good'; v.innerHTML = a === 'wif' ? '✓ No secret stored anywhere. GitHub vouches for the workflow, Databricks checks the policy and hands out a 1-hour token.' : '✓ Works. The client secret is long-lived: store it as an environment secret, rotate it, and revoke it if it leaks.'; }
          }]);
          tl = B.timeline(box, fr);
        };
        B.onSeg(box, 'a', function (v) { a = v; draw(); });
        draw();
      },
      function (el) {
        var W = ['name: health_etl CI/CD', 'on:', '  pull_request:', '    branches: [main]', '  push:', '    branches: [main]', '  release:', '    types: [published]', '', 'jobs:', '  test:', '    runs-on: ubuntu-latest', '    steps:', '      - uses: actions/checkout@v4', '      - uses: astral-sh/setup-uv@v6', '      - run: uv sync --dev && uv run pytest tests/unit', '      - uses: databricks/setup-cli@main', '      - run: databricks bundle validate -t stage', '', '  deploy-stage:', '    needs: test', "    if: github.event_name == 'push'", '    environment: stage', '    steps:', '      - uses: actions/checkout@v4', '      - uses: databricks/setup-cli@main', '      - run: databricks bundle deploy -t stage', '      - run: databricks bundle run -t stage health_ingest', '', '  deploy-prod:', '    needs: test', "    if: github.event_name == 'release'", '    environment: production', '    steps:', '      - uses: actions/checkout@v4', '      - uses: databricks/setup-cli@main', '      - run: databricks bundle deploy -t prod'];
        var EX = [[[1, 7], 'Three events start the same workflow file: a pull request into main, a push to main (a merge), and a published release.'],
          [[10, 17], '<b>test</b> runs on every event: unit tests without a workspace, then <span class="mono">bundle validate</span> catches YAML mistakes and unresolved references before anyone deploys.'],
          [[19, 21], '<span class="mono">needs: test</span> means a red test stops the line. <span class="mono">if:</span> limits the job to merges into main.'],
          [[22, 22], 'A GitHub <b>environment</b> holds the stage host and the stage service principal\'s settings. Environments can have protection rules.'],
          [[26, 27], 'Deploy stage, then a <b>smoke run</b>: run the job once on stage data and fail the workflow if the run fails. <span class="mono">bundle run</span> waits for the run to finish.'],
          [[29, 31], 'Prod deploys only for a release. The same commit that passed stage is deployed: the tag points to it.'],
          [[32, 32], '<span class="mono">environment: production</span>: required reviewers, branch rules and the prod credentials (or the federation subject) live here.'],
          [[36, 36], 'The prod target has <span class="mono">mode: production</span> and <span class="mono">run_as</span> a service principal, so the jobs never run as the person who merged.']];
        var box = h(title('Read the <em>workflow</em>', 'One file, three jobs. Click a line.') + '<div class="bd-g2"><div class="bd-code bd-click bd-tall" id="fy"></div><div class="bd-card" id="fe">Click a line on the left.</div></div>');
        el.appendChild(box);
        function draw(sel) {
          var cls = {}, ex = null;
          if (sel !== undefined) EX.forEach(function (e) { if (sel >= e[0][0] && sel <= e[0][1]) { ex = e; for (var k = e[0][0]; k <= e[0][1]; k++) cls[k] = 'hl2'; } });
          box.querySelector('#fy').innerHTML = B.yaml(W, { cls: cls });
          box.querySelectorAll('#fy .bd-l').forEach(function (l) { l.onclick = function () { draw(+l.dataset.n); }; });
          if (ex) { var c = box.querySelector('#fe'); c.innerHTML = ex[1]; c.classList.remove('bd-pop'); void c.offsetWidth; c.classList.add('bd-pop'); }
          else if (sel !== undefined) box.querySelector('#fe').innerHTML = 'Plain GitHub Actions boilerplate: check out the code and install the Databricks CLI.';
        }
        draw();
      },
      B.quizStep([
        { id: 'bd-ci1', q: 'Which check belongs in the pull request workflow, before anything is deployed?', options: ['bundle deploy -t prod', 'Unit tests and bundle validate', 'bundle destroy -t stage', 'A full production run'], correct: 1,
          why: 'A PR should be fast and safe: unit tests and validate catch most mistakes without changing any environment.' },
        { id: 'bd-ci2', q: 'Why is workload identity federation preferred over an OAuth client secret for the deploy job?', options: ['It is faster', 'There is no long-lived secret to store or leak; Databricks trusts a short-lived GitHub token that matches a policy', 'It skips the run_as check', 'It works without a service principal'], correct: 1,
          why: 'With federation, GitHub issues a signed token per run and Databricks exchanges it for an OAuth token if the issuer and subject match the service principal\'s federation policy.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 9 · recap
  var MAP = [
    ['anatomy', '🧬', 'One bundle = databricks.yml + included files, merged into one configuration.'],
    ['resources', '🧩', 'Resources are API payloads in YAML. References like ${resources.pipelines.x.id} order the creation.'],
    ['variables', '🎚️', '--var > BUNDLE_VAR_x > overrides file > target > default. Deploy-time only.'],
    ['targets', '🎯', 'Target overrides merge key by key; tasks by task_key, job clusters by job_cluster_key.'],
    ['modes', '🚦', 'development: prefix, paused, own copy. production: checks, no surprises.'],
    ['deploy', '🚀', 'The state maps keys to ids. Rename a key = delete + create.'],
    ['templates', '🌱', 'bundle init asks questions and renders a template; build your own for the team.'],
    ['cicd', '🏭', 'PR: test + validate. main: stage + smoke run. Release: prod as a service principal.']
  ];
  SC.push({
    id: 'recap', icon: '🧭', title: 'Recap and cheat sheet', sub: 'The eight ideas on one page (click one to jump back), the commands you need, and a last check.',
    thumb: '<div class="bd-th col"><span class="k">validate · deploy · run</span><span class="j">summary · destroy · generate · bind</span></div>',
    steps: [
      function (el, api) {
        var box = h(title('Eight ideas', 'Click a card to open its frame again.') + '<div class="bd-map">' + MAP.map(function (m, i) { return '<button class="bd-mc bd-in" style="animation-delay:' + (i * 90) + 'ms" data-s="' + m[0] + '"><b>' + m[1] + ' ' + m[0] + '</b><span>' + m[2] + '</span></button>'; }).join('') + '</div>');
        el.appendChild(box);
        box.querySelectorAll('[data-s]').forEach(function (b) { b.onclick = function () { api.openScene(b.dataset.s); }; });
      },
      function (el) {
        var C = [
          ['databricks bundle init [template]', 'start a project from a template'], ['databricks bundle validate -t <t> [-o json]', 'check and print the resolved configuration'],
          ['databricks bundle deploy -t <t> [--var="k=v"]', 'upload files, create/update/delete resources'], ['databricks bundle run -t <t> <key> [--params k=v]', 'run a job or a pipeline update and wait'],
          ['databricks bundle summary -t <t>', 'what is deployed, with URLs'], ['databricks bundle destroy -t <t> [--auto-approve]', 'delete the resources and the deployment folder'],
          ['databricks bundle generate job --existing-job-id <id>', 'YAML + source files from an existing job'], ['databricks bundle deployment bind <key> <id> -t <t>', 'let the bundle manage an existing resource'],
          ['export BUNDLE_VAR_<name>=…', 'set a variable from the environment (CI)'], ['databricks auth login --host … / DATABRICKS_AUTH_TYPE=github-oidc', 'how you, or CI, sign in']
        ];
        el.appendChild(h(title('Cheat <em>sheet</em>') + '<div class="wrapx"><table class="tbl xt bd-cheat">' + C.map(function (c) { return '<tr><td class="mono">' + esc(c[0]) + '</td><td>' + c[1] + '</td></tr>'; }).join('') + '</table></div>' +
          '<div class="callout sk thin">Docs: <a href="' + B.DOCS + '" target="_blank" rel="noopener">Declarative Automation Bundles</a> · <a href="' + B.DOCS + 'variables" target="_blank" rel="noopener">variables</a> · <a href="' + B.DOCS + 'deployment-modes" target="_blank" rel="noopener">deployment modes</a> · <a href="' + B.DOCS + 'templates" target="_blank" rel="noopener">templates</a> · <a href="' + B.DOCS + 'ci-cd-bundles" target="_blank" rel="noopener">CI/CD</a></div>'));
      },
      B.quizStep([
        { id: 'bd-rc1', q: 'A teammate deploys to prod from a laptop "just this once" with a person in run_as and the default root_path. What does production mode do?',
          options: ['Deploys, with a warning in the UI', 'Refuses: in production mode without a service principal the root path must not be user-specific', 'Deploys to dev instead', 'Asks for approval in GitHub'], correct: 1,
          why: 'Production mode checks the target. Without a service principal, the default (user) root path is rejected so there is only one production copy.' },
        { id: 'bd-rc2', q: 'In which order should a change reach production?', options: ['deploy prod → test → validate', 'unit tests + validate on the PR → deploy stage + smoke run on main → deploy prod on a release', 'deploy dev → deploy prod → run tests', 'merge → deploy prod → deploy stage'], correct: 1,
          why: 'Cheap checks first, then a real deployment to a production-like target, then production from the same tested commit.' }
      ])
    ]
  });
})();
