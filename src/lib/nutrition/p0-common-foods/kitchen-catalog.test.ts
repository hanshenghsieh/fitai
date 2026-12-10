import { applyFoodRecordToLog, patchFoodRecordOnLog } from './apply-to-log'
import { previewPhotoIngredients } from '../photo-ingredient-correction'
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

describe('TFDA edible eggs and seafood from the public ingredient catalogue', () => {
  // TFDA dataset 8543, per-100-g heat, crude protein, total carbohydrate, crude fat, sodium.
  const samples = [
    ['茶葉蛋', 'K01121', 145, 13.7, 2.2, 9.1, 444],
    ['滷蛋', 'K01201', 184, 16.4, 4.6, 11.1, 1156],
    ['鴨蛋', 'K0200101', 187, 13.1, 0.2, 14.4, 149],
    ['皮蛋', 'K0213101', 164, 12.8, 2.7, 11.4, 590],
    ['鹹蛋', 'K0214102', 183, 13.7, 0.8, 13.8, 2068],
    ['蒸蛋', 'K01503', 64, 5.3, 2.2, 4.6, 151],
    ['電鍋蒸蛋（蛋水等重）', 'K0150303', 80, 5.8, 1.3, 6.0, 62],
    ['市售蒸蛋', 'K0150301', 32, 3.6, 3.4, 1.8, 327],
    ['土魠魚', 'J0414301', 193, 18.7, 0, 12.5, 52],
    ['虱目魚', 'J04010', 179, 21.8, 0.2, 9.5, 41],
    ['虱目魚肚', 'J0401201', 342, 17.4, 0, 29.6, 47],
    ['旗魚', 'J0414901', 111, 26, 0.8, 0, 36],
    ['鱸魚', 'J04044', 98, 19.9, 0.9, 1.5, 62],
    ['章魚', 'J3500201', 61, 13, 0.9, 0.6, 230],
  ] as const
  it('matches the analyzed sample and nutrients across lookup, public preview, and measured ingredient logging', () => {
    for (const [name, sample, kcal, protein, carbs, fat, sodium] of samples) {
      const query = name + '100g'
      const hit = searchFoodMenu(query)[0]
      const preview = searchPublicFoods(query)[0]
      const portion = preview?.portions[preview.initialIndex]
      const record = wholeFoodSearchCandidates(query)[0]
      assert.deepEqual([hit?.calories, hit?.protein_g, hit?.carbs_g, hit?.fat_g], [kcal, protein, carbs, fat], name)
      assert.deepEqual([portion?.calories, portion?.protein_g, portion?.carbs_g, portion?.fat_g], [kcal, protein, carbs, fat], name)
      assert.ok(record?.nutrition_source?.includes('TFDA ' + sample + ' '), name)
      assert.deepEqual([record.macros.calories, record.macros.protein, record.macros.carbs, record.macros.fat, record.macros.sodium], [kcal, protein, carbs, fat, sodium], name)
    }
  })

  it('uses the measured weight of each egg and preserves fish cut, raw/cooked state, and recipe distinctions', () => {
    for (const [query, kcal] of [
      ['茶葉蛋2顆', 149], ['滷蛋2顆', 159], ['皮蛋1顆', 102], ['鹹蛋1顆', 108], ['鴨蛋1顆', 125],
      ['生虱目魚肚45g', 154], ['生鱸魚125g', 123], ['生章魚70g', 43], ['蛋水等重蒸蛋150g', 120],
    ] as const) {
      const preview = searchPublicFoods(query)[0]!
      assert.equal(preview.portions[preview.initialIndex]?.calories, kcal, query)
      assert.equal(wholeFoodSearchCandidates(query)[0]?.macros.calories, kcal, query)
    }
    for (const [query, rejected] of [
      ['香煎土魠魚100g', 'sf-tfda-mackerel'], ['熟虱目魚肉100g', 'sf-tfda-milkfish'],
      ['蛤蜊蒸蛋100g', 'me-tfda-steamed'], ['生鹹鴨蛋100g', 'me069'], ['鹹蛋黃100g', 'me069'],
    ]) assert.ok(!wholeFoodSearchCandidates(query!).some(hit => hit.id === 'wholefood-' + rejected), query)
    assert.equal(searchFoodMenu('皮蛋50g＋油3g')[0]?.calories, 109)
  })
})

