import { compactReading } from './orbital-view.js'

const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
const isReading = page => page === 'about' || page === 'contacts'

// The live orbital owns its camera move. On a cold or static renderer, or
// when crossing from the mobile gallery, blend the actual destination layers.
export function useReadingBlend(from, to, hero) {
  if (from === 'case' || to === 'case' || !(isReading(from) || isReading(to))) return false
  if (reduced()) return true
  if (isReading(from) && isReading(to)) return false
  if (from === 'portfolio' || to === 'portfolio') return compactReading() || !hero
  return !hero?.orbitalJourney?.available(from === 'hero') && (compactReading() || !hero)
}

export async function blendReadingLayers(about, contacts, page, entering) {
  const layers = page === 'contacts' ? [about, contacts] : [about]
  if (reduced()) return
  const transition = layers.map(layer => layer.animate(
    entering ? [{opacity:0},{opacity:1}] : [{opacity:1},{opacity:0}],
    {duration:300,easing:'cubic-bezier(.22,.65,.28,1)',fill:'both'},
  ))
  await Promise.all(transition.map(animation => animation.finished.catch(() => {})))
  for (const animation of transition) animation.cancel()
}
