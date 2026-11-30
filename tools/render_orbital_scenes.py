"""Bake hydrogenic density isosurfaces for the depth/particle scene renderer.

Run with Python, NumPy, scikit-image, numba, Pillow and imageio-ffmpeg.
The baked assets ship with the site. No Python is required for a web build.
"""
from pathlib import Path
import json
import subprocess

import imageio_ffmpeg
import numpy as np
from numba import njit
from PIL import Image
from skimage.measure import marching_cubes

STUDIO = Path(__file__).resolve().parents[1] / "public" / "studio"
SCENES = STUDIO / "scenes"
MODELS = {
    "4f-xyz": (3, lambda x, y, z: np.sqrt(27) * x*y*z),
    "4f-z3": (3, lambda x, y, z: (5*z**3 - 3*z)/2),
    "3d-z2": (2, lambda x, y, z: (3*z*z - 1)/2),
    "3d-xy": (2, lambda x, y, z: 2*x*y),
    "2p-z": (1, lambda x, y, z: z),
}

def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)

def surface(model):
    l, harmonic = MODELS[model]
    grid = np.linspace(-4, 4, 129, dtype=np.float32)
    x, y, z = np.meshgrid(grid, grid, grid, indexing="ij", sparse=True)
    r = np.maximum(np.sqrt(x*x+y*y+z*z), 1e-8)
    # r is in units of the radial amplitude maximum, l*n*a0 (n = l+1).
    psi = r**l * np.exp(l*(1-r)) * harmonic(x/r, y/r, z/r)
    rng = np.random.default_rng(72)
    layers = []
    outer_radius = None
    # Three density levels give the lobe a translucent interior. On the
    # outer level, fine broken contours suggest the finish of brushed metal.
    for level, count in [(0.32, 61000), (0.48, 10500), (0.69, 6500)]:
        verts, faces, normals, _ = marching_cubes(np.abs(psi), level, spacing=(grid[1]-grid[0],)*3)
        verts += grid[0]
        if outer_radius is None:
            outer_radius = np.max(np.linalg.norm(verts,axis=1))
        verts /= outer_radius
        tris = verts[faces]
        area = np.linalg.norm(np.cross(tris[:,1]-tris[:,0],tris[:,2]-tris[:,0]),axis=1)
        ids = faces[rng.choice(len(faces),count*4,p=area/area.sum())]
        u = np.sqrt(rng.random(len(ids)))
        v = rng.random(len(ids))
        weights = np.stack([1-u,u*(1-v),u*v],axis=1)[:,:,None]
        pos = (verts[ids]*weights).sum(axis=1)
        normal = unit((normals[ids]*weights).sum(axis=1))
        az = np.arctan2(pos[:,1],pos[:,0])
        wave = 35*pos[:,2] + 1.15*np.sin(2*az + 3*pos[:,2]) + .45*np.sin(az-4*pos[:,2])
        band = np.exp(-((wave-np.rint(wave))/.135)**2)
        odds = .17+.73*band if level == .32 else np.ones(len(ids))
        chosen = np.flatnonzero(rng.random(len(ids))<odds)[:count]
        pos,normal,band=pos[chosen],normal[chosen],band[chosen]
        amp = rng.uniform(.45,1.,len(pos))*(.50+.48*band if level==.32 else .43)
        pos += normal*rng.normal(0,.002 if level==.32 else .009,(len(pos),1))
        layers.append((pos,normal,amp))
    # A sparse halo is sampled from the volume probability, rather than
    # distributing noise over the final image. Limit only the display extent.
    direction=unit(rng.normal(size=(110000,3)))
    magnitude=harmonic(*direction.T)
    direction=direction[rng.random(len(direction)) < magnitude**2]
    radial=rng.gamma(2*l+3,1/(2*l),len(direction))/outer_radius
    halo=direction[radial<1.22]*radial[radial<1.22,None]
    halo=halo[:9500]
    layers.append((halo,unit(halo),rng.uniform(.10,.33,len(halo))))
    pos,normal,amp=(np.concatenate(part) for part in zip(*layers))
    phase=np.sign(harmonic(*unit(pos).T))
    return pos, normal, phase, amp

@njit
def paint(xy, radius, colors, opacity, order, image):
    h,w=image.shape[:2]
    depth=np.full((h,w),-3.,np.float32)
    for i in order:
        x,y,z=xy[i]
        r=radius[i]
        for row in range(max(0,int(np.floor(y-r))),min(h,int(np.ceil(y+r))+1)):
            for col in range(max(0,int(np.floor(x-r))),min(w,int(np.ceil(x+r))+1)):
                d=((col+.5-x)**2+(row+.5-y)**2)/r**2
                if d>=1:
                    continue
                alpha=opacity[i]*(1-d)**1.2
                image[row,col] += alpha*(colors[i]-image[row,col])
                if alpha>.065:
                    depth[row,col]=z
    return depth

