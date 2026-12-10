import { useEffect, useMemo, useState } from 'react'

// 手机版总览的「今日计划」卡：和「每日计划」页同一份数据（localStorage 的 daily_plan_v1），
// 只展示今天的任务、可直接勾选；改动立刻写回并广播 dailyPlanUpdated，两边永远一致。
const DAY_KEY = 'daily_plan_v1'
const pad = (n) => String(n).padStart(2, '0')
const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

const loadToday = () => {
  try {
    const raw = localStorage.getItem(DAY_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
    const tasks = parsed[todayStr()]?.tasks
    return Array.isArray(tasks) ? tasks : []
  } catch { return [] }
}

export function TodayPlanCard({ onManage }) {
  const [tasks, setTasks] = useState(loadToday)

  useEffect(() => {
    const reload = () => setTasks(loadToday())
    window.addEventListener('dailyPlanUpdated', reload)
    window.addEventListener('storage', reload)
    return () => {
      window.removeEventListener('dailyPlanUpdated', reload)
      window.removeEventListener('storage', reload)
    }
  }, [])

  const total = tasks.length
  const done = useMemo(() => tasks.filter((t) => t.done).length, [tasks])
  const pct = total > 0 ? Math.round((done / total) * 100) : 0

  const toggle = (id) => {
    const next = tasks.map((t) => (t.id === id ? { ...t, done: !t.done } : t))
    try {
      const raw = localStorage.getItem(DAY_KEY)
      const all = raw ? JSON.parse(raw) : {}
      localStorage.setItem(DAY_KEY, JSON.stringify({
        ...(all && typeof all === 'object' && !Array.isArray(all) ? all : {}),
        [todayStr()]: { tasks: next },
      }))
    } catch { /* 本地存储异常就只更新界面 */ }
    setTasks(next)
    try { window.dispatchEvent(new Event('dailyPlanUpdated')) } catch { /* 忽略 */ }
  }

  return (
    <div className="pc-card" style={{ background: '#fff', border: '1px solid #ece3e6', borderRadius: '10px', padding: '12px 14px', boxShadow: '0 1px 3px rgba(120,90,100,0.06)' }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <span style={{ fontSize: '13px', fontWeight: 700, color: '#111' }}>今日计划</span>
          {total > 0 && (
            <span style={{
              fontSize: '11px', fontWeight: 700, padding: '1px 7px', borderRadius: '8px',
              color: done === total ? '#059669' : '#db2777',
              background: done === total ? '#d1fae5' : '#fce7f3',
            }}>{done}/{total}</span>
          )}
        </div>
        <button onClick={onManage} style={{
          background: 'transparent', border: 'none', cursor: 'pointer',
          fontSize: '11px', color: '#db2777', fontWeight: 600, padding: 0,
        }}>去管理 ›</button>
      </div>

      {total > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '9px' }}>
          <span style={{ flex: 1, height: '5px', borderRadius: '999px', background: 'rgba(244,114,182,0.14)', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${pct}%`, borderRadius: '999px', background: pct === 100 ? '#10b981' : '#f472b6', transition: 'width .3s ease' }} />
          </span>
          <span style={{ fontSize: '11px', fontWeight: 700, color: '#9ca3af', flexShrink: 0 }}>{pct}%</span>
        </div>
      )}

      {total === 0 ? (
        <div onClick={onManage} style={{ padding: '14px 2px 2px', fontSize: '12px', color: '#94a3b8', cursor: 'pointer' }}>
          今天还没有计划，点此去添加一条
        </div>
      ) : (
        <div
          style={{
            display: 'flex', flexDirection: 'column', gap: '2px', marginTop: '8px',
            maxHeight: '140px', overflowY: 'auto', paddingRight: '4px',
            scrollbarWidth: 'thin', scrollbarColor: 'rgba(244,114,182,0.4) transparent',
          }}
        >
          {tasks.map((t) => (
            <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: '7px', padding: '3px 2px', minHeight: '24px' }}>
              <button
                type="button"
                onClick={() => toggle(t.id)}
                style={{
                  width: '16px', height: '16px', borderRadius: '50%', flexShrink: 0, padding: 0, cursor: 'pointer',
                  border: `1.5px solid ${t.done ? '#10b981' : '#c4b5fd'}`,
                  background: t.done ? '#10b981' : 'transparent',
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  color: '#fff', fontSize: '9px', fontWeight: 700, lineHeight: 1,
                }}
              >{t.done ? '✓' : ''}</button>
              <span style={{
                flex: 1, minWidth: 0, fontSize: '12.5px',
                color: t.done ? '#94a3b8' : '#111',
                textDecoration: t.done ? 'line-through' : 'none',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }}>{t.title}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
