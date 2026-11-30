// These real hydrogenic orbitals have n = l + 1, so their radial functions
// have no radial nodes. Each accepted point is one independent draw from |ψ|² dV.
const orbitals = [
  { label: '2p(z)', n: 2, l: 1, angular: (x, y, z) => z },
  { label: '3d(xy)', n: 3, l: 2, angular: (x, y) => 2 * x * y },
  { label: '3d(z²)', n: 3, l: 2, angular: (x, y, z) => (3 * z * z - 1) / 2 },
  { label: '4f(xyz)', n: 4, l: 3, angular: (x, y, z) => Math.sqrt(27) * x * y * z },
  { label: '4f(z³)', n: 4, l: 3, angular: (x, y, z) => (5 * z ** 3 - 3 * z) / 2 },
]

let previous = -1
function nextOrbital() {
  try {
    const stored = localStorage.getItem('nothingham.orbital')
    if (stored !== null) previous = Number(stored)
  } catch { /* Storage is optional. */ }
  const choices = orbitals.map((_, index) => index).filter(index => index !== previous)
  previous = choices[Math.floor(Math.random() * choices.length)]
  try { localStorage.setItem('nothingham.orbital', String(previous)) } catch {}
  return orbitals[previous]
}

function sample({ l, n, angular }, count) {
  const points = new Float32Array(count * 4)
  for (let i = 0; i < count;) {
    const z = 2 * Math.random() - 1
    const azimuth = Math.random() * Math.PI * 2
    const xy = Math.sqrt(1 - z*z)
    const x = xy * Math.cos(azimuth), y = xy * Math.sin(azimuth)
    const amplitude = angular(x, y, z)
    if (Math.random() >= amplitude ** 2) continue
    // r² |R_nl|² ∝ r^(2l+2) exp(-2r/n) with r measured in Bohr radii.
    let radius = 0
    for (let k = 0; k < 2*l+3; k++) radius -= Math.log(1 - Math.random()) * n / 2
    const displayRadius = radius / ((2*l+3) * n / 2)
    points.set([x*displayRadius, z*displayRadius, y*displayRadius, Math.sign(amplitude)], i++ * 4)
  }
  return points
}

function wordPositions(count) {
  const stencil = document.createElement('canvas')
  stencil.width = 700
  stencil.height = 130
  const brush = stencil.getContext('2d', { willReadFrequently: true })
  brush.font = '600 106px Arial, sans-serif'
  brush.textAlign = 'center'
  brush.fillText('Nothingham', 350, 98)
  const pixels = brush.getImageData(0, 0, 700, 130).data
  const ink = []
  for (let p = 0; p < 700*130; p++) if (pixels[p*4+3] > 170) ink.push(p)
  const positions = new Float32Array(count * 2)
  for (let i = 0; i < count; i++) {
    const p = ink[Math.floor(Math.random()*ink.length)]
    positions[i*2] = (p%700 - 350) / 335
    positions[i*2+1] = (58 - Math.floor(p/700)) / 335
  }
  return positions
}

const vertexSource = `
attribute vec4 point;
attribute vec2 word;
uniform vec2 scale;
uniform vec2 angle;
uniform float pixelRatio, amount, zoom;
varying vec3 ink;
void main() {
  vec3 p = point.xyz;
  float c = cos(angle.x), s = sin(angle.x);
  p.xz = mat2(c, s, -s, c) * p.xz;
  c = cos(angle.y); s = sin(angle.y);
  p.yz = mat2(c, s, -s, c) * p.yz;
  float perspective = 4.8 / max(2.0, 4.8 - p.z);
  vec2 pos = mix(word, p.xy * perspective * 0.71, amount);
  gl_Position = vec4(pos * scale * zoom, 0., 1.);
  gl_PointSize = pixelRatio * mix(1.35, clamp(1.35 + perspective * 0.65, 1.2, 3.1), amount);
  vec3 phase = point.w > 0. ? vec3(0.38,0.86,0.90) : vec3(1.0,0.57,0.32);
  ink = mix(vec3(0.91,0.89,0.78), phase, amount) * clamp(0.83 + p.z*0.20,0.49,1.15);
}`
const fragmentSource = `
precision mediump float;
varying vec3 ink;
void main(){
  vec2 offset = 2.0 * gl_PointCoord - 1.0;
  float radius = dot(offset,offset);
  if (radius > 1.0) discard;
  gl_FragColor = vec4(ink,0.64*exp(-2.9*radius));
}`

function webglRenderer(canvas, count, word) {
  const gl = canvas.getContext('webgl', { antialias: false, alpha: true, depth: false })
  if (!gl) return null
  const program = gl.createProgram()
  for (const [type, source] of [[gl.VERTEX_SHADER,vertexSource],[gl.FRAGMENT_SHADER,fragmentSource]]) {
    const shader = gl.createShader(type)
    gl.shaderSource(shader,source); gl.compileShader(shader)
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(shader))
    gl.attachShader(program,shader)
    gl.deleteShader(shader)
  }
  gl.linkProgram(program)
  if (!gl.getProgramParameter(program,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program))
  gl.useProgram(program)
  function attribute(name, size) {
    const buffer = gl.createBuffer()
    gl.bindBuffer(gl.ARRAY_BUFFER,buffer)
    const slot = gl.getAttribLocation(program,name)
    gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot,size,gl.FLOAT,false,0,0)
    return buffer
  }
  attribute('word',2)
  gl.bufferData(gl.ARRAY_BUFFER,word,gl.STATIC_DRAW)
  const points = attribute('point',4)
  const uniforms = Object.fromEntries(['scale','angle','pixelRatio','amount','zoom'].map(k=>[k,gl.getUniformLocation(program,k)]))
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA,gl.ONE,gl.ONE,gl.ONE_MINUS_SRC_ALPHA)
  return {
    upload(data) { gl.bindBuffer(gl.ARRAY_BUFFER,points); gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW) },
    draw({ width,height,ratio,yaw,pitch,morph,zoom }) {
      gl.viewport(0,0,width,height); gl.clear(gl.COLOR_BUFFER_BIT)
      const side = Math.min(width,height)*0.90
      gl.uniform2f(uniforms.scale,side/width,side/height)
      gl.uniform2f(uniforms.angle,yaw,pitch)
      gl.uniform1f(uniforms.pixelRatio,ratio); gl.uniform1f(uniforms.amount,morph); gl.uniform1f(uniforms.zoom,zoom)
      gl.drawArrays(gl.POINTS,0,count)
    }
  }
}

