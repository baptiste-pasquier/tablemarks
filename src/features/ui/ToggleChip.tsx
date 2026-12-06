import type { CSSProperties, ReactNode } from 'react'
import { cn } from '../../lib/cn'

type ToggleChipShape = 'segment' | 'pill'
type ToggleChipSize = 'chip' | 'button'

/**
 * A pill's height and type. `chip` is the filter row's touch-sized pill; `button` takes `Button`'s
 * `secondary` format (text-sm, medium weight, no minimum height) for a toggle that sits among
 * secondary buttons, such as "I don't remember when" beside the verdict picker.
 */
const PILL_SIZE: Record<ToggleChipSize, { base: string; inactiveWeight: string }> = {
  chip: { base: 'min-h-10 text-xs', inactiveWeight: '' },
  button: { base: 'text-sm', inactiveWeight: 'font-medium' },
}

// Exact active/hover/disabled class values preserved byte-for-byte from SortBar's `segmentClass`
// and FilterBar's local `Chip` (KTD4) — no new values invented, no KD1 (Button) reconciliation
// applied here.
/**
 * What a selected pill wears when its caller does not name a color of its own: the same brand
 * color as the primary buttons, so "selected" reads as one idea across the app.
 */
const DEFAULT_ACTIVE_PILL = 'bg-brand text-white'

/** A background/text pair a pill wears in both states, e.g. a cuisine's pastel pair. */
type ChipTint = { background: string; color: string }

function chipClass(
  shape: ToggleChipShape,
  active: boolean,
  disabled: boolean,
  activeTone: string | undefined,
  tinted: boolean,
  size: ToggleChipSize,
): string {
  if (shape === 'segment') {
    if (disabled) return 'min-h-10 px-3 py-1.5 text-xs font-medium text-gray-300 cursor-not-allowed'
    return `min-h-10 px-3 py-1.5 text-xs font-medium transition ${
      active ? 'bg-brand-soft font-semibold text-brand-strong' : 'text-gray-600 hover:bg-gray-50'
    }`
  }
  // A tinted pill already reads as its thing without being selected, so it keeps its colors in
  // both states and the selection shows as a ring (see `chipStyle`) instead of a fill.
  const { base, inactiveWeight } = PILL_SIZE[size]
  const pill = cn('inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 transition', base)
  if (tinted) return cn(pill, 'font-semibold hover:brightness-95')
  // Soft Pop is borderless, so relief tells a chip from the white card it sits on -- `shadow-chip`
  // is denser than a card's for that reason. Only the selected chip takes a fill, which is what
  // makes the selection findable among a dozen siblings; the pastel fill it replaced did not.
  return active
    ? cn(pill, activeTone ?? DEFAULT_ACTIVE_PILL, 'font-semibold shadow-chip')
    : cn(pill, inactiveWeight, 'bg-white text-gray-700 shadow-chip hover:bg-gray-50')
}

function chipStyle(
  active: boolean,
  tint: ChipTint | undefined,
  activeColor: string | undefined,
): CSSProperties | undefined {
  if (tint) {
    return {
      background: tint.background,
      color: tint.color,
      boxShadow: active ? `0 0 0 2px ${tint.color}` : undefined,
    }
  }
  return active && activeColor ? { background: activeColor } : undefined
}

/**
 * Shared toggle-chip primitive (R5, KD4/KTD4): one component backs both SortBar's connected
 * segmented group and FilterBar's standalone cuisine/status/verdict pills, via a `shape` prop.
 *
 * `shape="segment"` renders only the button's own active/hover/disabled treatment — no
 * self-border or self-rounding. The connecting group chrome (the shared rounded pill wrapper and
 * the divider between SortBar's two segments) stays bespoke markup in `SortBar.tsx`, passed in via
 * `className` when needed, since that wrapper isn't duplicated anywhere else.
 *
 * `shape="pill"` renders the full standalone rounded, shadowed pill `FilterBar.tsx` uses today.
 * Content (an emoji, an icon, a label) is left entirely to `children` (KTD4), so nothing
 * color/icon-shaped is hardcoded here.
 *
 * Callers keep owning `active`/`onClick` computation (KTD5) — e.g. FilterBar's lowercase-key
 * normalization stays at the call site, not in this component.
 */
export function ToggleChip({
  shape,
  size = 'chip',
  active,
  activeTone,
  activeColor,
  tint,
  disabled = false,
  'aria-label': ariaLabel,
  onClick,
  className = '',
  children,
}: {
  shape: ToggleChipShape
  /** Pill only: see {@link PILL_SIZE}. A segment keeps SortBar's own sizing. */
  size?: ToggleChipSize
  /**
   * The pressed state, announced as `aria-pressed`. Omitted, the chip is a plain button that wears
   * the unselected look, e.g. a tag chip whose click removes it.
   */
  active?: boolean
  /**
   * Surface + text classes for the selected state, replacing the brand fill. A chip that filters
   * for a colored thing wears that thing's color when selected, so the row of verdict chips reads
   * as the badges it selects rather than as four identical brand-colored pills.
   */
  activeTone?: string
  /**
   * A selected fill computed at runtime, for a color no class can name — a cuisine's marker color
   * is an `oklch()` value derived from its hue. Wins over `activeTone`, and always pairs with white
   * text, which the solid cuisine form is tested to carry at AA.
   */
  activeColor?: string
  /**
   * Pill only: colors worn in both states, for a chip that picks one of many colored things — the
   * cuisine picker's options. Selected, it adds a ring in the tint's text color rather than a fill.
   * Wins over `activeTone` and `activeColor`.
   */
  tint?: ChipTint
  disabled?: boolean
  /** Names the chip when its content alone would not, e.g. a tag chip whose click removes it. */
  'aria-label'?: string
  onClick: () => void
  className?: string
  children: ReactNode
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={active}
      aria-label={ariaLabel}
      onClick={onClick}
      className={cn(
        chipClass(
          shape,
          active ?? false,
          disabled,
          activeColor ? 'text-white' : activeTone,
          shape === 'pill' && tint !== undefined,
          size,
        ),
        className,
      )}
      style={chipStyle(active ?? false, shape === 'pill' ? tint : undefined, activeColor)}
    >
      {children}
    </button>
  )
}
