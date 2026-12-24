// What the machines are called and how they are drawn, for the board and for the picture of a result: one filled
// shape each on a field of 24 by 24, told apart by its outline at a dozen pixels.
import type { Text } from '@/i18n';

export interface Machine {
  name: Text;
  /** The outline as an SVG path (fill rule: even-odd). */
  sign: string;
}

export const machines: readonly Machine[] = [
  {
    // The blade of a circular saw.
    name: { en: 'Cut', ko: '절단' },
    sign: 'M12 1.5L16.8 6.1L18.8 4L19.5 10.5L22.3 10.2L18.7 15.7L21.1 17.3L14.7 19.1L15.6 21.9L9.5 19.2L8.4 21.9L5.5 15.9L2.9 17.3L4.5 10.8L1.7 10.2L7 6.3L5.3 4L11.9 4.4ZM12 9.2a2.8 2.8 0 1 0 0 5.6a2.8 2.8 0 1 0 0-5.6Z',
  },
  {
    // A drill bit.
    name: { en: 'Drill', ko: '드릴' },
    sign: 'M8.5 1.5h7v3.2l-7 3ZM8.5 9.6l7-3v4.2l-7 3ZM8.5 15.7l7-3v3.3L12 22.5L8.5 17.6Z',
  },
  {
    // Two rams that meet at a plate.
    name: { en: 'Press', ko: '프레스' },
    sign: 'M10.4 1.5h3.2v3.8h3.6L12 10L6.8 5.3h3.6ZM3 10.7h18v2.6H3ZM10.4 22.5h3.2v-3.8h3.6L12 14l-5.2 4.7h3.6Z',
  },
  {
    // An arc.
    name: { en: 'Weld', ko: '용접' },
    sign: 'M14.2 1.5L4.6 13.6h6.1L9.2 22.5l10.2-13h-6.6Z',
  },
  {
    // A flame.
    name: { en: 'Heat', ko: '열처리' },
    sign: 'M12.6 1.5c.5 3.6 6.4 6.2 6.4 12.4c0 4.6-3.1 8.1-7 8.1s-7-3.2-7-7.5c0-3 1.6-5 3-6.4c.3 1.9 1 3 2.2 3.6C9.8 8 10.2 4.2 12.6 1.5ZM12.1 13.8c-1.6 1.5-2.4 2.6-2.4 4a2.3 2.3 0 0 0 4.6 0c0-1.4-.8-2.5-2.2-4Z',
  },
];

/** The series colour of every job, A to F. Without 3, which is too close to optimaru's green, and 7, the player's. */
export const jobSeries: readonly number[] = [1, 2, 4, 5, 6, 8];
