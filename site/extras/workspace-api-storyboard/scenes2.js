/* Workspace API storyboard, frames 3-4: where credentials come from (auth), the CLI as a REST wrapper (cliwrap). */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, esc = S.esc, A = window.WA, WS = A.WS;
  var SC = window.WA_SCENES = window.WA_SCENES || [];
  var J0 = WS.jobs[0].job_id, STAGE = 'https://dbc-9e0d7b21-c4a8.cloud.databricks.com';

  // ═══════════════════════════════════════════════════════════════ 3 · auth
  var SRC = [
    ['code', '🐍 arguments in code', 'WorkspaceClient(host=…, token=…)', 'explicit'],
    ['ehost', '🌱 DATABRICKS_HOST', 'export DATABRICKS_HOST=https://dbc-4f2a…', 'env'],
    ['etok', '🌱 DATABRICKS_TOKEN', 'export DATABRICKS_TOKEN=dapi…', 'env'],
    ['esp', '🌱 DATABRICKS_CLIENT_ID / _SECRET', 'a service principal\'s OAuth secret', 'env'],
    ['eprof', '🌱 DATABRICKS_CONFIG_PROFILE=stage', 'or --profile stage on the CLI', 'env'],
    ['fdef', '📄 [DEFAULT] in ~/.databrickscfg', 'host + token', 'file'],
    ['fstage', '📄 [stage] in ~/.databrickscfg', 'host + auth_type = databricks-cli', 'file'],
    ['nb', '📓 running in a notebook or job', 'the runtime knows who you are', 'runtime']
  ];
  var CHAIN = [['pat', 'pat', 'host + token'], ['basic', 'basic', 'host + username + password'], ['m2m', 'oauth-m2m', 'host + client_id + client_secret'], ['cli', 'databricks-cli', 'OAuth U2M token cache from auth login'], ['cloud', 'azure / google …', 'cloud identities'], ['rt', 'runtime', 'notebook / job credentials']];
  var APRE = [
    ['🧑‍💻 laptop, env vars', ['ehost', 'etok', 'fdef']],
    ['🧑‍💻 laptop, auth login profile', ['eprof', 'fdef', 'fstage']],
    ['🤖 CI service principal', ['ehost', 'esp']],
    ['📓 in a notebook', ['nb']],
    ['💥 token + client secret', ['ehost', 'etok', 'esp']],
    ['😮 host in env, token in file', ['ehost', 'fdef']],
    ['🙈 nothing set', []]
  ];
  function resolve(on) {
    var cfg = {}, trace = [], has = function (k) { return on.indexOf(k) >= 0; }, added = [];
    function set(k, v, src) { if (cfg[k] === undefined) { cfg[k] = { v: v, src: src }; added.push(k); return true; } return false; }
    function tr(src, st, txt) { trace.push([src, st, txt, added]); added = []; }
    if (has('code')) { set('host', 'https://dbc-4f2a…', 'code'); set('token', 'dapi…(code)', 'code'); tr('code', 'ok', 'host, token'); } else tr('code', 'none', 'not given');
    if (has('ehost')) { var h1 = set('host', 'https://dbc-4f2a…', 'env'); tr('ehost', h1 ? 'ok' : 'skip', h1 ? 'host' : 'host already set'); } else tr('ehost', 'none', 'not set');
    if (has('etok')) { var t1 = set('token', 'dapi…(env)', 'env'); tr('etok', t1 ? 'ok' : 'skip', t1 ? 'token' : 'token already set'); } else tr('etok', 'none', 'not set');
    if (has('esp')) { set('client_id', '6f1b…', 'env'); set('client_secret', 'dose…', 'env'); tr('esp', 'ok', 'client_id, client_secret'); } else tr('esp', 'none', 'not set');
    var prof = has('eprof') ? 'stage' : null;
    if (prof) { set('profile', 'stage', 'env'); tr('eprof', 'ok', 'profile = stage'); } else tr('eprof', 'none', 'not set');
    var anyAuth = !!(cfg.token || cfg.client_id), error = null;
    if (!prof && (anyAuth || cfg.host)) {
      tr('fdef', has('fdef') ? 'skip' : 'none', has('fdef') ? 'ignored: host or credentials already set and no profile named' : 'no file');
      tr('fstage', 'none', 'not named');
    } else if (prof) {
      tr('fdef', 'none', 'not the profile in use');
      if (has('fstage')) { set('host', STAGE.slice(0, 22) + '…', 'file'); set('auth_type', 'databricks-cli', 'file'); tr('fstage', 'ok', '[stage] → host, auth_type'); }
      else { tr('fstage', 'bad', 'missing!'); error = 'resolve: ~/.databrickscfg has no stage profile configured'; }
    } else {
      if (has('fdef')) { set('host', 'https://dbc-4f2a…', 'file'); set('token', 'dapi…(file)', 'file'); tr('fdef', 'ok', '[DEFAULT] → host, token'); }
      else tr('fdef', 'none', 'no [DEFAULT] profile');
      tr('fstage', 'none', 'not named');
    }
    anyAuth = !!(cfg.token || cfg.client_id || cfg.auth_type);
    if (has('nb') && !cfg.host && !anyAuth) { set('host', '(notebook context)', 'runtime'); tr('nb', 'ok', 'host + runtime credentials'); }
    else tr('nb', has('nb') ? 'skip' : 'none', has('nb') ? 'something else was configured first' : 'not in a notebook');
    var pick = null;
    if (!error && cfg.token && cfg.client_id) error = 'validate: more than one authorization method configured: oauth and pat';
    if (!error) {
      if (!cfg.host) error = 'default auth: cannot configure default credentials, please check https://docs.databricks.com/en/dev-tools/auth.html#databricks-client-unified-authentication to configure credentials for your preferred authentication method.';
      else if (cfg.auth_type) pick = 'cli';
      else if (cfg.token) pick = 'pat';
      else if (cfg.client_id) pick = 'm2m';
      else if (cfg.host.src === 'runtime') pick = 'rt';
      else error = 'default auth: cannot configure default credentials (a host is set, but no token, client secret, OAuth login or notebook was found)';
    }
    return { cfg: cfg, trace: trace, pick: pick, error: error };
  }
  function resolver(el) {
    var box = h(title('Where does the client <em>find credentials?</em>', 'The CLI, the SDKs, Terraform and the VS Code extension share one lookup ("unified authentication"). Switch the sources on and off, then press resolve and follow the scan.') +
      '<div class="ctrls">' + APRE.map(function (p, i) { return '<button class="btn wa-sm" data-p="' + i + '">' + p[0] + '</button>'; }).join('') + '</div>' +
      '<div class="wa-auth"><div><div class="wa-lab">1 · sources, in this order</div><div class="wa-srcs" id="as">' + SRC.map(function (s) {
        return '<label class="wa-src ' + s[3] + '" data-s="' + s[0] + '"><input type="checkbox" value="' + s[0] + '"><span><b>' + s[1] + '</b><small>' + s[2] + '</small></span><em></em></label>';
      }).join('') + '</div></div>' +
      '<div><div class="wa-lab">2 · the resolved configuration</div><div class="wa-slots" id="ak"></div><div class="wa-lab mt">3 · which auth method? first match wins</div><div class="wa-chain" id="ac">' +
      CHAIN.map(function (c) { return '<span data-c="' + c[0] + '" title="' + c[2] + '"><b>' + c[1] + '</b><small>' + c[2] + '</small></span>'; }).join('') + '</div>' +
      '<div class="ctrls"><button class="btn acc" id="ar">🔍 Resolve</button></div></div></div>' +
      '<div class="verdict" id="av">Pick a preset to start.</div>');
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); };
    var KEYS = ['host', 'token', 'client_id', 'client_secret', 'profile', 'auth_type'];
    function slots(cfg, only) {
      $('#ak').innerHTML = KEYS.map(function (k) { var c = cfg[k]; return '<div class="wa-slot' + (c ? ' full ' + c.src : '') + (only === k ? ' pop' : '') + '"><span>' + k + '</span><b>' + (c ? esc(c.v) : '—') + '</b><small>' + (c ? 'from ' + c.src : '') + '</small></div>'; }).join('');
    }
    function on() { return Array.prototype.map.call(box.querySelectorAll('#as input:checked'), function (i) { return i.value; }); }
    function clear() { box.querySelectorAll('.wa-src').forEach(function (s) { s.classList.remove('scan', 'ok', 'skip', 'none', 'bad'); s.querySelector('em').textContent = ''; }); box.querySelectorAll('#ac span').forEach(function (s) { s.classList.remove('scan', 'win', 'miss'); }); slots({}); }
    function go() {
      var r = resolve(on());
      A.run(box, function (chk, sleep) {
        clear(); var cfg = {}, p = Promise.resolve();
        r.trace.forEach(function (t) {
          p = p.then(function () {
            var row = box.querySelector('.wa-src[data-s="' + t[0] + '"]'); row.classList.add('scan');
            return sleep(380).then(function () {
              row.classList.remove('scan'); row.classList.add(t[1]); row.querySelector('em').textContent = t[2];
              var added = null;
              t[3].forEach(function (k) { cfg[k] = r.cfg[k]; added = k; });
              slots(cfg, added);
            });
          });
        });
        return p.then(function () {
          var q = Promise.resolve();
          if (!r.error || /more than one/.test(r.error)) {
            CHAIN.some(function (c) {
              q = q.then(function () { var s = box.querySelector('#ac [data-c="' + c[0] + '"]'); s.classList.add('scan'); return sleep(300).then(function () { s.classList.remove('scan'); s.classList.add(c[0] === r.pick ? 'win' : 'miss'); }); });
              return c[0] === r.pick || (/more than one/.test(r.error) && c[0] === 'm2m');
            });
          }
          return q.then(function () {
            chk();
            if (r.error) A.say($('#av'), '❌ <span class="mono">' + esc(r.error) + '</span>' + (/more than one/.test(r.error) ? '<br>Two methods are configured at once. Unset one, or set <span class="mono">DATABRICKS_AUTH_TYPE</span> (<span class="mono">auth_type</span>) to choose.' : r.trace.some(function (t) { return t[0] === 'fdef' && t[1] === 'skip'; }) ? '<br>Surprise: when a host or a credential is already set and no profile is named, the <b>[DEFAULT] profile is not read</b>. Name the profile, or set both env vars.' : /stage profile/.test(r.error) ? '<br>Run <span class="mono">databricks auth login --host … --profile stage</span> first.' : '<br>Give the client a credential: a token, a service principal secret, an OAuth login profile, or run it inside Databricks.'), 'bad');
            else A.say($('#av'), '✅ Authenticated with <b>' + CHAIN.filter(function (c) { return c[0] === r.pick; })[0][1] + '</b>. ' + {
              pat: 'A personal access token goes into every request as <span class="mono">Authorization: Bearer dapi…</span>.',
              m2m: 'The client exchanges the service principal\'s client id and secret for a 1-hour OAuth token at <span class="mono">/oidc/v1/token</span> and renews it. This is the right choice for CI/CD.',
              cli: 'The profile says <span class="mono">auth_type = databricks-cli</span>: the OAuth token comes from the cache that <span class="mono">databricks auth login</span> filled, and is refreshed automatically.',
              rt: 'Inside Databricks, <span class="mono">WorkspaceClient()</span> needs no token: the notebook or job already runs as you (or as the job\'s run-as identity).'
            }[r.pick], 'good');
          });
        });
      });
    }
    box.querySelectorAll('[data-p]').forEach(function (b) { b.onclick = function () { var p = APRE[+b.dataset.p][1]; box.querySelectorAll('#as input').forEach(function (i) { i.checked = p.indexOf(i.value) >= 0; }); go(); }; });
    box.querySelectorAll('#as input').forEach(function (i) { i.onchange = function () { A.cancel(box); clear(); A.say($('#av'), 'Sources changed. Press 🔍 Resolve.'); }; });
    $('#ar').onclick = go;
    slots({});
  }

  function cfgfile(el) {
    var box = h(title('Your <em>~/.databrickscfg</em>, live', 'Run the commands on the left. The file and the token cache on the right change as they would on your laptop. Then ask the CLI what it sees.') +
      '<div class="wa-two"><div><div class="wa-cmds" id="fc">' +
      [['conf', 'databricks configure --host ' + WS.host],
        ['login', 'databricks auth login --host ' + STAGE + ' --profile stage'],
        ['sp', '# add a service principal profile for CI (by hand)'],
        ['profiles', 'databricks auth profiles'],
        ['describe', 'databricks auth describe --profile stage'],
        ['token', 'databricks auth token --profile stage'],
        ['jobs', 'databricks jobs list --profile stage'],
        ['wipe', 'rm ~/.databrickscfg ~/.databricks/token-cache.json']].map(function (c) { return '<button class="wa-cmd" data-c="' + c[0] + '"><span>$</span> ' + esc(c[1]) + '</button>'; }).join('') +
      '</div><div class="wa-term" id="ft"><div class="wa-tl dim">$ _</div></div></div>' +
      '<div><div class="wa-lab">~/.databrickscfg</div><pre class="wa-file" id="ff"></pre><div class="wa-lab mt">~/.databricks/token-cache.json</div><pre class="wa-file small" id="fk"></pre></div></div>' +
      '<div class="callout sk thin">⚠️ The PAT in <span class="mono">[DEFAULT]</span> sits in plain text in your home folder. That is fine for a lab, but prefer <span class="mono">auth login</span> (OAuth: the cache holds short-lived tokens), never commit either file, and revoke lab tokens afterwards.</div>');
    el.appendChild(box);
    var st = { def: false, stage: false, sp: false, cache: false };
    var $ = function (s) { return box.querySelector(s); };
    function file(hl) {
      var t = [];
      if (st.def) t.push(['def', '[DEFAULT]\nhost  = ' + WS.host + '\ntoken = dapi7c1e0b4f••••••••••••••••']);
      if (st.stage) t.push(['stage', '[stage]\nhost      = ' + STAGE + '\nauth_type = databricks-cli']);
      if (st.sp) t.push(['sp', '[ci-sp]\nhost          = ' + STAGE + '\nclient_id     = 6f1b2c3d-…-9a0e\nclient_secret = dose••••••••••••']);
      $('#ff').innerHTML = t.length ? t.map(function (x) { return '<span class="' + (x[0] === hl ? 'wa-new' : '') + '">' + esc(x[1]) + '</span>'; }).join('\n\n') : '<i>(no file)</i>';
      $('#fk').innerHTML = st.cache ? '<span class="' + (hl === 'stage' ? 'wa-new' : '') + '">' + esc('{\n  "version": 1,\n  "tokens": {\n    "' + STAGE + '": {\n      "access_token": "eyJraWQi…",\n      "token_type": "Bearer",\n      "refresh_token": "doau…",\n      "expiry": "2026-12-11T11:02:17+01:00"\n    }\n  }\n}') + '</span>' : '<i>(empty)</i>';
    }
    function term(cmd, lines, sleep) {
      var t = $('#ft'); t.innerHTML = '';
      var d = document.createElement('div'); d.className = 'wa-tl'; d.textContent = '$ '; t.appendChild(d);
      return A.typeInto(d, cmd, sleep, 12).then(function () {
        var p = Promise.resolve();
        lines.forEach(function (l) { p = p.then(function () { return sleep(l[2] || 140); }).then(function () { var e = document.createElement('div'); e.className = 'wa-tl ' + (l[1] || ''); e.textContent = l[0]; t.appendChild(e); t.scrollTop = t.scrollHeight; }); });
        return p;
      });
    }
    var RUN = {
      conf: function (s) { return term('databricks configure --host ' + WS.host, [['Personal Access Token: ••••••••••••••••', 'dim', 300]], s).then(function () { st.def = true; file('def'); }); },
      login: function (s) {
        return term('databricks auth login --host ' + STAGE + ' --profile stage', [['Opening the browser for OAuth login…', 'dim'], ['🌐 browser: sign in with your company SSO → Allow', 'acc', 700], ['   redirect to http://localhost:8020 with an authorization code', 'dim', 500], ['   CLI exchanges the code (PKCE) at /oidc/v1/token', 'dim', 500], ['Profile stage was successfully saved', 'ok', 400]], s)
          .then(function () { st.stage = true; st.cache = true; file('stage'); });
      },
      sp: function (s) { return term('vi ~/.databrickscfg   # paste the service principal profile', [['(for CI, put these values in the CI secret store instead)', 'dim']], s).then(function () { st.sp = true; file('sp'); }); },
      profiles: function (s) {
        var rows = [['Name', 'Host', 'Valid']];
        if (st.def) rows.push(['DEFAULT', WS.host.replace('https://', ''), 'YES']);
        if (st.stage) rows.push(['stage', STAGE.replace('https://', ''), st.cache ? 'YES' : 'NO']);
        if (st.sp) rows.push(['ci-sp', STAGE.replace('https://', ''), 'YES']);
        return term('databricks auth profiles', rows.length > 1 ? rows.map(function (r, i) { return [pad(r[0], 9) + pad(r[1], 42) + r[2], i ? '' : 'b']; }) : [['No profiles configured. Run databricks configure or databricks auth login.', 'bad']], s);
      },
      describe: function (s) {
        if (!st.stage) return term('databricks auth describe --profile stage', [['Error: resolve: ~/.databrickscfg has no stage profile configured', 'bad']], s);
        return term('databricks auth describe --profile stage', [['Host: ' + STAGE], ['User: ' + WS.user], ['Authenticated with: databricks-cli'], ['-----'], ['Current configuration:', 'b'],
          ['  ✓ host: ' + STAGE + ' (from ~/.databrickscfg config file)', 'ok'], ['  ✓ profile: stage (from --profile flag)', 'ok'], ['  ✓ auth_type: databricks-cli (from ~/.databrickscfg config file)', 'ok']], s);
      },
      token: function (s) {
        if (!st.cache) return term('databricks auth token --profile stage', [['Error: cache: databricks OAuth is not configured for this host. Try logging in again with `databricks auth login --host ' + STAGE + '` before retrying.', 'bad']], s);
        return term('databricks auth token --profile stage', [['{'], ['  "access_token": "eyJraWQiOiJ…",'], ['  "token_type": "Bearer",'], ['  "expiry": "2026-12-11T11:02:17+01:00"'], ['}'], ['# short-lived; the CLI refreshes it with the refresh token', 'dim']], s);
      },
      jobs: function (s) {
        if (!st.stage) return term('databricks jobs list --profile stage', [['Error: resolve: ~/.databrickscfg has no stage profile configured', 'bad']], s);
        return term('databricks jobs list --profile stage', [['ID      Name', 'b'], [WS.jobs[0].job_id + '  ' + WS.jobs[0].settings.name], [WS.jobs[1].job_id + '  ' + WS.jobs[1].settings.name], ['…', 'dim']], s);
      },
      wipe: function (s) { return term('rm ~/.databrickscfg ~/.databricks/token-cache.json', [], s).then(function () { st = { def: false, stage: false, sp: false, cache: false }; file(); }); }
    };
    function pad(x, n) { x = String(x); while (x.length < n) x += ' '; return x + ' '; }
    box.querySelectorAll('.wa-cmd').forEach(function (b) { b.onclick = function () { A.run(box, function (chk, sleep) { return RUN[b.dataset.c](sleep); }); }; });
    file();
  }

  var FLOWS = {
    pat: { n: '🔑 PAT', actors: ['💻 you / CLI', '🌐 browser', '🔐 workspace', '🧩 REST API'], msgs: [
      [1, 2, 'Settings → Developer → Access tokens → Generate'], [2, 1, 'dapi7c1e… (shown once, lifetime you chose)'], [1, 0, 'copy → export DATABRICKS_TOKEN'], [0, 3, 'every call: Authorization: Bearer dapi…'], [3, 0, '200 … until it expires or is revoked']],
      note: 'One long-lived secret. Simple, works everywhere, but if it leaks it works for the attacker until someone revokes it.' },
    u2m: { n: '🙋 OAuth U2M', actors: ['💻 CLI', '🌐 browser', '🔐 /oidc', '🧩 REST API'], msgs: [
      [0, 1, 'auth login opens /oidc/v1/authorize (+ PKCE challenge)'], [1, 2, 'you sign in with SSO and allow'], [2, 0, 'redirect to localhost:8020 with a code'], [0, 2, 'POST /oidc/v1/token  code + verifier'], [2, 0, 'access token (~1 h) + refresh token → token cache'], [0, 3, 'calls with Bearer eyJ…'], [0, 2, 'later: refresh token → new access token (no browser)']],
      note: 'For people. No secret to copy; tokens are short-lived and refreshed silently. This is what <span class="mono">databricks auth login</span> and the VS Code extension use.' },
    m2m: { n: '🤖 OAuth M2M', actors: ['🤖 CI job', '🔐 /oidc', '🧩 REST API', '⏰'], msgs: [
      [0, 1, 'POST /oidc/v1/token  grant_type=client_credentials, scope=all-apis'], [1, 0, 'access token (~1 h), no refresh token'], [0, 2, 'calls with Bearer eyJ…'], [3, 0, 'near expiry'], [0, 1, 'ask again with client_id + client_secret']],
      note: 'For automation. A service principal with an OAuth secret (or, better, workload identity federation: the CI system\'s own OIDC token is exchanged, so there is no secret at all).' }
  };
  function flows(el) {
    var box = h(title('Three ways to <em>get a token</em>', 'Pick a flow and play it. Each arrow is one real exchange, simplified.') +
      '<div class="ctrls wa-seg" id="wf">' + Object.keys(FLOWS).map(function (k, i) { return '<button class="btn' + (i ? '' : ' on') + '" data-v="' + k + '">' + FLOWS[k].n + '</button>'; }).join('') + '<button class="btn acc" id="wp">▶ play</button></div>' +
      '<div class="wa-seq" id="ws"></div><div class="verdict" id="wv"></div>');
    el.appendChild(box);
    var cur = 'pat';
    function draw(play) {
      var f = FLOWS[cur], s = box.querySelector('#ws');
      s.innerHTML = '<div class="wa-actors">' + f.actors.map(function (a) { return '<div>' + a + '</div>'; }).join('') + '</div><div class="wa-msgs">' + f.msgs.map(function (m, i) {
        var a = Math.min(m[0], m[1]), b = Math.max(m[0], m[1]), n = f.actors.length;
        return '<div class="wa-msg' + (m[1] < m[0] ? ' rev' : '') + (play ? '' : ' on') + '" data-i="' + i + '" style="--a:' + (a + 0.5) / n * 100 + '%;--b:' + (b + 0.5) / n * 100 + '%"><i></i><span>' + (i + 1) + '. ' + esc(m[2]) + '</span></div>';
      }).join('') + '</div>';
      A.say(box.querySelector('#wv'), f.note);
      if (play) A.run(box, function (chk, sleep) {
        var p = Promise.resolve();
        f.msgs.forEach(function (_, i) { p = p.then(function () { return sleep(650); }).then(function () { s.querySelector('[data-i="' + i + '"]').classList.add('on'); }); });
        return p;
      });
    }
    A.pick(box, '#wf [data-v]', function (v) { cur = v; draw(true); });
    box.querySelector('#wp').onclick = function () { draw(true); };
    draw(true);
  }

  SC.push({
    id: 'auth', icon: '🔐', title: 'Where the credentials come from', sub: 'The unified auth lookup: code → environment → ~/.databrickscfg → notebook. Toggle sources, resolve, and see PAT vs OAuth U2M vs M2M.',
    thumb: '<div class="wa-th col"><span>🐍 code</span><span>🌱 env vars</span><span>📄 ~/.databrickscfg</span><span>📓 notebook</span></div>',
    steps: [
      resolver,
      cfgfile,
      flows,
      A.quizStep('Quick check', [
        { id: 'wa-auth1', q: 'On your laptop <span class="mono">DATABRICKS_HOST</span> is exported, and <span class="mono">~/.databrickscfg</span> has a <span class="mono">[DEFAULT]</span> profile with a token. <span class="mono">WorkspaceClient()</span> fails with "cannot configure default credentials". Why?', options: ['The token in the file expired', 'With the host already set from the environment and no profile named, the [DEFAULT] profile is not read; there is no token', 'The SDK only reads profiles on Windows', 'DATABRICKS_HOST must not start with https://'], correct: 1,
          why: 'Explicit settings and env vars come first. If they already set a host or a credential and no profile is named, the config file is skipped. Export DATABRICKS_TOKEN too, or name the profile (DATABRICKS_CONFIG_PROFILE / --profile).' },
        { id: 'wa-auth2', q: 'A nightly GitHub Actions workflow deploys to production. Which credential fits best?', options: ['Your own PAT stored as a repository secret', 'A service principal with OAuth M2M, ideally via workload identity federation (no long-lived secret)', 'databricks auth login in the workflow', 'A shared admin username and password'], correct: 1,
          why: 'Automation should run as a service principal, not as a person. OAuth M2M gives short-lived tokens; federation removes the stored secret entirely. <span class="mono">auth login</span> needs a browser and a human.' }
      ])
    ]
  });

  // ═══════════════════════════════════════════════════════════════ 4 · cliwrap
  function jobsTable(js) { return [['ID', 'Name']].concat(js.map(function (j) { return [String(j.job_id), j.settings.name]; })); }
  function cols(rows) {
    var w = rows[0].map(function (_, c) { return Math.max.apply(null, rows.map(function (r) { return String(r[c]).length; })); });
    return rows.map(function (r) { return r.map(function (c, i) { c = String(c); return i < r.length - 1 ? c + new Array(w[i] - c.length + 3).join(' ') : c; }).join(''); });
  }
  var CMDS = [
    ['me', 'databricks current-user me', [['GET', '/api/2.0/preview/scim/v2/Me']], 'json1'],
    ['cats', 'databricks catalogs list', [['GET', '/api/2.1/unity-catalog/catalogs']], 'cats'],
    ['jobs', 'databricks jobs list', [['GET', '/api/2.2/jobs/list'], ['GET', '/api/2.2/jobs/list?page_token=' + WS.tok(20)]], 'jobs'],
    ['get', 'databricks jobs get ' + J0, [['GET', '/api/2.2/jobs/get?job_id=' + J0]], 'json1'],
    ['run', 'databricks jobs run-now ' + J0, 'run', 'run'],
    ['runnw', 'databricks jobs run-now ' + J0 + ' --no-wait', [['POST', '/api/2.2/jobs/run-now', '{"job_id":' + J0 + '}']], 'json1'],
    ['api', 'databricks api get /api/2.2/jobs/list', [['GET', '/api/2.2/jobs/list']], 'raw'],
    ['bad', 'databricks catalogs get clinic_qa', [['GET', '/api/2.1/unity-catalog/catalogs/clinic_qa']], 'err']
  ];
  function clockS(i) { var d = new Date(2026, 11, 11, 10, 14, 2 + i); return ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + ':' + ('0' + d.getSeconds()).slice(-2); }
  function shortJson(b) {
    var o = JSON.parse(JSON.stringify(b));
    if (o.jobs) o.jobs = ['… ' + o.jobs.length + ' jobs …'];
    if (o.catalogs) o.catalogs = ['… ' + o.catalogs.length + ' catalogs …'];
    return JSON.stringify(o, null, 2);
  }
  function terminal(el) {
    var box = h(title('One command, <em>N requests</em>', 'Click a command. With <b>--debug</b> on, the CLI prints every HTTP request and response it makes (to stderr). Watch them fly, then see what the CLI does with the JSON.') +
      '<div class="ctrls"><label class="wa-chk"><input type="checkbox" id="cd" checked> --debug</label><label class="wa-chk"><input type="checkbox" id="cj"> -o json</label></div>' +
      '<div class="wa-cmds row" id="cc">' + CMDS.map(function (c) { return '<button class="wa-cmd" data-c="' + c[0] + '"><span>$</span> ' + esc(c[1]) + '</button>'; }).join('') + '</div>' +
      '<div id="clane"></div><div class="wa-reqs" id="cr"></div>' +
      '<div class="wa-term tall" id="ct"><div class="wa-tl dim">$ _</div></div>' +
      '<div class="verdict" id="cv">The CLI is a Go program built on the Databricks SDK for Go: argument parsing, auth, one or more REST calls, then formatting.</div>');
    el.appendChild(box);
    var $ = function (s) { return box.querySelector(s); };
    var L = A.lane($('#clane'), { left: '⌨️<small>databricks</small>', gates: [['🔑', 'auth'], ['🧭', 'route']] });
    function line(t, txt, cls) { var e = document.createElement('div'); e.className = 'wa-tl ' + (cls || ''); e.textContent = txt; t.appendChild(e); t.scrollTop = t.scrollHeight; return e; }
    function exec(c) {
      var dbg = $('#cd').checked, js = $('#cj').checked, args = c[1] + (js ? ' -o json' : '') + (dbg ? ' --debug' : '');
      A.run(box, function (chk, sleep) {
        L.reset(); var t = $('#ct'); t.innerHTML = ''; $('#cr').innerHTML = '';
        var pid = 48213, n = 0, last = null;
        var d = line(t, '$ ');
        return A.typeInto(d, args, sleep, 10).then(function () {
          if (dbg) { line(t, clockS(0) + '  INFO start pid=' + pid + ' args="' + args.split(' ').join(', ') + '"', 'dbg'); line(t, clockS(0) + ' DEBUG Loading DEFAULT profile from ~/.databrickscfg pid=' + pid + ' sdk=true', 'dbg'); }
          var reqs = c[2] === 'run' ? null : c[2];
          function one(r) {
            n++;
            var chip = document.createElement('div'); chip.className = 'wa-rq'; chip.innerHTML = '<b>#' + n + '</b> <span class="wa-m ' + r[0] + '">' + r[0] + '</span> ' + esc(r[1]); $('#cr').appendChild(chip);
            var res = WS.call(r[0], r[1], { auth: 'pat', body: r[2] || '' });
            last = res;
            return L.fly('<span class="wa-m ' + r[0] + '">' + r[0] + '</span> ' + esc(r[1].split('?')[0].replace('/api/', '')), { dur: 700 }).then(function () {
              chk(); return L.fly('<span class="wa-st s' + String(res.code)[0] + '">' + res.code + '</span>', { back: true, dur: 550, cls: res.code < 300 ? 'ok' : 'bad' });
            }).then(function () {
              chk(); chip.innerHTML += ' <span class="wa-st s' + String(res.code)[0] + '">' + res.code + '</span>';
              if (dbg) {
                line(t, clockS(n) + ' DEBUG ' + r[0] + ' ' + r[1] + (r[2] ? '\n> ' + r[2] : ''), 'dbg');
                line(t, '< HTTP/2.0 ' + res.code + ' ' + res.reason, 'dbg');
                line(t, shortJson(res.body).split('\n').map(function (x) { return '< ' + x; }).join('\n') + ' pid=' + pid + ' sdk=true', 'dbg');
              }
              return res;
            });
          }
          var p = Promise.resolve();
          if (reqs) reqs.forEach(function (r) { p = p.then(function () { return one(r); }); });
          else {
            var runId;
            p = one(['POST', '/api/2.2/jobs/run-now', '{"job_id":' + J0 + '}']).then(function (res) {
              runId = res.body.run_id;
              var rr = WS.runs.filter(function (x) { return x.run_id === runId; })[0];
              var states = ['PENDING', 'PENDING', 'RUNNING', 'RUNNING', 'TERMINATED'], q = Promise.resolve();
              states.forEach(function (s, k) {
                q = q.then(function () { return sleep(dbg ? 250 : 450); }).then(function () {
                  rr.t0 = Date.now() - (s === 'PENDING' ? 1000 : s === 'RUNNING' ? 5000 : 20000);
                  if (!dbg) line(t, 'Run ' + runId + ': ' + s + (s === 'TERMINATED' ? ' SUCCESS' : ' …'), 'dim');
                  return one(['GET', '/api/2.2/jobs/runs/get?run_id=' + runId]);
                });
              });
              return q;
            });
          }
          return p.then(function () {
            chk();
            var b = last.body, out = [];
            if (last.code >= 300) { out = [['Error: ' + b.message, 'bad']]; }
            else if (c[3] === 'jobs' && !js) {
              out = cols(jobsTable(WS.jobs)).map(function (x, i) { return [x, i ? '' : 'b']; });
            } else if (c[3] === 'jobs' && js) { out = [[JSON.stringify(WS.jobs.slice(0, 2), null, 2).replace(/\n\]$/, ',\n  … ' + (WS.jobs.length - 2) + ' more objects …\n]')]]; }
            else if (c[3] === 'cats' && !js) { out = cols([['Name', 'Type', 'Comment']].concat(WS.catalogs.map(function (x) { return [x.name, x.catalog_type, x.comment]; }))).map(function (x, i) { return [x, i ? '' : 'b']; }); }
            else if (c[3] === 'cats') out = [[JSON.stringify(WS.catalogs.slice(0, 2), null, 2).replace(/\n\]$/, ',\n  …\n]')]];
            else if (c[3] === 'raw') out = [[shortJson(b)]];
            else out = [[JSON.stringify(b, null, 2)]];
            out.forEach(function (o) { line(t, o[0], 'out ' + (o[1] || '')); });
            if (dbg) line(t, clockS(n + 1) + '  INFO completed execution pid=' + pid + ' exit_code=' + (last.code >= 300 ? 1 : 0), 'dbg');
            A.say($('#cv'), {
              me: '1 command → 1 request. <span class="mono">current-user me</span> is <span class="mono">GET /api/2.0/preview/scim/v2/Me</span>: the fastest way to test your login.',
              cats: '1 request. The CLI turned the JSON <span class="mono">catalogs</span> array into a table with a built-in template. <span class="mono">-o json</span> prints the array instead.',
              jobs: '<b>' + n + ' requests</b>: the first page said <span class="mono">has_more</span>, so the CLI sent <span class="mono">page_token</span> and fetched the rest. You get all ' + WS.jobs.length + ' jobs.',
              get: 'One object, so the CLI prints JSON even without <span class="mono">-o json</span>.',
              run: '<b>' + n + ' requests</b>: 1 POST to start the run, then the CLI polls <span class="mono">runs/get</span> until the run is TERMINATED (default timeout 20 min). Add <span class="mono">--no-wait</span> to return right away.',
              runnw: '1 POST. You get the <span class="mono">run_id</span> back and the run continues without you.',
              api: '<span class="mono">databricks api</span> sends exactly one request and prints the raw JSON: <b>no paging</b> (has_more is true and you got 20 jobs), no table. It is curl with the CLI\'s auth.',
              bad: 'The service answered 404 <span class="mono">CATALOG_DOES_NOT_EXIST</span>. The CLI prints the <span class="mono">message</span> and exits with code 1, so a script can stop on it.'
            }[c[0]], last.code >= 300 ? 'bad' : 'good');
          });
        });
      });
    }
    box.querySelectorAll('#cc .wa-cmd').forEach(function (b) { b.onclick = function () { exec(CMDS.filter(function (c) { return c[0] === b.dataset.c; })[0]); }; });
  }

  // JSON → table → jq
  var STAGES = [
    ['dev', 'jq \'[.[] | select(.settings.name | startswith("[dev"))]\'', 'keep only dev jobs'],
    ['tsv', 'jq -r \'.[] | [.job_id, .settings.name] | @tsv\'', 'one tab-separated line per job'],
    ['col', 'column -t -s $\'\\t\'', 'align the columns'],
    ['n', 'wc -l', 'count the lines']
  ];
  function pipes(el) {
    var box = h(title('From JSON to <em>a table you want</em>', 'Build a pipeline. The text table is for humans; <span class="mono">-o json</span> is for programs. Try piping the text table into jq.') +
      '<div class="ctrls wa-seg" id="po"><button class="btn on" data-v="text">databricks jobs list</button><button class="btn" data-v="json">databricks jobs list -o json</button></div>' +
      '<div class="ctrls" id="ps">' + STAGES.map(function (s) { return '<label class="wa-chk"><input type="checkbox" value="' + s[0] + '"> | ' + esc(s[1].split(' ')[0]) + ' <small>' + s[2] + '</small></label>'; }).join('') + '</div>' +
      '<div id="pc"></div><div class="wa-flow" id="pf"></div><pre class="wa-out" id="pout"></pre><div class="verdict" id="pv"></div>');
    el.appendChild(box);
    var fmt = 'text', $ = function (s) { return box.querySelector(s); };
    function compute() {
      var on = Array.prototype.map.call(box.querySelectorAll('#ps input:checked'), function (i) { return i.value; });
      var stages = STAGES.filter(function (s) { return on.indexOf(s[0]) >= 0; });
      var cmd = 'databricks jobs list' + (fmt === 'json' ? ' -o json' : '') + stages.map(function (s) { return ' \\\n  | ' + s[1]; }).join('');
      var data = { kind: fmt, v: fmt === 'json' ? WS.jobs : cols(jobsTable(WS.jobs)) }, steps = [{ label: fmt === 'json' ? 'JSON array (' + WS.jobs.length + ' objects)' : 'text table', d: data }], error = null;
      stages.forEach(function (s) {
        if (error) return;
        var d = data;
        if (s[0] === 'dev' || s[0] === 'tsv') {
          if (d.kind !== 'json') { error = d.kind === 'text' ? 'jq: parse error: Invalid literal at line 1, column 3' : 'jq: parse error: Invalid numeric literal at line 1, column 7'; return; }
          if (s[0] === 'dev') data = { kind: 'json', v: d.v.filter(function (j) { return /^\[dev/.test(j.settings.name); }) };
          else data = { kind: 'tsv', v: d.v.map(function (j) { return j.job_id + '\t' + j.settings.name; }) };
        } else if (s[0] === 'col') data = { kind: 'text', v: d.kind === 'tsv' ? cols(d.v.map(function (l) { return l.split('\t'); })) : d.kind === 'json' ? JSON.stringify(d.v, null, 2).split('\n') : d.v };
        else if (s[0] === 'n') data = { kind: 'num', v: [String(d.kind === 'json' ? JSON.stringify(d.v, null, 2).split('\n').length : d.v.length)] };
        steps.push({ label: s[2], d: data });
      });
      return { cmd: cmd, steps: steps, error: error, last: data, stages: stages };
    }
    function show(d) {
      if (d.kind === 'json') { var t = JSON.stringify(d.v.slice(0, 3), null, 2); return d.v.length > 3 ? t.replace(/\n\]$/, ',\n  … ' + (d.v.length - 3) + ' more …\n]') : t; }
      return d.v.slice(0, 12).join('\n') + (d.v.length > 12 ? '\n… ' + (d.v.length - 12) + ' more lines' : '');
    }
    function draw() {
      var r = compute();
      $('#pc').innerHTML = A.code(r.cmd, 'sh');
      A.run(box, function (chk, sleep) {
        $('#pf').innerHTML = r.steps.map(function (s, i) { return '<span class="wa-fs" data-i="' + i + '">' + esc(s.label) + '</span>'; }).join('<i>→</i>') + (r.error ? '<i>→</i><span class="wa-fs bad" data-i="e">💥 jq</span>' : '');
        var p = Promise.resolve();
        r.steps.forEach(function (s, i) {
          p = p.then(function () { return sleep(i ? 420 : 50); }).then(function () {
            box.querySelectorAll('.wa-fs').forEach(function (x) { x.classList.toggle('on', x.dataset.i === String(i)); });
            var o = $('#pout'); o.classList.remove('wa-morph'); void o.offsetWidth; o.classList.add('wa-morph'); o.textContent = show(s.d);
          });
        });
        return p.then(function () {
          if (r.error) return sleep(420).then(function () { box.querySelectorAll('.wa-fs').forEach(function (x) { x.classList.toggle('on', x.dataset.i === 'e'); }); $('#pout').textContent = r.error; A.say($('#pv'), '💥 jq expects JSON, but the text table is not JSON. Add <span class="mono">-o json</span> whenever a program reads the output. The table layout can change between CLI versions; JSON fields are the API\'s and stay stable.', 'bad'); });
          A.say($('#pv'), r.stages.length ? (r.last.kind === 'text' && r.stages.some(function (s) { return s[0] === 'tsv'; }) ? '✅ This is the classic pattern: <span class="mono">-o json | jq -r … @tsv | column -t</span>. The same works on curl output (there the array is under <span class="mono">.jobs</span>).' : 'Now add more stages. <span class="mono">@tsv</span> + <span class="mono">column -t</span> gives a clean table.')
            : fmt === 'json' ? 'The CLI prints the list as one JSON array (not wrapped in <span class="mono">{"jobs": …}</span>), already merged from every page.' : 'The default text output: a table made by a template inside the CLI. Good for eyes, bad for scripts.', r.stages.length ? 'good' : '');
        });
      });
    }
    A.pick(box, '#po button', function (v) { fmt = v; draw(); });
    box.querySelectorAll('#ps input').forEach(function (i) { i.onchange = draw; });
    draw();
  }

  function race(el) {
    var box = h(title('Friendly command vs <em>raw API</em>', 'Same endpoint, two commands. Press race. One follows the pages, the other sends a single request. On the right: the loop you write yourself with curl.') +
      '<div class="ctrls"><button class="btn acc" id="go">🏁 Race</button></div>' +
      '<div class="wa-two"><div><div class="wa-lab">$ databricks jobs list -o json | jq length</div><div id="r1"></div><pre class="wa-out" id="o1"></pre></div><div><div class="wa-lab">$ databricks api get /api/2.2/jobs/list | jq \'.jobs | length\'</div><div id="r2"></div><pre class="wa-out" id="o2"></pre></div></div>' +
      '<div class="wa-lab mt">paging by hand: bash + curl + jq (copy it, it works)</div>' +
      A.code('page=""\nwhile :; do\n  resp=$(curl -s -H "Authorization: Bearer $DATABRICKS_TOKEN" \\\n    "$DATABRICKS_HOST/api/2.2/jobs/list?limit=100${page:+&page_token=$page}")\n  echo "$resp" | jq -r \'.jobs[]? | [.job_id, .settings.name] | @tsv\'\n  page=$(echo "$resp" | jq -r \'.next_page_token // empty\')\n  [ -z "$page" ] && break\ndone | column -t -s $\'\\t\'', 'sh') +
      '<div class="verdict" id="rv">Press race.</div>');
    el.appendChild(box);
    var L1 = A.lane(box.querySelector('#r1'), { left: '⌨️', gates: [], cls: 'mini' }), L2 = A.lane(box.querySelector('#r2'), { left: '⌨️', gates: [], cls: 'mini' });
    box.querySelector('#go').onclick = function () {
      A.run(box, function (chk, sleep) {
        L1.reset(); L2.reset(); box.querySelector('#o1').textContent = ''; box.querySelector('#o2').textContent = '';
        var a = L1.fly('GET page 1', { dur: 700 }).then(function () { chk(); return L1.fly('20 + has_more', { back: true, dur: 600, cls: 'ok' }); }).then(function () { chk(); return L1.fly('GET page_token=…', { dur: 700 }); })
          .then(function () { chk(); return L1.fly(String(WS.jobs.length - 20) + ', done', { back: true, dur: 600, cls: 'ok' }); }).then(function () { chk(); box.querySelector('#o1').textContent = String(WS.jobs.length); });
        var b = L2.fly('GET', { dur: 700 }).then(function () { chk(); return L2.fly('20 + has_more', { back: true, dur: 600, cls: 'ok' }); }).then(function () { chk(); box.querySelector('#o2').textContent = '20      # "has_more": true, "next_page_token": "' + WS.tok(20) + '"'; });
        return Promise.all([a, b]).then(function () { chk(); A.say(box.querySelector('#rv'), 'The friendly command returned all <b>' + WS.jobs.length + '</b>; the raw call returned the first page (<b>20</b>, the default <span class="mono">limit</span>). Use <span class="mono">databricks api</span> for endpoints without a command, and loop on <span class="mono">next_page_token</span> yourself.', 'good'); });
      });
    };
  }

  SC.push({
    id: 'cliwrap', icon: '⌨️', title: 'The CLI is a REST wrapper', sub: 'Run a command with --debug: see each HTTP request, the paging and the polling, then the JSON turned into a table, -o json and jq.',
    thumb: '<div class="wa-th col"><span class="mono">$ databricks jobs list --debug</span><span class="mono">&gt; GET /api/2.2/jobs/list</span><span class="mono">&lt; HTTP/2.0 200 OK</span></div>',
    steps: [
      terminal,
      pipes,
      race,
      A.quizStep('Quick check', [
        { id: 'wa-cli1', q: 'Your script runs <span class="mono">databricks jobs list | jq \'.[].job_id\'</span> and jq fails with a parse error. What is the fix?', options: ['Install a newer jq', 'Add -o json: the default output is a text table, not JSON', 'Use --debug', 'Use databricks api get, it is the only command that prints JSON'], correct: 1,
          why: 'Default output for list commands is a human table. <span class="mono">-o json</span> prints the merged JSON array, which is what programs should read.' },
        { id: 'wa-cli2', q: 'How many HTTP requests does <span class="mono">databricks jobs run-now 123</span> (without --no-wait) send for a run that takes 3 minutes?', options: ['Exactly one POST', 'One POST, then repeated GET runs/get polls until the run is terminated', 'None: the CLI starts the job over SSH', 'One request per task in the job'], correct: 1,
          why: 'run-now starts the run (POST) and then the CLI waits by polling <span class="mono">jobs/runs/get</span>. <span class="mono">--debug</span> shows each poll. <span class="mono">--no-wait</span> returns after the POST.' }
      ])
    ]
  });
})();
