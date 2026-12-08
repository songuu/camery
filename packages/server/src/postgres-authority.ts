const allowedOptions=new Set(['ssl','sslmode','sslcert','sslkey','sslrootcert','sslpassword','sslnegotiation','application_name','connect_timeout']);

/** pg query parameters can override URL host/user. Compare explicit authorities with a fixed connection-option allowlist. */
export function explicitPostgresAuthority(value:string){
  const url=new URL(value),seen=new Set<string>();
  if(!['postgres:','postgresql:'].includes(url.protocol)||!url.hostname||!url.username||url.pathname.length<=1||url.hash)throw new Error('Invalid explicit PostgreSQL authority');
  for(const [key] of url.searchParams){if(!allowedOptions.has(key)||seen.has(key))throw new Error('Invalid PostgreSQL connection option');seen.add(key);}
  return {user:decodeURIComponent(url.username),host:decodeURIComponent(url.hostname).toLowerCase(),port:url.port||'5432',database:decodeURI(url.pathname.slice(1))};
}
