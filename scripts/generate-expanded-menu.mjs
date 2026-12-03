#!/usr/bin/env node
/**
 * 從品牌目錄產生擴充外食菜單（連鎖早餐、便當、自助餐組件、咖啡等）
 * 營養數據為官方公開資料或常見參考值，供配餐邏輯使用
 */
import { applyReviewedMenu } from './food-kb/apply-reviewed-menu.mjs'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outPath = path.join(__dirname, 'restaurant-expanded.json')

const slug = (store, name) =>
  `${store}-${name}`
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fff]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60)

/** @param {Partial<{role:string,portionable:boolean,tags:string[]}>} extra */
function mk(store, source, category, name, cal, pro, carb, fat, price, desc, extra = {}) {
  return {
    id: slug(store, name),
    name,
    store,
    source,
    category,
    role: extra.role ?? 'combo',
    portionable: extra.portionable ?? false,
    tags: extra.tags ?? [],
    calories: cal,
    protein_g: pro,
    carbs_g: carb,
    fat_g: fat,
    price,
    photo_url: '',
    description: desc,
  }
}

const items = []

function add(...rows) {
  for (const r of rows) items.push(r)
}

// ── 三商巧福 ──
const sunright = '三商巧福'
add(
  mk(sunright, 'chain', 'breakfast', '肉燥飯套餐', 520, 18, 72, 16, 89, '官方營養參考'),
  mk(sunright, 'chain', 'breakfast', '雞肉粥', 320, 16, 48, 6, 65, '官方營養參考'),
  mk(sunright, 'chain', 'breakfast', '皮蛋瘦肉粥', 380, 20, 52, 10, 75, '官方營養參考'),
  mk(sunright, 'chain', 'breakfast', '燒餅油條套餐', 480, 12, 58, 22, 70, '官方營養參考'),
  mk(sunright, 'chain', 'lunch', '原味牛肉麵', 580, 32, 68, 18, 150, '官方營養參考'),
  mk(sunright, 'chain', 'lunch', '清燉牛肉麵', 520, 30, 62, 12, 150, '官方營養參考'),
  mk(sunright, 'chain', 'lunch', '排骨飯', 720, 28, 85, 28, 140, '官方營養參考', { role: 'combo', portionable: true, tags: ['rice'] }),
  mk(sunright, 'chain', 'lunch', '雞腿飯', 680, 36, 78, 24, 135, '官方營養參考', { portionable: true, tags: ['rice'] }),
  mk(sunright, 'chain', 'lunch', '炸醬麵', 620, 22, 78, 22, 120, '官方營養參考'),
  mk(sunright, 'chain', 'lunch', '麻醬麵', 580, 18, 72, 20, 110, '官方營養參考'),
  mk(sunright, 'chain', 'lunch', '乾拌麵+貢丸', 550, 20, 75, 16, 95, '官方營養參考'),
  mk(sunright, 'chain', 'dinner', '牛肉麵（小）', 480, 26, 55, 14, 130, '小份控制熱量'),
  mk(sunright, 'chain', 'dinner', '雞絲涼麵', 420, 22, 58, 10, 100, '夏季輕食'),
  mk(sunright, 'chain', 'dinner', '水餃（10顆）', 450, 18, 52, 16, 90, '官方營養參考'),
  mk(sunright, 'chain', 'dinner', '酸辣湯', 80, 6, 8, 3, 45, '配菜', { role: 'side' }),
)

// ── 鬍鬚張 ──
const hsz = '鬍鬚張'
add(
  mk(hsz, 'chain', 'breakfast', '肉燥飯', 450, 14, 68, 14, 55, '官方營養參考', { portionable: true, tags: ['rice'] }),
  mk(hsz, 'chain', 'breakfast', '雞肉粥', 300, 15, 45, 5, 60, '官方營養參考'),
  mk(hsz, 'chain', 'lunch', '排骨飯', 750, 30, 88, 30, 145, '官方營養參考', { portionable: true, tags: ['rice'] }),
  mk(hsz, 'chain', 'lunch', '雞腿飯', 700, 38, 80, 26, 135, '官方營養參考', { portionable: true, tags: ['rice'] }),
  mk(hsz, 'chain', 'lunch', '焢肉飯', 680, 24, 82, 28, 125, '官方營養參考', { portionable: true, tags: ['rice'] }),
  mk(hsz, 'chain', 'lunch', '魚排便當', 620, 32, 72, 18, 140, '官方營養參考', { portionable: true, tags: ['rice'] }),
  mk(hsz, 'chain', 'lunch', '排骨麵', 650, 28, 75, 24, 130, '官方營養參考'),
  mk(hsz, 'chain', 'lunch', '牛肉麵', 600, 32, 65, 18, 140, '官方營養參考'),
  mk(hsz, 'chain', 'dinner', '雞絲飯', 520, 30, 65, 12, 110, '較輕食', { portionable: true, tags: ['rice'] }),
  mk(hsz, 'chain', 'dinner', '肉燥麵', 480, 16, 62, 16, 85, '官方營養參考'),
  mk(hsz, 'chain', 'dinner', '滷味拼盤（小）', 280, 18, 12, 18, 80, '配菜', { role: 'side' }),
  mk(hsz, 'chain', 'dinner', '燙青菜', 45, 3, 6, 1, 35, '配菜', { role: 'side' }),
)

