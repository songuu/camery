import { describe, expect, it } from 'vitest';
import { captureEpisodeDeliveryServiceBoundary } from '../src/episode-delivery-service.js';
import { captureEpisodeRenderPlanServiceBoundary } from '../src/episode-render-plan-service.js';
import { EpisodeRenderPlanApplication } from '../src/episode-render-plan-application.js';
import { captureEpisodeRightsLedgerServiceBoundary } from '../src/episode-rights-ledger-service.js';
import { EpisodeRightsLedgerApplication } from '../src/episode-rights-ledger-application.js';
import { captureEpisodeAigcLabelServiceBoundary } from '../src/episode-aigc-label-service.js';
import { EpisodeAigcLabelApplication } from '../src/episode-aigc-label-application.js';
import { captureEpisodeReleaseGateServiceBoundary } from '../src/episode-release-gate-service.js';
import { EpisodeReleaseGateApplication } from '../src/episode-release-gate-application.js';
import { captureEpisodeFilingPackageServiceBoundary } from '../src/episode-filing-package-service.js';
import { EpisodeFilingPackageApplication } from '../src/episode-filing-package-application.js';
import { captureEpisodeReleaseTrialServiceBoundary } from '../src/episode-release-trial-service.js';
import { EpisodeReleaseTrialApplication } from '../src/episode-release-trial-application.js';

const DIGEST = 'a'.repeat(64);
const EP = { id: 'ep_01', version: 1 };
const REN = { id: 'ren_01', version: 1 };
const SCOPE = { tenantId: 'tenant-1', projectId: 'project-1', authorId: 'actor-1' };
const ACTOR = { id: 'actor-1', role: 'reviewer' };

