import { pl } from '../i18n/pl';

// Widok z góry w skali 90 px na metr: ściana na y = 30, telefon 1 m od niej, linia rzutu 2,37 m od niej.
const WALL_Y = 30;
const METER = 90;
const BOARD_X = 110;
const PHONE = { x: BOARD_X + METER, y: WALL_Y + METER };
const THROW_LINE_Y = WALL_Y + Math.round(2.37 * METER);
// Łuk kąta 45° między prostą prostopadłą do ściany a kierunkiem na tarczę.
const ARC_RADIUS = 30;
const ARC_END = { x: PHONE.x - ARC_RADIUS * Math.SQRT1_2, y: PHONE.y - ARC_RADIUS * Math.SQRT1_2 };

const line = 'stroke-(--color-text-sub)';
const guide = 'stroke-(--color-text-muted)';
const label = 'fill-(--color-text-sub) font-display text-[15px] font-semibold';

export function CameraSetupDrawing() {
  return (
    <svg viewBox="0 0 320 280" role="img" aria-label={pl.setupDrawing} className="block h-auto w-full max-w-md">
      <line x1={10} y1={WALL_Y} x2={310} y2={WALL_Y} strokeWidth={4} className={line} />
      <text x={306} y={WALL_Y - 10} textAnchor="end" className={label}>
        {pl.setupWall}
      </text>

      <rect x={BOARD_X - 20} y={WALL_Y} width={40} height={10} rx={2} className="fill-(--color-accent)" />
      <text x={BOARD_X} y={WALL_Y + 28} textAnchor="middle" className={label}>
        {pl.setupBoard}
      </text>

      <line x1={PHONE.x} y1={PHONE.y} x2={BOARD_X} y2={WALL_Y + 10} strokeWidth={1.5} strokeDasharray="4 4" className={guide} />
      <line x1={PHONE.x} y1={PHONE.y} x2={PHONE.x} y2={PHONE.y - 44} strokeWidth={1.5} strokeDasharray="2 3" className={guide} />
      <path
        d={`M${PHONE.x} ${PHONE.y - ARC_RADIUS} A${ARC_RADIUS} ${ARC_RADIUS} 0 0 0 ${ARC_END.x} ${ARC_END.y}`}
        fill="none"
        strokeWidth={2}
        className={line}
      />
      <text x={PHONE.x - 16} y={PHONE.y - 46} textAnchor="middle" className={label}>
        {pl.setupAngle}
      </text>

      <rect
        x={PHONE.x - 15}
        y={PHONE.y - 4}
        width={30}
        height={8}
        rx={2}
        transform={`rotate(-45 ${PHONE.x} ${PHONE.y})`}
        className="fill-(--color-text)"
      />

      <line x1={250} y1={WALL_Y} x2={250} y2={PHONE.y} strokeWidth={1.5} className={line} />
      <line x1={244} y1={PHONE.y} x2={256} y2={PHONE.y} strokeWidth={1.5} className={line} />
      <line x1={PHONE.x + 12} y1={PHONE.y} x2={244} y2={PHONE.y} strokeWidth={1} strokeDasharray="2 3" className={guide} />
      <text x={258} y={WALL_Y + METER / 2 + 5} className={label}>
        {pl.setupDistance}
      </text>

      <line x1={40} y1={THROW_LINE_Y} x2={180} y2={THROW_LINE_Y} strokeWidth={4} className={line} />
      <text x={BOARD_X} y={THROW_LINE_Y + 24} textAnchor="middle" className={label}>
        {pl.setupThrowLine}
      </text>
    </svg>
  );
}
