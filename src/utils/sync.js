// 双向同步引擎：基于 GitHub Gist 的 read-merge-write 同步
// 核心：记录级合并（LWW：最后修改胜出）+ 软删除(tombstone)传播
// 数据结构：Gist 文件 = { data: { [key]: value }, meta: { [moduleKey]: { [id]: deletedAt } }, syncedAt }

// 参与同步的数据键（与 BackupPage 一致）
export const SYNC_KEYS = [
  'blogger_workbench_data_v1',
  'blogger_investments_v1',
  'daily_plan_v1',
  'brand_contacts_v1',
  'reading_growth_v1',
]

import { dedupeCopies } from './dedupe'
import { readGistText, buildFilesPayload, hasBackupFiles, LEGACY_FILENAME } from './gistChunks'

export const GIST_ID_KEY = 'backup_gist_id'
export const LAST_SYNC_KEY = 'backup_last_sync_at'
// 上次成功同步后记住的云端版本号，加上「本机有没有没传上去的改动」标记：
// 两者都满足「云端没变 + 本机没改」时，打开页面就不用再下载分片、不用再上传。
const SYNC_STATE_KEY = 'backup_sync_state'
const LOCAL_DIRTY_KEY = 'backup_local_dirty'
const TOMBSTONE_KEY = 'blogger_sync_meta_v1'
const WORD_TIME_KEY = 'blogger_sync_word_times_v1'
const GIST_FILENAME = 'treasure-workbench-backup.json'

// ── 时间工具 ──────────────────────────────────────────────
// 记录时间戳：优先 updatedAt，兜底 createdAt；都没有返回 0
function getTime(obj) {
  if (!obj || typeof obj !== 'object') return 0
  return Number(obj.updatedAt) || Number(obj.createdAt) || 0
}

// ── 本地读写 ──────────────────────────────────────────────
function getAllLocal() {
  const out = {}
  for (const key of SYNC_KEYS) {
    try {
      const raw = localStorage.getItem(key)
      if (raw) out[key] = JSON.parse(raw)
    } catch (e) {}
  }
  return out
}

export function getLocalMeta() {
  try {
    const raw = localStorage.getItem(TOMBSTONE_KEY)
    if (raw) return JSON.parse(raw) || {}
  } catch (e) {}
  return {}
}

// 深度比较（忽略键顺序）：判断合并结果和云端是否真的不同，
// 决定要不要再把整包传回云端。用 JSON.stringify 直接比会因键序不同误判。
function deepEqual(a, b) {
  if (a === b) return true
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
    // 数字/字符串等原始值走到这里就是不等（NaN 也按不等处理，够用）
    return false
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false
  const ka = Object.keys(a)
  const kb = Object.keys(b)
  if (ka.length !== kb.length) return false
  for (const k of ka) {
    if (!Object.prototype.hasOwnProperty.call(b, k)) return false
    if (!deepEqual(a[k], b[k])) return false
  }
  return true
}

function readSyncState() {
  try {
    const raw = localStorage.getItem(SYNC_STATE_KEY)
    return raw ? JSON.parse(raw) : null
  } catch (e) { return null }
}

function writeSyncState(state) {
  try { localStorage.setItem(SYNC_STATE_KEY, JSON.stringify(state)) } catch (e) {}
}

// 本机有「还没传上云端」的改动
export function isLocalDirty() {
  try { return localStorage.getItem(LOCAL_DIRTY_KEY) === '1' } catch (e) { return true }
}

// 用户改了数据就打脏标记；同步成功（或确认云端已一致）后清掉
export function markLocalDirty() {
  try { localStorage.setItem(LOCAL_DIRTY_KEY, '1') } catch (e) {}
}

// 独立 localStorage 模块（每日计划等）改完后主动通知 store 的自动同步监听器，
// 否则只标脏不触发上传，另一台设备只能等手动点「同步」才拿得到。
export function pokeSync() {
  try { window.dispatchEvent(new Event('twb-sync-poke')) } catch (e) {}
}

export function clearLocalDirty() {
  try { localStorage.removeItem(LOCAL_DIRTY_KEY) } catch (e) {}
}

