import { useEffect, useRef, lazy, Suspense } from 'react'
import { HashRouter, useLocation, useNavigate } from 'react-router-dom'
import { StoreProvider, useStore } from './store'
import { ToastProvider, useToast } from './components/Toast'
import { BootLoading } from './components/BootLoading'
import { GlobalKeyboardFix } from './components/GlobalKeyboardFix'
import { BottomNav } from './components/BottomNav'
const DashboardPage = lazy(() => import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage })))
const SummaryPage = lazy(() => import('./pages/SummaryPage'))
const HomePage = lazy(() => import('./pages/HomePage').then((m) => ({ default: m.HomePage })))
const SamplesPage = lazy(() => import('./pages/SamplesPage').then((m) => ({ default: m.SamplesPage })))
const OrdersPage = lazy(() => import('./pages/OrdersPage').then((m) => ({ default: m.OrdersPage })))
const FinancePage = lazy(() => import('./pages/FinancePage').then((m) => ({ default: m.FinancePage })))
const SavingsPage = lazy(() => import('./pages/SavingsPage').then((m) => ({ default: m.SavingsPage })))
const ProductDetailPage = lazy(() => import('./pages/ProductDetailPage').then((m) => ({ default: m.ProductDetailPage })))
const SensitiveCenterPage = lazy(() => import('./pages/SensitiveCenterPage').then((m) => ({ default: m.SensitiveCenterPage })))
const DramaPage = lazy(() => import('./pages/DramaPage').then((m) => ({ default: m.DramaPage })))
const NewDramaPage = lazy(() => import('./pages/NewDramaPage').then((m) => ({ default: m.NewDramaPage })))
const BackupPage = lazy(() => import('./pages/BackupPage').then((m) => ({ default: m.BackupPage })))
const BatchImportPage = lazy(() => import('./pages/BatchImportPage').then((m) => ({ default: m.BatchImportPage })))
const EditCopyPage = lazy(() => import('./pages/EditCopyPage').then((m) => ({ default: m.EditCopyPage })))
const ReadingPage = lazy(() => import('./pages/ReadingPage').then((m) => ({ default: m.ReadingPage })))
const BrandContactsPage = lazy(() => import('./pages/BrandContactsPage').then((m) => ({ default: m.BrandContactsPage })))
const InvestmentPage = lazy(() => import('./pages/InvestmentPage').then((m) => ({ default: m.InvestmentPage })))
const NewTransactionPage = lazy(() => import('./pages/NewTransactionPage').then((m) => ({ default: m.NewTransactionPage })))
const EditTransactionPage = lazy(() => import('./pages/EditTransactionPage').then((m) => ({ default: m.EditTransactionPage })))
const NewSamplePage = lazy(() => import('./pages/NewSamplePage').then((m) => ({ default: m.NewSamplePage })))
const UncategorizedSamplesPage = lazy(() => import('./pages/UncategorizedSamplesPage').then((m) => ({ default: m.UncategorizedSamplesPage })))
const ExpiringSamplesPage = lazy(() => import('./pages/ExpiringSamplesPage').then((m) => ({ default: m.ExpiringSamplesPage })))
const LowPublishSamplesPage = lazy(() => import('./pages/LowPublishSamplesPage').then((m) => ({ default: m.LowPublishSamplesPage })))
const EditSamplePage = lazy(() => import('./pages/EditSamplePage').then((m) => ({ default: m.EditSamplePage })))
const NewProductPage = lazy(() => import('./pages/NewProductPage').then((m) => ({ default: m.NewProductPage })))
const EditProductPage = lazy(() => import('./pages/NewProductPage').then((m) => ({ default: m.EditProductPage })))
const DailyPlanPage = lazy(() => import('./pages/DailyPlanPage').then((m) => ({ default: m.DailyPlanPage })))
const TodoPage = lazy(() => import('./pages/TodoPage').then((m) => ({ default: m.TodoPage })))
const NewPublishRecordPage = lazy(() => import('./pages/NewPublishRecordPage').then((m) => ({ default: m.NewPublishRecordPage })))
const PublishRecordsPage = lazy(() => import('./pages/PublishRecordsPage').then((m) => ({ default: m.PublishRecordsPage })))
const PublishRemindersPage = lazy(() => import('./pages/PublishRemindersPage').then((m) => ({ default: m.PublishRemindersPage })))
const NewOrderPage = lazy(() => import('./pages/NewOrderPage').then((m) => ({ default: m.NewOrderPage })))
import { KeepAliveRoutes } from './components/KeepAliveRoutes'
import { useIsDesktop } from './utils/useIsDesktop'
const PcShell = lazy(() => import('./pc/PcShell').then((m) => ({ default: m.PcShell })))
const PcDashboard = lazy(() => import('./pc/pages/PcDashboard').then((m) => ({ default: m.PcDashboard })))
const PcProducts = lazy(() => import('./pc/pages/PcProducts').then((m) => ({ default: m.PcProducts })))
const PcSamples = lazy(() => import('./pc/pages/PcSamples').then((m) => ({ default: m.PcSamples })))
const PcPublishRecords = lazy(() => import('./pc/pages/PcPublishRecords').then((m) => ({ default: m.PcPublishRecords })))
const PcOrders = lazy(() => import('./pc/pages/PcOrders').then((m) => ({ default: m.PcOrders })))
const PcSensitive = lazy(() => import('./pc/pages/PcSensitive').then((m) => ({ default: m.PcSensitive })))
const PcTodos = lazy(() => import('./pc/pages/PcTodos').then((m) => ({ default: m.PcTodos })))
const PcSavings = lazy(() => import('./pc/pages/PcSavings').then((m) => ({ default: m.PcSavings })))
const PcBackup = lazy(() => import('./pc/pages/PcBackup').then((m) => ({ default: m.PcBackup })))
const PcBrands = lazy(() => import('./pc/pages/PcBrands').then((m) => ({ default: m.PcBrands })))
const PcDramas = lazy(() => import('./pc/pages/PcDramas').then((m) => ({ default: m.PcDramas })))
const PcReading = lazy(() => import('./pc/pages/PcReading').then((m) => ({ default: m.PcReading })))
const PcFinance = lazy(() => import('./pc/pages/PcFinance').then((m) => ({ default: m.PcFinance })))
const PcDaily = lazy(() => import('./pc/pages/PcDaily').then((m) => ({ default: m.PcDaily })))
const PcInvestment = lazy(() => import('./pc/pages/PcInvestment').then((m) => ({ default: m.PcInvestment })))
const PcSummary = lazy(() => import('./pc/pages/PcSummary').then((m) => ({ default: m.PcSummary })))
const QrDecodePage = lazy(() => import('./pages/QrDecodePage').then((m) => ({ default: m.QrDecodePage })))
const YearMemoPage = lazy(() => import('./pages/YearMemoPage'))

