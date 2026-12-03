import { strokeField } from './orbital-trail.js'

export function orbitalRadius(width, height) {
  return Math.min(.40 * height, .44 * width)
}

export function introDistance(heightFitDistance, aspect) {
  return heightFitDistance * .40 / orbitalRadius(aspect, 1)
}

// Camera framing shared by the live journey, the encoded film and the native
// About stage. All distances are defined in CSS pixels, independent of DPR.
export function orbitalImageFrame(w,h,progress,view,aspect=16/9) {
  const end=view || {cx:.5,cy:.5,w:1}
  const zoom=1+(end.w-1)*progress
  const startHeight=orbitalRadius(w,h)/.4
  const endHeight=Math.max(h,w/aspect)/.94
  return {
    height:(startHeight+(endHeight-startHeight)*progress)/zoom,
    dx:(.5-end.cx)*w*progress/zoom,
    dy:(.5-end.cy)*h*progress/zoom,
  }
}

// Main silhouette bounds in units of image height, measured from the About
// depth plates. A belt and an eight-lobed orbital need different portrait fits.
const silhouettes={
  '4f-xyz':[.763,.772,.007,.010], '4f-z3':[.581,.822,.013,-.033],
  '3d-z2':[.631,.820,.006,-.032], '3d-xy':[.848,.633,.011,.013],
  '2p-z':[.541,.844,.004,-.024], 'metal-ring':[.421,.767,0,-.061],
}
export function compactReading() {
  return matchMedia('(orientation: portrait), (max-width: 767px), (pointer: coarse) and (max-height: 520px)').matches
}

function artworkView(stage,model,cx,cy,availableWidth,availableHeight) {
  const w=stage.clientWidth || innerWidth,h=stage.clientHeight || innerHeight
  const [spanX,spanY,midX,midY]=silhouettes[model]
  const height=Math.max(1,Math.min(availableWidth/spanX,availableHeight/spanY))
  const viewWidth=Math.max(h,w/(16/9))/.94/height
  const dx=cx-w/2-midX*height,dy=cy-h/2-midY*height
  return {cx:.5-dx/w*viewWidth,cy:.5-dy/h*viewWidth,w:viewWidth,roll:0}
}

// The same measured silhouette sets the live camera, the film endpoint and the
// still image. The upper area in About leaves room for the controls and copy.
export function orbitalReadingView(stage,model=stage.dataset.aboutScene.split('/').at(-3)) {
  const w=stage.clientWidth || innerWidth,h=stage.clientHeight || innerHeight
  const landscape=w>h
  const top=landscape?44:Math.min(118,Math.max(94,.13*h))
  const bottom=landscape?h-20:Math.max(206,Math.min(620,.59*h))-12
  const cx=landscape?.25*w:.5*w
  return artworkView(stage,model,cx,(top+bottom)/2,w*(landscape?.43:.86),bottom-top)
}

export function orbitalStripView(stage,strip) {
  const model=stage.dataset.aboutScene.split('/').at(-3)
  return artworkView(stage,model,strip.left+strip.width/2,strip.top+strip.height/2,
    strip.width*.90,strip.height*(compactReading() ? .92 : 1.14))
}

export function placeAboutPhoto(stage,view) {
  const w=stage.clientWidth || innerWidth,h=stage.clientHeight || innerHeight
  const frame=orbitalImageFrame(w,h,1,view)
  const width=frame.height*16/9
  stage.style.setProperty('--about-image-size',width+'px '+frame.height+'px')
  stage.style.setProperty('--about-image-position',((w-width)/2+frame.dx)+'px '+((h-frame.height)/2+frame.dy)+'px')
}

