import { useCallback, useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useStore } from '../../store'
import { useToast } from '../../components/Toast'
import { DueTag } from '../../components/DueTag'
import { selectAllReminders, REMINDER_TABS, daysUntilDeadline } from '../../utils/reminders'

import { daysSincePublishByAccount, reminderAccounts, hotPendingAccounts, isOverdue, hotReminderDays, accountDue, sampleDays } from '../../utils/publish'
import { getAccounts, ACCOUNTS, ACCOUNT_COLOR, accountWithPlatform, mapAccount, cleanAccountOption, isLegacyAccount } from '../../utils/accounts'
import { todayStr } from '../../utils/helpers'
import { SAMPLE_STATUS, getTopStatus, getAutoAbandonedAccounts, isArchivedSample, getExecStatus } from '../../utils/sampleStatus'
import { SampleDialog } from '../components/SampleDialog'
import { AdQueueCard } from '../components/AdQueueCard'
import { PublishPlanCard } from '../components/PublishPlanCard'
import QtyDetailModal from '../components/QtyDetailModal'
import PlanBadge from '../../components/PlanBadge'
import { PLATFORMS as GOAL_PLATFORMS, loadGoals, saveGoals, dayStats as goalDayStats, monthSummary as goalMonthSummary, todayStr as goalToday } from '../../utils/dailyGoal'

// 顶部问候（按时段）
function greeting() {
  const h = new Date().getHours()
  if (h < 6) return '夜深了'
  if (h < 12) return '早安'
  if (h < 18) return '下午好'
  return '晚上好'
}

// 账号排序权重：跟随全局账号表，未登记的排最后
const accRank = (a) => {
  const i = ACCOUNTS.indexOf(a)
  return i === -1 ? 999 : i
}

// PC 版统一「浅底 + 中调文字」的小标签，整页只在三档语义上着色，
// 不再到处铺实底彩色块（用户要求：整体浅色系、少颜色、不要太深）。
// 例外：danger（已逾期）按用户要求改成大红色实底 —— 逾期是唯一需要「一眼alert」的状态。
const TONE = {
  neutral: { background: '#f3f4f6', color: '#6b7280' },
  good: { background: '#eef4ef', color: '#5f8a74' },
  warn: { background: '#faf1e3', color: '#a97c46' },
  danger: { background: '#e02020', color: '#fff' },
}

// 样品状态 → 色调：只有「已发布」算好状态用淡绿，其余统一中性灰。
// 状态名本身仍写在标签里，语义不丢，只是不再一状态一颜色。
function statusTone(status) {
  return status === 'published' ? TONE.good : TONE.neutral
}

// 「每个账号多少天没发」的小胶囊：左半段用账号主题色底，右半段浅琥珀底放天数。
// 两块底色不同 → 一眼分得清「哪个账号 / 多少天」，也不会像同色 chip 那样糊成一片
// （用户先后反馈「颜色重叠了」「加背景色区分」）。
function AccountDays({ sample, list, hidden }) {
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', fontSize: 11 }}>
      {list.map((x) => {
        const days = daysSincePublishByAccount(sample, x)
        const th = sampleDays(sample, x)
        // 超过阈值（该提醒了）的天数用红色，其余用灰 —— 用户要求「过期天数改为红色」
        const due = days === Infinity || days >= th
        const col = ACCOUNT_COLOR[x] || { c: '#8a8f98', bg: 'rgba(148,163,184,0.16)' }
        const label = accountWithPlatform(x, hidden)
        return (
          <span
            key={x}
            title={`${label}：${days === Infinity ? '从未发布' : `${days} 天没发`}（阈值 ${th} 天）`}
            style={{
              display: 'inline-flex', alignItems: 'center', whiteSpace: 'nowrap',
              borderRadius: 6, overflow: 'hidden', lineHeight: '16px',
            }}
          >
            <span style={{ background: col.bg, color: col.c, fontWeight: 600, padding: '0 5px' }}>{label}</span>
            <span
              style={{
                padding: '0 5px', fontWeight: 700,
                background: due ? 'rgba(225,29,72,0.10)' : 'rgba(148,163,184,0.16)',
                color: due ? '#e11d48' : '#64748b',
              }}
            >
              {days === Infinity ? '从未发布' : `已${days}天`}
            </span>
          </span>
        )
      })}
    </span>
  )
}

