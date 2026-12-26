import Stripe from 'npm:stripe@18.5.0'
import { env } from './api.ts'

export const stripe = new Stripe(env('STRIPE_SECRET_KEY'), {
  httpClient: Stripe.createFetchHttpClient(),
  maxNetworkRetries: 2,
})
export const cryptoProvider = Stripe.createSubtleCryptoProvider()
