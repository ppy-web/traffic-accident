/**
 * 用车身反射线投影近处的树带、护栏和灯具。12.5、10 和 40 米的共同周期为 200 米。
 * paintWeather 分别为黄昏、夜间、极光与允许动态流光的雨量。
 */
export const paintReflections = /* glsl */ `
  vec3 eyeToPanel = -normalize(vViewPosition);
  vec3 reflection = inverseTransformDirection(reflect(eyeToPanel,normal),viewMatrix);
  float grazing = 1.-clamp(dot(-eyeToPanel,normal),0.,1.);
  float gloss = (.24+.38*grazing+.33*pow(grazing,5.))*(1.-.48*amount)*(1.-finishLoss);
  #ifdef USE_CLEARCOAT
    gloss *= mix(.45,1.,material.clearcoat)*(1.-.55*material.clearcoatRoughness);
  #endif
  if (studio) {
    // 玻璃和清漆的镜面层投影到天幕和两侧灯槽。用车位坐标使开门和举升时光带仍留在原位。
    vec3 localPanel = (cameraPosition-(vec4(vViewPosition,0.)*viewMatrix).xyz)*bodyScale.z;
    vec2 topHit = abs(localPanel.xz+reflection.xz*(4.98-localPanel.y)/max(.001,reflection.y));
    vec2 edge = 1.-smoothstep(vec2(6.45,7.05),vec2(6.88,7.36),topHit);
    float pane = edge.x*edge.y*smoothstep(.09,.38,reflection.y);
    float rail = 1.-smoothstep(.025,.16,abs(topHit.x-4.75));
    float joint = 1.-smoothstep(.01,.09,abs(topHit.y-3.62));
    vec2 sides = (vec2(8.36)-sign(reflection.xz)*localPanel.xz)/max(vec2(.001),abs(reflection.xz));
    float distWall = min(sides.x,sides.y);
    vec3 wallHit = localPanel+reflection*distWall;
    float alongWall = min(abs(wallHit.x),abs(wallHit.z));
    float column = 1.-smoothstep(.03,.26,abs(alongWall-4.25));
    float wallBand = column*smoothstep(.68,1.27,wallHit.y)*(1.-smoothstep(3.94,4.47,wallHit.y));
    // 墙顶线灯和工具柜下沿的暖光，按车库实际安装高度投影到腰线和轮拱。
    float strip = (1.-smoothstep(.025,.21,abs(wallHit.y-4.48)))*(1.-smoothstep(3.7,4.,alongWall));
    float task = (1.-smoothstep(.03,.19,abs(wallHit.y-2.18)))*
      (1.-smoothstep(1.62,2.,abs(wallHit.z-sign(wallHit.x)*1.68)));
    vec3 skyTint = mix(vec3(.76,.89,1.),vec3(1.,.80,.58),paintWeather.x);
    skyTint = mix(skyTint,vec3(.24,.88,1.),paintWeather.y);
    vec3 accentTint = mix(vec3(1.,.86,.67),vec3(1.,.64,.36),paintWeather.x);
    accentTint = mix(accentTint,vec3(.96,.42,.86),paintWeather.y);
    float skyScale = mix(1.,.74,paintWeather.x)*mix(1.,.38,paintWeather.y);
    float stripScale = mix(1.,1.12,paintWeather.x)*mix(1.,1.48,paintWeather.y);
    vec3 fixtures = skyTint*(.22*pane*(1.-.78*rail-.13*joint)*skyScale+(.56*wallBand+.64*strip)*stripScale);
    fixtures += accentTint*(.28*task+.36*paintWeather.y*wallBand);
    // 地坪比深色墙面亮。反射线越过墙脚时在曲面上留下明暗分界。
    float floorGlow = (1.-smoothstep(-.55,.24,wallHit.y))*smoothstep(-.78,-.12,reflection.y);
    vec3 floorTint = mix(vec3(.068,.089,.112),vec3(.112,.079,.055),paintWeather.x);
    floorTint = mix(floorTint,vec3(.036,.078,.118),paintWeather.y);
    fixtures += floorTint*floorGlow;
    outgoingLight += fixtures*gloss;
  } else {
    vec3 panel = cameraPosition - (vec4(vViewPosition,0.)*viewMatrix).xyz;
    panel.z -= originZ;
    vec3 coat = outgoingLight;
    if (cover<1.) {
      float across = max(.018,abs(reflection.x));
      float side = sign(reflection.x);
      float treeDist = (21.5-side*panel.x)/across;
      vec2 trees = panel.zy+reflection.zy*treeDist;
      vec2 coord = vec2(fract((trees.x+6.25)/12.5),clamp(trees.y/10.,0.,1.));
      vec4 canopy = texture2D(treeStrip,vec2(.053+.464*coord.x,.505+.48*coord.y),1.45);
      float verge = canopy.a*smoothstep(.03,.25,across)*
        smoothstep(-1.,1.,trees.y)*(1.-smoothstep(8.9,10.,trees.y));
      float railDist = (side<0. ? panel.x-1.2 : 15.45-panel.x)/across;
      float height = panel.y+railDist*reflection.y;
      float rail = smoothstep(.09,.41,across)*(1.-smoothstep(.14,.26,abs(height-.64)));
      vec3 tint = mix(vec3(1.),vec3(1.38,.69,.33),paintWeather.x);
      tint = mix(tint,vec3(.17,.29,.52),paintWeather.y);
      tint = mix(tint,vec3(.18,.54,.46),paintWeather.z);
      coat = mix(coat,coat*.37+canopy.rgb*tint*.18,verge*gloss);
      float skyEdge = 1.-smoothstep(.015,.16,abs(reflection.y-.19));
      coat += tint*(.14*rail+.036*skyEdge)*gloss;
      if (paintWeather.w>0.) {
        vec2 post = panel.xz + reflection.xz*(8.3-panel.y)/max(.001,reflection.y);
        float along = abs(mod(post.y+35.,40.)-20.);
        float lamp = (1.-smoothstep(.18,1.8,abs(abs(post.x)-2.85))) *
          (1.-smoothstep(.28,3.3,along))*smoothstep(.12,.36,reflection.y);
        coat += vec3(.45,.81,1.15)*lamp*gloss*paintWeather.w;
      }
    }
    if (cover>0.) {
      vec2 ceiling = panel.xz+reflection.xz*(6.536-panel.y)/max(.001,reflection.y);
      float fixture = 1.-smoothstep(.15,.81,abs(abs(abs(ceiling.x)-8.4)-4.7));
      float strip = 1.-smoothstep(1.2,2.,abs(mod(ceiling.y,10.)-5.));
      float light = fixture*strip*smoothstep(.18,.58,reflection.y);
      vec3 tunnelPaint = outgoingLight*vec3(.88,.85,.82)+vec3(.94,.8,.61)*light*gloss;
      coat = mix(coat,tunnelPaint,cover);
    }
    outgoingLight = coat;
  }
`;
