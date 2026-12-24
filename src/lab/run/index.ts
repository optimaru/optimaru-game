// The Lab's code runner: executes a visitor's own solver, in JavaScript or Python, in the visitor's browser.
// types.ts is the contract, docs/lab-code-runner.md the guide. The page imports from here.
export { createCodeRunner } from './runner.ts';
export { LIMITS, maxCells } from './limits.ts';
export { starters } from './starters.ts';
export type { Starter } from './starters.ts';
export type {
  CodeEvents,
  CodeHandle,
  CodeLanguage,
  CodeLogLine,
  CodeOutcome,
  CodePhase,
  CodeProblemReport,
  CodeReport,
  CodeRequest,
  CodeRunner,
} from './types.ts';
