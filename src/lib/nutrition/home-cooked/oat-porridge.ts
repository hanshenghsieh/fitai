import { isEstimatedFoodQuantity, readFoodQuantity } from '../food-quantity'
import { normalizeP0Name } from '../p0-common-foods/normalize'

const porridge = /^(?:原味|無糖|加糖|含糖|甜|加奶|(?:全脂|低脂|脫脂)?(?:牛奶|鮮奶|牛乳)|奶香|豆漿|燕麥奶)*燕麥(?:片)?粥(?:(?:加(?:了|入)?|含|配|[+])?(?:牛奶|鮮奶|牛乳|奶|豆漿|燕麥奶|砂糖|白糖|糖|蜂蜜)|熟重|成品重?)*$/u
const milk = /奶|牛乳|豆漿/u
const sweetened = /甜|含糖|加(?:了|入)?(?:白糖|砂糖|糖)|蜂蜜/u
const plainOats = '清水煮燕麥粥'
const recipeTitle = '燕麥粥配方：'

export function oatPorridgeReview(query: string) {
  if (!query.includes('燕麥') || !query.includes('粥')) return null
  const amount = readFoodQuantity(query)
  const name = normalizeP0Name(amount?.name ?? query)
  const dish = name.replace(/^(?:自製|自煮)的?/u, '').replace(/^(?:煮熟|煮好|熟|用?清水煮|水煮)的?/u, '')
  if (!porridge.test(dish)) return null
  const hasAdditions = milk.test(dish) || sweetened.test(dish)
  if (!hasAdditions && [plainOats, '水煮燕麥粥', '用清水煮的燕麥粥'].includes(name)) return null

  // In “燕麥粥加牛奶100g” the measurement may belong to the milk.
  const ingredientWeight = /(?:加|配|含)(?:了|入)?(?:牛奶|鮮奶|牛乳|奶|豆漿|砂糖|白糖|糖|蜂蜜)\s*[\d０-９]/u.test(query)
  const cookedGrams = amount?.unit === 'g' && amount.value > 0 && !ingredientWeight && !isEstimatedFoodQuantity(query) ? amount : null
  const weight = cookedGrams ? ' ' + cookedGrams.token : ''
  const message = hasAdditions
    ? '有加奶或糖時，請填整鍋用料、煮好後的總重及吃下的熟重。'
    : '這份燕麥粥是只用清水煮的嗎？有加奶、糖或其他食材時，可填自己的配方。'
  const choices = hasAdditions ? [] : [{ name: plainOats + weight, query: plainOats + weight }]
  const ingredients = ['乾燕麥片＿g']
  if (!hasAdditions || milk.test(dish)) ingredients.push('奶品名稱＿g')
  if (!hasAdditions || sweetened.test(dish)) ingredients.push(dish.includes('蜂蜜') ? '蜂蜜＿g' : '白砂糖＿g')
  const recipe = recipeTitle + ingredients.join('＋') + '，成品總重＿g，吃' + (cookedGrams?.token ?? '＿g')
  choices.push({ name: '填我的燕麥粥配方', query: recipe })
  const weightHint = cookedGrams ? ' 已保留吃下的熟重 ' + cookedGrams.token + '。'
    : amount ? ' 已看到 ' + amount.token + '，請確認吃下的成品熟重（克）。' : ''
  return { message: message + weightHint, choices }
}

export function incompleteOatRecipe(query: string) {
  return query.startsWith(recipeTitle) && (query.includes('＿') || query.includes('奶品名稱'))
    ? '請在輸入框把每個「＿」換成實際用量，奶品名稱可填全脂鮮奶或自己的品項。刪除沒用的食材，成品總重請填整鍋煮好後不含鍋的重量。'
    : null
}
