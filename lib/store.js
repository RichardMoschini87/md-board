'use strict';

const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');

const DEFAULT_SETTINGS = {
  rootPath: null,
  refreshMs: 180000,
  watchEnabled: true,
  sortBy: 'mtime',
  showSource: false,
  theme: 'dark',
};

function createJsonFile(filePath, defaults) {
  let data = { ...defaults };
  let loaded = false;
  let writeTimer = null;

  function load() {
    if (loaded) return data;
    loaded = true;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') data = { ...defaults, ...parsed };
    } catch {
      data = { ...defaults };
    }
    return data;
  }

  function flush() {
    writeTimer = null;
    try {
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      const tmp = `${filePath}.${process.pid}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
      fs.renameSync(tmp, filePath);
    } catch (error) {
      console.error(`[store] scrittura fallita ${filePath}:`, error.message);
    }
  }

  function save() {
    if (writeTimer) clearTimeout(writeTimer);
    writeTimer = setTimeout(flush, 250);
    if (writeTimer.unref) writeTimer.unref();
  }

  return {
    get() {
      return load();
    },
    set(patch) {
      data = { ...load(), ...patch };
      save();
      return data;
    },
    replace(next) {
      data = { ...defaults, ...next };
      save();
      return data;
    },
    flush,
  };
}

module.exports = { createJsonFile, DEFAULT_SETTINGS };
