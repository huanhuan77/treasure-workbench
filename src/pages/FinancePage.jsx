import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { useToast } from '../components/Toast'
import { Modal, Field, inputStyle, btnPrimary, btnGhost, ConfirmModal, glassStyle } from '../components/Modal'
import { formatDate } from '../utils/helpers'
import { isAccountsHidden, setAccountsHidden } from '../utils/accountVis'
import { ACCOUNTS } from '../utils/accounts'
// 分类表与 PC 端共用 utils/financeCategories（新增分类只改一处）
import { CATEGORIES } from '../utils/financeCategories'

export function FinancePage() {
  const navigate = useNavigate()
  const { transactions, addTransaction, deleteTransaction, updateTransaction } = useStore()
  const { show } = useToast()
  const [showAdd, setShowAdd] = useState(false)
  const [delId, setDelId] = useState(null)
  const [swipedTxId, setSwipedTxId] = useState(null)
  const [filterCategory, setFilterCategory] = useState('all')
  const [filterAccount, setFilterAccount] = useState('all')
  const [filterType, setFilterType] = useState('all')
  const [filterPending, setFilterPending] = useState(false)
  const [filterMonth, setFilterMonth] = useState('all')  // 默认看全部月份（按月分组列出），想看单月再点上面的月份胶囊
  const [sortBy, setSortBy] = useState('date_desc')
  // 视图：明细列表 / 年度账单（月份 · 月收入 · 月支出 · 月结余）
  const [view, setView] = useState('list')
  const [billYear, setBillYear] = useState(String(new Date().getFullYear()))
  // 隐藏账号（隐私/展示场景），与样品页共用全局开关
  const [hideAccount, setHideAccount] = useState(isAccountsHidden)
  const toggleHideAccount = () => {
    const next = !hideAccount
    setHideAccount(next)
    setAccountsHidden(next)
  }

  // 点击表头箭头切换排序（再次点击同一字段则反序）
  const toggleSort = (field) => {
    setSortBy((prev) => {
      if (!prev.startsWith(field)) return field + '_desc'
      return prev === field + '_desc' ? field + '_asc' : field + '_desc'
    })
  }

  // 账号选项固定列全集（筛选与记流水表单共用），无流水的账号也能选
  const accounts = ACCOUNTS

  // 筛选+排序
  // 提取所有有数据的月份 + 当前年所有 12 个月（方便补录/查看）
  const months = useMemo(() => {
    const set = new Set()
    transactions.forEach((t) => { const m = (t.date || '').slice(0, 7); if (m) set.add(m) })
    const curY = new Date().getFullYear()
    for (let mm = 1; mm <= 12; mm++) set.add(`${curY}-${String(mm).padStart(2,'0')}`)
    return [...set].sort().reverse()
  }, [transactions])

  const filtered = useMemo(() => {
    let result = [...transactions]
    if (filterPending) result = result.filter((t) => t.type === 'income' && t.received === false)
    else if (filterType !== 'all') result = result.filter((t) => t.type === filterType)
    if (filterCategory !== 'all') result = result.filter((t) => t.category === filterCategory)
    if (filterAccount !== 'all') result = result.filter((t) => t.account === filterAccount)
    if (filterMonth !== 'all') result = result.filter((t) => (t.date || '').slice(0, 7) === filterMonth)

    switch (sortBy) {
      case 'date_desc': result.sort((a, b) => b.date.localeCompare(a.date)); break
      case 'date_asc': result.sort((a, b) => a.date.localeCompare(b.date)); break
      case 'amount_desc': result.sort((a, b) => b.amount - a.amount); break
      case 'amount_asc': result.sort((a, b) => a.amount - b.amount); break
    }
    return result
  }, [transactions, filterPending, filterType, filterCategory, filterAccount, filterMonth, sortBy])

  // 按月份分组（全部月份时一个月一段，月初带该月收支小计；选单月时就只有一组）
  const grouped = useMemo(() => {
    const map = new Map()
    filtered.forEach((t) => {
      const k = (t.date || '').slice(0, 7) || 'nodate'
      if (!map.has(k)) map.set(k, [])
      map.get(k).push(t)
    })
    const keys = [...map.keys()].sort((a, b) => {
      if (a === 'nodate') return 1
      if (b === 'nodate') return -1
      return sortBy === 'date_asc' ? a.localeCompare(b) : b.localeCompare(a)
    })
    return keys.map((k) => {
      const rows = map.get(k)
      let income = 0, expense = 0
      rows.forEach((t) => {
        const n = Number(t.amount) || 0
        if (t.type === 'income') income += n
        else expense += n
      })
      return { key: k, rows, income, expense }
    })
  }, [filtered, sortBy])

  // 合计
  const totals = useMemo(() => {
    let income = 0, expense = 0, receivable = 0
    filtered.forEach((t) => {
      const n = Number(t.amount) || 0
      if (t.type === 'income') {
        income += n
        if (t.received === false) receivable += n
      } else expense += n
    })
    return { income, expense, receivable, net: income - expense, count: filtered.length }
  }, [filtered])

  // 年度账单：可选年份 + 12~01 月逐月汇总（不含未填日期的）
  const billYears = useMemo(() => {
    const set = new Set([String(new Date().getFullYear())])
    transactions.forEach((t) => { const y = (t.date || '').slice(0, 4); if (y) set.add(y) })
    return [...set].sort().reverse()
  }, [transactions])

  const bill = useMemo(() => {
    const rows = Array.from({ length: 12 }, (_, i) => ({ m: 12 - i, income: 0, expense: 0 }))
    let income = 0, expense = 0
    const nodateRow = { m: 0, income: 0, expense: 0, net: 0, count: 0 }
    transactions.forEach((t) => {
      const d = t.date || ''
      const n = Number(t.amount) || 0
      const inc = t.type === 'income'
      // 未填日期的也计入：单独列在「未填日期」一行，并算进全年合计
      if (!d) {
        nodateRow.count += 1
        if (inc) { nodateRow.income += n; income += n } else { nodateRow.expense += n; expense += n }
        return
      }
      if (d.slice(0, 4) !== billYear) return
      const mm = parseInt(d.slice(5, 7), 10)
      const row = rows.find((r) => r.m === mm)
      if (!row) return
      if (inc) { row.income += n; income += n } else { row.expense += n; expense += n }
    })
    rows.forEach((r) => { r.net = r.income - r.expense })
    nodateRow.net = nodateRow.income - nodateRow.expense
    return { rows, income, expense, net: income - expense, nodate: nodateRow.count, nodateRow }
  }, [transactions, billYear])

  const fmtMoney = (n) => (Math.abs(n) < 0.005 ? '0' : (Math.round(n * 100) / 100).toFixed(2).replace(/\.00$/, ''))

  return (
    <div className="app-container">
      <header style={{
        padding: 'calc(20px + var(--safe-top)) 20px 8px',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '12px' }}>
          <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--text-main)' }}>收支明细</h1>
          <button onClick={toggleHideAccount} title={hideAccount ? '点击显示账号' : '点击隐藏账号'} style={{
            padding: '5px 12px', borderRadius: '999px', border: '1px solid rgba(99,102,241,0.35)',
            background: hideAccount ? 'rgba(99,102,241,0.12)' : 'rgba(255,255,255,0.5)',
            color: hideAccount ? '#4f46e5' : 'var(--text-sub)', fontSize: '12px', fontWeight: 600, cursor: 'pointer', whiteSpace: 'nowrap',
          }}>
            {hideAccount ? '🙈 显示账号' : '👁 隐藏账号'}
          </button>
        </div>
        <p style={{ margin: '6px 0 0', fontSize: '13px', color: 'var(--text-sub)' }}>
          {view === 'bill' ? `${billYear} 年 · 每月收支一览` : `共 ${totals.count} 笔记录`}
        </p>
        <div style={{ display: 'inline-flex', marginTop: '10px', padding: '3px', borderRadius: '999px', background: 'rgba(244,114,182,0.12)' }}>
          {[['list', '明细'], ['bill', '账单']].map(([k, label]) => (
            <button key={k} onClick={() => setView(k)} style={{
              border: 'none', cursor: 'pointer', padding: '6px 18px', borderRadius: '999px',
              fontSize: '13px', fontWeight: 700,
              background: view === k ? 'linear-gradient(135deg, #f472b6, #ec4899)' : 'transparent',
              color: view === k ? '#fff' : '#b8517f',
              boxShadow: view === k ? '0 3px 10px rgba(236,72,153,0.28)' : 'none',
            }}>{label}</button>
          ))}
        </div>
      </header>

      {view === 'bill' ? (
        <div style={{ padding: '4px 12px 110px' }}>
          {/* 年份 + 年度合计条（参考鲨鱼记账：收入 · 支出） */}
          <div style={{
            background: 'linear-gradient(135deg, #ffd9e8 0%, #ffc0da 100%)',
            borderRadius: '16px', padding: '12px 14px 14px',
            boxShadow: '0 6px 18px rgba(236,72,153,0.16)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ position: 'relative', display: 'inline-flex', alignItems: 'center' }}>
                <select value={billYear} onChange={(e) => setBillYear(e.target.value)} style={{
                  appearance: 'none', WebkitAppearance: 'none', border: 'none', background: 'transparent',
                  fontSize: '17px', fontWeight: 800, color: '#7a2d52', padding: '2px 20px 2px 0', cursor: 'pointer',
                }}>
                  {billYears.map((y) => <option key={y} value={y}>{y}年</option>)}
                </select>
                <span style={{ position: 'absolute', right: '2px', pointerEvents: 'none', color: '#7a2d52', fontSize: '11px' }}>▾</span>
              </div>
              {bill.nodate > 0 && (
                <span style={{ fontSize: '11px', color: '#a05a7c' }}>含未填日期 {bill.nodate} 笔</span>
              )}
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-around', marginTop: '10px' }}>
              <div style={{ textAlign: 'center' }}>
                <span style={{ fontSize: '12px', color: '#9c4a70', fontWeight: 600 }}>收入 </span>
                <span style={{ fontSize: '20px', fontWeight: 800, color: '#7a2d52', fontVariantNumeric: 'tabular-nums' }}>{fmtMoney(bill.income)}</span>
              </div>
              <div style={{ textAlign: 'center' }}>
                <span style={{ fontSize: '12px', color: '#9c4a70', fontWeight: 600 }}>支出 </span>
                <span style={{ fontSize: '20px', fontWeight: 800, color: '#7a2d52', fontVariantNumeric: 'tabular-nums' }}>{fmtMoney(bill.expense)}</span>
              </div>
            </div>
          </div>

          {/* 月度账单表：月份 · 月收入 · 月支出 · 月结余 */}
          <div style={{
            marginTop: '12px', background: '#fff', borderRadius: '14px', overflow: 'hidden',
            border: '1px solid rgba(244,114,182,0.12)',
          }}>
            <div style={{
              display: 'grid', gridTemplateColumns: '1fr 1.2fr 1.2fr 1.3fr',
              padding: '10px 12px', fontSize: '12px', color: 'var(--text-sub)', fontWeight: 600,
              borderBottom: '1px solid rgba(15,23,42,0.06)',
            }}>
              <span>月份</span>
              <span style={{ textAlign: 'right' }}>月收入</span>
              <span style={{ textAlign: 'right' }}>月支出</span>
              <span style={{ textAlign: 'right' }}>月结余</span>
            </div>
            {bill.rows.map((r) => {
              const active = filterMonth === `${billYear}-${String(r.m).padStart(2, '0')}`
              return (
                <button key={r.m} onClick={() => { setFilterMonth(`${billYear}-${String(r.m).padStart(2, '0')}`); setView('list') }} style={{
                  width: '100%', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                  display: 'grid', gridTemplateColumns: '1fr 1.2fr 1.2fr 1.3fr', alignItems: 'center',
                  padding: '15px 12px', background: active ? '#fdf1f6' : '#fff',
                  borderTop: r.m === 12 ? 'none' : '1px solid rgba(15,23,42,0.055)',
                  fontVariantNumeric: 'tabular-nums',
                }}>
                  <span style={{ fontSize: '15.5px', fontWeight: 700, color: 'var(--text-main)' }}>{String(r.m).padStart(2, '0')}月</span>
                  <span style={{ textAlign: 'right', fontSize: '15px', fontWeight: 600, color: r.income ? 'var(--text-main)' : '#c0b4bb' }}>{fmtMoney(r.income)}</span>
                  <span style={{ textAlign: 'right', fontSize: '15px', fontWeight: 600, color: r.expense ? 'var(--text-main)' : '#c0b4bb' }}>{fmtMoney(r.expense)}</span>
                  <span style={{ textAlign: 'right', fontSize: '15px', fontWeight: 700, color: r.net < 0 ? 'var(--text-main)' : r.net > 0 ? '#e0568a' : '#c0b4bb' }}>{r.net < 0 ? `-${fmtMoney(Math.abs(r.net))}` : fmtMoney(r.net)}</span>
                </button>
              )
            })}
            {bill.nodate > 0 && (() => {
              const r = bill.nodateRow
              return (
                <button onClick={() => { setFilterMonth('all'); setView('list') }} style={{
                  width: '100%', border: 'none', cursor: 'pointer', textAlign: 'left', fontFamily: 'inherit',
                  display: 'grid', gridTemplateColumns: '1fr 1.2fr 1.2fr 1.3fr', alignItems: 'center',
                  padding: '15px 12px', background: '#fff9fc',
                  borderTop: '1px dashed rgba(236,72,153,0.25)',
                  fontVariantNumeric: 'tabular-nums',
                }}>
                  <span><span style={{ display: 'block', fontSize: '14px', fontWeight: 700, color: 'var(--text-main)', whiteSpace: 'nowrap' }}>未填日期</span><span style={{ display: 'block', fontSize: '10.5px', fontWeight: 500, color: 'var(--text-sub)', marginTop: '1px' }}>{r.count} 笔</span></span>
                  <span style={{ textAlign: 'right', fontSize: '15px', fontWeight: 600, color: r.income ? 'var(--text-main)' : '#c0b4bb' }}>{fmtMoney(r.income)}</span>
                  <span style={{ textAlign: 'right', fontSize: '15px', fontWeight: 600, color: r.expense ? 'var(--text-main)' : '#c0b4bb' }}>{fmtMoney(r.expense)}</span>
                  <span style={{ textAlign: 'right', fontSize: '15px', fontWeight: 700, color: r.net < 0 ? 'var(--text-main)' : r.net > 0 ? '#e0568a' : '#c0b4bb' }}>{r.net < 0 ? `-${fmtMoney(Math.abs(r.net))}` : fmtMoney(r.net)}</span>
                </button>
              )
            })()}
          </div>
          <p style={{ margin: '10px 4px 0', fontSize: '11.5px', color: 'var(--text-sub)', textAlign: 'center' }}>点任意月份查看当月明细</p>
        </div>
      ) : (
        <>
      {/* 合计卡片 — 毛玻璃 */}
      <div style={{ padding: '4px 8px 16px' }}>
        <div style={{
          ...glassStyle,
          padding: '18px 8px',
          display: 'grid',
          gridTemplateColumns: '1fr 1fr 1fr',
          gap: '12px',
          textAlign: 'center',
        }}>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--text-sub)', fontWeight: 500 }}>收入合计</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#e11d48', marginTop: '4px', whiteSpace: 'nowrap' }}>
              +¥{totals.income.toFixed(2)}
            </div>
            {totals.receivable > 0 ? (
              <div style={{ fontSize: '11px', color: '#f59e0b', fontWeight: 600, marginTop: '4px', whiteSpace: 'nowrap' }}>
                其中待收款 ¥{totals.receivable.toFixed(2)}
              </div>
            ) : (
              <div style={{ fontSize: '11px', color: 'var(--text-sub)', opacity: 0.55, fontWeight: 500, marginTop: '4px', whiteSpace: 'nowrap' }}>
                待收款 ¥0.00
              </div>
            )}
          </div>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--text-sub)', fontWeight: 500 }}>支出合计</div>
            <div style={{ fontSize: '18px', fontWeight: 700, color: '#059669', marginTop: '4px', whiteSpace: 'nowrap' }}>
              -¥{totals.expense.toFixed(2)}
            </div>
          </div>
          <div>
            <div style={{ fontSize: '11px', color: 'var(--text-sub)', fontWeight: 500 }}>净收支</div>
            <div style={{
              fontSize: '18px', fontWeight: 700, marginTop: '4px', whiteSpace: 'nowrap',
              color: totals.net >= 0 ? '#e11d48' : '#059669',
            }}>
              {totals.net >= 0 ? '+' : ''}¥{totals.net.toFixed(2)}
            </div>
          </div>
        </div>
      </div>

      {/* 筛选区 */}
      <div style={{ padding: '0 8px 12px' }}>
        {/* 分类筛选 */}
        <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', marginBottom: '8px' }}>
          <FilterChip active={filterCategory === 'all'} onClick={() => setFilterCategory('all')}>全部</FilterChip>
          {Object.entries(CATEGORIES)
            .filter(([_, cat]) => filterType === 'all' || cat.type === filterType)
            .map(([key, cat]) => (
            <FilterChip
              key={key}
              active={filterCategory === key}
              onClick={() => setFilterCategory(key)}
            >{cat.label}</FilterChip>
          ))}
        </div>

        {/* 收/支 筛选 */}
        <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', marginBottom: '8px' }}>
          <FilterChip active={!filterPending && filterType === 'all'} onClick={() => { setFilterPending(false); setFilterType('all') }}>全部</FilterChip>
          <FilterChip active={!filterPending && filterType === 'income'} onClick={() => { setFilterPending(false); setFilterType('income') }}>收入</FilterChip>
          <FilterChip active={!filterPending && filterType === 'expense'} onClick={() => { setFilterPending(false); setFilterType('expense') }}>支出</FilterChip>
          <FilterChip active={filterPending} onClick={() => { setFilterPending(p => !p); setFilterType('all'); setFilterCategory('all') }}>⏳ 待收款</FilterChip>
        </div>

        {/* 月份胶囊：全部月份 + 各个月，直接点就能切（原来藏在弹窗里要翻年找） */}
        <div style={{ display: 'flex', gap: '6px', overflowX: 'auto', marginBottom: '8px' }}>
          <FilterChip active={filterMonth === 'all'} onClick={() => setFilterMonth('all')}>全部月份</FilterChip>
          {months.map((m) => {
            const [yy, mm] = m.split('-')
            const label = yy === String(new Date().getFullYear()) ? `${parseInt(mm)}月` : `${yy.slice(2)}年${parseInt(mm)}月`
            return (
              <FilterChip key={m} active={filterMonth === m} onClick={() => setFilterMonth(m)}>{label}</FilterChip>
            )
          })}
        </div>

        {/* 账号 + 排序 同行对齐 */}
        <div style={{ display: 'flex', gap: '6px', marginBottom: '8px', alignItems: 'stretch', overflowX: 'auto' }}>
          {!hideAccount && accounts.length > 0 && (
            <select value={filterAccount} onChange={(e) => setFilterAccount(e.target.value)}
              style={{ ...inputStyle, flex:'1 1 0', minWidth: '80px', padding:'8px 8px', fontSize:'13px', background:'rgba(255,255,255,0.6)' }}>
              <option value="all">全部账号</option>
              {accounts.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          )}
          <SortButton label="日期" field="date" sortBy={sortBy} onClick={toggleSort} />
          <SortButton label="金额" field="amount" sortBy={sortBy} onClick={toggleSort} />
        </div>
      </div>

      {/* 列表 */}
      <div style={{ padding: '0 8px 16px' }}>
        {filtered.length === 0 ? (
          <div style={{ ...glassStyle, textAlign: 'center', padding: '40px', color: 'var(--text-sub)' }}>
            <div style={{ fontSize: '40px', marginBottom: '8px' }}>💰</div>
            <p style={{ fontSize: '14px', margin: 0 }}>暂无收支记录</p>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
            {grouped.map((g) => {
              const [gy, gm] = g.key.split('-')
              const mTitle = g.key === 'nodate' ? '未填日期' : `${gy}年${parseInt(gm)}月`
              return (
                <div key={g.key}>
                  {/* 月份段头：月份 + 该月笔数 + 收支小计 */}
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap',
                    padding: '0 4px 6px',
                  }}>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--text-main)' }}>{mTitle}</span>
                    <span style={{ fontSize: '11px', color: 'var(--text-sub)' }}>{g.rows.length} 笔</span>
                    <div style={{ flex: 1 }} />
                    <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#e11d48' }}>+¥{g.income.toFixed(2)}</span>
                    <span style={{ fontSize: '11.5px', fontWeight: 600, color: '#059669' }}>-¥{g.expense.toFixed(2)}</span>
                  </div>

                  {/* 该月的明细：一张卡里一行一笔，行间细线分隔（列表形态，不再一条一张卡） */}
                  <div style={{
                    borderRadius: '12px', overflow: 'hidden',
                    background: '#ffffff', border: '1px solid rgba(244,114,182,0.10)',
                    backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
                  }}>
                    {g.rows.map((t, idx) => {
                      const cat = CATEGORIES[t.category] || { label: t.category, color: 'var(--text-sub)', bg: 'rgba(255,255,255,0.5)', type: t.type }
                      const isSwiped = swipedTxId === t.id
                      return (
                        <div key={t.id} style={{ position: 'relative', overflow: 'hidden', borderTop: idx === 0 ? 'none' : '1px solid rgba(15,23,42,0.06)' }}>
                          {/* 左滑操作按钮 */}
                          <div style={{ position: 'absolute', right: 0, top: 0, bottom: 0, display: 'flex', alignItems: 'center', gap: '4px', paddingRight: '6px' }}>
                            <button onClick={() => { setSwipedTxId(null); navigate(`/finance/edit/${t.id}`) }} style={{ width: '66px', height: '72%', border: 'none', background: '#6366f1', color: '#fff', fontSize: '13px', fontWeight: 600, cursor: 'pointer', borderRadius: '9px' }}>编辑</button>
                            <button onClick={() => { setSwipedTxId(null); setDelId(t.id) }} style={{ width: '66px', height: '72%', border: 'none', background: '#ef4444', color: '#fff', fontSize: '13px', fontWeight: 600, cursor: 'pointer', borderRadius: '9px' }}>删除</button>
                          </div>
                          <div
                            onTouchStart={(e) => { const ct = e.touches[0]; e.currentTarget.dataset.swipeStart = `${ct.clientX},${ct.clientY}`; e.currentTarget.dataset.swiping = 'false' }}
                            onTouchMove={(e) => { const ct = e.touches[0]; const start = (e.currentTarget.dataset.swipeStart || '').split(',').map(Number); if (!start[0]) return; const dx = ct.clientX - start[0]; const dy = ct.clientY - start[1]; if (Math.abs(dx) > 15 && Math.abs(dx) > Math.abs(dy) * 1.5) e.currentTarget.dataset.swiping = 'true' }}
                            onTouchEnd={(e) => { if (e.currentTarget.dataset.swiping === 'true') { setSwipedTxId(prev => prev === t.id ? null : t.id) } }}
                            style={{
                              padding: '10px 10px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px',
                              background: '#ffffff',
                              transition: 'transform 0.2s ease', transform: isSwiped ? 'translateX(-140px)' : 'translateX(0)',
                              position: 'relative', zIndex: 1,
                            }}
                          >
                            {/* 左：分类 + 账号 + 备注 一行，日期跟在下面一行 */}
                            <div style={{ flex: 1, minWidth: 0 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
                                <span style={{
                                  fontSize: '10.5px', padding: '1px 7px', borderRadius: '7px',
                                  background: cat.bg, color: cat.color, fontWeight: 600, lineHeight: '17px',
                                }}>{cat.label}</span>
                                {t.account && (
                                  <span style={{ fontSize: '11px', color: 'var(--text-sub)' }}>@{hideAccount ? '***' : t.account}</span>
                                )}
                                <span style={{ fontSize: '11px', color: 'var(--text-sub)' }}>{formatDate(t.date)}</span>
                              </div>
                              {t.remark && (
                                <div style={{
                                  fontSize: '12.5px', color: 'var(--text-main)', marginTop: '3px',
                                  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                                }}>{t.remark}</div>
                              )}
                            </div>
                            {/* 右：金额 + 收款状态 */}
                            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: '3px', flexShrink: 0 }}>
                              <span style={{
                                fontSize: '15px', fontWeight: 700,
                                color: t.type === 'income' ? '#e11d48' : '#059669',
                                fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap',
                              }}>
                                {t.type === 'income' ? '+' : '-'}¥{(Number(t.amount) || 0).toFixed(2)}
                              </span>
                              {t.type === 'income' && (
                                <button
                                  onClick={() => { setSwipedTxId(null); const next = t.received === false; updateTransaction(t.id, { received: next }); show(next ? '已标记待收款' : '已收款', 'success') }}
                                  style={{
                                    display: 'inline-flex', alignItems: 'center', gap: '3px',
                                    padding: '1px 7px', borderRadius: '999px', border: 'none', cursor: 'pointer',
                                    fontSize: '10px', fontWeight: 600, lineHeight: '15px',
                                    background: t.received === false ? 'rgba(245,158,11,0.16)' : 'rgba(16,185,129,0.16)',
                                    color: t.received === false ? '#b45309' : '#059669',
                                  }}
                                >
                                  <span style={{ width: '5px', height: '5px', borderRadius: '50%', background: 'currentColor' }} />
                                  {t.received === false ? '待收款' : '已收款'}
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>

        </>
      )}

      {/* 添加按钮 — 毛玻璃悬浮 */}
      <button
        onClick={() => navigate('/finance/new')}
        style={{
          position: 'fixed',
          bottom: 'calc(92px + var(--safe-bottom))',
          right: '20px',
          width: '56px',
          height: '56px',
          borderRadius: '50%',
          background: 'linear-gradient(135deg, #34d399 0%, #10b981 100%)',
          color: '#fff',
          fontSize: '30px',
          fontWeight: 300,
          lineHeight: 1,
          boxShadow: '0 8px 24px rgba(52, 211, 153, 0.4)',
          zIndex: 50,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          animation: 'float 3s ease-in-out infinite',
        }}
      >+</button>

      {showAdd && (
        <TransactionForm
          accounts={accounts}
          onClose={() => setShowAdd(false)}
          onSave={(data) => { addTransaction(data); setShowAdd(false); show('已添加', 'success') }}
        />
      )}

      <ConfirmModal
        open={!!delId}
        onClose={() => setDelId(null)}
        onConfirm={() => { deleteTransaction(delId); show('已删除', 'success') }}
        title="删除记录"
        message="确定删除这条收支记录吗？"
        confirmText="删除"
        danger
      />

    </div>
  )
}

function FilterChip({ active, onClick, children }) {
  return (
    <button
      onClick={onClick}
      style={{
        padding: '7px 14px',
        borderRadius: '20px',
        fontSize: '13px',
        fontWeight: 600,
        whiteSpace: 'nowrap',
        background: active ? 'linear-gradient(135deg, #f472b6, #ec4899)' : 'rgba(255, 255, 255, 0.55)',
        backdropFilter: active ? 'none' : 'blur(12px)',
        WebkitBackdropFilter: active ? 'none' : 'blur(12px)',
        color: active ? '#fff' : 'var(--text-sub)',
        border: active ? 'none' : '1px solid rgba(255, 255, 255, 0.6)',
        boxShadow: active ? '0 4px 12px rgba(244, 114, 182, 0.3)' : 'none',
      }}
    >{children}</button>
  )
}

function SortButton({ label, field, sortBy, onClick }) {
  const active = sortBy.startsWith(field)
  const arrow = active ? (sortBy === field + '_desc' ? '↓' : '↑') : ''
  return (
    <button
      onClick={() => onClick(field)}
      style={{
        flex: 1,
        padding: '8px 10px',
        fontSize: '13px',
        fontWeight: 600,
        borderRadius: '10px',
        background: active ? 'linear-gradient(135deg, #a78bfa, #8b5cf6)' : 'rgba(255, 255, 255, 0.55)',
        color: active ? '#fff' : 'var(--text-sub)',
        border: active ? 'none' : '1px solid rgba(255, 255, 255, 0.6)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: '4px',
        backdropFilter: 'blur(12px)',
        WebkitBackdropFilter: 'blur(12px)',
        boxShadow: active ? '0 4px 12px rgba(139, 92, 246, 0.3)' : 'none',
      }}
    >{label} <span style={{ fontSize: '14px', lineHeight: 1 }}>{arrow}</span></button>
  )
}

function TransactionForm({ accounts = [], onClose, onSave }) {
  const [form, setForm] = useState({
    type: 'income',
    category: 'sample',
    account: '',
    amount: '',
    date: new Date().toISOString().slice(0, 10),
    remark: '',
  })

  const incomeCats = Object.entries(CATEGORIES).filter(([_, c]) => c.type === 'income')
  const expenseCats = Object.entries(CATEGORIES).filter(([_, c]) => c.type === 'expense')
  const currentCats = form.type === 'income' ? incomeCats : expenseCats

  const handleTypeChange = (type) => {
    const cats = type === 'income' ? incomeCats : expenseCats
    setForm({ ...form, type, category: cats[0][0] })
  }

  const handleSave = () => {
    if (!form.amount || Number(form.amount) <= 0) return
    onSave(form)
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="添加收支"
      inline
      footer={
        <div style={{ display: 'flex', gap: '10px' }}>
          <button style={btnGhost} onClick={onClose}>取消</button>
          <button style={{ ...btnPrimary, flex: 1 }} onClick={handleSave}>保存</button>
        </div>
      }
    >
      <Field label="类型">
        <div style={{ display: 'flex', gap: '8px' }}>
          <button
            onClick={() => handleTypeChange('income')}
            style={{
              flex: 1, padding: '11px', borderRadius: '10px', fontSize: '14px', fontWeight: 600,
              background: form.type === 'income' ? 'linear-gradient(135deg, #34d399, #10b981)' : 'rgba(255, 255, 255, 0.5)',
              color: form.type === 'income' ? '#fff' : 'var(--text-sub)',
              border: form.type === 'income' ? 'none' : '1px solid rgba(255, 255, 255, 0.6)',
              boxShadow: form.type === 'income' ? '0 4px 12px rgba(52, 211, 153, 0.3)' : 'none',
            }}
          >💰 收入</button>
          <button
            onClick={() => handleTypeChange('expense')}
            style={{
              flex: 1, padding: '11px', borderRadius: '10px', fontSize: '14px', fontWeight: 600,
              background: form.type === 'expense' ? 'linear-gradient(135deg, #fb7185, #f43f5e)' : 'rgba(255, 255, 255, 0.5)',
              color: form.type === 'expense' ? '#fff' : 'var(--text-sub)',
              border: form.type === 'expense' ? 'none' : '1px solid rgba(255, 255, 255, 0.6)',
              boxShadow: form.type === 'expense' ? '0 4px 12px rgba(251, 113, 133, 0.3)' : 'none',
            }}
          >💸 支出</button>
        </div>
      </Field>

      <Field label="分类">
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
          {currentCats.map(([key, cat]) => (
            <button
              key={key}
              onClick={() => setForm({ ...form, category: key })}
              style={{
                padding: '7px 14px',
                borderRadius: '10px',
                fontSize: '13px',
                fontWeight: 600,
                background: form.category === key ? cat.bg : 'rgba(255, 255, 255, 0.5)',
                color: form.category === key ? cat.color : 'var(--text-sub)',
                border: form.category === key ? `1px solid ${cat.color}33` : '1px solid rgba(255, 255, 255, 0.6)',
              }}
            >{cat.label}</button>
          ))}
        </div>
      </Field>

      <Field label="账号">
        <div style={{ position: 'relative' }}>
          <select value={form.account} onChange={(e) => setForm({ ...form, account: e.target.value })}
            style={{ ...inputStyle, appearance: 'none', WebkitAppearance: 'none', paddingRight: '36px', color: form.account ? 'var(--text-main)' : 'var(--text-sub)' }}>
            <option value="">请选择账号</option>
            {accounts.map((a) => (<option key={a} value={a}>{a}</option>))}
          </select>
          <span style={{ position: 'absolute', right: '14px', top: '50%', transform: 'translateY(-50%)', pointerEvents: 'none', color: 'var(--text-sub)', fontSize: '12px' }}>▾</span>
        </div>
      </Field>

      <Field label="金额" required>
        <input type="number" style={inputStyle} placeholder="0.00" value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} autoFocus />
      </Field>

      <Field label="日期">
        <input type="date" style={inputStyle} value={form.date} onChange={(e) => setForm({ ...form, date: e.target.value })} />
      </Field>

      <Field label="备注（选填）">
        <textarea style={{ ...inputStyle, minHeight: '60px', resize: 'vertical' }} placeholder="备注" value={form.remark} onChange={(e) => { const v=e.target.value; setForm({...form, remark:v, category:v.includes("海淘提现")?"haitao":form.category}) }} />
      </Field>
    </Modal>
  )
}
