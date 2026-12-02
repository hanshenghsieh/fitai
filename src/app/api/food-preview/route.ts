import { kitchenPortionClarification } from '@/lib/nutrition/p0-common-foods/portion-from-query'
import { measuredRecipeForQuery } from '@/lib/nutrition/home-cooked/measured-recipe'
import { searchPublicFoods } from '@/lib/public-food-search'

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  const query = body && typeof body === 'object' && 'query' in body && typeof body.query === 'string' ? body.query.trim() : ''
  if (!query || query.length > 100) return Response.json({ error: '請輸入 1 到 100 字的食物或品牌名稱。' }, { status: 400 })
  const results = searchPublicFoods(query)
  const clarification = results.length ? undefined : measuredRecipeForQuery(query)?.clarification ?? kitchenPortionClarification(query) ?? undefined
  return Response.json({ results, clarification }, { headers: { 'Cache-Control': 'no-store' } })
}
