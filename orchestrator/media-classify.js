const MEDIA_KEYWORDS = /\b(image|images|gif|gifs|picture|pictures|graphic|graphics|icon|icons|illustration|illustrations|photo|photos|thumbnail|thumbnails|sprite|sprites|wallpaper|wallpapers)\b/i;

function isMediaGenerationRequest(text) {
  if (!text) return false;
  return MEDIA_KEYWORDS.test(text);
}

function envelopeRequestsMedia(envelope) {
  if (!envelope || !Array.isArray(envelope.acceptance_criteria)) return false;
  return envelope.acceptance_criteria.some(ac => isMediaGenerationRequest(ac.description));
}

const QA_PRODUCT_TYPES = new Set(['image', 'gif']);

function productTypeRoutesToQa(productType) {
  return QA_PRODUCT_TYPES.has(productType);
}

function envelopeRoutesToQa(envelope) {
  if (envelope && typeof envelope.product_type === 'string') {
    return productTypeRoutesToQa(envelope.product_type);
  }
  return envelopeRequestsMedia(envelope);
}

module.exports = {
  isMediaGenerationRequest,
  envelopeRequestsMedia,
  productTypeRoutesToQa,
  envelopeRoutesToQa,
};
