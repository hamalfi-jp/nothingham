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
    verts, faces, normals, _ = marching_cubes(np.abs(psi), 0.32, spacing=(grid[1]-grid[0],)*3)
    verts += grid[0]
    dirs = unit(verts)
    sign = np.sign(harmonic(*dirs.T))
    verts /= np.max(np.linalg.norm(verts, axis=1))
    # Sample the surface by triangle area once. Grains stay on the same lobe
    # as the camera moves, including across the still-to-film handoff.
    rng = np.random.default_rng(72)
    triangles = verts[faces]
    area = np.linalg.norm(np.cross(triangles[:,1]-triangles[:,0], triangles[:,2]-triangles[:,0]), axis=1)
    grain_faces = faces[rng.choice(len(faces), 115000, p=area/area.sum())]
    u = np.sqrt(rng.random(len(grain_faces)))
    v = rng.random(len(grain_faces))
    weights = np.stack([1-u, u*(1-v), u*v], axis=1)[:,:,None]
    grains = (verts[grain_faces]*weights).sum(axis=1)
    grain_normals = unit((normals[grain_faces]*weights).sum(axis=1))
    grains += grain_normals * rng.exponential(.0065, (len(grains),1))
    tint = rng.uniform(.63,1.18,(len(grains),1))
    return verts, faces, normals, sign, grains, grain_faces[:,0], tint

@njit
def raster(projected, faces, colors, image):
    h, w = image.shape[:2]
    depth = np.full((h,w), -3., np.float32)
    for a,b,c in faces:
        x0,y0,z0 = projected[a]
        x1,y1,z1 = projected[b]
        x2,y2,z2 = projected[c]
        det = (y1-y2)*(x0-x2)+(x2-x1)*(y0-y2)
        if abs(det) < 1e-5:
            continue
        for y in range(max(0,int(np.floor(min(y0,y1,y2)))), min(h,int(np.ceil(max(y0,y1,y2)))+1)):
            for x in range(max(0,int(np.floor(min(x0,x1,x2)))), min(w,int(np.ceil(max(x0,x1,x2)))+1)):
                u = ((y1-y2)*(x-x2)+(x2-x1)*(y-y2))/det
                v = ((y2-y0)*(x-x2)+(x0-x2)*(y-y2))/det
                s = 1-u-v
                if min(u,v,s) < 0:
                    continue
                z = u*z0+v*z1+s*z2
                if z <= depth[y,x]:
                    continue
                depth[y,x] = z
                for k in range(3):
                    image[y,x,k] = u*colors[a,k]+v*colors[b,k]+s*colors[c,k]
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
    verts, faces, normals, sign, grains, grain_vertices, tint = mesh
    # Camera basis in orbital coordinates (physical z remains near vertical).
    azimuth, elevation, roll = .33 + .62*t, .17 + .09*t, -.21 + .1*t
    eye = np.array([np.cos(azimuth)*np.cos(elevation),np.sin(azimuth)*np.cos(elevation),np.sin(elevation)])
    right = unit(np.cross([0,0,1],eye))
    up = np.cross(eye,right)
    rot = np.stack([right*np.cos(roll)+up*np.sin(roll),up*np.cos(roll)-right*np.sin(roll),eye])
    p, n = verts @ rot.T, unit(normals @ rot.T)
    ref = 2*n[:,2,None]*n - np.array([0.,0.,1.])
    rx,ry,rz = ref.T
    softbox = np.exp(-((rx+.42)/.53)**4-((ry-.44)/.31)**4)
    strip = np.exp(-((rx-.24+.24*ry)/.11)**2)*(.50+.50*np.maximum(rz,0))
    blue = np.exp(-((rx-.68)/.38)**2-((ry+.28)/.66)**2)
    # Subtle lathe marks in object space remain attached to the surface in motion.
    brushed = .98+.023*np.cos(235*verts[:,2] + 8*verts[:,0])
    pigment = np.where(sign[:,None]>0, [41,123,133], [194,98,60])
    diffuse = np.clip(n @ unit(np.array([-.5,.74,.6])),0,1)
    colors = pigment*(.29+.70*diffuse[:,None])*brushed[:,None]
    colors += softbox[:,None]*[105,101,92]+strip[:,None]*[82,86,84]+blue[:,None]*[33,64,78]
    colors += (1-n[:,2].clip(0,1))[:,None]**3 * [30,38,42]
    image = back.copy()
    h,w = image.shape[:2]
    size = h*(.394+.035*t)
    projection = size*5/(5-p[:,2])
    screen = np.stack([w*.5+p[:,0]*projection,h*(.50-.014*t)-p[:,1]*projection,p[:,2]],-1)
    depth = raster(screen, faces, np.clip(colors,0,255), image)
    dots = grains @ rot.T
    scale = size*5/(5-dots[:,2])
    dx = np.rint(w*.5+dots[:,0]*scale).astype(int)
    dy = np.rint(h*(.50-.014*t)-dots[:,1]*scale).astype(int)
    visible = dots[:,2] >= depth[dy,dx]-.006
    ink = colors[grain_vertices]*.70 + pigment[grain_vertices]*.46 + [49,51,48]
    image[dy[visible],dx[visible]] = (ink[visible]*tint[visible]).clip(0,255)
    return Image.fromarray(image), Image.fromarray(np.where(depth<-2,22,142+depth*98).astype(np.uint8))

def bake(model):
    mesh = surface(model)
    folder = SCENES / model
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
