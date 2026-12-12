---
name: finishing-a-development-branch
description: Finishing a development branch, preparing a PR or validating a release. Завершение ветки и откат.
---

# Prepare integration and rollback

Resolve the intended target and its current tip. Inspect unique commits, the three-dot diff, working tree and generated outputs. Classify unrelated edits before integration. Keep the source branch reachable.

Rehearse the combined result away from user edits when permitted. A new base invalidates integration evidence. Re-run relevant checks, confirm independent review and any manual requirements on the actual candidate. For distributions, rebuild twice, compare hashes and run from a fresh install. Verify migration and rollback against disposable state.

Separate local preparation, publication, deployment and cleanup. Confirm authority for each external action. After publication check the remote object ID and download digest. A successful upload alone does not verify installed behaviour.

## Example

The base gains a migration after the branch passed. Run an upgrade on a throwaway copy of old data with the new integration. Verify the count and simulate rollback before recommending merge.

## Evidence

Report target, candidate, proof, outstanding observations, reversible recovery step and actual publication status. Retain the prior package until rollback has been demonstrated.

For formal acceptance, use the sibling verification-before-completion/scripts/acceptance.mjs with the contract described in [the acceptance guide](../verification-before-completion/references/acceptance.md).
