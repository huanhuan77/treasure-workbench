import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../../store'
import { ACCOUNTS, ACCOUNT_COLOR, accountWithPlatform, accountLabel, platformOf, isVideoAccount, cleanAccountOption } from '../../utils/accounts'
import {
  SAMPLE_STATUS_LIST, computeStatusStats, sampleMatchesFilter,
  getAccounts, getCounts, getTopStatus, isArchivedSample, orderPinnedSamples,
} from '../../utils/sampleStatus'
import { deadlineDesc, copyText } from '../../utils/helpers'
import { sampleDays } from '../../utils/publish'
import { CATEGORY_STYLE } from '../../utils/productDisplay'
import { CATEGORIES } from '../../utils/categories'
import { isAccountsHidden, setAccountsHidden } from '../../utils/accountVis'
import { SampleDialog } from '../components/SampleDialog'
import { ResetButton } from '../components/ResetButton'
import QtyDetailModal from '../components/QtyDetailModal'
import { useToast } from '../../components/Toast'
import { ConfirmModal } from '../../components/Modal'

// 状态色调只用三档 + 一档淡出：
//   中性（未到货）/ 待办（未拍、已拍未发）/ 完成（已发布）/ 淡出（已放弃）
// 手机版是「一个状态一种颜色」，在这里会被压成浅色系里的一片花，所以按语义归一。
// 筛选条上的一排胶囊：样品页要塞下 分类(9) + 账号(6) + 出单(3) + 重置，
// 统一压到 padding 3×8、字号 11.5（用户要求「并成一行，少一层高度」）
const CHIP_TIGHT = { padding: '3px 8px', fontSize: 11.5 }

const TONE = {
  neutral: { background: '#f3f4f6', color: '#6b7280' },
  warn: { background: '#faf1e3', color: '#a97c46' },
  good: { background: '#eef4ef', color: '#5f8a74' },
  muted: { background: '#f5f6f8', color: '#9aa0a9' },
}
const STATUS_TONE = {
  un_arrived: TONE.neutral,
  arrived: TONE.warn,
  shot: TONE.warn,
  published: TONE.good,
  abandoned: TONE.muted,
}

// 排序：去掉原来那排「默认 / 收货日期 / 截止日期」按钮，改成点表头（与出单页一致）。
// 首次点某列用该列的默认方向：收货日期看最新 → 降序；截止日期看最急 → 升序；再点同一列翻转。
const SORT_DEFAULT_DIR = { receiveDate: 'desc', deadline: 'asc' }

// 状态筛选已按用户要求改成「与手机版同步」的统计卡片（见下方 .pcv-statbar）。
// 原来那套「彩色文字胶囊」的配色表（SEG_TONE）连同 .pcv-seg--tone 一起删掉了 —— 已无引用。

