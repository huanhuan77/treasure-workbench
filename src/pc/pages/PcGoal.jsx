// 目标进度（PC 端）：抖音 100 元/天、视频号 20 元/天。
// 形态与手机端一致 —— 一份 todolist：每天两行勾选（抖音、视频号），赚够了就勾上，每月 1 号清零。
// 数据与判定全部复用 utils/dailyGoal，与手机端同一份 localStorage。
import { useMemo, useState } from 'react'
import {
  PLATFORMS, loadGoals, saveGoals, dayStats, monthDates, monthSummary, todayStr,
} from '../../utils/dailyGoal'

export function PcGoal() {
  const today = todayStr()
  const [goals, setGoals] = useState(() => loadGoals())
  // 选中日期：点月历某天 → 顶部勾选条切到那天，格子本身不再直接勾
  const [selDate, setSelDate] = useState(() => todayStr())
  const [view, setView] = useState(() => {
    const d = new Date()
    return { y: d.getFullYear(), m: d.getMonth() + 1 }
  })

  const toggle = (date, key) => {
    const cur = dayStats(goals, date)[key]
    const next = { ...goals, [date]: { ...(goals[date] || {}), [key]: !cur, updatedAt: Date.now() } }
    setGoals(next)
    saveGoals(next)
  }

  const summary = useMemo(() => monthSummary(goals, view.y, view.m, today), [goals, view, today])
  const allDays = monthDates(view.y, view.m)
  const firstWeekday = (() => {
    const w = new Date(view.y, view.m - 1, 1).getDay()
    return (w + 6) % 7
  })()

  const shiftMonth = (delta) => {
    setView((v) => {
      let y = v.y
      let m = v.m + delta
      if (m < 1) { y -= 1; m = 12 }
      if (m > 12) { y += 1; m = 1 }
      const pad = (n) => String(n).padStart(2, '0')
      const first = `${y}-${pad(m)}-01`
      // 切回当前月就落今天，其它月落 1 号
      setSelDate(first === today ? today : first)
      return { y, m }
    })
  }

  const weekdayOf = (date) => {
    const [y, m, d] = date.split('-').map(Number)
    return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(y, m - 1, d).getDay()]
  }

  const box = (date, p) => {
    const done = dayStats(goals, date)[p.key]
    return (
      <button
        onClick={() => toggle(date, p.key)}
        title={`${p.label} ${p.target} 元 —— 点一下勾选 / 取消`}
        style={{
          display: 'flex', alignItems: 'center', gap: 8, width: '100%',
          padding: '7px 10px', borderRadius: 8, cursor: 'pointer',
          border: `1px solid ${done ? '#bbf7d0' : '#f0dfe7'}`,
          background: done ? '#f2fdf6' : '#fff',
        }}
      >
        <span style={{
          width: 18, height: 18, borderRadius: 5, flexShrink: 0,
          border: done ? 'none' : '1.5px solid #e3cfd9',
          background: done ? '#22c55e' : '#fff',
          color: '#fff', fontSize: 12, fontWeight: 900, lineHeight: '18px', textAlign: 'center',
        }}>{done ? '✓' : ''}</span>
        <span style={{ width: 7, height: 7, borderRadius: '50%', background: p.color, flexShrink: 0 }} />
        <span style={{ fontSize: 13, fontWeight: 600, color: done ? '#9ca3af' : '#374151', textDecoration: done ? 'line-through' : 'none' }}>
          {p.label}
        </span>
        <span style={{ marginLeft: 'auto', fontSize: 11, color: done ? '#86efac' : '#9ca3af' }}>{p.target} 元</span>
      </button>
    )
  }

  return (
    <>
      <div className="pcv-bar">
        <div>
          <div className="pcv-title">目标进度</div>
          <div className="pcv-sub">
            抖音 {PLATFORMS[0].target} 元/天 · 视频号 {PLATFORMS[1].target} 元/天 · 每月 1 号清零，每天独立结算
          </div>
        </div>
        <div className="pcv-spacer" />
        <button className="pcv-btn pcv-btn-ghost" onClick={() => shiftMonth(-1)}>‹ 上一月</button>
        <span style={{ fontSize: 14, fontWeight: 700, color: '#b8517f', minWidth: 104, textAlign: 'center' }}>
          {view.y} 年 {view.m} 月
        </span>
        <button className="pcv-btn pcv-btn-ghost" onClick={() => shiftMonth(1)}>下一月 ›</button>
      </div>

      <div className="pcv-body pcv-body--fill">
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 12 }}>
          {PLATFORMS.map((p) => {
            const s = summary[p.key]
            const rate = s.targetAmount ? Math.min(1, s.doneAmount / s.targetAmount) : 0
            return (
              <div key={p.key} className="pcv-card" style={{ padding: '14px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: p.color }} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#374151' }}>{p.label}</span>
                  <span style={{ fontSize: 11, color: '#9ca3af' }}>{p.target} 元 × {summary.passedDays} 天</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                  <span style={{ fontSize: 26, fontWeight: 800, color: '#b8517f' }}>¥{s.doneAmount}</span>
                  <span style={{ fontSize: 13, color: '#9ca3af' }}>/ ¥{s.targetAmount}</span>
                </div>
                <div style={{ height: 6, borderRadius: 3, background: '#f3f4f6', margin: '8px 0 6px', overflow: 'hidden' }}>
                  <div style={{ width: `${rate * 100}%`, height: '100%', background: p.color }} />
                </div>
                <div style={{ fontSize: 11, color: '#9ca3af' }}>
                  {s.doneDays} / {summary.passedDays} 天已勾选
                  {s.gapAmount > 0
                    ? <span style={{ color: '#e11d48' }}> · 还差 ¥{s.gapAmount}</span>
                    : <span style={{ color: '#15803d' }}> · 已跟上目标</span>}
                </div>
              </div>
            )
          })}
          <div className="pcv-card" style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#374151', marginBottom: 8 }}>两个平台都达标</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
              <span style={{ fontSize: 26, fontWeight: 800, color: '#b8517f' }}>{summary.bothDone}</span>
              <span style={{ fontSize: 12, color: '#9ca3af' }}>/ {summary.passedDays} 天</span>
            </div>
            <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 10 }}>今天 {today}</div>
          </div>
        </div>

        <div className="pcv-card" style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: 14 }}>
          {/* 选中那天：勾选只在上面这条做 */}
          <div style={{
            display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
            padding: '8px 10px', borderRadius: 10, background: '#fff8fb',
            border: '1px solid #f7e4ed', marginBottom: 12,
          }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, minWidth: 150 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: '#b8517f' }}>
                {selDate === today ? '今天' : `${Number(selDate.slice(5, 7))} 月 ${Number(selDate.slice(8, 10))} 日`}
              </span>
              <span style={{ fontSize: 12, color: '#9ca3af' }}>{selDate} {weekdayOf(selDate)}</span>
            </div>
            <div style={{ display: 'flex', gap: 8, flex: 1, minWidth: 320 }}>
              {PLATFORMS.map((p) => (
                <div key={p.key} style={{ flex: 1, maxWidth: 320 }}>{box(selDate, p)}</div>
              ))}
            </div>
            {selDate !== today && (
              <button
                onClick={() => setSelDate(today)}
                style={{
                  border: '1px solid #f0dfe7', background: '#fff', color: '#b8517f',
                  borderRadius: 8, padding: '5px 12px', fontSize: 12, fontWeight: 700, cursor: 'pointer',
                }}
              >回到今天</button>
            )}
          </div>

          {/* 月历：点某天选中，勾选在上面那条做 */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 8, marginBottom: 8 }}>
            {['星期一', '星期二', '星期三', '星期四', '星期五', '星期六', '星期日'].map((w) => (
              <div key={w} style={{ textAlign: 'center', fontSize: 12, fontWeight: 700, color: '#9ca3af' }}>{w}</div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', gap: 8 }}>
            {Array.from({ length: firstWeekday }).map((_, i) => <div key={'pad' + i} />)}
            {allDays.map((date) => {
              const st = dayStats(goals, date)
              const isToday = date === today
              const future = date > today
              return (
                <div
                  key={date}
                  onClick={() => setSelDate(date)}
                  title={`点一下，在上面勾选 ${Number(date.slice(5, 7))} 月 ${Number(date.slice(8, 10))} 日`}
                  style={{
                    border: date === selDate ? '2px solid #ee8fb6' : '1px solid #f0e6ea',
                    borderRadius: 10, padding: '8px 8px 10px', minHeight: 92,
                    background: date === selDate ? '#fff8fb' : '#fff', opacity: future ? 0.45 : 1,
                    cursor: 'pointer',
                    display: 'flex', flexDirection: 'column', gap: 6,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: isToday ? 800 : 600, color: isToday ? '#b8517f' : '#6b7280' }}>
                    {Number(date.slice(8, 10))} 日{isToday ? ' · 今天' : ''}
                  </div>
                  {PLATFORMS.map((p) => {
                    const done = st[p.key]
                    // 过去没完成的整块显示浅灰，但仍可补勾
                    const past = date < today
                    const miss = past && !done
                    return (
                      <span
                        key={p.key}
                        title={`${p.label} ${p.target} 元`}
                        style={{
                          display: 'flex', alignItems: 'center', gap: 6, padding: '4px 6px',
                          borderRadius: 7,
                          border: `1px solid ${done ? '#bbf7d0' : (miss ? '#dcdfe5' : '#f0dfe7')}`,
                          background: done ? '#f2fdf6' : '#fff', width: '100%',
                        }}
                      >
                        <span style={{
                          width: 14, height: 14, borderRadius: 4, flexShrink: 0,
                          background: done ? p.color : (miss ? '#d7dbe2' : '#fff'), color: miss ? '#9aa1ac' : '#fff',
                          border: done ? 'none' : `1.5px solid ${miss ? '#cbd0d9' : '#e3cfd9'}`,
                          fontSize: 10, fontWeight: 900, lineHeight: '14px', textAlign: 'center',
                        }}>{done ? '✓' : ''}</span>
                        <span style={{
                          fontSize: 11, color: miss ? '#9aa1ab' : (done ? '#9ca3af' : '#6b7280'),
                          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                          textDecoration: done ? 'line-through' : 'none',
                        }}>{p.label}</span>
                      </span>
                    )
                  })}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </>
  )
}
