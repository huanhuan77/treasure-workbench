import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../../store'
import { useToast } from '../../components/Toast'
import { copyText as writeClipboard } from '../../utils/clipboard'
import { openDoubao } from '../utils/openDoubao'
import { allTopicTags } from './TopicDialog'
import { displayTitle } from '../../utils/productDisplay'
import { todayStr } from '../../utils/helpers'
import { CopyDialog } from './CopyDialog'
import { CopyImportDialog } from './CopyImportDialog'
import { TopicDialog } from './TopicDialog'
import { readTextFiles } from '../../utils/readTextFile'
import { ConfirmModal } from '../../components/Modal'

// 发布计划行里的「文案」弹窗（用户要求「点开关掉这个界面，用弹窗显示」）：
// 内容就是文案库右侧那块面板 —— 产品名 + 条数、话题、筛选、文案列表，
// 每条文案的复制 / 出单 / 爆单 / 用过 / 置顶 / 置底 / 编辑 / 删除都照搬。
// **纯查看 + 复制**（用户明确「不要选购那个功能，我只是为了方便找文案」），
// 没有「用这条」、也没有选中态；复制按钮按用户要求放在每条最左边。
// 样式全部复用 pc.css 里 .pcv-copys-head / .pcv-topicrow / .pcv-copyfilter / .pcv-copyitem 那一套，
// 所以弹窗里看到的和文案库长得一模一样。

const FLAGS = [
  { key: 'hasOrder', label: '出单', icon: 'bag', bg: '#d8ecdf', fg: '#2f6b4a', border: 'rgba(47,107,74,.28)', bar: '#8fbf9f' },
  { key: 'hasHot', label: '爆单', icon: 'flame', bg: '#fadada', fg: '#b3261e', border: 'rgba(179,38,30,.24)', bar: '#e08a86' },
  { key: 'used', label: '用过', icon: 'check', bg: '#fbeccd', fg: '#96620a', border: 'rgba(150,98,10,.26)', bar: '#e8c07a' },
]

function FlagIcon({ kind }) {
  if (kind === 'bag') {
    return (
      <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M18 6h-2c0-2.21-1.79-4-4-4S8 3.79 8 6H6c-1.1 0-2 .9-2 2v12c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8c0-1.1-.9-2-2-2zm-6-2c1.1 0 2 .9 2 2h-4c0-1.1.9-2 2-2z" />
      </svg>
    )
  }
  if (kind === 'flame') {
    return (
      <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
        <path d="M13.5.67s.74 2.65.74 4.8c0 2.06-1.35 3.73-3.41 3.73-2.07 0-3.63-1.67-3.63-3.73l.03-.36C5.21 7.51 4 10.62 4 14a8 8 0 1 0 16 0c0-5.39-3.46-9.9-6.5-13.33zM11.71 19c-1.78 0-3.22-1.4-3.22-3.14 0-1.62 1.05-2.76 2.81-3.12 1.77-.36 3.6-1.21 4.62-2.58.39 1.29.59 2.65.59 4.04 0 2.65-2.15 4.8-4.8 4.8z" />
      </svg>
    )
  }
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
      <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z" />
    </svg>
  )
}

// 「用过」距今多久：今天 / 昨天 / N天前（与文案库、手机版同口径）
function usedAgo(dateStr) {
  const t = new Date(`${String(dateStr).replace(/\//g, '-')}T00:00:00`).getTime()
  if (Number.isNaN(t)) return String(dateStr)
  const today = new Date(`${todayStr()}T00:00:00`).getTime()
  const diff = Math.round((today - t) / 86400000)
  if (diff === 0) return '今天'
  if (diff === 1) return '昨天'
  if (diff > 1) return `${diff}天前`
  return `${-diff}天后`
}

