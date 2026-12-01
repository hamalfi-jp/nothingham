const views = {
  '4f-xyz': [.34,.36,0],
  '4f-z3': [.56,.24,1],
  '3d-z2': [.53,.30,2],
  '3d-xy': [.38,.38,3],
  '2p-z': [.55,.24,4],
}

export function orbitalView(model, travel=0) {
  const [azimuth,elevation,kind]=views[model]
  return {angle:azimuth+.60*travel,elevation:elevation+.085*travel,kind}
}

export const vertex = `
attribute vec3 position, normal, currentA, currentB;
attribute vec2 material;
attribute float region;
uniform vec4 flow[8];
uniform vec3 right, up, eye;
uniform vec2 scale, center;
uniform float pixelScale, dpr;
uniform bool isSurface;
varying vec3 rest, viewPosition, viewNormal;
varying vec2 spinCS, finish;

void main() {
  vec4 f=flow[int(region)];
  rest=position*1.25;
  vec3 local=(position+f.x*currentA+f.y*currentB)*f.z;
  spinCS=vec2(cos(f.w),sin(f.w));
  mat2 spin=mat2(spinCS.x,spinCS.y,-spinCS.y,spinCS.x);
  vec3 p=vec3(spin*local.xy,local.z)*1.25;
  viewPosition=vec3(dot(p,right),dot(p,up),dot(p,eye));
  float perspective=5./(5.-viewPosition.z);
  gl_Position=vec4(viewPosition.xy*perspective*scale+center,
                   -.69*viewPosition.z-(isSurface?0.:.003),1.);
  vec3 from=position/max(length(position),.00001), to=local/max(length(local),.00001);
  vec3 turn=cross(from,to);
  vec3 n=normal+cross(turn,normal)+cross(turn,cross(turn,normal))/(1.+dot(from,to));
  n.xy=spin*n.xy;
  viewNormal=vec3(dot(n,right),dot(n,up),dot(n,eye));
  finish=material;
  gl_PointSize=max(1.40*dpr,2.*pixelScale*(.90+.85*material.y)*perspective);
}`

