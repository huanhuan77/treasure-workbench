import { StrictMode, Component } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// 首屏兜底脚本重试时会临时给 URL 加 ?r=<时间戳> 绕过 CDN/浏览器对 index.html 的缓存。
// 资源加载起来后立刻把它抹掉，地址栏干净、分享链接也不带脏参数。
try {
  const u = new URL(window.location.href)
  if (u.searchParams.has('r')) {
    u.searchParams.delete('r')
    window.history.replaceState(null, '', u.pathname + (u.search ? u.search : '') + (u.hash || ''))
  }
} catch (e) { /* 忽略 */ }

// 全局错误边界：页面渲染出错时显示错误信息而不是白屏
class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null } }
  static getDerivedStateFromError(error) { return { error } }
  componentDidCatch(error, info) {
    console.error('渲染错误:', error, info)
    const msg = String((error && error.message) || error)
    if (/dynamically imported module|Importing a module script failed|Loading chunk/i.test(msg)) {
      try {
        if (!sessionStorage.getItem('chunk_reload:boundary')) {
          sessionStorage.setItem('chunk_reload:boundary', '1')
          setTimeout(() => window.location.reload(), 50)
        }
      } catch (e) {}
    }
  }
  componentDidMount() { try { sessionStorage.removeItem('chunk_reload:boundary') } catch (e) {} }
  render() {
    if (this.state.error) {
      const msg = String(this.state.error?.message || this.state.error)
      const hash = typeof window !== 'undefined' ? (window.location.hash || '(无)') : ''
      return (
        <div style={{ padding: '40px 20px', textAlign: 'center', fontFamily: 'system-ui' }}>
          <div style={{ fontSize: '40px', marginBottom: '12px' }}>⚠️</div>
          <h2 style={{ fontSize: '16px', margin: '0 0 8px', color: '#333' }}>页面出错了</h2>
          <p style={{ fontSize: '13px', color: '#666', margin: '0 0 6px', wordBreak: 'break-all' }}>{msg}</p>
          {/* 带上当前路由，方便排查是哪个页面崩的 */}
          <p style={{ fontSize: '12px', color: '#999', margin: '0 0 16px', wordBreak: 'break-all' }}>出错页面：{hash}</p>
          <div style={{ display: 'flex', gap: '10px', justifyContent: 'center' }}>
            <button onClick={() => { this.setState({ error: null }); window.location.reload() }} style={{
              padding: '10px 24px', border: 'none', borderRadius: '10px', background: 'linear-gradient(135deg,#f472b6,#ec4899)', color: '#fff', fontSize: '14px', fontWeight: 600, cursor: 'pointer',
            }}>重新加载</button>
            <button onClick={() => { this.setState({ error: null }); window.location.hash = '#/'; window.location.reload() }} style={{
              padding: '10px 24px', border: '1px solid #ddd', borderRadius: '10px', background: '#fff', color: '#333', fontSize: '14px', fontWeight: 600, cursor: 'pointer',
            }}>回到首页</button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

const BUILD_ID_KEY = 'app_build_id'

// 启动成功即清掉首屏兜底的自动重试计数，避免下次启动继承「已重试 3 次」状态
try { sessionStorage.removeItem('boot_retry_n') } catch (e) { /* 隐私模式忽略 */ }

// 一次性清理：灵感搜索功能已下线，把它的本地数据一并删掉（用户确认「连本地数据一起清」）。
// 必须用标记位保证只执行一次 —— 否则以后若重新上线该功能，每次启动都会把新数据抹掉。
// 云端那份由 utils/sync.js 的 SYNC_KEYS 摘掉该键后，下次同步即随之覆盖。
const INSPIRATION_CLEAN_FLAG = 'cleanup_inspiration_removed_v1'
try {
  if (!localStorage.getItem(INSPIRATION_CLEAN_FLAG)) {
    localStorage.removeItem('blogger_inspiration_v1')
    localStorage.setItem(INSPIRATION_CLEAN_FLAG, '1')
  }
} catch (e) { /* 隐私模式等场景忽略 */ }

// 一次性清理：日历（日记）与英语单词功能已下线，按用户要求把它们的本地数据一并删掉。
// 同样用标记位保证只跑一次，日后若重新上线这两个功能，不会被反复清空。
// 云端那份：这两个键已经从 KEYS / SYNC_KEYS 摘掉，之后任何一次备份或同步都不会再带上。
const CAL_WORDS_CLEAN_FLAG = 'cleanup_calendar_words_removed_v1'
try {
  if (!localStorage.getItem(CAL_WORDS_CLEAN_FLAG)) {
    localStorage.removeItem('blogger_calendar_v1')
    localStorage.removeItem('cet_words_done_v1')
    localStorage.removeItem('cet_words_batch_v1')
    localStorage.removeItem('cet_words_last_study')
    localStorage.setItem(CAL_WORDS_CLEAN_FLAG, '1')
  }
} catch (e) { /* 隐私模式等场景忽略 */ }

// 本页面实际加载的是哪一版代码（构建时由 vite 注入），用来和线上的 version.json 对比
const RUNNING_BUILD = typeof __BUILD_ID__ !== 'undefined' ? String(__BUILD_ID__) : ''

// 检测构建版本：跑的代码版本 ≠ 线上版本 → 清缓存 + 注销 Service Worker + 硬刷新。
// 注意不能只比 localStorage 里记的 buildId —— 那次自动刷新若被 CDN 缓存挡住（拿回的还是旧文件），
// 记录却已经写成新版本，之后就会一直判定「已是最新」，手机端永远卡在旧页面（用户遇到的就是这个）。
// 所以现在每次都拿「实际运行的版本」比；最多自动刷 2 次，避免缓存死死卡住时无限刷新。
// 带时间戳的强制刷新：普通 reload 会命中浏览器/CDN 对 index.html 的缓存，
// 结果又是旧包（手机上就一直「没改」）。加 ?r= 让它当成新地址重新取，刷完 main.jsx 会把参数抹掉。
function bustReload() {
  try {
    const u = new URL(location.href)
    u.searchParams.set('r', String(Date.now()))
    location.replace(u.toString())
  } catch (e) { location.reload() }
}

export async function checkForUpdate(force = false) {
  try {
    const base = import.meta.env.BASE_URL || ''
    const fallbackBase = location.pathname.replace(/[^/]*$/, '')
    const ts = '_=' + Date.now()

    let data
    for (const prefix of [base, fallbackBase]) {
      try {
        const res = await fetch(prefix + 'version.json?' + ts)
        if (res.ok) { data = await res.json(); break }
      } catch (_) { /* 继续试下一个 */ }
    }
    if (!data || !data.buildId) return 'error'

    if (data.buildId === RUNNING_BUILD) {
      try { sessionStorage.removeItem('update_reload_n') } catch (e) {}
      localStorage.setItem(BUILD_ID_KEY, data.buildId)
      return force ? 'latest' : 'ok'
    }

    let n = 0
    try { n = Number(sessionStorage.getItem('update_reload_n') || 0) || 0 } catch (e) {}
    if (n >= 3) return 'stale'   // 强制刷新三次还是旧文件：交回界面提示用户手动清缓存
    try { sessionStorage.setItem('update_reload_n', String(n + 1)) } catch (e) {}
    localStorage.setItem(BUILD_ID_KEY, data.buildId)
    try {
      if ('caches' in window) caches.keys().then((keys) => keys.forEach((k) => caches.delete(k)))
      if ('serviceWorker' in navigator) navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()))
    } catch (_) {}
    setTimeout(bustReload, 300)
    return 'reloading'
  } catch (e) {
    return 'error'
  }
}

checkForUpdate()

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)