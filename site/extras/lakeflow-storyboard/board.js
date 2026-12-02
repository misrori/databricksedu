/* Lakeflow storyboard: board layout and arrows. */
(function () {
  'use strict';
  window.Storyboard({
    key: 'lfsb',
    scenes: window.LF_SCENES,
    layout: {
      family: [60, 90, 340], declarative: [460, 90, 320], folder: [840, 90, 320], datasets: [1220, 90, 320],
      connect: [60, 590, 320], rerun: [440, 590, 320], jobs: [820, 590, 320], triggers: [1200, 590, 320],
      params: [60, 1090, 320], together: [440, 1090, 340], which: [840, 1090, 320]
    },
    edges: [
      ['family', 'declarative', 'two ways to build'], ['declarative', 'folder', 'just a folder'], ['folder', 'datasets', 'three kinds of tables'],
      ['datasets', 'connect', 'where does data come from?'], ['connect', 'rerun', 'files, run twice'], ['rerun', 'jobs', 'now orchestrate'], ['jobs', 'triggers', 'when?'],
      ['triggers', 'params', 'with what values?'], ['params', 'together', 'all three'], ['together', 'which', '']
    ],
    widgets: []
  });
})();
