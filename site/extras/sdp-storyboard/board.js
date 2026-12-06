/* Declarative Pipelines lab bench: board layout and arrows. */
(function () {
  'use strict';
  window.Storyboard({
    key: 'sdpsb',
    scenes: window.SDP_SCENES,
    layout: {
      run: [60, 90, 340], expect: [480, 90, 340], eventlog: [900, 90, 340],
      autocdc: [270, 560, 340], modes: [690, 560, 340]
    },
    edges: [
      ['run', 'expect', 'add rules'], ['expect', 'eventlog', 'read the metrics'], ['eventlog', 'autocdc', 'changes, not rows'], ['autocdc', 'modes', 'how often?']
    ],
    widgets: []
  });
})();
