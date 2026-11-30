const orbitals = [
  { id: '4f-xyz', label: '4f(xyz)', weight: 5 },
  { id: '4f-z3', label: '4f(z³)', weight: 5 },
  { id: '3d-z2', label: '3d(z²)', weight: 1 },
  { id: '3d-xy', label: '3d(xy)', weight: 1 },
  { id: '2p-z', label: '2p(z)', weight: 1 },
]

function chooseOrbital() {
  let previous, current
  try {
    previous = localStorage.getItem('nothingham.shell.previous')
    current = sessionStorage.getItem('nothingham.shell.current')
  } catch { /* The scene also works without storage. */ }
  const active = orbitals.find(model => model.id === current)
  if (location.pathname !== '/' && active) return active
  const candidates = previous ? orbitals.filter(model => model.id !== previous) : orbitals.slice(0, 2)
  let pick = Math.random() * candidates.reduce((sum, model) => sum + model.weight, 0)
  const selected = candidates.find(model => (pick -= model.weight) < 0) || candidates[0]
  try {
    sessionStorage.setItem('nothingham.shell.current', selected.id)
    localStorage.setItem('nothingham.shell.previous', selected.id)
  } catch { /* Ignore storage restrictions. */ }
  return selected
}

export function prepareOrbitalScene() {
  const model = chooseOrbital()
  const folder = '/studio/scenes/' + model.id
  const hero = document.querySelector('[data-lidar]')
  const about = document.querySelector('[data-about-scene]')
  hero.dataset.lidar = folder + '/hero/preset.json'
  about.dataset.aboutScene = folder + '/about/preset.json'
  about.style.setProperty('--orbital-dots', 'url("' + folder + '/about/points.webp")')
  document.querySelector('[data-orbital-name]').textContent = model.label
  for (const film of document.querySelectorAll('video[data-film]')) {
    film.src = folder + '/' + film.dataset.film + '.mp4'
  }

  // The original depth renderer supplies parallax and the localized pointer lens.
  // A small chromatic shift adds a moving patina to the metallic reflections.
  window.addEventListener('pointermove', event => {
    if (event.pointerType === 'touch' || document.documentElement.dataset.screen !== 'hero') return
    const x = event.clientX / innerWidth, y = event.clientY / innerHeight
    hero.style.setProperty('--patina-hue', ((x-.5)*42 + (.5-y)*22).toFixed(1) + 'deg')
    hero.style.setProperty('--patina-chroma', (1.01 + .25*(1-y)).toFixed(2))
  }, { passive: true })
}
