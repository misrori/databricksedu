/* Ingestion storyboard: board layout and arrows. */
(function () {
  'use strict';
  window.Storyboard({
    key: 'igsb',
    scenes: window.IG_SCENES,
    layout: {
      menu: [60, 90, 330], loaders: [480, 90, 330], options: [900, 90, 330],
      evolve: [900, 560, 330], json: [480, 560, 330], merge: [60, 560, 330],
      connectors: [60, 1030, 330], bronze: [480, 1030, 330]
    },
    edges: [
      ['menu', 'loaders', 'files? pick a loader'], ['loaders', 'options', 'how to parse'], ['options', 'evolve', 'a new column arrives'],
      ['loaders', 'evolve', 'Auto Loader'], ['evolve', 'json', 'nested data'], ['json', 'merge', 'upsert it'],
      ['merge', 'connectors', 'or let a connector do it'], ['connectors', 'bronze', 'where does bronze end?']
    ],
    widgets: []
  });
})();
