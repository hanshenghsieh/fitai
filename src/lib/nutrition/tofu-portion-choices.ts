import { readFoodQuantity } from './food-quantity'

/** Keep the portion already entered while the person identifies the tofu. */
export function tofuPortionChoices(query: string): string[] {
  const quantity = readFoodQuantity(query)
  const name = (quantity?.name ?? query).normalize('NFKC').replace(/\s+/g, '')
  if (!/^(?:原味)?豆腐(?:塊)?$/u.test(name)) return []
  return ['板豆腐', '嫩豆腐', '油豆腐'].map(type => quantity ? type + ' ' + quantity.token : type)
}
