import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { logExpected } from '@throng/core';

/**
 * The record that the first-start dialog was seen (082 FR-014l): a small file in the app's state folder, never in
 * settings.json, so clearing it changes no setting. A missing or unreadable file is "never recorded".
 */
export function fileSeenRecord(path: string): {
  read(): Promise<'seen' | 'cleared' | null>;
  write(state: 'seen' | 'cleared'): Promise<void>;
} {
  return {
    async read() {
      try {
        const parsed = JSON.parse(await readFile(path, 'utf8')) as { state?: unknown };
        return parsed.state === 'seen' || parsed.state === 'cleared' ? parsed.state : null;
      } catch (error) {
        logExpected('external-programs-seen: read the record', 'no record yet on a first start, or a damaged one: either counts as never recorded', error);
        return null;
      }
    },
    async write(state) {
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, JSON.stringify({ state }), 'utf8');
    },
  };
}
