import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LinkData } from '../../types';

const mocks = vi.hoisted(() => ({
  rows: [] as { id: string; original_url: string }[],
  loadError: null as Error | null,
  updateUser: vi.fn(),
}));

vi.mock('../storage/supabaseClient', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../storage/supabaseClient')>()),
  isSupabaseConfigured: () => true,
  supabase: {
    auth: {
      getUser: async () => ({ data: { user: { id: 'u1' } } }),
      getSession: async () => ({ data: { session: { access_token: 'token-1' } } }),
      updateUser: mocks.updateUser,
    },
    from: () => ({
      select: () => ({
        eq: async () => (mocks.loadError ? { data: null, error: mocks.loadError } : { data: mocks.rows, error: null }),
      }),
    }),
  },
}));

import { SupabaseAdapter } from '../storage/supabaseAdapter';
import { AssetRepository } from '../storage/repositories/AssetRepository';
import { LinkRepository } from '../storage/repositories/LinkRepository';
import { UserRepository } from '../storage/repositories/UserRepository';

const link = { id: 'l1', shortCode: 'abc' } as LinkData;

// The adapter used to keep its own connection that nothing ever opened, so
// all of this silently did nothing.
describe('supabaseAdapter uses the shared database connection', () => {
  const adapter = SupabaseAdapter.getInstance();
  const fetchMock = vi.fn();
  const syncCall = (method: string) => ['/api/link/sync', expect.objectContaining({
    method,
    body: JSON.stringify({ shortCode: 'abc' }),
    headers: expect.objectContaining({ Authorization: 'Bearer token-1' }),
  })];
  let updateLink: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    mocks.rows = [];
    mocks.loadError = null;
    mocks.updateUser.mockReset().mockResolvedValue({});
    fetchMock.mockReset().mockResolvedValue(new Response('{}'));
    vi.stubGlobal('fetch', fetchMock);
    vi.spyOn(LinkRepository.prototype, 'getLink').mockResolvedValue(link);
    vi.spyOn(LinkRepository.prototype, 'deleteLink').mockResolvedValue(undefined);
    updateLink = vi.spyOn(LinkRepository.prototype, 'updateLink').mockResolvedValue(link);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('refreshes the saved redirect after an edit', async () => {
    await adapter.updateLink('l1', { title: 'New title' });
    expect(fetchMock.mock.calls).toEqual([syncCall('POST')]);
  });

  it('removes the saved redirect of a deleted link', async () => {
    await adapter.deleteLink('l1');
    expect(fetchMock.mock.calls).toEqual([syncCall('DELETE')]);
  });

  it('puts a new photo on the login profile too', async () => {
    vi.spyOn(AssetRepository.prototype, 'uploadAvatar').mockResolvedValue('https://img.test/me.png');
    vi.spyOn(UserRepository.prototype, 'updateProfile').mockResolvedValue(undefined as never);
    await adapter.uploadAvatar('u1', new File(['x'], 'me.png'));
    expect(mocks.updateUser).toHaveBeenCalledWith({ data: { avatar_url: 'https://img.test/me.png' } });
  });

  it('knows who is signed in, which Export CSV needs', async () => {
    expect(await adapter.getUser()).toEqual({ id: 'u1' });
  });

  it('changes only the tag on existing links', async () => {
    mocks.rows = [
      { id: 'flipkart', original_url: 'https://www.flipkart.com/phone/p/itm123abc?pid=MOBXYZ&affid=old' },
      { id: 'amazon', original_url: 'https://www.amazon.in/dp/B0ABCDEFGH?th=1&tag=old-21' },
      { id: 'already right', original_url: 'https://amazon.in/dp/B0ABCDEFGH?tag=new-21' },
      { id: 'another site', original_url: 'https://example.com/?tag=keep' },
      { id: 'lookalike site', original_url: 'https://notamazon.in/?tag=keep' },
    ];
    await adapter.propagateAffiliateTags('u1', 'new-21', 'newflip');
    expect(updateLink.mock.calls).toEqual([
      ['flipkart', { originalUrl: 'https://www.flipkart.com/phone/p/itm123abc?pid=MOBXYZ&affid=newflip' }],
      ['amazon', { originalUrl: 'https://www.amazon.in/dp/B0ABCDEFGH?th=1&tag=new-21' }],
    ]);
  });

  it("leaves a shop's links alone when no tag is saved for it", async () => {
    mocks.rows = [
      { id: 'amazon', original_url: 'https://www.amazon.in/dp/B0ABCDEFGH?th=1&tag=old-21' },
      { id: 'short amazon', original_url: 'https://amzn.to/abc' },
    ];
    await adapter.propagateAffiliateTags('u1', '', 'newflip');
    expect(updateLink).not.toHaveBeenCalled();
  });

  it('reports a failure instead of claiming the links were updated', async () => {
    mocks.loadError = new Error('offline');
    await expect(adapter.propagateAffiliateTags('u1', 'new-21')).rejects.toThrow('offline');
  });
});
