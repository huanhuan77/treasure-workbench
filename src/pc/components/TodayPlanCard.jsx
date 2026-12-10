import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'

// 总览上的「今日计划」小卡：数据源和「每日计划」页完全同一份（localStorage 的 daily_plan_v1），
// 这里只做当天任务的勾选 + 进度，改动立刻写回同一个 key 并广播 dailyPlanUpdated，
// 保证总览和每日计划页看到的是同一份数据（不在总览另存一份，避免两套数字打架）。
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

export function TodayPlanCard() {
  const navigate = useNavigate()
  const [tasks, setTasks] = useState(loadToday)

  // 每日计划页改完会 dispatch 这个事件；跨标签页改动走 storage 事件
  useEffect(() => {
    const reload = () => setTasks(loadToday())
    window.addEventListener('dailyPlanUpdated', reload)
    window.addEventListener('storage', reload)
    return () => {
      window.removeEventListener('dailyPlanUpdated', reload)
      window.removeEventListener('storage', reload)
    }
  }, [])

  const done = useMemo(() => tasks.filter((t) => t.done).length, [tasks])
  const total = tasks.length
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
    <div className="pcv-card">
      <div className="pcv-card-h">
        <span>今日计划</span>
        <span style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8' }}>
          {total === 0 ? '暂无任务' : `已完成 ${done}/${total}`}
        </span>
        <div className="pcv-spacer" />
        <button className="pcv-btn-text" onClick={() => navigate('/pc/daily')}>去管理</button>
      </div>

      {total > 0 && (
        <div style={{ padding: '0 14px 8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ flex: 1, height: 5, borderRadius: 999, background: 'rgba(15,23,42,0.07)', overflow: 'hidden' }}>
              <span style={{ display: 'block', height: '100%', width: `${pct}%`, borderRadius: 999, background: pct === 100 ? '#5f8a74' : '#ee8fb6', transition: 'width .3s ease' }} />
            </span>
            <span style={{ fontSize: 11, fontWeight: 700, color: '#8a8f98', flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{pct}%</span>
          </div>
        </div>
      )}

      {total === 0 ? (
        <div className="pcv-inline-empty">
          <span>今天还没有计划</span>
          <button className="pcv-btn-text" onClick={() => navigate('/pc/daily')}>去添加一条</button>
        </div>
      ) : (
        <div style={{ maxHeight: 168, overflowY: 'auto', padding: '0 8px 8px' }}>
          {tasks.map((t) => (
            <div
              key={t.id}
              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '5px 6px', borderRadius: 8 }}
            >
              <button
                type="button"
                title={t.done ? '标记为未完成' : '标记为已完成'}
                onClick={() => toggle(t.id)}
                style={{
                  width: 16, height: 16, borderRadius: '50%', flexShrink: 0, padding: 0, cursor: 'pointer',
                  border: `1.5px solid ${t.done ? '#5f8a74' : '#c4b5fd'}`,
                  background: t.done ? '#5f8a74' : '#fff',
                  color: '#fff', fontSize: 10, lineHeight: 1,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                }}
              >{t.done ? '✓' : ''}</button>
              <span
                title={t.title}
                style={{
                  flex: 1, minWidth: 0, fontSize: 13.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                  color: t.done ? '#9aa0a9' : '#334155',
                  textDecoration: t.done ? 'line-through' : 'none',
                }}
              >{t.title}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