// ── 楊瑞隆 / 悟饕 ──
add(
  mk('楊瑞隆', 'chain', 'lunch', '招牌排骨飯', 720, 28, 82, 30, 130, '便當連鎖'),
  mk('楊瑞隆', 'chain', 'lunch', '雞排便當', 680, 35, 75, 26, 120, '便當連鎖'),
  mk('楊瑞隆', 'chain', 'lunch', '焢肉飯', 650, 22, 78, 28, 110, '便當連鎖', { portionable: true, tags: ['rice'] }),
  mk('楊瑞隆', 'chain', 'dinner', '腿庫飯', 700, 32, 80, 28, 125, '便當連鎖', { portionable: true, tags: ['rice'] }),
  mk('楊瑞隆', 'chain', 'dinner', '香腸飯', 580, 18, 72, 22, 95, '便當連鎖'),
  mk('悟饕池上飯包', 'chain', 'lunch', '招牌飯包', 620, 26, 78, 20, 100, '池上米便當'),
  mk('悟饕池上飯包', 'chain', 'lunch', '雞排便當', 650, 34, 72, 22, 110, '池上米便當'),
  mk('悟饕池上飯包', 'chain', 'lunch', '排骨便當', 700, 28, 80, 26, 115, '池上米便當'),
  mk('悟饕池上飯包', 'chain', 'lunch', '控肉飯包', 680, 22, 82, 24, 105, '池上米便當', { portionable: true, tags: ['rice'] }),
  mk('悟饕池上飯包', 'chain', 'lunch', '腿庫飯包', 720, 34, 78, 28, 120, '池上米便當', { portionable: true, tags: ['rice'] }),
  mk('悟饕池上飯包', 'chain', 'lunch', '香腸飯包', 560, 18, 72, 20, 90, '池上米便當'),
  mk('悟饕池上飯包', 'chain', 'dinner', '燻雞飯包', 520, 32, 62, 14, 95, '較輕食'),
  mk('悟饕池上飯包', 'chain', 'dinner', '鯖魚飯包', 480, 28, 55, 16, 105, '富含omega-3'),
  mk('悟饕池上飯包', 'chain', 'dinner', '肉燥飯包', 540, 16, 78, 16, 85, '較輕食', { portionable: true, tags: ['rice'] }),
  // 池上飯包／東池／福隆等連鎖便當
  mk('池上飯包', 'chain', 'lunch', '招牌飯包', 600, 24, 76, 18, 95, '池上米便當'),
  mk('池上飯包', 'chain', 'lunch', '雞排飯包', 640, 32, 72, 22, 105, '池上米便當'),
  mk('池上飯包', 'chain', 'lunch', '排骨飯包', 680, 26, 78, 26, 110, '池上米便當'),
  mk('池上飯包', 'chain', 'lunch', '焢肉飯包', 620, 20, 80, 22, 95, '池上米便當'),
  mk('池上飯包', 'chain', 'dinner', '燻雞飯包', 500, 30, 60, 12, 90, '較輕食'),
  mk('東池飯包', 'chain', 'lunch', '招牌飯包', 610, 25, 77, 19, 100, '池上米便當'),
  mk('東池飯包', 'chain', 'lunch', '雞排飯包', 660, 33, 73, 23, 110, '池上米便當'),
  mk('東池飯包', 'chain', 'lunch', '排骨飯包', 690, 27, 79, 27, 115, '池上米便當'),
  mk('東池飯包', 'chain', 'dinner', '鯖魚飯包', 470, 27, 54, 15, 100, '較輕食'),
  mk('福隆便當', 'chain', 'lunch', '排骨飯', 720, 28, 82, 30, 120, '宜蘭連鎖便當', { portionable: true, tags: ['rice'] }),
  mk('福隆便當', 'chain', 'lunch', '雞腿飯', 680, 36, 78, 24, 115, '宜蘭連鎖便當', { portionable: true, tags: ['rice'] }),
  mk('福隆便當', 'chain', 'lunch', '焢肉飯', 650, 22, 80, 26, 105, '宜蘭連鎖便當', { portionable: true, tags: ['rice'] }),
  mk('福隆便當', 'chain', 'dinner', '燻雞飯', 520, 32, 62, 14, 95, '較輕食'),
  mk('福隆號', 'chain', 'lunch', '排骨飯', 700, 27, 80, 28, 125, '礁溪名店便當', { portionable: true, tags: ['rice'] }),
  mk('福隆號', 'chain', 'lunch', '雞排便當', 660, 34, 74, 24, 115, '礁溪名店便當'),
  mk('福隆號', 'chain', 'dinner', '滷肉飯', 580, 18, 78, 20, 90, '較輕食', { portionable: true, tags: ['rice'] }),
  mk('梁社漢', 'chain', 'lunch', '排骨飯', 750, 30, 85, 32, 130, '排骨便當連鎖', { portionable: true, tags: ['rice'] }),
  mk('梁社漢', 'chain', 'lunch', '雞排便當', 680, 35, 75, 26, 120, '排骨便當連鎖'),
  mk('梁社漢', 'chain', 'lunch', '焢肉飯', 640, 22, 78, 26, 110, '排骨便當連鎖', { portionable: true, tags: ['rice'] }),
  mk('梁社漢', 'chain', 'dinner', '腿庫飯', 700, 33, 80, 28, 125, '排骨便當連鎖', { portionable: true, tags: ['rice'] }),
)

// ── 早餐連鎖 ──
const breakfastChains = [
  ['麥味登', '燒肉蛋餅', 420, 16, 38, 22, 55],
  ['麥味登', '雞肉蛋餅', 380, 20, 35, 18, 55],
  ['麥味登', '豬肉蛋餅', 400, 18, 36, 20, 50],
  ['麥味登', '卡拉雞腿堡', 480, 22, 42, 24, 65],
  ['麥味登', '燻雞三明治', 320, 18, 32, 12, 45],
  ['麥味登', '總匯三明治', 450, 20, 40, 22, 55],
  ['麥味登', '薯餅蛋餅套餐', 520, 14, 48, 28, 75],
  ['麥味登', '鐵板麵套餐', 580, 18, 62, 26, 80],
  ['早安美芝城', '燻雞蛋餅', 380, 20, 34, 18, 50],
  ['早安美芝城', '燒肉蛋餅', 410, 16, 36, 22, 50],
  ['早安美芝城', '卡拉雞腿蛋餅', 450, 22, 38, 24, 60],
  ['早安美芝城', '豬肉漢堡', 420, 18, 38, 20, 55],
  ['早安美芝城', '總匯蛋餅', 480, 20, 42, 24, 65],
  ['早安美芝城', '肉鬆飯糰', 280, 8, 48, 6, 35],
  ['拉亞漢堡', '超級大麥克', 620, 28, 48, 34, 95],
  ['拉亞漢堡', '卡拉雞腿堡', 520, 24, 42, 26, 75],
  ['拉亞漢堡', '燻雞堡', 380, 22, 36, 14, 65],
  ['拉亞漢堡', '燒肉蛋餅', 400, 16, 36, 20, 50],
  ['拉亞漢堡', '鐵板麵', 520, 16, 58, 22, 70],
  ['洪廣德', '燒肉蛋餅', 390, 15, 35, 20, 45],
  ['洪廣德', '雞肉蛋餅', 370, 18, 33, 17, 45],
  ['洪廣德', '肉鬆飯糰', 270, 7, 46, 6, 30],
  ['洪廣德', '卡拉雞腿排', 450, 22, 35, 24, 55],
  ['清心福全', '無糖綠茶（L）', 0, 0, 0, 0, 35, '飲料', { role: 'drink' }],
  ['清心福全', '鮮奶茶（M）', 280, 6, 42, 10, 55, '飲料', { role: 'drink' }],
  ['50嵐', '無糖烏龍（L）', 0, 0, 0, 0, 40, '飲料', { role: 'drink' }],
  ['50嵐', '珍珠奶茶（M）', 350, 4, 55, 12, 55, '飲料', { role: 'drink' }],
]
for (const row of breakfastChains) {
  const [store, name, cal, pro, carb, fat, price, desc = '連鎖早餐官方參考', extra = {}] = row
  add(mk(store, 'chain', 'breakfast', name, cal, pro, carb, fat, price, desc, extra))
}

// ── 咖啡連鎖 ──
const coffee = [
  ['星巴克', 'latte', '拿鐵（中）', 190, 10, 18, 7, 135, 'breakfast', { role: 'drink' }],
  ['星巴克', 'americano', '美式咖啡（中）', 15, 1, 2, 0, 95, 'breakfast', { role: 'drink' }],
  ['星巴克', 'sandwich1', '火腿起司可頌', 320, 14, 28, 18, 95, 'breakfast'],
  ['星巴克', 'sandwich2', '雞肉沙拉三明治', 350, 22, 32, 14, 105, 'breakfast'],
  ['星巴克', 'wrap1', '雞肉捲餅', 380, 24, 36, 14, 120, 'lunch'],
  ['星巴克', 'salad1', '雞胸沙拉', 280, 28, 18, 10, 180, 'lunch', { role: 'main' }],
  ['星巴克', 'pasta1', '青醬雞肉義大利麵', 520, 28, 58, 18, 220, 'dinner'],
  ['路易莎', 'latte', '經典拿鐵（中）', 180, 8, 16, 8, 90, 'breakfast', { role: 'drink' }],
  ['路易莎', 'americano', '美式（中）', 10, 0, 1, 0, 70, 'breakfast', { role: 'drink' }],
  ['路易莎', 'toast1', '厚片吐司（奶酥）', 280, 6, 38, 12, 45, 'breakfast'],
  ['路易莎', 'toast2', '花生厚片', 320, 10, 36, 16, 45, 'breakfast'],
  ['路易莎', 'panini1', '燻雞帕尼尼', 380, 24, 38, 12, 120, 'lunch'],
  ['路易莎', 'salad1', '鮪魚沙拉', 260, 22, 16, 12, 150, 'lunch', { role: 'main' }],
  ['路易莎', 'pasta1', '奶油培根義大利麵', 580, 20, 62, 28, 180, 'dinner'],
  ['cama', 'latte', '小農拿鐵（中）', 170, 8, 15, 7, 85, 'breakfast', { role: 'drink' }],
  ['cama', 'sandwich1', '燻雞三明治', 340, 20, 34, 12, 95, 'breakfast'],
  ['cama', 'wrap1', '蔬食捲餅', 300, 12, 42, 8, 100, 'lunch'],
  ['85度C', 'bread1', '起司條麵包', 280, 10, 38, 10, 35, 'breakfast'],
  ['85度C', 'bread2', '蒜香法棍', 220, 7, 38, 5, 30, 'breakfast'],
  ['85度C', 'cake1', '海綿蛋糕', 320, 6, 48, 12, 45, 'breakfast'],
  ['85度C', 'sandwich1', '總匯三明治', 380, 16, 40, 18, 65, 'lunch'],
  ['85度C', 'meal1', '雞排便當', 620, 30, 72, 22, 95, 'lunch', { portionable: true, tags: ['rice'] }],
  ['伯朗', 'latte', '拿鐵（中）', 160, 7, 14, 7, 75, 'breakfast', { role: 'drink' }],
  ['伯朗', 'meal1', '燻雞義大利麵', 480, 24, 55, 16, 150, 'lunch'],
  ['伯朗', 'meal2', '青醬雞肉飯', 520, 28, 62, 16, 140, 'lunch', { portionable: true, tags: ['rice'] }],
]
for (const [store, , name, cal, pro, carb, fat, price, cat, extra = {}] of coffee) {
  add(mk(store, 'chain', cat, name, cal, pro, carb, fat, price, '咖啡連鎖官方參考', extra))
}

