import {gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile,rename} from 'node:fs/promises';
import {dirname,join} from 'node:path';
const hash=x=>createHash('sha256').update(x).digest('hex');
const safe=x=>typeof x==='string'&&(/^[a-zA-Z0-9._-]+(?:\/[a-zA-Z0-9._-]+)*$/).test(x)&&!x.split('/').some(p=>p==='.'||p==='..')&&(x.startsWith('stage/')||['load-assets.mjs','release-pins.json'].includes(x));
export async function applyReleaseOverlay(build, bytes){
 const p=JSON.parse(gunzipSync(bytes,{maxOutputLength:6_000_000}));
 if(p.version!==1||!Array.isArray(p.patches)||!p.patches.length||p.patches.length>100)throw Error('Invalid release overlay manifest');
 const covered=new Set(), ready=[];
 for(const e of p.patches){
  if(!safe(e.path)||covered.has(e.path)||!(/^[a-f0-9]{64}$/).test(e.sha256)||typeof e.data!=='string')throw Error('Invalid release overlay path');
  covered.add(e.path);const path=join(build,e.path),data=Buffer.from(e.data,'base64');
  if(hash(data)!==e.sha256)throw Error('Overlay payload digest mismatch');
  let prior;try{prior=await readFile(path);}catch(error){if(error.code!=='ENOENT')throw error;}
  if((prior?hash(prior):null)!==e.old)throw Error('Overlay baseline digest mismatch');
  ready.push({path,data});
 }
 for(const {path,data} of ready){await mkdir(dirname(path),{recursive:true});const temp=path+'.overlay-temp';await writeFile(temp,data,{flag:'wx',mode:0o600});await rename(temp,path);}
}

export async function refreshCorrespondingSource(build, expected, run){
 const sourceDir=join(build,'source-refresh'), file=join(build,'dev-source','corresponding-source.tar.gz');
 const {copyFile,readdir,rm}=await import('node:fs/promises');
 await mkdir(sourceDir);run('tar',['xzf',file,'--no-same-owner','-C',sourceDir]);
 const root=join(sourceDir,'source'), served=join(build,'stage','browser','wss-bundle.js');
 await copyFile(served,join(root,'project','exact-served-browser-shell.js'));
 const files=(await readdir(root,{recursive:true,withFileTypes:true})).filter(e=>e.isFile()).map(e=>join(e.parentPath??e.path,e.name).slice(root.length+1)).filter(x=>x!=='SHA256SUMS').sort();
 const lines=[];for(const name of files)lines.push(`${hash(await readFile(join(root,name)))}  ${name}\n`);
 await writeFile(join(root,'SHA256SUMS'),lines.join(''));run('sha256sum',['-c','SHA256SUMS','--quiet'],root);
 const next=join(sourceDir,'repacked.tar');run('tar',['--sort=name','--format=gnu','--mtime=@0','--owner=0','--group=0','--numeric-owner','-cf',next,'source'],sourceDir);
 run('gzip',['-n','-9',next],sourceDir);const data=await readFile(next+'.gz'),actual=hash(data);
 if(expected!==actual){
  if(process.env.DUZ_LOCAL_SOURCE_PROBE==='1'&&process.env.RENDER!=='true')console.log(`Local source probe SHA-256: ${actual}`);
  throw Error('Source archive digest mismatch');
 }
 await rename(next+'.gz',file);const pinFile=join(build,'release-pins.json'),pin=JSON.parse(await readFile(pinFile));pin.sourceSha256=actual;
 await writeFile(pinFile,JSON.stringify(pin,null,2)+'\n');await rm(sourceDir,{recursive:true});
}
