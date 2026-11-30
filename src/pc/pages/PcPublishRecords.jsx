import { useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useStore } from '../../store'
import { useToast } from '../../components/Toast'
import { ConfirmModal } from '../../components/Modal'
import { ACCOUNTS, ACCOUNT_COLOR, getAccounts, accountWithPlatform, accountLabel, mapAccount } from '../../utils/accounts'
import { recordQty, todayStr } from '../../utils/helpers'
import { PublishDialog } from '../components/PublishDialog'
import { PublishListView } from '../components/PublishListView'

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
  // 视图模式：列表（默认，按产品×账号看合计，带时间区间）/ 日历（按天看）
  // 用户要求：进页面默认落在「列表 + 今天」，先看今天发了什么、每个品共多少条
  const [view, setView] = useState('list')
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
  // 搜索时的产品名（精确展示「这个品一共多少条」用）
  const hitNames = useMemo(
    () => [...new Set(filtered.map((r) => (sampleMap[r.sampleId] ? sampleMap[r.sampleId].name : '')).filter(Boolean))],
    [filtered, sampleMap],
  )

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

  // 修改单条发布记录：日期 + 条数
  const [dateEdit, setDateEdit] = useState(null) // { group, date }
  const [dateDraft, setDateDraft] = useState('')
  const [qtyDraft, setQtyDraft] = useState('')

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
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div className="pcv-title">视频发布记录</div>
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
          <div className="pcv-sub">
            {keyword.trim() ? (
              <>
                {hitNames.length === 1 ? hitNames[0] : `“${keyword.trim()}”`}：共 <b style={{ color: '#b8517f' }}>{totalQty}</b> 条 · {activeDays} 天有记录
                {account ? ` · 只看 ${accountWithPlatform(account, hiddenAccounts)}` : ''}
              </>
            ) : (
              <>
                {totalQty} 条已发布 · {activeDays} 天有记录
                {account ? ` · 只看 ${accountWithPlatform(account, hiddenAccounts)}` : ''}
              </>
            )}
          </div>
        </div>
        <div className="pcv-spacer" />
        <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
          <input
            className="pcv-input"
            style={{ width: 240, paddingRight: keyword ? 26 : undefined }}
            placeholder="搜索产品名（看单品合计）"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
          />
          {keyword && (
            <button
              onClick={() => setKeyword('')}
              title="清空"
              style={{
                position: 'absolute', right: 6, width: 18, height: 18, border: 'none', borderRadius: 9,
                background: 'rgba(0,0,0,0.06)', color: '#6b7280', fontSize: 12, lineHeight: '18px',
                cursor: 'pointer', padding: 0,
              }}
            >×</button>
          )}
        </div>
        <button className="pcv-btn" onClick={() => setPublishDialog({ accounts: account ? [account] : undefined })}>记录发布</button>
      </div>

      <div className="pcv-body pcv-body--fill">
        <div className="pcv-accountbar" style={{ padding: '0 0 10px', borderBottom: 'none' }}>
          <button className={account === '' ? 'on' : ''} onClick={() => setAccount('')}>全部账号</button>
          {ACCOUNTS.map((a) => (
            <button key={a} className={account === a ? 'on' : ''} onClick={() => setAccount(a)}>{accountWithPlatform(a, hiddenAccounts)}</button>
          ))}
        </div>

        {view === 'list' ? (
          <PublishListView keyword={keyword} account={account} />
        ) : (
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
                              <div
                                key={`${it.acc}::${it.pname}`}
                                className="ordcal-item ordcal-item--link"
                                title={`${acc || '未指定'} · ${it.pname} ×${it.qty}（点击修改 / 删除）`}
                                onClick={(e) => { e.stopPropagation(); openDateEdit({ name: it.pname, account: it.acc, records: it.recs }, d) }}
                              >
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
        )}
      </div>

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
