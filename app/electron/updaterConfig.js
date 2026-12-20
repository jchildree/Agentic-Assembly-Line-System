'use strict';

const FEED_URL = 'https://api.greensidegaming.org/releases';

const CHANNELS = Object.freeze({
  stable: Object.freeze({ updaterChannel: 'latest', winFile: 'latest.yml', macFile: 'latest-mac.yml' }),
  beta: Object.freeze({ updaterChannel: 'beta', winFile: 'beta.yml', macFile: 'beta-mac.yml' }),
});

const ARTIFACT_NAME = 'Agentic-Assembly-Line-${version}-${arch}.${ext}';

function resolveChannel(name) {
  return Object.prototype.hasOwnProperty.call(CHANNELS, name) ? name : 'stable';
}

function getFeedConfig(name) {
  const key = resolveChannel(name);
  return { provider: 'generic', url: FEED_URL, channel: CHANNELS[key].updaterChannel };
}

module.exports = { FEED_URL, CHANNELS, ARTIFACT_NAME, resolveChannel, getFeedConfig };
