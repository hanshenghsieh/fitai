/** Historical provider pricing; new product access is currently free. */

import { BETTERBIT_FREE_ACCESS, BETTERBIT_FREE_LABEL } from '@/lib/free-access'

export const SUBSCRIPTION_PRICE_MONTHLY = 'NT$190 / 月'
export const SUBSCRIPTION_PRICE_MONTHLY_SHORT = 'NT$190'
export const SUBSCRIPTION_PRICE_YEARLY = 'NT$990 / 年'
export const SUBSCRIPTION_PRICE_YEARLY_SHORT = 'NT$990'
export const SUBSCRIPTION_PRICE_YEARLY_PER_MONTH = '約 NT$83 / 月'
export const SUBSCRIPTION_YEARLY_SAVINGS = '現省 NT$1,290（57%）'

/** Default label for single-plan surfaces (IAP monthly) */
export const SUBSCRIPTION_PRICE_LABEL = BETTERBIT_FREE_ACCESS ? BETTERBIT_FREE_LABEL : SUBSCRIPTION_PRICE_MONTHLY
