/** Letrero que asoma a la derecha del renglón mientras se desliza (`useSwipeRows`). */
export function SwipeHint() {
  return (
    <span aria-hidden className="absolute inset-y-0 left-full hidden w-24 items-center justify-center bg-brand text-xs font-semibold text-brand-fg group-data-[swiping]/row:flex">
      Ver datos
    </span>
  );
}
