/* Lakeflow Jobs storyboard: board layout and arrows. */
(function () {
  'use strict';
  window.Storyboard({
    key: 'jbsb',
    scenes: window.JB_SCENES,
    layout: {
      dag: [60, 90, 330], compute: [500, 90, 320], params: [940, 90, 320], runif: [1380, 90, 320],
      branch: [1380, 580, 320], cron: [940, 580, 320], events: [500, 580, 320], retry: [60, 580, 330],
      queue: [60, 1070, 330], modular: [500, 1070, 320]
    },
    edges: [
      ['dag', 'compute', 'where does it run?'], ['compute', 'params', 'with which values?'], ['params', 'runif', 'when does a task start?'],
      ['runif', 'branch', 'branches and loops'], ['branch', 'cron', 'when does the job start?'], ['cron', 'events', 'or on an event'],
      ['events', 'retry', 'when it fails'], ['retry', 'queue', 'when runs overlap'], ['queue', 'modular', 'in production']
    ],
    widgets: []
  });
})();
