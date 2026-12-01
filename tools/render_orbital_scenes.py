"""Bake the posters, depth, still particles and films using the site's actual shaders.

Requires Chrome/Chromium, websocket-client, numpy, scikit-image, Pillow and
imageio-ffmpeg. Set CHROME_BIN to select the browser. Run without arguments to
rebuild all five orbitals, or pass --views-only after editing a material.
"""
import argparse
import base64
import io
import json
import os
from contextlib import contextmanager
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import shutil
import subprocess
import tempfile
import threading
import time
import urllib.request

import imageio_ffmpeg
import numpy as np
from PIL import Image
from websocket import create_connection

from orbital_geometry import MODELS, SCENES, STUDIO, bake_geometry


class AssetHandler(SimpleHTTPRequestHandler):
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, '.js': 'text/javascript'}
    def log_message(self, *args):
        pass


class Capture:
    def __init__(self, socket, origin):
        self.socket, self.origin, self.sequence = socket, origin, 0

    def call(self, method, **params):
        self.sequence += 1
        self.socket.send(json.dumps(dict(id=self.sequence, method=method, params=params)))
        while True:
            reply = json.loads(self.socket.recv())
            if reply.get('id') == self.sequence:
                if 'error' in reply:
                    raise RuntimeError(reply['error'])
                return reply['result']

    def evaluate(self, expression):
        result = self.call('Runtime.evaluate', expression=expression, awaitPromise=True, returnByValue=True)
        if 'exceptionDetails' in result:
            raise RuntimeError(result['exceptionDetails'])
        return result['result'].get('value')

    def load(self, model):
        self.call('Page.navigate', url=self.origin+'/404.html?capture='+model)
        for _ in range(200):
            if self.evaluate('location.search==='+json.dumps('?capture='+model)+' && document.readyState==="complete"'):
                break
            time.sleep(.05)
        else:
            raise RuntimeError('Capture page did not load')
        self.evaluate('''(async()=>{
          const {createOrbitalRenderer}=await import('/orbital-cloud.js');
          const {orbitalView}=await import('/orbital-material.js');
          const model=new URLSearchParams(location.search).get('capture');
          const stage=document.createElement('div');document.body.replaceChildren(stage);
          stage.dataset.lidar='/studio/scenes/'+model+'/hero/preset.json';
          const renderer=await createOrbitalRenderer(stage);
          window.capture=(width,height,travel,pass)=>{
            stage.style.cssText='width:'+width+'px;height:'+height+'px';
            const view=orbitalView(model,travel);
            renderer.draw(performance.now(),0,view.angle,view.elevation,{travel,pass});
            return renderer.canvas.toDataURL('image/png').split(',')[1];
          }
        })()''')

    def frame(self, size, travel, render_pass='color'):
        data = self.evaluate('capture(%d,%d,%.9f,%s)' % (*size, travel, json.dumps(render_pass)))
        return Image.open(io.BytesIO(base64.b64decode(data))).convert('RGBA')


