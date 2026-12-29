import { vi } from 'vitest';

/** Runs `ask` while the chat models of the config have a price. For a test file whose `listModels` is a mock that knows no model. */
export async function withPrices<T>(ask: () => Promise<T>): Promise<T> {
  const { listModels } = await import('../../src/server/llm.js');
  const { getConfig } = await import('../../src/server/config.js');
  const { readerModel, filterModel, reconcilerModel, writerModel } = getConfig().llm;
  const chat = [readerModel || filterModel, reconcilerModel || writerModel].map((id) => ({ id, name: id, promptPrice: 1, completionPrice: 4 }));
  vi.mocked(listModels).mockResolvedValue({ chat, decisions: [] } as never);
  try {
    return await ask();
  } finally {
    vi.mocked(listModels).mockResolvedValue({ chat: [], decisions: [] });
  }
}
