import { searchPublicFoods } from '@/lib/public-food-search'

export async function POST(request: Request) {
  const body: unknown = await request.json().catch(() => null)
  const query = body && typeof body === 'object' && 'query' in body && typeof body.query === 'string' ? body.query.trim() : ''
  if (!query || query.length > 100) return Response.json({ error: '請輸入 1 到 100 字的食物或品牌名稱。' }, { status: 400 })
  return Response.json({ results: searchPublicFoods(query) }, { headers: { 'Cache-Control': 'no-store' } })
}
