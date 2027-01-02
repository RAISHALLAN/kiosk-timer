const EventEmitter = require('events');

// Colour stages, proportional to the set time. Used for both the countdown
// and a count-up that has a set time. Tweak freely (all values in seconds).
const AMBER = { fraction: 1 / 6, min: 45, max: 300 };    // yellow, then orange
const DARK_RED = { fraction: 1 / 15, min: 30, max: 120 };
const FINAL_FLASH_SECS = 20;                              // faster red flash

function stageStart(targetSeconds, { fraction, min, max }) {
  return Math.min(max, Math.max(min, Math.round(targetSeconds * fraction)));
}

function colourFor(targetSeconds, elapsed) {
  if (targetSeconds <= 0) return 'normal'; // nothing to be proportional to
  const remaining = targetSeconds - elapsed;
  if (remaining <= 0) return 'red';        // over time
  if (remaining <= FINAL_FLASH_SECS) return 'final';
  const darkRed = stageStart(targetSeconds, DARK_RED);
  if (remaining <= darkRed) return 'darkred';
  const amber = stageStart(targetSeconds, AMBER);
  if (remaining <= (amber + darkRed) / 2) return 'orange';
  if (remaining <= amber) return 'yellow';
  return 'normal';
}

class TimerEngine extends EventEmitter {
  constructor() {
    super();
    this.reset();
    this._interval = setInterval(() => this._tick(), 200);
  }

  reset() {
    this.state = {
      mode: 'idle',          // 'idle' | 'countdown' | 'stopwatch'
      talkId: null,
      title: '',
      targetSeconds: 0,      // allotted duration (countdown target, or
                              // stopwatch's "originally allotted time" for
                              // colour-change purposes only)
      elapsedSeconds: 0,
      isRunning: false,
      startedAtMs: null,
      colour: 'normal'        // see colourFor()
    };
    this._segmentStartedAtMs = null;
  }

  // A "segment" is one item's full run: from the moment it's started to the
  // moment it's stopped (or replaced by a different item starting without
  // being stopped first) — pausing/resuming never ends a segment, only a
  // genuine Stop or a fresh Start does. Emits its final actual-vs-allotted
  // timing so it can be logged, right before the state is overwritten/reset.
  _completeCurrentSegment() {
    if (this.state.mode === 'idle') return;
    this.emit('segmentComplete', {
      talkId: this.state.talkId,
      title: this.state.title,
      mode: this.state.mode,
      targetSeconds: this.state.targetSeconds,
      actualSeconds: this._currentElapsed(),
      startedAtMs: this._segmentStartedAtMs,
      stoppedAtMs: Date.now()
    });
  }

  startCountdown({ talkId, title, targetSeconds }) {
    this._completeCurrentSegment();
    this._segmentStartedAtMs = Date.now();
    this.state = {
      mode: 'countdown',
      talkId: talkId ?? null,
      title: title || '',
      targetSeconds: Math.max(0, targetSeconds | 0),
      allottedSeconds: Math.max(0, targetSeconds | 0),
      elapsedSeconds: 0,
      isRunning: true,
      startedAtMs: Date.now(),
      colour: 'normal'
    };
    this._emit();
  }

  // Manual stopwatch (count-up). targetSeconds is optional: if given, the
  // display changes colour once elapsed passes it, but it NEVER stops on
  // its own — it just keeps counting up.
  startStopwatch({ title, targetSeconds = 0 } = {}) {
    this._completeCurrentSegment();
    this._segmentStartedAtMs = Date.now();
    this.state = {
      mode: 'stopwatch',
      talkId: null,
      title: title || 'Manual timing',
      targetSeconds: Math.max(0, targetSeconds | 0),
      allottedSeconds: Math.max(0, targetSeconds | 0),
      elapsedSeconds: 0,
      isRunning: true,
      startedAtMs: Date.now(),
      colour: 'normal'
    };
    this._emit();
  }

  pause() {
    if (!this.state.isRunning) return;
    this.state.elapsedSeconds = this._currentElapsed();
    this.state.isRunning = false;
    this.state.startedAtMs = null;
    this._emit();
  }

  resume() {
    if (this.state.isRunning || this.state.mode === 'idle') return;
    this.state.isRunning = true;
    this.state.startedAtMs = Date.now();
    this._emit();
  }

  stop() {
    this._completeCurrentSegment();
    this.reset();
    this._emit();
  }

  // Adjust the target duration up/down (e.g. +30s / -30s) while running.
  adjustTarget(deltaSeconds) {
    this.state.targetSeconds = Math.max(0, this.state.targetSeconds + (deltaSeconds | 0));
    this._emit();
  }

  _currentElapsed() {
    if (!this.state.isRunning || !this.state.startedAtMs) return this.state.elapsedSeconds;
    return this.state.elapsedSeconds + Math.floor((Date.now() - this.state.startedAtMs) / 1000);
  }

  _tick() {
    if (this.state.mode === 'idle') return;

    const elapsed = this._currentElapsed();
    this._emit(elapsed);
  }

  _emit(elapsedOverride) {
    const elapsed = elapsedOverride !== undefined ? elapsedOverride : this._currentElapsed();
    const remaining = this.state.mode === 'countdown' ? this.state.targetSeconds - elapsed : null;
    this.emit('state', {
      mode: this.state.mode,
      talkId: this.state.talkId,
      title: this.state.title,
      targetSeconds: this.state.targetSeconds,
      allottedSeconds: this.state.allottedSeconds || 0,
      elapsedSeconds: elapsed,
      remainingSeconds: remaining,
      isRunning: this.state.isRunning,
      colour: this.state.mode === 'idle' ? 'normal' : colourFor(this.state.targetSeconds, elapsed)
    });
  }
}

module.exports = TimerEngine;
