import { orbitalImageFrame } from './orbital-view.js'

const turnRate=2*Math.PI/180
const ease=t=>t*t*(3-2*t)

// The hero keeps its WebGL canvas all the way to the About camera. The native
// About scene only takes over once the pose, image scale and material agree.
export function orbitalJourney(stage,renderer,readSeconds,saveSeconds) {
  const reduced=matchMedia('(prefers-reduced-motion: reduce)')
  const coarse=matchMedia('(pointer: coarse)')
  const canvas=renderer.canvas
  let active=false

  function unstack() {
    stage.classList.remove('is-orbital-overlay')
    stage.style.removeProperty('opacity')
  }
  function claim() {
    active=true
    canvas.classList.add('is-visible','is-traveling')
    canvas.style.setProperty('--orbital-opacity','1')
    canvas.style.removeProperty('filter')
  }
  async function crossfade(from,to) {
    stage.style.opacity=String(from)
    stage.classList.add('is-orbital-overlay')
    if(!reduced.matches && stage.animate){
      const fade=stage.animate([{opacity:from},{opacity:to}],{duration:240,easing:'ease-in-out'})
      await fade.finished.catch(()=>{})
    }
    stage.style.opacity=String(to)
  }
  function travel(forward,view) {
    const start=readSeconds(),home=renderer.view,about=renderer.aboutView
    const firstYaw=home.angle-start*turnRate
    const difference=about.angle-firstYaw
    // Pick the nearest equivalent angle once, even if a lobe passes ±π
    // during the journey. Changing branches halfway would spin it backwards.
    const arc=Math.atan2(Math.sin(difference),Math.cos(difference))
    const destination=firstYaw+arc
    const duration=1650+Math.abs(arc)*400
    const interval=1000/(coarse.matches?30:60)
    let elapsed=0,previous=performance.now(),lastDraw=-Infinity
    return new Promise(resolve=>{
      function frame(now) {
        elapsed+=Math.min(100,Math.max(0,now-previous))
        previous=now
        const t=reduced.matches || !canvas.isConnected?1:Math.min(elapsed/duration,1)
        const p=ease(t),toward=forward?p:1-p
        // Integrate the same orbital clock. Its speed starts at one on exit
        // and ends at one on return, without rewinding the individual lobes.
        const acceleration=t*t*t*(1-.5*t)
        const seconds=start+duration/1000*(forward?t-acceleration:acceleration)
        if(t===1 || now-lastDraw>=interval-.75){
          const yaw=home.angle-seconds*turnRate
          const camera=orbitalImageFrame(stage.clientWidth,stage.clientHeight,toward,view?.())
          if(canvas.isConnected) renderer.draw(now,seconds,yaw+(destination-yaw)*toward,
            home.elevation+(about.elevation-home.elevation)*toward,
            {handoff:toward,travel:toward,frame:camera})
          lastDraw=now
        }
        if(t<1) requestAnimationFrame(frame)
        else {saveSeconds(seconds);resolve()}
      }
      frame(previous)
    })
  }
  return {
    get active(){return active},
    available(fromHero=false){
      return !active && canvas.isConnected && !reduced.matches && (!fromHero || canvas.classList.contains('is-visible'))
    },
    async depart({view,prepare,titleOut,arrive,enter,sleep}) {
      claim()
      try {
        await Promise.all([travel(true,view),prepare(),titleOut()])
        stage.classList.add('is-orbital-overlay')
        arrive()
        const reading=enter()
        await crossfade(1,0)
        sleep()
        unstack()
        await reading
      } finally {
        unstack()
        active=false
      }
    },
    async returnHome({view,leave,wake,arrive,titleIn}) {
      claim()
      try {
        await leave()
        stage.style.opacity='0'
        stage.classList.add('is-orbital-overlay')
        wake()
        const moving=travel(false,view)
        await crossfade(0,1)
        arrive()
        unstack()
        await Promise.all([moving,titleIn()])
      } finally {
        unstack()
        active=false
      }
    },
  }
}
