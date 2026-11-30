import { orbitalRadius, orbitalBrush } from './orbital-view.js'
import { buildFlow, advanceFlow } from './orbital-flow.js'

const vertex = `
attribute vec3 position, normal;
attribute vec2 material;
attribute vec3 currentA, currentB;
attribute float region;
uniform vec4 flow[8];
uniform vec3 right, up, eye;
uniform vec2 scale;
uniform float pixelScale, dpr;
varying vec3 pigment;
varying float opacity;
void main() {
  vec4 f=flow[int(region)];
  vec3 local=(position+f.x*currentA+f.y*currentB)*f.z;
  float cs=cos(f.w), sn=sin(f.w);
  mat2 spin=mat2(cs,sn,-sn,cs);
  vec3 p=vec3(spin*local.xy,local.z)*1.25;
  float depth = dot(p,eye);
  float perspective = 5.0/(5.0-depth);
  gl_Position = vec4(vec2(dot(p,right),dot(p,up))*perspective*scale,0.0,1.0);
  vec3 from=position/max(length(position),.00001), to=local/max(length(local),.00001);
  vec3 turn=cross(from,to);
  vec3 movedNormal=normal+cross(turn,normal)+cross(turn,cross(turn,normal))/(1.+dot(from,to));
  movedNormal.xy=spin*movedNormal.xy;
  vec3 n = vec3(dot(movedNormal,right),dot(movedNormal,up),dot(movedNormal,eye));
  float edge = pow(max(0.0,1.0-abs(n.z)),1.9);
  float light = clamp(dot(n,vec3(-.48,.67,.56)),0.0,1.0);
  vec3 base = material.x>0.0 ? vec3(54.,156.,160.) : vec3(193.,108.,68.);
  vec2 reflected=2.0*n.z*n.xy;
  vec2 strip=vec2((reflected.x+.32+.30*reflected.y)/.23,(reflected.y-.43)/.69);
  float ribbon=exp(-dot(strip,strip));
  pigment = min(vec3(1.0),(base*(.62+.42*light)+vec3(93.,99.,90.)*edge
            +vec3(52.,47.,32.)*pow(light,4.0)+vec3(105.,99.,80.)*ribbon)/255.0);
  opacity = min(1.0,material.y*(.47+.60*edge+.35*light+.28*ribbon)*(.79+.21*n.z));
  gl_PointSize = max(1.44*dpr,2.0*pixelScale*(1.1+.66*material.y)*perspective);
}`

const fragment = `
precision mediump float;
varying vec3 pigment;
varying float opacity;
uniform sampler2D brushMask;
uniform vec2 inverseResolution;
uniform float brushAmount;
void main() {
  vec2 q=2.0*gl_PointCoord-1.0;
  float d=dot(q,q);
  if(d>=1.0) discard;
  float wear=texture2D(brushMask,gl_FragCoord.xy*inverseResolution).r*brushAmount;
  float light=dot(pigment,vec3(.2126,.7152,.0722));
  vec3 patina=pigment.b>pigment.r ? vec3(.93,.65,1.50) : vec3(1.53,1.18,.52);
  gl_FragColor=vec4(mix(pigment,light*patina+.09,smoothstep(.04,.9,wear)),opacity*pow(1.0-d,1.2));
}`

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