def background(w,h):
    y,x = np.mgrid[-1:1:complex(h),-1:1:complex(w)].astype(np.float32)
    skylight = np.exp(-1.9*((x+.23)**2+(y+.17)**2))
    warmth = np.exp(-3*((x-.73)**2+(y-.64)**2))
    noise = np.random.default_rng(18).normal(0,.58,(h,w))
    return np.stack([8+16*skylight+15*warmth+noise,
                     13+21*skylight+4*warmth+noise,
                     16+23*skylight+2*warmth+noise],-1).astype(np.uint8)

def render(mesh, back, t):
    pos,normals,phase,amp=mesh
    # Fixed world-up: orbit about physical z with no camera roll.
    az,elev=.56+.64*t,.25+.09*t
    ca,sa,ce,se=np.cos(az),np.sin(az),np.cos(elev),np.sin(elev)
    basis=np.array([[-sa,ca,0],[-ca*se,-sa*se,ce],[ca*ce,sa*ce,se]])
    p,n=pos@basis.T,normals@basis.T
    facing=n[:,2].clip(-1,1)
    rim=(1-np.abs(facing))**1.9
    light=np.clip(n@np.array([-.48,.67,.56]),0,1)
    base=np.where(phase[:,None]>0,[54,156,160],[193,108,68])
    colors=base*(.62+.42*light[:,None])+np.array([93,99,90])*rim[:,None]+np.array([52,47,32])*light[:,None]**4
    reflected=2*facing[:,None]*n
    ribbon=np.exp(-((reflected[:,0]+.32+.30*reflected[:,1])/.23)**2-((reflected[:,1]-.43)/.69)**2)
    colors+=ribbon[:,None]*[105,99,80]
    colors=np.clip(colors,0,255)
    opacity=np.clip(amp*(.47+.60*rim+.35*light+.28*ribbon)*(.79+.21*facing),0,1)
    h,w=back.shape[:2]
    scale=h*(.40+.034*t)
    persp=5/(5-p[:,2])
    xy=np.stack([w*.5+p[:,0]*scale*persp,h*(.5-.014*t)-p[:,1]*scale*persp,p[:,2]],axis=1)
    radius=np.maximum(.72,h/720*(1.1+.66*amp)*persp)
    image=back.astype(np.float32)
    depth=paint(xy,radius,colors,opacity,np.argsort(p[:,2]),image)
    return Image.fromarray(image.astype(np.uint8)),Image.fromarray(np.where(depth<-2,22,np.clip(142+depth*98,23,255)).astype(np.uint8))

def bake(model):
    mesh = surface(model)
    folder = SCENES / model
    folder.mkdir(parents=True,exist_ok=True)
    pos,normal,phase,amp=mesh
    # Eight little-endian int16s per point: XYZ, normal, phase, opacity.
    packed=np.column_stack([pos/1.25, normal, phase, amp])
    (folder/'cloud.bin').write_bytes(np.rint(packed.clip(-1,1)*32767).astype('<i2').tobytes())
    for name,t in [('hero',0),('about',1)]:
        dest = folder/name
        dest.mkdir(exist_ok=True,parents=True)
        photo,depth = render(mesh,background(1920,1080),t)
        photo.save(dest/'photo.webp',quality=94)
        photo.resize((1440,810),Image.Resampling.LANCZOS).save(dest/'color.webp',quality=92)
        depth.resize((960,540),Image.Resampling.BILINEAR).save(dest/'depth.webp',lossless=True)
        if name == 'about':
            # Transparent stipple layer for reduced motion and devices without WebGL.
            rng = np.random.default_rng(3)
            rgb = np.asarray(photo)
            visible = np.asarray(depth)>30
            alpha = (visible & (rng.random(visible.shape)<.29)).astype(np.uint8)*255
            dots = np.dstack([(rgb*.49).astype(np.uint8),alpha])
            Image.fromarray(dots).save(dest/'points.webp',quality=86)
        preset = json.loads((SCENES/name/'preset.json').read_text())
        if name == 'about':
            preset['look']['brightness'] = .64
        (dest/'preset.json').write_text(json.dumps(preset,indent=2)+'\n',encoding='utf8')
        if model == '4f-xyz' and t == 0:
            photo.resize((1200,675)).crop((0,22,1200,652)).save(STUDIO/'og-en.jpg',quality=92)
    w,h = 960,540
    back = background(w,h)
    encoder = imageio_ffmpeg.get_ffmpeg_exe()
    encode = ['-c:v','libx264','-crf','18','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart']
    forward = folder/'hero-about.mp4'
    with subprocess.Popen([encoder,'-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{w}x{h}','-r','24','-i','-',*encode,str(forward)],stdin=subprocess.PIPE) as proc:
        for t in np.linspace(0,1,48):
            frame,_ = render(mesh,back,t*t*(3-2*t))
            proc.stdin.write(frame.tobytes())
        proc.stdin.close()
        if proc.wait():
            raise RuntimeError('Transition encoding failed')
    subprocess.run([encoder,'-loglevel','error','-y','-i',str(forward),'-vf','reverse',*encode,str(folder/'about-hero.mp4')],check=True)
    print(model,flush=True)

if __name__ == '__main__':
    for model in MODELS:
        bake(model)
