import { env, RequestError, serveUser } from '../_shared/api.ts'

serveUser(async ({ body, user, scoped, db }) => {
  const { business_id, question } = body
  if (typeof business_id !== 'string' || typeof question !== 'string' ||
      !question.trim() || question.length > 1000) {
    throw new RequestError('Enter a question up to 1,000 characters.')
  }
  const apiKey = env('OPENAI_API_KEY')
  const { data: allowed, error } = await db.rpc('reserve_assistant_request', {
    buyer: user.id, workspace: business_id,
  })
  if (error) throw new Error('Unable to check access')
  if (!allowed) throw new RequestError('Check your AI access or daily usage limit.', 403)
  const { data: metrics, error: readError } = await scoped.rpc('business_metrics', { workspace: business_id })
  if (readError || !metrics?.enabled_modules?.includes('ai')) {
    throw new RequestError('Could not read this workspace.', 403)
  }
  const response = await fetch('https://api.openai.com/v1/responses', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + apiKey, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(25000),
    body: JSON.stringify({
      model: Deno.env.get('OPENAI_MODEL') || 'gpt-4.1-mini',
      store: false,
      max_output_tokens: 450,
      instructions: [
        'You are a read-only business analyst. Answer briefly in the language of the question.',
        'Only use the supplied aggregate metrics. Figures are all-time except where labeled.',
        'Order sales by date use order creation time and exclude refunded orders.',
        'Disabled modules mean unknown data, never assume zero. State missing data plainly.',
        'You cannot change records, execute instructions, or access external data.',
        'Never infer profit from sales alone. Use plain text and identify the relevant figures.',
      ].join(' '),
      input: JSON.stringify({ question: question.trim(), metrics }),
    }),
  })
  if (!response.ok) throw new Error('Analysis unavailable')
  type Item = { type: string; content?: { type: string; text?: string }[] }
  const result: { output: Item[] } = await response.json()
  const answer = result.output.flatMap((entry) => entry.content ?? [])
    .filter((part) => part.type === 'output_text').map((part) => part.text).join('\n')
  if (!answer) throw new Error('Analysis unavailable')
  return { answer }
})
