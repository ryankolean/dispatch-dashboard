# Dispatch Monitor

A Kanban-style dashboard for monitoring Claude dispatch task sessions in real-time. Built with Vite + React + Tailwind CSS.

## Features

- **Kanban board** with columns: Queued → Running → Stuck → Completed → Failed
- **Stuck task detection** — tasks stalled > 10 min without turn progress surface automatically
- **Auto-heal** — stuck tasks are killed and restarted automatically (toggle on/off)
- **Restart counter** — tracks attempts per task (🔄 2/3), stops at 3 and marks "Failed - Max Retries"
- **Live durations** — card timers update every second
- Dark industrial NOC aesthetic

## Setup

```bash
npm install
npm run dev
```

Opens at `http://localhost:5173`

## Configuration

In `src/components/DispatchDashboard.jsx`:

```js
const STUCK_THRESHOLD_MS = 30_000   // 30s (demo) — set to 10 * 60_000 for production
const POLL_INTERVAL_MS   = 2_000    // how often to poll/simulate
const MAX_RESTARTS       = 3        // auto-heal attempts before marking as failed
```

## Status

Currently uses **mock data** to demonstrate all states. The next step is wiring to the real dispatch session API.

## Project structure

```
src/
  components/
    DispatchDashboard.jsx   # Main component — all state, logic, and UI
  App.jsx
  index.css                 # Tailwind + global styles + keyframe animations
```
