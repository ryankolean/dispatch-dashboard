import { useReducer, useEffect, useRef, useState } from 'react'

// ─── Constants ────────────────────────────────────────────────────────────────

/** Threshold (ms) a running task can go without a turn advance before it's stuck.
 *  Set to 30s for demo visibility; production should use 10 * 60_000. */
const STUCK_THRESHOLD_MS = 30_000
const POLL_INTERVAL_MS   = 2_000
const MAX_RESTARTS       = 3

// ─── Design tokens ────────────────────────────────────────────────────────────

const T = {
  bg:        '#05050e',
  surface:   '#090912',
  card:      '#0c0c1e',
  border:    '#14142a',
  borderHi:  '#22224a',

  queued:    '#4d82ff',
  running:   '#00cfff',
  stuck:     '#ff8c00',
  completed: '#00e076',
  failed:    '#ff2d55',

  text:      '#d0d0f0',
  textDim:   '#60608a',
  mono:      "'Space Mono', 'Courier New', Courier, monospace",
  head:      "'Orbitron', 'Share Tech Mono', 'Space Mono', monospace",
}

const STATUS_CFG = {
  queued:    { color: T.queued,    bg: '#4d82ff14', label: 'QUEUED',    dot: '◌' },
  running:   { color: T.running,   bg: '#00cfff10', label: 'RUNNING',   dot: '◉' },
  stuck:     { color: T.stuck,     bg: '#ff8c0014', label: 'STUCK',     dot: '⚠' },
  completed: { color: T.completed, bg: '#00e07610', label: 'DONE',      dot: '✓' },
  failed:    { color: T.failed,    bg: '#ff2d5514', label: 'FAILED',    dot: '✕' },
}

const COLUMNS = ['queued', 'running', 'stuck', 'completed', 'failed']

// ─── Helpers ──────────────────────────────────────────────────────────────────