// The film is baked at 16:9. Interpolate its actual image plane, so a portrait
// viewport can reveal the whole orbital at the hero end of either journey.
export function frameOrbitalFilm(video, forward, view, tick) {
  function frame() {
    const w=innerWidth, h=innerHeight, aspect=video.videoWidth/video.videoHeight || 16/9
    const t=video.duration ? Math.min(1,video.currentTime/video.duration) : 0
    const p=forward?t:1-t, ease=p*p*(3-2*p)
    const {height,dx,dy}=orbitalImageFrame(w,h,ease,view?.(),aspect)
    Object.assign(video.style,{
      width:height*aspect+'px',height:height+'px',
      left:(w-height*aspect)/2+dx+'px',
      top:(h-height)/2+dy+'px',
      transform:'none',
    })
  }
  frame()
  const stop=tick(frame)
  return ()=>{
    stop()
    for(const key of ['width','height','left','top','transform']) video.style.removeProperty(key)
  }
}

const brushes=new WeakMap()
export function orbitalBrush(stage) {
  if (brushes.has(stage)) return brushes.get(stage)
  const brush=strokeField()
  const inHero=()=>document.documentElement.dataset.screen==='hero'
  const size=()=>brush.resize(stage.clientWidth,stage.clientHeight)
  let pointer=null, hoverId=null, blocked=false, frame=0
  const down=new Set()
  const hint=document.querySelector('.orbital-hint')
  let hintCheck=0
  try { if (hint && sessionStorage.getItem('nothingham.orbital.traced')) hint.hidden=true } catch {}

  function clear() {
    down.clear()
    pointer=null; hoverId=null; blocked=false
    brush.lift()
  }
  function follow(event) {
    if (event.type==='pointerdown') {
      down.add(event.pointerId)
      if (down.size>1) { blocked=true; brush.lift() }
    }
    if (blocked || !event.isPrimary || !inHero() || event.target?.closest?.('a,button,input,[role="button"]')) {
      brush.lift()
      return
    }
    if (event.type==='pointerdown') { pointer=event.pointerId; brush.lift() }
    if (event.pointerType!=='mouse' && pointer!==event.pointerId) return
    if (hoverId!==event.pointerId) { hoverId=event.pointerId; brush.lift() }
    const rect=stage.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    size()
    const now=performance.now()
    // Coalesced positions are real samples of the hand's path. Their relative
    // timestamps also survive a late delivery on a busy mobile rendering thread.
    const timeAt=s=>now-Math.min(90,Math.max(0,event.timeStamp-s.timeStamp))
    for (const sample of event.getCoalescedEvents?.() || []) {
      brush.sample(sample.clientX-rect.left,sample.clientY-rect.top,timeAt(sample),sample.timeStamp)
    }
    brush.sample(event.clientX-rect.left,event.clientY-rect.top,now,event.timeStamp)
    if (hint && !hint.hidden && now>=hintCheck && !document.documentElement.classList.contains('is-intro')) {
      hintCheck=now+180
      if (brush.capturesTouch(event.clientX,event.clientY)) {
        hint.classList.add('is-seen')
        hintCheck=Infinity
        try { sessionStorage.setItem('nothingham.orbital.traced','1') } catch {}
      }
    }
    if (stage.classList.contains('stage--still') && !frame) frame=requestAnimationFrame(drawStill)
  }
  function end(event) {
    if (!blocked && event.isPrimary && event.type==='pointerup' && pointer===event.pointerId) follow(event)
    down.delete(event.pointerId)
    if (pointer===event.pointerId) { pointer=null; brush.lift() }
    if (!down.size) blocked=false
  }
  for (const name of ['pointerdown','pointermove']) window.addEventListener(name,follow,{passive:true})
  for (const name of ['pointerup','pointercancel']) window.addEventListener(name,end,{passive:true})
  window.addEventListener('pointerout',e=>{ if (!e.relatedTarget) brush.lift() },{passive:true})
  window.addEventListener('blur',clear)
  new MutationObserver(clear).observe(document.documentElement,{attributes:true,attributeFilter:['data-screen']})
  new ResizeObserver(size).observe(stage)

  // An uninterrupted stroke that began on the art belongs to the art. Outside
  // it, the site's existing upward swipe continues to open the portfolio.
  let depth,trace,overlay,mask,pixels,lastBox
  function prepareStill() {
    if (trace) return
    const url=new URL(stage.dataset.lidar,location.href)
    trace=new Image()
    trace.src=new URL('trace.webp',url).href
    const plate=new Image()
    plate.onload=()=>{
      const map=document.createElement('canvas')
      map.width=160; map.height=90
      const ctx=map.getContext('2d',{willReadFrequently:true})
      ctx.drawImage(plate,0,0,160,90)
      depth=ctx.getImageData(0,0,160,90).data
    }
    plate.src=new URL('depth.webp',url).href
  }
  brush.capturesTouch=(x,y)=>{
    const rect=stage.getBoundingClientRect()
    x-=rect.left; y-=rect.top
    if (brush.pick && stage.querySelector('.orbital-volume.is-visible')) return brush.pick(x,y)
    prepareStill()
    const h=orbitalRadius(rect.width,rect.height)/.4, w=h*16/9
    if (!h) return false
    const u=(x-(rect.width-w)/2)/w, v=(y-(rect.height-h)/2)/h
    if (depth) {
      const column=Math.round(u*159), row=Math.round(v*89)
      for (let j=-1;j<=1;j++) for (let i=-1;i<=1;i++) {
        if (column+i<0 || column+i>=160 || row+j<0 || row+j>=90) continue
        if (depth[4*((row+j)*160+column+i)]>40) return true
      }
      return false
    }
    return Math.hypot((u-.5)*16/9,v-.5)<.33
  }

  function drawStill(now) {
    frame=0
    size()
    brush.read(now)
    const visible=inHero() && stage.classList.contains('stage--still') && brush.active
    if (overlay) overlay.hidden=!visible
    if (!visible) return
    prepareStill()
    if (!overlay) {
      overlay=document.createElement('canvas'); overlay.className='orbital-still-trail'
      mask=document.createElement('canvas')
      stage.append(overlay)
    }
    if (trace.naturalWidth) {
      const w=stage.clientWidth,h=stage.clientHeight
      const dpr=Math.min(devicePixelRatio || 1,2)
      if (overlay.width!==Math.round(w*dpr) || overlay.height!==Math.round(h*dpr)) {
        overlay.width=Math.round(w*dpr); overlay.height=Math.round(h*dpr)
      }
      const small=mask.getContext('2d')
      if (!pixels || mask.width!==brush.width || mask.height!==brush.height) {
        mask.width=brush.width; mask.height=brush.height
        pixels=small.createImageData(mask.width,mask.height)
      }
      const [left,bottom,right,top]=brush.bounds
      const mw=mask.width,mh=mask.height
      for (let row=bottom;row<=top;row++) for (let col=left;col<=right;col++) {
        const i=row*mw+col
        pixels.data[4*i+3]=brush.bytes[i]
      }
      small.putImageData(pixels,0,0,left,bottom,right-left+1,top-bottom+1)
      const ctx=overlay.getContext('2d'), height=orbitalRadius(w,h)/.4, width=height*16/9
      ctx.setTransform(dpr,0,0,dpr,0,0)
      if (lastBox) ctx.clearRect(...lastBox)
      lastBox=[(left-1)*w/mw,(mh-top-2)*h/mh,(right-left+3)*w/mw,(top-bottom+3)*h/mh]
      ctx.save(); ctx.beginPath(); ctx.rect(...lastBox); ctx.clip()
      ctx.drawImage(trace,(w-width)/2,(h-height)/2,width,height)
      ctx.globalCompositeOperation='destination-in'
      ctx.translate(0,h); ctx.scale(1,-1); ctx.drawImage(mask,0,0,w,h); ctx.restore()
    }
    frame=requestAnimationFrame(drawStill)
  }
  const stillObserver=new MutationObserver(()=>{
    if (stage.classList.contains('stage--still')) { prepareStill();stillObserver.disconnect() }
  })
  if (stage.classList.contains('stage--still')) prepareStill()
  else stillObserver.observe(stage,{attributes:true,attributeFilter:['class']})
  size()
  brushes.set(stage,brush)
  return brush
}
