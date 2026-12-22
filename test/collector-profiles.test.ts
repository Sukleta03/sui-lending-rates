import { describe, expect, it, vi } from 'vitest';

const updateProfiles = vi.fn();
vi.mock('../src/profiles/file.ts', () => ({ updateProfiles: (...args: unknown[]) => updateProfiles(...args) }));
const { profilesStep } = await import('../src/collector/jobs.ts');

const HOUR = 3_600_000;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('profile refresh in the collector', () => {
  it('retries an hour after a failed run and waits a day after a good one', async () => {
    updateProfiles.mockRejectedValueOnce(new Error('no profile could be read'));
    profilesStep('protocols.json', 0, new Map());
    await settle();
    expect(profilesStep('protocols.json', HOUR / 2, new Map())).toBe('failed("no profile could be read")');
    expect(updateProfiles).toHaveBeenCalledTimes(1);

    updateProfiles.mockResolvedValueOnce({ problems: [] });
    profilesStep('protocols.json', HOUR, new Map());
    expect(updateProfiles).toHaveBeenCalledTimes(2);
    await settle();
    expect(profilesStep('protocols.json', 20 * HOUR, new Map())).toBe('ok');
    expect(updateProfiles).toHaveBeenCalledTimes(2);
    updateProfiles.mockResolvedValueOnce({ problems: [] });
    profilesStep('protocols.json', 25 * HOUR, new Map());
    expect(updateProfiles).toHaveBeenCalledTimes(3);
  });
});
