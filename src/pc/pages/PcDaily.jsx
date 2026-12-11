import { useMemo, useRef, useState } from 'react'
import { useToast } from '../../components/Toast'
import { ConfirmModal } from '../../components/Modal'
import { recordDelete } from '../../utils/sync'

// PC 版「每日计划」。
// 数据与语义照手机版 DailyPlanPage 的**每日计划**部分：**直接读写 localStorage 的 `daily_plan_v1`**，
// 结构 { 'YYYY-MM-DD': { tasks: [{ id, title, done }] } }；删除任务要 recordDelete 记墓碑；
// 写完 dispatch `dailyPlanUpdated` 事件（手机版总览靠它刷新）。
//
// ⚠️ 手机版那个页面顶上还有「发布计划」tab —— 但**它的正文根本没渲染**（render 里不区分 tab，
// 永远画每日计划），而且 FAB 里 nvigate 的 `/publish-plan/new` 路由在 App.jsx 里不存在。
// 属于没删干净的死代码，PC 版**只做每日计划**，不搬那半个 tab。
//
// PC 侧差异：拖拽排序（@dnd-kit）换成行内 ↑↓ 按钮（同样是把任务数组顺序写回），
// 新增从 FAB 弹窗换成顶栏输入行，历史从弹窗里的两级视图改成同样的弹窗但布局是表格。
const DAY_KEY = 'daily_plan_v1'
const MAX_LEN = 100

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
// 写本地存储要兜住异常：空间满 / 隐私模式会 throw，原来直接抛就会让「添加」像没反应
const persist = (d) => {
  try { localStorage.setItem(DAY_KEY, JSON.stringify(d)); return true } catch { return false }
}
const pad = (n) => String(n).padStart(2, '0')
const todayStr = () => {
  const d = new Date()
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}
const addDays = (dateStr, n) => {
  const [y, m, d] = dateStr.split('-').map(Number)
  const dt = new Date(y, m - 1, d + n)
  return `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`
}
const WEEK = ['日', '一', '二', '三', '四', '五', '六']
function dateLabel(dateStr, today) {
  if (dateStr === today) return '今天'
  const i = WEEK[new Date(dateStr).getDay()]
  return `${parseInt(dateStr.split('-')[1], 10)}月${parseInt(dateStr.split('-')[2], 10)}日 周${i}`
}

