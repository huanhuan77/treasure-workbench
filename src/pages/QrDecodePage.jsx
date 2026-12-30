import { useEffect, useRef, useState } from 'react'
import { useToast } from '../components/Toast'

// 二维码解码（独立页面，和年度备忘录一样刻意不挂在 PC 侧边栏框架里）
// 版式：左边一整块「上传图片」区，右边是解码结果列表（缩略图 + 内容 + 时间 + 复制/删除）。
// 解出来的结果存本地 localStorage，所以进来就能看到之前解过的码。
// 解码用 jsQR（public/vendor/jsqr.js，经典脚本挂到 window.jsQR）。放 public 不走 npm：
// 这台机器 pnpm store 版本和 lock 不一致，装新包会动到整棵依赖树。
// 解码脚本路径：先按构建时的 BASE_URL，失败再退回页面同级目录（不同部署路径下都能找到）
const QR_SRCS = () => {
  const list = [`${import.meta.env.BASE_URL}vendor/jsqr.js`, './vendor/jsqr.js']
  try {
    const dir = location.pathname.replace(/[^/]*$/, '')
    list.push(`${dir}vendor/jsqr.js`)
  } catch { /* 忽略 */ }
  return [...new Set(list)]
}

let qrLoading = null
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR)
  if (qrLoading) return qrLoading
  qrLoading = new Promise((resolve, reject) => {
    const urls = QR_SRCS()
    let i = 0
    const tryNext = () => {
      if (i >= urls.length) { reject(new Error('解码器 jsqr 加载失败（可能被网络拦截）')); return }
      const s = document.createElement('script')
      s.src = urls[i]
      s.async = true
      i += 1
      s.onload = () => (window.jsQR ? resolve(window.jsQR) : tryNext())
      s.onerror = () => tryNext()
      document.head.appendChild(s)
    }
    tryNext()
  })
  return qrLoading
}

const MAX_SIDE = 2200   // 超大图先缩到 2200px，避免解码卡死
const THUMB = 88        // 结果行缩略图边长（存本地也很小）

// 历史只存本机 localStorage（用户要求不进云备份）：文字 + 小缩略图 + 时间，最多 60 条
const HIST_KEY = 'qr_decode_history_v1'
const HIST_MAX = 60

const loadHistory = () => {
  try {
    const arr = JSON.parse(localStorage.getItem(HIST_KEY) || '[]')
    return Array.isArray(arr) ? arr.filter((h) => h && h.text) : []
  } catch { return [] }
}

const saveHistory = (arr) => {
  try {
    localStorage.setItem(HIST_KEY, JSON.stringify(arr))
    return true
  } catch {
    // 空间不够就先丢掉缩略图再存一次，内容优先保住
    try {
      localStorage.setItem(HIST_KEY, JSON.stringify(arr.map((h) => ({ ...h, thumb: '' }))))
      return true
    } catch { return false }
  }
}

// 「压缩包解析」的结果要**留在本机**（用户反馈：刷新一下解析结果就没了）。
// 存的是码/链接这类文本，300 条也就几十 KB；二维码小图不存，进页面重新生成。
const ZIP_KEY = 'qr_zip_result_v1'

const loadZipResult = () => {
  try {
    const o = JSON.parse(localStorage.getItem(ZIP_KEY) || 'null')
    if (!o || !Array.isArray(o.records)) return null
    return o
  } catch { return null }
}

const saveZipResult = (payload) => {
  try {
    localStorage.setItem(ZIP_KEY, JSON.stringify(payload))
  } catch {
    // 存不下（极少见）就只留前 500 条，内容优先保住
    try {
      localStorage.setItem(ZIP_KEY, JSON.stringify({ ...payload, records: payload.records.slice(0, 500) }))
    } catch { /* 彻底存不下就算了，不影响当前使用 */ }
  }
}

const clearZipResult = () => {
  try { localStorage.removeItem(ZIP_KEY) } catch { /* ignore */ }
}

const pad2 = (n) => String(n).padStart(2, '0')
const fmtClock = (ts) => {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
  const now = new Date()
  if (d.toDateString() === now.toDateString()) return hm
  const y = new Date(now.getTime() - 86400000)
  if (d.toDateString() === y.toDateString()) return `昨天 ${hm}`
  return `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hm}`
}

const readImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.onload = () => resolve({ img, url })
  // <img> 解不了的（Windows 剪贴板里的 DIB、带奇怪元数据的 PNG 等）再用 createImageBitmap 兜一层，
  // 之前这种情况只会报「图片打不开」，看起来就像「什么都没发生」
  img.onerror = async () => {
    try {
      if (typeof createImageBitmap !== 'function') throw new Error('浏览器不支持')
      const bmp = await createImageBitmap(file)
      const canvas = document.createElement('canvas')
      canvas.width = bmp.width
      canvas.height = bmp.height
      canvas.getContext('2d').drawImage(bmp, 0, 0)
      const png = canvas.toDataURL('image/png')
      const img2 = new Image()
      await new Promise((res, rej) => { img2.onload = res; img2.onerror = rej; img2.src = png })
      resolve({ img: img2, url })
    } catch {
      URL.revokeObjectURL(url)
      reject(new Error('图片打不开（不是有效的图片数据，或浏览器不支持这种格式）'))
    }
  }
  img.src = url
})

// 小缩略图（jpeg + 白底，免得透明 PNG 存出来是黑块）
const makeThumb = (img) => {
  try {
    const canvas = document.createElement('canvas')
    canvas.width = THUMB
    canvas.height = THUMB
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, THUMB, THUMB)
    const s = Math.min(THUMB / img.naturalWidth, THUMB / img.naturalHeight)
    const dw = img.naturalWidth * s
    const dh = img.naturalHeight * s
    ctx.drawImage(img, (THUMB - dw) / 2, (THUMB - dh) / 2, dw, dh)
    return canvas.toDataURL('image/jpeg', 0.7)
  } catch { return '' }
}

const isImageFile = (f) => {
  if (!f) return false
  if (f.type && f.type.startsWith('image/')) return true
  // 从部分软件（Word / 网盘 / 某些截图工具）复制过来的图片 type 是空的，
  // 这种也当图片处理，不然会被当成「非图片」直接拒掉（用户反馈「解析出来没东西」）
  if (!f.type) return true
  return false
}

// 浏览器原生 BarcodeDetector（Chrome/Edge 自带，识别率比 jsQR 高，还能处理小码）
async function decodeNative(img) {
  try {
    if (typeof window.BarcodeDetector !== 'function') return ''
    const det = new window.BarcodeDetector({ formats: ['qr_code'] })
    const codes = await det.detect(img)
    return codes?.[0]?.rawValue || ''
  } catch { return '' }
}

// 一张图按多个尺度试，尽量把码解出来
async function decodeFile(file) {
  const { img } = await readImage(file)
  const thumb = makeThumb(img)
  const native = await decodeNative(img)
  if (native) return { text: native, thumb }
  const jsQR = await loadJsQR()
  const base = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const scales = [base, base * 0.75, base * 0.5, base * 0.35].filter((v, i, a) => v > 0.12 && a.indexOf(v) === i)
  for (const sc of scales) {
    const w = Math.max(1, Math.round(img.naturalWidth * sc))
    const h = Math.max(1, Math.round(img.naturalHeight * sc))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0, w, h)
    const data = ctx.getImageData(0, 0, w, h)
    const res = jsQR(data.data, w, h, { inversionAttempts: 'attemptBoth' })
    if (res?.data) return { text: res.data, thumb }
  }
  return { text: '', thumb }
}

const C = {
  bg: '#f4f6f2',
  card: '#ffffff',
  line: '#e4e8de',
  text: '#22301f',
  muted: '#8b9683',
  accent: '#4b7d43',
}
const btnBase = {
  border: 'none', cursor: 'pointer', fontFamily: 'inherit', fontWeight: 700,
  borderRadius: 10, padding: '9px 16px', fontSize: 13, whiteSpace: 'nowrap',
}
const ghostBtn = { ...btnBase, background: '#fff', border: `1px solid ${C.line}`, color: C.text }

function IconBtn({ title, onClick, danger, children }) {
  return (
    <button
      type="button"
      title={title}
      onClick={(e) => { e.stopPropagation(); onClick() }}
      style={{
        width: 30, height: 30, borderRadius: 8, border: 'none', background: 'transparent',
        color: danger ? '#c25a55' : '#9aa79a', cursor: 'pointer', flexShrink: 0,
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      }}
      onMouseEnter={(e) => { e.currentTarget.style.background = danger ? '#fdeaea' : '#f1f4ee' }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
    >
      {children}
    </button>
  )
}

const CopyIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15V5a2 2 0 0 1 2-2h10" />
  </svg>
)
const TrashIcon = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
    <path d="M4 7h16" /><path d="M9 7V4h6v3" /><path d="M6 7v12a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1V7" />
  </svg>
)


// ── 文本生成二维码 ─────────────────────────────────────────────
// 生成用 qrcode-generator（public/vendor/qrcodegen.js，经典脚本挂 window.qrcode），
// 和解码用的 jsQR 一样放 public：本机 pnpm store 版本和 lock 不一致，装包会动整棵依赖树。
const GEN_SRCS = () => {
  const list = [`${import.meta.env.BASE_URL}vendor/qrcodegen.js`, './vendor/qrcodegen.js']
  try {
    const dir = location.pathname.replace(/[^/]*$/, '')
    list.push(`${dir}vendor/qrcodegen.js`)
  } catch { /* 忽略 */ }
  return [...new Set(list)]
}

