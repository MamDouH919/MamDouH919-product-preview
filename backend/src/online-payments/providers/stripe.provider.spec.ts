import { BadRequestException, UnauthorizedException } from '@nestjs/common';
import { createHmac } from 'crypto';
import { StripeProvider } from './stripe.provider';

const WHSEC = 'whsec_test_secret';
const credentials = { secretKey: 'sk_test_abc', webhookSecret: WHSEC };

const session = (overrides: Record<string, unknown> = {}) => ({
  id: 'cs_test_1',
  client_reference_id: 'attempt-ref-1',
  payment_intent: 'pi_123',
  payment_status: 'paid',
  amount_total: 31500,
  currency: 'usd',
  ...overrides,
});

/** A notice signed the way Stripe documents: HMAC-SHA256 of `${t}.${rawBody}`. */
function notice(type: string, object: unknown, { secret = WHSEC, t = Math.floor(Date.now() / 1000) } = {}) {
  const rawBody = Buffer.from(JSON.stringify({ id: 'evt_1', type, data: { object } }));
  const v1 = createHmac('sha256', secret).update(`${t}.`).update(rawBody).digest('hex');
  return { body: {}, rawBody, query: {}, headers: { 'stripe-signature': `t=${t},v1=${v1}` } };
}

describe('StripeProvider', () => {
  const stripe = new StripeProvider();

  describe('credentials', () => {
    it('accepts test and restricted keys', () => {
      expect(() => stripe.assertCredentials(credentials)).not.toThrow();
      expect(() => stripe.assertCredentials({ ...credentials, secretKey: 'rk_live_x' })).not.toThrow();
    });

    it('refuses a missing, publishable or malformed key', () => {
      expect(() => stripe.assertCredentials({ secretKey: 'sk_test_x' })).toThrow(BadRequestException);
      expect(() => stripe.assertCredentials({ ...credentials, secretKey: 'pk_test_x' })).toThrow(BadRequestException);
      expect(() => stripe.assertCredentials({ ...credentials, webhookSecret: 'nope' })).toThrow(BadRequestException);
    });
  });

  describe('webhook', () => {
    it('reads a signed completed payment', () => {
      expect(stripe.parseWebhook(credentials, notice('checkout.session.completed', session()))).toEqual({
        kind: 'paid',
        reference: 'attempt-ref-1',
        transactionId: 'pi_123',
        amountMinor: 31500,
        currencyCode: 'USD',
      });
    });

    it('waits for the async notice when the session completed but is unpaid', () => {
      const event = notice('checkout.session.completed', session({ payment_status: 'unpaid' }));
      expect(stripe.parseWebhook(credentials, event)).toEqual({ kind: 'ignored' });
    });

    it('reads async success and failure', () => {
      expect(stripe.parseWebhook(credentials, notice('checkout.session.async_payment_succeeded', session())).kind).toBe('paid');
      expect(stripe.parseWebhook(credentials, notice('checkout.session.async_payment_failed', session())).kind).toBe('failed');
    });

    it('ignores authentic events it has no use for', () => {
      expect(stripe.parseWebhook(credentials, notice('checkout.session.expired', session()))).toEqual({ kind: 'ignored' });
      expect(stripe.parseWebhook(credentials, notice('charge.refunded', {}))).toEqual({ kind: 'ignored' });
    });

    it('rejects a wrong secret, a tampered body, a missing signature and a stale timestamp', () => {
      expect(() => stripe.parseWebhook(credentials, notice('checkout.session.completed', session(), { secret: 'whsec_other' }))).toThrow(UnauthorizedException);

      const tampered = notice('checkout.session.completed', session());
      tampered.rawBody = Buffer.from(JSON.stringify({ type: 'checkout.session.completed', data: { object: session({ amount_total: 1 }) } }));
      expect(() => stripe.parseWebhook(credentials, tampered)).toThrow(UnauthorizedException);

      expect(() => stripe.parseWebhook(credentials, { ...notice('x', {}), headers: {} })).toThrow(UnauthorizedException);
      expect(() => stripe.parseWebhook(credentials, { ...notice('x', {}), rawBody: undefined })).toThrow(UnauthorizedException);

      const old = Math.floor(Date.now() / 1000) - 3600;
      expect(() => stripe.parseWebhook(credentials, notice('checkout.session.completed', session(), { t: old }))).toThrow(UnauthorizedException);
    });
  });

  describe('API calls', () => {
    afterEach(() => jest.restoreAllMocks());
    const respond = (status: number, json: unknown) =>
      jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify(json), { status }));

    it('opens a Checkout Session for the whole total', async () => {
      const fetchMock = respond(200, { url: 'https://checkout.stripe.com/c/pay/cs_test_1' });
      const result = await stripe.createCheckout(credentials, {
        reference: 'attempt-ref-1',
        amountMinor: 31500,
        currencyCode: 'USD',
        orderNumber: 42,
        customer: { name: 'Jane Doe', email: 'jane@example.com' },
        notificationUrl: 'https://api.example.com/online-payments/webhook/stripe',
        returnUrl: 'https://shop.example.com/orders/1',
      });
      expect(result).toEqual({ checkoutUrl: 'https://checkout.stripe.com/c/pay/cs_test_1' });

      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api.stripe.com/v1/checkout/sessions');
      expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer sk_test_abc');
      const form = new URLSearchParams(init!.body as string);
      expect(form.get('client_reference_id')).toBe('attempt-ref-1');
      expect(form.get('line_items[0][price_data][unit_amount]')).toBe('31500');
      expect(form.get('line_items[0][price_data][currency]')).toBe('usd');
      expect(form.get('customer_email')).toBe('jane@example.com');
    });

    it("surfaces Stripe's refusal", async () => {
      respond(400, { error: { message: 'Invalid currency' } });
      await expect(
        stripe.createCheckout(credentials, {
          reference: 'r', amountMinor: 100, currencyCode: 'XXX', orderNumber: 1, customer: { name: 'A' }, notificationUrl: '', returnUrl: 'https://x.test',
        }),
      ).rejects.toThrow(/Invalid currency/);
    });

    it('refunds against the PaymentIntent', async () => {
      const fetchMock = respond(200, { id: 're_1' });
      await stripe.refund(credentials, { transactionId: 'pi_123', amountMinor: 500 });
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe('https://api.stripe.com/v1/refunds');
      const form = new URLSearchParams(init!.body as string);
      expect(form.get('payment_intent')).toBe('pi_123');
      expect(form.get('amount')).toBe('500');
    });

    it('inquire reports a succeeded intent as paid, anything else as unknown', async () => {
      respond(200, { data: [{ id: 'pi_123', status: 'succeeded', amount_received: 31500, currency: 'usd' }] });
      expect(await stripe.inquire(credentials, 'attempt-ref-1')).toEqual({
        kind: 'paid', reference: 'attempt-ref-1', transactionId: 'pi_123', amountMinor: 31500, currencyCode: 'USD',
      });
      respond(200, { data: [] });
      expect(await stripe.inquire(credentials, 'attempt-ref-1')).toEqual({ kind: 'ignored' });
      respond(500, {});
      expect(await stripe.inquire(credentials, 'attempt-ref-1')).toEqual({ kind: 'ignored' });
    });
  });
});
