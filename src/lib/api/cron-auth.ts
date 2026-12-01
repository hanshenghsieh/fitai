/** Server-only authorization for scheduled jobs and their internal notification calls. */
export function getCronAuthorizationHeader(): string | null {
  const secret = process.env.CRON_SECRET
  // Never turn missing configuration (or a copied redaction) into a valid credential.
  if (!secret || /\s/.test(secret) || ['undefined', 'null', '[SENSITIVE]'].includes(secret)) {
    return null
  }
  return `Bearer ${secret}`
}

export function isAuthorizedCronRequest(request: Pick<Request, 'headers'>): boolean {
  const expected = getCronAuthorizationHeader()
  return expected !== null && request.headers.get('authorization') === expected
}
