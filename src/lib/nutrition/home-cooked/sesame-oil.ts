import { isEstimatedFoodQuantity, readFoodQuantity } from '../food-quantity'

export const pureSesameOilNames = ['純芝麻油', '純芝麻香油', '100%芝麻油', '100%芝麻香油', '100%純芝麻油', '純黑芝麻油']

// Products sold as 芝麻香油 can contain soybean oil. A generic label needs the bottle's ingredient list.
export function sesameOilReview(query: string) {
  if (!/香油|調[和合].*芝麻|芝麻.*調[和合]/u.test(query)) return null
  const quantity = readFoodQuantity(query)
  const name = (quantity?.name ?? query).normalize('NFKC').replace(/\s+/gu, '')
  const unspecified = /^(?:芝麻)?香油$/u.test(name)
  const blend = /^(?:調[和合](?:芝麻香油|芝麻油|香油)|(?:芝麻|芝麻香油|香油)調[和合]油)$/u.test(name)
  if (!unspecified && !blend) return null
  const amount = quantity ? ' ' + (isEstimatedFoodQuantity(query) ? '約' : '') + quantity.token : ''
  const pure = '純芝麻油' + amount
  const hint = blend ? '請依這瓶調和油的成分與營養標示記錄。'
    : '請確認瓶身成分。若只有芝麻油，可選「' + pure + '」；若還有大豆油或其他油，請依這瓶調和油的營養標示。'
  return { message: hint + (quantity ? ' 已收到用量 ' + quantity.token + '。' : ''),
    choices: unspecified ? [{ name: pure, query: pure }] : [] }
}
