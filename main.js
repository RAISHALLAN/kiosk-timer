const { app, BrowserWindow, screen, Tray, Menu, nativeImage, dialog, globalShortcut, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const { startServer } = require('./server/index');

// Some machines - low-power "netbook"-class hardware and weak/unusual
// integrated graphics especially - have a GPU driver Chromium's hardware
// compositor doesn't get on with. The page genuinely loads fine (the
// server's healthy, the DOM's there, WebSocket updates work) but nothing
// ever actually paints, leaving a blank white window. This is the standard
// fix for exactly that failure mode. Must be called before the app is
// ready, so it has to sit up here rather than inside app.whenReady().
app.disableHardwareAcceleration();

// Chromium normally keeps an on-disk HTTP cache, a V8 "code cache" and a
// GPU shader cache under the app's userData folder, and writes to them
// continuously even once the app is just sitting idle. On a weak netbook
// with a spinning HDD (not an SSD) that steady trickle of small writes is
// enough to pin the disk at ~100% and make everything feel sluggish, even
// though nothing about this app actually needs that caching - every page
// it shows comes from its own local server, not the open internet, so
// there's nothing worth caching to disk in the first place. Shrinking the
// caches to near-zero (rather than disabling them outright, which some
// Chromium versions don't fully honour) is the standard workaround.
app.commandLine.appendSwitch('disk-cache-size', '1');
app.commandLine.appendSwitch('media-cache-size', '1');
app.commandLine.appendSwitch('disable-gpu-shader-disk-cache');
app.commandLine.appendSwitch('disable-http-cache');

const PORT = 8099;
const APP_NAME = 'KH Timer 1.1';
const APP_TAGLINE = 'Built for Falkirk Central & Larbert Congregations';
let tray = null;
let displayWindow = null;
let adminWindow = null;
let welcomeWindow = null;

function settingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function loadSettings() {
  try {
    return JSON.parse(fs.readFileSync(settingsPath(), 'utf8'));
  } catch {
    return {};
  }
}

function saveSettings(settings) {
  try {
    fs.mkdirSync(path.dirname(settingsPath()), { recursive: true });
    fs.writeFileSync(settingsPath(), JSON.stringify(settings, null, 2), 'utf8');
  } catch (err) {
    console.error('Could not save settings:', err.message);
  }
}

let settings = loadSettings();

function listDisplays() {
  const primary = screen.getPrimaryDisplay();
  return screen.getAllDisplays().map((d) => ({
    id: d.id,
    isPrimary: d.id === primary.id,
    width: d.bounds.width,
    height: d.bounds.height,
    x: d.bounds.x,
    y: d.bounds.y,
    label: `${d.bounds.width}x${d.bounds.height}${d.id === primary.id ? ' (primary)' : ''} at (${d.bounds.x}, ${d.bounds.y})`
  }));
}

function resolveTargetDisplay() {
  const displays = screen.getAllDisplays();
  const primary = screen.getPrimaryDisplay();

  if (settings.displayId != null) {
    const chosen = displays.find((d) => d.id === settings.displayId);
    if (chosen) return chosen;
    // previously-chosen monitor is no longer connected — fall through
  }
  // Default: first non-primary display if one exists, else primary.
  return displays.find((d) => d.id !== primary.id) || primary;
}

// If a page fails to actually load (wrong port, server not ready yet,
// something blocking localhost on this particular PC, etc.) the window
// would otherwise just sit there blank with no clue why - this makes the
// real error visible on-screen instead, so a problem like this can be
// diagnosed from a screenshot rather than guessed at.
function attachLoadDiagnostics(win, label) {
  win.webContents.on('did-fail-load', (event, errorCode, errorDescription, validatedURL) => {
    // -3 is Chromium's ERR_ABORTED, which fires harmlessly on things like a
    // deliberate navigation elsewhere - not a real failure, ignore it.
    if (errorCode === -3) return;
    const safe = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    const html = `<!DOCTYPE html><html><body style="background:#2a0000;color:#fff;font-family:Segoe UI,Arial,sans-serif;padding:40px;">
      <h2>${safe(label)} failed to load</h2>
      <p><b>URL:</b> ${safe(validatedURL)}</p>
      <p><b>Error ${safe(errorCode)}:</b> ${safe(errorDescription)}</p>
      <p style="opacity:0.7">Press F12 for more detail, or try again from the tray icon menu.</p>
    </body></html>`;
    win.loadURL('data:text/html,' + encodeURIComponent(html));
  });
}

function openDisplayWindow() {
  const target = resolveTargetDisplay();

  if (displayWindow) {
    displayWindow.close();
    displayWindow = null;
  }

  displayWindow = new BrowserWindow({
    x: target.bounds.x,
    y: target.bounds.y,
    width: target.bounds.width,
    height: target.bounds.height,
    fullscreen: true,
    frame: false,
    autoHideMenuBar: true,
    backgroundColor: '#000000',
    webPreferences: { contextIsolation: true }
  });

  attachLoadDiagnostics(displayWindow, 'Display');
  displayWindow.loadURL(`http://localhost:${PORT}/display.html`);
  displayWindow.setMenuBarVisibility(false);
}

function selectDisplay(displayId) {
  settings.displayId = displayId;
  saveSettings(settings);
  openDisplayWindow();
}

function openWelcomeWindow() {
  if (welcomeWindow) { welcomeWindow.show(); welcomeWindow.focus(); return; }
  welcomeWindow = new BrowserWindow({
    width: 560,
    height: 680,
    title: `${APP_NAME} - Running`,
    webPreferences: { contextIsolation: true }
  });
  attachLoadDiagnostics(welcomeWindow, 'Welcome window');
  welcomeWindow.loadURL(`http://localhost:${PORT}/welcome.html`);
  welcomeWindow.on('closed', () => { welcomeWindow = null; });
}

function openAdminWindow() {
  if (adminWindow) { adminWindow.show(); adminWindow.focus(); return; }
  adminWindow = new BrowserWindow({
    width: 480,
    height: 720,
    title: `${APP_NAME} - Admin / Control`,
    webPreferences: { contextIsolation: true }
  });
  attachLoadDiagnostics(adminWindow, 'Admin window');
  adminWindow.loadURL(`http://localhost:${PORT}/control.html`);
  adminWindow.on('closed', () => { adminWindow = null; });
}

function setupTray() {
  // Was previously created with nativeImage.createEmpty() - an intentionally
  // blank image - which is exactly why the tray icon showed up blank. Use
  // the app's own icon (already in public/icons/ for the PWA) instead,
  // shrunk down to a normal tray-icon size.
  const iconPath = path.join(__dirname, 'public', 'icons', 'icon-192.png');
  let icon = nativeImage.createFromPath(iconPath);
  if (!icon.isEmpty()) {
    icon = icon.resize({ width: 16, height: 16, quality: 'best' });
  } else {
    icon = nativeImage.createEmpty();
  }
  tray = new Tray(icon);
  tray.setToolTip(`${APP_NAME} running`);
  const menu = Menu.buildFromTemplate([
    { label: 'Show network address / info', click: openWelcomeWindow },
    { label: 'Show control window (local)', click: openAdminWindow },
    { label: 'Reopen display window', click: () => openDisplayWindow() },
    { type: 'separator' },
    { label: 'Quit', click: () => app.quit() }
  ]);
  tray.setContextMenu(menu);
}

// The default Electron app menu's Help item just links to electronjs.org -
// not useful here, and doesn't say anything about this specific build or
// who it's for. Replace it with a minimal menu whose Help > About shows the
// version and which congregations this build is for.
const GITHUB_URL = 'https://github.com/RAISHALLAN/kiosk-timer';

function showAboutDialog() {
  dialog.showMessageBox({
    type: 'info',
    title: `About ${APP_NAME}`,
    message: APP_NAME,
    detail: `Version ${app.getVersion()}\n${APP_TAGLINE}\n\nFor more information see the GitHub page:\n${GITHUB_URL}`,
    buttons: ['OK', 'Open GitHub'],
    defaultId: 0,
    cancelId: 0
  }).then(({ response }) => {
    if (response === 1) shell.openExternal(GITHUB_URL);
  });
}

let guideWindow = null;

function openGuideWindow() {
  if (guideWindow) { guideWindow.show(); guideWindow.focus(); return; }
  guideWindow = new BrowserWindow({
    width: 760,
    height: 720,
    title: `${APP_NAME} - Quick guide`,
    webPreferences: { contextIsolation: true }
  });
  attachLoadDiagnostics(guideWindow, 'Guide window');
  guideWindow.loadURL(`http://localhost:${PORT}/guide.html`);
  guideWindow.on('closed', () => { guideWindow = null; });
}

function setupAppMenu() {
  const template = [
    {
      label: 'File',
      submenu: [{ role: 'quit' }]
    },
    {
      label: 'Help',
      submenu: [
        { label: 'Quick guide', click: openGuideWindow },
        { label: `About ${APP_NAME}`, click: showAboutDialog }
      ]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(async () => {
  setupAppMenu();

  // F12 opens DevTools on whichever window is focused - the custom
  // File/Help menu above replaced Electron's default menu, which is what
  // normally gives easy access to this, so without this there'd be no way
  // to see the page's console/errors at all if something goes wrong.
  globalShortcut.register('F12', () => {
    const win = BrowserWindow.getFocusedWindow();
    if (win) win.webContents.toggleDevTools();
  });

  let expressApp;
  try {
    ({ app: expressApp } = await startServer({ port: PORT }));
  } catch (err) {
    dialog.showErrorBox(
      `${APP_NAME} could not start`,
      `The built-in server failed to start on port ${PORT}.\n\n${err.message}\n\n` +
      `This usually means another copy of ${APP_NAME} is already running - check ` +
      `the system tray (including hidden icons) and quit it from there, then try again.`
    );
    app.quit();
    return;
  }

  // Monitor discovery/selection — exposed over the same local server so it
  // can be set from the control page (on the PC itself, or from any other
  // device on the network), not just from the Electron tray.
  expressApp.get('/api/displays', (req, res) => {
    res.json({ displays: listDisplays(), selectedId: settings.displayId ?? resolveTargetDisplay().id });
  });
  expressApp.post('/api/displays/select', (req, res) => {
    const { displayId } = req.body || {};
    selectDisplay(displayId);
    res.json({ ok: true });
  });

  openDisplayWindow();
  openWelcomeWindow();
  setupTray();

  // Keep the display window on the right monitor if monitors are
  // connected/disconnected while the app is running (e.g. a projector
  // waking up after the app already started).
  screen.on('display-added', () => openDisplayWindow());
  screen.on('display-removed', () => openDisplayWindow());

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) openDisplayWindow();
  });
});

app.on('window-all-closed', () => {
  // Keep running in the tray even if windows are closed (e.g. display
  // window accidentally closed mid-meeting) — do NOT quit on Windows/Linux.
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
});