let qrGenLoading = null
function loadQrGen() {
  if (window.qrcode) return Promise.resolve(window.qrcode)
  if (qrGenLoading) return qrGenLoading
  qrGenLoading = new Promise((resolve, reject) => {
    const urls = GEN_SRCS()
    let i = 0
    const tryNext = () => {
      if (i >= urls.length) { reject(new Error('生码器 qrcodegen 加载失败（可能被网络拦截）')); return }
      const s = document.createElement('script')
      s.src = urls[i]
      s.async = true
      i += 1
      s.onload = () => {
        if (!window.qrcode) { tryNext(); return }
        // 默认 stringToBytes 只取 charCode 的低八位，中文会被截成乱码；切成 UTF-8 才能扫出中文
        if (window.qrcode.stringToBytesFuncs && window.qrcode.stringToBytesFuncs['UTF-8']) {
          window.qrcode.stringToBytes = window.qrcode.stringToBytesFuncs['UTF-8']
        }
        resolve(window.qrcode)
      }
      s.onerror = () => tryNext()
      document.head.appendChild(s)
    }
    tryNext()
  })
  return qrGenLoading
}

// 一次生成多个：换行、英文逗号/分号、中文逗号/分号都当分隔符
function splitItems(text) {
  return text
    .split(/[\n,;，；]+/)
    .map((v) => v.trim())
    .filter(Boolean)
}

// dataURL 转成字节，打包 zip 时用
function dataUrlToBytes(dataUrl) {
  const base64 = dataUrl.split(',')[1] || ''
  const bin = atob(base64)
  const bytes = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i)
  return bytes
}

// 把文字画成二维码 PNG（dataURL）；px 是目标边长，返回值里带模块数方便界面展示
function qrPng(text, px = 600, ec = 'M') {
  const lib = window.qrcode
  if (!lib) throw new Error('生码器还没加载好，稍等一下再试')
  if (lib.stringToBytesFuncs && lib.stringToBytesFuncs['UTF-8']) {
    lib.stringToBytes = lib.stringToBytesFuncs['UTF-8']   // 默认实现会把中文截成乱码
  }
  const qr = lib(0, ec)   // 0 = 按内容长度自动选版本
  qr.addData(text)
  qr.make()
  const count = qr.getModuleCount()
  const quiet = 4                                       // 静区固定 4 个模块（扫码更稳）
  const total = count + quiet * 2
  const cell = Math.max(2, Math.floor(px / total))
  const canvas = document.createElement('canvas')
  canvas.width = px                     // 输出尺寸严格等于所选尺寸
  canvas.height = px
  const ctx = canvas.getContext('2d', { alpha: false })
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, px, px)
  // 模块尺寸取整像素（缩放会糊边），余下的几像素留白居中，等于把静区又加宽一点，不影响扫
  const off = Math.floor((px - total * cell) / 2)
  ctx.fillStyle = '#000000'
  for (let r = 0; r < count; r += 1) {
    for (let c = 0; c < count; c += 1) {
      if (qr.isDark(r, c)) ctx.fillRect(off + (c + quiet) * cell, off + (r + quiet) * cell, cell, cell)
    }
  }
  return { dataUrl: canvas.toDataURL('image/png'), count, size: px }
}

const STAMP = () => {
  const d = new Date()
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}
const SIZE_OPTIONS = [400, 600, 800, 1200]
const EC_OPTIONS = [
  { v: 'L', label: 'L（7%，最耐用）' },
  { v: 'M', label: 'M（15%，推荐）' },
  { v: 'Q', label: 'Q（25%）' },
  { v: 'H', label: 'H（30%，最抗污损）' },
]

