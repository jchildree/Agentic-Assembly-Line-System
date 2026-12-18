#!/usr/bin/env node
'use strict';
const Stripe = require('stripe');

const DRY_RUN = process.argv.includes('--dry-run');
const APP_BASE_URL = process.env.APP_BASE_URL || 'https://api.greensidegaming.org';

async function run() {
  if (!process.env.STRIPE_SECRET_KEY && !DRY_RUN) {
    console.error('STRIPE_SECRET_KEY required');
    process.exit(1);
  }

  if (DRY_RUN) {
    console.log('[dry-run] Would create:');
    console.log('  Product: Agentic Assembly Line Subscription');
    console.log('  Price: $15/month recurring');
    console.log('  Webhook: ' + APP_BASE_URL + '/stripe/webhook (payment_intent.succeeded, checkout.session.completed, subscription and invoice events)');
    return;
  }

  const stripe = Stripe(process.env.STRIPE_SECRET_KEY);

  const products = await stripe.products.list({ limit: 100 });
  let product = products.data.find(p => p.name === 'Agentic Assembly Line Subscription');
  if (!product) {
    product = await stripe.products.create({ name: 'Agentic Assembly Line Subscription' });
    console.log('Product created:', product.id);
  } else {
    console.log('Product exists:', product.id);
  }

  const prices = await stripe.prices.list({ product: product.id, limit: 10 });
  let price = prices.data.find(p => p.unit_amount === 1500 && p.recurring && p.recurring.interval === 'month');
  if (!price) {
    price = await stripe.prices.create({
      product: product.id,
      unit_amount: 1500,
      currency: 'usd',
      recurring: { interval: 'month' },
    });
    console.log('Price created:', price.id);
  } else {
    console.log('Price exists:', price.id);
  }

  const webhookUrl = APP_BASE_URL + '/stripe/webhook';
  const webhooks = await stripe.webhookEndpoints.list({ limit: 20 });
  const existing = webhooks.data.find(w => w.url === webhookUrl);
  if (!existing) {
    const wh = await stripe.webhookEndpoints.create({
      url: webhookUrl,
      enabled_events: [
        'payment_intent.succeeded',
        'checkout.session.completed',
        'customer.subscription.created',
        'customer.subscription.deleted',
        'invoice.payment_failed',
      ],
    });
    console.log('Webhook created:', wh.id);
    console.log('Webhook secret:', wh.secret, '(save as STRIPE_WEBHOOK_SECRET)');
  } else {
    console.log('Webhook exists:', existing.id);
  }

  console.log('\nDone. Product ID: ' + product.id + '  Price ID: ' + price.id);
}

run().catch(err => { console.error(err.message); process.exit(1); });