function fmtDuration(ms) {
  const s = Math.floor(Math.abs(ms) / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  if (m < 60) return `${m}m ${s % 60}s`
  return `${Math.floor(m / 60)}h ${m % 60}m`
}

function truncId(id, n = 14) {
  return id.length > n ? id.slice(0, n) + '…' : id
}

// ─── Mock task factory ────────────────────────────────────────────────────────

const NOW = Date.now()
const mins = n => n * 60_000

function task(overrides) {
  return {
    restartCount: 0,
    turnCount:    0,
    lastTurnTime: NOW,
    startTime:    NOW,
    failureReason: null,
    ...overrides,
  }
}

const INITIAL_TASKS = [
  // ── QUEUED
  task({ id: 'q1', title: 'Refactor auth middleware',   sessionId: 'sess_4f8a2b1c9e6d', status: 'queued', repo: 'api-gateway',  cwd: '/srv/api-gateway',  prompt: 'Refactor the auth middleware to support OAuth2 flows' }),
  task({ id: 'q2', title: 'Add token rate limiting',    sessionId: 'sess_7d3e5f2a1b8c', status: 'queued', repo: 'edge-proxy',   cwd: '/srv/edge-proxy',   prompt: 'Implement token bucket rate limiting on all API routes' }),

  // ── RUNNING
  task({ id: 'r1', title: 'Database migration v12',     sessionId: 'sess_9a1c4d8f3e7b', status: 'running', turnCount: 7,  lastTurnTime: NOW - mins(2),   startTime: NOW - mins(14), repo: 'data-core',    cwd: '/srv/data-core',    prompt: 'Run and validate DB migration to schema v12' }),
  task({ id: 'r2', title: 'Write unit tests for parser', sessionId: 'sess_2b6e9f4c7a1d', status: 'running', turnCount: 3,  lastTurnTime: NOW - mins(1),   startTime: NOW - mins(5),  repo: 'parser-lib',   cwd: '/srv/parser-lib',   prompt: 'Write comprehensive unit tests for parser module' }),
  task({ id: 'r3', title: 'Generate OpenAPI spec',       sessionId: 'sess_5c8a1d2e6f3b', status: 'running', turnCount: 12, lastTurnTime: NOW - mins(0.5), startTime: NOW - mins(8),  repo: 'api-docs',     cwd: '/srv/api-docs',     prompt: 'Generate complete OpenAPI 3.0 spec from codebase' }),

  // ── STUCK (stalled running tasks moved to stuck column)
  task({ id: 's1', title: 'Deploy to staging',          sessionId: 'sess_1e4f7a3c9b2d', status: 'stuck', turnCount: 4, lastTurnTime: NOW - mins(15), startTime: NOW - mins(22), restartCount: 1, repo: 'deploy-runner', cwd: '/srv/deploy-runner', prompt: 'Deploy latest build to staging environment' }),
  task({ id: 's2', title: 'Scrape product catalog',     sessionId: 'sess_8b3e6f1a4d9c', status: 'stuck', turnCount: 9, lastTurnTime: NOW - mins(20), startTime: NOW - mins(35), restartCount: 2, repo: 'scraper-bot',  cwd: '/srv/scraper-bot',  prompt: 'Scrape and index full product catalog from vendor API' }),

  // ── COMPLETED
  task({ id: 'c1', title: 'Setup CI pipeline',          sessionId: 'sess_3d7f2a9e1c6b', status: 'completed', turnCount: 18, lastTurnTime: NOW - mins(30),  startTime: NOW - mins(52),  repo: 'infra-config',  cwd: '/srv/infra-config',  prompt: 'Configure GitHub Actions CI/CD pipeline' }),
  task({ id: 'c2', title: 'Update npm dependencies',    sessionId: 'sess_6a2c5e8f1d4b', status: 'completed', turnCount: 6,  lastTurnTime: NOW - mins(45),  startTime: NOW - mins(50),  repo: 'frontend-app',  cwd: '/srv/frontend-app',  prompt: 'Update all npm deps to latest stable versions' }),
  task({ id: 'c3', title: 'Write v2.1 changelog',       sessionId: 'sess_9f1a4e7c2b5d', status: 'completed', turnCount: 4,  lastTurnTime: NOW - mins(120), startTime: NOW - mins(124), repo: 'docs',          cwd: '/srv/docs',          prompt: 'Write changelog entries for v2.1 release' }),

  // ── FAILED
  task({ id: 'f1', title: 'Sync legacy CRM data',       sessionId: 'sess_4e8f3b1c7a2d', status: 'failed', turnCount: 2,  lastTurnTime: NOW - mins(60), startTime: NOW - mins(90), restartCount: 3, failureReason: 'Max Retries Exceeded',         repo: 'crm-sync',      cwd: '/srv/crm-sync',      prompt: 'Sync all legacy CRM records to new system' }),
  task({ id: 'f2', title: 'Build release package',      sessionId: 'sess_2c5a8d1e4f7b', status: 'failed', turnCount: 11, lastTurnTime: NOW - mins(15), startTime: NOW - mins(25), restartCount: 0, failureReason: 'Exit code 1 — build script error', repo: 'build-system',  cwd: '/srv/build-system',  prompt: 'Build and package v3.0 release artifacts' }),
]

// ─── Reducer ──────────────────────────────────────────────────────────────────

const INIT_STATE = { tasks: INITIAL_TASKS, autoHeal: true }

function reducer(state, action) {
  const patch = (id, changes) => ({
    ...state,
    tasks: state.tasks.map(t => t.id === id ? { ...t, ...changes } : t),
  })

  switch (action.type) {
    case 'ADVANCE_TURN': {
      const task = state.tasks.find(t => t.id === action.id)
      return patch(action.id, { turnCount: task.turnCount + 1, lastTurnTime: Date.now() })
    }
    case 'MARK_STUCK':
      return patch(action.id, { status: 'stuck' })
    case 'RESTART_TASK': {
      const task = state.tasks.find(t => t.id === action.id)
      return patch(action.id, {
        status: 'running',
        restartCount: task.restartCount + 1,
        turnCount: 0,
        lastTurnTime: Date.now(),
        startTime: Date.now(),
      })
    }
    case 'FAIL_MAX_RETRIES':
      return patch(action.id, { status: 'failed', failureReason: 'Max Retries Exceeded' })
    case 'COMPLETE_TASK':
      return patch(action.id, { status: 'completed', lastTurnTime: Date.now() })
    case 'TOGGLE_AUTO_HEAL':
      return { ...state, autoHeal: !state.autoHeal }
    default:
      return state
  }
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function StatusBadge({ status }) {
  const cfg = STATUS_CFG[status] || STATUS_CFG.queued
  const isPulse = status === 'running' || status === 'stuck'
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 5,
      padding: '2px 8px', borderRadius: 3,
      background: cfg.bg,
      border: `1px solid ${cfg.color}45`,
      color: cfg.color,
      fontFamily: T.mono,
      fontSize: 9, fontWeight: 700,
      letterSpacing: '0.1em',
      whiteSpace: 'nowrap',
    }}>
      <span className={isPulse ? 'dot-pulse' : ''} style={{ fontSize: 10 }}>{cfg.dot}</span>
      {cfg.label}
    </span>
  )
}

