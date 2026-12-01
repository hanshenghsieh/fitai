/**
 * BetterBit is currently free for every signed-in user.
 *
 * Keep this as the single product-level source of truth. Payment providers may
 * still contain historical subscriptions, but the app must not gate features
 * or initiate new purchases while this is enabled.
 */
export const BETTERBIT_FREE_ACCESS = true

export const BETTERBIT_FREE_LABEL = '免費使用'
export const BETTERBIT_FREE_DESCRIPTION = '所有核心功能已開放，無需訂閱。'