// 路由表（data 形式，供 KeepAliveRoutes 内的 useRoutes 使用）
const routes = [
  // PC 版（/pc）：与手机版同源、同 store、同 localStorage，只换一套展示层。
  // 未迁移的分区先跳回手机版页面（见 PcShell 的 NAV 配置）。
  {
    path: '/pc',
    element: <PcShell />,
    children: [
      { index: true, element: <PcDashboard /> },
      { path: 'products', element: <PcProducts /> },
      { path: 'samples', element: <PcSamples /> },
      { path: 'publish-records', element: <PcPublishRecords /> },
      { path: 'orders', element: <PcOrders /> },
      { path: 'sensitive', element: <PcSensitive /> },
      { path: 'todos', element: <PcTodos /> },
      { path: 'savings', element: <PcSavings /> },
      { path: 'brands', element: <PcBrands /> },
      { path: 'dramas', element: <PcDramas /> },
      { path: 'reading', element: <PcReading /> },
      { path: 'finance', element: <PcFinance /> },
      { path: 'daily', element: <PcDaily /> },
      { path: 'investment', element: <PcInvestment /> },
      { path: 'summary', element: <PcSummary /> },
      { path: 'backup', element: <PcBackup /> },
    ],
  },
  { path: '/', element: <DashboardPage /> },
  { path: '/summary', element: <SummaryPage /> },
  { path: '/products', element: <HomePage /> },
  { path: '/samples', element: <SamplesPage /> },
  { path: '/orders', element: <OrdersPage /> },
  { path: '/orders/new', element: <NewOrderPage /> },
  { path: '/savings', element: <SavingsPage /> },
  { path: '/finance', element: <FinancePage /> },
  { path: '/sensitive', element: <SensitiveCenterPage /> },
  { path: '/backup', element: <BackupPage /> },
  { path: '/investment', element: <InvestmentPage /> },
  { path: '/reading', element: <ReadingPage /> },
  { path: '/brands', element: <BrandContactsPage /> },
  { path: '/daily', element: <DailyPlanPage /> },
  { path: '/todos', element: <TodoPage /> },
  { path: '/publish-records', element: <PublishRecordsPage /> },
  { path: '/publish-reminders', element: <PublishRemindersPage /> },
  { path: '/publish-record/new', element: <NewPublishRecordPage /> },
  { path: '/product/new', element: <NewProductPage /> },
  { path: '/product/:id/edit', element: <EditProductPage /> },
  { path: '/batch-import/:id', element: <BatchImportPage /> },
  { path: '/copy-edit/:productId/:copyId', element: <EditCopyPage /> },
  { path: '/dramas', element: <DramaPage /> },
  { path: '/dramas/new', element: <NewDramaPage /> },
  { path: '/samples/uncategorized', element: <UncategorizedSamplesPage /> },
  { path: '/samples/expiring', element: <ExpiringSamplesPage /> },
  { path: '/samples/low-publish', element: <LowPublishSamplesPage /> },
  { path: '/samples/new', element: <NewSamplePage /> },
  { path: '/samples/:id/edit', element: <EditSamplePage /> },
  { path: '/finance/new', element: <NewTransactionPage /> },
  { path: '/finance/edit/:id', element: <EditTransactionPage /> },
  { path: '/product/:id', element: <ProductDetailPage /> },
  // 年度备忘录：独立页面，刻意不挂在 /pc 的侧边栏壳里
  { path: '/memo', element: <YearMemoPage /> },
  // 二维码解码：也是独立页面，不挂 /pc 侧边栏壳（和年度备忘录同一套处理）
  { path: '/qr', element: <QrDecodePage /> },
]

