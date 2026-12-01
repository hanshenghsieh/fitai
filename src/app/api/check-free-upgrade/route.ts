import { NextRequest } from 'next/server'
import { requireApiUser } from '@/lib/api/auth'
import { handleCorsOptions, jsonWithCors } from '@/lib/api/cors'
import { countQualifiedDaysInMonth } from '@/lib/checkin-utils'
import { BETTERBIT_FREE_ACCESS } from '@/lib/free-access'

export async function OPTIONS(request: NextRequest) {
  return handleCorsOptions(request)
}

export async function GET(req: NextRequest) {
  // Retire the old paid-plan reward before loading billing or querying user data.
  // Old clients get an explicit free-product result, never a new trial/reward.
  if (BETTERBIT_FREE_ACCESS) {
    return jsonWithCors({
      success: true,
      code: 'PRODUCT_IS_FREE',
      freeAccess: true,
      rewardProgramActive: false,
      qualifies: false,
      message: 'BetterBit 全部功能已免費開放，無需試用、訂閱或達標獎勵。既有訂閱請至原付款平台管理。',
    }, req)
  }

  try {
    const auth = await requireApiUser(req)
    if (!auth.ok) return auth.response
    const { user, supabase } = auth

    const lastMonth = new Date()
    lastMonth.setMonth(lastMonth.getMonth() - 1)
    const year = lastMonth.getFullYear()
    const month = lastMonth.getMonth()

    const monthStart = new Date(year, month, 1)
    const monthEnd = new Date(year, month + 1, 0)

    const { data: checkins } = await supabase
      .from('daily_checkins')
      .select('checkin_date, diet_items, workout_items')
      .eq('user_id', user.id)
      .gte('checkin_date', monthStart.toISOString().split('T')[0])
      .lte('checkin_date', monthEnd.toISOString().split('T')[0])

    const completedDays = countQualifiedDaysInMonth(checkins ?? [], year, month)
    const qualifiesForFreeUpgrade = completedDays >= 20

    const { data: subscription } = await supabase
      .from('subscriptions')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(1)
      .single()

    if (!subscription) {
      return jsonWithCors({
        qualifies: false,
        message: '還沒有訂閱',
        completedDays,
      }, req)
    }

    if (qualifiesForFreeUpgrade && subscription.stripe_subscription_id) {
      try {
        const { stripe } = await import('@/lib/stripe')
        const stripeSubscription = await stripe.subscriptions.retrieve(
          subscription.stripe_subscription_id
        ) as { current_period_end: number }

        const nextBillingDate = new Date(stripeSubscription.current_period_end * 1000)
        nextBillingDate.setMonth(nextBillingDate.getMonth() + 1)

        await stripe.subscriptions.update(subscription.stripe_subscription_id, {
          trial_end: Math.floor(nextBillingDate.getTime() / 1000),
        })

        await supabase.from('free_upgrades').insert({
          user_id: user.id,
          completed_days: completedDays,
          free_month_start: new Date(stripeSubscription.current_period_end * 1000).toISOString(),
          free_month_end: nextBillingDate.toISOString(),
        })

        return jsonWithCors({
          success: true,
          qualifies: true,
          completedDays,
          message: `🎉 恭喜！達標 ${completedDays} 天，下月免費升級！`,
        }, req)
      } catch (stripeErr) {
        console.error('Stripe update error:', stripeErr)
        return jsonWithCors({
          qualifies: true,
          completedDays,
          message: `達標 ${completedDays} 天，符合免費升級資格，請聯繫客服處理`,
        }, req)
      }
    }

    return jsonWithCors({
      qualifies: false,
      completedDays,
      requiredDays: 20,
      remainingDays: Math.max(0, 20 - completedDays),
      message: completedDays > 0
        ? `還差 ${20 - completedDays} 天達成免費升級 💪`
        : '加油！堅持達標 20 天即可免費升級',
    }, req)
  } catch (err) {
    console.error('Error checking free upgrade:', err)
    return jsonWithCors(
      { error: err instanceof Error ? err.message : 'Failed' },
      req,
      { status: 500 }
    )
  }
}
