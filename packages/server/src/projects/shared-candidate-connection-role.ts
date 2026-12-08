import type {Pool} from 'pg';
import {ProjectIdentityError} from './contracts.js';

/** Catalog-only resolution is trustworthy only when this LOGIN cannot create objects in that catalog or any other schema. */
export async function verifySharedCandidateConnection(pool:Pool):Promise<void>{
  try{
    const result=await pool.query<{allowed:boolean}>(`SELECT session_user OPERATOR(pg_catalog.=) current_user
      AND pg_catalog.current_schemas(true) OPERATOR(pg_catalog.=) ARRAY['pg_catalog']::pg_catalog.name[]
      AND NOT pg_catalog.has_database_privilege(pg_catalog.current_database(),'CREATE,CONNECT WITH GRANT OPTION,TEMPORARY WITH GRANT OPTION')
      AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_namespace n WHERE n.nspowner OPERATOR(pg_catalog.=) r.oid OR pg_catalog.has_schema_privilege(n.oid,'CREATE,USAGE WITH GRANT OPTION')) AS allowed
      FROM pg_catalog.pg_roles r WHERE r.rolname OPERATOR(pg_catalog.=) current_user`);
    if(result.rows.length!==1||result.rows[0]?.allowed!==true)throw new Error();
  }catch{throw new ProjectIdentityError('STORAGE_FAILED','restricted shared connection');}
}
