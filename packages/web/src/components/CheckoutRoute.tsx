import type { Hit } from '@autoscore/schema';
import { hitLabel } from '../game/hit-label';
import { pl } from '../i18n/pl';
import { CardRings } from './CardRings';
import { ROUTE_CHIP } from './CheckoutCard';

// Jak na karcie zamknięcia ekranu gry: biały tekst na jasnym końcu gradientu wymaga pogrubienia i co najmniej 19 px.
const LABEL = 'relative font-display text-[19px] leading-none font-bold tracking-[0.16em] uppercase';
// Niski rząd w karcie Finishera. Rzutki są mniejsze, żeby etykieta i trzy rzutki stały obok siebie przy 1280 px.
const ROW_CHIP =
  'sc-route-chip rounded-(--radius-chip) bg-(--color-route-chip) px-3 font-display text-[33px] leading-[1.1] font-extrabold whitespace-nowrap text-(--color-on-accent)';

const LAYOUT = {
  block: {
    box: 'max-w-full flex-col items-center gap-2.5 px-4 pt-3 pb-4 lg:px-5.5 lg:pt-4 lg:pb-5',
    label: `${LABEL} whitespace-nowrap`,
    chips: 'gap-3',
    chip: ROUTE_CHIP,
    rings: '-top-12 -right-12',
  },
  row: {
    box: 'w-full flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5',
    label: LABEL,
    chips: 'gap-2',
    chip: ROW_CHIP,
    rings: '-top-20 -right-20',
  },
} as const;

export interface CheckoutRouteProps {
  route: readonly Hit[];
  layout: keyof typeof LAYOUT;
}

// Podpowiedziana trasa zamknięcia na karcie celu „Końcówek” i Finishera.
export function CheckoutRoute({ route, layout }: CheckoutRouteProps) {
  const classes = LAYOUT[layout];
  return (
    <div className={`sc-checkout flex shrink-0 ${classes.box}`}>
      <CardRings className={`${classes.rings} size-40 text-(--color-on-accent) opacity-(--opacity-checkout-rings)`} />
      <span className={classes.label}>{pl.checkoutInDarts(route.length)}</span>
      <span className={`relative flex flex-nowrap ${classes.chips}`}>
        {route.map((hit, index) => (
          <span key={index} className={classes.chip}>
            {hitLabel(hit)}
          </span>
        ))}
      </span>
    </div>
  );
}
