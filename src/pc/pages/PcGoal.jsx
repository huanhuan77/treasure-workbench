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
  const list = monthDates(view.y, view.m).filter((d) => d <= today).reverse()

  const shiftMonth = (delta) => {
    setView((v) => {
      const m = v.m + delta
      if (m < 1) return { y: v.y - 1, m: 12 }
      if (m > 12) return { y: v.y + 1, m: 1 }
      return { y: v.y, m }
    })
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

        <div className="pcv-card pcv-card--scroll" style={{ flex: 1, minHeight: 0 }}>
          <table className="pcv-table">
            <thead>
              <tr>
                <th style={{ width: 130 }}>日期</th>
                <th style={{ width: 240 }}>抖音 · {PLATFORMS[0].target} 元</th>
                <th style={{ width: 240 }}>视频号 · {PLATFORMS[1].target} 元</th>
                <th>状态</th>
              </tr>
            </thead>
            <tbody>
              {list.length === 0 ? (
                <tr><td colSpan={4} className="pcv-empty">这个月还没有记录</td></tr>
              ) : list.map((date) => {
                const s = dayStats(goals, date)
                const isToday = date === today
                return (
                  <tr key={date} style={{ background: isToday ? '#fff8fb' : undefined }}>
                    <td style={{ fontWeight: isToday ? 700 : 400, color: isToday ? '#b8517f' : '#333a45', fontVariantNumeric: 'tabular-nums' }}>
                      {date.slice(5)} {isToday ? '（今天）' : ''}
                    </td>
                    <td>{box(date, PLATFORMS[0])}</td>
                    <td>{box(date, PLATFORMS[1])}</td>
                    <td style={{ fontSize: 12, color: s.allDone ? '#15803d' : '#c9cdd4' }}>
                      {s.allDone ? '两个平台都完成' : (s.anyDone ? '完成 1 个' : '—')}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </>
  )
}
