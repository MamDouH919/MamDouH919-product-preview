import { BadGatewayException, BadRequestException, Injectable, Logger, UnauthorizedException } from '@nestjs/common';
import { createHmac, timingSafeEqual } from 'crypto';
import {
  CheckoutInput,
  CheckoutResult,
  CredentialField,
  Credentials,
  GatewayId,
  PaymentProvider,
  WebhookEvent,
  WebhookRequest,
} from './payment-provider';

const API = 'https://api.stripe.com/v1';
const TIMEOUT_MS = 15_000;
/** How far a signed notice's timestamp may be from now — Stripe's own default. Stops replays of an old one. */
const TOLERANCE_SECONDS = 300;

type Json = Record<string, any>;

/**
 * Stripe, through Checkout Sessions (the customer pays on a Stripe-hosted page).
 * Talks to the REST API directly, like the other gateways, so there is no SDK to
 * keep in step. Each store enters its own keys; nothing here is platform-wide.
 *
 * Amounts: Stripe takes the currency's smallest unit, which is what `amountMinor` is.
 */
@Injectable()
export class StripeProvider implements PaymentProvider {
  private readonly logger = new Logger(StripeProvider.name);

  readonly id = GatewayId.STRIPE;
  readonly name = 'Stripe';
  readonly fields: readonly CredentialField[] = [
    {
      key: 'secretKey',
      label: { en: 'Secret key', ar: 'المفتاح السري (Secret key)', es: 'Clave secreta (Secret key)' },
      secret: true,
      required: true,
      placeholder: 'sk_live_… / rk_live_…',
      hint: {
        en: 'Stripe dashboard → Developers → API keys. A restricted key (rk_…) with Checkout Sessions, PaymentIntents (read) and Refunds (write) is enough.',
        ar: 'من لوحة Stripe ← Developers ← API keys. يكفي مفتاح مقيّد (rk_…) بصلاحيات Checkout Sessions وقراءة PaymentIntents وكتابة Refunds.',
        es: 'Panel de Stripe → Developers → API keys. Basta una clave restringida (rk_…) con Checkout Sessions, PaymentIntents (lectura) y Refunds (escritura).',
      },
    },
    {
      key: 'webhookSecret',
      label: { en: 'Webhook signing secret', ar: 'مفتاح توقيع الـ Webhook', es: 'Secreto de firma del webhook' },
      secret: true,
      required: true,
      placeholder: 'whsec_…',
      hint: {
        en: 'Add an endpoint in Stripe → Developers → Webhooks pointing to this store (…/online-payments/webhook/stripe) for the events checkout.session.completed, checkout.session.async_payment_succeeded and checkout.session.async_payment_failed, then paste its signing secret.',
        ar: 'أضف endpoint في Stripe ← Developers ← Webhooks يشير لهذا المتجر (…/online-payments/webhook/stripe) للأحداث checkout.session.completed و checkout.session.async_payment_succeeded و checkout.session.async_payment_failed، ثم الصق مفتاح التوقيع.',
        es: 'Añade un endpoint en Stripe → Developers → Webhooks que apunte a esta tienda (…/online-payments/webhook/stripe) para los eventos checkout.session.completed, checkout.session.async_payment_succeeded y checkout.session.async_payment_failed, y pega su secreto de firma.',
      },
    },
  ];

  assertCredentials(credentials: Credentials): void {
    const missing = this.fields.filter((f) => f.required && !credentials[f.key]?.trim()).map((f) => f.key);
    if (missing.length) throw new BadRequestException(`Stripe is missing: ${missing.join(', ')}`);
    if (!/^(sk|rk)_(test|live)_/.test(credentials.secretKey.trim())) {
      throw new BadRequestException('The Stripe secret key must start with sk_ or rk_ (not the publishable pk_ key)');
    }
    if (!credentials.webhookSecret.trim().startsWith('whsec_')) {
      throw new BadRequestException('The Stripe webhook signing secret must start with whsec_');
    }
  }

  async createCheckout(credentials: Credentials, input: CheckoutInput): Promise<CheckoutResult> {
    this.assertCredentials(credentials);
    const form = new URLSearchParams({
      mode: 'payment',
      success_url: input.returnUrl,
      cancel_url: input.returnUrl,
      client_reference_id: input.reference,
      'metadata[reference]': input.reference,
      // The same tag on the PaymentIntent lets `inquire` find the payment, and shows it in the Stripe dashboard.
      'payment_intent_data[metadata][reference]': input.reference,
      'payment_intent_data[description]': `Order #${input.orderNumber}`,
      // One line carrying the whole total: the order already priced its lines, discount and delivery.
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': input.currencyCode.toLowerCase(),
      'line_items[0][price_data][unit_amount]': String(input.amountMinor),
      'line_items[0][price_data][product_data][name]': `Order #${input.orderNumber}`,
    });
    if (input.customer.email) form.set('customer_email', input.customer.email);

    const session = await this.call('POST', '/checkout/sessions', credentials, form);
    if (typeof session.url !== 'string' || !session.url) throw new BadGatewayException('Stripe did not return a checkout');
    return { checkoutUrl: session.url };
  }

