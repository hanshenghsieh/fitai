export const PHOTO_IDENTITY_REVIEW = '（種類待確認）'

export function photoIdentityNeedsReview(label: string): boolean {
  return label.normalize('NFKC').includes('(種類待確認)')
}
