/**
 * PMREM 提供天空和间接光，车漆与玻璃再按反射方向投影近处的路缘、树带和洞内灯带。
 * 使用沿路的世界坐标，以 50 m 为共同周期修正浮动原点偏移。无需每帧额外渲染六个立方体面。
 */
export const paintReflections = /* glsl */ `
  vec3 eyeToPanel = -normalize(vViewPosition);
  vec3 reflection = inverseTransformDirection(reflect(eyeToPanel,normal),viewMatrix);
  vec3 panel = cameraPosition - (vec4(vViewPosition,0.)*viewMatrix).xyz;
  panel.z -= originZ;
  float grazing = 1.-clamp(dot(-eyeToPanel,normal),0.,1.);
  float gloss = (.31+grazing*.43)*(1.-.65*amount);

  // 道路两侧的反光物。随观察角变化，窗玻璃和曲面的反射强度自然不同。
  float across = max(.018,abs(reflection.x));
  float side = sign(reflection.x);
  float treeDist = (21.5-side*panel.x)/across;
  vec2 trees = panel.zy + reflection.zy*treeDist;
  vec2 coord = vec2(fract((trees.x+6.25)/12.5),clamp(trees.y/10.,0.,1.));
  vec4 canopy = texture2D(treeStrip,vec2(.053+.464*coord.x,.505+.48*coord.y),1.45);
  float verge = canopy.a*smoothstep(.03,.25,across)*
    smoothstep(-1.,1.,trees.y)*(1.-smoothstep(8.9,10.,trees.y));
  float railDist = (side<0. ? panel.x-1.2 : 15.45-panel.x)/across;
  float height = panel.y+railDist*reflection.y;
  float guard = 1.-smoothstep(.14,.26,abs(height-.64));
  float rail = smoothstep(.09,.41,across)*guard;
  vec3 coat = mix(outgoingLight,outgoingLight*.37+canopy.rgb*.18,verge*gloss);
  coat += vec3(.14,.146,.15)*rail*gloss;

  // 反射光斑使用洞内灯具实际间隔与安装高度。
  vec2 ceiling = panel.xz+reflection.xz*(6.54-panel.y)/max(.001,reflection.y);
  float fixture = 1.-smoothstep(.15,.81,abs(abs(ceiling.x-8.4)-4.7));
  float strip = 1.-smoothstep(1.2,2.,abs(mod(ceiling.y+5.,10.)-5.));
  float light = fixture*strip*smoothstep(.18,.58,reflection.y);
  vec3 tunnelPaint = outgoingLight*vec3(.78,.76,.7)+vec3(.94,.8,.61)*light*gloss;
  outgoingLight = mix(coat,tunnelPaint,cover);
`;
