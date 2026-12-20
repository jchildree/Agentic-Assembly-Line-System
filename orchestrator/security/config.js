'use strict';

const PROD_ORIGINS = [
  'https://greensidegaming.org',
  'https://www.greensidegaming.org',
  'https://api.greensidegaming.org',
  'null',
];
const DEV_ORIGINS = ['http://localhost:5173', 'http://localhost:8080', 'http://localhost:3000'];
const DEV_SECRET = 'dev-insecure-secret';

function posInt(raw, fallback) {
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

function resolveSecurityConfig(env = process.env) {
  const isProd = env.NODE_ENV === 'production';

  let jwt;
  if (env.AUTH0_DOMAIN) {
    if (!env.AUTH0_AUDIENCE) {
      throw new Error('AUTH0_AUDIENCE is required when AUTH0_DOMAIN is set (the API identifier, not the client id)');
    }
    jwt = { mode: 'auth0', domain: env.AUTH0_DOMAIN, audience: env.AUTH0_AUDIENCE };
  } else {
    const alg = env.JWT_ALG || 'HS256';
    let secret = env.JWT_SECRET;
    if (!secret) {
      if (isProd) throw new Error('JWT_SECRET is required in production (or set AUTH0_DOMAIN + AUTH0_AUDIENCE)');
      secret = DEV_SECRET;
    } else if (isProd && alg.startsWith('HS') && (secret === DEV_SECRET || secret.length < 32)) {
      throw new Error('JWT_SECRET must be at least 32 characters and not the dev default in production');
    }
    jwt = { mode: 'hs256', secret, alg };
  }

  let allowedOrigins;
  const originsRaw = env.AAL_CORS_ORIGINS || env.AAL_ALLOWED_ORIGINS;
  if (originsRaw) {
    allowedOrigins = originsRaw.split(',').map(s => s.trim()).filter(Boolean);
    if (allowedOrigins.includes('*')) throw new Error('AAL_CORS_ORIGINS may not contain a wildcard');
  } else {
    allowedOrigins = isProd ? PROD_ORIGINS.slice() : PROD_ORIGINS.concat(DEV_ORIGINS);
  }

  const trustProxy = env.AAL_TRUST_PROXY || null;
  if (trustProxy && trustProxy !== 'cloudflare' && trustProxy !== 'xff') {
    throw new Error('AAL_TRUST_PROXY must be "cloudflare", "xff", or unset');
  }

  return {
    isProd,
    jwt,
    allowedOrigins,
    trustProxy,
    maxBodyBytes: posInt(env.AAL_MAX_BODY_BYTES, 1048576),
    maxTopUpUsd: posInt(env.AAL_MAX_TOPUP_USD, 500),
    globalRatePerMin: posInt(env.AAL_GLOBAL_RATE_PER_MIN, 300),
    rateLimits: {
      '/auth/callback': { limit: 10, windowMs: 60000 },
      '/auth/refresh': { limit: 30, windowMs: 60000 },
      '/wallet/topup': { limit: 10, windowMs: 60000 },
    },
  };
}

module.exports = { resolveSecurityConfig };
