'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const projectRoot = path.resolve(__dirname, '..');
const projectPackagePath = path.join(projectRoot, 'package.json');
const electronRoot = path.join(projectRoot, 'node_modules', 'electron');
const electronPackagePath = path.join(electronRoot, 'package.json');
const installScript = path.join(electronRoot, 'install.js');
const electronDist = path.join(electronRoot, 'dist');
const electronExe = path.join(electronDist, 'electron.exe');
const ffmpegDll = path.join(electronDist, 'ffmpeg.dll');
const werDll = path.join(electronDist, 'electron_wer.dll');
const pathTxt = path.join(electronRoot, 'path.txt');
const distVersion = path.join(electronDist, 'version');

function fail(message, exitCode = 1) {
  console.error(`\nLOI: ${message}`);
  process.exit(exitCode);
}

function readJson(filePath, label) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch (error) {
    fail(`Khong doc duoc ${label}: ${error.message}`);
  }
}

if (process.platform !== 'win32' || process.arch !== 'x64') {
  fail(`Can Windows x64 va Node.js x64. Hien tai: ${process.platform}/${process.arch}.`, 2);
}

const projectPackage = readJson(projectPackagePath, 'package.json cua project');
const electronPackage = readJson(electronPackagePath, 'package.json cua Electron');
const electronVersion = electronPackage.version;
const expectedVersion = projectPackage.devDependencies && projectPackage.devDependencies.electron;

if (!electronVersion) fail('Khong tim thay version trong package Electron.');
if (expectedVersion && expectedVersion !== electronVersion) {
  fail(`Sai version Electron: package.json yeu cau ${expectedVersion}, nhung node_modules dang co ${electronVersion}. Hay chay lai file BAT de npm cai dung version.`);
}
if (!fs.existsSync(installScript)) {
  fail('Khong tim thay node_modules/electron/install.js. Hay kiem tra npm install.');
}

function inspectInstall() {
  const requiredFiles = [
    'electron.exe',
    'ffmpeg.dll',
    'electron_wer.dll',
    'icudtl.dat',
    'resources.pak',
    'chrome_100_percent.pak',
    'chrome_200_percent.pak',
    'snapshot_blob.bin',
    'v8_context_snapshot.bin',
    'vk_swiftshader_icd.json',
    'resources/default_app.asar',
    'locales/en-US.pak',
    'version'
  ];

  try {
    const missing = requiredFiles.filter((relativePath) => {
      const fullPath = path.join(electronDist, relativePath);
      try {
        const stat = fs.statSync(fullPath);
        return !stat.isFile() || stat.size === 0;
      } catch {
        return true;
      }
    });
    if (missing.length) {
      return { ok: false, reason: `Thieu file Electron theo manifest Windows x64: ${missing.join(', ')}.` };
    }

    const getPeMachine = (filePath) => {
      const fd = fs.openSync(filePath, 'r');
      try {
        const dosHeader = Buffer.alloc(64);
        if (fs.readSync(fd, dosHeader, 0, dosHeader.length, 0) !== dosHeader.length) return null;
        if (dosHeader.toString('ascii', 0, 2) !== 'MZ') return null;

        const peOffset = dosHeader.readUInt32LE(0x3c);
        const peHeader = Buffer.alloc(6);
        if (fs.readSync(fd, peHeader, 0, peHeader.length, peOffset) !== peHeader.length) return null;
        if (peHeader.toString('binary', 0, 4) !== 'PE\0\0') return null;
        return peHeader.readUInt16LE(4);
      } finally {
        fs.closeSync(fd);
      }
    };

    const peFiles = [
      path.join(electronDist, 'electron.exe'),
      ffmpegDll,
      werDll,
      path.join(electronDist, 'd3dcompiler_47.dll'),
      path.join(electronDist, 'dxcompiler.dll'),
      path.join(electronDist, 'vk_swiftshader.dll'),
      path.join(electronDist, 'vulkan-1.dll')
    ];

    for (const filePath of peFiles) {
      const stat = fs.statSync(filePath);
      const machine = stat.isFile() && stat.size >= 1024 ? getPeMachine(filePath) : null;
      if (machine !== 0x8664) {
        const machineLabel = machine === null ? 'khong co PE header hop le' : `PE machine 0x${machine.toString(16)}`;
        return { ok: false, reason: `Tep Windows x64 khong hop le: ${path.relative(electronDist, filePath)} (${stat.size} bytes; ${machineLabel}).` };
      }
    }

    if (!fs.existsSync(pathTxt)) return { ok: false, reason: 'Thieu node_modules/electron/path.txt.' };
    const executableRelativePath = fs.readFileSync(pathTxt, 'utf8').trim();
    if (executableRelativePath !== 'electron.exe') {
      return { ok: false, reason: `path.txt khong dung: dang la "${executableRelativePath}", can "electron.exe".` };
    }

    if (!fs.existsSync(distVersion)) return { ok: false, reason: 'Thieu node_modules/electron/dist/version.' };
    const extractedVersion = fs.readFileSync(distVersion, 'utf8').trim().replace(/^v/, '');
    if (extractedVersion !== electronVersion) {
      return { ok: false, reason: `Sai version trong dist/version: ${extractedVersion || '(rong)'}; can ${electronVersion}.` };
    }

    const probeCode = 'const p=require("electron");const fs=require("node:fs");if(typeof p!=="string"||!fs.existsSync(p)){console.error("require(electron) khong tra ve duong dan binary hop le:",p);process.exit(2)}process.stdout.write(p)';
    const probe = spawnSync(process.execPath, ['-e', probeCode], {
      cwd: projectRoot,
      encoding: 'utf8',
      windowsHide: true,
      env: { ...process.env }
    });
    if (probe.error) return { ok: false, reason: `Khong kiem tra duoc require('electron'): ${probe.error.message}` };
    if (probe.status !== 0) {
      return { ok: false, reason: `require('electron') that bai: ${(probe.stderr || probe.stdout || '').trim() || `exit ${probe.status}`}` };
    }
    if (path.resolve(probe.stdout.trim()) !== path.resolve(electronExe)) {
      return { ok: false, reason: `require('electron') tro den sai binary: ${probe.stdout.trim()}` };
    }

    return { ok: true, reason: `Electron ${electronVersion} Windows x64 da duoc xac minh theo cau truc phan phoi chinh thuc (khong yeu cau electron.dll).` };
  } catch (error) {
    return { ok: false, reason: `Loi khi kiem tra binary Electron: ${error.message}` };
  }
}

