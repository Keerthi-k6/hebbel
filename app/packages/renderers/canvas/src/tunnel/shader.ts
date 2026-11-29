/**
 * The warp tunnel as one fragment shader on a full-screen triangle (D-034).
 *
 * Polar 1/r mapping: u is the angle around the walls, depth vw = K / r + travel.
 * The wall is sampled eight times along depth with fixed tent weights, which
 * stretches the streaks radially: longer toward the edge, nothing at the
 * centre. The spread never drops below one pixel footprint, so nothing aliases
 * as depth scrolls. No per-pixel noise. Palette is deep space (D-035).
 */

export const VERTEX_SHADER =
  "attribute vec2 aP;void main(){gl_Position=vec4(aP,0.0,1.0);}";

export const FRAGMENT_SHADER = [
  "#ifdef GL_FRAGMENT_PRECISION_HIGH",
  "precision highp float;",
  "#else",
  "precision mediump float;",
  "#endif",
  "uniform vec2 uRes;uniform vec2 uCenter;",
  "uniform float uTime;uniform float uTravel;uniform float uBuilt;uniform float uStretch;",
  "uniform float uBright;uniform float uContrast;uniform float uK;uniform float uRoll;",
  "uniform float uFlare;uniform float uDead;uniform float uTrav;uniform float uStreaks;",
  "uniform vec3 uTier;uniform float uRouteU[3];uniform float uLayerV[6];uniform float uLayerN;",
  "uniform sampler2D uWall;uniform sampler2D uFace;uniform float uFaceSpan;",
  "float hash(float n){return fract(sin(n)*43758.5453);}",
  // One wall sample: nebula, synapses, neurons, plus the speed streak panels.
  "vec3 wallAt(float u,float vw,float r){",
  "  vec4 t=texture2D(uWall,vec2(u,vw*0.5));",
  "  vec3 nebula=mix(vec3(0.05,0.30,0.30),vec3(0.10,0.42,0.22),0.5+0.5*sin(vw*1.3))*t.g*0.5;",
  "  vec3 synapse=mix(vec3(0.38,0.85,1.0),uTier,0.25)*t.r*0.55;",
  "  vec3 neuron=(vec3(0.55,0.88,1.0)*0.5+uTier*0.6)*t.b;",
  "  float cell=floor(u*uStreaks);",
  "  float h=hash(cell*7.31+1.7);",
  "  float along=vw*0.9+h*13.0;",
  "  float hs=hash(cell*3.17+floor(along)*5.43);",
  "  float lat=abs(fract(u*uStreaks)-0.5);",
  "  float f=fract(along);",
  "  float panel=step(0.62,hs)*smoothstep(0.2,0.08,lat)*smoothstep(0.0,0.1,f)*smoothstep(0.7,0.3,f);",
  "  vec3 streak=mix(uTier,vec3(0.85,1.0,0.95),0.4)*panel*smoothstep(0.05,0.3,r)*step(0.5,uStreaks);",
  "  return nebula+synapse+neuron+streak*0.9;",
  "}",
  "vec3 tunnel(vec2 p){",
  "  float R=min(uRes.x,uRes.y)*0.5;",
  "  float r=max(length(p),0.0015);",
  "  float u=atan(p.y,p.x)/6.2831853+uRoll;",
  "  float vw=uK/r+uTravel;",
  // 14 bold wedges. The soft edge is about one pixel wide at any radius.
  "  float s=sin(u*6.2831853*7.0);",
  "  float edge=max(7.0/(r*R)*1.2,0.012);",
  "  float wedge=clamp(0.5+0.5*s/edge,0.0,1.0);",
  "  float wb=mix(1.0-uContrast,1.0,wedge);",
  "  vec3 space=mix(vec3(0.03,0.10,0.11),vec3(0.04,0.13,0.09),0.5+0.5*sin(u*12.566+vw*0.7))*wedge;",
  "  float foot=uK/(r*r*R);",
  "  float spread=max(1.7*uStretch,1.6*foot);",
  "  vec3 c=vec3(0.0);float ws=0.0;",
  "  for(int i=0;i<8;i++){float fi=float(i)/7.0;float w=1.0-abs(fi-0.5)*1.4;c+=wallAt(u,vw-fi*spread,r)*w;ws+=w;}",
  "  c=(c/ws+space)*(0.06+0.94*wb);",
  // The route ahead of the lit depth sits dark. As the traveller arrives (its size grows to
  // its cap) that darkness is released, so no dark disc is left around the mascot (D-059b 5).
  "  float arrive=smoothstep(0.22,0.34,uTrav);",
  "  c*=mix(mix(0.16,1.0,step(vw,uBuilt)),1.0,arrive);",
  // Route lines and layer nodes: glowing, soft, lit up to the built depth.
  "  float best=1e3;float lv=-9.0;",
  "  for(int L=0;L<6;L++){if(float(L)>=uLayerN)break;float d=abs(vw-uLayerV[L]);if(d<best){best=d;lv=uLayerV[L];}}",
  "  float dv=(vw-lv)/(0.045+uStretch*0.4);",
  "  float lines=0.0;float nodes=0.0;",
  "  for(int k=0;k<3;k++){",
  "    float du=fract(u-uRouteU[k]+0.5)-0.5;",
  "    lines+=smoothstep(0.009,0.0,abs(du));",
  "    float x=du*32.0;nodes+=exp(-(x*x+dv*dv)*2.0);}",
  "  lines*=step(vw,uBuilt);nodes*=step(lv,uBuilt+0.001);",
  "  vec3 col=c*uBright+uTier*(lines*0.3+nodes*1.2)*min(uBright,1.0);",
  // A dead end plugs the far tunnel with darkness.
  "  col*=1.0-uDead*0.85*smoothstep(1.5,4.0,uK/r);",
  // Depth: the far tunnel melts into a glow, then a hot vanishing point that swells with speed.
  "  col=mix(uTier*0.22*uBright,col,smoothstep(0.02,0.34,r));",
  "  float sp=clamp(uStretch,0.0,1.2);",
  "  float live=1.0-uDead*0.8;",
  "  col+=live*(uTier*uBright*(0.45+0.35*sp)*exp(-r*6.0)",
  "    +vec3(0.85,1.0,0.92)*(0.35+0.25*sp+0.5*uFlare)*uBright*exp(-r*16.0)",
  "    +vec3(1.0,1.0,0.96)*(1.0+0.6*uFlare)*exp(-r*48.0))*(1.0+0.04*sin(uTime*3.0));",
  // The traveller at dead centre: the mascot's face from a 9 by 9 texture, growing as it is approached.
  "  float span=uTrav*uFaceSpan;",
  "  vec2 fuv=vec2(0.5+0.5*p.x/span,0.5-0.5*p.y/span);",
  "  float inside=step(0.0,fuv.x)*step(fuv.x,1.0)*step(0.0,fuv.y)*step(fuv.y,1.0);",
  "  vec4 face=texture2D(uFace,clamp(fuv,0.0,1.0));",
  "  float body=face.a*inside;",
  "  vec3 mascot=face.rgb;",
  "  float halo=exp(-length(p)/(uTrav*1.4+0.01));",
  "  col+=vec3(0.24,1.0,0.48)*halo*0.25*live;",
  "  col=mix(col,mascot,body);",
  "  return col;",
  "}",
  "void main(){",
  "  vec2 p=(gl_FragCoord.xy-uCenter)/(min(uRes.x,uRes.y)*0.5);",
  "  gl_FragColor=vec4(tunnel(p),1.0);",
  "}",
].join("\n");

export const UNIFORM_NAMES = [
  "uRes",
  "uCenter",
  "uTime",
  "uTravel",
  "uBuilt",
  "uStretch",
  "uBright",
  "uContrast",
  "uK",
  "uRoll",
  "uFlare",
  "uDead",
  "uTrav",
  "uStreaks",
  "uTier",
  "uRouteU",
  "uLayerV",
  "uLayerN",
  "uWall",
  "uFace",
  "uFaceSpan",
] as const;
