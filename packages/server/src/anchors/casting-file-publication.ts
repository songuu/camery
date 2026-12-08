import {open,realpath,stat,lstat,link,unlink,type FileHandle} from 'node:fs/promises';
import type {BigIntStats} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {ProjectApplicationError} from '../projects/intent-contracts.js';

function fail(detail:string):never{throw new ProjectApplicationError('STORAGE_FAILED','casting complete media publication '+detail);}
function code(error:unknown):unknown{try{if(error&&typeof error==='object'){const value=Object.getOwnPropertyDescriptor(error,'code');if(value&&'value'in value)return value.value;}}catch{/* Native diagnostics never leave this boundary. */}return undefined;}
function inside(root:string,file:string){const relative=path.relative(root,file);return relative!==''&&relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative);}
function identity(a:BigIntStats,b:BigIntStats){return a.ino>0n&&a.dev>=0n&&a.ino===b.ino&&a.dev===b.dev;}
/** Publish complete captured bytes without replacing any existing destination; caller must re-read and prove its SHA. */
export async function publishCastingFile(file:string,inputBytes:Uint8Array,root:string,signal:AbortSignal):Promise<void>{
  if(!path.isAbsolute(root)||!path.isAbsolute(file)||!inside(root,file)||!(inputBytes instanceof Uint8Array)||inputBytes.byteLength<1||inputBytes.byteLength>67_108_864)fail('bounded installed destination');const bytes=Buffer.from(inputBytes),temporary=path.join(path.dirname(file),`.camery-${randomUUID()}.partial`);
  let handle:FileHandle|undefined,owned:BigIntStats|undefined,failed=false,failure:unknown,cleanupFailed=false;
  try{
    signal.throwIfAborted();handle=await open(temporary,'wx',0o600);owned=await handle.stat({bigint:true});if(!owned.isFile()||owned.ino<=0n||owned.dev<0n)fail('staging identity');
    const opened=await realpath(temporary);if(!inside(root,opened)||!identity(owned,await stat(opened,{bigint:true})))fail('opened staging path');
    await handle.writeFile(bytes,{signal});signal.throwIfAborted();await handle.sync();await handle.close();handle=undefined;signal.throwIfAborted();
    const current=await lstat(temporary,{bigint:true}),parent=await realpath(path.dirname(file));if(!current.isFile()||current.isSymbolicLink()||!identity(owned,current)||current.size!==BigInt(bytes.length)||!(parent===root||inside(root,parent))||!inside(root,await realpath(temporary)))fail('complete owned staging');
    try{await link(temporary,file);}catch(problem){if(code(problem)!=='EEXIST')throw problem;}
  }catch(problem){failed=true;failure=problem;}
  finally{
    if(handle)try{await handle.close();}catch{cleanupFailed=true;}
    if(owned)try{const actual=await lstat(temporary,{bigint:true});if(actual.isFile()&&!actual.isSymbolicLink()&&identity(owned,actual)&&inside(root,await realpath(temporary)))await unlink(temporary);else cleanupFailed=true;}catch(problem){if(code(problem)!=='ENOENT')cleanupFailed=true;}
  }
  if(failed){if(signal.aborted)signal.throwIfAborted();if(failure instanceof ProjectApplicationError)throw failure;fail('write unavailable');}if(cleanupFailed)fail('owned staging cleanup');signal.throwIfAborted();
}
