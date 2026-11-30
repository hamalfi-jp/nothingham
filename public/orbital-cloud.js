import { orbitalRadius, orbitalPointer } from './orbital-view.js'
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
void main() {
  vec2 q=2.0*gl_PointCoord-1.0;
  float d=dot(q,q);
  if(d>=1.0) discard;
  gl_FragColor=vec4(pigment,opacity*pow(1.0-d,1.2));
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
  const uniforms=Object.fromEntries(['right','up','eye','scale','pixelScale','dpr'].map(name=>[name,gl.getUniformLocation(program,name)]))
  const flowUniform=gl.getUniformLocation(program,'flow[0]'), flow=new Float32Array(32)
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  const sort=depthOrder(points,fields,wide ? Uint32Array : Uint16Array)
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  stage.append(canvas)
  let lastSort=-Infinity
  return {
    canvas,
    draw(time,seconds,angle,elevation) {
      const dpr=Math.min(devicePixelRatio||1,2), w=Math.round(stage.clientWidth*dpr), h=Math.round(stage.clientHeight*dpr)
      if (!w||!h) return
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
      const ca=Math.cos(angle),sa=Math.sin(angle),ce=Math.cos(elevation),se=Math.sin(elevation)
      const x=ca*ce,y=sa*ce,z=se
      advanceFlow(flow,seconds,axial)
      gl.uniform4fv(flowUniform,flow)
      if(time-lastSort>120 || seconds===0) {
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,sort(x,y,z,flow),gl.DYNAMIC_DRAW)
        lastSort=time
      }
      const size=orbitalRadius(w,h)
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
  const pointer=orbitalPointer(stage)
  document.addEventListener('visibilitychange',()=>{last=0})
  return time=>{
    const home=document.documentElement.dataset.screen==='hero'
    const resting=home && scene.handoff<.01 && scene.recede<.01
    // Once the live layer covers the intro, spare its second WebGL renderer.
    if(!resting || !live?.canvas.classList.contains('is-visible') || time-lastBackdrop>250) {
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
    const active=resting && scene.shown && !reduced.matches && !document.hidden &&
      !document.documentElement.classList.contains('is-intro')
    if (!live || !active) {
      live?.canvas.classList.remove('is-visible')
      if(!home) elapsed=0
      last=0
      return
    }
    elapsed+=last?Math.min(time-last,1000):0
    last=time
    if(time-lastDraw<1000/30) return
    lastDraw=time
    live.draw(time,elapsed/1000,.56-elapsed*Math.PI*2/180000+pointer.x*.16,.25-pointer.y*.10)
    live.canvas.classList.add('is-visible')
  }
}
