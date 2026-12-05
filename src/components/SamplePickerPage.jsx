// 全屏「选择样品」页骨架（替代弹窗，iOS 键盘/状态栏下更稳）
import { CATEGORIES } from '../utils/categories'
// 仅供需要把"选样品弹窗"升级为整页选择的表单页复用。
// 本组件只负责布局骨架（头部/搜索区/计数操作行/内容滚动/底部确定），
// 列表项与勾选逻辑由调用方以 children 传入并自行维护状态。
export function SamplePickerPage({
  title = '选择样品',
  onBack,          // 返回表单
  query,
  onQueryChange,
  placeholder = '搜索样品名称…',
  count,           // 当前已勾选数量
  showBulk,        // 是否显示 全选/清空
  onSelectAll,
  onClear,
  category,        // 当前分类筛选（''=全部分类）
  onCategoryChange,
  categoryOptions = CATEGORIES, // 分类选项，默认产品/样品共用分类
  children,        // 样品列表区
  confirmText,     // 确定按钮文案（含计数时调用方拼好）
  confirmDisabled,
  onConfirm,
  hint = '勾选后点下方「确定」写回表单，可多选',   // 头部提示（点选即生效的页面可传自己的文案）
}) {
  const backBtn = {
    width: '44px', height: '44px', borderRadius: '50%',
    background: 'rgba(255,255,255,0.6)', backdropFilter: 'blur(12px)', WebkitBackdropFilter: 'blur(12px)',
    color: 'var(--text-main)', fontSize: '20px', cursor: 'pointer',
    display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0,
  }
  const fieldBox = {
    display: 'flex', alignItems: 'center', justifyContent: 'space-between',
    width: '100%', padding: '13px 14px', borderRadius: '10px',
    background: '#fff', border: '1.5px solid rgba(0,0,0,0.08)',
    fontSize: '15px', color: 'var(--text-main)', cursor: 'pointer', boxSizing: 'border-box',
  }

  return (
    // 整页做成真正的全屏覆盖层（position:fixed + zIndex 高于底部导航）。
    // 之前用普通文档流 + zIndex:1000，底部导航（fixed, zIndex 1000）排在后面会盖住底部「完成」按钮，
    // iOS 上毛玻璃层还会把下方列表渲染成一片灰、把第一行糊住。这里改为独立全屏层 + 实色背景。
    <div className="app-container scroll-lock-page" style={{
      position: 'fixed', top: 0, right: 0, bottom: 0, left: 0,
      height: 'auto', margin: '0 auto', maxWidth: 480, zIndex: 2000,
      display: 'flex', flexDirection: 'column',
      background: 'linear-gradient(170deg, #ffe0ea 0%, #ffeef5 38%, #fff8f4 100%)',
    }}>
      {/* 全屏头部 */}
      <header style={{
        padding: 'calc(16px + var(--safe-top)) 8px 14px',
        display: 'flex', alignItems: 'center', gap: '12px', flexShrink: 0,
        borderBottom: '1px solid rgba(0,0,0,0.05)', background: '#fff6fa',
      }}>
        <button onClick={onBack} style={backBtn} aria-label="返回">‹</button>
        <div style={{ flex: 1, minWidth: 0 }}>
          <h1 style={{ margin: 0, fontSize: '18px', fontWeight: 700, color: 'var(--text-main)', lineHeight: 1.3 }}>{title}</h1>
          <div style={{ fontSize: '11px', color: '#9ca3af' }}>{hint}</div>
        </div>
      </header>

      {/* 搜索 + 操作条（固定不随列表滚）：实色背景 + 独立层级，避免 iOS 上列表内容透上来 */}
      <div style={{
        padding: '12px 8px 8px', flexShrink: 0,
        position: 'relative', zIndex: 2, background: '#fff4f8',
        boxShadow: '0 6px 10px -8px rgba(120,90,100,0.18)',
      }}>
        <input
          autoFocus
          placeholder={placeholder}
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="off"
          spellCheck={false}
          inputMode="search"
          name="q"
          style={{ ...fieldBox, borderColor: query ? 'rgba(244,114,182,0.6)' : 'rgba(0,0,0,0.08)' }}
        />
        {/* 分类筛选：单行横向滚动，不换行 */}
        {categoryOptions && categoryOptions.length > 0 && (
          <div className="hide-scrollbar" style={{
            display: 'flex', gap: '6px', marginTop: '8px', overflowX: 'auto',
            whiteSpace: 'nowrap', paddingBottom: '2px', WebkitOverflowScrolling: 'touch',
          }}>
            <button type="button" onClick={() => onCategoryChange && onCategoryChange('')} style={{
              flex: '0 0 auto', padding: '5px 12px', borderRadius: '999px', fontSize: '12px', fontWeight: 600,
              border: '1.5px solid', borderColor: !category ? 'var(--primary)' : 'rgba(0,0,0,0.06)',
              background: !category ? 'linear-gradient(135deg,#f472b6,#ec4899)' : '#fff',
              color: !category ? '#fff' : 'var(--text-sub)', cursor: 'pointer',
            }}>全部分类</button>
            {categoryOptions.map((c) => {
              const sel = category === c
              return (
                <button key={c} type="button" onClick={() => onCategoryChange && onCategoryChange(c)} style={{
                  flex: '0 0 auto', padding: '5px 12px', borderRadius: '999px', fontSize: '12px', fontWeight: 600,
                  border: '1.5px solid', borderColor: sel ? 'var(--primary)' : 'rgba(0,0,0,0.06)',
                  background: sel ? 'linear-gradient(135deg,#f472b6,#ec4899)' : '#fff',
                  color: sel ? '#fff' : 'var(--text-sub)', cursor: 'pointer',
                }}>{c}</button>
              )
            })}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: '8px', fontSize: '12px', color: 'var(--text-sub)' }}>
          <span>已勾选 <b style={{ color: 'var(--primary)' }}>{count}</b> 个</span>
          {showBulk && (
            <div style={{ display: 'flex', gap: '6px' }}>
              <button
                type="button"
                onClick={onSelectAll}
                style={{ background: 'none', border: 'none', color: 'var(--primary)', fontSize: '12px', cursor: 'pointer', padding: 0 }}
              >全选</button>
              <span style={{ color: '#d1d5db' }}>|</span>
              <button
                type="button"
                onClick={onClear}
                style={{ background: 'none', border: 'none', color: 'var(--text-sub)', fontSize: '12px', cursor: 'pointer', padding: 0 }}
              >清空</button>
            </div>
          )}
        </div>
      </div>

      {/* 列表滚动区（底部确定栏现在在容器内，不用再预留 fixed 高度） */}
      <div style={{
        flex: 1, minHeight: 0, overflowY: 'auto', padding: '6px 8px 8px',
        position: 'relative', zIndex: 1, background: 'transparent',
        WebkitOverflowScrolling: 'touch',
      }}>
        {children}
      </div>

      {/* 底部确定栏：容器内固定，落在底部导航之上（不再被导航切一半） */}
      <div style={{
        flexShrink: 0, padding: '12px 8px calc(14px + var(--safe-bottom))',
        borderTop: '1px solid rgba(0,0,0,0.05)', background: '#fffafc',
        position: 'relative', zIndex: 3,
      }}>
        <button
          type="button"
          onClick={onConfirm}
          disabled={confirmDisabled}
          style={{
            width: '100%', padding: '14px 0', borderRadius: '14px', border: 'none',
            background: confirmDisabled
              ? 'rgba(244,114,182,0.25)'
              : 'linear-gradient(135deg, #f472b6 0%, #ec4899 100%)',
            color: '#fff', fontSize: '16px', fontWeight: 700, cursor: confirmDisabled ? 'not-allowed' : 'pointer',
            boxShadow: confirmDisabled ? 'none' : '0 4px 14px rgba(244,114,182,0.3)',
          }}
        >{confirmText || '确定'}</button>
      </div>
    </div>
  )
}

export default SamplePickerPage
