// The route the visitor looks at. An index would mean another route with every better answer of a run, so a customer
// goes with it: once the answer has changed, the route in focus is the one that serves that customer now.
import type { Answer, Routes } from './session';

export interface Focus {
  /** The answer's id. */
  answer: string;
  route: number;
  /** A customer of that route. */
  customer: number;
  /** The routes the index was meant for. */
  of: Routes;
}

export function focusOn(answer: Pick<Answer, 'id' | 'routes'>, route: number): Focus | null {
  const stops = answer.routes?.[route];
  const customer = stops?.find((stop) => stop > 0);
  return answer.routes && customer !== undefined ? { answer: answer.id, route, customer, of: answer.routes } : null;
}

/** The index of the route in focus in an answer as it stands now, or null. */
export function routeInFocus(answer: Pick<Answer, 'id' | 'routes'>, focus: Focus | null): number | null {
  if (focus === null || answer.routes === null || focus.answer !== answer.id) return null;
  if (answer.routes === focus.of) return focus.route;
  const route = answer.routes.findIndex((stops) => stops.includes(focus.customer));
  return route === -1 ? null : route;
}
