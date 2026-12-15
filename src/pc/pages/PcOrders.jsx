import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useStore } from '../../store'
import { useToast } from '../../components/Toast'
import { OrderDialog } from '../components/OrderDialog'
import { OrdersListView } from '../components/OrdersListView'
import { todayStr } from '../../utils/helpers'
import {
  ACCOUNTS, ACCOUNT_COLOR, accountWithPlatform, accountLabel,
  mapAccount, isVideoAccount,
} from '../../utils/accounts'

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const pad = (n) => String(n).padStart(2, '0')
const normDate = (v) => (v ? String(v).replace(/\//g, '-') : '')
const ymOf = (ds) => (ds ? ds.slice(0, 7) : '')
const qtyOf = (o) => (Number(o.qty) > 0 ? Number(o.qty) : 1)

// PC 版出单记录 · 月历视图。
// 按日期聚合：格子列当天产品与条数，鼠标悬停格子弹出当天明细浮层，可编辑/删除/删除当天。
// 本地台账只存佣金百分比，不展示佣金金额（用户确认）。
export function PcOrders() {
  const { show } = useToast()
  const { orders, deleteOrder, hiddenAccounts } = useStore()
  const [accountFilter, setAccountFilter] = useState('')
  const [productFilter, setProductFilter] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [orderOpen, setOrderOpen] = useState(false)
  const [editing, setEditing] = useState(null)
  // 视图模式：日历（默认）/ 列表（按产品×账号看合计，带时间区间）
  const [view, setView] = useState('cal')
  const [prefill, setPrefill] = useState(null)

  // 从总览指标卡「新增」跳过来（/pc/orders?add=1）时直接打开记出单弹窗，随后清掉参数
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    if (searchParams.get('add') !== '1') return
    setOrderOpen(true)
    const next = new URLSearchParams(searchParams)
    next.delete('add')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  // 归一日期 + 账号
  const clean = useMemo(
    () => (orders || []).map((o) => ({ ...o, date: normDate(o.date), account: mapAccount(o.account) })),
    [orders],
  )

  const filtered = useMemo(() => {
    let arr = clean
    if (accountFilter) arr = arr.filter((o) => o.account === accountFilter)
    if (productFilter.trim()) arr = arr.filter((o) => (o.name || '').includes(productFilter.trim()))
    return arr
  }, [clean, accountFilter, productFilter])

  // 按日期聚合
  const byDay = useMemo(() => {
    const m = new Map()
    for (const o of filtered) {
      if (!o.date) continue
      if (!m.has(o.date)) m.set(o.date, [])
      m.get(o.date).push(o)
    }
    return m
  }, [filtered])

  const dates = useMemo(() => [...byDay.keys()].sort(), [byDay])

  // 顶部次级标题用：当前筛选全量件数（不分月份）
  const totalQty = filtered.reduce((s, o) => s + qtyOf(o), 0)

  // 默认落在「今天」（用户要求打开即定位当天），并在挂载后把今天格子滚到可视区
  const today = todayStr()
  const [viewYM, setViewYM] = useState(ymOf(today))
  const [selDate, setSelDate] = useState(today)
  const todayCellRef = useRef(null)

  const [vy, vm] = viewYM.split('-').map(Number)
  const firstWeek = new Date(vy, vm - 1, 1).getDay()
  const dim = new Date(vy, vm, 0).getDate()
  const cells = []
  for (let i = 0; i < firstWeek; i += 1) cells.push(null)
  for (let d = 1; d <= dim; d += 1) cells.push(`${vy}-${pad(vm)}-${pad(d)}`)
  let ny = vy, nm = vm + 1
  if (nm > 12) { nm = 1; ny += 1 }
  let nd = 1
  while (cells.length % 7 !== 0) {
    cells.push(`${ny}-${pad(nm)}-${pad(nd)}`)
    nd += 1
  }

  const shiftMonth = (dir) => {
    let y = vy, m = vm + dir
    if (m < 1) { m = 12; y -= 1 }
    if (m > 12) { m = 1; y += 1 }
    setViewYM(`${y}-${pad(m)}`)
  }

  const selEntries = byDay.get(selDate) || []

  // 顶部统计（前三张卡）跟随选中的日期筛选为当天数据；「本月」卡仍为整月统计
  const selQty = selEntries.reduce((s, o) => s + qtyOf(o), 0)
  const selDyQty = selEntries.filter((o) => !isVideoAccount(o.account)).reduce((s, o) => s + qtyOf(o), 0)
  const selVideoQty = selEntries.filter((o) => isVideoAccount(o.account)).reduce((s, o) => s + qtyOf(o), 0)
  const selLabel = selDate ? `${Number(selDate.slice(5, 7))}月${Number(selDate.slice(8))}日` : '当天'

  // 把「今天」格子滚到可视区中部；rAF 等 DOM 排完再量，避免量到旧位置。
  // 日历视图走**整页滚动**（用户要求「页面可视区要滚动」），滚动容器是外层 .pcv-body。
  const scrollToToday = () => {
    const cell = todayCellRef.current
    if (!cell) return
    const scroller = cell.closest('.pcv-body') || document.querySelector('.pcv-main')
    if (!scroller) return
    const sBox = scroller.getBoundingClientRect()
    const cellBox = cell.getBoundingClientRect()
    // 让今天格子中心对齐滚动视口中部
    const delta = (cellBox.top - sBox.top) - (scroller.clientHeight - cellBox.height) / 2
    scroller.scrollTop += delta
  }

  // 打开（或切回日历视图、翻到今天所在月）后自动定位到今天。
  // 依赖 view / viewYM：切视图或换月时重算。
  useEffect(() => {
    if (view !== 'cal') return
    const id = requestAnimationFrame(scrollToToday)
    return () => cancelAnimationFrame(id)
  }, [view, viewYM])

  // 当月统计
  const monthQty = dates.filter((d) => ymOf(d) === viewYM).reduce((s, d) => s + byDay.get(d).reduce((x, o) => x + qtyOf(o), 0), 0)
  const monthDays = dates.filter((d) => ymOf(d) === viewYM).length

  const openEdit = (o) => { setEditing(o); setModalOpen(true) }
  const delDay = (entries) => {
    if (!window.confirm(`删除 ${selDate} 的 ${entries.length} 笔出单？`)) return
    entries.forEach((e) => deleteOrder(e.id))
    show('已删除该天的出单', 'success')
  }

  const accountOptions = ACCOUNTS

  return (
    <>
      <div className="pcv-bar">
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="pcv-title">出单记录</div>
            <div style={{ display: 'inline-flex', background: '#f1f3f6', borderRadius: 999, padding: 2 }}>
              {[{ k: 'cal', t: '日历' }, { k: 'list', t: '列表' }].map((m) => (
                <button
                  key={m.k}
                  onClick={() => setView(m.k)}
                  style={{
                    height: 24, padding: '0 12px', borderRadius: 999, border: 'none', cursor: 'pointer', fontSize: 12,
                    background: view === m.k ? '#fff' : 'transparent',
                    color: view === m.k ? '#b8517f' : '#6b7280',
                    fontWeight: view === m.k ? 600 : 400,
                    boxShadow: view === m.k ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
                  }}
                >{m.t}</button>
              ))}
            </div>
          </div>
          <div className="pcv-sub">{filtered.length} 笔 · 共 {totalQty} 件</div>
        </div>
        <div className="pcv-spacer" />
        <input
          className="pcv-input"
          style={{ width: 200 }}
          placeholder="搜索产品名…"
          value={productFilter}
          onChange={(e) => setProductFilter(e.target.value)}
          title="按产品名搜索（包含匹配）"
        />
        {productFilter && <button className="pcv-btn-text" onClick={() => setProductFilter('')} title="清空搜索">×</button>}
        <button
          className="pcv-btn"
          title="记一笔出单：日期默认用月历上选中的那一天"
          onClick={() => {
            // 日期跟月历上选中的格子走：点了 12 号就记 12 号，默认是「今天」
            setPrefill({ ...(accountFilter ? { account: accountFilter } : {}), date: selDate })
            setOrderOpen(true)
          }}
        >记出单</button>
      </div>

      <div className={view === 'list' ? 'pcv-body pcv-body--fill' : 'pcv-body'}>
        {/* 账号筛选 */}
        <div className="pcv-accountbar" style={{ padding: '0 0 10px', borderBottom: 'none', flexWrap: 'wrap' }}>
          <button className={accountFilter === '' ? 'on' : ''} onClick={() => setAccountFilter('')}>全部账号</button>
          {accountOptions.map((a) => (
            <button key={a} className={accountFilter === a ? 'on' : ''} onClick={() => setAccountFilter(a)}>{accountWithPlatform(a, hiddenAccounts)}</button>
          ))}
        </div>

        {/* 顶部统计卡：前三张跟随选中日期筛选为当天数据（点击月历格子即更新），
            「本月」卡保留整月统计。列表模式有自己的时间区间合计，避免两套数字打架。 */}
        {view !== 'list' && (
        <div className="ordcal-stats">
          <div className="ordcal-stat"><span className="ordcal-stat-label">{selLabel} 出单</span><div className="ordcal-stat-main"><b>{selQty}</b><span className="ordcal-stat-sub">{selEntries.length} 笔</span></div></div>
          <div className="ordcal-stat"><span className="ordcal-stat-label">抖音 · {selLabel}</span><div className="ordcal-stat-main"><b>{selDyQty}</b><span className="ordcal-stat-sub">件</span></div></div>
          <div className="ordcal-stat"><span className="ordcal-stat-label">视频号 · {selLabel}</span><div className="ordcal-stat-main"><b>{selVideoQty}</b><span className="ordcal-stat-sub">件</span></div></div>
          <div className="ordcal-stat"><span className="ordcal-stat-label">本月</span><div className="ordcal-stat-main"><b>{monthQty}</b><span className="ordcal-stat-sub">{monthDays} 天有出单</span></div></div>
        </div>
        )}

        {view === 'list' ? (
          <OrdersListView account={accountFilter} keyword={productFilter} />
        ) : (
        <div className="ordcal-main">
          {/* 月历 */}
          <div className="ordcal-cal">
            <div className="ordcal-nav">
              <span className="ordcal-ym">{vy} 年 {vm} 月</span>
              <div className="pcv-spacer" />
              <button className="ordcal-today" onClick={() => { setViewYM(ymOf(today)); setSelDate(today); requestAnimationFrame(scrollToToday) }}>今天</button>
              <button
                className="ordcal-today ordcal-today--danger"
                disabled={selEntries.length === 0}
                title="删除选中当天的全部出单"
                onClick={() => delDay(selEntries)}
              >删除当天</button>
              <button className="ordcal-arrow" title="上月" onClick={() => shiftMonth(-1)}>‹</button>
              <button className="ordcal-arrow" title="下月" onClick={() => shiftMonth(1)}>›</button>
            </div>

            <div className="ordcal-weekrow">
              {WEEK.map((w) => <div key={w} className="ordcal-week">{w}</div>)}
            </div>
            <div className="ordcal-grid">
              {cells.map((d, i) => {
                if (!d) return <div key={`e${i}`} className="ordcal-cell ordcal-cell--off" />
                const inMonth = ymOf(d) === viewYM
                const cur = byDay.get(d)
                const isSel = d === selDate
                const isToday = d === today
                return (
                  <div
                    key={d}
                    ref={isToday ? todayCellRef : null}
                    className={`ordcal-cell ${isSel ? 'ordcal-cell--sel' : ''} ${!inMonth ? 'ordcal-cell--off' : ''} ${isToday ? 'ordcal-cell--today' : ''}`}
                    onClick={() => setSelDate(d)}
                  >
                    <span className="ordcal-day">{Number(d.slice(8))}</span>
                    {/* 按账号分组：账号单独一行，下面列该账号当天出的产品与条数 */}
                    {cur && [...(() => {
                      const m = new Map()
                      cur.forEach((o) => {
                        const a = o.account || ''
                        if (!m.has(a)) m.set(a, [])
                        m.get(a).push(o)
                      })
                      return [...m.entries()].sort((x, y) => {
                        const ix = ACCOUNTS.indexOf(x[0]), iy = ACCOUNTS.indexOf(y[0])
                        return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy)
                      })
                    })()].map(([acc, list]) => {
                      const col = ACCOUNT_COLOR[acc] || {}
                      return (
                        <div key={acc || '∅'} className="ordcal-group" onClick={(e) => e.stopPropagation()}>
                          <div className="ordcal-group-acc">
                            <span className="ordcal-dot" style={{ background: col.c || '#c1c7cf' }} />
                            <span className="ordcal-group-name">{accountLabel(acc, hiddenAccounts) || '—'}</span>
                            <span className="ordcal-group-sum">×{list.reduce((s, o) => s + qtyOf(o), 0)}</span>
                          </div>
                          <div className="ordcal-group-items">
                            {list.map((o) => (
                              <div
                                key={o.id}
                                className="ordcal-item ordcal-item--link"
                                title={`${acc || '未指定'} · ${o.name || '(未命名)'} ×${qtyOf(o)}（点击编辑 / 删除）`}
                                onClick={(e) => { e.stopPropagation(); openEdit(o) }}
                              >
                                <span className="ordcal-item-name">{o.name || '(未命名)'}</span>
                                <span className="ordcal-item-qty">×{qtyOf(o)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )
              })}
            </div>

            <div className="ordcal-foot">本月：{monthQty} 单 · {monthDays} 天有出单</div>
          </div>
        </div>
        )}
      </div>

      {/* 编辑单笔出单 */}
      {modalOpen && editing && (
        <OrderDialog
          editing={editing}
          onClose={() => { setModalOpen(false); setEditing(null); setPrefill(null) }}
        />
      )}

      {/* 记出单（新增） */}
      {orderOpen && (
        <OrderDialog prefill={prefill} onClose={() => { setOrderOpen(false); setPrefill(null) }} />
      )}
    </>
  )
}
