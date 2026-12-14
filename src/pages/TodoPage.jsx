import { useState, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { useToast } from '../components/Toast'
import { ConfirmModal, Modal, Field, inputStyle, glassStyle } from '../components/Modal'
import { DueTag } from '../components/DueTag'
import { TodoToPlanButton } from '../components/TodoToPlanButton'
import { DraggableFab } from '../components/DraggableFab'

// 待办事项：独立于「每日计划」的待办池，截止日期可有可无

export function TodoPage() {
  const navigate = useNavigate()
  const { todos, addTodo, updateTodo, deleteTodo } = useStore()
  const { show } = useToast()

  const [addOpen, setAddOpen] = useState(false)  // 新增弹窗
  const [title, setTitle] = useState('')
  const [due, setDue] = useState('')       // 空 = 不设截止日期
  const [filter, setFilter] = useState('undone')  // undone / all / done
  const [delId, setDelId] = useState(null)
  const [editId, setEditId] = useState(null)
  const [editTitle, setEditTitle] = useState('')
  const [editDue, setEditDue] = useState('')

  // 数据自愈：过滤掉数组里的空项/非对象，避免脏数据(如某条为 null)在渲染时崩溃
  const list = (todos || []).filter((t) => t && typeof t === 'object')

  // 未完成在前 → 组内：有截止日的按日期升序在前，无截止日的在后
  const sorted = useMemo(() => {
    return [...list].sort((a, b) => {
      if (!!a.done !== !!b.done) return a.done ? 1 : -1
      const ad = typeof a.due === 'string' ? a.due : ''
      const bd = typeof b.due === 'string' ? b.due : ''
      if (ad && bd) return ad < bd ? -1 : ad > bd ? 1 : 0
      if (ad) return -1
      if (bd) return 1
      return (b.createdAt || 0) - (a.createdAt || 0)
    })
  }, [list])

  const shown = sorted.filter((t) => {
    if (filter === 'undone') return !t.done
    if (filter === 'done') return t.done
    return true
  })

  const undoneCount = list.filter((t) => !t.done).length

  const openAdd = () => {
    setTitle('')
    setDue('')
    setAddOpen(true)
  }

  const handleAdd = () => {
    const v = title.trim()
    if (!v) { show('请输入待办内容', 'error'); return }
    addTodo({ title: v, due })
    setAddOpen(false)
    setTitle('')
    setDue('')
    show('已添加待办', 'success')
  }

  const handleToggle = (t) => {
    updateTodo(t.id, { done: !t.done })
  }

  const handleDelete = () => {
    deleteTodo(delId)
    setDelId(null)
    show('已删除', 'success')
  }

  const openEdit = (t) => {
    setEditId(t.id)
    setEditTitle(typeof t.title === 'string' ? t.title : '')
    setEditDue(typeof t.due === 'string' ? t.due : '')
  }

  const handleSaveEdit = () => {
    const v = editTitle.trim()
    if (!v) { show('请输入待办内容', 'error'); return }
    updateTodo(editId, { title: v, due: editDue || '' })
    setEditId(null)
    show('已保存', 'success')
  }

  const doneCount = list.length - undoneCount
  const progress = list.length ? Math.round((doneCount / list.length) * 100) : 0

  const FILTERS = [
    { key: 'undone', label: '未完成', count: undoneCount },
    { key: 'all', label: '全部', count: list.length },
    { key: 'done', label: '已完成', count: doneCount },
  ]

  return (
    <div className="app-container">
      <header style={{
        padding: 'calc(18px + var(--safe-top)) 18px 14px',
        display: 'flex', alignItems: 'center', gap: '14px',
      }}>
        <button onClick={() => navigate(-1)} aria-label="返回" style={{
          border: 'none', background: 'var(--primary-light)', color: 'var(--primary-dark)',
          width: '42px', height: '42px', borderRadius: '14px', fontSize: '20px',
          cursor: 'pointer', flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
        }}>‹</button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 800, letterSpacing: '-0.3px', color: 'var(--text-main)' }}>
            待办清单
          </h1>
          <p style={{ margin: '3px 0 0', fontSize: '12.5px', color: 'var(--text-sub)' }}>
            把要做的事，一件件搞定 ✨
          </p>
        </div>
      </header>

      <div style={{ padding: '0 14px calc(96px + var(--safe-bottom, 0px))' }}>
        {/* 完成进度概览卡 */}
        <div style={{
          background: 'linear-gradient(135deg, #fbcfe8 0%, #f9a8d4 55%, #f472b6 100%)',
          borderRadius: '18px', padding: '16px 18px', marginBottom: '16px',
          boxShadow: '0 8px 22px rgba(244,114,182,0.22)',
          display: 'flex', alignItems: 'center', gap: '14px',
        }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontSize: '12px', fontWeight: 600, color: 'rgba(112,26,72,0.75)', letterSpacing: '0.5px' }}>
              完成进度
            </div>
            <div style={{ fontSize: '30px', fontWeight: 800, color: '#701a48', lineHeight: 1.15, marginTop: '2px' }}>
              {doneCount}<span style={{ fontSize: '16px', fontWeight: 600, opacity: 0.65 }}> / {list.length}</span>
            </div>
            <div style={{ marginTop: '8px', height: '6px', background: 'rgba(255,255,255,0.55)', borderRadius: '99px', overflow: 'hidden' }}>
              <div style={{
                height: '100%', width: `${progress}%`, borderRadius: '99px',
                background: 'linear-gradient(90deg,#fff,#fdf2f8)',
                boxShadow: '0 0 8px rgba(255,255,255,0.8)',
                transition: 'width 0.3s ease',
              }} />
            </div>
          </div>
          <div style={{
            flexShrink: 0, width: '60px', height: '60px', borderRadius: '50%',
            background: 'rgba(255,255,255,0.28)', border: '2px solid rgba(255,255,255,0.75)',
            display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
            color: '#701a48',
          }}>
            <span style={{ fontSize: '18px', fontWeight: 800, lineHeight: 1 }}>{progress}</span>
            <span style={{ fontSize: '10px', fontWeight: 600, opacity: 0.8 }}>%</span>
          </div>
        </div>

        {/* 分段筛选器 */}
        <div style={{
          display: 'flex', gap: '4px', padding: '4px', marginBottom: '14px',
          background: 'var(--gray-50)', border: '1px solid var(--border-hair)', borderRadius: '14px',
        }}>
          {FILTERS.map((f) => {
            const active = filter === f.key
            return (
              <button key={f.key} onClick={() => setFilter(f.key)} style={{
                flex: 1, padding: '9px 4px', borderRadius: '11px', border: 'none', cursor: 'pointer',
                fontSize: '13px', fontWeight: active ? 700 : 500,
                color: active ? '#fff' : 'var(--text-sub)',
                background: active ? 'linear-gradient(135deg,#f472b6,#ec4899)' : 'transparent',
                boxShadow: active ? '0 3px 10px rgba(236,72,153,0.25)' : 'none',
                display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '5px',
                transition: 'all 0.18s',
              }}>
                {f.label}
                <span style={{
                  fontSize: '11px', fontWeight: 700, padding: '1px 6px', borderRadius: '99px',
                  background: active ? 'rgba(255,255,255,0.25)' : 'rgba(236,72,153,0.10)',
                  color: active ? '#fff' : 'var(--primary-dark)',
                }}>{f.count}</span>
              </button>
            )
          })}
        </div>

        {/* 列表 */}
        {shown.length === 0 ? (
          <div style={{
            ...glassStyle, borderRadius: '18px', textAlign: 'center', padding: '52px 20px',
            border: '1px solid var(--border-hair)',
          }}>
            <div style={{
              width: '72px', height: '72px', borderRadius: '50%', margin: '0 auto 16px',
              background: 'linear-gradient(135deg,#fce7f3,#fbcfe8)',
              display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: '36px',
            }}>🌸</div>
            <p style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--text-main)' }}>
              {filter === 'done' ? '还没有完成的待办' : list.length === 0 ? '清单还是空的' : '全部完成啦，太棒了！'}
            </p>
            <p style={{ fontSize: '12.5px', margin: '6px 0 0', color: 'var(--text-sub)' }}>
              {filter === 'done' ? '完成的事项会出现在这里' : list.length === 0 ? '点右下角 ＋ 添加第一条' : '今天也要好好休息一下 🎉'}
            </p>
            {list.length === 0 && (
              <button onClick={openAdd} style={{
                marginTop: '20px', padding: '11px 26px', border: 'none', borderRadius: '12px',
                fontSize: '14px', fontWeight: 700, color: '#fff', cursor: 'pointer',
                background: 'linear-gradient(135deg,#f472b6,#ec4899)',
                boxShadow: '0 4px 14px rgba(244,114,182,0.3)',
              }}>＋ 新增待办</button>
            )}
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            {shown.map((t) => (
              <div key={t.id} style={{
                background: '#fff', borderRadius: '16px', padding: '14px 14px 12px',
                border: '1px solid var(--border-hair)', boxShadow: 'var(--level-1)',
                display: 'flex', flexDirection: 'column', gap: '11px',
                opacity: t.done ? 0.72 : 1,
                transition: 'opacity 0.2s',
              }}>
                {/* 主行：勾选 + 标题 + 截止 */}
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: '11px' }}>
                  <button
                    onClick={() => handleToggle(t)}
                    aria-label={t.done ? '标记未完成' : '标记完成'}
                    style={{
                      flexShrink: 0, width: '24px', height: '24px', borderRadius: '8px', cursor: 'pointer',
                      border: t.done ? 'none' : '2px solid var(--gray-300)',
                      background: t.done ? 'linear-gradient(135deg,#34d399,#10b981)' : '#fff',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      color: '#fff', fontSize: '14px', fontWeight: 800, lineHeight: 1,
                      boxShadow: t.done ? '0 2px 6px rgba(16,185,129,0.3)' : 'none',
                      transition: 'all 0.18s', marginTop: '1px',
                    }}
                  >{t.done ? '✓' : ''}</button>
                  <div style={{ flex: 1, minWidth: 0, paddingTop: '2px' }}>
                    <div style={{
                      fontSize: '14.5px', fontWeight: 600, lineHeight: 1.5,
                      color: t.done ? 'var(--text-sub)' : 'var(--text-main)',
                      textDecoration: t.done ? 'line-through' : 'none',
                      wordBreak: 'break-word',
                    }}>{typeof t.title === 'string' || typeof t.title === 'number' ? t.title : ''}</div>
                  </div>
                  {/* 已完成的待办不再显示截止/过期时间 */}
                  {!t.done && <DueTag due={t.due} />}
                </div>
                {/* 操作行：加入今日计划 + 编辑 + 删除 */}
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '8px',
                  paddingTop: '10px', borderTop: '1px solid var(--border-hair)',
                }}>
                  <TodoToPlanButton todo={t} />
                  <button onClick={() => openEdit(t)} aria-label="编辑" style={{
                    border: '1px solid var(--border-hair)', background: '#fff', color: 'var(--primary-dark)',
                    width: '32px', height: '32px', borderRadius: '10px', fontSize: '14px',
                    display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                  }}>✎</button>
                  <button onClick={() => setDelId(t.id)} aria-label="删除" style={{
                    border: '1px solid rgba(251,113,133,0.25)', background: 'var(--danger-light)', color: '#e11d48',
                    width: '32px', height: '32px', borderRadius: '10px', fontSize: '17px', fontWeight: 600,
                    display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer',
                  }}>×</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* 新增弹窗 */}
      <Modal open={addOpen} onClose={() => setAddOpen(false)} title="新增待办" center>
        <Field label="要做的事">
          <input
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleAdd() }}
            placeholder="如：联系品牌方寄样"
            style={inputStyle}
          />
        </Field>
        <Field label="截止日期（可不填）">
          <input
            type="date"
            value={due}
            onChange={(e) => setDue(e.target.value)}
            style={inputStyle}
          />
        </Field>
        <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
          <button
            style={{
              flex: 1, padding: '12px', borderRadius: '14px', border: 'none',
              background: 'rgba(252,231,243,0.6)', color: 'var(--text-sub)', fontSize: '15px', fontWeight: 500, cursor: 'pointer',
            }}
            onClick={() => setAddOpen(false)}
          >取消</button>
          <button
            style={{
              flex: 1, padding: '12px', borderRadius: '14px', border: 'none', cursor: 'pointer',
              background: 'linear-gradient(135deg,#f472b6,#ec4899)', color: '#fff',
              fontSize: '15px', fontWeight: 600, boxShadow: '0 4px 14px rgba(244,114,182,0.3)',
            }}
            onClick={handleAdd}
          >添加</button>
        </div>
      </Modal>

      <ConfirmModal
        open={!!delId}
        onClose={() => setDelId(null)}
        onConfirm={handleDelete}
        title="删除待办"
        message="确定删除这条待办吗？"
        confirmText="删除"
        danger
      />

      {/* 编辑弹窗 */}
      <Modal open={!!editId} onClose={() => setEditId(null)} title="编辑待办" center>
        <Field label="要做的事">
          <input
            autoFocus
            value={editTitle}
            onChange={(e) => setEditTitle(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') handleSaveEdit() }}
            placeholder="如：联系品牌方寄样"
            style={inputStyle}
          />
        </Field>
        <Field label="截止日期（可不填）">
          <input
            type="date"
            value={editDue}
            onChange={(e) => setEditDue(e.target.value)}
            style={inputStyle}
          />
        </Field>
        <div style={{ display: 'flex', gap: '10px', marginTop: '20px' }}>
          <button
            style={{
              flex: 1, padding: '12px', borderRadius: '14px', border: 'none',
              background: 'rgba(252,231,243,0.6)', color: 'var(--text-sub)', fontSize: '15px', fontWeight: 500, cursor: 'pointer',
            }}
            onClick={() => setEditId(null)}
          >取消</button>
          <button
            style={{
              flex: 1, padding: '12px', borderRadius: '14px', border: 'none', cursor: 'pointer',
              background: 'linear-gradient(135deg,#f472b6,#ec4899)', color: '#fff',
              fontSize: '15px', fontWeight: 600, boxShadow: '0 4px 14px rgba(244,114,182,0.3)',
            }}
            onClick={handleSaveEdit}
          >保存</button>
        </div>
      </Modal>

      <DraggableFab storageKey="todo" onClick={openAdd} round hidden={addOpen}>
        {/* 用 SVG 而非文字「＋」：文字受字体基线影响会偏上，SVG 才是真正的几何居中 */}
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" style={{ display: 'block' }}>
          <path d="M12 5v14M5 12h14" />
        </svg>
      </DraggableFab>
    </div>
  )
}