async function prepare(stage) {
  const url = new URL('../cloud.bin', new URL(stage.dataset.lidar,location.href))
  const response = await fetch(url)
  if (!response.ok) throw Error('Orbital point data unavailable')
  let points = new Int16Array(await response.arrayBuffer())
  const canvas = document.createElement('canvas')
  canvas.className='orbital-volume'
  const gl = canvas.getContext('webgl',{alpha:true,antialias:false,depth:false,powerPreference:'low-power'})
  if (!gl) return null
  const wide = !!gl.getExtension('OES_element_index_uint')
  if (!wide && points.length/8>65535) {
    // Every other record preserves the mixture of shells and volume samples.
    points=points.filter((_,i)=>((i>>3)&1)===0)
  }
  const program=programFor(gl)
  gl.useProgram(program)
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER,points,gl.STATIC_DRAW)
  for (const [name,size,offset] of [['position',3,0],['normal',3,6],['material',2,12]]) {
    const slot=gl.getAttribLocation(program,name)
    gl.enableVertexAttribArray(slot)
    gl.vertexAttribPointer(slot,size,gl.SHORT,true,16,offset)
  }
  const model=url.pathname.split('/').at(-2)
  const {fields,axial}=buildFlow(points,model)
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer())
  gl.bufferData(gl.ARRAY_BUFFER,fields,gl.STATIC_DRAW)
  for (const [name,size,offset] of [['currentA',3,0],['currentB',3,12],['region',1,24]]) {
    const slot=gl.getAttribLocation(program,name)
    gl.enableVertexAttribArray(slot)
    gl.vertexAttribPointer(slot,size,gl.FLOAT,false,28,offset)
  }
  const uniforms=Object.fromEntries(['right','up','eye','scale','pixelScale','dpr','brushAmount','inverseResolution'].map(name=>[name,gl.getUniformLocation(program,name)]))
  gl.bindTexture(gl.TEXTURE_2D,gl.createTexture())
  gl.pixelStorei(gl.UNPACK_ALIGNMENT,1)
  for(const key of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D,key,gl.LINEAR)
  for(const key of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D,key,gl.CLAMP_TO_EDGE)
  const brush=orbitalBrush(stage)
  let brushHeight=0,brushVersion=-1
  const flowUniform=gl.getUniformLocation(program,'flow[0]'), flow=new Float32Array(32)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  const sort=depthOrder(points,fields,wide ? Uint32Array : Uint16Array)
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  stage.append(canvas)
  let lastSort=-Infinity
  return {
    canvas,
    draw(time,seconds,angle,elevation,handoff=0,recede=0) {
      const dpr=Math.min(devicePixelRatio||1,2), w=Math.round(stage.clientWidth*dpr), h=Math.round(stage.clientHeight*dpr)
      if (!w||!h) return
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
      const ca=Math.cos(angle),sa=Math.sin(angle),ce=Math.cos(elevation),se=Math.sin(elevation)
      const x=ca*ce,y=sa*ce,z=se
      advanceFlow(flow,seconds,axial)
      if(handoff>0) for(let k=0;k<flow.length;k+=4) {
        flow[k]*=1-handoff;flow[k+1]*=1-handoff
        flow[k+2]+=(1-flow[k+2])*handoff
        flow[k+3]=Math.atan2(Math.sin(flow[k+3]),Math.cos(flow[k+3]))*(1-handoff)
      }
      gl.uniform4fv(flowUniform,flow)
      if(time-lastSort>120 || seconds===0) {
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,sort(x,y,z,flow),gl.DYNAMIC_DRAW)
        lastSort=time
      }
      brush.read(performance.now())
      if(brushHeight!==brush.height) {
        gl.texImage2D(gl.TEXTURE_2D,0,gl.LUMINANCE,brush.width,brush.height,0,gl.LUMINANCE,gl.UNSIGNED_BYTE,brush.bytes)
        brushHeight=brush.height;brushVersion=brush.version
      } else if(brushVersion!==brush.version) {
        gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,brush.width,brush.height,gl.LUMINANCE,gl.UNSIGNED_BYTE,brush.bytes)
        brushVersion=brush.version
      }
      gl.uniform2f(uniforms.inverseResolution,1/w,1/h)
      gl.uniform1f(uniforms.brushAmount,brush.active?(1-recede)*(1-handoff):0)
      const size=orbitalRadius(w,h)*(1-.23*recede)
      gl.viewport(0,0,w,h)
      gl.clear(gl.COLOR_BUFFER_BIT)
      gl.uniform3f(uniforms.right,-sa,ca,0)
      gl.uniform3f(uniforms.up,-ca*se,-sa*se,ce)
      gl.uniform3f(uniforms.eye,x,y,z)
      gl.uniform2f(uniforms.scale,2*size/w,2*size/h)
      gl.uniform1f(uniforms.pixelScale,size/288)
      gl.uniform1f(uniforms.dpr,dpr)
      gl.drawElements(gl.POINTS,points.length/8,wide?gl.UNSIGNED_INT:gl.UNSIGNED_SHORT,0)
    }
  }
}

export function orbitalFrame(scene) {
  const stage=scene.el, reduced=matchMedia('(prefers-reduced-motion: reduce)')
  let live, loading=false, elapsed=0, last=0, lastDraw=-Infinity, lastBackdrop=-Infinity
  let parked=false
  const brush=orbitalBrush(stage)
  // Feed the same screen-space texture to the intro renderer and the live cloud.
  scene.paintBrush=()=>{
    const {lens,lensSoftness,trail}=scene.preset.photo
    Object.assign(brush,{lens,softness:lensSoftness,life:trail})
    brush.read(performance.now())
    scene.brushLive=brush.active
    if(brush.active && scene.brushBytes.length===brush.bytes.length){
      scene.brushBytes.set(brush.bytes);scene.brushTex.needsUpdate=true;scene.needsRender=true
    }
  }
  document.addEventListener('visibilitychange',()=>{last=0})
  return time=>{
    const home=document.documentElement.dataset.screen==='hero'
    const handoff=scene.handoff,recede=scene.recede
    const resting=home && handoff===0 && recede===0
    // Once the live layer covers the intro, spare its second WebGL renderer.
    if(!live?.canvas.classList.contains('is-visible') || handoff>.68 || (!parked && time-lastBackdrop>250) || !scene.shown) {
      scene.frame(time)
      lastBackdrop=time
    }
    if(home && !loading && !reduced.matches) {
      loading=true
      prepare(stage).then(renderer=>{
        live=renderer
        live?.canvas.addEventListener('webglcontextlost',()=>{live.canvas.remove();live=null;loading=false})
      }).catch(()=>{}) // The baked view remains usable when the live layer is unavailable.
    }
    const active=scene.shown && !reduced.matches && !document.hidden &&
      !document.documentElement.classList.contains('is-intro')
    if (!live || !active) {
      live?.canvas.classList.remove('is-visible')
      last=0
      return
    }
    elapsed+=resting && last?Math.min(time-last,100):0
    last=resting?time:0
    // The portfolio holds the last pose under its cards. Redraw only when it
    // moves again or viewport dimensions change.
    const atRest=!home && recede===1 && handoff===0
    const viewport=stage.clientWidth+'x'+stage.clientHeight
    if(atRest && parked===viewport) return
    if(time-lastDraw<1000/30) return
    parked=atRest?viewport:false
    lastDraw=time
    const rotation=-elapsed*Math.PI*2/180000
    const angle=.56+Math.atan2(Math.sin(rotation),Math.cos(rotation))*(1-handoff)
    live.draw(time,elapsed/1000,angle,.25,handoff,recede)
    live.canvas.classList.toggle('is-traveling',!resting)
    live.canvas.style.setProperty('--orbital-opacity',Math.min(1,(1-handoff)/.22))
    live.canvas.style.filter=recede?'brightness('+(1-.48*recede)+') blur('+(2*recede)+'px)':''
    scene.orbitalPullback=.85+1.25*Math.abs(Math.atan2(Math.sin(rotation),Math.cos(rotation)))/Math.PI
    live.canvas.classList.add('is-visible')
  }
}
