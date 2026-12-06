/* DevOps storyboard: board layout and arrows. */
(function () {
  'use strict';
  window.Storyboard({
    key: 'dvsb',
    scenes: window.DV_SCENES,
    layout: {
      pyramid: [60, 90, 320], pytest: [460, 90, 320], git: [860, 90, 340], cicd: [1260, 90, 330],
      http: [60, 600, 320], auth: [460, 600, 320], cli: [860, 600, 340], bundle: [1260, 600, 330]
    },
    edges: [
      ['pyramid', 'pytest', 'start at the base'], ['pytest', 'git', 'tests guard the PR'], ['git', 'cicd', 'merge triggers CD'],
      ['http', 'auth', 'who is calling?'], ['auth', 'cli', 'log in once'], ['cli', 'bundle', 'deploy as code'], ['bundle', 'cicd', 'CI runs the bundle']
    ],
    widgets: []
  });
})();
