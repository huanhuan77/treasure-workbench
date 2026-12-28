import { useState, useMemo, useRef, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { useToast } from '../components/Toast'
import { Modal, Field, inputStyle, btnPrimary, btnGhost, glassStyle } from '../components/Modal'
import { formatDate, todayStr, deadlineDesc, addDays, copyText, toDateInput } from '../utils/helpers'
import { isAccountsHidden, setAccountsHidden } from '../utils/accountVis'
import { sampleDays } from '../utils/publish'
import { SAMPLE_STATUS, SAMPLE_STATUS_ORDER, SAMPLE_STATUS_LIST, computeStatusStats, sampleMatchesFilter, getLogistics, getCounts, getTopStatus, isShotSample, isArchivedSample, orderPinnedSamples, EXEC_STATUS, LOGISTICS_STATUS } from '../utils/sampleStatus'
import { CATEGORIES } from '../utils/categories'
import { SampleForm } from '../components/SampleForm'

// 状态枚举统一从 sampleStatus.js 导入（SAMPLE_STATUS / SAMPLE_STATUS_ORDER / SAMPLE_STATUS_LIST）

import { ACCOUNTS as ALL_ACCOUNTS, ACCOUNT_COLOR, mapAccount } from '../utils/accounts'
const ACCOUNTS = ALL_ACCOUNTS

// 兼容旧数据：老样品只有 account（字符串），新样品有 accounts（数组）
function getAccounts(s) {
  if (Array.isArray(s?.accounts) && s.accounts.length) return s.accounts
  return s?.account ? [s.account] : []
}

// 样品的定向链接列表
function getLinks(s) {
  return Array.isArray(s?.links) ? s.links.filter((l) => l && l.url) : []
}

// 排序方式：custom=默认（可拖动自定义顺序），其余按日期字段排序
// defaultDir：收货日期默认最新在前；截止日期默认最紧急（最早）在前
const SORT_OPTIONS = [
  { key: 'custom', label: '默认' },
  { key: 'receiveDate', label: '收货日期', defaultDir: 'desc' },
  { key: 'deadline', label: '截止日期', defaultDir: 'asc' },
]

export function SamplesPage() {
  const navigate = useNavigate()
  const { samples, orders, addSample, deleteSample, updateSample } = useStore()
  const { show } = useToast()
  // 出单件数：与 PC 同口径，直接从出单台账按 sampleId 累加 qty
  const orderQtyBySample = useMemo(() => {
    const m = new Map()
    for (const o of orders || []) {
      if (!o || !o.sampleId) continue
      m.set(o.sampleId, (m.get(o.sampleId) || 0) + (Number(o.qty) > 0 ? Number(o.qty) : 1))
    }
    return m
  }, [orders])
  const [showAdd, setShowAdd] = useState(false)
  const [editing, setEditing] = useState(null)
  const [swipedId, setSwipedId] = useState(null)
  const [filter, setFilter] = useState(() => { const f = sessionStorage.getItem('samples_filter') || 'all'; return (f === 'un_arrived' || f === 'arrived') ? 'all' : f })
  // 账号选择弹窗
  const [accountModalOpen, setAccountModalOpen] = useState(false)
  const [accountDraft, setAccountDraft] = useState('all')
  const [accountSearch, setAccountSearch] = useState('')
  const [accountFilter, setAccountFilter] = useState(() => {
    const v = sessionStorage.getItem('samples_account') || ''
    return mapAccount(v) || 'all'
  })
  const [searchKeyword, setSearchKeyword] = useState('')
  // 已出单/未出单子筛选（仅在已发布tab下显示）
  const [orderFilter, setOrderFilter] = useState('all') // all | has | none
  // 排序：默认＝自定义顺序（可拖动）；也可按收货日期/截止日期排序
  const [sortKey, setSortKey] = useState('receiveDate')   // 默认按收货日期（新的在前）
  const [sortDir, setSortDir] = useState('desc')
  const handleSortClick = (key) => {
    if (key === 'custom') { setSortKey('custom'); setSortDir('desc'); return }
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))  // 再点一次切换升降序
      return
    }
    const opt = SORT_OPTIONS.find((o) => o.key === key)
    setSortKey(key)
    setSortDir(opt?.defaultDir || 'desc')
  }
  // 排序已迁移到弹窗内，外部不再需要 sortHint 变量
  // 隐藏样品卡上的账号标签（隐私/展示场景），全局开关持久化到本地
  const [hideAccount, setHideAccount] = useState(isAccountsHidden)
  const toggleHideAccount = () => {
    const next = !hideAccount
    setHideAccount(next)
    setAccountsHidden(next)
  }

  // 列表滚动容器 ref：列表改为内部滚动后，保存/恢复滚动位置都以它为基准（不再是 window）
  const listRef = useRef(null)

  // 补记发布快捷入口：跳到发布记录页并预填样品（及归属账号）
  const handleQuickPublish = (s) => {
    sessionStorage.setItem('samples_scroll', String(listRef.current?.scrollTop ?? 0))
    sessionStorage.setItem('samples_filter', filter)
    sessionStorage.setItem('samples_account', accountFilter)
    navigate('/publish-record/new', { state: { sampleId: s.id, accounts: getAccounts(s) } })
  }

  // 恢复滚动位置和筛选状态（从编辑/新增页返回时）
  useEffect(() => {
    const saved = sessionStorage.getItem('samples_scroll')
    const savedFilter = sessionStorage.getItem('samples_filter')
    const savedAccount = sessionStorage.getItem('samples_account')
    if (saved) {
      sessionStorage.removeItem('samples_scroll')
      // 列表改内部滚动容器后，恢复的是列表容器的 scrollTop（不再是 window）
      requestAnimationFrame(() => {
        if (listRef.current) listRef.current.scrollTop = parseInt(saved) || 0
      })
    }
    if (savedFilter) {
      sessionStorage.removeItem('samples_filter')
    }
    if (savedAccount) {
      sessionStorage.removeItem('samples_account')
    }
  }, [])

  const sorted = useMemo(() => samples, [samples])
  // 未分类样品数量（无 category 的样品）
  const uncatCount = useMemo(() => (samples || []).filter((s) => !isArchivedSample(s) && !(s.category || '').trim()).length, [samples])
  const filtered = useMemo(() => {
    // 「全部」仍不混入已放弃；点「已放弃」状态卡时单独列出归档样品（与 PC 同口径）
    if (filter === 'abandoned') return sorted.filter((s) => isArchivedSample(s))
    const active = sorted.filter((s) => !isArchivedSample(s))
    if (filter === 'all') return active
    return active.filter((s) => sampleMatchesFilter(s, filter))
  }, [sorted, filter])
  const accountFiltered = useMemo(() => {
    let r = filtered
    if (accountFilter !== 'all') r = r.filter((s) => getAccounts(s).includes(accountFilter))
    if (searchKeyword.trim()) r = r.filter((s) => s.name.toLowerCase().includes(searchKeyword.trim().toLowerCase()))
    // 已出单/未出单筛选（仅在已发布tab下生效）：与 ×N 同一口径，从出单台账算
    if (filter === 'published' && orderFilter !== 'all') {
      r = r.filter((s) => {
        const hasOrder = (orderQtyBySample.get(s.id) || 0) > 0
        return orderFilter === 'has' ? hasOrder : !hasOrder
      })
    }
    return r
  }, [filtered, accountFilter, searchKeyword, filter, orderFilter, orderQtyBySample])

  // 按所选方式排序；custom 时保持 store 顺序（可拖动自定义）；最后再按置顶/置底稳定分组
  const displayed = useMemo(() => {
    let list
    if (sortKey === 'custom') list = accountFiltered
    else {
      const dir = sortDir === 'asc' ? 1 : -1
      list = [...accountFiltered].sort((a, b) => {
        const va = a[sortKey] || ''
        const vb = b[sortKey] || ''
        if (!va && !vb) return (a.name || '').localeCompare(b.name || '')
        if (!va) return 1   // 缺日期的排最后
        if (!vb) return -1
        return va.localeCompare(vb) * dir
      })
    }
    return orderPinnedSamples(list)
  }, [accountFiltered, sortKey, sortDir])

  const togglePin = (s) => {
    const next = !s.pinned
    updateSample(s.id, { pinned: next, ...(next ? { pinnedBottom: false } : {}) })
    show(next ? '已置顶' : '已取消置顶', 'success')
  }
  const togglePinBottom = (s) => {
    const next = !s.pinnedBottom
    updateSample(s.id, { pinnedBottom: next, ...(next ? { pinned: false } : {}) })
    show(next ? '已置底' : '已取消置底', 'success')
  }

  const statusStats = useMemo(() => computeStatusStats(samples, accountFilter), [samples, accountFilter])


  // 悬浮+按钮可拖动
  const [fabPos, setFabPos] = useState(() => {
    try { const d = localStorage.getItem('sampleFabPos'); if (d) return JSON.parse(d) } catch(e) {}
    return { x: 0, y: 0 }
  })
  const fabPosRef = useRef(fabPos)
  const fabRef = useRef(null)
  const dragInfo = useRef(null)
  const [fabDragging, setFabDragging] = useState(false)

  const onFabPDown = (e) => {
    e.stopPropagation()
    const r = fabRef.current.getBoundingClientRect()
    dragInfo.current = { sx: e.clientX, sy: e.clientY, ox: r.left, oy: r.top, moved: false }
    setFabDragging(true)
  }
  const onFabPMove = (e) => {
    if (!dragInfo.current) return
    const dx = e.clientX - dragInfo.current.sx
    const dy = e.clientY - dragInfo.current.sy
    if (Math.abs(dx) > 5 || Math.abs(dy) > 5) dragInfo.current.moved = true
    const sz = 56
    let x = Math.max(8, Math.min(window.innerWidth - sz - 8, dragInfo.current.ox + dx))
    let y = Math.max(8, Math.min(window.innerHeight - sz - 8, dragInfo.current.oy + dy))
    fabPosRef.current = { x, y }
    setFabPos({ x, y })
  }
  const endFabDrag = (tap) => {
    if (!dragInfo.current) return
    const m = dragInfo.current.moved
    dragInfo.current = null
    setFabDragging(false)
    if (m) {
      try { localStorage.setItem('sampleFabPos', JSON.stringify(fabPosRef.current)) } catch(e) {}
    } else if (tap) {
      sessionStorage.setItem('samples_scroll', String(listRef.current?.scrollTop ?? 0))
      sessionStorage.setItem('samples_filter', filter)
      sessionStorage.setItem('samples_account', accountFilter)
      navigate('/samples/new', { state: { account: accountFilter } })
    }
  }

  return (
    <div className="app-container scroll-lock-page" style={{ display: 'flex', flexDirection: 'column' }}>
      <header className="pc-header" style={{ padding: 'calc(16px + var(--safe-top)) 20px 10px', flexShrink: 0 }}>
        {/* 第一行：标题 + 搜索框 + 隐藏账号（搜索框旁边） */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 700, color: 'var(--text-main)', whiteSpace: 'nowrap' }}>样品记录</h1>
          <div style={{ flex: 1 }} />
          <input value={searchKeyword} onChange={(e) => setSearchKeyword(e.target.value)}
            onBlur={() => { window.scrollTo(0, 0); if (listRef.current) listRef.current.scrollTop = 0 }}
            placeholder="搜索产品名称…"
            style={{ width: 'min(42vw, 180px)', boxSizing:'border-box', padding:'6px 12px', borderRadius:'999px',
              border:'1px solid rgba(255,255,255,0.6)', background:'rgba(255,255,255,0.5)',
              fontSize:'13px', outline:'none', fontFamily:'inherit', color:'var(--text-main)' }}
          />
          <button onClick={toggleHideAccount} title={hideAccount ? '点击显示账号标签' : '点击隐藏账号标签'} style={{
            padding: '5px 11px', borderRadius: '999px', border: '1px solid rgba(99,102,241,0.35)',
            background: hideAccount ? 'rgba(99,102,241,0.12)' : 'rgba(255,255,255,0.5)',
            color: hideAccount ? '#4f46e5' : 'var(--text-sub)', fontSize: '12px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
          }}>
            {hideAccount ? '🙈 隐藏' : '👁 显示'}
          </button>
        </div>
        {/* 第二行：全部账号 + 排序方式 同一行横滚 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', overflowX: 'auto' }}>
          <button onClick={() => { setAccountDraft(accountFilter); setAccountSearch(''); setAccountModalOpen(true) }} title="选择账号" style={{
            padding: '5px 13px', borderRadius: '999px',
            border: '1px solid rgba(244,114,182,0.35)',
            background: accountFilter === 'all' ? 'rgba(255,255,255,0.5)' : 'rgba(244,114,182,0.12)',
            color: accountFilter === 'all' ? 'var(--text-sub)' : '#ec4899',
            fontSize: '12px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
            display: 'flex', alignItems: 'center', gap: '4px', flexShrink: 0,
          }}>
            <span style={{ fontSize: '11px' }}>👤</span>
            <span>{accountFilter === 'all' ? '全部账号' : accountFilter}</span>
            <span style={{ fontSize: '9px', opacity: .7 }}>▾</span>
          </button>
          {SORT_OPTIONS.map((o) => {
            const active = sortKey === o.key
            const dateActive = active && o.key !== 'custom'
            return (
              <button key={o.key} onClick={() => handleSortClick(o.key)} style={{
                flex: '0 0 auto', padding: '5px 12px', borderRadius: '999px',
                border: active ? '1.5px solid var(--primary)' : '1px solid rgba(244,114,182,0.3)',
                background: active ? 'linear-gradient(135deg,#f472b6,#ec4899)' : 'rgba(255,255,255,0.5)',
                color: active ? '#fff' : 'var(--text-sub)',
                fontSize: '12px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
                display: 'flex', alignItems: 'center', gap: '3px', flexShrink: 0,
              }}>
                <span>{o.label}</span>
                {dateActive && <span style={{ fontSize: '10px', opacity: .9 }}>{sortDir === 'desc' ? '↓' : '↑'}</span>}
              </button>
            )
          })}
        </div>
        <p style={{ margin: '8px 0 0', fontSize: '12px', color: 'var(--text-sub)' }}>
          共 {Object.values(statusStats).reduce((a,b) => a + b, 0) - (statusStats['abandoned'] || 0)} 个样品
          {' · '}{SAMPLE_STATUS_LIST.filter((s) => statusStats[s.key] > 0).map((s) => `${s.icon}${statusStats[s.key]}`).join('  ')}
        </p>
        {/* 查重：名称归一化后分组，>1条的组提示重复 */}
        {(() => {
          const norm = (s) => (s.name || '').replace(/[\s　()（）·\-—_\/\\]/g, '').toLowerCase()
          const groups = {}
          for (const s of (samples || [])) {
            if (s.archived || s.status === 'abandoned') continue
            const k = norm(s)
            if (!k) continue
            ;(groups[k] = groups[k] || []).push(s)
          }
          const dups = Object.values(groups).filter((g) => g.length > 1)
          if (!dups.length) return null
          return (
            <div style={{ margin: '8px 0 0', padding: '8px 10px', background: '#fef3c7', borderRadius: '8px', fontSize: '12px', color: '#92400e' }}>
              ⚠️ 发现 {dups.length} 组重复样品：{dups.map((g) => g[0].name).join('、')}
            </div>
          )
        })()}
      </header>

      {/* 状态分组卡：一排横滚，每张显示该状态汇总（点选切换 filter） */}
      <div style={{ display: 'flex', gap: '6px', padding: '2px 8px 6px', overflowX: 'auto', flexShrink: 0 }}>
        {/* 全部 */}
        {(() => {
          const allCnt = Object.values(statusStats).reduce((a, b) => a + b, 0) - (statusStats['abandoned'] || 0)
          const active = filter === 'all'
          return (
            <button
              onClick={() => setFilter('all')}
              style={{
                flex: '1 0 auto', minWidth: '88px', maxWidth: '110px',
                padding: '7px 9px', borderRadius: '10px', textAlign: 'left', cursor: 'pointer',
                background: 'rgba(255,255,255,0.65)',
                border: active ? '1.5px solid #64748b' : '1px solid rgba(255,255,255,0.7)',
                boxShadow: active ? '0 4px 12px rgba(100,116,139,0.18)' : '0 2px 8px rgba(0,0,0,0.04)',
                transition: 'all 0.15s',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '3px', whiteSpace: 'nowrap', overflow: 'hidden' }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: '#64748b', flexShrink: 0 }} />
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-sub)', overflow: 'hidden', textOverflow: 'ellipsis' }}>🗂 全部</span>
              </div>
              <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-main)', lineHeight: 1 }}>{allCnt}</div>
            </button>
          )
        })()}
        {SAMPLE_STATUS_LIST.filter((f) => f.key !== 'un_arrived').map((f) => {
          const cnt = statusStats[f.key] || 0
          const active = filter === f.key
          return (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              style={{
                flex: '1 0 auto', minWidth: '88px', maxWidth: '110px',
                padding: '7px 9px', borderRadius: '10px', textAlign: 'left', cursor: 'pointer',
                background: 'rgba(255,255,255,0.65)',
                border: active ? `1.5px solid ${f.color}` : '1px solid rgba(255,255,255,0.7)',
                boxShadow: active ? `0 4px 12px ${f.color}26` : '0 2px 8px rgba(0,0,0,0.04)',
                transition: 'all 0.15s',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '3px', whiteSpace: 'nowrap', overflow: 'hidden' }}>
                <span style={{ width: '6px', height: '6px', borderRadius: '50%', background: f.color, flexShrink: 0 }} />
                <span style={{ fontSize: '11px', fontWeight: 600, color: 'var(--text-sub)', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.icon} {f.label}</span>
              </div>
              <div style={{ fontSize: '18px', fontWeight: 800, color: 'var(--text-main)', lineHeight: 1 }}>{cnt}</div>
            </button>
          )
        })}
      </div>

      {/* 已发布tab下的出单筛选子chips */}
      {filter === 'published' && (
        <div style={{ display: 'flex', gap: '6px', padding: '0 8px 6px', overflowX: 'auto', flexShrink: 0 }}>
          {[
            { key: 'all', label: '全部已发布' },
            { key: 'has', label: '已出单' },
            { key: 'none', label: '未出单' },
          ].map((o) => {
            const active = orderFilter === o.key
            const cnt = o.key === 'all' ? filtered.length :
              o.key === 'has' ? filtered.filter((s) => (orderQtyBySample.get(s.id) || 0) > 0).length :
              filtered.filter((s) => (orderQtyBySample.get(s.id) || 0) === 0).length
            return (
              <button key={o.key} onClick={() => setOrderFilter(o.key)} style={{
                flex: '0 0 auto', padding: '5px 14px', borderRadius: '999px', fontSize: '12px', fontWeight: 600,
                border: active ? 'none' : '1px solid rgba(244,114,182,0.3)',
                background: active ? 'linear-gradient(135deg,#f472b6,#ec4899)' : 'rgba(255,255,255,0.6)',
                color: active ? '#fff' : 'var(--text-sub)', cursor: 'pointer', whiteSpace: 'nowrap',
              }}>{o.label} ({cnt})</button>
            )
          })}
        </div>
      )}

      {/* 未分类样品入口：存在无分类样品时提示，点进去可批量补分类 */}
      {uncatCount > 0 && (
        <button
          onClick={() => navigate('/samples/uncategorized')}
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px',
            margin: '0 16px 8px', padding: '9px 12px', borderRadius: '10px', cursor: 'pointer',
            background: 'rgba(109,40,217,0.08)', border: '1px solid rgba(109,40,217,0.25)',
            color: '#6d28d9', fontSize: '12px', fontWeight: 700, textAlign: 'left',
          }}
        >
          <span>🏷️ {uncatCount} 个样品还没分类 · 去设置</span>
          <span style={{ fontSize: '16px', lineHeight: 1 }}>›</span>
        </button>
      )}

      {/* 列表：独立滚动 */}
      <div ref={listRef} className="pc-list" style={{ flex: 1, overflowY: 'auto', padding: '4px 8px calc(88px + var(--safe-bottom, 0px))', WebkitOverflowScrolling: 'touch' }}>
        {accountFiltered.length === 0 ? (
          <div style={{ ...glassStyle, textAlign: 'center', padding: '50px 20px', color: 'var(--text-sub)' }}>
            <div style={{ fontSize: '40px', marginBottom: '8px' }}>🏷️</div>
            <p style={{ fontSize: '14px', margin: 0 }}>暂无样品记录</p>
          </div>
        ) : (
          <div className="pc-grid" style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                {displayed.map((s) => {
                  const st = SAMPLE_STATUS[s.status] || SAMPLE_STATUS.un_arrived
                  const dl = deadlineDesc(s.deadline)
                  const dlMatch = dl && dl.match(/(\d+)天/)
                  const dlDays = dlMatch ? parseInt(dlMatch[1], 10) : (dl && dl.includes('今天') ? 0 : null)
                  const dlColor = dl && dl.includes('过期') ? '#ef4444' :
                                  dlDays === 0 ? '#ef4444' :
                                  dlDays !== null && dlDays <= 3 ? '#ef4444' :
                                  dlDays !== null && dlDays <= 7 ? '#ea580c' : 'var(--text-sub)'
                  const acList = getAccounts(s).map(a => ({ name: a, ...(ACCOUNT_COLOR[a] || { c: '#8b6f7a', bg: 'rgba(255,255,255,0.5)' }) }))

                  return                   <SampleCard key={s.id} s={s} st={st} dl={dl} dlColor={dlColor} acList={acList}
                    orderQty={orderQtyBySample.get(s.id) || 0}
                    swipedId={swipedId} setSwipedId={setSwipedId}
                    hideAccount={hideAccount}
                    show={show}
                    onQuickPublish={handleQuickPublish}
                    onEdit={() => {
                      sessionStorage.setItem('samples_scroll', String(listRef.current?.scrollTop ?? 0))
                      sessionStorage.setItem('samples_filter', filter)
                      sessionStorage.setItem('samples_account', accountFilter)
                      setSwipedId(null)
                      navigate(`/samples/${s.id}/edit`)
                    }}
                    onDelete={() => {
                      setSwipedId(null)
                      if (confirm('删除该样品？')) { deleteSample(s.id); show('已删除', 'success') }
                    }}
                    onQuickShot={() => {
                      setSwipedId(null)
                      updateSample(s.id, { isShot: true })
                      show('已标记为已拍', 'success')
                    }}
                    onTogglePin={() => togglePin(s)}
                    onTogglePinBottom={() => togglePinBottom(s)}
                  />
                })}
              </div>
        )}
      </div>

      {/* 添加按钮 — 可拖动悬浮 */}
      <button
        ref={fabRef}
        onPointerDown={onFabPDown}
        onPointerMove={onFabPMove}
        onPointerUp={() => endFabDrag(true)}
        onPointerCancel={() => endFabDrag(true)}
        style={{
          position: 'fixed',
          left: (fabPos.x || window.innerWidth - 76) + 'px',
          top: (fabPos.y || window.innerHeight - 148) + 'px',
          width: '56px',
          height: '56px',
          borderRadius: '50%',
          background: 'linear-gradient(135deg, #f472b6 0%, #ec4899 100%)',
          color: '#fff',
          fontSize: '30px',
          fontWeight: 300,
          lineHeight: 1,
          boxShadow: fabDragging ? '0 12px 32px rgba(244,114,182,0.5)' : '0 8px 24px rgba(244,114,182,0.4)',
          zIndex: 50,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          touchAction: 'none',
          cursor: fabDragging ? 'grabbing' : 'grab',
          transition: fabDragging ? 'none' : 'box-shadow 0.2s',
          userSelect: 'none',
          WebkitUserSelect: 'none',
        }}
      >+</button>

      {/* 排序方式已外置为头部第三行常显 chips（见 header） */}

      {/* 账号选择弹窗（仿抖音选号样式：标题居中+取消/确定+搜索框+单选列表） */}
      <Modal open={accountModalOpen} onClose={() => setAccountModalOpen(false)} title="账号">
        <div style={{ margin: '-8px -22px 0' }}>
          {/* 列表 */}
          <div style={{ maxHeight: '55vh', overflowY: 'auto' }}>
            {[{ key: 'all', name: '全部账号', color: '#ec4899', initial: '全' },
              ...ACCOUNTS.map((a) => ({ key: a, name: a, color: (ACCOUNT_COLOR[a] || { c: '#8b6f7a' }).c, initial: a.slice(0, 1) }))]
              .map((o, idx, arr) => (
                <button key={o.key} onClick={() => setAccountDraft(o.key)} style={{
                  width: '100%', display: 'flex', alignItems: 'center', gap: '12px',
                  padding: '12px 22px', background: 'transparent', border: 'none',
                  cursor: 'pointer', textAlign: 'left',
                  borderTop: idx > 0 ? '1px solid rgba(0,0,0,0.04)' : 'none',
                }}>
                  <span style={{
                    width: '40px', height: '40px', borderRadius: '50%', flexShrink: 0,
                    background: o.color, color: '#fff',
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                    fontSize: '16px', fontWeight: 700,
                  }}>{o.initial}</span>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: '15px', fontWeight: 600, color: 'var(--text-main)', display: 'flex', alignItems: 'center', gap: '6px' }}>
                      {o.name}
                      {o.key !== 'all' && <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '4px', background: 'rgba(124,58,237,0.12)', color: '#7c3aed', fontWeight: 700 }}>LV1</span>}
                    </div>
                    <div style={{ fontSize: '12px', color: 'var(--text-sub)', marginTop: '2px' }}>
                      {o.key === 'all' ? `共 ${Object.values(statusStats).reduce((a, b) => a + b, 0) - (statusStats['abandoned'] || 0)} 个样品` : `共 ${(samples || []).filter((s) => getAccounts(s).includes(o.key)).length} 个样品`}
                    </div>
                  </div>
                  {/* 右侧圆圈单选 */}
                  <span style={{
                    width: '20px', height: '20px', borderRadius: '50%', flexShrink: 0,
                    border: accountDraft === o.key ? `6px solid ${o.color}` : '2px solid #d1d5db',
                    boxSizing: 'border-box',
                    transition: 'border 0.15s',
                  }} />
                </button>
              ))}
          </div>
          <div style={{ display: 'flex', gap: '10px', padding: '12px 22px', borderTop: '1px solid rgba(0,0,0,0.06)' }}>
            <button onClick={() => setAccountModalOpen(false)} style={{
              flex: 1, padding: '12px', borderRadius: '10px',
              background: 'rgba(0,0,0,0.04)', color: 'var(--text-sub)', border: 'none',
              fontSize: '14px', fontWeight: 600, cursor: 'pointer',
            }}>取消</button>
            <button             onClick={() => {
              setAccountFilter(accountDraft)
              setFilter('all')
              sessionStorage.setItem('samples_account', accountDraft)
              setAccountModalOpen(false)
            }} style={{
              flex: 1, padding: '12px', borderRadius: '10px',
              background: 'linear-gradient(135deg,#f472b6,#ec4899)', color: '#fff', border: 'none',
              fontSize: '14px', fontWeight: 600, cursor: 'pointer',
              boxShadow: '0 4px 14px rgba(244,114,182,0.3)',
            }}>确定</button>
          </div>
        </div>
      </Modal>

      {(showAdd || editing) && (
        <SampleForm
          sample={editing}
          onClose={() => { setShowAdd(false); setEditing(null) }}
          onSave={(data) => {
            if (editing) {
              updateSample(editing.id, data)
              show('已更新', 'success')
            } else {
              addSample(data)
              const n = (Array.isArray(data.accounts) ? data.accounts : []).filter(Boolean).length
              show(n > 1 ? `已按 ${n} 个账号拆分为 ${n} 条样品` : '已添加', 'success')
            }
            setShowAdd(false)
            setEditing(null)
          }}
          onDelete={editing ? () => { deleteSample(editing.id); setEditing(null); show('已删除', 'success') } : null}
        />
      )}
    </div>
  )
}

