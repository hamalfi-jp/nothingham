"""Sample real hydrogenic orbitals and export matching point and surface geometry."""
from pathlib import Path
import struct

import numpy as np
from skimage.measure import marching_cubes

STUDIO = Path(__file__).resolve().parents[1] / "public" / "studio"
SCENES = STUDIO / "scenes"
MODELS = {
    "4f-xyz": (3, lambda x, y, z: np.sqrt(27)*x*y*z),
    "4f-z3": (3, lambda x, y, z: (5*z**3-3*z)/2),
    "3d-z2": (2, lambda x, y, z: (3*z*z-1)/2),
    "3d-xy": (2, lambda x, y, z: 2*x*y),
    "2p-z": (1, lambda x, y, z: z),
}

def unit(v):
    return v / np.maximum(np.linalg.norm(v,axis=-1,keepdims=True),1e-9)

def grain_angle(p, model):
    """Rest-material coordinates, also evaluated on triangles in orbital-material.js."""
    x,y,z=p.T
    axis=np.tile([.15,-.10,.984],(len(p),1))
    if model in ('4f-xyz','3d-xy'):
        axis=unit(np.column_stack([np.sign(x),np.sign(y),np.sign(z) if model=='4f-xyz' else np.full_like(z,.21)]))
    s=3.6*x-2.2*y+1.7*z
    q=2.9*y+2.3*z
    phase=2*np.pi*17*((p*axis).sum(axis=1)+.068*np.sin(s)+.033*np.sin(q))
    if model in ('4f-z3','3d-z2'):
        c=np.abs(unit(p)[:,2])
        belt=c<(np.sqrt(.6) if model=='4f-z3' else 1/np.sqrt(3))
        a=np.arctan2(y[belt],x[belt])
        phase[belt]=32*a+32*z[belt]+2.4*np.sin(2*a+4*z[belt])
    return phase

def density(model, p):
    l,harmonic=MODELS[model]
    r=np.maximum(np.linalg.norm(p,axis=1),1e-8)
    return np.abs(r**l*np.exp(l*(1-r))*harmonic(*(p/r[:,None]).T))

def pack(pos,normal,sign,value):
    v=np.column_stack([pos/1.25,normal,sign,value])
    return np.rint(np.clip(v,-1,1)*32767).astype('<i2')

def bake_geometry(model):
    l,harmonic=MODELS[model]
    grid=np.linspace(-4,4,129,dtype=np.float32)
    x,y,z=np.meshgrid(grid,grid,grid,indexing='ij',sparse=True)
    r=np.maximum(np.sqrt(x*x+y*y+z*z),1e-8)
    psi=r**l*np.exp(l*(1-r))*harmonic(x/r,y/r,z/r)
    folder=SCENES/model
    rng=np.random.default_rng(72)
    layers=[]
    for level,count in [(.32,61000),(.48,10500),(.69,6500)]:
        verts,faces,normals,_=marching_cubes(np.abs(psi),level,spacing=(grid[1]-grid[0],)*3)
        verts+=grid[0]
        if not layers:
            extent=np.linalg.norm(verts,axis=1).max()
        verts/=extent
        if not layers:
            # Baked accessibility to the surrounding light, particularly in the
            # narrow gaps between adjacent lobes. Normals point out of the solid.
            tangent=unit(np.cross(normals,np.where(abs(normals[:,2:3])>.8,[1,0,0],[0,0,1])))
            bitangent=np.cross(normals,tangent)
            blocked=np.zeros(len(verts))
            for direction in (normals,unit(normals+tangent),unit(normals-tangent),
                              unit(normals+bitangent),unit(normals-bitangent)):
                for step in (.085,.20,.35):
                    blocked+=np.clip((density(model,(verts+step*direction)*extent)-level)/.15,0,1)
            accessibility=1-.70*blocked/15
            attributes=pack(verts,normals,np.sign(harmonic(*unit(verts).T)),accessibility)
            assert len(verts)<65536
            indices=np.ascontiguousarray(faces,dtype='<u2')
            (folder/'shell.bin').write_bytes(struct.pack('<II',len(verts),indices.size)+attributes.tobytes()+indices.tobytes())
        triangles=verts[faces]
        area=np.linalg.norm(np.cross(triangles[:,1]-triangles[:,0],triangles[:,2]-triangles[:,0]),axis=1)
        ids=faces[rng.choice(len(faces),count*5,p=area/area.sum())]
        u=np.sqrt(rng.random(len(ids))); v=rng.random(len(ids))
        weights=np.stack([1-u,u*(1-v),u*v],axis=1)[:,:,None]
        pos=(verts[ids]*weights).sum(axis=1)
        normal=unit((normals[ids]*weights).sum(axis=1))
        ridge=((1+np.cos(grain_angle(pos,model)))*.5)**7
        odds=.16+.80*ridge if level==.32 else np.ones(len(ids))
        chosen=np.flatnonzero(rng.random(len(ids))<odds)[:count]
        pos,normal,ridge=pos[chosen],normal[chosen],ridge[chosen]
        amp=rng.uniform(.48,1,len(pos))*(.53+.47*ridge if level==.32 else .47)
        pos+=normal*rng.normal(0,.0018 if level==.32 else .008,(len(pos),1))
        layers.append(pack(pos,normal,np.sign(harmonic(*unit(pos).T)),amp))
    direction=unit(rng.normal(size=(160000,3)))
    direction=direction[rng.random(len(direction))<harmonic(*direction.T)**2]
    radial=rng.gamma(2*l+3,1/(2*l),len(direction))/extent
    halo=(direction*radial[:,None])[radial<1.22][:9500]
    layers.append(pack(halo,unit(halo),np.sign(harmonic(*unit(halo).T)),rng.uniform(.11,.32,len(halo))))
    (folder/'cloud.bin').write_bytes(np.concatenate(layers).tobytes())
    print(model, 'surface vertices',len(attributes),'particles',sum(map(len,layers)),flush=True)
