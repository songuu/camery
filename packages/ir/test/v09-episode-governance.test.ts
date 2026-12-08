import { describe, expect, it } from 'vitest';
import {
  applyEpisodeApprovalDecision,
  approvalRecordMatchesGate,
  prepareEpisodeApprovalAuditEvent,
  prepareEpisodeApprovalNotification,
  prepareEpisodeApprovalSubmission,
  prepareEpisodeApprovalTemplate,
  EpisodeApprovalServiceReceiptSchema,
} from '../src/episode-approval-record.js';
import {
  EpisodeDeliveryReportSchema,
  EpisodeDeliveryServiceReceiptSchema,
  EpisodeDeliverySubmissionCommandSchema,
  renderEpisodeDeliveryManifest,
  renderEpisodeEdl,
  renderEpisodeFcpXml,
  renderEpisodeOtio,
  type EpisodeDeliveryReport,
} from '../src/episode-delivery.js';
import {
  EpisodeRenderPlanServiceReceiptSchema,
  EpisodeRenderPlanSubmissionCommandSchema,
  prepareEpisodeRenderPlan,
} from '../src/episode-render-plan.js';
import {
  EpisodeRightsLedgerSchema,
  EpisodeRightsLedgerServiceReceiptSchema,
  EpisodeRightsLedgerSubmissionCommandSchema,
  renderEpisodeRightsCsv,
  type EpisodeRightsLedger,
} from '../src/episode-rights-ledger.js';
import {
  EpisodeAigcLabelSchema,
  EpisodeAigcLabelServiceReceiptSchema,
  EpisodeAigcLabelSubmissionCommandSchema,
  renderEpisodeAigcCsv,
  type EpisodeAigcLabel,
} from '../src/episode-aigc-label.js';
import {
  EpisodeReleaseGateServiceReceiptSchema,
  EpisodeReleaseGateSubmissionCommandSchema,
  prepareEpisodeReleaseGate,
} from '../src/episode-release-gate.js';
import {
  EpisodeFilingPackageServiceReceiptSchema,
  EpisodeFilingPackageSubmissionCommandSchema,
  prepareEpisodeFilingPackage,
} from '../src/episode-filing-package.js';
import {
  EpisodeReleasePrepEvidenceCommandSchema,
  EpisodeReleasePrepEvidenceReceiptSchema,
  prepareEpisodeReleasePrep,
  renderEpisodeReleasePrepCsv,
} from '../src/episode-release-prep.js';
import {
  EpisodeReleaseTrialDeploymentCommandSchema,
  EpisodeReleaseTrialDeploymentReceiptSchema,
  prepareEpisodeReleaseTrial,
  renderEpisodeReleaseTrialCsv,
} from '../src/episode-release-trial.js';
import {
  prepareEpisodeDemoSandbox,
  renderEpisodeDemoSandboxCsv,
} from '../src/episode-demo-sandbox.js';
import { fixtureId } from './fixtures.js';

const DIGEST = 'a'.repeat(64);
const EVIDENCE = 'b'.repeat(64);
const EP = { id: fixtureId('ep_gov'), version: 1 };
const REN = { id: fixtureId('ren_gov'), version: 1 };
const ZERO = { numerator: '0', denominator: '1' };
const FOUR = { numerator: '4', denominator: '1' };

