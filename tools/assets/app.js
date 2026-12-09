/* databricksedu: the in-notebook app (home, slides, document view). */
(function () {
  var D = window.DBE, cfg = D.cfg || {}, root = document.getElementById('dbe');
  // the page as it was served (before rendering), so it can be reopened in a full browser tab
  var SRC = '<!DOCTYPE html>' + document.documentElement.outerHTML;
  var START = window.DBE_START || {};
  if (START.route) cfg.route = START.route;
  if (cfg.web && location.hash.length > 1) cfg.route = decodeURIComponent(location.hash.slice(1));
  if (START.page) { cfg.bar = false; cfg.page = true; }
  if (cfg.page) root.classList.add('page');
  var CTA_URL = 'https://goldhandacademy.com';
  var mods = {}, cats = {};
  D.categories.forEach(function (c) {
    cats[c.id] = c;
    c.modules.forEach(function (m, n) { m.cat = c; m.pos = n; mods[m.id] = m; });
  });
  var crs = {}, trk = {}, xtr = {};
  (D.courses || []).forEach(function (c) {
    crs[c.id] = c;
    var pseudo = { id: c.id, title: c.short || c.title, icon: c.icon, modules: c.modules, course: c };
    c.modules.forEach(function (m, n) { m.cat = pseudo; m.pos = n; mods[m.id] = m; });
  });
  (D.courses || []).forEach(function (c) { c.list = c.items.map(function (it) { return { it: it, m: mods[it.id] }; }).filter(function (x) { return x.m; }); });
  (D.tracks || []).forEach(function (t) { trk[t.id] = t; });
  (D.extras || []).forEach(function (x) { xtr[x.id] = x; });
  var S = { view: (D.tracks || []).length ? 'academy' : 'library', cat: D.categories[0].id, q: '', mod: null, mode: 'slides', idx: 0, slides: [], data: null, track: null, course: null };
  var cache = {};

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
  function $(id) { return document.getElementById(id); }
  function showErr(msg) { var e = $('err'); e.style.display = 'block'; e.textContent = 'databricksedu: ' + msg; }
  window.onerror = function (m, src, line) { showErr(m + ' (line ' + line + ')'); };

  root.innerHTML =
    '<div class="top">' +
      '<button class="brand" id="bHome" title="All modules"><span class="lg">🎓</span><span>databricks<em>edu</em></span></button>' +
      '<div class="crumb" id="crumb"></div>' +
      '<div class="seg" id="seg" style="display:none"><button id="bSlides" class="on">🎞️ Slides</button><button id="bDoc">📄 Document</button></div>' +
      '<button class="hbtn" id="bOver" title="Slide overview (O)" style="display:none">▦</button>' +
      '<button class="hbtn pri" id="bSave" style="display:none">💾 Save to workspace</button>' +
      '<button class="hbtn" id="bSize" title="Window height">↕</button>' +
      '<button class="hbtn" id="bFull" title="Full screen (F)">⛶ Full screen</button>' +
    '</div><div id="bar"></div>' +
    '<div id="main">' +
      '<div id="home"></div>' +
      '<div id="player">' +
        '<section id="slides"><div class="stage" id="stage"></div>' +
          '<div class="controls"><button class="nav" id="prev" title="Previous (←)">←</button><div class="dots" id="dots"></div>' +
          '<span class="hint">← → to move · O overview · D document</span><span class="count" id="count"></span>' +
          '<button class="nav next" id="next" title="Next (→)">Next →</button></div>' +
          '<div id="overview"><div class="ogrid" id="ogrid"></div></div></section>' +
        '<section id="doc"><nav id="toc"></nav><div id="docScroll"></div></section>' +
      '</div>' +
      '<div id="modal"></div><div id="err"></div>' +
    '</div>';

  // ---------------------------------------------------------------- content loading
  function inflate(b64) {
    var bin = atob(b64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (typeof DecompressionStream === 'undefined') {
      return Promise.reject(new Error('this browser cannot unpack the content. Run databricksedu.start(compress=False) instead.'));
    }
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return new Response(stream).text().then(JSON.parse);
  }
  function load(id) {
    if (cache[id]) return Promise.resolve(cache[id]);
    var c = D.content[id];
    if (!c) return Promise.reject(new Error('no content for ' + id));
    return (c.j ? Promise.resolve(c.j) : inflate(c.z)).then(function (data) { cache[id] = data; return data; });
  }

  // ---------------------------------------------------------------- helpers
  function copyText(text, btn) {
    function done() { if (btn) { var t = btn.textContent; btn.textContent = 'copied ✓'; setTimeout(function () { btn.textContent = t; }, 1400); } }
    function fallback() {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); done(); } catch (e) { }
      ta.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }
  function wire(el) {
    el.querySelectorAll('.code').forEach(function (c) {
      var b = c.querySelector('.copy');
      if (b) b.onclick = function () { copyText(c.querySelector('pre').innerText, b); };
    });
    el.querySelectorAll('.dbx>*').forEach(function (n, i) { n.style.setProperty('--i', i); });
  }
  function confetti() {
    var e = ['🎉', '✨', '🎊', '⭐', '🧡', '💜'];
    for (var i = 0; i < 36; i++) {
      var s = document.createElement('div');
      s.className = 'confetti'; s.textContent = e[i % e.length];
      s.style.left = Math.random() * 100 + '%'; s.style.animationDelay = Math.random() * .8 + 's';
      root.appendChild(s);
      setTimeout(function (n) { return function () { n.remove(); }; }(s), 3600);
    }
  }
  function ctaHtml(strong) {
    return '<div class="cta"><span class="big">🎯</span><div><b>' + (strong ? 'Ready to test yourself?' : 'Preparing for a certification?') +
      '</b><br><span>Practice exams are available at GoldHandAcademy.com</span></div>' +
      '<a href="' + CTA_URL + '" target="_blank" rel="noopener">Practice exams →</a></div>';
  }

  // ---------------------------------------------------------------- home
  function chips(m) {
    var c = [];
    if (m.level) c.push(esc(m.level));
    if (m.minutes) c.push('⏱ ' + m.minutes + ' min');
    c.push('🎞️ ' + m.slides + ' slides');
    if (m.demo) c.push('🧪 demo');
    if (m.exercises) c.push('✍️ ' + m.exercises + ' exercise' + (m.exercises > 1 ? 's' : ''));
    if (m.quiz) c.push('🎯 quiz');
    return c.map(function (x) { return '<span>' + x + '</span>'; }).join('');
  }
  function card(m, i) {
    return '<div class="mcard" data-id="' + m.id + '" style="--i:' + i + '"><div class="mh"><div class="mi">' + m.icon + '</div>' +
      '<div class="mt">' + esc(m.title) + '</div></div><div class="ms">' + esc(m.summary) + '</div>' +
      '<div class="mchips">' + chips(m) + '</div><div class="mact">' +
      '<button class="go" data-a="slides">▶ Start</button><button data-a="doc">📖 Read</button><button data-a="save">💾 Save</button></div></div>';
  }
  // ---------------------------------------------------------------- academy views
  var KIND = { lesson: ['📖', 'Lesson'], demo: ['🧪', 'Demo'], lab: ['✍️', 'Lab'], exam: ['🎓', 'Exam prep'], setup: ['🏫', 'Setup'] };
  function hours(c) { var h = c.hours || Math.round(c.minutes / 6) / 10; return h < 1 ? '~' + Math.round(h * 60) + ' min' : '~' + h + ' h'; }
  function tabsHtml() {
    var t = [['academy', '🎓 Academy'], ['library', '📚 Module library'], ['storyboards', '🗺️ Storyboards'], ['exams', '🎯 Exam prep']];
    if (!(D.tracks || []).length) t = t.filter(function (x) { return x[0] !== 'academy'; });
    var on = S.view === 'track' || S.view === 'course' ? 'academy' : S.view;
    return '<div class="tabs">' + t.map(function (x) { return '<button class="tab' + (x[0] === on ? ' on' : '') + '" data-view="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';
  }
  function heroHtml(title, text, stats) {
    return '<div class="hhero"><div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div><div><h1>' + title + '</h1><p>' + text + '</p>' +
      (stats ? '<div class="hstats">' + stats.map(function (x) { return '<span>' + x + '</span>'; }).join('') + '</div>' : '') + '</div></div>';
  }
  function courseCard(c, i) {
    var labs = c.list.filter(function (x) { return x.it.kind === 'lab' || x.m.exercises; }).length;
    return '<div class="ccard" data-course="' + c.id + '" style="--i:' + i + '"><div class="cnum">' + (i + 1) + '</div><div class="mh"><div class="mi">' + c.icon + '</div><div class="mt">' + esc(c.title) + '</div></div>' +
      '<div class="ms">' + esc(c.summary) + '</div><div class="mchips"><span>' + esc(c.level) + '</span><span>⏱ ' + hours(c) + '</span><span>📚 ' + c.list.length + ' notebooks</span>' +
      (labs ? '<span>✍️ ' + labs + ' labs</span>' : '') + '</div><div class="mact"><button class="go">Open the course →</button></div></div>';
  }
  function xcard(x) {
    return '<a class="xcard" href="' + esc(x.url) + '" target="' + (cfg.web ? '_self' : '_blank') + '" rel="noopener"><span class="xi">' + x.icon +
      '</span><span><b>' + esc(x.title) + '</b><small>' + esc(x.desc) + '</small></span><span class="xgo">Open ↗</span></a>';
  }
  function academyHtml() {
    var nc = (D.courses || []).length, mins = (D.courses || []).reduce(function (a, c) { return a + c.minutes; }, 0);
    var h = heroHtml('databricks<em>edu</em> Academy', 'Learning paths for Databricks, built like real courses: lessons with animated slides, interactive simulators, ' +
      'hands-on labs on your own data, and exam preparation. Pick a track, open a course, and install it in your workspace with one command.',
      ['🧭 ' + D.tracks.length + ' tracks', '🎓 ' + nc + ' courses', '⏱ ~' + Math.round(mins / 60) + ' hours', '📚 ' + Object.keys(mods).length + ' modules', 'v' + esc(D.version)]);
    h += '<div class="tracks">' + D.tracks.map(function (t, i) {
      var cs = t.courses.map(function (id) { return crs[id]; }).filter(Boolean);
      var m = cs.reduce(function (a, c) { return a + c.minutes; }, 0);
      return '<div class="tcard" data-track="' + t.id + '" style="--i:' + i + '"><div class="ti">' + t.icon + '</div><h3>' + esc(t.title) + '</h3><p>' + esc(t.desc) + '</p>' +
        (t.levels && t.levels.length ? t.levels.map(function (lv) {
          return '<div class="tlvl">' + (lv.icon || '') + ' ' + esc(lv.title) + '</div><ol>' + lv.courses.map(function (id) { return crs[id]; }).filter(Boolean)
            .map(function (c) { return '<li>' + c.icon + ' ' + esc(c.title) + '</li>'; }).join('') + '</ol>';
        }).join('') : '<ol>' + cs.map(function (c) { return '<li>' + c.icon + ' ' + esc(c.title) + '</li>'; }).join('') + '</ol>') +
        '<div class="mchips"><span>🎓 ' + cs.length + ' courses</span><span>⏱ ~' + Math.round(m / 60) + ' h</span></div><button class="tgo">Start the track →</button></div>';
    }).join('') + '</div>';
    h += '<div class="how"><div><i>1</i><span>Pick a course and read or play its lessons right here.</span></div><div><i>2</i><span>Press <b>Start this course</b>: three commands install every notebook in your Databricks workspace.</span></div>' +
      '<div><i>3</i><span>Run <b>00 - Classroom Setup</b>: it creates your schema, volume and data. Then lesson by lesson, lab by lab.</span></div><div><i>4</i><span>Finish with the exam-prep notebook, then practice exams.</span></div></div>';
    return h;
  }
  function trackHtml(t) {
    var cs = t.courses.map(function (id) { return crs[id]; }).filter(Boolean);
    var h = '<div class="back"><button data-view="academy">← All tracks</button></div>' +
      heroHtml(t.icon + ' ' + esc(t.title) + ' track', esc(t.desc), [cs.length + ' courses', '⏱ ~' + Math.round(cs.reduce(function (a, c) { return a + c.minutes; }, 0) / 60) + ' hours']);
    if (t.levels && t.levels.length) {
      t.levels.forEach(function (lv) {
        var lc = lv.courses.map(function (id) { return crs[id]; }).filter(Boolean);
        if (!lc.length) return;
        var lm = lc.reduce(function (a, c) { return a + c.minutes; }, 0);
        h += '<div class="lvl"><div class="lvlh"><span class="lvli">' + (lv.icon || '') + '</span><div><h2>' + esc(lv.title) + '</h2>' +
          (lv.desc ? '<p>' + esc(lv.desc) + '</p>' : '') + '</div><div class="mchips"><span>🎓 ' + lc.length + (lc.length === 1 ? ' course' : ' courses') +
          '</span><span>⏱ ~' + Math.round(lm / 60) + ' h</span></div></div>' +
          '<div class="gtitle">Courses, in order</div><div class="grid">' + lc.map(courseCard).join('') + '</div>' +
          (lv.exam && mods[lv.exam] ? '<div class="gtitle">🎯 Certification</div><div class="grid">' + card(mods[lv.exam], 0) + '</div>' : '') + '</div>';
      });
    } else {
      h += '<div class="gtitle">Courses, in order</div><div class="grid">' + cs.map(courseCard).join('') + '</div>';
    }
    var sb = (t.storyboards || []).map(function (id) { return xtr[id]; }).filter(Boolean);
    if (sb.length) h += '<div class="gtitle">🗺️ Storyboards for this track</div><div class="xtras">' + sb.map(xcard).join('') + '</div>';
    if (!(t.levels && t.levels.length) && t.exam && mods[t.exam]) h += '<div class="gtitle">🎯 Certification</div><div class="grid">' + card(mods[t.exam], 0) + '</div>';
    return h;
  }
  function startCmd(c) { return 'import databricksedu\ndatabricksedu.install_course("' + c.id + '")'; }
  function courseHtml(c) {
    var t = trk[c.track], s = c.setup || {};
    var h = '<div class="back"><button data-view="track" data-id="' + c.track + '">← ' + (t ? t.icon + ' ' + esc(t.title) + ' track' : 'Back') + '</button></div>';
    h += '<div class="chero"><div class="hhero"><div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div><div><div class="kick">' + (t ? esc(t.title) + ' track' + (c.level_title ? ' · ' + esc(c.level_title) : '') : '') + '</div>' +
      '<h1>' + c.icon + ' ' + esc(c.title) + '</h1><p>' + esc(c.summary) + '</p><div class="hstats"><span>' + esc(c.level) + '</span><span>⏱ ' + hours(c) + '</span><span>📚 ' + c.list.length + ' notebooks</span>' +
      '<span>🏫 Classroom Setup with seeded data</span></div></div></div>' +
      '<div class="startbox"><h3>▶ Start this course</h3><p>In a Databricks notebook (serverless is fine):</p>' +
      '<div class="cmd"><code>%pip install databricksedu</code><button data-copy="%pip install databricksedu">copy</button></div>' +
      '<div class="cmd"><code>' + esc(startCmd(c)).replace('\n', '<br>') + '</code><button data-copy="' + esc(startCmd(c)) + '">copy</button></div>' +
      '<p class="small">Installs ' + (c.list.length + 1) + ' notebooks into <b>/Workspace/Users/&lt;you&gt;/databricksedu/' + esc(c.title) + '/</b>. Open <b>00 - Classroom Setup</b> first. ' +
      'Optional: <code>catalog="main", schema="my_lab"</code>.</p>' +
      (c.list.length ? '<button class="tgo" data-play="' + c.list[0].m.id + '">Or preview the first lesson here →</button>' : '') + '</div></div>';
    h += '<div class="cgrid"><div>';
    if (c.about_html) h += '<div class="dbx cabout">' + c.about_html + '</div>';
    h += '<div class="gtitle">Syllabus</div><div class="syl">';
    h += '<div class="srow setup"><span class="sn">00</span><span class="sk">🏫 Setup</span><span class="st"><b>Classroom Setup</b><small>Creates schema <code>' + esc(s.schema) + '</code>, volume <code>' + esc(s.volume) +
      '</code> and the course data. Runs at the top of every notebook.</small></span><span class="sm"></span></div>';
    c.list.forEach(function (x) {
      var k = KIND[x.it.kind] || KIND.lesson, m = x.m;
      h += '<div class="srow k-' + x.it.kind + '" data-id="' + m.id + '"><span class="sn">' + String(x.it.n).padStart(2, '0') + '</span><span class="sk">' + k[0] + ' ' + k[1] + '</span>' +
        '<span class="st"><b>' + m.icon + ' ' + esc(m.title) + '</b><small>' + esc(m.summary) + '</small></span><span class="sm">' + m.minutes + ' min' +
        (m.exercises ? '<br>+ lab' : '') + '</span><span class="sa"><button data-a="slides">▶</button><button data-a="doc">📖</button></span></div>';
    });
    h += '</div></div><div class="cside">';
    if ((c.outcomes || []).length) h += '<div class="sbox"><h4>🎯 You will be able to</h4><ul>' + c.outcomes.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ul></div>';
    if ((c.prerequisites || []).length) h += '<div class="sbox"><h4>🧰 Before you start</h4><ul>' + c.prerequisites.map(function (o) { return '<li>' + esc(o) + '</li>'; }).join('') + '</ul></div>';
    var ds = (s.datasets || []).map(function (n) { return D.datasets && D.datasets[n]; }).filter(Boolean);
    h += '<div class="sbox"><h4>🏫 Classroom data</h4>' + ds.map(function (d) { return '<p><b>' + d.icon + ' ' + esc(d.title) + '</b><br><small>' + esc(d.summary) + '</small></p>'; }).join('') +
      ((s.files || []).length ? '<p><b>📂 Landing files</b><br><small>' + s.files.map(function (f) { return esc(s.volume + '/' + f.folder) + ' (' + (f.n_files || 1) + ' ' + (f.fmt || 'csv').toUpperCase() + ')'; }).join(', ') + '</small></p>' : '') +
      ((s.extra_files || []).length ? '<p><b>🧩 Hand-made files</b><br><small>' + s.extra_files.map(esc).join(', ') + '</small></p>' : '') +
      ((s.workspace_files || []).length ? '<p><b>🗂️ Project files</b><br><small>' + s.workspace_files.map(esc).join(', ') + '</small></p>' : '') +
      (s.notes_html ? '<details><summary>What we generate, and why</summary><div class="dbx">' + s.notes_html + '</div></details>' : '') + '</div>';
    var sb = (c.storyboards || []).map(function (id) { return xtr[id.split('#')[0]]; }).filter(Boolean);
    if (sb.length) h += '<div class="sbox"><h4>🗺️ Storyboards</h4>' + sb.map(function (x) { return '<a class="slink" href="' + esc(x.url) + '" target="' + (cfg.web ? '_self' : '_blank') + '">' + x.icon + ' ' + esc(x.title) + ' ↗</a>'; }).join('') + '</div>';
    if (c.exam && mods[c.exam]) h += '<div class="sbox"><h4>🎓 Certification</h4><a class="slink" data-play="' + c.exam + '">' + mods[c.exam].icon + ' ' + esc(mods[c.exam].title) + '</a></div>';
    h += '</div></div>';
    return h;
  }
  function storyboardsHtml() {
    return heroHtml('🗺️ Storyboards', 'Interactive boards you can pan, zoom and present: every frame opens a window with steps, simulators and questions. ' +
      'The same frames are embedded in the lessons.', [(D.extras || []).length + ' boards and animations']) + '<div class="xtras">' + (D.extras || []).map(xcard).join('') + '</div>';
  }
  function examsHtml() {
    var c = D.categories.filter(function (x) { return x.cta; })[0];
    return heroHtml('🎯 Exam prep', 'What each Databricks certification covers, what to know per domain, and a study plan. Every course ends with an exam-prep notebook too.') +
      (c ? '<div class="grid">' + c.modules.map(card).join('') + '</div>' : '') + '<div class="hfoot">' + ctaHtml(true) + '</div>';
  }
  function wireHome(home) {
    home.querySelectorAll('[data-view]').forEach(function (b) {
      b.onclick = function () { var v = b.getAttribute('data-view'); if (v === 'track') S.track = b.getAttribute('data-id'); S.view = v; S.q = ''; renderHome(); $('home').scrollTop = 0; };
    });
    home.querySelectorAll('[data-track]').forEach(function (b) { b.onclick = function () { S.track = b.getAttribute('data-track'); S.view = 'track'; renderHome(); $('home').scrollTop = 0; }; });
    home.querySelectorAll('[data-course]').forEach(function (b) { b.onclick = function () { S.course = crs[b.getAttribute('data-course')]; S.view = 'course'; renderHome(); $('home').scrollTop = 0; }; });
    home.querySelectorAll('[data-copy]').forEach(function (b) { b.onclick = function () { copyText(b.getAttribute('data-copy'), b); }; });
    home.querySelectorAll('[data-play]').forEach(function (b) { b.onclick = function () { openModule(b.getAttribute('data-play'), 'slides'); }; });
    home.querySelectorAll('.srow[data-id]').forEach(function (r) {
      r.onclick = function (e) { var a = e.target.getAttribute && e.target.getAttribute('data-a'); openModule(r.getAttribute('data-id'), a === 'doc' ? 'doc' : 'slides'); };
    });
    home.querySelectorAll('.mcard').forEach(function (c) {
      var id = c.getAttribute('data-id');
      c.onclick = function (e) {
        var a = e.target.getAttribute && e.target.getAttribute('data-a');
        if (a === 'save') return saveDialog(id);
        openModule(id, a === 'doc' ? 'doc' : 'slides');
      };
    });
  }
  function renderHome() {
    if (S.view === 'library') return renderLibrary();
    var h = '<div class="dbx" style="max-width:none">' + tabsHtml();
    if (S.view === 'track' && trk[S.track]) h += trackHtml(trk[S.track]);
    else if (S.view === 'course' && S.course) h += courseHtml(S.course);
    else if (S.view === 'storyboards') h += storyboardsHtml();
    else if (S.view === 'exams') h += examsHtml();
    else { S.view = 'academy'; h += academyHtml(); }
    h += '</div>';
    var home = $('home');
    home.innerHTML = h;
    wireHome(home);
    setCrumb();
    syncHash();
  }
  function syncHash() {
    if (!cfg.web) return;
    try { var r = '#' + route(); if (location.hash !== r) history.replaceState(null, '', r); } catch (e) { }
  }
  function setCrumb() {
    var c = $('crumb');
    if (S.view === 'track' && trk[S.track]) c.innerHTML = 'Academy › <b>' + esc(trk[S.track].title) + '</b>';
    else if (S.view === 'course' && S.course) c.innerHTML = 'Academy › ' + esc((trk[S.course.track] || {}).title || '') + ' › <b>' + esc(S.course.short || S.course.title) + '</b>';
    else c.innerHTML = '';
  }
  function renderLibrary() {
    var total = Object.keys(mods).length, h = '';
    h += '<div class="dbx" style="max-width:none">' + tabsHtml() + '<div class="hhero"><div class="blob b1"></div><div class="blob b2"></div><div class="blob b3"></div><div>' +
      '<h1>databricks<em>edu</em></h1><p>' + (cfg.web
        ? 'Bite-sized Databricks lessons: animated slides, readable notes, hands-on notebooks with exercises, and seeded demo data. ' +
          'Read them here, or run <code>%pip install databricksedu</code> in a Databricks notebook to open them there and save every lesson to your workspace.'
        : 'Bite-sized Databricks lessons that run inside your notebook: animated slides, readable notes, ' +
          'hands-on notebooks with exercises, and seeded demo data. Pick a module and press <b>Start</b>.') + '</p>' +
      '<div class="hstats"><span>📚 ' + total + ' modules</span><span>🗂️ ' + D.categories.length + ' categories</span>' +
      '<span>🧪 seeded demo data</span><span>v' + esc(D.version) + '</span></div></div></div>';
    h += '<div class="hrow"><div class="cats">' + D.categories.map(function (c) {
      return '<button class="cat' + (c.id === S.cat && !S.q ? ' on' : '') + '" data-cat="' + c.id + '">' + c.icon + ' ' + esc(c.title) + ' <i>' + c.modules.length + '</i></button>';
    }).join('') + '</div><input id="q" placeholder="🔎 Search all modules" value="' + esc(S.q) + '"></div>';
    var list, cat = cats[S.cat];
    if (S.q) {
      var needle = S.q.toLowerCase();
      list = Object.keys(mods).map(function (k) { return mods[k]; }).filter(function (m) {
        return (m.title + ' ' + m.summary + ' ' + (m.tags || []).join(' ') + ' ' + m.group).toLowerCase().indexOf(needle) >= 0;
      });
      h += '<div class="cdesc">' + list.length + ' module(s) match “' + esc(S.q) + '”</div>';
    } else {
      list = cat.modules;
      h += '<div class="cdesc"><span>' + esc(cat.desc) + '</span><button data-savecat="' + cat.id + '">💾 Save this whole track</button></div>';
    }
    if (!list.length) h += '<div class="empty">Nothing found. Try another word.</div>';
    var group = null, i = 0;
    list.forEach(function (m) {
      var g = S.q ? m.cat.title : (m.group || '');
      if (g !== group) { if (group !== null) h += '</div>'; group = g; if (g) h += '<div class="gtitle">' + esc(g) + '</div>'; h += '<div class="grid">'; }
      h += card(m, i++);
    });
    if (group !== null) h += '</div>';
    h += '<div class="hfoot">' + ctaHtml(!S.q && cat.cta) + '<div class="pip"><b>Take it with you</b><br>Every module saves to your Databricks workspace as notebooks.' +
      (cfg.web ? '<code>%pip install databricksedu</code>' : '') + '<code>databricksedu.save("all")</code></div></div></div>';
    var home = $('home');
    home.innerHTML = h;
    syncHash();
    home.querySelectorAll('.tab').forEach(function (b) { b.onclick = function () { S.view = b.getAttribute('data-view'); S.q = ''; renderHome(); }; });
    $('crumb').innerHTML = '';
    home.querySelectorAll('.cat').forEach(function (b) { b.onclick = function () { S.cat = b.getAttribute('data-cat'); S.q = ''; renderHome(); }; });
    home.querySelectorAll('.mcard').forEach(function (c) {
      var id = c.getAttribute('data-id');
      c.onclick = function (e) {
        var a = e.target.getAttribute && e.target.getAttribute('data-a');
        if (a === 'save') return saveDialog(id);
        openModule(id, a === 'doc' ? 'doc' : 'slides');
      };
    });
    var sc = home.querySelector('[data-savecat]');
    if (sc) sc.onclick = function () { saveDialog(sc.getAttribute('data-savecat')); };
    var qi = $('q'), t = null;
    qi.oninput = function () {
      clearTimeout(t);
      t = setTimeout(function () { S.q = qi.value.trim(); renderHome(); var n = $('q'); n.focus(); n.setSelectionRange(n.value.length, n.value.length); }, 220);
    };
  }
  function showHome() {
    S.mod = null;
    $('player').style.display = 'none'; $('home').style.display = 'block';
    ['seg', 'bOver', 'bSave'].forEach(function (id) { $(id).style.display = 'none'; });
    $('bar').style.width = '0';
    renderHome();
  }

  // ---------------------------------------------------------------- save dialog
  function saveDialog(id) {
    var m = mods[id], c = cats[id], title, items = '', what;
    if (m && m.cat.course) return courseDialog(m.cat.course);
    if (m) {
      title = m.title; what = 'this module';
      items = '<ul>' + m.notebooks.map(function (n) { return '<li>📓 ' + esc(n) + '</li>'; }).join('') + '<li>📝 notes as Markdown</li></ul>';
    } else if (c) { title = c.title; what = 'all ' + c.modules.length + ' modules of this track'; }
    else { id = 'all'; title = 'everything'; what = 'every module'; }
    var cmd = 'import databricksedu\ndatabricksedu.save("' + id + '")', pip = '%pip install databricksedu';
    var h = '<div class="mbox"><h3>💾 Save “' + esc(title) + '” to your workspace</h3>' +
      '<p>Copies ' + what + ' into <b>/Workspace/Users/&lt;you&gt;/databricksedu/</b> as notebooks you can run and edit.</p>' + items;
    if (cfg.bar) h += '<div class="tip">👆 Fastest: in the <b>Save to workspace</b> bar above this window choose <b>' + esc(title) + '</b> and press the button.</div>';
    if (cfg.web) h += '<p>In a Databricks notebook, install the package in the first cell:</p><div class="cmd"><code>' + esc(pip) +
      '</code><button id="mcopy0">copy</button></div><p>then run this in the next cell:</p>';
    else h += '<p>' + (cfg.bar ? 'Or run' : 'Run') + ' this in a notebook cell:</p>';
    h += '<div class="cmd"><code>' + esc(cmd) + '</code><button id="mcopy">copy</button></div>' +
      '<button class="mclose" id="mclose">Close</button></div>';
    var modal = $('modal');
    modal.innerHTML = h; modal.classList.add('on');
    $('mcopy').onclick = function () { copyText(cmd, $('mcopy')); };
    if ($('mcopy0')) $('mcopy0').onclick = function () { copyText(pip, $('mcopy0')); };
    $('mclose').onclick = function () { modal.classList.remove('on'); };
    modal.onclick = function (e) { if (e.target === modal) modal.classList.remove('on'); };
  }

  function courseDialog(c) {
    var pip = '%pip install databricksedu', cmd = startCmd(c);
    var h = '<div class="mbox"><h3>🎓 Install “' + esc(c.title) + '”</h3><p>The lessons of this course are installed together, with the ' +
      '<b>Classroom Setup</b> that creates your schema, volume and data.</p><p>In a Databricks notebook, run:</p>' +
      '<div class="cmd"><code>' + esc(pip) + '</code><button id="mcopy0">copy</button></div><div class="cmd"><code>' + esc(cmd).replace('\n', '<br>') +
      '</code><button id="mcopy">copy</button></div><button class="mclose" id="mclose">Close</button></div>';
    var modal = $('modal');
    modal.innerHTML = h; modal.classList.add('on');
    $('mcopy').onclick = function () { copyText(cmd, $('mcopy')); };
    $('mcopy0').onclick = function () { copyText(pip, $('mcopy0')); };
    $('mclose').onclick = function () { modal.classList.remove('on'); };
    modal.onclick = function (e) { if (e.target === modal) modal.classList.remove('on'); };
  }

  // ---------------------------------------------------------------- player
  function openModule(id, mode, at, vstep) {
    var m = mods[id];
    if (!m) return showErr('unknown module ' + id);
    S.mod = m; S.mode = mode || 'slides'; S.idx = 0;
    $('home').style.display = 'none'; $('player').style.display = 'flex';
    ['seg', 'bSave'].forEach(function (x) { $(x).style.display = ''; });
    if (m.cat.course) S.course = m.cat.course;
    var inCourse = S.course && S.course.list.some(function (x) { return x.m === m; });
    $('crumb').innerHTML = inCourse ? '<a data-crumb="1">' + S.course.icon + ' ' + esc(S.course.short || S.course.title) + '</a> › <b>' + esc(m.title) + '</b>'
      : esc(m.cat.title) + ' › <b>' + esc(m.title) + '</b>';
    var cl = $('crumb').querySelector('[data-crumb]');
    if (cl) cl.onclick = function () { S.view = 'course'; showHome(); };
    $('stage').innerHTML = '<div class="loading">Loading…</div>';
    load(id).then(function (data) {
      if (S.mod !== m) return;
      S.data = data;
      S.slides = data.slides.map(function (s) { return { t: s.t, i: s.i, h: s.h, title: !!s.hero }; });
      if (data.quiz && data.quiz.length) S.slides.push({ t: 'Check yourself', i: '🎯', quiz: true,
        h: '<div class="sec-head"><span class="sec-num">' + String(S.slides.length).padStart(2, '0') + '</span><span class="sec-icon">🎯</span><h2>Check yourself</h2></div><div class="quiz"></div>' });
      S.slides.push({ t: 'Where next?', i: '🎉', fin: true, h: finHtml(m) });
      buildDots(); buildOverview(); buildDoc();
      S.idx = Math.max(0, Math.min(at || 0, S.slides.length - 1));
      setMode(S.mode);
      for (var k = 0; k < (vstep || 0); k++) { var vz = DBXViz.pending($('stage'), 1); if (vz) DBXViz.step(vz, 1); }
    }, function (e) { showErr(e.message); });
  }
  function nextModule(m) {
    if (S.course) {
      var l = S.course.list, i = l.map(function (x) { return x.m; }).indexOf(m);
      if (i >= 0) return l[i + 1] ? l[i + 1].m : null;
    }
    return m.cat.modules[m.pos + 1] || null;
  }
  function finHtml(m) {
    var nx = nextModule(m), h = '<div class="fin"><div class="big">🎉</div><h2>You finished “' + esc(m.title) + '”</h2><p>Nice work. Here is what you can do next.</p><div class="fcards">';
    if (nx) h += '<div class="fcard" data-go="' + nx.id + '"><b>▶ Next: ' + nx.icon + ' ' + esc(nx.title) + '</b><span>' + esc(nx.summary) + '</span></div>';
    h += '<div class="fcard" data-save="1"><b>💾 Save the notebooks</b><span>' + m.notebooks.map(esc).join(' · ') + '</span></div>';
    var inC = S.course && S.course.list.some(function (x) { return x.m === m; });
    if (inC) h += '<div class="fcard" data-home="1"><b>🎓 Back to the course</b><span>' + esc(S.course.title) + ': ' + S.course.list.length + ' notebooks.</span></div></div>';
    else h += '<div class="fcard" data-home="1"><b>🗂️ Back to all modules</b><span>' + esc(m.cat.title) + ' has ' + m.cat.modules.length + ' modules.</span></div></div>';
    return h + ctaHtml(!!m.cat.cta) + '</div>';
  }
  function wireFin(el) {
    el.querySelectorAll('[data-go]').forEach(function (c) { c.onclick = function () { openModule(c.getAttribute('data-go'), 'slides'); }; });
    el.querySelectorAll('[data-save]').forEach(function (c) { c.onclick = function () { saveDialog(S.mod.id); }; });
    el.querySelectorAll('[data-home]').forEach(function (c) { c.onclick = function () { var inC = S.course && S.course.list.some(function (x) { return x.m === S.mod; }); S.view = inC ? 'course' : (m0() ? 'library' : S.view); showHome(); }; });
  }
  function m0() { return S.mod && !S.mod.cat.course; }
  function mountQuiz(el) { dbxQuiz(el, S.data.quiz, function (score, total) { if (score === total) confetti(); }); }
  function buildDots() {
    var dots = $('dots'); dots.innerHTML = '';
    S.slides.forEach(function (s, i) {
      var b = document.createElement('button'); b.title = s.t;
      b.onclick = function () { go(i); }; dots.appendChild(b);
    });
  }
  function buildOverview() {
    var g = $('ogrid'); g.innerHTML = '';
    S.slides.forEach(function (s, i) {
      var c = document.createElement('div'); c.className = 'ocard';
      c.innerHTML = '<div class="n">' + (i + 1) + '</div><div class="i">' + s.i + '</div><div class="t">' + s.t + '</div>';
      c.onclick = function () { $('overview').classList.remove('on'); go(i); };
      g.appendChild(c);
    });
  }
  function renderSlide(dir) {
    var s = S.slides[S.idx], stage = $('stage');
    var el = document.createElement('div');
    el.className = 'slide ' + (dir < 0 ? 'enter-l' : 'enter-r') + (s.title ? ' title' : '');
    el.innerHTML = '<div class="dbx">' + s.h + '</div>';
    stage.innerHTML = ''; stage.appendChild(el);
    wire(el);
    DBXViz.init(el);
    if (s.quiz) mountQuiz(el.querySelector('.quiz'));
    if (s.fin) wireFin(el);
    $('dots').querySelectorAll('button').forEach(function (b, i) { b.classList.toggle('on', i === S.idx); });
    $('count').textContent = (S.idx + 1) + ' / ' + S.slides.length;
    $('bar').style.width = ((S.idx + 1) / S.slides.length * 100) + '%';
    $('next').textContent = S.idx === S.slides.length - 1 ? '✓ Done' : 'Next →';
    syncHash();
  }
  function go(i, dir) {
    if (i < 0 || i >= S.slides.length) return;
    var d = dir || (i < S.idx ? -1 : 1);
    S.idx = i; renderSlide(d);
  }
  function advance(dir) {
    var cur = $('stage').querySelector('.slide');
    var vz = cur && DBXViz.pending(cur, dir);
    if (vz) { DBXViz.step(vz, dir); vz.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
    if (dir > 0 && S.idx === S.slides.length - 1) return showHome();
    go(S.idx + dir, dir);
  }
  function buildDoc() {
    var toc = $('toc'), sc = $('docScroll'), m = S.mod;
    toc.innerHTML = ''; sc.innerHTML = '';
    S.slides.forEach(function (s, i) {
      if (s.fin) return;
      var sec = document.createElement('div');
      sec.className = 'dsec' + (s.title ? ' herosec' : ''); sec.id = 'dsec' + i;
      sec.innerHTML = '<div class="dbx">' + s.h + '</div>';
      sc.appendChild(sec); wire(sec);
      if (s.quiz) mountQuiz(sec.querySelector('.quiz'));
      var a = document.createElement('a');
      a.innerHTML = '<span>' + s.i + '</span><span>' + s.t + '</span>';
      a.onclick = function () { $('raw') && $('raw').remove(); sc.querySelectorAll('.dsec').forEach(function (d) { d.style.display = ''; }); sec.scrollIntoView({ behavior: 'smooth', block: 'start' }); };
      toc.appendChild(a);
    });
    var end = document.createElement('div');
    end.className = 'dsec'; end.innerHTML = '<div class="dbx">' + ctaHtml(!!m.cat.cta) + '</div>';
    sc.appendChild(end);
    var rb = document.createElement('button');
    rb.className = 'rawbtn'; rb.textContent = '⧉ Raw Markdown';
    rb.onclick = function () {
      if ($('raw')) { $('raw').remove(); sc.querySelectorAll('.dsec').forEach(function (d) { d.style.display = ''; }); return; }
      sc.querySelectorAll('.dsec').forEach(function (d) { d.style.display = 'none'; });
      var w = document.createElement('div'); w.id = 'raw';
      w.innerHTML = '<div style="max-width:1000px;margin:0 auto 10px;text-align:right"><button class="rawbtn" style="width:auto;padding:8px 16px" id="rawcopy">copy Markdown</button></div><pre class="rawmd"></pre>';
      w.querySelector('pre').textContent = S.data.md;
      sc.insertBefore(w, sc.firstChild); sc.scrollTop = 0;
      $('rawcopy').onclick = function () { copyText(S.data.md, $('rawcopy')); };
    };
    toc.appendChild(rb);
    sc.onscroll = function () {
      var best = 0, top = sc.getBoundingClientRect().top;
      sc.querySelectorAll('.dsec').forEach(function (d, i) { if (d.getBoundingClientRect().top - top < 120) best = i; });
      toc.querySelectorAll('a').forEach(function (a, i) { a.classList.toggle('on', i === best); });
    };
  }
  function setMode(mode) {
    S.mode = mode;
    $('player').classList.toggle('docmode', mode === 'doc');
    $('bSlides').classList.toggle('on', mode !== 'doc'); $('bDoc').classList.toggle('on', mode === 'doc');
    $('bOver').style.display = mode === 'doc' ? 'none' : '';
    $('overview').classList.remove('on');
    if (mode === 'doc') { $('bar').style.width = '100%'; DBXViz.init($('docScroll'), { autoplay: true }); $('docScroll').onscroll(); }
    else renderSlide(1);
  }

  // ---------------------------------------------------------------- chrome
  $('bHome').onclick = function () { if (!S.mod) { S.view = (D.tracks || []).length ? 'academy' : 'library'; } showHome(); };
  $('bSlides').onclick = function () { setMode('slides'); };
  $('bDoc').onclick = function () { setMode('doc'); };
  $('bOver').onclick = function () { $('overview').classList.toggle('on'); };
  $('bSave').onclick = function () { saveDialog(S.mod.id); };
  $('prev').onclick = function () { advance(-1); };
  $('next').onclick = function () { advance(1); };
  var sizes = [680, 820, 980], H = cfg.height || 820;
  function setH(h) {
    H = h; root.style.height = h + 'px';
    try { if (window.frameElement && window.frameElement.hasAttribute('data-dbe')) window.frameElement.style.height = (h + 4) + 'px'; } catch (e) { }
  }
  if (cfg.page) $('bSize').style.display = 'none'; else setH(H);
  $('bSize').onclick = function () {
    var next = sizes.filter(function (s) { return s > H; })[0] || sizes[0];
    setH(next);
  };
  var fsOk = document.fullscreenEnabled || document.webkitFullscreenEnabled;
  $('bFull').onclick = toggleFs;
  ['fullscreenchange', 'webkitfullscreenchange'].forEach(function (ev) {
    document.addEventListener(ev, function () { root.classList.toggle('fs', !!(document.fullscreenElement || document.webkitFullscreenElement)); });
  });
  function route() {
    if (!S.mod) {
      if (S.view === 'course' && S.course) return 'course/' + S.course.id;
      if (S.view === 'track' && S.track) return 'track/' + S.track;
      if (S.view === 'library') return 'cat/' + S.cat;
      return S.view;
    }
    return S.mode === 'doc' ? 'doc/' + S.mod.id : 'slides/' + S.mod.id + '/' + S.idx;
  }
  function pageHtml() {
    var start = '<script>window.DBE_START=' + JSON.stringify({ route: route(), page: true }) + ';<\/script>';
    return SRC.replace('<script>window.DBE=', start + '<script>window.DBE=');
  }
  function fillScreen() {
    setH(Math.max(H, ((window.screen && screen.availHeight) || 900) - 140));
    try { root.scrollIntoView({ block: 'start' }); } catch (e) { root.scrollIntoView(); }
  }
  // Notebook outputs (Databricks displayHTML) live in an iframe that does not allow full screen.
  // Then offer real links (a click on a link is rarely blocked, unlike window.open from script).
  function fsMenu() {
    var url = null;
    try { url = URL.createObjectURL(new Blob([pageHtml()], { type: 'text/html' })); } catch (e) { }
    var h = '<div class="mbox"><h3>⛶ Full screen</h3>' +
      '<p>The notebook does not let this window go full screen by itself. Pick one:</p>' +
      (url ? '<a class="fsopt" href="' + url + '" target="_blank" rel="noopener" id="fsTab"><b>↗ Open in a new browser tab</b>' +
        '<span>The whole app in its own tab, right where you are now. Press <b>F</b> there for real full screen.</span></a>' : '') +
      '<button class="fsopt" id="fsFill"><b>⤢ Make this window as tall as the screen</b><span>Stays in the notebook. Combine it with the ' +
        'cell\'s own full-screen icon in the Databricks cell toolbar.</span></button>' +
      (url ? '<a class="fsopt" href="' + url + '" download="databricksedu.html" id="fsDl"><b>⬇ Download as an HTML file</b>' +
        '<span>Open it later in any browser, also offline.</span></a>' : '') +
      '<button class="mclose" id="mclose">Close</button></div>';
    var modal = $('modal');
    modal.innerHTML = h; modal.classList.add('on');
    function close() { modal.classList.remove('on'); }
    $('fsFill').onclick = function () { close(); fillScreen(); };
    if (url) { $('fsTab').addEventListener('click', function () { setTimeout(close, 50); }); $('fsDl').addEventListener('click', function () { setTimeout(close, 50); }); }
    $('mclose').onclick = close;
    modal.onclick = function (e) { if (e.target === modal) close(); };
  }
  function toggleFs() {
    if (document.fullscreenElement || document.webkitFullscreenElement) return (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    if (!fsOk) return fsMenu();
    var req = root.requestFullscreen || root.webkitRequestFullscreen, p = null;
    try { p = req.call(root); } catch (e) { return fsMenu(); }
    if (p && p.catch) p.catch(fsMenu);
  }
  document.addEventListener('keydown', function (e) {
    if (/INPUT|TEXTAREA/.test((e.target.tagName || ''))) return;
    if (e.key === 'Escape') { $('modal').classList.remove('on'); $('overview').classList.remove('on'); return; }
    if (!S.mod) return;
    if (e.key === 'd' || e.key === 'D') return setMode(S.mode === 'doc' ? 'slides' : 'doc');
    if (e.key === 'f' || e.key === 'F') return toggleFs();
    if (S.mode === 'doc') return;
    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') { e.preventDefault(); advance(1); }
    else if (e.key === 'ArrowLeft' || e.key === 'PageUp') { e.preventDefault(); advance(-1); }
    else if (e.key === 'o' || e.key === 'O') $('overview').classList.toggle('on');
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(S.slides.length - 1);
  });

  // ---------------------------------------------------------------- start
  var r = String(cfg.route || 'home').split('/');
  if ((r[0] === 'slides' || r[0] === 'doc') && mods[r[1]]) { S.cat = mods[r[1]].cat.id; openModule(r[1], r[0], +r[2] || 0, +r[3] || 0); }
  else {
    if (r[0] === 'cat' && cats[r[1]]) { S.cat = r[1]; S.view = 'library'; }
    else if (r[0] === 'library') S.view = 'library';
    else if (r[0] === 'track' && trk[r[1]]) { S.view = 'track'; S.track = r[1]; }
    else if (r[0] === 'course' && crs[r[1]]) { S.view = 'course'; S.course = crs[r[1]]; }
    else if (r[0] === 'storyboards' || r[0] === 'exams') S.view = r[0];
    showHome();
  }
})();