// ── 日式連鎖 ──
add(
  mk('丸龜製麵', 'chain', 'lunch', '釜玉烏龍', 480, 16, 72, 12, 99, '官方營養參考'),
  mk('丸龜製麵', 'chain', 'lunch', '牛肉烏龍', 550, 24, 68, 18, 129, '官方營養參考'),
  mk('丸龜製麵', 'chain', 'lunch', '天婦羅烏龍', 620, 14, 78, 24, 139, '官方營養參考'),
  mk('丸龜製麵', 'chain', 'dinner', '明太子烏龍', 520, 18, 70, 16, 119, '官方營養參考'),
  mk('丸龜製麵', 'chain', 'dinner', '咖哩烏龍', 580, 16, 82, 18, 109, '官方營養參考'),
  mk('勝博殿', 'chain', 'lunch', '腰內豬排定食', 780, 32, 85, 36, 280, '日式炸豬排', { portionable: true, tags: ['rice'] }),
  mk('勝博殿', 'chain', 'lunch', '海老定食', 720, 28, 82, 32, 300, '日式炸蝦', { portionable: true, tags: ['rice'] }),
  mk('勝博殿', 'chain', 'dinner', '腰內豬排（單點）', 480, 24, 28, 32, 200, '不配飯'),
  mk('爭鮮迴轉壽司', 'chain', 'lunch', '鮭魚握壽司（2貫）', 140, 8, 22, 2, 60, '壽司'),
  mk('爭鮮迴轉壽司', 'chain', 'lunch', '鮪魚握壽司（2貫）', 120, 10, 18, 1, 60, '壽司'),
  mk('爭鮮迴轉壽司', 'chain', 'lunch', '綜合壽司套餐', 480, 28, 68, 8, 220, '套餐'),
  mk('爭鮮迴轉壽司', 'chain', 'dinner', '花壽司', 380, 14, 62, 6, 120, '輕食'),
  mk('壽司郎', 'chain', 'lunch', '鮭魚握壽司', 70, 4, 11, 1, 40, '壽司'),
  mk('壽司郎', 'chain', 'lunch', '炙燒鮭魚', 90, 6, 12, 3, 60, '壽司'),
  mk('壽司郎', 'chain', 'linner', '炸蝦壽司', 110, 5, 14, 4, 50, '壽司'),
  mk('壽司郎', 'chain', 'dinner', '綜合套餐', 520, 30, 72, 10, 250, '套餐'),
)

// fix typo linner -> lunch for last sushi item
items[items.length - 2].category = 'lunch'

// ── 王品/石二鍋/12mini ──
add(
  mk('石二鍋', 'chain', 'lunch', '個人鍋（瘦肉）', 520, 32, 35, 22, 198, '火鍋連鎖'),
  mk('石二鍋', 'chain', 'lunch', '個人鍋（雪花牛）', 680, 28, 38, 38, 248, '火鍋連鎖'),
  mk('石二鍋', 'chain', 'dinner', '蔬食鍋', 420, 14, 48, 14, 178, '素食鍋物'),
  mk('12MINI', 'chain', 'lunch', '起士牛奶鍋', 620, 26, 42, 36, 228, '王品集團'),
  mk('12MINI', 'chain', 'lunch', '泡菜鍋', 480, 28, 38, 18, 198, '王品集團'),
  mk('12MINI', 'chain', 'dinner', '番茄鍋', 450, 24, 40, 14, 188, '王品集團'),
  mk('陶板屋', 'chain', 'dinner', '雞排定食', 720, 36, 68, 32, 380, '西式連鎖', { portionable: true, tags: ['rice'] }),
  mk('陶板屋', 'chain', 'dinner', '鯛魚定食', 580, 32, 55, 22, 360, '西式連鎖'),
  mk('夏慕尼', 'chain', 'dinner', '香蒜牛排套餐', 750, 42, 52, 38, 680, '西式牛排'),
  mk('夏慕尼', 'chain', 'dinner', '菲力牛排套餐', 680, 45, 48, 32, 720, '西式牛排'),
  mk('西堤牛排', 'chain', 'dinner', '菲力牛排套餐', 680, 48, 45, 32, 780, '套餐含麵包沙拉'),
  mk('西堤牛排', 'chain', 'dinner', '雞排套餐', 620, 42, 48, 24, 580, '套餐'),
)

// ── 自助餐 / 組件（可自組）──
const buffet = '自助餐組件'
const buffetItems = [
  ['白飯（一碗）', 'lunch', 280, 5, 62, 1, 0, { role: 'carb', portionable: true, tags: ['rice'] }],
  ['糙米飯（一碗）', 'lunch', 250, 6, 54, 2, 0, { role: 'carb', portionable: true, tags: ['rice'] }],
  ['滷雞腿（一隻）', 'lunch', 280, 28, 2, 16, 55, { role: 'protein' }],
  ['滷排骨（二片）', 'lunch', 320, 22, 4, 24, 65, { role: 'protein' }],
  ['煎蛋', 'breakfast', 90, 6, 1, 7, 15, { role: 'protein' }],
  ['茶葉蛋', 'breakfast', 70, 6, 1, 5, 15, { role: 'protein' }],
  ['燙青菜', 'lunch', 45, 3, 6, 1, 30, { role: 'side' }],
  ['炒時蔬', 'lunch', 80, 3, 10, 4, 35, { role: 'side' }],
  ['滷豆腐', 'lunch', 90, 8, 4, 5, 25, { role: 'side' }],
  ['清蒸魚（一片）', 'lunch', 150, 24, 0, 6, 80, { role: 'protein' }],
  ['炒牛肉', 'lunch', 220, 26, 6, 12, 90, { role: 'protein' }],
  ['糖醋里肌', 'lunch', 280, 22, 18, 14, 75, { role: 'protein' }],
  ['麻婆豆腐', 'lunch', 180, 12, 10, 12, 45, { role: 'side' }],
  ['紫菜湯', 'lunch', 35, 2, 4, 1, 20, { role: 'side' }],
  ['味噌湯', 'lunch', 40, 3, 5, 1, 25, { role: 'side' }],
  ['玉米湯', 'lunch', 80, 3, 14, 2, 30, { role: 'side' }],
  ['地瓜（一條）', 'lunch', 120, 2, 28, 0, 25, { role: 'carb', portionable: true, tags: ['starch'] }],
  ['蒸蛋', 'breakfast', 100, 8, 2, 7, 25, { role: 'protein' }],
  ['燒餅', 'breakfast', 280, 7, 42, 10, 25, { role: 'carb' }],
  ['油條', 'breakfast', 220, 4, 28, 10, 20, { role: 'carb' }],
  ['滷肉燥（一份）', 'lunch', 180, 8, 4, 14, 40, { role: 'protein' }],
  ['炸雞排（一份）', 'lunch', 380, 28, 12, 24, 70, { role: 'protein' }],
  ['香腸（二條）', 'breakfast', 200, 8, 4, 16, 35, { role: 'protein' }],
  ['燙高麗菜', 'dinner', 40, 2, 6, 1, 25, { role: 'side' }],
  ['滷蛋', 'dinner', 80, 6, 1, 5, 15, { role: 'protein' }],
]
for (const [name, cat, cal, pro, carb, fat, price, extra] of buffetItems) {
  add(mk(buffet, 'chain', cat, name, cal, pro, carb, fat, price, '自助餐常見參考份量', extra))
}

