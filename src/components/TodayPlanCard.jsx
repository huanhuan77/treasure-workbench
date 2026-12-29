import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import { markLocalDirty, pokeSync } from '../utils/sync'
import { syncTodoOnDone } from '../utils/dailyPlanLink'

// 手机版总览的「今日计划」卡：和「每日计划」页同一份数据（localStorage 的 daily_plan_v1），
// 可直接勾选；改动立刻写回并广播 dailyPlanUpdated，两边永远一致。
// 「＋ 添加」在总览就地弹出底部弹窗，一次能写多条（一行一条），不用跳到每日计划页。
//
// 样式对齐 PC 版（用户要求「h5 样式参考 pc 也改」）：
//   · 「今日 / 明日」切换单独占最上面一行，粉色实心选中、加宽好点
//   · 第二行：标题在左，右侧是「暂无任务 / 已完成 x/y」+ 「＋ 新增」+ 「去管理」
const DAY_KEY = 'daily_plan_v1'
const pad = (n) => String(n).padStart(2, '0')
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
const todayStr = () => fmt(new Date())
const tomorrowStr = () => {
  const d = new Date()
  d.setDate(d.getDate() + 1)
  return fmt(d)
}
const dateOf = (day) => (day === 'tomorrow' ? tomorrowStr() : todayStr())
const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6)