export const fragment = `
#ifdef GL_OES_standard_derivatives
#extension GL_OES_standard_derivatives : enable
#endif
precision highp float;
uniform int kind;
uniform bool isSurface, depthMap, pointStudy, traceStudy;
uniform float clock, motion, travel, brushAmount;
uniform sampler2D brushMask;
uniform vec2 inverseResolution;
uniform vec3 right, up, eye;
uniform vec3 positive, negative, positiveGlaze, negativeGlaze;
varying vec3 rest, viewPosition, viewNormal;
varying vec2 spinCS, finish;

// The caps are engraved across the lobe axis. Belts have continuous helical
// grooves around the torus; the integer winding closes the azimuthal seam.
void engraving(out float phase,out vec3 gradient) {
  float c=abs(rest.z)/max(length(rest),.0001);
  if((kind==1 && c<.774597)||(kind==2 && c<.577350)){
    float a=atan(rest.y,rest.x), q=2.*a+4.*rest.z;
    phase=32.*a+32.*rest.z+2.4*sin(q);
    gradient=vec3((32.+4.8*cos(q))*vec2(-rest.y,rest.x)/max(dot(rest.xy,rest.xy),.002),
                  32.+9.6*cos(q));
  } else {
    vec3 axis=vec3(.15,-.10,.984);
    if(kind==0) axis=normalize(sign(rest));
    if(kind==3) axis=normalize(vec3(sign(rest.xy),.21));
    vec3 a=vec3(3.6,-2.2,1.7), b=vec3(0.,2.9,2.3);
    float s=dot(rest,a), q=dot(rest,b);
    phase=106.81415*(dot(rest,axis)+.068*sin(s)+.033*sin(q));
    gradient=106.81415*(axis+.068*cos(s)*a+.033*cos(q)*b);
  }
  // The relief travels slowly along the lines; its phase remains continuous
  // while the underlying shell deforms with the same current as the grains.
  float start=3.2*rest.z+1.7*rest.x;
  phase+=motion*.64*(sin(.31*clock+start)-sin(start));
}

float card(vec2 uv, vec2 halfSize, float softness) {
  float corner=.70*min(halfSize.x,halfSize.y);
  vec2 d=abs(uv)-halfSize+corner;
  float distanceToCard=length(max(d,0.))+min(max(d.x,d.y),0.)-corner;
  return 1.-smoothstep(-softness,softness,distanceToCard);
}

vec3 satin(vec3 n, float accessibility, float crest, vec3 pigment, float contact) {
  vec3 v=normalize(vec3(-viewPosition.xy,5.-viewPosition.z));
  vec3 reflected=reflect(-v,n);
  float facing=clamp(dot(n,v),0.,1.);
  float oxide=.5+.5*sin(2.9*rest.z-2.3*rest.y+1.4*sin(2.7*rest.x));
  vec3 base=pigment*(.68+.19*oxide)+vec3(.024,.026,.029);
  float diffuse=max(0.,dot(n,vec3(-.46,.73,.50)));
  float sky=.5+.5*n.y;
  // Broad ivory softbox, a narrow copper kicker and cool edge fill.
  // The dark space between them leaves a legible reflection on curved metal.
  vec2 r=reflected.xy;
  float front=smoothstep(-.22,.36,reflected.z);
  float window=card(vec2(r.x+.32+.30*r.y,r.y-.55),vec2(.40,.22),.18)*front;
  float slit=card(vec2(r.x-.29+.27*r.y,r.y-.12),vec2(.070,.50),.095)*front;
  float cool=exp(-7.*dot(r-vec2(-.83,-.13),r-vec2(-.83,-.13)));
  float rim=pow(1.-facing,3.);
  vec3 body=base*(.22+.46*diffuse+.24*sky+.07*crest);
  vec3 metal=body + window*vec3(.48,.47,.44) + slit*vec3(.36,.35,.34)
                 + cool*vec3(.056,.084,.10)+rim*vec3(.092,.110,.11);
  metal+=contact*(.12+slit*.34+rim*.18)*mix(pigment,vec3(.96,.94,.89),.40);
  return metal*accessibility*mix(.76,1.,smoothstep(.14,.65,length(rest)));
}

void main() {
  // R is the lingering rubbed finish, G the short contact glint. BA stores
  // signed screen-space velocity, in the same axes as viewNormal.xy.
  vec4 stroke=vec4(0.,0.,.5,.5);
  if(brushAmount>0.) stroke=texture2D(brushMask,gl_FragCoord.xy*inverseResolution);
  if(traceStudy) stroke=vec4(1.,.70,.5,.5);
  float amount=traceStudy?1.:brushAmount;
  float wear=stroke.r*amount, contact=stroke.g*amount;
  vec2 path=(stroke.ba*2.-1.)*contact;
  vec3 ink=finish.x>0.?positive:negative;
  vec3 glaze=finish.x>0.?positiveGlaze:negativeGlaze;
  vec3 pigment=mix(ink,glaze,min(1.,.95*wear+.32*contact));
  float field=-.87*viewPosition.x+.19*viewPosition.z+.11*rest.x
               +.105*sin(4.2*rest.z-1.8*rest.y)+.079*mix(sin(2.8*rest.y),sin(.19*clock+2.8*rest.y),motion);
  // The film brings the skin back together before About's own particle wipe.
  float coating=smoothstep(-.43,.47,field+.045+.38*travel-.40*wear);
  if(pointStudy) coating=0.;
  vec3 n=normalize(viewNormal);
  float alpha=1.;
  vec3 color;
  if(isSurface){
    float phase; vec3 grad;
    engraving(phase,grad);
    grad.xy=mat2(spinCS.x,spinCS.y,-spinCS.y,spinCS.x)*grad.xy;
    vec3 tangent=vec3(dot(grad,right),dot(grad,up),dot(grad,eye));
    tangent-=n*dot(tangent,n);
    tangent/=max(length(grad),.001);
    // With the grain the reflection runs along a ridge. Across it the ridge
    // catches the light on its opposite face. The silhouette stays in place.
    float across=dot(path,tangent.xy);
    phase+=2.4*across+.82*wear;
    float wave=cos(phase);
    float ridge=.5+.5*wave;
    float cut=ridge-mix(1.20,-.23,coating);
    float feather=.045;
    #ifdef GL_OES_standard_derivatives
      feather=clamp(.7*fwidth(cut),.025,.24);
    #endif
    alpha=smoothstep(-feather,feather,cut);
    if(alpha<.018) discard;
    float relief=(.215*sin(phase)+.042*sin(2.*phase))*(.88+.12*sin(4.5*rest.z+2.*rest.y));
    n=normalize(n+tangent*(relief+.21*across)+vec3(.22*path,0.));
    color=satin(n,finish.y,ridge,pigment,contact);
    color+=wear*(.06+.14*ridge)*glaze;
    if(dot(viewNormal,vec3(0.,0.,1.))<0.) color*=.54;
  } else {
    vec2 q=2.*gl_PointCoord-1.;
    float d=dot(q,q);
    if(d>=1.) discard;
    float edge=pow(max(0.,1.-abs(n.z)),1.7);
    float light=max(0.,dot(n,vec3(-.43,.72,.54)));
    vec3 base=.91*pigment+vec3(.045);
    color=base*(.67+.39*light)+vec3(.27,.29,.29)*edge+vec3(.18,.18,.17)*pow(light,5.);
    color+=glaze*(.35*wear+.31*contact*(.70+.30*dot(n.xy,path)));
    if(pointStudy) color=vec3(.76,.77,.72)*(.60+.40*edge+.25*light);
    alpha=finish.y*(.55+.66*edge+.41*light)*pow(1.-d,1.18)
          *mix(1.14,.14,smoothstep(.26,.88,coating))*mix(.68,1.,smoothstep(.12,.42,finish.y));
  }
  if(depthMap){
    if(alpha<(isSurface?.24:.10)) discard;
    gl_FragColor=vec4(vec3(clamp((142.+98.*viewPosition.z)/255.,.09,1.)),1.);
    return;
  }
  gl_FragColor=vec4(color,min(alpha,1.));
}`
