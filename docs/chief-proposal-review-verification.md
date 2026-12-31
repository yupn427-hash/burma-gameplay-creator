# Chief Proposal Review Checkpoint Verification

This document outlines the concise, factual verification procedure for confirming the correct operation of the Chief proposal review checkpoint, roadmap and maintenance proposal ID acceptance, checkpoint persistence, and documentation-only patch export and validation.

## 1. Overview

The AI Agent Team workflow evaluates agent proposals via the Chief agent, generating review checkpoints (`agent-chief-review.json`). These checkpoints record proposal decisions, proposal IDs, acceptance rationales, and execution constraints.

## 2. Proposal ID Acceptance Rules

- **Roadmap Proposals**: Must specify recognized roadmap stage identifiers and align with project scope and risk tiers. Routine proposals may be deferred or accepted based on task complexity; owner-review proposals are strictly rejected unless explicitly approved in authorized owner review lanes.
- **Maintenance Proposals**: Follow structured ID naming conventions. Routine maintenance tasks are evaluated for safety, file count limits (maximum 5 files), and diff semantics before acceptance or rejection.
- **Unreviewed Proposal Handling**: Any proposal requiring owner review (e.g., auth, secrets, permissions, destructive changes, billing, production deployment configuration) must be explicitly rejected with a clear rationale.

## 3. Checkpoint Persistence Validation

The Chief review checkpoint script (`.github/agents/chief-proposal-review-checkpoint.mjs`) validates and persists review artifacts:
1. **Artifact Inspection**: Downloads and verifies the structured JSON review output (`agent-chief-review.json`) generated during the agent run.
2. **Schema & Field Verification**: Confirms that required metadata fields, proposal decisions, and rationale notes are present and well-formed.
3. **Issue Comment / Persistence**: Posts or updates structured checkpoint data to the originating issue or logs persistence state securely without exposing secrets.

## 4. Documentation-Only Patch Export and Validation

- **Patch Export**: Generated patches are exported as inert data files (`/tmp/agent.patch`) with accompanying SHA-256 checksums.
- **Low-Risk Policy Verification**: Automated workflows inspect changed files to ensure compliance with the strict file count limit (maximum 5 files) and path constraints (e.g., documentation-only or approved agent queue scripts).
- **Evidence Requirement**: No test results or check passes are claimed unless directly supported by workflow execution evidence and GitHub Actions verification logs.

## 5. Scope & Safety Constraints

- Modifications are strictly limited to approved documentation paths (`docs/chief-proposal-review-verification.md`).
- Source code, `.github/workflows`, secrets, auth, database schema, and deployment configurations remain strictly untouched.
