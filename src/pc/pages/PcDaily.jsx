import { useEffect, useMemo, useState } from 'react'
import { useToast } from '../../components/Toast'
import { useStore } from '../../store'
import { recordDelete, markLocalDirty, pokeSync } from '../../utils/sync'
import { syncTodoOnDone } from '../../utils/dailyPlanLink'

// PC 版「每日计划」—— 只做历史的整月日历，版式照「年备忘录」那张月历。
// 顶部原来那条「今日 / 明日 / 历史」切换已被用户要求整条去掉：这一页固定就是历史日历。
// 今天的任务照样能在总览「今日计划」卡里加，也能直接点日历里「今天」那格补记一条。
//
// 数据直接读写 localStorage 的 `daily_plan_v1`，结构
// { 'YYYY-MM-DD': { tasks: [{ id, title, done }] } }，与手机版 DailyPlanPage 互通；
// 删除要 recordDelete 记墓碑，写完 dispatch `dailyPlanUpdated` 事件让手机版总览刷新。
const DAY_KEY = 'daily_plan_v1'
const MAX_LEN = 100
const WEEK_LABEL = ['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日']
const WEEK = ['日', '一', '二', '三', '四', '五', '六']

// 解析后必须保证是「普通对象」：备份恢复 / 历史脏数据可能把 null、数组、字符串写进这个 key，
// 后面 Object.keys(data) 遇到 null 会抛 "Cannot convert undefined or null to object"，整页白屏。
const load = () => {
  try {
    const r = localStorage.getItem(DAY_KEY)
    if (!r) return {}
    const parsed = JSON.parse(r)
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
  } catch { return {} }
}
// 写本地存储要兜住异常：空间满 / 隐私模式会 throw，直接抛会让「添加」看起来没反应
const persist = (d) => {
  try {
    localStorage.setItem(DAY_KEY, JSON.stringify(d))
    markLocalDirty()
    pokeSync()
    return true
  } catch { return false }
}
const pad = (n) => String(n).padStart(2, '0')
const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
function dateLabel(dateStr, today) {
  if (dateStr === today) return '今天'
  const i = WEEK[new Date(`${dateStr}T00:00:00`).getDay()]
  return `${parseInt(dateStr.split('-')[1], 10)}月${parseInt(dateStr.split('-')[2], 10)}日 周${i}`
}