// PC 版总览。
// 业务口径全部复用 utils/reminders 与 utils/publish 的选择器 ——
// 这里只重写「怎么摆」，不重新定义「哪些算要提醒」，避免两套 UI 口径漂移。
export function PcDashboard() {
  const navigate = useNavigate()
  // 今日目标：与「目标进度」页同一份 daily_goal_v1，这里只读展示，点卡片去 /pc/goal 勾
  const [goals, setGoals] = useState(() => loadGoals())
  useEffect(() => {
    const refresh = () => setGoals(loadGoals())
    refresh()
    window.addEventListener('storage', refresh)
    window.addEventListener('twb-sync-poke', refresh)
    const onVis = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('storage', refresh)
      window.removeEventListener('twb-sync-poke', refresh)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [])
  const [searchParams, setSearchParams] = useSearchParams()
  const { show } = useToast()
  const { samples, todos, orders, publishPlans, hiddenAccounts, setHiddenAccounts, updateTodo, updateSample } = useStore()
  const [tab, setTab] = useState('hot')   // 默认「高频出单」（与手机端一致）
  const [lowLt5, setLowLt5] = useState(false)  // 发布不足10 tab：只看已发<5条
  const [account, setAccount] = useState('')
  // 提醒中心表格的产品名搜索（用户要求「加个搜索条件」）
  const [kw, setKw] = useState('')
  // 「为什么没提醒」诊断弹窗
  const [whyOpen, setWhyOpen] = useState(false)
  // 「建议放弃 / 自动放弃」弹窗：总览不铺大卡，顶部入口带数字，点开再看明细
  const [abOpen, setAbOpen] = useState(false)
  // 「隐藏账号」是否处于全站打码状态（全部账号都打码了才算开启）
  const allHidden = ACCOUNTS.length > 0 && ACCOUNTS.every((a) => (hiddenAccounts || []).includes(a))
  // 「打开样品」走弹窗（用户要求 PC 端不跳页面）：undefined=关闭、对象=编辑
  const [sampleDialog, setSampleDialog] = useState(undefined)
  // 「补记发布」入口已按用户要求去掉（总览不再用 PublishDialog，记录发布走「视频发布记录」页）

  const all = useMemo(() => selectAllReminders(samples, orders), [samples, orders])

  // ── 建议放弃 / 自动放弃（与手机总览同一口径）──────────────────────
  // 点过「保留」后不再弹，直到该账号又发满 5 条；记录在 localStorage
  const [keptSuggest, setKeptSuggest] = useState(() => {
    try { return JSON.parse(localStorage.getItem('dash_suggest_kept') || '{}') } catch { return {} }
  })
  const keepSuggest = (sampleId, account, pubCount) => {
    setKeptSuggest((prev) => {
      const next = { ...prev, [`${sampleId}_${account}`]: pubCount }
      try { localStorage.setItem('dash_suggest_kept', JSON.stringify(next)) } catch {}
      return next
    })
  }

  // 建议放弃：从没出单发满 5 条，问用户要不要放弃；排除已归档样品与账号级已放弃
  const suggested = useMemo(() => (samples || [])
    .map((s) => {
      if (isArchivedSample(s)) return { s, accs: [] }
      const accs = Object.keys(s.suggestAbandonedByAccount || {})
        .map((a) => ({ raw: a, norm: mapAccount(a) }))
        .filter((x) => x.norm && !isLegacyAccount(x.norm) && s.suggestAbandonedByAccount[x.raw])
        .filter((x) => getExecStatus(s, x.norm) !== 'abandoned')
        .filter((x) => {
          const keptAt = keptSuggest[`${s.id}_${x.norm}`]
          if (keptAt == null) return true
          const pub = Number(s.countsByAccount?.[x.norm]?.publishCount) || 0
          return pub - Number(keptAt) >= 5
        })
        .map((x) => x.norm)
      return { s, accs }
    })
    .filter((x) => x.accs.length > 0), [samples, keptSuggest])

  // 自动放弃：发布满 10 条仍 0 出单、已被系统按账号自动置为「放弃」
  const autoAbandoned = useMemo(
    () => (samples || []).filter((s) => getAutoAbandonedAccounts(s).length > 0),
    [samples],
  )
  // 顶部入口角标总数：建议放弃 + 自动放弃
  const abTotal = suggested.length + autoAbandoned.length

  // 从样品页点「新建计划」跳过来：带参数自动打开计划弹窗
  useEffect(() => {
    const np = searchParams.get('newPlan')
    if (!np) return
    const detail = {
      name: np,
      account: searchParams.get('account') || '',
      sampleId: searchParams.get('sampleId') || '',
    }
    setTimeout(() => window.dispatchEvent(new CustomEvent('wb:new-plan', { detail })), 150)
    const next = new URLSearchParams(searchParams)
    next.delete('newPlan'); next.delete('account'); next.delete('sampleId')
    setSearchParams(next, { replace: true })
  }, [searchParams])

  // 每个样品的「出单数量」= 出单记录里 qty 合计（用户要求提醒中心加这一列）
  const orderQtyBySample = useMemo(() => {
    const m = new Map()
    for (const o of orders || []) {
      if (!o || !o.sampleId) continue
      m.set(o.sampleId, (m.get(o.sampleId) || 0) + (Number(o.qty) > 0 ? Number(o.qty) : 1))
    }
    return m
  }, [orders])

  // 每个样品「按账号」的出单数量（用户要求「列出每个账号是多少」）
  const orderQtyBySampleAccount = useMemo(() => {
    const tmp = new Map()   // sampleId -> Map(account -> qty)
    for (const o of orders || []) {
      if (!o || !o.sampleId) continue
      const a = o.account || '未指定'
      if (!tmp.has(o.sampleId)) tmp.set(o.sampleId, new Map())
      const m = tmp.get(o.sampleId)
      m.set(a, (m.get(a) || 0) + (Number(o.qty) > 0 ? Number(o.qty) : 1))
    }
    const rank = (x) => {
      const i = ACCOUNTS.indexOf(x)
      return i === -1 ? 999 : i
    }
    const out = new Map()
    for (const [sid, m] of tmp.entries()) {
      out.set(sid, [...m.entries()].sort((p, q) => rank(p[0]) - rank(q[0]) || q[1] - p[1]))
    }
    return out
  }, [orders])

  // 悬停明细：账号 / 日期 / 数量
  const orderDetailText = useMemo(() => {
    const m = new Map()
    for (const o of orders || []) {
      if (!o || !o.sampleId) continue
      if (!m.has(o.sampleId)) m.set(o.sampleId, [])
      m.get(o.sampleId).push(`${o.account || '未指定'}　${o.date || '未填日期'}　×${Number(o.qty) > 0 ? Number(o.qty) : 1}`)
    }
    return m
  }, [orders])

  // 「新建计划」按钮：**打开「新增发布计划」弹窗**，并带上该行的产品名 + 账号
  // （用户要求「点击新建计划要弹出这个，带上产品名」），数量/日期/多选都在弹窗里改。
  const quickPlan = useCallback((s, acc) => {
    const name = String(s && s.name || '').trim()
    if (!name) return
    // 带上 sampleId：样品改名后「已建计划」仍能对上（老计划没有 ID，回退按名称匹配）
    window.dispatchEvent(new CustomEvent('wb:new-plan', { detail: { name, account: acc, sampleId: s && s.id } }))
  }, [])

  // 每个 Tab 的口径：怎么取数、一条归到哪些账号、中列与操作各显示什么
  const spec = useMemo(() => ({
    // 高频出单：手动设了提醒天数（≤5 天）且已到该发的产品（与手机端同一口径）
    hot: {
      items: all.hot,
      // 只返回「高频账号」（≤5天）且到期的账号，这样按账号筛选时
      // 不会把另一个账号设了高频、但当前账号只是普通到期的样品带进来
      accountsOf: (s) => hotPendingAccounts(s),
      // 「提醒天数」单独一列（用户要求「提醒天数放一列，账号那里显示账号加未发布天数」）
      header: '提醒天数',
      mid: (s) => {
        // 展示高频口径的天数（取高频账号里最小的），不要拿默认 7 天
        const per = hotReminderDays(s)
        const overdue = s.status !== 'published' && isOverdue(s)
        return (
          <>
            {overdue && <span className="pcv-chip" style={{ ...TONE.danger, marginRight: 6 }}>已逾期</span>}
            <span className="pcv-chip" style={{ background: '#f1f2f4', color: '#6b7280' }}>每{per}天提醒</span>
          </>
        )
      },
      actions: (s, a, accs) => (
        <>
          <button className="pcv-btn" onClick={() => quickPlan(s, (accs && accs[0]) || a)}>新建计划</button>
          <button className="pcv-btn pcv-btn-ghost" style={{ marginLeft: 8 }} onClick={() => setSampleDialog(s)}>打开样品</button>
        </>
      ),
    },
    reminders: {
      items: all.reminders,
      // 只列「真正还需要发」的账号：有账号从未发过就只显示它们，
      // 不会把已经发过的账号一起挂在这一行里（用户反馈：晚梨发过了，不该再提醒）
      accountsOf: (s) => reminderAccounts(s),
      header: '提醒天数',
      mid: (s, a, accs) => {
        const overdue = s.status !== 'published' && isOverdue(s)
        const list = (accs && accs.length ? accs : [a]).filter(Boolean)
        // 这一行涉及账号里最短的阈值（多账号混口径时按最紧的那个显示）
        const per = list.length ? Math.min(...list.map((x) => sampleDays(s, x))) : sampleDays(s, a)
        return (
          <>
            {/* 逾期 chip 与「每N天提醒」都留在这一列；账号与天数已合并到「账号」列 */}
            {overdue && <span className="pcv-chip" style={{ ...TONE.danger, marginRight: 6 }}>已逾期</span>}
            <span className="pcv-chip" style={{ background: '#f1f2f4', color: '#6b7280' }}>每{per}天提醒</span>
          </>
        )
      },
      actions: (s, a, accs) => (
        <>
          <button className="pcv-btn" onClick={() => quickPlan(s, (accs && accs[0]) || a)}>新建计划</button>
          <button className="pcv-btn pcv-btn-ghost" style={{ marginLeft: 8 }} onClick={() => setSampleDialog(s)}>打开样品</button>
        </>
      ),
    },
    low: {
      items: all.low,
      accountsOf: (it) => it.accounts.map((x) => x.account),
      header: '还差条数',
      // 条目粒度是**样品**（与手机端一致）：「还差 N 条」按样品合计，账号列列出涉及的账号，
      // 已发条数用合计，避免把同一个品拆成好几行后数字被摊薄
      mid: (it) => {
        const sent = it.accounts.reduce((n, x) => n + (x.publishCount || 0), 0)
        return (
          <>
            <span className="pcv-chip" style={TONE.warn}>还差 {it.minLack} 条</span>
            <span style={{ marginLeft: 8, fontSize: 12, color: '#9aa0a9' }}>合计已发 {sent} 条</span>
          </>
        )
      },
      actions: (it) => (
        <>
          {/* 发布不足5条 也给「新建计划」：账号取该样品已发布过的第一个账号（用户要求） */}
          <button
            className="pcv-btn"
            onClick={() => quickPlan(it.sample, (it.accounts && it.accounts[0] ? it.accounts[0].account : ''))}
          >新建计划</button>
          <button className="pcv-btn pcv-btn-ghost" style={{ marginLeft: 8 }} onClick={() => setSampleDialog(it.sample)}>打开样品</button>
        </>
      ),
    },
    expiring: {
      items: all.expiring,
      accountsOf: (s) => getAccounts(s),
      header: '截止时间',
      mid: (s) => {
        const du = daysUntilDeadline(s.deadline)
        const overdue = du !== null && du < 0
        const text = du === null
          ? '未设截止时间'
          : overdue
            ? `已逾期 ${Math.abs(du)} 天（截止 ${s.deadline}）`
            : du === 0 ? `今天截止（${s.deadline}）` : `剩 ${du} 天（截止 ${s.deadline}）`
        const color = du === null ? '#94a3b8' : overdue ? '#b96a66' : du <= 3 ? '#b07d4a' : '#a99154'
        return <span style={{ fontSize: 14, fontWeight: 600, color }}>{text}</span>
      },
      actions: (s) => {
        const accs = getAccounts(s) || []
        return (
          <>
            <button className="pcv-btn" onClick={() => quickPlan(s, accs[0] || '')}>新建计划</button>
            <button className="pcv-btn pcv-btn-ghost" style={{ marginLeft: 8 }} onClick={() => setSampleDialog(s)}>打开样品</button>
          </>
        )
      },
    },
  }), [all, navigate, quickPlan])

  // 当前 Tab；REMINDER_TABS 里新增了 tab 但 spec 还没跟上时，兜底回「发布提醒」，
  // 避免整页因为 spec[tab] 为 undefined 直接崩掉（reading 'items'）。
  const cur = spec[tab] || spec.reminders

  // 「隐藏账号」= 名字打星号（用户明确「是账号显示星号，不是筛选」）：
  // 不再从列表里剔除，数据照旧显示，只是把账号名换成「广****」这个样子。
  const visAcc = useCallback((arr) => (arr || []).map(cleanAccountOption).filter(Boolean), [])
  const maskAcc = useCallback((a) => accountWithPlatform(a, hiddenAccounts), [hiddenAccounts])

  const items = useMemo(
    () => {
      let list = cur.items
      if (account) list = list.filter((it) => cur.accountsOf(it).includes(account))
      return list
    },
    [cur, account],
  )

  // Tab 上的数字要跟着账号筛选变（与手机端一致）：
  // 原来直接取 spec[t.id].items.length，选了账号后列表变了、数字却纹丝不动，
  // 看起来像「点了没反应」。
  const tabCount = (id) => {
    const sp = spec[id]
    if (!sp) return 0
    if (!account) return sp.items.length
    return sp.items.filter((it) => sp.accountsOf(it).includes(account)).length
  }

  // 「已建计划」标记索引（用户要求）：发布计划按产品名关联（store.publishPlans 无 sampleId），
  // name -> [{ account, planDate, qty }]，行内查这个名字有没有排过计划。
  // 匹配做两层归一，避免「有计划却不标」：
  //   ① 账号：别名（大号/小号…）映射成正式名再比；计划没填账号时视为匹配任意筛选；
  //   ② 产品名：去掉所有空白再比（防止首尾空格/全角空格导致对不上）。
  const normPlanName = (v) => String(v || '').replace(/\s+/g, '')
  const normPlanAcc = (a) => mapAccount(String(a || '').trim())
  const planIndex = useMemo(() => {
    const m = new Map()
    const today = todayStr()
    for (const p of publishPlans || []) {
      // 已完成的计划不算「已建计划」
      if (p.done) continue
      // 用户要求：日期已过去的计划不算「已建计划」（比如今天 10-23，10-21 的那条不该再标）
      if (p.planDate && p.planDate < today) continue
      // 用户要求：筛了账号就只认该账号的计划（其他账号排的计划不算「已建计划」）；
      // 但计划本身没填账号（老数据/未指定）时不过滤，否则会莫名其妙不标
      const pa = normPlanAcc(p.account)
      if (account && pa && pa !== account) continue
      const rec = { id: p.id, account: p.account || '', planDate: p.planDate || '', qty: p.qty || 1 }
      const n = normPlanName(p.name)
      if (n) {
        if (!m.has(n)) m.set(n, [])
        m.get(n).push(rec)
      }
      // 同时按 sampleId 建索引：样品改名后旧名称对不上，靠 ID 仍能标上
      if (p.sampleId) {
        const k = `id:${p.sampleId}`
        if (!m.has(k)) m.set(k, [])
        m.get(k).push(rec)
      }
    }
    return m
  }, [publishPlans, account])

  // 当前 Tab 涉及到的账号（供筛选条）
  const accountOptions = useMemo(() => {
    const set = new Set()
    for (const it of cur.items) for (const a of visAcc(cur.accountsOf(it))) set.add(a)
    if (account && visAcc([account]).length) set.add(account)
    return [...set].sort((x, y) => accRank(x) - accRank(y))
  }, [cur, account, visAcc])

  // 每个账号的条目数（筛选条上的角标）。口径：当前 Tab 里「涉及该账号」的条目数，
  // 与手机端 acctCounts 一致（手机是 reminders.filter(matchAcct) 这类写法）。
  const accountCounts = useMemo(() => {
    const m = {}
    for (const a of ACCOUNTS) {
      m[a] = cur.items.filter((it) => visAcc(cur.accountsOf(it)).includes(a)).length
    }
    return m
  }, [cur, visAcc])

  // 「全部账号」时**合并成一张表**，用一列「账号」标出属于谁（用户要求）。
  // 粒度与手机端一致：**一个样品一行**（同一个品不按账号拆成多行），
  // 账号列里并列列出涉及的账号；天数这类数字取「最严重的那个账号」。
  // 选定了某个账号时只保留包含该账号的行，筛选依旧生效。
  const rows = useMemo(() => {
    const out = []
    const k = kw.trim().toLowerCase()
    for (const it of items) {
      const accs = visAcc(cur.accountsOf(it)).filter((a) => !account || a === account)
      if (accs.length === 0) continue
      const s = it.sample || it
      // 产品名搜索（用户要求）：不区分大小写，名称或品类命中即保留
      if (k && !`${s.name || ''} ${s.category || ''}`.toLowerCase().includes(k)) continue
      // 发布不足10 tab：只看已发>5条
      if (tab === 'low' && lowLt5) {
        const sent = Number(it.publishCount) || (it.accounts || []).reduce((n, x) => n + (Number(x.publishCount) || 0), 0)
        if (sent < 5) continue
      }
      // 天数 / 条数这类数字按「最严重的那一个账号」展示（与手机端一致：取最大值）
      const worst = (tab === 'reminders' || tab === 'hot')
        ? accs.reduce((w, a) => (daysSincePublishByAccount(s, a) > daysSincePublishByAccount(s, w) ? a : w), accs[0])
        : accs[0]
      out.push({ it, accs, acc: worst })
    }
    // 「发布提醒 / 高频出单」排序：
    //   ① 已逾期的一律排最前；
    //   ② 其余按**这一行显示的那个天数**降序（从未发布 = 最大，排最前）。
    // 注意：原来用 compareUrgent（跨全部账号取最久），跟行里显示的天数不是同一个口径，
    // 会出现「50 / 24 / 50」这种看着没排序的情况（用户反馈「没按顺序排」）。
    if (tab === 'reminders' || tab === 'hot') {
      const overdueOf = (r) => {
        const s = r.it.sample || r.it
        return (s.status !== 'published' && isOverdue(s)) ? 0 : 1
      }
      const rowDays = (r) => {
        const s = r.it.sample || r.it
        const d = daysSincePublishByAccount(s, r.acc)
        return d === Infinity ? Number.MAX_SAFE_INTEGER : d
      }
      out.sort((x, y) => {
        const oa = overdueOf(x)
        const ob = overdueOf(y)
        if (oa !== ob) return oa - ob
        return rowDays(y) - rowDays(x)
      })
    } else if (account === '') {
      // 其它 Tab 未筛选时按账号归拢，读起来是「一账号一段」而不是随机交错
      out.sort((x, y) => accRank(x.acc) - accRank(y.acc))
    }
    return out
  }, [items, cur, account, tab, kw, lowLt5])

  // ── 「为什么没提醒」诊断数据 ────────────────────────────────
  // 列出**全部样品**（不再只列已超期的），每个账号给出「已N天 / 阈值」和是否判为超期，
  // 再标注它现在的归属（高频出单 / 发布提醒 / 未超期 / 已归档）。
  // 这样「这个为什么没提醒」点开就能看到具体数字，不用再猜。
  const [whyQuery, setWhyQuery] = useState('')
  const [whyOnlyMiss, setWhyOnlyMiss] = useState(false)
  const whyRows = useMemo(() => {
    const hotIds = new Set((all.hot || []).map((s) => s.id))
    const remIds = new Set((all.reminders || []).map((s) => s.id))
    const out = []
    for (const s of samples || []) {
      if (!s || !s.id) continue
      const accs = getAccounts(s).map((a) => ({
        a,
        days: daysSincePublishByAccount(s, a),
        th: sampleDays(s, a),
        due: accountDue(s, a),
      }))
      if (!accs.length) continue
      const tabName = hotIds.has(s.id) ? '高频出单' : (remIds.has(s.id) ? '发布提醒' : '')
      const archived = !!(s.archived || s.status === 'abandoned')
      const anyDue = accs.some((x) => x.due)
      let reason = ''
      if (tabName) reason = `已在「${tabName}」tab`
      else if (archived) reason = '样品已放弃/归档'
      else if (!anyDue) reason = '没有账号超期'
      else reason = '未进提醒（其它原因）'
      out.push({ s, accs, tabName, reason, anyDue, missing: anyDue && !tabName })
    }
    // 真的漏掉的排最前，其次按名字
    return out.sort((x, y) => (y.missing ? 1 : 0) - (x.missing ? 1 : 0) || String(x.s.name).localeCompare(String(y.s.name), 'zh'))
  }, [samples, all])
  // 弹窗里按关键字 + 「只看漏掉的」过滤
  const whyShown = useMemo(() => {
    const q = whyQuery.trim().toLowerCase()
    return whyRows.filter((r) => {
      if (whyOnlyMiss && !r.missing) return false
      if (!q) return true
      return String(r.s.name || '').toLowerCase().includes(q) || r.accs.some((x) => x.a.includes(q))
    })
  }, [whyRows, whyQuery, whyOnlyMiss])

  // 提醒中心的列表直接用 rows（搜索条已按用户要求去掉）

  // 待办清单默认只列 5 条，卡片底部「查看全部 N 条」再展开剩余（用户要求）。
  // 不再用卡内滚动：滚动条在小卡片里不好点，展开/收起更直观。
  const [todoExpanded, setTodoExpanded] = useState(false)
  // 「出单数量」默认只显示总数，点数字弹出明细弹窗（用户要求）
  const [qtyOpen, setQtyOpen] = useState(null)
  // 未完成的待办，**新加的排最前**（用户要求）：按创建时间倒序，
  // 刚记的一条立刻出现在卡片顶部，不用滚到底去找
  const todoAll = useMemo(
    () => [...(todos || [])]
      .filter((t) => !t.done)
      // 置顶的排最前（与待办页同一规则），其余按新建倒序
      .sort((a, b) => {
        if (!!a.pinned !== !!b.pinned) return a.pinned ? -1 : 1
        return (b.createdAt || 0) - (a.createdAt || 0)
      }),
    [todos],
  )
  const todoList = todoExpanded ? todoAll : todoAll.slice(0, 5)
  const todoUndone = todoAll.length

  const now = new Date()
  const todayLabel = `${now.getMonth() + 1}月${now.getDate()}日`

  const goalDay = goalDayStats(goals, goalToday())
  const goalMonth = goalMonthSummary(goals, new Date().getFullYear(), new Date().getMonth() + 1)
  const goalDoneAmt = goalMonth.dy.doneAmount + goalMonth.sp.doneAmount
  const goalTargetAmt = goalMonth.dy.targetAmount + goalMonth.sp.targetAmount
  const goalGapAmt = goalMonth.dy.gapAmount + goalMonth.sp.gapAmount
  const goalDoneCount = GOAL_PLATFORMS.filter((p) => goalDay[p.key]).length

  // 出单提醒：出单记的是「昨天」的数据，盯昨天有没有记
  const yDate0 = new Date(); yDate0.setDate(yDate0.getDate() - 1)
  const yOrderDay = todayStr(yDate0)
  const yOrderCount = (orders || []).filter((o) => (o.date || '') === yOrderDay).length
  const lastOrderDay = (orders || []).map((o) => o.date).filter((d) => d && d < yOrderDay).sort().pop() || ''
  const daysSinceOrder = lastOrderDay ? Math.round((new Date(yOrderDay) - new Date(lastOrderDay)) / 86400000) : -1
  const toggleGoalToday = (e, key) => {
    if (e) e.stopPropagation()
    const d = goalToday()
    const next = { ...goals, [d]: { ...(goals[d] || {}), [key]: !(goals[d]?.[key] === true), updatedAt: Date.now() } }
    setGoals(next)
    saveGoals(next)
  }

  return (
    <>
      {/* 数据备份 / 上传 / 恢复三个按钮已上移到 PcShell（全站右上角固定），这里不再重复 */}
      <div className="pcv-bar">
        <div>
          <div className="pcv-title">工作台总览</div>
          <div className="pcv-sub">{greeting()} · {todayLabel}</div>
        </div>
        {/* 诊断入口：紧跟在标题后面的左侧（不再 marginLeft:auto 顶到最右，
            否则会和右上角的多标签挤在一起 —— 用户反馈「标签和按钮重叠/被挤」） */}
        <button
          className="pcv-btn pcv-btn-ghost"
          onClick={() => setWhyOpen(true)}
          title="列出已超阈值、但没出现的样品，并说明原因"
          style={{ flexShrink: 0, color: '#b8517f', borderColor: 'rgba(184,81,127,0.55)' }}
        >为什么没提醒</button>
        {/* 隐藏账号：**一键全部打码**，不再逐个选择（用户要求「不用选择账号 默认全部打码」） */}
        <button
          className="pcv-btn pcv-btn-ghost"
          onClick={() => setHiddenAccounts(allHidden ? [] : [...ACCOUNTS])}
          title={allHidden ? '点击恢复显示全部账号' : '一键把全部账号显示成 * 号（数据不隐藏，照常统计）'}
          style={{ flexShrink: 0, color: allHidden ? '#9aa0a9' : '#7a5ea8', borderColor: allHidden ? 'rgba(148,163,184,0.5)' : 'rgba(122,94,168,0.55)' }}
        >{allHidden ? '账号已打码（点此恢复）' : '隐藏账号'}</button>
        {/* 建议放弃 / 自动放弃入口：只在有待处理项时出现，按钮上带数量角标，点开弹窗看明细 */}
        {abTotal > 0 && (
          <button
            className="pcv-btn pcv-btn-ghost"
            onClick={() => setAbOpen(true)}
            title="发满条数仍未出单、建议放弃或已自动放弃的样品"
            style={{ flexShrink: 0, color: '#b45309', borderColor: 'rgba(245,158,11,0.55)' }}
          >建议放弃
            <span style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: '#f59e0b', padding: '1px 8px', borderRadius: '8px', marginLeft: 6 }}>{abTotal}</span>
          </button>
        )}
      </div>

      <div className="pcv-body">
        <div className="pcv-metrics">
          {/* 每张卡一个语义色：左侧 3px 色条 + 数字同色。
              值为 0 时整卡转灰（「有数才亮」）——否则四个 0 会跟真数据抢注意力。
              颜色仍只用现有那三档语义色 + 品牌粉，不新增色板。
              每张卡右侧一个「＋」：就地新增对应的东西（用户要求加在卡片里）。 */}
          {/* 「新增」统一改成「跳到对应页面并自动打开那页的新增弹窗」（?add=1），
              这样加完能顺手在列表里看到刚加的那条，而不是在总览上弹一个孤立的表单。 */}
          {[
            /* 样品总数：**不含已放弃**，与样品记录页「N / N 个样品」「全部胶囊」同一口径（用户要求「只统计这个」） */
            { label: '样品总数', value: samples.filter((s) => getTopStatus(s) !== 'abandoned').length, accent: '#b8517f', addLabel: '新增样品', onAdd: () => navigate('/pc/samples?add=1') },
            { label: '待办未完成', value: todoUndone, accent: '#a97c46', addLabel: '新增待办', onAdd: () => navigate('/pc/todos') },
            { label: '发布提醒', value: all.reminders.length, accent: '#b96a66', addLabel: '记一条发布', onAdd: () => navigate('/pc/publish-records?add=1') },
            // 出单数量（件数合计），不是记录条数（用户要求「改成出单数量」）
            { label: '出单数量', value: (orders || []).reduce((n, o) => n + (Number(o.qty) > 0 ? Number(o.qty) : 1), 0), accent: '#5f8a74', addLabel: '记出单', onAdd: () => navigate('/pc/orders?add=1') },
          ].map((m) => {
            const on = m.value > 0
            return (
              <div
                key={m.label}
                className="pcv-metric"
                style={{ borderLeft: `3px solid ${on ? m.accent : '#e5e7eb'}` }}
              >
                <div className="pcv-metric-body">
                  <div className="pcv-metric-label">{m.label}</div>
                  <div className="pcv-metric-value" style={{ color: on ? m.accent : '#c9cdd4' }}>{m.value}</div>
                </div>
                <button className="pcv-metric-add" title={m.addLabel} onClick={m.onAdd}>新增</button>
              </div>
            )
          })}
        </div>

        {/* 出单提醒：今天没记就是橙色条，点「去记」直接打开新增出单 */}
        <div
          className="pcv-card"
          onClick={() => navigate('/pc/orders?add=1')}
          style={{
            padding: '10px 16px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 10,
            background: yOrderCount > 0 ? '#f0fdf4' : '#fff7ed',
            border: `1px solid ${yOrderCount > 0 ? '#bbf7d0' : '#fed7aa'}`,
          }}
        >
          <span style={{ fontSize: 15 }}>{yOrderCount > 0 ? '✅' : '⏰'}</span>
          <span style={{ fontSize: 13, fontWeight: 700, color: yOrderCount > 0 ? '#166534' : '#b45309' }}>
            {yOrderCount > 0 ? `昨天已记 ${yOrderCount} 条出单` : `昨天（${Number(yOrderDay.slice(5, 7))}月${Number(yOrderDay.slice(8, 10))}日）的出单还没记`}
          </span>
          <span style={{ fontSize: 12, color: '#9ca3af' }}>
            {yOrderCount > 0
              ? '今天的数据明天再记就行'
              : (lastOrderDay ? `最近一次记录 ${lastOrderDay}（${daysSinceOrder} 天前）` : '还没有任何出单记录')}
          </span>
          <span style={{ marginLeft: 'auto', fontSize: 12, fontWeight: 700, color: '#b8517f' }}>
            {yOrderCount > 0 ? '看记录 ›' : '去补记 ›'}
          </span>
        </div>

        {/* 今日目标：抖音 / 视频号两条日目标 + 本月累计（数据与「目标进度」页同一份），点击进 /pc/goal */}
        <div
          className="pcv-card"
          onClick={() => navigate('/pc/goal')}
          style={{ padding: '13px 16px', cursor: 'pointer' }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <span style={{ fontSize: 14, fontWeight: 700, color: '#1f2430' }}>今日目标</span>
              <span style={{
                fontSize: 11, fontWeight: 700, padding: '1px 8px', borderRadius: 8,
                color: goalDay.allDone ? '#059669' : (goalDay.anyDone ? '#b45309' : '#b8517f'),
                background: goalDay.allDone ? '#d1fae5' : (goalDay.anyDone ? '#fef3c7' : '#fdf2f8'),
              }}>{goalDay.allDone ? '今天都完成' : `完成 ${goalDoneCount}/${GOAL_PLATFORMS.length}`}</span>
            </div>

            {GOAL_PLATFORMS.map((p) => {
              const done = goalDay[p.key]
              return (
                <button
                  key={p.key}
                  onClick={(e) => toggleGoalToday(e, p.key)}
                  title={`${p.label} ${p.target} 元 —— 点一下勾今天`}
                  style={{
                    display: 'flex', alignItems: 'center', gap: 7, padding: '5px 11px', borderRadius: 9, cursor: 'pointer',
                    border: `1px solid ${done ? '#bbf7d0' : '#efe6ea'}`, background: done ? '#f2fdf6' : '#fff',
                  }}
                >
                  <span style={{
                    width: 16, height: 16, borderRadius: 5, flexShrink: 0, textAlign: 'center',
                    border: done ? 'none' : '1.5px solid #e3cfd9', background: done ? p.color : '#fff',
                    color: '#fff', fontSize: 10, fontWeight: 900, lineHeight: '16px',
                  }}>{done ? '✓' : ''}</span>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: done ? '#374151' : '#1f2430' }}>{p.label}</span>
                  <span style={{ fontSize: 11.5, color: '#9ca3af' }}>{p.target} 元</span>
                </button>
              )
            })}

            <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 14, fontSize: 12 }}>
              <span style={{ color: '#2a9d8f', fontWeight: 600 }}>抖音 ¥{goalMonth.dy.doneAmount} / ¥{goalMonth.dy.targetAmount}</span>
              <span style={{ color: '#3b7fc4', fontWeight: 600 }}>视频号 ¥{goalMonth.sp.doneAmount} / ¥{goalMonth.sp.targetAmount}</span>
              <span style={{ fontWeight: 700, color: goalGapAmt > 0 ? '#e11d48' : '#059669' }}>
                {goalGapAmt > 0 ? `还差 ¥${goalGapAmt}` : '已跟上目标'}
              </span>
              <span style={{ color: '#c3c8d0' }}>›</span>
            </div>
          </div>
        </div>

        <div className="pcv-stack">
          {/* 发布计划 / 待投流 / 待办清单：三块并排（用户要求），各占 1/3 宽；
              顺序按用户要求把「发布计划、待投流」放在最前面 */}
          <div className="pcv-3col">
          {/* 发布计划：产品 / 账号 / 数量 / 时间（store.publishPlans，随云同步） */}
          <PublishPlanCard />

          {/* 待投流：与手机端同一份数据（store.adQueue），从已发布视频里挑，状态行内可改 */}
          <AdQueueCard />

          {/* 待办清单：空的时候只占一行，不留大块空白 */}
          <div className="pcv-card">
            <div className="pcv-card-h">
              <span>待办清单</span>
              <span style={{ fontSize: 12, fontWeight: 400, color: '#94a3b8' }}>{todoUndone} 未完成</span>
              {/* 卡头就地放一个「新增」：跳到待办页并自动聚焦输入框（用户要求加在这儿） */}
              <button
                className="pcv-metric-add"
                style={{ marginLeft: 8 }}
                title="新增待办"
                onClick={() => navigate('/pc/todos?add=1')}
              >新增</button>
              <div className="pcv-spacer" />
              <button className="pcv-btn-text" onClick={() => navigate('/pc/todos')}>去管理</button>
            </div>
            {todoList.length === 0 ? (
              <div className="pcv-inline-empty">
                <span>没有未完成的待办</span>
                <button className="pcv-btn-text" onClick={() => navigate('/pc/todos')}>去添加一条</button>
              </div>
            ) : (
              <>
                <div className="pcv-todogrid">
                  {todoList.map((t) => (
                    <div key={t.id} className="pcv-copyitem" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      {/* 圆圈是「完成」按钮：原来只是个 span，点了当然没反应（用户反馈「点了没反应」） */}
                      <button
                        type="button"
                        title="点一下标记完成"
                        onClick={() => updateTodo(t.id, { done: true })}
                        style={{
                          width: 16, height: 16, borderRadius: '50%', flexShrink: 0, padding: 0,
                          border: '1.5px solid #c4b5fd', background: '#fff', cursor: 'pointer',
                        }}
                      />
                      {/* 标题不再 flex:1，截止日期紧跟标题靠左（原来被推到整行最右，离标题很远） */}
                      <span style={{
                        flex: '0 1 auto', minWidth: 0, maxWidth: '72%', fontSize: 14, color: '#334155',
                        overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                      }}>{t.title}</span>
                      <DueTag due={t.due} />
                      <div style={{ flex: 1 }} />
                    </div>
                  ))}
                </div>
                {/* 超过 5 条才出现展开入口；展开后文案变「收起」 */}
                {todoAll.length > 5 && (
                  <button
                    className="pcv-btn-text"
                    onClick={() => setTodoExpanded((v) => !v)}
                    style={{
                      display: 'block', width: '100%', padding: '10px 14px', textAlign: 'center',
                      borderTop: '0.5px solid rgba(15, 23, 42, 0.05)', color: '#b8517f', fontWeight: 600,
                    }}
                  >
                    {todoExpanded ? '收起' : `查看全部 ${todoAll.length} 条`}
                  </button>
                )}
              </>
            )}
          </div>

          </div>{/* /pcv-3col */}

          {/* 建议放弃 / 自动放弃已收到顶部「建议放弃」入口弹窗，不在总览铺大卡 */}

          {/* 提醒中心：Tab 与账号筛选合并到卡头同一行（原来分两行，白占一层高度） */}
          <div className="pcv-card" id="reminder-center">
            <div className="pcv-card-h" style={{ flexWrap: 'nowrap', overflow: 'hidden' }}>
              {/* Tab 样式照手机端：透明底 + 选中粉字 + 彩色计数气泡 + 短下划线
                  （原来是白底药丸 + 灰气泡，和手机端不是一套语言） */}
              <div className="pcv-rtabs">
                {REMINDER_TABS.map((t) => {
                  const on = tab === t.id
                  const n = tabCount(t.id)
                  return (
                    // 切 tab 保留当前的账号筛选（用户要求「切换 tab 筛选条件带过来」）
                    <button
                      key={t.id}
                      className={`pcv-rtab${on ? ' on' : ''}`}
                      onClick={() => setTab(t.id)}
                    >
                      <span>{t.label}</span>
                      <span className="pcv-rtab-count">{n}</span>
                    </button>
                  )
                })}
              </div>
              <span style={{ width: 1, height: 16, background: 'rgba(15,23,42,0.10)', flexShrink: 0, margin: '0 4px' }} />
              {/* 账号胶囊也照手机端：用账号主题色描边，选中填充同色白字
                  （原来是统一的灰色胶囊，和手机端的账号色对不上） */}
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'nowrap', overflow: 'hidden' }}>
                {/* 「全部账号」选中态用品牌粉填充（原来是深黑底，与其他账号胶囊的彩色不搭，用户要求不要黑色） */}
                <button
                  onClick={() => setAccount('')}
                  style={{
                    padding: '5px 11px', borderRadius: 999, cursor: 'pointer', whiteSpace: 'nowrap',
                    fontSize: 12, fontWeight: 600,
                    border: account === '' ? 'none' : '1px solid rgba(15,23,42,0.14)',
                    background: account === '' ? '#b8517f' : '#fff',
                    color: account === '' ? '#fff' : '#4b5563',
                  }}
                >全部账号</button>
                {accountOptions.map((a) => {
                  const col = (ACCOUNT_COLOR[a] || {}).c || '#6b7280'
                  const on = account === a
                  const n = accountCounts[a] || 0
                  return (
                    <button
                      key={a}
                      onClick={() => setAccount(a)}
                      style={{
                        padding: '5px 11px', borderRadius: 999, cursor: 'pointer', whiteSpace: 'nowrap',
                        fontSize: 12, fontWeight: 600,
                        display: 'inline-flex', alignItems: 'center', gap: 4,
                        border: on ? 'none' : `1px solid ${col}`,
                        background: on ? col : '#fff',
                        color: on ? '#fff' : col,
                      }}
                    >
                      {maskAcc(a)}
                      {/* 数量角标（与手机端一致）：该账号在当前 Tab 里涉及的条目数 */}
                      {n > 0 && (
                        <span style={{
                          fontSize: 9, fontWeight: 700, padding: '0 5px', borderRadius: 8,
                          background: on ? 'rgba(255,255,255,0.28)' : `${col}1f`,
                          color: on ? '#fff' : col,
                        }}>{n}</span>
                      )}
                    </button>
                  )
                })}
              </div>
              {/* 产品名搜索（用户要求「加个搜索条件」）：靠右，当前 Tab 的表格实时过滤 */}
              {tab === 'low' && (
                <button
                  onClick={() => setLowLt5((v) => !v)}
                  style={{
                    marginLeft: 8, flexShrink: 0, padding: '7px 12px', fontSize: 13,
                    borderRadius: 8, cursor: 'pointer',
                    border: lowLt5 ? '1px solid #a97c46' : '1px solid #e2e8f0',
                    background: lowLt5 ? '#faf1e3' : '#fff',
                    color: lowLt5 ? '#a97c46' : '#6b7280',
                    fontWeight: lowLt5 ? 700 : 400,
                  }}
                >大于5条{lowLt5 ? ' ✓' : ''}</button>
              )}
              <input
                className="pcv-input"
                value={kw}
                onChange={(e) => setKw(e.target.value)}
                placeholder="🔍 搜索产品名…"
                title="按产品名/品类搜索当前列表"
                style={{
                  marginLeft: 8, flexShrink: 0, width: 220,
                  padding: '7px 12px', fontSize: 13,
                  background: kw ? '#fdf3f8' : '#fff',
                  borderColor: kw ? 'rgba(184,81,127,0.55)' : undefined,
                }}
              />
            </div>

            {rows.length === 0 ? (
              <div className="pcv-empty">当前筛选下没有需要处理的样品</div>
            ) : (
              // 合并成一张表：账号不再各占一个标题+表格，改成一列「账号」（用户要求）
              // --inset：表头不用深灰带（用户要求），与卡头连成一块，不再像被一条灰线分开
              <table className="pcv-table pcv-table--inset">
                <thead>
                  <tr>
                    <th style={{ width: 190 }}>产品</th>
                    <th style={{ width: 170 }}>操作</th>
                    {/* 账号列：高频出单 / 发布提醒里是「账号 + 已N天」双色胶囊，
                        多个账号会在一格里并排，宽度给足（用户要求「账号列宽一点」） */}
                    <th style={{ width: 330 }}>账号</th>
                    {/* 提醒天数/还差条数紧跟账号（用户要求） */}
                    <th style={{ width: 150 }}>{cur.header}</th>
                    {/* 出单数量：该样品出单记录的件数合计（用户要求） */}
                    <th style={{ width: 150 }}>出单数量</th>
                    <th style={{ width: 90 }}>状态</th>
                    <th style={{ width: 110 }}>截止日期</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ it, accs, acc }, i) => {
                    const s = it.sample || it
                    const st = SAMPLE_STATUS[s.status]
                    // 逾期行重点标注：整行淡红底 + 产品单元格左侧 3px 竖条（inset 阴影，
                    // 不吃布局空间，也不会被圆角切弯）+ 截止日期转红加粗。
                    const overdue = s.status !== 'published' && isOverdue(s)
                    return (
                      <tr key={`${acc}-${s.id}-${i}`} style={overdue ? { background: '#fdf7f6' } : undefined}>
                        <td
                          className="pcv-name"
                          title={s.name}
                          style={overdue ? { boxShadow: 'inset 3px 0 0 #dd9a95' } : undefined}
                        >
                          {s.name}
                          {/* 已建计划标记（用户要求）：只显示「已建计划」四个字（账号靠筛选自己判断，
                              筛了账号就只认该账号的计划），悬停看**竖向排列**的计划明细 */}
                          <PlanBadge
                            plans={(() => {
                              // 同一条计划可能既命中 sampleId 又命中名称（老数据回填过 ID），
                              // 按计划 id 去重，否则悬停里会出现两条一模一样的（用户反馈「为何会有重复的」）
                              const seen = new Set()
                              const out = []
                              for (const p of [
                                ...(planIndex.get(`id:${s.id}`) || []),
                                ...(planIndex.get(normPlanName(s.name)) || []),
                              ]) {
                                const k = p.id || `${p.account}|${p.planDate}|${p.qty}`
                                if (seen.has(k)) continue
                                seen.add(k)
                                out.push(p)
                              }
                              return out
                            })()}
                            style={{ marginLeft: 6, verticalAlign: '1px' }}
                            platformTag
                          />
                        </td>
                        <td>{cur.actions(it, acc, accs)}</td>
                        {/* 账号列：高频出单 / 发布提醒里显示「账号 + 已N天」（用户要求合并到这里）；
                            其它 tab 仍是圆点 + 名字 */}
                        {tab === 'hot' || tab === 'reminders' ? (
                          <td style={{ whiteSpace: 'nowrap', overflow: 'hidden' }}>
                            <AccountDays sample={s} list={accs} hidden={hiddenAccounts} />
                          </td>
                        ) : (
                          <td style={{ whiteSpace: 'nowrap', overflow: 'hidden' }}>
                            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 12, flexWrap: 'nowrap' }}>
                              {accs.map((a, k) => (
                                <span key={a} style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                                  {k > 0 && <span style={{ width: 8 }} />}
                                  <span style={{ width: 6, height: 6, borderRadius: '50%', flexShrink: 0, opacity: 0.75, background: (ACCOUNT_COLOR[a] || {}).c || '#c9cdd4' }} />
                                  <span style={{ color: '#333a45' }}>{maskAcc(a)}</span>
                                </span>
                              ))}
                            </span>
                          </td>
                        )}
                        {/* 提醒天数/还差条数紧跟账号 */}
                        <td>{cur.mid(it, acc, accs)}</td>
                        {/* 出单数量：默认只显示**总数**（带下划线提示可点），
                            点数字弹出各账号明细弹窗（用户要求「点击了弹出弹窗」） */}
                        <td
                          style={{ whiteSpace: 'nowrap' }}
                          title={`合计 ${orderQtyBySample.get(s.id) || 0} 件 · 点数字查看各账号明细`}
                        >
                          {(orderQtyBySampleAccount.get(s.id) || []).length === 0 ? (
                            <span style={{ color: '#c9cdd4' }}>—</span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setQtyOpen({ id: s.id, name: s.name })}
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
                                name: maskAcc(a),
                                color: (ACCOUNT_COLOR[a] || {}).c || '#c9cdd4',
                                qty: v,
                              }))}
                              lines={orderDetailText.get(qtyOpen.id) || []}
                              onClose={() => setQtyOpen(null)}
                            />
                          )}
                        </td>
                        <td>{st && <span className="pcv-chip" style={statusTone(s.status)}>{st.label}</span>}</td>
                        <td
                          className="pcv-num"
                          style={{
                            color: overdue ? '#ad5c58' : (s.deadline ? '#475569' : '#cbd5e1'),
                            fontWeight: overdue ? 600 : 400,
                          }}
                        >{s.deadline || '—'}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      </div>

      {/* 「为什么没提醒」诊断弹窗 */}
      {whyOpen && (
        <div className="pcv-overlay" onClick={() => setWhyOpen(false)}>
          <div className="pcv-dialog pcv-dialog--lg" onClick={(e) => e.stopPropagation()}>
            <div className="pcv-dialog-h">
              <span>为什么没提醒</span>
              <span style={{ fontSize: 12, fontWeight: 400, color: '#9aa0a9' }}>
                共 {whyRows.length} 个样品
              </span>
              <div className="pcv-spacer" />
              <button className="pcv-dialog-x" title="关闭" onClick={() => setWhyOpen(false)}>×</button>
            </div>
            {/* 搜索 + 只看漏掉的：**放在滚动区外面**，列表滚的时候它固定不动（用户要求「搜索栏固定」） */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '0 18px 10px' }}>
              <input
                className="pcv-input"
                style={{ flex: 1, minWidth: 0 }}
                placeholder="搜索产品名或账号…"
                value={whyQuery}
                onChange={(e) => setWhyQuery(e.target.value)}
              />
              <button
                className={whyOnlyMiss ? 'pcv-btn' : 'pcv-btn pcv-btn-ghost'}
                onClick={() => setWhyOnlyMiss((v) => !v)}
                style={{ flexShrink: 0 }}
              >只看漏掉的</button>
            </div>
            <div className="pcv-dialog-b" style={{ maxHeight: '62vh', overflowY: 'auto', paddingTop: 0 }}>
              {whyShown.length === 0 ? (
                <div className="pcv-empty">没有匹配的样品</div>
              ) : (
                <table className="pcv-table">
                  <thead>
                    <tr>
                      <th style={{ width: 190 }}>产品</th>
                      <th>每个账号：已N天 / 阈值（超期标红）</th>
                      <th style={{ width: 165 }}>结论</th>
                    </tr>
                  </thead>
                  <tbody>
                    {whyShown.map(({ s, accs, reason, missing }) => (
                      <tr key={s.id}>
                        <td className="pcv-name" title={s.name}>{s.name}</td>
                        <td>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                            {accs.map((x) => (
                              <span key={x.a} style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                                <span style={{ color: (ACCOUNT_COLOR[x.a] || {}).c || '#8a8f98', fontWeight: 600 }}>{maskAcc(x.a)}</span>
                                <span style={{ color: x.due ? '#c2410c' : '#94a3b8', marginLeft: 4, fontWeight: x.due ? 700 : 400 }}>
                                  {x.days === Infinity ? '从未发布' : `已${x.days}天`}
                                  {` / 阈值${x.th}`}
                                </span>
                              </span>
                            ))}
                          </span>
                        </td>
                        <td style={{ color: missing ? '#b96a66' : '#5f8a74', fontWeight: 600 }}>{reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            <div className="pcv-dialog-f">
              <span style={{ fontSize: 12, color: '#9aa0a9' }}>
                红色字＝该账号已超阈值；结论「已在某 tab」是正常的，红色的「未进提醒」才是漏了
              </span>
              <div className="pcv-spacer" />
              <button className="pcv-btn pcv-btn-ghost" onClick={() => setWhyOpen(false)}>关闭</button>
            </div>
          </div>
        </div>
      )}

      {/* 建议放弃 / 自动放弃 明细弹窗：顶部入口带数量，点开处理 */}
      {abOpen && (
        <div className="pcv-overlay" onClick={() => setAbOpen(false)}>
          <div className="pcv-dialog pcv-dialog--lg" onClick={(e) => e.stopPropagation()}>
            <div className="pcv-dialog-h">
              <span>建议放弃</span>
              <span style={{ fontSize: 12, fontWeight: 400, color: '#9aa0a9' }}>共 {abTotal} 个样品</span>
              <div className="pcv-spacer" />
              <button className="pcv-dialog-x" title="关闭" onClick={() => setAbOpen(false)}>×</button>
            </div>
            <div className="pcv-dialog-b" style={{ maxHeight: '62vh', overflowY: 'auto', paddingTop: 0 }}>
              {abTotal === 0 ? (
                <div className="pcv-empty">没有需要处理的样品</div>
              ) : (
                <>
                  {autoAbandoned.length > 0 && (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '12px 14px 4px', fontSize: 13, fontWeight: 600, color: '#111' }}>
                        <span style={{ width: '3px', height: 14, borderRadius: 2, background: '#ef4444' }} />
                        未出单已自动放弃
                        <span style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: '#ef4444', padding: '1px 7px', borderRadius: 8 }}>{autoAbandoned.length}</span>
                      </div>
                      <div className="pcv-ablist">
                        {autoAbandoned.map((s) => {
                          const abandonedAccs = getAutoAbandonedAccounts(s)
                          return (
                            <div key={s.id} className="pcv-abrow pcv-abrow--danger">
                              <div className="pcv-abmain">
                                <div className="pcv-abtitle">
                                  {abandonedAccs.map((a) => {
                                    const c = ACCOUNT_COLOR[a] || { c: '#64748b', bg: 'rgba(100,116,139,0.12)' }
                                    return <span key={a} className="pcv-chip" style={{ background: c.bg, color: c.c }}>{accountWithPlatform(a, hiddenAccounts)}</span>
                                  })}
                                  <span className="pcv-abname">{s.name}</span>
                                </div>
                                <div className="pcv-absub pcv-absub--danger">最后出单后又发了5条未出单 → 已自动放弃</div>
                              </div>
                              <div className="pcv-abactions">
                                <button
                                  className="pcv-btn"
                                  onClick={() => {
                                    const execByAccount = { ...(s.execByAccount || {}) }
                                    abandonedAccs.forEach((a) => { execByAccount[a] = 'published' })
                                    updateSample(s.id, { execByAccount })
                                    show('已恢复为「已发布」，不再自动放弃', 'success')
                                  }}
                                  style={{ border: '1px solid #fecdd3', background: '#fff', color: '#e11d48' }}
                                >恢复</button>
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </>
                  )}
                  {suggested.length > 0 && (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: autoAbandoned.length ? '10px 14px 4px' : '12px 14px 4px', fontSize: 13, fontWeight: 600, color: '#111' }}>
                        <span style={{ width: '3px', height: 14, borderRadius: 2, background: '#f59e0b' }} />
                        建议放弃
                        <span style={{ fontSize: 11, fontWeight: 700, color: '#fff', background: '#f59e0b', padding: '1px 7px', borderRadius: 8 }}>{suggested.length}</span>
                      </div>
                      <div className="pcv-ablist">
                        {suggested.map(({ s, accs }) => (
                          <div key={s.id} className="pcv-abrow pcv-abrow--warn">
                            <div className="pcv-abmain">
                              <div className="pcv-abtitle">
                                {accs.map((a) => {
                                  const c = ACCOUNT_COLOR[a] || { c: '#64748b', bg: 'rgba(100,116,139,0.12)' }
                                  return <span key={a} className="pcv-chip" style={{ background: c.bg, color: c.c }}>{accountWithPlatform(a, hiddenAccounts)}</span>
                                })}
                                <span className="pcv-abname">{s.name}</span>
                              </div>
                              <div className="pcv-absub pcv-absub--warn">发了5条还没出单，要放弃吗？</div>
                            </div>
                            <div className="pcv-abactions">
                              <button
                                className="pcv-btn"
                                onClick={() => {
                                  const execByAccount = { ...(s.execByAccount || {}) }
                                  accs.forEach((a) => { execByAccount[a] = 'abandoned' })
                                  updateSample(s.id, { execByAccount, suggestAbandonedByAccount: {}, archived: true })
                                  show('已标记为放弃', 'success')
                                }}
                                style={{ border: 'none', background: '#f59e0b', color: '#fff' }}
                              >放弃</button>
                              <button
                                className="pcv-btn"
                                onClick={() => {
                                  const sdc = { ...(s.suggestDismissCount || {}) }
                                  accs.forEach((a) => {
                                    const pub = Number(s.countsByAccount?.[a]?.publishCount) || 0
                                    keepSuggest(s.id, a, pub)
                                    sdc[a] = pub
                                  })
                                  updateSample(s.id, { suggestDismissCount: sdc, suggestAbandonedByAccount: {} })
                                  show('已保留，再发5条未出单会再次提醒', 'success')
                                }}
                                style={{ border: '1px solid #e2e8f0', background: '#fff', color: '#64748b' }}
                              >保留</button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
            <div className="pcv-dialog-f">
              <span style={{ fontSize: 12, color: '#9aa0a9' }}>保留后再发满 5 条未出单会再次提醒；放弃后样品归档</span>
              <div className="pcv-spacer" />
              <button className="pcv-btn pcv-btn-ghost" onClick={() => setAbOpen(false)}>关闭</button>
            </div>
          </div>
        </div>
      )}

      {/* 打开样品：弹窗（复用样品表单），不跳页面 */}
      {sampleDialog !== undefined && (
        <SampleDialog sample={sampleDialog} onClose={() => setSampleDialog(undefined)} />
      )}


    </>
  )
}
