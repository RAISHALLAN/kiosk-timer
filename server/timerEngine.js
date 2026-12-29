const EventEmitter = require('events');

// Colour bands for the display, in seconds-remaining (countdown) or
// seconds-over-target (stopwatch). Tweak freely.
const COUNTDOWN_AMBER_THRESHOLD_SECS = 30; // countdown: glows amber inside the last 30s,
                                             // then red the moment it hits zero/over time
const STOPWATCH_AMBER_THRESHOLD_SECS = 60; // stopwatch: turns amber 60s past target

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
      colour: 'normal'        // 'normal' | 'amber' | 'red'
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
    let colour = 'normal';

    if (this.state.mode === 'countdown') {
      const remaining = this.state.targetSeconds - elapsed;
      if (remaining <= 0) colour = 'red';
      else if (remaining <= COUNTDOWN_AMBER_THRESHOLD_SECS) colour = 'amber';
    } else {
      // stopwatch: only colour-change if a target was given
      if (this.state.targetSeconds > 0) {
        const over = elapsed - this.state.targetSeconds;
        if (over >= STOPWATCH_AMBER_THRESHOLD_SECS) colour = 'red';
        else if (over >= 0) colour = 'amber';
      }
    }

    this.state.colour = colour;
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
      elapsedSeconds: elapsed,
      remainingSeconds: remaining,
      isRunning: this.state.isRunning,
      colour: this.state.colour
    });
  }
}

module.exports = TimerEngine;
