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
export function orbitalReadingView(stage,model=stage.dataset.aboutScene.split('/').at(-3)) {
  const w=stage.clientWidth || innerWidth,h=stage.clientHeight || innerHeight
  const [spanX,spanY,midX,midY]=silhouettes[model]
  const top=Math.max(55,Math.min(96,.10*h)), bottom=.66*h
  const height=Math.min(.92*w/spanX,(bottom-top)/spanY,1.48*orbitalRadius(w,h)/.4)
  const viewWidth=Math.max(h,w/(16/9))/.94/height
  const dx=-midX*height,dy=(top+bottom)/2-h/2-midY*height
  return {cx:.5-dx/w*viewWidth,cy:.5-dy/h*viewWidth,w:viewWidth,roll:0}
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
  if(brushes.has(stage)) return brushes.get(stage)
  // Match the metal scene's soft brush and linear wear decay. Store expiry
  // times so intermediate input samples survive even between rendered frames.
  const brush={width:192,height:0,lens:.17,softness:1,life:1.9,active:false,version:0}
  let expiry, previous=null, remaining=0, lastRead=-1, pointerId=null
  function resize() {
    const height=Math.max(1,Math.round(brush.width*stage.clientHeight/Math.max(1,stage.clientWidth)))
    if(height===brush.height) return
    brush.height=height
    expiry=new Float64Array(brush.width*height)
    brush.bytes=new Uint8Array(expiry.length)
    previous=null; remaining=0; brush.active=false; brush.version++
  }
  const inHero=()=>document.documentElement.dataset.screen==='hero'
  function stamp(sample,rect,now) {
    const x=(sample.clientX-rect.left)/rect.width*brush.width
    const y=(1-(sample.clientY-rect.top)/rect.height)*brush.height
    if(x<0 || y<0 || x>brush.width || y>brush.height) {previous=null;return}
    const start=previous
    previous={x,y}
    if(!start) return
    const dx=x-start.x,dy=y-start.y,length=dx*dx+dy*dy
    if(length<.0025) return
    const radius=Math.max(1,brush.lens*brush.height/2), soft=Math.max(1,radius*brush.softness)
    const left=Math.max(0,Math.floor(Math.min(x,start.x)-radius)),right=Math.min(brush.width-1,Math.ceil(Math.max(x,start.x)+radius))
    const bottom=Math.max(0,Math.floor(Math.min(y,start.y)-radius)),top=Math.min(brush.height-1,Math.ceil(Math.max(y,start.y)+radius))
    for(let row=bottom;row<=top;row++) for(let col=left;col<=right;col++) {
      const a=col+.5-start.x,b=row+.5-start.y
      const t=Math.max(0,Math.min(1,(a*dx+b*dy)/length))
      const wear=Math.min(1,(radius-Math.hypot(a-t*dx,b-t*dy))/soft)
      if(wear<=0) continue
      const k=row*brush.width+col
      expiry[k]=Math.max(expiry[k],now+1350*brush.life*wear)
    }
    remaining=now+1350*brush.life
    brush.active=true; lastRead=-1
    if(stage.classList.contains('stage--still')) scheduleStill()
  }
  function follow(event) {
    if(!inHero() || !event.isPrimary || event.target?.closest?.('a,button')) {previous=null;return}
    if(event.type==='pointerdown') {pointerId=event.pointerId;previous=null}
    if(event.pointerType!=='mouse' && event.pointerId!==pointerId) return
    resize()
    const rect=stage.getBoundingClientRect(),now=performance.now()
    if(!rect.width || !rect.height) return
    for(const sample of event.getCoalescedEvents?.() || []) stamp(sample,rect,now)
    stamp(event,rect,now)
  }
  function end(event) {
    if(event.pointerId!==pointerId) return
    if(event.type==='pointerup' && event.pointerType!=='mouse') follow(event)
    previous=null;pointerId=null
  }
  function reset(){previous=null;pointerId=null}
  for(const name of ['pointerdown','pointermove']) window.addEventListener(name,follow,{passive:true})
  for(const name of ['pointerup','pointercancel']) window.addEventListener(name,end,{passive:true})
  window.addEventListener('pointerout',e=>{if(!e.relatedTarget) reset()},{passive:true})
  window.addEventListener('blur',reset)
  new MutationObserver(reset).observe(document.documentElement,{attributes:true,attributeFilter:['data-screen']})
  brush.read=now=>{
    resize()
    if(!brush.active || now===lastRead) return brush
    lastRead=now
    brush.active=now<remaining
    for(let i=0;i<expiry.length;i++) brush.bytes[i]=Math.max(0,Math.min(255,(expiry[i]-now)*255/(1000*brush.life)))
    brush.version++
    return brush
  }
  // A still-image device uses the same mask and coordinates as WebGL.
  let overlay,mask,image,scheduled=0
  function scheduleStill(){if(!scheduled) scheduled=requestAnimationFrame(drawStill)}
  function drawStill(now) {
    scheduled=0
    if(!inHero() || !stage.classList.contains('stage--still')) {if(overlay) overlay.hidden=true;return}
    brush.read(now)
    if(!overlay){
      overlay=document.createElement('canvas');overlay.className='orbital-still-trail'
      mask=document.createElement('canvas');image=new Image()
      image.src=new URL('photo.webp',new URL(stage.dataset.lidar,location.href)).href
      stage.append(overlay)
    }
    overlay.hidden=!brush.active
    if(!brush.active) return
    if(image.naturalWidth){
      const w=stage.clientWidth,h=stage.clientHeight
      if(overlay.width!==w || overlay.height!==h){overlay.width=w;overlay.height=h}
      if(mask.width!==brush.width || mask.height!==brush.height){mask.width=brush.width;mask.height=brush.height}
      const small=mask.getContext('2d'),pixels=small.createImageData(mask.width,mask.height)
      for(let i=0;i<brush.bytes.length;i++) pixels.data[i*4+3]=brush.bytes[i]
      small.putImageData(pixels,0,0)
      const ctx=overlay.getContext('2d'),height=orbitalRadius(w,h)/.4,width=height*image.naturalWidth/image.naturalHeight
      ctx.clearRect(0,0,w,h);ctx.drawImage(image,(w-width)/2,(h-height)/2,width,height)
      ctx.save();ctx.globalCompositeOperation='destination-in';ctx.translate(0,h);ctx.scale(1,-1);ctx.drawImage(mask,0,0,w,h);ctx.restore()
    }
    scheduleStill()
  }
  resize();brushes.set(stage,brush)
  return brush
}