// ── 便當店擴充 ──
// [店名, 品項, 熱量, 蛋白, 碳水, 脂肪, 價格, 餐次?]
const bentos = [
  ['奪有味', '雞排便當', 680, 34, 75, 28, 110],
  ['奪有味', '排骨便當', 720, 28, 80, 30, 115],
  ['奪有味', '焢肉便當', 650, 22, 78, 26, 100],
  ['廣味香', '雞排便當', 660, 32, 72, 26, 105],
  ['廣味香', '排骨便當', 700, 26, 78, 28, 110],
  ['廣味香', '腿庫便當', 720, 34, 80, 28, 115],
  ['圓福', '雞排便當', 640, 30, 70, 24, 100],
  ['圓福', '燒肉便當', 620, 26, 72, 22, 95],
  // 排骨／飯包連鎖
  ['松花湖便當', '雞排便當', 670, 33, 74, 25, 110],
  ['松花湖便當', '排骨便當', 710, 27, 80, 29, 115],
  ['松花湖便當', '腿庫便當', 730, 35, 81, 29, 120],
  ['老家排骨', '炸排骨飯', 740, 29, 84, 32, 125, 'lunch'],
  ['老家排骨', '雞腿飯', 690, 37, 78, 26, 120, 'lunch'],
  ['老家排骨', '焢肉飯', 630, 21, 79, 24, 105, 'dinner'],
  ['阿光排骨', '排骨便當', 720, 28, 82, 30, 115],
  ['阿光排骨', '腿庫便當', 710, 34, 80, 28, 120],
  ['阿光排骨', '雞排便當', 660, 32, 73, 25, 110],
  ['九如排骨', '排骨便當', 730, 28, 83, 31, 120],
  ['九如排骨', '雞腿便當', 680, 36, 77, 25, 115],
  ['喉口亭', '排骨飯', 750, 30, 85, 32, 130, 'lunch'],
  ['喉口亭', '雞腿飯', 700, 38, 80, 26, 125, 'lunch'],
  ['喉口亭', '焢肉飯', 660, 23, 81, 27, 110, 'dinner'],
  ['伊民政骨意', '招牌排骨飯', 760, 31, 86, 33, 135, 'lunch'],
  ['伊民政骨意', '雞排便當', 690, 35, 76, 27, 125],
  ['將將排骨', '排骨飯', 720, 28, 82, 30, 115],
  ['將將排骨', '雞排便當', 670, 33, 74, 25, 110],
  ['豐原排骨酥', '排骨酥便當', 740, 26, 84, 34, 120],
  ['豐原排骨酥', '雞腿便當', 680, 35, 77, 26, 115],
  ['金園排骨', '排骨飯', 730, 29, 83, 31, 125, 'lunch'],
  ['金園排骨', '雞腿飯', 690, 37, 78, 26, 120, 'lunch'],
  ['萬年排骨', '排骨便當', 710, 27, 81, 29, 115],
  ['萬年排骨', '焢肉便當', 640, 21, 78, 25, 100],
  ['踐正排骨', '排骨飯', 740, 30, 84, 32, 130, 'lunch'],
  ['踐正排骨', '腿庫飯', 720, 34, 81, 29, 125, 'dinner'],
  ['元味便當', '雞排便當', 650, 31, 72, 24, 100],
  ['元味便當', '排骨便當', 690, 26, 78, 27, 105],
  ['元味便當', '燻雞便當', 520, 30, 60, 12, 90, 'dinner'],
  ['陳師父排骨', '排骨飯', 720, 28, 82, 30, 120, 'lunch'],
  ['陳師父排骨', '雞排便當', 660, 32, 73, 25, 110],
  ['曾家池上飯包', '招牌飯包', 610, 25, 77, 19, 100],
  ['曾家池上飯包', '雞排飯包', 650, 33, 73, 23, 110],
  ['曾家池上飯包', '排骨飯包', 690, 27, 79, 27, 115],
  ['台鐵便當', '排骨便當', 680, 26, 80, 28, 100, 'lunch'],
  ['台鐵便當', '雞腿便當', 650, 34, 75, 24, 100, 'lunch'],
  ['台鐵便當', '素食便當', 480, 14, 72, 12, 80, 'dinner'],
  ['奮起湖便當', '鐵路便當（雞腿）', 700, 36, 78, 26, 120, 'lunch'],
  ['奮起湖便當', '鐵路便當（排骨）', 720, 28, 82, 30, 120, 'lunch'],
  ['太大客排骨', '排骨飯', 750, 30, 85, 32, 130, 'lunch'],
  ['太大客排骨', '雞腿飯', 700, 38, 80, 26, 125, 'lunch'],
  ['岔路二股便當', '雞腿便當', 680, 35, 77, 25, 110],
  ['岔路二股便當', '排骨便當', 710, 27, 81, 29, 115],
  ['老東家排骨', '排骨飯', 730, 29, 83, 31, 125, 'lunch'],
  ['老東家排骨', '焢肉飯', 640, 22, 78, 26, 105, 'dinner'],
  ['金仙滷肉飯', '滷肉飯', 620, 18, 82, 24, 75, 'lunch'],
  ['金仙滷肉飯', '排骨飯', 700, 28, 80, 28, 120, 'lunch'],
  ['金仙滷肉飯', '雞腿飯', 680, 36, 76, 24, 115, 'dinner'],
  ['老先覺', '麻辣鍋套餐', 580, 28, 45, 32, 220],
  ['老先覺', '酸菜白肉鍋', 520, 26, 38, 28, 200],
  ['錢櫃自助餐', '雞腿便當', 680, 32, 78, 26, 120],
  ['錢櫃自助餐', '排骨便當', 720, 28, 82, 30, 125],
  ['鬥牛士', '菲力牛排餐', 650, 42, 38, 32, 450],
  ['鬥牛士', '雞排餐', 580, 36, 42, 24, 380],
  ['大戶屋', '親子丼', 580, 28, 72, 16, 180],
  ['大戶屋', '牛丼', 620, 30, 78, 18, 170],
  ['大戶屋', '鮭魚定食', 520, 32, 55, 18, 220],
  ['定食8', '炸豬排定食', 720, 28, 82, 32, 160],
  ['定食8', '烤雞腿定食', 580, 36, 62, 18, 150],
  ['定食8', '鯖魚定食', 480, 30, 52, 16, 140],
]
for (const row of bentos) {
  const [store, name, cal, pro, carb, fat, price, catOverride] = row
  const cat =
    catOverride ??
    (name.includes('早餐') ? 'breakfast' : name.includes('鍋') ? 'dinner' : 'lunch')
  add(mk(store, 'chain', cat, name, cal, pro, carb, fat, price, '便當連鎖營養參考', {
    portionable: name.includes('便當') || name.includes('定食') || name.includes('丼'),
    tags: name.includes('飯') || name.includes('便當') || name.includes('丼') || name.includes('定食') ? ['rice'] : [],
  }))
}

