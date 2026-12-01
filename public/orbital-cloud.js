import { orbitalRadius, orbitalBrush } from './orbital-view.js'
import { buildFlow, advanceFlow } from './orbital-flow.js'

import { vertex, fragment, orbitalView } from './orbital-material.js'
import { orbitalPalette, pigmentRGB } from './orbital-palette.js'
import { orbitalJourney } from './orbital-journey.js'

function programFor(gl) {
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  return program
}

// Counting sort in eye space keeps the near lobes in front of the far ones.
function depthOrder(points, fields, IndexArray) {
  const count = points.length/8
  const bins = new Uint8Array(count), starts = new Uint32Array(256), order = new IndexArray(count)
  const eyeX=new Float32Array(8), eyeY=new Float32Array(8)
  return (x,y,z,flow) => {
    starts.fill(0)
    for (let group=0;group<8;group++) {
      const angle=flow[4*group+3], cs=Math.cos(angle), sn=Math.sin(angle)
      eyeX[group]=x*cs+y*sn
      eyeY[group]=y*cs-x*sn
    }
    for (let i=0;i<count;i++) {
      const k=i*8, j=i*7, group=fields[j+6], g=group*4
      const a=flow[g], b=flow[g+1]
      const px=points[k]/32767+a*fields[j]+b*fields[j+3]
      const py=points[k+1]/32767+a*fields[j+1]+b*fields[j+4]
      const pz=points[k+2]/32767+a*fields[j+2]+b*fields[j+5]
      const depth=(px*eyeX[group]+py*eyeY[group]+pz*z)*flow[g+2]
      bins[i]=Math.max(0,Math.min(255,Math.floor((depth+1)*127.5)))
      starts[bins[i]]++
    }
    let offset=0
    for (let bin=0;bin<256;bin++) {
      const size=starts[bin]
      starts[bin]=offset
      offset+=size
    }
    for (let i=0;i<count;i++) order[starts[bins[i]]++]=i
    return order
  }
}

async function geometryFile(url) {
  const response=await fetch(url)
  if(!response.ok) throw Error('Orbital geometry unavailable: '+url.pathname)
  return response.arrayBuffer()
}

// Points and indexed triangles share a vertex layout and the same lobe flow.
// An open groove therefore meets the points sampled from its very own surface.
function geometryBatch(gl,program,records,model,indices) {
  const {fields,axial}=buildFlow(records,model)
  function upload(data) {
    const buffer=gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW)
    return buffer
  }
  const rest=upload(records), currents=upload(fields)
  const elements=gl.createBuffer()
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements)
  if(indices) gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,indices,gl.STATIC_DRAW)
  const slots=Object.fromEntries(['position','normal','material','currentA','currentB','region'].map(
    name=>[name,gl.getAttribLocation(program,name)]))
  function attributes() {
    gl.bindBuffer(gl.ARRAY_BUFFER,rest)
    for(const [name,size,offset] of [['position',3,0],['normal',3,6],['material',2,12]]){
      gl.enableVertexAttribArray(slots[name])
      gl.vertexAttribPointer(slots[name],size,gl.SHORT,true,16,offset)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER,currents)
    for(const [name,size,offset] of [['currentA',3,0],['currentB',3,12],['region',1,24]]){
      gl.enableVertexAttribArray(slots[name])
      gl.vertexAttribPointer(slots[name],size,gl.FLOAT,false,28,offset)
    }
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,elements)
  }
  const vaos=gl.getExtension('OES_vertex_array_object')
  const sortFields=indices?null:fields
  if(!vaos) return {bind:attributes,fields:sortFields,axial}
  const vao=vaos.createVertexArrayOES()
  vaos.bindVertexArrayOES(vao)
  attributes()
  vaos.bindVertexArrayOES(null)
  return {bind:()=>vaos.bindVertexArrayOES(vao),fields:sortFields,axial}
}

