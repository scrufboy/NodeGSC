'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const { dirname, join } = require('node:path');
const { backup, listBackups, restore, distribute, markStock } =
  require('../engine/storage.js');

async function fixture(t) {
  const parent = await fs.realpath(os.tmpdir());
  const home = await fs.mkdtemp(join(parent, 'lwc-storage-'));
  t.after(async () => {
    assert.equal(await fs.realpath(home), home);
    assert.equal(dirname(home), parent);
    assert.ok(home.startsWith(join(parent, 'lwc-storage-')));
    await fs.rm(home, { recursive: true, force: true, maxRetries: 3 });
  });
  const create = async id => {
    const root = join(home, id);
    await fs.mkdir(join(root, 'data'), { recursive: true });
    await fs.mkdir(join(root, 'game'), { recursive: true });
    return root;
  };
  return [await create('one'), await create('two')];
}

const text = file => fs.readFile(file, 'utf8');

test('Valheim distribution keeps a bootstrap, plugin and loader settings private to each installed target', async t => {
  const [source, target] = await fixture(t);
  const [clean] = await fixture(t);
  const keys = [
    'winhttp.dll', 'doorstop_config.ini', 'BepInEx/core/BepInEx.dll',
    'BepInEx/config/BepInEx.cfg', 'BepInEx/plugins/Fake-Test/Test.dll',
  ];
  const write = async (root, key, value) => {
    const file = join(root, 'game', key);
    await fs.mkdir(dirname(file), { recursive: true });
    await fs.writeFile(file, value);
  };
  const exe = 'valheim_server.exe';
  await write(target, exe, 'previous');
  await markStock(target);
  await write(source, exe, 'current');
  for (const key of keys) {
    await write(source, key === 'winhttp.dll' ? 'WinHttp.DLL' : key, 'foreign');
    await write(target, key, 'local');
  }
  await fs.writeFile(join(target, '.lwc-loader.json'), 'local receipt');
  assert.equal((await markStock(source, { profile: 'valheim-crossplay' })).files, 1);
  await distribute(source, clean);
  await distribute(source, target);
  assert.equal(await text(join(target, 'game', exe)), 'current');
  for (const key of keys) {
    await assert.rejects(fs.stat(join(clean, 'game', key)), { code: 'ENOENT' });
    assert.equal(await text(join(target, 'game', key)), 'local');
  }
  assert.equal(await text(join(target, '.lwc-loader.json')), 'local receipt');
  const stock = JSON.parse(await text(join(target, 'game', '.lwc-stock.json')));
  assert.deepEqual(stock.entries.map(entry => entry.path), [exe]);
});

test('parallel scans keep manifest order, bound file work and drain writes before cleanup', async t => {
  const [root]=await fixture(t);
  const data=join(root,'data');
  const keys=['a','b','d','e','f','g','h','i','j','k'];
  for(const key of keys)await fs.writeFile(join(data,key),key);
  await fs.mkdir(join(data,'c'));
  await fs.writeFile(join(data,'c','save'),'world');
  let pending=0,peak=0,fail=false;
  const copy=fs.copyFile;
  t.mock.method(fs,'copyFile',async (from,to,flags)=>{
    pending++;
    peak=Math.max(peak,pending);
    try{
      if(fail&&from===join(data,'b'))throw Error('batch copy failure');
      await new Promise(resolve=>setTimeout(resolve,from===join(data,'a')?30:5));
      return await copy(from,to,flags);
    }finally{pending--;}
  });
  const point=await backup(root);
  assert.ok(peak>1 && peak<=4);
  assert.equal(pending,0);
  const manifest=JSON.parse(await text(join(root,'backups',point.name,'manifest.json')));
  assert.deepEqual(manifest.entries.map(e=>e.path),['a','b','c','c/save',...keys.slice(2)]);
  fail=true;
  await assert.rejects(backup(root),/batch copy failure/);
  assert.equal(pending,0);
  assert.deepEqual(await fs.readdir(join(root,'backups')),[point.name]);
  assert.equal(await text(join(data,'c','save')),'world');
});

