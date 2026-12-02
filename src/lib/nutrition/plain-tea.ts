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

const dryLeaves = '(?:乾茶葉|茶葉乾|茶葉|紅茶葉|綠茶葉|烏龍茶葉)'
const eaten = '(?:實際吃下的|吃下的|實際吃下|吃下|有食用|全吃下)'
const discarded = '(?:泡後濾掉|泡後濾除|泡後丟棄|濾掉|濾除|未食用|未吃下)'
const eatenLeaves = new RegExp('^(?:' + eaten + dryLeaves + '|' + dryLeaves + eaten + ')$')
const discardedLeaves = new RegExp('^(?:' + discarded + dryLeaves + '|' + dryLeaves + discarded + ')$')
const unspecifiedLeaves = new RegExp('^' + dryLeaves + '$')

export function dryTeaLeafUse(raw: string): 'eaten' | 'discarded' | 'unknown' | null {
  if (!raw.includes('茶葉')) return null
  const name = raw.normalize('NFKC').replace(/[\s()]/gu, '')
  if (eatenLeaves.test(name)) return 'eaten'
  if (discardedLeaves.test(name)) return 'discarded'
  return unspecifiedLeaves.test(name) ? 'unknown' : null
}
