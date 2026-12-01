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
// 压缩后的备份文件：gzip 再 base64，900KB 的 JSON 通常只剩 100~200KB，
// 一个文件就装得下，绝不会撞上「单文件超过 1MB 内容被截断」那条线。
export const GZ_FILENAME = 'twb-backup-v3.gz.b64'
export const INDEX_FILENAME = 'twb-index.json'
export const PART_PREFIX = 'twb-part-'
export const PART_SUFFIX = '.json'

// 单段字符数上限。最坏情况一个字符 3~4 字节，200000 字符 ≈ 600~800KB，仍在 1MB 截断线以下。
const PART_CHARS = 200000
// 旧版（分段/单文件）备份超过 Gist 的响应上限时，怎么读都是残的，只能让用户重建云端。
const OLD_BROKEN_HINT = '云端那份是旧版的大备份，GitHub 返回时被截断了，读不完整。请到电脑的「数据备份」页点「⬆️ 覆盖上传」，用本机完整数据重建云端，之后手机再点「恢复」就能拿到'
// 超过这个大小就分段（单文件 1MB 会被截断，留足余量）
const CHUNK_THRESHOLD = 700 * 1024

export function supportsCompression() {
  return typeof CompressionStream !== 'undefined' && typeof DecompressionStream !== 'undefined'
}

function u8ToBase64(u8) {
  let bin = ''
  const STEP = 0x8000   // 分块，避免 String.fromCharCode 参数过多爆栈
  for (let i = 0; i < u8.length; i += STEP) {
    bin += String.fromCharCode.apply(null, u8.subarray(i, i + STEP))
  }
  return btoa(bin)
}

function base64ToU8(b64) {
  const bin = atob(String(b64).replace(/\s+/g, ''))
  const u8 = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i)
  return u8
}

export async function gzipToBase64(text) {
  const bytes = new TextEncoder().encode(text)
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('gzip'))
  const buf = await new Response(stream).arrayBuffer()
  return u8ToBase64(new Uint8Array(buf))
}

export async function gunzipFromBase64(b64) {
  const u8 = base64ToU8(b64)
  const stream = new Blob([u8]).stream().pipeThrough(new DecompressionStream('gzip'))
  return await new Response(stream).text()
}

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
// 用来把「旧版单文件」「旧版分段」删掉（value 传 null 即删除）。
//
// 这一版改为**压缩存单文件**：Gist 的 GET 响应整体超过 1MB 时，content 会被截断
// （分段也没用，因为所有段都在同一次响应里返回）。gzip+base64 后只有原来的 1/5 左右，
// 单文件就够，彻底不碰这条线。
export async function buildFilesPayload(text, existingFiles) {
  const files = {}
  const existing = existingFiles && typeof existingFiles === 'object'
    ? Object.keys(existingFiles)
    : []
  const oldParts = existing.filter((n) => n.startsWith(PART_PREFIX))
  const stale = [...oldParts]
  if (existing.includes(INDEX_FILENAME)) stale.push(INDEX_FILENAME)
  if (existing.includes(LEGACY_FILENAME)) stale.push(LEGACY_FILENAME)

  if (supportsCompression()) {
    try {
      const b64 = await gzipToBase64(text)
      files[GZ_FILENAME] = { content: b64 }
      for (const n of stale) files[n] = null
      return files
    } catch (e) { /* 压缩失败就退回明文，别让同步整个挂掉 */ }
  }

  if (!needChunk(text)) {
    files[LEGACY_FILENAME] = { content: text }
    for (const n of stale) if (n !== LEGACY_FILENAME) files[n] = null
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

  const gzFile = files[GZ_FILENAME]
  if (gzFile && gzFile.content && !gzFile.truncated) {
    if (!supportsCompression()) throw new Error('当前浏览器不支持解压云端备份，请升级系统/浏览器后再试')
    return await gunzipFromBase64(gzFile.content)
  }

  const idxFile = files[INDEX_FILENAME]
  if (idxFile && idxFile.content) {
    let idx = null
    try { idx = JSON.parse(idxFile.content) } catch (e) { idx = null }
    const n = idx && Number(idx.parts)
    if (n > 0) {
      const chunks = []
      for (let i = 1; i <= n; i++) {
        const f = files[partName(i)]
        if (!f) throw new Error(OLD_BROKEN_HINT)
        if (f.content && !f.truncated) { chunks.push(f.content); continue }
        if (f.truncated) throw new Error(OLD_BROKEN_HINT)
        if (!f.raw_url) throw new Error(OLD_BROKEN_HINT)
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
  if (files[LEGACY_FILENAME] || files[INDEX_FILENAME] || files[GZ_FILENAME]) return true
  return Object.keys(files).some((n) => n.startsWith(PART_PREFIX))
}