function clearIncompleteInstall() {
  try {
    fs.rmSync(electronDist, { recursive: true, force: true });
    fs.rmSync(pathTxt, { force: true });
  } catch (error) {
    fail(`Khong the xoa ban cai Electron dang loi: ${error.message}`);
  }
}

function runAttempt(label, extraEnv = {}) {
  console.log(`\n${label}`);
  const result = spawnSync(process.execPath, [installScript], {
    cwd: electronRoot,
    env: { ...baseEnv, ...extraEnv },
    stdio: 'inherit',
    windowsHide: true
  });

  if (result.error) {
    console.error(`Khong chay duoc installer: ${result.error.message}`);
  } else if (result.signal) {
    console.error(`Installer bi dung boi signal: ${result.signal}`);
  } else if (result.status !== 0) {
    console.error(`Installer ket thuc voi ma loi ${result.status}.`);
  }

  const state = inspectInstall();
  if (state.ok) {
    console.log(`\n${state.reason}`);
    return true;
  }
  console.error(`Binary chua hop le sau lan thu nay: ${state.reason}`);
  if (result.status === 0 && !result.error) {
    console.error('Installer tra ve exit code 0 nhung khong tao du du lieu. Khong coi day la cai dat thanh cong.');
  }
  return false;
}

console.log('==================================================');
console.log(`KIEM TRA ELECTRON ${electronVersion} - WINDOWS x64`);
console.log('==================================================');
console.log('Kiem tra electron.exe + cac DLL Windows/Chromium + tai nguyen runtime + path.txt + dist/version + require("electron").');

const initialState = inspectInstall();
if (process.argv.includes('--check-only')) {
  console.log(initialState.ok ? initialState.reason : `Ban cai chua hop le: ${initialState.reason}`);
  process.exit(initialState.ok ? 0 : 1);
}
if (initialState.ok) {
  console.log(initialState.reason);
  process.exit(0);
}
console.log(`Chua co ban cai hop le: ${initialState.reason}`);
console.log('Dang don dep thu muc dist/path.txt bi thieu hoac khong dong bo truoc khi cai lai...');
clearIncompleteInstall();

const baseEnv = { ...process.env };
delete baseEnv.ELECTRON_SKIP_BINARY_DOWNLOAD;
delete baseEnv.ELECTRON_OVERRIDE_DIST_PATH;
delete baseEnv.ELECTRON_CUSTOM_DIR;
delete baseEnv.ELECTRON_CUSTOM_FILENAME;
delete baseEnv.ELECTRON_MIRROR; // Dam bao lan thu dau tien dung nguon chinh thuc, khong bi mirror tu he thong ghi de.
delete baseEnv.npm_config_platform;
delete baseEnv.npm_config_arch;
baseEnv.ELECTRON_INSTALL_PLATFORM = 'win32';
baseEnv.ELECTRON_INSTALL_ARCH = 'x64';
baseEnv.DEBUG = '@electron/get*';

if (
  baseEnv.HTTP_PROXY || baseEnv.HTTPS_PROXY ||
  baseEnv.http_proxy || baseEnv.https_proxy
) {
  baseEnv.ELECTRON_GET_USE_PROXY = '1';
  console.log('Phat hien proxy trong bien moi truong; bat ho tro proxy cho @electron/get.');
}

if (runAttempt('[1/4] Tai binary Electron tu nguon chinh thuc...')) process.exit(0);
if (runAttempt('[2/4] Tai lai tu nguon chinh thuc, bo qua cache cu...', { force_no_cache: 'true' })) process.exit(0);

const mirrors = [
  'https://npmmirror.com/mirrors/electron/',
  'https://cdn.npmmirror.com/binaries/electron/'
];
for (let i = 0; i < mirrors.length; i += 1) {
  const mirror = mirrors[i];
  if (runAttempt(`[${i + 3}/4] Thu mirror du phong: ${mirror}`, {
    ELECTRON_MIRROR: mirror,
    force_no_cache: 'true'
  })) process.exit(0);
}

const finalState = inspectInstall();
console.error('\nKHONG CAI DUOC ELECTRON BINARY.');
console.error(`Electron: ${electronVersion} | Node dang chay installer: ${process.version}`);
console.error(`Can co binary va runtime Windows x64 day du trong: ${electronDist}, cung voi ${pathTxt} va ${distVersion}.`);
console.error(`Tinh trang cuoi: ${finalState.reason}`);
console.error('Neu log cho thay download thanh cong nhung dist thieu file, kiem tra antivirus/Windows Smart App Control.');
console.error('Neu log bao DNS/ECONNRESET/ETIMEDOUT/HTTP, kiem tra Internet, proxy, firewall hoac mirror.');
process.exit(1);
