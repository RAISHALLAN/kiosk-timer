# Kiosk Timer

A meeting timer built to replace the remote-control part of OnlyT with:

- The same weekly auto-fetch of ministry-school/living-part durations
  (pulls the same public feed OnlyT uses, `feed.json`, keyed by the Monday
  of each week; refreshes automatically every Monday at 05:00, or on demand).
- A **manual count-up (stopwatch)** mode for anything not in the schedule —
  counts up from zero, optionally changes colour once it passes an allotted
  time, but never stops itself.
- A **fullscreen display window** that opens automatically on a monitor —
  it defaults to the first non-primary monitor it finds, but you can pick
  which connected monitor it uses (see "Display monitor" in the control
  page), and it remembers your choice next time.
- A **control page** — open it in a browser on any Android phone, tablet,
  or PC on the same Wi-Fi network to start/stop talks, start a manual
  count-up, pause/resume, nudge the time up/down, or pick the display
  monitor. It's one plain web page usable from any of them at once —
  nothing to install anywhere.

It runs persistently as one app on the Windows 11 PC.

## New features

- **Colour stages** for countdowns and count-ups with a set time. The numbers
  go green, yellow, orange and dark red, in proportion to the time set (yellow
  at most 5 minutes from the end, dark red at most 2), flash faster for the
  last 20 seconds, then flash red/white when over time.
- **Allotted time** on the display keeps the starting value when the running
  timer is adjusted.
- **Quick guide** under the Help menu, covering addresses, colours and setting
  up a display on a PC or Fire TV Stick (also at `/guide.html`).
- **About** box links to this GitHub page.
- **`Build timer.cmd`**: double-click to build the Windows .exe.

## Running it

You'll need [Node.js](https://nodejs.org) (LTS) installed on the Windows PC.

```
npm install
npm start
```

That installs Electron (first run only — downloads ~100MB) and launches
the app: it starts the local server, opens the fullscreen display window on
your second monitor, and puts a tray icon in the system tray (right-click
it for "Show control window" / "Reopen display window" / "Quit").

The console/terminal prints the phone-facing URL, e.g.:

```
-> try http://192.168.1.42:8099/control.html
```

Open that address in Chrome on the Android phone (same Wi-Fi network).
Bookmark it or add it to the home screen for quick access.

## Building a standalone Windows .exe (optional)

Once you're happy with it, package it as a single portable .exe so it
doesn't need `npm start` each time:

```
npm run dist
```

This uses `electron-builder` and produces a portable executable in `dist/`.
(This step needs to be run on Windows, or with electron-builder's
Windows-build support set up — I built and tested the server/timer logic
here but could not build or run the actual Windows executable or test a
real second monitor from this sandbox, since it has no Windows machine or
display attached.)

## What's reused from OnlyT, and what isn't

- **Reused**: the same public schedule feed URL
  (`soundbox.blob.core.windows.net/meeting-feeds/feed.json`) and the same
  "cache locally, re-fetch if stale, key by Monday" logic as OnlyT's
  `TimesFeed.cs` / `TalkScheduleAuto.cs`.
- **Not included** (wasn't asked for, but flagging in case it's wanted
  later): OnlyT's adaptive time redistribution (shortening/lengthening
  later talks automatically if the meeting runs early/late), the bell
  sound, PDF reporting/LiteDB history, NDI video streaming output, and
  "File-based" schedule mode. All of these would bolt on to this same
  codebase without a rewrite if you want them.

## Project layout

```
main.js              Electron entry point — starts the server, opens the
                      fullscreen display window on monitor 2, sets up the
                      tray icon.
server/index.js       Express + WebSocket server; REST API; broadcasts
                      timer state to both the display and control pages.
server/scheduleFeed.js Weekly feed fetch/cache logic.
server/timerEngine.js  The countdown/stopwatch state machine.
public/display.html    What shows on the second monitor.
public/control.html    What you open on the Android phone.
```

## REST API (for reference / scripting)

- `GET  /api/schedule` — this week's talks (fetches if not cached)
- `POST /api/schedule/refresh` — force a re-fetch now
- `POST /api/timer/start` `{talkId, title, targetSeconds}` — start a countdown
- `POST /api/timer/manual/start` `{title, targetSeconds}` — start count-up
  (targetSeconds optional — only affects colour-change, never stops it)
- `POST /api/timer/pause` / `/resume` / `/stop`
- `POST /api/timer/adjust` `{deltaSeconds}` — nudge the current target up/down
