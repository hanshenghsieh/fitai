import { sesameOilReview } from './home-cooked/sesame-oil'
import { isEstimatedFoodQuantity, readFoodQuantity } from './food-quantity'
import { foodSampleChoices } from './food-sample-choice'
import { tofuPortionChoices } from './tofu-portion-choices'

/** Keep the measured edible weight when the person chooses a preparation or variety. */
export function ingredientPreparationChoices(query: string): string[] {
  const sesame = sesameOilReview(query)
  if (sesame) return sesame.choices.map(choice => choice.query)
  const group = foodSampleChoices(query)
  if (!group) return tofuPortionChoices(query)
  const quantity = readFoodQuantity(query)
  const grams = quantity?.unit === 'g' && !isEstimatedFoodQuantity(query) ? ' ' + quantity.token : ''
  return group.choices.map(label => label + grams)
}
