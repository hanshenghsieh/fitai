import { pureSesameOilNames } from './sesame-oil'
import { cookedLotusSamples, tfdaRawProduce } from './tfda-raw-produce'
import { auditedKitchenFoods } from './tfda-audit-references'

// Liquid cooking oil: USDA common measures, 4.5 g per teaspoon and 13.5 g per tablespoon.
export const LIQUID_OIL_GRAMS_PER_ML = 0.9
export function liquidKitchenOil(id?: string) {
  return id != null && /^oi00[1-7]$/.test(id)
}

export function isCornWithCob(label: string): boolean {
  return /玉米/.test(label) && !/玉米筍/.test(label) && /(?:帶|含|連)(?:玉米)?[芯心梗軸]|玉米(?:棒|穗|整根)|(?:整根|整支)玉米/.test(label)
}

export function isPlainCornWithCob(label: string): boolean {
  return isCornWithCob(label) && !/[+＋、，,]|配|炒飯|便當|沙拉|火鍋|鍋物|濃湯|排骨湯|奶油|起司|刷醬/u.test(label)
}

export interface KitchenFood {
  ref: string
  /** Retain existing P0 identifiers so saved meals can still be opened for editing. */
  p0?: number
  prepared?: boolean
  /** Historical per-serving IDs remain available to reopen old records. */
  replacesSearchId?: number
  aliases?: string[]
  exactSearchOnly?: boolean
  includeReferenceAliases?: boolean
  /** Offer an exact food reference on a photo; raw fish and eggs require a stated raw state. */
  photoPreparation?: 'prepared' | 'raw'
  friedVegetable?: boolean
}

// Legacy vegetable rows used unsourced estimates.
// Retain their existing IDs while replacing the exact sample and edible-weight basis.
const produceSeedIds: Record<string, number> = { B0900101: 425, E1500101: 440, E3900101: 404, E6800101: 416 }

