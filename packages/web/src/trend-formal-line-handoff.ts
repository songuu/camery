import type {TrendReviewSourceText} from '@camery/ir/trend-review-sources';
import type {LineCommentNavigation,LineCommentNavigationReference} from './line-comment-navigation.js';
import {trendFormalSourceFromLine,trendFormalSourceHeadMatches,trendFormalSourceTextQuery,trendFormalSourceTextMatches} from './trend-formal-source-handoff.js';

/** The existing observed_formal_line reference is shared by discussion and literal research, without carrying text. */
export type TrendFormalLineNavigation=LineCommentNavigation;
export function trendFormalLineHeadMatches(reference:LineCommentNavigationReference,head:{projectId:string;snapshotRevision:number;writeVersion:number}):boolean{
  return trendFormalSourceHeadMatches(trendFormalSourceFromLine(reference),head);
}
export function trendFormalLineTextQuery(reference:LineCommentNavigationReference,start=0,end?:number){
  return trendFormalSourceTextQuery(trendFormalSourceFromLine(reference),start,end);
}
export function trendFormalLineTextMatches(reference:LineCommentNavigationReference,value:TrendReviewSourceText):boolean{
  return trendFormalSourceTextMatches(trendFormalSourceFromLine(reference),value);
}
