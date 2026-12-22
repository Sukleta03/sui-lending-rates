import { describe, expect, it, vi } from 'vitest';

// Any import of React from here on fails the test that made it.
vi.mock('react', () => {
  throw new Error('React was loaded');
});

describe('the site views the social posts read', () => {
  it('load without React, which the collector does not have', async () => {
    const site = await import('../src/social/site.ts');
    expect(site.groupBlocksView).toBeTypeOf('function');
    expect(site.ratedApps).toBeTypeOf('function');
  });
});
