const fs = require('fs');
const path = require('path');
const { dataDir } = require('./dataDir');

function pad(n) {
  return String(n).padStart(2, '0');
}

// Date folder is based on the PC's own local time/date, since that's what
// matches the actual meeting day in the hall. Tuesday/Thursday midweek
// meetings and the Sunday morning/afternoon meetings each land on their own
// calendar date except the two Sunday meetings, which share one date -
// their entries live in the same file but stay easy to tell apart by the
// clock time on each entry (morning vs afternoon).
function dateStrFor(ms) {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function logFileForDate(dateStr) {
  return path.join(dataDir(), 'logs', dateStr, 'log.json');
}

function readLogFile(dateStr) {
  try {
    return JSON.parse(fs.readFileSync(logFileForDate(dateStr), 'utf8'));
  } catch {
    return [];
  }
}

// Record one completed segment (a schedule item or a manual timing that was
// started and has now stopped, or been replaced by something else starting
// without being stopped first). Every segment gets its own permanent entry -
// stopping and starting the SAME item again later creates a brand new entry
// with its own fresh timing; it never overwrites or merges with the one
// before it. Pausing/resuming a still-running segment never creates an
// entry on its own - only a real end-of-segment does.
function logSegment(entry) {
  // Ignore anything implausibly short (e.g. an accidental double-tap of
  // Start/Stop) so the log stays a useful record of actual talks given.
  if (!entry.startedAtMs || entry.actualSeconds < 3) return;

  const dateStr = dateStrFor(entry.startedAtMs);
  const file = logFileForDate(dateStr);
  fs.mkdirSync(path.dirname(file), { recursive: true });

  const existing = readLogFile(dateStr);
  existing.push({
    talkId: entry.talkId,
    title: entry.title,
    mode: entry.mode,
    meetingMode: entry.meetingMode || null,
    targetSeconds: entry.targetSeconds,
    actualSeconds: entry.actualSeconds,
    startedAt: new Date(entry.startedAtMs).toISOString(),
    stoppedAt: new Date(entry.stoppedAtMs).toISOString()
  });
  fs.writeFileSync(file, JSON.stringify(existing, null, 2), 'utf8');
}

function readLogForDate(dateStr) {
  return readLogFile(dateStr);
}

function listLoggedDates() {
  const logsRoot = path.join(dataDir(), 'logs');
  try {
    return fs.readdirSync(logsRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()
      .reverse();
  } catch {
    return [];
  }
}

function todayDateStr() {
  return dateStrFor(Date.now());
}

// Delete any date folder older than maxAgeDays (default 1 year), so the log
// doesn't grow forever on a PC that's left running continuously. Each
// folder's own date (not when it happens to be scanned) decides whether
// it's due for removal.
function pruneOldLogs(maxAgeDays = 365) {
  const logsRoot = path.join(dataDir(), 'logs');
  const cutoffMs = Date.now() - maxAgeDays * 24 * 60 * 60 * 1000;
  let folders;
  try {
    folders = fs.readdirSync(logsRoot, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);
  } catch {
    return [];
  }
  const removed = [];
  for (const dateStr of folders) {
    const ms = Date.parse(dateStr);
    if (!Number.isNaN(ms) && ms < cutoffMs) {
      fs.rmSync(path.join(logsRoot, dateStr), { recursive: true, force: true });
      removed.push(dateStr);
    }
  }
  return removed;
}

// The permanent per-day log (above) is never touched by this - it's the
// historical record used by the admin page's Meeting log, and two Sunday
// meetings sharing one calendar date is fine there since each entry still
// carries its own clock time. This is a separate, much simpler thing: a
// "session start" marker so the control page's own retained-time display
// can be wiped clean between back-to-back meetings on the same day (e.g.
// the Sunday morning meeting's times shouldn't still be showing when the
// afternoon one starts), without deleting anything from the real log.
function sessionMarkerFile() {
  return path.join(dataDir(), 'session-marker.json');
}

function getSessionSince() {
  try {
    const data = JSON.parse(fs.readFileSync(sessionMarkerFile(), 'utf8'));
    return data.since || 0;
  } catch {
    return 0;
  }
}

function setSessionSince(ms) {
  const file = sessionMarkerFile();
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ since: ms }, null, 2), 'utf8');
  return ms;
}

// Today's log entries started at or after the session marker - what the
// control page's retained-time display should currently be showing.
function readSessionLog() {
  const since = getSessionSince();
  const entries = readLogFile(todayDateStr()).filter(
    (e) => Date.parse(e.startedAt) >= since
  );
  return { since, entries };
}

module.exports = {
  logSegment,
  readLogForDate,
  listLoggedDates,
  todayDateStr,
  getSessionSince,
  setSessionSince,
  readSessionLog,
  pruneOldLogs
};
