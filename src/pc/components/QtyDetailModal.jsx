// 出单数量明细弹窗（用户要求「加个下划线证明可以点击，点击了弹出弹窗」）
// 三个页面（提醒中心 / 出单记录 / 样品列表）共用：
//   title    弹窗标题（产品名 / 样品名）
//   total    合计件数
//   count    出单笔数
//   accounts [{ name, color, qty }] 按账号汇总
//   lines    [{ account, date, qty }] 每笔明细（已按日期倒序）
//            兼容旧调用：字符串「账号　日期　×数量」会被解析成同样的结构
import { useEffect, useMemo } from 'react'

const C = {
  ink: '#334155',
  sub: '#6b7280',
  faint: '#a0a6b0',
  pink: '#b8517f',
  line: '#f2edf1',
}

// 把「账号　日期　×数量」解析成结构，老调用方不用改
function normalize(t) {
  if (t && typeof t === 'object') {
    return {
      account: t.account || '未指定',
      date: t.date || '未填日期',
      qty: Number(t.qty) > 0 ? Number(t.qty) : 1,
    }
  }
  const s = String(t || '')
  const m = s.match(/^(.*?)\s*[　\s]\s*(\d{4}-\d{2}-\d{2}|未填日期)\s*[×x]\s*(\d+)\s*$/)
  if (m) return { account: m[1].trim() || '未指定', date: m[2], qty: Number(m[3]) }
  return { account: s || '未指定', date: '未填日期', qty: 0 }
}

export default function QtyDetailModal({ title, total, count, accounts, lines, onClose }) {
  useEffect(() => {
    const h = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  }, [onClose])

  const rows = useMemo(() => (lines || []).map(normalize), [lines])
  const accList = accounts || []
  const sumQty = accList.reduce((n, a) => n + (Number(a.qty) || 0), 0) || 0

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 300,
        background: 'rgba(31,27,45,0.45)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          background: '#fff', borderRadius: 16, width: 560, maxWidth: '94vw',
          maxHeight: '84vh', display: 'flex', flexDirection: 'column',
          boxShadow: '0 20px 60px rgba(31,27,45,0.25)',
          overflow: 'hidden',
        }}
      >
        {/* 头部：标题 + 合计 + 关闭 */}
        <div style={{ padding: '16px 20px 12px', borderBottom: `1px solid ${C.line}`, flexShrink: 0 }}>
          <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ fontSize: 15.5, fontWeight: 700, color: C.ink, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {title}
              </div>
              <div style={{ display: 'flex', alignItems: 'baseline', gap: 6, marginTop: 8 }}>
                <span style={{ fontSize: 11.5, color: C.faint }}>合计</span>
                <span style={{ fontSize: 24, fontWeight: 700, color: C.pink, lineHeight: 1, fontVariantNumeric: 'tabular-nums' }}>
                  {total || 0}
                </span>
                <span style={{ fontSize: 12.5, color: C.sub }}>件</span>
                <span style={{ fontSize: 11.5, color: C.faint, marginLeft: 4 }}>·</span>
                <span style={{ fontSize: 12.5, color: C.sub, fontVariantNumeric: 'tabular-nums' }}>{count || 0} 笔</span>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="pcv-qtydetail-x"
              style={{
                border: 'none', background: 'transparent', cursor: 'pointer', color: '#9aa1ab',
                width: 28, height: 28, borderRadius: 8, fontSize: 15, lineHeight: 1,
                display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
              }}
            >✕</button>
          </div>
        </div>

        {/* 正文 */}
        <div style={{ padding: '14px 20px 18px', overflowY: 'auto', minHeight: 0 }}>
          {/* 按账号汇总：一行一块，右侧数量 + 占比条 */}
          {accList.length > 0 && (
            <>
              <div style={{ fontSize: 11.5, color: C.faint, marginBottom: 8 }}>按账号</div>
              {accList.map((a) => {
                const pct = sumQty > 0 ? Math.round(((Number(a.qty) || 0) / sumQty) * 100) : 0
                return (
                  <div
                    key={a.name}
                    style={{
                      background: '#faf8fa', border: `1px solid ${C.line}`, borderRadius: 10,
                      padding: '9px 12px', marginBottom: 8,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span style={{ width: 7, height: 7, borderRadius: '50%', flexShrink: 0, background: a.color }} />
                      <span style={{ fontSize: 13, color: '#4b5563', flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {a.name}
                      </span>
                      <span style={{ fontSize: 14.5, fontWeight: 700, color: C.pink, fontVariantNumeric: 'tabular-nums' }}>{a.qty}</span>
                      <span style={{ fontSize: 11, color: C.faint, width: 34, textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{pct}%</span>
                    </div>
                    <div style={{ height: 3, borderRadius: 2, background: '#eee8ec', marginTop: 7, overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', borderRadius: 2, background: a.color || C.pink, opacity: 0.85 }} />
                    </div>
                  </div>
                )
              })}
            </>
          )}

          {/* 每笔明细：小表格，日期 / 账号 / 数量 */}
          {rows.length > 0 && (
            <>
              <div style={{ fontSize: 11.5, color: C.faint, margin: '14px 0 8px' }}>每笔明细</div>
              <div style={{ border: `1px solid ${C.line}`, borderRadius: 10, overflow: 'hidden' }}>
                <div
                  style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '7px 12px',
                    background: '#fbf9fb', fontSize: 11.5, color: C.faint,
                    position: 'sticky', top: 0, zIndex: 1,
                  }}
                >
                  <span style={{ width: 92, flexShrink: 0 }}>日期</span>
                  <span style={{ flex: 1, minWidth: 0 }}>账号</span>
                  <span style={{ width: 56, textAlign: 'right', flexShrink: 0 }}>数量</span>
                </div>
                {rows.map((r, i) => (
                  <div
                    key={i}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 10, padding: '7px 12px',
                      borderTop: `1px solid ${C.line}`,
                      background: i % 2 ? '#fdfdfe' : '#fff',
                      fontSize: 12.5,
                    }}
                  >
                    <span style={{ width: 92, flexShrink: 0, color: C.sub, fontVariantNumeric: 'tabular-nums' }}>{r.date}</span>
                    <span style={{ flex: 1, minWidth: 0, color: '#4b5563', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{r.account}</span>
                    <span style={{ width: 56, textAlign: 'right', flexShrink: 0, color: C.ink, fontWeight: 600, fontVariantNumeric: 'tabular-nums' }}>
                      {r.qty}
                    </span>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
