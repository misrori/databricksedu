/* Bundles storyboard: board layout and arrows. Frame order = ORDER (scenes1.js, scenes2.js, scenes3.js push into BD_SCENES). */
(function () {
  'use strict';
  var ORDER = ['anatomy', 'resources', 'variables', 'targets', 'modes', 'deploy', 'templates', 'cicd', 'recap'];
  var scenes = (window.BD_SCENES || []).slice().sort(function (a, b) { return ORDER.indexOf(a.id) - ORDER.indexOf(b.id); });
  var X = [60, 500, 940], Y = [90, 610, 1130], layout = {};
  ORDER.forEach(function (id, i) { layout[id] = [X[i % 3], Y[Math.floor(i / 3)], 360]; });
  window.Storyboard({
    key: 'bdsb',
    scenes: scenes,
    layout: layout,
    edges: [
      ['anatomy', 'resources', 'what you declare'], ['resources', 'variables', 'make it reusable'], ['variables', 'targets', 'values per target'],
      ['targets', 'modes', 'how a target behaves'], ['modes', 'deploy', 'ship it'], ['deploy', 'templates', 'start faster'],
      ['templates', 'cicd', 'automate it'], ['cicd', 'recap', '']
    ],
    widgets: []
  });
})();
