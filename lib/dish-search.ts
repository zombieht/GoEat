/** 保留原文供短词匹配，另用统一叫法匹配不同地区的菜名。 */
function normalizeAliases(text: string) {
  return text
    .replace(/番茄|蕃茄/g, '西红柿')
    .replace(/洋芋|马铃薯/g, '土豆')
    .replace(/圆白菜|卷心菜|高丽菜|洋白菜/g, '包菜')
    .replace(/西蓝花/g, '西兰花')
    .replace(/青江菜/g, '上海青')
    .replace(/炒鸡蛋/g, '炒蛋')
}

export function dishSearchText(text: string) {
  const original = text.normalize('NFKC').toLowerCase()
  const normalized = normalizeAliases(original)
  return original === normalized ? original : original + ' ' + normalized
}

/** 空格分词按交集搜索。支持省略“炒”或颠倒主料顺序。 */
export function dishSearchWords(query: string) {
  return normalizeAliases(query.normalize('NFKC').toLowerCase())
    .replace(/(^|\s)(鸡蛋炒?西红柿|西红柿鸡蛋)(?=\s|$)/g, '$1西红柿 蛋')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
}
