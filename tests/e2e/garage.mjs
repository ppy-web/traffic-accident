import { strict as assert } from 'node:assert';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';
import { verifyGarageAssets } from '../support/garage-assets.mjs';

// 只注入终局条件，过场、计分、车损展示、选车和重新开局走正常流程。
const fixture = {
  name: 'garage-test', enforce: 'pre',
  transform(code, id) {
    if (!id.replaceAll('\\','/').endsWith('/src/main.ts')) return;
    return code.replace('viewer.start();', `
      window.finishGarageRun = reason => {
        const sim = session.current;
        if (reason === 'exit') sim.distanceMeters = 10000;
        else sim.damageModel.damage.front = 85;
        sim.endDrive(reason);
      };
      const showroom = mirrorComponent.showroom;
      window.frogPoint = () => {
        const actor = showroom.mechanic.actor;
        const rect = (showroom.preview ? showroom.stage : showroom.slot).getBoundingClientRect();
        const p = actor.localToWorld(actor.position.clone().set(0,1.15,.2)).project(showroom.camera);
        return [rect.left+rect.width*(1+p.x)/2, rect.top+rect.height*(1-p.y)/2];
      };
      window.garageView = () => ({
        ready:showroom.ready,
        hits:showroom.mechanic?.poke?.starts.length ?? 0,
        transition:showroom.motion?.leaving ? 'out' : showroom.motion ? 'in' : null,
        car:carView.spec.id, paint:carView.paint, accent:carView.accentPaint,
        damage:carView.bodyDamage.wear.x,
        dirt:carView.bodyDamage.grime.value,
        mechanic:mirrorComponent.showroom.mechanic?.visible,
        clip:mirrorComponent.showroom.mechanic?.action?.getClip().name,
        seated:mirrorComponent.showroom.model?.getObjectByName('MilkFrogDriverRig')?.visible,
        displayed:mirrorComponent.showroom.model?.visible,
        angle:mirrorComponent.showroom.angle,
        elevation:mirrorComponent.showroom.elevation,
        eye:mirrorComponent.showroom.camera.position.toArray(),
        rotation:mirrorComponent.showroom.model?.quaternion.toArray(),
        position:mirrorComponent.showroom.model?.position.toArray(),
        zoom:mirrorComponent.showroom.zoom,
        wing:mirrorComponent.showroom.model?.getObjectByName('Spoiler')?.rotation.x,
        wingId:showroom.model?.getObjectByName('Spoiler')?.uuid,
        wingTip:showroom.model?.getObjectByName('Spoiler')?.position.toArray(),
        rearLink:showroom.model?.getObjectByName('AeroRear')?.position.y,
        inside:carView.activeCockpit?.root.visible,
        wheel:carView.activeCockpit?.wheel.name,
        visibleCabs:[...carView.cockpits.values()].filter(c => c.root.visible).length,
        mirrorFeed:carView.activeCockpit?.mirrors.material === carView.mirrorFeed,
        cabPaint:carView.activeCockpit?.paint.color.getHexString(),
        outside:carView.body?.root.visible,
        shared:carView.glbWrapper.visible,
        detail:carView.activeDetail,
        loaded:!uiStore.snapshot.vehicleLoad,
        cached:[...vehicleManager.cachedVehicles],
        pending:vehicleManager.inFlightBody.size + vehicleManager.inFlightCockpit.size,
        mirrors:mirrors.channels.map(c => [c.target.width,c.target.height]),
        wheels:carView.body?.wheels?.map?.(wheel => wheel.position.toArray()),
        tail:carView.body?.tail?.emissiveIntensity,
        stage:carView.body?.wing?.stage,
        hasCab:carView.hasCockpit(garageModel(carView.spec.id)),
        borrowed:!!showroom.blend.texture,
        memory:viewer ? { ...viewer.renderer.info.memory, programs:viewer.renderer.info.programs?.length ?? 0 } : null,
        tandem:mirrorComponent.showroom.model?.getObjectByName('Wheel_TL')?.position.z,
      });
      window.setGarageQuality = tier => {
        // 只替换自适应采样的判定，保留正式切档时的资源、镜子、阴影与距离更新。
        quality.observe = () => false;
        quality.currentTier = tier;
        quality.applyToViewer(viewer);
      };
      viewer.start();`);
  },
};
const server = await createServer({
  plugins:[fixture], cacheDir:'node_modules/.vite-bay',
  server:{host:'127.0.0.1',port:5296,strictPort:false,hmr:false},
});
let browser;
try {
  await mkdir('output/qa',{recursive:true});
  await server.listen();
  browser = await chromium.launch({channel:process.env.BROWSER || 'chrome'});
  if (process.argv.includes('--assets')) {
    await verifyGarageAssets(browser, server.resolvedUrls.local[0]);
  } else await verifyGarageFlow();
} finally {
  await browser?.close();
  await server.close();
}

