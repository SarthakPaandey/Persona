import { act, renderHook } from '@testing-library/react';
import { sendChatMessage, streamChatMessage } from '@/lib/api';
import { useChat } from '@/hooks/useChat';

jest.mock('@/lib/api', () => ({
  sendChatMessage: jest.fn(),
  streamChatMessage: jest.fn(),
}));

const stream = jest.mocked(streamChatMessage);
const send = jest.mocked(sendChatMessage);

beforeEach(() => {
  jest.resetAllMocks();
});

test('preserves and marks partial text without another generation request', async () => {
  stream.mockImplementationOnce(async (_payload, onEvent) => {
    onEvent?.({ type: 'token', token: 'Partial text' });
    throw new Error('connection closed');
  });
  stream.mockResolvedValueOnce({ message: 'Complete', sources: [] });
  const { result } = renderHook(() => useChat());

  await act(() => result.current.sendMessage('First question'));

  expect(result.current.messages.at(-1)).toMatchObject({
    content: 'Partial text',
    interrupted: true,
  });
  expect(result.current.isLoading).toBe(false);
  expect(send).not.toHaveBeenCalled();

  await act(() => result.current.sendMessage('Next question'));

  expect(stream.mock.calls[1][0].conversation_history).not.toContainEqual({
    role: 'assistant',
    content: 'Partial text',
  });
});

test('falls back if the stream fails before answer text arrives', async () => {
  stream.mockRejectedValueOnce(new Error('connection closed'));
  send.mockResolvedValueOnce({ message: 'Fallback answer', sources: [] });
  const warning = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
  const { result } = renderHook(() => useChat());

  try {
    await act(() => result.current.sendMessage('Question'));
  } finally {
    warning.mockRestore();
  }

  expect(send).toHaveBeenCalledTimes(1);
  expect(result.current.messages.at(-1)?.content).toBe('Fallback answer');
});
