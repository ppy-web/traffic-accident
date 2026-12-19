/**
 * 只在素材更新时运行。实拍全景在这里曝光、压缩并分离天空与反射，
 * 因而浏览器不必下载 HDR、生成大尺寸立方体或访问任何第三方服务器。
 */
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { FloatType, MathUtils } from 'three';
import { HDRLoader } from 'three/addons/loaders/HDRLoader.js';
import sharp from 'sharp';

const source = file => fileURLToPath(new URL('../../assets-src/daylight/'+file,import.meta.url));
const output = file => fileURLToPath(new URL('../../public/assets/textures/'+file,import.meta.url));
mkdirSync(output(''),{recursive:true});
async function save(image,name,quality,extra={}) {
  const info = await image.webp({quality,effort:5,...extra}).toFile(output(name+'.webp'));
  console.log(name,info.width,info.height,info.size);
}

const content = readFileSync(source('rural_asphalt_road_4k.hdr'));
const {data,width,height} = new HDRLoader().setDataType(FloatType)
  .parse(content.buffer.slice(content.byteOffset,content.byteOffset+content.byteLength));
const sky = Buffer.alloc(3*width*height/2);
const env = Buffer.alloc(3*width*height);
const {lerp,smoothstep} = MathUtils;
const fog = [199,216,225];
const balance = [0.78,1,1.24];
// 下半球只参与反射。上半球在最后几度压入大气雾色，避免原始地平线穿过新地形。
for (let y=0;y<height;y++) {
  const elevation = 0.5-(y+0.5)/height;
  const atmosphere = smoothstep(elevation,0.006,0.058);
  // 天空最下方裁去原场景的树梢和地平线。高仰角保持原采样方向，使太阳与主光源重合。
  const sample = y-height*0.048*(1-smoothstep(elevation,0.117,0.252));
  const first = Math.floor(sample);
  const mix = sample-first;
  for (let x=0;x<width;x++) {
    const i = y*width+x;
    for (let c=0;c<3;c++) {
      const raw = data[4*i+c];
      const average = 0.25*data[4*i]+0.55*data[4*i+1]+0.2*data[4*i+2];
      const lit = lerp(average,raw,smoothstep(elevation,0,0.1)*0.78+0.22)*balance[c];
      const linear = lit*1.62;
      env[3*i+c] = Math.round(255*(linear/(1+linear))**(1/2.2));
      if (elevation<0) continue;
      const p = 4*(first*width+x)+c;
      const light = lerp(data[p],data[p+4*width],mix)*balance[c];
      const value = 255*Math.pow(1-Math.exp(-light*1.92),1/2.2);
      sky[3*i+c] = Math.round(lerp(fog[c],value,atmosphere));
    }
  }
}
await save(sharp(sky,{raw:{width,height:height/2,channels:3}}).resize(3072),'day-sky',93);
await save(sharp(env,{raw:{width,height,channels:3}}).resize(1024),'country-light',91);

const diff = await sharp(source('asphalt_diff.jpg')).greyscale().raw().toBuffer();
const rough = await sharp(source('asphalt_rough.jpg')).greyscale().raw().toBuffer();
for (let i=0;i<diff.length;i++) {
  diff[i] = Math.round(MathUtils.clamp(92+(diff[i]-90)*0.75+(rough[i]-196)*0.07,18,210));
}
await save(sharp(diff,{raw:{width:1024,height:1024,channels:1}}),'asphalt',85);
await save(sharp(source('asphalt_nor_gl.jpg')).resize(768),'asphalt-normal',86);
await save(sharp(source('terrain.jpg')).resize(768).modulate({saturation:0.54}),'embankment',84);
if (existsSync(source('roadside-trees.png'))) {
  await save(sharp(source('roadside-trees.png')),'roadside-trees',88,{alphaQuality:92});
} else if (!existsSync(output('roadside-trees.webp'))) {
  throw Error('Missing roadside-trees.png and the bundled WebP atlas');
}
