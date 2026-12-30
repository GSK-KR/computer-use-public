#!/usr/bin/env node
// Native Linux and macOS browser transport; existing runner retains targeting, write locks and evidence rules.
import {spawn, spawnSync} from 'node:child_process';
import {readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, openSync, closeSync, unlinkSync} from 'node:fs';
import {join, resolve, dirname} from 'node:path';
import {createServer} from 'node:net';
import {homedir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {loadPathConfig} from './lib/path_config.mjs';
const scripts = dirname(fileURLToPath(import.meta.url));
const config = loadPathConfig();
const isMac = process.platform === 'darwin';
const macChrome = ['/Applications',join(homedir(),'Applications')].map(d=>join(d,'Google Chrome.app/Contents/MacOS/Google Chrome'));
const delay = ms => new Promise(r => setTimeout(r, ms));
const emit = value => console.log(JSON.stringify(value));
const read = file => {try {return JSON.parse(readFileSync(file,'utf8'));} catch {return null;}};
function owned(s, dir) {
  if (!s?.pid || !s?.port) return false;
  if (isMac) { // /proc 이 없어 ps 로 본다. 경로의 한글은 조합 방식이 다를 수 있어 맞춘 뒤 비교한다.
    const line=` ${String(spawnSync('ps',['-ww','-o','command=','-p',String(s.pid)],{encoding:'utf8'}).stdout||'').trim()} `.normalize('NFC');
    return [`--user-data-dir=${dir}`,`--remote-debugging-port=${s.port}`].every(flag=>line.includes(` ${flag.normalize('NFC')} `));
  }
  try {const args=readFileSync(`/proc/${s.pid}/cmdline`,'utf8').split('\0');
    const has = flag => args.includes(flag) || (args.length === 2 && ` ${args[0]} `.includes(` ${flag} `));
    return has(`--user-data-dir=${dir}`) && has(`--remote-debugging-port=${s.port}`);
  } catch {return false;}
}
async function version(port) {
  try {const r=await fetch(`http://127.0.0.1:${port}/json/version`,{signal:AbortSignal.timeout(1000)});return r.ok ? await r.json() : null;} catch {return null;}
}
async function freePort(requested) {
  const server=createServer();
  await new Promise((ok,no)=>{server.once('error',no);server.listen(requested || 0,'127.0.0.1',ok);});
  const port=server.address().port;await new Promise(r=>server.close(r));return port;
}
let lock;let ownsLock=false;let requestFile;
try {
  const input=JSON.parse(readFileSync(0,'utf8'));const req=input.request;
  const name=req.profile || 'default';
  if (!/^[a-zA-Z0-9_-]{1,64}$/.test(name)) throw Error('Profile name must contain letters, digits, _ or -.');
  if (req.profileDir) throw Error('Use --profile NAME; external/general Chrome profiles are not controlled.');
  const root=join(config.stateDirWsl,'chrome-profiles');mkdirSync(root,{recursive:true,mode:0o700});
  if (req.action==='profiles' || (req.action==='profile' && (!req.arg1 || req.arg1==='list'))) {
    emit({ok:true,platform:isMac?'mac':'linux',profiles:readdirSync(root,{withFileTypes:true}).filter(d=>d.isDirectory()).map(d=>d.name)});process.exit(0);
  }
  if (req.action==='profile') throw Error('Profiles are created on first use: web pages --profile NAME.');
  const dir=join(root,name);mkdirSync(dir,{recursive:true,mode:0o700});
  // Serialize profile start and command so a concurrent launch cannot reuse a wrong browser.
  lock=join(dir,'.cu-command-lock');const fd=openSync(lock,'wx',0o600);ownsLock=true;closeSync(fd);
  if (req.action === 'unpin') {
    const pin=join(dir,'cu-target.json');if(existsSync(pin))unlinkSync(pin);
    emit({ok:true,profile:name,unpinned:true});
  } else {
  const stateFile=join(dir,'cu-browser.json');let state=read(stateFile);
  if (!(owned(state,dir) && await version(state.port))) {
    if (input.noAutostart || process.env.CU_CHROME_CDP_AUTOSTART==='0') throw Error('Dedicated Chrome is not running.');
    if (owned(state,dir)) throw Error('Dedicated Chrome is still starting or unresponsive; retry without killing other browsers.');
    const port=await freePort(input.port ? Number(input.port) : 0);
    const chrome=process.env.CU_CHROME_PATH || (isMac ? macChrome.find(existsSync) || macChrome[0] : '/usr/bin/google-chrome');
    if (!existsSync(chrome)) throw Error('Google Chrome is not installed; set CU_CHROME_PATH to a Chrome binary.');
    const log=openSync(join(dir,'chrome.log'),'a',0o600);
    const args=[`--user-data-dir=${dir}`,`--remote-debugging-port=${port}`,'--remote-debugging-address=127.0.0.1','--no-first-run','--no-default-browser-check'];
    if(process.env.CU_HEADLESS==='1') args.push('--headless=new');
    args.push('about:blank');const child=spawn(chrome,args,{detached:true,stdio:['ignore',log,log]});
    await new Promise((ok,no)=>{child.once('spawn',ok);child.once('error',no);});child.unref();closeSync(log);
    state={pid:child.pid,port,profile:name};writeFileSync(stateFile,JSON.stringify(state),{mode:0o600});
    let ready=false;
    for(let i=0;i<100;i++){if(owned(state,dir) && await version(port)){ready=true;break;}await delay(100);}
    if(!ready) throw Error('Dedicated Chrome did not start; inspect its chrome.log.');
  }
  const target=read(join(dir,'cu-target.json'));
  const pinned=!req.url && target?.pid===state.pid ? target.targetId : undefined;
  requestFile=join(dir,`request-${process.pid}.json`);
  writeFileSync(requestFile,JSON.stringify({...req,port:state.port,targetId:req.targetId || pinned,profile:name,stateDir:config.stateDirWsl,shotsDir:config.shotsDirWsl}),{mode:0o600});
  const result=spawnSync(process.execPath,[join(scripts,'chrome_cdp_runner.mjs'),requestFile],{encoding:'utf8',maxBuffer:128*1024*1024,timeout:900000});
  const lines=String(result.stdout||'').trim().split('\n');let parsed;
  for(const line of lines.reverse()){try{parsed=JSON.parse(line);break;}catch{}}
  if(parsed?.ok && parsed.targetId) writeFileSync(join(dir,'cu-target.json'),JSON.stringify({pid:state.pid,targetId:parsed.targetId}),{mode:0o600});
  if(result.stdout) process.stdout.write(result.stdout);
  if(result.stderr) process.stderr.write(result.stderr);
  if(result.error) emit({ok:false,error:result.error.message});
  process.exitCode=result.status ?? 1;
  }
} catch(e) {emit({ok:false,error:e.message});process.exitCode=1;}
finally {if(requestFile && existsSync(requestFile))unlinkSync(requestFile);if(ownsLock && lock && existsSync(lock))unlinkSync(lock);}
