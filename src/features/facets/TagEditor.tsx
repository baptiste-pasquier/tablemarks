import { useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { Plus, X } from 'lucide-react'
import { cuisinePillTokens, emojiForCuisine } from './cuisines'
import { cuisineLabel, resolveCuisine } from './cuisineCatalog'
import { CuisineOptions } from './CuisineOptions'
import { cuisineKeysOf, tagValues, type CategorySource } from './cuisineTags'
import { useCuisinePicker } from './useCuisinePicker'
import type { RankedCuisine } from './cuisineRanking'
import { Button } from '../ui/Button'
import { Eyebrow } from '../ui/Eyebrow'
import { ToggleChip } from '../ui/ToggleChip'

/**
 * A place's secondary categories: one tinted chip per tag, whose click removes it, then "Add",
 * which opens the category picker's option list minus the main category and the current tags. A
 * pick appends and closes. `onChange` gets the whole next list; the caller keeps the invariants.
 */
export function TagEditor({
  restaurant,
  options,
  onChange,
}: {
  restaurant: CategorySource
  options: readonly RankedCuisine[]
  onChange: (tags: string[]) => void
}) {
  const { t } = useTranslation()
  const optionsId = useId()
  const titleId = useId()
  const tags = tagValues(restaurant)
  const taken = new Set(cuisineKeysOf(restaurant))
  // The tag the "Other…" field's last blur added since the list opened: correcting the draft then
  // replaces it, as the category picker replaces its value, instead of adding a second tag.
  const keptDraft = useRef<string | undefined>(undefined)

  function add(value: string, fromDraft: boolean) {
    const key = resolveCuisine(value)?.key
    if (!key) return
    const kept = keptDraft.current
    const replaced = fromDraft && kept && tags.includes(kept) ? kept : undefined
    const rest = tags.filter((tag) => tag !== replaced)
    // Skipping a value already held is what makes a draft kept on blur, then confirmed, add once.
    if (value === replaced) return
    if (cuisineKeysOf({ cuisine: restaurant.cuisine, tags: rest }).includes(key)) return
    if (fromDraft) keptDraft.current = value
    onChange(replaced ? tags.map((tag) => (tag === replaced ? value : tag)) : [...tags, value])
  }

  const picker = useCuisinePicker(
    undefined,
    options.filter((option) => !taken.has(option.key)),
    (value) => {
      if (value) add(value, false)
    },
    (value) => add(value, true),
  )
  const { open, triggerRef, toggle } = picker

  return (
    <div role="group" aria-labelledby={titleId} className="mt-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Eyebrow id={titleId}>{t('tagEditor.label')}</Eyebrow>
        {tags.map((tag) => {
          const name = cuisineLabel(tag, t)
          return (
            <ToggleChip
              key={tag}
              shape="pill"
              tint={cuisinePillTokens(tag)}
              aria-label={t('tagEditor.removeAria', { name })}
              onClick={() => onChange(tags.filter((other) => other !== tag))}
              className="max-w-full"
            >
              <span aria-hidden="true" className="shrink-0">
                {emojiForCuisine(tag)}
              </span>
              <span className="min-w-0 truncate">{name}</span>
              <X size={14} strokeWidth={2.4} aria-hidden="true" className="shrink-0" />
            </ToggleChip>
          )
        })}
        <Button
          ref={triggerRef}
          variant="secondary"
          size="xs"
          aria-expanded={open}
          aria-controls={open ? optionsId : undefined}
          onClick={() => {
            keptDraft.current = undefined
            toggle()
          }}
          className="inline-flex items-center gap-1"
        >
          <Plus size={14} strokeWidth={2.4} aria-hidden="true" />
          {t('tagEditor.add')}
        </Button>
      </div>

      {open && <CuisineOptions id={optionsId} label={t('tagEditor.groupAria')} picker={picker} />}
    </div>
  )
}