export function CopyPickerDialog({ product, onClose }) {
  const { updateCopy, deleteCopy } = useStore()
  const { show } = useToast()
  const [filter, setFilter] = useState('all')
  const [editCopy, setEditCopy] = useState(null)
  const [delCopy, setDelCopy] = useState(null)
  // 与文案库同一组入口（用户要求「这些功能也加上」）：
  //   话题管理 / 导入 txt（选文件→预览→入库）/ 新增文案（打开同一个导入框，粘一批）
  const [topicOpen, setTopicOpen] = useState(false)
  const [importOpen, setImportOpen] = useState(false)
  const [importText, setImportText] = useState('')
  const copyFileRef = useRef(null)

  // 弹窗打开期间锁住页面滚动：否则窗口一矮，滚轮会带动背后的整页翻动
  useEffect(() => {
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [])

  const copies = product?.copies || []
  const topics = product ? allTopicTags(product) : []

  const counts = useMemo(() => ({
    all: copies.length,
    order: copies.filter((c) => c.hasOrder).length,
    hot: copies.filter((c) => c.hasHot).length,
    used: copies.filter((c) => c.used).length,
    unused: copies.filter((c) => !c.used).length,
  }), [copies])

  // 排序与文案库一致：置顶最前、置底最后，其余 爆单 → 出单 → 用过 → 未标记
  const list = useMemo(() => {
    let base = copies
    if (filter === 'order') base = copies.filter((c) => c.hasOrder)
    else if (filter === 'hot') base = copies.filter((c) => c.hasHot)
    else if (filter === 'used') base = copies.filter((c) => c.used)
    else if (filter === 'unused') base = copies.filter((c) => !c.used)
    const rank = (c) => (c.hasHot ? 0 : c.hasOrder ? 1 : c.used ? 2 : 3)
    return [...base].sort((a, b) => {
      const pa = a.pinned ? 0 : a.pinnedBottom ? 2 : 1
      const pb = b.pinned ? 0 : b.pinnedBottom ? 2 : 1
      if (pa !== pb) return pa - pb
      return rank(a) - rank(b)
    })
  }, [copies, filter])

  const copyOne = (c) => {
    writeClipboard(c.content).then((ok) => {
      if (!ok) { show('复制失败', 'error'); return }
      updateCopy(product.id, c.id, { used: true, usedDate: todayStr() })
      // PC 端：复制成功后自动新开豆包，直接粘贴即可（手机版不走这里）
      const opened = openDoubao()
      show(opened ? '文案已复制，已打开豆包' : '文案已复制（新标签被浏览器拦截，请手动打开豆包）', opened ? 'success' : 'error')
    })
  }

  const toggleFlag = (c, key) => {
    if (key === 'hasOrder') {
      updateCopy(product.id, c.id, { hasOrder: !c.hasOrder, used: true, usedDate: c.usedDate || todayStr() })
    } else if (key === 'hasHot') {
      updateCopy(product.id, c.id, { hasHot: !c.hasHot })
      show(!c.hasHot ? '🔥 已标记「爆单」' : '已取消「爆单」', 'success')
    } else if (c.used) {
      updateCopy(product.id, c.id, { used: false, usedDate: null })
      show('已取消「用过」', 'success')
    } else {
      updateCopy(product.id, c.id, { used: true, usedDate: todayStr() })
      show('已标记「用过」', 'success')
    }
  }

  const copyAllTopics = () => {
    if (!topics.length) { show('这个产品还没有话题', 'error'); return }
    writeClipboard(topics.map((t) => '#' + t).join(' ')).then((ok) => {
      show(ok ? `已复制 ${topics.length} 个话题` : '复制失败', ok ? 'success' : 'error')
    })
  }

  const exportTxt = () => {
    if (!copies.length) { show('还没有文案可导出', 'error'); return }
    const text = copies.map((c) => c.content || '').filter(Boolean).join('\n\n---\n\n')
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `${product.name || '文案'}.txt`
    a.click()
    URL.revokeObjectURL(url)
    show(`已导出 ${copies.length} 条文案`, 'success')
  }

  return (
    <div className="pcv-overlay" onClick={onClose}>
      <div
        className="pcv-dialog pcv-dialog--tall"
        style={{
          width: 920,
          maxWidth: '95vw',
          /* 高度永远留在遮罩的 24px 内边距里，窗口再矮也不会撑出屏幕。
             内容区自己是滚动容器（见下面 .pcv-dialog-b 的内部列表）。 */
          height: 'min(920px, calc(100vh - 48px))',
          maxHeight: 'min(920px, calc(100vh - 48px))',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="pcv-dialog-h">
          <span style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {product ? displayTitle(product) : '文案'}
          </span>
          <span style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8' }}>{copies.length} 条</span>
          {/* 与文案库卡片头同一排、同一顺序（用户要求「这些功能也加上」）：
              产品名 + 条数 ｜ 弹性空档 ｜ # 话题 / 📄 导入 txt / 📤 导出 txt / ＋ 新增文案 / × */}
          <div className="pcv-spacer" />
          {product && (
            <>
              <button
                className="pcv-btn-text"
                onClick={() => setTopicOpen(true)}
                title="管理这个产品的话题"
                style={{ flexShrink: 0 }}
              ># 话题{topics.length > 0 ? ` ${topics.length}` : ''}</button>
              <input
                ref={copyFileRef}
                type="file"
                accept=".txt,.md,text/plain"
                multiple
                style={{ display: 'none' }}
                onChange={async (e) => {
                  const files = [...(e.target.files || [])]
                  e.target.value = ''
                  if (!files.length) return
                  try {
                    const merged = await readTextFiles(files)
                    if (!merged) { show('文件是空的', 'error'); return }
                    setImportText(merged)
                    setImportOpen(true)
                  } catch (err) {
                    show('读取文件失败，请确认是文本文件', 'error')
                  }
                }}
              />
              <button
                className="pcv-btn pcv-btn-ghost"
                onClick={() => { if (copyFileRef.current) copyFileRef.current.click() }}
                title="导入 txt / md 文档，自动识别编码与分段"
                style={{ color: '#7a5ea8', borderColor: 'rgba(122,94,168,0.75)', background: '#f7f2fc', fontWeight: 600, padding: '4px 10px', fontSize: 12.5, flexShrink: 0 }}
              >📄 导入 txt</button>
              <button
                className="pcv-btn pcv-btn-ghost"
                onClick={exportTxt}
                title="导出全部文案为 txt"
                style={{ color: '#7a5ea8', borderColor: 'rgba(122,94,168,0.75)', background: '#f7f2fc', fontWeight: 600, padding: '4px 10px', fontSize: 12.5, flexShrink: 0 }}
              >📤 导出 txt</button>
              <button
                className="pcv-btn pcv-btn-ghost"
                onClick={() => { setImportText(''); setImportOpen(true) }}
                title="粘贴 / 导入一批新文案"
                style={{ flexShrink: 0, padding: '4px 10px', fontSize: 12.5 }}
              >＋ 新增文案</button>
            </>
          )}
          <button className="pcv-dialog-x" title="关闭" onClick={onClose}>×</button>
        </div>

        <div className="pcv-dialog-b" style={{ padding: 0, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
          {!product ? (
            <div className="pcv-empty">找不到这个产品，可能已经删掉了</div>
          ) : (
            <>
              {topics.length > 0 && (
                <div className="pcv-topicrow" style={{ flexShrink: 0, padding: '10px 18px' }}>
                  <span style={{ fontSize: 11, fontWeight: 700, color: '#9aa0a9', flexShrink: 0 }}>话题</span>
                  {topics.map((t, i) => <span key={i} className="pcv-topic">{t}</span>)}
                  <button className="pcv-btn pcv-btn-ghost pcv-btn-ghost--pink" style={{ marginLeft: 'auto', flexShrink: 0 }} onClick={copyAllTopics}>
                    复制全部
                  </button>
                </div>
              )}

              {copies.length > 0 && (
                <div className="pcv-copyfilter" style={{ flexShrink: 0, padding: '8px 18px' }}>
                  {[
                    { key: 'all', label: '全部', n: counts.all },
                    { key: 'order', label: '已出单', n: counts.order, color: '#5f8a74' },
                    { key: 'hot', label: '已爆单', n: counts.hot, color: '#c0392b' },
                    { key: 'used', label: '已用过', n: counts.used, color: '#b7791f' },
                    { key: 'unused', label: '未用过', n: counts.unused, color: '#8a8f98' },
                  ].filter((f) => f.key === 'all' || f.key === 'unused' || f.n > 0).map((f) => (
                    <button
                      key={f.key}
                      className={filter === f.key ? 'on' : ''}
                      style={filter === f.key && f.color ? { color: f.color, borderColor: f.color } : undefined}
                      onClick={() => setFilter(f.key)}
                    >{f.label} {f.n}</button>
                  ))}
                </div>
              )}

              <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', overscrollBehavior: 'contain', padding: '12px 18px 6px' }}>
                {copies.length === 0 ? (
                  <div className="pcv-empty">这个产品还没有文案，去文案库加几条再来</div>
                ) : list.length === 0 ? (
                  <div className="pcv-empty">没有符合筛选的文案</div>
                ) : (
                  list.map((c) => {
                    const bar = (FLAGS.find((f) => c[f.key]) || {}).bar || null
                    return (
                      <div
                        key={c.id}
                        className="pcv-copyitem"
                        data-copypick={c.id}
                        style={{
                          // 每条单独一张卡、四周留白（用户要求「左右两边加边距」），
                          // 左侧竖条仍然按 置顶粉 / 置底蓝 / 出单绿 / 爆单红 / 用过黄 标状态
                          padding: '12px 14px', borderRadius: 10, marginBottom: 10,
                          border: '1px solid rgba(15,23,42,0.07)',
                          background: '#fff',
                          boxShadow: c.pinned ? 'inset 3px 0 0 #b8517f'
                            : c.pinnedBottom ? 'inset 3px 0 0 #2563eb'
                            : bar ? `inset 3px 0 0 ${bar}` : 'none',
                        }}
                      >
                        <div className="pcv-copytext">{c.content}</div>
                        <div className="pcv-copyfoot" onClick={(e) => e.stopPropagation()}>
                          {/* 复制放最左边（用户要求）：最常用的动作固定在行首 */}
                          <button
                            className="pcv-btn"
                            style={{ padding: '7px 12px', fontSize: 14, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                            title="复制这条文案"
                            onClick={() => copyOne(c)}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <rect x="9" y="9" width="12" height="12" rx="2" />
                              <path d="M5 15V5a2 2 0 0 1 2-2h10" />
                            </svg>
                            复制
                          </button>
                          {FLAGS.map((f) => (
                            <button
                              key={f.key}
                              className="pcv-flag"
                              style={c[f.key]
                                ? { background: f.bg, color: f.fg, borderColor: f.border, fontWeight: 700 }
                                : undefined}
                              onClick={() => toggleFlag(c, f.key)}
                            >
                              <FlagIcon kind={f.icon} />
                              {f.label}
                            </button>
                          ))}
                          {c.used && c.usedDate && (
                            <span title={c.usedDate} style={{ fontSize: 11, fontWeight: 600, color: '#b7791f', whiteSpace: 'nowrap', marginLeft: 2 }}>
                              {usedAgo(c.usedDate)}
                            </span>
                          )}
                          <button
                            className={`pcv-btn pcv-btn-ghost${c.pinned ? ' pcv-pin-btn--on' : ''}`}
                            style={{ padding: '5px 10px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            title={c.pinned ? '取消置顶' : '置顶这条文案'}
                            onClick={() => { updateCopy(product.id, c.id, { pinned: !c.pinned }); show(!c.pinned ? '已置顶这条文案' : '已取消置顶', 'success') }}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                              <path d="M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z" />
                            </svg>
                            {c.pinned ? '已置顶' : '置顶'}
                          </button>
                          <button
                            className={`pcv-btn pcv-btn-ghost${c.pinnedBottom ? ' pcv-pin-bottom-btn--on' : ''}`}
                            style={{ padding: '5px 10px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            title={c.pinnedBottom ? '取消置底' : '置底这条文案'}
                            onClick={() => { updateCopy(product.id, c.id, { pinnedBottom: !c.pinnedBottom }); show(!c.pinnedBottom ? '已置底这条文案' : '已取消置底', 'success') }}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ transform: 'rotate(180deg)' }}>
                              <path d="M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z" />
                            </svg>
                            {c.pinnedBottom ? '已置底' : '置底'}
                          </button>
                          <button className="pcv-btn pcv-btn-ghost" style={{ padding: '5px 10px' }} onClick={() => setEditCopy(c)}>编辑</button>
                          <button className="pcv-btn pcv-btn-ghost pcv-btn-ghost--danger" style={{ padding: '5px 10px' }} onClick={() => setDelCopy(c)}>删除</button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {/* 编辑 / 删除 / 导入 / 话题：与文案库共用同一套弹窗组件，行为完全一致。
          外面包一层挡冒泡，否则点这些弹窗里的东西会顺手把文案弹窗关掉。 */}
      <div onClick={(e) => e.stopPropagation()}>
      {editCopy && (
        <CopyDialog product={product} copy={editCopy} onClose={() => setEditCopy(null)} />
      )}
      {topicOpen && product && <TopicDialog product={product} onClose={() => setTopicOpen(false)} />}
      {importOpen && product && (
        <CopyImportDialog
          product={product}
          initialText={importText}
          onClose={() => { setImportOpen(false); setImportText('') }}
        />
      )}
      <ConfirmModal
        open={!!delCopy}
        onClose={() => setDelCopy(null)}
        onConfirm={() => {
          deleteCopy(product.id, delCopy.id)
          setDelCopy(null)
          show('文案已删除', 'success')
        }}
        title="删除文案"
        message="确定删除这条文案吗？此操作不可撤销。"
        confirmText="删除"
        danger
      />
      </div>
    </div>
  )
}
