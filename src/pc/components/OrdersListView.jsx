import { Fragment, useMemo, useState } from 'react'
import { useStore } from '../../store'
import { useToast } from '../../components/Toast'
import { ConfirmModal } from '../../components/Modal'
import { accountWithPlatform, mapAccount } from '../../utils/accounts'
import { dateBounds } from '../../components/DateFilterBar'
import { OrderDialog } from './OrderDialog'

// 列表模式的时间区间快捷项（与发布记录列表同一套）
const RANGES = [
  { key: '', label: '全部' },
  { key: 'today', label: '今天' },
  { key: 'last7', label: '近7天' },
  { key: 'thisWeek', label: '本周' },
  { key: 'thisMonth', label: '本月' },
  { key: 'lastMonth', label: '上月' },
]

const qtyOf = (o) => (Number(o.qty) > 0 ? Number(o.qty) : 1)
const normDate = (v) => (v ? String(v).replace(/\//g, '-') : '')

function parseTs(v) {
  if (!v) return null
  const d = new Date(String(v).replace(/\//g, '-'))
  return Number.isNaN(d.getTime()) ? null : d.getTime()
}

// 出单记录的「列表模式」：按「产品 × 账号」聚合，能直接看某个品出了多少件，
// 带时间区间筛选，并在下方给出「产品合计」。搜索词 / 账号筛选由父级传入。
export function OrdersListView({ account = '', keyword = '' }) {
  const { show } = useToast()
  const { orders, deleteOrder, hiddenAccounts } = useStore()

  const [dateRange, setDateRange] = useState('thisMonth')
  const [sortKey, setSortKey] = useState('qtyDesc')
  const [detailKey, setDetailKey] = useState('')
  const [editing, setEditing] = useState(null)
  const [delTarget, setDelTarget] = useState(null)

  const clean = useMemo(
    () => (orders || []).map((o) => ({ ...o, date: normDate(o.date), account: mapAccount(o.account) })),
    [orders],
  )

  const bounds = dateBounds(dateRange)
  const groups = useMemo(() => {
    const kw = keyword.trim()
    const arr = clean.filter((o) => {
      if (account && o.account !== account) return false
      if (bounds) {
        const t = parseTs(o.date)
        if (t === null || t < bounds[0] || t >= bounds[1]) return false
      }
      if (kw && !String(o.name || '').includes(kw)) return false
      return true
    })
    const m = new Map()
    for (const o of arr) {
      const k = `${o.name || '（未命名）'}::${o.account || ''}`
      if (!m.has(k)) m.set(k, { key: k, name: o.name || '（未命名）', account: o.account || '', records: [] })
      m.get(k).records.push(o)
    }
    return [...m.values()]
      .map((g) => {
        const dates = [...new Set(g.records.map((o) => o.date).filter(Boolean))].sort().reverse()
        const qty = g.records.reduce((s, o) => s + qtyOf(o), 0)
        return { ...g, dates, qty, count: g.records.length }
      })
      .sort((a, b) => {
        if (sortKey === 'qtyAsc') return (a.qty - b.qty) || String(b.dates[0] || '').localeCompare(String(a.dates[0] || ''))
        if (sortKey === 'dateDesc') return String(b.dates[0] || '').localeCompare(String(a.dates[0] || ''))
        return (b.qty - a.qty) || String(b.dates[0] || '').localeCompare(String(a.dates[0] || ''))
      })
  }, [clean, account, bounds, keyword, sortKey])

  const productTotals = useMemo(() => {
    const m = new Map()
    for (const g of groups) {
      const cur = m.get(g.name) || { name: g.name, qty: 0, count: 0, dates: new Set(), accs: new Set() }
      cur.qty += g.qty
      cur.count += g.count
      g.dates.forEach((d) => cur.dates.add(d))
      if (g.account) cur.accs.add(g.account)
      m.set(g.name, cur)
    }
    return [...m.values()]
      .map((x) => ({ name: x.name, qty: x.qty, count: x.count, days: x.dates.size, accs: [...x.accs] }))
      .sort((a, b) => b.qty - a.qty)
  }, [groups])

  const totalQty = groups.reduce((s, g) => s + g.qty, 0)
  const totalCount = groups.reduce((s, g) => s + g.count, 0)

  const doDelete = () => {
    if (!delTarget) return
    const ids = [...new Set(delTarget.group.records.map((o) => o.id))]
    ids.forEach((id) => deleteOrder(id))
    show(`已删除「${delTarget.group.name}${delTarget.group.account ? ` · ${delTarget.group.account}` : ''}」的 ${ids.length} 笔出单`, 'success')
    setDelTarget(null)
  }

  return (
    <>
    <div style={{ flex: '1 1 0%', minHeight: 0, display: 'flex', flexDirection: 'column' }}>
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
          {groups.length} 个「产品 × 账号」· 合计 <b style={{ color: '#b8517f' }}>{totalQty}</b> 件 · {totalCount} 笔
        </span>
      </div>

      <div className="pcv-card pcv-card--scroll" style={{ flex: 1, minHeight: 0 }}>
        <table className="pcv-table">
          <thead>
            <tr>
              <th
                style={{ width: 200 }}
                className="pcv-th-sort"
                onClick={() => setSortKey((k) => (k === 'dateDesc' ? 'qtyDesc' : 'dateDesc'))}
              >
                最近出单{sortKey === 'dateDesc' ? ' ↓' : ''}
              </th>
              <th style={{ width: 340 }}>产品</th>
              <th style={{ width: 160 }}>账号</th>
              <th
                style={{ width: 120 }}
                className="pcv-th-sort"
                onClick={() => setSortKey((k) => (k === 'qtyDesc' ? 'qtyAsc' : 'qtyDesc'))}
              >
                出单件数{sortKey === 'qtyAsc' ? ' ↑' : ' ↓'}
              </th>
              <th style={{ width: 90 }}>笔数</th>
              <th style={{ width: 90 }}>天数</th>
              <th style={{ width: 130 }}>操作</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {groups.length === 0 ? (
              <tr>
                <td colSpan={8} className="pcv-empty">
                  {(orders || []).length === 0
                    ? '本机还没有出单记录 —— 点右上角「记出单」或先同步一次'
                    : '当前筛选下暂无出单，试试把时间切到「全部」'}
                </td>
              </tr>
            ) : groups.map((g) => (
              <Fragment key={g.key}>
                <tr>
                  <td>
                    {g.dates.length ? (
                      <button className="pcv-datelink" title={`查看这笔明细（共 ${g.count} 笔）`} onClick={() => setDetailKey(g.key)}>
                        {g.dates[0]}
                      </button>
                    ) : (<span style={{ color: '#9aa0a9' }}>—</span>)}
                  </td>
                  <td>
                    <button className="pcv-nametext pcv-namelink" title="查看这个品的出单明细" onClick={() => setDetailKey(g.key)}>{g.name}</button>
                  </td>
                  <td>
                    {g.account
                      ? <span style={{ color: '#333a45' }}>{accountWithPlatform(g.account, hiddenAccounts)}</span>
                      : <span style={{ color: '#9aa0a9' }}>—</span>}
                  </td>
                  <td className="pcv-num" style={{ color: '#b8517f' }}>{g.qty}</td>
                  <td className="pcv-num" style={{ color: '#8a8f98' }}>{g.count}</td>
                  <td className="pcv-num" style={{ color: '#8a8f98' }}>{g.dates.length}</td>
                  <td>
                    <span className="pcv-actions">
                      <button
                        className="pcv-btn-text"
                        onClick={() => {
                          if (g.records.length === 1) setEditing(g.records[0])
                          else setDetailKey(g.key)
                        }}
                      >修改</button>
                      <button className="pcv-btn-text pcv-btn-text--danger" onClick={() => setDelTarget({ group: g })}>删除</button>
                    </span>
                  </td>
                  <td />
                </tr>
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      {keyword.trim() && productTotals.length > 0 && (
        <div className="pcv-card" style={{ marginTop: 10 }}>
          <div className="pcv-card-h">
            <span style={{ fontWeight: 600 }}>产品合计</span>
            <span style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8', marginLeft: 8 }}>当前时间区间 / 账号条件下</span>
          </div>
          <table className="pcv-table">
            <thead>
              <tr>
                <th style={{ width: 340 }}>产品</th>
                <th style={{ width: 110 }}>出单件数</th>
                <th style={{ width: 90 }}>笔数</th>
                <th style={{ width: 90 }}>天数</th>
                <th>账号分布</th>
              </tr>
            </thead>
            <tbody>
              {productTotals.slice(0, 30).map((p) => (
                <tr key={p.name}>
                  <td className="pcv-name" title={p.name}>{p.name}</td>
                  <td className="pcv-num" style={{ color: '#b8517f', fontWeight: 700 }}>{p.qty}</td>
                  <td className="pcv-num">{p.count}</td>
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
        onConfirm={doDelete}
        title="删除出单记录"
        message={delTarget
          ? `确定删除「${delTarget.group.name}${delTarget.group.account ? ` · ${delTarget.group.account}` : ''}」在这段时间里的全部 ${delTarget.group.records.length} 笔出单吗？此操作不可撤销。`
          : ''}
      />

      {/* 明细：该「产品 × 账号」下的每一笔出单，可逐笔改 / 删 */}
      {detailKey && (() => {
        const g = groups.find((x) => x.key === detailKey)
        if (!g) return null
        return (
          <div className="pcv-overlay" onClick={() => setDetailKey('')}>
            <div className="pcv-dialog" style={{ maxWidth: 560 }} onClick={(e) => e.stopPropagation()}>
              <div className="pcv-dialog-h">
                <span>出单明细</span>
                <span style={{ fontSize: 12, fontWeight: 400, color: '#9aa0a9' }}>共 {g.count} 笔 · {g.qty} 件</span>
                <div className="pcv-spacer" />
                <button className="pcv-dialog-x" title="关闭" onClick={() => setDetailKey('')}>×</button>
              </div>
              <div className="pcv-dialog-b">
                <div style={{ display: 'flex', gap: 10, marginBottom: 12 }}>
                  <div style={{ flex: 1, minWidth: 0, background: '#fafbfc', borderRadius: 10, padding: '9px 12px' }}>
                    <div style={{ fontSize: 11, color: '#8a8f98', marginBottom: 3 }}>产品</div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: '#333a45', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={g.name}>{g.name}</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0, background: '#fafbfc', borderRadius: 10, padding: '9px 12px' }}>
                    <div style={{ fontSize: 11, color: '#8a8f98', marginBottom: 3 }}>账号</div>
                    <div style={{ fontSize: 14, fontWeight: 600, color: '#333a45' }}>{accountWithPlatform(g.account, hiddenAccounts) || '—'}</div>
                  </div>
                  <div style={{ flex: 1, minWidth: 0, background: '#fafbfc', borderRadius: 10, padding: '9px 12px' }}>
                    <div style={{ fontSize: 11, color: '#8a8f98', marginBottom: 3 }}>合计</div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#b8517f' }}>{g.qty} 件</div>
                  </div>
                </div>

                <table className="pcv-table">
                  <thead>
                    <tr>
                      <th style={{ width: 120 }}>出单日期</th>
                      <th style={{ width: 90 }}>件数</th>
                      <th>备注</th>
                      <th style={{ width: 110 }}>操作</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...g.records].sort((a, b) => String(b.date || '').localeCompare(String(a.date || ''))).map((o) => (
                      <tr key={o.id}>
                        <td>{o.date || '—'}</td>
                        <td className="pcv-num" style={{ color: '#b8517f' }}>{qtyOf(o)}</td>
                        <td style={{ color: '#8a8f98', fontSize: 12 }}>{o.remark || o.note || '—'}</td>
                        <td>
                          <span className="pcv-actions">
                            <button className="pcv-btn-text" onClick={() => { setDetailKey(''); setEditing(o) }}>修改</button>
                            <button
                              className="pcv-btn-text pcv-btn-text--danger"
                              onClick={() => { deleteOrder(o.id); show('已删除这笔出单', 'success') }}
                            >删除</button>
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="pcv-dialog-f">
                <span style={{ fontSize: 11, color: '#9aa0a9' }}>逐笔可改件数 / 日期，也可单笔删除</span>
                <div className="pcv-spacer" />
                <button className="pcv-btn" onClick={() => setDetailKey('')}>关闭</button>
              </div>
            </div>
          </div>
        )
      })()}

      {editing && <OrderDialog editing={editing} onClose={() => setEditing(null)} />}
    </>
  )
}
