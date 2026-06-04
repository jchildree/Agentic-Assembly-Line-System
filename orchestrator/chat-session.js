function assertCompressible(chat) {
  if (typeof chat.sendMessage !== 'function') {
    throw new Error('ChatSession must implement sendMessage(text)');
  }
  if (typeof chat.compress !== 'function') {
    throw new Error('ChatSession must implement compress(summaryText) -- required for Build AI context management');
  }
}

module.exports = { assertCompressible };
