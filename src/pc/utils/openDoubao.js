// 复制文案后自动打开豆包网页版（仅 PC 端使用，手机版不调用）。
//
// 顺序很重要：必须**先写剪贴板，成功后再开新标签**。
// 反过来先 window.open 会立刻把焦点切到新标签，原页面失去焦点后
// navigator.clipboard.writeText 会报 "Document is not focused"，复制就失败了。
// 剪贴板写入通常几毫秒就 resolve，仍在浏览器允许弹窗的用户手势有效期内，
// 所以紧接着 window.open 不会被弹窗拦截；万一被拦截（返回 null）则提示手动打开。
export const DOUBAO_URL = 'https://www.doubao.com/chat/'

export function openDoubao() {
  try {
    return !!window.open(DOUBAO_URL, '_blank')
  } catch (e) {
    return false
  }
}
