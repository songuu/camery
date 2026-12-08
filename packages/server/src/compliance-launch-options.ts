import type {Policy} from '@camery/compliance';
import type {PostgresPrecheckStore,ScanRun} from '@camery/compliance/node';
import type {PostgresScreenplayStore} from '@camery/script/screenplay/node';
export interface ComplianceLaunchPreset {readonly policy:Policy;readonly execution:ScanRun['execution'];readonly label:string}
export interface ComplianceLaunchOptions {readonly tenantId:string;readonly projectId:string;readonly authorId:string;readonly startsEnabled:boolean;readonly store:Pick<PostgresPrecheckStore,'read'|'start'>;readonly scripts:Pick<PostgresScreenplayStore,'read'>;readonly presetFor:(projectId:string)=>ComplianceLaunchPreset|null}
