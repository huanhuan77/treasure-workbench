// 全局「隐藏账号」开关：开启后所有只读界面不展示真实账号名，统一显示星号
// 兼容旧键 samples_hide_account（样品页早期开关），新键 app_hide_accounts 全站生效
export function isAccountsHidden() {
  // 账号统一显示完整名称，不再全局隐藏
  return false
}

export function setAccountsHidden() {
  // 已停用隐藏账号，保留空实现兼容旧调用
}

// 匿名展示账号名：隐藏时统一显示星号
export function anonAccount(name, hidden) {
  if (!name || !hidden) return name || ''
  return '***'
}
