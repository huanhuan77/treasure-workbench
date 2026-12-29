// 待办 → 今日计划 的单向联动工具。
//
// 今日计划的数据在 localStorage 的 daily_plan_v1（{ 'YYYY-MM-DD': { tasks: [...] } }），
// 待办在 store.todos，两者本来互不相干。这里只做一件事：把一条待办写进「今天」的计划，
// 不改待办本身（待办勾完成 / 加计划是两件事）。
//
// 防重复：写进去的任务用稳定 id `todo-link:<待办id>`，并带 fromTodoId 字段。
//  · 同一条待办重复点 → 命中同一个 id，不会加两条；
//  · 多端各自从同一条待办添加 → 云同步按 id 合并成一条，不会跨设备重复。
// 写入后广播 dailyPlanUpdated，今日计划卡 / 每日计划页会立刻刷新。

import { markLocalDirty, pokeSync } from './sync'

const DAY_KEY = 'daily_plan_v1'
const pad = (n) => String(n).padStart(2, '0')
export const fmtDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export const todayKey = () => fmtDay(new Date())

const linkedId = (todoId) => `todo-link:${todoId}`

export function readTasks(date = todayKey()) {
  try {
    const raw = localStorage.getItem(DAY_KEY)
    const parsed = raw ? JSON.parse(raw) : {}
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return []
    const tasks = parsed[date]?.tasks
    return Array.isArray(tasks) ? tasks.filter((t) => t && typeof t === 'object') : []
  } catch {
    return []
  }
}

function writeTasks(date, tasks) {
  try {
    const raw = localStorage.getItem(DAY_KEY)
    const all = raw ? JSON.parse(raw) : {}
    localStorage.setItem(DAY_KEY, JSON.stringify({
      ...(all && typeof all === 'object' && !Array.isArray(all) ? all : {}),
      [date]: { tasks },
    }))
    markLocalDirty()
    pokeSync()
  } catch {
    return false
  }
  try { window.dispatchEvent(new Event('dailyPlanUpdated')) } catch { /* 忽略 */ }
  return true
}

// 这条待办今天是否已加进计划
export function isLinked(todoId, date = todayKey()) {
  if (!todoId) return false
  return readTasks(date).some((t) => t.id === linkedId(todoId) || t.fromTodoId === todoId)
}

// 添加 / 移除。返回 'added' | 'removed' | 'error'
export function toggleTodoInToday(todo) {
  const id = todo && todo.id
  const rawTitle = todo && todo.title
  const title = (typeof rawTitle === 'string' || typeof rawTitle === 'number') ? String(rawTitle).trim() : ''
  if (!id || !title) return 'error'

  const date = todayKey()
  // 以本地最新数据为基准：卡片里的旧视图可能比 localStorage 落后（刚同步回来），
  // 直接写旧数组会把别处刚加的任务抹掉。
  const fresh = readTasks(date)
  const exist = fresh.find((t) => t.id === linkedId(id) || t.fromTodoId === id)
  const next = exist
    ? fresh.filter((t) => t !== exist)
    : [...fresh, {
        id: linkedId(id),
        title,
        done: false,
        fromTodoId: id,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      }]

  return writeTasks(date, next) ? (exist ? 'removed' : 'added') : 'error'
}

// 勾完成计划任务时，把对应的待办也勾完成（反向联动）。
// 只在「勾成 done」时触发、且任务带 fromTodoId；取消勾选不反向改待办，
// 避免把用户在待办页单独勾好的待办又取消掉。
export function syncTodoOnDone(task, updateTodo) {
  if (task && task.done && task.fromTodoId && typeof updateTodo === 'function') {
    updateTodo(task.fromTodoId, { done: true })
  }
}
