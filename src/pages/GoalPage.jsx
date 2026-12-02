// 目标进度（手机端）：抖音 100 元/天、视频号 20 元/天。
// 形态就是一份 todolist：一天两条（抖音、视频号），赚够了就勾上；每月 1 号清零重来。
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

// 单条「待办」：一个平台的当天目标。点整行即可勾选/取消。
function GoalItem({ platform, done, onToggle }) {
  return (
    <button
      onClick={onToggle}
      style={{
        width: '100%', display: 'flex', alignItems: 'center', gap: 10,
        padding: '12px 12px', borderRadius: 12, cursor: 'pointer',
        border: `1px solid ${done ? '#bbf7d0' : '#f0dfe7'}`,
        background: done ? '#f2fdf6' : '#fff',
        textAlign: 'left',
      }}
    >
      <span style={{
        width: 22, height: 22, borderRadius: 7, flexShrink: 0,
        border: done ? 'none' : '2px solid #e3cfd9',
        background: done ? '#22c55e' : '#fff',
        color: '#fff', fontSize: 14, fontWeight: 900, lineHeight: '22px', textAlign: 'center',
      }}>{done ? '✓' : ''}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
        <span style={{ width: 7, height: 7, borderRadius: '50%', background: platform.color, flexShrink: 0 }} />
        <span style={{
          fontSize: 14, fontWeight: 700,
          color: done ? '#9ca3af' : '#374151',
          textDecoration: done ? 'line-through' : 'none',
        }}>{platform.label}</span>
      </span>
      <span style={{ marginLeft: 'auto', fontSize: 12, color: done ? '#86efac' : '#9ca3af', flexShrink: 0 }}>
        {platform.target} 元
      </span>
    </button>
  )
}