export function PcDaily() {
  const { show } = useToast()
  const today = todayStr()
  const tomorrow = addDays(today, 1)

  const [data, setData] = useState(load)
  // today | tomorrow | history
  // 用户要求「打开这个页面就列出历史数据」：今天本来没任务时直接落在历史，别开个空表
  const [dayTab, setDayTab] = useState(() => (((load()[todayStr()]?.tasks) || []).length > 0 ? 'today' : 'history'))
  const [input, setInput] = useState('')
  const inputRef = useRef(null)
  const [historyDate, setHistoryDate] = useState(null)
  // 历史改成月历看：当前翻到哪个月（用户要求「历史以日历的格式列出来」）
  const [calYm, setCalYm] = useState(() => {
    const d = new Date()
    return { y: d.getFullYear(), m: d.getMonth() }
  })
  const [delTarget, setDelTarget] = useState(null)
  const [histInput, setHistInput] = useState('')

  const viewDate = dayTab === 'today' ? today : dayTab === 'tomorrow' ? tomorrow : (historyDate || today)
  const tasks = data[viewDate]?.tasks || []

  const total = tasks.length
  const done = tasks.filter((t) => t.done).length
  const progress = total > 0 ? Math.round((done / total) * 100) : 0

  const sync = (nextTasks, date = viewDate) => {
    const next = { ...data, [date]: { tasks: nextTasks } }
    const ok = persist(next)
    if (!ok) show('本地存储写入失败（可能空间已满），这条只在本次打开期间有效', 'error')
    setData(next)
    try { window.dispatchEvent(new Event('dailyPlanUpdated')) } catch (e) { /* 忽略 */ }
  }

  const addTask = () => {
    const title = input.trim()
    // 空内容不再「点了没反应」：给一句提示并把焦点送回输入框
    if (!title) {
      show('先在上面输入框写今天要做什么', 'default')
      inputRef.current?.focus()
      return
    }
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
    sync([...tasks, { id, title, done: false, updatedAt: Date.now() }])
    setInput('')
    show('已添加', 'success')
  }

  const toggle = (id) => sync(tasks.map((t) => (t.id === id ? { ...t, done: !t.done, updatedAt: Date.now() } : t)))

  // 上移 / 下移（手机版是拖拽，PC 用按钮，效果都是把数组顺序写回）
  const move = (idx, delta) => {
    const to = idx + delta
    if (to < 0 || to >= tasks.length) return
    const next = [...tasks]
    const [it] = next.splice(idx, 1)
    next.splice(to, 0, it)
    sync(next)
  }

  const doDelete = () => {
    if (!delTarget) return
    try { recordDelete(DAY_KEY, delTarget.id) } catch (e) { /* 同步异常不影响本地删除 */ }
    sync(tasks.filter((t) => t.id !== delTarget.id))
    setDelTarget(null)
    show('已删除', 'success')
  }

  // 历史：有任务的日期（排除今天），按日期倒序
  const historyDays = useMemo(
    () => Object.keys(data)
      .filter((d) => d !== today && (data[d]?.tasks || []).length > 0)
      .sort((a, b) => b.localeCompare(a)),
    [data, today],
  )

  // 月历格子：按「周一」打头排，1 号前补空格子；每格带上当天的任务统计
  const calCells = useMemo(() => {
    const first = new Date(calYm.y, calYm.m, 1)
    const startPad = (first.getDay() + 6) % 7
    const daysInMonth = new Date(calYm.y, calYm.m + 1, 0).getDate()
    const cells = []
    for (let i = 0; i < startPad; i += 1) cells.push(null)
    for (let d = 1; d <= daysInMonth; d += 1) {
      const key = `${calYm.y}-${pad(calYm.m + 1)}-${pad(d)}`
      const ts = data[key]?.tasks || []
      const dn = ts.filter((t) => t.done).length
      cells.push({ d, key, count: ts.length, done: dn, all: ts.length > 0 && dn === ts.length })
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
  // 历史格子里按日期直接勾选（照「年备忘录」的交互：格子里点圈就改状态）
  const toggleDay = (date, id) => {
    const list = data[date]?.tasks || []
    sync(list.map((t) => (t.id === id ? { ...t, done: !t.done, updatedAt: Date.now() } : t)), date)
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

  return (
    <>
      <div className="pcv-bar">
        <div>
          <div className="pcv-title">每日计划</div>
          <div className="pcv-sub">
            {dayTab === 'history'
              ? `历史 · 累计 ${historyDays.length} 天有记录`
              : `${dateLabel(viewDate, today)} · ${viewDate}`}
          </div>
        </div>
        <div className="pcv-spacer" />
        <div className="pcv-seg">
          <button className={dayTab === 'today' ? 'on' : ''} onClick={() => setDayTab('today')}>
            <span>今日</span><span className="pcv-count">{((data[today]?.tasks) || []).length}</span>
          </button>
          <button className={dayTab === 'tomorrow' ? 'on' : ''} onClick={() => setDayTab('tomorrow')}>
            <span>明日</span><span className="pcv-count">{((data[tomorrow]?.tasks) || []).length}</span>
          </button>
          <button className={dayTab === 'history' ? 'on' : ''} onClick={() => setDayTab('history')}>
            <span>历史</span><span className="pcv-count">{historyDays.length}</span>
          </button>
        </div>
        {dayTab !== 'history' && (
          <>
            <input
              className="pcv-input"
              style={{ width: 260 }}
              maxLength={MAX_LEN}
              placeholder={dayTab === 'tomorrow' ? '明天要做什么？' : '今天要做什么？'}
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') addTask() }}
            />
            {/* 按钮不再 disabled：空内容时点它要能给出提示，否则看起来就是「点了没反应」 */}
            <button
              className="pcv-btn"
              onClick={addTask}
              style={input.trim() ? undefined : { opacity: 0.65 }}
            >＋ 添加</button>
          </>
        )}

      </div>

      <div className="pcv-body pcv-body--fill">
        {dayTab === 'history' ? (
          /* 历史：照「年备忘录」的样子，整月铺开一张日历（点格子开弹窗），不再挤右侧一栏 */
          <div
            className="pcv-card"
            style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}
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
              {['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'].map((w) => (
                <div
                  key={w}
                  style={{
                    textAlign: 'center', fontSize: 12, fontWeight: 700, color: '#b2738f',
                    padding: '7px 0', borderRight: '1px solid rgba(217,100,143,0.14)',
                  }}
                >{w}</div>
              ))}
            </div>

            <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflowY: 'auto' }}>
              {calWeeks.map((week, wi) => (
                <div
                  key={`w${wi}`}
                  style={{ display: 'grid', gridTemplateColumns: 'repeat(7, minmax(0, 1fr))', flex: '1 0 118px' }}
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
                          minHeight: 0, overflowY: 'auto', padding: '5px 7px 6px',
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
        ) : (
          <>
        {/* 进度条 + 说明：0% 时只剩一条空槽，单看像一块没内容的空白（用户问「这是什么」），
            所以右侧常驻「已完成 x/y · z%」，让它自己说明这是什么 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <div style={{ flex: 1, height: 8, borderRadius: 999, background: 'rgba(15,23,42,0.07)', overflow: 'hidden' }}>
            <div style={{
              height: '100%', width: `${progress}%`, borderRadius: 999,
              background: progress === 100 ? 'linear-gradient(90deg,#8fbfa3,#5f8a74)' : 'linear-gradient(90deg,#ee8fb6,#d9648f)',
              transition: 'width .3s ease',
            }} />
          </div>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#8a8f98', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
            已完成 {done}/{total} · {progress}%
          </span>
        </div>

        <div className="pcv-card pcv-card--scroll" style={{ flex: 1, minHeight: 0 }}>
          <table className="pcv-table">
            <thead>
              <tr>
                <th style={{ width: 46 }}>#</th>
                <th style={{ width: 46 }}>完成</th>
                <th>任务</th>
                <th style={{ width: 130 }}>顺序</th>
                <th style={{ width: 80 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {tasks.length === 0 ? (
                <tr>
                  <td colSpan={5} className="pcv-empty">
                    {dayTab === 'today' ? '今天还没有任务，在上面输入框加一条' : '明天还没有计划，在上面输入框加一条'}
                  </td>
                </tr>
              ) : tasks.map((t, i) => (
                <tr key={t.id}>
                  <td style={{ color: '#c9cdd4', fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>{i + 1}</td>
                  <td>
                    <button
                      onClick={() => toggle(t.id)}
                      title={t.done ? '标记为未完成' : '标记为已完成'}
                      style={{
                        width: 18, height: 18, borderRadius: '50%', flexShrink: 0, padding: 0, cursor: 'pointer',
                        border: `1.5px solid ${t.done ? '#5f8a74' : '#c4b5fd'}`,
                        background: t.done ? '#5f8a74' : 'transparent',
                        color: '#fff', fontSize: 11, lineHeight: 1,
                        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                      }}
                    >{t.done ? '✓' : ''}</button>
                  </td>
                  <td>
                    <span
                      className="pcv-nametext"
                      title={t.title}
                      style={{
                        color: t.done ? '#9aa0a9' : '#333a45',
                        textDecoration: t.done ? 'line-through' : 'none',
                      }}
                    >{t.title}</span>
                  </td>
                  <td>
                    {/* 手机版是拖拽排序，PC 用 ↑↓ 实现同样的效果（数组顺序就是展示顺序） */}
                    <button
                      className="pcv-btn-text"
                      disabled={i === 0}
                      style={{ opacity: i === 0 ? 0.35 : 1, cursor: i === 0 ? 'default' : 'pointer' }}
                      onClick={() => move(i, -1)}
                      title="上移"
                    >↑ 上移</button>
                    <button
                      className="pcv-btn-text"
                      disabled={i === tasks.length - 1}
                      style={{ marginLeft: 8, opacity: i === tasks.length - 1 ? 0.35 : 1, cursor: i === tasks.length - 1 ? 'default' : 'pointer' }}
                      onClick={() => move(i, 1)}
                      title="下移"
                    >↓ 下移</button>
                  </td>
                  <td>
                    <button className="pcv-btn-text" style={{ color: '#b96a66' }} onClick={() => setDelTarget(t)}>删除</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
          </>
        )}
      </div>

      {/* 历史某一天：照「年备忘录」的做法，点格子就地弹窗看/记，不再占右侧一栏 */}
      {historyDate && (
        <div className="pcv-overlay" onClick={() => { setHistoryDate(null); setHistInput('') }}>
          <div className="pcv-dialog" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="pcv-dialog-h">
              <span>{dateLabel(historyDate, today)}</span>
              <span style={{ fontSize: 12, fontWeight: 400, color: '#9aa0a9' }}>
                {(data[historyDate]?.tasks || []).filter((t) => t.done).length}/{(data[historyDate]?.tasks || []).length} 完成
              </span>
              <div className="pcv-spacer" />
              <button
                className="pcv-btn pcv-btn-ghost"
                onClick={() => { setHistoryDate(null); setHistInput('') }}
              >关闭</button>
            </div>

            <div style={{ padding: '10px 16px 16px', display: 'flex', flexDirection: 'column', gap: 6, maxHeight: '62vh', overflowY: 'auto' }}>
              {(data[historyDate]?.tasks || []).length === 0 && (
                <div className="pcv-empty" style={{ padding: '8px 0' }}>这一天还没有任务</div>
              )}
              {(data[historyDate]?.tasks || []).map((t) => (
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

      <ConfirmModal
        open={!!delTarget}
        onClose={() => setDelTarget(null)}
        onConfirm={doDelete}
        title="删除任务"
        message={delTarget ? `确定删除「${delTarget.title}」吗？` : ''}
        confirmText="删除"
        danger
      />
    </>
  )
}
