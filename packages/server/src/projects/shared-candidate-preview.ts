import type {StoryboardPackage} from '@camery/ir';
import type {SharedCandidateSourceKind,SharedCandidateSource} from '@camery/ir/shared-candidates';
import type {VersionProjectKey} from '@camery/versioning/node';

/** Internal owner-resolved preview only. Contains native data and must never be returned as a public network DTO. */
export interface SharedCandidatePreview{
  scope:{tenantId:string;projectId:string};subjectId:string;target:VersionProjectKey;head:StoryboardPackage;
  binding:{candidateId:string;sourceKind:SharedCandidateSourceKind;sourceState:SharedCandidateSource['state'];status:'candidate';managed:true;baseRevision:number;currentSnapshotRevision:number;currentWriteVersion:number;previewRevision:number;proof:string};
  blockingReasons:string[];
}
export interface SharedCandidatePreviewInput{
  subject:unknown;projectId:string;candidateId:string;sourceKind:SharedCandidateSourceKind;
  command?:{expectedSnapshotRevision:number;expectedWriteVersion:number};
}
