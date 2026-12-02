import { orbitalBrush } from './orbital-view.js'
import { orbitalPalette, studioPalette } from './orbital-palette.js'

const orbitals = [
  { id: '4f-xyz', label: '4f(xyz)' },
  { id: '4f-z3', label: '4f(z³)' },
  { id: '3d-z2', label: '3d(z²)' },
  { id: '3d-xy', label: '3d(xy)' },
  { id: '2p-z', label: '2p(z)' },
]

function chooseOrbital() {
  let previous, current, remaining=[]
  try {
    previous = localStorage.getItem('nothingham.shell.previous')
    current = sessionStorage.getItem('nothingham.shell.current')
    const saved = JSON.parse(localStorage.getItem('nothingham.shell.remaining'))
    if (Array.isArray(saved)) remaining = orbitals.filter(model => saved.includes(model.id))
  } catch { /* The scene also works without storage. */ }
  const active = orbitals.find(model => model.id === current)
  if (location.pathname !== '/' && active) return active
  if (!remaining.length) remaining = orbitals
  const available = remaining.filter(model => model.id !== previous)
  const candidates = available.length ? available : remaining
  const selected = candidates[Math.floor(Math.random() * candidates.length)]
  try {
    sessionStorage.setItem('nothingham.shell.current', selected.id)
    localStorage.setItem('nothingham.shell.previous', selected.id)
    localStorage.setItem('nothingham.shell.remaining', JSON.stringify(remaining.filter(model => model !== selected).map(model => model.id)))
  } catch { /* Ignore storage restrictions. */ }
  return selected
}

export { orbitalFrame } from './orbital-cloud.js'

export function prepareOrbitalScene() {
  const model = chooseOrbital()
  const folder = '/studio/scenes/' + model.id
  const hero = document.querySelector('[data-lidar]')
  const about = document.querySelector('[data-about-scene]')
  hero.dataset.lidar = folder + '/hero/preset.json'
  about.dataset.aboutScene = folder + '/about/preset.json'
  about.style.setProperty('--orbital-dots', 'url("' + folder + '/about/points.webp")')
  document.querySelector('[data-orbital-name]').textContent = model.label
  const palette = orbitalPalette(model.id)
  const key = document.querySelector('.orbital-key')
  key.style.setProperty('--positive', palette.positive)
  key.style.setProperty('--negative', palette.negative)
  key.setAttribute('aria-label', 'Probability density isosurface. Positive wavefunction: '+palette.positiveName+'. Negative wavefunction: '+palette.negativeName+'.')
  for (const film of document.querySelectorAll('video[data-film]')) {
    film.src = folder + '/' + film.dataset.film + '.mp4'
  }

  orbitalBrush(hero)
  const theme=studioPalette(palette)
  document.documentElement.style.setProperty('--phase-a',theme.railA)
  document.documentElement.style.setProperty('--phase-b',theme.railB)
  document.documentElement.style.setProperty('--photo-accent',theme.railA)
  return theme
}
