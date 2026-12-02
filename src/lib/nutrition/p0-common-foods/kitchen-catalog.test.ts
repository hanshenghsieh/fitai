import { tofuPortionChoices } from '../tofu-portion-choices'
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { searchFoodMenu } from '../../food-search'
import { searchPublicFoods } from '../../public-food-search'
import { wholeFoodSearchCandidates } from '../search-v2/whole-food-candidates'
import { calculateFoodRecordNutrition } from './calculate'
import { foodRecordDraftForQuery, kitchenPortionClarification } from './portion-from-query'
import { resolveP0FoodByLabel } from './resolve-p0-food'

describe('weighed home ingredients through search, saved portions, and public previews', () => {
  for (const [query, kcal] of [
    ['台灣白飯（白米加水1.1倍）100克', 183], ['熟白飯100克', 130], ['鴻喜菇100克', 30], ['油菜100克', 13], ['生去皮雞腿肉100g', 165], ['乾白米100克', 365], ['台灣鯛魚片（生）100g', 109], ['板豆腐150g', 144], ['嫩豆腐150g', 80], ['去殼蛤蜊肉80g', 30], ['去骨牛小排（生）220g', 638], ['油豆腐100g', 160], ['青江菜100g', 13], ['蘆筍100g', 22], ['柳橙100g', 47], ['烤馬鈴薯100g', 93],
    ['生雞蛋2顆', 143], ['全蛋液75克', 107],
    ['雞胸肉（熟）100g', 165], ['水煮雞胸肉150克', 227],
    ['義大利麵（乾）70g', 260], ['義大利麵（熟）140g', 221],
    ['水煮地瓜150g', 114], ['馬鈴薯（水煮）120g', 104],
    ['橄欖油一茶匙', 40], ['橄欖油一大匙', 119], ['橄欖油5g', 44],
  ] as const) {
    it(query, () => {
      const hit = searchFoodMenu(query)[0]
      const item = resolveP0FoodByLabel(query)
      assert.ok(item)
      assert.equal(hit?.p0FoodId, item.id)
      assert.equal(hit.calories, kcal)
      const saved = calculateFoodRecordNutrition(item, foodRecordDraftForQuery(item, query))
      assert.deepEqual([saved.calories, saved.protein_g, saved.carbs_g, saved.fat_g],
        [hit.calories, hit.protein_g, hit.carbs_g, hit.fat_g])
      const preview = searchPublicFoods(query)[0]
      assert.equal(preview?.portions[preview.initialIndex]?.calories, kcal)
    })
  }

  it('keeps raw and cooked weights separate across text, photo, and the ingredient registry', () => {
    for (const q of ['生去皮雞胸肉150克', '雞胸肉（熟）150g', '紅蘿蔔80g', '綠花椰菜100g', '熟鮭魚120g']) {
      const text = searchFoodMenu(q)[0]
      const photo = wholeFoodSearchCandidates(q)[0]
      assert.ok(text && photo, q)
      assert.equal(text.calories, photo.macros.calories, q)
    }
  })

  it('keeps tofu types separate and restores leaf vegetables accidentally entered as oils and roots', () => {
    const first = (q: string) => searchFoodMenu(q)[0]!
    assert.ok(first('板豆腐150克').protein_g > first('嫩豆腐150克').protein_g)
    assert.ok(first('油菜100克').calories < 40)
    assert.ok(first('地瓜葉100克').calories < 50)
    assert.ok(first('玉米筍100克').calories < 40)
    assert.ok(first('橄欖油100克').calories > 800)
  })

  it('asks for an edible weight, cut, or cooking state when the portion cannot be known', () => {
    for (const q of ['豆漿250ml', '橄欖油一匙', '板豆腐半盒', '炒高麗菜一盤', '半片煎鮭魚', '蛤蜊含殼300g', '骰子牛220克', '牛小排燒烤片220g']) {
      assert.ok(kitchenPortionClarification(q), q)
      assert.equal(searchPublicFoods(q).length, 0, q)
    }
    for (const q of ['去殼蛤蜊肉80g', '板豆腐半盒（實秤120克）', '橄欖油一茶匙', '白飯半碗']) {
      assert.equal(kitchenPortionClarification(q), null, q)
    }
    assert.equal(wholeFoodSearchCandidates('帶殼蛤蜊200g').length, 0)
  })
})

it('retains grams while the person chooses a tofu type', () => {
  assert.deepEqual(tofuPortionChoices('豆腐 122克'), ['板豆腐 122克', '嫩豆腐 122克', '油豆腐 122克'])
  assert.deepEqual(searchFoodMenu('豆腐 122克'), [])
  assert.deepEqual(searchFoodMenu('豆腐 122克＋橄欖油3克'), [])
  assert.deepEqual(tofuPortionChoices('麻婆豆腐'), [])
  assert.deepEqual(tofuPortionChoices('122克嫩豆腐'), [])
  assert.equal(searchFoodMenu('板豆腐 122克')[0]?.calories, 117)
  assert.equal(searchFoodMenu('嫩豆腐 122克')[0]?.calories, 65)
})

it('uses food-specific TFDA nutrients rather than category serving estimates for weighed prepared foods', () => {
  for (const [query, kcal, sample] of [
    ['菠蘿麵包80克', 302, 'Q1000801'], ['肉鬆麵包100g', 429, 'Q1000501'],
    ['冷凍燕餃100g', 321, 'R6600701'], ['雞蛋豆腐122g', 96, 'R4701301'],
    ['小籠包120g', 290, 'R2301101'], ['蚵仔煎100g', 192, 'R3000301'],
    ['去湯擔仔麵200g', 248, 'R2100401'], ['肉羹塊75g', 185, 'R5900101'],
  ] as const) {
    const hit = searchFoodMenu(query)[0]!
    const pub = searchPublicFoods(query)[0]!
    assert.equal(hit.calories, kcal, query)
    assert.equal(wholeFoodSearchCandidates(query)[0]?.macros.calories, kcal, query)
    assert.match(hit.sourceLabel!, new RegExp(sample))
    assert.equal(pub.portions[pub.initialIndex].calories, kcal)
    assert.equal(pub.sourceUrl, 'https://data.gov.tw/dataset/8543')
    assert.match(pub.detail, new RegExp(sample))
  }
  assert.equal(searchFoodMenu('三杯雞1份')[0]?.categoryServingEstimate, true)
  assert.match(searchPublicFoods('三杯雞1份')[0]?.detail ?? '', /同類餐點每份粗估/)
  assert.deepEqual(searchFoodMenu('三杯雞1份＋油3g'), [])
  assert.deepEqual(searchFoodMenu('擔仔麵湯200g'), [])
})
