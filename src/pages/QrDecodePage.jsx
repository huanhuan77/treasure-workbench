import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../components/Toast'

// 二维码解码（独立页面，和年度备忘录一样刻意不挂在 PC 侧边栏框架里）
// 本地图片 → 浏览器内解码，不联网、不上传。
// 支持：点击选图（可多选）/ 拖拽 / Ctrl+V 粘贴截图，批量一起解，结果逐条列出并可复制。
// 解码器用 jsQR（public/vendor/jsqr.js，经典脚本挂到 window.jsQR），
// 放 public 而不是 npm 依赖：这台机器 pnpm store 版本不同，装新包会动到整棵依赖树。
const QR_SRC = () => `${import.meta.env.BASE_URL}vendor/jsqr.js`

let qrLoading = null
function loadJsQR() {
  if (window.jsQR) return Promise.resolve(window.jsQR)
  if (qrLoading) return qrLoading
  qrLoading = new Promise((resolve, reject) => {
    const s = document.createElement('script')
    s.src = QR_SRC()
    s.async = true
    s.onload = () => (window.jsQR ? resolve(window.jsQR) : reject(new Error('解码器加载失败')))
    s.onerror = () => reject(new Error('解码器加载失败'))
    document.head.appendChild(s)
  })
  return qrLoading
}

const MAX_SIDE = 2200   // 超大图先缩到 2200px，避免解码卡死

// 最近解码：只存本地 localStorage（用户要求不进云备份），只记文字，不存图片，免得把存储撑爆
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
  } catch { return false }
}

const fmtTime = (ts) => {
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const pad2 = (n) => String(n).padStart(2, '0')
  const hm = `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
  const sameDay = d.toDateString() === now.toDateString()
  if (sameDay) return `今天 ${hm}`
  const y = new Date(now.getTime() - 86400000)
  if (d.toDateString() === y.toDateString()) return `昨天 ${hm}`
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${hm}`
}

const readImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.onload = () => { resolve({ img, url }) }
  img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('图片打不开')) }
  img.src = url
})

// 一张图尝试多个尺度/通道，尽量把码解出来
async function decodeFile(file) {
  const { img } = await readImage(file)
  const jsQR = await loadJsQR()
  const base = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight))
  const scales = [base, base * 0.5].filter((v, i, a) => v > 0.08 && a.indexOf(v) === i)
  let lastCanvasSize = null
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
    lastCanvasSize = { w, h }
    if (res?.data) return { text: res.data, size: lastCanvasSize }
  }
  return { text: '', size: lastCanvasSize }
}