/** Selected references are per 100 g of the edible ingredient in the stated condition. */
const curatedKitchenFoods: KitchenFood[] = [
  { ref: 'tfda-matcha-powder-o0901601', exactSearchOnly: true, includeReferenceAliases: true, photoPreparation: 'prepared' },
  { ref: 'ot010', exactSearchOnly: true, aliases: ['實際吃下的乾茶葉'] },
  { ref: 'st003', exactSearchOnly: true, aliases: ['乾燕麥片', '燕麥片乾重'] },
  { ref: 'st035', exactSearchOnly: true, aliases: ['清水煮燕麥粥', '水煮燕麥粥', '用清水煮的燕麥粥'] },
  { ref: 'da004', exactSearchOnly: true, aliases: ['全脂原味無糖優格', '原味全脂無糖優格', '全脂無糖優格', '無糖全脂優格'] },
  { ref: 'usda-yogurt-plain-lowfat', exactSearchOnly: true, includeReferenceAliases: true },
  { ref: 'tfda-liquid-dairy-cream-m0900301', exactSearchOnly: true, includeReferenceAliases: true },
  { ref: 'gelita-dry-leaf-gelatin', exactSearchOnly: true, includeReferenceAliases: true },
  { ref: 'derfood-dry-leaf-gelatin', exactSearchOnly: true, includeReferenceAliases: true },
  { ref: 'youwell-blueberry-jam-74pct', exactSearchOnly: true, includeReferenceAliases: true },
  { ref: 'tfda-dried-goji-e7210101', exactSearchOnly: true, includeReferenceAliases: true, photoPreparation: 'prepared' },
  { ref: 'tfda-rock-sugar-n0100201', exactSearchOnly: true, includeReferenceAliases: true, photoPreparation: 'prepared' },
  { ref: 'usda-white-granulated-sugar', exactSearchOnly: true, includeReferenceAliases: true, photoPreparation: 'prepared' },
  { ref: 'usda-black-olives-canned', exactSearchOnly: true, photoPreparation: 'prepared', includeReferenceAliases: true },
  { ref: 'da010', exactSearchOnly: true, photoPreparation: 'prepared', includeReferenceAliases: true },
  { ref: 'usda-cottage-2pct', exactSearchOnly: true, photoPreparation: 'prepared', includeReferenceAliases: true },
  { ref: 'st-tfda-electric-rice', exactSearchOnly: true, aliases: ['台灣白飯（白米加水1.1倍）', '白米加1.1倍水煮飯', '台灣電鍋白飯1.1倍水', '白米飯1.1倍水'] },
  { ref: 'st002', p0: 284, aliases: ['熟糙米', '煮熟糙米飯'] },
  { ref: 'st013', aliases: ['煮熟義大利麵', '水煮義大利麵', '熟義大利麵條'] },
  { ref: 'st050', aliases: ['乾義大利麵條', '義大利乾麵', '義大利麵乾重'] },
  { ref: 'vg070', aliases: ['蘆筍', '生蘆筍'] }, { ref: 'vg023', aliases: ['熟蘆筍', '水煮蘆筍', '燙蘆筍'] },
  { ref: 'fr005', p0: 445, aliases: ['柳橙', '柳橙果肉', '柳丁果肉'] },
  { ref: 'tfda-raw-potato-b0700202', exactSearchOnly: true, photoPreparation: 'raw', includeReferenceAliases: true },
  { ref: 'st061', aliases: ['烤馬鈴薯', '烤洋芋'] },
  { ref: 'st005', aliases: ['蒸馬鈴薯'] },
  { ref: 'st-boiled-potato', aliases: ['水煮洋芋', '水煮馬鈴薯'] },
  { ref: 'st008', aliases: ['蒸南瓜'] }, { ref: 'vg060', p0: 421 },
  { ref: 'st006', p0: 420, aliases: ['熟玉米粒', '水煮玉米粒', '熟甜玉米粒', '水煮甜玉米粒', '去芯熟玉米', '去心熟玉米'] },
  { ref: 'st-tfda-sweet-corn-raw', exactSearchOnly: true, photoPreparation: 'raw', aliases: ['生黃甜玉米粒'] },
  { ref: 'ns001', exactSearchOnly: true, includeReferenceAliases: true, photoPreparation: 'raw' },
  { ref: 'usda-almond-dry-roasted', exactSearchOnly: true, includeReferenceAliases: true, photoPreparation: 'prepared' },
  { ref: 'usda-bacon-pan-fried', exactSearchOnly: true, includeReferenceAliases: true, photoPreparation: 'prepared' },
  { ref: 'usda-bacon-uncooked', exactSearchOnly: true, includeReferenceAliases: true, photoPreparation: 'raw' },
  { ref: 'usda-pizza-21299', exactSearchOnly: true, includeReferenceAliases: true },
  { ref: 'usda-pizza-21300', exactSearchOnly: true, includeReferenceAliases: true },
  { ref: 'usda-pizza-21301', exactSearchOnly: true, includeReferenceAliases: true },
  { ref: 'vg090', aliases: ['乾香菇', '香菇乾重'] },
  { ref: 'st004', aliases: ['蒸地瓜', '蒸番薯'] },
  { ref: 'st063', p0: 541, aliases: ['烤番薯'] },
  { ref: 'st-boiled-sweet-potato', aliases: ['水煮地瓜', '水煮番薯', '去皮水煮地瓜', '煮地瓜'] },
  { ref: 'me001', p0: 85, aliases: ['雞胸', '去皮雞胸', '去皮雞胸肉', '烤雞胸', '烤雞胸肉', '烤去皮雞胸肉', '去皮烤雞胸', '去皮烤雞胸肉', '熟去皮烤雞胸', '熟去皮烤雞胸肉', '熟烤去皮雞胸肉', '無皮雞胸肉'] },
  { ref: 'me-boiled-chicken-breast', aliases: ['水煮雞胸', '水煮雞胸肉', '水煮去皮雞胸肉'] },
  { ref: 'me015', aliases: ['生去皮雞胸肉', '生無皮雞胸肉', '生去皮雞胸', '去皮生雞胸肉'] },
  { ref: 'me017', aliases: ['生去皮雞腿肉', '去皮生雞腿肉', '生去皮去骨雞腿肉', '生去骨去皮雞腿肉', '生去骨去皮雞腿', '生去皮去骨雞腿'] },
  { ref: 'me002', aliases: ['熟去皮雞腿肉', '去皮烤雞腿肉', '烤去皮雞腿肉', '熟去皮去骨雞腿肉', '熟去骨去皮雞腿肉', '熟去骨去皮雞腿', '熟去皮去骨雞腿'] },
  { ref: 'me016', aliases: ['熟帶皮雞胸肉'] },
  { ref: 'me018', aliases: ['熟帶皮雞腿肉', '熟去骨帶皮雞腿肉', '熟帶皮去骨雞腿肉', '熟去骨帶皮雞腿', '熟帶皮去骨雞腿'] },
  { ref: 'me-usda-thigh-skin-raw', exactSearchOnly: true, aliases: ['生帶皮去骨雞腿肉', '生帶皮雞腿肉', '生去骨帶皮雞腿', '生帶皮去骨雞腿'] },
  { ref: 'me026', aliases: ['生瘦豬里肌肉', '生豬里肌肉', '生豬大里肌'] },
  { ref: 'me004', p0: 41, aliases: ['熟豬里肌肉'] },
  { ref: 'me-short-ribs-tw-raw', aliases: ['生去骨牛小排', '生無骨牛小排', '生去骨牛小排燒烤片', '生無骨牛小排燒烤片'] },
  { ref: 'me078', aliases: ['生豬五花', '生五花肉', '生豬五花肉', '生去皮五花肉', '生去皮豬五花肉'] },
  { ref: 'me-pork-belly-skin', aliases: ['生帶皮豬五花肉', '生帶皮五花肉'] },
  { ref: 'tfda-r0400101', prepared: true, replacesSearchId: 300, aliases: ['豬肉粽'] },
  { ref: 'tfda-q1000801', prepared: true, replacesSearchId: 387, aliases: ['菠蘿麵包'] },
  { ref: 'tfda-q1000401', prepared: true, replacesSearchId: 389 },
  { ref: 'tfda-r2301101', prepared: true, replacesSearchId: 526, aliases: ['豬肉小籠包'] },
  { ref: 'tfda-q1000501', prepared: true, replacesSearchId: 388 },
  { ref: 'tfda-r3000301', prepared: true, replacesSearchId: 217, aliases: ['蚵仔煎', '無醬蚵仔煎'] },
  { ref: 'tfda-r0600101', prepared: true, replacesSearchId: 69 },
  { ref: 'tfda-r0500401', prepared: true, replacesSearchId: 297 },
  { ref: 'tfda-q0700101', prepared: true, replacesSearchId: 385 },
  { ref: 'tfda-r2700101', prepared: true, replacesSearchId: 379 },
  { ref: 'tfda-q0800201', prepared: true, replacesSearchId: 642 },
  { ref: 'tfda-q0700501', prepared: true, replacesSearchId: 638 },
  { ref: 'tfda-r4701301', prepared: true, replacesSearchId: 254 },
  { ref: 'tfda-r4700201', prepared: true, replacesSearchId: 261, aliases: ['豆乾絲'] },
  { ref: 'tfda-r4700801', prepared: true, replacesSearchId: 256 },
  { ref: 'tfda-r2800101', prepared: true, aliases: ['韭菜盒'] },
  { ref: 'tfda-r6600701', prepared: true },
  { ref: 'tfda-r6600301', prepared: true },
  { ref: 'tfda-r5900101', prepared: true, aliases: ['肉羹塊', '肉羹塊不含湯'] },
  { ref: 'tfda-r2100401', prepared: true, aliases: ['去湯擔仔麵', '擔仔乾麵含肉燥'] },
  { ref: 'egg-scrambled-usda', exactSearchOnly: true, photoPreparation: 'prepared', includeReferenceAliases: true },
  { ref: 'me012', aliases: ['全蛋液', '生全蛋液', '生蛋', '生蛋液', '生全蛋', '生雞蛋', '生雞蛋液'] },
  { ref: 'me013', p0: 240, aliases: ['生蛋白', '生雞蛋白'] },
  { ref: 'me-tfda-tea', p0: 232, exactSearchOnly: true, photoPreparation: 'prepared', aliases: ['茶葉蛋', '茶蛋'] },
  { ref: 'me-tfda-braised', p0: 239, exactSearchOnly: true, photoPreparation: 'prepared', aliases: ['滷蛋', '滷雞蛋'] },
  { ref: 'me065', p0: 244, exactSearchOnly: true, photoPreparation: 'raw', aliases: ['鴨蛋', '生鴨蛋'] },
  { ref: 'me068', p0: 242, exactSearchOnly: true, photoPreparation: 'prepared', aliases: ['皮蛋', '鴨皮蛋'] },
  { ref: 'me069', p0: 243, exactSearchOnly: true, photoPreparation: 'prepared', aliases: ['鹹蛋', '鹹鴨蛋', '熟鹹蛋'] },
  { ref: 'me-tfda-steamed', p0: 236, aliases: ['蒸蛋', '雞蛋羹'], exactSearchOnly: true, photoPreparation: 'prepared' },
  { ref: 'me-tfda-steamed-rice-cooker', aliases: ['蛋水等重蒸蛋', '蛋水1比1蒸蛋', '蛋水一比一蒸蛋', '蛋水等重電鍋蒸蛋'], exactSearchOnly: true, photoPreparation: 'prepared' },
  { ref: 'me-tfda-steamed-retail', aliases: ['蒸蛋（市售）'], exactSearchOnly: true, photoPreparation: 'prepared' },
  { ref: 'sf-tfda-mackerel', p0: 181, aliases: ['土魠魚', '生土魠魚', '去皮土魠魚', '康氏馬加鰆切片（去皮）'], exactSearchOnly: true, photoPreparation: 'raw' },
  { ref: 'sf-tfda-milkfish', p0: 177, aliases: ['虱目魚', '生虱目魚', '去皮虱目魚'], exactSearchOnly: true, photoPreparation: 'raw' },
  { ref: 'sf-tfda-milkfish-belly', p0: 178, aliases: ['虱目魚肚', '虱目魚腹肉', '生虱目魚肚'], exactSearchOnly: true, photoPreparation: 'raw' },
  { ref: 'sf-tfda-sailfish', p0: 184, aliases: ['旗魚', '生旗魚', '旗魚切片', '白肉旗魚切片'], exactSearchOnly: true, photoPreparation: 'raw' },
  { ref: 'sf-tfda-seabass', p0: 175, aliases: ['鱸魚', '生鱸魚', '七星鱸', '日本花鱸'], exactSearchOnly: true, photoPreparation: 'raw' },
  { ref: 'sf-tfda-octopus', p0: 215, aliases: ['章魚', '生章魚', '生小章魚'], exactSearchOnly: true, photoPreparation: 'raw' },
  { ref: 'sf011', aliases: ['生鮭魚片', '生三文魚'] },
  { ref: 'sf001', aliases: ['清蒸鮭魚', '蒸鮭魚', '烤鮭魚肉', '烤三文魚'] },
  { ref: 'sf024', aliases: ['生台灣鯛魚片', '生臺灣鯛魚片', '生台灣鯛', '生吳郭魚片'] },
  { ref: 'sf-steamed-tilapia', aliases: ['清蒸台灣鯛', '清蒸台灣鯛魚片', '清蒸鯛魚片', '蒸台灣鯛魚片'] },
  { ref: 'sf-boiled-tilapia', aliases: ['水煮台灣鯛', '水煮台灣鯛魚片', '水煮鯛魚片'] },
  { ref: 'sf025', aliases: ['熟台灣鯛魚片', '熟臺灣鯛魚片'] },
  { ref: 'sf-clam-tw-raw', aliases: ['蛤蜊肉', '蛤蠣肉', '去殼蛤蜊肉', '去殼蛤蠣肉', '生蛤蜊肉', '生蛤蠣肉', '生去殼蛤蜊肉', '生去殼蛤蠣肉', '生文蛤肉'] },
  { ref: 'sf008', aliases: ['熟蛤蜊肉', '熟蛤蠣肉', '熟去殼蛤蜊肉', '熟去殼蛤蠣肉'] },
  { ref: 'sf007', p0: 198, aliases: ['水煮蝦仁'] },
  { ref: 'sf032', aliases: ['生白蝦仁'] },
  { ref: 'so-fried-triangle', p0: 257, aliases: ['油豆腐', '三角油豆腐'] },
  { ref: 'so001', p0: 252, aliases: ['傳統豆腐'] },
  { ref: 'so002', p0: 253 },
  { ref: 'so003', p0: 273, aliases: ['熟毛豆仁', '水煮毛豆仁', '水煮毛豆'] },
  { ref: 'vg114', aliases: ['毛豆仁', '生毛豆仁'] },
  { ref: 'vg004', p0: 390, aliases: ['甘藍', '生甘藍'] },
  { ref: 'vg025', p0: 392, aliases: ['水煮高麗菜', '蒸高麗菜'] },
  { ref: 'vg025', p0: 391, friedVegetable: true },
  { ref: 'vg079', p0: 396 }, { ref: 'vg006', p0: 397, friedVegetable: true },
  { ref: 'vg-bok-choy-raw', p0: 393, aliases: ['青江白菜', '青梗白菜', '上海青'] },
  { ref: 'vg029', aliases: ['燙青江菜', '水煮青江菜', '熟青江菜'] },
  { ref: 'vg081', p0: 394 }, { ref: 'vg008', aliases: ['燙小白菜'] },
  { ref: 'vg080', p0: 398 }, { ref: 'vg007', p0: 399 },
  { ref: 'vg082', p0: 403 }, { ref: 'vg009', aliases: ['燙油菜'] },
  { ref: 'vg076', p0: 406, aliases: ['綠花椰菜', '青花菜', '生綠花椰菜', '綠花菜'] },
  { ref: 'vg001', aliases: ['熟綠花椰菜', '水煮綠花椰菜', '燙青花菜', '燙綠花椰菜'] },
  { ref: 'vg077', p0: 407 }, { ref: 'vg002', aliases: ['燙白花椰菜'] },
  { ref: 'vg065', p0: 411, aliases: ['胡蘿蔔', '生胡蘿蔔'] }, { ref: 'vg013', aliases: ['熟紅蘿蔔', '水煮紅蘿蔔'] },
  { ref: 'vg053', aliases: ['牛番茄', '牛蕃茄'] },
  { ref: 'vg-mixed-bell-peppers', p0: 409, exactSearchOnly: true, aliases: ['彩椒', '甜椒', '綜合彩椒'] },
  { ref: 'vg049', exactSearchOnly: true, aliases: ['紅椒', '紅彩椒', '紅色甜椒'] },
  { ref: 'vg050', exactSearchOnly: true, aliases: ['黃椒', '黃彩椒', '黃色甜椒'] },
  { ref: 'vg-orange-bell-pepper', exactSearchOnly: true, aliases: ['橙椒', '橙彩椒', '橘甜椒', '橘椒'] },
  { ref: 'vg-western-celery', exactSearchOnly: true, aliases: ['西芹', '西洋芹', '美國芹菜'] },
  { ref: 'vg108', exactSearchOnly: true, aliases: ['本地芹菜', '台灣芹菜'] },
  { ref: 'vg-baby-napa', exactSearchOnly: true, aliases: ['白菜芽', '白菜芽娃娃菜'] },
  { ref: 'vg-baby-mustard', exactSearchOnly: true, aliases: ['抱子芥菜', '抱子芥菜娃娃菜', '兒菜'] },
  { ref: 'me-tfda-cooked-white', photoPreparation: 'prepared', exactSearchOnly: true, aliases: ['熟蛋白', '熟雞蛋白', '水煮蛋白', '水煮雞蛋白', '熟蛋清'] },
  { ref: 'me-tfda-raw-white', photoPreparation: 'raw', replacesSearchId: 240, exactSearchOnly: true, aliases: ['生蛋白', '生雞蛋白', '生蛋清'] },
  { ref: 'ot013', exactSearchOnly: true, aliases: ['食鹽', '精鹽', '一般食鹽'] },
  { ref: 'vg011', p0: 418, aliases: ['蕃茄', '生蕃茄'] }, { ref: 'vg052', aliases: ['熟蕃茄'] },
  { ref: 'vg071', aliases: ['熟玉米筍', '燙玉米筍'] }, { ref: 'vg115', p0: 419, aliases: ['玉米筍', '番麥筍', '珍珠筍'] },
  { ref: 'vg078', p0: 400 }, { ref: 'vg003', aliases: ['燙菠菜'] }, { ref: 'vg015', p0: 408 },
  { ref: 'vg043', p0: 410 }, { ref: 'vg063', p0: 412 }, { ref: 'vg012', p0: 413 },
  { ref: 'vg021', exactSearchOnly: true, aliases: ['熟茄子'] },
  { ref: 'vg062', p0: 417 }, { ref: 'vg045', p0: 430, exactSearchOnly: true, aliases: ['蒜頭', '蒜瓣', '大蒜頭', '生蒜', '蒜', '蒜末'] }, { ref: 'vg089', p0: 431 },
  { ref: 'vg092', p0: 432 }, { ref: 'vg091', p0: 433 }, { ref: 'vg093', p0: 434 }, { ref: 'vg094', p0: 435 },
  { ref: 'oi003', p0: 616, aliases: ['食用油', '植物油', '油'] }, { ref: 'oi001', p0: 617 },
  { ref: 'oi005', p0: 618 }, { ref: 'oi003', p0: 619 }, { ref: 'oi004', p0: 620, exactSearchOnly: true, aliases: ['麻油', ...pureSesameOilNames] },
  { ref: 'oi002' }, { ref: 'oi006' }, { ref: 'oi007' },
]