const loadTasks = (date) => {
  try {
    const raw = localStorage.getItem(DAY_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
    const tasks = parsed[date]?.tasks
    return Array.isArray(tasks) ? tasks : []
  } catch { return [] }
}

export function TodayPlanCard({ onManage, onToast }) {
  const { updateTodo } = useStore()
  // 'today' | 'tomorrow'：只影响这张卡读写哪天的计划
  const [day, setDay] = useState('today')
  const planDate = dateOf(day)
  const [tasks, setTasks] = useState(() => loadTasks(dateOf('today')))
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const areaRef = useRef(null)

  // 每日计划页改完会 dispatch 这个事件；跨标签页改动走 storage 事件。
  // 切「今日 / 明日」时也要按新的日期重新读一遍。
  useEffect(() => {
    const reload = () => setTasks(loadTasks(planDate))
    reload()
    window.addEventListener('dailyPlanUpdated', reload)
    window.addEventListener('storage', reload)
    window.addEventListener('focus', reload)
    return () => {
      window.removeEventListener('dailyPlanUpdated', reload)
      window.removeEventListener('storage', reload)
      window.removeEventListener('focus', reload)
    }
  }, [planDate])

  useEffect(() => {
    if (open) setTimeout(() => areaRef.current?.focus(), 60)
  }, [open])

  const total = tasks.length
  const done = useMemo(() => tasks.filter((t) => t.done).length, [tasks])

  const commit = (next) => {
    let ok = true
    try {
      const raw = localStorage.getItem(DAY_KEY)
      const all = raw ? JSON.parse(raw) : {}
      localStorage.setItem(DAY_KEY, JSON.stringify({
        ...(all && typeof all === 'object' && !Array.isArray(all) ? all : {}),
        [planDate]: { tasks: next },
      }))
      markLocalDirty()
      pokeSync()
    } catch { ok = false }
    setTasks(next)
    try { window.dispatchEvent(new Event('dailyPlanUpdated')) } catch { /* 忽略 */ }
    return ok
  }

  // 勾选前先以本地最新数据为基准（卡片里的 tasks 可能比 localStorage 旧，
  // 例如刚同步回来的勾选），否则整份写回会把别处刚勾上的又抹掉
  const toggle = (id) => {
    const fresh = loadTasks(planDate)
    const base = fresh.length ? fresh : tasks
    const target = base.find((t) => t.id === id)
    const nextDone = target ? !target.done : false
    commit(base.map((t) => (t.id === id ? { ...t, done: nextDone, updatedAt: Date.now() } : t)))
    // 勾完成且这条来自待办 → 把对应待办也勾完成（取消勾选不动待办）
    syncTodoOnDone({ ...target, done: nextDone }, updateTodo)
  }

  const addBatch = () => {
    const titles = draft.split('\n').map((s) => s.trim()).filter(Boolean)
    if (titles.length === 0) {
      onToast?.('先写点内容，一行一条')
      areaRef.current?.focus()
      return
    }
    const base = loadTasks(planDate)
    const ok = commit([...(base.length ? base : tasks), ...titles.map((title) => ({ id: newId(), title, done: false, updatedAt: Date.now() }))])
    setDraft('')
    setOpen(false)
    const when = day === 'tomorrow' ? '明日' : '今日'
    onToast?.(ok ? (titles.length > 1 ? `已添加 ${titles.length} 条${when}计划` : `已添加${when}计划`) : '本地存储写入失败，这条只在本次打开期间有效')
  }

  const dayWord = day === 'tomorrow' ? '明日' : '今日'

  return (
    <div className="pc-card" style={{ background: '#fff', border: '1px solid #ece3e6', borderRadius: '10px', padding: '10px 14px 12px', boxShadow: '0 1px 3px rgba(120,90,100,0.06)' }}>
      {/* 第一行：左边「今日 / 明日」切换，右边「＋ 新增 / 去管理」
          用户要求切换条和右侧两个按钮**永远在同一行**（窄屏 / 字体放大也不许折行）：
          这里不设 flexWrap，切换条可压缩，按钮组固定不换行 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'nowrap', marginBottom: '9px' }}>
      <div style={{
        display: 'inline-flex', alignItems: 'center', gap: 2,
        background: '#fdf0f5', border: '1px solid rgba(217,100,143,0.22)',
        borderRadius: 8, padding: 2, flexShrink: 1, minWidth: 0,
      }}>
        {[['today', '今日'], ['tomorrow', '明日']].map(([k, label]) => {
          const on = day === k
          return (
            <button
              key={k}
              type="button"
              onClick={() => setDay(k)}
              style={{
                fontSize: 12, lineHeight: 1.6, padding: '4px 14px', borderRadius: 6, border: 'none',
                minWidth: 50, cursor: 'pointer', whiteSpace: 'nowrap',
                background: on ? '#d9648f' : 'transparent',
                color: on ? '#fff' : '#bb7a94',
                fontWeight: on ? 700 : 500,
                boxShadow: on ? '0 1px 3px rgba(217,100,143,0.35)' : 'none',
                transition: 'background .15s, color .15s',
              }}
            >{label}</button>
          )
        })}
      </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginLeft: 'auto', flexShrink: 0 }}>
          <button onClick={() => setOpen(true)} style={{
            background: '#f472b6', border: 'none', color: '#fff', fontSize: '11.5px',
            fontWeight: 600, padding: '5px 10px', borderRadius: '9px', cursor: 'pointer', whiteSpace: 'nowrap',
          }}>＋ 新增</button>
          <button onClick={onManage} style={{
            background: 'transparent', border: 'none', cursor: 'pointer',
            fontSize: '11px', color: '#db2777', fontWeight: 600, padding: 0, whiteSpace: 'nowrap',
          }}>去管理 ›</button>
        </div>
      </div>

      {/* 第二行：标题在左，状态靠右 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
        <span style={{ fontSize: '13px', fontWeight: 700, color: '#111', whiteSpace: 'nowrap' }}>{dayWord}计划</span>
        <span style={{ marginLeft: 'auto', fontSize: '11px', fontWeight: 600, color: '#94a3b8', whiteSpace: 'nowrap' }}>
          {total === 0 ? '暂无任务' : `已完成 ${done}/${total}`}
        </span>
      </div>

      {total === 0 ? (
        <div onClick={() => setOpen(true)} style={{ padding: '12px 2px 2px', fontSize: '12px', color: '#94a3b8', cursor: 'pointer' }}>
          {day === 'tomorrow' ? '明天还没有计划，点这里加一条' : '今天还没有计划，点这里加一条'}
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

      {/* 新增弹窗（底部抽出）：标题和写入日期都跟着「今日 / 明日」走 */}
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
              <span style={{ fontSize: '15px', fontWeight: 700, color: '#111' }}>新增{dayWord}计划</span>
              <button onClick={() => setOpen(false)} style={{
                background: 'transparent', border: 'none', fontSize: '20px', color: '#9ca3af', cursor: 'pointer', lineHeight: 1,
              }}>×</button>
            </div>
            <textarea
              ref={areaRef}
              rows={4}
              maxLength={2000}
              placeholder={`${day === 'tomorrow' ? '明天' : '今天'}要做什么？一行一条，可以一次写多条`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              style={{
                width: '100%', boxSizing: 'border-box', border: '1px solid #ece3e6', borderRadius: '12px',
                padding: '10px 12px', fontSize: '14px', lineHeight: 1.7, resize: 'none', outline: 'none',
                background: '#fcfcfd', color: '#111',
              }}
            />
            <div style={{ fontSize: '11px', color: '#9ca3af', marginTop: '6px' }}>{planDate}</div>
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
