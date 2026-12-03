export function createProfiles(animation, revealText) {
  const section = document.querySelector('.contacts')
  const strip = section.querySelector('[data-contacts-face]')
  const frame = section.querySelector('.contacts__frame')
  const names = [...section.querySelectorAll('.contacts__liquid [data-goo]')]
  const details = [...section.querySelectorAll('[data-contacts-fade], .profile-id')]

  return {
    strip: () => strip.getBoundingClientRect(),
    frame(inset) {
      for (const side of ['top', 'right', 'bottom', 'left']) {
        frame.style[side] = inset[side] + 'px'
      }
      frame.style.opacity = String(Math.min(1, inset.left / Math.max(1, strip.getBoundingClientRect().left) * 2.5))
    },
    show() {
      section.classList.add('is-shown')
      return animation.timeline()
        .add(revealText(names, 0, 1, { duration: 1.3, stagger: 0.09 }), 0)
        .fromTo(details, { autoAlpha: 0, y: 12 }, { autoAlpha: 1, y: 0, duration: 0.8, stagger: 0.035 }, 0.15)
    },
    hide() {
      section.classList.remove('is-current', 'is-scrolled')
      return animation.timeline()
        .add(revealText(names, 1, 0, { duration: 0.5, stagger: 0.04 }), 0)
        .to(details, { autoAlpha: 0, y: -8, duration: 0.4 }, 0)
        .to(frame, { opacity: 0, duration: 0.3 }, 0)
    },
    setActive(active) {
      section.classList.toggle('is-current', active)
      if (!active) section.scrollTop = 0
    },
    wheel(event) {
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? section.clientHeight : 1
      section.scrollTop += event.deltaY * unit
    },
    scrollBy(pixels) { section.scrollTop += pixels },
    onScroll(callback) {
      let pending = false
      const schedule = () => {
        if (pending) return
        pending = true
        requestAnimationFrame(() => { pending = false; callback() })
      }
      section.addEventListener('scroll', schedule, { passive: true })
      new ResizeObserver(schedule).observe(strip)
    },
  }
}
