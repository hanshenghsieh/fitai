import { restaurantItemReview } from '@/lib/nutrition/restaurant-item-review'
import { PUBLIC_FOOD_QUERY_MAX_LENGTH } from '@/lib/public-food-preview'
import { kitchenPortionClarification } from '@/lib/nutrition/p0-common-foods/portion-from-query'
import { measuredRecipeForQuery } from '@/lib/nutrition/home-cooked/measured-recipe'
import { searchPublicFoods } from '@/lib/public-food-search'

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  const query = body && typeof body === 'object' && 'query' in body && typeof body.query === 'string' ? body.query.trim() : ''
  if (!query || query.length > PUBLIC_FOOD_QUERY_MAX_LENGTH) return Response.json({ error: `請輸入 1 到 ${PUBLIC_FOOD_QUERY_MAX_LENGTH} 字的食材、份量或品牌品名。` }, { status: 400 })
  const results = searchPublicFoods(query)
  const restaurant = results.length ? null : restaurantItemReview(query)
  const clarification = results.length ? undefined : restaurant?.message ?? measuredRecipeForQuery(query)?.clarification ?? kitchenPortionClarification(query) ?? undefined
  return Response.json({ results, clarification, choices: restaurant?.choices.length ? restaurant.choices : undefined }, { headers: { 'Cache-Control': 'no-store' } })
}
