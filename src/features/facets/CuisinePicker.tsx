import { useId } from 'react'
import { useTranslation } from 'react-i18next'
import { ChevronDown, ChevronUp } from 'lucide-react'
import { cuisineAvatarBackground, cuisinePillTokens, emojiForCuisine } from './cuisines'
import { cuisineLabel } from './cuisineCatalog'
import { CuisineOptions } from './CuisineOptions'
import { useCuisinePicker } from './useCuisinePicker'
import type { RankedCuisine } from './cuisineRanking'
import { cn } from '../../lib/cn'

/**
 * Picks a place's category: closed, it reads the way the list tile does — the avatar and the name
 * in its own color, in the reader's language — with no "Cuisine" label, since a category may as
 * well be a bar or a bakery. Open, every option is a pastel pill ranked by use — the top eight,
 * the current one always among them, then "+N more" — and one tap picks and closes, picking the
 * chosen one again clears it, and "Other…" takes a free-typed name (saved as a curated key when it
 * names one, in either language) — kept when focus leaves the field, so a name typed without OK
 * is not lost. Saving is the caller's: the detail modal writes on every pick, the add form holds
 * the value until it submits.
 */
export function CuisinePicker({
  value,
  options,
  onChange,
}: {
  value: string | null | undefined
  options: readonly RankedCuisine[]
  onChange: (cuisine: string | undefined) => void
}) {
  const { t } = useTranslation()
  const optionsId = useId()
  const picker = useCuisinePicker(value, options, onChange)
  const { open, chosen, triggerRef, toggle } = picker
  const name = cuisineLabel(chosen, t)

  return (
    <div>
      <button
        ref={triggerRef}
        type="button"
        onClick={toggle}
        aria-expanded={open}
        aria-controls={open ? optionsId : undefined}
        aria-label={t('cuisinePicker.triggerAria', { name })}
        className="flex w-full items-center gap-3 rounded-[14px] bg-white py-2 pr-3 pl-2 text-left shadow-chip transition hover:bg-gray-50"
      >
        <span
          aria-hidden="true"
          className={cn(
            'grid h-10 w-10 shrink-0 place-items-center rounded-xl text-xl',
            !chosen && 'bg-white opacity-80 ring-[1.5px] ring-gray-300 grayscale ring-inset',
          )}
          style={chosen ? { background: cuisineAvatarBackground(chosen) } : undefined}
        >
          {emojiForCuisine(chosen)}
        </span>
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-[15px] font-bold',
            !chosen && 'text-gray-600',
          )}
          style={chosen ? { color: cuisinePillTokens(chosen).color } : undefined}
        >
          {name}
        </span>
        <span className="inline-flex shrink-0 items-center gap-0.5 text-[13px] font-semibold text-brand-strong">
          {t(
            open ? 'cuisinePicker.close' : chosen ? 'cuisinePicker.change' : 'cuisinePicker.choose',
          )}
          {open ? (
            <ChevronUp size={16} aria-hidden="true" />
          ) : (
            <ChevronDown size={16} aria-hidden="true" />
          )}
        </span>
      </button>

      {open && (
        <CuisineOptions id={optionsId} label={t('cuisinePicker.optionsAria')} picker={picker} />
      )}
    </div>
  )
}
