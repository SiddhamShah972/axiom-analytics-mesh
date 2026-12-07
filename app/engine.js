/* AXIOM engine — agents, models and data. Runs in the browser (window.AXIOM) and in Node (module.exports). Never touches the DOM. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AXIOM = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  const VERSION = '0.0.0';
  return { VERSION };
});
