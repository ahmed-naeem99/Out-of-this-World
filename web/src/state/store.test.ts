import { describe, expect, it, vi } from 'vitest';

describe('URL sync', () => {
  it('clears a shared link from the address bar when the view returns to the default', async () => {
    vi.resetModules();
    window.history.replaceState(null, '', '/?fire=2907f7034a03');
    const { useApp } = await import('./store');
    expect(useApp.getState().selected).toBe('2907f7034a03');
    useApp.getState().select(null);
    expect(window.location.search).toBe('');
  });
});
