/* Bundles storyboard: shared helpers for scenes1-3.js (window.BD).
   yaml(text|lines, opt)  highlighted YAML, one <div class="bd-l" data-n> per line; opt.cls = {lineIndex: 'hl'|'add'|'chg'|'del'|…}
   yamlLine(s)            one highlighted YAML line (no wrapper)
   json(obj, opt)         pretty JSON with coloured keys; opt.mark = {key: cls}
   blockOf(lines, i)      [i, j]: line i and the lines indented under it
   seg(name, opts, val)   a row of toggle buttons; onSeg(box, name, fn)
   alive(el), wait(ms), timeline(el, frames), typeInto(pre, lines, ms, done)
   term(lines)            terminal HTML from ['$ cmd', 'out', '!err', '+ok', '~warn'] */
(function () {
  'use strict';
  var esc = window.Storyboard.esc;
  window.BD_SCENES = window.BD_SCENES || [];

  function val(s) {
    var e = esc(s);
    return e.replace(/("[^"]*"|'[^']*')|(\$\{[^}]+\})|(\{\{[^}]+\}\})|(?<![\w.\-\/])(true|false|null|\d+(?:\.\d+)?)(?![\w.\-\/])/g, function (m, st, ref, tpl, nu) {
      if (st) return '<span class="bd-st">' + st.replace(/(\$\{[^}]+\})/g, '<span class="bd-ref">$1</span>') + '</span>';
      if (ref) return '<span class="bd-ref">' + ref + '</span>';
      if (tpl) return '<span class="bd-tpl">' + tpl + '</span>';
      return '<span class="bd-nu">' + nu + '</span>';
    });
  }
  function yamlLine(line) {
    var cm = '', ci = line.search(/(^|\s)#/);
    if (ci >= 0 && !/^\s*#!/.test(line)) { cm = line.slice(ci); line = line.slice(0, ci); }
    var out, m = /^(\s*)(- )?([\w.\-\/${}]+)(:)(\s.*|)$/.exec(line);
    if (m) out = m[1] + (m[2] ? '<span class="bd-dash">- </span>' : '') + '<span class="bd-key">' + esc(m[3]) + '</span>:' + val(m[5]);
    else { var d = /^(\s*)(- )(.*)$/.exec(line); out = d ? d[1] + '<span class="bd-dash">- </span>' + val(d[3]) : val(line); }
    return out + (cm ? '<span class="bd-cm">' + esc(cm) + '</span>' : '');
  }
  function yaml(text, opt) {
    opt = opt || {};
    var lines = Array.isArray(text) ? text : text.split('\n'), cls = opt.cls || {};
    return lines.map(function (l, i) {
      return '<div class="bd-l' + (cls[i] ? ' ' + cls[i] : '') + '" data-n="' + i + '">' + (yamlLine(l) || ' ') + '</div>';
    }).join('');
  }
  function indent(l) { return l.match(/^\s*/)[0].length + (/^\s*- /.test(l) ? 2 : 0); }
  function blockOf(lines, i) {
    var base = lines[i].match(/^\s*/)[0].length, j = i;
    while (j + 1 < lines.length && (lines[j + 1].trim() === '' || lines[j + 1].match(/^\s*/)[0].length > base)) j++;
    while (j > i && lines[j].trim() === '') j--;
    return [i, j];
  }
  function json(o, opt, ind) {
    opt = opt || {}; ind = ind || 0;
    var pad = new Array(ind + 1).join('  '), pad2 = pad + '  ', mark = opt.mark || {};
    if (o === null) return '<span class="bd-nu">null</span>';
    if (typeof o === 'string') return '<span class="bd-st">"' + esc(o).replace(/(\$\{[^}]+\})/g, '<span class="bd-ref">$1</span>') + '"</span>';
    if (typeof o !== 'object') return '<span class="bd-nu">' + o + '</span>';
    if (Array.isArray(o)) {
      if (!o.length) return '[]';
      return '[\n' + o.map(function (x) { return pad2 + json(x, opt, ind + 1); }).join(',\n') + '\n' + pad + ']';
    }
    var ks = Object.keys(o);
    if (!ks.length) return '{}';
    return '{\n' + ks.map(function (k) {
      var line = pad2 + '<span class="bd-key">"' + esc(k) + '"</span>: ' + json(o[k], opt, ind + 1);
      return mark[k] ? '<span class="' + mark[k] + '">' + line + '</span>' : line;
    }).join(',\n') + '\n' + pad + '}';
  }
  function seg(name, opts, v) {
    return '<span class="bd-seg" data-seg="' + name + '">' + opts.map(function (o) {
      return '<button data-v="' + o[0] + '"' + (o[0] === v ? ' class="on"' : '') + '>' + o[1] + '</button>';
    }).join('') + '</span>';
  }
  function onSeg(box, name, fn) {
    var g = box.querySelector('[data-seg="' + name + '"]');
    g.querySelectorAll('button').forEach(function (b) {
      b.onclick = function () { g.querySelectorAll('button').forEach(function (x) { x.classList.toggle('on', x === b); }); fn(b.dataset.v); };
    });
  }
  function alive(el) { return !!(el && el.isConnected); }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  function timeline(el, frames) {
    var stopped = false, i = 0;
    function next() {
      if (stopped || !alive(el) || i >= frames.length) return;
      var f = frames[i++];
      setTimeout(function () { if (!stopped && alive(el)) { f[1](); next(); } }, f[0]);
    }
    next();
    return { stop: function () { stopped = true; } };
  }
  function termLine(l) {
    var c = l[0], t = l.slice(1);
    if (c === '$') return '<span class="bd-tp">$</span><span class="bd-tc">' + esc(t) + '</span>';
    if (c === '!') return '<span class="bd-terr">' + esc(t) + '</span>';
    if (c === '+') return '<span class="bd-tok">' + esc(t) + '</span>';
    if (c === '~') return '<span class="bd-twarn">' + esc(t) + '</span>';
    if (c === '#') return '<span class="bd-cm">#' + esc(t) + '</span>';
    return esc(l);
  }
  function term(lines) { return lines.map(function (l) { return '<div class="bd-tl">' + termLine(l) + '</div>'; }).join(''); }
  // append terminal lines one after another; returns {stop}
  function typeInto(pre, lines, ms, done) {
    var fr = lines.map(function (l) { return [ms, function () { pre.insertAdjacentHTML('beforeend', '<div class="bd-tl bd-in">' + termLine(l) + '</div>'); pre.scrollTop = 1e6; }]; });
    if (done) fr.push([60, done]);
    return timeline(pre, fr);
  }
  function quizStep(qs) {
    return function (el, api) {
      el.appendChild(window.Storyboard.h(window.Storyboard.title('Quick <em>check</em>')));
      qs.forEach(function (q) { el.appendChild(api.quiz(q)); });
    };
  }
  window.BD = { esc: esc, yaml: yaml, yamlLine: yamlLine, json: json, blockOf: blockOf, indent: indent, seg: seg, onSeg: onSeg, alive: alive, wait: wait,
    timeline: timeline, term: term, typeInto: typeInto, quizStep: quizStep, DOCS: 'https://docs.databricks.com/aws/en/dev-tools/bundles/' };
})();
