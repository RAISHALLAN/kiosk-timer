const path = require('path');
const http = require('http');
const express = require('express');
const WebSocket = require('ws');
const os = require('os');

const TimerEngine = require('./timerEngine');
const scheduleFeed = require('./scheduleFeed');
const displaySettings = require('./displaySettings');
const meetingMode = require('./meetingMode');
const sessionLog = require('./sessionLog');

function getLocalIPs() {
  const nets = os.networkInterfaces();
  const results = [];
  for (const name of Object.keys(nets)) {
    for (const net of nets[name]) {
      if (net.family === 'IPv4' && !net.internal) results.push(net.address);
    }
  }
  return results;
}

// Friendly labels for the feed's numeric talkType codes (same scheme as
// OnlyT's TalkTypes enum: 100-103 = ministry school items, 300-301 = living
// part / living as christians items; 1-5 = pre-2019 format, kept as fallback).
const TALK_LABELS = {
  1: 'Ministry Item 1', 2: 'Ministry Item 2', 3: 'Ministry Item 3',
  4: 'Living Part 1', 5: 'Living Part 2',
  100: 'Ministry Item 1', 101: 'Ministry Item 2', 102: 'Ministry Item 3', 103: 'Ministry Item 4',
  300: 'Living Part 1', 301: 'Living Part 2',
  1001: 'Treasures Talk', 1002: 'Digging for Spiritual Gems', 1003: 'Bible Reading',
  4000: 'Congregation Bible Study', 7000: 'Public Talk', 8000: 'Watchtower Study'
};

// Which of the midweek meeting's three printed sections a talkType belongs
// under (mirrors OnlyT's own Treasures/Ministry/Living section split).
const TALK_TYPE_SECTION = {
  1001: 'treasures', 1002: 'treasures', 1003: 'treasures',
  1: 'ministry', 2: 'ministry', 3: 'ministry',
  100: 'ministry', 101: 'ministry', 102: 'ministry', 103: 'ministry',
  4: 'living', 5: 'living', 300: 'living', 301: 'living',
  4000: 'living'
};