@contextmanager
def browser():
    executable = os.environ.get('CHROME_BIN') or shutil.which('chromium') or shutil.which('google-chrome')
    if not executable:
        executable = r'C:\Program Files\Google\Chrome\Application\chrome.exe'
    with ThreadingHTTPServer(('127.0.0.1',0),partial(AssetHandler,directory=str(STUDIO.parent))) as server:
        threading.Thread(target=server.serve_forever,daemon=True).start()
        origin = 'http://127.0.0.1:'+str(server.server_port)
        with tempfile.TemporaryDirectory(prefix='orbital-bake-') as profile:
            process=subprocess.Popen([executable,'--headless=new','--user-data-dir='+profile,
                '--no-first-run','--disable-background-networking','--disable-extensions',
                '--remote-debugging-port=0','--force-device-scale-factor=1','--enable-unsafe-swiftshader',
                '--use-angle=swiftshader','about:blank'],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
            socket=None
            try:
                portfile=Path(profile)/'DevToolsActivePort'
                for _ in range(200):
                    if portfile.is_file(): break
                    if process.poll() is not None: raise RuntimeError('Chrome exited before capture')
                    time.sleep(.1)
                port=portfile.read_text().splitlines()[0]
                with urllib.request.urlopen('http://127.0.0.1:'+port+'/json/list') as tabs:
                    page=next(t for t in json.load(tabs) if t['type']=='page')
                socket=create_connection(page['webSocketDebuggerUrl'],timeout=90,suppress_origin=True)
                yield Capture(socket,origin)
            finally:
                if socket is not None:
                    try: socket.send(json.dumps({'id':999999,'method':'Browser.close'}))
                    finally: socket.close(timeout=1)
                try: process.wait(timeout=8)
                except subprocess.TimeoutExpired:
                    process.terminate()
                    process.wait()
                server.shutdown()


def backdrop():
    y,x=np.mgrid[-1:1:720j,-1:1:1280j].astype(np.float32)
    sky=np.exp(-1.9*((x+.23)**2+(y+.17)**2))
    copper=np.exp(-3*((x-.73)**2+(y-.64)**2))
    shadow=np.exp(-((x/.34)**2+((y-.80)/.065)**2))
    noise=np.random.default_rng(18).normal(0,.55,sky.shape)
    rgb=np.stack([8+17*sky+14*copper,13+22*sky+4*copper,16+23*sky+copper],axis=2)
    path=STUDIO/'orbital-backdrop.webp'
    Image.fromarray(np.uint8(np.clip(rgb+(noise-3.0*shadow)[:,:,None],0,255))).save(path,quality=92)
    return Image.open(path).convert('RGB')


def composite(frame, background):
    result=background.copy()
    result.paste(frame,mask=frame.getchannel('A'))
    return result


def bake_views(capture, model, background):
    capture.load(model)
    folder=SCENES/model
    size=(1920,1080)
    paper=background.resize(size,Image.Resampling.BILINEAR)
    for name,travel in [('hero',0),('about',1)]:
        target=folder/name
        photo=composite(capture.frame(size,travel),paper)
        photo.save(target/'photo.webp',quality=94,method=5)
        photo.resize((1440,810),Image.Resampling.LANCZOS).save(target/'color.webp',quality=92)
        if name=='hero':
            trace_size=(1280,720)
            trace=capture.frame(trace_size,travel,'trace')
            composite(trace,background).save(target/'trace.webp',quality=93,method=5)
        depth=capture.frame(size,travel,'depth')
        gray=Image.new('L',size,22)
        gray.paste(depth.getchannel('R'),mask=depth.getchannel('A'))
        gray.resize((960,540),Image.Resampling.BILINEAR).save(target/'depth.webp',lossless=True)
        if name=='about':
            capture.frame(size,travel,'points').save(target/'points.webp',quality=88)
        if name=='hero' and model=='4f-xyz':
            photo.resize((1200,675),Image.Resampling.LANCZOS).crop((0,22,1200,652)).save(STUDIO/'og-en.jpg',quality=93)
    print(model,'posters and depth ready',flush=True)
    size=(1280,720)
    paper=background.resize(size,Image.Resampling.BILINEAR)
    ffmpeg=imageio_ffmpeg.get_ffmpeg_exe()
    encode=['-c:v','libx264','-threads','3','-crf','17','-preset','fast','-pix_fmt','yuv420p','-movflags','+faststart']
    # Both directions use the very same raw frames and easing, with no second encode.
    with tempfile.TemporaryDirectory(dir=folder) as temp:
        forward,back=[Path(temp)/name for name in ['hero-about.mp4','about-hero.mp4']]
        command=[ffmpeg,'-loglevel','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s','1280x720',
                 '-r','30','-i','pipe:0','-filter_complex','[0:v]split[forward][tmp];[tmp]reverse[back]',
                 '-map','[forward]',*encode,str(forward),'-map','[back]',*encode,str(back)]
        with subprocess.Popen(command,stdin=subprocess.PIPE) as proc:
            for t in np.linspace(0,1,60):
                frame=capture.frame(size,t*t*(3-2*t))
                proc.stdin.write(composite(frame,paper).tobytes())
            proc.stdin.close()
            if proc.wait(): raise RuntimeError('Transition encoding failed')
        for movie in [forward,back]:
            target=folder/movie.name
            try:
                movie.replace(target)
            except PermissionError:
                # A Windows preview server may hold a read handle that denies
                # renaming the file, even though writing its contents is allowed.
                shutil.copyfile(movie,target)
    print(model,'both films ready',flush=True)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--views-only',action='store_true')
    parser.add_argument('--model',choices=MODELS,action='append')
    args=parser.parse_args()
    background=backdrop()
    with browser() as capture:
        for model in args.model or MODELS:
            if not args.views_only: bake_geometry(model)
            bake_views(capture,model,background)