async function verifyGarageFlow() {
  const page = await browser.newPage({viewport:{width:1366,height:768},hasTouch:true});
  const errors = [];
  const bootModelRequests = [];
  let recordingBoot = true;
  page.on('request', req => {
    if (recordingBoot && /\/assets\/models\/player-/.test(req.url())) bootModelRequests.push(req.url());
  });
  page.on('pageerror',e => { errors.push(e.message); console.log(e.message); });
  page.on('console',m => { if(m.type()==='error') errors.push(m.text().slice(0,500)); });
  page.setDefaultTimeout(90000);
  const click = selector => page.locator(selector).click();
  const frame = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const shot = async name => {
    await page.waitForTimeout(750);
    await page.screenshot({path:'output/qa/garage-'+name+'.jpg',quality:91});
    console.log(name);
  };
  const view = () => page.evaluate(() => window.garageView());
  const snap = () => page.evaluate(() => window.__M0_DEBUG__.getSnapshot());
  await page.goto(server.resolvedUrls.local[0]+'?seed=7',{waitUntil:'commit'});
  await page.locator('#btn-start').waitFor();
  recordingBoot = false;
  // G2.2 验收：轿车启动时不得请求其他车型的专用模型
  assert.ok(bootModelRequests.some(u => u.includes('player-sedan-mobile')), 'expected light model on touch device');
  assert.ok(!bootModelRequests.some(u => /player-(su7|v800|howo)/.test(u)), 'unexpected non-sedan model requested on boot: ' + bootModelRequests.join(', '));
  await shot('home');
  await click('#btn-garage');
  const waitIdle = () => page.waitForFunction(() => window.garageView().ready);
  await waitIdle();
  const point = () => page.evaluate(() => window.frogPoint());
  const [px,py] = await point();
  await page.mouse.move(px,py);
  await page.mouse.down();
  await page.mouse.move(px+60,py+2,{steps:4});
  await page.mouse.up();
  assert.equal((await view()).hits,0);
  await click('#garage-reset');
  await frame();
  await page.touchscreen.tap(...await point());
  await frame();
  assert.equal((await view()).hits,1);
  await page.keyboard.press('p');
  await click('#garage-poke');
  await frame();
  assert.equal((await view()).hits,3);
  assert.equal((await view()).clip,'Laugh');
  await shot('laugh');
  await page.waitForFunction(() => window.garageView().clip === 'Idle');
  const models = page.locator('#garage-cars button');
  assert.equal(await models.count(),4);
  assert.equal(await page.locator('[data-car="police"],[data-vehicle="police"]').count(),0);
  for (const button of await models.all()) {
    await button.click();
    await frame();
    const v = await view();
    assert.equal(v.car,await button.getAttribute('data-car'));
    assert.ok(v.displayed);
    assert.equal(v.mechanic,true);
    assert.equal(v.seated,false);
    assert.equal((await snap()).vehicle,'sedan-v1');
    assert.equal(await page.isVisible('[data-paint="police"]'),v.car === 'sedan-v1');
  }
  await click('[data-car="sedan-v1"]');
  await click('[data-paint="police"]');
  await click('#garage-special');
  await frame();
  assert.equal((await view()).car,'police');
  assert.equal((await snap()).garage.vehicle,'sedan-v1');
  assert.match(await page.innerText('#garage-speed'),/260/);
  await shot('livery');
  await click('#garage-back');
  await frame();
  assert.equal((await view()).car,'sedan-v1');
  await click('#btn-garage');
  await click('[data-paint="police"]');
  await click('#garage-apply');
  await click('[data-vehicle="su7"]');
  await click('[data-vehicle="sedan-v1"]');
  assert.equal((await snap()).vehicle,'police');
  assert.equal(await page.innerText('[data-vehicle="sedan-v1"] > span:first-of-type'),'轩逸经典 · 警用');
  await page.reload({waitUntil:'commit'});
  await page.locator('#btn-start').waitFor();
  assert.equal((await snap()).vehicle,'police');
  await click('#btn-garage');
  await page.locator('[data-paint=police][aria-pressed=true]').waitFor();
  await click('[data-paint="pearl"]');
  await frame();
  assert.equal((await view()).car,'sedan-v1');
  assert.ok(await page.isHidden('#garage-special'));
  assert.match(await page.innerText('#garage-speed'),/180/);
  await click('#garage-apply');
  await click('#btn-garage');
  await click('[data-car="su7"]');
  await page.waitForFunction(() => window.garageView().car === 'su7' && window.garageView().detail !== 'fallback');
  await shot('su7');
  const swatches = page.locator('#garage-paint button:not([hidden])');
  assert.equal(await swatches.count(), 16);
  assert.equal(await swatches.first().getAttribute('aria-label'), '卡布里蓝');
  assert.ok(await page.isHidden('[data-paint="ruby"]'));
  for (const button of await swatches.all()) {
    await button.click();
    await frame();
    const title = await button.getAttribute('aria-label');
    const hex = await button.evaluate(el => el.style.getPropertyValue('--paint'));
    const v = await view();
    assert.equal(await page.innerText('#garage-paint-name'), '车漆 · ' + title);
    assert.equal(await button.getAttribute('aria-pressed'), 'true');
    assert.equal(v.paint, title === '卡布里蓝' ? '' : hex);
    if (v.paint) assert.equal(v.cabPaint, hex.slice(1));
  }
  await click('[data-paint="original"]');
  await frame();
  const initial = await view();
  assert.ok(Math.abs(initial.elevation - 3.2*Math.PI/180) < 1e-5, '车库初始仰角为 3.2°');
  const drag = async (selector,dx,dy) => {
    const box = await page.locator(selector).boundingBox();
    const x = box.x + box.width/2, y = box.y + box.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+dx,y+dy,{steps:6});
    await page.mouse.up();
    await frame();
  };
  await drag('#garage-stage',185,45);
  const orbit = await view();
  assert.deepEqual(orbit.rotation,initial.rotation);
  assert.deepEqual(orbit.position,initial.position);
  assert.notEqual(orbit.eye[0],initial.eye[0]);
  assert.ok(orbit.eye[1] > initial.eye[1]);
  await shot('orbit');
  await click('#garage-reset');
  await page.focus('#garage-stage');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowUp');
  assert.ok((await view()).angle < initial.angle && (await view()).zoom > 1);
  await click('#garage-reset');
  assert.equal((await view()).zoom, 1);
  await click('[data-paint="su7_lavender_purple"]');
  await frame();
  assert.equal((await view()).clip,'Spray');
  const lavender = await page.locator('[data-paint="su7_lavender_purple"]').evaluate(el => el.style.getPropertyValue('--paint'));
  assert.match(lavender, /^#[0-9a-f]{6}$/);
  assert.equal(await page.innerText('#garage-paint-name'), '车漆 · 薰衣草紫');
  const stowed = await view();
  assert.ok(Math.abs(stowed.wing) < 1e-5);
  await click('#garage-special');
  await click('#garage-lamps');
  await page.waitForFunction(() => Math.abs(window.garageView().wing + 25*Math.PI/180) < 1e-5);
  const deployed = await view();
  assert.equal(deployed.wingId,stowed.wingId);
  assert.ok(deployed.wingTip[1] > stowed.wingTip[1] && deployed.wingTip[2] > stowed.wingTip[2]);
  assert.ok(deployed.rearLink > stowed.rearLink);
  assert.equal(deployed.paint,lavender);
  await shot('paint');
  await click('#garage-special');
  await page.waitForFunction(() => Math.abs(window.garageView().wing) < 1e-5);
  const closed = await view();
  assert.deepEqual(closed.wingTip,stowed.wingTip);
  assert.equal(closed.rearLink,stowed.rearLink);
  await click('#garage-apply');
  await page.reload({waitUntil:'commit'});
  await page.locator('#btn-start').waitFor();
  await frame();
  assert.equal((await snap()).vehicle,'su7');
  assert.equal((await view()).paint,lavender);
  await click('#btn-garage');
  await page.locator('[data-paint="su7_lavender_purple"][aria-pressed=true]').waitFor();
  await click('[data-paint="original"]');
  await click('#garage-back');
  await frame();
  assert.equal((await view()).paint,lavender);
  await click('#btn-start');
  await page.locator('#btn-pause').waitFor();
  const checkCockpit = async (wheel, color) => {
    await click('#btn-view');
    await page.waitForFunction(() => window.garageView().inside);
    const cabin = await view();
    assert.equal(cabin.wheel,wheel);
    assert.equal(cabin.cabPaint,color);
    assert.equal(cabin.mirrorFeed,true);
    assert.equal(cabin.shared,false);
    assert.equal(cabin.outside,false);
    assert.equal(cabin.visibleCabs,1);
    await shot(cabin.car+'-cockpit');
    await click('#btn-view');
    await page.waitForFunction(() => window.garageView().outside);
    assert.equal((await view()).visibleCabs,0);
  };
  await checkCockpit('SU7Wheel',lavender.slice(1));
  await frame();
  await page.evaluate(() => window.finishGarageRun('exit'));
  await page.locator('#btn-result-garage').waitFor();
  await shot('exit');
  const result = (await snap()).result;
  assert.equal(result.reason,'exit');
  await click('#btn-result-garage');
  await click('[data-car="sedan-v1"]');
  await click('[data-paint="jade"]');
  await page.setViewportSize({width:390,height:844});
  await shot('portrait');
  assert.ok(await page.evaluate(() => ['garage-stage','garage-drive','garage-apply','garage-paint','garage-lamps',
    'garage-index'].every(id => {
    const b = document.getElementById(id).getBoundingClientRect();
    return b.left >= 0 && b.right <= innerWidth && b.bottom <= innerHeight && b.top >= 0;
  })));
  await page.setViewportSize({width:844,height:390});
  await shot('landscape');
  await click('#garage-drive');
  await page.waitForFunction(() => window.garageView().transition === 'out');
  assert.equal((await snap()).home,true);
  assert.equal((await view()).clip,'Board');
  await page.waitForFunction(() => window.garageView().position?.[2] < -.15);
  assert.equal((await view()).seated,true);
  assert.equal((await view()).mechanic,false);
  await page.locator('#btn-pause').waitFor();
  await frame();
  assert.equal((await snap()).vehicle,'sedan-v1');
  assert.equal((await view()).paint,'#068c7d');
  await page.evaluate(() => window.finishGarageRun('severe'));
  await page.locator('#btn-result-garage').waitFor();
  await page.waitForFunction(() => window.garageView().transition === 'in');
  await waitIdle();
  await shot('wreck-wide');
  await page.setViewportSize({width:390,height:844});
  await shot('wreck-phone');
  await page.setViewportSize({width:1366,height:768});
  await shot('wreck');
  const wreck = (await snap()).result;
  assert.equal(wreck.reason,'severe');
  await page.mouse.click(...await point());
  await frame();
  assert.equal((await view()).clip,'Laugh');
  const before = await view();
  assert.deepEqual(await page.locator('#showroom').boundingBox(),{x:0,y:0,width:1366,height:768});
  assert.ok(await page.isHidden('#pin-front'));
  await click('#btn-result-details');
  await frame();
  assert.ok(await page.isVisible('#pin-front'));
  await drag('#showroom',280,0);
  const after = await view();
  assert.deepEqual(after.rotation,before.rotation);
  assert.notEqual(after.eye[2],before.eye[2]);
  assert.ok(await page.isHidden('#pin-front'));
  assert.ok((await view()).damage > 0);
  await page.keyboard.press('Escape');
  assert.ok(await page.isHidden('#result-details'));
  assert.deepEqual((await snap()).result,wreck);
  await click('#btn-result-garage');
  await frame();
  const damaged = await view();
  assert.ok(damaged.damage > 0 && damaged.dirt > .2);
  await click('#garage-repair');
  await frame();
  assert.equal((await view()).clip,'Wrench');
  await shot('repair');
  await page.waitForFunction(() => window.garageView().clip === 'Idle');
  assert.equal((await view()).damage,0);
  assert.equal((await view()).dirt,damaged.dirt);
  await click('#garage-wash');
  await frame();
  assert.equal((await view()).clip,'Wash');
  await shot('wash');
  await page.waitForFunction(() => window.garageView().clip === 'Idle');
  assert.equal((await view()).dirt,0);
  assert.deepEqual((await snap()).result,wreck);
  await click('[data-car="heavy-truck"]');
  await page.waitForFunction(() => window.garageView().car === 'heavy-truck' && window.garageView().detail !== 'fallback');
  await frame();
  assert.equal((await view()).damage,0);
  assert.equal((await view()).tandem,3.25);
  await shot('howo');
  await page.keyboard.press('Escape');
  await frame();
  assert.deepEqual((await snap()).result,wreck);
  assert.ok((await view()).damage > 0);
  assert.equal((await view()).car,'sedan-v1');
  const download = page.waitForEvent('download');
  await click('#btn-poster');
  await download;
  await click('#btn-result-home');
  await click('#btn-daily');
  assert.ok(await page.isDisabled('#btn-garage'));
  await click('#btn-daily');
  assert.equal((await snap()).vehicle,'sedan-v1');
  await click('#btn-garage');
  await click('[data-car="v800"]');
  await frame();
  assert.equal(await page.locator('#garage-paint button:not([hidden])').count(), 6);
  assert.ok(await page.isHidden('[data-paint="pearl"]'));
  assert.ok(await page.isHidden('[data-paint="police"]'));
  const v800Checks = [
    ['original', '', '', '曜日金棕（原厂）'],
    ['v800_dawn', '#c5a670', '#171a20', '破晓金黑'],
    ['v800_silver_red', '#5e1524', '#d8dfe8', '瑞雪银红'],
    ['v800_ink_white', '#353b45', '#e6ebf0', '凌云墨白'],
    ['v800_azure', '#79a8b0', '#e8efec', '云水天青'],
    ['v800_starry_black', '#161a21', '#161a21', '星耀黑'],
  ];
  for (const [key, body, accent, label] of v800Checks) {
    await click(`[data-paint="${key}"]`);
    await frame();
    const v = await view();
    assert.equal(v.car, 'v800');
    assert.equal(v.paint, body, key);
    assert.equal(v.accent, accent, key);
    assert.match(await page.innerText('#garage-paint-name'), new RegExp(label.replace(/[()（）]/g, '\\$&')));
    await shot('v800-' + key);
  }
  await click('[data-paint="v800_silver_red"]');
  await click('#garage-lamps');
  await drag('#garage-stage', -240, 20);
  await shot('v800-rear-koi');
  await click('#garage-reset');
  await click('[data-paint="v800_azure"]');
  await click('#garage-apply');
  await page.reload({waitUntil:'commit'});
  await page.locator('#btn-start').waitFor();
  await frame();
  assert.equal((await snap()).vehicle, 'v800');
  assert.equal((await view()).paint, '#79a8b0');
  assert.equal((await view()).accent, '#e8efec');
  await click('#btn-lang');
  await click('#btn-garage');
  await click('[data-car="sedan-v1"]');
  await click('[data-paint="police"]');
  for (const [width,height] of [[320,568],[568,320],[768,1024],[1024,768]]) {
    await page.setViewportSize({width,height});
    await frame();
    const issues = await page.evaluate(() => {
      const selectors = ['#garage-stage','#garage-drive','#garage-apply','#garage-index','#garage-lamps',
        '#garage-special','#garage-paint','[data-paint="police"]','#garage-back','#garage-cars [aria-pressed=true]',
        '#garage-repair','#garage-wash','#garage-wear','#garage-dirt','#garage-poke'];
      return selectors.filter(sel => {
        const element = document.querySelector(sel);
        // 车库窄屏布局将页码位置让给检查按钮。
        if (sel==='#garage-index' && innerWidth<=540) return getComputedStyle(element).display!=='none';
        const b = element.getBoundingClientRect();
        return b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight+1 || b.top < -1 || b.height < 1;
      });
    });
    assert.deepEqual(issues,[],width+'×'+height+' '+issues);
  }
  for (const [car, selected, count] of [['su7','su7_lavender_purple',17], ['v800','v800_azure',6]]) {
    await click(`[data-car="${car}"]`);
    await page.locator(`[data-paint="${selected}"][aria-pressed=true]`).waitFor();
    if (car === 'su7') assert.equal(await page.innerText('#garage-paint-name'), 'Paint · Lavender Purple');
    for (const [width,height] of [[320,568],[568,320],[844,390],[1024,768]]) {
      await page.setViewportSize({width,height});
      await frame();
      assert.equal(await swatches.count(), count);
      const issues = await swatches.evaluateAll(buttons => buttons.filter(el => {
        const b = el.getBoundingClientRect();
        return b.left < -1 || b.right > innerWidth + 1 || b.bottom > innerHeight + 1 || b.top < -1 ||
          b.height < 24 || Math.abs(b.width - b.height) > 1 ||
          !el.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2));
      }).map(el => el.getAttribute('data-paint')));
      assert.deepEqual(issues,[], car + ' ' + width + '×' + height + ' ' + issues);
    }
  }
  await page.setViewportSize({width:1366,height:768});
  await click('#garage-drive');
  await page.locator('#btn-pause').waitFor();
  await checkCockpit('V800Wheel','e8efec');
  await page.evaluate(() => window.finishGarageRun('exit'));
  await click('#btn-result-garage');
  await click('[data-car="heavy-truck"]');
  await click('[data-paint="cobalt"]');
  await click('#garage-drive');
  await click('#garage-skip');
  await page.locator('#btn-pause').waitFor();
  await checkCockpit('HOWOWheel','1466df');

  await page.evaluate(() => window.setGarageQuality('Q3'));
  await frame();
  assert.equal((await view()).detail, 'light', '触屏设备即使升到 Q3 仍用轻量版');

  // V1–V5 车库升级专项回归：灯光预设、多门与前后备箱全开、进舱内、蓝绿自定义车牌、漆面材质/贴纸与拍照。
  await page.evaluate(() => window.finishGarageRun('exit'));
  await click('#btn-result-home');
  await click('#btn-garage');
  await click('[data-car="su7"]');
  await page.waitForFunction(() => window.garageView().car === 'su7' && window.garageView().detail !== 'fallback');
  await frame();
  // V1: 切换黄昏暖调与夜间霓虹灯光
  await click('#garage-lighting');
  await frame();
  await shot('v2-dusk');
  await click('#garage-lighting');
  await frame();
  await shot('v2-neon');
  await click('#garage-lighting');
  await frame();
  // V2: 细看全开（含主副驾门、前备箱、后备箱+尾翼联动）与进车内互动条
  await click('#garage-inspect');
  await click('#garage-open-all');
  await page.waitForTimeout(900);
  await frame();
  await shot('v2-su7-allopen');
  await click('[data-view="cabin"]');
  await page.waitForTimeout(900);
  await frame();
  assert.ok(await page.isVisible('#garage-cabin-bar'));
  await click('#cabin-horn');
  await click('#cabin-exit');
  await page.waitForTimeout(650);
  await frame();
  // V5: 哑光漆面 + 赛道条纹贴纸
  await click('[data-mat="matte"]');
  await click('[data-sticker="stripe"]');
  await frame();
  await shot('v2-su7-matte-stripe');
  await click('#garage-inspect');
  await frame();
  // V3: 自定义车牌校验、合法修改、正反特写与持久化
  await click('#garage-plate-btn');
  await page.selectOption('#plate-province', '粤');
  await page.selectOption('#plate-city', 'B');
  await page.fill('#plate-code', 'SB1234');
  assert.ok(await page.isVisible('#plate-error'));
  await page.fill('#plate-code', 'D88668');
  assert.ok(await page.isHidden('#plate-error'));
  await frame();
  await shot('v2-plate-front');
  await click('#plate-flip');
  await frame();
  await shot('v2-plate-rear');
  await click('#plate-done');
  // 选用确认 SU7 的车牌、哑光漆面与贴纸，并刷新核对持久化
  await click('#garage-apply');
  await page.reload({ waitUntil: 'commit' });
  await page.locator('#btn-start').waitFor();
  const saved = await snap();
  assert.equal(saved.plates?.su7?.province, '粤');
  assert.equal(saved.plates?.su7?.code, 'D88668');
  assert.equal(saved.paintMaterials?.su7, 'matte');
  assert.equal(saved.stickers?.su7, 'stripe');
  // 尊界 V800 全开（含电动侧滑门与电动尾门）与拍照模式测试
  await click('#btn-garage');
  await click('[data-car="v800"]');
  await page.waitForFunction(() => window.garageView().car === 'v800' && window.garageView().detail !== 'fallback');
  await click('#garage-inspect');
  await click('#garage-open-all');
  await page.waitForTimeout(950);
  await drag('#garage-stage', -260, 18);
  await frame();
  await shot('v2-v800-tailgate');
  await click('#garage-photo');
  await click('#photo-pose');
  await click('#photo-filter');
  await frame();
  await click('#photo-close');
  await click('#garage-open-all');
  await click('#garage-back');

  assert.deepEqual(errors,[]);
  console.log('Garage checks passed');
}
