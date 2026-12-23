import {createHash,createDecipheriv} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdir,readFile,rm,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {applyReleaseOverlay,refreshCorrespondingSource} from './release-overlays.mjs';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('.',import.meta.url));
const build=join(root,'build');
const clean=()=>rm(build,{recursive:true,force:true});
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const pin=JSON.parse(await readFile(join(root,'release.json')));
async function unpack(e,file,localKey){
  const sealed=await readFile(join(root,file));
  if(sealed.length!==e.sealedBytes||hash(sealed)!==e.sealedSha256)throw Error('Envelope digest mismatch');
  const path=process.env.RENDER==='true'?'/etc/secrets/duz-release-'+e.sealedSha256.slice(0,12)+'.key':localKey;
  if(!path)throw Error('Missing release key file');
  const key=(await readFile(path,'utf8')).trim();
  if(!/^[a-f0-9]{64}$/.test(key))throw Error('Wrong release key format');
  const d=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),sealed.subarray(0,12),{authTagLength:16});
  d.setAAD(Buffer.from('duztech-release-v1:'+e.sha256));d.setAuthTag(sealed.subarray(-16));
  const bytes=Buffer.concat([d.update(sealed.subarray(12,-16)),d.final()]);
  if(bytes.length!==e.bytes||hash(bytes)!==e.sha256)throw Error('Release digest mismatch');
  return bytes;
}
async function artifact(){
  if(process.env.RENDER!=='true'&&process.env.DUZ_LOCAL_BASE_ARCHIVE)return readFile(process.env.DUZ_LOCAL_BASE_ARCHIVE);
  return unpack(pin,'release.sealed',process.env.DUZ_RELEASE_KEY_FILE);
}

try{
  await clean();await mkdir(build,{recursive:true});
  const archive=await artifact();
  if(archive.length!==pin.bytes||hash(archive)!==pin.sha256)throw Error('Release digest mismatch');
  const run=(exe,args,cwd=build)=>execFileSync(exe,args,{cwd,stdio:'inherit'});
  const p=join(build,'release.tgz');await writeFile(p,archive,{mode:0o600});
  run('tar',['xzf',p,'--no-same-owner']);await rm(p);
  const inner=JSON.parse(await readFile(join(build,'release-pins.json')));
  const runtime=join(build,'runtime.tar.gz');
  if(hash(await readFile(runtime))!==inner.runtimeSha256)throw Error('Runtime digest mismatch');
  const stage=join(build,'stage');await mkdir(stage);
  run('tar',['xzf',runtime,'--strip-components=1','--no-same-owner','-C',stage]);await rm(runtime);
  for(const [index,e] of (pin.overlays??[]).entries()){
    if(!/^overlay-[a-f0-9]{12}\.sealed$/.test(e.file)||e.file!==`overlay-${e.sealedSha256.slice(0,12)}.sealed`)throw Error('Invalid overlay name');
    await applyReleaseOverlay(build,await unpack(e,e.file,index===0?process.env.DUZ_OVERLAY_KEY_FILE:process.env.DUZ_RIFLE_KEY_FILE));
  }
  if(pin.sourceSha256)await refreshCorrespondingSource(build,pin.sourceSha256,run);
  run('sha256sum',['-c','SHA256SUMS','--quiet'],stage);
  run('sha256sum',['-c','lobby.SHA256SUMS','--quiet']);
  const deps=execFileSync('ldd',[join(stage,'game','xash')],{encoding:'utf8'});
  if(deps.includes('not found'))throw Error('Native host is missing a release dependency');
  run('npm',['ci','--prefix','lobby','--omit=dev','--ignore-scripts','--no-audit','--no-fund']);
  await writeFile(join(build,'build-ok.json'),JSON.stringify(pin));
  console.log(`Verified WASM release, ${pin.approvedVisuals} independently reviewed visuals.`);
}catch(error){await clean();console.error('WASM build failed:',error.name, error.message.includes('digest mismatch')?error.message:'check the private release input, native dependencies, and build logs');process.exit(1);}
