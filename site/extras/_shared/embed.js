/* databricksedu storyboards: embed mode.
   index.html?embed=1#sceneId shows one frame window filling the page (no board, no header), so a lesson,
   a notebook cell or the app can put a single simulator or story frame into an iframe.
   Load it in <head>, before the storyboard scripts. The engines open the #hash scene (or the first one). */
(function () {
  'use strict';
  // ?embed=one#scene in the address, or window.SB_EMBED_OPTS = {mode: 'one', scene: '...', url: '...'} set before this
  // script when the page is inlined (a notebook's displayHTML has no address of its own)
  var q = new URLSearchParams(location.search), o = window.SB_EMBED_OPTS || null;
  if (!q.has('embed') && !o) return;
  var mode = o ? (o.mode || 'one') : q.get('embed');
  var root = document.documentElement;
  root.classList.add('embed');
  var css =
    'html.embed header.top, html.embed #board, html.embed #dbe-back, html.embed .boardhint, html.embed #wClose,' +
    'html.embed #wX, html.embed #wFull { display: none !important; }' +
    'html.embed body { background: #fffdf7; overflow: hidden; }' +
    'html.embed #win { display: flex !important; position: fixed; inset: 0; padding: 0 !important; background: none !important; }' +
    'html.embed .window { width: 100vw !important; height: 100vh !important; max-width: none !important; border-radius: 0 !important;' +
    ' border: 0 !important; box-shadow: none !important; animation: none !important; }' +
    'html.embed .wbody { padding: 16px 22px !important; }' +
    'html.embed .wbar .emb-open { margin-left: 8px; font: 600 12.5px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;' +
    ' text-decoration: none; color: #2c2a26; border: 1.5px solid #2c2a26; border-radius: 999px; padding: 3px 10px; background: #fff; white-space: nowrap; }' +
    'html.embed .wbar .emb-open:hover { background: #2c2a26; color: #fff; }' +
    (mode === 'one' ? 'html.embed #wPrevScene, html.embed #wNextScene { display: none !important; }' : '');
  var st = document.createElement('style');
  st.textContent = css;
  (document.head || root).appendChild(st);
  function addLink() {
    var bar = document.querySelector('#win .wbar');
    if (!bar || bar.querySelector('.emb-open')) return;
    var a = document.createElement('a');
    a.className = 'emb-open';
    a.href = o && o.url ? o.url : location.pathname + location.hash;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = 'open the whole storyboard ↗';
    bar.appendChild(a);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', addLink); else addLink();
  setTimeout(addLink, 1200);
  // the engines call this when no #scene is given; a closed window would leave an empty page
  window.SB_EMBED = true;
})();
