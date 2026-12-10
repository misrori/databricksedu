/* Performance storyboard: shared helpers for scenes1.js and scenes2.js (window.PERF).
   sql(text)            highlighted SQL / Python in a <pre class="code">
   tbl(head, rows)      a small data table
   alive(el)            true while the element is still on screen (stop animations when the step changes)
   wait(ms)             a promise that resolves after ms
   timeline(el, frames) run [ms, fn] pairs one after another while el is alive; returns {stop()}
   fmt(n)               1234567 -> "1,234,567";  bytes(n) -> "12.3 MB"
   hash(v)              a small, stable, readable hash of a value (FNV-1a, 31 bits); bucket(v, n) = hash(v) % n */
(function () {
  'use strict';
  var esc = window.Storyboard.esc;
  var KW = 'SELECT|FROM|WHERE|JOIN|ON|GROUP|BY|ORDER|LIMIT|AS|AND|OR|NOT|IN|IS|NULL|CREATE|REPLACE|TABLE|VIEW|ALTER|SET|CLUSTER|PARTITIONED|OPTIMIZE|VACUUM|ANALYZE|COMPUTE|STATISTICS|DESCRIBE|DETAIL|HISTORY|EXPLAIN|FORMATTED|INSERT|INTO|VALUES|MERGE|USING|WHEN|MATCHED|THEN|UPDATE|DELETE|CASE|ELSE|END|WITH|DISTINCT|COUNT|SUM|AVG|MAX|MIN|LEFT|RIGHT|FULL|OUTER|INNER|SEMI|ANTI|CROSS|TBLPROPERTIES|AUTO|CACHE|UNCACHE|def|return|import|from|for|in|lambda|if|else';
  var KWRE = new RegExp('\\b(' + KW + ')\\b(?![^<]*<\\/span>)', 'g');
  function sql(txt, cls) {
    return '<pre class="code' + (cls ? ' ' + cls : '') + '">' + esc(txt)
      .replace(/(--[^\n]*|(?:^|\s)#[^\n]*)/g, '<span class="cm">$1</span>')
      .replace(KWRE, '<span class="kw">$1</span>') + '</pre>';
  }
  function tbl(head, rows, cls) {
    return '<div class="wrapx"><table class="dt2 mini ' + (cls || '') + '"><tr>' + head.map(function (c) { return '<th>' + c + '</th>'; }).join('') + '</tr>' +
      rows.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + c + '</td>'; }).join('') + '</tr>'; }).join('') + '</table></div>';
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
  function fmt(n) { return Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ','); }
  function bytes(n) { var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0; while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; } return (i ? n.toFixed(1) : n) + ' ' + u[i]; }
  function hash(v) { var s = String(v), x = 2166136261; for (var i = 0; i < s.length; i++) { x ^= s.charCodeAt(i); x = Math.imul(x, 16777619); } return (x >>> 1) % 1000003; }
  function bucket(v, n) { return hash(v) % n; }
  window.PERF = { sql: sql, tbl: tbl, alive: alive, wait: wait, timeline: timeline, fmt: fmt, bytes: bytes, hash: hash, bucket: bucket,
    DOCS: 'https://docs.databricks.com/aws/en/' };
})();
