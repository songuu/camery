import {fileURLToPath} from 'node:url';
import {loadMethodPack} from '@camery/methods/node';
import {ShotCardCatalog} from './shot-card-catalog.js';

/** Installer-owned content only. Source and built API entries use their matching bundled content paths. */
export async function loadInstalledShotCards(){
  const source=new URL(import.meta.url).pathname.endsWith('.ts'),directory=fileURLToPath(new URL(source?'../../../../method-packs/shot-cards/':'./content/method-packs/shot-cards/',import.meta.url));
  return new ShotCardCatalog(await loadMethodPack(directory));
}
