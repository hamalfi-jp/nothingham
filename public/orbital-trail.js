// Times are milliseconds and positions are CSS pixels, regardless of device
// pixel ratio. The two envelopes are independent of the render frame rate.
const afterglow = 1480
const contactLife = 310
const clamp = value => Math.max(0, Math.min(1, value))
const ease = value => value*value*(3-2*value)

export function strokeField() {
  const field = {width:0, height:0, active:false, version:0, lastSample:-Infinity, bounds:null}
  let tailEnd, contactEnd, touched, listed, count=0
  let cssWidth=0, cssHeight=0, lastRead=-1
  let previous=null, speed=0

  field.resize = (w,h) => {
    if (!w || !h || (w===cssWidth && h===cssHeight)) return
    cssWidth=w
    cssHeight=h
    const cell = Math.max(2.5,w/448,h/448)
    field.width=Math.max(1,Math.round(w/cell))
    field.height=Math.max(1,Math.round(h/cell))
    const size=field.width*field.height
    tailEnd=new Float64Array(size)
    contactEnd=new Float64Array(size)
    touched=new Uint32Array(size)
    listed=new Uint8Array(size)
    field.bytes=new Uint8Array(size)
    field.rgba=new Uint8Array(size*4)
    for (let k=2;k<field.rgba.length;k+=4) { field.rgba[k]=128; field.rgba[k+1]=128 }
    previous=null
    count=0
    field.active=false
    field.bounds=null
    field.lastSample=-Infinity
    field.version++
  }
  field.lift = () => { previous=null; speed=0 }

  field.sample = (px,py,time,inputTime=time) => {
    if (!cssWidth || px<0 || px>cssWidth || py<0 || py>cssHeight) { field.lift(); return }
    const x=px, y=cssHeight-py
    if (previous && inputTime<previous.inputTime) return
    const start=previous || {x,y,inputTime}
    const dx=x-start.x, dy=y-start.y, length=Math.hypot(dx,dy)
    if (previous && length<.12) return
    const dt=Math.max(3,inputTime-start.inputTime)
    const tip=Math.max(20,Math.min(43,Math.min(cssWidth,cssHeight)*.062))
    const target=clamp(length/dt/1.25)
    speed+= (target-speed)*(start.moving ? 1-Math.exp(-dt/22) : 1)
    const intensity=ease(speed)
    const radius=tip*(1-.43*intensity)
    const startRadius=start.radius ?? radius
    previous={x,y,inputTime,radius,moving:length>0}
    const vx=length?dx/length*(.20+.80*intensity):0
    const vy=length?dy/length*(.20+.80*intensity):0
    const maxRadius=Math.max(startRadius,radius)
    const cx=cssWidth/field.width, cy=cssHeight/field.height
    const left=Math.max(0,Math.floor((Math.min(start.x,x)-maxRadius)/cx))
    const right=Math.min(field.width-1,Math.floor((Math.max(start.x,x)+maxRadius)/cx))
    const bottom=Math.max(0,Math.floor((Math.min(start.y,y)-maxRadius)/cy))
    const top=Math.min(field.height-1,Math.floor((Math.max(start.y,y)+maxRadius)/cy))
    // Restrict a long diagonal sweep to the band crossed by its capsule.
    for (let row=bottom;row<=top;row++) {
      let first=left, last=right
      if (Math.abs(dy)>maxRadius) {
        const center=((row+.5)*cy-start.y)/dy, span=maxRadius/Math.abs(dy)
        const x0=start.x+clamp(center-span)*dx, x1=start.x+clamp(center+span)*dx
        first=Math.max(left,Math.floor((Math.min(x0,x1)-maxRadius)/cx))
        last=Math.min(right,Math.floor((Math.max(x0,x1)+maxRadius)/cx))
      }
      for (let col=first;col<=last;col++) {
        const ax=(col+.5)*cx-start.x, ay=(row+.5)*cy-start.y
        const t=length ? clamp((ax*dx+ay*dy)/(length*length)) : 1
        const localRadius=startRadius+(radius-startRadius)*t
        const edge=1-Math.hypot(ax-t*dx,ay-t*dy)/localRadius
        if (edge<=0) continue
        const index=row*field.width+col, texel=4*index
        // A fine, bright leading stroke sits inside the softer mark. Use sample
        // time along the segment so a coalesced event still has a head and tail.
        const at=time-(1-t)*Math.min(65,dt)
        const body=ease(clamp(edge*1.22))
        const hot=ease(clamp((edge-.18)*1.50))
        tailEnd[index]=Math.max(tailEnd[index],at+afterglow*body*(.81+.19*intensity))
        const until=at+contactLife*hot
        if (hot>0 && until>=contactEnd[index]) {
          contactEnd[index]=until
          field.rgba[texel+2]=Math.round(127.5+127.5*vx)
          field.rgba[texel+3]=Math.round(127.5+127.5*vy)
        }
        if (!listed[index]) { listed[index]=1; touched[count++]=index }
      }
    }
    const box=field.bounds
    field.bounds=box?[Math.min(box[0],left),Math.min(box[1],bottom),Math.max(box[2],right),Math.max(box[3],top)]:[left,bottom,right,top]
    field.lastSample=time
    field.active=count>0
    lastRead=-1
  }
  field.read = now => {
    if (!count || now===lastRead) return field
    lastRead=now
    let kept=0
    for (let i=0;i<count;i++) {
      const p=touched[i], k=4*p
      const body=ease(clamp((tailEnd[p]-now)/afterglow))
      const hot=ease(clamp((contactEnd[p]-now)/contactLife))
      field.rgba[k]=Math.round(255*body)
      field.rgba[k+1]=Math.round(255*hot)
      field.bytes[p]=Math.max(field.rgba[k],field.rgba[k+1])
      if (field.bytes[p]) touched[kept++]=p
      else { listed[p]=0; field.rgba[k+2]=128; field.rgba[k+3]=128 }
    }
    count=kept
    field.active=count>0
    if (!count) field.bounds=null
    field.version++
    return field
  }
  return field
}
