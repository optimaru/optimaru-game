// A thing's drawing as SVG, in the colour of the text around it. Decoration: its name stands beside it, or in the
// name of the button it is on.
import { GLYPH_BOX, GLYPH_LINE, glyphs } from './glyphs';
import type { ThingKind } from './things';

export default function ThingGlyph({
  kind,
  size,
  weight = GLYPH_LINE,
}: {
  kind: ThingKind;
  size: number;
  weight?: number;
}) {
  const { line, dots = [] } = glyphs[kind];
  return (
    <svg
      className="carry-glyph"
      width={size}
      height={size}
      viewBox={`0 0 ${GLYPH_BOX} ${GLYPH_BOX}`}
      fill="none"
      stroke="currentColor"
      strokeWidth={weight}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={line} />
      {dots.map(([x, y, r]) => (
        <circle key={`${x} ${y}`} cx={x} cy={y} r={r} fill="currentColor" stroke="none" />
      ))}
    </svg>
  );
}