it('keeps whole-pot shares and gross weights out of individual edible-weight records', () => {
  for (const [query, hint] of [
    ['好市多帶皮烤雞炊飯，整鍋我吃了1/4，雞汁和雞肉重量不清楚', /整鍋.*雞汁/],
    ['蘑菇雞肉炊飯我吃了四分之一', /整鍋/],
    ['帶骨雞腿100g', /去骨.*是否吃皮/], ['雞腿肉含骨100克', /去骨/],
    ['帶殼蛤蜊100g', /去殼/], ['牛小排（帶骨）100g', /去骨/],
    ['去骨牛小排燒烤片（熟重）150g', /去骨生重/], ['牛小排燒烤片150g', /生重或熟重/],
  ] as const) {
    assert.deepEqual(searchFoodMenu(query), [], query)
    assert.deepEqual(searchPublicFoods(query), [], query)
    assert.deepEqual(wholeFoodSearchCandidates(query), [], query)
    assert.match(kitchenPortionClarification(query) ?? '', hint, query)
    const photo = previewPhotoIngredients(query)
    assert.match('hint' in photo ? photo.hint : '', hint, query)
  }
  const partial = previewPhotoIngredients('白米200g＋好市多帶皮烤雞＋雞汁，整鍋吃1/4')
  assert.match('hint' in partial ? partial.hint : '', /烤雞去骨.*可食重量/)
  for (const [query, kcal] of [
    ['去皮烤雞胸肉（熟重）150g', 248], ['去皮烤雞胸肉150克熟重', 248],
    ['去骨去皮雞腿肉（生）100g', 165], ['去骨去皮雞腿肉（熟）100g', 209],
    ['去殼蛤蜊肉（生）100g', 37], ['去骨牛小排燒烤片（生重）150g', 435],
    ['烤雞炊飯：乾白米300g＋熟雞胸肉150g＋水450ml，我吃了1/4', 336],
  ] as const) {
    const hit = searchFoodMenu(query)[0]
    assert.equal(hit?.calories, kcal, query)
    const preview = searchPublicFoods(query)[0]
    assert.equal(preview?.portions[preview.initialIndex]?.calories, kcal, query)
    const photo = previewPhotoIngredients(query)
    assert.equal('candidate' in photo && photo.candidate.macros.calories, kcal, query)
  }
})

it('separates corn cob weights from raw and cooked edible kernels and matches weighed pizza by crust', () => {
  for (const query of ['帶心玉米 49g', '帶芯水煮甜玉米49克', '整根玉米100g', '玉米棒49g']) {
    assert.match(kitchenPortionClarification(query) ?? '', /玉米粒重量/, query)
    assert.deepEqual(searchFoodMenu(query), [], query)
    assert.deepEqual(wholeFoodSearchCandidates(query), [], query)
    assert.ok('hint' in previewPhotoIngredients(query), query)
  }
  for (const [query, kcal, protein, carbs, fat, sample] of [
    ['生甜玉米粒49g', 52, 1.6, 8.7, 1.2, '8543'], ['水煮玉米粒49g', 47, 1.7, 10.3, 0.7, '169999'],
    ['起司披薩35g', 93, 4, 11.7, 3.4, '173292'], ['一般起司披薩70克', 186, 8, 23.3, 6.8, '173292'],
    ['厚皮起司披薩35g', 95, 3.8, 11.6, 3.7, '173293'], ['薄皮起司披薩35g', 106, 4.5, 10.9, 4.9, '173294'],
  ] as const) {
    const photo = previewPhotoIngredients(query)
    assert.ok('candidate' in photo, query)
    const { macros, nutrition_source_url } = photo.candidate
    assert.deepEqual([macros.calories, macros.protein, macros.carbs, macros.fat], [kcal, protein, carbs, fat], query)
    const publicResult = searchPublicFoods(query)[0]!
    assert.equal(publicResult.portions[publicResult.initialIndex]?.calories, kcal, query)
    assert.ok(nutrition_source_url?.includes(sample), query)
    assert.ok(publicResult.sourceUrl?.includes(sample), query)
    if (query.includes('披薩')) assert.match(publicResult.detail, /USDA.*品牌.*包裝.*食譜/)
  }
  for (const query of ['芝心起司披薩35g', '好市多起司披薩35g', '玉米起司披薩35g', '培根起司披薩35g']) {
    assert.deepEqual(searchFoodMenu(query), [], query)
    assert.deepEqual(wholeFoodSearchCandidates(query), [], query)
    const photo = previewPhotoIngredients(query)
    assert.match('hint' in photo ? photo.hint : '', /品牌或包裝/, query)
  }
})

