import { useState, useRef, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { useToast } from '../components/Toast'
import { Modal, inputStyle, btnPrimary, btnGhost, ConfirmModal, glassStyle } from '../components/Modal'
import { copyText, todayStr, daysDiff, parseBulkCopies } from '../utils/helpers'
import { readTextFiles } from '../utils/readTextFile'
import {
  generateTopics, generateSimilarCopy,
  getStyles, rewriteSimilar,
} from '../utils/copyGenerator'

// 风格选项（带 emoji 和颜色，参考图二）
const STYLE_OPTIONS = [
  { key: '全部', label: '全部风格', emoji: '🌈', color: '#8b5cf6' },
  { key: '种草', label: '对比反差', emoji: '😏', color: '#ec4899' },
  { key: '开箱', label: '故事引入', emoji: '📖', color: '#3b82f6' },
  { key: '避坑', label: '夸张崇拜', emoji: '👑', color: '#f59e0b' },
  { key: '清单', label: '圈层认同', emoji: '👯', color: '#10b981' },
  { key: '情绪', label: '情绪爆发', emoji: '💥', color: '#ef4444' },
  { key: '测评', label: '人群标签', emoji: '📋', color: '#f97316' },
]

// 品牌名 + 产品名 拼接显示（避免品牌重复，如「珀芙研冷膜」）
function displayTitle(p) {
  const brand = (p.brand || '').trim()
  const name = (p.name || '').trim()
  if (!brand) return name
  if (name && name.startsWith(brand)) return name
  return `${brand} ${name}`
}

export function ProductDetailPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const { products, addCopy, addCopies, deleteCopy, updateCopy, updateProduct, sensitiveWords } = useStore()
  const { show } = useToast()
  const txtFileRef = useRef(null)
  const product = products.find((p) => p.id === id)

  const [delCopyId, setDelCopyId] = useState(null)
  // 生成相似弹窗
  const [genModal, setGenModal] = useState({ open: false, copy: null })
  const [selectedStyles, setSelectedStyles] = useState(['全部'])
  const [genResults, setGenResults] = useState([])
  const [genLoading, setGenLoading] = useState(false)
  const [copyFilter, setCopyFilter] = useState('全部')

  // 标记出单/爆单后延时 1 秒再按爆单排序。必须在下方 if(!product) return 之前声明（rules of hooks），
  // 否则产品不存在提前 return 时本 hook 不执行，同一实例从有效切到无效 id 会报 "fewer hooks"。
  const [sortPending, setSortPending] = useState(false)

  // 话题管理（话题统一从所有文案自带话题聚合，编辑时同步到所有文案）
  const [showTopics, setShowTopics] = useState(false)
  const [topicDraft, setTopicDraft] = useState([])
  const [newTopic, setNewTopic] = useState('')
  const [editTopicIdx, setEditTopicIdx] = useState(null)
  const [editTopicVal, setEditTopicVal] = useState('')
  const topicRowRef = useRef(null)   // 顶部话题横滑行，用于把新话题滚到眼前

  const openTopics = () => {
    // 从产品级话题 + 所有文案自带话题聚合（去重 + 拆分 #a#b 双话题，避免重复观感）
    const allTopics = new Set()
    const splitT = (t) => (t || '').split('#').map((x) => x.trim()).filter(Boolean).map((x) => '#' + x)
    ;(product.topics || []).forEach((t) => splitT(t).forEach((x) => allTopics.add(x)))
    ;(product.copies || []).forEach((c) => (c.topics || []).forEach((t) => splitT(t).forEach((x) => allTopics.add(x))))
    const arr = [...allTopics]
    setTopicDraft(arr)
    setNewTopic('')
    setEditTopicIdx(null)
    setShowTopics(true)
  }
  // 话题改动即时写回：产品话题池作为权威，所有文案话题统一对齐到该池
  // （原来是点弹窗底部「保存」才写回，用户加完直接关弹窗就会以为没生效）
  const applyTopics = (draft) => {
    const norm = (arr) => [...new Set((arr || []).flatMap((t) => (t || '').split('#').map((x) => x.trim()).filter(Boolean).map((x) => '#' + x)))]
    const pool = norm(draft)
    // 必须同时刷发生变化的那条文案的 updatedAt：话题只存在 copies[].topics 里，
    // 不刷时间戳的话同步时云端旧记录会赢，被删掉的话题就"复活"了。
    // 只给话题真的变了的文案刷，没变的留着原时间戳，免得盖掉另一台设备刚改的正文。
    const now = Date.now()
    const updatedCopies = (product.copies || []).map((c) => {
      const same = JSON.stringify(c.topics || []) === JSON.stringify(pool)
      return same ? { ...c, topics: [...pool] } : { ...c, topics: [...pool], updatedAt: now }
    })
    updateProduct(product.id, { copies: updatedCopies, topics: pool })
  }
  // 新加的话题追在话题行末尾，横滑行默认看不见 → 加完把它滚到眼前
  const scrollTopicsToEnd = () => {
    setTimeout(() => {
      const el = topicRowRef.current
      if (el) el.scrollLeft = el.scrollWidth
    }, 80)
  }
  const addTopic = () => {
    const raw = newTopic.trim()
    if (!raw) return
    // 支持粘贴整行多个话题（#a #b 或 #a#b 或 a b），按 # 前插空格再按空白切割
    const tokens = raw.replace(/#/g, ' #').split(/\s+/).map((s) => s.trim()).filter(Boolean)
    const normalized = tokens.map((t) => (t.startsWith('#') ? t : '#' + t))
    const next = [...topicDraft]
    let addedCount = 0
    for (const t of normalized) {
      if (!next.includes(t)) { next.push(t); addedCount++ }
    }
    if (addedCount === 0) { show('这些话题已存在', 'error'); return }
    setTopicDraft(next); setNewTopic('')
    applyTopics(next)
    scrollTopicsToEnd()
    show(`已添加 ${addedCount} 个话题`, 'success')
  }
  const removeTopic = (t) => {
    const next = topicDraft.filter((x) => x !== t)
    setTopicDraft(next)
    applyTopics(next)
  }
  const startEditTopic = (i) => { setEditTopicIdx(i); setEditTopicVal(topicDraft[i]) }
  const saveEditTopic = () => {
    let t = editTopicVal.trim()
    if (!t) { setEditTopicIdx(null); return }
    if (!t.startsWith('#')) t = '#' + t
    const next = [...topicDraft]; next[editTopicIdx] = t
    setTopicDraft(next); setEditTopicIdx(null)
    applyTopics(next)
  }
  // 拖动排序（用户要求「话题可以拖动排序」）：手指按住一条话题，落到另一条上就换到它的位置
  const [dragTopicIdx, setDragTopicIdx] = useState(null)
  const moveTopic = (from, to) => {
    if (from == null || to == null || from === to) return
    const next = [...topicDraft]
    const [item] = next.splice(from, 1)
    next.splice(to, 0, item)
    setTopicDraft(next)
    applyTopics(next)
  }
  const doneTopics = () => {
    setShowTopics(false)
    scrollTopicsToEnd()   // 关弹窗后让新话题出现在话题行可视区内
    show(`话题已更新，${(product.copies || []).length} 条文案已同步`, 'success')
  }

  // 进入页面时强制修复文案重复/缺失 ID，防止点「用过」时 c.id === copyId 匹配到多条
  const idFixedRef = useRef(false)
  useEffect(() => {
    if (!product || idFixedRef.current) return
    idFixedRef.current = true
    const copies = product.copies || []
    const seen = new Set()
    let changed = false
    const fixed = copies.map((c) => {
      let cid = c.id
      if (!cid || seen.has(cid)) {
        cid = Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
        changed = true
      }
      seen.add(cid)
      return c.id === cid ? c : { ...c, id: cid, updatedAt: Date.now() }
    })
    if (changed) updateProduct(product.id, { copies: fixed })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [product?.id])

  // 文案编辑
  const openEditCopy = (c) => navigate(`/copy-edit/${product.id}/${c.id}`)

  if (!product) {
    return (
      <div className="app-container">
        <div style={{ textAlign: 'center', padding: '60px' }}>
          <p>产品不存在</p>
          <button onClick={() => navigate('/products')} style={{ color: 'var(--primary)' }}>返回文案库</button>
        </div>
      </div>
    )
  }

  // 文案筛选 + 爆单优先、同状态按创建时间倒序（标记出单后延时 1 秒再排序；sortPending 见组件顶部）
  const displayedCopies = (() => {
    let list = product.copies
    if (copyFilter === '出单') list = list.filter((c) => c.hasOrder)
    else if (copyFilter === '爆单') list = list.filter((c) => c.hasHot)
    else if (copyFilter === '未出单') list = list.filter((c) => !c.hasOrder && !c.used)
    return [...list].sort((a, b) => {
      // 置顶最前、置底最后（与 PC 文案库同一字段 pinned / pinnedBottom）
      const ra = a.pinned ? 0 : a.pinnedBottom ? 2 : 1
      const rb = b.pinned ? 0 : b.pinnedBottom ? 2 : 1
      if (ra !== rb) return ra - rb
      if (!sortPending) {
        if (a.hasHot !== b.hasHot) return b.hasHot ? 1 : -1  // 爆单优先
        if (a.hasOrder !== b.hasOrder) return b.hasOrder ? 1 : -1  // 其次出单
      }
      return (b.createdAt || 0) - (a.createdAt || 0)
    })
  })()

  // 产品全部话题（产品级 + 所有文案自带，去重），用于话题行展示（纯文本，不带 #）
  const allTopicTags = (() => {
    const set = new Set()
    const add = (list) => (list || []).forEach((t) =>
      (t || '').split('#').map((x) => x.trim()).filter(Boolean).forEach((x) => set.add(x))
    )
    add(product.topics)
    ;(product.copies || []).forEach((c) => add(c.topics))
    return [...set]
  })()

  // 执行生成（轻微改写，保持原文格式/字数，只换几个词）
  const handleGenerate = () => {
    if (!genModal.copy) return
    setGenLoading(true)
    setTimeout(() => {
      const results = rewriteSimilar(genModal.copy.content, 4, sensitiveWords).map((content, i) => ({
        id: Date.now() + i,
        content,
        collected: false,
      }))
      setGenResults(results)
      setGenLoading(false)
      show(`已生成 ${results.length} 条相似文案`, 'success')
    }, 500)
  }

  // 收藏单条结果到文案库
  const handleCollectResult = (result) => {
    addCopy(id, {
      content: result.content,
    })
    setGenResults(genResults.map((r) =>
      r.id === result.id ? { ...r, collected: true } : r
    ))
    show('已收藏到文案库', 'success')
    // 收藏后关闭弹窗，回到文案列表即可看到新文案
    setTimeout(() => setGenModal({ open: false, copy: null }), 400)
  }

  const handleCopyContent = async (content, copyId) => {
    // 先同步标记用过，再尝试复制，避免异步等待导致状态更新被吞
    if (copyId) updateCopy(id, copyId, { used: true, usedDate: todayStr() })
    const ok = await copyText(content)
    show(ok ? '文案已复制，已标记用过' : '已标记用过（复制被浏览器拦截，可手动长按粘贴）', ok ? 'success' : 'error')
  }

  // 复制该产品全部话题（产品级 + 所有文案自带，去重），单个 # 前缀 + 空格分隔：#话题 #话题2
  const copyAllTopics = async () => {
    const set = new Set()
    const add = (list) => (list || []).forEach((t) =>
      (t || '').split('#').map((x) => x.trim()).filter(Boolean).forEach((x) => set.add(x))
    )
    add(product.topics)
    ;(product.copies || []).forEach((c) => add(c.topics))
    const text = [...set].map((t) => '#' + t).join(' ')
    const ok = await copyText(text)
    show(ok ? `已复制 ${set.size} 个话题` : '复制失败', ok ? 'success' : 'error')
  }

  const toggleOrder = (copyId, current, existingUsedDate, preview) => {
    updateCopy(id, copyId, {
      hasOrder: !current,
      used: true,
      usedDate: existingUsedDate || todayStr(),
    })
    // 标记出单后延时 1 秒再按爆单排序，让用户看清自己标记的是哪条
    if (!current) {
      setSortPending(true)
      setTimeout(() => setSortPending(false), 2500)
    }
    show(!current ? `已标记「出单」：${preview}` : `已取消出单：${preview}`, 'success')
  }

  // 标记/取消「爆单」（独立于出单）
  const toggleHot = (copyId, current) => {
    updateCopy(id, copyId, { hasHot: !current })
    // 标记爆单后延时 1 秒再按爆单排序，让用户看清自己标记的是哪条
    if (!current) {
      setSortPending(true)
      setTimeout(() => setSortPending(false), 2500)
    }
    show(!current ? '🔥 已标记「爆单」' : '已取消「爆单」', 'success')
  }

  // 标记/取消「用过」（不影响出单状态）
  // 文案置顶（用户要求手机端也支持）：写 copies[].pinned，与 PC 文案库同一字段，
  // 置顶的一律排最前，取消后回落原来的爆单/出单排序
  const togglePinCopy = (copyId, current) => {
    updateCopy(id, copyId, { pinned: !current })
    show(!current ? '已置顶这条文案' : '已取消置顶', 'success')
  }

  // 文案置底：与 PC 同一字段 pinnedBottom，排到所有普通文案最后
  const togglePinBottomCopy = (copyId, current) => {
    updateCopy(id, copyId, { pinnedBottom: !current })
    show(!current ? '已置底这条文案' : '已取消置底', 'success')
  }

  const toggleUsed = (copyId, current) => {
    if (current) {
      updateCopy(id, copyId, { used: false, usedDate: null })
      show('已取消「用过」', 'success')
    } else {
      updateCopy(id, copyId, { used: true, usedDate: todayStr() })
      show('已标记「用过」', 'success')
    }
  }

  return (
    <div className="app-container scroll-lock-page" style={{ display: 'flex', flexDirection: 'column' }}>
      {/* 顶部 · 毛玻璃浅色 */}
      <header style={{
        padding: 'calc(16px + var(--safe-top)) 8px 14px',
        display: 'flex',
        alignItems: 'center',
        gap: '12px',
        flexShrink: 0,
      }}>
        <button
          onClick={() => navigate('/products')}
          style={{
            width: '44px', height: '44px', borderRadius: '50%',
            background: 'rgba(255,255,255,0.6)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            color: 'var(--text-main)',
            fontSize: '20px',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            flexShrink: 0,
          }}
        >‹</button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{displayTitle(product)}</h1>
          <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginTop: '6px' }}>
            <span style={{ fontSize: '12px', color: 'var(--text-sub)' }}>📋 {product.copies?.length || 0} 文案</span>
          </div>
        </div>
      </header>

      {/* 固定区：话题 + 工具行 + 筛选（不随列表滚动）；本层占满根剩余高度，列表在其内独立滚动 */}
      <div style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, padding: '8px 8px 0' }}>
        {/* 话题：左侧标签固定 + 中间 chips 横向滚动 + 右侧复制图标固定不随滚动 */}
        {allTopicTags.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px', marginBottom: '10px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-sub)', fontWeight: 600, flexShrink: 0 }}>话题</span>
            <div ref={topicRowRef} className="hide-scrollbar" style={{ display: 'flex', alignItems: 'center', gap: '6px', overflowX: 'auto', flex: 1, minWidth: 0, paddingBottom: '2px' }}>
              {allTopicTags.map((t, i) => (
                <span key={i} style={{
                  fontSize: '11px', color: '#7c3aed',
                  background: 'rgba(237, 233, 254, 0.8)',
                  padding: '3px 10px', borderRadius: '999px', fontWeight: 500,
                  border: '1px solid rgba(124, 58, 237, 0.15)',
                  flexShrink: 0, whiteSpace: 'nowrap',
                }}>{t}</span>
              ))}
            </div>
            <button
              onClick={copyAllTopics}
              aria-label="复制话题"
              style={{
                flexShrink: 0, marginLeft: '4px',
                width: '30px', height: '30px', borderRadius: '50%',
                border: '1px solid rgba(236, 72, 153, 0.3)',
                background: '#fff', color: 'var(--primary)',
                display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                cursor: 'pointer', padding: 0,
              }}
            >
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
            </button>
          </div>
        )}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '10px' }}>
          <span style={{ fontSize: '13px', fontWeight: 600, color: 'var(--text-sub)' }}>爆款文案 {product.copies.length}</span>
          <div style={{ display: 'flex', gap: '6px' }}>
            <button
              onClick={openTopics}
              style={{
                background: '#fff',
                color: 'var(--text-sub)',
                border: '1px solid rgba(0,0,0,0.10)',
                padding: '6px 12px',
                borderRadius: '10px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            ># 话题{allTopicTags.length > 0 ? ` ${allTopicTags.length}` : ''}</button>
            <button
              onClick={() => navigate(`/batch-import/${product.id}`)}
              style={{
                background: '#fff',
                color: 'var(--primary)',
                border: '1px solid rgba(236, 72, 182, 0.35)',
                padding: '6px 12px',
                borderRadius: '10px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >批量导入</button>
            <input
              ref={txtFileRef}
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
                  const list = parseBulkCopies(merged)
                  if (!list.length) { show('没解析到文案，多条用空行分隔', 'error'); return }
                  const baseTopics = product.topics && product.topics.length ? product.topics : []
                  const enriched = list.map((item) => ({
                    content: item.content,
                    topics: item.topics && item.topics.length ? item.topics : baseTopics,
                    hasOrder: item.hasOrder,
                  }))
                  addCopies(product.id, enriched)
                  show(`已从 txt 导入 ${enriched.length} 条`, 'success')
                } catch (err) {
                  show('读取文件失败', 'error')
                }
              }}
            />
            <button
              onClick={() => txtFileRef.current && txtFileRef.current.click()}
              style={{
                background: '#fff',
                color: '#16a34a',
                border: '1px solid rgba(22, 163, 74, 0.35)',
                padding: '6px 12px',
                borderRadius: '10px',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >导入txt</button>
          </div>
        </div>

        {/* 文案筛选：只保留 出单文案 / 爆单文案（按用户要求精简） */}
        <div style={{ display: 'flex', gap: '8px', marginBottom: '10px', flexWrap: 'wrap' }}>
          {[
            { key: '全部', label: '全部' },
            { key: '出单', label: '出单文案' },
            { key: '爆单', label: '爆单文案' },
            { key: '未出单', label: '未出单' },
          ].map((f) => {
            const active = copyFilter === f.key
            return (
              <button
                key={f.key}
                onClick={() => setCopyFilter(f.key)}
                style={{
                  padding: '6px 14px',
                  borderRadius: '999px',
                  fontSize: '12px',
                  fontWeight: 600,
                  border: active ? 'none' : '1px solid rgba(0,0,0,0.10)',
                  background: active ? 'linear-gradient(135deg, #f472b6 0%, #ec4899 100%)' : '#fff',
                  color: active ? '#fff' : 'var(--text-sub)',
                  cursor: 'pointer',
                }}
              >{f.label}</button>
            )
          })}
        </div>

        {/* 文案列表：仅此区域滚动，上方工具行/筛选固定 */}
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', padding: '12px 8px calc(24px + 76px + var(--safe-bottom))' }}>
        {product.copies.length === 0 ? (
          <div style={{
            ...glassStyle,
            textAlign: 'center',
            padding: '40px 20px',
            color: 'var(--text-sub)',
          }}>
            <div style={{ fontSize: '36px', marginBottom: '8px' }}>📝</div>
            <p style={{ fontSize: '14px', margin: 0 }}>还没有文案，<span style={{ color: 'var(--primary)', cursor: 'pointer', textDecoration: 'underline' }} onClick={() => navigate(`/batch-import/${product.id}`)}>点击批量导入</span>添加你的爆款文案</p>
          </div>
        ) : displayedCopies.length === 0 ? (
          <div style={{ ...glassStyle, textAlign: 'center', padding: '30px 20px', color: 'var(--text-sub)' }}>
            <div style={{ fontSize: '32px', marginBottom: '8px' }}>🔍</div>
            <p style={{ fontSize: '14px', margin: 0 }}>当前筛选下没有文案</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {displayedCopies.map((copy) => (
              <CopyCard
                key={copy.id}
                copy={copy}
                onCopyContent={() => handleCopyContent(copy.content, copy.id)}
                onEdit={() => openEditCopy(copy)}
                onToggleOrder={() => toggleOrder(copy.id, copy.hasOrder, copy.usedDate, (copy.content || '').replace(/\n/g, ' ').slice(0, 12))}
                onToggleHot={() => toggleHot(copy.id, copy.hasHot)}
                onToggleUsed={() => toggleUsed(copy.id, copy.used)}
                onTogglePin={() => togglePinCopy(copy.id, copy.pinned)}
                onTogglePinBottom={() => togglePinBottomCopy(copy.id, copy.pinnedBottom)}
                onDelete={() => setDelCopyId(copy.id)}
                onSimilar={() => { setGenModal({ open: true, copy }); setGenResults([]); setGenLoading(true); setTimeout(() => { try { const rs = rewriteSimilar(copy.content, 4, sensitiveWords).map((content, i) => ({ id: Date.now() + i, content, collected: false })); setGenResults(rs) } catch(e) { console.error(e) } setGenLoading(false) }, 500) }}
              />
            ))}
          </div>
        )}
        </div>
      </div>

      {/* 话题管理弹窗 */}
      <Modal
        open={showTopics}
        onClose={() => setShowTopics(false)}
        title="话题管理"
        footer={
          <button style={{ ...btnPrimary, width: '100%' }} onClick={doneTopics}>完成</button>
        }
      >
        <div style={{ display: 'flex', gap: '8px', marginBottom: '12px' }}>
          <input
            style={{ ...inputStyle, flex: 1 }}
            placeholder="输入话题，回车添加（可不带 #）"
            value={newTopic}
            onChange={(ev) => setNewTopic(ev.target.value)}
            onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); addTopic() } }}
          />
          <button style={{ ...btnPrimary, padding: '0 8px' }} onClick={addTopic}>添加</button>
        </div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px', minHeight: '40px' }}>
          {topicDraft.length === 0 ? (
            <span style={{ fontSize: '13px', color: 'var(--gray-400)' }}>暂无话题</span>
          ) : (
            <>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '6px' }}>
                {/* 拖动排序的说明放这行左侧，不额外占高度 */}
                <span style={{ fontSize: '11px', color: 'var(--gray-400)', marginRight: 'auto', alignSelf: 'center' }}>
                  按住某个话题，拖到想放的位置松手即换顺序
                </span>
                <button onClick={async () => {
                  // topicDraft 里已带 # 前缀，这里补尾部 # 组成 #话题# 形式
                  const text = topicDraft.map(t => `${t}#`).join(' ')
                  const ok = await copyText(text)
                  show(ok ? `已复制 ${topicDraft.length} 个话题` : '复制失败', ok ? 'success' : 'error')
                }} style={{
                  padding: '4px 10px', borderRadius: '6px', border: '1px solid rgba(99,102,241,0.3)',
                  background: 'rgba(99,102,241,0.08)', color: '#4f46e5',
                  fontSize: '11px', fontWeight: 600, cursor: 'pointer',
                }}>📋 复制全部到剪贴板</button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginBottom: '12px', minHeight: '40px' }}>
                {topicDraft.map((t, i) => (
                  <span
                    key={t + i}
                    // 拖动排序：按住一条，落到另一条上就换到它的位置（松手才生效，不打断点按钮）
                    onPointerDown={() => { if (editTopicIdx === null) setDragTopicIdx(i) }}
                    onPointerUp={() => {
                      if (dragTopicIdx !== null && dragTopicIdx !== i) moveTopic(dragTopicIdx, i)
                      setDragTopicIdx(null)
                    }}
                    onPointerCancel={() => setDragTopicIdx(null)}
                    style={{
                      display: 'inline-flex', alignItems: 'center', gap: '6px',
                      fontSize: '12px', color: 'var(--primary-dark)', background: 'rgba(252, 231, 243, 0.7)',
                      padding: '4px 8px 4px 10px', borderRadius: '8px', fontWeight: 500,
                      opacity: dragTopicIdx === i ? 0.5 : 1,
                      transition: 'opacity .12s',
                    }}>
                    {editTopicIdx === i ? (
                      <>
                        <input
                          style={{ border: 'none', outline: 'none', background: 'transparent', fontSize: '12px', color: 'var(--primary-dark)', width: '90px', fontWeight: 600, padding: 0 }}
                          value={editTopicVal}
                          onChange={(ev) => setEditTopicVal(ev.target.value)}
                          onKeyDown={(ev) => { if (ev.key === 'Enter') { ev.preventDefault(); saveEditTopic() } }}
                          autoFocus
                        />
                        <button onClick={saveEditTopic} style={{ border: 'none', background: 'transparent', color: 'var(--primary)', fontSize: '12px', cursor: 'pointer', padding: 0 }}>✓</button>
                      </>
                    ) : (
                      <>
                        {t}
                        <button onClick={async () => {
                          const ok = await copyText(`#${t}#`)
                          show(ok ? `已复制 #${t}#` : '复制失败', ok ? 'success' : 'error')
                        }} title="复制话题" style={{ border: 'none', background: 'transparent', color: '#6b7280', fontSize: '11px', cursor: 'pointer', padding: 0 }}>📋</button>
                        <button onClick={() => startEditTopic(i)} style={{ border: 'none', background: 'transparent', color: 'var(--text-sub)', fontSize: '11px', cursor: 'pointer', padding: 0 }}>✎</button>
                        <button onClick={() => removeTopic(t)} style={{ border: 'none', background: 'transparent', color: '#e11d48', fontSize: '13px', cursor: 'pointer', padding: 0, lineHeight: 1 }}>×</button>
                      </>
                    )}
                  </span>
                ))}
              </div>
            </>
          )}
        </div>
        <p style={{ fontSize: '12px', color: 'var(--gray-400)', margin: '10px 0 0' }}>
          💡 列表来自所有文案的自带话题；新增=全部加上，删除=全部移除，改名=在原条目上替换（改动即时生效）
        </p>
      </Modal>

      <ConfirmModal
        open={!!delCopyId}
        onClose={() => setDelCopyId(null)}
        onConfirm={() => { deleteCopy(id, delCopyId); show('文案已删除', 'success') }}
        title="删除文案"
        message="确定删除这条文案吗？"
        confirmText="删除"
        danger
        xs
      />

      {/* 生成相似弹窗（参考图二） */}
      {genModal.open && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: '#f5f0f3',
            zIndex: 2000,
            display: 'flex',
            flexDirection: 'column',
            animation: 'fadeIn 0.2s ease',
          }}
        >
          {/* 顶部导航栏 */}
          <div style={{
            padding: 'calc(12px + var(--safe-top)) 8px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            background: '#fff',
            borderBottom: '1px solid rgba(0,0,0,0.06)',
            flexShrink: 0,
          }}>
            <button
              onClick={() => setGenModal({ open: false, copy: null })}
              style={{
                width: '44px', height: '44px', borderRadius: '50%',
                border: 'none', background: 'rgba(0,0,0,0.05)',
                fontSize: '18px', color: 'var(--text-main)',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}
            >‹</button>
            <h2 style={{ margin: 0, fontSize: '17px', fontWeight: 600, flex: 1, color: 'var(--text-main)' }}>
              生成相似
            </h2>
            <span style={{ fontSize: '12px', color: 'var(--text-sub)', background: 'rgba(0,0,0,0.05)', padding: '4px 10px', borderRadius: '8px' }}>
              抖音文案生成器
            </span>
          </div>

          {/* 原文案固定区（不随内容滚动） */}
          {genModal.copy && (
            <div style={{ flexShrink: 0, padding: '12px 16px 0', background: 'var(--bg)' }}>
              <div style={{ ...glassStyle, padding: '12px 14px' }}>
                <div style={{ fontSize: '12px', fontWeight: 600, color: 'var(--text-sub)', marginBottom: '6px' }}>原文案</div>
                <div style={{ fontSize: '13px', lineHeight: 1.6, color: 'var(--text-main)', whiteSpace: 'pre-wrap' }}>{genModal.copy.content}</div>
              </div>
            </div>
          )}

          {/* 可滚动内容区 */}
          <div style={{ flex: 1, overflow: 'auto', padding: '16px' }}>
            {/* 生成结果区 */}
            {genLoading && <div style={{ textAlign: 'center', color: 'var(--text-sub)', padding: 30 }}>生成中…</div>}
            {!genLoading && genResults.length === 0 && <div style={{ textAlign: 'center', color: 'var(--text-sub)', padding: 30 }}>没有相似变体</div>}
            {genResults.length > 0 && (
              <div>
                <div style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: '12px',
                }}>
                  <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--text-main)' }}>
                  ✨ 生成结果
                  </h3>
                  <span style={{
                    fontSize: '12px', color: 'var(--primary)',
                    background: 'rgba(236, 72, 182, 0.08)',
                    padding: '3px 10px', borderRadius: '8px',
                  }}>{genResults.length} 条</span>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
                  {genResults.map((result) => (
                    <div key={result.id} style={{
                      ...glassStyle,
                      padding: '14px',
                      borderLeft: `4px solid ${STYLE_OPTIONS.find(s => s.key === result.style)?.color || '#a78bfa'}`,
                    }}>
                      {/* 文案内容 */}
                      <div style={{
                        fontSize: '14px',
                        lineHeight: 1.75,
                        color: 'var(--text-main)',
                        whiteSpace: 'pre-wrap',
                        marginBottom: '12px',
                      }}>
                        {result.content}
                      </div>

                      {/* 操作按钮 */}
                      <div style={{ display: 'flex', gap: '8px' }}>
                        <button
                          onClick={() => handleCopyContent(result.content)}
                          style={{
                            flex: 1,
                            padding: '9px',
                            borderRadius: '10px',
                            border: '1.5px solid rgba(167, 139, 250, 0.3)',
                            background: '#fff',
                            color: '#7c3aed',
                            fontSize: '13px',
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >📋 复制文案</button>
                        <button
                          onClick={() => handleCollectResult(result)}
                          disabled={result.collected}
                          style={{
                            flex: 1,
                            padding: '9px',
                            borderRadius: '10px',
                            border: 'none',
                            background: result.collected
                              ? 'linear-gradient(135deg, #34d399, #10b981)'
                              : 'rgba(255,255,255,0.7)',
                            color: result.collected ? '#fff' : 'var(--text-main)',
                            fontSize: '13px',
                            fontWeight: 600,
                            cursor: result.collected ? 'default' : 'pointer',
                            opacity: result.collected ? 0.9 : 1,
                          }}
                        >{result.collected ? '✅ 已收藏' : '📥 收藏'}</button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

function CopyCard({
  copy,
  onCopyContent,
  onEdit, onToggleOrder, onToggleHot, onToggleUsed, onTogglePin, onTogglePinBottom, onDelete, onSimilar,
}) {
  // 左侧强调条配色与 PC 文案库统一：置顶=粉 / 置底=蓝 / 出单=绿 / 爆单=红 / 用过=黄
  const cardAccent = copy.pinned
    ? { borderLeft: '4px solid #b8517f', borderTop: '3px solid #f2cbdd', background: '#fdf9fb' }
    : copy.pinnedBottom
      ? { borderLeft: '4px solid #2563eb', borderTop: '3px solid #93c5fd', background: '#f8faff' }
      : copy.hasOrder
        ? { borderLeft: '4px solid #10b981', borderTop: '3px solid #34d399' }
        : copy.hasHot
          ? { borderLeft: '4px solid #ef4444', borderTop: '3px solid #f87171' }
          : copy.used
            ? { borderLeft: '4px solid #f59e0b' }
            : {}

  return (
    <div style={{
      ...glassStyle,
      padding: '14px 14px 12px',
      position: 'relative',
      ...cardAccent,
    }}>
      {/* 右上角操作按钮：相似 / 置顶 / 编辑 / 删除 */}
      <div style={{ position: 'absolute', top: '8px', right: '8px', display: 'flex', gap: '4px', zIndex: 2 }}>
        {/* 暂时隐藏相似按钮
        <button
          onClick={onSimilar}
          aria-label="生成相似文案"
          title="生成相似文案"
          style={{
            height: '30px', padding: '0 10px', borderRadius: '15px',
            border: 'none', background: 'rgba(99,102,241,0.12)',
            color: '#4f46e5', fontSize: '12px', fontWeight: 600, cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)', whiteSpace: 'nowrap',
          }}
        >✨相似</button>
        */}
        {/* 置顶：已置顶时粉底白图标，未置顶为淡灰（与 PC 文案库同一字段 pinned） */}
        <button
          onClick={onTogglePin}
          aria-label={copy.pinned ? '取消置顶' : '置顶文案'}
          title={copy.pinned ? '取消置顶' : '置顶这条文案'}
          style={{
            width: '30px', height: '30px', borderRadius: '50%',
            border: copy.pinned ? 'none' : '1px solid rgba(184,81,127,0.18)',
            background: copy.pinned ? '#b8517f' : 'rgba(253,241,246,0.9)',
            color: copy.pinned ? '#fff' : '#b8517f',
            cursor: 'pointer', padding: 0,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ display: 'block' }}>
            <path d="M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z" />
          </svg>
        </button>
        {/* 置底：已置底时蓝底白图标，未置底为淡蓝（与 PC 文案库同一字段 pinnedBottom） */}
        <button
          onClick={onTogglePinBottom}
          aria-label={copy.pinnedBottom ? '取消置底' : '置底文案'}
          title={copy.pinnedBottom ? '取消置底' : '置底这条文案'}
          style={{
            width: '30px', height: '30px', borderRadius: '50%',
            border: copy.pinnedBottom ? 'none' : '1px solid rgba(37,99,235,0.18)',
            background: copy.pinnedBottom ? '#2563eb' : 'rgba(239,246,255,0.9)',
            color: copy.pinnedBottom ? '#fff' : '#2563eb',
            cursor: 'pointer', padding: 0,
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 1px 4px rgba(0,0,0,0.04)',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ display: 'block', transform: 'rotate(180deg)' }}>
            <path d="M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z" />
          </svg>
        </button>
        <button
          onClick={onEdit}
          aria-label="编辑文案"
          style={{
            width: '30px', height: '30px', borderRadius: '50%',
            border: 'none', background: 'rgba(244,114,182,0.12)',
            color: '#be185d', fontSize: '14px', cursor: 'pointer',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 1px 4px rgba(0,0,0,0.06)',
          }}
        >✏️</button>
        <button
          onClick={onDelete}
          aria-label="删除文案"
          style={{
            width: '30px', height: '30px', borderRadius: '50%',
            border: '1px solid rgba(236,72,153,0.18)', background: '#fce7f3',
            color: '#ec4899', cursor: 'pointer',
            display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
            boxShadow: '0 1px 4px rgba(0,0,0,0.04)', padding: 0,
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ display: 'block' }}><path d="M18 6 6 18M6 6l12 12" /></svg>
        </button>
      </div>

      {/* 文案内容 */}
      <div style={{
        background: 'rgba(255, 255, 255, 0.5)',
        borderRadius: '10px',
        padding: '12px 14px',
        fontSize: '14px',
        lineHeight: 1.7,
        color: 'var(--text-main)',
        whiteSpace: 'pre-wrap',
        marginBottom: '8px',
        border: '1px solid rgba(255, 255, 255, 0.5)',
        // 右上角按钮区宽度约 72px，留出右侧 padding 避免文案贴边
        paddingRight: '80px',
      }}>
        {/* 仅展示层去掉末尾空白行：pre-wrap 下尾部换行会渲染成按钮上方的大片空白；复制时仍用原文案 */}
        {String(copy.content || '').replace(/\s+$/, '')}
      </div>

      {/* 状态标签（无风格时不渲染，避免占出一行空白） */}
      {copy.style && (
        <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '8px' }}>
          <span style={{
            fontSize: '11px', color: '#c2410c', background: 'rgba(255, 237, 213, 0.8)',
            padding: '3px 9px', borderRadius: '8px', fontWeight: 500,
          }}>风格：{copy.style}</span>
        </div>
      )}

      {/* 操作按钮区（编辑/删除已搬到右上角）；「用过」后日期紧跟按钮右侧 */}
      <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap', alignItems: 'center' }}>
        <ActionBtn active={copy.used} onClick={onToggleUsed} activeColor="warn">
          用过
        </ActionBtn>
        {copy.used && (() => {
          const d = copy.usedDate ? daysDiff(copy.usedDate) : null
          // daysDiff：过去为负、今天为 0、未来为正；只有 0 才是「今天」
          const desc = d === null ? '' : d === 0 ? '今天' : d < 0 ? `${-d}天前` : `${d}天后`
          return desc
            ? <span style={{ fontSize: '11px', color: '#b7791f', fontWeight: 600, whiteSpace: 'nowrap' }}>{desc}</span>
            : null
        })()}
        <ActionBtn active={copy.hasOrder} onClick={onToggleOrder} activeColor="success">
          {copy.hasOrder ? '💰 取消出单' : '💰 出单'}
        </ActionBtn>
        <ActionBtn active={copy.hasHot} onClick={onToggleHot} activeColor="hot">
          {copy.hasHot ? '🔥 取消爆单' : '🔥 爆单'}
        </ActionBtn>
      </div>

      {/* 复制文案按钮（放卡片最底部，逻辑不变：复制该条文案） */}
      <div style={{ display: 'flex', gap: '8px', marginTop: '10px' }}>
        <button
          onClick={onCopyContent}
          style={{
            flex: 1,
            padding: '10px',
            background: 'linear-gradient(135deg, #f472b6 0%, #ec4899 100%)',
            color: '#fff',
            borderRadius: '10px',
            fontSize: '13px',
            fontWeight: 600,
            boxShadow: '0 2px 8px rgba(244, 114, 182, 0.25)',
          }}
        >📋 复制文案</button>
      </div>

    </div>
  )
}

function ActionBtn({ children, onClick, active, activeColor = 'primary', tone }) {
  const colorMap = {
    primary: { bg: 'linear-gradient(135deg, #f472b6, #ec4899)', text: '#fff' },
    success: { bg: 'linear-gradient(135deg, #34d399, #10b981)', text: '#fff' },
    info: { bg: 'linear-gradient(135deg, #22d3ee, #06b6d4)', text: '#fff' },
    // 黄色（与 PC 文案库「用过」同色系：出单绿 / 爆单红 / 用过黄）
    warn: { bg: 'linear-gradient(135deg, #fbbf24, #f59e0b)', text: '#fff' },
    danger: { bg: 'linear-gradient(135deg, #fb7185, #f43f5e)', text: '#fff' },
    hot: { bg: 'linear-gradient(135deg, #f43f5e, #dc2626)', text: '#fff' },
  }
  // tone：非激活时的静态样式（用于「编辑 / 删除」这类次要操作）
  const toneMap = {
    neutral: { bg: 'rgba(255, 255, 255, 0.45)', text: 'var(--text-sub)', border: '1px solid rgba(0, 0, 0, 0.08)' },
    danger: { bg: 'rgba(254, 226, 226, 0.6)', text: '#ef4444', border: '1px solid rgba(239, 68, 68, 0.28)' },
  }
  const activeStyle = active ? colorMap[activeColor] : null
  const t = tone ? toneMap[tone] : null
  const base = activeStyle || t || { bg: 'rgba(255, 255, 255, 0.5)', text: 'var(--text-sub)', border: '1px solid rgba(255, 255, 255, 0.6)' }
  return (
    <button
      onClick={onClick}
      style={{
        padding: '7px 12px',
        background: base.bg,
        color: base.text,
        borderRadius: '10px',
        fontSize: '12px',
        fontWeight: 600,
        border: base.border,
        cursor: 'pointer',
      }}
    >{children}</button>
  )
}
