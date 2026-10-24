import { useState } from 'react'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, it, expect, vi } from 'vitest'
import { TagEditor } from './TagEditor'
import type { CategorySource } from './cuisineTags'
import type { RankedCuisine } from './cuisineRanking'

function option(value: string, label: string): RankedCuisine {
  return { key: value.toLowerCase(), value, label, count: 0 }
}

const OPTIONS = [option('pizza', 'Pizza'), option('italian', 'Italian'), option('thai', 'Thai')]
const PLACE: CategorySource = { cuisine: 'pizza', tags: ['italian'] }

/** The editor over a place whose tags follow each change, as the detail's store would. */
function Harness({ onChange }: { onChange: (tags: string[]) => void }) {
  const [place, setPlace] = useState<CategorySource>(PLACE)
  return (
    <TagEditor
      restaurant={place}
      options={OPTIONS}
      onChange={(tags) => {
        onChange(tags)
        setPlace({ ...place, tags })
      }}
    />
  )
}

function optionList() {
  return screen.queryByRole('group', { name: 'Other categories' })
}

describe('TagEditor', () => {
  it('shows each tag as a chip that removes it', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<TagEditor restaurant={PLACE} options={OPTIONS} onChange={onChange} />)

    // Named by its visible title, so "Also" is read once.
    const group = screen.getByRole('group', { name: 'Also' })
    expect(group).not.toHaveAttribute('aria-label')
    expect(document.getElementById(group.getAttribute('aria-labelledby')!)).toHaveTextContent(
      'Also',
    )
    const chip = screen.getByRole('button', { name: 'Remove Italian' })
    expect(chip).toHaveTextContent('Italian')
    // A remove action, not a toggle: no pressed state to announce.
    expect(chip).not.toHaveAttribute('aria-pressed')
    await user.click(chip)

    expect(onChange).toHaveBeenCalledWith([])
  })

  it('offers neither the main category nor a current tag, and appends a pick', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<TagEditor restaurant={PLACE} options={OPTIONS} onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: 'Add' }))
    const list = within(optionList()!)
    expect(list.queryByRole('button', { name: /Pizza/ })).not.toBeInTheDocument()
    expect(list.queryByRole('button', { name: /Italian/ })).not.toBeInTheDocument()
    await user.click(list.getByRole('button', { name: /Thai/ }))

    expect(onChange).toHaveBeenCalledWith(['italian', 'thai'])
    expect(optionList()).not.toBeInTheDocument()
  })

  it('appends a free-typed name on Enter', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<TagEditor restaurant={PLACE} options={OPTIONS} onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Other…' }))
    await user.type(screen.getByLabelText('Other category'), 'Bao{Enter}')

    expect(onChange).toHaveBeenCalledWith(['italian', 'Bao'])
  })

  it('does not append a draft twice when it was kept on blur, then confirmed', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Harness onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Other…' }))
    await user.type(screen.getByLabelText('Other category'), 'Bao')
    await user.click(document.body)
    // Scoped: the confirm button lives in the option list, apart from the editor's own "Add".
    await user.click(within(optionList()!).getByRole('button', { name: 'OK' }))

    expect(onChange).toHaveBeenCalled()
    for (const [tags] of onChange.mock.calls as [string[]][]) {
      expect(tags.filter((tag) => tag === 'Bao')).toHaveLength(1)
    }
  })

  it('replaces the tag a blur kept when the draft is corrected', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Harness onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Other…' }))
    const field = screen.getByLabelText('Other category')
    await user.type(field, 'Boa')
    await user.click(document.body)
    await user.clear(field)
    await user.type(field, 'Bao')
    await user.click(document.body)

    expect(onChange).toHaveBeenLastCalledWith(['italian', 'Bao'])
  })

  it('replaces the tag a blur kept when the corrected draft is confirmed', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Harness onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Other…' }))
    const field = screen.getByLabelText('Other category')
    await user.type(field, 'Boa')
    await user.click(document.body)
    await user.clear(field)
    await user.type(field, 'Bao{Enter}')

    expect(onChange).toHaveBeenLastCalledWith(['italian', 'Bao'])
  })

  it('keeps the tag a blur kept when an option is picked next', async () => {
    const onChange = vi.fn()
    const user = userEvent.setup()
    render(<Harness onChange={onChange} />)

    await user.click(screen.getByRole('button', { name: 'Add' }))
    await user.click(screen.getByRole('button', { name: 'Other…' }))
    await user.type(screen.getByLabelText('Other category'), 'Boa')
    await user.click(document.body)
    await user.click(within(optionList()!).getByRole('button', { name: /Thai/ }))

    expect(onChange).toHaveBeenLastCalledWith(['italian', 'Boa', 'thai'])
  })
})