// 可拖拽排序的样品卡片
function SampleCard({ s, st, dl, dlColor, acList, swipedId, setSwipedId, hideAccount, show, onEdit, onDelete, onQuickShot, onTogglePin, onTogglePinBottom, orderQty = 0 }) {
  const logistics = getLogistics(s)
  const logInfo = LOGISTICS_STATUS[logistics]
  const logColor = logInfo ? logInfo.color : '#94a3b8'
  const repStatus = getTopStatus(s)
  const repInfo = SAMPLE_STATUS[repStatus]
  const isSwiped = swipedId === s.id
  return (
    <div>
      <div style={{ position: 'relative', overflow: 'hidden', borderRadius: '8px' }}>
        {/* 左滑操作按钮 */}
        <div style={{ position: 'absolute', right: 0, top: 0, bottom: 0, display: 'flex', alignItems: 'center', gap: '2px', paddingRight: '4px' }}>
          <button onClick={onQuickShot} style={{ width: '60px', height: '80%', border: 'none', background: '#06b6d4', color: '#fff', fontSize: '12px', fontWeight: 600, cursor: 'pointer', borderRadius: '10px' }}>已拍</button>
          <button onClick={onEdit} style={{ width: '60px', height: '80%', border: 'none', background: '#6366f1', color: '#fff', fontSize: '12px', fontWeight: 600, cursor: 'pointer', borderRadius: '10px' }}>编辑</button>
          <button onClick={onDelete} style={{ width: '60px', height: '80%', border: 'none', background: '#ef4444', color: '#fff', fontSize: '12px', fontWeight: 600, cursor: 'pointer', borderRadius: '10px' }}>删除</button>
        </div>
        {/* 可滑动内容 */}
        <div
          onClick={() => { if (isSwiped) { setSwipedId(null) } }}
          onTouchStart={(e) => { const t = e.touches[0]; e.currentTarget.dataset.swipeStart = `${t.clientX},${t.clientY}`; e.currentTarget.dataset.swiping = 'false' }}
          onTouchMove={(e) => { const t = e.touches[0]; const start = (e.currentTarget.dataset.swipeStart || '').split(',').map(Number); if (!start[0]) return; const dx = t.clientX - start[0]; const dy = t.clientY - start[1]; if (Math.abs(dx) > 15 && Math.abs(dx) > Math.abs(dy) * 1.5) e.currentTarget.dataset.swiping = 'true' }}
          onTouchEnd={(e) => { if (e.currentTarget.dataset.swiping === 'true') { setSwipedId(prev => prev === s.id ? null : s.id) } }}
          className="pc-card"
          style={{
            ...glassStyle, padding: '12px 14px 10px', borderLeft: `3px solid #e2e8f0`,
            transition: 'transform 0.2s ease', transform: isSwiped ? 'translateX(-190px)' : 'translateX(0)',
            position: 'relative', zIndex: 1, cursor: 'pointer',
          }}
        >
          {/* 第一行：产品名 + 分类 + 代表状态 */}
          <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 600, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', flex: '1', minWidth: '40px' }}>{s.name}</h3>
            {orderQty > 0 ? <span style={{ flexShrink: 0, fontSize: '11px', fontWeight: 700, color: '#fff', background: 'linear-gradient(135deg,#f472b6,#ec4899)', padding: '1px 8px', borderRadius: '8px', whiteSpace: 'nowrap' }}>×{orderQty}</span> : null}
            {s.category && <span style={{ fontSize: '10px', padding: '2px 7px', borderRadius: '6px', background: 'rgba(109,40,217,0.12)', color: '#6d28d9', fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>{s.category}</span>}
            {repInfo && <span style={{ fontSize: '11px', color: '#fff', background: repInfo.color, padding: '2px 8px', borderRadius: '8px', fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0 }}>{repInfo.label}</span>}
            {repStatus !== 'abandoned' && (
              <>
                <button
                  onClick={(e) => { e.stopPropagation(); if (isSwiped) setSwipedId(null); onTogglePin() }}
                  aria-label={s.pinned ? '取消置顶' : '置顶'}
                  title={s.pinned ? '取消置顶' : '置顶'}
                  style={{
                    width: '24px', height: '24px', padding: 0, border: s.pinned ? '1px solid #f3c1d8' : '1px solid transparent',
                    borderRadius: '6px', flexShrink: 0,
                    background: s.pinned ? '#fdf2f8' : 'transparent',
                    color: s.pinned ? '#c24786' : '#b0b7c3',
                    cursor: 'pointer', fontSize: '10px', fontWeight: 700, lineHeight: 1,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >顶</button>
                <button
                  onClick={(e) => { e.stopPropagation(); if (isSwiped) setSwipedId(null); onTogglePinBottom() }}
                  aria-label={s.pinnedBottom ? '取消置底' : '置底'}
                  title={s.pinnedBottom ? '取消置底' : '置底'}
                  style={{
                    width: '24px', height: '24px', padding: 0, border: s.pinnedBottom ? '1px solid #f3c1d8' : '1px solid transparent',
                    borderRadius: '6px', flexShrink: 0,
                    background: s.pinnedBottom ? '#fdf2f8' : 'transparent',
                    color: s.pinnedBottom ? '#c24786' : '#b0b7c3',
                    cursor: 'pointer', fontSize: '10px', fontWeight: 700, lineHeight: 1,
                    display: 'flex', alignItems: 'center', justifyContent: 'center',
                  }}
                >底</button>
              </>
            )}
          </div>
          {/* 第二行：账号 + 各账号发布/出单数字（发布按账号独立）+ 截止时间 */}
          <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap', fontSize: '11px', color: 'var(--text-sub)' }}>
            {acList.length > 0 && (
              hideAccount
                ? <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '5px', background: 'rgba(148,163,184,0.16)', color: '#64748b', fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0 }}>***</span>
                : acList.map((a) => {
                    const c = getCounts(s, a.name)
                    const stat = c.publishCount > 0 ? `发${c.publishCount}` : ''
                    const statColor = c.publishCount > 0 ? '#16a34a' : '#94a3b8'
                    const statBg = c.publishCount > 0 ? 'rgba(22,163,74,0.14)' : 'rgba(148,163,184,0.16)'
                    return (
                      <span key={a.name} style={{ display: 'inline-flex', alignItems: 'center', gap: '3px', fontSize: '10px', padding: '1px 6px', borderRadius: '5px', background: a.bg, color: a.c, fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0 }}>
                        {a.name}
                        {stat && <span style={{ fontSize: '9px', padding: '0 4px', borderRadius: '4px', background: statBg, color: statColor, fontWeight: 700 }}>{stat}</span>}
                      </span>
                    )
                  })
            )}
            {/* 发布提醒天数：只有比默认7天更快（<7天）才显示，默认7天不占位置 */}
            {acList.length > 0 && (() => {
              const days = acList.map((a) => sampleDays(s, a.name))
              const uniq = [...new Set(days)]
              const minD = Math.min(...days)
              if (minD >= 7) return null
              const hot = minD <= 5
              return (
                <span
                  title={acList.map((a) => `${a.name} ${sampleDays(s, a.name)} 天`).join(' / ')}
                  style={{
                    fontSize: '10px', padding: '1px 6px', borderRadius: '5px', fontWeight: 700,
                    whiteSpace: 'nowrap', flexShrink: 0,
                    background: hot ? 'rgba(244,63,94,0.12)' : 'rgba(148,163,184,0.16)',
                    color: hot ? '#f43f5e' : '#64748b',
                  }}
                >⏱{uniq.length === 1 ? `每${uniq[0]}天` : `每${Math.min(...days)}~${Math.max(...days)}天`}</span>
              )
            })()}
            {/* 已发布 / 已放弃 不再显示时间（截止日对这两类已无意义） */}
            {s.deadline && repStatus !== 'published' && repStatus !== 'abandoned' && (logistics === 'un_arrived' || logistics === 'arrived') && <span style={{ color: dlColor, fontWeight: 600, whiteSpace: 'nowrap', flexShrink: 0 }}>⏰{formatDate(s.deadline)}{dl ? ` ${dl}` : ''}</span>}
            {(s.commission || 5) > 5 && <span style={{ fontSize: '10px', padding: '1px 6px', borderRadius: '5px', background: '#fef3c7', color: '#d97706', fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0 }}>💰佣金{s.commission}%</span>}
            {(() => {
              const links = getLinks(s)
              if (!links.length) return null
              // 每条链接一个复制按钮：有平台显示「复制·平台」，否则按序号「复制1、复制2 …」
              const multi = links.length > 1
              const fallback = (i) => (multi ? `复制${i + 1}` : '复制')
              return links.map((lk, i) => (
                <button
                  key={lk.id || i}
                  onClick={async (e) => {
                    e.stopPropagation()
                    if (isSwiped) setSwipedId(null)
                    const ok = await copyText(lk.url)
                    const what = lk.platform ? `·${lk.platform}` : (multi ? `链接${i + 1}` : '定向链接')
                    show(ok ? `已复制${what}` : '复制失败', ok ? 'success' : 'error')
                  }}
                  title={lk.url}
                  style={{ fontSize: '10px', padding: '2px 8px', borderRadius: '5px', background: 'rgba(99,102,241,0.12)', color: '#4f46e5', fontWeight: 700, whiteSpace: 'nowrap', flexShrink: 0, border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '3px' }}
                >{lk.platform ? `复制·${lk.platform}` : fallback(i)}</button>
              ))
            })()}
          </div>
          {/* 备注 */}
          {s.remark && (
            <div style={{ paddingLeft: '28px', marginTop: '6px', fontSize: '12px', color: 'var(--text-main)' }}>
              {s.remark}
            </div>
          )}
          {/* 未发布提醒 / 补记发布快捷入口已按用户要求从手机端样品卡移除
              （「手机端不显示这些」）：提醒统一到总览的提醒中心看，卡片只保留基本信息 */}

        </div>
      </div>
    </div>
  )
}


