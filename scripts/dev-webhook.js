'use strict';

// Dev-only: POST a SIGNED Stripe event to the local webhook edge without the
// Stripe CLI or a Stripe account. The Stripe SDK signs the payload with the
// same secret the server verifies against (webhooks.generateTestHeaderString),
// so this drives the real constructEvent -> handleStripeEvent -> creditWallet
// path offline. NEVER a production tool.
//
//   node scripts/dev-webhook.js <customer_id> [amount_usd] [event_id]
//
// Reads STRIPE_WEBHOOK_SECRET (must match the server) and AAL_WEBHOOK_URL
// (default http://localhost:8080/stripe/webhook).

const http = require('http');
const Stripe = require('stripe');

function main() {
  const [customerId, amountUsdArg, eventIdArg] = process.argv.slice(2);
  if (!customerId) {
    console.error('usage: node scripts/dev-webhook.js <customer_id> [amount_usd] [event_id]');
    process.exit(1);
  }
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) {
    console.error('STRIPE_WEBHOOK_SECRET is required (must match the server)');
    process.exit(1);
  }
  const amountUsd = Number(amountUsdArg) || 20;
  const eventId = eventIdArg || 'evt_dev_' + Date.now();
  const url = new URL(process.env.AAL_WEBHOOK_URL || 'http://localhost:8080/stripe/webhook');

  const event = {
    id: eventId,
    object: 'event',
    type: 'payment_intent.succeeded',
    data: {
      object: {
        id: 'pi_dev_' + eventId,
        object: 'payment_intent',
        customer: customerId,
        amount_received: Math.round(amountUsd * 100),
        metadata: { kind: 'topup' },
      },
    },
  };

  const payload = JSON.stringify(event);
  const stripe = new Stripe('sk_test_dummy');
  const header = stripe.webhooks.generateTestHeaderString({ payload, secret });

  const req = http.request(
    {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Stripe-Signature': header, 'Content-Length': Buffer.byteLength(payload) },
    },
    (res) => {
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => {
        console.log('HTTP ' + res.statusCode + ' ' + Buffer.concat(chunks).toString('utf8'));
        process.exit(res.statusCode < 300 ? 0 : 1);
      });
    }
  );
  req.on('error', (err) => { console.error('request failed: ' + err.message); process.exit(1); });
  req.end(payload);
}

main();
