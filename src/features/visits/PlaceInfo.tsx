import { useTranslation } from 'react-i18next'
import { Calendar, MapPin, Navigation } from 'lucide-react'
import { StatusBadge } from '../StatusBadge'
import { CuisinePicker } from '../facets/CuisinePicker'
import { TagEditor } from '../facets/TagEditor'
import { OpeningHours } from '../places/OpeningHours'
import { OsmEnrich } from '../places/OsmEnrich'
import { OsmFooter } from '../places/OsmFooter'
import { PlaceActions } from '../places/PlaceActions'
import { compactAddress } from '../places/placeDisplay'
import { useOsmEnrichment } from '../places/useOsmEnrichment'
import { resolveCuisine } from '../facets/cuisineCatalog'
import { cuisinePatch, type CategoryPatch } from '../facets/cuisineTags'
import { formatDisplayDate } from '../../lib/dates'
import type { RankedCuisine } from '../facets/cuisineRanking'
import type { Restaurant } from '../../types/models'

/**
 * The detail's info block (R4): standing, where, category and tags, hours, actions and the OSM
 * source. Both category controls write through `cuisinePatch`, which keeps the pair's invariants.
 */
export function PlaceInfo({
  restaurant,
  distanceLabel,
  options,
  onCategoriesChange,
}: {
  restaurant: Restaurant
  distanceLabel: string | null
  options: readonly RankedCuisine[]
  onCategoriesChange: (patch: CategoryPatch) => void
}) {
  const { t } = useTranslation()
  const address = compactAddress(restaurant)
  const enrichment = useOsmEnrichment(restaurant)
  return (
    <div className="rounded-card bg-gray-50 p-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-gray-600">
        <StatusBadge restaurant={restaurant} />
        {distanceLabel && (
          <span className="flex items-center gap-1">
            <Navigation size={14} aria-hidden="true" />
            {distanceLabel}
          </span>
        )}
        {restaurant.added && (
          <span className="flex items-center gap-1">
            <Calendar size={14} aria-hidden="true" />
            {t('visitDetail.addedOn', { date: formatDisplayDate(restaurant.added) })}
          </span>
        )}
      </div>

      {address && (
        <p className="mt-2 flex items-start gap-1.5 text-sm text-gray-700">
          <MapPin size={14} aria-hidden="true" className="mt-0.5 shrink-0 text-gray-500" />
          {address}
        </p>
      )}

      <div className="mt-3">
        <CuisinePicker
          value={restaurant.cuisine}
          options={options}
          onChange={(cuisine) => {
            if (cuisine === (restaurant.cuisine?.trim() || undefined)) return
            onCategoriesChange(cuisinePatch(restaurant, { cuisine }))
          }}
        />
        {/* Tags only qualify a main category; without one, the first tag would become it. */}
        {resolveCuisine(restaurant.cuisine) && (
          <TagEditor
            restaurant={restaurant}
            options={options}
            onChange={(tags) => onCategoriesChange(cuisinePatch(restaurant, { tags }))}
          />
        )}
      </div>

      {/* Not matched yet: the offer sits under the category, which it may fill. */}
      {!restaurant.osm && <OsmEnrich restaurant={restaurant} enrichment={enrichment} />}

      {restaurant.osm?.openingHours && <OpeningHours raw={restaurant.osm.openingHours} />}
      <PlaceActions restaurant={restaurant} />
      {restaurant.osm && (
        <>
          <OsmEnrich restaurant={restaurant} enrichment={enrichment} />
          <OsmFooter
            osm={restaurant.osm}
            onRefresh={() => void enrichment.refresh()}
            refreshing={enrichment.state.kind === 'busy'}
          />
        </>
      )}
    </div>
  )
}