const fmtSize = (n) => (n >= 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

export function QrDecodePage() {
  const { show } = useToast()
  const navigate = useNavigate()
  const [rows, setRows] = useState([])     // { id, name, url, size, text, state }
  const [busy, setBusy] = useState(false)
  const [hist, setHist] = useState(loadHistory)
  const [dragOn, setDragOn] = useState(false)
  const fileRef = useRef(null)
  const rowsRef = useRef([])
  rowsRef.current = rows

  const patch = (id, next) => {
    setRows((list) => list.map((r) => (r.id === id ? { ...r, ...next } : r)))
  }

  const addFiles = async (fileList) => {
    const files = [...fileList].filter((f) => f && f.type.startsWith('image/'))
    if (files.length === 0) {
      show(files.length === 0 && fileList.length > 0 ? '只支持图片文件（png / jpg / webp 等）' : '没选到图片', 'error')
      return
    }
    const items = files.map((f) => ({
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
      name: f.name || '粘贴的图片',
      url: URL.createObjectURL(f),
      size: f.size,
      text: '',
      state: 'pending',
      err: '',
    }))
    setRows((list) => [...list, ...items])
    setBusy(true)

    let ok = 0
    const decoded = []   // 这一批解出来的文字，用来写「最近解码」历史（patch 是异步的，别从 items 里读）
    for (let i = 0; i < files.length; i += 1) {
      const item = items[i]
      try {
        const { text } = await decodeFile(files[i])
        if (text) {
          ok += 1
          decoded.push({ text, name: item.name })
          patch(item.id, { text, state: 'ok' })
        } else {
          patch(item.id, { state: 'fail', err: '这张图里没找到二维码' })
        }
      } catch (e) {
        patch(item.id, { state: 'fail', err: e?.message || '解码失败' })
      }
    }
    setBusy(false)
    // 记进「最近解码」：同一条内容只保留最新一条，最多留 60 条（只存本地 localStorage）
    if (decoded.length > 0) {
      const nowTs = Date.now()
      const added = decoded.map((d, i) => ({
        id: `${nowTs.toString(36)}${i}-${Math.random().toString(36).slice(2, 6)}`,
        text: d.text,
        name: d.name,
        ts: nowTs,
      }))
      setHist((prev) => {
        const merged = [...added, ...prev]
        const seen = new Set()
        const dedup = merged.filter((h) => {
          if (seen.has(h.text)) return false
          seen.add(h.text)
          return true
        }).slice(0, HIST_MAX)
        saveHistory(dedup)
        return dedup
      })
    }
    show(
      ok > 0 ? `已解码 ${ok}/${files.length} 张` : '没解出二维码，试试更清晰的图、或裁到只剩二维码再解',
      ok > 0 ? 'success' : 'error',
    )
  }

  const onPick = (e) => {
    const files = e.target.files
    e.target.value = ''
    if (files?.length) addFiles(files)
  }

  // Ctrl+V 粘贴截图
  useEffect(() => {
    const onPaste = (e) => {
      const files = [...(e.clipboardData?.files || [])]
      if (files.length > 0) {
        e.preventDefault()
        addFiles(files)
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      show('已复制', 'success')
    } catch {
      // 老浏览器兜底：选中临时文本域复制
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

  const okRows = rows.filter((r) => r.state === 'ok')
  const copyAll = () => {
    if (okRows.length === 0) { show('还没有可复制的结果', 'error'); return }
    // 一条一行；只有一条时直接复制内容
    copy(okRows.length === 1 ? okRows[0].text : okRows.map((r) => r.text).join('\n'))
  }

  const clearHist = () => {
    setHist([])
    saveHistory([])
    show('已清空最近解码记录', 'success')
  }

  const clearAll = () => {
    rows.forEach((r) => r.url && URL.revokeObjectURL(r.url))
    setRows([])
  }

  useEffect(() => () => { rowsRef.current.forEach((r) => r.url && URL.revokeObjectURL(r.url)) }, [])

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
  const ghostBtn = {
    ...btnBase,
    background: '#fff',
    border: `1px solid ${C.line}`,
    color: C.text,
  }

  return (
    <div style={{ minHeight: '100vh', background: C.bg, padding: '26px 30px 44px', boxSizing: 'border-box', fontFamily: '-apple-system, "PingFang SC", "Microsoft YaHei", sans-serif' }}>
      <div style={{ maxWidth: 1200, margin: '0 auto' }}>
        {/* 页头 */}
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 14, flexWrap: 'wrap', marginBottom: 16 }}>
          <div>
            <div style={{ fontSize: 22, fontWeight: 800, color: C.text, letterSpacing: 0.4 }}>二维码解码</div>
            <div style={{ fontSize: 12.5, color: C.muted, marginTop: 5 }}>
              {rows.length === 0
                ? '拖进来或粘贴截图，支持一次多张批量解码（本地解码，图片不上传）'
                : `共 ${rows.length} 张 · 解出 ${okRows.length} 张${busy ? ' · 正在解码…' : ''}`}
            </div>
          </div>
          <div style={{ flex: 1 }} />
          <button style={{ ...ghostBtn, opacity: okRows.length === 0 ? 0.5 : 1 }} onClick={copyAll} disabled={okRows.length === 0}>复制全部结果</button>
          <button style={{ ...ghostBtn, opacity: rows.length === 0 ? 0.5 : 1 }} onClick={clearAll} disabled={rows.length === 0}>清空</button>
          <button
            style={{ ...btnBase, background: C.accent, color: '#fff', opacity: busy ? 0.7 : 1 }}
            onClick={() => fileRef.current?.click()}
            disabled={busy}
          >{busy ? '解码中…' : '＋ 选择图片'}</button>
          <button style={{ ...ghostBtn, color: C.muted }} onClick={() => navigate('/pc')}>返回工作台</button>
          <input ref={fileRef} type="file" accept="image/*" multiple hidden onChange={onPick} />
        </div>

        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          {/* 左：上传 + 本次结果 */}
          <div style={{ flex: '1 1 560px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              onClick={() => fileRef.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDragOn(true) }}
              onDragLeave={() => setDragOn(false)}
              onDrop={(e) => { e.preventDefault(); setDragOn(false); addFiles(e.dataTransfer.files) }}
              style={{
                border: `1.5px dashed ${dragOn ? C.accent : '#cdd6c4'}`,
                background: dragOn ? 'rgba(75,125,67,0.06)' : C.card,
                borderRadius: 14,
                padding: '30px 20px',
                textAlign: 'center',
                cursor: 'pointer',
                transition: 'all .15s ease',
              }}
            >
              <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={C.accent} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                <path d="M12 16V4" /><path d="m7 9 5-5 5 5" /><path d="M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3" />
              </svg>
              <div style={{ fontSize: 14.5, fontWeight: 700, color: C.text, marginTop: 8 }}>把图片拖到这里</div>
              <div style={{ fontSize: 12, color: C.muted, marginTop: 5 }}>
                也可以点击选择，或直接 Ctrl+V 粘贴截图；可一次上传多张批量解码
              </div>
            </div>

            {rows.length > 0 && (
              <div style={{ background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, overflow: 'hidden' }}>
                <div style={{ padding: '11px 15px 6px', fontSize: 12, color: C.muted, fontWeight: 700 }}>解码结果</div>
                <div style={{ padding: '4px 8px 10px', maxHeight: 'calc(100vh - 320px)', overflowY: 'auto' }}>
                  {rows.map((r) => (
                    <div key={r.id} style={{ display: 'flex', gap: 12, alignItems: 'flex-start', padding: '10px 8px', borderBottom: `1px solid ${C.line}` }}>
                      <img
                        src={r.url}
                        alt={r.name}
                        style={{ width: 54, height: 54, objectFit: 'cover', borderRadius: 8, border: `1px solid ${C.line}`, flexShrink: 0, background: '#f7f8f5' }}
                      />
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                          <span title={r.name} style={{ fontSize: 12, fontWeight: 600, color: C.text, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 320 }}>
                            {r.name}
                          </span>
                          <span style={{ fontSize: 11, color: '#a5ada0', flexShrink: 0 }}>{fmtSize(r.size)}</span>
                          {r.state === 'pending' && <span style={{ fontSize: 11, color: C.muted }}>解码中…</span>}
                          {r.state === 'ok' && <span style={{ fontSize: 11, fontWeight: 700, color: '#2f7d3f', background: '#e9f4e6', borderRadius: 6, padding: '1px 6px' }}>已识别</span>}
                          {r.state === 'fail' && <span style={{ fontSize: 11, fontWeight: 700, color: '#b45309', background: '#fff4e5', borderRadius: 6, padding: '1px 6px' }}>未识别</span>}
                        </div>
                        {r.state === 'ok' ? (
                          <div style={{ fontSize: 12.5, lineHeight: 1.6, color: '#1b2a19', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', wordBreak: 'break-all', whiteSpace: 'pre-wrap', userSelect: 'text' }}>
                            {r.text}
                          </div>
                        ) : (
                          <div style={{ fontSize: 12, color: r.state === 'fail' ? '#a16207' : C.muted }}>
                            {r.state === 'fail' ? r.err : '正在识别…'}
                          </div>
                        )}
                      </div>
                      {r.state === 'ok' && (
                        <button style={{ ...ghostBtn, padding: '6px 12px', fontSize: 12 }} onClick={() => copy(r.text)}>复制</button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* 右：最近解码（只存本地 localStorage，不进云备份） */}
          <div style={{ flex: '0 1 320px', minWidth: 280, background: C.card, border: `1px solid ${C.line}`, borderRadius: 14, display: 'flex', flexDirection: 'column', maxHeight: 'calc(100vh - 160px)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '12px 15px 8px' }}>
              <span style={{ fontSize: 13, fontWeight: 800, color: C.text }}>最近解码</span>
              <span style={{ fontSize: 11, color: C.muted }}>{hist.length > 0 ? `${hist.length} 条` : ''}</span>
              <div style={{ flex: 1 }} />
              {hist.length > 0 && (
                <button onClick={clearHist} style={{ ...btnBase, background: 'none', padding: '2px 6px', fontSize: 12, color: C.muted }}>清空</button>
              )}
            </div>
            {hist.length === 0 ? (
              <div style={{ padding: '28px 20px 34px', textAlign: 'center' }}>
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#c8d0c0" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" style={{ marginBottom: 8 }}>
                  <rect x="3" y="3" width="18" height="18" rx="4" />
                  <path d="M8 12h8M12 8v8" opacity="0.6" />
                </svg>
                <div style={{ fontSize: 13, color: C.muted }}>暂无历史记录</div>
                <div style={{ fontSize: 12, color: '#b3bcab', marginTop: 4, lineHeight: 1.7 }}>解码后，这里会显示你最近解的码<br />（只存在本机浏览器里）</div>
              </div>
            ) : (
              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '0 8px 10px' }}>
                {hist.map((h) => (
                  <button
                    key={h.id}
                    onClick={() => copy(h.text)}
                    style={{ display: 'block', width: '100%', textAlign: 'left', cursor: 'pointer', background: 'transparent', border: 'none', borderBottom: `1px solid ${C.line}`, padding: '9px 7px' }}
                    title="点这一条直接复制"
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 3 }}>
                      <span style={{ fontSize: 11, color: C.muted, flexShrink: 0 }}>{fmtTime(h.ts)}</span>
                      <span style={{ flex: 1, minWidth: 0, fontSize: 11, color: '#b3bcab', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{h.name}</span>
                      <span style={{ fontSize: 11, fontWeight: 700, color: C.accent, flexShrink: 0 }}>复制</span>
                    </div>
                    <div style={{ fontSize: 12.5, lineHeight: 1.55, color: '#33412f', fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', wordBreak: 'break-all', display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>{h.text}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
