import {readTrendIntakeLocalConfig,type TrendIntakeLocalDeployment} from './local-config.js';

export type TrendIntakeMcpDeployment=TrendIntakeLocalDeployment;
/** Trusted local subprocess configuration only. No default identity, credential issuance, DDL or network listener. */
export async function readTrendIntakeMcpConfig(env:Record<string,string|undefined>):Promise<Readonly<TrendIntakeMcpDeployment>|null>{
  return readTrendIntakeLocalConfig(env,'MCP');
}