function RestartBadge({ count }) {
  if (count === 0) return null
  const atMax = count >= MAX_RESTARTS
  return (
    <span style={{
      display: 'inline-flex', alignItems: 'center', gap: 4,
      padding: '2px 7px', borderRadius: 3,
      background: atMax ? '#ff2d5520' : '#ff8c0018',
      border: `1px solid ${atMax ? '#ff2d5560' : '#ff8c0055'}`,
      color: atMax ? T.failed : T.stuck,
      fontFamily: T.mono,
      fontSize: 9, fontWeight: 700,
      letterSpacing: '0.05em',
    }}>
      🔄 {count}/{MAX_RESTARTS}
    </span>
  )
}

function TaskCard({ task, now }) {
  const isStuck    = task.status === 'stuck'
  const isRunning  = task.status === 'running'
  const duration   = now - task.startTime
  const stuckFor   = isStuck ? now - task.lastTurnTime : 0
  const cfg        = STATUS_CFG[task.status] || STATUS_CFG.queued

  return (
    <div
      className={`card-enter ${isStuck ? 'card-stuck' : ''}`}
      style={{
        background: T.card,
        border: `1px solid ${isStuck ? T.stuck + '50' : T.border}`,
        borderRadius: 6,
        overflow: 'hidden',
        position: 'relative',
        transition: 'border-color 0.2s',
      }}
    >
      {/* Status accent bar */}
      <div style={{
        position: 'absolute', left: 0, top: 0, bottom: 0, width: 3,
        background: cfg.color,
        opacity: 0.75,
      }} />

      <div style={{ padding: '11px 13px 11px 16px' }}>
        {/* Top row: status badge + restart badge */}
        <div style={{
          display: 'flex', alignItems: 'center',
          justifyContent: 'space-between', marginBottom: 8,
        }}>
          <StatusBadge status={task.status} />
          <RestartBadge count={task.restartCount} />
        </div>

        {/* Title */}
        <div style={{
          color: T.text,
          fontFamily: T.mono,
          fontSize: 12, fontWeight: 700,
          lineHeight: 1.35,
          marginBottom: 3,
        }}>
          {task.title}
        </div>

        {/* Session ID */}
        <div style={{
          color: T.textDim,
          fontFamily: T.mono,
          fontSize: 9,
          letterSpacing: '0.05em',
          marginBottom: 8,
        }}>
          {truncId(task.sessionId)}
        </div>

        {/* Failure reason */}
        {task.failureReason && (
          <div style={{
            padding: '4px 8px', borderRadius: 3, marginBottom: 8,
            background: '#ff2d5510',
            border: '1px solid #ff2d5530',
            color: T.failed,
            fontFamily: T.mono,
            fontSize: 9,
          }}>
            ✕ {task.failureReason}
          </div>
        )}

        {/* Stuck warning */}
        {isStuck && (
          <div style={{
            padding: '4px 8px', borderRadius: 3, marginBottom: 8,
            background: '#ff8c0010',
            border: '1px solid #ff8c0030',
            color: T.stuck,
            fontFamily: T.mono,
            fontSize: 9,
          }}>
            ⚠ Stalled {fmtDuration(stuckFor)} — no turn progress
          </div>
        )}

        {/* Repo / CWD */}
        <div style={{
          borderTop: `1px solid ${T.border}`,
          paddingTop: 8,
          marginTop: 4,
        }}>
          <div style={{
            display: 'flex', alignItems: 'center', gap: 5, marginBottom: 2,
          }}>
            <span style={{ color: T.running, fontSize: 8 }}>⬡</span>
            <span style={{ color: T.textDim, fontFamily: T.mono, fontSize: 9 }}>
              {task.repo}
            </span>
          </div>
          <div style={{
            color: T.textDim, fontFamily: T.mono, fontSize: 8,
            paddingLeft: 13, opacity: 0.6, marginBottom: 8,
          }}>
            {task.cwd.length > 26 ? '…' + task.cwd.slice(-24) : task.cwd}
          </div>

          {/* Turn count + duration */}
          <div style={{
            display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          }}>
            <span style={{ color: T.textDim, fontFamily: T.mono, fontSize: 9 }}>
              Turn{' '}
              <span style={{ color: (isRunning || isStuck) ? cfg.color : T.text }}>
                {task.turnCount}
              </span>
            </span>
            <span style={{ color: T.textDim, fontFamily: T.mono, fontSize: 9 }}>
              {fmtDuration(duration)}
            </span>
          </div>
        </div>
      </div>
    </div>
  )
}