export async function createOrbitalRenderer(stage) {
  const folder=new URL('../',new URL(stage.dataset.lidar,location.href))
  const model=folder.pathname.split('/').at(-2)
  const view=orbitalView(model)
  const [grains,mesh]=await Promise.all(['cloud.bin','shell.bin'].map(name=>geometryFile(new URL(name,folder))))
  const canvas=document.createElement('canvas')
  canvas.className='orbital-volume'
  const gl=canvas.getContext('webgl',{alpha:true,antialias:true,depth:true,powerPreference:'low-power'})
  if(!gl) return null
  gl.getExtension('OES_standard_derivatives')
  const wide=!!gl.getExtension('OES_element_index_uint')
  let records=new Int16Array(grains)
  if(!wide && records.length/8>65535) records=records.filter((_,i)=>((i>>3)&1)===0)
  const program=programFor(gl)
  gl.useProgram(program)
  const [vertexCount,indexCount]=new Uint32Array(mesh,0,2)
  const vertices=new Int16Array(mesh,8,vertexCount*8)
  const indices=new Uint16Array(mesh,8+vertices.byteLength,indexCount)
  const shell=geometryBatch(gl,program,vertices,model,indices)
  const dust=geometryBatch(gl,program,records,model)
  const sort=depthOrder(records,dust.fields,wide?Uint32Array:Uint16Array)
  const uniforms=Object.fromEntries(['right','up','eye','scale','pixelScale','dpr','brushAmount',
    'inverseResolution','clock','motion','travel','kind','isSurface','depthMap','pointStudy','traceStudy',
    'positive','negative','positiveGlaze','negativeGlaze','center','flow[0]'].map(name=>[name,gl.getUniformLocation(program,name)]))
  const palette=orbitalPalette(model)
  for(const name of ['positive','negative','positiveGlaze','negativeGlaze']) gl.uniform3fv(uniforms[name],pigmentRGB(palette[name]))
  const flow=new Float32Array(32),spinTurns=new Float32Array(8),brush=orbitalBrush(stage)
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
  for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR)
  for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE)
  gl.enable(gl.DEPTH_TEST)
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  gl.uniform1i(uniforms.kind,view.kind)
  stage.append(canvas)
  let lastSort=-Infinity,brushWidth=0,brushHeight=0,brushVersion=-1
  // Pick only on touch-down. Project a subset of the existing grains using
  // the last displayed pose, including the independent motion in each lobe.
  const camera={size:0,ox:0,oy:0,ca:1,sa:0,ce:1,se:0}
  brush.pick=(px,py)=>{
    const {size,ox,oy,ca,sa,ce,se}=camera
    if(!size || Math.hypot(px-ox,py-oy)>1.24*size+16) return false
    const radius=Math.max(9,Math.min(17,size*.058))
    const cs=[],sn=[]
    for(let j=3;j<32;j+=4){cs.push(Math.cos(flow[j]));sn.push(Math.sin(flow[j]))}
    const fields=dust.fields
    for(let i=0;i<records.length/8;i+=31){
      const k=i*8,j=i*7,group=fields[j+6],g=group*4
      if(records[k+7]<5500) continue
      const a=flow[g],b=flow[g+1],s=1.25*flow[g+2]
      const x=records[k]/32767+a*fields[j]+b*fields[j+3]
      const y=records[k+1]/32767+a*fields[j+1]+b*fields[j+4]
      const z=(records[k+2]/32767+a*fields[j+2]+b*fields[j+5])*s
      const rx=(cs[group]*x-sn[group]*y)*s,ry=(sn[group]*x+cs[group]*y)*s
      const axial=ca*rx+sa*ry, lens=size*5/(5-axial*ce-z*se)
      const dx=ox+(-sa*rx+ca*ry)*lens-px,dy=oy+(axial*se-z*ce)*lens-py
      if(dx*dx+dy*dy<radius*radius) return true
    }
    return false
  }
  const sortedEye=new Float32Array(3)
  return {
    canvas,view,aboutView:orbitalView(model,1),
    draw(time,seconds,angle,elevation,{handoff=0,recede=0,travel=0,frame=null,pass='color'}={}) {
      const dpr=Math.min(devicePixelRatio||1,2)
      const w=Math.round(stage.clientWidth*dpr),h=Math.round(stage.clientHeight*dpr)
      if(!w || !h) return
      if(canvas.width!==w || canvas.height!==h){canvas.width=w;canvas.height=h}
      const ca=Math.cos(angle),sa=Math.sin(angle),ce=Math.cos(elevation),se=Math.sin(elevation)
      const x=ca*ce,y=sa*ce,z=se
      advanceFlow(flow,seconds,dust.axial)
      if(handoff===0 && dust.axial) {
        for(let group=0;group<8;group++) spinTurns[group]=2*Math.PI*Math.round(flow[group*4+3]/(2*Math.PI))
      }
      if(handoff>0) for(let k=0;k<flow.length;k+=4) {
        flow[k]*=1-handoff;flow[k+1]*=1-handoff
        flow[k+2]+=(1-flow[k+2])*handoff
        flow[k+3]=(flow[k+3]-spinTurns[k/4])*(1-handoff)
      }
      gl.uniform4fv(uniforms['flow[0]'],flow)
      brush.resize(stage.clientWidth,stage.clientHeight)
      brush.read(performance.now())
      if(brushWidth!==brush.width || brushHeight!==brush.height) {
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,brush.width,brush.height,0,gl.RGBA,gl.UNSIGNED_BYTE,brush.rgba)
        brushWidth=brush.width;brushHeight=brush.height;brushVersion=brush.version
      } else if(brushVersion!==brush.version) {
        gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,brush.width,brush.height,gl.RGBA,gl.UNSIGNED_BYTE,brush.rgba)
        brushVersion=brush.version
      }
      const radius=frame?frame.height*.4*dpr:orbitalRadius(w,h)
      const size=radius*(1-.23*recede)*(1+.085*travel)
      gl.viewport(0,0,w,h)
      gl.depthMask(true)
      gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT)
      gl.uniform2f(uniforms.inverseResolution,1/w,1/h)
      gl.uniform1f(uniforms.brushAmount,brush.active?(1-recede)*(1-handoff):0)
      gl.uniform3f(uniforms.right,-sa,ca,0)
      gl.uniform3f(uniforms.up,-ca*se,-sa*se,ce)
      gl.uniform3f(uniforms.eye,x,y,z)
      gl.uniform2f(uniforms.scale,2*size/w,2*size/h)
      const cx=frame?2*frame.dx*dpr/w:0
      const cy=frame?(.028*travel*frame.height-2*frame.dy)*dpr/h:.028*travel
      gl.uniform2f(uniforms.center,cx,cy)
      Object.assign(camera,{ca,sa,ce,se,size:size/dpr,ox:(1+cx)*w/(2*dpr),oy:(1-cy)*h/(2*dpr)})
      gl.uniform1f(uniforms.pixelScale,size/288)
      gl.uniform1f(uniforms.dpr,dpr)
      gl.uniform1f(uniforms.clock,seconds)
      gl.uniform1f(uniforms.motion,1-handoff)
      gl.uniform1f(uniforms.travel,travel)
      gl.uniform1i(uniforms.depthMap,pass==='depth')
      gl.uniform1i(uniforms.pointStudy,pass==='points')
      gl.uniform1i(uniforms.traceStudy,pass==='trace')
      if(pass!=='points') {
        gl.uniform1i(uniforms.isSurface,1)
        shell.bind()
        gl.drawElements(gl.TRIANGLES,indexCount,gl.UNSIGNED_SHORT,0)
      }
      dust.bind()
      const facing=x*sortedEye[0]+y*sortedEye[1]+z*sortedEye[2]
      if(time-lastSort>120 || seconds===0 || facing<.9985){
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,sort(x,y,z,flow),gl.DYNAMIC_DRAW)
        sortedEye[0]=x;sortedEye[1]=y;sortedEye[2]=z
        lastSort=time
      }
      gl.depthMask(pass==='depth')
      gl.uniform1i(uniforms.isSurface,0)
      gl.drawElements(gl.POINTS,records.length/8,wide?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT,0)
    }
  }
}

