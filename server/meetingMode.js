const fs = require('fs');
const path = require('path');
const { dataDir } = require('./dataDir');

// OnlyT itself treats these as fixed, non-adjustable durations that never
// come from the weekly feed — the feed only ever carries the variable
// Ministry items + Living part. We replicate that split here:
//   - Congregation Bible Study: always 30 minutes, midweek meeting only.
//   - Public Talk / Watchtower Study: always 30 / 60 minutes, weekend only.
// (codes match OnlyT's own TalkTypesAutoMode enum, for consistency)
const FIXED_ITEMS = {
  congBibleStudy: { talkType: 4000, label: 'Congregation Bible Study', minutes: 30 },
  publicTalk: { talkType: 7000, label: 'Public Talk', minutes: 30 },
  watchtowerStudy: { talkType: 8000, label: 'Watchtower Study', minutes: 60 }
};

const SETTINGS_FILE = path.join(dataDir(), 'meeting-mode.json');

const CBS_MIN_MINUTES = 1;
const CBS_MAX_MINUTES = 60;
const CBS_DEFAULT_MINUTES = 30;

// Public Talk / Watchtower Study lengths are also adjustable now (circuit
// visits, running long/short, etc), and their titles can be overridden too
// (visiting speaker, that week's WT study subject) while still falling back
// to the plain "Public Talk" / "Watchtower Study" preset when left blank.
const WEEKEND_MIN_MINUTES = 1;
const WEEKEND_MAX_MINUTES = 120;
const WEEKEND_TITLE_MAX_LENGTH = 80;

function defaultModeForToday() {
  // Sunday is the usual weekend-meeting day; every other day defaults to midweek.
  return new Date().getDay() === 0 ? 'weekend' : 'midweek';
}

function clampCbsMinutes(n) {
  return Math.max(CBS_MIN_MINUTES, Math.min(CBS_MAX_MINUTES, Math.round(n)));
}

function clampWeekendMinutes(n) {
  return Math.max(WEEKEND_MIN_MINUTES, Math.min(WEEKEND_MAX_MINUTES, Math.round(n)));
}

function sanitizeWeekendTitle(title) {
  return String(title || '').trim().slice(0, WEEKEND_TITLE_MAX_LENGTH);
}

const WEEKEND_DEFAULTS = {
  publicTalkMinutes: FIXED_ITEMS.publicTalk.minutes,
  watchtowerStudyMinutes: FIXED_ITEMS.watchtowerStudy.minutes,
  publicTalkTitle: '',
  watchtowerStudyTitle: ''
};

function load() {
  try {
    const raw = fs.readFileSync(SETTINGS_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed && (parsed.mode === 'midweek' || parsed.mode === 'weekend')) {
      // Congregation Bible Study is often cut back on the night, so its
      // default length (normally 30 min) is user-adjustable, independent
      // of the mode toggle - fill in a sane default for files saved before
      // this existed.
      if (typeof parsed.congBibleStudyMinutes !== 'number') {
        parsed.congBibleStudyMinutes = CBS_DEFAULT_MINUTES;
      }
      // Same migration for the newer weekend-item overrides.
      for (const key of Object.keys(WEEKEND_DEFAULTS)) {
        if (parsed[key] === undefined) parsed[key] = WEEKEND_DEFAULTS[key];
      }
      return parsed;
    }
  } catch (err) {
    // no saved override yet - fall through to the day-based default
  }
  return {
    mode: defaultModeForToday(), manual: false,
    congBibleStudyMinutes: CBS_DEFAULT_MINUTES,
    ...WEEKEND_DEFAULTS
  };
}

function save(settings) {
  fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
}

module.exports = {
  FIXED_ITEMS, defaultModeForToday, load, save, clampCbsMinutes,
  CBS_MIN_MINUTES, CBS_MAX_MINUTES, CBS_DEFAULT_MINUTES,
  clampWeekendMinutes, sanitizeWeekendTitle,
  WEEKEND_MIN_MINUTES, WEEKEND_MAX_MINUTES, WEEKEND_TITLE_MAX_LENGTH, WEEKEND_DEFAULTS
};