describe('Episode service boundaries and application ports', () => {
  it('captures frozen unresolved service boundaries across all episode handoff domains', () => {
    const delivery = captureEpisodeDeliveryServiceBoundary({
      contractVersion: 1,
      operation: 'episode_delivery_submission',
      requestKey: 'del-1',
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      format: 'fcpxml',
      action: 'submit_for_review',
      reason: 'Check delivery',
      authorization: 'not_evaluated',
      dispatch: 'not_requested',
      meaning: 'episode_delivery_submission_command_declaration_only',
    });
    expect(delivery.receipt.state).toBe('unresolved');
    expect(Object.isFrozen(delivery)).toBe(true);

    const render = captureEpisodeRenderPlanServiceBoundary({
      contractVersion: 1,
      operation: 'episode_render_plan_submission',
      requestKey: 'ren-1',
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      action: 'hold',
      reason: 'Await FFmpeg worker',
      authorization: 'not_evaluated',
      dispatch: 'not_requested',
      meaning: 'render_plan_submission_command_declaration_only',
    });
    expect(render.receipt.state).toBe('unresolved');

    const rights = captureEpisodeRightsLedgerServiceBoundary({
      contractVersion: 1,
      operation: 'episode_rights_ledger_submission',
      requestKey: 'rig-1',
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      action: 'submit_for_legal_review',
      reason: 'Legal check',
      authorization: 'not_evaluated',
      dispatch: 'not_requested',
      meaning: 'rights_ledger_submission_command_declaration_only',
    });
    expect(rights.receipt.state).toBe('unresolved');

    const aigc = captureEpisodeAigcLabelServiceBoundary({
      contractVersion: 1,
      operation: 'episode_aigc_label_submission',
      requestKey: 'aigc-1',
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      action: 'submit_for_verification',
      reason: 'AIGC verify',
      authorization: 'not_evaluated',
      dispatch: 'not_requested',
      meaning: 'aigc_label_submission_command_declaration_only',
    });
    expect(aigc.receipt.state).toBe('unresolved');

    const gate = captureEpisodeReleaseGateServiceBoundary({
      contractVersion: 1,
      operation: 'episode_release_gate_submission',
      requestKey: 'gate-1',
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      action: 'hold',
      reason: 'Gate review',
      authorization: 'not_evaluated',
      dispatch: 'not_requested',
      meaning: 'release_gate_submission_command_declaration_only',
    });
    expect(gate.receipt.state).toBe('unresolved');

    const filing = captureEpisodeFilingPackageServiceBoundary({
      contractVersion: 1,
      operation: 'episode_filing_package_submission',
      requestKey: 'fil-1',
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      documentKinds: ['storyboardBook', 'shotTable', 'dialogueBook', 'registrationMaterials', 'rightsLedger', 'aigcLabel'],
      reason: 'Filing check',
      authorization: 'not_evaluated',
      dispatch: 'not_requested',
      meaning: 'filing_package_submission_command_declaration_only',
    });
    expect(filing.receipt.state).toBe('unresolved');

    const trial = captureEpisodeReleaseTrialServiceBoundary({
      contractVersion: 1,
      operation: 'episode_release_trial_deployment',
      requestKey: 'tri-1',
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      state: 'blocked',
      reason: 'Not ready for trial',
      authorization: 'not_evaluated',
      dispatch: 'not_requested',
      meaning: 'release_trial_deployment_command_declaration_only',
    });
    expect(trial.receipt.state).toBe('unresolved');
  });

  it('enforces authorization, idempotent replay, conflict detection, and receipt binding in episode applications', async () => {
    function makeStore<T extends { requestKey: string; requestDigest: string }>(buildReceipt: (cmd: never, digest: string) => T) {
      const map = new Map<string, T>();
      return {
        async read(_scope: typeof SCOPE, key: string) {
          return map.get(key) ?? null;
        },
        async submit(_scope: typeof SCOPE, cmd: never, digest: string) {
          const r = buildReceipt(cmd, digest);
          map.set(r.requestKey, r);
          return r;
        },
      };
    }

    const auth = { async authorize() { return ACTOR; } };
    const badAuth = { async authorize() { return { id: '', role: '' }; } };

    // RenderPlanApplication
    const renderCmd = {
      contractVersion: 1,
      operation: 'episode_render_plan_submission',
      requestKey: 'rp-1',
      sourceDigest: DIGEST,
      episode: EP,
      rendition: REN,
      action: 'hold',
      reason: 'Render hold',
      authorization: 'not_evaluated',
      dispatch: 'not_requested',
      meaning: 'render_plan_submission_command_declaration_only',
    } as const;
    const renderStore = makeStore((_c, d) => ({
      contractVersion: 1 as const, operation: 'episode_render_plan_submission' as const, requestKey: 'rp-1',
      requestDigest: d, sourceDigest: DIGEST, episode: EP, rendition: REN,
      state: 'accepted' as const, authorization: 'verified' as const, serverRevision: '1', meaning: 'render_plan_service_receipt' as const,
    }));
    const renderApp = new EpisodeRenderPlanApplication(auth, renderStore);
    const r1 = await renderApp.submit({ scope: SCOPE, command: renderCmd });
    expect(r1.state).toBe('accepted');
    expect(await renderApp.submit({ scope: SCOPE, command: renderCmd })).toEqual(r1);
    await expect(renderApp.submit({ scope: SCOPE, command: { ...renderCmd, reason: 'Different' } })).rejects.toMatchObject({ code: 'CONFLICT' });
    await expect(new EpisodeRenderPlanApplication(badAuth, renderStore).submit({ scope: SCOPE, command: renderCmd })).rejects.toMatchObject({ code: 'CONFLICT' });

    // RightsLedgerApplication
    const rightsCmd = {
      contractVersion: 1, operation: 'episode_rights_ledger_submission', requestKey: 'rl-1', sourceDigest: DIGEST,
      episode: EP, rendition: REN, action: 'hold', reason: 'Rights hold', authorization: 'not_evaluated',
      dispatch: 'not_requested', meaning: 'rights_ledger_submission_command_declaration_only',
    } as const;
    const rightsStore = makeStore((_c, d) => ({
      contractVersion: 1 as const, operation: 'episode_rights_ledger_submission' as const, requestKey: 'rl-1',
      requestDigest: d, sourceDigest: DIGEST, episode: EP, rendition: REN,
      state: 'accepted' as const, authorization: 'verified' as const, serverRevision: '1', meaning: 'rights_ledger_service_receipt' as const,
    }));
    const rightsApp = new EpisodeRightsLedgerApplication(auth, rightsStore);
    const rl1 = await rightsApp.submit({ scope: SCOPE, command: rightsCmd });
    expect(rl1.state).toBe('accepted');
    expect(await rightsApp.submit({ scope: SCOPE, command: rightsCmd })).toEqual(rl1);

    // AigcLabelApplication
    const aigcCmd = {
      contractVersion: 1, operation: 'episode_aigc_label_submission', requestKey: 'ag-1', sourceDigest: DIGEST,
      episode: EP, rendition: REN, action: 'hold', reason: 'AIGC hold', authorization: 'not_evaluated',
      dispatch: 'not_requested', meaning: 'aigc_label_submission_command_declaration_only',
    } as const;
    const aigcStore = makeStore((_c, d) => ({
      contractVersion: 1 as const, operation: 'episode_aigc_label_submission' as const, requestKey: 'ag-1',
      requestDigest: d, sourceDigest: DIGEST, episode: EP, rendition: REN,
      state: 'accepted' as const, authorization: 'verified' as const, serverRevision: '1', meaning: 'aigc_label_service_receipt' as const,
    }));
    const aigcApp = new EpisodeAigcLabelApplication(auth, aigcStore);
    expect((await aigcApp.submit({ scope: SCOPE, command: aigcCmd })).state).toBe('accepted');

    // ReleaseGateApplication
    const gateCmd = {
      contractVersion: 1, operation: 'episode_release_gate_submission', requestKey: 'rg-1', sourceDigest: DIGEST,
      episode: EP, rendition: REN, action: 'hold', reason: 'Gate hold', authorization: 'not_evaluated',
      dispatch: 'not_requested', meaning: 'release_gate_submission_command_declaration_only',
    } as const;
    const gateStore = makeStore((_c, d) => ({
      contractVersion: 1 as const, operation: 'episode_release_gate_submission' as const, requestKey: 'rg-1',
      requestDigest: d, sourceDigest: DIGEST, episode: EP, rendition: REN,
      state: 'accepted' as const, authorization: 'verified' as const, serverRevision: '1', meaning: 'release_gate_service_receipt' as const,
    }));
    const gateApp = new EpisodeReleaseGateApplication(auth, gateStore);
    expect((await gateApp.submit({ scope: SCOPE, command: gateCmd })).state).toBe('accepted');

    // FilingPackageApplication
    const filingCmd = {
      contractVersion: 1, operation: 'episode_filing_package_submission', requestKey: 'fp-1', sourceDigest: DIGEST,
      episode: EP, rendition: REN,
      documentKinds: ['storyboardBook', 'shotTable', 'dialogueBook', 'registrationMaterials', 'rightsLedger', 'aigcLabel'],
      reason: 'Filing check', authorization: 'not_evaluated', dispatch: 'not_requested',
      meaning: 'filing_package_submission_command_declaration_only',
    } as const;
    const filingStore = makeStore((_c, d) => ({
      contractVersion: 1 as const, operation: 'episode_filing_package_submission' as const, requestKey: 'fp-1',
      requestDigest: d, sourceDigest: DIGEST, episode: EP, rendition: REN,
      state: 'accepted' as const, authorization: 'verified' as const, serverRevision: '1', meaning: 'filing_package_service_receipt' as const,
    }));
    const filingApp = new EpisodeFilingPackageApplication(auth, filingStore);
    expect((await filingApp.submit({ scope: SCOPE, command: filingCmd })).state).toBe('accepted');

    // ReleaseTrialApplication
    const trialCmd = {
      contractVersion: 1, operation: 'episode_release_trial_deployment', requestKey: 'rt-1', sourceDigest: DIGEST,
      episode: EP, rendition: REN, state: 'blocked', reason: 'Trial blocked', authorization: 'not_evaluated',
      dispatch: 'not_requested', meaning: 'release_trial_deployment_command_declaration_only',
    } as const;
    const trialStore = makeStore((_c, d) => ({
      contractVersion: 1 as const, operation: 'episode_release_trial_deployment' as const, requestKey: 'rt-1',
      requestDigest: d, sourceDigest: DIGEST, episode: EP, rendition: REN,
      state: 'accepted' as const, authorization: 'verified' as const, serverRevision: '1', meaning: 'release_trial_deployment_service_receipt' as const,
    }));
    const trialApp = new EpisodeReleaseTrialApplication(auth, trialStore);
    expect((await trialApp.submit({ scope: SCOPE, command: trialCmd })).state).toBe('accepted');
  });
});
