import {
  type CategoryConfidence,
  type FoodCategory,
  inferCategoryFromText,
} from '@/lib/nutrition/food-category-guard'

export interface PhotoVisualParse {
  detected_label: string
  visual_category: FoodCategory
  category_confidence: CategoryConfidence
  recognition_confidence?: CategoryConfidence
  possible_categories: FoodCategory[]
  visual_evidence: string[]
}

export function buildPhotoVisualParse(
  detectedLabel: string, recognitionConfidence?: CategoryConfidence
): PhotoVisualParse {
  const label = detectedLabel.trim() || '未知食物'
  const primary = inferCategoryFromText(label)
  const possible: FoodCategory[] = [primary]
  if (primary === 'burger' && !possible.includes('sandwich')) possible.push('sandwich')
  if (primary === 'sandwich' && !possible.includes('burger')) possible.push('burger')
  if (primary === 'bento' && !possible.includes('rice_bowl')) possible.push('rice_bowl')

  let confidence: CategoryConfidence = 'low'
  if (primary !== 'unknown') {
    confidence = /漢堡|壽司|摩斯|麥當勞|爭鮮|壽司郎/i.test(label) ? 'high' : 'medium'
  }

  if (recognitionConfidence === 'low' || (recognitionConfidence === 'medium' && confidence === 'high')) {
    confidence = recognitionConfidence
  }

  return {
    detected_label: label,
    visual_category: primary,
    category_confidence: confidence,
    recognition_confidence: recognitionConfidence,
    possible_categories: possible,
    visual_evidence: primary === 'unknown' ? [] : [`文字線索：${label}`],
  }
}