const configuredIds = new Set(curatedKitchenFoods.map(food => food.ref))
const produceIds = new Set(tfdaRawProduce.map(food => food.id))
const exactRawSample = { exactSearchOnly: true, photoPreparation: 'raw' as const, includeReferenceAliases: true }

export const kitchenFoods: KitchenFood[] = [
  ...curatedKitchenFoods.map(food => produceIds.has(food.ref) ? { ...food, ...exactRawSample } : food),
  ...cookedLotusSamples.map(food => ({
    ref: food.id, exactSearchOnly: true, photoPreparation: 'prepared' as const, includeReferenceAliases: true,
  })),
  ...tfdaRawProduce.filter(food => !configuredIds.has(food.id)).map(food => ({
    ref: food.id, p0: produceSeedIds[food.food_id], ...exactRawSample,
  })),
  ...auditedKitchenFoods,
]

export function kitchenAliases(food: KitchenFood, name: string, reference: { name_zh: string; state?: string; aliases?: string[] }): string[] {
  const aliases = new Set([name, ...(food.aliases ?? []), ...(food.includeReferenceAliases ? reference.aliases ?? [] : [])])
  if (food.friedVegetable) return [...aliases]
  aliases.add(reference.name_zh)
  const state = reference.state?.split('/')[0]
  if (state === '生' || state === '熟' || state === '乾') {
    const bare = reference.name_zh.split('（')[0]!
    for (const label of [name, bare, ...(food.aliases ?? [])]) {
      if (!/^[生熟乾]/.test(label)) aliases.add(`${state}${label}`)
    }
  }
  return [...aliases]
}
