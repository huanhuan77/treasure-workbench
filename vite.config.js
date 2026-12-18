import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { writeFileSync, mkdirSync } from 'fs'

// 每次构建生成 dist/version.json，前端据此检测是否需要更新。
// 同一个 buildId 还会通过 define 注入代码（__BUILD_ID__），这样「页面里跑的这份代码是哪一版」
// 可以被直接读出来 —— 只比 localStorage 记录会陷入「以为已更新、其实还是旧文件」的死循环。
const BUILD_ID = String(Date.now())

function versionPlugin() {
  return {
    name: 'version-json',
    closeBundle() {
      mkdirSync('dist', { recursive: true })
      writeFileSync('dist/version.json', JSON.stringify({ buildId: BUILD_ID }))
    },
  }
}

export default defineConfig({
  base: process.env.BASE_PATH || '/',
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  plugins: [react(), versionPlugin()],
  // 拆分大 chunk 以便走 Contents API 部署（单文件 base64 限 1MB）
  build: {
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            // 图表库 / 股票行情 SDK 只在个别页面用到，单独分包，避免首屏被它们拖慢
            if (id.includes('echarts') || id.includes('zrender')) return 'vendor-charts'
            if (id.includes('stock-sdk')) return 'vendor-stock'
            // 把 react / react-dom / react-router-dom 拆出来作为 vendor
            if (id.includes('react-router')) return 'vendor-router'
            if (id.includes('react-dom') || id.includes('react/')) return 'vendor-react'
            if (id.includes('antd') || id.includes('@ant-design') || id.includes('@rc-component')) return 'vendor-antd'
            return 'vendor'
          }
          return undefined
        },
      },
    },
  },
})