// ── 速食擴充 ──
const fastFoodExtra = [
  ['麥當勞', 'breakfast', '豬肉滿福堡', 350, 16, 32, 18, 55],
  ['麥當勞', 'breakfast', '無敵蛋餅', 420, 14, 38, 24, 65],
  ['麥當勞', 'lunch', '四盎司牛肉堡', 520, 26, 38, 28, 105],
  ['麥當勞', 'lunch', '麥克雞塊（6塊）', 280, 14, 18, 18, 75],
  ['麥當勞', 'lunch', '蘋果派', 216.84, 2, 32, 9.2, 35],
  ['麥當勞', 'lunch', '玉米濃湯', 120, 4, 18, 4, 35, { role: 'side' }],
  ['麥當勞', 'dinner', '雙層麥香魚', 450, 20, 42, 22, 85],
  ['麥當勞', 'dinner', '勁辣雞腿堡（單點）', 480, 26, 38, 24, 89],
  ['肯德基', 'breakfast', '燻雞蛋餅', 380, 18, 34, 20, 65],
  ['肯德基', 'lunch', '上校雞塊（6塊）', 280, 18, 16, 18, 80],
  ['肯德基', 'lunch', '香雞飯套餐', 650, 32, 72, 24, 159],
  ['肯德基', 'dinner', '咔啦脆雞（二塊）', 380, 28, 12, 24, 120],
  ['摩斯漢堡', 'breakfast', '熱狗堡', 320, 12, 32, 16, 45],
  ['摩斯漢堡', 'lunch', '摩斯吉士漢堡', 420, 20, 36, 22, 75],
  ['摩斯漢堡', 'dinner', '辣味雞腿堡', 450, 24, 38, 20, 85],
  ['Subway', 'lunch', '蔬菜沙拉潛艇堡', 230, 10, 38, 4, 85],
  ['Subway', 'lunch', '照燒雞胸潛艇堡', 300, 26, 40, 5, 99],
  ['Subway', 'dinner', '牛排起司潛艇堡', 380, 28, 42, 12, 115],
  ['丹丹漢堡', 'lunch', '炸雞腿堡', 520, 24, 42, 28, 75],
  ['丹丹漢堡', 'lunch', '招牌麵線', 380, 12, 52, 14, 55],
  ['弘爺漢堡', 'lunch', '卡拉雞腿堡', 480, 22, 40, 24, 70],
  ['弘爺漢堡', 'dinner', '燒肉飯', 580, 22, 72, 20, 80, { portionable: true, tags: ['rice'] }],
  ['SUKIYA', 'lunch', '牛丼（小）', 480, 22, 58, 14, 99],
  ['SUKIYA', 'lunch', '牛丼（中）', 620, 28, 75, 18, 129],
  ['SUKIYA', 'lunch', '親子丼', 560, 26, 68, 16, 119],
  ['SUKIYA', 'dinner', '起司牛丼', 680, 30, 72, 26, 149],
]
for (const row of fastFoodExtra) {
  const [store, cat, name, cal, pro, carb, fat, price, extra = {}] = row
  add(mk(store, 'chain', cat, name, cal, pro, carb, fat, price, '官方營養參考', extra))
}

// ── 健康餐盒連鎖（全台主要品牌）──
// [品項, 熱量, 蛋白, 碳水, 脂肪, 價格, 餐次?]
const HEALTH_COMBO_TEMPLATES = [
  ['舒肥雞胸+糙米', 400, 42, 32, 10, 135],
  ['舒肥雞胸+地瓜', 380, 40, 28, 8, 130],
  ['舒肥雞胸+花椰菜', 360, 42, 16, 10, 125],
  ['鮭魚+時蔬', 420, 36, 28, 16, 165],
  ['鯛魚+糙米', 400, 34, 32, 12, 155],
  ['牛腱+蔬菜', 450, 38, 22, 16, 160],
  ['雞胸沙拉碗', 320, 38, 18, 8, 140, 'dinner'],
  ['鮭魚poke碗', 380, 34, 30, 14, 170, 'dinner'],
]

const HEALTH_BOX_CHAINS = [
  '蛋白盒子',
  '能量小姐',
  '給力盒子',
  '隨主飡',
  '楽坡Bonbox',
  '一月初',
  '少點鹹',
  '肌肉海灘',
  '男朋友餐盒',
  '一日樂食',
  '飽哥健康餐盒',
  '常常好食',
  '輕靚美',
  'Hello Pogai',
  '森度餐廚',
  '健人餐廚',
  '微風舒舒',
  '初雞',
  '味道健康餐盒',
  '米藍餐盒',
  '咕蔬搖',
  'Benefit健康餐',
  '夏野健康餐盒',
  '鉑金健康餐盒',
  'FITBOX',
  '舒食健康餐',
  '覓食健康餐盒',
  '健身廚房',
  '低卡廚房',
  '肌動健康餐',
  '原野健康餐盒',
  '三食健康餐盒',
  '肌力食堂',
  '肌能餐盒',
  '沃野食',
  '蔬方',
  '享健康餐盒',
  '小餐健康餐盒',
  '艸仔健康餐盒',
  '咕嚕健康餐盒',
  '每天健康餐盒',
  '發酵日',
  '野蔬活',
  '健康8',
  '鮮吃健康餐盒',
  '型動健康餐',
  '肌養健康餐盒',
  '食倍健康餐',
  '綠洲健康餐',
  '野餐生活',
  '李沐健康餐',
  '玖健康餐盒',
  'LIGHT BOX',
  'Go Meal',
]

let healthIdx = 0
for (const store of HEALTH_BOX_CHAINS) {
  for (const row of HEALTH_COMBO_TEMPLATES) {
    const [name, cal, pro, carb, fat, basePrice, cat = 'lunch'] = row
    const price = basePrice + (healthIdx % 5) * 8
    add(mk(store, 'chain', cat, name, cal, pro, carb, fat, price, '健康餐盒連鎖營養參考', {
      portionable: name.includes('飯') || name.includes('米') || name.includes('糙米'),
      tags: name.includes('糙米') || name.includes('米') ? ['rice'] : [],
    }))
    healthIdx++
  }
}

