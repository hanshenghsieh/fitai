'use client'

import AppOverlay from '@/components/ui/AppOverlay'
import type { FoodLogEntry } from '@/lib/banks/types'
import { getFoodLogDisplayLabel, isNutritionPendingConfirmation, nutritionStatusBadge } from '@/lib/nutrition/food-log-display'

export default function RecordNutritionDetails({ log, onClose }: { log: FoodLogEntry; onClose: () => void }) {
  const manual = log.nutrition_status === 'user_entered' ? log.user_nutrition_meta : undefined
  const portion = manual?.portion ?? log.nutrition_accuracy_meta?.serving_size
  const pending = isNutritionPendingConfirmation(log)
  const rows = [
    ['熱量', log.calories, 'kcal'], ['蛋白質', log.protein_g, 'g'], ['碳水化合物', log.carbs_g, 'g'],
    ['脂肪', log.fat_g, 'g'], ['膳食纖維', log.fiber_g ?? manual?.fiber_g, 'g'],
    ['糖', log.sugar_g ?? manual?.sugar_g, 'g'], ['鈉', log.sodium_mg ?? manual?.sodium_mg, 'mg'],
  ] as const
  return (
    <AppOverlay open onClose={onClose} variant="sheet" ariaLabel="營養明細">
      <section className="ios-bottom-sheet mx-auto w-full max-w-lg rounded-t-3xl bg-white">
        <header className="px-5 pt-5">
          <h2 className="text-lg font-semibold">{getFoodLogDisplayLabel(log)}</h2>
          <p className="mt-1 text-sm">{[nutritionStatusBadge(log), portion].filter(Boolean).join(' · ')}</p>
        </header>
        <div className="ios-bottom-sheet__scroll px-5 py-3">
          <dl className="divide-y divide-stone-200">
            {rows.map(([name, value, unit]) => (
              <div key={name} className="flex justify-between gap-3 py-2">
                <dt>{name}</dt>
                <dd className="tabular-nums">{pending ? '待確認' : value == null ? '未填寫' : `${value} ${unit}`}</dd>
              </div>
            ))}
          </dl>
          {manual?.notes && <p className="mt-3 text-sm">{manual.notes}</p>}
        </div>
        <footer className="ios-bottom-sheet__footer px-5 pb-4">
          <button type="button" onClick={onClose} className="min-h-11 w-full rounded-xl bg-stone-800 text-white">完成</button>
        </footer>
      </section>
    </AppOverlay>
  )
}
