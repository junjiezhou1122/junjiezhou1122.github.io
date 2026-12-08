---
layout: post
title: "Experiments: Six Rounds of Multi-Agent Handoff and Peer-Trace Retrieval (R1–R6)"
description: "An investigative experimental log across 7,158 rollouts (self-constructed tool benchmarks in R1–R4 and external Handoff Debt / SWE-bench Verified relays in R5–R6), documenting what each round ruled out, what surprised us, and how every reversal reshaped the next control."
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

This is the experimental record behind **[When Should Agents Search Their Teammates' Traces? Evidence Access in Multi-Agent Handoffs](/blog/2026/when-should-agents-search-teammates-traces/)**. Rather than repeating a static spec sheet six times, each section below follows the question that triggered the round, the alternative explanation we were trying to rule out, the result that broke our assumption, and how it forced the next experiment. Full multi-arm matrices, denominators, token definitions, and replication settings sit inside collapsible detail blocks and the bottom Experiment Record.

---

## 1. Does raw trace search beat *strong* handoffs and Q&A, or only lazy summaries? (Round 1)

**Short answer:** On frozen traces, raw BM25 search decisively beats structured five-section handoffs and even frozen interactive Q&A on dense unanticipated fields (`+30.6 pp`, p = 3 × 10⁻⁶), and outperforms unverified hybrid handoffs on peer misdiagnoses—but it is accuracy-neutral and `1.5×–2.5×` costlier on short aligned tasks.

Before testing anything exotic, we needed to rule out a strawman: maybe raw search only looked good against vague free-form summaries. So we built two stateful benchmarks—`CodeCollabBench` (48 benign multi-module Python tasks across 5 regimes) and `WorkBenchCollab` (36 tasks across 3 regimes on MIT-licensed [WorkBench](https://github.com/olly-styles/WorkBench))—and pitted raw search against a thorough five-section structured handoff *and* frozen interactive Q&A where Peer A still held its complete execution trace (`2,004` rollouts across `Qwen3.5-4B`, `Qwen3.5-9B`, and heterogeneous `4B -> 9B`).

Two results surprised us immediately. First, **even live Q&A over a frozen trace suffered recall confabulation and lazy skipping**: on `wb_2c_noisy_audit_3`, Peer A answered `customer_phone=NaN` when the exact phone string sat verbatim in its tool log, and across `32%–46%` of runs receivers never asked a follow-up question. Second, **combining a written handoff with search backfired unless we enforced a verification norm**: on `epistemic_error_audit`, reading Peer A's written red herring anchored `4B` receivers in `comm_plus_traj_search` down to `33.3%`—worse than working solo (`41.7%`).

At the same time, short aligned handoffs showed zero upside for search at `1.5×–2.5×` token cost, and every Round 1 trace was *frozen*. That pushed us straight to Round 2: what happens when Peer A is still editing files while Receiver B works?

<details>
<summary>R1 full controls, denominators, and failure cases</summary>

<pre><code>Scope: 84 independent self-constructed tasks (48 CodeCollabBench + 36 WorkBenchCollab)
       2,004 receiver rollouts + 168 frozen Phase-1 Peer A trajectories
Models: Qwen3.5-4B, Qwen3.5-9B, hetero 4B -> 9B
Token accounting: receiver tokens + Peer A handoff/Q&amp;A tokens (frozen Phase-1 exploration held constant)

Key paired contrasts (4B + 9B pooled, exact McNemar):
- WorkBench unanticipated + noisy audit (n=72):
    traj_search_only 79.2% vs comm_handoff_structured 48.6%  (+30.6 pp, p = 3e-6; content +45.8 pp, p &lt; 1e-8)
    comm_plus_traj_verify vs comm_interactive_qa             (+12.5 pp strict, p = 0.049; +16.7 pp content, p = 0.017)
    Token cost: traj_search_only used 34%–39% fewer tokens than comm_interactive_qa
- CodeCollabBench epistemic_error_audit:
    9B: traj_search_only 75.0% vs comm_handoff_structured 66.7%, comm_interactive_qa 58.3%, comm_plus_traj_search 58.3%
    4B: traj_search_structured 66.7%, traj_search_only 58.3% vs comm_plus_traj_search 33.3% (solo no_peer 41.7%)
- Short aligned handoffs (anticipated_handoff, shared_budgeted, wb_aligned):
    Null accuracy gain for trajectory search at 1.5x–2.5x higher token cost</code></pre>

</details>

---

## 2. What happens when both agents keep changing state mid-flight? (Round 2)

**Short answer:** On active evolving code, naive trace search loses sharply to live bidirectional communication (`55.5%` vs. `73.6%`, p = 5.3 × 10⁻⁴) because unversioned BM25 mixes old and new waves; raw search only regains the lead once evolving traces grow long (`27k–40k` chars).

We built two-wave concurrent benchmarks (`LiveCodeCollab`, 40 tasks; `LiveWorkBenchCollab`, 30 standard + 25 long/buried stress tasks; `1,670` rollouts across `Qwen3.5-4B`, `Qwen3.5-9B`, and `Qwen2.5-7B-Instruct`) where Peer A executes Wave 1, Receiver B begins acting, and Peer A simultaneously revises assumptions or discovers new records in Wave 2.

We expected raw trajectory search to stay ahead of active communication. Instead, **it reversed by `-18.2 pp` across all three models on `LiveCodeCollab` (`n = 110`)**. On `code_dual_evolution` (`n = 30`), naive `live_traj_search` collapsed to `13.3%`: without change alerts or recency cues, BM25 returned mixed Wave-1 and Wave-2 hits and Receiver B left stale Wave-1 edits on disk in **50.0%** of rollouts, while `comm_live_bidirectional` held `50.0%` (`0%` stale commits, p = 0.0074).

To check whether live bidirectional messaging simply dominated everywhere under concurrency, we stressed trace length on `LiveWorkBenchCollab` (`27k–40k` chars, `n = 25`). There the crossover flipped back: repeated live clarifications forced Peer A to re-process its expanding two-wave context, dragging `comm_live_bidirectional` down to `64.0%` (`102.6k` tokens, `36%` side-effect errors), while `live_traj_search` held `92.0%` at `74.2k` tokens (**+28.0 pp**, p = 0.0391).

<details>
<summary>R2 paired numbers across evolving code, workplace ops, and long-trace crossover</summary>

<pre><code>Scope: 95 independent tasks (40 LiveCodeCollab + 30 LiveWorkBenchCollab + 25 long/buried WB)
       1,670 receiver rollouts + 205 two-wave Peer A streams
Models: Qwen3.5-4B, Qwen3.5-9B, Qwen2.5-7B-Instruct
Token accounting: combined Wave-1 + Wave-2 tokens across both agents (including all push/bidir messages)

Regime / Slice                       | Live Bidir Comm   | Live Traj Search  | Live Traj Dump    | Exact McNemar (Bidir vs Search)
-------------------------------------+-------------------+-------------------+-------------------+--------------------------------
LiveCodeCollab (3 models, n=110)     | 73.6% (39.2k tok) | 55.5% (50.0k tok) | 80.9% (34.9k tok) | +18.18 pp, p = 0.00053
  - code_dual_evolution (n=30)       | 50.0% (stale 0%)  | 13.3% (stale 50%) | —                 | +36.67 pp, p = 0.00739
LiveWorkBench (Q3.5 4B+9B, n=60)     | 86.7%             | 90.0% (delta 93%) | 96.7% (26.8k tok) | -3.33 pp,  p = 0.791 (tie)
Long/Buried WB 27k-40k chars (n=25)  | 64.0% (102.6k)    | 92.0% (74.2k)     | —                 | -28.00 pp, p = 0.0391 (search)</code></pre>

</details>

---

## 3. Was raw search only beating a *goal-blind* sender? (Round 3)

**Short answer:** Goal visibility refuted our own long-trace prediction—closing named `24k`-char tasks (`0.0% -> 83.3%` at `3.8×` fewer tokens than search)—but completely failed (`0.0 pp` gain) whenever Receiver B's lookup key k<sub>B</sub> lived in Receiver B's private workspace.

In Rounds 1–2, Peer A did not see Receiver B's downstream objective G<sub>B</sub> before writing its handoff. Round 3 was built to kill that confound cleanly: holding the **exact task, exact frozen trace T<sub>A</sub>, and verbatim goal string G<sub>B</sub>** identical across arms (`1,548` rollouts, 216 bundles; 48 exact R1 trace replays + 36 new `GoalVisBench` tasks + a 6 -> 24 subsystem sweep; `Qwen3.5-4B`, `Qwen3.5-9B`, `Qwen2.5-7B-Instruct`, and hetero `4B -> 9B`). Peer A ran zero extra environment calls after seeing G<sub>B</sub>.

Before launching, we hypothesized that `H_aware` would still fail on `23k–24k`-char multi-entity traces (`wb_long_multi_entity`) due to sender recall loss. **We were wrong.** On symmetric `Qwen3.5 (4B+9B)` (`n = 24`), `H_aware` jumped from `0.0%` (`H_blind`) to **`83.3%`** (p = 2 × 10⁻⁶) and beat `traj_search_only` (`75.0%`) at **3.8× fewer tokens** (`20.7k` vs. `78.8k`).

To isolate why `H_aware` still collapsed on `wb_receiver_private_context` (`25.0%` blind -> `25.0%` aware vs. `100.0%` search, p = 8 × 10⁻⁶), we added a decisive mechanistic arm: `comm_aware_self_search`, giving Peer A BM25 search over its *own* trace after seeing G<sub>B</sub>. On `Qwen3.5-9B`, it produced a **100% vs. 0% double dissociation**: `12/12` on named long traces vs. `0/12` (`0/36` across all three models) when the lookup key sat in Receiver B's private Calendar or ticket file. Scaling a staging snapshot from 6 subsystems to 24 exposed a second sharp cliff: trying to enumerate all 24 verbatim caused all `12/12` `9B` `H_aware` handoffs to hit the 1,024-token output cap mid-Batch 2, dropping pass rate from `75.0%` (`H_blind`) to `8.3%` (`H_aware`, p = 0.0078) while raw search stayed at `100.0%`.

![Rounds 1 to 4 self-constructed benchmark reversals](/assets/img/peer-trajectory/fig1_r1_r4_reversals.svg)

<details>
<summary>R3 counterfactual matrix, heterogeneous 4B->9B flip, and Qwen2.5-7B confabulation</summary>

<pre><code>Scope: 84 tasks (48 exact R1 trace replays + 36 GoalVisBench + 6-&gt;24 subsystem sweep)
       1,548 receiver rollouts + 216 fixed-(T_A, G_B) bundles
Token accounting: mean_total_tokens = mean_recv_tokens + mean_handoff_tokens (incl. self-search)

Regime / Counterfactual (Fixed T_A)       | H_blind | H_aware | Self-Search | Traj Search | Paired Contrast
------------------------------------------+---------+---------+-------------+-------------+-------------------------------
Named long trace (wb_long, Q3.5 n=24)     |  0.0%   | 83.3%   | 100% (9B)   |  75.0%      | Aware vs blind +83.3pp p=2e-6
                                          |         | (20.7k) |             |  (78.8k)    | (refuted pre-reg hypothesis)
Receiver-private key (wb_priv, Q3.5 n=24) | 25.0%   | 25.0%   |  0.0% (9B)  | 100.0%      | Search vs aware +75.0pp p=8e-6
Receiver-private key (all 3 mod, n=36)    | 19.4%   | 16.7%   |  0.0%       |  75.0%      | Search vs aware +58.3pp p=1e-6
24-subsystem cap cliff (9B, n=12)         | 75.0%   |  8.3%   | —           | 100.0%      | Search vs aware +91.7pp p=9.8e-4
Hetero 4B-&gt;9B named long (n=12)           |  0.0%   | 75.0%   | —           |  91.7%      | Weak sender flips ranking
Epistemic error audit (Q3.5, n=24)        | 62.5%   | 62.5%   | —           |  50.0%      | Goal visibility = 0.0pp (p=1.0)

Notable failure case (Qwen2.5-7B-Instruct):
  Showing G_B mentioning tools Peer A did not possess triggered role-boundary confabulation:
  Peer A claimed to have checked B's Calendar/ticket and pruned raw rows, dropping
  code_receiver_private_context from 50.0% (H_blind) to 8.3% (H_aware).</code></pre>

</details>

---

## 4. Can navigable pointers cut search cost without sneaking in an oracle? (Round 4)

**Short answer:** Zero-LLM deterministic manifests (`ref_manifest_only`) slash search cost by `10%–38%` (p < 10⁻⁶) when Receiver B's key aligns with exposed top-level keys, whereas LLM-authored prose around `[ref:step_k]` pointers fails via lazy skipping (`-33.3 pp`)—and unindexed interior values blow open-only manifests up by `2.66×` until paired with fallback search.

After Round 3, the obvious engineering idea was to write a concise handoff studded with `[ref:step_k]` pointers that Receiver B could open on demand. To prevent oracle smuggling, we split that idea into two strict zero-oracle designs across `1,596` rollouts (`72` tasks, 6 regimes): `ref_llm_*` (Peer A writes concise prose with `[ref:step_k]` tags seeing only T<sub>A</sub> and G<sub>B</sub>) vs. `ref_manifest_*` (zero Peer A LLM tokens; deterministic runtime list of `step_id`, `tool(args)`, output size, and bare top-level keys for small JSON dicts—never interior record values).

Two surprises reshaped the design. First, **`ref_llm_only` failed even with 100% valid pointers and zero hallucinated IDs**: wrapping prose around `[ref:step_k]` tags caused `37.5%–58.3%` of receivers on `wb_bulk_unpartitioned_private` to trust the summary and skip opening any step (`37.5%` vs. `70.8%` for search, p = 0.0078). Second, to stress-test our own winning zero-LLM manifest, we built `NavFailBench`: when k<sub>B</sub> was an unindexed interior correlation ID (`CORR-xxxxx`) inside 10 opaque telemetry shards, `ref_manifest_only` collapsed into blind linear scanning (`7.38` opens/task, `114.6k` tokens = **2.66× search cost**, p < 10⁻⁶). Adding fallback BM25 search (`ref_manifest_plus_search`) restored `100.0%` accuracy at `43.4k` tokens (`1.00` search + `1.00` open).

<details>
<summary>R4 manifest vs. LLM-ref comparison, granularity ablation, and Qwen2.5-7B floor</summary>

<pre><code>Scope: 72 tasks (48 fixed R3/R1 tasks + 24 new NavFailBench tasks; 6 regimes)
       1,596 receiver rollouts + 204 peer bundles
Models: Qwen3.5-4B, Qwen3.5-9B, Qwen2.5-7B-Instruct, hetero 4B -&gt; 9B
Token accounting: mean_total_tokens = mean_recv_tokens + mean_handoff_tokens (manifest = 0 peer tokens)

Regime (Symmetric Qwen3.5 4B+9B, n=24)  | Strong H | Search Only | Ref-LLM Only | Manifest Only | Manifest+Search
----------------------------------------+----------+-------------+--------------+---------------+----------------
code_private_24sub (24 subsystems)      | 20.8%    | 100% 19.1k  | 100% 18.7k   | 100%  11.9k   | 100%  12.4k
  (Granularity ablation: no dict keys)  | —        | —           | —            | 100%  17.6k   | (+48%, p&lt;1e-6)
wb_receiver_private_context             | 25.0%    | 100% 29.3k  | 79.2% 40.9k  | 100%  26.5k   | 100%  27.2k
wb_long_multi_entity (24k chars)        | 83.3%    | 100% 48.7k  | —            | 100%  35.9k   | (-26.3%, p&lt;1e-6)
wb_bulk_unpartitioned_private           | —        | 70.8%       | 37.5% (-33pp)| 75.0%         | 75.0%
code_unindexed_log_private (10 shards)  | —        | 100% 43.2k  | 100% 103.4k! | 100% 114.6k!  | 100%  43.4k

Legacy tool-activation floor (Qwen2.5-7B-Instruct):
  Bare deterministic manifests triggered malformed Hermes tool calls (0/12 on code_private_24sub,
  0/24 on gv_wb, 0/12 on wb_bulk_unpartitioned_private), while traj_search_only retained 25%–42%.</code></pre>

</details>

---

## 5. Do self-constructed results hold on real frozen SWE-bench Verified relays? (Round 5)

**Short answer:** Static handoff debt (`0/24`) and the G<sub>B</sub> vs. k<sub>B</sub> collapse (`3/24 -> 0/24`) both replicated cleanly on external [Handoff Debt](https://github.com/anjilab/agent-handoff-debt) checkpoints—but on 22-turn real software repair over noisy shell logs, raw trajectory search and manifests flipped from cost-saving to `+34%–61%` costlier (p < 10⁻⁴), while interactive `live_qa_peer_a` led both tracks.

To test external validity without touching synthetic toy tasks, we pulled pinned artifacts from [anjilab/agent-handoff-debt](https://github.com/anjilab/agent-handoff-debt) (`7ae51d0b`) and [kc-academy/handoff-debt](https://huggingface.co/datasets/kc-academy/handoff-debt) (`79244eed`), excluded all security/CVE/auth tasks, and reconstructed exact frozen repositories by applying `event[checkpoint.step]["git"]["diff"]` onto official [SWE-bench Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified) base commits. Every task had to pass a strict dual self-verification gate in isolated Python virtualenvs (`checkpoint = FAIL` and `gold_patch = 100% PASS` on official `FAIL_TO_PASS` + `PASS_TO_PASS` tests), which caught and rejected **3 published checkpoints already solved at handoff** (`sphinx-8120`, `sphinx-8265`, `sympy-23824`) plus 2 timeout tasks.

We ran a **6-task pilot (`132` rollouts)** first to check discriminability, then scaled to **12 verified benign tasks across 5 repositories** (`django`, `pytest`, `sphinx`, `sympy`, `pylint`) on `Qwen3.5-35B-A3B` and `Qwen3.5-9B` (`264` rollouts total), strictly separating **Track 1 (Unmodified External Handoff Debt, `144` rollouts)** from **Track 2 (Controlled Multi-Issue Private Ticket, `120` rollouts)** where 3 real published traces are concatenated with the target in the middle and Receiver B reads its ticket from a local git-excluded `ASSIGNED_TICKET.md` containing only the unmodified SWE-bench problem statement.

The biggest shock was economic: in Rounds 1–4, Receiver B ran `2–7` turns over clean JSON, so a structural manifest saved tokens. On real 22-turn SWE-bench debugging, re-prefilling a `4.5k–7.9k`-char manifest or multi-KB raw shell outputs across twenty turns inflated `traj_search_only` and `ref_manifest_plus_search` to `213k–245k` tokens (`+34%–61%` over `repo_only` and `live_qa_peer_a`, p < 10⁻⁴). Meanwhile, `live_qa_peer_a` ranked first on both tracks (`5/24` T1 at `-63.7%` peer overhead vs. goal-aware; `3/24` T2 at `156.5k` total tokens, `-13.4%` vs. goal-aware, p = 0.0053)—yet also exposed a single-shot BM25 recall failure on Track 2 `sphinx-doc__sphinx-9673` (`35B-A3B`), where Peer A falsely denied investigating the ticket and `ref_manifest_plus_search` rescued the solve via its per-ticket step range (`steps 89..128`).

![Round 5 external Handoff Debt Track 1 versus Track 2 results](/assets/img/peer-trajectory/fig2_r5_handoff_debt.svg)

<details>
<summary>R5 pilot (6) vs. full scale-up (12) tables, paired tests, and verified task list</summary>

<pre><code>Verified 12 benign tasks (5 repos):
  Pilot 6:    django__django-11138, pytest-dev__pytest-5631, pytest-dev__pytest-5787,
              pytest-dev__pytest-10051, sphinx-doc__sphinx-9673, sphinx-doc__sphinx-8548
  Scale-Up 6: django__django-15503, sphinx-doc__sphinx-11445, pytest-dev__pytest-10356,
              sympy__sympy-20428, sympy__sympy-21930, pylint-dev__pylint-4604
Models: Qwen/Qwen3.5-35B-A3B, Qwen/Qwen3.5-9B (max_steps=22, max_tokens=1024, 44k compaction)
Token accounting: total_tokens_incl_peer = recv_total_tokens + peer_handoff_tokens + peer_qa_tokens

TRACK 1 — UNMODIFIED EXTERNAL HANDOFF DEBT (Single Ticket: G_B &amp; k_B Public)
Arm                        | Pilot (n=12)  | 35B-A3B (12) | 9B (12)     | Pooled (n=24) | Avg Tok (Peer)  | Repo Rd
---------------------------+---------------+--------------+-------------+---------------+-----------------+--------
live_qa_peer_a             | 4/12 (33.3%)  | 2/12 (16.7%) | 3/12 (25.0%)| 5/24 (20.8%)  | 170.0k (3.5k)   |  7.2
strong_goal_aware_handoff  | 2/12 (16.7%)  | 1/12 ( 8.3%) | 2/12 (16.7%)| 3/24 (12.5%)  | 161.2k (9.5k)   |  6.8
repo_only                  | 1/12 ( 8.3%)  | 2/12 (16.7%) | 0/12 ( 0.0%)| 2/24 ( 8.3%)  | 155.1k (0.0k)   |  8.4
traj_search_only           | 1/12 ( 8.3%)  | 2/12 (16.7%) | 0/12 ( 0.0%)| 2/24 ( 8.3%)  | 231.7k (0.0k)   |  8.7
ref_manifest_plus_search   | 0/12 ( 0.0%)  | 1/12 ( 8.3%) | 0/12 ( 0.0%)| 1/24 ( 4.2%)  | 215.4k (0.0k)   |  7.2
upstream_structured_notes  | 0/12 ( 0.0%)  | 0/12 ( 0.0%) | 0/12 ( 0.0%)| 0/24 ( 0.0%)  | 158.1k (precomp)|  9.2

TRACK 2 — CONTROLLED MULTI-ISSUE PRIVATE TICKET (3-Ticket Sprint: G_B Public, k_B Private)
Arm                        | Pilot (n=12)  | 35B-A3B (12) | 9B (12)     | Pooled (n=24) | Avg Tok (Peer)  | Peer Calls
---------------------------+---------------+--------------+-------------+---------------+-----------------+-----------
live_qa_peer_a             | 1/12 ( 8.3%)  | 2/12 (16.7%) | 1/12 ( 8.3%)| 3/24 (12.5%)  | 156.5k (5.4k)   | qa=1.3
traj_search_only           | 2/12 (16.7%)  | 2/12 (16.7%) | 1/12 ( 8.3%)| 3/24 (12.5%)  | 212.6k (0.0k)   | op=3.8/sr=2.5
ref_manifest_plus_search   | 2/12 (16.7%)  | 2/12 (16.7%) | 0/12 ( 0.0%)| 2/24 ( 8.3%)  | 245.2k (0.0k)   | op=3.2/sr=1.0
repo_only                  | 2/12 (16.7%)  | 1/12 ( 8.3%) | 1/12 ( 8.3%)| 2/24 ( 8.3%)  | 152.5k (0.0k)   | —
strong_goal_aware_handoff  | 0/12 ( 0.0%)  | 0/12 ( 0.0%) | 0/12 ( 0.0%)| 0/24 ( 0.0%)  | 180.7k (8.4k)   | —

Paired statistical tests (pooled n=24):
- T1 live_qa vs upstream_structured_notes: 5 vs 0 (+20.8 pp, exact McNemar p = 0.0625)
- T1 traj_search vs repo_only:             +76.6k tok (+49.4%, Wilcoxon p &lt; 0.0001)
- T1 ref_manifest vs traj_search:          -16.3k tok (-7.0%, Wilcoxon p = 0.0425)
- T2 strong_goal_aware vs repo_only:       0 vs 2, +28.3k tok (+18.6%, Wilcoxon p = 0.0006)
- T2 live_qa vs strong_goal_aware:         3 vs 0 (McNemar p = 0.25), -24.3k tok (-13.4%, Wilcoxon p = 0.0053)
- T2 live_qa vs ref_manifest_plus_search:  3 vs 2, -88.7k tok (-36.2%, Wilcoxon p &lt; 0.0001)</code></pre>

</details>

---

## 6. Why was Round 5's solve rate so low—missing evidence, or repair ceiling? (Round 6, Phase 1)

**Short answer:** Both a genuine repair ceiling (`5/8` tasks edited the true target file yet only `1/8` passed) and upfront raw-log anchoring (`diag_observed_evidence_ub` stayed at `1/8`—identical to `repo_only`—even with 100% observed Peer A evidence).

Before testing any new hybrid strategy on Round 5's tasks, we had to diagnose why `9/12` tasks scored `0%`. Reading failed Round 5 rollouts caught an immediate harness bug: `10/12` failures had `edit_file = 0` because `max_tokens = 1024` truncated `Qwen3.5` mid-reasoning right after it identified the fix (e.g., `pytest-10051` step 10), and Docker `/testbed/` paths misled `run_bash`.

After fixing both (`max_tokens = 2560`, `max_steps = 28`, `.` cwd clarity, truncation-retry guard), we ran an 8-task Track 1 diagnostic probe on `Qwen3.5-9B` comparing `repo_only` against a **quarantined diagnostic upper bound (`diag_observed_evidence_ub`)** that handed Receiver B verbatim observed Peer A edit and failing-test steps upfront (zero gold patch, excluded from fair rankings), while scoring **evidence/target localization** independently of **official test pass**.

The outcome changed how we read the entire benchmark: even with 100% observed Peer A evidence upfront, `diag_observed_evidence_ub` resolved only **`1/8`** (`pytest-5631`)—identical to `repo_only` (`1/8`). Yet **`5/8` (`62.5%` union)** edited the true target file (including `11` edits to `sphinx/util/rst.py` on `sphinx-11445`), proving a real repair ceiling on hard checkpoints (`pylint-4604`, `django-15503`, `pytest-10051`) *and* showing that pushing 4k–5k chars of raw failed Peer A logs at step 0 anchored Receiver B (on `sphinx-9673`, `repo_only` edited the target file while `diag_observed_evidence_ub` spent 22 bash calls with 0 edits). We dropped the two dead-zero floor tasks (`sphinx-8548`, `sympy-21930`) and carried the 6 active tasks into Phase 2.

<details>
<summary>R6 Phase 1 8-task diagnostic probe table (quarantined upper bound vs. repo_only)</summary>

<pre><code>Task (Track 1, Qwen3.5-9B) | repo_only (res / ed_tgt / f2p / tok) | diag_ub [Diag] (res / ev / ed_tgt / f2p / tok)
---------------------------+--------------------------------------+------------------------------------------------
pytest-dev__pytest-5631    | PASS / 1 / 1/1  / 305k               | PASS / 1 / 1 / 1/1  / 306k
sphinx-doc__sphinx-9673    | FAIL / 1 / 0/1  / 268k               | FAIL / 1 / 0 / 0/1  / 248k (rd: 15-&gt;5, bash=22)
sphinx-doc__sphinx-11445   | FAIL / 0 / 0/2  / 187k               | FAIL / 1 / 1 / 0/2  / 310k (11 edits, still 0/2)
pytest-dev__pytest-10051   | FAIL / 1 / 0/1  / 244k               | FAIL / 1 / 0 / 0/1  / 262k
pylint-dev__pylint-4604    | FAIL / 1 / 0/21 / 192k               | FAIL / 1 / 1 / 0/21 / 255k
django__django-15503       | FAIL / 0 / 1/2  / 265k               | FAIL / 1 / 0 / 1/2  / 300k
sphinx-doc__sphinx-8548    | FAIL / 0 / 0/1  / 292k               | FAIL / 1 / 0 / 0/1  / 202k (0-edit floor -&gt; drop)
sympy__sympy-21930         | FAIL / 0 / 0/6  / 229k               | FAIL / 1 / 0 / 0/6  / 206k (0-edit floor -&gt; drop)
---------------------------+--------------------------------------+------------------------------------------------
8-Task Summary             | 1/8 (12.5%), ed_tgt 4/8, 247.8k      | 1/8 (12.5%), ev 8/8, ed_tgt 3/8, 261.3k</code></pre>

</details>

---

## 7. Under a strict shared call budget (`K = 4`), does short handoff + hybrid beat always-ask or always-search? (Round 6, Phase 2)

**Short answer:** No on `Qwen3.5-9B`. Under identical shared `K = 4` peer-call caps and full A+B token accounting (`n = 12` paired Track 1 + Track 2 rollouts), `always_ask_qa` (`6/12`, `256k`) and `always_search_raw` (`6/12`, `301k`) both outperformed `short_handoff_plus_hybrid` (`3/12`, `321k`, p = 0.0010) and an ask-first ablation (`4/12`, `320k`, p = 0.0010), while both hybrid arms made **`0/24` Q&A calls**. *(Single model, small sample; binary solve-rate p-values are weak, p = 0.125–1.0.)*

To make sure hybrid could not win simply by getting 4 Q&A calls *plus* 4 search calls, we enforced a single shared `SharedPeerBudget(max_calls = 4)` counter across every pull arm (`qa_calls + raw_calls <= 4`) and charged Peer A's upfront short-handoff generation (`6.9k–7.8k` peer tokens) plus all Q&A tokens into `total_tokens_incl_peer`.

Two things broke our expectations. First, fixing `max_tokens = 2560` and letting Receiver B pull evidence *after* inspecting the frozen repo lifted both `always_ask_qa` and `always_search_raw` to **`3/6 (50.0%)` on Track 1 AND `3/6 (50.0%)` on Track 2** (`6/12` each)—tripling both `repo_only` (`2/12`) and even `diag_observed_evidence_ub` (`2/12`), with `always_ask_qa` costing `14.7%` less than `always_search_raw` (Wilcoxon p = 0.0161).

Second, **`short_handoff_plus_hybrid` scored `2/6` (T1) and `1/6` (T2) (`3/12` pooled) at `321k` tokens (`+25.2%` vs. `always_ask_qa`, p = 0.0010)**—and inspecting its call sequences revealed **`0/12` calls to `ask_peer_a`**. Every single rollout immediately clicked `list_peer_trajectory` / `open_peer_ref`.

We hypothesized that printing concrete `key edit/test refs: [...]` step IDs inside the short handoff caused that bias. To test that explanation directly, we ran a 12-rollout ablation (`short_handoff_ask_or_search`): exact same short LLM prose *without* step IDs, plus explicit prompt guidance to prefer `ask_peer_a` first. It lifted Track 1 to `3/6` (`4/12` pooled), still cost `320k` tokens (`+24.6%` vs. `always_ask_qa`, p = 0.0010), and **still made `0/12` Q&A calls (`0/24` across both hybrid arms)**. Even if upfront Peer A short-handoff generation were free (`0` tokens), hybrid's receiver-only tokens (`313.8k` pooled) still exceeded `always_ask_qa`'s complete A+B total (`256.4k`) by `+22.4%`.

**Strict epistemic limits on Round 6:** Because GPU contention restricted Round 6 to 2 GPUs (`Qwen3.5-9B` only) and `n = 12` paired rollouts, exact McNemar p-values on binary accuracy (`0.125–1.0`) provide weak statistical evidence, and `0/24` Q&A calls on one 9B model does **not** prove a universal causal mechanism across larger models or different tool schemas.

![Round 6 shared-budget hybrid comparison on Qwen3.5-9B](/assets/img/peer-trajectory/fig3_r6_hybrid.svg)

<details>
<summary>R6 Track 1 &amp; Track 2 full breakdowns, pooled paired tests, and 6-task paired matrices</summary>

<pre><code>TRACK 1 — UNMODIFIED ORIGINAL (n=6)          | Res     | PeerEv | TgtEd | Total A+B (H / QA)   | Calls (Q/R)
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

POOLED PAIRED TESTS (T1 + T2, n=12):
- always_ask_qa vs always_search_raw:           6 vs 6 (p=1.0),    -44.1k tok (-14.7%, Wilcoxon p=0.0161)
- short_handoff_plus_hybrid vs always_ask_qa:   3 vs 6 (p=0.25),   +64.7k tok (+25.2%, Wilcoxon p=0.0010)
- short_handoff_ask_or_search vs always_ask_qa: 4 vs 6 (p=0.50),   +63.2k tok (+24.6%, Wilcoxon p=0.0010)
- always_ask_qa vs repo_only:                   6 vs 2 (p=0.125),  +35.1k tok (+15.9%, Wilcoxon p=0.0093)

PER-TASK PAIRED MATRIX (PASS / EDIT / FAIL; diag_ub* excluded from fair ranking):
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
django-15503   | FAIL(258k) | FAIL(249k,q2)| FAIL(338k,r4)| FAIL(322k,r4)| FAIL(280k,r4)| EDIT(330k)</code></pre>

</details>

---

## Experiment Record & Reproduction

<details>
<summary>Master inventory across Rounds 1–6 (7,158 rollouts, tasks vs. rollouts, models, token rules)</summary>

<pre><code>Round | Benchmark Source &amp; Type                    | Tasks (Indep.) | Rollouts | Models Evaluated
------+--------------------------------------------+----------------+----------+----------------------------------------
R1    | Self-constructed frozen handoffs           | 84 (48+36)     | 2,004    | Qwen3.5-4B, Qwen3.5-9B, hetero 4B-&gt;9B
R2    | Self-constructed active 2-wave collab      | 95 (40+30+25)  | 1,670    | Qwen3.5-4B, Qwen3.5-9B, Qwen2.5-7B
R3    | Self-constructed fixed-(T_A, G_B) causal   | 84 (48 R1+36)  | 1,548    | Qwen3.5-4B, Qwen3.5-9B, Qwen2.5-7B, 4B-&gt;9B
R4    | Self-constructed navigable references      | 72 (48+24 new) | 1,596    | Qwen3.5-4B, Qwen3.5-9B, Qwen2.5-7B, 4B-&gt;9B
R5    | External Handoff Debt / SWE-bench Verified | 12 verified    | 264      | Qwen3.5-35B-A3B, Qwen3.5-9B
      | Pilot (6) -&gt; Scale-Up (12); T1 vs T2 sep.  | across 5 repos | (144+120)|
R6    | External Handoff Debt / SWE-bench Verified | 8 diag; 6x2T   | 76       | Qwen3.5-9B (single model, shared K=4)
------+--------------------------------------------+----------------+----------+----------------------------------------
TOTAL | 4 self-constructed + 2 external rounds     | —              | 7,158    | 4 open-weight models across 2 families</code></pre>

</details>

<details>
<summary>Pinned upstream sources, hyperparameters, and independent replication checklist</summary>

<ul>
  <li><strong>Handoff Debt harness &amp; paper:</strong> <a href="https://github.com/anjilab/agent-handoff-debt">anjilab/agent-handoff-debt</a> (MIT, Git SHA <code>7ae51d0b8e9d0d85c4326dc7eab4bcd9de560e78</code>) · <a href="https://aclanthology.org/2026.emnlp-main.738/">EMNLP 2026</a></li>
  <li><strong>Handoff Debt published dataset:</strong> <a href="https://huggingface.co/datasets/kc-academy/handoff-debt">kc-academy/handoff-debt</a> (HF SHA <code>79244eedc9d58349da0fcf1a2e05916e0ac5af00</code>)</li>
  <li><strong>SWE-bench Verified:</strong> <a href="https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified">SWE-bench/SWE-bench_Verified</a> (MIT, 500 official instances)</li>
  <li><strong>WorkBench (self-constructed R1–R4):</strong> <a href="https://github.com/olly-styles/WorkBench">olly-styles/WorkBench</a> (MIT)</li>
  <li><strong>Related primary papers:</strong> <a href="https://arxiv.org/abs/2611.24357">SCH (arXiv:2611.24357)</a> · <a href="https://arxiv.org/abs/2610.36523">HSC-Bench (arXiv:2610.36523)</a> · <a href="https://arxiv.org/abs/2604.10938">AgentWebBench (arXiv:2604.10938)</a></li>
  <li><strong>Serving &amp; budgets (R5 / R6):</strong> vLLM OpenAI-compatible server (<code>max-model-len=32768</code>, <code>--tool-call-parser qwen3_coder</code>, BF16); R5 <code>max_steps=22</code>, <code>max_tokens=1024</code>; R6 <code>max_steps=28</code>, <code>max_tokens=2560</code>, shared <code>K_peer=4</code>, uniform <code>44k</code>-char conversation compaction; Peer A Q&amp;A uses BM25 top-6 steps from Peer A's frozen trace (<code>max_tokens=640</code>, zero extra env calls).</li>
  <li><strong>Private repository note:</strong> The internal experiment harness and raw per-task JSONL rollouts remain in a private research repository; all public external benchmarks and complete aggregate statistics are documented above.</li>
</ul>

</details>

Back to the main essay: **[When Should Agents Search Their Teammates' Traces?](/blog/2026/when-should-agents-search-teammates-traces/)**.