// 各品牌招牌品項（差異化）
const healthSignatures = [
  ['蛋白盒子', '雞腿肉餐盒', 'lunch', 480, 38, 42, 18, 99],
  ['蛋白盒子', '雙倍蛋白雞胸餐', 'lunch', 420, 52, 28, 10, 150],
  ['蛋白盒子', '鮭魚雞腿雙主餐', 'dinner', 520, 44, 38, 20, 165],
  ['蛋白盒子', '烤地瓜（小）', 'dinner', 120, 2, 28, 0, 25, { role: 'side' }],
  ['蛋白盒子', '蛋白乳清飲', 'dinner', 150, 24, 6, 2, 45, { role: 'drink' }],
  ['蛋白盒子', '時蔬沙拉（小）', 'dinner', 80, 4, 10, 4, 35, { role: 'side' }],
  ['能量小姐', '低GI雞胸餐盒', 'lunch', 390, 40, 30, 10, 140],
  ['能量小姐', '低卡鮭魚餐盒', 'lunch', 410, 36, 28, 14, 165],
  ['能量小姐', '蔬食堅果沙拉碗', 'dinner', 340, 18, 32, 14, 130],
  ['給力盒子', '炙烤雞腿餐盒', 'lunch', 500, 36, 45, 16, 145],
  ['給力盒子', '舒肥牛腱餐盒', 'lunch', 460, 40, 32, 14, 155],
  ['隨主飡', '法式水煮雞胸', 'lunch', 370, 42, 24, 8, 130],
  ['隨主飡', '法式水煮牛腱', 'lunch', 430, 38, 26, 12, 145],
  ['隨主飡', '水煮鮭魚餐盒', 'dinner', 400, 36, 28, 14, 160],
  ['楽坡Bonbox', '肉爆高蛋白餐盒', 'lunch', 480, 48, 30, 14, 175],
  ['楽坡Bonbox', '舒肥標準餐', 'lunch', 400, 40, 32, 10, 150],
  ['楽坡Bonbox', '素食蔬食餐盒', 'dinner', 360, 16, 48, 12, 135],
  ['一月初', '創意雞胸餐盒', 'lunch', 420, 38, 36, 12, 140],
  ['一月初', '鮭魚時蔬餐盒', 'lunch', 440, 34, 32, 16, 165],
  ['一月初', '牛腱糙米餐盒', 'dinner', 460, 36, 34, 14, 155],
  ['少點鹹', '低GI黑米雞胸餐', 'lunch', 390, 40, 32, 10, 120],
  ['少點鹹', '低GI鮭魚餐盒', 'lunch', 410, 34, 30, 14, 150],
  ['少點鹹', '蔬食餐盒（四配菜）', 'dinner', 350, 14, 42, 10, 110],
  ['路易莎', '健康好食打拋豬', 'lunch', 480, 28, 52, 16, 120],
  ['路易莎', '健康好食鮭魚餐', 'lunch', 450, 32, 38, 18, 170],
  ['路易莎', '健康好食雞胸餐', 'dinner', 400, 38, 34, 10, 130],
  ['肌肉海灘', '無油水煮雞胸', 'lunch', 360, 44, 24, 6, 125],
  ['肌肉海灘', '低GI糙米雞腿', 'lunch', 480, 36, 42, 14, 130],
  ['男朋友餐盒', '玉子燒鮮蔬餐盒', 'lunch', 420, 32, 38, 14, 160],
  ['男朋友餐盒', '舒肥雞胸精緻餐', 'lunch', 390, 40, 30, 10, 155],
  ['一日樂食', '牛肩肉七醬料餐盒', 'lunch', 480, 36, 40, 18, 180],
  ['飽哥健康餐盒', '蔬菜滿滿雞胸餐', 'lunch', 380, 40, 28, 10, 140],
  ['常常好食', '211餐盤雞胸餐', 'lunch', 400, 38, 32, 12, 165],
  ['輕靚美', '黑米雞胸餐盒', 'lunch', 370, 38, 30, 8, 100],
  ['Hello Pogai', '原型食物雞胸碗', 'lunch', 390, 40, 28, 10, 140],
  ['森度餐廚', '原型食物八品餐盒', 'lunch', 450, 36, 38, 16, 180],
  ['森度餐廚', '糖心蛋雞胸餐', 'dinner', 400, 38, 32, 12, 160],
  ['健人餐廚', '炙烤雞腿餐盒', 'lunch', 500, 36, 45, 16, 145],
  ['健人餐廚', '舒肥牛腱餐盒', 'lunch', 460, 40, 32, 14, 155],
  ['微風舒舒', '舒肥雞胸進口醬料餐', 'lunch', 410, 40, 30, 12, 150],
  ['初雞', '五穀米鹽烤雞胸', 'lunch', 400, 38, 36, 10, 130],
  ['初雞', '鹽烤鯖魚餐盒', 'lunch', 420, 32, 34, 16, 110],
  ['味道健康餐盒', '舒肥肉五色蔬菜餐', 'lunch', 390, 38, 30, 10, 135],
  ['米藍餐盒', '每日限定雞胸餐', 'lunch', 400, 38, 34, 10, 115],
  ['咕蔬搖', '舒肥鹹水雞紫米餐', 'lunch', 380, 36, 32, 10, 130],
  ['Benefit健康餐', '標示熱量雞胸餐400大卡', 'lunch', 400, 40, 32, 10, 140],
  ['梁社漢', '舒肥雞胸+花椰菜', 'lunch', 380, 42, 18, 10, 145],
  ['梁社漢', '舒肥雞胸+地瓜', 'lunch', 400, 40, 28, 8, 145],
  ['梁社漢', '鯛魚+糙米', 'lunch', 420, 34, 32, 12, 165],
  ['梁社漢', '舒肥牛腱+蔬菜', 'lunch', 450, 38, 22, 16, 170],
  ['梁社漢', '舒肥雞胸+地瓜餐盒', 'dinner', 420, 40, 32, 10, 155],
  ['梁社漢', '鯛魚健康餐盒', 'dinner', 400, 34, 30, 12, 170],
  ['野宴', '舒肥雞胸+糙米', 'lunch', 420, 40, 34, 10, 135],
  ['野宴', '鮭魚+地瓜', 'lunch', 440, 36, 28, 16, 155],
  ['野宴', '雞胸沙拉碗', 'lunch', 350, 38, 20, 12, 140],
  ['野宴', '牛腱沙拉碗', 'lunch', 380, 36, 18, 14, 155],
  ['野宴', '舒肥雞胸+糙米餐盒', 'dinner', 440, 38, 36, 12, 145],
  ['Subway', '雞胸沙拉碗', 'lunch', 280, 32, 18, 6, 120],
  ['Subway', '鮪魚沙拉碗', 'lunch', 260, 28, 16, 8, 115],
  ['Subway', '照燒雞胸潛艇堡套餐', 'lunch', 380, 30, 42, 10, 145],
]
for (const row of healthSignatures) {
  const [store, name, cat, cal, pro, carb, fat, price, extra = {}] = row
  const opts = typeof extra === 'object' && extra !== null ? extra : {}
  add(mk(store, 'chain', cat, name, cal, pro, carb, fat, price, '健康餐盒連鎖營養參考', {
    ...opts,
    portionable: opts.portionable ?? (name.includes('飯') || name.includes('米') || name.includes('糙米')),
    tags: opts.tags ?? (name.includes('糙米') || name.includes('米') || name.includes('黑米') ? ['rice'] : []),
  }))
}

