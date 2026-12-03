import { oatPorridgeReview } from '../home-cooked/oat-porridge'
import { sesameOilReview } from '../home-cooked/sesame-oil'
import { dryTeaLeafUse, plainTeaDescription } from '../plain-tea'
import { cookedEggWeightClarification } from '../home-cooked/cooking-adjustments'
import { isCornWithCob } from '../home-cooked/kitchen-reference-map'
import { meatWeightClarification } from '../home-cooked/meat-weight'
import { tofuPortionChoices } from '../tofu-portion-choices'
import { foodSampleChoices } from '../food-sample-choice'
import { hasUnspecifiedMarketWeight, hasWrittenFoodMeasurement, isNutritionLabelOnly, readFoodQuantity } from '../food-quantity'
import { resolveWhiteRicePortion, WHITE_RICE_CANONICAL_ID, WHITE_RICE_PORTIONS } from '../rice-portion-profile'
import { defaultFoodRecordDraft, inferPresetFromAmount } from './calculate'
import { getP0FoodByNormalizedLabel } from './catalog'
import { normalizeP0Name } from './normalize'
import type { CommonFoodItem } from './types'

/** Only apply a quantity to the food it actually describes. */
export function portionFromQuery(item: CommonFoodItem, query: string) {
  const quantity = readFoodQuantity(query)
  const isRice = item.id === WHITE_RICE_CANONICAL_ID
  if (!quantity) {
    if (!isRice) return null
    const rice = resolveWhiteRicePortion(query)
    return { amount: rice.amount, unit: 'g', label: rice.label }
  }

  const name = normalizeP0Name(quantity.name)
  if (![item.name, ...item.aliases].some(alias => normalizeP0Name(alias) === name)) return null
  const { value, unit, token } = quantity
  if (item.gramsPerPiece && (unit === '顆' || unit === '個') && item.baseUnit === 'g') {
    return { amount: value * item.gramsPerPiece, unit: 'g', label: `${token}（約 ${value * item.gramsPerPiece}g 可食部）` }
  }
  if (isRice && unit === '碗') {
    return { amount: value * WHITE_RICE_PORTIONS.bowl.amount, unit: 'g', label: token }
  }
  if ((unit === '茶匙' || unit === '大匙') && item.densityGPerMl && item.baseUnit === 'g') {
    const milliliters = value * (unit === '茶匙' ? 5 : 15)
    return { amount: Number((milliliters * item.densityGPerMl).toFixed(3)), unit: 'g', label: token }
  }
  if (unit === 'g' || unit === 'ml') {
    const knownDensity = unit === 'ml' && item.baseUnit === 'g' && item.densityGPerMl != null
    if (!knownDensity && !item.baseUnit.toLowerCase().split('/').includes(unit)) return null
    return { amount: value, unit, label: `${value}${unit}` }
  }
  if (item.defaultUnit.split('/').includes(unit)) {
    return { amount: value, unit: item.defaultUnit, label: token }
  }
  if (unit === '份') {
    return { amount: value * item.normalAmount, unit: item.defaultUnit, label: token }
  }
  return null
}

export function foodRecordDraftForQuery(item: CommonFoodItem, query: string, portion = portionFromQuery(item, query)) {
  const draft = defaultFoodRecordDraft(item)
  if (!portion) return draft
  return {
    ...draft,
    amount: portion.amount,
    unit: portion.unit,
    portionPreset: portion.unit === item.defaultUnit ? inferPresetFromAmount(item, portion.amount) : 'custom' as const,
  }
}

