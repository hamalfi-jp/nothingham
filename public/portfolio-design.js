// One shared mark follows the selected item. Measure in the group's own
// coordinates so the portfolio camera can transform the whole toolbar.
export function selectionTrack(group,selector) {
  const items=[...group.querySelectorAll(selector)]
  const mark=document.createElement('span')
  mark.className='selection-track'
  mark.setAttribute('aria-hidden','true')
  group.append(mark)
  let hovered=null,focused=null
  function place() {
    const active=items.find(item=>item.matches('.is-current,[aria-pressed="true"],[aria-current="page"]'))
    const item=focused || hovered || active
    mark.classList.toggle('is-on',!!item)
    if (!item) return
    mark.style.width=item.offsetWidth+'px'
    mark.style.transform='translateX('+item.offsetLeft+'px)'
  }
  group.addEventListener('pointerover',e=>{
    if(e.pointerType==='touch') return
    hovered=e.target.closest(selector)
    place()
  })
  group.addEventListener('pointerleave',()=>{hovered=null;place()})
  group.addEventListener('focusin',e=>{focused=e.target.matches(':focus-visible')?e.target.closest(selector):null;place()})
  group.addEventListener('focusout',()=>{focused=null;place()})
  const state=new MutationObserver(place)
  const sizes=new ResizeObserver(place)
  for(const item of items) {
    state.observe(item,{attributes:true,attributeFilter:['class','aria-pressed','aria-current']})
    sizes.observe(item)
  }
  sizes.observe(group)
  place()
}

export const railVertex=`
varying float along;
void main() {
  along=uv.x;
  gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
}`
export const railFragment=`
uniform vec3 a,b;
uniform float uAlpha,positionInStrip,count;
varying float along;
void main() {
  // Wrap the highlight at either end when the strip loops from last to first.
  float delta=fract(along-positionInStrip+.5)-.5;
  float index=delta*count;
  float lit=1.-smoothstep(.43,.50,abs(index));
  vec3 pigment=mix(a,b,smoothstep(-.18,.06,index));
  float alpha=mix(.20,.98,lit)*uAlpha;
  gl_FragColor=vec4(mix(vec3(.76,.83,.81),pigment,lit)*alpha,alpha);
}`

export function workCaption(carousel,open) {
  const plate=document.querySelector('.works__caption')
  const link=plate.querySelector('[data-open-work]')
  const title=plate.querySelector('[data-caption-title]'), subtitle=plate.querySelector('[data-caption-subtitle]')
  const count=plate.querySelector('.works__position'), controls=[...plate.querySelectorAll('[data-step]')]
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let previous=null,offset=0,animations=[]
  function show(animate=false) {
    const work=carousel.active
    const total=carousel.works.length
    if (!work || !total) return
    const changed=work!==previous, direction=Math.sign(carousel.offset-offset)||1
    offset=carousel.offset
    previous=work
    title.textContent=work.title
    subtitle.textContent=work.subtitle
    // A cached page can still have the earlier, text-only caption.
    if (link) {
      link.href=work.link.href
      link.setAttribute('aria-label','Open '+work.title)
    }
    const index=carousel.works.indexOf(work)+1
    if (count) count.textContent=String(index).padStart(2,'0')+' / '+String(total).padStart(2,'0')
    for(const button of controls) button.disabled=total<2
    for(const animation of animations) animation.cancel()
    animations=[]
    if (!animate || !changed || reduced.matches) return
    for(const [i,el] of [title,subtitle].entries()) {
      animations.push(el.animate([
        {opacity:.20,transform:'translateX('+direction*(i?9:15)+'px)'},
        {opacity:1,transform:'translateX(0)'},
      ],{duration:i?270:225,delay:i?28:0,easing:'cubic-bezier(.2,.72,.22,1)',fill:'backwards'}))
    }
  }
  for (const button of controls) button.addEventListener('click',()=>{if(carousel.enabled) carousel.step(Number(button.dataset.step))})
  link?.addEventListener('click',event=>{
    if(event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if(carousel.enabled && carousel.active) {event.preventDefault();open(carousel.active)}
  })
  carousel.addEventListener('change',()=>show(carousel.enabled && carousel.view==='strip'))
  show()
  return show
}

export function staticWorkIndex(stage) {
  const portfolio=stage.closest('.portfolio')
  portfolio.classList.add('portfolio--index')
  const html=document.documentElement
  html.classList.add('is-static-portfolio')
  const buttons=[...portfolio.querySelectorAll('[data-filter]')]
  const works=[...stage.querySelectorAll('[data-work]')]
  for(const button of buttons) button.addEventListener('click',()=>{
    for(const other of buttons) other.setAttribute('aria-pressed',String(other===button))
    for(const work of works) work.hidden=button.dataset.filter!=='all' && work.dataset.category!==button.dataset.filter
    stage.scrollTop=0
  })
  function openEntry() {
    if(html.dataset.screen!=='case') return
    const slug=location.pathname.split('/').filter(Boolean).at(-1)
    for(const entry of document.querySelectorAll('.case__entry')) {
      entry.hidden=entry.dataset.case!==slug
      if(entry.hidden) continue
      for(const image of entry.querySelectorAll('.case__media img')) image.loading='eager'
      for(const video of entry.querySelectorAll('video')) {
        video.controls=true
        video.poster=video.closest('[data-poster]')?.dataset.poster || ''
      }
    }
  }
  new MutationObserver(openEntry).observe(html,{attributes:true,attributeFilter:['data-screen']})
  window.addEventListener('popstate',openEntry)
  document.querySelector('.case__back').addEventListener('click',event=>{
    if(html.dataset.screen!=='case') return
    event.stopImmediatePropagation()
    location.assign('/portfolio')
  },true)
  openEntry()
}
