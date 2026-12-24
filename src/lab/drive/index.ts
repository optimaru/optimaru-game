// The Lab's engine runs, as the page uses them: `driveEngine`, bound to the page's engine and clock. Everything about
// it is in types.ts (what it promises), drive.ts (how it is done) and docs/lab-engine.md (why, and what was measured).
import { getEngine } from '@/lib/engine';
import { createDrive } from './drive.ts';
import type { DriveEngine } from './types.ts';

export * from './types.ts';

/** Runs the optimaru engine on a problem of the Lab. */
export const driveEngine: DriveEngine = createDrive({ engine: getEngine, now: () => performance.now() });