export default function GoalPage() {
  const navigate = useNavigate()
  const [goals, setGoals] = useState(() => loadGoals())
  const today = todayStr()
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

  // 清单：当月已过的日子，从最新往回排（今天的在最上面）
  const list = monthDates(view.y, view.m).filter((d) => d <= today).reverse()
  const isThisMonth = view.y === Number(today.slice(0, 4)) && view.m === Number(today.slice(5, 7))

  const shiftMonth = (delta) => {
    setView((v) => {
      const m = v.m + delta
      if (m < 1) return { y: v.y - 1, m: 12 }
      if (m > 12) return { y: v.y + 1, m: 1 }
      return { y: v.y, m }
    })
  }

  const weekdayOf = (date) => {
    const [y, m, d] = date.split('-').map(Number)
    return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][new Date(y, m - 1, d).getDay()]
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

        {/* 今天：置顶的大条，一天两条 */}
        {isThisMonth && (
          <div style={{ background: '#fff', borderRadius: 14, padding: 12, boxShadow: '0 1px 3px rgba(0,0,0,0.05)', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 10, paddingLeft: 2 }}>
              <span style={{ fontSize: 14, fontWeight: 800, color: '#1f2937' }}>今天</span>
              <span style={{ fontSize: 11, color: '#9ca3af' }}>{today} {weekdayOf(today)}</span>
            </div>
            {PLATFORMS.map((p) => (
              <div key={p.key} style={{ marginBottom: 8 }}>
                <GoalItem platform={p} done={dayStats(goals, today)[p.key]} onToggle={() => toggle(today, p.key)} />
              </div>
            ))}
          </div>
        )}

        {/* 本月清单 */}
        <div style={{ background: '#fff', borderRadius: 14, padding: 12, boxShadow: '0 1px 3px rgba(0,0,0,0.05)', marginBottom: 12 }}>
          <div style={{ fontSize: 13, fontWeight: 800, color: '#374151', marginBottom: 10, paddingLeft: 2 }}>
            {view.m} 月清单 <span style={{ fontSize: 11, fontWeight: 500, color: '#9ca3af' }}>共 {list.length} 天</span>
          </div>
          {list.length === 0 && (
            <div style={{ textAlign: 'center', padding: '24px 0', fontSize: 12, color: '#cbd5e1' }}>这个月还没有记录</div>
          )}
          {list.map((date) => {
            const s = dayStats(goals, date)
            const isToday = date === today
            return (
              <div key={date} style={{
                display: 'flex', alignItems: 'center', gap: 8,
                padding: '9px 2px', borderTop: '1px solid #f7f1f4',
              }}>
                <span style={{
                  width: 46, flexShrink: 0, fontSize: 12, fontWeight: isToday ? 800 : 600,
                  color: isToday ? DEEP : '#6b7280', fontVariantNumeric: 'tabular-nums',
                }}>{date.slice(5)}</span>
                <span style={{ width: 28, flexShrink: 0, fontSize: 10, color: '#c1c7d0' }}>{weekdayOf(date).replace('周', '')}</span>
                {PLATFORMS.map((p) => (
                  <button
                    key={p.key}
                    onClick={() => toggle(date, p.key)}
                    style={{
                      flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: 5,
                      padding: '6px 8px', borderRadius: 8, cursor: 'pointer',
                      border: `1px solid ${s[p.key] ? '#bbf7d0' : '#f0dfe7'}`,
                      background: s[p.key] ? '#f2fdf6' : '#fff',
                    }}
                  >
                    <span style={{
                      width: 16, height: 16, borderRadius: 5, flexShrink: 0,
                      border: s[p.key] ? 'none' : '1.5px solid #e3cfd9',
                      background: s[p.key] ? '#22c55e' : '#fff',
                      color: '#fff', fontSize: 11, fontWeight: 900, lineHeight: '16px', textAlign: 'center',
                    }}>{s[p.key] ? '✓' : ''}</span>
                    <span style={{ fontSize: 11, color: s[p.key] ? '#9ca3af' : '#6b7280', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {p.label}
                    </span>
                  </button>
                ))}
              </div>
            )
          })}
        </div>

        {/* 汇总：累计目标 vs 累计达成 */}
        <div style={{ background: '#fff', borderRadius: 14, padding: 14, boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginBottom: 12 }}>
            <span style={{ fontSize: 13, fontWeight: 800, color: '#374151' }}>本月累计</span>
            <span style={{ fontSize: 11, color: '#9ca3af' }}>已过 {summary.passedDays} 天 · 每天累加</span>
          </div>
          {PLATFORMS.map((p) => {
            const s = summary[p.key]
            const pct = s.targetAmount ? Math.min(100, (s.doneAmount / s.targetAmount) * 100) : 0
            return (
              <div key={p.key} style={{ marginBottom: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                  <span style={{ width: 8, height: 8, borderRadius: '50%', background: p.color }} />
                  <span style={{ fontSize: 13, fontWeight: 700, color: '#374151' }}>{p.label}</span>
                  <span style={{ fontSize: 11, color: '#9ca3af' }}>{p.target} 元 × {summary.passedDays} 天</span>
                  <span style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 800, color: DEEP }}>
                    ¥{s.doneAmount} <span style={{ color: '#c1c7d0', fontWeight: 500 }}>/ ¥{s.targetAmount}</span>
                  </span>
                </div>
                <div style={{ height: 8, borderRadius: 4, background: '#f3f4f6', overflow: 'hidden' }}>
                  <div style={{ width: `${pct}%`, height: '100%', background: p.color, transition: 'width .3s' }} />
                </div>
                <div style={{ display: 'flex', gap: 10, marginTop: 5, fontSize: 11, color: '#9ca3af' }}>
                  <span>{s.doneDays} / {summary.passedDays} 天已勾选</span>
                  {s.gapAmount > 0
                    ? <span style={{ color: '#e11d48' }}>还差 ¥{s.gapAmount}</span>
                    : <span style={{ color: '#15803d' }}>已跟上目标</span>}
                </div>
              </div>
            )
          })}
          <div style={{ fontSize: 11, color: '#9ca3af', paddingTop: 2, borderTop: '1px solid #f7f1f4' }}>
            两个平台都达标：{summary.bothDone} 天
          </div>
        </div>
      </div>
    </div>
  )
}

const navBtn = {
  width: 32, height: 32, borderRadius: 8, border: '1px solid #f0dfe7',
  background: '#fff', color: DEEP, fontSize: 16, cursor: 'pointer',
}
