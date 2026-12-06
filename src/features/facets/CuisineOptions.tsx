import { useTranslation } from 'react-i18next'
import { Check, Plus } from 'lucide-react'
import { Button } from '../ui/Button'
import { ToggleChip } from '../ui/ToggleChip'
import { cuisinePillTokens, emojiForCuisine } from './cuisines'
import type { useCuisinePicker } from './useCuisinePicker'

/**
 * The option list of a cuisine picker: ranked pills, "+N more" and the "Other…" field, all read
 * from the picker hook's return. The category picker and the tag editor each pass their own label.
 */
export function CuisineOptions({
  id,
  label,
  picker,
}: {
  id: string
  label: string
  picker: ReturnType<typeof useCuisinePicker>
}) {
  const { t } = useTranslation()
  const {
    expanded,
    typing,
    custom,
    chosenKey,
    shown,
    hiddenCount,
    groupRef,
    pick,
    submitCustom,
    keepDraft,
    setCustom,
    startTyping,
    stopTyping,
    toggleExpanded,
  } = picker

  return (
    <div
      ref={groupRef}
      id={id}
      role="group"
      aria-label={label}
      className="mt-2.5 flex flex-wrap gap-1.5"
    >
      {shown.map((option) => {
        const selected = option.key === chosenKey
        const tokens = cuisinePillTokens(option.value)
        return (
          <ToggleChip
            key={option.key}
            shape="pill"
            active={selected}
            tint={tokens}
            onClick={() => pick(selected ? undefined : option.value)}
            className="max-w-full"
          >
            <span aria-hidden="true" className="shrink-0">
              {emojiForCuisine(option.value)}
            </span>
            <span className="min-w-0 truncate">{option.label}</span>
            {selected && (
              <Check size={14} strokeWidth={2.6} aria-hidden="true" className="shrink-0" />
            )}
          </ToggleChip>
        )
      })}
      {hiddenCount > 0 && (
        <Button
          type="button"
          variant="secondary"
          size="xs"
          aria-expanded={expanded}
          aria-controls={id}
          onClick={toggleExpanded}
        >
          {expanded ? t('filters.collapse') : t('filters.showMore', { count: hiddenCount })}
        </Button>
      )}
      {typing ? (
        <span className="flex w-full items-center gap-2">
          <input
            autoFocus
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            onBlur={(e) => keepDraft(e.relatedTarget)}
            onKeyDown={(e) => {
              // Enter also confirms an input method's composition (Japanese, Chinese…): that
              // one belongs to the IME, not to this field.
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) submitCustom()
              // Cancels the typing only: without stopping it, Escape would also close the modal.
              if (e.key === 'Escape') {
                e.stopPropagation()
                stopTyping()
              }
            }}
            aria-label={t('cuisinePicker.otherAria')}
            placeholder={t('cuisinePicker.otherPlaceholder')}
            className="min-w-0 flex-1 rounded-full border-[1.5px] border-gray-300 bg-white px-3.5 py-2 text-sm outline-none focus:border-brand focus:ring-3 focus:ring-brand/15"
          />
          <Button variant="primary" className="shrink-0" onClick={submitCustom}>
            {t('cuisinePicker.add')}
          </Button>
        </span>
      ) : (
        <button
          type="button"
          onClick={startTyping}
          className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1.5 text-[13px] font-semibold text-brand-strong ring-[1.5px] ring-brand/40 transition ring-inset hover:bg-brand-soft"
        >
          <Plus size={14} strokeWidth={2.4} aria-hidden="true" />
          {t('cuisinePicker.other')}
        </button>
      )}
    </div>
  )
}
