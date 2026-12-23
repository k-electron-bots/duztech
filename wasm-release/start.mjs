import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('./build/',import.meta.url));
const load=async url=>JSON.parse(await readFile(url));
const expected=await load(new URL('./release.json',import.meta.url));
const got=await load(join(root,'build-ok.json'));
if(JSON.stringify(got)!==JSON.stringify(expected))throw Error('Wrong release build');
const pin=await load(join(root,'release-pins.json'));
const stage=join(root,'stage');
Object.assign(process.env,{
 DUZ_PREVIEW_NATIVE_ROOT:join(stage,'game'),
 DUZ_PREVIEW_NATIVE_MANIFEST:join(stage,'server-allowlist.json'),
 DUZ_PREVIEW_NATIVE_MANIFEST_SHA256:pin.serverAllowlistSha256,
 DUZ_PREVIEW_DEFAULT_CONFIG:join(stage,'default-map.json'),
 DUZ_PREVIEW_DEFAULT_CONFIG_SHA256:pin.defaultMapSha256,
 DUZ_PREVIEW_BROWSER_ROOT:join(stage,'browser'),
 DUZ_PREVIEW_BROWSER_MANIFEST:join(stage,'browser','manifest.json'),
 DUZ_PREVIEW_BROWSER_MANIFEST_SHA256:pin.browserManifestSha256,
 DUZ_PREVIEW_LOBBY_MANIFEST:join(root,'lobby-manifest.json'),
 DUZ_PREVIEW_LOBBY_MANIFEST_SHA256:pin.lobbyManifestSha256,
});
await import(new URL('./build/render-start.mjs',import.meta.url));
