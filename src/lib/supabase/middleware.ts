import { createServerClient } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'

/** Page cookie refresh/redirects only; API handlers own their authorization. */
export async function updateSession(request: NextRequest) {
  const { pathname } = request.nextUrl
  // Native API requests authenticate with their bearer token in the route.
  // A redundant cookie-based Auth request here can fail before that handler.
  // Match the path boundary so unrelated pages such as /apiary stay protected.
  if (pathname === '/api' || pathname.startsWith('/api/')) {
    return NextResponse.next({ request })
  }

  const requestId = request.headers.get('X-Client-Request-Id')
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  console.log('[WEIGHT_TRACE:1_middleware_getUser_start]', { request_id: requestId, pathname: request.nextUrl.pathname })
  const { data: { user } } = await supabase.auth.getUser()
  console.log('[WEIGHT_TRACE:2_middleware_getUser_completed]', { request_id: requestId, hasUser: !!user })

  const isAuthRoute = pathname.startsWith('/login') || pathname.startsWith('/register')
  const isLegalRoute = pathname === '/privacy' || pathname === '/terms' || pathname === '/support'
  const isGrowthRoute = pathname.startsWith('/growth')
  const isPublicAsset = pathname.startsWith('/_next') || pathname.startsWith('/favicon')

  if (!user && !isAuthRoute && !isLegalRoute && !isGrowthRoute && !isPublicAsset && pathname !== '/') {
    const url = request.nextUrl.clone()
    url.pathname = '/login'
    return NextResponse.redirect(url)
  }

  if (user && isAuthRoute) {
    const url = request.nextUrl.clone()
    url.pathname = '/dashboard'
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}
