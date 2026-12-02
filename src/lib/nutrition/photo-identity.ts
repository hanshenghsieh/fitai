import { readFoodQuantity } from './food-quantity'

export const PHOTO_IDENTITY_REVIEW = '（種類待確認）'

const alternatives = /(?:或(?:者|是)?|\bor\b)\s*[^\s()，,、；;+＋]/iu
const tentativeIdentity = /^(?:也?可能(?:是|為)|疑似|疑為|看似|看起來像|類似)\s*[^\s()]/u
const identityPending = /(?:種類|品項|主體身[分份])\s*(?:仍|尚)?(?:待確認|未確認|不確定|未能確定)/u

// Optional toppings, portion uncertainty and preparation choices can qualify a known dish.
const secondaryDetail = /^(?:可(?:選|另|加|不加)|可依口味|份量|重量|用量|油量|醬量|含油量|甜度|辣度|醬料|調味料|烹調方式|烹調方法|烹調時間|米種)/u

export function photoLabelExpressesUncertainty(label: string): boolean {
  const clauses = label.normalize('NFKC').split(/[()\[\]【】,，、;；+＋]/u)
  return clauses.some(raw => {
    const clause = raw.trim()
    return !secondaryDetail.test(clause) && (isIdentityNote(clause) || alternatives.test(clause) || tentativeIdentity.test(clause) || identityPending.test(clause))
  })
}

export function isUnspecifiedFishPhoto(label: string): boolean {
  if (!label.includes('魚')) return false
  const name = (readFoodQuantity(label)?.name ?? label).normalize('NFKC').replace(/[()\s]/gu, '')
  return /^(?:熟|生|水煮|清蒸|燙|香煎|油煎|煎|烤|炸|綜合)?(?:白肉魚|魚肉|魚片|魚排|魚塊|生魚片)$/u.test(name)
}

export function photoIdentityNeedsReview(label: string): boolean {
  if (photoLabelExpressesUncertainty(label)) return true
  if (isUnspecifiedFishPhoto(label)) return true
  if (!label.includes('豆腐')) return false
  const name = (readFoodQuantity(label)?.name ?? label).normalize('NFKC').replace(/[()\s]/gu, '')
  // A browned cube can be tofu, a starchy root or another food. The cooking word does not identify it.
  return /^(?:豆腐(?:塊|丁|切塊|切丁)?|切[塊丁]豆腐|(?:香煎|乾煎|煎|烤|炸)(?:的)?(?:豆腐[塊丁]|[塊丁]狀豆腐))$/u.test(name)
}

const subject = '(?:主體(?:身[分份])?|(?:主要?|核心)?(?:食材|原料|材料|成分|配料|主料|食物|飲品)(?:的?(?:種類|類型|身[分份]|基底))?|種類|身[分份]|品項|基底)'
const uncertainty = '(?:(?:尚|仍)?(?:未(?:能)?|待|需(?:要)?|有待|無法)(?:確認|確定|辨認|辨識|辨別)|(?:尚|仍)?(?:不明(?:確)?|未知|不確定))'
const identityNote = new RegExp(`^(?:${subject}(?:為)?${uncertainty}|${uncertainty}${subject})$`, 'u')
const englishNote = /^(?:(?:main\s+)?(?:ingredients?|food\s+type|identity|drink\s+base)\s+(?:unconfirmed|unknown|uncertain|not\s+confirmed)|(?:unconfirmed|unknown|uncertain)\s+(?:main\s+)?(?:ingredients?|food\s+type|identity|drink\s+base))$/i

function isIdentityNote(text: string) {
  const note = text.trim()
  return identityNote.test(note.replace(/[\s:：]/g, '')) || englishNote.test(note)
}

// Normalize only an explicit qualifier in a food name. A comment about an
// unmeasured sauce or a nearby prop is a separate visual observation.
export function normalizePhotoIdentityLabel(label: string): string {
  const withMarkers = label.replace(/[^\S\n]*[（(【\[]([^()（）【】\[\]]{1,80})[）)】\]]/g, (original, note: string) => {
    if (isIdentityNote(note)) return PHOTO_IDENTITY_REVIEW
    const parts = note.split(/[,，、;；]/u)
    const options = parts.filter(part => !isIdentityNote(part))
    if (options.length === parts.length) return original
    return (options.length ? '（' + options.join('，') + '）' : '') + PHOTO_IDENTITY_REVIEW
  })
  if (isIdentityNote(withMarkers)) return '食物' + PHOTO_IDENTITY_REVIEW
  const normalized = withMarkers.replace(/(?:[,，、;；:：—]\s*|\s+)([^,，、;；:：—()（）]+)$/u, (original, note: string) =>
    isIdentityNote(note) ? PHOTO_IDENTITY_REVIEW : original)
  return photoIdentityNeedsReview(normalized) && !normalized.normalize('NFKC').includes('(種類待確認)')
    ? normalized + PHOTO_IDENTITY_REVIEW : normalized
}
