import { Fragment, useMemo, useState } from 'react'
import { useStore } from '../../store'
import { useToast } from '../../components/Toast'
import { ConfirmModal } from '../../components/Modal'
import { getAccounts, accountWithPlatform, mapAccount } from '../../utils/accounts'
import { recordQty } from '../../utils/helpers'
import { dateBounds, parseDayTs } from '../../components/DateFilterBar'

// 列表模式的时间区间快捷项（与手机版 DateFilterBar 同一套 key，交给 dateBounds 解析）
const RANGES = [
  { key: '', label: '全部' },
  { key: 'today', label: '今天' },
  { key: 'yesterday', label: '昨天' },
  { key: 'last7', label: '近7天' },
  { key: 'thisWeek', label: '本周' },
  { key: 'thisMonth', label: '本月' },
  { key: 'lastMonth', label: '上月' },
]

// 解析 YYYY/MM/DD 或 YYYY-MM-DD
// 日期解析统一走 DateFilterBar.parseDayTs（纯日期按本地零点，避免时区偏移漏数据）
const parseTs = (v) => parseDayTs(v)

// 发布记录的「列表模式」——用户要求保留原表格视图：
// 按「产品 × 账号」分组，能直接看到这个品一共发了多少条，并带时间区间筛选。
// 搜索词与账号筛选由父级（PcPublishRecords）传入，切回日历模式时条件不丢。
export function PublishListView({ keyword = '', account = '' }) {
  const { show } = useToast()
  const { publishRecords, samples, deletePublishRecord, updatePublishRecord, hiddenAccounts } = useStore()

  const [dateRange, setDateRange] = useState('today')   // 默认「今天」（用户要求：进页面先看今日发布）
  // 默认按「最近发布」倒序（用户要求「按时间排序」）：进来先看新发的，
  // 想按总量看再点「发布条数」表头切过去。
  const [sortKey, setSortKey] = useState('dateDesc')
  const [detailKey, setDetailKey] = useState('')
  const [delTarget, setDelTarget] = useState(null)
  const [dateEdit, setDateEdit] = useState(null)
  const [dateDraft, setDateDraft] = useState('')
  const [qtyDraft, setQtyDraft] = useState('')

  const sampleMap = useMemo(() => Object.fromEntries((samples || []).map((s) => [s.id, s])), [samples])
  const records = useMemo(
    () => [...(publishRecords || [])].sort((a, b) => String(b.publishDate || '').localeCompare(String(a.publishDate || ''))),
    [publishRecords],
  )

  const bounds = dateBounds(dateRange)
  const groups = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    const arr = records.filter((r) => {
      const rAccs = (r.accounts || []).map(mapAccount).filter(Boolean)
      if (account && !rAccs.includes(account)) return false
      if (bounds) {
        const t = parseTs(r.publishDate)
        if (t === null || t < bounds[0] || t >= bounds[1]) return false
      }
      if (kw) {
        const sm = sampleMap[r.sampleId]
        if (!String(sm ? sm.name : '').toLowerCase().includes(kw)) return false
      }
      return true
    })
    // 一条记录可挂多个账号 → 按 (产品, 账号) 拆开各自成组
    const map = new Map()
    for (const r of arr) {
      const sm = sampleMap[r.sampleId]
      const name = sm ? sm.name : '（样品已删除）'
      const keyBase = r.sampleId || name
      const rawAccs = (r.accounts && r.accounts.length) ? r.accounts : getAccounts(sm || {})
      const accs = [...new Set(rawAccs.map(mapAccount).filter(Boolean))]
      const list = accs.length ? accs : ['']
      for (const a of list) {
        if (account && a !== account) continue
        const k = `${keyBase}::${a}`
        if (!map.has(k)) map.set(k, { key: k, name, account: a, records: [] })
        map.get(k).records.push(r)
      }
    }
    const byDate = (a, b, dir) => {
      const A = String(a.dates[0] || ''); const B = String(b.dates[0] || '')
      if (!A && !B) return 0
      if (!A) return 1
      if (!B) return -1
      return dir === 'asc' ? A.localeCompare(B) : B.localeCompare(A)
    }
    return [...map.values()]
      .map((g) => {
        const dates = [...new Set(g.records.map((r) => r.publishDate).filter(Boolean))].sort().reverse()
        const qty = g.records.reduce((s, r) => s + recordQty(r.qty), 0)
        return { ...g, dates, qty }
      })
      .sort((a, b) => {
        // 时间优先：最近发布倒序（默认）/ 正序
        if (sortKey === 'dateAsc') return byDate(a, b, 'asc') || (b.qty - a.qty)
        if (sortKey === 'dateDesc') return byDate(a, b, 'desc') || (b.qty - a.qty)
        if (sortKey === 'countAsc') return (a.qty - b.qty) || byDate(a, b, 'desc')
        return (b.qty - a.qty) || byDate(a, b, 'desc')
      })
  }, [records, sampleMap, account, bounds, keyword, sortKey])

  // 产品级合计：这个品在当前时间/账号/搜索条件下一共发了多少条、分布在几天
  const productTotals = useMemo(() => {
    const m = new Map()
    for (const g of groups) {
      const cur = m.get(g.name) || { name: g.name, qty: 0, dates: new Set(), accs: new Set() }
      cur.qty += g.qty
      g.dates.forEach((d) => cur.dates.add(d))
      if (g.account) cur.accs.add(g.account)
      m.set(g.name, cur)
    }
    return [...m.values()]
      .map((x) => ({ name: x.name, qty: x.qty, days: x.dates.size, accs: [...x.accs] }))
      .sort((a, b) => b.qty - a.qty)
  }, [groups])

  const filteredCount = useMemo(
    () => new Set(groups.flatMap((g) => g.records.map((r) => r.id))).size,
    [groups],
  )
  const totalQty = useMemo(() => groups.reduce((s, g) => s + g.qty, 0), [groups])

  const qtyOfDate = (group, date) => group.records
    .filter((r) => r.publishDate === date)
    .reduce((s, r) => s + recordQty(r.qty), 0)

  const openDateEdit = (group, date) => {
    setDateDraft(date || '')
    setQtyDraft(String(qtyOfDate(group, date) || 1))
    setDateEdit({ group, date })
  }

  const saveDateEdit = () => {
    if (!dateEdit || !dateDraft) return
    const { group, date } = dateEdit
    const list = group.records.filter((r) => r.publishDate === date)
    const ids = [...new Set(list.map((r) => r.id))]
    if (ids.length === 0) { setDateEdit(null); return }

    const nq = parseInt(String(qtyDraft).replace(/[^\d]/g, ''), 10)
    const newQty = Number.isFinite(nq) && nq > 0 ? nq : qtyOfDate(group, date)
    const oldQty = qtyOfDate(group, date)
    const qtyChanged = newQty !== oldQty
    if (dateDraft === date && !qtyChanged) { setDateEdit(null); return }

    if (dateDraft !== date) ids.forEach((id) => updatePublishRecord(id, { publishDate: dateDraft }))
    if (qtyChanged) {
      updatePublishRecord(list[0].id, { qty: String(newQty) })
      list.slice(1).forEach((r) => updatePublishRecord(r.id, { qty: '0' }))
    }
    const parts = []
    if (dateDraft !== date) parts.push(`日期改为 ${dateDraft}`)
    if (qtyChanged) parts.push(`数量改为 ${newQty}`)
    show(`已修改：${parts.join('，')}`, 'success')
    setDateEdit(null)
  }

  const doDeleteDate = () => {
    if (!delTarget) return
    const { group, date } = delTarget
    const list = date ? group.records.filter((r) => r.publishDate === date) : group.records
    const ids = [...new Set(list.map((r) => r.id))]
    ids.forEach((id) => deletePublishRecord(id))
    show(date
      ? (ids.length > 1 ? `已删除 ${date} 的 ${ids.length} 条发布记录` : `已删除 ${date} 的发布记录`)
      : `已删除「${group.name}${group.account ? ` · ${group.account}` : ''}」共 ${ids.length} 条记录`, 'success')
    setDelTarget(null)
    setDateEdit(null)
  }

  return (
    <>
    <div style={{ flex: '1 1 0%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
      {/* 时间筛选 + 合计：列表模式自己带区间条件（用户要求「加上时间筛选条件」） */}
      <div className="pcv-accountbar" style={{ padding: '0 0 10px', borderBottom: 'none', flexWrap: 'wrap', gap: 6 }}>
        {RANGES.map((r) => (
          <button key={r.key} className={dateRange === r.key ? 'on' : ''} onClick={() => setDateRange(r.key)}>{r.label}</button>
        ))}
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: '#8a8f98' }}>
          或选某天
          <input
            type="date"
            className="pcv-input"
            style={{ padding: '4px 8px' }}
            value={dateRange.startsWith('day:') ? dateRange.slice(4) : ''}
            onChange={(e) => setDateRange(e.target.value ? `day:${e.target.value}` : 'thisMonth')}
          />
        </span>
        <span style={{ fontSize: 12, color: '#8a8f98', marginLeft: 6 }}>
          {groups.length} 个「产品 × 账号」· 合计 <b style={{ color: '#b8517f' }}>{totalQty}</b> 条 · {filteredCount} 笔记录
        </span>
      </div>

      <div className="pcv-card pcv-card--scroll" style={{ flex: 1, minHeight: 0 }}>
        <table className="pcv-table">
          <thead>
            <tr>
              {/* 「最近发布」可点：在「最新在前 / 最早在前」之间切（默认最新在前） */}
              <th
                style={{ width: 220 }}
                className="pcv-th-sort"
                title="点一下切换「最新在前 / 最早在前」"
                onClick={() => setSortKey((k) => (k === 'dateDesc' ? 'dateAsc' : 'dateDesc'))}
              >
                最近发布{sortKey === 'dateAsc' ? ' ↑' : sortKey === 'dateDesc' ? ' ↓' : ''}
              </th>
              <th style={{ width: 340 }}>产品</th>
              <th style={{ width: 160 }}>账号</th>
              <th
                style={{ width: 120 }}
                className="pcv-th-sort"
                onClick={() => setSortKey((k) => (k === 'countDesc' ? 'countAsc' : 'countDesc'))}
              >
                发布条数{sortKey === 'countAsc' ? ' ↑' : sortKey === 'countDesc' ? ' ↓' : ''}
              </th>
              <th style={{ width: 100 }}>天数</th>
              <th style={{ width: 130 }}>操作</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 ? (
              <tr>
                <td colSpan={7} className="pcv-empty">
                  {records.length === 0
                    ? '本机还没有发布记录 —— 点右上角「同步」从云端拉取一次'
                    : '当前筛选下暂无记录，试试把时间切到「全部」'}
                </td>
              </tr>
            ) : groups.map((g) => (
              <Fragment key={g.key}>
                <tr>
                  <td>
                    {g.dates.length ? (
                      <button
                        className="pcv-datelink"
                        title={`查看详情（共 ${g.dates.length} 个日期）`}
                        onClick={() => setDetailKey(g.key)}
                      >{g.dates[0]}</button>
                    ) : (<span style={{ color: '#9aa0a9' }}>—</span>)}
                  </td>
                  <td>
                    <button
                      className="pcv-nametext pcv-namelink"
                      title={`查看「${g.name}」的发布明细`}
                      onClick={() => setDetailKey(g.key)}
                    >{g.name}</button>
                  </td>
                  <td>
                    {g.account
                      ? <span style={{ color: '#333a45' }}>{accountWithPlatform(g.account, hiddenAccounts)}</span>
                      : <span style={{ color: '#9aa0a9' }}>—</span>}
                  </td>
                  <td className="pcv-num" style={{ color: '#b8517f' }}>{g.qty}</td>
                  <td className="pcv-num" style={{ color: '#8a8f98' }}>{g.dates.length}</td>
                  <td>
                    <span className="pcv-actions">
                      <button className="pcv-btn-text" onClick={() => openDateEdit(g, g.dates[0])}>修改</button>
                      <button
                        className="pcv-btn-text pcv-btn-text--danger"
                        onClick={() => setDelTarget({ group: g, date: g.dates[0] })}
                      >删除</button>
                    </span>
                  </td>
                  <td />
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {/* 产品合计：一眼看「这个品一共发了多少条、几天、哪些号」 */}
      {keyword.trim() && productTotals.length > 0 && (
        <div className="pcv-card" style={{ marginTop: 10 }}>
          <div className="pcv-card-h">
            <span style={{ fontWeight: 600 }}>产品合计</span>
            <span style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8', marginLeft: 8 }}>
              当前时间区间 / 账号条件下
            </span>
          </div>
          <table className="pcv-table">
            <thead>
              <tr>
                <th style={{ width: 340 }}>产品</th>
                <th style={{ width: 120 }}>发布条数</th>
                <th style={{ width: 100 }}>天数</th>
                <th>账号分布</th>
              </tr>
            </thead>
            <tbody>
              {productTotals.slice(0, 30).map((p) => (
                <tr key={p.name}>
                  <td className="pcv-name" title={p.name}>{p.name}</td>
                  <td className="pcv-num" style={{ color: '#b8517f', fontWeight: 700 }}>{p.qty}</td>
                  <td className="pcv-num">{p.days}</td>
                  <td style={{ color: '#6b7280', fontSize: 12 }}>
                    {p.accs.length ? p.accs.map((a) => accountWithPlatform(a, hiddenAccounts)).join('、') : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

    </div>

      <ConfirmModal
        open={!!delTarget}
        onClose={() => setDelTarget(null)}
        onConfirm={doDeleteDate}
        title="删除发布记录"
        message={delTarget ? (delTarget.date
          ? `确定删除「${delTarget.group.name}${delTarget.group.account ? ` · ${delTarget.group.account}` : ''}」${delTarget.date} 的发布记录吗？此操作不可撤销。`
          : `确定删除「${delTarget.group.name}」的全部发布记录吗？共 ${delTarget.group.records.length} 条，此操作不可撤销。`) : ''}
      />

      {/* 发布详情：列出该「产品 × 账号」的每个日期，可改日期/数量、可删当天 */}
      {detailKey && (() => {
        const g = groups.find((x) => x.key === detailKey)
        if (!g) return null
        return (
          <div className="pcv-overlay" onClick={() => setDetailKey('')}>
            <div className="pcv-dialog" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
              <div className="pcv-dialog-h">
                <span>发布详情</span>
                <span style={{ fontSize: 12, fontWeight: 400, color: '#9aa0a9' }}>共 {g.dates.length} 个日期</span>
                <div className="pcv-spacer" />
                <button className="pcv-dialog-x" title="关闭" onClick={() => setDetailKey('')}>×</button>
              </div>
              <div className="pcv-dialog-b">
                <div style={{ display: 'flex', gap: 10, marginBottom: 14 }}>
                  <div style={{ flex: 1, minWidth: 0, background: '#fafbfc', borderRadius: 10, padding: '9px 12px' }}>
                    <div style={{ fontSize: 11, color: '#8a8f98', marginBottom: 3 }}>产品</div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: '#333a45', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={g.name}>{g.name}</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0, background: '#fafbfc', borderRadius: 10, padding: '9px 12px' }}>
                    <div style={{ fontSize: 11, color: '#8a8f98', marginBottom: 3 }}>账号</div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: '#333a45' }}>{accountWithPlatform(g.account, hiddenAccounts) || '—'}</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0, background: '#fafbfc', borderRadius: 10, padding: '9px 12px' }}>
                    <div style={{ fontSize: 11, color: '#8a8f98', marginBottom: 3 }}>发布条数</div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#b8517f' }}>{g.qty}</div>
                  </div>
                </div>

                <div className="pcv-field-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  发布日期
                  <span style={{ fontSize: 11, fontWeight: 400, color: '#9aa0a9' }}>共 {g.dates.length} 个</span>
                </div>
                <div className="pcv-detaildates">
                  {g.dates.map((d) => (
                    <span key={d} className="pcv-detaildate">
                      <button className="pcv-date-plain" title="点击修改发布日期" onClick={() => { setDetailKey(''); openDateEdit(g, d) }}>{d}</button>
                      <button className="pcv-x" title={`删除 ${d} 的发布记录`} onClick={() => setDelTarget({ group: g, date: d })}>×</button>
                    </span>
                  ))}
                </div>
              </div>
              <div className="pcv-dialog-f">
                <span style={{ fontSize: 11, color: '#9aa0a9' }}>点日期可改，点 × 可删当天记录</span>
                <div className="pcv-spacer" />
                <button className="pcv-btn" onClick={() => setDetailKey('')}>关闭</button>
              </div>
            </div>
          </div>
        )
      })()}

      {/* 修改日期 / 数量 */}
      {dateEdit && (
        <div className="pcv-overlay pcv-overlay--top" onClick={() => setDateEdit(null)}>
          <div className="pcv-dialog" style={{ maxWidth: 380 }} onClick={(e) => e.stopPropagation()}>
            <div className="pcv-dialog-h">
              <span>修改发布记录</span>
              <div className="pcv-spacer" />
              <button className="pcv-dialog-x" title="关闭" onClick={() => setDateEdit(null)}>×</button>
            </div>
            <div className="pcv-dialog-b">
              <div className="pcv-field-label">产品 / 账号</div>
              <div style={{ fontSize: 14, color: '#333a45', marginBottom: 14 }}>
                {dateEdit.group.name}{dateEdit.group.account ? ` · ${dateEdit.group.account}` : ''}
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="pcv-field-label">发布日期</div>
                  <input
                    className="pcv-input" style={{ width: '100%' }} type="date"
                    value={dateDraft} onChange={(e) => setDateDraft(e.target.value)} autoFocus
                    onKeyDown={(e) => { if (e.key === 'Enter') saveDateEdit() }}
                  />
                </div>
                <div style={{ width: 96 }}>
                  <div className="pcv-field-label">发布数量</div>
                  <input
                    className="pcv-input" style={{ width: '100%' }} type="number" min="1" step="1"
                    value={qtyDraft} onChange={(e) => setQtyDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') saveDateEdit() }}
                  />
                </div>
              </div>
            </div>
            <div className="pcv-dialog-f">
              <button
                className="pcv-btn pcv-btn-ghost--danger"
                onClick={() => setDelTarget({ group: dateEdit.group, date: dateEdit.date })}
              >删除此记录</button>
              <div className="pcv-spacer" />
              <button className="pcv-btn pcv-btn-ghost" onClick={() => setDateEdit(null)}>取消</button>
              <button className="pcv-btn" onClick={saveDateEdit} disabled={!dateDraft}>保存</button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
