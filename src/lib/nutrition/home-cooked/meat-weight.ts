/** A measured portion must match the edible part and cooking state of its reference. */
export function meatWeightClarification(label: string): string | null {
  if (/帶骨|含骨|連骨/.test(label) && /雞|鴨|鵝|豬|牛|羊|排骨|肋排/.test(label)) {
    const skinHint = /雞|鴨|鵝/.test(label) ? '也請註明是否吃皮。' : ''
    return '請填去骨後實際吃下的肉重與部位，註明生重或熟重。' + skinHint
  }
  if (/(?:去骨|無骨)/.test(label) && /雞腿/.test(label)) {
    const skin = /帶皮|含皮|去皮|無皮/.test(label)
    const state = /生|熟|烤|蒸|水煮/.test(label)
    if (!skin || !state) {
      const missing = !skin && !state ? '是否吃皮，以及秤的是生重或熟重' : !skin ? '是否吃皮' : '秤的是生重或熟重'
      return '去骨雞腿肉請註明' + missing + '。可填「去骨去皮雞腿肉（生）」或「去骨帶皮雞腿肉（熟）」並保留原克數。'
    }
  }
  if (/骰子牛/.test(label) && !/肩|里肌|肋|腰脊|後腿/.test(label)) {
    return '骰子牛指切法，各部位的油脂差異很大。請填包裝標示的牛肉部位、生重或熟重，或依包裝營養標示手動填寫。'
  }
  if (/牛小排/.test(label)) {
    if (!/生|熟/.test(label)) {
      return '請註明牛小排的生重或熟重，以及是否含骨，例如「去骨牛小排（生）220g」。也可以依包裝營養標示填寫。'
    }
    if (/熟/.test(label) && /去骨|無骨|燒烤片/.test(label)) {
      return '目前去骨牛小排燒烤片的參考是生肉。可填下鍋前的去骨生重與吃下的比例，或使用適用於熟肉的包裝營養標示。'
    }
  }
  return null
}
