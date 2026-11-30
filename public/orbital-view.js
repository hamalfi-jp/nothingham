// The still images are rendered with an orbital radius of 40% of image height.
// The intro camera and the live projection must use the same radius in pixels.
export function orbitalRadius(width, height) {
  return Math.min(.40 * height, .44 * width)
}

export function introDistance(heightFitDistance, aspect) {
  return heightFitDistance * .40 / orbitalRadius(aspect, 1)
}

const controllers = new WeakMap()
export function orbitalPointer(stage) {
  if (controllers.has(stage)) return controllers.get(stage)
  const position = { x: 0, y: 0 }
  let targetX = 0, targetY = 0, contact = null, frame = 0, last = 0
  function advance(now) {
    const dt = last ? now - last : 16
    const blend = 1 - Math.exp(-dt / 145)
    last = now
    position.x += (targetX - position.x) * blend
    position.y += (targetY - position.y) * blend
    const done = Math.abs(targetX-position.x) + Math.abs(targetY-position.y) < .0005
    if (done) { position.x = targetX; position.y = targetY }
    stage.style.setProperty('--patina-hue', (position.x*42 - position.y*22).toFixed(2) + 'deg')
    stage.style.setProperty('--patina-chroma', (1 + .25*(.5-position.y)).toFixed(3))
    frame = done ? 0 : requestAnimationFrame(advance)
    if (done) last = 0
  }
  function aim(x, y) {
    targetX = x
    targetY = y
    if (!frame) frame = requestAnimationFrame(advance)
  }
  function follow(event) {
    if (!event.isPrimary || document.documentElement.dataset.screen !== 'hero') return
    if (event.pointerType !== 'mouse') {
      if (event.type === 'pointerdown') contact = event.pointerId
      if (event.pointerId !== contact) return
    }
    const rect = stage.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    const relative = (v, size) => Math.min(1, Math.max(0, v / size)) - .5
    aim(relative(event.clientX-rect.left, rect.width), relative(event.clientY-rect.top, rect.height))
  }
  function reset() {
    contact = null
    aim(0, 0)
  }
  function release(event) {
    if (event.pointerId === contact) reset()
  }
  window.addEventListener('pointerdown', follow, {passive:true})
  window.addEventListener('pointermove', follow, {passive:true})
  window.addEventListener('pointerup', release, {passive:true})
  window.addEventListener('pointercancel', release, {passive:true})
  window.addEventListener('pointerout', event => {
    if (event.pointerType === 'mouse' && !event.relatedTarget) reset()
  }, {passive:true})
  window.addEventListener('blur', reset)
  controllers.set(stage, position)
  return position
}