function QrGeneratePanel() {
  const { show } = useToast()
  const [text, setText] = useState('')
  const [size, setSize] = useState(600)
  const [ec, setEc] = useState('M')
  const [err, setErr] = useState('')
  const [ready, setReady] = useState(false)
  const [items, setItems] = useState([])      // [{ text, dataUrl, count, size }]

  useEffect(() => {
    loadQrGen().then(() => setReady(true)).catch((e) => setErr(e?.message || '生码器加载失败'))
  }, [])

  // 一条一条出：换行、逗号、分号（中英文都算）都能拆开
  const draw = () => {
    const parts = splitItems(text)
    if (!parts.length) { setItems([]); setErr(''); return }
    try {
      const out = parts.map((v) => {
        const g = qrPng(v, size, ec)
        return { text: v, dataUrl: g.dataUrl, count: g.count, size: g.size }
      })
      setItems(out)
      setErr('')
    } catch (e) {
      setItems([])
      setErr(`生成失败：${e?.message || e}`)
    }
  }

  // 改文本 / 尺寸 / 纠错级别后自动重画（300ms 防抖，边打字边出图）
  useEffect(() => {
    if (!ready) return undefined
    const t = setTimeout(draw, 300)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, size, ec, ready])

  const saveOne = (item, idx) => {
    const a = document.createElement('a')
    a.href = item.dataUrl
    a.download = `二维码-${items.length > 1 ? `${idx + 1}-` : ''}${STAMP()}.png`
    document.body.appendChild(a)
    a.click()
    a.remove()
  }

  const download = () => {
    if (!items.length) { show('先输入内容生成二维码', 'default'); return }
    if (items.length === 1) { saveOne(items[0], 0); show('已下载 PNG', 'success'); return }
    // 多个：一张张存，间隔 150ms，浏览器才不会把后面的当弹窗拦截
    items.forEach((it, i) => setTimeout(() => saveOne(it, i), i * 150))
    show(`开始下载 ${items.length} 张 PNG`, 'success')
  }

  // 打包下载：所有 PNG 打成一个 zip，里面附一份内容清单
  const downloadZip = async () => {
    if (!items.length) return
    try {
      const zip = await loadZipJs()
      zip.configure({ useWebWorkers: false })
      const writer = new zip.ZipWriter(new zip.BlobWriter('application/zip'))
      const pad = String(items.length).length
      const names = []
      for (let i = 0; i < items.length; i += 1) {
        const no = String(i + 1).padStart(Math.max(2, pad), '0')
        const name = `二维码-${no}.png`
        names.push(name)
        // eslint-disable-next-line no-await-in-loop
        await writer.add(name, new zip.Uint8ArrayReader(dataUrlToBytes(items[i].dataUrl)))
      }
      const list = items.map((it, i) => `${names[i]}\t${it.text}`).join('\r\n')
      const bytes = new TextEncoder().encode(`序号\t内容\r\n${list}\r\n`)
      await writer.add('内容清单.txt', new zip.Uint8ArrayReader(bytes))
      const blob = await writer.close()
      const href = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = href
      a.download = `二维码-${items.length}张-${STAMP()}.zip`
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(href), 8000)
      show(`已打包 ${items.length} 张，含内容清单`, 'success')
    } catch (e) {
      show(`打包失败：${e?.message || e}`, 'error')
    }
  }

  const copyImg = async (item) => {
    const target = item || items[0]
    if (!target) return
    try {
      const blob = await (await fetch(target.dataUrl)).blob()
      await navigator.clipboard.write([new window.ClipboardItem({ [blob.type]: blob })])
      show('已复制图片', 'success')
    } catch {
      show('这个浏览器不支持复制图片，请用下载', 'error')
    }
  }

  const copyText = async (t, tip = '已复制') => {
    try { await navigator.clipboard.writeText(t); show(tip, 'success') } catch { show('浏览器不允许写剪贴板，请手动选中复制', 'error') }
  }

  const labelStyle = { fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 6, display: 'block' }
  const fieldStyle = {
    width: '100%', boxSizing: 'border-box', border: `1px solid ${C.line}`, borderRadius: 10,
    padding: '9px 11px', fontSize: 13, color: C.text, background: '#fff', fontFamily: 'inherit',
  }
  const multi = items.length > 1

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', gap: 14, flex: 1, minHeight: 0 }}>
      {/* 左：输入内容 + 参数 */}
      <div style={{
        width: 460, minWidth: 300, maxWidth: 540, flexShrink: 0, alignSelf: 'flex-start', background: C.card,
        border: `1px solid ${C.line}`, borderRadius: 14, padding: 20,
        display: 'flex', flexDirection: 'column', gap: 14,
      }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.text }}>输入内容</div>
          <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>
            链接、文字都行，边输入边出码；<b style={{ color: '#5b7a4e' }}>多个用逗号或分号隔开</b>，一次全出
          </div>
        </div>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={'https://a.com,https://b.com;https://c.com\n换行也行，一行一个'}
          style={{ ...fieldStyle, minHeight: 170, resize: 'vertical', lineHeight: 1.7 }}
        />
        {items.length > 0 && (
          <div style={{ fontSize: 11.5, color: '#5b7a4e', marginTop: -6 }}>
            已识别 {items.length} 个内容{multi ? `，下面出 ${items.length} 张码` : ''}
          </div>
        )}
        <div style={{ display: 'flex', gap: 10 }}>
          <div style={{ flex: 1 }}>
            <label style={labelStyle}>图片尺寸</label>
            <select value={size} onChange={(e) => setSize(Number(e.target.value))} style={fieldStyle}>
              {SIZE_OPTIONS.map((v) => <option key={v} value={v}>{v} × {v} px</option>)}
            </select>
          </div>
          <div style={{ flex: 1 }}>
            <label style={labelStyle}>纠错级别</label>
            <select value={ec} onChange={(e) => setEc(e.target.value)} style={fieldStyle}>
              {EC_OPTIONS.map((o) => <option key={o.v} value={o.v}>{o.label}</option>)}
            </select>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={draw}
            style={{ ...btnBase, background: C.accent, color: '#fff', padding: '9px 16px' }}
          >生成二维码</button>
          <button
            type="button"
            onClick={() => { setText(''); setItems([]); setErr('') }}
            style={{ ...ghostBtn }}
          >清空</button>
        </div>
        <div style={{ fontSize: 11.5, color: '#a3ad9c', lineHeight: 1.7, marginTop: 'auto' }}>
          生成在本地完成，内容不会上传到任何服务器。
        </div>
      </div>

      {/* 右：预览 + 下载 */}
      <div style={{
        flex: '1 1 520px', minWidth: 0, background: C.card, border: `1px solid ${C.line}`,
        borderRadius: 14, display: 'flex', flexDirection: 'column',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px 10px', borderBottom: `1px solid ${C.line}`, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>二维码预览</span>
          <span style={{ fontSize: 11.5, color: C.muted }}>
            {items.length
              ? `${items.length} 个 · ${items[0].count}×${items[0].count} 模块 · ${size}px`
              : ''}
          </span>
          <div style={{ flex: 1 }} />
          {items.length > 0 && (
            <button
              type="button"
              onClick={() => copyText(items.map((i) => i.text).join('\n'), `已复制 ${items.length} 个内容`)}
              style={{ ...ghostBtn, padding: '5px 12px', fontSize: 12 }}
            >复制内容</button>
          )}
          {items.length === 1 && (
            <button
              type="button"
              onClick={() => copyImg()}
              style={{ ...ghostBtn, padding: '5px 12px', fontSize: 12 }}
            >复制图片</button>
          )}
          {items.length > 1 && (
            <button
              type="button"
              onClick={downloadZip}
              style={{ ...btnBase, padding: '5px 14px', fontSize: 12, background: '#5b7a4e', color: '#fff' }}
            >打包 ZIP</button>
          )}
          <button
            type="button"
            onClick={download}
            disabled={!items.length}
            style={{
              ...btnBase, padding: '5px 14px', fontSize: 12,
              background: items.length ? C.accent : '#c9d2c3', color: '#fff',
            }}
          >{items.length > 1 ? `逐张下载（${items.length}）` : '下载 PNG'}</button>
        </div>

        {(err || !ready) && (
          <div style={{
            padding: '8px 14px', fontSize: 12, lineHeight: 1.7,
            borderBottom: `1px solid ${C.line}`,
            background: err ? '#fff7e8' : '#f7f8f5', color: err ? '#b45309' : C.muted,
          }}>{err || '正在加载生码器…'}</div>
        )}

        <div style={{ flex: 1, padding: items.length ? 20 : 24, minHeight: 320, display: 'flex', alignItems: items.length ? 'flex-start' : 'center', justifyContent: 'center' }}>
          {!items.length ? (
            <div style={{ textAlign: 'center' }}>
              <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="#c8d0c0" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: 10 }}>
                <rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" />
                <rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM19 19h3v3h-3z" />
              </svg>
              <div style={{ fontSize: 13.5, color: C.muted }}>左边输入内容，这里出二维码</div>
              <div style={{ fontSize: 12, color: '#b3bcab', marginTop: 5 }}>多个用逗号 / 分号隔开，会一次出多张</div>
            </div>
          ) : multi ? (
            /* 多条：网格一张一张排 */
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(196px, 1fr))', gap: 14, width: '100%' }}>
              {items.map((it, i) => (
                <div key={`${it.text}-${i}`} style={{
                  border: `1px solid ${C.line}`, borderRadius: 12, padding: 12, background: '#fff',
                  display: 'flex', flexDirection: 'column', gap: 8,
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span style={{
                      fontSize: 11, fontWeight: 700, color: '#fff', background: C.accent,
                      borderRadius: 6, padding: '1px 7px', flexShrink: 0,
                    }}>{i + 1}</span>
                    <span style={{ fontSize: 11, color: '#a9b3a3', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{it.count} 模块</span>
                  </div>
                  <img
                    src={it.dataUrl}
                    alt={`二维码 ${i + 1}`}
                    style={{ width: '100%', aspectRatio: '1 / 1', objectFit: 'contain', imageRendering: 'pixelated', borderRadius: 8, background: '#fff' }}
                  />
                  <div style={{
                    fontSize: 11.5, color: C.muted, lineHeight: 1.5, wordBreak: 'break-all',
                    display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
                  }}>{it.text}</div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" onClick={() => saveOne(it, i)} style={{ ...ghostBtn, flex: 1, padding: '4px 8px', fontSize: 11.5 }}>下载</button>
                    <button type="button" onClick={() => copyImg(it)} style={{ ...ghostBtn, flex: 1, padding: '4px 8px', fontSize: 11.5 }}>复制图</button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            /* 单条：保持大图 */
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10 }}>
              <img
                src={items[0].dataUrl}
                alt="生成的二维码"
                style={{ maxWidth: 360, maxHeight: 360, width: '100%', objectFit: 'contain', imageRendering: 'pixelated', border: `1px solid ${C.line}`, borderRadius: 10, background: '#fff' }}
              />
              <div style={{
                fontSize: 12, color: C.muted, maxWidth: 360, wordBreak: 'break-all', textAlign: 'center',
                display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden',
              }}>{items[0].text}</div>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

// ── 压缩包解析：上传带密码的 zip → 解压 → 一行一条列出「码 / 链接 / 参数」+ 二维码 ──
// 解压用 zip.js（public/vendor/zipjs.min.js，经典脚本挂 window.zip），支持 ZipCrypto 和 AES 密码。
const ZIP_SRCS = () => {
  const list = [`${import.meta.env.BASE_URL}vendor/zipjs.min.js`, './vendor/zipjs.min.js']
  try {
    const dir = location.pathname.replace(/[^/]*$/, '')
    list.push(`${dir}vendor/zipjs.min.js`)
  } catch { /* 忽略 */ }
  return [...new Set(list)]
}

let zipJsLoading = null
function loadZipJs() {
  if (window.zip) return Promise.resolve(window.zip)
  if (zipJsLoading) return zipJsLoading
  zipJsLoading = new Promise((resolve, reject) => {
    const urls = ZIP_SRCS()
    let i = 0
    const tryNext = () => {
      if (i >= urls.length) { reject(new Error('解压器 zip.js 加载失败（可能被网络拦截）')); return }
      const el = document.createElement('script')
      el.src = urls[i]
      el.async = true
      i += 1
      el.onload = () => (window.zip ? resolve(window.zip) : tryNext())
      el.onerror = () => tryNext()
      document.head.appendChild(el)
    }
    tryNext()
  })
  return zipJsLoading
}

const TEXT_EXT = /\.(txt|csv|tsv|log|dat|json|md)$/i
const isTextName = (name) => TEXT_EXT.test(name)

// 整页拖拽进来时由外层页面把这个文件转交给解析面板：
// 外层 window 的 drop 监听在捕获阶段，会先拦下事件，面板自己的 onDrop 收不到。
let zipDropHandler = null

// 一行一条地解析：拿含链接的行当记录，其余（生码数量/输出格式这类说明）归到头部说明
function parseCodeLines(text) {
  const records = []
  const notes = []
  text.split(/\r?\n/).forEach((line) => {
    const raw = line.replace(/\s+$/, '')
    const trimmed = raw.trim()
    if (!trimmed) return
    const fields = raw.split(',').map((f) => f.trim())
    const url = fields.find((f) => /^https?:\/\//i.test(f))
    if (!url) { notes.push(trimmed); return }
    records.push({
      id: records.length + 1,
      raw: trimmed,
      code: fields[0] && fields[0] !== url ? fields[0] : '',
      url,
      extra: fields.filter((f) => f && f !== url && f !== fields[0]),
    })
  })
  return { records, notes }
}

// 解出来的字节按 UTF-8 读，出现乱码再退回 GBK（Windows 记事本存的 txt 常见）
function decodeTextFile(u8) {
  let text = ''
  try { text = new TextDecoder('utf-8').decode(u8) } catch { text = '' }
  if (!text || text.includes('\uFFFD')) {
    try { text = new TextDecoder('gbk').decode(u8) } catch { /* 保持原样 */ }
  }
  return text
}

// 列表行里的方形小图标按钮
// size：按钮边长（默认 24）。列表里的「复制码」用 30 —— 用户反馈太小不好点。
function IconMini({ title, onClick, size = 24, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      style={{
        width: size, height: size, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        border: `1px solid ${C.line}`, borderRadius: 8, background: '#fff', color: '#6f7d69', cursor: 'pointer',
      }}
    >
      <svg width={Math.round(size * 0.58)} height={Math.round(size * 0.58)} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9"
        strokeLinecap="round" strokeLinejoin="round">{children}</svg>
    </button>
  )
}

function ZipParsePanel() {
  const { show } = useToast()
  const fileRef = useRef(null)
  // 上次解析的结果（刷新/关页面后再打开直接还原，不用重新传包）
  const restored = useRef(loadZipResult()).current
  const [file, setFile] = useState(null)
  const [pwd, setPwd] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(() => (restored
    ? `上次解析：${restored.active || '—'} · ${restored.records.length} 条（已从本机恢复）`
    : ''))
  const [err, setErr] = useState('')
  const [entries, setEntries] = useState(() => restored?.entries || [])   // 压缩包里的文件清单
  const [active, setActive] = useState(() => restored?.active || '')      // 当前解析的文件名
  const [records, setRecords] = useState(() => restored?.records || [])
  const [notes, setNotes] = useState(() => restored?.notes || [])
  // 上次那个包的名字：file 已经被浏览器释放了，但名字还能显示，方便知道这份结果来自哪个包
  const [lastZipName, setLastZipName] = useState(() => restored?.fileName || '')
  const [shas, setShas] = useState({})             // id -> 二维码 dataURL
  const [texts, setTexts] = useState(() => (restored?.text ? { [restored.active]: restored.text } : {}))
  const [needPwd, setNeedPwd] = useState(false)
  const [dragOn, setDragOn] = useState(false)
  const [hoverOn, setHoverOn] = useState(false)
  const [q, setQ] = useState('')                  // 搜索：码或链接
  const [hoverId, setHoverId] = useState(0)       // 行悬停高亮
  const listRef = useRef(null)                    // 结果列表的滚动容器
  const [scrolled, setScrolled] = useState(false) // 滚过一屏才显示「回到顶部」
  const [previewIdx, setPreviewIdx] = useState(-1) // 预览第几条（-1 = 关闭）
  const [bigShas, setBigShas] = useState({})       // url -> 480px 大图（按需生成后缓存）

  // 记录多了以后列表既可能整页滚（卡片被内容撑高），也可能在卡片内滚，两边都盯着
  useEffect(() => {
    const sync = () => {
      const inner = listRef.current ? listRef.current.scrollTop : 0
      setScrolled(Math.max(window.scrollY || 0, inner) > 320)
    }
    window.addEventListener('scroll', sync, { passive: true })
    sync()
    return () => window.removeEventListener('scroll', sync)
  }, [])
  const kw = q.trim().toLowerCase()
  const shown = kw ? records.filter((r) => r.raw.toLowerCase().includes(kw)) : records

  const reset = () => {
    setFile(null); setEntries([]); setActive(''); setRecords([]); setNotes([])
    setShas({}); setNeedPwd(false); setErr(''); setMsg('')
    setTexts({})
    setLastZipName('')
    clearZipResult()   // 「清空重来」要把本机存的那份也清掉，不然下次进来又冒出来
  }

  // 解析结果一变就存一份到本机：刷新、切走再回来、关掉浏览器都不会丢
  useEffect(() => {
    if (!records.length && !notes.length) return
    // 解析结果的文字内容也带着存（限 200KB，足够几千行码表），恢复后仍可下载原 txt
    const text = texts[active] || ''
    saveZipResult({
      fileName: file?.name || lastZipName,
      entries, active, records, notes, savedAt: Date.now(),
      text: text.length <= 200000 ? text : '',
    })
  }, [records, notes, active, entries, file, lastZipName, texts])

  // 读出压缩包清单 + 解析文字文件
  const run = async (f, password) => {
    if (!f) return
    setBusy(true); setErr(''); setMsg('')
    try {
      const zip = await loadZipJs()
      zip.configure({ useWebWorkers: false })
      const reader = new zip.ZipReader(new zip.BlobReader(f), { password: password || undefined })
      const list = await reader.getEntries()
      const files = list.filter((e) => !e.directory)
      if (!files.length) throw new Error('压缩包里没有文件')
      setEntries(files.map((e) => ({ name: e.filename, size: e.uncompressedSize || 0, encrypted: !!e.encrypted })))
      const target = files.find((e) => isTextName(e.filename)) || files[0]
      const bytes = await target.getData(new zip.Uint8ArrayWriter(), { password: password || undefined })
      const text = decodeTextFile(bytes)
      await reader.close()
      const parsed = parseCodeLines(text)
      setActive(target.filename)
      setRecords(parsed.records)
      setNotes(parsed.notes)
      setNeedPwd(false)
      setLastZipName(f.name)
      setTexts({ [target.filename]: text })
      setMsg(`已解压「${target.filename}」· 识别 ${parsed.records.length} 条数据`)
    } catch (e) {
      const t = String(e?.message || e)
      if (/password|encrypt|Invalid|CRC/i.test(t)) {
        setNeedPwd(true)
        setErr('这个压缩包有密码，请在下面填解压密码再试')
      } else {
        setErr(`解压失败：${t}`)
      }
      setRecords([]); setNotes([]); setShas({})
    } finally {
      setBusy(false)
    }
  }

  // 换解析另一个文件（重新开 reader，单独抽这一个条目）
  const openEntry = async (name) => {
    // 结果是从本机恢复的：压缩包文件本身没有被保存（浏览器不允许），换文件要重新传一次
    if (!file) {
      show('这份结果是从本机恢复的，想换文件请重新上传这个压缩包', 'info')
      return
    }
    if (busy) return
    setBusy(true); setErr(''); setMsg('')
    try {
      const zip = await loadZipJs()
      zip.configure({ useWebWorkers: false })
      const reader = new zip.ZipReader(new zip.BlobReader(file), { password: pwd || undefined })
      const list = await reader.getEntries()
      const target = list.find((e) => e.filename === name)
      if (!target) throw new Error('这个文件不在压缩包里')
      const bytes = await target.getData(new zip.Uint8ArrayWriter(), { password: pwd || undefined })
      const text = decodeTextFile(bytes)
      await reader.close()
      const parsed = parseCodeLines(text)
      setActive(name)
      setRecords(parsed.records)
      setNotes(parsed.notes)
      setTexts((p) => ({ ...p, [name]: text }))
      setMsg(`已解压「${name}」· 识别 ${parsed.records.length} 条数据`)
    } catch (e) {
      setErr(`解压失败：${e?.message || e}`)
      setRecords([]); setNotes([])
    } finally {
      setBusy(false)
    }
  }

  // 下载解压出来的 txt（内容就是本机解出来的原文，没做任何改动）
  const downloadText = async (name) => {
    let text = texts[name]
    if (!text) {
      if (!file) {
        show('这份结果是从本机恢复的，想下载请重新上传这个压缩包', 'info')
        return
      }
      if (busy) return
      setBusy(true); setErr('')
      try {
        const zip = await loadZipJs()
        zip.configure({ useWebWorkers: false })
        const reader = new zip.ZipReader(new zip.BlobReader(file), { password: pwd || undefined })
        const list = await reader.getEntries()
        const target = list.find((e) => e.filename === name)
        if (!target) throw new Error('这个文件不在压缩包里')
        const bytes = await target.getData(new zip.Uint8ArrayWriter(), { password: pwd || undefined })
        text = decodeTextFile(bytes)
        await reader.close()
        setTexts((p) => ({ ...p, [name]: text }))
      } catch (e) {
        setErr(`解压失败：${e?.message || e}`)
        setBusy(false)
        return
      }
      setBusy(false)
    }
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = name
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 3000)
    show(`已下载「${name}」`, 'success')
  }

  // zip 走解压；txt / csv 等文本直接本地读取并解析，不需要密码。
  const pick = async (f) => {
    if (!f || busy) return
    setErr(''); setMsg('')
    if (/\.zip$/i.test(f.name)) {
      setFile(f)
      setPwd('')
      setRecords([]); setNotes([]); setEntries([]); setActive('')
      await run(f, '')
      return
    }
    if (!isTextName(f.name)) {
      setErr('只支持 .zip 或 .txt / .csv 等文本文件（rar / 7z 请先转成 zip）')
      setRecords([]); setNotes([]); setShas({})
      return
    }
    setFile(f)
    setPwd('')
    setRecords([]); setNotes([]); setEntries([]); setShas({}); setActive(f.name)
    setNeedPwd(false)
    setBusy(true)
    try {
      const buf = await f.arrayBuffer()
      const text = decodeTextFile(new Uint8Array(buf))
      const parsed = parseCodeLines(text)
      setRecords(parsed.records)
      setNotes(parsed.notes)
      setMsg(`已解析「${f.name}」· 识别 ${parsed.records.length} 条数据`)
    } catch (e) {
      setErr(`读取文本失败：${e?.message || e}`)
      setRecords([]); setNotes([]); setShas({})
    } finally {
      setBusy(false)
    }
  }

  // 外层页面整页拖进来的文件交给这里处理（用 ref 保证拿到最新 pick）
  const pickRef = useRef(pick)
  pickRef.current = pick
  useEffect(() => {
    const handler = (f) => { pickRef.current?.(f) }
    zipDropHandler = handler
    return () => { if (zipDropHandler === handler) zipDropHandler = null }
  }, [])

  // 记录变化后批量出码（小图 110px，够看清也够扫）
  useEffect(() => {
    if (!records.length) { setShas({}); return undefined }
    let dead = false
    ;(async () => {
      try {
        await loadQrGen()
        const out = {}
        for (const r of records) {
          try { const g = qrPng(r.url, 96); out[r.id] = { dataUrl: g.dataUrl, size: g.size } } catch { out[r.id] = null }
          if (dead) return
        }
        setShas(out)
      } catch { /* 忽略，行里没码也能复制 */ }
    })()
    return () => { dead = true }
  }, [records])

  const copyText = async (t, tip = '已复制') => {
    try { await navigator.clipboard.writeText(t); show(tip, 'success') } catch { show('浏览器不允许写剪贴板，请手动选中复制', 'error') }
  }
  const copyAll = () => {
    if (!records.length) return
    copyText(records.map((r) => r.raw).join('\n'), `已复制 ${records.length} 行`)
  }
  const copyAllLinks = () => {
    if (!records.length) return
    copyText(records.map((r) => r.url).join('\n'), `已复制 ${records.length} 条链接`)
  }
  const previewRec = previewIdx >= 0 ? shown[previewIdx] : null
  const goPrev = () => setPreviewIdx((i) => (i <= 0 ? shown.length - 1 : i - 1))
  const goNext = () => setPreviewIdx((i) => (i >= shown.length - 1 ? 0 : i + 1))

  // 预览用的大图按需生成（480px），生成过就缓存，来回切换不重复算
  useEffect(() => {
    if (!previewRec) return undefined
    const key = previewRec.url
    if (bigShas[key]) return undefined
    let dead = false
    ;(async () => {
      try {
        await loadQrGen()
        const g = qrPng(key, 480)
        if (!dead) setBigShas((p) => ({ ...p, [key]: g.dataUrl }))
      } catch { /* 出码失败就留空，弹窗里显示提示 */ }
    })()
    return () => { dead = true }
  }, [previewRec, bigShas])

  // 预览时键盘也能翻：← → 切换，Esc 关掉
  useEffect(() => {
    if (previewIdx < 0) return undefined
    const onKey = (e) => {
      if (e.key === 'Escape') setPreviewIdx(-1)
      else if (e.key === 'ArrowLeft') { e.preventDefault(); goPrev() }
      else if (e.key === 'ArrowRight') { e.preventDefault(); goNext() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [previewIdx, shown.length])

  const downloadQr = async (r) => {
    try {
      await loadQrGen()
      const big = qrPng(r.url, 600)
      const a = document.createElement('a')
      a.href = big.dataUrl
      a.download = `二维码-${r.code || `第${r.id}条`}-${STAMP()}.png`
      document.body.appendChild(a); a.click(); a.remove()
      show('已下载 600px 二维码', 'success')
    } catch {
      show('出码失败，稍后再试', 'error')
    }
  }

  const labelStyle = { fontSize: 12, fontWeight: 700, color: C.muted, marginBottom: 6, display: 'block' }
  // 预览弹窗左右切换箭头的样式
  const navBtn = {
    flexShrink: 0, width: 40, height: 40, borderRadius: 20, border: `1px solid ${C.line}`,
    background: '#fff', color: '#4c6b3c', cursor: 'pointer', display: 'flex',
    alignItems: 'center', justifyContent: 'center', padding: 0,
  }
  const fieldStyle = {
    width: '100%', boxSizing: 'border-box', border: `1px solid ${C.line}`, borderRadius: 10,
    padding: '9px 11px', fontSize: 13, color: C.text, background: '#fff', fontFamily: 'inherit',
  }

  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', gap: 14, flex: 1, minHeight: 0 }}>
      {/* 左：上传 + 密码 + 文件清单 */}
      <div style={{
        width: 460, minWidth: 300, maxWidth: 540, flexShrink: 0, alignSelf: 'flex-start',
        background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, padding: 20,
        display: 'flex', flexDirection: 'column', gap: 13,
      }}>
        <div>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.text }}>上传压缩包 / 文本</div>
          <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>支持带密码的 .zip 和 .txt 文本，拖进来即自动解析，全在本地完成</div>
        </div>

        <div
          onDragOver={(e) => { e.preventDefault(); setDragOn(true) }}
          onDragLeave={() => setDragOn(false)}
          onDrop={(e) => { e.preventDefault(); setDragOn(false); pick(e.dataTransfer?.files?.[0]) }}
          style={{
            position: 'relative', border: `1.5px dashed ${(dragOn || hoverOn) ? C.accent : '#cdd6c4'}`,
            borderRadius: 12, padding: '24px 16px', textAlign: 'center',
            background: dragOn ? '#f2f7ee' : hoverOn ? 'rgba(75,125,67,0.05)' : '#fbfcf9',
            boxShadow: (dragOn || hoverOn) ? '0 8px 22px rgba(75,125,67,0.12)' : 'none',
            transform: hoverOn && !dragOn ? 'translateY(-1px)' : 'none',
            transition: 'all .18s ease',
          }}
          onMouseEnter={() => setHoverOn(true)}
          onMouseLeave={() => setHoverOn(false)}
        >
          <input
            ref={fileRef}
            type="file"
            accept=".zip,.txt,.csv,.tsv,.log,.dat,.json,.md,application/zip,text/plain"
            onChange={(e) => pick(e.target.files?.[0])}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', opacity: 0, cursor: 'pointer', zIndex: 2 }}
          />
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke={file ? C.accent : '#b7c2ae'} strokeWidth="1.7"
            strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block', margin: '0 auto 8px' }}>
            <path d="M12 16V4" /><path d="M8 8l4-4 4 4" /><path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />
          </svg>
          <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginBottom: 3 }}>
            {file ? file.name : (lastZipName ? `${lastZipName}（上次解析的）` : '点这里选 zip / txt，或直接拖进来')}
          </div>
          <div style={{ fontSize: 11.5, color: C.muted }}>
            {file ? `${(file.size / 1024).toFixed(0)} KB${isTextName(file.name) ? ' · 文本已自动解析' : ''}` : (lastZipName ? '结果已从本机恢复，点这里可换包' : 'rar / 7z 请先转成 zip；txt 拖进来即解析')}
          </div>
        </div>

        <div>
          <label style={labelStyle}>
            {file && isTextName(file.name)
              ? '解压密码（文本文件无需密码，拖进来已自动解析）'
              : `解压密码${needPwd ? '（这个包需要密码）' : '（没密码留空）'}`}
          </label>
          <div style={{ display: 'flex', gap: 8 }}>
            <input
              type="text"
              value={pwd}
              onChange={(e) => setPwd(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter' && file && !isTextName(file.name)) run(file, pwd) }}
              placeholder="输入密码"
              style={{ ...fieldStyle, flex: 1 }}
            />
            <button
              type="button"
              onClick={() => { if (file) run(file, pwd) }}
              disabled={!file || busy || isTextName(file.name)}
              style={{ ...btnBase, background: file && !busy && !isTextName(file.name) ? C.accent : '#c9d2c3', color: '#fff', padding: '9px 14px', flexShrink: 0 }}
            >{busy ? '解压中…' : '解压'}</button>
          </div>
        </div>

        {(file || entries.length > 0) && (
          <button type="button" onClick={reset} style={{ ...ghostBtn, fontSize: 12, padding: '6px 12px', alignSelf: 'flex-start' }}>清空重来</button>
        )}

        {entries.length > 0 && (
          <div>
            <label style={labelStyle}>包内文件（{entries.length}）</label>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {entries.slice(0, 8).map((e) => (
                <div key={e.name} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => openEntry(e.name)}
                    style={{
                      flex: 1, minWidth: 0, textAlign: 'left', border: 'none', background: 'none', padding: 0,
                      cursor: 'pointer', fontFamily: 'inherit', fontSize: 11.5,
                      color: e.name === active ? C.text : C.muted,
                      fontWeight: e.name === active ? 700 : 400,
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}
                    title="点这个文件换成解析它"
                  >{e.name}</button>
                  <span style={{ flexShrink: 0, color: '#a9b3a3', fontSize: 11.5 }}>{e.size ? `${(e.size / 1024).toFixed(0)}KB` : ''}</span>
                  {isTextName(e.name) && (
                    <button
                      type="button"
                      onClick={() => downloadText(e.name)}
                      title="下载解压好的 txt 文件"
                      style={{
                        flexShrink: 0, border: '1px solid #dfe7d8', background: '#fbfdf9', color: '#5f7355',
                        borderRadius: 7, padding: '3px 8px', fontSize: 11.5, cursor: 'pointer',
                        fontFamily: 'inherit', fontWeight: 600, lineHeight: 1.5,
                      }}
                    >下载</button>
                  )}
                </div>
              ))}
              {entries.length > 8 && <div style={{ fontSize: 11.5, color: '#a9b3a3' }}>还有 {entries.length - 8} 个…</div>}
            </div>
          </div>
        )}

        {(err || msg) && (
          <div style={{
            fontSize: 12, lineHeight: 1.7, padding: '8px 10px', borderRadius: 10,
            background: err ? '#fff7e8' : '#f2f7ee', color: err ? '#b45309' : '#3f6b2f',
            border: `1px solid ${err ? '#f0dfbc' : '#dbe8d2'}`,
          }}>{err || msg}</div>
        )}

        <div style={{ fontSize: 11.5, color: '#a3ad9c', lineHeight: 1.7, marginTop: 'auto' }}>
          解压和解析都在本机浏览器里做，压缩包不会上传。
        </div>
      </div>

      {/* 右：一行一条的记录列表（紧凑表格） */}
      <div style={{
        flex: '1 1 620px', minWidth: 0, background: C.card, border: `1px solid ${C.line}`,
        borderRadius: 14, display: 'flex', flexDirection: 'column', overflow: 'hidden', minHeight: 260,
        position: 'relative',
      }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: '11px 14px',
          borderBottom: `1px solid ${C.line}`, flexWrap: 'wrap',
        }}>
          <span style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>解析结果</span>
          <span style={{
            fontSize: 11, fontWeight: 700, color: '#4a7238', background: '#eef5e8',
            borderRadius: 20, padding: '1.5px 9px',
          }}>{records.length ? (kw ? `${shown.length} / ${records.length}` : `${records.length} 条`) : '待上传'}</span>
          <div style={{ flex: 1 }} />
          <div style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#a6b19f" strokeWidth="2.4" strokeLinecap="round"
              style={{ position: 'absolute', left: 8, pointerEvents: 'none' }}>
              <circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" />
            </svg>
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜码 / 链接"
              style={{
                width: 150, padding: '5px 26px 5px 25px', fontSize: 12, color: C.text,
                border: `1px solid ${C.line}`, borderRadius: 8, outline: 'none',
                background: '#fbfcf9', fontFamily: 'inherit',
              }}
            />
            {q && (
              <button
                type="button"
                onClick={() => setQ('')}
                title="清空搜索"
                style={{
                  position: 'absolute', right: 4, width: 18, height: 18, border: 'none', borderRadius: 9,
                  background: '#eceee8', color: '#7c8a76', cursor: 'pointer', fontSize: 11,
                  lineHeight: '18px', padding: 0,
                }}
              >×</button>
            )}
          </div>
          {/* 顶部两个批量按钮也放大一档（用户要求「操作按钮加大一点」）：原来 5×11、12px 偏小 */}
          <button type="button" onClick={copyAll} disabled={!records.length}
            style={{ ...ghostBtn, padding: '7px 14px', fontSize: 13, opacity: records.length ? 1 : 0.5 }}>复制全部</button>
          <button type="button" onClick={copyAllLinks} disabled={!records.length}
            style={{ ...ghostBtn, padding: '7px 14px', fontSize: 13, opacity: records.length ? 1 : 0.5 }}>复制全部链接</button>
        </div>

        {!records.length ? (
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 30, minHeight: 320 }}>
            <div style={{ textAlign: 'center' }}>
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#c8d0c0" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: 10 }}>
                <path d="M21 8v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8" /><rect x="8" y="2" width="8" height="6" rx="1" /><path d="M3 8h18" />
              </svg>
              <div style={{ fontSize: 13.5, color: C.muted }}>左边传 zip 解开后，这里一行一条列出</div>
              <div style={{ fontSize: 12, color: '#b3bcab', marginTop: 5 }}>码 / 链接 / 二维码，都能单独复制</div>
            </div>
          </div>
        ) : (
          <div ref={listRef} onScroll={(e) => setScrolled(Math.max(window.scrollY || 0, e.currentTarget.scrollTop) > 320)} style={{ overflow: 'auto', flex: 1, minHeight: 0 }}>
            {/* 表头（滚动时贴顶）。
                列序：二维码(100×100) → 码 → 链接 → 复制（用户要求最右 # 列改成复制按钮，不再显示行号）。
                二维码放最左当视觉锚点；整行复制按钮独立成列，一眼就能找到。 */}
            <div style={{
              display: 'grid', gridTemplateColumns: '104px 250px minmax(0,1fr) 64px', gap: 12,
              alignItems: 'center', padding: '6px 14px', position: 'sticky', top: 0, zIndex: 2,
              background: '#f4f7f0', borderBottom: `1px solid ${C.line}`,
              fontSize: 10.5, fontWeight: 700, color: '#93a08c', letterSpacing: 0.4,
            }}>
              <div style={{ textAlign: 'center' }}>二维码</div>
              <div>码</div>
              <div>链接</div>
              <div style={{ textAlign: 'center' }}>复制</div>
            </div>

            {shown.map((r) => (
              <div
                key={r.id}
                onMouseEnter={() => setHoverId(r.id)}
                onMouseLeave={() => setHoverId(0)}
                style={{
                  display: 'grid', gridTemplateColumns: '104px 250px minmax(0,1fr) 64px', gap: 12,
                  alignItems: 'center', padding: '4px 14px',
                  borderBottom: '1px solid #f4f6f1',
                  background: hoverId === r.id ? '#f7faf3' : 'transparent',
                }}
              >
                {shas[r.id]?.dataUrl ? (
                  <button
                    type="button"
                    onClick={() => setPreviewIdx(shown.findIndex((x) => x.id === r.id))}
                    title="点开看大图（可左右切换）"
                    style={{
                      padding: 0, border: `1px solid ${C.line}`, borderRadius: 6, background: '#fff',
                      cursor: 'zoom-in', lineHeight: 0, justifySelf: 'center',
                    }}
                  >
                    <img
                      src={shas[r.id].dataUrl}
                      alt=""
                      style={{ width: 100, height: 100, display: 'block', borderRadius: 6 }}
                    />
                  </button>
                ) : (
                  <div style={{
                    width: 100, height: 100, justifySelf: 'center', borderRadius: 6,
                    border: `1px dashed ${C.line}`, display: 'flex', alignItems: 'center',
                    justifyContent: 'center', fontSize: 10, color: '#b3bcab',
                  }}>出码</div>
                )}

                <div
                  title={r.code || ''}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 6, minWidth: 0,
                    fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace',
                    fontSize: 12, fontWeight: 600, color: '#25311f', letterSpacing: 0.2,
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0 }}>
                    {r.code || <span style={{ color: '#cfd6ca', fontWeight: 400 }}>—</span>}
                  </span>
                  {/* 码后面就地放一个「复制这个码」（用户要求）：不用再跑到最右那一列去找；
                      常驻淡显，鼠标移到这一行时变实，不挡码的阅读。
                      尺寸 30px（用户反馈「操作按钮加大一点」）：24px 太小，鼠标要瞄半天。 */}
                  {r.code ? (
                    <span
                      style={{
                        flexShrink: 0, display: 'inline-flex', lineHeight: 0,
                        opacity: hoverId === r.id ? 1 : 0.72, transition: 'opacity .12s',
                      }}
                    >
                      <IconMini title="复制这个码" size={30} onClick={() => copyText(r.code, '已复制码')}>
                        <rect x="9" y="9" width="11" height="11" rx="2" />
                        <path d="M5 15V6a2 2 0 0 1 2-2h7" />
                      </IconMini>
                    </span>
                  ) : null}
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                  <a
                    href={r.url}
                    target="_blank"
                    rel="noreferrer"
                    title={r.url}
                    style={{
                      display: 'block', minWidth: 0, fontSize: 11.5, color: '#44703a', textDecoration: 'none',
                      overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                    }}
                  >{r.url}</a>
                </div>

                {/* 整行复制按钮（用户要求最右 # 列改成复制按钮）：一次拿走「码,链接」，
                    格式与原 txt 一致，粘回文本/表格都能直接用 */}
                <button
                  type="button"
                  title="复制这一行（码,链接）"
                  onClick={() => copyText(r.raw || [r.code, r.url].filter(Boolean).join(','), '已复制这一行')}
                  style={{ ...ghostBtn, padding: '5px 9px', fontSize: 12, whiteSpace: 'nowrap', justifySelf: 'center' }}
                >复制</button>
              </div>
            ))}

            {!shown.length && (
              <div style={{ padding: '26px 14px', textAlign: 'center', fontSize: 12, color: '#a9b3a3' }}>
                没找到含「{q}」的记录
              </div>
            )}

            {notes.length > 0 && (
              <div style={{
                padding: '9px 14px', fontSize: 11, color: '#adb6a6', lineHeight: 1.75,
                background: '#fbfcf9', borderTop: `1px solid ${C.line}`,
              }}>
                <span style={{ fontWeight: 700 }}>说明行</span>（{notes.length}）：{notes.slice(0, 4).join('　·　')}{notes.length > 4 ? ' …' : ''}
              </div>
            )}
          </div>
        )}

        {/* 回到顶部（用户要求）：300 条翻下来回顶太远。滚过一屏才浮出来，
            用 fixed 钉在视口右下角 —— 这条列表在内容多时是整页滚动，钉卡片内会跟着滚走 */}
        {scrolled && (
          <button
            type="button"
            onClick={() => {
              window.scrollTo({ top: 0, behavior: 'smooth' })
              listRef.current?.scrollTo({ top: 0, behavior: 'smooth' })
            }}
            title="回到顶部"
            aria-label="回到顶部"
            style={{
              position: 'fixed', right: 26, bottom: 26, width: 46, height: 46, borderRadius: 23,
              border: '1px solid #d6e2cd', background: '#ffffff', color: '#4c6b3c', cursor: 'pointer',
              boxShadow: '0 6px 18px rgba(60, 80, 50, .2)', display: 'flex', alignItems: 'center',
              justifyContent: 'center', zIndex: 60, padding: 0,
            }}
          >
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3"
              strokeLinecap="round" strokeLinejoin="round">
              <path d="M12 19V6" /><path d="M5 12l7-7 7 7" />
            </svg>
          </button>
        )}
      </div>

      {/* 二维码大图预览（用户要求「点击二维码可以预览，切换上一个下一个」）：
          点遮罩或 × 关闭，← → 也能翻；下载 600px 从行内挪到这里，看清楚了再决定下不下 */}
      {previewRec && (
        <div
          onClick={() => setPreviewIdx(-1)}
          style={{
            position: 'fixed', inset: 0, background: 'rgba(24, 32, 20, .55)', zIndex: 90,
            display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: 'min(780px, 94vw)', maxWidth: '100%', maxHeight: '94vh', overflow: 'auto',
              background: '#fff', borderRadius: 18,
              padding: '18px 22px 22px', boxShadow: '0 26px 70px rgba(20, 30, 16, .32)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
              <span style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>二维码预览</span>
              <span style={{
                fontSize: 11, fontWeight: 700, color: '#4a7238', background: '#eef5e8',
                borderRadius: 20, padding: '1.5px 9px',
              }}>{previewIdx + 1} / {shown.length}</span>
              <div style={{ flex: 1 }} />
              <button
                type="button"
                onClick={() => setPreviewIdx(-1)}
                title="关闭（Esc）"
                style={{
                  border: 'none', background: '#f2f4ee', color: '#7c8a76', width: 26, height: 26,
                  borderRadius: 13, cursor: 'pointer', fontSize: 15, lineHeight: 1, padding: 0,
                }}
              >×</button>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
              <button
                type="button"
                onClick={goPrev}
                title="上一个（←）"
                aria-label="上一个"
                style={navBtn}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
                  strokeLinecap="round" strokeLinejoin="round"><path d="M15 5l-7 7 7 7" /></svg>
              </button>

              <div style={{
                width: 'min(560px, 70vw)', height: 'min(560px, 70vw)', border: `1px solid ${C.line}`, borderRadius: 12,
                display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#fff', flexShrink: 0,
              }}>
                {bigShas[previewRec.url] ? (
                  <img src={bigShas[previewRec.url]} alt="" style={{ width: 'calc(100% - 20px)', height: 'calc(100% - 20px)', display: 'block' }} />
                ) : (
                  <span style={{ fontSize: 12.5, color: '#b3bcab' }}>出码中…</span>
                )}
              </div>

              <button
                type="button"
                onClick={goNext}
                title="下一个（→）"
                aria-label="下一个"
                style={navBtn}
              >
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4"
                  strokeLinecap="round" strokeLinejoin="round"><path d="M9 5l7 7-7 7" /></svg>
              </button>
            </div>

            <div style={{ marginTop: 12, display: 'flex', flexDirection: 'column', gap: 5 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 0 }}>
                <span style={{
                  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 14,
                  fontWeight: 700, color: '#25311f', letterSpacing: 0.3,
                }}>{previewRec.code}</span>
                <IconMini title="复制这个码" size={26} onClick={() => copyText(previewRec.code, '已复制码')}>
                  <rect x="9" y="9" width="11" height="11" rx="2" />
                  <path d="M5 15V6a2 2 0 0 1 2-2h7" />
                </IconMini>
              </div>
              <a
                href={previewRec.url}
                target="_blank"
                rel="noreferrer"
                title={previewRec.url}
                style={{
                  fontSize: 11.5, color: '#44703a', textDecoration: 'none',
                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                }}
              >{previewRec.url}</a>
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 13 }}>
              <button
                type="button"
                onClick={() => copyText(previewRec.raw || [previewRec.code, previewRec.url].filter(Boolean).join(','), '已复制这一行')}
                style={{ ...ghostBtn, flex: 1, padding: '8px 12px', fontSize: 12.5 }}
              >复制这一行</button>
              <button
                type="button"
                onClick={() => downloadQr(previewRec)}
                style={{ ...ghostBtn, flex: 1, padding: '8px 12px', fontSize: 12.5 }}
              >下载 600px PNG</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export function QrDecodePage() {
  const { show } = useToast()
  // 独立页：挂上 qr-mode 去掉工作台的侧边栏留白（否则桌面宽度下左边一大条空白）
  useEffect(() => {
    document.body.classList.add('qr-mode')
    return () => document.body.classList.remove('qr-mode')
  }, [])
  const [hist, setHist] = useState(loadHistory)   // 已解出来的（持久化到本地）
  const [live, setLive] = useState([])           // 本次解码中 / 解失败的（不持久化）
  const [banner, setBanner] = useState('')       // 整批都没解出来时的提示
  // 常驻状态行：每次操作（拖 / 选 / 粘贴）都写一条，肉眼能看出「到底收没收到、卡在哪一步」
  const [status, setStatus] = useState(null)     // { msg, kind: 'busy' | 'ok' | 'err' }
  // 常驻诊断：这一行不管有没有操作都显示，用来确认「页面是新版」「事件到底有没有进来」
  const [evtCount, setEvtCount] = useState(0)    // 收到过几次拖拽/粘贴/选图
  const [busy, setBusy] = useState(false)
  const [dragOn, setDragOn] = useState(false)
  const [hoverOn, setHoverOn] = useState(false)
  const [mode, setMode] = useState('decode')   // decode = 图片解码 / generate = 文本生码 / zip = 压缩包解析
  const modeRef = useRef(mode)
  modeRef.current = mode
  const fileRef = useRef(null)

  const writeHist = (next) => {
    setHist(next)
    if (!saveHistory(next)) show('本地存储写入失败（可能空间已满），这次结果只在本次打开期间有效', 'error')
  }

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      show('已复制', 'success')
    } catch {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const done = document.execCommand('copy')
      document.body.removeChild(ta)
      show(done ? '已复制' : '复制失败，请手动选中复制', done ? 'success' : 'error')
    }
  }

  const addFiles = async (fileList) => {
    setEvtCount((n) => n + 1)
    const all = [...fileList]
    const files = all.filter(isImageFile)
    const detail = all.map((f) => `${f.name || '粘贴的图片'}（${Math.round((f.size || 0) / 1024)}KB${f.type ? '，' + f.type : '，类型未知'}）`).join('、')
    if (files.length === 0) {
      setStatus({ msg: all.length > 0 ? `收到 ${all.length} 个文件，但没有一个是图片：${detail}` : '没收到任何文件（拖拽要拖图片文件；从网页直接拖来的链接请先另存为图片）', kind: 'err' })
      show(all.length > 0 ? '只支持图片文件（png / jpg / webp 等）' : '没收到图片（拖拽要拖图片文件，从别处拖来的链接请先另存为图片）', 'error')
      return
    }
    setStatus({ msg: `收到 ${files.length} 张图片，正在解码…（${detail}）`, kind: 'busy' })
    try {
      await decodeBatch(files)
    } catch (e) {
      setBusy(false)
      setStatus({ msg: `解码出错：${e?.message || e}`, kind: 'err' })
      show(`解码出错：${e?.message || e}`, 'error')
      console.error('[二维码] 解码异常：', e)
    }
  }

  const decodeBatch = async (files) => {
    setBanner('')
    show(`已收到 ${files.length} 张图片，正在解码…`)
    const batch = files.map((f) => ({
      id: `live-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      text: '',
      name: f.name || '粘贴的图片',
      ts: Date.now(),
      state: 'pending',
      err: '',
      url: URL.createObjectURL(f),
    }))
    setLive((list) => [...batch, ...list])
    setBusy(true)

    const ok = []
    const fails = {}   // id → 失败原因（把真实错误显示出来，不再统一说「没找到」）
    for (let i = 0; i < files.length; i += 1) {
      const item = batch[i]
      try {
        const { text, thumb } = await decodeFile(files[i])
        if (text) ok.push({ text, name: item.name, ts: Date.now(), thumb: thumb || '' })
        else fails[item.id] = '这张图里没找到二维码'
      } catch (e) {
        fails[item.id] = e?.message || '解码失败'
        console.warn('[二维码] 解码失败：', e)
      }
    }

    // 解出来的从「进行中」列表移除（同时已进历史）；失败的留在列表里标红，可以手动删
    setLive((list) => list.map((r) => {
      if (fails[r.id]) return { ...r, state: 'fail', err: fails[r.id] }
      if (r.state === 'pending') return { ...r, state: 'done' }
      return r
    }))
    if (ok.length > 0) {
      const next = [...ok.map((o) => ({ id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`, ...o })), ...hist]
      const seen = new Set()
      const dedup = next.filter((h) => {
        if (seen.has(h.text)) return false
        seen.add(h.text)
        return true
      }).slice(0, HIST_MAX)
      writeHist(dedup)
    }
    setBusy(false)
    const failMsgs = Object.values(fails)
    if (ok.length > 0) {
      setStatus({ msg: `已解出 ${ok.length} 张${failMsgs.length ? `，${failMsgs.length} 张没解出来（${failMsgs.join('；')}）` : ''}`, kind: 'ok' })
      show(ok.length > 1 ? `已解得 ${ok.length} 张` : '已解出来，结果在下面列表里', 'success')
    } else {
      setStatus({ msg: `一张都没解出来：${failMsgs.join('；') || '图里没有二维码'}`, kind: 'err' })
      setBanner('没解出二维码：换张更清晰的图，或者裁到只剩二维码再试')
    }
  }

  const onPick = (e) => {
    // 先把 FileList 拷成普通数组再清空 input：FileList 是活的，先 value='' 会把它清空，
    // 导致「选了图但什么都没发生」（触发 0 次）
    const files = [...(e.target.files || [])]
    e.target.value = ''
    if (files.length) addFiles(files)
  }

  // 整页都能拖：用户把图丢在页面任何位置都算数（原来只认上传框那一小块，
  // 丢偏了完全没反应，用户会以为功能坏了）。用 ref 存最新 addFiles，避免闭包拿到旧 hist。
  const addFilesRef = useRef(addFiles)
  addFilesRef.current = addFiles
  useEffect(() => {
    const onDrop = async (e) => {
      const dt = e.dataTransfer
      if (!dt) return
      const files = [...(dt.files || [])]
      e.preventDefault()
      e.stopPropagation()
      setDragOn(false)
      // 「压缩包解析」模式下，整页拖进来的 zip / txt 交给解析面板，
      // 不要被下面的图片解码逻辑吃掉（capture 阶段拦下，面板自己的 onDrop 收不到）
      if (modeRef.current === 'zip') {
        if (files.length > 0 && zipDropHandler) { zipDropHandler(files[0]); return }
        if (files.length > 0) {
          setStatus({ msg: '解析面板还没准备好，请稍后再拖一次', kind: 'err' })
          return
        }
      }
      if (files.length > 0) { addFilesRef.current(files); return }
      // 从浏览器 / 聊天窗口拖过来的往往不是文件，而是图片链接：取出来下载成 File 再解
      const uri = dt.getData('text/uri-list') || ''
      const html = dt.getData('text/html') || ''
      const plain = dt.getData('text/plain') || ''
      const src = (html.match(/src=["']([^"']+)["']/i) || [])[1]
        || uri.split('\n').map((x) => x.trim()).find((x) => x.startsWith('http'))
        || (plain.startsWith('http') ? plain.trim() : '')
      if (!src) {
        setEvtCount((n) => n + 1)
        setStatus({ msg: '页面收到了这次拖拽，但里面没有图片文件（拖的是文字或别的对象），请拖图片文件本身，或点上传框选图', kind: 'err' })
        return
      }
      setStatus({ msg: `拖进来的是图片链接，正在下载：${src.slice(0, 120)}`, kind: 'busy' })
      try {
        const r = await fetch(src)
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const blob = await r.blob()
        addFilesRef.current([new File([blob], 'dropped-image', { type: blob.type || 'image/png' })])
      } catch (err) {
        setEvtCount((n) => n + 1)
        setStatus({ msg: `图片链接读不到（${err?.message || err}，多半是防盗链）：请先把图另存到电脑再拖进来`, kind: 'err' })
      }
    }
    const onDragOver = (e) => {
      if ([...(e.dataTransfer?.types || [])].includes('Files')) {
        e.preventDefault()
        setDragOn(true)
      }
    }
    const onDragLeave = (e) => { if (e.target === document.documentElement) setDragOn(false) }
    window.addEventListener('drop', onDrop, true)
    window.addEventListener('dragover', onDragOver, true)
    window.addEventListener('dragleave', onDragLeave, true)
    return () => {
      window.removeEventListener('drop', onDrop, true)
      window.removeEventListener('dragover', onDragOver, true)
      window.removeEventListener('dragleave', onDragLeave, true)
    }
  }, [])

  // Ctrl+V 粘贴截图
  useEffect(() => {
    const onPaste = (e) => {
      const files = [...(e.clipboardData?.files || [])]
      if (files.length > 0) {
        e.preventDefault()
        addFilesRef.current(files)
      } else {
        setStatus({ msg: '粘贴板里没有图片（复制的是文字/链接时解不了，请截屏后再粘）', kind: 'err' })
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hist])

  useEffect(() => () => { live.forEach((r) => r.url && URL.revokeObjectURL(r.url)) }, [])

  const delOne = (id) => { setLive((list) => list.filter((r) => r.id !== id)); writeHist(hist.filter((h) => h.id !== id)) }
  const clearAll = () => { writeHist([]); setLive([]); setBanner(''); show('已清空解码记录', 'success') }

  const pendingCount = live.filter((r) => r.state === 'pending').length
  const rows = [...live.filter((r) => r.state !== 'done'), ...hist]

  return (
    <div style={{
      minHeight: '100vh', background: C.bg, padding: '26px 34px 26px', boxSizing: 'border-box',
      fontFamily: '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif',
      display: 'flex', flexDirection: 'column',
    }}>
      {/* 内容整体居中：宽屏下贴左会让右边空一大条，改成两侧等分留白；
          纵向 flex + flex:1，让面板撑到视口底部，不留下面那一大片空白 */}
      <div style={{ maxWidth: 1320, margin: '0 auto', width: '100%', flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, flexWrap: 'wrap', marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 22, fontWeight: 800, color: C.text, letterSpacing: 0.4 }}>二维码工具</div>
            <div style={{ fontSize: 12.5, color: C.muted, marginTop: 5 }}>
              {mode === 'decode'
                ? `左边上传图片（可多张），右边看解码结果 · 本地解码、图片不上传 · 共 ${rows.length} 条`
                : mode === 'generate'
                  ? '输入文字或链接，右边实时生成二维码，可下载 PNG · 全程本地生成'
                  : '上传带密码的 zip，解开后一行一条列出码和链接，各带二维码 · 本地解压'}
              {pendingCount > 0 ? `，${pendingCount} 张解码中…` : ''}
            </div>
          </div>
          <div style={{ flex: 1 }} />
          {busy && mode === 'decode' && <span style={{ fontSize: 12, color: C.muted }}>解码中…</span>}
        </div>

        {/* 两个模式切换：图片解码 / 文本生码 */}
        <div style={{ display: 'flex', gap: 6, marginBottom: 14 }}>
          {[{ id: 'decode', label: '图片解码' }, { id: 'generate', label: '文本生码' }, { id: 'zip', label: '压缩包解析' }].map((t) => {
            const on = mode === t.id
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setMode(t.id)}
                style={{
                  fontSize: 12.5, fontWeight: 700, padding: '7px 16px', borderRadius: 999,
                  cursor: 'pointer', fontFamily: 'inherit',
                  border: on ? 'none' : `1px solid ${C.line}`,
                  background: on ? C.accent : '#fff',
                  color: on ? '#fff' : C.muted,
                }}
              >{t.label}</button>
            )
          })}
        </div>

        {/* 解码视图：左右布局（左上传、右结果），窄屏自动换成上下 */}
        {mode === 'zip' ? <ZipParsePanel /> : mode === 'generate' ? <QrGeneratePanel /> : (
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'stretch', gap: 14, flex: 1, minHeight: 0 }}>
          {/* 左：上传区（竖排：图标在上、说明在下） */}
          <div
            style={{
              position: 'relative',
              border: `1.5px dashed ${(dragOn || hoverOn) ? C.accent : '#cdd6c4'}`,
              background: dragOn ? 'rgba(75,125,67,0.08)' : hoverOn ? 'rgba(75,125,67,0.035)' : C.card,
              boxShadow: (dragOn || hoverOn) ? '0 10px 26px rgba(75,125,67,0.13)' : 'none',
              transform: hoverOn && !dragOn ? 'translateY(-2px)' : 'none',
              borderRadius: 14,
              padding: '28px 24px',
              width: 460, minWidth: 300, maxWidth: 540, flexShrink: 0,
              minHeight: 330, alignSelf: 'flex-start',
              display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
              textAlign: 'center', gap: 16,
              cursor: 'pointer', transition: 'all .18s ease',
            }}
            onMouseEnter={() => setHoverOn(true)}
            onMouseLeave={() => setHoverOn(false)}
          >
            {/* 真·文件输入框铺满整块（透明）：点这块区域的任何位置都会直接唤起系统选图窗口。
                原来靠 div 的 onClick 里调 input.click()，一旦被浏览器拦掉就完全没反应，用户以为坏了。 */}
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              multiple
              onChange={onPick}
              title="选择二维码图片（可多选）"
              aria-label="选择二维码图片"
              style={{
                position: 'absolute', left: 0, top: 0, width: '100%', height: '100%',
                opacity: 0, cursor: 'pointer', zIndex: 2, border: 'none', padding: 0, margin: 0,
              }}
            />
            <div style={{
              width: 72, height: 72, borderRadius: '50%', background: hoverOn || dragOn ? 'rgba(75,125,67,0.16)' : 'rgba(75,125,67,0.1)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              transform: hoverOn && !dragOn ? 'scale(1.08)' : 'scale(1)',
              transition: 'all .18s ease',
            }}>
              <svg width="36" height="36" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
              </svg>
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: C.text }}>把图片拖到这里</div>
              <div style={{ fontSize: 13, color: C.muted, marginTop: 6, lineHeight: 1.7 }}>
                或点这块区域选图 · 截图后直接 <b style={{ color: C.text }}>Ctrl+V</b> 粘贴 · 一次传多张可批量解码
              </div>
              {banner && (
                <div style={{ marginTop: 8, fontSize: 12, color: '#b45309', background: '#fff7e8', borderRadius: 8, padding: '5px 10px', display: 'inline-block', lineHeight: 1.6 }}>
                  {banner}
                </div>
              )}
            </div>
            <div style={{ fontSize: 11.5, color: '#a3ad9c', lineHeight: 1.7, marginTop: 'auto' }}>
              只解二维码（不含一维条形码）。识别不出来通常是码太小或被压缩糊了，裁到只剩二维码再试。
            </div>
          </div>

          {/* 右：结果列表（吃掉剩余宽度） */}
          <div style={{ flex: '1 1 520px', minWidth: 0, background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 14px 10px', borderBottom: `1px solid ${C.line}` }}>
              <span style={{ fontSize: 13.5, fontWeight: 800, color: C.text }}>解码结果</span>
              <span style={{ fontSize: 11.5, color: C.muted }}>{rows.length > 0 ? `${rows.length} 条` : ''}</span>
              <div style={{ flex: 1 }} />
              <button
                style={{ ...ghostBtn, padding: '5px 12px', fontSize: 12, color: C.muted, opacity: rows.length === 0 ? 0.5 : 1 }}
                onClick={clearAll}
                disabled={rows.length === 0}
              >清空</button>
            </div>

            <div style={{
              padding: '8px 14px', fontSize: 12, lineHeight: 1.7, wordBreak: 'break-all',
              borderBottom: `1px solid ${C.line}`,
              background: !status ? '#f7f8f5' : status.kind === 'err' ? '#fff7e8' : status.kind === 'ok' ? '#f2f8ef' : '#f7f8f5',
              color: !status ? C.muted : status.kind === 'err' ? '#b45309' : status.kind === 'ok' ? '#3f6b39' : C.muted,
            }}>
              {status ? status.msg : '还没收到图片：拖、Ctrl+V、或点上面的框选图，结果会写在这一行'}
              <span style={{ color: '#b3bcab' }}>{`　·　触发 ${evtCount} 次 · 诊断版 v3`}</span>
            </div>

            {rows.length === 0 ? (
              <div style={{ padding: '46px 20px 52px', textAlign: 'center' }}>
                <svg width="42" height="42" viewBox="0 0 24 24" fill="none" stroke="#c8d0c0" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: 10 }}>
                  <rect x="3" y="3" width="18" height="18" rx="4" />
                  <path d="M8 12h8M12 8v8" opacity="0.55" />
                </svg>
                <div style={{ fontSize: 13.5, color: C.muted }}>暂无解码记录</div>
                <div style={{ fontSize: 12, color: '#b3bcab', marginTop: 5, lineHeight: 1.8 }}>
                  把图片拖进上面的框，解出来的码会一条条显示在这里<br />（记录只存本机浏览器）
                </div>
              </div>
            ) : (
              <div style={{ padding: '4px 4px 8px', maxHeight: 'calc(100vh - 300px)', overflowY: 'auto' }}>
                {rows.map((r) => (
                  <div
                    key={r.id}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 12,
                      padding: '12px 10px', borderBottom: `1px solid ${C.line}`,
                    }}
                  >
                    <div style={{ width: THUMB, height: THUMB, borderRadius: 8, overflow: 'hidden', flexShrink: 0, background: '#f6f7f4', border: `1px solid ${C.line}` }}>
                      {r.thumb || r.url ? (
                        <img src={r.thumb || r.url} alt="" style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }} />
                      ) : null}
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      {r.state === 'fail' ? (
                        <div style={{ fontSize: 12.5, color: '#b45309' }}>{r.err || '没识别出来'}　<span style={{ color: C.muted }}>{r.name}</span></div>
                      ) : r.state === 'pending' ? (
                        <div style={{ fontSize: 12.5, color: C.muted }}>正在解码…　{r.name}</div>
                      ) : (
                        <div style={{
                          fontSize: 13, lineHeight: 1.65, color: '#1b2a19',
                          wordBreak: 'break-all', whiteSpace: 'pre-wrap', userSelect: 'text',
                        }}>{r.text}</div>
                      )}
                      <div style={{ fontSize: 11.5, color: '#a9b3a3', marginTop: 5 }}>{fmtClock(r.ts)}</div>
                    </div>
                    {r.state !== 'fail' && r.state !== 'pending' && (
                      <IconBtn title="复制内容" onClick={() => copy(r.text)}><CopyIcon /></IconBtn>
                    )}
                    <IconBtn title="删除这条" danger onClick={() => delOne(r.id)}><TrashIcon /></IconBtn>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        )}
      </div>
    </div>
  )
}
