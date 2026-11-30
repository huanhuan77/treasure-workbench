import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { useStore } from '../../store'
import { useToast } from '../../components/Toast'
import { ConfirmModal } from '../../components/Modal'
import { ACCOUNTS, ACCOUNT_COLOR, getAccounts, accountWithPlatform, accountLabel, mapAccount } from '../../utils/accounts'
import { recordQty, todayStr } from '../../utils/helpers'
import { PublishDialog } from '../components/PublishDialog'

const WEEK = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
const pad = (n) => String(n).padStart(2, '0')
const normDate = (v) => (v ? String(v).replace(/\//g, '-') : '')
const ymOf = (ds) => (ds ? ds.slice(0, 7) : '')

// PC 版视频发布记录：整页月历视图（与出单页同一套版式）。
// 格子按日期聚合，账号单独一行、下面列该账号当天发的产品与条数；
// 悬停格子出当天明细浮层（portal 到 body，避开月历滚动容器的裁剪），每条可改日期/数量、可删。
export function PcPublishRecords() {
  const { show } = useToast()
  const { publishRecords, samples, deletePublishRecord, updatePublishRecord, hiddenAccounts } = useStore()

  const [account, setAccount] = useState('')
  const [keyword, setKeyword] = useState('')
  // 记录发布弹窗：undefined=关闭、对象=打开（可带预填）
  const [publishDialog, setPublishDialog] = useState(undefined)

  // 从总览指标卡「新增」跳过来（/pc/publish-records?add=1）时直接打开「记录发布」弹窗
  const [searchParams, setSearchParams] = useSearchParams()
  useEffect(() => {
    if (searchParams.get('add') !== '1') return
    setPublishDialog({})
    const next = new URLSearchParams(searchParams)
    next.delete('add')
    setSearchParams(next, { replace: true })
  }, [searchParams, setSearchParams])

  const sampleMap = useMemo(() => Object.fromEntries((samples || []).map((s) => [s.id, s])), [samples])

  const records = useMemo(
    () => (publishRecords || []).map((r) => ({ ...r, publishDate: normDate(r.publishDate) })).filter((r) => r.publishDate),
    [publishRecords],
  )

  // 账号 / 产品名筛选
  const filtered = useMemo(() => {
    const kw = keyword.trim().toLowerCase()
    return records.filter((r) => {
      const sm = sampleMap[r.sampleId]
      const rawAccs = (r.accounts && r.accounts.length) ? r.accounts : getAccounts(sm || {})
      const accs = [...new Set(rawAccs.map(mapAccount).filter(Boolean))]
      if (account && !accs.includes(account)) return false
      if (kw && !String(sm ? sm.name : '').toLowerCase().includes(kw)) return false
      return true
    })
  }, [records, sampleMap, account, keyword])

  // 按日期聚合：账号×产品 合并条数，并保留原始记录用于改/删
  const byDate = useMemo(() => {
    const m = new Map()
    for (const r of filtered) {
      const d = r.publishDate
      const sm = sampleMap[r.sampleId]
      const pname = sm ? sm.name : '（样品已删除）'
      const rawAccs = (r.accounts && r.accounts.length) ? r.accounts : getAccounts(sm || {})
      const accs = [...new Set(rawAccs.map(mapAccount).filter(Boolean))]
      const list = accs.length ? accs : ['']
      const q = recordQty(r.qty)
      const cur = m.get(d) || { items: new Map(), recs: [] }
      cur.recs.push(r)
      for (const a of list) {
        const k = `${a}::${pname}`
        if (!cur.items.has(k)) cur.items.set(k, { acc: a, pname, qty: 0, recs: [] })
        const it = cur.items.get(k)
        it.qty += q
        if (!it.recs.includes(r)) it.recs.push(r)
      }
      m.set(d, cur)
    }
    return m
  }, [filtered, sampleMap])

  const dates = useMemo(() => [...byDate.keys()].sort(), [byDate])
  // 总条数按「账号×产品」条目累加：一条记录挂多个账号时，各账号各算一份（与格子口径一致）
  const totalQty = useMemo(
    () => [...byDate.values()].reduce((s, d) => s + recordQty8(d), 0),
    [byDate],
  )
  const activeDays = dates.length

  const latest = dates[dates.length - 1] || todayStr()
  const [viewYM, setViewYM] = useState(ymOf(latest))
  const [selDate, setSelDate] = useState(latest)
  const today = todayStr()

  const monthQty = useMemo(
    () => dates.filter((d) => ymOf(d) === viewYM).reduce((s, d) => s + recordQty8(byDate.get(d)), 0),
    [dates, byDate, viewYM],
  )
  const monthDays = useMemo(() => dates.filter((d) => ymOf(d) === viewYM).length, [dates, viewYM])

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

  // 当天明细浮层：fixed 定位 + portal（月历网格 overflow-y:auto 会把绝对定位浮层裁掉）
  const [hoverPop, setHoverPop] = useState(null) // { date, left, top, up }
  const hideTimer = useRef(null)
  const cancelHide = () => {
    if (hideTimer.current) { clearTimeout(hideTimer.current); hideTimer.current = null }
  }
  const showPop = (d, el) => {
    cancelHide()
    if (!byDate.get(d)) { setHoverPop(null); return }
    const r = el.getBoundingClientRect()
    const W = 380
    let left = r.left
    if (left + W > window.innerWidth - 12) left = Math.max(12, r.right - W)
    const up = r.bottom + 300 > window.innerHeight
    setHoverPop({ date: d, left, top: up ? r.top - 6 : r.bottom + 6, up })
  }
  const hidePopSoon = () => {
    cancelHide()
    hideTimer.current = setTimeout(() => setHoverPop(null), 180)
  }
  useEffect(() => cancelHide, [])

  // 修改弹窗：改这一条（账号×产品×当天）的日期与数量
  const [dateEdit, setDateEdit] = useState(null) // { group:{name,account,records}, date }
  const [dateDraft, setDateDraft] = useState('')
  const [qtyDraft, setQtyDraft] = useState('')

  const qtyOfDate = (group, date) => group.records
    .filter((r) => r.publishDate === date)
    .reduce((s, r) => s + recordQty(r.qty), 0)

  const openDateEdit = (group, date) => {
    setHoverPop(null)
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
    const oldQty = qtyOfDate(group, date)
    const newQty = Number.isFinite(nq) && nq > 0 ? nq : oldQty
    const qtyChanged = newQty !== oldQty
    if (dateDraft === date && !qtyChanged) { setDateEdit(null); return }

    if (dateDraft !== date) ids.forEach((id) => updatePublishRecord(id, { publishDate: dateDraft }))
    if (qtyChanged) {
      // 数量记到第一条上，其余清零，保证当天合计等于填写值
      updatePublishRecord(list[0].id, { qty: String(newQty) })
      list.slice(1).forEach((r) => updatePublishRecord(r.id, { qty: '0' }))
    }

    const parts = []
    if (dateDraft !== date) parts.push(`日期改为 ${dateDraft}`)
    if (qtyChanged) parts.push(`数量改为 ${newQty}`)
    show(`已修改：${parts.join('，')}`, 'success')
    setDateEdit(null)
  }

  // 删除：{ group, date }
  const [delTarget, setDelTarget] = useState(null)
  const doDelete = () => {
    if (!delTarget) return
    const { group, date } = delTarget
    const list = date ? group.records.filter((r) => r.publishDate === date) : group.records
    const ids = [...new Set(list.map((r) => r.id))]
    ids.forEach((id) => deletePublishRecord(id))
    show(`已删除「${group.name}${group.account ? ` · ${group.account}` : ''}」${date} 的记录`, 'success')
    setDelTarget(null)
    setDateEdit(null)
  }

  return (
    <>
      <div className="pcv-bar">
        <div>
          <div className="pcv-title">视频发布记录</div>
          <div className="pcv-sub">{totalQty} 条已发布 · {activeDays} 天有记录</div>
        </div>
        <div className="pcv-spacer" />
        <input
          className="pcv-input"
          style={{ width: 200 }}
          placeholder="搜索产品名"
          value={keyword}
          onChange={(e) => setKeyword(e.target.value)}
        />
        <button className="pcv-btn" onClick={() => setPublishDialog({ accounts: account ? [account] : undefined })}>记录发布</button>
      </div>

      <div className="pcv-body pcv-body--fill">
        <div className="pcv-accountbar" style={{ padding: '0 0 10px', borderBottom: 'none' }}>
          <button className={account === '' ? 'on' : ''} onClick={() => setAccount('')}>全部账号</button>
          {ACCOUNTS.map((a) => (
            <button key={a} className={account === a ? 'on' : ''} onClick={() => setAccount(a)}>{accountWithPlatform(a, hiddenAccounts)}</button>
          ))}
        </div>

        <div className="ordcal-main">
          <div className="ordcal-cal">
            <div className="ordcal-nav">
              <span className="ordcal-ym">{vy} 年 {vm} 月</span>
              <div className="pcv-spacer" />
              <button className="ordcal-today" onClick={() => { setViewYM(ymOf(today)); setSelDate(today) }}>今天</button>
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
                const cur = byDate.get(d)
                const isSel = d === selDate
                const isToday = d === today
                // 按账号分组，账号顺序固定（刘亦菲 → 晚梨 → 富婆 → 奶油 → 发财）
                const groups = cur ? (() => {
                  const m = new Map()
                  cur.items.forEach((it) => {
                    if (!m.has(it.acc)) m.set(it.acc, [])
                    m.get(it.acc).push(it)
                  })
                  return [...m.entries()].sort((x, y) => {
                    const ix = ACCOUNTS.indexOf(x[0]), iy = ACCOUNTS.indexOf(y[0])
                    return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy)
                  })
                })() : []
                return (
                  <div
                    key={d}
                    className={`ordcal-cell ${isSel ? 'ordcal-cell--sel' : ''} ${!inMonth ? 'ordcal-cell--off' : ''} ${isToday ? 'ordcal-cell--today' : ''}`}
                    onClick={() => setSelDate(d)}
                    onMouseEnter={(e) => showPop(d, e.currentTarget)}
                    onMouseLeave={hidePopSoon}
                  >
                    <span className="ordcal-day">{Number(d.slice(8))}</span>
                    {groups.map(([acc, list]) => {
                      const col = ACCOUNT_COLOR[acc] || {}
                      return (
                        <div key={acc || '∅'} className="ordcal-group">
                          <div className="ordcal-group-acc">
                            <span className="ordcal-dot" style={{ background: col.c || '#c1c7cf' }} />
                            <span className="ordcal-group-name">{accountLabel(acc, hiddenAccounts) || '—'}</span>
                            <span className="ordcal-group-sum">×{list.reduce((s, it) => s + it.qty, 0)}</span>
                          </div>
                          <div className="ordcal-group-items">
                            {list.sort((x, y) => y.qty - x.qty).map((it) => (
                              <div key={`${it.acc}::${it.pname}`} className="ordcal-item" title={`${acc || '未指定'} · ${it.pname} ×${it.qty}`}>
                                <span className="ordcal-item-name">{it.pname}</span>
                                <span className="ordcal-item-qty">×{it.qty}</span>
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

            <div className="ordcal-foot">本月：{monthQty} 条 · {monthDays} 天有记录</div>
          </div>
        </div>
      </div>

      {/* 当天明细浮层 */}
      {hoverPop && byDate.get(hoverPop.date) && createPortal(
        <div
          className="ordcal-pop ordcal-pop--fixed"
          style={{ left: hoverPop.left, top: hoverPop.top, transform: hoverPop.up ? 'translateY(-100%)' : 'none' }}
          onMouseEnter={cancelHide}
          onMouseLeave={hidePopSoon}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="ordcal-pop-head">
            <span className="ordcal-pop-date">
              {Number(hoverPop.date.slice(5, 7))}月{Number(hoverPop.date.slice(8))}日{' '}
              {WEEK[new Date(`${hoverPop.date}T00:00:00`).getDay()]}
            </span>
            <span className="ordcal-pop-meta">
              {recordQty8(byDate.get(hoverPop.date))} 条 · {byDate.get(hoverPop.date).recs.length} 笔
            </span>
          </div>
          <div className="ordcal-pop-list">
            {[...byDate.get(hoverPop.date).items.entries()]
              .map(([k, it]) => it)
              .sort((x, y) => {
                const ix = ACCOUNTS.indexOf(x.acc), iy = ACCOUNTS.indexOf(y.acc)
                return (ix < 0 ? 99 : ix) - (iy < 0 ? 99 : iy) || y.qty - x.qty
              })
              .map((it) => {
                const col = ACCOUNT_COLOR[it.acc] || {}
                const g = { name: it.pname, account: it.acc, records: it.recs }
                return (
                  <div key={`${it.acc}::${it.pname}`} className="ordcal-pop-item">
                    <span className="ordcal-dot" style={{ background: col.c || '#c1c7cf' }} />
                    <span className="ordcal-pop-acc">{accountWithPlatform(it.acc, hiddenAccounts)}</span>
                    <span className="ordcal-pop-name">{it.pname}</span>
                    <span className="ordcal-pop-qty">×{it.qty}</span>
                    <span className="ordcal-pop-act">
                      <button className="ordcal-mini" title="修改日期 / 数量" onClick={() => openDateEdit(g, hoverPop.date)}>✎</button>
                      <button className="ordcal-mini ordcal-mini--danger" title="删除这一条" onClick={() => setDelTarget({ group: g, date: hoverPop.date })}>×</button>
                    </span>
                  </div>
                )
              })}
          </div>
        </div>,
        document.body,
      )}

      {/* 修改发布记录 */}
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
                {dateEdit.group.name}{dateEdit.group.account ? ` · ${accountWithPlatform(dateEdit.group.account, hiddenAccounts)}` : ''}
              </div>

              <div style={{ display: 'flex', gap: 10 }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="pcv-field-label">发布日期</div>
                  <input
                    className="pcv-input"
                    style={{ width: '100%' }}
                    type="date"
                    value={dateDraft}
                    onChange={(e) => setDateDraft(e.target.value)}
                    autoFocus
                    onKeyDown={(e) => { if (e.key === 'Enter') saveDateEdit() }}
                  />
                </div>
                <div style={{ width: 96 }}>
                  <div className="pcv-field-label">发布条数</div>
                  <input
                    className="pcv-input"
                    style={{ width: '100%' }}
                    type="number"
                    min="1"
                    step="1"
                    value={qtyDraft}
                    onChange={(e) => setQtyDraft(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter') saveDateEdit() }}
                  />
                </div>
              </div>

              <div style={{ fontSize: 11, color: '#9aa0a9', marginTop: 8, lineHeight: 1.6 }}>
                同上一天的多条记录会一起改日期；条数记在当天第一条记录上。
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

      <ConfirmModal
        open={!!delTarget}
        onClose={() => setDelTarget(null)}
        onConfirm={doDelete}
        title="删除发布记录"
        message={delTarget ? `确定删除「${delTarget.group.name}${delTarget.group.account ? ` · ${delTarget.group.account}` : ''}」${delTarget.date || ''} 的发布记录吗？此操作不可撤销。` : ''}
      />

      {/* 记录发布：弹窗，不跳页面 */}
      {publishDialog !== undefined && (
        <PublishDialog
          sampleId={publishDialog.sampleId}
          accounts={publishDialog.accounts}
          onClose={() => setPublishDialog(undefined)}
        />
      )}
    </>
  )
}

// 当天合计条数：按「账号×产品」条目累加（避免多账号记录被重复计数）
function recordQty8(cur) {
  if (!cur) return 0
  let s = 0
  cur.items.forEach((it) => { s += it.qty })
  return s
}
