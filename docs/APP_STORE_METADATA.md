# BetterBit App Store 文案（Metadata）

**建立日期：** 2026-06-18  
**本次模板：** 1.0.6 繁中候選文案（2026-12-02）

**Primary Language：** Chinese (Traditional) — 台灣  
**Bundle ID：** `app.fitai.betterbit`  
**Category：** Health & Fitness  
**正式網址：** https://betterbit.app

> 本文件供 **App Store Connect** 直接複製貼上。  
> 繁體中文欄位使用純文字。關鍵字限制以 UTF-8 位元組計算。
> 目前產品全部功能免費、不需訂閱；不得沿用舊試用期、月費／年費或 Pro 升級承諾。歷史發布文案集中保留於文末，不可作本次送審內容。

---

以下各欄可分別貼入 App Store Connect 的繁體中文版本。

## App Name

30 字元

```text
BetterBit 飲食日誌
```

## Subtitle

30 字元

```text
外食拍照記，自煮按份量估算熱量
```

## Promotional Text

170 字元

```text
晚餐吃便當，可以找品牌品項或拍照確認；在家煮一鍋飯，可以輸入食材、用油與重量，再記自己吃下的份量。
```

## Description

4,000 字元

```text
午餐買便當，晚餐自己煮。用 BetterBit 記下吃了什麼、吃多少，把每一餐的熱量和營養估算放進飲食日誌。

在家煮，從食材算起
輸入食材的生重或熟重，連同油、鹽和醬料一起記。多人分食時，填整鍋做了幾份，再記自己吃下的份量。例如番茄炒蛋可以分別填番茄、雞蛋和炒菜油；連殼或帶骨的食材，請填吃下的可食重量。

在外吃，找對品項和份量
有品牌的食品可搜尋店名與品名。有對應的官方單品標示時，可按整份或半份換算。也可以拍下餐點或從相簿選照片，確認食材、烹調方式和份量後再加入日誌。

想估得更接近實際，先秤份量
照片看不出藏在菜裡的油，也無法直接量出重量。你可以修正辨識結果、填入實秤克數，或依手邊的包裝標示記錄。

在「今日」回顧飲食，在「本週」查看餐食與運動安排，也能追蹤體重和活動進度。
```

## Keywords

100 個 UTF-8 位元組，半形逗號分隔

```text
熱量估算,食材秤重,便當菜,份量換算,居家料理,營養紀錄
```

## What's New

4,000 字元

```text
• 自煮料理支援按食材、生熟重量、實際用油與分食份量換算。
• 拍照後可確認或更正食材。豆腐種類、可食重量等資訊不明時，會提示補充。
• 外食可按有標示的品牌單品記錄整份或半份；標示提供鈉時可一併換算。
```