// 删除时记录 tombstone（由 store 的删除操作调用）
export function recordDelete(moduleKey, id) {
  markLocalDirty()
  if (!moduleKey || !id) return
  const meta = getLocalMeta()
  meta[moduleKey] = meta[moduleKey] || {}
  meta[moduleKey][id] = Date.now()
  try { localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(meta)) } catch (e) {}
}

// 重新添加/恢复时清除 tombstone（防止"删了又加"被同步吞掉）
export function clearDelete(moduleKey, id) {
  if (!moduleKey || !id) return
  const meta = getLocalMeta()
  if (meta[moduleKey] && meta[moduleKey][id]) {
    delete meta[moduleKey][id]
    if (!Object.keys(meta[moduleKey]).length) delete meta[moduleKey]
    try { localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(meta)) } catch (e) {}
  }
}

export function clearLocalMeta() {
  try { localStorage.removeItem(TOMBSTONE_KEY) } catch (e) {}
}

// 敏感词添加时间记录（区分"老词该删"与"删除后重新添加"）
export function setWordTime(word, t) {
  if (!word) return
  try {
    const wt = JSON.parse(localStorage.getItem(WORD_TIME_KEY) || '{}')
    wt[word] = t
    localStorage.setItem(WORD_TIME_KEY, JSON.stringify(wt))
  } catch (e) {}
}

function getWordTimes() {
  try {
    return JSON.parse(localStorage.getItem(WORD_TIME_KEY) || '{}') || {}
  } catch (e) { return {} }
}


// 取备份文件全文：分段文件走 readGistText，旧单文件兼容 truncated→raw_url
async function gistFileText(token, gist) {
  return readGistText(token, gist)
}

// ── Gist 读写 ─────────────────────────────────────────────
async function fetchGist(token, gistId) {
  if (!gistId) return null
  const res = await fetch(`https://api.github.com/gists/${gistId}`, {
    headers: { 'Authorization': `Bearer ${token}` },
  })
  if (res.status === 404) return null
  if (res.status === 401) throw new Error('Token 无效或已过期')
  if (res.status === 403) throw new Error('GitHub API 请求次数超限，请稍后再试')
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  return res.json()
}

// 按 token 在 Gist 列表中查找本项目备份（用于第二台手机首次打通）
async function findBackupGist(token) {
  try {
    let page = 1
    while (page <= 5) {
      const res = await fetch(`https://api.github.com/gists?per_page=100&page=${page}`, {
        headers: { 'Authorization': `Bearer ${token}` },
      })
      if (!res.ok) return null
      const gists = await res.json()
      if (!Array.isArray(gists) || gists.length === 0) return null
      const found = gists.find((g) => hasBackupFiles(g.files))
      if (found) return found
      page++
    }
  } catch (e) {}
  return null
}

