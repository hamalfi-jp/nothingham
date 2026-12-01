import { orbitalReadingView, placeAboutPhoto } from './orbital-view.js'

// The About and Contacts routes share one scene. Keep the optional ring in
// its own layer so the original orbital is ready when navigation begins.
export function aboutArtwork(stage, createScene) {
  const button=document.createElement('button')
  stage.id='about-artwork'
  button.type='button'
  button.className='about-art-button'
  button.textContent='View metal ring'
  button.setAttribute('aria-controls',stage.id)
  const layer=document.createElement('div')
  layer.className='about-ring'
  let ring=null, loading=null, wanted=false, ready=false, awake=false
  let revealAt=0, ringFrame=null
  function fitRing() {
    const narrow=matchMedia('(orientation: portrait), (max-width: 767px)').matches
    ringFrame=narrow?orbitalReadingView(stage,'metal-ring'):null
    if(ringFrame) placeAboutPhoto(layer,ringFrame)
    else for(const name of ['--about-image-size','--about-image-position']) layer.style.removeProperty(name)
  }

  function select(show) {
    wanted=show
    const pending=show && !ready
    button.textContent=pending?'Loading metal ring…':show?'View electron orbital':'View metal ring'
    button.setAttribute('aria-busy',String(pending))
    if(!show) layer.classList.remove('is-visible')
    else if(ready) reveal()
    else if(!loading) loading=prepare()
  }
  function reveal() {
    if(!wanted || document.documentElement.dataset.screen!=='about') return
    button.textContent='View electron orbital'
    button.setAttribute('aria-busy','false')
    if(ring && !awake){ring.setAwake(true);awake=true}
    // WebGL reveals itself after drawing its first frame. A decoded still
    // already has everything it needs for the crossfade.
    if(!ring) layer.classList.add('is-visible')
  }
  async function prepare() {
    stage.append(layer)
    try {
      if(!stage.classList.contains('about__stage--still')){
        ring=createScene(layer)
        await ring.ready
        await ring.photoLoaded
        ring.finishIntro()
        awake=true
      } else {
        await prepareStill()
      }
    } catch {
      ring?.destroy();ring=null
      try {await prepareStill()} catch {
        select(false);loading=null
        return
      }
    }
    ready=true
    fitRing()
    new ResizeObserver(fitRing).observe(stage)
    if(wanted) reveal()
    else if(ring){ring.setAwake(false);awake=false}
  }
  async function prepareStill() {
    await Promise.all(['photo.webp','points.webp'].map(file=>{
      const image=new Image()
      image.src='/studio/scenes/about/'+file
      return image.decode()
    }))
    layer.append(document.createElement('div'))
    layer.classList.add('about-ring--still')
  }
  stage.after(button)
  button.addEventListener('click',()=>select(!wanted))
  new MutationObserver(()=>{
    if(document.documentElement.dataset.screen!=='about' && wanted) select(false)
  }).observe(document.documentElement,{attributes:true,attributeFilter:['data-screen']})

  return (source,time)=>{
    const showing=ready && wanted && document.documentElement.dataset.screen==='about'
    if(!showing || time-revealAt<400 || !layer.classList.contains('is-visible')) source.frame(time)
    if(!ready || !ring) return
    if(!showing){
      if(awake && getComputedStyle(layer).opacity==='0'){ring.setAwake(false);awake=false}
      return
    }
    const {split,shift}=source
    ring.setSplit(split.x,split.soft,split.rough,split.axis)
    if(ringFrame) {
      ring.setShift(ringFrame.cx-.5,.5-ringFrame.cy)
      ring.setZoom(1/ringFrame.w)
    } else {
      ring.setShift(shift.x,shift.y)
      ring.setZoom(source.viewZoom)
    }
    ring.setRoll(source.roll)
    ring.setHandoff(source.handoff)
    ring.frame(time)
    if(!layer.classList.contains('is-visible')){
      revealAt=time
      layer.classList.add('is-visible')
    }
  }
}