test('restore checks bytes, preserves empty folders and creates a safety snapshot', async t => {
  const [root] = await fixture(t);
  const data = join(root, 'data');
  const save = join(data, 'world.db');
  await fs.mkdir(join(data, 'empty'));
  await fs.writeFile(save, 'Valheim');
  assert.deepEqual(await listBackups(root), []);
  const point = await backup(root);
  assert.equal(point.size, 7);
  assert.equal(point.files, 1);
  assert.deepEqual(await listBackups(root), [point]);
  await fs.writeFile(save, 'after');
  await fs.writeFile(join(data, 'mod.cfg'), 'changed');
  const { safety } = await restore(root, point.name);
  assert.deepEqual((await fs.readdir(data)).sort(), ['empty', 'world.db']);
  assert.equal(await text(save), 'Valheim');
  assert.deepEqual(await listBackups(root), [safety, point]);
  await restore(root, safety.name);
  assert.equal(await text(save), 'after');
  assert.equal(await text(join(data, 'mod.cfg')), 'changed');
});

test('incomplete or corrupted snapshots never replace current data', async t => {
  const [root] = await fixture(t);
  const save = join(root, 'data', 'world.db');
  await fs.writeFile(save, 'was');
  const point = await backup(root);
  await fs.writeFile(save, 'now');
  const dir = join(root, 'backups', point.name);
  await fs.writeFile(join(dir, 'data', 'world.db'), 'bad');
  await assert.rejects(restore(root, point.name), /integrity/);
  await fs.writeFile(join(dir, 'manifest.json'), '{}');
  await assert.rejects(restore(root, point.name), /checksum/);
  for (const arg of ['..', '../' + point.name, 'missing', null, 42]) {
    await assert.rejects(restore(root, arg), /identifier/);
  }
  assert.equal(await text(save), 'now');
  assert.deepEqual(await fs.readdir(join(root, 'backups')), [point.name]);
  await assert.rejects(fs.stat(join(root, '.lwc-switch')), { code: 'ENOENT' });
});

test('a damaged manifest or missing data affects only that recovery point', async t => {
  const [root] = await fixture(t);
  const save = join(root, 'data', 'world.db');
  const home = join(root, 'backups');
  await fs.writeFile(save, 'healthy');
  const good = await backup(root);
  const broken = await backup(root);
  const incomplete = await backup(root);
  const manifest = join(home, broken.name, 'manifest.json');
  await fs.writeFile(manifest, 'damaged');
  await fs.rename(join(home, incomplete.name, 'data'), join(home, incomplete.name, 'missing'));
  const expected = [good, { name: broken.name, invalid: true }, { name: incomplete.name, invalid: true }];
  expected.sort((a, b) => a.name > b.name ? -1 : 1);
  assert.deepEqual(await listBackups(root), expected);
  await fs.writeFile(save, 'current');
  await assert.rejects(restore(root, broken.name), /checksum/);
  await assert.rejects(restore(root, incomplete.name), { code: 'ENOENT' });
  assert.equal(await text(save), 'current');
  const { safety } = await restore(root, good.name);
  assert.equal(await text(save), 'healthy');
  assert.equal(await text(join(home, safety.name, 'data', 'world.db')), 'current');
  assert.equal(await text(manifest), 'damaged');
  assert.equal((await listBackups(root)).filter(row => row.invalid).length, 2);
});

