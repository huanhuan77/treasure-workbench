import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router-dom'
import { useToast } from '../../components/Toast'
import { ConfirmModal } from '../../components/Modal'
import { getStoredToken } from '../../utils/cloudBackup'
import { syncAll } from '../../utils/sync'
import { useStore } from '../../store'


// PC 全站的云备份条（数据备份 / 同步 / 恢复）
//
// 关于「数据怎么没同步」：本机数据在 localStorage，手机在另一台设备的 localStorage，
// 两者之间没有实时通道 —— 只有点「同步」才会跟 GitHub Gist 做一次
// 读 → 按 id 合并 → 写回。所以「手机刚记完，PC 刷新看不到」是符合预期的。
// 这里加了**自动同步**兜底：进入 PC 版、以及切回这个标签页时，只要有 Token 且
// 距上次自动同步超过 AUTO_SYNC_GAP，就静默同步一次（合并逻辑不会覆盖任一端数据）。
const AUTO_SYNC_GAP = 60 * 1000
const LAST_AUTO_KEY = 'pc_auto_sync_at'

export function CloudActions({ vertical = false }) {
  const navigate = useNavigate()
  const { show } = useToast()
  // 取几个高频模块的本机条数：同步后用于提示「哪一块变了 / 什么都没变」，
  // 便于一眼分辨「没拉到」和「拉到了但页面被筛选挡住」
  const { applySyncResult, todos, publishRecords, samples, orders, transactions } = useStore()
  const [syncing, setSyncing] = useState(false)
  const [manualSyncing, setManualSyncing] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const [confirmRestore, setConfirmRestore] = useState(false)

  // 上次同步时间（用于按钮 tooltip，让「有没有同步过」可见）
  const [lastSyncAt, setLastSyncAt] = useState(() => {
    const t = Number(localStorage.getItem(LAST_AUTO_KEY) || 0)
    return t > 0 ? new Date(t) : null
  })
  const syncingRef = useRef(false)
  // 静默自动同步在途时，用户又手动点了同步：记下待跑，等在途那次结束后再补一次手动同步
  const pendingManualRef = useRef(false)

  const requireToken = () => {
    const tk = getStoredToken()
    if (!tk) {
      show('请先在「数据备份」页填写 GitHub Token', 'error')
      navigate('/backup')
      return ''
    }
    return tk
  }

  // silent=true 时不弹成功 toast（自动同步不该每次都打断视线），失败也只在控制台记一笔
  const runSync = useCallback(async ({ silent }) => {
    const tk = getStoredToken()
    // 原来没 Token 时静默 return —— 用户点了「同步」什么都不发生，很容易误判成
    // 「同步了但数据没过来」。手动点的时候必须明确说清楚。
    if (!tk) {
      if (!silent) {
        show('还没填 GitHub Token，无法同步（去「备份与同步」页填写）', 'error')
        navigate('/pc/backup')
      }
      return
    }
    if (syncingRef.current) {
      // 已有一次同步在跑（多半是进页面的静默自动同步）：手动点击不能被吞掉，
      // 先挂上遮罩并记为待跑，等在途那次结束后补跑一次手动同步。
      if (!silent) {
        pendingManualRef.current = true
        setManualSyncing(true)
      }
      return
    }
    syncingRef.current = true
    // 同步状态照样要能看见，但不能一打开就挂着「同步中…」好几秒：
    // 手动点同步立刻显示；自动同步等 1.2 秒才显示 —— 正常几百毫秒就完成时不闪，
    // 真拖慢了（网络差/数据大）仍会亮「同步中…」，让人知道它还在跑。
    let autoIndicatorTimer = null
    if (!silent) {
      setSyncing(true)
      setManualSyncing(true)
    } else {
      autoIndicatorTimer = setTimeout(() => setSyncing(true), 1200)
    }
    try {
      const gistId = localStorage.getItem('backup_gist_id')
      const before = {
        todos: (todos || []).length,
        publishRecords: (publishRecords || []).length,
        samples: (samples || []).length,
        orders: (orders || []).length,
        transactions: (transactions || []).length,
      }
      const result = await syncAll(tk, gistId)
      if (result.gistId) localStorage.setItem('backup_gist_id', result.gistId)
      const merged = result.merged?.['blogger_workbench_data_v1'] || {}
      // skipped：云端与本机都无变化，syncAll 已直接返回本机数据，不必整组替换
      if (!result.skipped) applySyncResult(merged)
      const now = Date.now()
      localStorage.setItem(LAST_AUTO_KEY, String(now))
      setLastSyncAt(new Date(now))

      if (!silent) {
        // 摘要：哪几块条数变了（手机刚记的待办、发布记录等会体现在这里）
        const names = { todos: '待办', publishRecords: '发布记录', samples: '样品', orders: '出单', transactions: '收支' }
        const diffs = Object.keys(names)
          .filter((k) => (merged[k] || []).length !== before[k])
          .map((k) => `${names[k]} ${before[k]}→${(merged[k] || []).length}`)
        if (diffs.length) show(`✅ 同步完成：${diffs.join('、')}`, 'success')
        else if (result.hasChanges) show('✅ 同步完成：云端有更新，但待办/发布记录等条数未变', 'success')
        else show('✅ 已是最新：云端与本机条数一致（若手机刚记的没过来，说明手机那次同步没上传成功）', 'error')
      }
    } catch (e) {
      if (!silent) show('同步失败：' + e.message, 'error')
    } finally {
      if (autoIndicatorTimer) clearTimeout(autoIndicatorTimer)
      syncingRef.current = false
      setSyncing(false)
      if (pendingManualRef.current) {
        pendingManualRef.current = false
        // 在途的静默同步结束了，补上用户刚才手动点的那次（遮罩保持到这次跑完）
        runSync({ silent: false })
      } else if (!silent) {
        // 只有手动那次负责收掉遮罩，静默同步不能顺手关掉用户看到的遮罩
        setManualSyncing(false)
      }
    }
  }, [applySyncResult, show, navigate, todos, publishRecords, samples, orders, transactions])

  const handleSync = () => runSync({ silent: false })

  // 自动同步：首次进入 + 切回标签页（浏览器最小化/切走再回来）时，间隔超过 5 分钟才真正跑
  useEffect(() => {
    const maybeAutoSync = () => {
      if (!getStoredToken()) return
      const last = Number(localStorage.getItem(LAST_AUTO_KEY) || 0)
      if (Date.now() - last < AUTO_SYNC_GAP) return
      runSync({ silent: true })
    }
    maybeAutoSync()
    const onVisible = () => { if (document.visibilityState === 'visible') maybeAutoSync() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)
    // 页面一直开着（没有切走/切回）时也每分钟拉一次，手机端刚同步过来的数据能自动出现在电脑上
    const poll = setInterval(() => { if (document.visibilityState === 'visible') maybeAutoSync() }, 60 * 1000)
    return () => {
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
      clearInterval(poll)
    }
  }, [runSync])

  // 全局 loading 期间锁定页面滚动
  useEffect(() => {
    if (!manualSyncing) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = prev }
  }, [manualSyncing])

  const handleRestore = async () => {
    const tk = getStoredToken()
    setConfirmRestore(false)
    if (!tk) {
      show('请先在「数据备份」页填写 GitHub Token', 'error')
      navigate('/backup')
      return
    }
    setRestoring(true)
    try {
      const { restoreBackup } = await import('../../utils/cloudBackup')
      const { count } = await restoreBackup(tk)
      show(`已恢复 ${count} 个模块，正在刷新…`, 'success')
      setTimeout(() => window.location.reload(), 800)
    } catch (e) {
      show('恢复失败：' + e.message, 'error')
    } finally {
      setRestoring(false)
    }
  }

  const syncTitle = lastSyncAt
    ? `上次同步：${lastSyncAt.toLocaleString('zh-CN', { hour12: false })}（切回本页或超过 5 分钟会自动同步）`
    : '本机还没同步过，点一下把手机端的数据合并过来'

  return (
    <>
      {/* vertical：放在左侧边栏底部，三个按钮竖排、等宽（用户要求「放侧边栏」）。
          默认横排（用于顶栏场景）。 */}
      <div className={`pcv-globalactions${vertical ? ' pcv-globalactions--side' : ''}`}>
        {/* 「备份与同步」= 跳 PC 版备份页（用户要求：不再弹诊断弹窗，
            也不再跳手机版 /backup）。诊断弹窗挪到那个页面上的「查看同步诊断」按钮。 */}
        <button
          className="pcv-btn pcv-btn-ghost"
          style={vertical ? { width: '100%', justifyContent: 'center' } : undefined}
          onClick={() => navigate('/pc/backup')}
          title="打开数据备份页"
        >
          备份与同步
        </button>
        <button
          className="pcv-btn pcv-btn-ghost"
          style={vertical ? { width: '100%', justifyContent: 'center' } : undefined}
          disabled={syncing}
          onClick={handleSync}
          title={syncTitle}
        >
          {syncing ? '同步中…' : '🔄 同步'}
        </button>
        <button
          className="pcv-btn pcv-btn-ghost"
          style={vertical ? { width: '100%', justifyContent: 'center' } : undefined}
          disabled={restoring}
          onClick={() => setConfirmRestore(true)}
        >
          {restoring ? '恢复中…' : '📥 恢复'}
        </button>
      </div>

      {/* ⚠️ 必须 portal 到 body：这组按钮现在渲染在**侧边栏**里，
          .pcv-side 是 sticky、.pcv-root 又是 overflow:hidden，
          直接挂弹窗会被裁在侧栏内、且被主内容盖住（点「备份与同步」只看到页面变灰、弹窗不见）。 */}
      {createPortal(
        <>
          {/* 手动同步时的全局 loading 遮罩：覆盖整页、禁止操作，静默自动同步不弹 */}
          {manualSyncing && (
            <div className="pcv-overlay pcv-sync-mask">
              <div className="pcv-sync-loading">
                <span className="pcv-sync-spinner" />
                <span className="pcv-sync-loading-title">同步中…</span>
                <span className="pcv-sync-loading-sub">正在与云端合并数据，请稍候</span>
              </div>
            </div>
          )}
          <ConfirmModal
            open={confirmRestore}
            onClose={() => setConfirmRestore(false)}
            onConfirm={handleRestore}
            title="从云端恢复"
            message="会用云端备份覆盖本机全部数据（产品、样品、收支、投资、日历等），本机未上传的内容会丢失。恢复后页面会自动刷新，确定继续？"
            confirmText="覆盖并恢复"
            danger
          />
        </>,
        document.body,
      )}
    </>
  )
}