function canvasRenderer(canvas, word) {
  const ctx = canvas.getContext('2d')
  let data
  return {
    upload(points) { data=points },
    draw({ width,height,ratio,yaw,pitch,morph,zoom }) {
      ctx.clearRect(0,0,width,height)
      const factor=Math.min(width,height)*0.45*zoom
      const c=Math.cos(yaw),s=Math.sin(yaw),u=Math.cos(pitch),v=Math.sin(pitch)
      for(let i=0;i<data.length;i+=16) {
        const x=c*data[i]-s*data[i+2],z=s*data[i]+c*data[i+2]
        const y=u*data[i+1]-v*z
        const size=0.71*4.8/Math.max(2,4.8-v*data[i+1]-u*z)
        ctx.fillStyle = morph<0.3 ? '#eee4c6a0' : data[i+3]>0 ? '#6fdde2ac' : '#ff9d62ad'
        ctx.fillRect(width/2+factor*((1-morph)*word[i/2]+morph*x*size),
                     height/2-factor*((1-morph)*word[i/2+1]+morph*y*size),ratio,ratio)
      }
    }
  }
}

export function createOrbital(stage, intro) {
  const events = new EventTarget()
  let canvas = document.createElement('canvas')
  stage.replaceChildren(canvas)
  const reduced = matchMedia('(prefers-reduced-motion: reduce)')
  const count = innerWidth < 700 ? 26000 : 48000
  const word = wordPositions(count)
  let renderer
  try { renderer = webglRenderer(canvas,count,word) } catch { /* Use the software projection below. */ }
  if (!renderer) {
    const replacement = document.createElement('canvas')
    canvas.replaceWith(replacement); canvas = replacement
    renderer = canvasRenderer(canvas,word)
  }
  const legend = document.querySelector('[data-orbital-name]')
  let born, awake = true, recede = 0, handoff = 0, raf = 0, last = 0
  let yaw = 0, pointerX = 0, pointerY = 0, developing = false, revealed = false
  function choose() {
    const orbital = nextOrbital()
    legend.textContent = orbital.label
    renderer.upload(sample(orbital,count))
    born = performance.now()
    yaw = 0.36
  }
  choose()
  function requestFrame() { if (!raf && !document.hidden) raf=requestAnimationFrame(frame) }
  function frame(now) {
    raf = 0
    const width = stage.clientWidth, height = stage.clientHeight
    const ratio = Math.min(2,devicePixelRatio || 1)
    if (canvas.width!==Math.round(width*ratio) || canvas.height!==Math.round(height*ratio)) {
      canvas.width=Math.round(width*ratio); canvas.height=Math.round(height*ratio)
    }
    const age=(now-born)/1000
    const progress=reduced.matches || !intro ? 1 : Math.max(0,Math.min(1,(age-0.45)/1.65))
    const morph=progress*progress*(3-2*progress)
    if (!developing && (progress>0 || !awake)) { developing=true;events.dispatchEvent(new Event('developing')) }
    if (!revealed && (progress===1 || !awake)) { revealed=true;events.dispatchEvent(new Event('revealed')) }
    if (awake && recede<0.999 && width && height) {
      if (!reduced.matches) yaw+=Math.min(0.06,(now-last)/1000)*0.12
      renderer.draw({width:canvas.width,height:canvas.height,ratio,yaw:yaw+pointerX*0.18,pitch:0.30+pointerY*0.12,morph,zoom:1-recede*0.28-handoff*0.08})
    }
    last=now
    if (!revealed || (awake && recede<0.999 && !reduced.matches)) requestFrame()
  }
  new ResizeObserver(requestFrame).observe(stage)
  document.addEventListener('visibilitychange',requestFrame)
  addEventListener('pointermove',e=>{if(!reduced.matches){pointerX=e.clientX/innerWidth-.5;pointerY=e.clientY/innerHeight-.5}})
  reduced.addEventListener('change',requestFrame)
  // The same SPA document can enter Home again via the logo or browser history.
  let screen=document.documentElement.dataset.screen || document.documentElement.dataset.opened
  new MutationObserver(()=>{
    const next=document.documentElement.dataset.screen
    if(next==='hero' && screen && screen!=='hero') { choose(); requestFrame() }
    screen=next
  }).observe(document.documentElement,{attributes:true,attributeFilter:['data-screen']})
  requestFrame()
  return Object.assign(events,{ready:Promise.resolve(),setAwake(value){awake=value;requestFrame()},
    setRecede(value){recede=value;requestFrame()},setHandoff(value){handoff=value;requestFrame()}})
}