export function orbitalFrame(scene) {
  const stage=scene.el, reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const coarse=matchMedia('(pointer: coarse)')
  let live, loading=false, elapsed=0, last=0, nextDraw=0
  let parked=false, wasTracing=false
  const brush=orbitalBrush(stage)
  // Feed the same screen-space texture to the intro renderer and the live cloud.
  let nativeBrushVersion=-1, nativeTexture
  scene.paintBrush=()=>{
    brush.resize(stage.clientWidth,stage.clientHeight)
    brush.read(performance.now())
    scene.brushLive=brush.active
    if(nativeBrushVersion===brush.version && nativeTexture===scene.brushTex) return
    nativeBrushVersion=brush.version;nativeTexture=scene.brushTex
    const {brushRows:rows,brushCols:cols}=scene
    if(!brush.width || !cols || !rows) return
    // The native intro has its own fixed-size, single-channel texture.
    for(let y=0;y<rows;y++){
      const row=Math.min(brush.height-1,Math.floor((y+.5)*brush.height/rows))*brush.width
      for(let x=0;x<cols;x++) scene.brushBytes[y*cols+x]=brush.bytes[row+Math.min(brush.width-1,Math.floor((x+.5)*brush.width/cols))]
    }
    scene.brushTex.needsUpdate=true;scene.needsRender=true
  }
  document.addEventListener('visibilitychange',()=>{last=0})
  return time=>{
    if(scene.orbitalJourney?.active) return
    const home=document.documentElement.dataset.screen==='hero'
    const handoff=scene.handoff,recede=scene.recede
    const resting=home && handoff===0 && recede===0
    // Once the live layer covers the intro, spare its second WebGL renderer.
    if(!live?.canvas.classList.contains('is-visible') || handoff>.66 || !scene.shown || scene.wake) {
      scene.frame(time)
    }
    if(home && !loading && !reduced.matches) {
      loading=true
      createOrbitalRenderer(stage).then(renderer=>{
        live=renderer
        if(!live) return
        scene.orbitalJourney=orbitalJourney(stage,live,()=>elapsed/1000,seconds=>{
          elapsed=seconds*1000;last=0;nextDraw=0;parked=false
        })
        live.canvas.addEventListener('webglcontextlost',()=>{
          live.canvas.remove();live=null;loading=false;scene.orbitalJourney=null
        })
      }).catch(()=>{}) // The baked view remains usable when the live layer is unavailable.
    }
    const active=scene.shown && !reduced.matches && !document.hidden &&
      !document.documentElement.classList.contains('is-intro')
    if (!live || !active) {
      live?.canvas.classList.remove('is-visible')
      last=0
      return
    }
    // A portfolio departure loses momentum as the sculpture recedes; returning
    // picks up the same local currents from their resting pose.
    elapsed+=last?Math.min(time-last,100)*(1-recede)*(1-handoff):0
    last=time
    // The portfolio holds the last pose under its cards. Redraw only when it
    // moves again or viewport dimensions change.
    const atRest=!home && recede===1 && handoff===0
    const viewport=stage.clientWidth+'x'+stage.clientHeight
    if(atRest && parked===viewport) return
    // Keep a fractional frame remainder on 60/120 Hz screens; plain interval
    // comparisons can otherwise turn a 30 fps target into an uneven 20 fps.
    const tracing=resting && time-brush.lastSample<140
    if(tracing && !wasTracing) nextDraw=time
    wasTracing=tracing
    const period=1000/(coarse.matches && !tracing?30:60)
    if(time<nextDraw-.75) return
    parked=atRest?viewport:false
    nextDraw=(time-nextDraw>period?time:nextDraw)+period
    const rotation=-elapsed*Math.PI*2/180000
    const angle=live.view.angle+Math.atan2(Math.sin(rotation),Math.cos(rotation))*(1-handoff)
    live.draw(time,elapsed/1000,angle,live.view.elevation,{handoff,recede})
    live.canvas.classList.toggle('is-traveling',!resting)
    live.canvas.style.setProperty('--orbital-opacity',Math.min(1,(1-handoff)/.22))
    live.canvas.style.filter=recede?'brightness('+(1-.48*recede)+') blur('+(2*recede)+'px)':''
    scene.orbitalPullback=.85+1.25*Math.abs(Math.atan2(Math.sin(rotation),Math.cos(rotation)))/Math.PI
    live.canvas.classList.add('is-visible')
  }
}
