import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { writeFileAtomic } from '../files.ts';
import type { SocialState } from './types.ts';

/** The bot's memory: one JSON file and the drafts' pictures beside it, in one folder. */

export function emptyState(): SocialState {
  return { telegramOffset: 0, lastDraftAtMs: 0, lastMetricsAtMs: 0, drafts: [], posts: [], depositSnapshot: null };
}

/** How many drafts the file keeps; posts are all kept (a few a week). */
const DRAFTS_KEPT = 200;

export class StateFile {
  readonly dir: string;

  constructor(dir: string) {
    this.dir = dir;
  }

  get file(): string {
    return join(this.dir, 'state.json');
  }

  image(id: string): string {
    return join(this.dir, 'images', `${id}.png`);
  }

  async load(): Promise<SocialState> {
    try {
      return { ...emptyState(), ...(JSON.parse(await readFile(this.file, 'utf8')) as Partial<SocialState>) };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return emptyState();
      throw error;
    }
  }

  /** Writes the state whole, so a crash never leaves half a file. */
  async save(state: SocialState): Promise<void> {
    await mkdir(join(this.dir, 'images'), { recursive: true });
    state.drafts = state.drafts.slice(-DRAFTS_KEPT);
    writeFileAtomic(this.file, JSON.stringify(state, null, 1));
  }

  async saveImage(id: string, png: Uint8Array): Promise<void> {
    await mkdir(join(this.dir, 'images'), { recursive: true });
    await writeFile(this.image(id), png);
  }

  async readImage(id: string): Promise<Uint8Array> {
    return new Uint8Array(await readFile(this.image(id)));
  }
}
