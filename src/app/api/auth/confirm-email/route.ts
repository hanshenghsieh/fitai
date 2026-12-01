import { NextRequest } from 'next/server'
import { handleCorsOptions, jsonWithCors } from '@/lib/api/cors'

export async function OPTIONS(request: NextRequest) {
  return handleCorsOptions(request)
}

export async function POST(req: NextRequest) {
  // No repository caller needs this legacy admin shortcut. Email ownership must
  // be verified through Supabase Auth, never by accepting an arbitrary user ID.
  return jsonWithCors({
    code: 'EMAIL_CONFIRM_ENDPOINT_RETIRED',
    error: 'This endpoint is retired. Use the official Supabase Auth email verification flow.',
  }, req, { status: 410 })
}
