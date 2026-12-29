const fs = require('fs');
const path = require('path');
const { dataDir } = require('./dataDir');

const SETTINGS_FILE = path.join(dataDir(), 'display-settings.json');

// Font choices offered in the control page's settings panel. `css` is the
// exact font-family stack applied on the display; all are either built
// into Windows or a safe generic fallback, so nothing needs installing.
const FONT_OPTIONS = [
  { id: 'segoe-regular', label: 'Segoe UI (regular)', css: "'Segoe UI', Arial, sans-serif", weight: 400 },
  { id: 'segoe-semilight', label: 'Segoe UI Semilight', css: "'Segoe UI Semilight', 'Segoe UI', Arial, sans-serif", weight: 300 },
  { id: 'bahnschrift-light', label: 'Bahnschrift Light', css: "'Bahnschrift Light', 'Bahnschrift', Arial, sans-serif", weight: 300 },
  { id: 'consolas', label: 'Consolas (monospace)', css: "Consolas, 'Courier New', monospace", weight: 400 },
  { id: 'arial', label: 'Arial (regular)', css: 'Arial, sans-serif', weight: 400 },
  { id: 'segoe-bold', label: 'Segoe UI (bold)', css: "'Segoe UI', Arial, sans-serif", weight: 700 }
];

const DEFAULTS = {
  fontId: 'segoe-regular',
  idleBackground: '#000000',
  clockTextColor: '#ffffff'
};

function ensureDataDir() {
  const dir = path.dirname(SETTINGS_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function load() {
  try {
    const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8'));
    return { ...DEFAULTS, ...saved };
  } catch {
    return { ...DEFAULTS };
  }
}

function save(settings) {
  ensureDataDir();
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2), 'utf8');
}

function resolveFont(fontId) {
  return FONT_OPTIONS.find((f) => f.id === fontId) || FONT_OPTIONS[0];
}

module.exports = { FONT_OPTIONS, DEFAULTS, load, save, resolveFont };
