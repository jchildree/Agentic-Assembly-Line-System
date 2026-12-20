const { imageCostUsd } = require('../config/pricing');

// Thin wrapper over the OpenAI image API. gpt-image models return base64 PNG bytes
// in data[].b64_json. We decode to Buffers and compute a per-image cost; we do
// NOT write files here -- the caller owns the destination.
async function generateImages({ client, model = 'gpt-image-2.5-sunburst', prompt, size = '1024x1024', n = 1 }) {
  const response = await client.images.generate({ model, prompt, size, n });
  const data = (response && response.data) || [];
  if (data.length === 0) {
    throw new Error('OpenAI image API returned no images');
  }
  const images = data.map(item => ({
    buffer: Buffer.from(item.b64_json, 'base64'),
    ext: 'png'
  }));
  return { images, costUsd: imageCostUsd(model, size, images.length) };
}

module.exports = { generateImages };
