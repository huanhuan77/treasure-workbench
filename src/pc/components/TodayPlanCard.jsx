import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../../components/Toast'
import { useStore } from '../../store'
import { markLocalDirty, pokeSync } from '../../utils/sync'
import { syncTodoOnDone } from '../../utils/dailyPlanLink'

// 总览上的「今日计划」小卡：数据源和「每日计划」页完全同一份（localStorage 的 daily_plan_v1），
// 这里只做当天任务的勾选 + 进度，改动立刻写回同一个 key 并广播 dailyPlanUpdated，
// 保证总览和每日计划页看到的是同一份数据（不在总览另存一份，避免两套数字打架）。
//
// 「＋ 新增」走弹窗就地添加（用户要求：总览点添加弹弹窗，不用跳到每日计划页）。
// 2026-12：用户要求「可以新增明日计划」→ 卡片头上加「今日 / 明日」切换，
//   切到明日就拿明天的 key 读写，跟每日计划页翻到明天看到的是同一份数据。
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

export function TodayPlanCard() {
  const navigate = useNavigate()
  const { show } = useToast()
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
    if (open) setTimeout(() => areaRef.current?.focus(), 30)
  }, [open])

  const done = useMemo(() => tasks.filter((t) => t.done).length, [tasks])
  const total = tasks.length

  // 统一的写回：把当天的任务数组整体写回 daily_plan_v1，并广播事件让每日计划页同步
  const commit = (next) => {
    try {
      const raw = localStorage.getItem(DAY_KEY)
      const all = raw ? JSON.parse(raw) : {}
      localStorage.setItem(DAY_KEY, JSON.stringify({
        ...(all && typeof all === 'object' && !Array.isArray(all) ? all : {}),
        [planDate]: { tasks: next },
      }))
      markLocalDirty()
      pokeSync()
    } catch {
      show('本地存储写入失败（可能空间已满），这条只在本次打开期间有效', 'error')
    }
    setTasks(next)
    try { window.dispatchEvent(new Event('dailyPlanUpdated')) } catch { /* 忽略 */ }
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
    // 一行一条，一次可以加多条
    const titles = draft.split('\n').map((s) => s.trim()).filter(Boolean)
    if (titles.length === 0) {
      show('先写点内容，一行一条', 'default')
      areaRef.current?.focus()
      return
    }
    const base = loadTasks(planDate)
    commit([...base, ...titles.map((title) => ({ id: newId(), title, done: false, updatedAt: Date.now() }))])
    setDraft('')
    setOpen(false)
    const when = day === 'tomorrow' ? '明日' : '今日'
    show(titles.length > 1 ? `已添加 ${titles.length} 条${when}计划` : `已添加${when}计划`, 'success')
  }

  const dayWord = day === 'tomorrow' ? '明日' : '今日'

  return (
    <div className="pcv-card">
      {/* 第一行：左边「今日 / 明日」切换，右边「＋ 新增 / 去管理」
          用户要求切换条和两个按钮**在同一行**，永远不折行 */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '9px 14px 0', flexWrap: 'nowrap' }}>
        {/* 今日 / 明日 切换：小胶囊，切完下面列表和「＋新增」都跟着走 */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0,
          background: '#fdf0f5', border: '1px solid rgba(217,100,143,0.22)',
          borderRadius: 8, padding: 2,
        }}>
          {[['today', '今日'], ['tomorrow', '明日']].map(([k, label]) => {
            const on = day === k
            return (
              <button
                key={k}
                type="button"
                onClick={() => setDay(k)}
                title={k === 'tomorrow' ? `看 ${tomorrowStr()} 的计划` : `看 ${todayStr()} 的计划`}
                style={{
                  // 选中的用主题粉实心，未选中的留白但字仍是粉调（用户要求「加个颜色 + 加宽」）
                  fontSize: 12, lineHeight: 1.6, padding: '3px 15px', borderRadius: 6, border: 'none',
                  minWidth: 54, cursor: 'pointer', whiteSpace: 'nowrap',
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
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginLeft: 'auto', flexShrink: 0 }}>
          {/* 「新增」放在去管理左边，做成粉色小胶囊（之前混在标题后面字号太小，用户说看不到） */}
          <button
            className="pcv-plan-add"
            title={`新增${dayWord}任务`}
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            onClick={() => setOpen(true)}
          >＋ 新增</button>
          <button
            className="pcv-btn-text"
            style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
            onClick={() => navigate('/pc/daily')}
          >去管理</button>
        </div>
      </div>

      {/* 第二行：标题在左，状态靠右；窄了也不许逐字换行 */}
      <div className="pcv-card-h" style={{ flexWrap: 'nowrap' }}>
        <span style={{ whiteSpace: 'nowrap' }}>{dayWord}计划</span>
        <span style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 400, color: '#94a3b8', whiteSpace: 'nowrap' }}>
          {total === 0 ? '暂无任务' : `已完成 ${done}/${total}`}
        </span>
      </div>

      {total === 0 ? (
        <div className="pcv-inline-empty">
          <span>{day === 'tomorrow' ? '明天还没有计划' : '今天还没有计划'}</span>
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

      {/* 新增计划弹窗：标题和写入日期都跟着「今日 / 明日」走 */}
      {open && (
        <div className="pcv-overlay" onClick={() => setOpen(false)}>
          <div className="pcv-dialog" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <div className="pcv-dialog-h">
              <span>新增{dayWord}计划</span>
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
                placeholder={`${day === 'tomorrow' ? '明天' : '今天'}要做什么？一行一条，可以一次写多条`}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  // Ctrl/Cmd + Enter 直接提交，普通回车留作换行（要一次加多条）
                  if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); addBatch() }
                }}
              />
              <div style={{ fontSize: 11, color: '#9aa0a9', marginTop: 6 }}>{planDate} · Ctrl/⌘ + Enter 提交</div>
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