  parseWebhook(credentials: Credentials, request: WebhookRequest): WebhookEvent {
    const secret = credentials.webhookSecret?.trim();
    const header = request.headers['stripe-signature'];
    const signature = Array.isArray(header) ? header[0] : header;
    // Stripe signs the exact bytes it sent; a re-serialised body would never match.
    if (!secret || !signature || !request.rawBody) throw new UnauthorizedException('Unsigned notification');

    const parts = signature.split(',').map((part) => part.split('=') as [string, string]);
    const timestamp = parts.find(([k]) => k === 't')?.[1];
    const candidates = parts.filter(([k]) => k === 'v1').map(([, v]) => v);
    if (!timestamp || !candidates.length || !/^\d+$/.test(timestamp)) throw new UnauthorizedException('Bad signature');

    const expected = createHmac('sha256', secret).update(`${timestamp}.`).update(request.rawBody).digest('hex');
    const valid = candidates.some((candidate) => {
      const a = Buffer.from(expected, 'utf8');
      const b = Buffer.from(candidate, 'utf8');
      return a.length === b.length && timingSafeEqual(a, b);
    });
    if (!valid) throw new UnauthorizedException('Bad signature');
    if (Math.abs(Date.now() / 1000 - Number(timestamp)) > TOLERANCE_SECONDS) throw new UnauthorizedException('Notification too old');

    let event: Json;
    try {
      event = JSON.parse(request.rawBody.toString('utf8'));
    } catch {
      throw new UnauthorizedException('Unreadable notification');
    }
    const session: Json | undefined = event?.data?.object;
    if (!session || typeof session !== 'object') return { kind: 'ignored' };

    switch (event.type) {
      case 'checkout.session.completed':
        // A delayed method (bank debit…) completes the session before the money arrives; wait for the async notice.
        return session.payment_status === 'paid' ? this.sessionEvent(session, 'paid') : { kind: 'ignored' };
      case 'checkout.session.async_payment_succeeded':
        return this.sessionEvent(session, 'paid');
      case 'checkout.session.async_payment_failed':
        return this.sessionEvent(session, 'failed');
      // Expired sessions, refunds, disputes…: authentic, nothing for us to do.
      default:
        return { kind: 'ignored' };
    }
  }

  private sessionEvent(session: Json, kind: 'paid' | 'failed'): WebhookEvent {
    const reference = session.client_reference_id ?? session.metadata?.reference;
    const intent = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id;
    if (typeof reference !== 'string' || !reference || !intent || !Number.isInteger(session.amount_total)) {
      return { kind: 'ignored' };
    }
    return {
      kind,
      reference,
      transactionId: intent,
      amountMinor: session.amount_total,
      currencyCode: String(session.currency ?? '').toUpperCase(),
    };
  }

  /**
   * What Stripe says became of an attempt: the PaymentIntent tagged with our reference
   * (`GET /v1/payment_intents/search`). Search can lag a minute behind, in which case
   * nothing is known yet and the notice (or the next ask) settles it.
   */
  async inquire(credentials: Credentials, reference: string): Promise<WebhookEvent> {
    try {
      const query = new URLSearchParams({ query: `metadata['reference']:'${reference.replace(/['\\]/g, '')}'`, limit: '1' });
      const result = await this.call('GET', `/payment_intents/search?${query}`, credentials);
      const intent: Json | undefined = result.data?.[0];
      if (intent?.status !== 'succeeded' || typeof intent.id !== 'string' || !Number.isInteger(intent.amount_received)) {
        return { kind: 'ignored' };
      }
      return {
        kind: 'paid',
        reference,
        transactionId: intent.id,
        amountMinor: intent.amount_received,
        currencyCode: String(intent.currency ?? '').toUpperCase(),
      };
    } catch (error) {
      this.logger.debug(`Stripe inquiry for ${reference}: ${(error as Error).message}`);
      return { kind: 'ignored' };
    }
  }

  /** Refund by PaymentIntent id (what `transactionId` holds). */
  async refund(credentials: Credentials, input: { transactionId: string; amountMinor: number }): Promise<void> {
    this.assertCredentials(credentials);
    await this.call(
      'POST',
      '/refunds',
      credentials,
      new URLSearchParams({ payment_intent: input.transactionId, amount: String(input.amountMinor) }),
    );
  }

  private async call(method: 'GET' | 'POST', path: string, credentials: Credentials, form?: URLSearchParams): Promise<Json> {
    let response: Response;
    try {
      response = await fetch(`${API}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${credentials.secretKey.trim()}`,
          ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
        },
        body: form?.toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.warn(`Stripe unreachable: ${error instanceof Error ? error.message : error}`);
      throw new BadGatewayException('Could not reach Stripe. Try again in a moment.');
    }
    const text = await response.text();
    let json: Json;
    try {
      json = text ? JSON.parse(text) : {};
    } catch {
      json = {};
    }
    if (!response.ok) {
      this.logger.warn(`Stripe ${response.status}: ${text.slice(0, 300)}`);
      // Stripe's message is meant for the account owner (bad key, unsupported currency) and carries no secret.
      const detail = typeof json.error?.message === 'string' ? json.error.message.slice(0, 200) : '';
      throw new BadGatewayException(`Stripe refused the request (${response.status}) ${detail}`.trim());
    }
    return json;
  }
}
