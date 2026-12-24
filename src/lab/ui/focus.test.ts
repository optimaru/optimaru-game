import { describe, expect, it } from 'vitest';
import { focusOn, routeInFocus } from './focus';

describe('the route the visitor looks at', () => {
  const before = { id: 'a1', routes: [[3, 4], [5, 6, 7], [8]] };

  it('is an index as long as the answer stands', () => {
    const focus = focusOn(before, 1);
    expect(routeInFocus(before, focus)).toBe(1);
    expect(routeInFocus({ ...before, id: 'a2' }, focus)).toBeNull();
    expect(routeInFocus(before, null)).toBeNull();
  });

  it('stays with its customer when a run finds a better answer', () => {
    const focus = focusOn(before, 1);
    expect(
      routeInFocus(
        {
          id: 'a1',
          routes: [
            [8, 5],
            [3, 4, 7, 6],
          ],
        },
        focus
      )
    ).toBe(0);
    expect(routeInFocus({ id: 'a1', routes: [[8, 7]] }, focus)).toBeNull();
    expect(routeInFocus({ id: 'a1', routes: null }, focus)).toBeNull();
  });

  it('a route that visits nobody, or is none, cannot be looked at', () => {
    expect(focusOn({ id: 'a1', routes: [[], [0]] }, 0)).toBeNull();
    expect(focusOn({ id: 'a1', routes: [[], [0]] }, 1)).toBeNull();
    expect(focusOn({ id: 'a1', routes: null }, 0)).toBeNull();
    expect(focusOn(before, 9)).toBeNull();
  });
});