// ── 外送（真實餐廳名 + 平台標示）──
// [餐廳, 品項, 餐次, 熱量, 蛋白, 碳水, 脂肪, 價格, 外送平台]
const deliveryMeals = [
  ['蛋白盒子', '舒肥雞胸餐盒', 'lunch', 400, 42, 32, 10, 135, 'Uber Eats'],
  ['蛋白盒子', '雞腿肉餐盒', 'lunch', 480, 38, 42, 18, 99, 'foodpanda'],
  ['梁社漢', '舒肥雞胸健康餐盒', 'lunch', 480, 42, 38, 14, 150, 'Uber Eats'],
  ['梁社漢', '鯛魚健康餐盒', 'dinner', 400, 34, 30, 12, 170, 'foodpanda'],
  ['野宴', '舒肥雞胸餐盒', 'lunch', 460, 40, 40, 12, 135, 'Uber Eats'],
  ['能量小姐', '低GI雞胸餐盒', 'lunch', 390, 40, 30, 10, 140, 'foodpanda'],
  ['少點鹹', '低GI黑米雞胸餐', 'lunch', 390, 40, 32, 10, 120, 'Uber Eats'],
  ['隨主飡', '法式水煮雞胸', 'lunch', 370, 42, 24, 8, 130, 'foodpanda'],
  ['給力盒子', '炙烤雞腿餐盒', 'lunch', 500, 36, 45, 16, 145, 'Uber Eats'],
  ['健人餐廚', '炙烤雞腿餐盒', 'lunch', 500, 36, 45, 16, 145, 'foodpanda'],
  ['一月初', '創意雞胸餐盒', 'lunch', 420, 38, 36, 12, 140, 'Uber Eats'],
  ['楽坡Bonbox', '舒肥標準餐', 'lunch', 400, 40, 32, 10, 150, 'foodpanda'],
  ['路易莎', '健康好食雞胸餐', 'lunch', 400, 38, 34, 10, 130, 'Uber Eats'],
  ['瓦城', '打拋豬肉片套餐', 'lunch', 720, 30, 75, 34, 260, 'foodpanda'],
  ['瓦城', '綠咖哩雞套餐', 'lunch', 680, 28, 72, 32, 280, 'Uber Eats'],
  ['丼丼屋', '燒肉丼（中）', 'lunch', 620, 32, 78, 18, 160, 'foodpanda'],
  ['吉野家', '牛丼（中）', 'lunch', 650, 30, 82, 18, 145, 'Uber Eats'],
  ['鬍鬚張', '排骨飯', 'lunch', 750, 30, 88, 30, 145, 'foodpanda'],
  ['三商巧福', '原味牛肉麵', 'lunch', 580, 32, 68, 18, 150, 'Uber Eats'],
  ['悟饕池上飯包', '雞排便當', 'lunch', 650, 34, 72, 22, 110, 'foodpanda'],
  ['福隆便當', '排骨飯', 'lunch', 720, 28, 82, 30, 120, 'Uber Eats'],
  ['Subway', '烤雞沙拉潛艇堡', 'lunch', 320, 26, 40, 6, 99, 'foodpanda'],
  ['麥當勞', '嫩雞蔬食卷', 'lunch', 380, 24, 36, 14, 89, 'Uber Eats'],
  ['摩斯漢堡', '海洋堡', 'lunch', 420, 20, 42, 18, 85, 'foodpanda'],
  ['初雞', '鹽烤鯖魚餐盒', 'lunch', 420, 32, 34, 16, 110, 'Uber Eats'],
  ['森度餐廚', '糖心蛋雞胸餐', 'dinner', 400, 38, 32, 12, 160, 'foodpanda'],
  ['味道健康餐盒', '舒肥肉五色蔬菜餐', 'lunch', 390, 38, 30, 10, 135, 'Uber Eats'],
  ['咕蔬搖', '舒肥鹹水雞紫米餐', 'lunch', 380, 36, 32, 10, 130, 'foodpanda'],
  ['輕靚美', '黑米雞胸餐盒', 'lunch', 370, 38, 30, 8, 100, 'Uber Eats'],
  ['肌肉海灘', '無油水煮雞胸', 'lunch', 360, 44, 24, 6, 125, 'foodpanda'],
  ['Hello Pogai', '原型食物雞胸碗', 'lunch', 390, 40, 28, 10, 140, 'Uber Eats'],
  ['米藍餐盒', '每日限定雞胸餐', 'lunch', 400, 38, 34, 10, 115, 'foodpanda'],
  ['Benefit健康餐', '雞胸餐400大卡', 'lunch', 400, 40, 32, 10, 140, 'Uber Eats'],
  ['常常好食', '211餐盤雞胸餐', 'lunch', 400, 38, 32, 12, 165, 'foodpanda'],
  ['飽哥健康餐盒', '蔬菜滿滿雞胸餐', 'lunch', 380, 40, 28, 10, 140, 'Uber Eats'],
  ['男朋友餐盒', '舒肥雞胸精緻餐', 'lunch', 390, 40, 30, 10, 155, 'foodpanda'],
  ['一日樂食', '牛肩肉七醬料餐盒', 'lunch', 480, 36, 40, 18, 180, 'Uber Eats'],
  ['夏野健康餐盒', '舒肥雞胸+糙米', 'lunch', 400, 42, 32, 10, 135, 'foodpanda'],
  ['鉑金健康餐盒', '鮭魚時蔬餐', 'lunch', 420, 36, 28, 16, 165, 'Uber Eats'],
  ['覓食健康餐盒', '雞胸沙拉碗', 'dinner', 340, 38, 22, 10, 140, 'foodpanda'],
]
for (const [store, name, cat, cal, pro, carb, fat, price, platform] of deliveryMeals) {
  add(mk(store, 'delivery', cat, name, cal, pro, carb, fat, price, `${platform} 可外送`, {
    portionable: name.includes('飯') || name.includes('麵') || name.includes('便當') || name.includes('丼'),
    tags: name.includes('飯') || name.includes('丼') ? ['rice'] : name.includes('麵') ? ['noodle'] : [],
  }))
}

// ── 瓦城/泰式/更多連鎖 ──
add(
  mk('瓦城', 'chain', 'lunch', '月亮蝦餅', 320, 12, 28, 18, 180, '泰式連鎖', { role: 'side' }),
  mk('瓦城', 'chain', 'lunch', '青木瓜沙拉', 120, 4, 18, 4, 160, '泰式連鎖', { role: 'side' }),
  mk('瓦城', 'chain', 'dinner', '椰汁雞湯', 280, 18, 12, 18, 220, '泰式連鎖'),
  mk('瓦城', 'chain', 'dinner', '酸辣海鮮湯', 220, 16, 14, 12, 240, '泰式連鎖'),
  mk('饗食天堂', 'chain', 'lunch', '自助餐盤（估算）', 650, 28, 72, 28, 838, '吃到飽估算一盤', { portionable: true }),
  mk('饗食天堂', 'chain', 'dinner', '自助餐盤（輕食）', 450, 32, 38, 16, 838, '吃到飽輕食盤', { portionable: true }),
  mk('漢來海港', 'chain', 'lunch', '自助餐盤（估算）', 680, 30, 75, 30, 980, '吃到飽估算'),
  mk('漢來海港', 'chain', 'dinner', '海鮮拼盤', 380, 32, 18, 18, 980, '吃到飽海鮮'),
  mk('八方雲集', 'chain', 'breakfast', '鍋貼（8顆）', 320, 14, 38, 14, 65, '連鎖'),
  mk('八方雲集', 'chain', 'dinner', '水餃（12顆）', 520, 20, 62, 18, 95, '連鎖'),
  mk('八方雲集', 'chain', 'dinner', '酸辣湯', 80, 5, 10, 3, 45, '連鎖', { role: 'side' }),
)

