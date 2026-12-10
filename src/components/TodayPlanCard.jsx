import { useEffect, useMemo, useRef, useState } from 'react'

// 手机版总览的「今日计划」卡：和「每日计划」页同一份数据（localStorage 的 daily_plan_v1），
// 只展示今天的任务、可直接勾选；改动立刻写回并广播 dailyPlanUpdated，两边永远一致。
// 「＋ 添加」在总览就地弹底部弹窗，一次能写多条（一行一条），不用跳到每日计划页。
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

export function TodayPlanCard({ onManage, onToast }) {
  const [tasks, setTasks] = useState(loadToday)
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const areaRef = useRef(null)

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
    if (open) setTimeout(() => areaRef.current?.focus(), 60)
  }, [open])

  const total = tasks.length
  const done = useMemo(() => tasks.filter((t) => t.done).length, [tasks])
  const pct = total > 0 ? Math.round((done / total) * 100) : 0

  const commit = (next) => {
    let ok = true
    try {
      const raw = localStorage.getItem(DAY_KEY)
      const all = raw ? JSON.parse(raw) : {}
      localStorage.setItem(DAY_KEY, JSON.stringify({
        ...(all && typeof all === 'object' && !Array.isArray(all) ? all : {}),
        [todayStr()]: { tasks: next },
      }))
    } catch { ok = false }
    setTasks(next)
    try { window.dispatchEvent(new Event('dailyPlanUpdated')) } catch { /* 忽略 */ }
    return ok
  }

  // 勾选前先以本地最新数据为基准（卡片里的 tasks 可能比 localStorage 旧，
  // 例如刚同步回来的勾选），否则整份写回会把别处刚勾上的又抹掉
  const toggle = (id) => {
    const fresh = loadToday()
    const base = fresh.length ? fresh : tasks
    commit(base.map((t) => (t.id === id ? { ...t, done: !t.done, updatedAt: Date.now() } : t)))
  }

  const addBatch = () => {
    const titles = draft.split('\n').map((s) => s.trim()).filter(Boolean)
    if (titles.length === 0) {
      onToast?.('先写点内容，一行一条')
      areaRef.current?.focus()
      return
    }
    const ok = commit([...tasks, ...titles.map((title) => ({ id: newId(), title, done: false, updatedAt: Date.now() }))])
    setDraft('')
    setOpen(false)
    onToast?.(ok ? (titles.length > 1 ? `已添加 ${titles.length} 条` : '已添加') : '本地存储写入失败，这条只在本次打开期间有效')
  }

  return (
    <div className="pc-card" style={{ background: '#fff', border: '1px solid #ece3e6', borderRadius: '10px', padding: '12px 14px', boxShadow: '0 1px 3px rgba(120,90,100,0.06)' }}>
      {/* 卡头：标题 + 已完成 x/y 在左，右侧「＋ 新增」粉色胶囊 + 去管理（和 PC 版口径一致）。
          窄屏时允许换行，保证「新增」不会被挤没。 */}
      <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
        <span style={{ fontSize: '13px', fontWeight: 700, color: '#111', whiteSpace: 'nowrap' }}>今日计划</span>
        <span style={{ fontSize: '11px', fontWeight: 600, color: '#94a3b8', whiteSpace: 'nowrap' }}>
          {total === 0 ? '暂无任务' : `已完成 ${done}/${total}`}
        </span>
        <div style={{ flex: 1, minWidth: 0 }} />
        <button onClick={() => setOpen(true)} style={{
          background: '#f472b6', border: 'none', color: '#fff', fontSize: '12px',
          fontWeight: 600, padding: '5px 12px', borderRadius: '9px', cursor: 'pointer', whiteSpace: 'nowrap',
        }}>＋ 新增</button>
        <button onClick={onManage} style={{
          background: 'transparent', border: 'none', cursor: 'pointer',
          fontSize: '11px', color: '#db2777', fontWeight: 600, padding: 0, whiteSpace: 'nowrap',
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
        <div onClick={() => setOpen(true)} style={{ padding: '14px 2px 2px', fontSize: '12px', color: '#94a3b8', cursor: 'pointer' }}>
          今天还没有计划，点这里加一条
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

      {/* 新增弹窗（底部抽出） */}
      {open && (
        <div
          onClick={() => setOpen(false)}
          style={{
            position: 'fixed', inset: 0, zIndex: 1200, background: 'rgba(15,23,42,0.4)',
            display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%', maxWidth: '560px', background: '#fff',
              borderTopLeftRadius: '16px', borderTopRightRadius: '16px',
              padding: '16px 16px calc(16px + var(--safe-bottom, 0px))',
              boxShadow: '0 -8px 28px rgba(15,23,42,0.18)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '10px' }}>
              <span style={{ fontSize: '15px', fontWeight: 700, color: '#111' }}>新增今日计划</span>
              <button onClick={() => setOpen(false)} style={{
                background: 'transparent', border: 'none', fontSize: '20px', color: '#9ca3af', cursor: 'pointer', lineHeight: 1,
              }}>×</button>
            </div>
            <textarea
              ref={areaRef}
              rows={4}
              maxLength={2000}
              placeholder="今天要做什么？一行一条，可以一次写多条"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              style={{
                width: '100%', boxSizing: 'border-box', border: '1px solid #ece3e6', borderRadius: '12px',
                padding: '10px 12px', fontSize: '14px', lineHeight: 1.7, resize: 'none', outline: 'none',
                background: '#fcfcfd', color: '#111',
              }}
            />
            <div style={{ display: 'flex', gap: '10px', marginTop: '12px' }}>
              <button onClick={() => setOpen(false)} style={{
                flex: 1, height: '40px', borderRadius: '10px', border: '1px solid #ece3e6',
                background: '#fff', color: '#6b7280', fontSize: '14px', fontWeight: 600, cursor: 'pointer',
              }}>取消</button>
              <button onClick={addBatch} style={{
                flex: 2, height: '40px', borderRadius: '10px', border: 'none',
                background: '#ec4899', color: '#fff', fontSize: '14px', fontWeight: 700, cursor: 'pointer',
              }}>添加</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