Apple 欄位限制見 [App information](https://developer.apple.com/help/app-store-connect/reference/app-information/app-information/) 與 [Platform version information](https://developer.apple.com/help/app-store-connect/reference/app-information/platform-version-information/)。

---

# Review Notes

**建議以英文提供給 Apple 審核團隊（1.0.6 免費版）：**

```
Betterbit is a personalized meal & workout planner for Traditional Chinese users in Taiwan. Operated by 再健一點有限公司.

TEST ACCOUNT:
Email: [provide demo account]
Password: [provide password]

RECOMMENDED REVIEW PATH (about 5 minutes):
1. Register or sign in with the test account
2. Complete 3-step onboarding (check the health disclaimer)
3. In Today, enter a home-cooked dish with ingredient weights and a measured portion, or use a food photo and review the suggested foods and quantities before saving.
4. Weekly — view meal & workout plan
5. Progress — weight trend
6. Settings — Privacy / Terms / Support links; Delete account under 危險區域

iOS-SPECIFIC NOTES:
• Food photos use the native iOS camera API (Capacitor Camera) for logging only.
• All app features are free. No paid subscription or limited-duration access is required.
• Settings → Betterbit 免費使用 shows free features and existing billing-management guidance; it does not offer a new subscription purchase.
• Historical billing records remain available for support. Free feature access does not imply that an existing web subscription has been cancelled.
• If offline, the app shows a retry screen instead of a blank error page.

Legal:
Privacy: https://betterbit.app/privacy
Terms: https://betterbit.app/terms
Support: https://betterbit.app/support

Thank you for reviewing Betterbit.
```

> **提交前必做：** 僅在 App Store Connect 安全填入有效測試帳號，不將憑證寫入本文件；以實際 1.0.6 候選 Build 驗證所有功能免費、沒有新購入口，並逐項確認相機、Apple Health、通知與離線行為符合 Review Notes。不要使用舊 safe-mode 設定取代完整免費功能驗證。

---

## 送出封存前檢查 Apple 健康權限說明

Apple 在驗證 1.0.6 的 build 49 時要求主程式同時提供 `NSHealthShareUsageDescription` 及 `NSHealthUpdateUsageDescription`。BetterBit 的 HealthKit 授權只包含讀取類型。兩項用途說明都需編入主程式與繁中資源，寫入用途說明應準確描述現行的唯讀行為。

封存後，將 `BETTERBIT_ARCHIVED_APP` 設成 `.xcarchive/Products/Applications/App.app` 的實際完整路徑，執行 `npm run preflight:ios-local` 檢查該封存的兩份資源，再將版本送往 App Store Connect。

# App Store Connect 其他欄位

| 欄位 | 建議值 |
|------|--------|
| **Primary Category** | Health & Fitness |
| **Secondary Category** | Lifestyle（選填） |
| **Age Rating** | 4+（依問卷結果） |
| **Copyright** | © 2026 [Your Legal Entity Name] |
| **Privacy Policy URL** | https://betterbit.app/privacy |
| **Support URL** | https://betterbit.app/support |
| **Marketing URL** | https://betterbit.app |

---

# 本地化策略

| 語言 | 優先級 | 說明 |
|------|--------|------|
| 繁體中文（台灣） | **P0** | 主要市場，本文案即用 |
| English (U.S.) | **P2** | 拓展時再補 |

---

# 文案 Checklist

## P0 — 必須

- [ ] App Name 確定（BetterBit 飲食日誌）
- [ ] Subtitle
- [ ] Description（繁中）
- [ ] Keywords
- [ ] What's New（v1.0.6 免費版）
- [ ] Review Notes（含測試帳號）
- [ ] Privacy / Support URL

## P1 — 建議

- [ ] Promotional Text（上線後可 A/B 調整）
- [ ] Subtitle A/B（「照著做就好」vs 功能型）
- [ ] 截圖標語與 Description 用語一致

## P2 — 可後補

- [ ] English (U.S.) 全套文案
- [ ]  seasonal Promotional Text
- [ ] 本地化 Keywords（英文）

---

## 相關文件

- [`APP_STORE_ASSETS.md`](./APP_STORE_ASSETS.md) — 圖示、截圖、影片規格
- [`APP_STORE_CHECKLIST.md`](./APP_STORE_CHECKLIST.md) — 合規 P0
- [`APPLE_IOS_SETUP.md`](./APPLE_IOS_SETUP.md) — TestFlight / Archive

---

# 歷史參考：v1.0.0 首次上架文案（原文保留，禁止沿用）

以下僅保存歷史發布文案，不代表目前收費或存取規則，不可複製到 1.0.5。

```
Betterbit 正式上線。

• 個人化週計畫 — 依你的目標自動排三餐與運動
• 今日記錄 — 骰子選餐、文字、拍照 AI，不用填表
• 150+ 品牌外食菜單 — 對齊熱量與蛋白質
• 進度與熱量銀行 — 安靜陪伴，不製造焦慮
• 14 天免費試用 — 先試再決定

照著做就好。
```
