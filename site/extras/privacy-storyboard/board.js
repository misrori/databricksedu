/* Data privacy storyboard: board layout and arrows. */
(function () {
  'use strict';
  window.Storyboard({
    key: 'privsb',
    scenes: window.PRIV_SCENES,
    layout: {
      pillars: [60, 90, 320], classify: [440, 90, 320], controls: [820, 90, 340], abac: [1220, 90, 320],
      deid: [60, 590, 320], erasure: [440, 590, 320], evidence: [820, 590, 340], which: [1220, 590, 320]
    },
    edges: [
      ['pillars', 'classify', 'find it'], ['classify', 'controls', 'protect it'], ['controls', 'abac', 'at scale'], ['abac', 'deid', 'change the value'],
      ['deid', 'erasure', 'forget a person'], ['erasure', 'evidence', 'prove it'], ['evidence', 'which', 'choose']
    ],
    widgets: []
  });
})();
