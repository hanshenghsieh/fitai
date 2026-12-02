import { readFoodQuantity } from './food-quantity'
import { normalizeP0Name } from './p0-common-foods/normalize'

/** These names refer to different preparations or samples. Only the person eating can choose. */
export function foodSampleChoices(query: string) {
  const quantity = readFoodQuantity(query)
  const name = normalizeP0Name(quantity?.name ?? query)
  if (/^(?:雞)?蛋(?:白|清)$/u.test(name)) return {
    choices: ['生蛋白', '水煮蛋白'], ids: ['me-tfda-raw-white', 'me-tfda-cooked-white'],
    hint: '請註明蛋白是生重或熟重，例如「生蛋白 100g」或「水煮蛋白 100g」。',
  }
  if (/^(?:原味)?(?:杏仁|扁桃仁|扁桃仁杏仁|杏仁扁桃仁)$/u.test(name)) return {
    choices: ['生杏仁', '無鹽乾烤杏仁'], ids: ['ns001', 'usda-almond-dry-roasted'],
    hint: '請確認是生杏仁或無鹽乾烤杏仁。加鹽或調味款可依包裝標示。',
  }
  if (/^(?:豬)?培根(?:片)?$/u.test(name)) return {
    choices: ['生豬培根', '平底鍋煎豬培根'], ids: ['usda-bacon-uncooked', 'usda-bacon-pan-fried'],
    hint: '請選秤重時的狀態：烹調前，或平底鍋煎熟後。其他製法可依包裝標示。',
  }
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
