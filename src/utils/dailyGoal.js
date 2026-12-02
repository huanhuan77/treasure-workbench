// 每日收入目标：抖音 100 元/天、视频号 20 元/天。
// 规则（用户口径）：金额定死；每月 1 号清零；每天独立结算 ——
// 当天收入 ≥ 当天单日目标即算完成，不累计跨天。
//
// 数据形状（localStorage: daily_goal_v1）：
//   { 'YYYY-MM-DD': { dy: 120, sp: 15, dyDone: true|false|null, spDone: null, updatedAt } }
//   dyDone / spDone 为 null 表示「按金额自动判定」，true/false 表示用户手动勾选覆盖。

export const GOAL_KEY = 'daily_goal_v1'

// 平台配置：key 与数据字段一一对应，target 是单日目标（元）
export const PLATFORMS = [
  { key: 'dy', label: '抖音', target: 100, color: '#2a9d8f' },
  { key: 'sp', label: '视频号', target: 20, color: '#3b7fc4' },
]

export const pad2 = (n) => String(n).padStart(2, '0')

export function ymd(y, m, d) {
  return `${y}-${pad2(m)}-${pad2(d)}`
}

export function todayStr(d = new Date()) {
  return ymd(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

export function loadGoals() {
  try {
    const raw = localStorage.getItem(GOAL_KEY)
    if (raw) {
      const v = JSON.parse(raw)
      if (v && typeof v === 'object' && !Array.isArray(v)) return v
    }
  } catch (e) {}
  return {}
}

export function saveGoals(obj) {
  try { localStorage.setItem(GOAL_KEY, JSON.stringify(obj)) } catch (e) {}
  // 这个 key 不在 store 的 data 里，改完主动让 store 推一次云端（见 store 的 twb-sync-poke 监听）
  try { window.dispatchEvent(new Event('twb-sync-poke')) } catch (e) {}
}

// 某天的收入与达标情况。收入取 Number，空/非法一律当 0。
export function dayStats(goals, date) {
  const rec = (goals && goals[date]) || {}
  const out = { date }
  for (const p of PLATFORMS) {
    const amount = Number(rec[p.key]) || 0
    const manual = rec[p.key + 'Done']
    const autoDone = amount >= p.target
    out[p.key] = amount
    out[p.key + 'Amount'] = amount
    out[p.key + 'Done'] = (typeof manual === 'boolean') ? manual : autoDone
    out[p.key + 'Auto'] = autoDone
    out[p.key + 'Manual'] = (typeof manual === 'boolean') ? manual : null
  }
  out.allDone = PLATFORMS.every((p) => out[p.key + 'Done'])
  return out
}

// 某月全部自然日（含未来日期，页面自己决定要不要标灰）
export function monthDates(year, month) {
  const last = new Date(year, month, 0).getDate()
  const arr = []
  for (let d = 1; d <= last; d++) arr.push(ymd(year, month, d))
  return arr
}

// 月度汇总：只看「已经过去的日子」（含今天），未来日期不参与达标统计
export function monthSummary(goals, year, month, today = todayStr()) {
  const dates = monthDates(year, month).filter((d) => d <= today)
  const res = {}
  for (const p of PLATFORMS) {
    let doneDays = 0
    let amount = 0
    for (const d of dates) {
      const s = dayStats(goals, d)
      if (s[p.key + 'Done']) doneDays += 1
      amount += s[p.key + 'Amount']
    }
    res[p.key] = {
      doneDays,
      passedDays: dates.length,
      amount,
      target: dates.length * p.target,   // 已过天数的累计目标，仅作参考展示
    }
  }
  // 两个平台都完成的天数
  res.bothDone = dates.filter((d) => dayStats(goals, d).allDone).length
  res.passedDays = dates.length
  return res
}