// 本次会话是否明确选择了手机版（点过 PC 版里的「切回手机版」）
function mobileForced() {
  try { return sessionStorage.getItem('pc_force_mobile') === '1' } catch (e) { return false }
}

// 启动落地：桌面宽度首次访问直接进 PC 版；手机版则强制落地「总览」，
// 忽略 URL 里的 hash（#/reading 等）。仅首次挂载执行一次，不干扰应用内导航。
function LaunchRedirect() {
  const location = useLocation()
  const navigate = useNavigate()
  const done = useRef(false)
  const isDesktop = useIsDesktop()
  useEffect(() => {
    if (done.current) return
    done.current = true
    // PC 版有自己的落地逻辑（窄屏会送回手机版），这里不插手
    if (location.pathname.startsWith('/pc')) return
    // 年度备忘录是独立页面，桌面端也要能直达，不能被弹回 /pc
    if (location.pathname === '/memo' || location.pathname === '/qr') return
    // 桌面宽度进 PC 版。本次会话点过「切回手机版」就不再跳，避免被反复弹回去
    if (isDesktop && !mobileForced()) {
      navigate('/pc', { replace: true })
      return
    }
    if (location.pathname !== '/') {
      navigate('/', { replace: true })
    }
  }, [])
  return null
}

// /pc 自带侧边栏，不要再叠一层手机版的底部导航 / 侧边栏
function MobileOnly({ children }) {
  const { pathname } = useLocation()
  return pathname.startsWith('/pc') || pathname === '/memo' || pathname === '/qr' ? null : children
}

function App() {
  return (
    <StoreProvider>
        <ToastProvider>
          <GlobalKeyboardFix />
          <BootLoading />
        <HashRouter>
          <LaunchRedirect />
          <Suspense fallback={<div style={{ minHeight: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#b9a3b0', fontSize: 13 }}>加载中…</div>}>
            <KeepAliveRoutes routes={routes} />
          </Suspense>
          <MobileOnly>
            <BottomNav />
          </MobileOnly>
        </HashRouter>
      </ToastProvider>
    </StoreProvider>
  )
}

export default App
