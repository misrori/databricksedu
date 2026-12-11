/* Workspace API storyboard: board layout and arrows. Frames come from scenes1-4.js (WA_SCENES), sorted by ORDER. */
(function () {
  'use strict';
  var ORDER = ['layers', 'request', 'auth', 'cliwrap', 'sdk', 'statement', 'vscode', 'recap'];
  var scenes = (window.WA_SCENES || []).slice().sort(function (a, b) { return ORDER.indexOf(a.id) - ORDER.indexOf(b.id); });
  var X = [60, 460, 860, 1260], Y = [90, 600], layout = {};
  ORDER.forEach(function (id, i) { layout[id] = [X[i % 4], Y[Math.floor(i / 4)], 330]; });
  window.Storyboard({
    key: 'wasb',
    scenes: scenes,
    layout: layout,
    edges: [
      ['layers', 'request', 'look at one call'], ['request', 'auth', 'who is calling?'], ['auth', 'cliwrap', 'log in once'],
      ['cliwrap', 'sdk', 'from shell to Python'], ['sdk', 'statement', 'run SQL'], ['statement', 'vscode', 'from your IDE'], ['vscode', 'recap', 'choose']
    ],
    widgets: []
  });
})();