function startServer({ port = 8099 } = {}) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, '..', 'public')));

  const server = http.createServer(app);
  const wss = new WebSocket.Server({ server, path: '/ws' });
  // The ws library re-emits the underlying server's errors on the
  // WebSocketServer object too, separately from the 'error' handling below -
  // with no listener here, a port conflict crashes the whole process as an
  // unhandled exception instead of surfacing as the clean rejection below.
  wss.on('error', (err) => {
    console.error('WebSocket server error:', err.message);
  });

  const engine = new TimerEngine();
  let lastWeek = null; // cached result of scheduleFeed.getThisWeek()
  let currentDisplaySettings = displaySettings.load();
  let currentMeetingMode = meetingMode.load(); // { mode: 'midweek'|'weekend', manual: bool }

  // When no manual override is saved, the mode follows the day of the week
  // (Sunday = weekend meeting, everything else = midweek) so it flips over
  // automatically without anyone having to remember to switch it.
  function effectiveMeetingMode() {
    return currentMeetingMode.manual ? currentMeetingMode.mode : meetingMode.defaultModeForToday();
  }

  function broadcast(obj) {
    const msg = JSON.stringify(obj);
    wss.clients.forEach((client) => {
      if (client.readyState === WebSocket.OPEN) client.send(msg);
    });
  }

  engine.on('state', (state) => broadcast({ type: 'timerState', state }));

  // Every time a segment (a schedule item or a manual timing) actually
  // finishes - stopped, or replaced by the next item starting - record its
  // real timing to a per-date log, tagged with which meeting this was for.
  engine.on('segmentComplete', (segment) => {
    sessionLog.logSegment({ ...segment, meetingMode: effectiveMeetingMode() });
  });

  wss.on('connection', (socket) => {
    // send current state immediately on connect
    engine._emit();
    socket.send(JSON.stringify({
      type: 'displaySettings',
      settings: currentDisplaySettings,
      font: displaySettings.resolveFont(currentDisplaySettings.fontId)
    }));
  });

  async function refreshSchedule(forceRefresh = false) {
    const mode = effectiveMeetingMode();
    let monday;
    let talks;

    if (mode === 'weekend') {
      // No feed exists for the weekend meeting on OnlyT or here - Public Talk
      // and the Watchtower Study default to a fixed length every week, but
      // both the length and the title are user-adjustable/overridable
      // (circuit visits, a specific WT study subject, running long/short).
      monday = scheduleFeed.mondayOfWeek(new Date()).toISOString().slice(0, 10);
      talks = [
        { id: `${monday}-public`, talkType: meetingMode.FIXED_ITEMS.publicTalk.talkType,
          label: currentMeetingMode.publicTalkTitle || meetingMode.FIXED_ITEMS.publicTalk.label,
          defaultLabel: meetingMode.FIXED_ITEMS.publicTalk.label,
          customTitle: currentMeetingMode.publicTalkTitle || '',
          minutes: currentMeetingMode.publicTalkMinutes,
          isStudentTalk: false, fixed: true, adjustable: true, editableTitle: true,
          itemKey: 'publicTalk', section: 'public-talk' },
        { id: `${monday}-wt`, talkType: meetingMode.FIXED_ITEMS.watchtowerStudy.talkType,
          label: currentMeetingMode.watchtowerStudyTitle || meetingMode.FIXED_ITEMS.watchtowerStudy.label,
          defaultLabel: meetingMode.FIXED_ITEMS.watchtowerStudy.label,
          customTitle: currentMeetingMode.watchtowerStudyTitle || '',
          minutes: currentMeetingMode.watchtowerStudyMinutes,
          isStudentTalk: false, fixed: true, adjustable: true, editableTitle: true,
          itemKey: 'watchtowerStudy', section: 'watchtower-study' }
      ];
    } else {
      lastWeek = await scheduleFeed.getThisWeek({ forceRefresh });
      monday = lastWeek.monday;

      // Treasures From God's Word is never in the feed either (same as
      // Congregation Bible Study) - OnlyT hardcodes it, so we add it here as
      // fixed-but-adjustable items, same durations OnlyT uses. Bible Reading
      // is the student assignment in this section.
      talks = [
        { id: `${monday}-treasures`, talkType: 1001, label: TALK_LABELS[1001], minutes: 10,
          isStudentTalk: false, fixed: true, adjustable: true, section: 'treasures' },
        { id: `${monday}-gems`, talkType: 1002, label: TALK_LABELS[1002], minutes: 10,
          isStudentTalk: false, fixed: true, adjustable: true, section: 'treasures' },
        { id: `${monday}-reading`, talkType: 1003, label: TALK_LABELS[1003], minutes: 4,
          isStudentTalk: true, fixed: true, adjustable: true, section: 'treasures' }
      ];

      talks.push(...(lastWeek.meeting?.talks || []).map((t, i) => ({
        id: `${monday}-${i}`,
        talkType: t.talkType,
        label: TALK_LABELS[t.talkType] || `Item (type ${t.talkType})`,
        minutes: t.minutes,
        isStudentTalk: !!t.isStudentTalk,
        fixed: false,
        adjustable: true,
        section: TALK_TYPE_SECTION[t.talkType] || 'ministry'
      })));

      // Congregation Bible Study is never in the feed - OnlyT hardcodes it
      // at a fixed 30 minutes every week, so we do the same. It belongs under
      // "Living as Christians" (same as OnlyT's own section grouping).
      talks.push({
        id: `${monday}-cbs`, talkType: meetingMode.FIXED_ITEMS.congBibleStudy.talkType,
        label: meetingMode.FIXED_ITEMS.congBibleStudy.label, minutes: currentMeetingMode.congBibleStudyMinutes,
        isStudentTalk: false, fixed: true, adjustable: true, section: 'living'
      });
    }

    broadcast({ type: 'schedule', monday, mode, talks });
    return talks;
  }

  // Fetch once at startup, then again every Monday at 05:00 local time.
  refreshSchedule(false).catch((err) => console.error('Schedule fetch failed:', err.message));
  setInterval(() => {
    const now = new Date();
    if (now.getDay() === 1 && now.getHours() === 5 && now.getMinutes() === 0) {
      refreshSchedule(true).catch((err) => console.error('Scheduled refresh failed:', err.message));
    }
  }, 60 * 1000);

  // ---- REST API ----

  app.get('/api/schedule', async (req, res) => {
    try {
      const talks = await refreshSchedule(false);
      res.json({ monday: lastWeek ? lastWeek.monday : null, mode: effectiveMeetingMode(), talks });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  app.post('/api/schedule/refresh', async (req, res) => {
    try {
      const talks = await refreshSchedule(true);
      res.json({ monday: lastWeek ? lastWeek.monday : null, mode: effectiveMeetingMode(), talks });
    } catch (err) {
      res.status(502).json({ error: err.message });
    }
  });

  function meetingModeSummary() {
    return {
      mode: effectiveMeetingMode(),
      manual: currentMeetingMode.manual,
      defaultMode: meetingMode.defaultModeForToday(),
      congBibleStudyMinutes: currentMeetingMode.congBibleStudyMinutes,
      publicTalkMinutes: currentMeetingMode.publicTalkMinutes,
      watchtowerStudyMinutes: currentMeetingMode.watchtowerStudyMinutes,
      publicTalkTitle: currentMeetingMode.publicTalkTitle,
      watchtowerStudyTitle: currentMeetingMode.watchtowerStudyTitle
    };
  }

  app.get('/api/meeting-mode', (req, res) => {
    res.json(meetingModeSummary());
  });

  app.post('/api/meeting-mode', async (req, res) => {
    const { mode, auto } = req.body || {};
    if (auto) {
      currentMeetingMode = { ...currentMeetingMode, mode: meetingMode.defaultModeForToday(), manual: false };
    } else if (mode === 'midweek' || mode === 'weekend') {
      currentMeetingMode = { ...currentMeetingMode, mode, manual: true };
    } else {
      return res.status(400).json({ error: 'mode must be "midweek" or "weekend"' });
    }
    meetingMode.save(currentMeetingMode);
    try {
      await refreshSchedule(false);
    } catch (err) {
      // still report the mode change even if the midweek feed fetch failed
    }
    res.json(meetingModeSummary());
  });

  // Congregation Bible Study is often cut back on the night, so its default
  // length is adjustable up/down by a minute at a time from the control page
  // (this changes the standing default shown in the talk list - it's separate
  // from /api/timer/adjust, which nudges an already-running timer).
  app.post('/api/meeting-mode/cbs-minutes', async (req, res) => {
    const { deltaMinutes } = req.body || {};
    const current = currentMeetingMode.congBibleStudyMinutes ?? meetingMode.CBS_DEFAULT_MINUTES;
    currentMeetingMode = {
      ...currentMeetingMode,
      congBibleStudyMinutes: meetingMode.clampCbsMinutes(current + (deltaMinutes || 0))
    };
    meetingMode.save(currentMeetingMode);
    try {
      await refreshSchedule(false);
    } catch (err) {
      // schedule talks still reflect the new cbs minutes even if the feed fetch failed
    }
    res.json({ congBibleStudyMinutes: currentMeetingMode.congBibleStudyMinutes });
  });

  // Public Talk / Watchtower Study: length is adjustable the same way as
  // Congregation Bible Study, and the title can be overridden (e.g. a
  // visiting speaker's talk title, or that week's WT study subject) while
  // still falling back to the plain "Public Talk" / "Watchtower Study"
  // preset whenever the override is left blank.
  const WEEKEND_ITEM_MINUTES_KEY = {
    publicTalk: 'publicTalkMinutes',
    watchtowerStudy: 'watchtowerStudyMinutes'
  };
  const WEEKEND_ITEM_TITLE_KEY = {
    publicTalk: 'publicTalkTitle',
    watchtowerStudy: 'watchtowerStudyTitle'
  };

  app.post('/api/meeting-mode/weekend-item', async (req, res) => {
    const { item, deltaMinutes, title } = req.body || {};
    const minutesKey = WEEKEND_ITEM_MINUTES_KEY[item];
    const titleKey = WEEKEND_ITEM_TITLE_KEY[item];
    if (!minutesKey) {
      return res.status(400).json({ error: 'item must be "publicTalk" or "watchtowerStudy"' });
    }

    const next = { ...currentMeetingMode };
    if (typeof deltaMinutes === 'number') {
      const current = next[minutesKey] ?? meetingMode.WEEKEND_DEFAULTS[minutesKey];
      next[minutesKey] = meetingMode.clampWeekendMinutes(current + deltaMinutes);
    }
    if (typeof title === 'string') {
      next[titleKey] = meetingMode.sanitizeWeekendTitle(title);
    }
    currentMeetingMode = next;
    meetingMode.save(currentMeetingMode);
    try {
      await refreshSchedule(false);
    } catch (err) {
      // schedule talks still reflect the change even if the feed fetch failed
    }
    res.json({ [minutesKey]: currentMeetingMode[minutesKey], [titleKey]: currentMeetingMode[titleKey] });
  });

  app.get('/api/timer', (req, res) => {
    engine._emit();
    res.json({ ok: true });
  });

  app.post('/api/timer/start', (req, res) => {
    const { talkId, title, targetSeconds } = req.body || {};
    engine.startCountdown({ talkId, title, targetSeconds: targetSeconds || 0 });
    res.json({ ok: true });
  });

  app.post('/api/timer/manual/start', (req, res) => {
    const { title, targetSeconds } = req.body || {};
    engine.startStopwatch({ title, targetSeconds: targetSeconds || 0 });
    res.json({ ok: true });
  });

  app.post('/api/timer/pause', (req, res) => { engine.pause(); res.json({ ok: true }); });
  app.post('/api/timer/resume', (req, res) => { engine.resume(); res.json({ ok: true }); });
  app.post('/api/timer/stop', (req, res) => { engine.stop(); res.json({ ok: true }); });

  app.post('/api/timer/adjust', (req, res) => {
    const { deltaSeconds } = req.body || {};
    engine.adjustTarget(deltaSeconds || 0);
    res.json({ ok: true });
  });

  app.get('/api/network', (req, res) => {
    res.json({ ips: getLocalIPs(), port, hostname: os.hostname() });
  });

  // Meeting timing log: one entry per completed segment (a talk/item or a
  // manual timing), grouped by the calendar date it was run on. Defaults to
  // today's date if none is given.
  app.get('/api/log', (req, res) => {
    const date = (req.query.date && /^\d{4}-\d{2}-\d{2}$/.test(req.query.date))
      ? req.query.date
      : sessionLog.todayDateStr();
    res.json({ date, entries: sessionLog.readLogForDate(date) });
  });

  app.get('/api/log/dates', (req, res) => {
    res.json({ dates: sessionLog.listLoggedDates() });
  });

  // The control page's own "retained actual time" display (next to each
  // talk's Start/Stop buttons) is separate from the permanent log above -
  // it's just today's entries since the last time someone cleared it, so
  // it can be wiped clean before a new meeting (e.g. the Sunday afternoon
  // meeting) without touching the real record.
  app.get('/api/log/session', (req, res) => {
    res.json(sessionLog.readSessionLog());
  });

  app.post('/api/log/session/clear', (req, res) => {
    res.json({ since: sessionLog.setSessionSince(Date.now()) });
  });

  app.get('/api/display-settings', (req, res) => {
    res.json({
      settings: currentDisplaySettings,
      font: displaySettings.resolveFont(currentDisplaySettings.fontId),
      fontOptions: displaySettings.FONT_OPTIONS
    });
  });

  app.post('/api/display-settings', (req, res) => {
    const { fontId, idleBackground, clockTextColor } = req.body || {};
    if (fontId) currentDisplaySettings.fontId = fontId;
    if (idleBackground) currentDisplaySettings.idleBackground = idleBackground;
    if (clockTextColor) currentDisplaySettings.clockTextColor = clockTextColor;
    displaySettings.save(currentDisplaySettings);
    broadcast({
      type: 'displaySettings',
      settings: currentDisplaySettings,
      font: displaySettings.resolveFont(currentDisplaySettings.fontId)
    });
    res.json({ ok: true, settings: currentDisplaySettings });
  });

  // Keep the meeting log from growing forever: drop anything over a year
  // old at startup, then re-check once a day in case the app is left
  // running continuously for long stretches rather than being restarted.
  sessionLog.pruneOldLogs();
  setInterval(() => sessionLog.pruneOldLogs(), 24 * 60 * 60 * 1000);

  return new Promise((resolve, reject) => {
    // Without this, a bound-port conflict (e.g. a leftover instance of this
    // same app still running from before) would leave this promise neither
    // resolved nor rejected - main.js's `await startServer(...)` would just
    // hang forever with no window ever appearing and no error shown.
    server.once('error', (err) => {
      reject(err);
    });
    server.listen(port, () => {
      console.log(`Kiosk timer server listening on port ${port}`);
      console.log(`Control page:  http://<this-pc-ip>:${port}/control.html`);
      console.log(`Display page:  http://<this-pc-ip>:${port}/display.html`);
      getLocalIPs().forEach((ip) => console.log(`  -> try http://${ip}:${port}/control.html`));
      resolve({ app, server, port });
    });
  });
}

module.exports = { startServer };

// Allow running standalone (no Electron) for testing: `node server/index.js`
if (require.main === module) {
  startServer({ port: process.env.PORT ? Number(process.env.PORT) : 8099 });
}