test('Unturned restores only Servers and refuses other layouts, links and active locks', async t => {
  const [root, other] = await fixture(t);
  const game = join(root, 'game');
  const servers = join(game, 'Servers');
  const exe = join(game, process.platform === 'win32' ? 'Unturned.exe' : 'Unturned_Headless.x86_64');
  const file = join(servers, 'World', 'level.dat');
  await fs.writeFile(exe, 'fixture');
  await fs.writeFile(join(root, 'data', 'other'), 'unrelated');
  const ordinary = await backup(root);
  await assert.rejects(restore(root, ordinary.name, 'unturned'), /layout/);
  await assert.rejects(fs.stat(servers), {code:'ENOENT'});
  await fs.mkdir(join(servers, 'World'), { recursive: true });
  await fs.writeFile(file, 'old');
  const point = await backup(root, 'unturned');
  await fs.writeFile(file, 'current');
  await assert.rejects(restore(root, point.name), /layout/);
  const lock = join(root, '.lwc-process.lock');
  await fs.writeFile(lock, 'fixture');
  await assert.rejects(restore(root, point.name, 'unturned'), /locked/);
  await assert.rejects(backup(root, 'unturned'), /locked/);
  await fs.unlink(lock);
  const { safety } = await restore(root, point.name, 'unturned');
  assert.equal(await text(file), 'old');
  await restore(root, safety.name, 'unturned');
  assert.equal(await text(file), 'current');
  assert.equal(await text(exe), 'fixture');
  assert.equal(await text(join(root, 'data', 'other')), 'unrelated');
  await fs.rename(servers, join(game, 'original'));
  await fs.symlink(other, servers, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(backup(root, 'unturned'), /links/);
  await assert.rejects(restore(root, point.name, 'unturned'), /links/);
  assert.deepEqual(await fs.readdir(other), ['data', 'game']);
});

test('rejects directory junctions, shared files, and links in ancestor paths', async t => {
  const [root, other] = await fixture(t);
  const world = join(other, 'data', 'world');
  await fs.writeFile(world, 'private');
  const shared = join(root, 'data', 'shared');
  await fs.link(world, shared);
  await assert.rejects(backup(root), /links/);
  await fs.unlink(shared);
  const link = join(root, 'data', 'alias');
  await fs.symlink(other, link, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(backup(root), /links/);
  await assert.rejects(backup(link), /links/);
  assert.equal(await text(world), 'private');
  assert.deepEqual(await fs.readdir(join(root, 'backups')), []);
});

test('distribution overlays stock, preserving private files and target-only data', async t => {
  const [source, target] = await fixture(t);
  const src = join(source, 'game');
  const dst = join(target, 'game');
  for (const [dir, contents] of [[src, 'new'], [dst, 'old']]) {
    await fs.mkdir(join(dir, 'bin'));
    await fs.writeFile(join(dir, 'bin', 'server.dll'), contents);
    await fs.writeFile(join(dir, 'startup.cfg'), contents);
    await fs.mkdir(join(dir, 'BepInEx'));
    await fs.writeFile(join(dir, 'BepInEx', 'mod.dll'), contents);
  }
  await fs.writeFile(join(src, 'runtime.pak'), 'added');
  await fs.writeFile(join(target, 'data', 'world.fwl'), 'local');
  await markStock(source);
  await markStock(target);
  await fs.writeFile(join(src, 'unofficial.dll'), 'ignore');
  await fs.writeFile(join(dst, 'custom.dll'), 'keep');
  assert.deepEqual(await distribute(source, target), { files: 2, size: 8 });
  assert.equal(await text(join(dst, 'bin', 'server.dll')), 'new');
  assert.equal(await text(join(dst, 'runtime.pak')), 'added');
  assert.equal(await text(join(dst, 'startup.cfg')), 'old');
  assert.equal(await text(join(dst, 'BepInEx', 'mod.dll')), 'old');
  assert.equal(await text(join(dst, 'custom.dll')), 'keep');
  assert.equal(await text(join(target, 'data', 'world.fwl')), 'local');
  await assert.rejects(fs.stat(join(dst, 'unofficial.dll')), { code: 'ENOENT' });
  assert.deepEqual(await distribute(source, target), { files: 0, size: 0 });
});

test('empty targets accepted, untrusted stock, modified binaries and conflicts rejected', async t => {
  const [source, target] = await fixture(t);
  const src = join(source, 'game', 'server');
  const dst = join(target, 'game', 'server');
  await fs.writeFile(src, 'game');
  await assert.rejects(distribute(source, target), /trusted stock/);
  await markStock(source);
  await assert.rejects(markStock(source), { code: 'EEXIST' });
  await assert.rejects(distribute(source, source), /disjoint/);
  assert.deepEqual(await distribute(source, target), { files: 1, size: 4 });
  await fs.writeFile(dst, 'modded');
  await assert.rejects(distribute(source, target), /differ/);
  assert.equal(await text(dst), 'modded');
  await fs.writeFile(src, 'changed');
  await assert.rejects(distribute(source, target), /differ/);
  assert.equal(await text(dst), 'modded');

  const [another] = await fixture(t);
  await fs.writeFile(join(another, 'game', 'unrelated'), 'other');
  await markStock(another);
  await fs.writeFile(join(another, 'game', 'server'), 'mine');
  await fs.writeFile(src, 'game');
  await assert.rejects(distribute(source, another), /conflicts/);
  assert.equal(await text(join(another, 'game', 'server')), 'mine');
});

test('interrupted switches fail closed, with their original recovery trees intact', async t => {
  const [root] = await fixture(t);
  const { name } = await backup(root);
  const marker = join(root, '.lwc-switch');
  await fs.mkdir(marker);
  await fs.writeFile(join(marker, 'hold'), 'preserve');
  await assert.rejects(restore(root, name), /locked/);
  assert.equal(await text(join(marker, 'hold')), 'preserve');
});

test('game and data mutations require idle roots, including the distribution source', async t => {
  const [root, target] = await fixture(t);
  await fs.writeFile(join(root, 'game', 'server'), 'trusted');
  const { name } = await backup(root);
  await markStock(root);
  for (const dir of [target, root]) {
    await fs.writeFile(join(dir, '.lwc-process.lock'), 'running');
    await assert.rejects(distribute(root, target), /locked/);
    await assert.rejects(backup(dir), /locked/);
    await assert.rejects(restore(dir, name), /locked/);
    await assert.rejects(markStock(dir), /locked/);
  }
  assert.equal((await listBackups(root)).length, 1);
  assert.deepEqual(await fs.readdir(join(target, 'game')), []);
});

test('factory-only defaults and complete vendor runtime files reach a fresh instance', async t => {
  const [source, target] = await fixture(t);
  const src = join(source, 'game');
  const dst = join(target, 'game');
  await fs.mkdir(join(src, 'valheim_server_Data', 'Plugins'), { recursive: true });
  await fs.mkdir(join(src, 'jre64', 'conf'), { recursive: true });
  await fs.writeFile(join(src, 'valheim_server_Data', 'Plugins', 'native.dll'), 'native');
  await fs.writeFile(join(src, 'valheim_server_Data', 'boot.config'), 'unity');
  await fs.writeFile(join(src, 'jre64', 'conf', 'logging.properties'), 'jre');
  await fs.writeFile(join(src, 'steam_appid.txt'), '896660');
  await fs.writeFile(join(src, 'server.default.cfg'), 'default');
  await fs.writeFile(join(src, 'user.ini'), 'local');
  await markStock(source);
  await fs.writeFile(join(src, 'server.default.cfg'), 'owner override');
  assert.equal((await distribute(source, target)).files, 4);
  assert.equal(await text(join(dst, 'steam_appid.txt')), '896660');
  await assert.rejects(fs.stat(join(dst, 'server.default.cfg')), { code: 'ENOENT' });
  await assert.rejects(fs.stat(join(dst, 'user.ini')), { code: 'ENOENT' });
  await fs.writeFile(join(dst, 'steam_appid.txt'), 'target override');
  assert.equal((await distribute(source, target)).files, 0);
  assert.equal(await text(join(dst, 'steam_appid.txt')), 'target override');
});

test('Zomboid vendor definitions, translations and map assets travel only through trusted stock', async t => {
  const [source, target] = await fixture(t);
  const src = join(source, 'game');
  const dst = join(target, 'game');
  async function add(dir, key, content) {
    const file = join(dir, key);
    await fs.mkdir(dirname(file), { recursive: true });
    await fs.writeFile(file, content);
  }
  const vendor = [
    'media/scripts/generated/items/weapon.txt', 'media/scripts/recipes.txt',
    'media/lua/shared/Translate/EN/Items_EN.txt', 'media/lua/server/Items/Distribution.lua',
    'media/lua/client/Player/Player.lua', 'media/fileGuidTable.xml',
    'media/actiongroups/player/aim/aim.xml', 'media/maps/Town, KY/world_35_49.lotpack',
    'media/maps/Town, KY/worldmap.xml', 'media/maps/Town, KY/description.txt',
    'media/maps/Town, KY/map.info', 'media/maps/Town, KY/spawnpoints.lua',
    'media/maps/Town, KY/chunkdata_35_49.bin', 'media/maps/Town, KY/35_49.lotheader',
  ];
  const local = [
    'media/scripts/mods/items.txt', 'media/scripts/.env', 'media/maps/Town, KY/players.db',
    'media/lua/server/secrets.json', 'media/scripts/credentials.txt', 'media/config/user.xml',
    'media/scripts/server_password.txt', 'media/private.xml', 'media/maps/user.json',
    'media/maps/saves/world_1_2.lotpack', 'media/scripts/settings.ini',
    'Server/servertest.ini', 'workshop/media/scripts/local.txt', 'saves/world_1_2.lotpack',
  ];
  for (const key of vendor) await add(src, key, 'vendor');
  for (const key of local) await add(src, key, 'private');
  assert.equal((await markStock(source)).files, vendor.length);
  const extra = 'media/scripts/generated/new-local.txt';
  await add(src, extra, 'user addition');
  assert.equal((await distribute(source, target)).files, vendor.length);
  for (const key of vendor) assert.equal(await text(join(dst, key)), 'vendor');
  for (const key of [...local, extra]) await assert.rejects(fs.stat(join(dst, key)), { code: 'ENOENT' });
  await add(dst, vendor[0], 'local edit');
  await assert.rejects(distribute(source, target), /differ/);
  assert.equal(await text(join(dst, vendor[0])), 'local edit');
});

if(process.platform==='win32')for(const phase of ['data','next','interrupted']){
  test('Windows restore handles temporary directory contention at '+phase,async t=>{
    const [root]=await fixture(t);
    const file=join(root,'data','world.db');
    await fs.writeFile(file,'old');
    const {name}=await backup(root);
    await fs.writeFile(file,'current');
    const target=phase==='next'?join(root,'.lwc-switch','next'):join(root,'data');
    const rename=fs.rename;
    let attempts=0;
    t.mock.method(fs,'rename',async(src,dst)=>{
      if(src===target&&++attempts===1){
        if(phase==='interrupted')await fs.writeFile(join(root,'.lwc-process.lock'),'test');
        throw Object.assign(Error('transient'),{code:phase==='next'?'EPERM':'EBUSY'});
      }
      return rename(src,dst);
    });
    if(phase==='interrupted'){
      await assert.rejects(restore(root,name),/process lock/);
      assert.equal(await text(file),'current');
      assert.equal(attempts,1);
    }else{
      const restored=await restore(root,name);
      assert.equal(await text(file),'old');
      assert.equal(await text(join(root,'backups',restored.safety.name,'data','world.db')),'current');
      assert.equal(attempts,2);
    }
  });
}

test('failed second rename rolls back the data directory', async t => {
  const [root] = await fixture(t);
  const save = join(root, 'data', 'world.db');
  await fs.writeFile(save, 'old');
  const { name } = await backup(root);
  await fs.writeFile(save, 'new');
  const rename = fs.rename;
  t.mock.method(fs, 'rename', async (src, dest) => {
    if (src === join(root, '.lwc-switch', 'next')) throw new Error('simulated rename failure');
    return rename(src, dest);
  });
  await assert.rejects(restore(root, name), /simulated rename failure/);
  assert.equal(await text(save), 'new');
  await assert.rejects(fs.stat(join(root, '.lwc-switch')), { code: 'ENOENT' });
});