async function saveGist(token, gistId, payload, existingFiles) {
  const url = gistId
    ? `https://api.github.com/gists/${gistId}`
    : 'https://api.github.com/gists'
  const method = gistId ? 'PATCH' : 'POST'
  // 超过 700KB 就切成多个小文件（Gist 单文件超 1MB 时 API 会截断 content，
  // 手机端就会「下载失败」）。existingFiles 用于把上一次留下的多余分段删掉。
  let known = existingFiles
  if (gistId && !known) {
    const cur = await fetchGist(token, gistId)
    known = cur ? cur.files : null
  }
  const filesPayload = await buildFilesPayload(JSON.stringify(payload), known)
  const body = gistId ? {
    files: filesPayload,
  } : {
    description: '博主工作台数据备份',
    public: false,
    files: filesPayload,
  }
  const res = await fetch(url, {
    method,
    headers: { 'Authorization': `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.status === 404) {
    throw new Error('GitHub 返回 404：Gist 不存在或已被删；也可能是当前 Token 没有 gist 权限（请用 classic token 并勾选 gist，勾 repo 无效）')
  }
  if (!res.ok) throw new Error(`HTTP ${res.status}`)
  const result = await res.json()
  return { id: result.id, updatedAt: result.updated_at || '' }
}

// ── 合并核心 ──────────────────────────────────────────────
// 数组按 id 合并（LWW），并应用 tombstone（删除 vs 修改：修改晚于删除则保留）
// 无 id 记录：按内容生成稳定 key，避免同步时被丢弃
function stableKey(item) {
  const sig = JSON.stringify(item)
  let h = 5381
  for (let i = 0; i < sig.length; i++) h = ((h << 5) + h + sig.charCodeAt(i)) | 0
  return 's:' + Math.abs(h).toString(36) + '_' + sig.length
}

function mergeArrayById(localArr, remoteArr, tombstones = {}) {
  const map = new Map()
  const push = (item) => {
    if (!item || typeof item !== 'object') return
    const id = item.id || stableKey(item)
    const t = getTime(item)
    const ex = map.get(id)
    // 时间相同（老数据都没 updatedAt）时，后并入的云端版本胜出：避免一端的改动被本地同时间旧记录压住、同步传不过去。
    if (!ex || t >= ex.time) map.set(id, { item, time: t })
  }
  ;(localArr || []).forEach(push)
  ;(remoteArr || []).forEach(push)
  for (const [id, delTime] of Object.entries(tombstones)) {
    const ex = map.get(id)
    if (!ex) continue            // 两侧都无此记录 → tombstone 冗余，清理阶段处理
    if (ex.time <= delTime) map.delete(id)  // 记录未被改新 → 执行删除
    // 修改晚于删除 → 保留记录，tombstone 在 cleanup 阶段失效
  }
  return Array.from(map.values()).map((e) => e.item)
}

// 敏感词数组合并：
//  本地词 → 看添加时间：老词被 tombstone 删除传播；删除后重新添加的（时间晚于删除）保留
//  云端词 → tombstone 若为"本端最近同步之后的新删除"则阻止复活，否则信任对端数据直通
function mergeWords(localArr, remoteArr, tombstones = {}, wordTimes = {}, lastSync = 0) {
  const out = []
  const seen = new Set()
  for (const w of localArr || []) {
    if (typeof w !== 'string' || seen.has(w)) continue
    seen.add(w)
    const delTime = tombstones[w]
    if (delTime) {
      const addedAt = wordTimes[w] || 0
      if (addedAt > delTime) out.push(w)   // 删除后重新添加 → 保留
      continue                              // 老词 → 删除传播
    }
    out.push(w)
  }
  for (const w of remoteArr || []) {
    if (typeof w !== 'string' || seen.has(w)) continue
    seen.add(w)
    const delTime = tombstones[w]
    if (delTime && delTime > lastSync) continue  // 本端最近同步之后发起的删除 → 不复活
    out.push(w)
  }
  return out
}

// 话题单独裁决：话题有自己的时间戳 topicsUpdatedAt，不跟产品整体走。
// 为什么要单独判：产品/文案整体按 updatedAt 取「最后修改胜出」，
// 于是另一台设备只是改了个别的字段（已出单/用过），也会把话题整个盖回旧值
// —— 用户反馈「改了话题保存后没变，同步后还是旧话题」。
// 两边都没有 topicsUpdatedAt 的老数据 → 返回 undefined，维持原来的 LWW 行为。
function pickTopicSide(a, b) {
  if (!a || !b) return undefined
  const at = Number(a.topicsUpdatedAt) || 0
  const bt = Number(b.topicsUpdatedAt) || 0
  if (at && bt) return at >= bt ? a : b
  if (at) return a
  if (bt) return b
  return undefined
}

// 产品数组合并：按 id LWW，同时嵌套合并每项的 copies 数组
export function mergeProducts(localArr, remoteArr, tombstones = {}) {
  const lp = localArr || []
  const rp = remoteArr || []
  const map = new Map()
  const push = (p) => {
    if (!p || !p.id) return
    const t = getTime(p)
    const ex = map.get(p.id)
    if (!ex || t >= ex.time) map.set(p.id, { item: p, time: t })
  }
  lp.forEach(push)
  rp.forEach(push)
  for (const [id, delTime] of Object.entries(tombstones)) {
    const ex = map.get(id)
    if (ex && ex.time <= delTime) map.delete(id)
  }
  const result = []
  for (const e of map.values()) {
    const p = e.item
    const lv = lp.find((x) => x && x.id === p.id)
    const rv = rp.find((x) => x && x.id === p.id)
    let copies
    if (lv && rv) {
      copies = mergeArrayById(lv.copies || [], rv.copies || [], tombstones)
    } else {
      copies = (lv ? lv.copies : rv ? rv.copies : []) || []
    }
    // 合并按 id 取并集：一端删掉的重复条目仍会被另一端"复活"。
    // 这里在合并结果上按内容去重，使推送到云端的数据也是干净的（清理历史副本）。
    try { copies = dedupeCopies(copies) } catch (e) {}
    const out = { ...p, copies }
    // ① 产品级话题池：按 topicsUpdatedAt 裁决，不受产品其它字段的改动影响
    const pt = pickTopicSide(lv, rv)
    if (pt) {
      out.topics = pt.topics
      if (pt.topicsUpdatedAt) out.topicsUpdatedAt = pt.topicsUpdatedAt
    }
    // ② 每条文案的话题：同样按 topicsUpdatedAt 裁决
    if (lv && rv) {
      const lvMap = new Map((lv.copies || []).map((c) => [c.id, c]))
      const rvMap = new Map((rv.copies || []).map((c) => [c.id, c]))
      out.copies = copies.map((c) => {
        const l = lvMap.get(c.id)
        const r = rvMap.get(c.id)
        const ct = pickTopicSide(l, r)
        if (!ct || !Array.isArray(ct.topics)) return c
        if (JSON.stringify(c.topics) === JSON.stringify(ct.topics)) return c
        return { ...c, topics: ct.topics, topicsUpdatedAt: ct.topicsUpdatedAt || c.topicsUpdatedAt }
      })
    }
    result.push(out)
  }
  return result
}

// 样品合并：整体按 id LWW，但「归属账号」单独按 accountsUpdatedAt 裁决。
// 原因：另一台设备的自动统计重算会给旧快照刷上更新的 updatedAt，
// 整条 LWW 会把刚改好的归属账号还原；accountsUpdatedAt 只在账号真的改动时写。
export function mergeSamples(localArr, remoteArr, tombstones = {}) {
  const merged = mergeArrayById(localArr, remoteArr, tombstones)
  const lm = new Map((localArr || []).filter((x) => x && x.id).map((x) => [x.id, x]))
  const rm = new Map((remoteArr || []).filter((x) => x && x.id).map((x) => [x.id, x]))
  return merged.map((s) => {
    if (!s || !s.id) return s
    const l = lm.get(s.id)
    const r = rm.get(s.id)
    if (!l || !r) return s
    const at = Number(l.accountsUpdatedAt) || 0
    const bt = Number(r.accountsUpdatedAt) || 0
    if (!at && !bt) return s
    const pick = bt > at ? r : l
    const accs = Array.isArray(pick.accounts) ? pick.accounts : (pick.account ? [pick.account] : [])
    if (!accs.length) return s
    return { ...s, accounts: [...accs], account: accs[0] || '', accountsUpdatedAt: Math.max(at, bt) }
  })
}

// 对象：逐键合并（值递归）；两侧对象带时间戳 → LWW；数组 → mergeArrayById
function mergeObject(localObj, remoteObj, tombstones = {}) {
  if (!localObj || typeof localObj !== 'object') return remoteObj == null ? localObj : remoteObj
  if (!remoteObj || typeof remoteObj !== 'object') return localObj
  const result = { ...localObj }
  for (const key of Object.keys(remoteObj)) {
    if (key === 'id') continue
    const lv = localObj[key]
    const rv = remoteObj[key]
    if (Array.isArray(lv) || Array.isArray(rv)) {
      result[key] = mergeArrayById(Array.isArray(lv) ? lv : [], Array.isArray(rv) ? rv : [], tombstones)
    } else if (lv && rv && typeof lv === 'object' && typeof rv === 'object') {
      const lt = getTime(lv), rt = getTime(rv)
      if (lt || rt) {
        result[key] = rt > lt ? rv : lv
      } else {
        result[key] = mergeObject(lv, rv, tombstones)
      }
    } else {
      // 标量：remote 覆盖（云端视为合并结果）
      result[key] = (rv !== undefined && rv !== null) ? rv : lv
    }
  }
  return result
}

// savingsData 特殊合并：monthlyGoal 跟随整体时间戳新侧；records 逐月 LWW；investments 按 id
function mergeSavings(local, remote, tombstones = {}) {
  const l = local || {}
  const r = remote || {}
  const base = getTime(l) >= getTime(r) ? l : r
  return {
    monthlyGoal: base.monthlyGoal != null ? base.monthlyGoal : (l.monthlyGoal ?? 6000),
    records: mergeObject(l.records || {}, r.records || {}, tombstones),
    investments: mergeArrayById(l.investments || [], r.investments || [], tombstones),
    // 只取两端里较新的那个时间戳，**不要兜底 Date.now()**：
    // 那样每合并一次就盖一个新时间戳，合并结果永远「比云端新」，
    // 打开页面就会无谓地上传一遍（也正是「每次打开都在同步」的来源之一）。
    updatedAt: Math.max(getTime(l), getTime(r)),
  }
}

// 日历/每日计划：{ date: value } 键级合并；支持 date 级删除（tombstone 的日期格式 key）
// 与 tasks 级 tombstone 共存：日期格式 key → 删除当天记录；其他 → tasks 数组按 id
const IS_DATE_KEY = /^\d{4}-\d{2}-\d{2}$/
function mergeByDate(local, remote, tombstones = {}, tasksField) {
  if (!local || typeof local !== 'object') return remote
  if (!remote || typeof remote !== 'object') return local
  const result = { ...local }
  for (const [date, rv] of Object.entries(remote)) {
    const lv = local[date]
    if (lv === undefined) {
      result[date] = rv
    } else if (tasksField && rv && lv && typeof rv === 'object' && typeof lv === 'object') {
      result[date] = {
        ...lv,
        ...rv,
        tasks: mergeArrayById(lv.tasks || [], rv.tasks || [], tombstones),
      }
    } else if (rv && lv && typeof rv === 'object' && typeof lv === 'object') {
      result[date] = { ...lv, ...rv }
    } else {
      result[date] = rv
    }
  }
  // 应用 date 级 tombstone（删除某天的记录）
  for (const [id, delTime] of Object.entries(tombstones)) {
    if (!IS_DATE_KEY.test(id)) continue
    const lv = result[id]
    if (lv === undefined) continue
    // 记录在删除之后又被修改 → 保留
    if (lv && typeof lv === 'object' && getTime(lv) > delTime) continue
    delete result[id]
  }
  return result
}

// 每日计划：先按日期合并，再对「任务」做一次兜底——
// 老任务的 done 没有时间戳，mergeArrayById 在同时间时会选云端那份，
// 导致「本机刚勾上的」被云端的旧 done=false 覆盖（用户反馈「勾选过了怎么又被清理掉」）。
// 所以同 id 的任务若一边勾了、一边没勾、且时间戳相同 → 一律以「已勾」为准。
function mergeDailyPlan(local, remote, tombstones = {}) {
  const base = mergeByDate(local, remote, tombstones, 'tasks')
  if (!base || typeof base !== 'object') return base
  for (const date of Object.keys(base)) {
    const lv = (local && local[date] && local[date].tasks) || []
    const rv = (remote && remote[date] && remote[date].tasks) || []
    const best = new Map()
    for (const t of [...lv, ...rv]) {
      if (!t || !t.id) continue
      const prev = best.get(t.id)
      if (!prev) { best.set(t.id, t); continue }
      const nt = getTime(t)
      const pt = getTime(prev)
      if (nt > pt) { best.set(t.id, t); continue }
      if (nt === pt && t.done && !prev.done) best.set(t.id, t)
    }
    const cur = base[date] && base[date].tasks
    if (Array.isArray(cur)) {
      base[date] = { ...base[date], tasks: cur.map((x) => (x && best.get(x.id)) || x) }
    }
  }
  return base
}

// 各模块合并入口
function mergeModule(key, localVal, remoteVal, tombstones, wordTimes, lastSync) {
  if (localVal == null) return remoteVal == null ? null : remoteVal
  if (remoteVal == null) return localVal
  const t = (tombstones && tombstones[key]) || {}
  switch (key) {
    case 'blogger_workbench_data_v1': {
      const merged = {
        products: mergeProducts(localVal.products, remoteVal.products, t),
        samples: mergeSamples(localVal.samples, remoteVal.samples, t),
        orders: mergeArrayById(localVal.orders, remoteVal.orders, t),
        transactions: mergeArrayById(localVal.transactions, remoteVal.transactions, t),
        savingsData: mergeSavings(localVal.savingsData, remoteVal.savingsData, t),
        sensitiveWords: mergeWords(localVal.sensitiveWords, remoteVal.sensitiveWords, t, wordTimes, lastSync),
        todos: mergeArrayById(localVal.todos, remoteVal.todos, t),
        // ⚠️ 这两项以前漏了：合并结果里没有它们，写回 gist 时整个字段就被抹掉，
        // 于是「手机记了发布记录 → PC 点同步也看不到」（用户反馈「我点了同步啊」）。
        // 而且每次同步还会把云端备份里的这两项删掉，属于静默数据丢失。
        publishRecords: mergeArrayById(localVal.publishRecords, remoteVal.publishRecords, t),
        dramas: mergeArrayById(localVal.dramas, remoteVal.dramas, t),
        adQueue: mergeArrayById(localVal.adQueue, remoteVal.adQueue, t),
        publishPlans: mergeArrayById(localVal.publishPlans, remoteVal.publishPlans, t),
      }
      // 兜底：本次没显式处理的字段（以后新增的）也一并保留，
      // 原则是「远端有就用远端，否则用本地」—— 绝不再静默丢弃任何字段。
      const extraKeys = new Set([...Object.keys(localVal || {}), ...Object.keys(remoteVal || {})])
      for (const k of extraKeys) {
        if (k in merged) continue
        merged[k] = (remoteVal && remoteVal[k] !== undefined) ? remoteVal[k] : localVal[k]
      }
      return merged
    }
    case 'blogger_investments_v1':
      return mergeArrayById(localVal, remoteVal, t)
    case 'blogger_calendar_v1':
      return mergeByDate(localVal, remoteVal, t, null)
    case 'daily_plan_v1':
      return mergeDailyPlan(localVal, remoteVal, t)
    case 'brand_contacts_v1':
      return mergeArrayById(localVal, remoteVal, t)
    case 'reading_growth_v1':
      return {
        books: mergeArrayById(localVal.books, remoteVal.books, t),
        shows: mergeArrayById(localVal.shows, remoteVal.shows, t),
      }
    default:
      return remoteVal
  }
}

// tombstone 合并（只取时间新者，不做清理）
function mergeMetaRaw(localMeta, remoteMeta) {
  const local = localMeta || {}
  const remote = remoteMeta || {}
  const result = {}
  const modules = new Set([...Object.keys(local), ...Object.keys(remote)])
  for (const m of modules) {
    const lt = local[m] || {}
    const rt = remote[m] || {}
    const tomb = {}
    const ids = new Set([...Object.keys(lt), ...Object.keys(rt)])
    for (const id of ids) tomb[id] = Math.max(lt[id] || 0, rt[id] || 0)
    if (Object.keys(tomb).length) result[m] = tomb
  }
  return result
}

// tombstone 清理：记录仍在数据中（修改胜出）或超过 90 天 → 移除
function cleanupTombstones(meta, mergedData) {
  const ninetyDays = 90 * 24 * 3600 * 1000
  const result = {}
  for (const [m, tomb] of Object.entries(meta || {})) {
    const modData = mergedData[m]
    const kept = {}
    for (const [id, delTime] of Object.entries(tomb)) {
      if (findRecord(modData, id)) continue       // 记录还活着 → tombstone 失效
      if (Date.now() - delTime > ninetyDays) continue  // 超过 90 天 → 清理
      kept[id] = delTime
    }
    if (Object.keys(kept).length) result[m] = kept
  }
  return result
}

// 在模块数据中递归查找 id 是否存活
function findRecord(modData, id) {
  if (!modData) return false
  if (Array.isArray(modData)) {
    return modData.some((item) => item && (item.id === id || findRecord(item, id)))
  }
  if (typeof modData === 'object') {
    return Object.values(modData).some((v) => findRecord(v, id))
  }
  return false
}

// ── 同步主流程 ────────────────────────────────────────────
// 返回 { merged, meta, gistId, hasChanges }
// 只读云端备份（不改任何东西），用于「同步诊断」面板：
// 返回 { data, meta, gistId, updatedAt }；云端还没有备份时 data 为 null。
export async function readRemoteBackup(token, gistId) {
  if (!token) throw new Error('未配置 Token')
  let id = gistId || localStorage.getItem(GIST_ID_KEY) || null
  if (!id) {
    const existing = await findBackupGist(token)
    if (existing) id = existing.id
  }
  if (!id) return { data: null, meta: null, gistId: null, updatedAt: null }
  const gist = await fetchGist(token, id)
  if (!gist) return { data: null, meta: null, gistId: id, updatedAt: null }
  const content = await gistFileText(token, gist)
  if (!content) return { data: null, meta: null, gistId: id, updatedAt: gist.updated_at || null }
  try {
    const parsed = JSON.parse(content)
    const isNew = parsed && parsed.data && parsed.meta
    return {
      data: isNew ? parsed.data : parsed,
      meta: isNew ? parsed.meta : {},
      gistId: id,
      updatedAt: parsed?.syncedAt || gist.updated_at || null,
    }
  } catch (e) {
    return { data: null, meta: null, gistId: id, updatedAt: gist.updated_at || null }
  }
}

export async function syncAll(token, gistId, { forcePush = false } = {}) {
  if (!token) throw new Error('未配置 Token')
  // 1. 拉取云端
  let remoteData = null
  let remoteMeta = null
  let resolvedGistId = gistId || null
  let remoteFiles = null   // 云端现有文件清单，写回时要据此删掉多余分段
  let remoteUpdatedAt = '' // 云端版本标识，用来判断「有没有新内容」
  // 无本地 gistId 时（第二台手机首次使用）：按 token 查找云端已有备份
  if (!resolvedGistId) {
    const existing = await findBackupGist(token)
    if (existing) {
      resolvedGistId = existing.id
      localStorage.setItem(GIST_ID_KEY, existing.id)
    }
  }
  if (!forcePush && resolvedGistId) {
    let gist = await fetchGist(token, resolvedGistId)
    // 缓存的 gistId 已失效（Gist 被删 / 换了 Token / 换了账号 → GET 返回 404）。
    // 不清掉它的话，后面 saveGist 会拿旧 id PATCH、同样 404，界面表现就是「同步失败: HTTP 404」。
    // 这里改成：丢掉旧 id → 按 Token 重新查找一遍 → 还是找不到就 null（saveGist 会新建）。
    if (!gist) {
      localStorage.removeItem(GIST_ID_KEY)
      resolvedGistId = null
      const existing = await findBackupGist(token)
      if (existing) {
        resolvedGistId = existing.id
        localStorage.setItem(GIST_ID_KEY, existing.id)
        gist = await fetchGist(token, resolvedGistId)
      }
    }
    // 快速跳过：云端自上次同步后没动过（updated_at 未变），本机也没有待上传的改动。
    // 没有 dirty 标记就说明本机数据自上次成功同步后没被改过，此时无需下载分片、无需上传。
    if (gist && gist.updated_at) {
      const saved = readSyncState()
      if (saved && saved.remote === gist.updated_at && !isLocalDirty()) {
        return {
          merged: getAllLocal(),
          meta: getLocalMeta(),
          gistId: resolvedGistId,
          hasChanges: false,
          pushed: false,
          skipped: true,
        }
      }
    }
    if (gist) remoteFiles = gist.files || null
    if (gist) remoteUpdatedAt = gist.updated_at || ''
    const remoteText = gist ? await gistFileText(token, gist) : null
    if (gist) {
      // 云端明明有这份备份却读不出来时**必须报错**，绝不能当成「云端没有数据」往下走：
      // 那样会拿本机（可能已被清空/半残的）数据把云端覆盖掉。
      if (!remoteText) throw new Error('云端备份读取失败（拿不到文件内容），请稍后重试')
      let parsed = null
      try { parsed = JSON.parse(remoteText) } catch (e) { parsed = null }
      if (!parsed) throw new Error('云端备份解析失败（文件可能被截断），请稍后重试或从电脑端重新上传一次')
      if (parsed.data && parsed.meta) {
        remoteData = parsed.data
        remoteMeta = parsed.meta
      } else {
        remoteData = parsed   // 兼容旧格式（直接是各键值）
        remoteMeta = {}
      }
    }
  }

  const localData = getAllLocal()
  const localMeta = getLocalMeta()
  const wordTimes = getWordTimes()

  let merged = {}
  let mergedMeta = {}
  let hasChanges = false

  if (remoteData) {
    // 2. read-merge-write
    // tombstone 语义：
    //  - 记录删除 vs 修改 → mergeArrayById/mergeProducts 内"修改晚于删除则保留"
    //  - 敏感词删除 vs 重新添加 → wordTimes（本端）+ lastSync 区分新旧 tombstone
    let lastSync = 0
    try { const t = new Date(localStorage.getItem(LAST_SYNC_KEY)); if (!isNaN(t.getTime())) lastSync = t.getTime() } catch (e) {}
    mergedMeta = mergeMetaRaw(localMeta, remoteMeta)
    for (const key of SYNC_KEYS) {
      merged[key] = mergeModule(key, localData[key], remoteData[key], mergedMeta, wordTimes, lastSync)
    }
    mergedMeta = cleanupTombstones(mergedMeta, merged)
    // 敏感词 tombstone 清理：合并结果里存在该词（重新添加）→ tombstone 失效
    const words = merged['blogger_workbench_data_v1']?.sensitiveWords
    if (Array.isArray(words)) {
      const mainTomb = mergedMeta['blogger_workbench_data_v1']
      if (mainTomb) {
        for (const w of words) { if (mainTomb[w]) delete mainTomb[w] }
        if (!Object.keys(mainTomb).length) delete mergedMeta['blogger_workbench_data_v1']
      }
      // wordTimes 只保留合并结果中仍存在的词（被删除传播的词清掉记录）
      const kept = new Set(words)
      let wtChanged = false
      for (const w of Object.keys(wordTimes)) {
        if (!kept.has(w)) { delete wordTimes[w]; wtChanged = true }
      }
      if (wtChanged) {
        try { localStorage.setItem(WORD_TIME_KEY, JSON.stringify(wordTimes)) } catch (e) {}
      }
    }
    hasChanges = JSON.stringify(merged) !== JSON.stringify(localData) ||
                 JSON.stringify(mergedMeta) !== JSON.stringify(localMeta)
  } else {
    // 云端不存在：直接推送本地（首次同步）
    merged = localData
    mergedMeta = localMeta
    hasChanges = true
  }

  // 3. 写本地（主数据由 store 的 applySyncResult 负责，这里只写其他键 + meta）
  writeLocalOthers(merged, mergedMeta)
  // 4. 推送云端：只在合并结果和云端内容真的不一样时才传。
  // 以前是每次都整包上传（压完还有一两百 KB），打开页面干等好几秒，其实什么都没改。
  const needPush = forcePush || !remoteData || !deepEqual(merged, remoteData)
  if (!needPush) {
    localStorage.setItem(LAST_SYNC_KEY, new Date().toISOString())
    writeSyncState({ remote: remoteUpdatedAt || '', at: Date.now() })
    // 合并结果和云端一致 → 本机也没有需要上传的东西
    clearLocalDirty()
    return {
      merged, meta: mergedMeta, gistId: resolvedGistId,
      hasChanges, pushed: false,
      skipped: !hasChanges,
    }
  }

  const payload = { data: merged, meta: mergedMeta, syncedAt: new Date().toISOString() }
  const saved = await saveGist(token, resolvedGistId, payload, remoteFiles)
  const savedId = saved && saved.id
  if (savedId) {
    localStorage.setItem(GIST_ID_KEY, savedId)
    localStorage.setItem(LAST_SYNC_KEY, new Date().toISOString())
    // 记下这次上传对应的云端版本号：下次打开如果云端还停在这版、本机也没改，就可以直接跳过
    writeSyncState({ remote: (saved && saved.updatedAt) || '', at: Date.now() })
    clearLocalDirty()
  }

  return { merged, meta: mergedMeta, gistId: savedId || resolvedGistId, hasChanges, pushed: !!savedId }
}

// 写非主数据键（主数据由 store state 管理）
function writeLocalOthers(merged, mergedMeta) {
  for (const key of SYNC_KEYS) {
    if (key === 'blogger_workbench_data_v1') continue
    if (merged[key] !== undefined) {
      try { localStorage.setItem(key, JSON.stringify(merged[key])) } catch (e) {}
    }
  }
  if (mergedMeta) {
    try { localStorage.setItem(TOMBSTONE_KEY, JSON.stringify(mergedMeta)) } catch (e) {}
  }
  // 独立模块（如每日计划）同步写入后，通知当前打开的总览 / 日历卡片重新读本地数据
  try { window.dispatchEvent(new Event('dailyPlanUpdated')) } catch (e) {}
}
