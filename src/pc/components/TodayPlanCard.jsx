import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../../components/Toast'

// 总览上的「今日计划」小卡：数据源和「每日计划」页完全同一份（localStorage 的 daily_plan_v1），
// 这里只做当天任务的勾选 + 进度，改动立刻写回同一个 key 并广播 dailyPlanUpdated，
// 保证总览和每日计划页看到的是同一份数据（不在总览另存一份，避免两套数字打架）。
//
// 「＋ 新增」走弹窗就地添加（用户要求：总览点添加弹弹窗，不用跳到每日计划页）。
const DAY_KEY = 'daily_plan_v1'
const pad = (n) => String(n).padStart(2, '0')
const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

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
  const { show } = useToast()
  const [tasks, setTasks] = useState(loadToday)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const areaRef = useRef(null)

  // 每日计划页改完会 dispatch 这个事件；跨标签页改动走 storage 事件
  useEffect(() => {
    const reload = () => setTasks(loadToday())
    window.addEventListener('dailyPlanUpdated', reload)
    window.addEventListener('storage', reload)
    window.addEventListener('focus', reload)
    return () => {
      window.removeEventListener('dailyPlanUpdated', reload)
      window.removeEventListener('storage', reload)
      window.removeEventListener('focus', reload)
    }
  }, [])

  useEffect(() => {
    if (open) setTimeout(() => areaRef.current?.focus(), 30)
  }, [open])

  const done = useMemo(() => tasks.filter((t) => t.done).length, [tasks])
  const total = tasks.length
  const pct = total > 0 ? Math.round((done / total) * 100) : 0

  // 统一的写回：同一天的任务数组整体写回 daily_plan_v1，并广播事件让每日计划页同步
  const commit = (next) => {
    try {
      const raw = localStorage.getItem(DAY_KEY)
      const all = raw ? JSON.parse(raw) : {}
      localStorage.setItem(DAY_KEY, JSON.stringify({
        ...(all && typeof all === 'object' && !Array.isArray(all) ? all : {}),
        [todayStr()]: { tasks: next },
      }))
    } catch {
      show('本地存储写入失败（可能空间已满），这条只在本次打开期间有效', 'error')
    }
    setTasks(next)
    try { window.dispatchEvent(new Event('dailyPlanUpdated')) } catch { /* 忽略 */ }
  }

  // 勾选前先以本地最新数据为基准（卡片里的 tasks 可能比 localStorage 旧，
  // 例如刚同步回来的勾选），否则整份写回会把别处刚勾上的又抹掉
  const toggle = (id) => {
    const fresh = loadToday()
    const base = fresh.length ? fresh : tasks
    commit(base.map((t) => (t.id === id ? { ...t, done: !t.done, updatedAt: Date.now() } : t)))
  }

  const addBatch = () => {
    // 一行一条，一次可以加多条
    const titles = draft.split('\n').map((s) => s.trim()).filter(Boolean)
    if (titles.length === 0) {
      show('先写点内容，一行一条', 'default')
      areaRef.current?.focus()
      return
    }
    commit([...tasks, ...titles.map((title) => ({ id: newId(), title, done: false, updatedAt: Date.now() }))])
    setDraft('')
    setOpen(false)
    show(titles.length > 1 ? `已添加 ${titles.length} 条` : '已添加', 'success')
  }

  return (
    <div className="pcv-card">
      <div className="pcv-card-h">
        <span>今日计划</span>
        <span style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8' }}>
          {total === 0 ? '暂无任务' : `已完成 ${done}/${total}`}
        </span>
        <div className="pcv-spacer" />
        {/* 「新增」放在去管理左边，做成粉色小胶囊（之前混在标题后面字号太小，用户说看不到） */}
        <button className="pcv-plan-add" title="新增今日任务" onClick={() => setOpen(true)}>＋ 新增</button>
        <button className="pcv-btn-text" style={{ marginLeft: 10 }} onClick={() => navigate('/pc/daily')}>去管理</button>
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
          <button className="pcv-btn-text" onClick={() => setOpen(true)}>添加一条</button>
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

      {/* 新增今日计划弹窗 */}
      {open && (
        <div className="pcv-overlay" onClick={() => setOpen(false)}>
          <div className="pcv-dialog" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="pcv-dialog-h">
              <span>新增今日计划</span>
              <div className="pcv-spacer" />
              <button className="pcv-dialog-x" title="关闭" onClick={() => setOpen(false)}>×</button>
            </div>
            <div className="pcv-dialog-b">
              <textarea
                ref={areaRef}
                className="pcv-input"
                rows={4}
                maxLength={2000}
                style={{ width: '100%', minHeight: 96, resize: 'vertical', lineHeight: 1.7, paddingTop: 8 }}
                placeholder="今天要做什么？一行一条，可以一次写多条"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  // Ctrl/Cmd + Enter 直接提交，普通回车留作换行（要一次加多条）
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); addBatch() }
                }}
              />
              <div style={{ fontSize: 11, color: '#9aa0a9', marginTop: 6 }}>{todayStr()} · Ctrl/⌘ + Enter 提交</div>
            </div>
            <div className="pcv-dialog-f">
              <div className="pcv-spacer" />
              <button className="pcv-btn pcv-btn-ghost" onClick={() => setOpen(false)}>取消</button>
              <button className="pcv-btn" onClick={addBatch}>添加</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