function makeDeliveryReport(): EpisodeDeliveryReport {
  const shot = { id: fixtureId('sh_gov_1'), version: 1 };
  const scene = { id: fixtureId('sc_gov_1'), version: 1 };
  const take = { id: fixtureId('tk_gov_1'), version: 1 };
  return EpisodeDeliveryReportSchema.parse({
    contractVersion: 1,
    ruleVersion: 'episode-delivery-declarations-v1',
    sourceDigest: DIGEST,
    episode: EP,
    rendition: REN,
    timing: 'planned',
    entries: [
      {
        shot,
        take,
        assetId: 'asset-video-1',
        assetVersion: 1,
        timelineStart: 0,
        timelineEnd: 4,
        sourceIn: 0,
        sourceOut: 4,
        rateNumerator: 1,
        rateDenominator: 1,
        audioPolicy: 'keep',
      },
    ],
    omissions: [{ shot: fixtureId('sh_gov_2'), take: null, reason: 'planned_or_exact_source_unavailable' }],
    picture: {
      contractVersion: 1,
      ruleVersion: 'episode-declared-assembly-v1',
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      timing: 'planned',
      total: FOUR,
      shots: [
        {
          shot,
          scene,
          order: 1,
          start: ZERO,
          end: FOUR,
          duration: FOUR,
          basis: 'planned',
          declaredDurationDifference: null,
          summary: {
            adopted: 1,
            candidate: 0,
            rejected: 0,
            declaredMedia: FOUR,
            gap: ZERO,
            overlap: ZERO,
            plannedOnly: ZERO,
            sourceIssues: ZERO,
            invalidIntervals: 0,
            outsideClips: 0,
          },
          bands: 1,
          adoptedStillDeclarations: 1,
          head: { active: 1, planned: 0, sourceProblems: 0, policies: ['keep'] },
          tail: { active: 1, planned: 0, sourceProblems: 0, policies: ['keep'] },
        },
      ],
      seams: [],
      emptyScenes: [],
      counts: {
        shots: 1,
        noAdoptedTakes: 0,
        rawGaps: 0,
        rawOverlaps: 0,
        plannedOnly: 0,
        sourceProblems: 0,
        invalidIntervals: 0,
        outsideClips: 0,
        hasStillWithoutAdoptedTakes: 0,
        adoptedTakes: 1,
        candidateTakes: 0,
        rejectedTakes: 0,
      },
      timeAggregation: 'exact_per_shot_no_cross_rate_sums',
      audioCoverage: 'take_policy_seams_only_no_cues',
      subtitleCoverage: 'not_read',
      mediaProof: 'not_loaded',
      meaning: 'complete_episode_declaration_assembly_only',
    },
    sound: null,
    subtitles: null,
    mediaProof: 'not_loaded',
    deliveryReady: false,
    meaning: 'declaration_export_only_not_editable_delivery',
  });
}

function makeRightsLedger(): EpisodeRightsLedger {
  return EpisodeRightsLedgerSchema.parse({
    contractVersion: 1,
    ruleVersion: 'episode-rights-ledger-v1',
    sourceDigest: DIGEST,
    episode: EP,
    rendition: REN,
    rows: [
      {
        reference: { id: 'ref-1', version: 1 },
        asset: { id: 'asset-1', version: 1 },
        mode: 'actual',
        purpose: 'keyframe',
        controls: '=formula_guard',
        mustNotControl: 'face_identity',
        origin: 'generated',
        consentRef: 'consent-001',
        status: 'declared_consent_reference',
        usage: 'visual',
      },
    ],
    unresolved: ['ref-2/1'],
    legalReview: 'not_signed',
    mediaProof: 'not_loaded',
    meaning: 'rights_declaration_ledger_only',
  });
}

function makeAigcLabel(): EpisodeAigcLabel {
  return EpisodeAigcLabelSchema.parse({
    contractVersion: 1,
    ruleVersion: 'episode-aigc-label-v1',
    sourceDigest: DIGEST,
    episode: EP,
    rendition: REN,
    rows: [
      {
        asset: { id: 'asset-1', version: 1 },
        mediaType: 'video',
        origin: 'generated',
        label: 'aigc_source_declared',
        consentRef: '+consent',
        references: [{ id: 'ref-1', version: 1, purpose: 'output' }],
      },
    ],
    unresolved: [],
    verification: 'not_run',
    legalReview: 'not_signed',
    mediaProof: 'not_loaded',
    meaning: 'aigc_label_declaration_only',
  });
}

