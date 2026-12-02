// 目标进度（PC 端）：抖音 100 元/天、视频号 20 元/天，每月 1 号清零，每天独立结算。
// 与手机端共用同一份数据（localStorage: daily_goal_v1）与同一套判定（utils/dailyGoal）。
// 交互：表格里直接填当天两个平台收入，够了自动 ✅；也可点状态列手动勾选覆盖。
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

  const setField = (date, key, value) => {
    const next = { ...goals, [date]: { ...(goals[date] || {}), [key]: value, updatedAt: Date.now() } }
    setGoals(next)
    saveGoals(next)
  }

  const summary = useMemo(() => monthSummary(goals, view.y, view.m, today), [goals, view, today])
  const days = monthDates(view.y, view.m)

  const shiftMonth = (delta) => {
    setView((v) => {
      const m = v.m + delta
      if (m < 1) return { y: v.y - 1, m: 12 }
      if (m > 12) return { y: v.y + 1, m: 1 }
      return { y: v.y, m }
    })
  }

  // 收入输入格：改完立即落盘
  const cellInput = (date, s, p) => (
    <td>
      <input
        type="number"
        className="pcv-input"
        style={{ width: '100%' }}
        placeholder="0"
        value={s[p.key + 'Amount'] ? String(s[p.key + 'Amount']) : ''}
        onChange={(e) => setField(date, p.key, e.target.value === '' ? 0 : Number(e.target.value))}
      />
    </td>
  )

  // 达标格：默认按金额自动判定，点一下改手动（覆盖自动结果）
  const cellStatus = (date, s, p) => (
    <td>
      <button
        onClick={() => setField(date, p.key + 'Done', !s[p.key + 'Done'])}
        title="点一下可手动勾选 / 取消"
        style={{
          border: 'none', borderRadius: 6, padding: '3px 8px', fontSize: 12,
          fontWeight: 700, cursor: 'pointer',
          background: s[p.key + 'Done'] ? '#dcfce7' : '#f3f4f6',
          color: s[p.key + 'Done'] ? '#15803d' : '#9ca3af',
        }}
      >{s[p.key + 'Done'] ? '✅' : '❌'}</button>
    </td>
  )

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
        {/* 汇总三块：两个平台各一块 + 双达标一块 */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, marginBottom: 12 }}>
          {PLATFORMS.map((p) => {
            const s = summary[p.key]
            const rate = s.passedDays ? s.doneDays / s.passedDays : 0
            return (
              <div key={p.key} className="pcv-card" style={{ padding: '14px 16px' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: p.color }} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#374151' }}>{p.label}</span>
                  <span style={{ fontSize: 11, color: '#9ca3af' }}>{p.target} 元/天</span>
                </div>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
                  <span style={{ fontSize: 24, fontWeight: 800, color: '#b8517f' }}>{s.doneDays}</span>
                  <span style={{ fontSize: 12, color: '#9ca3af' }}>/ {s.passedDays} 天达标</span>
                </div>
                <div style={{ height: 6, borderRadius: 3, background: '#f3f4f6', margin: '8px 0 6px', overflow: 'hidden' }}>
                  <div style={{ width: `${Math.min(100, rate * 100)}%`, height: '100%', background: p.color }} />
                </div>
                <div style={{ fontSize: 11, color: '#9ca3af' }}>本月共收 ¥{s.amount.toFixed(2)}</div>
              </div>
            )
          })}
          <div className="pcv-card" style={{ padding: '14px 16px' }}>
            <div style={{ fontSize: 13, fontWeight: 700, color: '#374151', marginBottom: 8 }}>两个平台都达标</div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 4 }}>
              <span style={{ fontSize: 24, fontWeight: 800, color: '#b8517f' }}>{summary.bothDone}</span>
              <span style={{ fontSize: 12, color: '#9ca3af' }}>/ {summary.passedDays} 天</span>
            </div>
            <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 10 }}>今天 {today}</div>
          </div>
        </div>

        <div className="pcv-card pcv-card--scroll" style={{ flex: 1, minHeight: 0 }}>
          <table className="pcv-table">
            <thead>
              <tr>
                <th style={{ width: 120 }}>日期</th>
                <th style={{ width: 180 }}>抖音收入（元）</th>
                <th style={{ width: 100 }}>抖音达标</th>
                <th style={{ width: 180 }}>视频号收入（元）</th>
                <th style={{ width: 100 }}>视频号达标</th>
                <th>备注</th>
              </tr>
            </thead>
            <tbody>
              {days.map((date) => {
                const s = dayStats(goals, date)
                const future = date > today
                const isToday = date === today
                return (
                  <tr key={date} style={{ opacity: future ? 0.45 : 1, background: isToday ? '#fff8fb' : undefined }}>
                    <td style={{ fontVariantNumeric: 'tabular-nums', color: isToday ? '#b8517f' : '#333a45', fontWeight: isToday ? 700 : 400 }}>
                      {date.slice(5)} {isToday ? '（今天）' : ''}
                    </td>
                    {cellInput(date, s, PLATFORMS[0])}
                    {cellStatus(date, s, PLATFORMS[0])}
                    {cellInput(date, s, PLATFORMS[1])}
                    {cellStatus(date, s, PLATFORMS[1])}
                    <td style={{ color: '#c9cdd4', fontSize: 12 }}>
                      {s.allDone ? '两个平台都完成' : (s.dyAmount || s.spAmount ? '已记收入' : '—')}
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
