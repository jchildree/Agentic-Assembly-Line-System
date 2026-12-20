const { generateImages } = require('../openai-image');

function fakeClient(b64List) {
  return {
    images: {
      generate: jest.fn().mockResolvedValue({
        data: b64List.map(b64 => ({ b64_json: b64 }))
      })
    }
  };
}

test('returns one decoded buffer per requested image with a png extension', async () => {
  const oneByteB64 = Buffer.from([1, 2, 3]).toString('base64');
  const client = fakeClient([oneByteB64, oneByteB64]);

  const out = await generateImages({ client, model: 'gpt-image-2.5-sunburst', prompt: 'a red square', size: '1024x1024', n: 2 });

  expect(client.images.generate).toHaveBeenCalledWith({ model: 'gpt-image-2.5-sunburst', prompt: 'a red square', size: '1024x1024', n: 2 });
  expect(out.images).toHaveLength(2);
  expect(Buffer.isBuffer(out.images[0].buffer)).toBe(true);
  expect(out.images[0].buffer).toEqual(Buffer.from([1, 2, 3]));
  expect(out.images[0].ext).toBe('png');
  expect(out.costUsd).toBeCloseTo(0.2496, 5);
});

test('throws a clear error when the API returns no image data', async () => {
  const client = { images: { generate: jest.fn().mockResolvedValue({ data: [] }) } };
  await expect(generateImages({ client, model: 'gpt-image-2.5-sunburst', prompt: 'x', size: '1024x1024', n: 1 }))
    .rejects.toThrow('OpenAI image API returned no images');
});