describe('v0.9 episode governance, delivery, approval, and release declaration pipeline', () => {
  it('renders FCPXML, EDL, OTIO, and JSON manifest declarations from EpisodeDeliveryReport', () => {
    const delivery = makeDeliveryReport();
    const fcpxml = renderEpisodeFcpXml(delivery);
    expect(fcpxml).toContain('<fcpxml version="1.10">');
    expect(fcpxml).toContain('asset-video-1');
    expect(fcpxml).toContain('deliveryReady=false');

    const edl = renderEpisodeEdl(delivery);
    expect(edl).toContain('TITLE: CAMERY DECLARATION');
    expect(edl).toContain('DELIVERY_READY=false');

    const otio = JSON.parse(renderEpisodeOtio(delivery));
    expect(otio.OTIO_SCHEMA).toBe('0.17');
    expect(otio.metadata.deliveryReady).toBe(false);
    expect(otio.tracks[0].children).toHaveLength(1);

    const manifest = JSON.parse(renderEpisodeDeliveryManifest(delivery));
    expect(manifest.deliveryReady).toBe(false);

    // Command and receipt schemas parse cleanly
    const cmd = EpisodeDeliverySubmissionCommandSchema.parse({
      contractVersion: 1,
      operation: 'episode_delivery_submission',
      requestKey: 'del-1',
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      format: 'fcpxml',
      action: 'submit_for_review',
      reason: 'Check delivery declarations',
      authorization: 'not_evaluated',
      dispatch: 'not_requested',
      meaning: 'episode_delivery_submission_command_declaration_only',
    });
    expect(cmd.format).toBe('fcpxml');
    expect(
      EpisodeDeliveryServiceReceiptSchema.parse({
        contractVersion: 1,
        operation: 'episode_delivery_submission',
        requestKey: 'del-1',
        requestDigest: EVIDENCE,
        sourceDigest: DIGEST,
        episode: EP,
        rendition: REN,
        state: 'accepted',
        authorization: 'verified',
        serverRevision: '1',
        meaning: 'episode_delivery_service_receipt',
      }).serverRevision,
    ).toBe('1');
  });

  it('chains render plan -> release gate -> approval workflow -> filing -> release prep -> trial -> demo sandbox', () => {
    const delivery = makeDeliveryReport();
    const rights = makeRightsLedger();
    const aigc = makeAigcLabel();

    // CSV formula neutralization on rights & AIGC exports
    expect(renderEpisodeRightsCsv(rights)).toContain(`"'=formula_guard"`);
    expect(renderEpisodeAigcCsv(aigc)).toContain(`"'+consent"`);

    // Render plan
    const render = prepareEpisodeRenderPlan({
      delivery,
      sound: null,
      subtitles: null,
      mediaObserved: false,
      audioBytesObserved: false,
      authorizationRecorded: false,
      ffmpegConnected: false,
    });
    expect(render.ready).toBe(false);
    expect(render.blockers.length).toBeGreaterThanOrEqual(5);

    // Release gate & scope mismatch guard
    const gate = prepareEpisodeReleaseGate({ delivery, render, rights, aigc });
    expect(gate.releaseReady).toBe(false);
    expect(gate.blockers).toHaveLength(9);
    expect(() =>
      prepareEpisodeReleaseGate({ delivery, render, rights: { ...rights, sourceDigest: EVIDENCE }, aigc }),
    ).toThrow('different source scope');

    // Approval template, prerequisite enforcement, notification state transitions, submission & audit
    const template = prepareEpisodeApprovalTemplate(gate);
    expect(approvalRecordMatchesGate(template, gate)).toBe(true);
    expect(prepareEpisodeApprovalNotification(template)).toMatchObject({ state: 'ready', key: 'scriptFinal' });

    // Out-of-order decision (directorReview before scriptFinal) rejected
    expect(() =>
      applyEpisodeApprovalDecision(template, {
        sourceDigest: DIGEST,
        episode: EP,
        rendition: REN,
        key: 'directorReview',
        state: 'approved',
        actorId: 'dir-1',
        role: 'director',
        reason: 'Too early',
        recordedAt: '2026-12-08T10:00:00.000Z',
        evidenceDigest: EVIDENCE,
      }),
    ).toThrow('requires scriptFinal');

    // Sequential approvals -> complete notification
    let rec = template;
    const steps = [
      ['scriptFinal', 'ed-1', 'script-editor', 'approved'],
      ['directorReview', 'dir-1', 'director', 'approved'],
      ['producerBudget', 'prod-1', 'producer', 'waived'],
      ['legalSignoff', 'leg-1', 'legal', 'approved'],
      ['designPartner', 'dp-1', 'design-partner', 'approved'],
      ['runtimeAcceptance', 'ops-1', 'runtime-owner', 'approved'],
    ] as const;
    for (const [key, actorId, role, state] of steps) {
      rec = applyEpisodeApprovalDecision(rec, {
        sourceDigest: DIGEST,
        episode: EP,
        rendition: REN,
        key,
        state,
        actorId,
        role,
        reason: `Decision for ${key}`,
        recordedAt: '2026-12-08T10:00:00.000Z',
        evidenceDigest: EVIDENCE,
      });
    }
    expect(prepareEpisodeApprovalNotification(rec)).toMatchObject({ state: 'complete', key: null });

    // Rejected decision produces blocked notification
    const rejectedRec = applyEpisodeApprovalDecision(template, {
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      key: 'scriptFinal',
      state: 'rejected',
      actorId: 'ed-1',
      role: 'script-editor',
      reason: 'Needs revision',
      recordedAt: '2026-12-08T10:00:00.000Z',
      evidenceDigest: EVIDENCE,
    });
    expect(prepareEpisodeApprovalNotification(rejectedRec)).toMatchObject({ state: 'blocked', key: 'scriptFinal' });

    // Duplicate decision rejected
    expect(() =>
      applyEpisodeApprovalDecision(rejectedRec, {
        sourceDigest: DIGEST,
        episode: EP,
        rendition: REN,
        key: 'scriptFinal',
        state: 'approved',
        actorId: 'ed-1',
        role: 'script-editor',
        reason: 'Retry',
        recordedAt: '2026-12-08T10:00:00.000Z',
        evidenceDigest: EVIDENCE,
      }),
    ).toThrow('already recorded');

    const subCmd = prepareEpisodeApprovalSubmission(rec, 'app-req-1', '1');
    expect(subCmd.operation).toBe('episode_approval_submit');
    const audit = prepareEpisodeApprovalAuditEvent(rec, 'submission_prepared');
    expect(audit.actorId).toBe('ed-1');
    expect(
      EpisodeApprovalServiceReceiptSchema.parse({
        contractVersion: 1,
        operation: 'episode_approval_submit',
        requestKey: 'app-req-1',
        requestDigest: EVIDENCE,
        sourceDigest: DIGEST,
        episode: EP,
        rendition: REN,
        state: 'accepted',
        serverRevision: '1',
        authorization: 'verified',
        auditEventDigest: EVIDENCE,
        receivedAt: '2026-12-08T10:05:00.000Z',
        meaning: 'approval_service_receipt',
      }).authorization,
    ).toBe('verified');

    // Filing package -> release prep -> trial -> demo sandbox + CSV exports
    const filing = prepareEpisodeFilingPackage({ delivery, rights, aigc });
    expect(filing.documents).toHaveLength(6);
    expect(() => prepareEpisodeFilingPackage({ delivery, rights: { ...rights, sourceDigest: EVIDENCE }, aigc })).toThrow();

    const prepWithoutApproval = prepareEpisodeReleasePrep({ filing });
    expect(prepWithoutApproval.blockers.some(b => b.code === 'APPROVAL_RECORD_MISSING')).toBe(true);
    const prepWithApproval = prepareEpisodeReleasePrep({ filing, approval: rec });
    expect(prepWithApproval.blockers.some(b => b.code === 'APPROVAL_FORMAL_RECEIPT_MISSING')).toBe(true);
    expect(renderEpisodeReleasePrepCsv(prepWithApproval)).toContain('containerImage');

    const trial = prepareEpisodeReleaseTrial(prepWithApproval);
    expect(trial.ready).toBe(false);
    expect(renderEpisodeReleaseTrialCsv(trial)).toContain('RELEASE_PREP_BLOCKED');

    const sandbox = prepareEpisodeDemoSandbox(prepWithApproval);
    expect(sandbox.ready).toBe(false);
    expect(renderEpisodeDemoSandboxCsv(sandbox)).toContain('SAMPLE_PROJECT_NOT_LOADED');

    // Validate remaining submission & receipt schemas
    expect(
      EpisodeRenderPlanSubmissionCommandSchema.safeParse({
        contractVersion: 1, operation: 'episode_render_plan_submission', requestKey: 'r1', sourceDigest: DIGEST,
        episode: EP, rendition: REN, action: 'hold', reason: 'Wait', authorization: 'not_evaluated', dispatch: 'not_requested',
        meaning: 'render_plan_submission_command_declaration_only',
      }).success,
    ).toBe(true);
    expect(
      EpisodeRenderPlanServiceReceiptSchema.safeParse({
        contractVersion: 1, operation: 'episode_render_plan_submission', requestKey: 'r1', requestDigest: EVIDENCE, sourceDigest: DIGEST,
        episode: EP, rendition: REN, state: 'unresolved', authorization: 'not_evaluated', serverRevision: null,
        meaning: 'render_plan_service_receipt',
      }).success,
    ).toBe(true);
    expect(
      EpisodeRightsLedgerSubmissionCommandSchema.safeParse({
        contractVersion: 1, operation: 'episode_rights_ledger_submission', requestKey: 'rl1', sourceDigest: DIGEST,
        episode: EP, rendition: REN, action: 'hold', reason: 'Wait', authorization: 'not_evaluated', dispatch: 'not_requested',
        meaning: 'rights_ledger_submission_command_declaration_only',
      }).success,
    ).toBe(true);
    expect(
      EpisodeRightsLedgerServiceReceiptSchema.safeParse({
        contractVersion: 1, operation: 'episode_rights_ledger_submission', requestKey: 'rl1', requestDigest: EVIDENCE, sourceDigest: DIGEST,
        episode: EP, rendition: REN, state: 'unresolved', authorization: 'not_evaluated', serverRevision: null,
        meaning: 'rights_ledger_service_receipt',
      }).success,
    ).toBe(true);
    expect(
      EpisodeAigcLabelSubmissionCommandSchema.safeParse({
        contractVersion: 1, operation: 'episode_aigc_label_submission', requestKey: 'a1', sourceDigest: DIGEST,
        episode: EP, rendition: REN, action: 'hold', reason: 'Wait', authorization: 'not_evaluated', dispatch: 'not_requested',
        meaning: 'aigc_label_submission_command_declaration_only',
      }).success,
    ).toBe(true);
    expect(
      EpisodeAigcLabelServiceReceiptSchema.safeParse({
        contractVersion: 1, operation: 'episode_aigc_label_submission', requestKey: 'a1', requestDigest: EVIDENCE, sourceDigest: DIGEST,
        episode: EP, rendition: REN, state: 'unresolved', authorization: 'not_evaluated', serverRevision: null,
        meaning: 'aigc_label_service_receipt',
      }).success,
    ).toBe(true);
    expect(
      EpisodeReleaseGateSubmissionCommandSchema.safeParse({
        contractVersion: 1, operation: 'episode_release_gate_submission', requestKey: 'g1', sourceDigest: DIGEST,
        episode: EP, rendition: REN, action: 'hold', reason: 'Wait', authorization: 'not_evaluated', dispatch: 'not_requested',
        meaning: 'release_gate_submission_command_declaration_only',
      }).success,
    ).toBe(true);
    expect(
      EpisodeReleaseGateServiceReceiptSchema.safeParse({
        contractVersion: 1, operation: 'episode_release_gate_submission', requestKey: 'g1', requestDigest: EVIDENCE, sourceDigest: DIGEST,
        episode: EP, rendition: REN, state: 'unresolved', authorization: 'not_evaluated', serverRevision: null,
        meaning: 'release_gate_service_receipt',
      }).success,
    ).toBe(true);
    expect(
      EpisodeFilingPackageSubmissionCommandSchema.safeParse({
        contractVersion: 1, operation: 'episode_filing_package_submission', requestKey: 'f1', sourceDigest: DIGEST,
        episode: EP, rendition: REN,
        documentKinds: ['storyboardBook', 'shotTable', 'dialogueBook', 'registrationMaterials', 'rightsLedger', 'aigcLabel'],
        reason: 'Filing check', authorization: 'not_evaluated', dispatch: 'not_requested',
        meaning: 'filing_package_submission_command_declaration_only',
      }).success,
    ).toBe(true);
    expect(
      EpisodeFilingPackageServiceReceiptSchema.safeParse({
        contractVersion: 1, operation: 'episode_filing_package_submission', requestKey: 'f1', requestDigest: EVIDENCE, sourceDigest: DIGEST,
        episode: EP, rendition: REN, state: 'unresolved', authorization: 'not_evaluated', serverRevision: null,
        meaning: 'filing_package_service_receipt',
      }).success,
    ).toBe(true);
    expect(
      EpisodeReleasePrepEvidenceCommandSchema.safeParse({
        contractVersion: 1, operation: 'episode_release_prep_evidence', requestKey: 'p1', sourceDigest: DIGEST,
        episode: EP, rendition: REN, kind: 'artifact', evidenceDigest: EVIDENCE, state: 'verified', reason: 'Check',
        authorization: 'not_evaluated', dispatch: 'not_requested', meaning: 'release_prep_evidence_command_declaration_only',
      }).success,
    ).toBe(true);
    expect(
      EpisodeReleasePrepEvidenceReceiptSchema.safeParse({
        contractVersion: 1, operation: 'episode_release_prep_evidence', requestKey: 'p1', requestDigest: EVIDENCE, sourceDigest: DIGEST,
        episode: EP, rendition: REN, state: 'unresolved', authorization: 'not_evaluated', serverRevision: null,
        meaning: 'release_prep_evidence_service_receipt',
      }).success,
    ).toBe(true);
    expect(
      EpisodeReleaseTrialDeploymentCommandSchema.safeParse({
        contractVersion: 1, operation: 'episode_release_trial_deployment', requestKey: 't1', sourceDigest: DIGEST,
        episode: EP, rendition: REN, state: 'blocked', reason: 'Not ready',
        authorization: 'not_evaluated', dispatch: 'not_requested', meaning: 'release_trial_deployment_command_declaration_only',
      }).success,
    ).toBe(true);
    expect(
      EpisodeReleaseTrialDeploymentReceiptSchema.safeParse({
        contractVersion: 1, operation: 'episode_release_trial_deployment', requestKey: 't1', requestDigest: EVIDENCE, sourceDigest: DIGEST,
        episode: EP, rendition: REN, state: 'unresolved', authorization: 'not_evaluated', serverRevision: null,
        meaning: 'release_trial_deployment_service_receipt',
      }).success,
    ).toBe(true);
  });
});