function Column({ status, tasks, now }) {
  const cfg = STATUS_CFG[status]

  return (
    <div style={{
      flex: '0 0 264px',
      display: 'flex',
      flexDirection: 'column',
      background: T.surface,
      borderRadius: 8,
      border: `1px solid ${T.border}`,
      overflow: 'hidden',
      maxHeight: 'calc(100vh - 136px)',
    }}>
      {/* Column header */}
      <div style={{
        padding: '10px 14px',
        borderBottom: `1px solid ${T.border}`,
        background: cfg.bg,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <div
            className={status === 'running' ? 'dot-pulse' : ''}
            style={{
              width: 7, height: 7, borderRadius: '50%',
              background: cfg.color,
              boxShadow: `0 0 7px ${cfg.color}`,
              flexShrink: 0,
            }}
          />
          <span style={{
            color: cfg.color,
            fontFamily: T.head,
            fontSize: 10, fontWeight: 700,
            letterSpacing: '0.14em',
          }}>
            {cfg.label}
          </span>
        </div>
        <span style={{
          color: cfg.color,
          fontFamily: T.mono,
          fontSize: 10, fontWeight: 700,
          background: `${cfg.color}18`,
          border: `1px solid ${cfg.color}40`,
          borderRadius: 10,
          padding: '1px 8px',
        }}>
          {tasks.length}
        </span>
      </div>

      {/* Task list */}
      <div style={{
        flex: 1,
        overflowY: 'auto',
        padding: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}>
        {tasks.length === 0 ? (
          <div style={{
            color: T.textDim,
            fontFamily: T.mono,
            fontSize: 9,
            textAlign: 'center',
            padding: '28px 0',
            opacity: 0.45,
            letterSpacing: '0.1em',
          }}>
            — EMPTY —
          </div>
        ) : (
          tasks.map(t => <TaskCard key={t.id} task={t} now={now} />)
        )}
      </div>
    </div>
  )
}

function StatPill({ label, value, color, pulse }) {
  return (
    <div style={{
      display: 'flex', flexDirection: 'column', alignItems: 'center',
      padding: '6px 18px',
      background: `${color}0e`,
      border: `1px solid ${color}28`,
      borderRadius: 6, gap: 2,
    }}>
      <span
        className={pulse && value > 0 ? 'dot-pulse' : ''}
        style={{
          color,
          fontFamily: T.head,
          fontSize: 22, fontWeight: 800,
          lineHeight: 1,
        }}
      >
        {value}
      </span>
      <span style={{
        color: T.textDim,
        fontFamily: T.mono,
        fontSize: 8,
        letterSpacing: '0.12em',
      }}>
        {label}
      </span>
    </div>
  )
}

// ─── Main dashboard ───────────────────────────────────────────────────────────

export default function DispatchDashboard() {
  const [state, dispatch] = useReducer(reducer, INIT_STATE)
  const stateRef = useRef(state)
  stateRef.current = state

  // Live clock tick for duration updates
  const [now, setNow] = useState(Date.now())

  useEffect(() => {
    const clockId = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(clockId)
  }, [])

  // Polling / simulation loop
  useEffect(() => {
    const tickId = setInterval(() => {
      const { tasks, autoHeal } = stateRef.current
      const ts = Date.now()

      tasks.forEach(task => {
        if (task.status === 'running') {
          // Randomly advance turn (35% chance per tick)
          if (Math.random() < 0.35) {
            dispatch({ type: 'ADVANCE_TURN', id: task.id })
          }
          // Randomly complete a task (3% chance per tick)
          if (Math.random() < 0.03) {
            dispatch({ type: 'COMPLETE_TASK', id: task.id })
            return
          }
          // Detect stuck
          if (ts - task.lastTurnTime > STUCK_THRESHOLD_MS) {
            dispatch({ type: 'MARK_STUCK', id: task.id })
          }
        } else if (task.status === 'stuck' && autoHeal) {
          if (task.restartCount >= MAX_RESTARTS) {
            dispatch({ type: 'FAIL_MAX_RETRIES', id: task.id })
          } else {
            dispatch({ type: 'RESTART_TASK', id: task.id })
          }
        }
      })
    }, POLL_INTERVAL_MS)

    return () => clearInterval(tickId)
  }, [])

  const { tasks, autoHeal } = state
  const byStatus = s => tasks.filter(t => t.status === s)

  const counts = {
    total:     tasks.length,
    running:   byStatus('running').length,
    stuck:     byStatus('stuck').length,
    failed:    byStatus('failed').length,
    completed: byStatus('completed').length,
  }

  return (
    <div
      className="grid-bg"
      style={{
        minHeight: '100vh',
        display: 'flex',
        flexDirection: 'column',
        color: T.text,
        fontFamily: T.mono,
      }}
    >
      {/* ── Header ── */}
      <header style={{
        padding: '14px 24px',
        borderBottom: `1px solid ${T.border}`,
        background: T.surface + 'ee',
        backdropFilter: 'blur(8px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 16,
        flexWrap: 'wrap',
        position: 'sticky', top: 0, zIndex: 10,
      }}>
        {/* Logo / title */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{
            width: 34, height: 34,
            background: `${T.running}18`,
            border: `1px solid ${T.running}40`,
            borderRadius: 7,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontSize: 16,
          }}>
            ⬡
          </div>
          <div>
            <div style={{
              color: T.running,
              fontFamily: T.head,
              fontSize: 13, fontWeight: 800,
              letterSpacing: '0.16em',
              lineHeight: 1.2,
            }}>
              DISPATCH MONITOR
            </div>
            <div style={{
              color: T.textDim,
              fontSize: 8,
              letterSpacing: '0.08em',
            }}>
              PROTOTYPE v0.1 &nbsp;·&nbsp; POLL {POLL_INTERVAL_MS / 1000}s &nbsp;·&nbsp; STUCK ≥ {STUCK_THRESHOLD_MS / 1000}s &nbsp;·&nbsp; MAX RESTARTS {MAX_RESTARTS}
            </div>
          </div>
        </div>

        {/* Stats */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <StatPill label="TOTAL"   value={counts.total}     color={T.text}      />
          <StatPill label="RUNNING" value={counts.running}   color={T.running}   pulse />
          <StatPill label="STUCK"   value={counts.stuck}     color={T.stuck}     pulse />
          <StatPill label="FAILED"  value={counts.failed}    color={T.failed}    />
          <StatPill label="DONE"    value={counts.completed} color={T.completed} />
        </div>

        {/* Auto-heal toggle */}
        <button
          onClick={() => dispatch({ type: 'TOGGLE_AUTO_HEAL' })}
          style={{
            display: 'flex', alignItems: 'center', gap: 9,
            padding: '8px 14px',
            background: autoHeal ? `${T.running}12` : `${T.textDim}0a`,
            border: `1px solid ${autoHeal ? T.running + '50' : T.borderHi}`,
            borderRadius: 6,
            color: autoHeal ? T.running : T.textDim,
            fontFamily: T.mono,
            fontSize: 10, fontWeight: 700,
            letterSpacing: '0.08em',
            cursor: 'pointer',
            transition: 'all 0.2s',
          }}
        >
          {/* Pill switch */}
          <div style={{
            width: 30, height: 17,
            background: autoHeal ? `${T.running}35` : T.border,
            borderRadius: 9,
            border: `1px solid ${autoHeal ? T.running + '60' : T.borderHi}`,
            position: 'relative',
            transition: 'all 0.22s',
            flexShrink: 0,
          }}>
            <div style={{
              position: 'absolute',
              top: 2, left: autoHeal ? 14 : 2,
              width: 11, height: 11,
              borderRadius: '50%',
              background: autoHeal ? T.running : T.textDim,
              transition: 'left 0.22s',
              boxShadow: autoHeal ? `0 0 7px ${T.running}` : 'none',
            }} />
          </div>
          STUCK AUTO-HEAL: {autoHeal ? 'ON' : 'OFF'}
        </button>
      </header>

      {/* ── Board ── */}
      <main style={{
        flex: 1,
        padding: '18px 24px 18px',
        display: 'flex',
        gap: 12,
        overflowX: 'auto',
        alignItems: 'flex-start',
      }}>
        {COLUMNS.map(status => (
          <Column key={status} status={status} tasks={byStatus(status)} now={now} />
        ))}
      </main>

      {/* ── Footer ── */}
      <footer style={{
        padding: '7px 24px',
        borderTop: `1px solid ${T.border}`,
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        background: T.surface,
      }}>
        <span style={{ color: T.textDim, fontSize: 8, letterSpacing: '0.07em' }}>
          Stuck threshold: {STUCK_THRESHOLD_MS / 1000}s (demo mode) &nbsp;·&nbsp;
          Production: 10 min &nbsp;·&nbsp; Max auto-restarts: {MAX_RESTARTS} &nbsp;·&nbsp;
          Wired to mock data — real dispatch API coming soon
        </span>
        <span style={{
          color: T.textDim, fontSize: 9,
          display: 'flex', alignItems: 'center', gap: 6,
        }}>
          <span className="dot-pulse" style={{ color: T.running, fontSize: 10 }}>◉</span>
          LIVE SIMULATION
        </span>
      </footer>
    </div>
  )
}
