// 目标进度（手机端）：抖音 100 元/天、视频号 20 元/天，每月 1 号清零，每天独立结算。
// 页面上手填当天两个平台的实际收入，够了自动打勾；也可以手动勾/取消（例如漏记补记）。
import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  PLATFORMS, loadGoals, saveGoals, dayStats, monthDates, monthSummary, todayStr,
} from '../utils/dailyGoal'

const PINK = '#ee8fb6'
const DEEP = '#b8517f'

function Header({ onBack }) {
  return (
    <div style={{
      display: 'flex', alignItems: 'center', gap: 12,
      padding: 'calc(12px + var(--safe-top)) 8px 12px',
      borderBottom: '1px solid rgba(236,72,153,0.12)',
      background: 'linear-gradient(180deg,#ffe3ec 0%,#fff0f3 100%)',
      flexShrink: 0,
    }}>
      <button onClick={onBack} style={{
        width: 44, height: 44, borderRadius: '50%', border: 'none',
        background: 'rgba(244,114,182,0.08)', color: 'var(--primary)',
        fontSize: 22, cursor: 'pointer', flexShrink: 0,
      }}>‹</button>
      <h1 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: 'var(--text-main)' }}>目标进度</h1>
    </div>
  )
}

export default function GoalPage() {
  const navigate = useNavigate()
  const [goals, setGoals] = useState(() => loadGoals())
  const today = todayStr()
  const [selDate, setSelDate] = useState(today)
  const [view, setView] = useState(() => {
    const d = new Date()
    return { y: d.getFullYear(), m: d.getMonth() + 1 }
  })

  const setField = (date, key, value) => {
    const next = { ...goals, [date]: { ...(goals[date] || {}), [key]: value, updatedAt: Date.now() } }
    setGoals(next)
    saveGoals(next)
  }

  const selStats = dayStats(goals, selDate)
  const summary = useMemo(() => monthSummary(goals, view.y, view.m, today), [goals, view, today])

  // 日历：周一起始，前导空格补齐
  const days = monthDates(view.y, view.m)
  const firstWeekday = (() => {
    const w = new Date(view.y, view.m - 1, 1).getDay()   // 0=周日
    return (w + 6) % 7                                    // 变成 0=周一
  })()

  const shiftMonth = (delta) => {
    setView((v) => {
      const m = v.m + delta
      if (m < 1) return { y: v.y - 1, m: 12 }
      if (m > 12) return { y: v.y + 1, m: 1 }
      return { y: v.y, m }
    })
  }

  const cell = (date) => {
    const s = dayStats(goals, date)
    const day = Number(date.slice(8, 10))
    const isToday = date === today
    const isSel = date === selDate
    const future = date > today
    return (
      <button
        key={date}
        onClick={() => setSelDate(date)}
        style={{
          aspectRatio: '1 / 1', border: isSel ? `2px solid ${PINK}` : '1px solid #f4e6ec',
          borderRadius: 10, background: isToday ? '#fff6fa' : '#fff',
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          gap: 3, cursor: 'pointer', padding: 0, opacity: future ? 0.45 : 1,
        }}
      >
        <span style={{ fontSize: 12, fontWeight: isToday ? 800 : 600, color: isToday ? DEEP : '#6b7280' }}>{day}</span>
        <span style={{ display: 'flex', gap: 3 }}>
          {PLATFORMS.map((p) => (
            <span key={p.key} style={{
              width: 6, height: 6, borderRadius: '50%',
              background: s[p.key + 'Done'] ? '#22c55e' : (s[p.key + 'Amount'] > 0 ? '#fbbf24' : '#e5e7eb'),
            }} />
          ))}
        </span>
      </button>
    )
  }

  return (
    <div className="app-container" style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Header onBack={() => navigate('/')} />

      <div style={{ flex: 1, overflowY: 'auto', padding: '12px 12px 96px' }}>
        {/* 月份切换 */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
          <button onClick={() => shiftMonth(-1)} style={navBtn}>‹</button>
          <div style={{ fontSize: 15, fontWeight: 800, color: DEEP }}>{view.y} 年 {view.m} 月</div>
          <button onClick={() => shiftMonth(1)} style={navBtn}>›</button>
        </div>

        {/* 选中日期：今天 or 点选的某天 */}
        <div style={{ background: '#fff', borderRadius: 14, padding: 14, boxShadow: '0 1px 3px rgba(0,0,0,0.05)', marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 10 }}>
            <span style={{ fontSize: 14, fontWeight: 800, color: '#1f2937' }}>
              {selDate === today ? '今天' : selDate.slice(5).replace('-', ' 月 ') + ' 日'}
            </span>
            <span style={{ fontSize: 11, color: '#9ca3af' }}>{selDate}</span>
            {selDate !== today && (
              <button onClick={() => setSelDate(today)} style={{
                marginLeft: 'auto', border: 'none', background: '#fdf1f6', color: DEEP,
                fontSize: 11, padding: '3px 8px', borderRadius: 6, cursor: 'pointer',
              }}>回到今天</button>
            )}
          </div>

          {PLATFORMS.map((p) => {
            const amount = selStats[p.key + 'Amount']
            const done = selStats[p.key + 'Done']
            const pct = Math.min(100, p.target ? (amount / p.target) * 100 : 0)
            return (
              <div key={p.key} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: p.color }} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#374151' }}>{p.label}</span>
                  <span style={{ fontSize: 11, color: '#9ca3af' }}>目标 {p.target} 元/天</span>
                  <button
                    onClick={() => setField(selDate, p.key + 'Done', !done)}
                    title="手动勾选 / 取消"
                    style={{
                      marginLeft: 'auto', border: 'none', borderRadius: 8, cursor: 'pointer',
                      padding: '4px 10px', fontSize: 12, fontWeight: 800,
                      background: done ? '#dcfce7' : '#f3f4f6', color: done ? '#15803d' : '#9ca3af',
                    }}
                  >{done ? '✅ 完成' : '❌ 未完成'}</button>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="number" inputMode="decimal" placeholder="今天赚了多少"
                    value={selStats[p.key + 'Amount'] ? String(selStats[p.key + 'Amount']) : ''}
                    onChange={(e) => setField(selDate, p.key, e.target.value === '' ? 0 : Number(e.target.value))}
                    style={{
                      flex: 1, minWidth: 0, padding: '9px 12px', borderRadius: 10,
                      border: '1px solid #f0dfe7', fontSize: 14, outline: 'none', background: '#fffafc',
                    }}
                  />
                  <span style={{ fontSize: 12, color: '#9ca3af', flexShrink: 0 }}>元</span>
                </div>
                <div style={{ height: 6, borderRadius: 3, background: '#f3f4f6', marginTop: 8, overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: done ? '#22c55e' : p.color, transition: 'width .3s' }} />
                </div>
              </div>
            )
          })}
        </div>

        {/* 月历 */}
        <div style={{ background: '#fff', borderRadius: 14, padding: 12, boxShadow: '0 1px 3px rgba(0,0,0,0.05)', marginBottom: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 6, marginBottom: 6 }}>
            {['一', '二', '三', '四', '五', '六', '日'].map((w) => (
              <div key={w} style={{ textAlign: 'center', fontSize: 11, color: '#9ca3af', fontWeight: 700 }}>{w}</div>
            ))}
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(7,1fr)', gap: 6 }}>
            {Array.from({ length: firstWeekday }).map((_, i) => <div key={'b' + i} />)}
            {days.map(cell)}
          </div>
          <div style={{ display: 'flex', gap: 12, marginTop: 10, fontSize: 10, color: '#9ca3af', alignItems: 'center' }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <i style={{ width: 6, height: 6, borderRadius: '50%', background: '#22c55e' }} />达标
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <i style={{ width: 6, height: 6, borderRadius: '50%', background: '#fbbf24' }} />有钱但没到
            </span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <i style={{ width: 6, height: 6, borderRadius: '50%', background: '#e5e7eb' }} />没记
            </span>
          </div>
        </div>

        {/* 本月汇总 */}
        <div style={{ background: '#fff', borderRadius: 14, padding: 14, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#374151', marginBottom: 10 }}>本月（已过 {summary.passedDays} 天）</div>
          {PLATFORMS.map((p) => {
            const s = summary[p.key]
            return (
              <div key={p.key} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: p.color }} />
                <span style={{ fontSize: 12, color: '#6b7280', width: 44 }}>{p.label}</span>
                <span style={{ fontSize: 13, fontWeight: 800, color: DEEP }}>{s.doneDays}</span>
                <span style={{ fontSize: 11, color: '#9ca3af' }}>/ {s.passedDays} 天达标</span>
                <span style={{ marginLeft: 'auto', fontSize: 12, color: '#6b7280' }}>共 ¥{s.amount.toFixed(2)}</span>
              </div>
            )
          })}
          <div style={{ fontSize: 11, color: '#9ca3af', marginTop: 4 }}>两个平台都达标：{summary.bothDone} 天</div>
        </div>
      </div>
    </div>
  )
}

const navBtn = {
  width: 32, height: 32, borderRadius: 8, border: '1px solid #f0dfe7',
  background: '#fff', color: DEEP, fontSize: 16, cursor: 'pointer',
}
