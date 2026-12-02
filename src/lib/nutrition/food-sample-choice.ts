import { readFoodQuantity } from './food-quantity'
import { normalizeP0Name } from './p0-common-foods/normalize'

/** These names refer to different preparations or samples. Only the person eating can choose. */
export function foodSampleChoices(query: string) {
  const quantity = readFoodQuantity(query)
  const name = normalizeP0Name(quantity?.name ?? query)
  if (['茅屋起司', '茅屋乳酪', '鄉村起司', '鄉村乳酪', 'cottagecheese'].includes(name)) return {
    choices: ['原味全脂茅屋起司', '2%低脂茅屋起司'], ids: ['da010', 'usda-cottage-2pct'],
    hint: '請看包裝，選原味全脂或 2% 低脂茅屋起司，並填吃下的克數。其他乳脂比例或口味可依自己的包裝記錄。',
  }
  if (name === '黑橄欖' || name === '黑橄榄') return {
    choices: ['罐裝熟黑橄欖'], ids: ['usda-black-olives-canned'],
    hint: '請確認是否為罐裝熟黑橄欖，填瀝掉汁液、去核後吃下的克數。若是油漬或有餡料，請依包裝標示。',
  }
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