/** Kitchen portions with no known edible weight cannot use a default packet, fillet or plate. */
export function kitchenPortionClarification(query: string): string | null {
  if (/^(?:無糖|微糖|半糖|全糖|少糖)(?:\s*[0-9.]+\s*(?:g|ml|cc|克|公克|毫升))?$/iu.test(query.normalize('NFKC').trim())) {
    return '這是甜度，請補上飲料或食物的名稱與份量。'
  }
  if (hasUnspecifiedMarketWeight(query)) return '請註明市場重量的單位，例如「半台斤」或「半市斤」，也可以直接填可食重量的公克數。1 台斤為 600 克，1 市斤為 500 克，1 台兩為 37.5 克。'
  if (isNutritionLabelOnly(query)) return '這是營養標示。請補上食物或產品名稱，以及實際吃了幾份或幾克。'
  const quantity = readFoodQuantity(query)
  const label = (quantity?.name ?? query).normalize('NFKC').replace(/\s+/g, '')
  if (/^(?:植物性|植脂|動物性|液態|無糖|含糖|加糖|未打發|打發|噴式)*鮮奶油(?:\((?:植物性|動物性|液態|未打發|打發|加糖)\))?$/u.test(label)) {
    if (getP0FoodByNormalizedLabel(label)?.id === 'ingredient_tfda-liquid-dairy-cream-m0900301') {
      if (quantity && quantity.unit !== 'g') return `請將「${query}」換成實際加入的克數。此液態鮮奶油的參考資料按重量換算。`
    } else if (/植物性|植脂|含糖|加糖|(?<!未)打發|噴式/u.test(label)) {
      return `請依「${query}」的產品包裝與食用重量記錄。如果是自己打發，請分別填原料鮮奶油與加糖的實際克數。`
    } else {
      return `請確認「${query}」的種類。未加糖且未打發的乳脂可填「動物性液態鮮奶油」及原克數。植物性、已調甜或打發產品請按包裝品名與重量記錄。`
    }
  }
  if (/^(?:有福|得福|GELITA)?(?:乾|已?泡(?:水|軟|發)(?:後)?)?(?:吉利丁片|明膠片)(?:乾重|濕重|\((?:乾|乾重|泡軟|泡發)\))?$/iu.test(label)) {
    const dry = getP0FoodByNormalizedLabel(label)?.id.endsWith('-dry-leaf-gelatin')
    if (!dry || quantity?.unit !== 'g') {
      return `請確認「${query}」泡水前的乾重。請填「乾吉利丁片」和泡水前的實秤克數，或按包裝每片重量換算。泡軟後的重量含水。`
    }
  }
  if (label.endsWith('果醬') && !getP0FoodByNormalizedLabel(label)) {
    return `請依「${query}」的品牌與營養標示換算。自製果醬可分別填水果、糖的用量，以及整鍋成品重量與實際吃的克數。`
  }
  if (/^(?:乾)?枸杞(?:子)?(?:乾)?(?:少許|適量)?$/u.test(label)) {
    if (!quantity) return '請補上「' + label + '」的實際克數，並註明是乾重或泡發後重量。'
    if (/^枸杞(?:子)?$/u.test(label)) return '已收到「' + query + '」的用量，請註明是乾重或泡發後重量。乾貨請填「乾枸杞 ' + quantity.token + '」。'
  }
  const sesame = sesameOilReview(query)
  if (sesame) return sesame.message
  const leafUse = dryTeaLeafUse(label)
  if (leafUse === 'unknown' || leafUse === 'discarded') {
    const prompt = leafUse === 'unknown' ? '請確認茶葉是否吃下。' : '茶葉已濾掉，請改填喝下的茶湯與容量。'
    return prompt + '若只喝茶湯，可將茶葉及沖泡水改成「無糖紅茶 300ml」等實際茶湯，另外保留加糖克數。'
      + (leafUse === 'unknown' ? '如果茶葉也吃下，請填「實際吃下的乾茶葉 ' + (quantity?.token ?? '5g') + '」。' : '')
  }
  if (leafUse === 'eaten' && (!quantity || quantity.unit !== 'g')) return '請填實際吃下的乾茶葉克數。'
  if (/^(?:綜合)?(?:堅果碎|碎堅果|堅果)$/u.test(label)) {
    return '請填堅果的種類與實際克數，例如生杏仁或核桃。混合包裝可依整包的營養標示記錄。'
  }
  const tea = plainTeaDescription(label)
  if (tea && !tea.unsweetened) {
    const example = '無糖' + tea.name + (quantity?.token ?? ' 300ml')
    return tea.sweetness
      ? '不同飲料的甜度配方不同。請填實際品牌、品名及份量，或列出無糖茶底與實際加糖克數，例如「' + example + '＋白砂糖15g」。'
      : '請確認茶底是否已含糖。純茶未加糖可填「' + example + '」；另加糖請列克數，已調甜的飲料請填品牌、品名或包裝標示。'
  }
  if (quantity && ['米杯', '杯', 'ml'].includes(quantity.unit)) {
    if (/^(?:乾|生|未煮)?(?:白米|糙米|蓬萊米|在來米|米)(?:乾重|生重)?$/.test(label)) {
      return '量米杯和一般杯量的是體積。請補下鍋前乾米的實秤克數，杯數可保留，例如「乾白米 2 米杯（實秤 310g）」。水量與分幾份另列。'
    }
    if (/^(?:熟|煮熟)?(?:白飯|白米飯|糙米飯|米飯)(?:熟重)?$/.test(label)) {
      return '量杯量的是體積。請補實際吃下的熟飯克數，例如「熟白飯 2 米杯（實秤 200g）」。'
    }
  }
  if (/蛋白|蛋清/.test(label)) {
    const eggWhite = cookedEggWeightClarification(query)
    if (eggWhite) return eggWhite
  }
  if (/^(?:生|熟)?娃娃菜(?:[（(](?:生|熟)[）)])?$/.test(label)) return '「娃娃菜」也可能指兩種不同蔬菜。葉片包成小白菜形可填「白菜芽」，一顆顆芽球可填「抱子芥菜」，並保留原克數和生熟。'
  if (!quantity && /^(?:鹽|一般食鹽|食鹽|精鹽)$/.test(label)) return '請填實際加入的食鹽克數，例如「食鹽 0.5克」。'
  if (/^(?:原味|無糖)?(?:乳清(?:蛋白(?:粉)?)?|蛋白粉|高蛋白粉|乳清高蛋白)(?:粉末)?$/u.test(label)) {
    return '請填乳清或蛋白粉的品牌、品名和喝了幾份。若依包裝記錄，請區分每份粉末重量與每份蛋白質克數。'
  }
  const oats = oatPorridgeReview(query)
  if (oats) return oats.message
  const choice = foodSampleChoices(query)
  if (choice) return choice.hint
  if (label.includes('龍鬚菜')) return '請看包裝或確認植物名稱。「龍鬚菜」可能指隼人瓜苗或蘆筍，請填實際食材、生熟與可食重量。'
  if (isCornWithCob(label)) return '這是連玉米芯的重量。請另填吃下的玉米粒重量，或用整段重量減去剩下的芯重，並註明生熟。'
  if (/^(?:甜|黃甜)?玉米粒$/.test(label)) return '請註明生熟與已去芯的玉米粒重量，例如「生甜玉米粒 49g」或「水煮玉米粒 49g」。'
  if (quantity && /(?:起司|乳酪|芝士).*?[披比]薩|[披比]薩.*?(?:起司|乳酪|芝士)/u.test(label) && !getP0FoodByNormalizedLabel(label)) {
    return '請使用這款披薩的品牌或包裝營養標示，或填實際食譜。原味起司可選「一般起司披薩」、「厚皮起司披薩」或「薄皮起司披薩」及吃下的克數。'
  }
  if (tofuPortionChoices(query).length) return '請選豆腐種類，例如板豆腐、嫩豆腐或油豆腐。'
  if (/炊飯|整鍋|全鍋/.test(label) || /^(?:一鍋|整鍋)?[0-9一二兩三四五六七八九十]+人份.+/.test(label)) {
    return '請填整鍋的食材用量，並註明吃了幾份。例如「乾白米 300g＋熟雞胸肉 150g＋水 450ml，分 4 份」。有用雞油、雞汁或醬料也請列出。'
  }
  if (/^(?:(?:一|1)?[大小]?碗)?(?:蛤[蜊蠣]|文蛤)湯(?:(?:一|1)?[大小]?碗)?$/.test(label)) {
    return '請填實際吃到的去殼蛤蜊肉重量，湯底和用油另外列出。整碗湯的重量無法換算成蛤蜊肉。'
  }
  if (label === '雞汁' || label === '烤雞汁') {
    return '雞汁可能含雞油。請依包裝營養標示換算，或把分離出的油脂與湯汁分開記錄。'
  }
  if (/^(?:自製|手作|自家|自煮|烘焙|美式|烤|炸|酥皮|手持式)*蘋果派(?:\(手持式\))?$/u.test(label)) {
    const amount = quantity ? '已收到「' + quantity.token + '」。' : ''
    return amount + '蘋果派的餅皮和內餡會影響熱量。買的請填品牌及品名，例如「麥當勞蘋果派」。自製請填餅皮、蘋果、糖和油脂的用量，再填自己吃的比例。'
  }
  if (/^(?:自製|自煮|洋芋|馬鈴薯|刨絲|美式|早餐|冷凍|氣炸|油炸|香煎|煎|烤|炸)*薯餅$/u.test(label)) {
    const amount = quantity ? '已收到「' + quantity.token + '」。' : ''
    return amount + '薯餅成品的用油和配方不同。外食或包裝品請搜尋確切品牌與商品，按標示的份量記錄。自製請分別填去皮馬鈴薯的生重、實際吃下的用油及其他食材，再填分食比例。'
  }
  if (/^(?:原味)?豆[漿奶]$/.test(label)) {
    return '請註明是無糖或含糖豆漿，例如「無糖豆漿 250ml」。若有品牌包裝，可依營養標示填寫。'
  }
  if (/^(?:炒蛋|炒雞蛋)$/.test(label)) {
    return '請填生雞蛋的用量與用油量，例如「生雞蛋 2顆＋油 5g」。只知道成品重量，也可選「炒蛋成品參考」。'
  }
  if (/^(?:(?:好市多|costco)(?:的)?)?(?:帶皮|去皮)?(?:香烤雞肉|烤雞肉|烤全雞|烤雞)$/iu.test(label)) {
    return '請填烤雞去骨後吃下的部位、是否吃皮及可食重量，例如「去皮烤雞胸肉（熟重）150g」。'
  }
  if (!quantity) return hasWrittenFoodMeasurement(query)
    ? '已看到重量或容量，請確認吃下的食物、其實際份量，以及數字是否來自包裝營養標示。'
    : null
  if (quantity.unit === '匙') return '一匙的容量不一定相同。請註明茶匙、大匙或實秤克數。'
  if (/(帶殼|含殼|連殼)/.test(quantity.name) && /蛤[蜊蠣蜆]|文蛤|蜆仔/.test(quantity.name)) {
    return '帶殼重量包含不能吃的外殼。請填去殼後的蛤蜊肉重量，並註明生重或熟重。'
  }
  const meatHint = meatWeightClarification(label)
  if (meatHint) return meatHint
  if (!/^(盤|盒|片|塊|個|碗)$/.test(quantity.unit)) return null
  const item = getP0FoodByNormalizedLabel(quantity.name)
  if (!item || portionFromQuery(item, query)) return null
  if (item.foodType !== 'ingredient' && !item.category.startsWith('食材 /')) return null
  const oilHint = /炒|煎/.test(quantity.name) ? '，並列出用油克數或註明無油' : ''
  return `「${quantity.token}」的重量不固定。請輸入實際吃下的可食重量${oilHint}，例如「${quantity.name} 100g」。`
}
