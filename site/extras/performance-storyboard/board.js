/* Performance storyboard: board layout and arrows. Frame order = scenes1.js then scenes2.js (PERF_SCENES is sorted by ORDER). */
(function () {
  'use strict';
  var ORDER = ['engine', 'layout', 'stats', 'clustering', 'shuffle', 'bhj', 'smj', 'joins', 'skew', 'spill', 'udf', 'photon', 'caching', 'profile', 'cost', 'recap'];
  var scenes = (window.PERF_SCENES || []).slice().sort(function (a, b) { return ORDER.indexOf(a.id) - ORDER.indexOf(b.id); });
  var X = [60, 520, 980, 1440], Y = [90, 620, 1150, 1680], layout = {};
  ORDER.forEach(function (id, i) { layout[id] = [X[i % 4], Y[Math.floor(i / 4)], 360]; });
  window.Storyboard({
    key: 'perfsb',
    scenes: scenes,
    layout: layout,
    edges: [
      ['engine', 'layout', 'it reads files'], ['layout', 'stats', 'every file has stats'], ['stats', 'clustering', 'make the ranges narrow'],
      ['engine', 'shuffle', 'wide transformations'], ['shuffle', 'bhj', 'avoid moving the big side'], ['bhj', 'smj', 'too big to broadcast'], ['smj', 'joins', 'which one when'],
      ['shuffle', 'skew', 'uneven keys'], ['skew', 'spill', 'too big for memory'], ['joins', 'spill', 'duplicate keys explode'], ['engine', 'udf', 'leaving the JVM'], ['udf', 'photon', 'stay native'],
      ['clustering', 'caching', 'read less'], ['spill', 'profile', 'see it'], ['photon', 'profile', ''], ['profile', 'cost', 'time = money'], ['cost', 'recap', ''], ['caching', 'profile', '']
    ],
    widgets: []
  });
})();
