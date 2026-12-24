// Placeholder while the runner is being proven.
import { baselineSource } from '../baseline.ts';
import type { CodeLanguage } from './types.ts';
export interface Starter {
  id: string;
  language: CodeLanguage;
  source: string;
}
export const starters: Starter[] = [{ id: 'nearest', language: 'javascript', source: baselineSource }];
