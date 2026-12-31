/**
 * 用车身反射线投影近处的树带、护栏和灯具。12.5、10 和 40 米的共同周期为 200 米。
 * paintWeather 分别为黄昏、夜间、极光与允许动态流光的雨量。
 */
export const paintReflections = /* glsl */ `
  vec3 eyeToPanel = -normalize(vViewPosition);
  vec3 reflection = inverseTransformDirection(reflect(eyeToPanel,normal),viewMatrix);
  float grazing = 1.-clamp(dot(-eyeToPanel,normal),0.,1.);
  float gloss = (.31+grazing*.43)*(1.-.65*amount)*(1.-.91*dust);
  if (studio) {
    // 展台只有静态软箱的轮廓，避免战绩卡出现悬空树影和道路灯具。
    float softbox = 1.-smoothstep(.035,.19,abs(reflection.y-.54));
    outgoingLight += vec3(.22,.26,.32)*softbox*gloss;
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
