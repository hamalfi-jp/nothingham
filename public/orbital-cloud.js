// Each point has a fixed position in the orbital's coordinate system. The
// vertical on screen is the projection of its physical z axis.
const vertex = `
attribute vec3 position, normal;
attribute vec2 material;
uniform vec3 right, up, eye;
uniform vec2 scale;
uniform float pixelScale, dpr;
varying vec3 pigment;
varying float opacity;
void main() {
  vec3 p = position * 1.25;
  float depth = dot(p,eye);
  float perspective = 5.0/(5.0-depth);
  gl_Position = vec4(vec2(dot(p,right),dot(p,up))*perspective*scale,0.0,1.0);
  vec3 n = vec3(dot(normal,right),dot(normal,up),dot(normal,eye));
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
function depthOrder(points, IndexArray) {
  const count = points.length/8
  const bins = new Uint8Array(count), starts = new Uint32Array(256), order = new IndexArray(count)
  return (x,y,z) => {
    starts.fill(0)
    for (let i=0;i<count;i++) {
      const k=i*8
      const depth=(points[k]*x+points[k+1]*y+points[k+2]*z)/32767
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
  const uniforms=Object.fromEntries(['right','up','eye','scale','pixelScale','dpr'].map(name=>[name,gl.getUniformLocation(program,name)]))
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer())
  const sort=depthOrder(points,wide ? Uint32Array : Uint16Array)
  gl.enable(gl.BLEND)
  gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  stage.append(canvas)
  let lastSort=-Infinity
  return {
    canvas,
    draw(time,angle,elevation) {
      const dpr=Math.min(devicePixelRatio||1,2), w=Math.round(stage.clientWidth*dpr), h=Math.round(stage.clientHeight*dpr)
      if (!w||!h) return
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
      const ca=Math.cos(angle),sa=Math.sin(angle),ce=Math.cos(elevation),se=Math.sin(elevation)
      const x=ca*ce,y=sa*ce,z=se
      if(time-lastSort>120) {
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,sort(x,y,z),gl.DYNAMIC_DRAW)
        lastSort=time
      }
      const size=Math.min(.40*h,.44*w)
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
  let targetX=0,targetY=0,mouseX=0,mouseY=0
  window.addEventListener('pointermove',e=>{
    if(e.pointerType!=='touch'){targetX=e.clientX/innerWidth-.5;targetY=e.clientY/innerHeight-.5}
  },{passive:true})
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
    mouseX+=(targetX-mouseX)*.09
    mouseY+=(targetY-mouseY)*.09
    live.draw(time,.56-elapsed*Math.PI*2/180000+mouseX*.16,.25-mouseY*.10)
    live.canvas.classList.add('is-visible')
  }
}
