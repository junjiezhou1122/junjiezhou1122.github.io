---
layout: post
title: "Experiments: Six Rounds of Multi-Agent Handoff and Peer-Trace Retrieval (R1–R6)"
description: "Complete round-by-round experimental record covering 7,158 rollouts across self-constructed stateful tool benchmarks (R1–R4) and external Handoff Debt / SWE-bench Verified relays (R5–R6), including sample counts, token accounting, paired tests, failure cases, and reproduction notes."
lang: en
date: 2026-12-08 11:00:00 +0800
permalink: /exps/peer-trajectory-handoffs/
tags:
  - multi-agent
  - handoffs
  - trajectories
  - swe-bench
categories:
  - experiments
---

This page is the full experimental log accompanying **[When Should Agents Search Their Teammates' Traces? Evidence Access in Multi-Agent Handoffs](/blog/2026/when-should-agents-search-teammates-traces/)**. It documents every round's design, arms, sample structure (independent tasks vs. rollouts, pilot vs. scale-up, self-constructed vs. external original vs. external controlled variant), models, token definitions, paired statistics, concrete failure cases, and limitations.

---

## 1. Master Inventory Across Rounds 1–6

Across all six rounds, we ran **7,158 receiver rollouts** (**6,818** on self-constructed stateful benchmarks in Rounds 1–4; **340** on real repository-execution tasks from external [Handoff Debt](https://github.com/anjilab/agent-handoff-debt) / [SWE-bench Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified) in Rounds 5–6).

```text
Round | Benchmark Source & Type                    | Tasks (Indep.) | Rollouts | Models Evaluated
------+--------------------------------------------+----------------+----------+----------------------------------------
R1    | Self-constructed frozen handoffs           | 84 (48+36)     | 2,004    | Qwen3.5-4B, Qwen3.5-9B, hetero 4B->9B
      | (CodeCollabBench + WorkBenchCollab)        |                | (+168 T) |
R2    | Self-constructed active 2-wave collab      | 95 (40+30+25)  | 1,670    | Qwen3.5-4B, Qwen3.5-9B, Qwen2.5-7B
      | (LiveCodeCollab + LiveWorkBenchCollab)     |                | (+205 S) |
R3    | Self-constructed fixed-(T_A, G_B) causal   | 84 (48 R1+36)  | 1,548    | Qwen3.5-4B, Qwen3.5-9B, Qwen2.5-7B,
      | (R1 replays + GoalVisBench + 6->24 sweep)  |                | (+216 B) | hetero 4B->9B
R4    | Self-constructed navigable references      | 72 (48+24 new) | 1,596    | Qwen3.5-4B, Qwen3.5-9B, Qwen2.5-7B,
      | (R3/R1 suites + NavFailBench)              |                | (+204 B) | hetero 4B->9B
R5    | External Handoff Debt / SWE-bench Verified | 12 verified    | 264      | Qwen3.5-35B-A3B, Qwen3.5-9B
      | Pilot (6) -> Scale-Up (12); T1 Orig (144)  | across 5 repos | (+48 B)  | (strictly separated T1 vs T2)
      | strictly separate from T2 Controlled (120) |                |          |
R6    | External Handoff Debt / SWE-bench Verified | 8 diag probe;  | 76       | Qwen3.5-9B (single model)
      | Phase 1 Diag (16) + Phase 2 Paired (60)    | 6 paired x 2T  | (+14 B)  | (strict shared K=4 peer-call budget)
------+--------------------------------------------+----------------+----------+----------------------------------------
TOTAL | 4 self-constructed + 2 external rounds     | —              | 7,158    | 4 open-weight models across 2 families
```

### Exact Token-Accounting Definitions by Round

Token counts are **never** compared blindly across rounds with different protocols; each round uses an explicit accounting rule:

- **Round 1:** Receiver tokens plus Peer A handoff or Q&A tokens (the frozen Phase-1 Peer A trace is shared identically across all arms for each task).
- **Round 2:** Combined Wave-1 + Wave-2 end-to-end tokens across both agents, including all active push and bidirectional Q&A calls.
- **Rounds 3–4:** `mean_total_tokens = mean_recv_tokens + mean_handoff_tokens`. Peer A's goal-aware handoff, self-search, or LLM-citation handoff generation tokens are charged explicitly; deterministic zero-LLM manifests incur `0` Peer A LLM tokens.
- **Rounds 5–6:** `total_tokens_incl_peer = recv_total_tokens + peer_handoff_tokens + peer_qa_tokens` (full A+B accounting). Published `upstream_structured_notes` in Round 5 Track 1 come precomputed from `kc-academy/handoff-debt` and are therefore reported as `0` local peer tokens (annotated as precomputed).

---

## 2. Round 1: Frozen Handoffs (Self-Constructed)

**Benchmarks:** `CodeCollabBench` (48 benign multi-module Python tasks across 5 regimes: `anticipated_handoff`, `shared_budgeted`, `unanticipated_incidental`, `epistemic_error_audit`, `long_noisy`) and `WorkBenchCollab` (36 tasks across 3 regimes built directly on MIT-licensed [WorkBench](https://github.com/olly-styles/WorkBench): `wb_aligned`, `wb_unanticipated`, `wb_noisy_audit`).

**Arms:** `no_peer`, `comm_handoff_free`, `comm_handoff_structured`, `comm_interactive_qa` (frozen Peer A holding full trace), `traj_search_only`, `traj_search_structured`, `comm_plus_traj_search`, `comm_plus_traj_verify`, `traj_full_dump`.

**Key Paired Results (`4B + 9B`, exact McNemar):**

- **Unanticipated dense fields (`WorkBenchCollab`, `n=72`):** `traj_search_only` (`79.2%` strict) beat `comm_handoff_structured` (`48.6%`) by **+30.6 pp** (p = 3 × 10⁻⁶; content +45.8 pp, p < 10⁻⁸) and used **34%–39% fewer tokens** than `comm_interactive_qa`. Verified hybrid (`comm_plus_traj_verify`) beat `comm_interactive_qa` by **+12.5 pp** strict (p = 0.049).
- **Epistemic error audit (`CodeCollabBench`):** On `9B`, `traj_search_only` (`75.0%`) beat `comm_handoff_structured` (`66.7%`), `comm_interactive_qa` (`58.3%`), and unverified `comm_plus_traj_search` (`58.3%`). On `4B`, `comm_plus_traj_search` dropped to `33.3%`—below solo `no_peer` (`41.7%`).
- **Short aligned handoffs:** Direct trajectory search was **null** on accuracy while costing **1.5x–2.5x** more tokens than structured handoffs.

**Representative Failure Cases:**

- *Frozen Q&A confabulation (`wb_2c_noisy_audit_3`):* Peer A replied `customer_phone=NaN` even though the exact number appeared verbatim in Peer A's tool log; Receiver B accepted the answer without checking.
- *Unverified hybrid anchoring:* Across `32%–46%` of `comm_plus_traj_search` rollouts, Receiver B trusted Peer A's written red herring, made `0` trajectory calls, and edited the wrong file.

---

## 3. Round 2: Active Evolving Two-Wave Collaboration (Self-Constructed)

**Question:** Does Round 1 survive when both agents run concurrently across Wave 1 -> Wave 2 and state changes mid-flight?

**Benchmarks:** `LiveCodeCollab` (40 tasks across 4 regimes including `code_dual_evolution` and `code_coupled_active_edit`) and `LiveWorkBenchCollab` (30 standard tasks + 25 long/buried `27k–40k`-char stress tasks on WorkBench).

**Models:** `Qwen3.5-4B`, `Qwen3.5-9B`, `Qwen2.5-7B-Instruct` (**1,670 rollouts** + 205 two-wave streams).

```text
Regime / Slice                       | Live Bidir Comm   | Live Traj Search  | Live Traj Dump    | Exact McNemar (Bidir vs Search)
-------------------------------------+-------------------+-------------------+-------------------+--------------------------------
LiveCodeCollab (3 models, n=110)     | 73.6% (39.2k tok) | 55.5% (50.0k tok) | 80.9% (34.9k tok) | +18.18 pp, p = 0.00053
  - code_dual_evolution (n=30)       | 50.0% (stale 0%)  | 13.3% (stale 50%) | —                 | +36.67 pp, p = 0.00739
LiveWorkBench (Q3.5 4B+9B, n=60)     | 86.7%             | 90.0% (delta 93%) | 96.7% (26.8k tok) | -3.33 pp,  p = 0.791 (tie)
Long/Buried WB 27k-40k chars (n=25)  | 64.0% (102.6k)    | 92.0% (74.2k)     | —                 | -28.00 pp, p = 0.0391 (search wins)
```

**Failure Case:** On `code_dual_evolution`, naive BM25 search mixed Wave-1 and Wave-2 edits without recency weighting, causing Receiver B to commit stale Wave-1 values in **50.0%** of rollouts (`13.3%` pass). Conversely, on `27k–40k`-char WorkBench streams, repeated bidirectional clarifications re-prefilled Peer A's growing multi-wave context (`102.6k` tokens, `36%` side-effect errors).

---

## 4. Round 3: Goal Visibility Counterfactual (Self-Constructed)

**Question:** If Peer A sees Receiver B's **verbatim goal G<sub>B</sub>** before writing its handoff (with zero extra environment calls and zero hidden answers), does the retrieval advantage disappear?

**Setup:** Strictly fixed (task, T<sub>A</sub>, G<sub>B</sub>) bundles across 48 exact Round 1 trace replays + 36 new `GoalVisBench` tasks + a parametric 6 -> 24 subsystem compression-budget sweep (**1,548 rollouts**, 216 bundles; `Qwen3.5-4B`, `Qwen3.5-9B`, `Qwen2.5-7B-Instruct`, and hetero `4B -> 9B`).

![Rounds 1 to 4 self-constructed benchmark reversals](/assets/img/peer-trajectory/fig1_r1_r4_reversals.svg)

```text
Regime / Counterfactual (Fixed T_A)       | H_blind | H_aware | Self-Search | Traj Search | Key Statistical Test
------------------------------------------+---------+---------+-------------+-------------+-------------------------------
Named long trace (wb_long, Q3.5 n=24)     |  0.0%   | 83.3%   | 100% (9B)   |  75.0%      | H_aware vs blind +83.3pp p=2e-6
                                          |         | (20.7k) |             |  (78.8k)    | (refuted our pre-reg hypothesis)
Receiver-private key (wb_priv, Q3.5 n=24) | 25.0%   | 25.0%   |  0.0% (9B)  | 100.0%      | Search vs aware +75.0pp p=8e-6
Receiver-private key (all 3 mod, n=36)    | 19.4%   | 16.7%   |  0.0%       |  75.0%      | Search vs aware +58.3pp p=1e-6
24-subsystem cap cliff (9B, n=12)         | 75.0%   |  8.3%   | —           | 100.0%      | Search vs aware +91.7pp p=9.8e-4
Hetero 4B->9B named long (n=12)           |  0.0%   | 75.0%   | —           |  91.7%      | Weak sender flips ranking
Epistemic error audit (Q3.5, n=24)        | 62.5%   | 62.5%   | —           |  50.0%      | Goal visibility = 0.0 pp (p=1.0)
```

**Failure Cases:**

- *Compression-budget cutoff:* Scaling `code_receiver_private_context` from 6 to 24 subsystems caused `12/12` `H_aware` handoffs to hit the 1,024-token output cap mid-enumeration, dropping clue coverage from `88.9% (H_blind)` to `27.8% (H_aware)`.
- *Role-boundary confabulation (`Qwen2.5-7B-Instruct`):* Seeing G<sub>B</sub> mention tools Peer A did not have (Receiver B's Calendar/ticket file) caused `Qwen2.5-7B` Peer A to hallucinate having checked them and prune raw rows (`code_receiver_private_context` fell from `50.0%` blind to `8.3%` aware).

---

## 5. Round 4: Navigable References and Deterministic Manifests (Self-Constructed)

**Question:** Can a concise handoff with `[ref:step_k]` pointers retain search accuracy while cutting search cost—without oracle leakage?

**Setup:** **1,596 rollouts** + 204 bundles across 6 regimes (`48` fixed R3/R1 tasks + `24` new `NavFailBench` tasks) comparing `comm_handoff_strong`, `traj_search_only`, `ref_llm_only`, `ref_llm_plus_search`, `ref_manifest_only` (0 Peer A LLM tokens; deterministic `step_id`, `tool(args)`, top-level dict keys only—zero interior values), `ref_manifest_step` (keys stripped), and `ref_manifest_plus_search`.

```text
Regime (Symmetric Qwen3.5 4B+9B, n=24)  | Strong H | Search Only | Ref-LLM Only | Manifest Only | Manifest+Search
----------------------------------------+----------+-------------+--------------+---------------+----------------
code_private_24sub (24 subsystems)      | 20.8%    | 100% 19.1k  | 100% 18.7k   | 100%  11.9k   | 100%  12.4k
  (Granularity ablation: no dict keys)  | —        | —           | —            | 100%  17.6k   | (+48%, p<1e-6)
wb_receiver_private_context             | 25.0%    | 100% 29.3k  | 79.2% 40.9k  | 100%  26.5k   | 100%  27.2k
wb_long_multi_entity (24k chars)        | 83.3%    | 100% 48.7k  | —            | 100%  35.9k   | (-26.3%, p<1e-6)
wb_bulk_unpartitioned_private           | —        | 70.8%       | 37.5% (-33pp)| 75.0%         | 75.0%
code_unindexed_log_private (10 shards)  | —        | 100% 43.2k  | 100% 103.4k! | 100% 114.6k!  | 100%  43.4k
```

**Failure Cases:**

- *Summary-trust lazy skipping (`ref_llm_only`):* Despite 100% valid pointers and 0 hallucinated IDs, LLM prose around `[ref:step_k]` caused `37.5%–58.3%` of receivers to skip calling tools on `wb_bulk_unpartitioned_private` (`-33.3 pp` vs. search, p = 0.0078).
- *Unindexed interior-value O(M) cliff (`code_unindexed_log_private`):* When `CORR-xxxxx` lived inside 10 opaque telemetry shards, `ref_manifest_only` scanned `7.38` shards/task (`15%` open precision, `114.6k` tokens = `2.66x` search cost, p < 10⁻⁶). Adding fallback BM25 (`ref_manifest_plus_search`) restored `1.00` search + `1.00` open at `43.4k` tokens.
- *Legacy tool-activation floor (`Qwen2.5-7B-Instruct`):* Bare manifests triggered malformed Hermes tool calls (`0%` solve on `code_private_24sub`, `gv_wb`, and `wb_bulk_unpartitioned_private`).

---

## 6. Round 5: External Validation on Handoff Debt (SWE-bench Verified)

### External Provenance, Benign Filtering & Dual Self-Verification

- **Pinned External Sources:** [anjilab/agent-handoff-debt](https://github.com/anjilab/agent-handoff-debt) (MIT, Git SHA `7ae51d0b8e9d0d85c4326dc7eab4bcd9de560e78`), [kc-academy/handoff-debt](https://huggingface.co/datasets/kc-academy/handoff-debt) (HF SHA `79244eedc9d58349da0fcf1a2e05916e0ac5af00`), [SWE-bench/SWE-bench_Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified) (MIT, 500 instances).
- **Benign-only exclusion:** Security/CVE/auth/proxy/injection instances (e.g., `psf__requests-6028`, `django__django-14140`) were excluded prior to evaluation.
- **Exact frozen checkpoints:** Reconstructed deterministically from SWE-bench `base_commit` plus exact `event[checkpoint.step]["git"]["diff"]`.
- **Dual self-verification gate:** In isolated `uv` Python 3.8 / 3.11 virtualenvs (host proxy variables stripped), every included checkpoint had to **FAIL** official tests at checkpoint and **PASS 100%** of `FAIL_TO_PASS` + `PASS_TO_PASS` under the official gold patch. This gate caught and rejected 3 published checkpoints already resolved at handoff (`sphinx-8120`, `sphinx-8265`, `sympy-23824`) plus 2 test-timeout tasks (`django-13809`, `requests-2931`).
- **Verified 12-task suite (5 repositories):**
  - *Pilot 6:* `django__django-11138`, `pytest-dev__pytest-5631`, `pytest-dev__pytest-5787`, `pytest-dev__pytest-10051`, `sphinx-doc__sphinx-9673`, `sphinx-doc__sphinx-8548`.
  - *Scale-Up +6:* `django__django-15503`, `sphinx-doc__sphinx-11445`, `pytest-dev__pytest-10356`, `sympy__sympy-20428`, `sympy__sympy-21930`, `pylint-dev__pylint-4604`.

### Strict Track Separation: Pilot (6) vs. Full Scale-Up (12)

Models: `Qwen/Qwen3.5-35B-A3B` and `Qwen/Qwen3.5-9B` (`max_steps = 22`, `max_tokens = 1024`, `44k`-char uniform compaction; **264 rollouts total**: `144` Track 1 Unmodified Original + `120` Track 2 Controlled Multi-Issue Private Ticket).

![Round 5 external Handoff Debt Track 1 versus Track 2 results](/assets/img/peer-trajectory/fig2_r5_handoff_debt.svg)

```text
TRACK 1 — UNMODIFIED EXTERNAL HANDOFF DEBT (Single Ticket: G_B & k_B Public)
Arm                        | Pilot (n=12)  | 35B-A3B (12) | 9B (12)     | Pooled (n=24) | Avg Tok (Peer)  | Repo Rd
---------------------------+---------------+--------------+-------------+---------------+-----------------+--------
live_qa_peer_a             | 4/12 (33.3%)  | 2/12 (16.7%) | 3/12 (25.0%)| 5/24 (20.8%)  | 170.0k (3.5k)   |  7.2
strong_goal_aware_handoff  | 2/12 (16.7%)  | 1/12 ( 8.3%) | 2/12 (16.7%)| 3/24 (12.5%)  | 161.2k (9.5k)   |  6.8
repo_only                  | 1/12 ( 8.3%)  | 2/12 (16.7%) | 0/12 ( 0.0%)| 2/24 ( 8.3%)  | 155.1k (0.0k)   |  8.4
traj_search_only           | 1/12 ( 8.3%)  | 2/12 (16.7%) | 0/12 ( 0.0%)| 2/24 ( 8.3%)  | 231.7k (0.0k)   |  8.7
ref_manifest_plus_search   | 0/12 ( 0.0%)  | 1/12 ( 8.3%) | 0/12 ( 0.0%)| 1/24 ( 4.2%)  | 215.4k (0.0k)   |  7.2
upstream_structured_notes  | 0/12 ( 0.0%)  | 0/12 ( 0.0%) | 0/12 ( 0.0%)| 0/24 ( 0.0%)  | 158.1k (precomp)|  9.2

TRACK 2 — CONTROLLED MULTI-ISSUE PRIVATE TICKET (3-Ticket Sprint: G_B Public, k_B Private)
Arm                        | Pilot (n=12)  | 35B-A3B (12) | 9B (12)     | Pooled (n=24) | Avg Tok (Peer)  | Peer Op/Sr
---------------------------+---------------+--------------+-------------+---------------+-----------------+-----------
live_qa_peer_a             | 1/12 ( 8.3%)  | 2/12 (16.7%) | 1/12 ( 8.3%)| 3/24 (12.5%)  | 156.5k (5.4k)   | qa=1.3
traj_search_only           | 2/12 (16.7%)  | 2/12 (16.7%) | 1/12 ( 8.3%)| 3/24 (12.5%)  | 212.6k (0.0k)   | op=3.8/2.5
ref_manifest_plus_search   | 2/12 (16.7%)  | 2/12 (16.7%) | 0/12 ( 0.0%)| 2/24 ( 8.3%)  | 245.2k (0.0k)   | op=3.2/1.0
repo_only                  | 2/12 (16.7%)  | 1/12 ( 8.3%) | 1/12 ( 8.3%)| 2/24 ( 8.3%)  | 152.5k (0.0k)   | —
strong_goal_aware_handoff  | 0/12 ( 0.0%)  | 0/12 ( 0.0%) | 0/12 ( 0.0%)| 0/24 ( 0.0%)  | 180.7k (8.4k)   | —
```

**Selected Paired Statistical Tests (`n = 24` pooled):**

- T1 `live_qa_peer_a` vs. `upstream_structured_notes`: `5` vs. `0` (+20.8 pp, exact McNemar p = 0.0625).
- T1 `traj_search_only` vs. `repo_only`: `+76.6k` tokens (+49.4%, Wilcoxon p < 0.0001).
- T1 `ref_manifest_plus_search` vs. `traj_search_only`: `-16.3k` tokens (-7.0%, Wilcoxon p = 0.0425).
- T2 `strong_goal_aware_handoff` vs. `repo_only`: `0` vs. `2` solves, `+28.3k` tokens (+18.6%, Wilcoxon p = 0.0006).
- T2 `live_qa_peer_a` vs. `strong_goal_aware_handoff`: `3` vs. `0` (McNemar p = 0.25), **`-24.3k` tokens (-13.4%, Wilcoxon p = 0.0053)**.
- T2 `live_qa_peer_a` vs. `ref_manifest_plus_search`: `3` vs. `2`, **`-88.7k` tokens (-36.2%, Wilcoxon p < 0.0001)**.

**Verbatim Track 2 Failure & Rescue (`sphinx-doc__sphinx-9673`, `35B-A3B`):** Under `live_qa_peer_a`, Peer A's single-shot BM25 query over the 199k-char 3-ticket sprint pulled steps from the longer distractor (`sphinx-8548`, 88 steps vs. 40), causing Peer A to reply: *"Based on the provided execution trace, I did not investigate `sphinx-doc__sphinx-9673`."* On the exact same run, `ref_manifest_plus_search` displayed the deterministic step range (`steps 89..128`), letting `35B-A3B` open the exact steps and pass.

---

## 7. Round 6: Shared-Budget Hybrid Test & Repair-Ceiling Diagnostic

**Model & Uniform Budget:** Single model `Qwen/Qwen3.5-9B`, `max_steps = 28`, `max_tokens = 2560` (fixing Round 5's `max_tokens = 1024` truncation bug), `44k`-char compaction, `.` working-directory clarification, and **strictly shared `SharedPeerBudget(max_calls = 4)`** across all pull arms (`n_qa_calls + n_raw_peer_calls <= 4`). Total: **76 rollouts** (`16` Phase 1 diagnostic + `60` Phase 2 paired rollouts).

### Phase 1 Diagnostic Probe (8 Benign Tasks, Track 1, Quarantined Upper Bound)

To separate *"failed to retrieve key evidence"* from *"cannot repair even with Peer A's observed evidence"*, we compared `repo_only` against `diag_observed_evidence_ub` (strictly verbatim observed Peer A edit/traceback steps upfront, zero gold patch, explicitly excluded from fair rankings) and scored **evidence acquisition (`peer_evidence_retrieved`, `receiver_edited_target_file`)** independently of **official test pass (`resolved`)**:

```text
Task (Track 1, Qwen3.5-9B) | repo_only (res / ed_tgt / f2p / tok) | diag_ub [Diag] (res / ev / ed_tgt / f2p / tok)
---------------------------+--------------------------------------+------------------------------------------------
pytest-dev__pytest-5631    | PASS / 1 / 1/1  / 305k               | PASS / 1 / 1 / 1/1  / 306k
sphinx-doc__sphinx-9673    | FAIL / 1 / 0/1  / 268k               | FAIL / 1 / 0 / 0/1  / 248k (rd: 15->5, bash=22)
sphinx-doc__sphinx-11445   | FAIL / 0 / 0/2  / 187k               | FAIL / 1 / 1 / 0/2  / 310k (11 edits, still 0/2)
pytest-dev__pytest-10051   | FAIL / 1 / 0/1  / 244k               | FAIL / 1 / 0 / 0/1  / 262k
pylint-dev__pylint-4604    | FAIL / 1 / 0/21 / 192k               | FAIL / 1 / 1 / 0/21 / 255k
django__django-15503       | FAIL / 0 / 1/2  / 265k               | FAIL / 1 / 0 / 1/2  / 300k
sphinx-doc__sphinx-8548    | FAIL / 0 / 0/1  / 292k               | FAIL / 1 / 0 / 0/1  / 202k (0-edit floor)
sympy__sympy-21930         | FAIL / 0 / 0/6  / 229k               | FAIL / 1 / 0 / 0/6  / 206k (0-edit floor)
---------------------------+--------------------------------------+------------------------------------------------
8-Task Summary             | 1/8 (12.5%), ed_tgt 4/8, 247.8k      | 1/8 (12.5%), ev 8/8, ed_tgt 3/8, 261.3k
```

`5/8` (`62.5%` union) edited the true target file without passing official tests (repair-capability ceiling), while `2/8` (`sphinx-8548`, `sympy-21930`) produced zero target edits under both conditions and were dropped before Phase 2.

### Phase 2 Strictly Paired Comparison (6 Discriminative Tasks x 2 Tracks, Shared `K = 4`)

![Round 6 shared-budget hybrid comparison on Qwen3.5-9B](/assets/img/peer-trajectory/fig3_r6_hybrid.svg)

```text
TRACK 1 — UNMODIFIED ORIGINAL (n=6)          | Res     | PeerEv | TgtEd | Total A+B (H / QA)   | Calls (Q/R)
---------------------------------------------+---------+--------+-------+----------------------+------------
always_ask_qa               [FAIR #1]        | 3/6 50% |  5/6   |  5/6  | 268.7k (0.0k / 4.0k) | 1.0 / 0.0
always_search_raw           [FAIR #2]        | 3/6 50% |  6/6   |  4/6  | 313.1k (0.0k / 0.0k) | 0.0 / 3.0
short_handoff_ask_or_search [FAIR ABLATION]  | 3/6 50% |  6/6   |  4/6  | 332.0k (7.8k / 0.0k) | 0.0 / 2.3
short_handoff_plus_hybrid   [FAIR v1]        | 2/6 33% |  6/6   |  3/6  | 345.1k (7.8k / 0.0k) | 0.0 / 3.0
repo_only                   [FAIR BASELINE]  | 1/6 17% |  0/6   |  4/6  | 243.6k (0.0k / 0.0k) | 0.0 / 0.0
diag_observed_evidence_ub   [DIAG — UNRANKED]| 1/6 17% |  6/6   |  3/6  | 280.3k (0.0k / 0.0k) | 0.0 / 0.0

TRACK 2 — CONTROLLED PRIVATE TICKET (n=6)    | Res     | PeerEv | TgtEd | Total A+B (H / QA)   | Calls (Q/R)
---------------------------------------------+---------+--------+-------+----------------------+------------
always_ask_qa               [FAIR #1]        | 3/6 50% |  6/6   |  5/6  | 244.1k (0.0k / 7.5k) | 1.8 / 0.0
always_search_raw           [FAIR #2]        | 3/6 50% |  6/6   |  4/6  | 287.9k (0.0k / 0.0k) | 0.0 / 3.8
short_handoff_plus_hybrid   [FAIR v1]        | 1/6 17% |  6/6   |  3/6  | 297.1k (6.9k / 0.0k) | 0.0 / 4.0
short_handoff_ask_or_search [FAIR ABLATION]  | 1/6 17% |  6/6   |  3/6  | 307.1k (6.9k / 0.0k) | 0.0 / 3.3
repo_only                   [FAIR BASELINE]  | 1/6 17% |  0/6   |  2/6  | 198.9k (0.0k / 0.0k) | 0.0 / 0.0
diag_observed_evidence_ub   [DIAG — UNRANKED]| 1/6 17% |  6/6   |  4/6  | 268.2k (0.0k / 0.0k) | 0.0 / 0.0
```

**Pooled Paired Tests (`T1 + T2`, `n = 12` paired rollouts/arm):**

- `always_ask_qa` (`6/12`, `256.4k`) vs. `always_search_raw` (`6/12`, `300.5k`): `0.0 pp` solve delta (p = 1.0), **`-44.1k` (-14.7%) tokens, Wilcoxon p = 0.0161**.
- `short_handoff_plus_hybrid` (`3/12`, `321.1k`) vs. `always_ask_qa` (`6/12`, `256.4k`): `-25.0 pp` (exact McNemar p = 0.2500), **`+64.7k` (+25.2%) tokens, Wilcoxon p = 0.0010**.
- `short_handoff_ask_or_search` (`4/12`, `319.6k`) vs. `always_ask_qa` (`6/12`, `256.4k`): `-16.7 pp` (exact McNemar p = 0.5000), **`+63.2k` (+24.6%) tokens, Wilcoxon p = 0.0010**.
- `always_ask_qa` (`6/12`) vs. `repo_only` (`2/12`): `+33.3 pp` (exact McNemar p = 0.1250), `+35.1k` (+15.9%) tokens (p = 0.0093).

### Per-Task Paired Matrix (`PASS` / `EDIT` / `FAIL`)

```text
TRACK 1 (Orig) | repo_only  | always_ask   | always_srch  | hybrid_v1    | ask_or_srch  | diag_ub*
---------------+------------+--------------+--------------+--------------+--------------+----------
pytest-5631    | PASS(305k) | PASS(292k,q1)| PASS(323k,r2)| PASS(344k,r2)| PASS(342k,r2)| PASS(305k)
sphinx-9673    | EDIT(267k) | PASS(247k,q1)| PASS(316k,r3)| FAIL(364k,r3)| PASS(308k,r0)| FAIL(247k)
sphinx-11445   | FAIL(187k) | PASS(217k,q1)| PASS(350k,r4)| PASS(375k,r4)| PASS(330k,r4)| EDIT(310k)
pytest-10051   | EDIT(243k) | EDIT(270k,q1)| FAIL(341k,r3)| FAIL(316k,r4)| FAIL(335k,r0)| FAIL(262k)
pylint-4604    | EDIT(192k) | EDIT(291k,q0)| EDIT(241k,r2)| EDIT(304k,r1)| EDIT(337k,r4)| EDIT(255k)
django-15503   | FAIL(265k) | FAIL(292k,q2)| FAIL(305k,r4)| FAIL(365k,r4)| FAIL(338k,r4)| FAIL(300k)

TRACK 2 (Ctrl) | repo_only  | always_ask   | always_srch  | hybrid_v1    | ask_or_srch  | diag_ub*
---------------+------------+--------------+--------------+--------------+--------------+----------
pytest-5631    | PASS(259k) | PASS(296k,q1)| PASS(267k,r3)| EDIT(319k,r4)| PASS(296k,r3)| PASS(271k)
sphinx-9673    | FAIL(174k) | PASS(283k,q3)| PASS(346k,r4)| PASS(324k,r4)| FAIL(360k,r1)| FAIL(261k)
sphinx-11445   | FAIL(173k) | PASS(243k,q3)| PASS(286k,r4)| FAIL(240k,r4)| EDIT(313k,r4)| EDIT(248k)
pytest-10051   | FAIL(202k) | EDIT(217k,q1)| FAIL(245k,r4)| FAIL(323k,r4)| FAIL(348k,r4)| FAIL(277k)
pylint-4604    | EDIT(125k) | EDIT(173k,q1)| EDIT(241k,r4)| EDIT(251k,r4)| EDIT(244k,r4)| EDIT(219k)
django-15503   | FAIL(258k) | FAIL(249k,q2)| FAIL(338k,r4)| FAIL(322k,r4)| FAIL(280k,r4)| EDIT(330k)
```

*(`diag_ub*` is quarantined from fair rankings. In both hybrid arms, `q=0` across all `24/24` rollouts.)*

### Round 6 Limitations (Explicitly Scoped)

1. **Single model (`Qwen/Qwen3.5-9B`):** Hardware contention restricted Round 6 to 2 GPUs; whether larger or frontier coding models exhibit the same `0/24` hybrid Q&A avoidance is untested.
2. **Small sample and weak binary accuracy power (`n = 12` paired rollouts):** Exact McNemar p-values for accuracy (`0.125–1.0`) cannot establish definitive accuracy superiority; the strong statistical signal is end-to-end A+B token cost (p = 0.0010–0.0161).
3. **Unproven generality of the routing mechanism:** Removing step-ID pointers and adding ask-first prompt guidance still left `0/12` Q&A calls on `Qwen3.5-9B`, pointing toward a tool-menu / upfront-summary interaction on this model—not yet a proven universal mechanism across models or tool schemas.

---

## 8. Reproduction & Public Upstream Entry Points

Because the internal experiment harness and raw rollout logs reside in a private research repository, we list every publicly accessible upstream artifact and exact pinned configuration needed to reproduce the external validation independently:

- **Handoff Debt harness & task definitions:** [anjilab/agent-handoff-debt](https://github.com/anjilab/agent-handoff-debt) (MIT, commit `7ae51d0b8e9d0d85c4326dc7eab4bcd9de560e78`) · [EMNLP 2026 Paper](https://aclanthology.org/2026.emnlp-main.738/)
- **Handoff Debt published checkpoints & event traces:** [kc-academy/handoff-debt](https://huggingface.co/datasets/kc-academy/handoff-debt) (HF SHA `79244eedc9d58349da0fcf1a2e05916e0ac5af00`)
- **SWE-bench Verified ground truth & official evaluation scripts:** [SWE-bench/SWE-bench_Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified) (MIT)
- **WorkBench (used in self-constructed R1–R4):** [olly-styles/WorkBench](https://github.com/olly-styles/WorkBench) (MIT)
- **Primary related literature:** [SCH (arXiv:2611.24357)](https://arxiv.org/abs/2611.24357) · [HSC-Bench (arXiv:2610.36523)](https://arxiv.org/abs/2610.36523) · [AgentWebBench (arXiv:2604.10938)](https://arxiv.org/abs/2604.10938)

**Key Hyperparameters for Independent Replication (R5 / R6):**

- Serving: vLLM OpenAI-compatible server (`max-model-len = 32768`, `--tool-call-parser qwen3_coder`, BF16).
- Receiver budgets: R5 `max_steps = 22`, `max_tokens = 1024`; R6 `max_steps = 28`, `max_tokens = 2560`, shared peer-call cap `K_peer = 4`, uniform conversation compaction threshold `44,000` chars.
- Peer A Q&A backend: BM25 top-6 steps from Peer A's frozen recorded trace `T_A`, `max_tokens = 640`, zero extra environment access.
- Track 2 construction: concatenate 3 published Handoff Debt traces (preferring same-repo distractors, target strictly in the middle), add git-excluded `ASSIGNED_TICKET.md` containing only the unmodified SWE-bench `problem_statement`, and verify `checkpoint = FAIL` and `gold_patch = 100% PASS` before running any model.

Return to the main essay: **[When Should Agents Search Their Teammates' Traces?](/blog/2026/when-should-agents-search-teammates-traces/)**.
