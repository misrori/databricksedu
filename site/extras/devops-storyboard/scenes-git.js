/* DevOps storyboard, part 2: Git folders, branches and pull requests. */
(function () {
  'use strict';
  var S = window.Storyboard, h = S.h, title = S.title, esc = S.esc, D = window.DVH;
  var SC = window.DV_SCENES;

  SC.push({
    id: 'git', icon: '🌿', title: 'Branch, pull request, merge', sub: 'Work in a Git folder on a feature branch, push, open a pull request, let the tests and a reviewer check it, survive a conflict, merge, and update the production folder.',
    thumb: '<div class="dv-th"><span>main</span><i>⑂</i><span class="run">feature</span><i>→</i><span class="ok">PR ✓</span></div>',
    steps: [
      function (el) {
        var box = h(title('A change, the <em>team way</em>', 'Press the buttons from left to right. Buttons that make no sense yet are greyed out. Try the bug and the teammate on purpose.') +
          '<div class="dv-ctl" id="ga"></div><div id="gg"></div><div class="dv-g2w" style="margin-top:6px"><div id="gp"></div><div><div id="gd"></div><div class="verdict" id="gv"></div></div></div>');
        el.appendChild(box);
        var st;
        function reset() {
          st = { commits: [{ id: 'a1f', lane: 'main', msg: 'project skeleton', p: [] }, { id: 'b72', lane: 'main', msg: 'add clean_orders', p: ['a1f'] }],
            branch: 'main', feat: false, edited: false, bug: false, pushed: false, pr: null, mate: false, prod: 'b72', fixed: false, log: 'Your Git folder <span class="mono">/Users/anna/retail_project</span> is on <b>main</b>. Never commit straight to main: start a branch.' };
        }
        reset();
        function head(lane) { var c = st.commits.filter(function (x) { return x.lane === lane; }); return c[c.length - 1]; }
        function add(lane, msg, parents, cls) { var id = Math.random().toString(16).slice(2, 5); st.commits.push({ id: id, lane: lane, msg: msg, p: parents, cls: cls }); return id; }
        function checks() {
          var pr = st.pr; pr.checks = 'running'; draw();
          setTimeout(function () { pr.checks = st.bug ? 'fail' : 'pass'; draw(); }, 1100);
        }
        var A = {
          branch: ['🌿 create branch feature/order-size', function () { return st.branch === 'main' && !st.feat; }, function () { st.feat = true; st.base = head('main').id; st.branch = 'feature/order-size'; st.log = 'Branch created from main and checked out in your Git folder. Your edits now stay away from main until review.'; }],
          edit: ['✏️ edit transforms.py', function () { return st.feat && !st.edited && !(st.pr && st.pr.merged); }, function () { st.edited = true; st.bug = box.querySelector('#gb').checked; st.log = 'You added <span class="mono">order_size()</span>' + (st.bug ? ' <b>with a bug</b> (&gt; 500 instead of &gt;= 500).' : '.') + ' The Git folder shows 1 changed file.'; }],
          push: ['⬆ commit & push', function () { return st.edited && !st.pushed; }, function () { add('feat', st.fixed ? 'fix boundary: >= 500' : 'add order_size()', [st.commits.filter(function (c) { return c.lane === 'feat'; }).length ? head('feat').id : st.base]); st.pushed = true; st.log = 'Commit pushed to the remote branch <b>feature/order-size</b> on GitHub. main is untouched.'; if (st.pr) checks(); }],
          pr: ['📬 open pull request', function () { return st.pushed && !st.pr; }, function () { st.pr = { checks: 'none', approved: false, conflict: st.mate, merged: false }; st.log = 'Pull request #42 <b>feature/order-size → main</b>. The CI workflow starts the unit tests automatically.'; checks(); }],
          mate: ['👩 teammate merges a change to main', function () { return st.feat && !st.mate && !(st.pr && st.pr.merged); }, function () { st.mate = true; add('main', 'teammate: rename status values', [head('main').id], 'mate'); if (st.pr) st.pr.conflict = true; st.log = 'Ben merged his own pull request. It edited the <b>same lines</b> of transforms.py as yours.' + (st.pr ? ' Your PR now says: <b>This branch has conflicts that must be resolved.</b>' : ''); }],
          fix: ['🔧 fix the bug and push', function () { return st.pr && st.pr.checks === 'fail'; }, function () { st.bug = false; st.fixed = true; add('feat', 'fix boundary: >= 500', [head('feat').id]); st.log = 'You fixed the boundary and pushed. The checks run again on the new commit.'; checks(); }],
          resolve: ['🧩 resolve conflict', function () { return st.pr && st.pr.conflict && !st.pr.merged; }, function () { st.pr.conflict = false; add('feat', 'merge main into feature', [head('feat').id, head('main').id], 'merge'); st.log = 'You pulled main into your branch, kept both changes in the editor, committed and pushed. Checks run again.'; checks(); }],
          approve: ['✅ reviewer approves', function () { return st.pr && !st.pr.approved && st.pr.checks !== 'none' && !st.pr.merged; }, function () { st.pr.approved = true; st.log = 'Ben reviewed the diff and approved. A review catches what tests do not: naming, readability, a missing test.'; }],
          merge: ['🔀 merge', function () { return st.pr && !st.pr.merged; }, function () {
            var p = st.pr;
            if (p.checks !== 'pass' || !p.approved || p.conflict) { st.log = '⛔ <b>Merging is blocked</b> by the branch protection rule on main: ' + [p.checks !== 'pass' ? 'required check <span class="mono">unit-tests</span> has not passed' : '', !p.approved ? 'one approving review is required' : '', p.conflict ? 'the branch has conflicts' : ''].filter(Boolean).join(', ') + '.'; return; }
            p.merged = true; add('main', 'Merge PR #42', [head('main').id, head('feat').id], 'merge'); st.branch = 'main'; st.log = 'Merged. main now contains <span class="mono">order_size()</span>. The CD workflow deploys main to staging.'; }],
          pull: ['⬇ update prod Git folder', function () { return st.pr && st.pr.merged && st.prod !== head('main').id; }, function () { st.prod = head('main').id; st.log = 'The production Git folder was updated to the new main commit (a CI step can do this with the Repos API: <span class="mono">PATCH /api/2.0/repos/{id}</span> with <span class="mono">{"branch": "main"}</span>). Jobs that point at this folder now run the new code.'; }]
        };
        function draw() {
          var ac = box.querySelector('#ga');
          ac.innerHTML = Object.keys(A).map(function (k) { return '<button class="btn' + (k === 'merge' ? ' acc' : '') + '" data-a="' + k + '"' + (A[k][1]() ? '' : ' disabled') + '>' + A[k][0] + '</button>'; }).join('') +
            '<label><input type="checkbox" id="gb"' + (st.bug ? ' checked' : '') + '> my edit has a bug</label><button class="btn" id="g0">↺</button>';
          ac.querySelectorAll('[data-a]').forEach(function (b) { b.onclick = function () { A[b.dataset.a][2](); draw(); }; });
          ac.querySelector('#g0').onclick = function () { reset(); draw(); };
          // graph
          var X = 70, Y = { main: 38, feat: 104 }, pos = {}, svg = '';
          st.commits.forEach(function (c, i) { pos[c.id] = { x: 70 + i * X, y: Y[c.lane] }; });
          var W = 70 + st.commits.length * X + 120;
          st.commits.forEach(function (c) {
            c.p.forEach(function (pid, k) {
              var a = pos[pid], b = pos[c.id], cls = c.lane === 'feat' || (k === 1 && c.lane === 'main') ? 'feat' : 'main';
              if (c.cls === 'mate') cls = 'mate';
              svg += '<path class="ln ' + cls + '" d="M' + a.x + ' ' + a.y + ' C ' + (a.x + 35) + ' ' + a.y + ', ' + (b.x - 35) + ' ' + b.y + ', ' + b.x + ' ' + b.y + '"/>';
            });
          });
          st.commits.forEach(function (c) {
            var p = pos[c.id];
            svg += '<circle r="11" cx="' + p.x + '" cy="' + p.y + '" class="' + (c.cls || c.lane) + '"/><text x="' + (p.x - 16) + '" y="' + (p.y + (c.lane === 'main' ? -17 : 28)) + '">' + c.id + '</text>';
          });
          var hm = pos[head('main').id];
          svg += '<text class="br" x="0" y="' + (Y.main + 5) + '" fill="#2a6fb0" style="fill:#2a6fb0">main</text>';
          if (st.feat) svg += '<text class="br" x="0" y="' + (Y.feat + 5) + '" style="fill:#d1682e">feat</text>';
          svg += '<text x="' + (hm.x + 18) + '" y="' + (Y.main + 4) + '">🏭 prod folder @ ' + st.prod + '</text>';
          box.querySelector('#gg').innerHTML = '<svg class="dv-git" viewBox="-6 0 ' + Math.max(W, 700) + ' 140" style="max-height:150px">' + svg + '</svg>';
          // PR panel
          var p = st.pr, pp = box.querySelector('#gp');
          if (!p) pp.innerHTML = '<div class="dv-pr"><h4>No pull request yet</h4><div class="dv-small">Branch protection on <b>main</b>: required check <span class="mono">unit-tests</span>, 1 approving review, no conflicts.</div></div>';
          else {
            var ck = p.checks === 'running' ? '<span class="dv-pill run">running…</span>' : p.checks === 'pass' ? '<span class="dv-pill ok">passed</span>' : p.checks === 'fail' ? '<span class="dv-pill bad">failed</span>' : '<span class="dv-pill off">waiting</span>';
            pp.innerHTML = '<div class="dv-pr"><h4>' + (p.merged ? '🟣 Merged' : '🟢 Open') + ' · #42 add order_size() <span class="dv-small">feature/order-size → main</span></h4>' +
              '<div class="dv-check">⚙️ <span class="mono">unit-tests</span> (GitHub Actions: pytest) ' + ck + '</div>' +
              (p.checks === 'fail' ? '<div class="dv-small mono" style="color:var(--red)">FAILED tests/test_transforms.py::test_order_size_boundaries<br>! Row(net_amount=500.0, size=\'medium\')  expected \'large\'</div>' : '') +
              '<div class="dv-check">👀 review ' + (p.approved ? '<span class="dv-pill ok">approved by ben</span>' : '<span class="dv-pill wait">required</span>') + '</div>' +
              '<div class="dv-check">🧩 conflicts ' + (p.conflict ? '<span class="dv-pill bad">transforms.py</span>' : '<span class="dv-pill ok">none</span>') + '</div></div>';
          }
          // diff
          var d = box.querySelector('#gd');
          d.innerHTML = st.edited ? '<div class="dv-diff"><div class="h">src/retail_etl/transforms.py</div><div>@@ def order_size(amount_col: str) -&gt; Column:</div><div>     a = F.col(amount_col)</div><div class="a">+    return (F.when(a.isNull(), "unknown")</div><div class="a ' + '">+            .when(a ' + (st.bug ? '&gt;' : '&gt;=') + ' 500, "large")' + (st.bug ? '   <b style="color:var(--red)">← bug</b>' : '') + '</div><div class="a">+            .when(a &gt;= 100, "medium")</div><div class="a">+            .otherwise("small"))</div></div>' : '<div class="dv-small">No changes yet. The Git folder dialog would say "No changes".</div>';
          box.querySelector('#gv').innerHTML = st.log;
          box.querySelector('#gv').className = 'verdict' + (/⛔/.test(st.log) ? ' bad' : st.pr && st.pr.merged ? ' good' : '');
        }
        draw();
      },
      function (el) {
        el.appendChild(h(title('Two common <em>branching strategies</em>') +
          '<table class="tbl xt"><tr><th></th><th>Trunk-based (feature branches)</th><th>Gitflow</th></tr>' +
          '<tr><td><b>Long-lived branches</b></td><td><span class="mono">main</span> only</td><td><span class="mono">main</span> + <span class="mono">develop</span> (+ release/*, hotfix/*)</td></tr>' +
          '<tr><td><b>Feature work</b></td><td>short branches, merged in hours or days</td><td>feature/* off develop</td></tr>' +
          '<tr><td><b>Release</b></td><td>tag a commit on main (<span class="mono">v1.4.0</span>)</td><td>release branch, merged to main and tagged</td></tr>' +
          '<tr><td><b>CI trigger</b></td><td>PR to main: tests · push to main: deploy staging · tag: deploy prod</td><td>PR to develop: tests · release branch: staging · main: prod</td></tr>' +
          '<tr><td><b>Good for</b></td><td>small teams, frequent releases</td><td>scheduled releases, several versions in support</td></tr></table>' +
          '<div class="callout sk thin"><b>Databricks Git folders</b> (formerly Repos) give you clone, pull, commit &amp; push, branch create/switch, a visual diff, and merge/rebase/conflict resolution in the workspace. Reviews and approvals happen in your Git provider (GitHub, GitLab, Azure DevOps, Bitbucket). Git credentials: a provider token or the GitHub app, stored per user in <b>Settings → Linked accounts</b>.</div>'));
      },
      function (el, api) {
        el.appendChild(h(title('Quick check')));
        el.appendChild(api.quiz({ id: 'dv-git', q: 'Where does a team review and approve a change made in a Databricks Git folder?',
          options: ['In the Git folder dialog, with the Approve button', 'In a pull request at the Git provider (for example GitHub), before it is merged to main', 'In the job run page', 'In Catalog Explorer'], correct: 1,
          why: 'The Git folder commits and pushes your branch. Code review, required checks and branch protection live in the Git provider, in the pull request.' }));
      }
    ]
  });
})();
