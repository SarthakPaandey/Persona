/** @jest-environment node */

import { streamChatMessage } from '@/lib/api';

const encoder = new TextEncoder();
const answer = { message: 'Hi 👋', sources: [] };
const token = JSON.stringify({ type: 'token', token: 'Hi 👋' }) + '\n';
const final = JSON.stringify({ type: 'done', response: answer });

const originalFetch = globalThis.fetch;

function mockStream(chunks: Uint8Array[], close: boolean) {
  const cancel = jest.fn();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      if (close) controller.close();
    },
    cancel,
  });
  globalThis.fetch = jest.fn().mockResolvedValue(new Response(body));
  return { body, cancel };
}

afterEach(() => {
  globalThis.fetch = originalFetch;
});

test('finishes on done even when the connection stays open', async () => {
  const bytes = encoder.encode(token + final + '\n');
  const split = bytes.indexOf(0xf0) + 2; // Split the UTF-8 emoji across network reads.
  const { body, cancel } = mockStream([bytes.slice(0, split), bytes.slice(split)], false);
  const events = jest.fn();

  await expect(streamChatMessage({ message: 'Hello' }, events)).resolves.toEqual(answer);

  expect(events.mock.calls.map(([event]) => event)).toEqual([
    { type: 'token', token: answer.message },
    { type: 'done', response: answer },
  ]);
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(body.locked).toBe(false);
});

test('accepts a final record without a trailing newline when the server closes', async () => {
  mockStream([encoder.encode(final)], true);

  await expect(streamChatMessage({ message: 'Hello' })).resolves.toEqual(answer);
});

test('reports a broken stream if only part of an answer arrived', async () => {
  const { body } = mockStream([encoder.encode(token)], true);

  await expect(streamChatMessage({ message: 'Hello' })).rejects.toThrow(
    'Chat stream ended without a final response'
  );
  expect(body.locked).toBe(false);
});

test('rejects a final event with no answer', async () => {
  const { cancel } = mockStream([encoder.encode('{"type":"done","response":null}\n')], false);

  await expect(streamChatMessage({ message: 'Hello' })).rejects.toThrow(
    'Chat stream sent an invalid final response'
  );
  expect(cancel).toHaveBeenCalledTimes(1);
});
