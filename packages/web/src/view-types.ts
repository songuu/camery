import type { SourceList, SourcePage, SourceSummary,SourceImportPreview,SourcePreflightV1 } from '@camery/ingest/contracts';
import type {ReactNode} from 'react';
export type UploadFormat = 'novel' | 'epub' | 'mobi' | 'pdf' | 'docx' | 'fountain' | 'csv' | 'tsv';
export interface SourcePreviewSelection {
  readonly file:File; readonly projectId:string; readonly format:UploadFormat; readonly value:SourceImportPreview;
}
export type BibleStartSource = Pick<SourcePage,'documentId'|'title'|'kind'|'revision'|'sourceDigest'|'totalCharacters'> & {
  readonly preflightSelection?: {readonly unitCount:number;readonly ranges:ReadonlyArray<Readonly<SourcePreflightV1['selectedRanges'][number]>>};
};
export interface WorkbenchProps {
  readonly embedded?: boolean;
  readonly onQuickNavigate?: (destination: 'project-guide' | 'development') => void;
  readonly novelImportRecovery?:((file:File|null)=>ReactNode)|undefined;
  readonly sourceDirectory?:ReactNode;
  readonly sourcePreflight?:ReactNode;
  readonly sourcePreview?:SourcePreviewSelection|null;
  readonly onPreview?: (file:File)=>void;
  readonly connected: boolean;
  readonly projectId: string;
  readonly projects: readonly { id: string; canImport: boolean }[];
  readonly sources: SourceList | null;
  readonly page: SourcePage | null;
  readonly format: UploadFormat;
  readonly busy: string | null;
  readonly progress: number | null;
  readonly error: string | null;
  readonly message: string | null;
  readonly canImport: boolean;
  readonly onConnect: (token: string) => void;
  readonly onDisconnect: () => void;
  readonly onProject: (id: string) => void;
  readonly onFormat: (format: UploadFormat) => void;
  readonly onFile: (file: File, append: boolean) => void;
  readonly onOpen: (source: SourceSummary) => void;
  readonly onRead: (offset: number) => void;
  readonly onPrevious: () => void;
  readonly onCheckpoint: () => void;
  readonly onMore: () => void;
}
