import {projectCommandJson,projectCommandDigest} from './project-command-data.js';
/** Original native JSON, without a projection or a truncated summary. */
export function continuityValueBytes(value:unknown){const data=Buffer.from(projectCommandJson(value,67108864,'continuity native full value'),'utf8');return {data,reference:{encoding:'base64url-json-utf8' as const,digest:projectCommandDigest(value,67108864,'continuity native full value digest'),byteLength:data.length}};}
