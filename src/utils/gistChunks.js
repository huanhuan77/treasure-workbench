// Gist 备份文件的分段读写。
//
// 背景（这一版就是为了彻底解决手机端「恢复/同步」失败）：
// 1. Gist 单文件超过 1MB 时，REST API 返回的 content 是**截断**的（truncated=true），
//    JSON.parse 直接报 "Expected '}'"，用户看到的是「下载失败」。
// 2. 兜底走 raw_url 也不稳：raw_url 在 gist.githubusercontent.com 上，带上 Authorization
//    头会触发 CORS 预检，手机 Safari 报 "Load failed"；国内网络访问该域名也时通时不通。
// 3. 所以改成：数据超过阈值就切成多个小文件（每段几百 KB），读写全部走 api.github.com，
//    每段 content 都是内联完整返回，不再触发截断，也不碰 raw 域名。
//    同时留一份 twb-index.json 记录段数，读的时候按索引拼接。

export const LEGACY_FILENAME = 'treasure-workbench-backup.json'
export const INDEX_FILENAME = 'twb-index.json'
export const PART_PREFIX = 'twb-part-'
export const PART_SUFFIX = '.json'

// 单段字符数上限。最坏情况一个字符 3~4 字节，200000 字符 ≈ 600~800KB，仍在 1MB 截断线以下。
const PART_CHARS = 200000
// 超过这个大小就分段（单文件 1MB 会被截断，留足余量）
const CHUNK_THRESHOLD = 700 * 1024

export function partName(i) {
  return `${PART_PREFIX}${i}${PART_SUFFIX}`
}

function textBytes(text) {
  try { return new Blob([text]).size } catch (e) { return text.length * 2 }
}

export function needChunk(text) {
  if (!text) return false
  return textBytes(text) > CHUNK_THRESHOLD
}

// 按字符切分，注意不要把 emoji 之类的代理对从中间切开（会切出半个字符导致 JSON 坏掉）
export function splitText(text) {
  const parts = []
  let i = 0
  while (i < text.length) {
    let end = Math.min(i + PART_CHARS, text.length)
    const c = text.charCodeAt(end - 1)
    if (end < text.length && c >= 0xd800 && c <= 0xdbff) end -= 1
    parts.push(text.slice(i, end))
    i = end
  }
  return parts
}

// 生成 PATCH 用的 files 对象。existingFiles 是当前云端 gist.files 的键集合，
// 用来把「上一次分段留下的多余段」和「旧版单文件」删掉（value 传 null 即删除）。
export function buildFilesPayload(text, existingFiles) {
  const files = {}
  const existing = existingFiles && typeof existingFiles === 'object'
    ? Object.keys(existingFiles)
    : []
  const oldParts = existing.filter((n) => n.startsWith(PART_PREFIX))

  if (!needChunk(text)) {
    files[LEGACY_FILENAME] = { content: text }
    if (existing.includes(INDEX_FILENAME)) files[INDEX_FILENAME] = null
    for (const n of oldParts) files[n] = null
    return files
  }

  const parts = splitText(text)
  parts.forEach((p, idx) => { files[partName(idx + 1)] = { content: p } })
  for (const n of oldParts) {
    const num = Number(n.slice(PART_PREFIX.length, n.length - PART_SUFFIX.length))
    if (!(num >= 1 && num <= parts.length)) files[n] = null
  }
  files[INDEX_FILENAME] = {
    content: JSON.stringify({ ver: 2, parts: parts.length, syncedAt: new Date().toISOString() }),
  }
  if (existing.includes(LEGACY_FILENAME)) files[LEGACY_FILENAME] = null
  return files
}

// 下载 raw 地址。**不带 Authorization 头**：带了会触发 CORS 预检，手机 Safari 直接 Load failed。
async function fetchRaw(url) {
  let lastErr = null
  for (let i = 0; i < 2; i++) {
    try {
      const r = await fetch(url, { cache: 'no-store' })
      if (r.ok) {
        const t = await r.text()
        if (t && t.trim().length > 10) return t
        lastErr = new Error('云端备份下载不完整，请稍后重试')
      } else {
        lastErr = new Error(`云端备份下载失败 HTTP ${r.status}`)
      }
    } catch (e) {
      lastErr = new Error('云端备份下载失败（网络受限），请检查网络后重试')
    }
    if (i === 0) await new Promise((r) => setTimeout(r, 800))
  }
  throw lastErr
}

// 读取整份备份文本：优先按索引拼接分段，其次旧版单文件（含 truncated→raw_url 兜底）
export async function readGistText(token, gist) {
  const files = (gist && gist.files) || {}

  const idxFile = files[INDEX_FILENAME]
  if (idxFile && idxFile.content) {
    let idx = null
    try { idx = JSON.parse(idxFile.content) } catch (e) { idx = null }
    const n = idx && Number(idx.parts)
    if (n > 0) {
      const chunks = []
      for (let i = 1; i <= n; i++) {
        const f = files[partName(i)]
        if (!f) throw new Error(`云端备份缺少第 ${i}/${n} 段，请到电脑端重新点一次「同步」`)
        if (f.content && !f.truncated) { chunks.push(f.content); continue }
        if (f.truncated) throw new Error(`云端备份第 ${i} 段过大，请到电脑端重新点一次「同步」`)
        if (!f.raw_url) throw new Error(`云端备份第 ${i} 段读取失败，请稍后重试`)
        chunks.push(await fetchRaw(f.raw_url))
      }
      return chunks.join('')
    }
  }

  const f = files[LEGACY_FILENAME]
  if (!f) return null
  if (f.content && !f.truncated) return f.content
  if (f.raw_url) return await fetchRaw(f.raw_url)
  return f.content || null
}

// 云端是否已有本项目的备份（旧单文件或新分段都算）
export function hasBackupFiles(files) {
  if (!files || typeof files !== 'object') return false
  if (files[LEGACY_FILENAME] || files[INDEX_FILENAME]) return true
  return Object.keys(files).some((n) => n.startsWith(PART_PREFIX))
}
