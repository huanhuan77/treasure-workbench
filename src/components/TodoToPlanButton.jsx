import { useEffect, useState } from 'react'
import { useToast } from './Toast'
import { isLinked, toggleTodoInToday } from '../utils/dailyPlanLink'

// 待办行内的「加入今日计划」按钮：点一下把这条待办写进今天的计划，再点一下移除。
// 状态跟着 daily_plan_v1 走（跨页 / 跨标签页改动都监听），不自己存一份。
// compact=true 用于总览卡片里的小行；false 用于待办管理页里更完整的按钮。
//
// 注意：总览卡里整行是可点的（点空白跳待办页），这里必须 stopPropagation，
// 否则加计划会把页面一起跳走。
export function TodoToPlanButton({ todo, compact = false }) {
  const { show } = useToast()
  const [linked, setLinked] = useState(() => isLinked(todo?.id))

  useEffect(() => {
    const reload = () => setLinked(isLinked(todo?.id))
    reload()
    window.addEventListener('dailyPlanUpdated', reload)
    window.addEventListener('storage', reload)
    window.addEventListener('focus', reload)
    return () => {
      window.removeEventListener('dailyPlanUpdated', reload)
      window.removeEventListener('storage', reload)
      window.removeEventListener('focus', reload)
    }
  }, [todo?.id])

  const onClick = (e) => {
    e.stopPropagation()
    const r = toggleTodoInToday(todo)
    if (r === 'error') {
      show('本地存储写入失败，请重试', 'error')
      return
    }
    setLinked(r === 'added')
    show(r === 'added' ? '已加入今日计划' : '已从今日计划移除', 'success')
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={onClick}
        title={linked ? '点一下从今日计划移除' : '点一下加入今日计划（今天）'}
        style={{
          flexShrink: 0, padding: '1px 6px', borderRadius: 6, cursor: 'pointer',
          border: linked ? '1px solid #a7f3d0' : '1px solid rgba(217,100,143,0.35)',
          background: linked ? '#ecfdf5' : '#fff',
          color: linked ? '#059669' : '#d9648f',
          fontSize: 11, fontWeight: 600, lineHeight: 1.6, whiteSpace: 'nowrap',
        }}
      >{linked ? '✓ 今日' : '＋ 今日'}</button>
    )
  }

  return (
    <button
      type="button"
      onClick={onClick}
      title={linked ? '点一下从今日计划移除' : '点一下加入今日计划（今天）'}
      style={{
        flexShrink: 0, padding: '4px 10px', borderRadius: 8, cursor: 'pointer',
        border: linked ? '1px solid #a7f3d0' : '1px solid rgba(217,100,143,0.4)',
        background: linked ? '#ecfdf5' : '#fff',
        color: linked ? '#059669' : '#d9648f',
        fontSize: 12, fontWeight: 600, whiteSpace: 'nowrap',
      }}
    >{linked ? '✓ 已在今日' : '＋ 今日计划'}</button>
  )
}
