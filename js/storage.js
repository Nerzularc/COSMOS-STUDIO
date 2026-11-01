/* COSMOS STUDIO — storage.js
 * Named scene configurations persisted in localStorage.
 */
(function () {
  'use strict';
  const C = (window.Cosmos = window.Cosmos || {});
  const KEY = 'cosmos-studio.configs.v1';

  function readAll() {
    try {
      const raw = localStorage.getItem(KEY);
      const data = raw ? JSON.parse(raw) : {};
      return data && typeof data === 'object' ? data : {};
    } catch (err) {
      return {};
    }
  }

  function writeAll(data) {
    try {
      localStorage.setItem(KEY, JSON.stringify(data));
      return true;
    } catch (err) {
      return false; // storage full, disabled or private mode
    }
  }

  C.storage = {
    /** Newest first: [{ name, savedAt }] */
    list() {
      const all = readAll();
      return Object.keys(all)
        .map((name) => ({ name, savedAt: all[name].savedAt || 0 }))
        .sort((a, b) => b.savedAt - a.savedAt);
    },
    save(name, config) {
      const all = readAll();
      all[name] = { savedAt: Date.now(), config };
      return writeAll(all);
    },
    load(name) {
      const item = readAll()[name];
      return item ? item.config : null;
    },
    remove(name) {
      const all = readAll();
      delete all[name];
      return writeAll(all);
    },
  };
})();