// PC 版样品记录。
// 数据口径全部复用 utils/sampleStatus 与 utils/helpers，与手机版同一套判定，
// 这里只把「卡片 + 一堆彩色标签」重排成「筛选条 + 紧凑表格」。
export function PcSamples() {
  const navigate = useNavigate()
  const { samples, orders, hiddenAccounts, addPublishRecord, restoreSample, restoreOrderSamples, updateSample } = useStore()
  const { show } = useToast()
  // 「隐藏账号」= 名字打星号，不筛选（用户明确「是账号显示星号，不是筛选」）
  const visAcc = useCallback((arr) => (arr || []).map(cleanAccountOption).filter(Boolean), [])
  const [keyword, setKeyword] = useState('')
  const [filter, setFilter] = useState('all')
  const [accountFilter, setAccountFilter] = useState('all')
  // 平台筛选（用户要求）：all=全部平台 / 抖音 / 视频号。
  // 账号列不再显示平台后缀后，靠这颗胶囊区分渠道；
  // 口径是「样品归属账号里有一个属于该平台」即保留（多平台样品两边都能查到）。
  const [platformFilter, setPlatformFilter] = useState('all')
  const [publishGt5, setPublishGt5] = useState(false)
  // 「出单数量」默认只显示总数，点数字弹出明细弹窗（用户要求）
  const [qtyOpen, setQtyOpen] = useState(null)
  // 是否出单筛选：all=全部 / yes=已出单 / no=未出单（口径同「是否出单」列，以出单记录表为准）
  const [orderFilter, setOrderFilter] = useState('all')
  // 分类筛选（用户要求「可以按分类筛选」）：all=全部分类，其余按样品的 category 精确匹配
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [hideAccount, setHideAccount] = useState(() => isAccountsHidden())
  const [sortKey, setSortKey] = useState('receiveDate')   // 默认按收货日期（新的在前）
  const [sortDir, setSortDir] = useState('desc')
  // 样品新增/编辑走弹窗：undefined=关闭、null=新增、对象=编辑
  const [sampleDialog, setSampleDialog] = useState(undefined)
  // 「标记已发」二次确认弹窗：null=关闭、对象=待确认样品（替代原生 window.confirm）
  const [markTarget, setMarkTarget] = useState(null)
  // 「补记发布」入口已从样品页移除（用户要求），弹窗状态与组件一并删掉
  // 改名、改状态一律走「编辑」弹窗（用户要求：列表里不再有任何行内修改）

  // 保存后「重新请求列表」：清掉可能挡住新样品的筛选（状态/账号/是否出单/搜索），
  // 并 +1 一个 refreshKey 强制重算，保证新加的那条一定出现在当前视图里
  const [refreshKey, setRefreshKey] = useState(0)
  const handleSaved = (id, isNew) => {
    // 新增样品时重置筛选方便看到新记录；编辑已有样品时保留用户筛选状态
    if (isNew) {
      setFilter('all')
      setAccountFilter('all')
      setOrderFilter('all')
      setCategoryFilter('all')
      setKeyword('')
    }
    setRefreshKey((k) => k + 1)
    if (id) setFlashId(id)
  }

  // 是否只归属「视频号」渠道：账号数组非空且全部是「视频号」，
  // 挂在达人账号（抖音矩阵）下的品不显示「标记已发」入口。
  const isWechatOnly = (sample) => {
    const accs = getAccounts(sample)
    return accs.length > 0 && accs.every((a) => isVideoAccount(a))
  }

  // 把「已拍未发」快捷标记为「已发布」：
  // 状态由发布记录派生（无记录时影子计数会被重算清零），所以这里补记一条今日发布记录，
  // store 内部会自动把对应账号置为已发布、发布条数 +1，口径与「发布记录」页一致。
  const handleMarkPublished = (s) => {
    if (!s || getTopStatus(s) !== 'shot' || !isWechatOnly(s)) return
    setMarkTarget(s)
  }

  // 弹窗确认后真正补记一条今日发布记录：store 内部会自动把对应账号置为已发布、
  // 发布条数 +1，口径与「发布记录」页一致。
  const confirmMarkPublished = () => {
    const s = markTarget
    if (!s) return
    addPublishRecord({
      sampleId: s.id,
      productId: s.productId || '',
      accounts: getAccounts(s),
      qty: 1,
    })
    show('已标记为已发布', 'success')
    setMarkTarget(null)
  }

  // 归档且出过单的样品（历史被误自动放弃的老爆款），可批量恢复回在跟列表。
  const orderSampleIds = useMemo(() => new Set((orders || []).map((o) => o.sampleId).filter(Boolean)), [orders])
  const restorableOrders = useMemo(() => samples.filter((s) => {
    if (!isArchivedSample(s)) return false
    if (orderSampleIds.has(s.id)) return true
    const cb = s.countsByAccount || {}
    return Object.values(cb).some((c) => (Number(c?.orderCount) || 0) > 0)
  }), [samples, orderSampleIds])
  const [batchOpen, setBatchOpen] = useState(false)
  const confirmRestoreOrders = () => {
    const n = restoreOrderSamples()
    show(`已恢复 ${n} 个出过单的样品`, 'success')
    setBatchOpen(false)
  }

  // 新增样品后**定位并高亮**那一行（用户反馈「新增样品没刷新列表」）：
  // 其实数据已经加进去了，但默认排序把新样品排在长列表最后面，一屏看不到，
  // 看起来就像没刷新。这里记住「上一批 id」，发现新出现的 id 就滚到它并短暂高亮。
  const [flashId, setFlashId] = useState('')
  const prevIdsRef = useRef(new Set())
  useEffect(() => {
    const ids = new Set((samples || []).map((s) => s && s.id).filter(Boolean))
    const prev = prevIdsRef.current
    // 首帧只做基线，不触发高亮
    if (prev.size > 0) {
      const added = [...ids].filter((id) => !prev.has(id))
      if (added.length) {
        const id = added[0]
        setFlashId(id)
        setTimeout(() => {
          const row = document.querySelector(`tr[data-sample-id="${id}"]`)
          if (row) row.scrollIntoView({ block: 'center', behavior: 'smooth' })
        }, 60)
        setTimeout(() => setFlashId(''), 4000)
      }
    }
    prevIdsRef.current = ids
  }, [samples])

  // 从总览指标卡的「新增」跳过来（/pc/samples?add=1）时自动打开新增弹窗；
  // 打开后把 add 参数清掉，免得刷新或关掉弹窗后又弹一次。
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    if (searchParams.get('add') !== '1') return
    setSampleDialog(null)
    const next = new URLSearchParams(searchParams)
    next.delete('add')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  // 「是否出单」按**出单记录表**（store.orders）关联，不是样品里的 countsByAccount。
  // 两者口径不同：countsByAccount 是样品内部维护的影子计数，历史数据可能没跟上；
  // 出单记录表才是真实台账。所以这列以 orders 里 sampleId 命中为准。
  const orderCountBySample = useMemo(() => {
    const m = new Map()
    for (const o of orders || []) {
      const sid = o && o.sampleId
      if (!sid) continue
      m.set(sid, (m.get(sid) || 0) + 1)
    }
    return m
  }, [orders])

  // 出单数量：同一个样品所有出单记录的 qty 合计（老数据没有 qty 时按 1 算）
  const orderQtyBySample = useMemo(() => {
    const m = new Map()
    for (const o of orders || []) {
      const sid = o && o.sampleId
      if (!sid) continue
      m.set(sid, (m.get(sid) || 0) + (Number(o.qty) > 0 ? Number(o.qty) : 1))
    }
    return m
  }, [orders])

  // 每个样品「按账号」的出单数量（用户要求「列出每个账号是多少」）
  const orderQtyBySampleAccount = useMemo(() => {
    const tmp = new Map()
    for (const o of orders || []) {
      if (!o || !o.sampleId) continue
      const a = o.account || '未指定'
      if (!tmp.has(o.sampleId)) tmp.set(o.sampleId, new Map())
      const m = tmp.get(o.sampleId)
      m.set(a, (m.get(a) || 0) + (Number(o.qty) > 0 ? Number(o.qty) : 1))
    }
    return new Map([...tmp.entries()].map(([sid, m]) => [sid, [...m.entries()].sort((p, q) => q[1] - p[1])]))
  }, [orders])

  // 明细行：账号 / 日期 / 数量（出单数量弹窗用）
  const orderDetailRows = useMemo(() => {
    const m = new Map()
    for (const o of orders || []) {
      if (!o || !o.sampleId) continue
      if (!m.has(o.sampleId)) m.set(o.sampleId, [])
      m.get(o.sampleId).push({
        account: o.account || '未指定',
        date: o.date || '未填日期',
        qty: Number(o.qty) > 0 ? Number(o.qty) : 1,
      })
    }
    return m
  }, [orders])

  const accountFiltered = useMemo(() => {
    let list = samples
    if (accountFilter !== 'all') list = list.filter((s) => getAccounts(s).includes(accountFilter))
    // 平台筛选：样品归属账号里只要有一个属于该平台就保留（多平台样品在两边都能查到）
    if (platformFilter !== 'all') {
      list = list.filter((s) => getAccounts(s).some((a) => platformOf(a) === platformFilter))
    }
    if (publishGt5) list = list.filter((s) => {
      const total = getAccounts(s).reduce((n, a) => n + (getCounts(s, a).publishCount || 0), 0)
      return total >= 5
    })
    if (categoryFilter !== 'all') list = list.filter((s) => (s.category || '') === categoryFilter)
    if (filter !== 'all') list = list.filter((s) => sampleMatchesFilter(s, filter))
    // 「全部」默认**不含已放弃**（用户要求）：放弃的样品平时不占列表，
    // 只有点「已放弃」那张状态卡才列出来。这也让「N / 64 个样品」两个数字对得上。
    else list = list.filter((s) => !sampleMatchesFilter(s, 'abandoned'))
    // 是否出单：与「是否出单」列同口径（出单记录表 orderCountBySample 里命中即为已出单）
    if (orderFilter !== 'all') {
      list = list.filter((s) => orderCountBySample.has(s.id) === (orderFilter === 'yes'))
    }
    const kw = keyword.trim().toLowerCase()
    if (kw) list = list.filter((s) => `${s.name || ''} ${s.category || ''}`.toLowerCase().includes(kw))
    return list
  }, [samples, accountFilter, filter, orderFilter, categoryFilter, orderCountBySample, keyword, publishGt5, platformFilter])

  // 已过期（未发布/未放弃 + 截止日已过，与「剩 N 天」红字同一口径）的样品排最前面。
  // 默认视图（sortKey=custom）下生效；用户点了表头排序时就按他自己的排序来，不插队。
  const isExpired = (s) => {
    const top = getTopStatus(s)
    if (top === 'published' || top === 'abandoned') return false
    const d = deadlineDesc(s.deadline)
    return !!d && d.includes('过期')
  }

  const displayed = useMemo(() => {
    let list
    if (sortKey === 'custom') {
      // 稳定排序：过期的一组在前，组内仍是原来的顺序（收货日期 / 录入顺序）
      list = [...accountFiltered].sort((a, b) => (isExpired(a) ? 0 : 1) - (isExpired(b) ? 0 : 1))
    } else {
      const dir = sortDir === 'asc' ? 1 : -1
      list = [...accountFiltered].sort((a, b) => {
        if (sortKey === 'publishTotal') {
          const pa = (getAccounts(a) || []).reduce((n, acc) => n + (getCounts(a, acc).publishCount || 0), 0)
          const pb = (getAccounts(b) || []).reduce((n, acc) => n + (getCounts(b, acc).publishCount || 0), 0)
          if (pa === pb) return (a.name || '').localeCompare(b.name || '')
          return (pa - pb) * dir
        }
        if (sortKey === 'orderQty') {
          const qa = orderQtyBySample.get(a.id) || 0
          const qb = orderQtyBySample.get(b.id) || 0
          if (qa === qb) return (a.name || '').localeCompare(b.name || '')
          return (qa - qb) * dir
        }
        const va = a[sortKey] || ''
        const vb = b[sortKey] || ''
        if (!va && !vb) return (a.name || '').localeCompare(b.name || '')
        if (!va) return 1
        if (!vb) return -1
        return va.localeCompare(vb) * dir
      })
    }
    // 置顶/置底始终优先：置顶最前、置底最后，其余保持已选排序
    return orderPinnedSamples(list)
  }, [accountFiltered, sortKey, sortDir, refreshKey])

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

  // 每个分类下的样品数（含已放弃，筛选前口径），用来给分类胶囊做提示
  const categoryCount = useMemo(() => {
    const m = {}
    for (const s of samples || []) {
      const c = s.category || '其他'
      m[c] = (m[c] || 0) + 1
    }
    return m
  }, [samples])

  // 状态卡的计数也要跟着平台走，否则「已发布 62」但列表只有 30 行会对不上
  const platformSamples = useMemo(
    () => (platformFilter === 'all'
      ? samples
      : samples.filter((s) => getAccounts(s).some((a) => platformOf(a) === platformFilter))),
    [samples, platformFilter],
  )
  const statusStats = useMemo(() => computeStatusStats(platformSamples, accountFilter), [platformSamples, accountFilter])
  // 与手机版一致：总数扣掉已放弃（「全部」卡用这个活跃数）
  const totalCount = useMemo(
    () => Object.values(statusStats).reduce((a, b) => a + b, 0) - (statusStats.abandoned || 0),
    [statusStats],
  )
  // 标题分母用全量（含已放弃），避免在「已放弃」筛选下出现分子 139 / 分母 42 的倒挂
  const allCount = useMemo(
    () => Object.values(statusStats).reduce((a, b) => a + b, 0),
    [statusStats],
  )

  const toggleHideAccount = () => {
    const next = !hideAccount
    setHideAccount(next)
    setAccountsHidden(next)
  }

  // 表头排序：sortKey 为 'custom' 表示未排序（默认顺序，即 store 里的排列）。
  // 箭头只在当前排序列上显示，避免每列表头都挂一个箭头。
  const sortDirOf = (field) => (sortKey === field ? sortDir : null)
  const toggleSort = (field) => {
    if (sortKey === field) setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
    else {
      setSortKey(field)
      setSortDir(SORT_DEFAULT_DIR[field] || 'desc')
    }
  }

  // 重置筛选：状态卡 / 账号 / 搜索关键词 / 排序 一次清回默认。
  // hasFilter 只用来控制按钮的可用态与深浅，不影响筛选逻辑。
  const hasFilter = filter !== 'all' || accountFilter !== 'all' || orderFilter !== 'all' || categoryFilter !== 'all' || keyword !== '' || sortKey !== 'custom' || platformFilter !== 'all' || publishGt5
  const resetFilters = () => {
    setFilter('all')
    setAccountFilter('all')
    setOrderFilter('all')
    setCategoryFilter('all')
    setPlatformFilter('all')
    setPublishGt5(false)
    setKeyword('')
    setSortKey('custom')
    setSortDir('desc')
  }

  return (
    <>
      <div className="pcv-bar">
        <div>
          <div className="pcv-title">样品记录</div>
          <div className="pcv-sub">
            {displayed.length} / {allCount} 个样品
            {SAMPLE_STATUS_LIST.filter((s) => statusStats[s.key] > 0)
              .map((s) => ` · ${s.label} ${statusStats[s.key]}`)
              .join('')}
          </div>
        </div>
        <div className="pcv-spacer" />
        <input
          className="pcv-input"
          style={{ width: 200 }}
          placeholder="搜索产品名称"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <button className="pcv-btn pcv-btn-ghost" onClick={toggleHideAccount}>
          {hideAccount ? '显示账号' : '隐藏账号'}
        </button>
        <button className="pcv-btn" onClick={() => setSampleDialog(null)}>新增样品</button>
      </div>

      <div className="pcv-body pcv-body--fill">
        {/* 状态筛选：与手机版 SamplesPage 同款**统计卡片** ——
            白底小卡，上行「状态色点 + 图标/名称」，下行大数字；
            选中用该状态色描边 + 轻阴影。原来 PC 是「彩色文字胶囊」，ssName机同步。
            颜色取 `SAMPLE_STATUS[key].color`（手机同一套），用量只有 6px 点和 1.5px 边框，不会花。 */}
        <div className="pcv-statbar">
          <span className="pcv-filterset-label" style={{ marginRight: 0, alignSelf: 'center' }}>状态</span>
          <button
            className="pcv-statcard"
            style={filter === 'all' ? { border: '1.5px solid #64748b', boxShadow: '0 4px 12px rgba(100,116,139,0.18)' } : undefined}
            onClick={() => setFilter('all')}
          >
            <span className="pcv-statcard-top">
              <span className="pcv-statcard-dot" style={{ background: '#64748b' }} />
              <span className="pcv-statcard-label">🗂 全部</span>
            </span>
            <span className="pcv-statcard-num">{totalCount}</span>
          </button>
          {/* 与手机版对齐：排除「未到货」（该状态已不再使用，卡上永远是 0）。
              手机版 SamplesPage 同样有 .filter((f) => f.key !== 'un_arrived')。 */}
          {SAMPLE_STATUS_LIST.filter((s) => s.key !== 'un_arrived').map((s) => {
            const on = filter === s.key
            return (
              <button
                key={s.key}
                className="pcv-statcard"
                style={on ? { border: `1.5px solid ${s.color}`, boxShadow: `0 4px 12px ${s.color}26` } : undefined}
                onClick={() => setFilter(s.key)}
              >
                <span className="pcv-statcard-top">
                  <span className="pcv-statcard-dot" style={{ background: s.color }} />
                  <span className="pcv-statcard-label">{s.icon} {s.label}</span>
                </span>
                <span className="pcv-statcard-num">{statusStats[s.key] || 0}</span>
              </button>
            )
          })}
        </div>

        {filter === 'abandoned' && restorableOrders.length > 0 && (
          <div className="pcv-accountbar" style={{ padding: '0 0 10px', borderBottom: 'none' }}>
            <span style={{ fontSize: 13, color: '#b45309' }}>
              有 {restorableOrders.length} 个出过单的样品被归入已放弃，可一键恢复回在跟列表。
            </span>
            <span style={{ flex: 1 }} />
            <button className="pcv-btn" onClick={() => setBatchOpen(true)}>批量恢复出过单的样品</button>
          </div>
        )}

        {/* 细分筛选：分类 / 账号 / 发布 / 出单 四个维度分块，每块带灰色小标签。
            —— 原来所有胶囊挤成一长串、分类还是彩色字，看着很乱；现在按维度成组，
            选中态统一走主题粉，分类去掉彩色字（颜色只在表格分类列用 6px 圆点区分）。 */}
        <div className="pcv-filters">
          <div className="pcv-filterset">
            <span className="pcv-filterset-label">分类</span>
            <button
              className={categoryFilter === 'all' ? 'on' : ''}
              style={CHIP_TIGHT}
              onClick={() => setCategoryFilter('all')}
            >全部</button>
            {CATEGORIES.map((c) => (
              <button
                key={c}
                className={categoryFilter === c ? 'on' : ''}
                title={`${c}：${categoryCount[c] || 0} 个样品`}
                style={CHIP_TIGHT}
                onClick={() => setCategoryFilter(categoryFilter === c ? 'all' : c)}
              >{c}</button>
            ))}
          </div>

          <span className="pcv-filter-divider" />

          <div className="pcv-filterset">
            <span className="pcv-filterset-label">账号</span>
            <button className={accountFilter === 'all' ? 'on' : ''} style={CHIP_TIGHT} onClick={() => setAccountFilter('all')}>全部账号</button>
            {ACCOUNTS.map((a) => (
              <button
                key={a}
                className={accountFilter === a ? 'on' : ''}
                style={CHIP_TIGHT}
                title={accountWithPlatform(a, hiddenAccounts)}
                onClick={() => setAccountFilter(a)}
              >{accountLabel(a, hiddenAccounts)}</button>
            ))}
          </div>

          <span className="pcv-filter-divider" />

          <div className="pcv-filterset">
            <span className="pcv-filterset-label">平台</span>
            {[
              { k: 'all', t: '全部平台' },
              { k: '抖音', t: '抖音' },
              { k: '视频号', t: '视频号' },
            ].map((o) => (
              <button
                key={o.k}
                className={platformFilter === o.k ? 'on' : ''}
                style={CHIP_TIGHT}
                title={o.k === 'all' ? '不按平台筛选' : `只看归属「${o.k}」的样品`}
                onClick={() => setPlatformFilter(o.k)}
              >{o.t}</button>
            ))}
          </div>

          <span className="pcv-filter-divider" />

          <div className="pcv-filterset">
            <span className="pcv-filterset-label">发布</span>
            <button className={publishGt5 ? 'on' : ''} style={CHIP_TIGHT} onClick={() => setPublishGt5((v) => !v)}>≥5 条</button>
          </div>

          <div className="pcv-filterset">
            <span className="pcv-filterset-label">出单</span>
            {[
              { key: 'all', label: '全部' },
              { key: 'yes', label: '已出单' },
              { key: 'no', label: '未出单' },
            ].map((o) => (
              <button
                key={o.key}
                className={orderFilter === o.key ? 'on' : ''}
                style={CHIP_TIGHT}
                onClick={() => setOrderFilter(o.key)}
              >{o.label}</button>
            ))}
          </div>

          {/* 重置放最右：无筛选时置灰不可点，有筛选时可一键清空 */}
          <ResetButton active={hasFilter} onClick={resetFilters} />
        </div>

        <div className="pcv-card pcv-card--scroll" style={{ flex: 1, minHeight: 0 }}>
          {/* tableLayout: fixed —— 列宽按表头写死的值分配，不再被长账号/长备注顶着走。
              之前是 auto：账号列与备注列按内容撑宽，整张表超出卡片，最右侧「操作」被挤出可视区。 */}
          <table className="pcv-table" style={{ tableLayout: 'fixed' }}>
            <thead>
              <tr>
                {/* 每列都定宽，表格 table-layout: fixed，列宽按这里的比例分配：
                    135+62+72+270+56+68+100+70+100+165+120+130+160 = 1508。
                    账号列 270px：多账号样品（最多 4 个）尽量一行排完，不再挤成两三行。
                    操作列收紧到 160px：里面只有「新建计划 / 编辑」两个按钮（约需 128px 内容宽），
                    省下的宽度全部让给账号列（用户要求「操作列调小、账号列加宽」）。
                    两个日期列保持 100 / 165：日期本身 78px，截止日期还要跟「剩 N 天」约 42px，
                    再窄会被折成两行（用户反馈「不要换行」）。 */}
                {/* 产品列加宽到 190（长品名尽量显示全），账号列收紧到 185 并把标签字号/间距调小；
                    账号一列只做归属标识，不再占大版面。 */}
                <th style={{ width: 170 }}>产品</th>
                <th style={{ width: 62 }}>分类</th>
                <th style={{ width: 72 }}>状态</th>
                <th style={{ width: 200 }}>账号</th>
                <th style={{ width: 56 }} className="pcv-th-sort" onClick={() => toggleSort('publishTotal')}>
                  发布{sortDirOf('publishTotal') ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                </th>
                <th style={{ width: 68 }}>是否出单</th>
                {/* 出单数量：该样品在出单记录里的件数合计（用户要求「加上出单数量」） */}
                <th style={{ width: 72 }} className="pcv-th-sort" onClick={() => toggleSort('orderQty')}>
                  出单数量{sortDirOf('orderQty') ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                </th>
                {/* 发布提醒天数：按账号口径（账号单独设 > 产品设 > 默认 7 天），与提醒中心同一套算 */}
                <th style={{ width: 70 }}>提醒天数</th>
                <th style={{ width: 100 }} className="pcv-th-sort" onClick={() => toggleSort('receiveDate')}>
                  收货日期{sortDirOf('receiveDate') ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                </th>
                {/* 截止日期：日期 78 + 「剩/已过期 N 天」约 55，155px 装不下会被裁，
                    加宽到 175；宽度从操作列（240→220）匀过来，总宽不变。 */}
                <th style={{ width: 165 }} className="pcv-th-sort" onClick={() => toggleSort('deadline')}>
                  截止日期{sortDirOf('deadline') ? (sortDir === 'asc' ? ' ↑' : ' ↓') : ''}
                </th>
                <th style={{ width: 120 }}>链接</th>
                {/* 备注：弹窗里能填但列表一直没展示（用户反馈「怎么没显示备注」） */}
                <th style={{ width: 100 }}>备注</th>
                {/* 置顶/置底单独一列，避免和操作按钮挤在一起显得杂乱 */}
                <th style={{ width: 148 }}>排序</th>
                {/* 操作列：待拍样品多一个「已拍」，文案两字更短，196 够放三个按钮 */}
                <th style={{ width: 196 }}>操作</th>
              </tr>
            </thead>
            <tbody>
              {displayed.length === 0 ? (
                <tr>
                  <td colSpan={13} className="pcv-empty">当前筛选下没有样品</td>
                </tr>
              ) : displayed.map((s) => {
                const top = getTopStatus(s)
                const st = SAMPLE_STATUS_LIST.find((x) => x.key === top) || {}
                const allAccounts = visAcc(getAccounts(s))
                // 选了平台筛选时，账号列只列该平台的账号（不然筛了「视频号」还看到「富婆」，像没筛干净）。
                // 发布条数 / 提醒天数仍按样品全部账号算，避免数字跟着筛选跳。
                const accounts = platformFilter === 'all'
                  ? allAccounts
                  : allAccounts.filter((a) => platformOf(a) === platformFilter)
                const dl = deadlineDesc(s.deadline)
                // 「发布」列取样品合计（各账号 publishCount 相加），与「发布不足 5 条」提醒同一口径；
                // 各账号的明细留在 title 里，不占版面（多账号样品原来挤在一格里会溢出到隔壁列）。
                const publishTotal = allAccounts.reduce((n, a) => n + (getCounts(s, a).publishCount || 0), 0)
                // 已过期：整行淡红底 + 首格左侧 3px 红竖条（用户要求「加个明显的背景色」）。
                // 判定与「已过期 N 天」红字同一口径（isExpired），不会出现底色和文案打架。
                const overdue = isExpired(s)
                return (
                  <tr
                    key={s.id}
                    data-sample-id={s.id}
                    // 刚新增的样品短暂高亮（优先于过期底色），配合 scrollIntoView 让用户一眼看到加在哪
                    style={flashId === s.id
                      ? { background: '#fff7e6', transition: 'background .3s ease' }
                      : (overdue ? { background: '#fff4f3', transition: 'background .2s ease' } : undefined)}
                  >
                    <td style={overdue ? { boxShadow: 'inset 3px 0 0 #e6a19c' } : undefined}>
                      {/* 分类已单独成列，产品格只留名字。
                          名字**只读**：改名统一走「操作 → 编辑」弹窗（用户要求「列表里不要改」） */}
                      <span className="pcv-nametext" title={s.name}>{s.name}</span>
                    </td>
                    <td>
                      {/* 分类：与文案库那列统一 —— 浅灰底 chip + 6px 分类色圆点（原来只有灰 chip，两页不一致） */}
                      {s.category ? (
                        <span className="pcv-chip" style={{ background: '#f3f4f6', color: '#6b7280', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                          <span style={{
                            width: 6, height: 6, borderRadius: '50%', flexShrink: 0, opacity: 0.7,
                            background: (CATEGORY_STYLE[s.category] || CATEGORY_STYLE['其他']).color,
                          }} />
                          {s.category}
                        </span>
                      ) : (
                        <span style={{ color: '#c9cdd4' }}>—</span>
                      )}
                    </td>
                    <td>
                      <span className="pcv-chip" style={STATUS_TONE[top] || TONE.neutral}>{st.label || top}</span>
                    </td>
                    <td>
                      {/* 账号：6px 账号主题色圆点 + 名字（圆点只做归属区分，不给文字着色，
                          与总览「提醒中心」的账号分组头一个用法）。发布/出单数字已拆到右侧两列。 */}
                      {hideAccount ? (
                        <span className="pcv-chip" style={TONE.neutral}>{accounts.length} 个账号</span>
                      ) : accounts.length === 0 ? (
                        <span style={{ color: '#9aa0a9' }}>—</span>
                      ) : (
                        /* 一行内排完、不换行（用户要求）：多账号样品原来会折成 2~3 行把行高撑高。
                           nowrap + overflow:hidden，放不下的账号被裁掉，完整名单在 title 里悬停可看。 */
                        <span
                          style={{ display: 'flex', alignItems: 'center', gap: 5, overflow: 'hidden', whiteSpace: 'nowrap', maxWidth: '100%', minWidth: 0 }}
                          title={allAccounts.map((a) => `${a} · ${platformOf(a)}`).join(' / ')}
                        >
                          {accounts.map((a) => (
                            <span key={a} style={{ display: 'inline-flex', alignItems: 'center', gap: 3, flexShrink: 0 }}>
                              <span style={{
                                width: 5, height: 5, borderRadius: '50%', flexShrink: 0,
                                background: (ACCOUNT_COLOR[a] || {}).c || '#c9cdd4',
                              }} />
                              {/* 账号名不加粗（用户要求），也**不带平台后缀**（用户要求）：
                                  渠道用状态卡行右边的「平台筛选」区分，这里只留账号名，列更省地方 */}
                              <span style={{ color: '#333a45' }}>{accountLabel(a, hiddenAccounts)}</span>
                            </span>
                          ))}
                        </span>
                      )}
                    </td>
                    <td>
                      {/* 发布：样品合计条数（与「发布不足 5 条」提醒同口径）。
                          各账号明细放 title，鼠标悬停可看「账号 发N」。 */}
                      <span
                        style={{
                          fontSize: 14, fontWeight: 600, fontVariantNumeric: 'tabular-nums',
                          color: publishTotal > 0 ? '#5f8a74' : '#9aa0a9',
                        }}
                        title={accounts.map((a) => `${a} 发${getCounts(s, a).publishCount}`).join(' / ') || '无账号'}
                      >
                        {publishTotal}
                      </span>
                    </td>
                    <td>
                      {/* 是否出单：以出单记录表（orders）里有没有这个 sampleId 为准。
                          不用 countsByAccount.orderCount —— 那是样品内部的影子计数，历史数据可能没维护。 */}
                      {orderCountBySample.has(s.id) ? (
                        <span
                          className="pcv-chip"
                          style={TONE.good}
                          title={`出单记录 ${orderCountBySample.get(s.id)} 条`}
                        >已出单</span>
                      ) : (
                        <span style={{ color: '#c9cdd4' }}>—</span>
                      )}
                    </td>
                    <td className="pcv-num">
                      {/* 出单数量：默认只显示**总数**（带下划线提示可点），
                          点数字弹出各账号明细弹窗（用户要求「点击了弹出弹窗」） */}
                      {(orderQtyBySampleAccount.get(s.id) || []).length === 0 ? (
                        <span style={{ color: '#c9cdd4' }}>—</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setQtyOpen({ id: s.id, name: s.name })}
                          title={`合计 ${orderQtyBySample.get(s.id) || 0} 件 · 点数字查看各账号明细`}
                          style={{
                            border: 'none', background: 'transparent', cursor: 'pointer', padding: 0,
                            fontSize: 14, fontWeight: 700, color: '#b8517f',
                            textDecoration: 'underline', textUnderlineOffset: 3,
                            textDecorationColor: 'rgba(184,81,127,0.45)',
                          }}
                        >{orderQtyBySample.get(s.id) || 0}</button>
                      )}
                      {qtyOpen && qtyOpen.id === s.id && (
                        <QtyDetailModal
                          title={qtyOpen.name}
                          total={orderQtyBySample.get(qtyOpen.id) || 0}
                          count={orderCountBySample.get(qtyOpen.id) || 0}
                          accounts={(orderQtyBySampleAccount.get(qtyOpen.id) || []).map(([a, v]) => ({
                            name: accountWithPlatform(a, hiddenAccounts),
                            color: (ACCOUNT_COLOR[a] || {}).c || '#c9cdd4',
                            qty: v,
                          }))}
                          lines={orderDetailRows.get(qtyOpen.id) || []}
                          onClose={() => setQtyOpen(null)}
                        />
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {/* 发布提醒天数：按账号口径（账号单独设 > 产品设 > 默认 7 天）。
                          多账号取值不同时显示区间（如 5~7 天），完整明细放 title。
                          「到该发的账号 + 已N天」那行按用户要求去掉了（提醒统一看总览的提醒中心） */}
                      {accounts.length === 0 ? (
                        <span style={{ color: '#c9cdd4' }}>—</span>
                      ) : (() => {
                        const days = accounts.map((a) => sampleDays(s, a))
                        const uniq = [...new Set(days)]
                        const hot = Math.min(...days) <= 5
                        return (
                          <span
                            style={{
                              fontSize: 13, fontWeight: hot ? 700 : 500, fontVariantNumeric: 'tabular-nums',
                              color: hot ? '#f43f5e' : '#6b7280',
                            }}
                            title={accounts.map((a) => `${a} ${sampleDays(s, a)} 天`).join(' / ')}
                          >
                            {uniq.length === 1
                              ? `${uniq[0]} 天`
                              : `${Math.min(...days)}~${Math.max(...days)} 天`}
                          </span>
                        )
                      })()}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      {/* 收货日期：仅作为排序维度展示（点表头可排），无则不显示「未设置」占位，
                          避免和截止日期的「未设置」混成一片 */}
                      <span style={{ color: s.receiveDate ? '#4b5563' : '#c9cdd4' }}>{s.receiveDate || '—'}</span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <span style={{ color: s.deadline ? '#4b5563' : '#c9cdd4' }}>{s.deadline || '未设置'}</span>
                      {/* 只有未发布才显示「过期 N 天 / 剩 N 天」：已发布的样品截止日已经没有提醒意义，
                          一片红字反而盖住真正要跟进的那几条。日期本身保留（列名就叫「截止日期」）。
                          口径与手机版 SamplesPage 完全一致：已发布 + 已放弃 都不显示
                          （手机版那边的注释也是「截止日对这两类已无意义」）。 */}
                      {/* 「剩 N 天」用橙色（用户要求）：正常倒计时也要能一眼扫到；
                          已过期仍是红调，颜色本身区分了「还来得及 / 已逾期」。 */}
                      {/* 已过期用大红色 #e02020（与总览「已逾期」标签同色），比原来的暗红显眼得多；
                          未过期仍是橙色，颜色本身区分「还来得及 / 已逾期」 */}
                      {dl && top !== 'published' && top !== 'abandoned' && (
                        <span style={{ marginLeft: 6, fontSize: 12, fontWeight: 700, color: dl.includes('过期') ? '#e02020' : '#d97706' }}>{dl}</span>
                      )}
                    </td>
                    <td>
                      {/* flex 只能放内层 div：直接写在 td 上会让单元格脱离表格列布局，
                          与表头列宽脱钩（表现为右侧多出一大块空白、按钮和表头对不齐） */}
                      <div className="pcv-links">
                      {(() => {
                        const links = Array.isArray(s?.links) ? s.links.filter((l) => l && l.url) : []
                        if (!links.length) return <span style={{ color: '#c9cdd4' }}>—</span>
                        return links.map((lk, i) => (
                          <button
                            key={lk.id || i}
                            className="pcv-link-btn"
                            onClick={async () => {
                              const ok = await copyText(lk.url)
                              show(ok ? `已复制${lk.platform ? '·' + lk.platform : (links.length > 1 ? '链接' + (i + 1) : '')}` : '复制失败', ok ? 'success' : 'error')
                            }}
                            title={`点击复制：${lk.url}`}
                          >{lk.platform || (links.length > 1 ? `链接${i + 1}` : '复制')}</button>
                        ))
                      })()}
                      </div>
                    </td>
                    <td style={{ overflow: 'hidden' }}>
                      {/* 备注：长文本单行省略，悬停看全文（列表里备注多为「3条」「出单 佣金10%」这类短标注）
                          内层宽度锁成 100% —— 只写 maxWidth 会让 td 的最小宽度跟着文字走，
                          表格总宽被撑开、把最右侧「操作」列挤出可视区（用户反馈「被挡住了」） */}
                      {s.remark ? (
                        <span
                          title={s.remark}
                          style={{
                            display: 'block', width: '100%',
                            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                            color: '#4b5563',
                          }}
                        >{s.remark}</span>
                      ) : (
                        <span style={{ color: '#c9cdd4' }}>—</span>
                      )}
                    </td>
                    <td>
                      {top === 'abandoned' ? (
                        <span style={{ color: '#c9cdd4' }}>—</span>
                      ) : (
                        <div className="pcv-sort-group">
                          <button
                            type="button"
                            className={`pcv-btn pcv-btn-ghost${s.pinned ? ' pcv-pin-btn--on' : ''}`}
                            style={{ padding: '5px 9px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            onClick={() => togglePin(s)}
                            aria-label={s.pinned ? '取消置顶' : '置顶'}
                            title={s.pinned ? '取消置顶' : '置顶'}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ flexShrink: 0 }}>
                              <path d="M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z" />
                            </svg>
                            置顶
                          </button>
                          <button
                            type="button"
                            className={`pcv-btn pcv-btn-ghost${s.pinnedBottom ? ' pcv-pin-bottom-btn--on' : ''}`}
                            style={{ padding: '5px 9px', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                            onClick={() => togglePinBottom(s)}
                            aria-label={s.pinnedBottom ? '取消置底' : '置底'}
                            title={s.pinnedBottom ? '取消置底' : '置底'}
                          >
                            <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" style={{ transform: 'rotate(180deg)', flexShrink: 0 }}>
                              <path d="M16 9V4h1c.55 0 1-.45 1-1s-.45-1-1-1H7c-.55 0-1 .45-1 1s.45 1 1 1h1v5c0 1.66-1.34 3-3 3v2h5.97v7l1 1 1-1v-7H19v-2c-1.66 0-3-1.34-3-3z" />
                            </svg>
                            置底
                          </button>
                        </div>
                      )}
                    </td>
                    <td>
                      {/* 同上：flex 放内层 div，td 保持 table-cell，列宽才对得上表头 */}
                      <div className="pcv-actions">
                      {top === 'abandoned' && (
                        <button
                          className="pcv-btn pcv-btn-ghost pcv-btn-ghost--pink"
                          onClick={() => { restoreSample(s.id); show('已恢复到在跟列表', 'success') }}
                          title="取消归档，移回在跟样品列表"
                        >恢复</button>
                      )}
                      {top === 'arrived' && (
                        <button
                          className="pcv-btn pcv-btn-ghost pcv-btn-ghost--pink"
                          onClick={() => { updateSample(s.id, { isShot: true }); show('已标记为已拍', 'success') }}
                          title="拍过了：状态从「待拍」变成「已拍未发」，发布后自动转「已发布」"
                        >已拍</button>
                      )}
                      {top === 'shot' && isWechatOnly(s) && (
                        <button
                          className="pcv-btn pcv-btn-ghost pcv-btn-ghost--pink"
                          onClick={() => handleMarkPublished(s)}
                          title="补记一条今日发布记录，状态改为已发布"
                        >标记已发</button>
                      )}
                      <button
                        className="pcv-btn"
                        onClick={() => {
                          const accs = getAccounts(s) || []
                          const params = new URLSearchParams({
                            newPlan: s.name || '',
                            account: accs[0] || '',
                            sampleId: s.id || '',
                          })
                          navigate(`/pc?${params.toString()}`)
                        }}
                      >新建计划</button>
                      <button
                        className="pcv-btn pcv-btn-ghost"
                        onClick={() => setSampleDialog(s)}
                      >编辑</button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* 新增/编辑样品：弹窗（PC 版外壳，见 components/SampleDialog），不跳页面 */}
      {sampleDialog !== undefined && (
        <SampleDialog
          sample={sampleDialog}
          onClose={() => setSampleDialog(undefined)}
          onSaved={handleSaved}
        />
      )}

      {/* 标记已发二次确认：项目风格 ConfirmModal，替代浏览器原生 confirm */}
      <ConfirmModal
        open={!!markTarget}
        title="标记已发布"
        message={`将「${markTarget?.name || '该样品'}」标记为已发布？会补记 1 条今日发布记录。`}
        confirmText="标记已发"
        onClose={() => setMarkTarget(null)}
        onConfirm={confirmMarkPublished}
      />

      <ConfirmModal
        open={batchOpen}
        title="批量恢复出过单的样品"
        message={`将把 ${restorableOrders.length} 个「已放弃但出过单」的样品恢复到在跟列表；仅恢复出过单的样品，未出单的已放弃样品保持不变。`}
        confirmText="批量恢复"
        onClose={() => setBatchOpen(false)}
        onConfirm={confirmRestoreOrders}
      />

    </>
  )
}
