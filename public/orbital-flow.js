// Distances and displacement vectors use the same normalized coordinates as cloud.bin.
const coneF = Math.sqrt(3/5), coneD = 1/Math.sqrt(3)
const coneDistance = (rho, z, cosine) => Math.abs(rho*cosine - Math.abs(z)*Math.sqrt(1-cosine*cosine))

export function buildFlow(points, model) {
  const sector = model === '4f-xyz' || model === '3d-xy'
  const octants = model === '4f-xyz'
  const fields = new Float32Array(points.length/8 * 7)
  for (let i=0; i<points.length; i+=8) {
    const x=points[i]/32767, y=points[i+1]/32767, z=points[i+2]/32767
    const nx=points[i+3]/32767, ny=points[i+4]/32767, nz=points[i+5]/32767
    const rho=Math.hypot(x,y), r=Math.hypot(rho,z)
    let group, clearance, tx, ty, tz
    if (sector) {
      group=(x<0?1:0)+(y<0?2:0)+(octants && z<0?4:0)
      clearance=Math.min(Math.abs(x),Math.abs(y),octants ? Math.abs(z) : Infinity)
      const u=octants ? 1/Math.sqrt(3) : Math.SQRT1_2
      const ax=x<0?-u:u, ay=y<0?-u:u, az=octants ? (z<0?-u:u) : 0
      // A vortex about this lobe's diagonal, with a gentle lean at its tip.
      tx=ay*z-az*y-.15*ay*r
      ty=az*x-ax*z+.15*ax*r
      tz=ax*y-ay*x
    } else {
      const c=r ? z/r : 0
      if (model==='4f-z3') {
        group=c < -coneF ? 0 : c<0 ? 1 : c<coneF ? 2 : 3
        clearance=Math.min(Math.abs(z),coneDistance(rho,z,coneF))
      } else if (model==='3d-z2') {
        group=c < -coneD ? 0 : c<coneD ? 1 : 2
        clearance=coneDistance(rho,z,coneD)
      } else {
        group=z<0?0:1
        clearance=Math.abs(z)
      }
      // Roll along a belt's circumference or wind around a polar cap.
      tx=-y+.13*z
      ty=x
      tz=0
    }
    // Carry particles along the local shell, with a shorter return path across
    // its grain. Close to a node both axes of the ellipse narrow continuously.
    const dot=nx*tx+ny*ty+nz*tz
    tx-=dot*nx; ty-=dot*ny; tz-=dot*nz
    const speed=.56*clearance/(clearance+.70*Math.hypot(tx,ty,tz)+1e-8)
    tx*=speed; ty*=speed; tz*=speed
    const bx=.57*(ny*tz-nz*ty), by=.57*(nz*tx-nx*tz), bz=.57*(nx*ty-ny*tx)
    // A wave travels through the shell thickness and curls around the lobe.
    // Cartesian coordinates keep the current continuous at polar tips and seams.
    const phase=6.0*r+3.7*z+2.3*(x*Math.cos(group*2.4)+y*Math.sin(group*2.4))
    const c=Math.cos(phase), s=Math.sin(phase), k=i/8*7
    fields[k]=tx*c+bx*s; fields[k+1]=ty*c+by*s; fields[k+2]=tz*c+bz*s
    fields[k+3]=bx*c-tx*s; fields[k+4]=by*c-ty*s; fields[k+5]=bz*c-tz*s
    fields[k+6]=group
  }
  return {fields, axial:!sector}
}

export function advanceFlow(state, seconds, axial) {
  const t=Math.min(1,seconds/2)
  const onset=t*t*(3-2*t)
  for (let group=0;group<8;group++) {
    const offset=group*2.39996, k=4*group
    const beat=seconds*(.37+.085*Math.sin(offset))+offset
      +.19*(Math.sin(.16*seconds+offset)-Math.sin(offset))
    state[k]=onset*Math.cos(beat)
    state[k+1]=onset*Math.sin(beat)
    state[k+2]=1+onset*.024*Math.sin(seconds*.29+offset)
    // Continuous counterflow lets neighboring belts pass one another.
    state[k+3]=axial ? seconds*(group%2 ? -.077 : .065) : 0
  }
}
