const path = require('path');

// Where persisted settings (meeting-mode.json, display-settings.json) live.
//
// In dev (`npm start` / `node server/index.js`), this is simply the project's
// own `data/` folder next to `server/` - stable across restarts.
//
// In the packaged portable .exe, electron-builder's NSIS "portable" target
// actually extracts the whole app into a NEW random temp folder
// (AppData\Local\Temp\<random>\...) on every single launch. If we resolved
// this the same way as dev mode (relative to this file's own location), the
// data folder would live inside that random, throwaway temp folder - so
// every setting would silently reset each time the app was closed and
// reopened. electron-builder sets PORTABLE_EXECUTABLE_DIR to the folder
// where the real, stable .exe file actually sits, so we anchor the data
// folder there instead whenever it's present.
function dataDir() {
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    return path.join(process.env.PORTABLE_EXECUTABLE_DIR, 'data');
  }
  return path.join(__dirname, '..', 'data');
}

module.exports = { dataDir };
