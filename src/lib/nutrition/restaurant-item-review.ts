import { canonicalRestaurantName, restaurantQuery } from './restaurant-query'
import { verifiedMenuChoices } from './verified-product-lookup'
import { readFoodQuantity } from './food-quantity'

export function restaurantItemReview(query: string) {
  const order = restaurantQuery(query)
  if (!order) return null
  const { store, foodName } = order
  const customized = /單點|只吃|只要|換|加點|加購|加量|加飯|減飯|少飯|去飯|無飯|不含|不吃|不要|去醬|醬另|飯少|菜多|飯多|加菜|少醬|無醬/u.test(foodName)
  if (customized) return { message: '請確認這份單點或客製餐的餐廳營養標示；也可分開輸入實際吃的食材和份量。', choices: [] }
  const portion = readFoodQuantity(foodName)
  const food = (portion?.name ?? foodName).replace(/\s+/g, '')
  const pairs = Array.from({ length: Math.max(0, food.length - 1) }, (_, i) => food.slice(i, i + 2))
  const choices = verifiedMenuChoices.filter(product => canonicalRestaurantName(product.store) === store)
    .map(product => ({ product, score: pairs.filter(pair => product.name.includes(pair)).length }))
    .filter(match => match.score >= 2)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ product }) => ({ name: product.name, query: [product.store, product.name, portion?.token].filter(Boolean).join(' ') }))
  const beverage = /茶|咖啡|拿鐵|飲品/u.test(foodName)
  return { message: choices.length ? '是哪個菜單品項？請按點餐名稱選擇。' : beverage ? '請輸入完整飲品品名、杯型和甜度，再依店家提供的每杯營養標示記錄。' : '還沒有這個品項和份量的餐廳營養標示。可輸入完整菜單品名，或分開輸入實際吃的食材和份量。', choices }
}
