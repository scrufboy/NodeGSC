'use strict';

// The caller serializes access to the configured SteamCMD installation and
// instance. SteamCMD self-updates, so use a dedicated, owner-trusted copy.
// No administrator-entered command line, shell, arbitrary app ID or live game
// directory is passed to it. Console output never leaves the parser.
const fs = require('node:fs');
const fsp = fs.promises;
const path = require('node:path');
const childProcess = require('node:child_process');
const { hostProfiles:profiles } = require('./games');
const additional = require('./adapters');
const { markStock, distribute, adoptSteamStage } = require('./storage');
const { normalizeBranch, parseBranches, verifyManifest, validBuild } = require('./branches');

// Stored as part of the verified stock set, so it travels in the same atomic
// directory switch as the binaries. Legacy stable installs have no receipt.
const RECEIPT = 'Serves-U-Right-Steam.receipt';

function check(ok, reason) {
  if (!ok) throw new Error(reason);
}

function local(file) {
  return typeof file === 'string' && path.isAbsolute(file) &&
    !file.startsWith('\\\\') && !/[\x00-\x1f";+]/.test(file) &&
    path.resolve(file) === file && !path.relative(file, fs.realpathSync.native(file));
}

function at(file) {
  return fs.lstatSync(file, { throwIfNoEntry: false });
}

function directory(dir) {
  return at(dir)?.isDirectory() && local(dir);
}

function regular(file) {
  const stat = at(file);
  return stat?.isFile() && stat.nlink === 1 && stat.size > 0 && local(file);
}

function validTool(steam) {
  try {
    const name = path.basename(steam);
    if (process.platform === 'win32' ? !/^steamcmd\.exe$/i.test(name)
      : process.platform !== 'linux' || !/^steamcmd(?:\.sh)?$/.test(name)) return false;
    if (!regular(steam)) return false;
    fs.accessSync(steam, fs.constants.X_OK);
    return true;
  } catch { return false; }
}

// This is a fast inventory hint. distribute() verifies stock contents again.
function ready(root) {
  try {
    const game = path.join(root, 'game');
    return Boolean(directory(root) && directory(game) && regular(path.join(game, '.lwc-stock.json')));
  } catch { return false; }
}

function complete(game, profile) {
  try {
    const executable = path.join(game, profile.executable[process.platform]);
    if (!regular(executable)) return false;
    fs.accessSync(executable, fs.constants.X_OK);
    if(profile.code)return additional.complete(game,profile);
    return profile.id !== 'zomboid' || regular(path.join(game, 'java', 'projectzomboid.jar'));
  } catch { return false; }
}

function idle(root) {
  try {
    return directory(root) && root !== path.parse(root).root &&
      directory(path.join(root, 'game')) &&
      !at(path.join(root, '.lwc-process.lock')) && !at(path.join(root, '.lwc-switch'));
  } catch { return false; }
}

function environment() {
  const env = { LANG: 'C', LC_ALL: 'C' };
  const keys = ['SystemRoot', 'WINDIR', 'COMSPEC', 'PROGRAMDATA', 'ProgramFiles',
    'ProgramFiles(x86)', 'USERPROFILE', 'LOCALAPPDATA', 'APPDATA', 'TEMP', 'TMP', 'HOME', 'USER'];
  for (const key of keys) if (process.env[key]) env[key] = process.env[key];
  env.PATH = process.platform === 'win32'
    ? path.join(env.SystemRoot || 'C:\\Windows', 'System32') : '/usr/local/bin:/usr/bin:/bin';
  return env;
}

function supported(profile) {
  const game = profiles.find(p => p.appId === profile?.appId && (p.code ? p.id === profile.id && p.code === profile.code : (!profile.id || p.id === profile.id)));
  check(game && !game.manual && game.appId, 'Choose a supported Steam game.');
  return game;
}

async function signed(steam, verifySteam) {
  check(validTool(steam), 'Configure a dedicated local SteamCMD executable first.');
  let trusted = false;
  try { trusted = typeof verifySteam === 'function' && await verifySteam(steam) === true; }
  catch { /* do not forward diagnostic output or tool paths */ }
  check(trusted, 'Steam branch lookup requires verified SteamCMD.');
}

// Catalogue lookup is independent of installation and process control. Resolve
// both fields against our bundled data. Never use an arbitrary imported ID.
async function catalogBranches({ code, appId, steam, verifySteam }) {
  const game = require('./builtins.json').find(entry =>
    entry.code === code && Number.isSafeInteger(entry.appId) && entry.appId > 0 && entry.appId === appId) || require('./game-ports').branchEntry(code,appId);
  check(game, 'Steam branch lookup requires a matching catalogue profile.');
  return queryBranches(game, steam, verifySteam);
}

async function listBranches({ profile, steam, verifySteam }) {
  return queryBranches(supported(profile), steam, verifySteam);
}

async function queryBranches(game, steam, verifySteam) {
  await signed(steam, verifySteam);
  const args = ['+@ShutdownOnFailedCommand', '1', '+@NoPromptForPassword', '1',
    '+login', 'anonymous', '+app_info_update', '1', '+app_info_print', String(game.appId), '+quit'];
  try {
    const output = await new Promise((resolve, reject) => {
      const child = childProcess.execFile(steam, args, {
        cwd: path.dirname(steam), env: environment(), shell: false, windowsHide: true,
        timeout: 90000, maxBuffer: 4194304, encoding: 'utf8',
      }, (error, stdout, stderr) => {
        if (error || /ERROR!|Fatal Error|failed to log on|login failure/i.test(stderr + '\n' + stdout)) reject();
        else resolve(stdout);
      });
      child?.stdin?.end();
    });
    return parseBranches(output, game.appId);
  } catch {
    throw new Error('Steam branch lookup failed. Check anonymous access and try again.');
  }
}

function installedBuild(dir, game, branch) {
  const current = path.join(dir, RECEIPT);
  // Earlier development builds used a different receipt name. Keep the
  // previous branch and minimum build until a verified update replaces it.
  const receipt = at(current) ? current : path.join(dir, 'Serverwright-Steam.receipt');
  if (!at(receipt)) {
    check(!branch, 'Steam branch changes require a separate instance.');
    return null;
  }
  let saved;
  try {
    if (regular(receipt) && at(receipt).size <= 512) saved = JSON.parse(fs.readFileSync(receipt, 'utf8'));
  } catch { /* reject below */ }
  check(saved?.appId === game.appId && saved.branch === branch && validBuild(saved.buildId),
    'Steam branch or build receipt mismatch. Use a separate instance.');
  return saved.buildId;
}

function noDowngrade(current, next) {
  check(!current || (next && BigInt(next) >= BigInt(current)),
    'Steam branch downgrade blocked. Use a separate instance.');
}

function checkDistribution({ sourceRoot, targetRoot, profile, branch }) {
  const game = supported(profile);
  check(game.storage!=='installation','Installation snapshots cannot be distributed.');
  const name = normalizeBranch(branch);
  check(idle(sourceRoot) && idle(targetRoot) && ready(sourceRoot),
    'Distribution requires an installed source and two idle instances.');
  const source = path.join(sourceRoot, 'game');
  const target = path.join(targetRoot, 'game');
  check(complete(source, game), 'Steam branch source game does not match.');
  const build = installedBuild(source, game, name);
  if (fs.readdirSync(target).length) {
    check(ready(targetRoot) && complete(target, game), 'Steam branch target game does not match.');
    noDowngrade(installedBuild(target, game, name), build);
  }
  return true;
}

async function recordBuild(dir, game, branch, expectedBuild, previousBuild) {
  const folder = path.join(dir, 'steamapps');
  const manifest = path.join(folder, 'appmanifest_' + game.appId + '.acf');
  const receipt = path.join(dir, RECEIPT);
  check(!at(receipt), 'Steam branch verification found an unexpected receipt.');
  if (at(folder)) check(directory(folder), 'Steam branch manifest directory is unsafe.');
  // Some stable installs store the manifest outside force_install_dir.
  // Never look outside the new stage or trust another instance's manifest.
  if (!branch && !previousBuild && !at(manifest)) return;
  check(regular(manifest) && at(manifest).size <= 4194304,
    'Steam branch installation did not provide a local build manifest.');
  const buildId = verifyManifest(await fsp.readFile(manifest, 'utf8'), game.appId, branch, expectedBuild);
  noDowngrade(previousBuild, buildId);
  await fsp.writeFile(receipt, JSON.stringify({ appId: game.appId, branch, buildId }),
    { flag: 'wx', mode: 0o600, flush: true });
  return buildId;
}

function download(steam, destination, game, branch, notify) {
  const { appId }=game;
  // SteamCMD parses "-beta" as a top-level option if it is split out on
  // some builds. Keep the validated app ID and selector in one argv entry.
  const update = branch ? String(appId) + ' -beta ' + branch : String(appId);
  const args = ['+@ShutdownOnFailedCommand', '1', '+@NoPromptForPassword', '1',
    '+force_install_dir', destination, '+login', 'anonymous',
    ...(game.family==='goldsrc'?['+app_set_config','90','mod',game.gameDir]:[]),
    '+app_update', update, 'validate', '+quit'];
  return new Promise((resolve, reject) => {
    const child = childProcess.spawn(steam, args, {
      cwd: path.dirname(steam), env: environment(), shell: false, windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'], timeout: 3 * 60 * 60 * 1000,
    });
    const success = new RegExp("Success!\\s+App\\s+'" + appId + "'\\s+fully installed\\.", 'i');
    const problem = /ERROR!|Fatal Error|failed to install app|download failed|disk write failure|invalid beta|unknown branch|beta password|invalid branch|falling back to public/i;
    let completed = false;
    let failed = false;
    let shown = 0;
    const fail = () => { failed = true; };
    for (const stream of [child.stdout, child.stderr]) {
      let tail = '';
      stream.on('error', fail);
      stream.on('data', chunk => {
        const text = tail + chunk.toString('utf8');
        tail = text.slice(-256);
        if (problem.test(text)) failed = true;
        if (success.test(text)) completed = true;
        for (const match of text.matchAll(/\bprogress:\s*(\d{1,3})(?:\.\d+)?/gi)) {
          const percent = Number(match[1]);
          if (percent < 100 && percent >= shown + 5) {
            shown = percent;
            notify('SteamCMD progress ' + percent + '%');
          }
        }
      });
    }
    child.on('error', fail);
    // Wait for close so a launcher exiting before its streams finish cannot
    // promote partial files or lose the final SteamCMD completion record.
    child.once('close', (code, signal) => {
      if (failed || signal || code !== 0 || !completed) reject(new Error('Incomplete SteamCMD update.'));
      else resolve();
    });
  });
}

async function install({ root, profile, steam, progress, branch: input, verifySteam }) {
  const game = supported(profile);
  const branch = normalizeBranch(input);
  check(!game.defaultBranch||branch===normalizeBranch(game.defaultBranch),'Steam branch does not match the selected edition.');
  check(validTool(steam), 'Configure a dedicated local SteamCMD executable first.');
  check(idle(root), 'Installation requires an isolated, unlocked and stopped instance.');
  const dir = path.join(root, 'game');
  const existing = (await fsp.readdir(dir)).length > 0;
  check(!existing || game.storage!=='installation','Game files and saves share a folder. Install updates in a fresh instance.');
  check(!existing || (ready(root) && complete(dir, game)),
    'Existing game directory is incomplete, unmarked or for a different game.');
  const previousBuild = existing ? installedBuild(dir, game, branch) : null;
  const toolPath = path.relative(root, steam);
  check(path.isAbsolute(toolPath) || toolPath.startsWith('..' + path.sep),
    'Keep SteamCMD outside the managed instance.');
  const notify = message => {
    try { Promise.resolve(progress?.(message)).catch(() => {}); }
    catch { /* progress is advisory */ }
  };
  let expectedBuild;
  if (branch) {
    notify('Checking the requested Steam branch.');
    const choices = await listBranches({ profile: game, steam, verifySteam });
    expectedBuild = choices.find(option => option.name === branch)?.buildId;
    check(expectedBuild, 'Steam branch is missing or requires private access. No files installed.');
    noDowngrade(previousBuild, expectedBuild);
    // Discovery can self-update SteamCMD. Recheck before executing again.
    await signed(steam, verifySteam);
  }
  const parent = path.dirname(root);
  const stage = await fsp.mkdtemp(path.join(parent, '.lwc-install-'));
  const owner = await fsp.lstat(stage, { bigint: true });
  try {
    const destination = path.join(stage, 'game');
    await fsp.mkdir(destination, { mode: 0o700 });
    notify('SteamCMD is installing a clean copy for validation.');
    for(let pass=1;pass<=(game.family==='goldsrc'?3:1);pass++){
      if(pass>1){
        notify('Checking missing Half-Life game content, pass '+pass+' of 3.');
        await signed(steam,verifySteam);
      }
      try { await download(steam,destination,game,branch,notify); }
      catch { throw new Error('SteamCMD did not confirm a complete installation. Check the tool and retry.'); }
      if(complete(destination,game))break;
    }
    const missing = game.id === 'nucleardawn' && game.appId === 111710
      ? 'SteamCMD did not supply a complete Nuclear Dawn server. Check ndsrv.exe, the x86 engine, server DLL and downtown.bsp. Use Import server folder on a new default-branch instance with a complete dedicated distribution.'
      : game.id === 'ror2' && game.appId === 1180760
        ? 'SteamCMD did not supply the Risk of Rain 2 dedicated server. Check Windows depot 1180761 for an empty build. The retail client cannot replace it.'
        : 'SteamCMD did not supply the required game files.';
    check(complete(destination, game), missing);
    const buildId=await recordBuild(destination, game, branch, expectedBuild, previousBuild);
    let validateRuntime;
    if (!existing && !branch && game.id==='nmrih' && game.appId===317670) {
      validateRuntime=await require('./nmrih-runtime').prepareRuntime({stage,owner,buildId,steam});
      if (validateRuntime) notify('Using the matching Valve runtime from verified SteamCMD.');
    }
    notify('Verifying staged files.');
    const report = phase => ({ files, bytes }) =>
      notify(phase + ' · ' + files + ' files · ' + (bytes / 1048576).toFixed(1) + ' MiB read');
    await markStock(stage, { profile: game.id, progress: report('Verifying staged files'), validate(entries) {
      validateRuntime?.(entries);
      if (game.id === 'unturned') {
        const unity = process.platform === 'win32' ? 'Unturned_Data' : 'Unturned_Headless_Data';
        const files = new Set(entries.filter(file => file.size > 0).map(file => file.path));
        check(files.has(unity + '/Managed/Assembly-CSharp.dll') &&
          files.has('Bundles/core.masterbundle') && [...files].some(key => key.startsWith('Maps/PEI/')),
          'SteamCMD did not supply the Unturned server runtime, core bundle and PEI map.');
        return;
      }
      if (game.id !== 'zomboid') return;
      // Build 42 stores its definitions in nested media/scripts/ folders.
      // Check only the fresh stage, allowing a previously marked installation
      // missing these files to be repaired by a verified update.
      check(entries.some(file => file.size > 0 && /^media\/scripts\/.+\.txt$/i.test(file.path)),
        'SteamCMD did not supply Project Zomboid server media scripts.');
    } });
    notify('Applying verified files while preserving instance data.');
    if (!existing && game.storage === 'installation') {
      return await adoptSteamStage(stage, root, game.id, { progress: report('Rechecking moved files') });
    }
    return await distribute(stage, root,{profile:game.id});
  } finally {
    const current = await fsp.lstat(stage, { bigint: true });
    check(path.dirname(stage) === parent && path.basename(stage).startsWith('.lwc-install-') &&
      directory(stage) && current.ino === owner.ino && current.dev === owner.dev,
      'Could not verify the staging directory for cleanup.');
    await fsp.rm(stage, { recursive: true, force: true, maxRetries: 3 });
  }
}

module.exports = { install, ready, listBranches, catalogBranches, checkDistribution };
