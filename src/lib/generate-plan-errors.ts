import { BETTERBIT_FREE_ACCESS } from '@/lib/free-access'

const FREE_PLAN_ACCESS_MESSAGE = '所有功能均免費開放。計畫暫時無法建立，請重新整理後再試一次。'

export type GeneratePlanErrorCode =
  | 'UNAUTHORIZED'
  | 'MISSING_PROFILE'
  | 'MISSING_GOAL'
  | 'MISSING_REQUIRED_FIELDS'
  | 'SUBSCRIPTION_REQUIRED'
  | 'SAVE_FAILED'
  | 'UNKNOWN'

export function messageForGeneratePlanError(input: {
  error?: string
  code?: string
}): string {
  switch (input.code) {
    case 'UNAUTHORIZED':
      return '請先登入後再試一次。'
    case 'MISSING_PROFILE':
    case 'MISSING_GOAL':
    case 'MISSING_REQUIRED_FIELDS':
      return input.error ?? '請先到「我的」完成基本設定。'
    case 'SUBSCRIPTION_REQUIRED':
      if (BETTERBIT_FREE_ACCESS) return FREE_PLAN_ACCESS_MESSAGE
      return input.error ?? '試用期已結束，請訂閱後繼續使用。'
    case 'SAVE_FAILED':
      return '計畫存檔失敗，再試一次。'
    default:
      return '計畫暫時無法建立，請再試一次。'
  }
}

/** Final UI boundary for stale cached/server errors from older native builds. */
export function safeGeneratePlanErrorForDisplay(message: string | null | undefined): string {
  if (!message) return '計畫暫時無法建立，請再試一次。'
  if (
    BETTERBIT_FREE_ACCESS &&
    /試用[^。！？\n]*(?:結束|到期|過期|完了)|(?:訂閱|付費)[^。！？\n]*(?:繼續|解鎖)|(?:訂閱|會員)[^。！？\n]*(?:到期|過期|失效)|(?:需要|請先|必須)(?:付費|訂閱)|trial[\s_-]*(?:period[\s_-]*)?(?:has[\s_-]*)?(?:expired|ended)|subscription[\s_-]*(?:required|expired)/i.test(message)
  ) {
    return FREE_PLAN_ACCESS_MESSAGE
  }
  if (
    /before initialization|referenceerror|typeerror|syntaxerror|at\s+\w+|webpack|turbopack/i.test(
      message
    )
  ) {
    return '計畫暫時無法建立，請再試一次。'
  }
  return message
}
