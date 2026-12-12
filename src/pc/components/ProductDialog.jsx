import { useState } from 'react'
import { useStore } from '../../store'
import { useToast } from '../../components/Toast'
import { ConfirmModal } from '../../components/Modal'
import { CATEGORIES } from '../../utils/categories'
import { getTopStatus } from '../../utils/sampleStatus'

// PC 版「新增/编辑产品」对话框。
// 多选样品：勾选的多个产品共用同一份文案（共享组），改一处全组同步。
// editing 传 'new' 表示新增，传产品对象表示编辑，null/false 表示关闭。
export function ProductDialog({ editing, onClose }) {
  const { products, samples, addProduct, updateProduct, deleteProduct, setProductGroup } = useStore()
  const { show } = useToast()

  const isNew = editing === 'new'
  const product = isNew ? null : editing
  const open = !!editing

  const [name, setName] = useState(product?.name || '')
  const [category, setCategory] = useState(product?.category || '')
  const [pickKw, setPickKw] = useState('')
  const [delOpen, setDelOpen] = useState(false)

  // 已选成员名：编辑时取当前共享组的所有成员；新建时为空
  const [picked, setPicked] = useState(() => {
    if (isNew) return []
    const memberIds = product?._memberIds || []
    return products.filter((p) => memberIds.includes(p.id)).map((p) => p.name)
  })

  const togglePick = (n) => {
    setPicked((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n]))
  }

  // 名称 → 分类映射：分类以样品表里存的为准；选了样品名就自动带出它的分类
  const categoryByName = (() => {
    const map = new Map()
    for (const s of samples || []) {
      if (s.name && s.category) map.set(s.name, s.category)
    }
    return map
  })()

  const sampleOptions = (() => {
    const set = new Set()
    for (const s of samples || []) {
      // 已选分类时只列出该分类下的样品；未选分类则全部列出
      if (getTopStatus(s) !== 'abandoned' && s.name && (!category || s.category === category)) set.add(s.name)
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'zh'))
  })()

  // 候选按关键字过滤（不分大小写，按中文名匹配）
  const pickKwTrim = pickKw.trim().toLowerCase()
  const pickedOptions = pickKwTrim
    ? sampleOptions.filter((n) => n.toLowerCase().includes(pickKwTrim))
    : sampleOptions

  if (!open) return null

  const save = () => {
    if (!name.trim()) { show('请输入产品名称', 'error'); return }
    if (isNew) {
      const pid = addProduct({ name: name.trim(), brand: '', category })
      setProductGroup(pid, picked)
      show('产品已添加', 'success')
    } else {
      updateProduct(product.id, { name: name.trim(), brand: product.brand || '', category })
      setProductGroup(product.id, picked)
      show('产品信息已更新', 'success')
    }
    onClose()
  }

  const doDelete = () => {
    deleteProduct(product.id)
    setDelOpen(false)
    onClose()
    show('已删除', 'success')
  }

  return (
    <>
      <div className="pcv-overlay" onClick={onClose}>
        <div className="pcv-dialog" onClick={(e) => e.stopPropagation()}>
          <div className="pcv-dialog-h">
            <span>{isNew ? '添加产品' : '编辑产品'}</span>
            <div className="pcv-spacer" />
            <button className="pcv-dialog-x" title="关闭" onClick={onClose}>×</button>
          </div>

          <div className="pcv-dialog-b">
            <div className="pcv-field-label">产品名称 <span style={{ color: '#b96a66' }}>*</span></div>
            <input
              className="pcv-input"
              style={{ width: '100%' }}
              placeholder="例如：补水喷雾"
              value={name}
              onChange={(e) => setName(e.target.value)}
              autoFocus
              onKeyDown={(e) => { if (e.key === 'Enter') save() }}
            />

            <div className="pcv-field-label" style={{ marginTop: 16 }}>
              {isNew ? '从样品库多选（共用同一份文案）' : '关联样品（多选：共用同一份文案）'}
              <span style={{ fontWeight: 400, color: '#9aa0a9', marginLeft: 6 }}>
                （已选 {picked.length} 个 · 也可直接在上面手动输入）
              </span>
            </div>
            <input
              className="pcv-input"
              style={{ width: '100%' }}
              placeholder="输入几个字筛一下，例如「湿巾」"
              value={pickKw}
              onChange={(e) => setPickKw(e.target.value)}
            />
            <div className="pcv-picker">
              {sampleOptions.length === 0 ? (
                <span style={{ fontSize: 12, color: '#9aa0a9' }}>样品库暂无非放弃产品</span>
              ) : pickedOptions.length === 0 ? (
                <span style={{ fontSize: 12, color: '#9aa0a9' }}>
                  没有匹配「{pickKw.trim()}」的样品 —— 上面直接手动输入这个名字即可
                </span>
              ) : (
                pickedOptions.map((n) => (
                  <button
                    key={n}
                    className={`pcv-flag${picked.includes(n) ? ' on' : ''}`}
                    onClick={() => {
                      togglePick(n)
                      // 勾选样品名时自动带出它的分类；查不到就保留当前分类
                      const c = categoryByName.get(n)
                      if (c) setCategory(c)
                    }}
                  >{n}</button>
                ))
              )}
            </div>
            {pickKwTrim && pickedOptions.length > 0 && (
              <div style={{ fontSize: 11, color: '#9aa0a9', marginTop: 6 }}>
                匹配 {pickedOptions.length} / {sampleOptions.length} 个
              </div>
            )}

            <div className="pcv-field-label" style={{ marginTop: 18 }}>分类（选填）</div>
            <div className="pcv-catpick">
              {CATEGORIES.map((c) => (
                <button key={c} className={category === c ? 'on' : ''} onClick={() => setCategory(c)}>{c}</button>
              ))}
            </div>
          </div>

          <div className="pcv-dialog-f">
            {!isNew && (
              <button
                className="pcv-btn pcv-btn-ghost"
                style={{ color: '#b96a66', borderColor: 'rgba(185, 106, 102, 0.35)' }}
                onClick={() => setDelOpen(true)}
              >删除该产品</button>
            )}
            <div className="pcv-spacer" />
            <button className="pcv-btn pcv-btn-ghost" onClick={onClose}>取消</button>
            <button className="pcv-btn" onClick={save}>保存</button>
          </div>
        </div>
      </div>

      <ConfirmModal
        open={delOpen}
        onClose={() => setDelOpen(false)}
        onConfirm={doDelete}
        title="删除产品"
        message="确定删除该产品及其所有文案吗？此操作不可撤销。"
        confirmText="删除"
      />
    </>
  )
}
