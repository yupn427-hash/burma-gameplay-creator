# Agent Team Execution Lifecycle

This document describes the actual Agent Team execution lifecycle for the Burma Gameplay Creator repository, adhering strictly to .github/agents/PROJECT.md and .github/agents/specialist-registry.json.

## 1. Task Submission
- The project owner or user submits a specific, scoped task or maintenance request.
- The task defines the desired outcome, acceptance criteria, and constraints.

## 2. Chief Coordination
- The Chief/Coordinator analyzes the task, inspects the repository structure, and reviews relevant project context and specialist registries.
- The Chief produces a concise plan, identifies risks, determines applicable specialist routing (such as Research, Database, or DevOps), and establishes acceptance criteria.

## 3. Developer Implementation
- The Developer implements the approved scope using verified repository contracts and existing patterns.
- The Developer performs safe local preflight checks (such as builds, linter checks, and unit tests) and repairs any evidenced failures within the approved scope.

## 4. Independent QA Validation
- The Independent Reviewer runs parallel review tracks.
- The QA track independently verifies acceptance criteria, test evidence, and regression safety against the repository source of truth.

## 5. Security Review
- The Security track of the Independent Reviewer independently inspects the exact diff for secrets, trust boundaries, authorization boundaries, secure data handling, and unsafe operational instructions.

## 6. PR Creation and Owner Approval
- Once all preflight checks and independent reviews pass successfully, a dedicated branch and Pull Request are created.
- The project owner reviews the PR. Merge and production deployment occur only upon explicit owner authorization and passing CI gates.
