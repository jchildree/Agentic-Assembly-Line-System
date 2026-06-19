'use strict';

// Q8/Q14 per-tier session/device limits. Pure, data-driven, fail-closed. The
// tier->limit map is injected (config/ADR-022 numbers set at launch), so this
// module hard-codes no tier table.

function evaluateSessionLimit({ tier, activeSessions, limitsByTier } = {}) {
  const rule = limitsByTier && limitsByTier[tier];
  if (!rule || typeof rule.maxSessions !== 'number') {
    return { proceed: false, reason: 'unknown_tier_fail_closed' };
  }
  if (!Number.isFinite(activeSessions) || activeSessions < 0) {
    return { proceed: false, reason: 'invalid_active_sessions' };
  }
  const proceed = activeSessions < rule.maxSessions;
  return {
    proceed,
    reason: proceed ? 'within_session_limit' : 'session_limit_reached',
    maxSessions: rule.maxSessions,
  };
}

module.exports = { evaluateSessionLimit };