export function PcDaily() {
  const { show } = useToast()
  const { updateTodo } = useStore()
  const today = todayStr()

  const [data, setData] = useState(load)
  // 云同步写入 daily_plan_v1 后会广播 dailyPlanUpdated，页面开着时也要立刻刷新
  useEffect(() => {
    const reload = () => setData(load())
    window.addEventListener('dailyPlanUpdated', reload)
    return () => window.removeEventListener('dailyPlanUpdated', reload)
  }, [])
  const [histInput, setHistInput] = useState('')
  const [historyDate, setHistoryDate] = useState(null) // 正在弹窗查看的那一天 'YYYY-MM-DD'
  // 当前翻到哪个月
  const [calYm, setCalYm] = useState(() => {
    const d = new Date()
    return { y: d.getFullYear(), m: d.getMonth() }
  })

  const sync = (nextTasks, date) => {
    const next = { ...data, [date]: { tasks: nextTasks } }
    const ok = persist(next)
    if (!ok) show('本地存储写入失败（可能空间已满），这条只在本次打开期间有效', 'error')
    setData(next)
    try { window.dispatchEvent(new Event('dailyPlanUpdated')) } catch (e) { /* 忽略 */ }
  }

  const toggleDay = (date, id) => {
    const list = data[date]?.tasks || []
    const target = list.find((t) => t.id === id)
    const nextDone = target ? !target.done : false
    sync(list.map((t) => (t.id === id ? { ...t, done: nextDone, updatedAt: Date.now() } : t)), date)
    // 勾完成且这条来自待办 → 对应待办也勾完成（取消勾选不动待办）
    syncTodoOnDone({ ...target, done: nextDone }, updateTodo)
  }
  const removeDay = (date, id) => {
    const list = data[date]?.tasks || []
    try { recordDelete(DAY_KEY, id) } catch (e) { /* 墓碑失败不影响本地删除 */ }
    sync(list.filter((t) => t.id !== id), date)
  }
  const addDayTask = (date) => {
    const title = histInput.trim()
    if (!title) { show('先写点什么再添加', 'default'); return }
    const list = data[date]?.tasks || []
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    sync([...list, { id, title, done: false, updatedAt: Date.now() }], date)
    setHistInput('')
  }

  // 有记录的天数（含今天），只用来在头部显示累计
  const historyDays = useMemo(
    () => Object.keys(data).filter((d) => (data[d]?.tasks || []).length > 0),
    [data],
  )

  // 月历格子：按「周一」打头排，1 号前补空格子；每格带上当天的任务
  const calCells = useMemo(() => {
    const first = new Date(calYm.y, calYm.m, 1)
    const startPad = (first.getDay() + 6) % 7
    const daysInMonth = new Date(calYm.y, calYm.m + 1, 0).getDate()
    const cells = []
    for (let i = 0; i < startPad; i += 1) cells.push(null)
    for (let d = 1; d <= daysInMonth; d += 1) {
      const key = `${calYm.y}-${pad(calYm.m + 1)}-${pad(d)}`
      const ts = data[key]?.tasks || []
      cells.push({ d, key, count: ts.length })
    }
    return cells
  }, [data, calYm])
  const calMonthDays = useMemo(() => calCells.filter((c) => c && c.count > 0).length, [calCells])
  // 铺成 6 行 × 7 列，像纸质日历那样一眼看一整月
  const calWeeks = useMemo(() => {
    const all = [...calCells]
    while (all.length < 42) all.push(null)
    const weeks = []
    for (let w = 0; w < 6; w += 1) weeks.push(all.slice(w * 7, w * 7 + 7))
    return weeks
  }, [calCells])

  const modalTasks = historyDate ? (data[historyDate]?.tasks || []) : []

  return (
    <>
      <div className="pcv-bar">
        <div>
          <div className="pcv-title">每日计划</div>
          <div className="pcv-sub">
            历史 · 累计 {historyDays.length} 天有记录
          </div>
        </div>
        <div className="pcv-spacer" />
      </div>

      <div className="pcv-body">
        <div
          className="pcv-card"
          style={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}
        >
          <div
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '9px 14px',
              borderBottom: '1px solid rgba(15,23,42,0.06)', flexWrap: 'wrap',
            }}
          >
            <button
              className="pcv-btn pcv-btn-ghost"
              style={{ padding: '2px 9px', lineHeight: 1.4 }}
              title="上个月"
              onClick={() => setCalYm(({ y, m }) => (m === 0 ? { y: y - 1, m: 11 } : { y, m: m - 1 }))}
            >‹</button>
            <span style={{ fontSize: 15, fontWeight: 700, color: '#333a45', fontVariantNumeric: 'tabular-nums' }}>
              {calYm.y} 年 {calYm.m + 1} 月
            </span>
            <button
              className="pcv-btn pcv-btn-ghost"
              style={{ padding: '2px 9px', lineHeight: 1.4 }}
              title="下个月"
              onClick={() => setCalYm(({ y, m }) => (m === 11 ? { y: y + 1, m: 0 } : { y, m: m + 1 }))}
            >›</button>
            <button
              className="pcv-btn-text"
              onClick={() => { const d = new Date(); setCalYm({ y: d.getFullYear(), m: d.getMonth() }) }}
            >回到本月</button>
            <span style={{ fontSize: 11.5, color: '#9aa0a9' }}>
              本月 {calMonthDays} 天有记录 · 累计 {historyDays.length} 天
            </span>
            <div className="pcv-spacer" />
            <span style={{ fontSize: 11.5, color: '#c0c5cc' }}>点格子看当天任务，圈可以直接勾</span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', background: '#fdf0f5' }}>
            {WEEK_LABEL.map((w) => (
              <div
                key={w}
                style={{
                  textAlign: 'center', fontSize: 12, fontWeight: 700, color: '#b2738f',
                  padding: '7px 0', borderRight: '1px solid rgba(217,100,143,0.14)',
                }}
              >{w}</div>
            ))}
          </div>

          <div style={{ display: 'flex', flexDirection: 'column' }}>
            {calWeeks.map((week, wi) => (
              <div
                key={`w${wi}`}
                style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', minHeight: 118 }}
              >
                {week.map((c, i) => {
                  if (!c) {
                    return (
                      <div
                        key={`e${wi}-${i}`}
                        style={{
                          minHeight: 0, background: '#fbfcfd',
                          borderRight: '1px solid rgba(15,23,42,0.06)', borderBottom: '1px solid rgba(15,23,42,0.06)',
                        }}
                      />
                    )
                  }
                  const ts = data[c.key]?.tasks || []
                  const isToday = c.key === today
                  return (
                    <div
                      key={c.key}
                      onClick={() => { setHistoryDate(c.key); setHistInput('') }}
                      title={`点开 ${parseInt(c.key.split('-')[1], 10)} 月 ${c.d} 日的计划`}
                      style={{
                        minHeight: 118, padding: '5px 7px 6px',
                        background: isToday ? '#fdf2f7' : '#fff', cursor: 'pointer',
                        borderRight: '1px solid rgba(15,23,42,0.06)', borderBottom: '1px solid rgba(15,23,42,0.06)',
                      }}
                    >
                      <div style={{
                        fontSize: 12.5, fontWeight: 700, marginBottom: 3,
                        color: isToday ? '#d9648f' : '#9aa0a9',
                      }}>{c.d}{isToday ? ' · 今天' : ''}</div>
                      {ts.map((t) => (
                        <div key={t.id} style={{ display: 'flex', alignItems: 'center', gap: 5, marginBottom: 3 }}>
                          <span
                            title={t.done ? '标记为未完成' : '标记完成'}
                            onClick={(e) => { e.stopPropagation(); toggleDay(c.key, t.id) }}
                            style={{
                              flex: '0 0 auto', width: 15, height: 15, borderRadius: 4, fontSize: 10, lineHeight: 1,
                              display: 'flex', alignItems: 'center', justifyContent: 'center',
                              border: `1.4px solid ${t.done ? '#5f8a74' : '#c4b5fd'}`,
                              background: t.done ? '#5f8a74' : '#fff', color: '#fff', cursor: 'pointer',
                            }}
                          >{t.done ? '✓' : ''}</span>
                          <span style={{
                            flex: 1, minWidth: 0, fontSize: 12.5, lineHeight: '18px',
                            whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
                            color: t.done ? '#b6bbc3' : '#3b414b',
                            textDecoration: t.done ? 'line-through' : 'none',
                          }}>{t.title}</span>
                          <span
                            title="删除这条"
                            onClick={(e) => { e.stopPropagation(); removeDay(c.key, t.id) }}
                            style={{ flex: '0 0 auto', cursor: 'pointer', color: '#c8cdd4', fontSize: 15, lineHeight: 1, padding: '0 2px' }}
                          >×</span>
                        </div>
                      ))}
                      {ts.length === 0 && (
                        <div style={{ fontSize: 11.5, color: '#d7dbe0', lineHeight: '18px' }}>＋ 记一条</div>
                      )}
                    </div>
                  )
                })}
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* 某一天：点格子就地弹窗看/记，不跳页 */}
      {historyDate && (
        <div className="pcv-overlay" onClick={() => { setHistoryDate(null); setHistInput('') }}>
          <div className="pcv-dialog" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="pcv-dialog-h">
              <span>{dateLabel(historyDate, today)}</span>
              <span style={{ fontSize: 12, fontWeight: 400, color: '#9aa0a9' }}>
                {modalTasks.filter((t) => t.done).length}/{modalTasks.length} 完成
              </span>
              <div className="pcv-spacer" />
              <button
                className="pcv-btn pcv-btn-ghost"
                onClick={() => { setHistoryDate(null); setHistInput('') }}
              >关闭</button>
            </div>

            <div style={{ padding: '10px 16px 16px', display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '62vh', overflowY: 'auto' }}>
              {modalTasks.length === 0 && (
                <div className="pcv-empty" style={{ padding: '8px 0' }}>这一天还没有任务</div>
              )}
              {modalTasks.map((t) => (
                <div
                  key={t.id}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 9, padding: '7px 10px', borderRadius: 9,
                    background: '#fbfcfc', border: '1px solid rgba(15,23,42,0.05)',
                  }}
                >
                  <span
                    title={t.done ? '标记为未完成' : '标记完成'}
                    onClick={() => toggleDay(historyDate, t.id)}
                    style={{
                      flex: '0 0 auto', width: 17, height: 17, borderRadius: 4, fontSize: 11, lineHeight: 1,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                      border: `1.5px solid ${t.done ? '#5f8a74' : '#c4b5fd'}`,
                      background: t.done ? '#5f8a74' : '#fff', color: '#fff',
                    }}
                  >{t.done ? '✓' : ''}</span>
                  <span style={{
                    flex: 1, minWidth: 0, fontSize: 14, color: t.done ? '#b6bbc3' : '#333a45',
                    textDecoration: t.done ? 'line-through' : 'none',
                  }}>{t.title}</span>
                  <span
                    title="删除这条"
                    onClick={() => removeDay(historyDate, t.id)}
                    style={{ flex: '0 0 auto', cursor: 'pointer', color: '#c8cdd4', fontSize: 16, lineHeight: 1, padding: '0 2px' }}
                  >×</span>
                </div>
              ))}

              <div style={{ display: 'flex', gap: 8, marginTop: 6 }}>
                <input
                  className="pcv-input"
                  style={{ flex: 1 }}
                  maxLength={MAX_LEN}
                  placeholder="给这一天补记一条…"
                  value={histInput}
                  onChange={(e) => setHistInput(e.target.value)}
                  onKeyDown={(e) => { if (e.key === 'Enter') addDayTask(historyDate) }}
                />
                <button className="pcv-btn" onClick={() => addDayTask(historyDate)}>＋ 添加</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