it('keeps all weighed ingredients, sodium and exact sample provenance in family recipes', () => {
  const redPepper = 33, yellowPepper = 28, orangePepper = 35
  const mixedKcal = Math.round((redPepper + yellowPepper + orangePepper) / 3 * 0.40 + 11 * 0.60 + 122 * 0.01 + 884 * 0.05)
  const tests = [
    ['彩椒40克＋西芹60克＋蒜頭1克＋橄欖油5克＋鹽0.5克', mixedKcal, 247],
    ['涼拌西芹：西芹80g＋黃甜椒25g＋蒜末2g＋橄欖油3g＋食鹽0.3g', 45, 186],
    ['雙蔬菇菇炊飯：乾白米120g＋鴻喜菇90g＋胡蘿蔔35g＋水200ml，分成兩份', 239, undefined],
    ['熟蛋白96g＋熟青花菜88.78g＋橄欖油2.22g', 109, 200],
    ['辣椒醬5g＋鹽0.5g', 4, 441], // TFDA P1003201 + USDA 02047, weighed separately.
  ] as const
  for (const [q, kcal, sodium] of tests) {
    const hit = searchFoodMenu(q)[0]!
    const publicResult = searchPublicFoods(q)[0]!
    const shown = publicResult.portions[publicResult.initialIndex]!
    const photo = previewPhotoIngredients(q)
    assert.ok('candidate' in photo, q)
    assert.deepEqual([hit.calories, shown.calories, photo.candidate.macros.calories], [kcal, kcal, kcal], q)
    assert.deepEqual([hit.sodium_mg, shown.sodium_mg, photo.candidate.macros.sodium], [sodium, sodium, sodium ?? null], q)
  }
  const detail = searchFoodMenu(tests[0][0])[0]!.sourceLabel!
  for (const token of ['紅黃橙等重','E7500201','E7500301','E7500401','E3700301','E2100101','USDA 04053','鹽 0.5克','USDA 02047']) {
    assert.ok(detail.includes(token), token)
  }
  const chicken = '生白米160克＋去骨雞腿肉400克＋鴻喜菇100克＋玉米筍95克＋胡蘿蔔20克＋娃娃菜100克＋牛番茄100克，我吃一半'
  assert.deepEqual(searchFoodMenu(chicken), [])
  assert.match(kitchenPortionClarification('去骨雞腿肉400克') ?? '', /是否吃皮.*生重或熟重/)
  assert.match(kitchenPortionClarification('娃娃菜100克') ?? '', /白菜芽.*抱子芥菜/)
  const resolved = chicken.replace('去骨雞腿肉','生去骨去皮雞腿肉').replace('娃娃菜','白菜芽')
  const result = searchFoodMenu(resolved)[0]!
  assert.equal(result.calories, 677)
  assert.equal(result.sodium_mg, 162)
  for (const sample of ['I0404501','G1900101','E1300201','E02001','E3300201','E7400101']) assert.ok(result.sourceLabel?.includes(sample), sample)
  assert.equal(searchFoodMenu('水煮蛋白96克')[0]?.calories, 59)
  assert.equal(searchFoodMenu('生蛋白96克')[0]?.calories, 48)
})

it('retains reference-based or explicitly entered sodium when saving a single weighed ingredient', () => {
  const query = '食鹽0.5g'
  const salt = resolveP0FoodByLabel(query)!
  const draft = foodRecordDraftForQuery(salt, query)
  const logged = applyFoodRecordToLog(salt, draft)
  assert.equal(logged.sodium_mg, 194)
  const entry = { id: 'salt', name: '鹽', calories: 0, protein_g: 0, logged_at: '', user_declared: true, source: 'search' } as const
  assert.equal(patchFoodRecordOnLog(entry, salt, { ...draft, amount: 1 }).sodium_mg, 388)
  assert.equal(applyFoodRecordToLog(salt, { ...draft, sauceLevel: 'normal' }).sodium_mg, undefined)
  assert.equal(applyFoodRecordToLog(salt, { ...draft, manualOverride: { sodium_mg: 187 } }).sodium_mg, 187)
})

it('does not replace a pan-cooked egg white with a whole egg', () => {
  for (const q of ['炒蛋白96g', '煎雞蛋白96克＋橄欖油2g', '炒蛋清48g']) {
    const photo = previewPhotoIngredients(q)
    assert.deepEqual(searchFoodMenu(q), [], q)
    assert.match('hint' in photo ? photo.hint : '', /生蛋白克數及實際用油/, q)
  }
  assert.equal(searchFoodMenu('生蛋白100g＋油3g')[0]?.calories, 77)
})

it('asks for the dry weight in rice cups and retains an explicitly measured mass and cooked bowl size', () => {
  for (const query of ['乾白米2米杯＋水360ml，分4份', '乾白米2杯', '生白米2量米杯', '糙米一電鍋米杯', '乾白米360ml']) {
    assert.deepEqual(searchFoodMenu(query), [], query)
    const photo = previewPhotoIngredients(query)
    assert.match('hint' in photo ? photo.hint : '', /下鍋前乾米的實秤克數/, query)
  }
  for (const query of ['白飯2米杯', '熟白飯一杯', '熟糙米飯1量米杯']) {
    assert.deepEqual(searchFoodMenu(query), [], query)
    const photo = previewPhotoIngredients(query)
    assert.match('hint' in photo ? photo.hint : '', /實際吃下的熟飯克數/, query)
  }
  for (const [query, kcal] of [
    ['乾白米2米杯（實秤310g）＋水360ml，分4份', 283],
    ['熟白飯2米杯（實秤200g）', 260], ['熟糙米飯1量米杯（實秤200g）', 246],
    ['乾白米2杯（實秤310g）', 1132], ['乾白米310g＋水360ml，分4份', 283], ['熟白飯2碗', 390],
  ] as const) {
    const hit = searchFoodMenu(query)[0]!
    assert.equal(hit.calories, kcal, query)
    const result = previewPhotoIngredients(query)
    assert.equal('candidate' in result && result.candidate.macros.calories, kcal, query)
  }
})
