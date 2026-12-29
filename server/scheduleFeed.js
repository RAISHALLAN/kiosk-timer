// Replicates OnlyT's "automatic mode" behaviour:
// pulls a public, community-maintained JSON feed describing the duration
// (in minutes) of each ministry-school/meeting item for the week, keyed by
// the Monday date of that week. Caches it locally and only re-fetches when
// the cache is missing or older than CACHE_MAX_AGE_DAYS.
//
// Feed shape (array of objects), e.g.:
// [
//   { "date": "2026-12-21", "talks": [
//       { "type": "Ministry1", "minutes": 4,  "isStudentTalk": false },
//       { "type": "Ministry2", "minutes": 2,  "isStudentTalk": true  },
//       { "type": "Living1",   "minutes": 15, "isStudentTalk": false }
//   ]}
// ]

const fs = require('fs');
const path = require('path');
const fetch = require('node-fetch');

const DEFAULT_FEED_URL = 'https://soundbox.blob.core.windows.net/meeting-feeds/feed.json';
const CACHE_MAX_AGE_DAYS = 20;
const CACHE_FILE = path.join(__dirname, '..', 'data', 'feed-cache.json');

function ensureDataDir() {
  const dir = path.dirname(CACHE_FILE);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function mondayOfWeek(d) {
  const date = new Date(d);
  const day = date.getDay(); // 0 = Sunday
  const diff = (day === 0 ? -6 : 1) - day;
  date.setDate(date.getDate() + diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

function cacheIsFresh() {
  if (!fs.existsSync(CACHE_FILE)) return false;
  const stat = fs.statSync(CACHE_FILE);
  const ageDays = (Date.now() - stat.mtimeMs) / (1000 * 60 * 60 * 24);
  return ageDays <= CACHE_MAX_AGE_DAYS;
}

function readCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8'));
  } catch {
    return null;
  }
}

function writeCache(data) {
  ensureDataDir();
  fs.writeFileSync(CACHE_FILE, JSON.stringify(data, null, 2), 'utf8');
}

async function fetchFeed(feedUrl) {
  const res = await fetch(feedUrl, {
    headers: { 'User-Agent': 'kiosk-timer/1.0' },
    timeout: 15000
  });
  if (!res.ok) throw new Error(`Feed fetch failed: HTTP ${res.status}`);
  return res.json();
}

function findWeek(meetings, monday) {
  if (!Array.isArray(meetings)) return null;
  const key = monday.toISOString().slice(0, 10);
  return meetings.find((m) => (m.date || '').slice(0, 10) === key) || null;
}

/**
 * Returns this week's meeting data ({ date, talks: [...] }) or null.
 * forceRefresh=true ignores the cache-age check (used by the manual
 * "refresh now" control / the Monday-morning scheduled refresh).
 */
async function getThisWeek({ feedUrl = DEFAULT_FEED_URL, forceRefresh = false } = {}) {
  const monday = mondayOfWeek(new Date());
  let meetings = null;

  if (!forceRefresh && cacheIsFresh()) {
    meetings = readCache();
  }

  const needsLive = !meetings || !findWeek(meetings, monday);
  if (needsLive) {
    try {
      meetings = await fetchFeed(feedUrl);
      writeCache(meetings);
    } catch (err) {
      // Fall back to whatever is cached, even if stale, rather than nothing.
      if (!meetings) meetings = readCache();
      if (!meetings) throw err;
    }
  }

  return { monday: monday.toISOString().slice(0, 10), meeting: findWeek(meetings, monday) };
}

module.exports = { getThisWeek, mondayOfWeek, DEFAULT_FEED_URL };
