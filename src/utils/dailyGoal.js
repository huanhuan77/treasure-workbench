// 每日目标清单：抖音 100 元/天、视频号 20 元/天。
// 规则（用户口径）：金额定死；每月 1 号清零；每天独立结算。
// 用法：像 todolist 一样，一天两条 —— 抖音一条、视频号一条，赚够目标就勾上。
//
// 数据形状（localStorage: daily_goal_v1）：
//   { 'YYYY-MM-DD': { dy: true, sp: false, updatedAt } }
//   dy / sp 就是「今天这个平台达标了吗」的勾选状态。

export const GOAL_KEY = 'daily_goal_v1'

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

// 某天的勾选情况
export function dayStats(goals, date) {
  const rec = (goals && goals[date]) || {}
  const out = { date }
  for (const p of PLATFORMS) out[p.key] = rec[p.key] === true
  out.allDone = PLATFORMS.every((p) => out[p.key])
  out.anyDone = PLATFORMS.some((p) => out[p.key])
  return out
}

export function monthDates(year, month) {
  const last = new Date(year, month, 0).getDate()
  const arr = []
  for (let d = 1; d <= last; d++) arr.push(ymd(year, month, d))
  return arr
}

// 月度汇总：只统计已经过去的日子（含今天），未来日期不参与
export function monthSummary(goals, year, month, today = todayStr()) {
  const dates = monthDates(year, month).filter((d) => d <= today)
  const res = { passedDays: dates.length }
  for (const p of PLATFORMS) {
    const doneDays = dates.filter((d) => dayStats(goals, d)[p.key]).length
    // 累计口径：过了 N 天，累计应达成 N × 单日目标；勾了 M 天，累计已达成 M × 单日目标
    res[p.key] = {
      doneDays,
      targetAmount: dates.length * p.target,
      doneAmount: doneDays * p.target,
      gapAmount: Math.max(0, (dates.length - doneDays) * p.target),
    }
  }
  res.bothDone = dates.filter((d) => dayStats(goals, d).allDone).length
  return res
}