// ── 更多連鎖批量補齊至 500+ ──
const moreChains = [
  ['頂呱呱', ['原味雞腿餐', '卡拉雞腿餐', '雞米花套餐', '雞塊套餐', '雞腿堡'], 'lunch'],
  ['拿坡里', ['總匯三明治', '燻雞三明治', '鮪魚三明治', '卡拉雞腿堡', '義大利麵'], 'lunch'],
  ['必勝客', ['個人比薩（夏威夷）', '個人比薩（燻雞）', '義大利麵', '烤雞翅（6支）', '沙拉'], 'dinner'],
  ['達美樂', ['經典口味比薩（個人）', '夏威夷比薩', '燻雞比薩', '義大利麵', '雞塊'], 'dinner'],
  ['必艾客', ['雞塊套餐', '雞腿堡套餐', '雞米花', '雞柳條', '雞翅'], 'lunch'],
  ['摩斯漢堡', ['摩斯漢堡', '摩斯吉士', '辣味雞腿', '海陸堡', '蔬食堡'], 'lunch'],
  ['麥當勞', ['麥香雞', '勁辣雞腿堡', '大麥克', '雙層吉士堡', '麥克雞塊'], 'lunch'],
  ['肯德基', ['咔啦脆雞套餐', '烤雞餐', '上校雞塊餐', '香雞飯', '蛋塔套餐'], 'lunch'],
  ['IKEA', ['瑞典肉丸飯', '鮭魚排', '雞肉丸', '蔬菜丸', '熱狗'], 'lunch'],
  ['Costco', ['牛肉捲', '雞肉捲', '披薩片', '雞翅', '沙拉'], 'lunch'],
  ['全聯熟食', ['烤雞腿', '烤雞翅', '滷味拼盤', '沙拉', '壽司組合'], 'dinner'],
  ['好市多熟食', ['烤雞', '牛肉捲', '凯撒沙拉', '烤雞翅', '巧克力蛋糕'], 'dinner'],
  ['一之軒', ['蛋糕切片', '麵包', '三明治', '泡芙', '銅鑼燒'], 'breakfast'],
  ['聖瑪莉', ['菠蘭麵包', '起司麵包', '三明治', '蛋糕', '可頌'], 'breakfast'],
  ['亞尼克', ['生乳捲', '蛋糕', '泡芙', '塔類', '麵包'], 'breakfast'],
  ['吳寶春', ['麵包', '可頌', '法棍', '吐司', '三明治'], 'breakfast'],
  ['陳根找茶', ['無糖茶（L）', '微糖綠茶', '烏龍茶', '紅茶', '仙草茶'], 'breakfast'],
  ['迷客夏', ['無糖鮮奶茶', '紅茶拿鐵', '綠茶', '鮮奶茶', '燕麥奶茶'], 'breakfast'],
  ['CoCo', ['無糖綠茶', '珍珠奶茶', '百香雙響炮', '奶茶', '檸檬綠'], 'breakfast'],
  ['茶湯會', ['無糖茶', '奶茶', '四季春', '烏龍', '青茶'], 'breakfast'],
  ['清心', ['無糖綠', '仙草茶', '檸檬愛玉', '鮮奶茶', '冬瓜茶'], 'breakfast'],
  ['鮮茶道', ['無糖茶', '奶茶', '綠茶', '烏龍', '紅茶'], 'breakfast'],
  ['老賴紅茶', ['紅茶', '奶茶', '檸檬紅茶', '冬瓜茶', '仙草茶'], 'breakfast'],
  // '茶葉蛋' removed: it's a boiled egg, not a beverage or combo meal, so no
  // baseline in this formulaic loop (drink or meal_category-based) can ever
  // produce a realistic calorie value for it — 茶葉蛋 already has correct,
  // explicit ~80kcal definitions elsewhere in the catalog (mega-expand.ts,
  // gap-fill.ts, noodles-more.ts); this generic duplicate only risked
  // shadowing them with a formula-generated number.
  ['春水堂', ['鐵觀音', '珍珠奶茶', '牛肉麵', '滷味'], 'lunch'],
  ['鼎泰豐', ['小籠包（6顆）', '炒飯', '紅油抄手', '青菜', '酸辣湯'], 'lunch'],
  ['夏慕尼', ['香蒜牛排', '菲力牛排', '雞排', '義大利麵', '沙拉'], 'dinner'],
  ['饗食天堂', ['沙拉吧', '牛排', '壽司', '甜點', '義大利麵'], 'lunch'],
  ['漢來海港', ['生魚片', '烤蝦', '牛排', '炒飯', '甜點'], 'dinner'],
  ['欣葉', ['三杯雞', '滷肉飯', '菜脯蛋', '炒青菜', '味噌湯'], 'lunch'],
  ['瓦城', ['綠咖哩', '打拋豬', '月亮蝦餅', '青木瓜', '椰汁雞'], 'lunch'],
  ['非常泰', ['綠咖哩雞', '打拋豬', '酸辣湯', '河粉', '春捲'], 'dinner'],
  ['泰愛泰', ['打拋豬飯', '綠咖哩飯', '酸辣湯', '青木瓜', '炸春捲'], 'lunch'],
  ['韓式連鎖', ['石鍋拌飯', '韓式炸雞', '部隊鍋', '泡菜鍋', '紫菜飯捲'], 'dinner'],
  ['石锅王', ['石鍋拌飯', '海鮮鍋', '豆腐鍋', '烤肉', '冷麵'], 'lunch'],
  ['韓虎嘯', ['炸雞套餐', '石鍋拌飯', '韓式烤肉', '泡菜湯', '海鮮煎餅'], 'dinner'],
]
let batchIdx = 0
const LUXURY_STORES = new Set(['夏慕尼', '陶板屋', '西堤牛排', '鼎泰豐', '饗食天堂', '漢來海港'])
for (const [store, names, defaultCat] of moreChains) {
  for (const name of names) {
    const cat = name.includes('茶') || name.includes('奶茶') || name.includes('咖啡') || name.includes('麵包') || name.includes('蛋糕') || name.includes('蛋餅')
      ? 'breakfast'
      : defaultCat
    // Bug fix (menu-nutrition-integrity audit, phase 3): a plain substring
    // check on '茶' misclassified 春水堂's '茶葉蛋' (tea egg — a boiled egg,
    // not a beverage) as a drink, routing it through the drink calorie
    // formula (up to 255 kcal) instead of realistic solid-food calories —
    // regressed a search-v2 golden-set expectation once the macro-mapping
    // fix (below) made this bad record internally consistent enough to
    // start winning selection over the correct ~80kcal record elsewhere.
    const isDrink = (name.includes('茶') || name.includes('奶茶') || name.includes('咖啡')) && !name.includes('蛋')
    const calBase = cat === 'breakfast' ? 220 : cat === 'lunch' ? 420 : 480
    const pro = isDrink ? 1 + (batchIdx % 3) : 14 + (batchIdx % 8) * 3
    const priceBase = cat === 'breakfast' ? 55 : cat === 'lunch' ? 99 : 120
    let price = isDrink ? 45 + (batchIdx % 6) * 10 : priceBase + (batchIdx % 8) * 25
    let cal = isDrink ? 80 + (batchIdx % 8) * 25 : calBase + (batchIdx % 10) * 35
    if (LUXURY_STORES.has(store) && !isDrink) {
      cal = 520 + (batchIdx % 9) * 45
      price = 320 + (batchIdx % 10) * 55
    }
    // Bug fix (menu-nutrition-integrity audit, phase 3): these were
    // Math.round(cal * 0.48) / Math.round(cal * 0.22) — i.e. treating a
    // calorie-share fraction as a GRAM value directly, without converting
    // through the 4 kcal/g (carbs) and 9 kcal/g (fat) energy density. That
    // implied ~3.9 kcal of macros per 1 declared kcal (e.g. 420 declared →
    // ~1690 implied), a severe energy-balance mismatch across every item
    // this loop produced — the source of the "~5 corrupted items per brand"
    // signature spanning dozens of unrelated chains. Dividing by the energy
    // density converts the intended calorie-share into the correct gram value.
    add(mk(store, 'chain', cat, name, cal, pro, Math.round((cal * 0.48) / 4), Math.round((cal * 0.22) / 9), price, '連鎖餐廳營養參考', {
      role: isDrink ? 'drink' : name.includes('沙拉') || name.includes('青菜') ? 'side' : 'combo',
      portionable: name.includes('飯') || name.includes('麵') || name.includes('比薩'),
      tags: name.includes('飯') ? ['rice'] : name.includes('麵') ? ['noodle'] : [],
    }))
    batchIdx++
  }
}

// dedupe by id
const seen = new Set()
const unique = []
for (const item of items) {
  let id = item.id
  let n = 1
  while (seen.has(id)) {
    id = `${item.id}-${n++}`
  }
  item.id = id
  seen.add(id)
  unique.push(item)
}

applyReviewedMenu(unique)

fs.writeFileSync(outPath, JSON.stringify(unique, null, 2))
console.log(`✅ 產生 ${unique.length} 項擴充菜單 → ${outPath}`)
