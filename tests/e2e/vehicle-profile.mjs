import { strict as assert } from 'node:assert';
import { mkdir, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const out = 'output/qa/vehicle-profile';
await mkdir(out,{recursive:true});
const server = await createServer({
  server:{host:'127.0.0.1',port:5286,strictPort:false,hmr:false},
  plugins:[{name:'isolated-vehicle',configureServer(dev) {
    dev.middlewares.use('/vehicle-qa',(_request,response)=>{
      response.setHeader('Content-Type','text/html');
      response.end('<!doctype html><link rel="icon" href="data:,"><style>body{margin:0}</style>');
    });
  }}],
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch({channel:process.env.BROWSER || 'chrome'});
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  const errors = [];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{ if(m.type()==='error') errors.push(m.location().url+' '+m.text()); });
  await page.goto(server.resolvedUrls.local[0]+'vehicle-qa');
  const device = await page.evaluate(async()=>{
    // The helper module uses Vite's normal dependency resolver and local Draco.
    const { createProfile } = await import('/tests/support/vehicle-profile.js');
    const profile = await createProfile();
    window.sampleCar = profile.sample;
    return {gpu:profile.gpu,timerAvailable:profile.timerAvailable};
  });
  const results = [];
  for (const car of ['sedan-v1','su7','v800','heavy-truck','macaron']) {
    for (const view of ['chase','close']) for (const detail of ['standard','light']) {
      const row = await page.evaluate(args=>window.sampleCar(...args),[car,view,detail]);
      assert(row.triangles>0 && row.draws>0);
      await page.screenshot({path:out+'/'+[car,view,detail].join('-')+'.jpg',quality:89});
      results.push({car,view,detail,...row});
    }
  }
  console.table(results);
  await writeFile(out+'/results.json',JSON.stringify({device,results,errors},null,2)+'\n');
  assert.deepEqual(errors,[]);
} finally {
  await browser?.close();
  await server.close();
}
