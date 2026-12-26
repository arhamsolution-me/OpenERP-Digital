import { createClient, type SupabaseClient, type User } from 'npm:@supabase/supabase-js@2.95.3'

export function env(key: string) {
  const value = Deno.env.get(key)
  if (!value) throw new Error('Missing ' + key)
  return value
}

const auth = { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }

export function privilegedClient() {
  return createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth })
}

type Context = {
  user: User
  body: Record<string, unknown>
  scoped: SupabaseClient
  db: SupabaseClient
}

export class RequestError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message)
  }
}

export function serveUser(handler: (ctx: Context) => Promise<object>, desktop = false) {
  Deno.serve(async (req) => {
    const origin = req.headers.get('origin')
    const primary = new URL(env('APP_URL')).origin
    const allowed = new Set([primary])
    if (primary === 'https://openerpdigital.site') {
      allowed.add('https://openerp-digital.vercel.app')
      allowed.add('http://127.0.0.1:5182')
    }
    if (desktop) allowed.add('openerp://desktop')
    const headers = {
      'Access-Control-Allow-Origin': origin && allowed.has(origin) ? origin : primary,
      'Vary':'Origin',
      'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Cache-Control': 'no-store',
    }
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
    const requestId = crypto.randomUUID()
    try {
      if (req.method !== 'POST') throw new RequestError('Expected POST', 405)
      const authorization = req.headers.get('Authorization') ?? ''
      if (!authorization.startsWith('Bearer ')) throw new RequestError('Sign in first', 401)
      const scoped = createClient(env('SUPABASE_URL'), env('SUPABASE_ANON_KEY'), {
        auth, global: { headers: { Authorization: authorization } },
      })
      const { data: { user }, error } = await scoped.auth.getUser(authorization.slice(7))
      if (error || !user) throw new RequestError('Session expired. Sign in again.', 401)
      const {error: accessError}=await scoped.from('profiles').select('user_id').eq('user_id',user.id).single()
      if(accessError)throw new RequestError('Verify your session and second factor.',403)
      const raw = await req.text()
      if (raw.length > 8192) throw new RequestError('Request too long', 413)
      const body = JSON.parse(raw)
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new RequestError('Invalid request')
      const result = await handler({ user, scoped, body, db: privilegedClient() })
      return Response.json(result, { headers })
    } catch (error) {
      if (error instanceof RequestError) return Response.json({ error: error.message }, { status: error.status, headers })
      if (error instanceof SyntaxError) return Response.json({ error: 'Invalid JSON' }, { status: 400, headers })
      console.error('Request failed', requestId, error instanceof Error ? error.name : 'Unknown')
      return Response.json({ error: 'Service unavailable', requestId }, { status: 503, headers })
    }
  })
}
