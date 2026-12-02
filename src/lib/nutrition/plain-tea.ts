// These are brewed tea bases. A brand, fruit, milk, tea leaves or an instant mix is a different product.
const teaLabel = /^(無糖|未加糖|不加糖|沒加糖|沒有加糖|含糖|有糖|加糖|微糖|少糖|半糖|全糖)?(紅茶|綠茶|烏龍茶|麥茶)(無糖|未加糖|不加糖|沒加糖|沒有加糖|含糖|有糖|加糖|微糖|少糖|半糖|全糖)?$/u

export function plainTeaDescription(raw: string) {
  if (!raw.includes('茶')) return null
  const name = raw.normalize('NFKC').replace(/[\s()]/gu, '')
    .replace(/^(?:自行沖泡|自己沖泡|自己泡|自家沖泡|自泡|現泡|手沖)(?:的)?/u, '')
    .replace(/^[冰熱]/u, '').replace(/茶湯/u, '茶')
  const match = name.match(teaLabel)
  if (!match || (match[1] && match[3])) return null
  const sweetness = match[1] ?? match[3]
  return { name: match[2]!, sweetness, unsweetened: !!sweetness && /^(?:無糖|未加糖|不加糖|沒加糖|沒有加糖)$/u.test(sweetness) }
}
