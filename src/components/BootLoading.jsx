import { createPortal } from 'react-dom'
import { useStore } from '../store'

// 首屏加载遮罩：应用刚打开、数据就绪前盖住页面，双端通用。
export function BootLoading() {
  const { loading } = useStore()
  if (!loading) return null
  return createPortal(
    <div className="boot-mask">
      <span className="boot-spinner" />
      <span className="boot-title">加载中…</span>
    </div>,
    document.body,
  )
}
