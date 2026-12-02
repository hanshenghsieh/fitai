import { readFoodQuantity } from './food-quantity'
import { normalizeP0Name } from './p0-common-foods/normalize'

/** These names refer to more than one TFDA sample. Only the person eating can choose. */
export function tfdaSampleChoices(query: string) {
  const quantity = readFoodQuantity(query)
  const name = normalizeP0Name(quantity?.name ?? query)
  if (name === '熟蓮藕' || name === '水煮蓮藕') return {
    choices: ['去皮浸水熟蓮藕', '水煮蓮藕切片（含檸檬酸）'],
    ids: ['tfda-b0900201', 'tfda-b0900202'],
    hint: '請依做法或包裝選「去皮浸水熟蓮藕」或「水煮蓮藕切片（含檸檬酸）」，並填熟重。',
  }
  if (/^(?:生)?(?:白精靈菇|美白菇|白玉菇)$/u.test(name)) return {
    choices: ['生長型雪白菇', '生雪白菇'],
    ids: ['tfda-raw-g0600101', 'vg094'],
    hint: '請依外觀或包裝選長型雪白菇，或雪白菇（鴻喜菇白變種），並填去基部後的生重。',
  }
}
