import type {CrewQuestion,CrewQuestionPage,CrewQuestionQuery,CrewSummary,CrewTaskPage,CrewTaskQuery} from '@camery/ir/crew';
import type {PostgresCollaborationStore} from '@camery/agents/node';
import type {CrewQuestionRecordPort} from './question-record-application.js';
import type {CrewIssueReadPort} from './issues-application.js';

export interface CrewScope{tenantId:string;projectId:string;subjectId:string}
export interface CrewReadStore{
  summary(scope:CrewScope):Promise<CrewSummary>;
  tasks(scope:CrewScope,query:CrewTaskQuery):Promise<CrewTaskPage>;
  questions(scope:CrewScope,query:CrewQuestionQuery):Promise<CrewQuestionPage>;
  question(scope:CrewScope,taskId:string,questionId:string):Promise<CrewQuestion>;
}
export interface CrewOptions{readonly tenantId:string;readonly reads:CrewReadStore;readonly collaboration:Pick<PostgresCollaborationStore,'answerQuestion'>;readonly questionRecords?:CrewQuestionRecordPort;readonly issues?:CrewIssueReadPort}
export class CrewError extends Error{
  override readonly name='CrewError';
  constructor(readonly code:'INVALID_INPUT'|'NOT_FOUND'|'CONFLICT'|'UNAVAILABLE'|'STORAGE_FAILED'){super(`Crew operation failed (${code})`);}
}
