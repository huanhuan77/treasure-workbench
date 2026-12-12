import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store'
import { useToast } from '../components/Toast'
import { Field, inputStyle, btnPrimary, btnGhost, glassStyle } from '../components/Modal'
import { getTopStatus } from '../utils/sampleStatus'

import { CATEGORIES } from '../utils/categories'

function PageHeader({ title, onBack }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: '12px', padding: 'calc(12px + var(--safe-top)) 8px 12px', borderBottom: '1px solid rgba(0,0,0,0.04)' }}>
      <button onClick={onBack} style={{ width: '44px', height: '44px', borderRadius: '50%', border: 'none', background: 'rgba(244,114,182,0.08)', color: 'var(--primary)', fontSize: '22px', cursor: 'pointer', flexShrink: 0 }}>‹</button>
      <h1 style={{ margin: 0, fontSize: '17px', fontWeight: 700, color: 'var(--text-main)' }}>{title}</h1>
    </div>
  )
}

export function NewProductPage() {
  const navigate = useNavigate()
  const { addProduct, setProductGroup, samples } = useStore()
  const { show } = useToast()
  const [name, setName] = useState('')
  const [brand, setBrand] = useState('')
  const [category, setCategory] = useState('')
  const [showSamplePicker, setShowSamplePicker] = useState(false)
  const [pickKw, setPickKw] = useState('')
  const [picked, setPicked] = useState([])

  const togglePick = (n) => setPicked((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n]))

  // 样品库中"非放弃状态"的样品名（去重）；选了分类后只显示该分类下的样品
  const sampleOptions = (() => {
    const set = new Set()
    for (const s of samples || []) {
      if (getTopStatus(s) !== 'abandoned' && s.name) {
        if (!category || s.category === category) set.add(s.name)
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'zh'))
  })()
  // 再按关键字筛一下（不分大小写，按中文名匹配）
  const pickedOptions = (() => {
    const kw = pickKw.trim().toLowerCase()
    return kw ? sampleOptions.filter((n) => n.toLowerCase().includes(kw)) : sampleOptions
  })()

  const handleSave = () => {
    if (!name.trim()) { show('请输入产品名称', 'error'); return }
    const pid = addProduct({ name: name.trim(), brand: brand.trim(), category })
    setProductGroup(pid, picked)
    show('产品已添加', 'success')
    navigate('/products')
  }

  return (
    <div className="app-container">
      <PageHeader title="添加产品" onBack={() => navigate('/products')} />
      <div style={{ padding: '16px', maxWidth: '100%', boxSizing: 'border-box' }}>
        <div style={{ ...glassStyle, padding: '16px', overflowX: 'hidden' }}>
        <Field label="产品名称" required>
          <input style={inputStyle} placeholder="例如：补水喷雾" value={name} onChange={e => setName(e.target.value)} autoFocus />
          <div style={{ marginTop: '6px', display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' }}>
            <button type="button" onClick={() => setShowSamplePicker((v) => !v)} style={{
              padding: '4px 10px', borderRadius: '999px', fontSize: '11px', fontWeight: 600,
              border: '1px solid rgba(244,114,182,0.35)', background: showSamplePicker ? 'rgba(244,114,182,0.12)' : '#fff',
              color: 'var(--primary)', cursor: 'pointer',
            }}>📋 从样品库多选</button>
            <span style={{ fontSize: '11px', color: 'var(--text-sub)' }}>已选 {picked.length} 个 · 共用文案</span>
          </div>
          {showSamplePicker && (
            <div style={{
              marginTop: '6px', padding: '8px', maxHeight: '180px', overflowY: 'auto',
              background: '#fff', border: '1px solid rgba(0,0,0,0.08)', borderRadius: '10px',
              display: 'flex', flexWrap: 'wrap', gap: '6px',
            }}>
              <input
                style={{ ...inputStyle, flex: '1 1 100%', minHeight: 36, fontSize: 13 }}
                placeholder="输入几个字筛一下，例如「湿巾」"
                value={pickKw}
                onChange={(e) => setPickKw(e.target.value)}
              />
              {pickedOptions.length === 0 ? (
                <span style={{ fontSize: '12px', color: 'var(--text-sub)', padding: '6px' }}>
                  {sampleOptions.length === 0 ? '样品库暂无非放弃产品' : '没有匹配「' + pickKw.trim() + '」的样品'}
                </span>
              ) : pickedOptions.map((n) => {
                const on = picked.includes(n)
                return (
                  <button key={n} type="button" onClick={() => {
                    togglePick(n)
                    const hit = (samples || []).find((x) => x.name === n)
                    if (hit && hit.category) setCategory(hit.category)
                  }} style={{
                    fontSize: '12px', fontWeight: 600, padding: '4px 10px', borderRadius: '999px',
                    border: '1px solid rgba(244,114,182,0.35)',
                    background: on ? 'rgba(244,114,182,0.12)' : '#fff',
                    color: on ? 'var(--primary)' : 'var(--text-main)', cursor: 'pointer',
                  }}>{n}</button>
                )
              })}
            </div>
          )}
        </Field>
        <Field label="分类（选填）">
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {CATEGORIES.map(c => (
              <button key={c} onClick={() => setCategory(c)} style={{
                padding: '10px 8px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, border: '2px solid',
                borderColor: category === c ? 'var(--primary)' : 'rgba(0,0,0,0.06)',
                background: category === c ? 'rgba(244,114,182,0.08)' : '#fff',
                color: category === c ? 'var(--primary)' : 'var(--text-sub)',
                boxShadow: category === c ? '0 4px 12px rgba(244,114,182,0.2)' : 'none',
                transition: 'all 0.15s',
              }}>{c}</button>
            ))}
          </div>
        </Field>
        </div>
        <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
          <button style={{ ...btnGhost, border: "1.5px solid rgba(0,0,0,0.1)", background: "#f9fafb" }} onClick={() => navigate('/products')}>取消</button>
          <button style={{ ...btnPrimary, flex: 1 }} onClick={handleSave}>保存</button>
        </div>
      </div>
    </div>
  )
}

export function EditProductPage() {
  const navigate = useNavigate()
  const { products, samples, updateProduct, deleteProduct, setProductGroup } = useStore()
  const { show } = useToast()
  // 从 URL 拿 id: /product/:id/edit
  const id = window.location.hash.match(/\/product\/([^/]+)\/edit/)?.[1]
  const product = id ? products.find(p => p.id === id) : null

  const [name, setName] = useState(product?.name || '')
  const [brand, setBrand] = useState(product?.brand || '')
  const [category, setCategory] = useState(product?.category || '')
  const [pickKw, setPickKw] = useState('')
  // 已选成员：编辑时取当前共享组的所有成员
  const [picked, setPicked] = useState(() => {
    if (!product) return []
    const memberIds = product?._memberIds || []
    return products.filter((p) => memberIds.includes(p.id)).map((p) => p.name)
  })

  const togglePick = (n) => setPicked((prev) => (prev.includes(n) ? prev.filter((x) => x !== n) : [...prev, n]))

  // 可关联的样品（非放弃）；已选分类时只列该分类下的
  const sampleOptions = (() => {
    const set = new Set()
    for (const s of samples || []) {
      if (getTopStatus(s) !== 'abandoned' && s.name && (!category || s.category === category)) set.add(s.name)
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'zh'))
  })()
  // 再按关键字筛一下
  const pickedOptions = (() => {
    const kw = pickKw.trim().toLowerCase()
    return kw ? sampleOptions.filter((n) => n.toLowerCase().includes(kw)) : sampleOptions
  })()
  const categoryOf = (n) => (samples || []).find((x) => x.name === n)?.category || ''

  if (!product) {
    return (
      <div className="app-container">
        <PageHeader title="编辑产品" onBack={() => navigate('/products')} />
        <div style={{ padding: '16px', textAlign: 'center', color: 'var(--text-sub)' }}>产品不存在</div>
      </div>
    )
  }

  const handleSave = () => {
    if (!name.trim()) { show('请输入产品名称', 'error'); return }
    updateProduct(id, { name: name.trim(), brand: brand.trim(), category })
    setProductGroup(id, picked)
    show('产品信息已更新', 'success')
    navigate(-1)
  }

  const handleDelete = () => {
    if (confirm('确定删除该产品及其所有文案吗？')) {
      deleteProduct(id)
      show('已删除', 'success')
      navigate('/products')
    }
  }

  return (
    <div className="app-container">
      <PageHeader title="编辑产品" onBack={() => navigate(-1)} />
      <div style={{ padding: '16px', maxWidth: '100%', boxSizing: 'border-box' }}>
        <div style={{ ...glassStyle, padding: '16px', overflowX: 'hidden' }}>
        <Field label="产品名称" required>
          <input style={inputStyle} value={name} onChange={e => setName(e.target.value)} autoFocus />
          <div style={{ marginTop: '6px', display: 'flex', alignItems: 'center', gap: '6px' }}>
            <span style={{ fontSize: '11px', color: 'var(--text-sub)' }}>已选 {picked.length} 个 · 共用文案</span>
          </div>
          <input
            style={{ ...inputStyle, marginTop: '6px', minHeight: 36, fontSize: 13 }}
            placeholder="输入几个字筛样品，例如「湿巾」"
            value={pickKw}
            onChange={(e) => setPickKw(e.target.value)}
          />
          <div style={{ marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {pickedOptions.length === 0 ? (
              <span style={{ fontSize: '12px', color: 'var(--text-sub)' }}>
                {sampleOptions.length === 0 ? '样品库暂无非放弃产品' : '没有匹配「' + pickKw.trim() + '」的样品'}
              </span>
            ) : pickedOptions.map((n) => {
              const on = picked.includes(n)
              return (
                <button key={n} type="button" onClick={() => {
                  togglePick(n)
                  const c = categoryOf(n)
                  if (c) setCategory(c)
                }} style={{
                  fontSize: '12px', fontWeight: 600, padding: '4px 10px', borderRadius: '999px',
                  border: '1px solid rgba(244,114,182,0.35)',
                  background: on ? 'rgba(244,114,182,0.12)' : '#fff',
                  color: on ? 'var(--primary)' : 'var(--text-main)',
                  cursor: 'pointer',
                }}>{n}</button>
              )
            })}
          </div>
        </Field>
        <Field label="分类（选填）">
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            {CATEGORIES.map(c => (
              <button key={c} onClick={() => setCategory(c)} style={{
                padding: '10px 8px', borderRadius: '10px', fontSize: '14px', fontWeight: 600, border: '2px solid',
                borderColor: category === c ? 'var(--primary)' : 'rgba(0,0,0,0.06)',
                background: category === c ? 'rgba(244,114,182,0.08)' : '#fff',
                color: category === c ? 'var(--primary)' : 'var(--text-sub)',
                boxShadow: category === c ? '0 4px 12px rgba(244,114,182,0.2)' : 'none',
                transition: 'all 0.15s',
              }}            >{c}</button>
            ))}
          </div>
        </Field>
        </div>
        <div style={{ display: 'flex', gap: '10px', marginTop: '8px' }}>
          <button style={{ ...btnGhost, color: '#fb7185' }} onClick={handleDelete}>删除</button>
          <button style={{ ...btnGhost, border: "1.5px solid rgba(0,0,0,0.1)", background: "#f9fafb" }} onClick={() => navigate(-1)}>取消</button>
          <button style={{ ...btnPrimary, flex: 1 }} onClick={handleSave}>保存</button>
        </div>
      </div>
    </div>
  )
}
