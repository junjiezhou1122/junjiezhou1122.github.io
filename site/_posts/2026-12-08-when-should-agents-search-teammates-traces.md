---
layout: post
title: "When Should Agents Search Their Teammates' Traces? Evidence Access in Multi-Agent Handoffs"
description: "Across six rounds and 7,158 rollouts—from self-constructed tool benchmarks to real SWE-bench Verified handoffs—we test when receiving agents should search a peer's raw trace, ask the peer interactively, or rely on an upfront handoff."
lang: en
date: 2026-12-08 12:00:00 +0800
permalink: /blog/2026/when-should-agents-search-teammates-traces/
tags:
  - multi-agent
  - handoffs
  - trajectories
  - swe-bench
categories:
  - research
---

When one LLM agent hands an unfinished task to another, how should the receiving agent learn what its teammate already tried? The default instinct in multi-agent engineering is to write a cleaner summary—or, failing that, to let the receiver search the predecessor's raw execution log directly.

Over six progressive rounds of experiments (**7,158 receiver rollouts** in total: **6,818** across self-constructed stateful tool benchmarks in Rounds 1–4, plus **340** real repository-execution rollouts on the public [Handoff Debt](https://aclanthology.org/2026.emnlp-main.738/) / [SWE-bench Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified) benchmark in Rounds 5–6), **our initial intuition reversed four times**:

1. **Direct search over raw peer traces is not universally better than talking.** On frozen dense tool logs, BM25 search beat structured handoffs by **+30.6 percentage points** (p = 3 × 10⁻⁶). Yet as soon as both agents worked in parallel over evolving code, naive trace search **lost** to live bidirectional communication by **-18.2 percentage points** (p = 5.3 × 10⁻⁴).
2. **Goal visibility fixes long traces—until the lookup key is private to the receiver.** We predicted that showing Peer A the receiver's verbatim goal (G<sub>B</sub>) would still fail on 24k-character logs. The data refuted us: on named long traces, goal-aware handoffs jumped from **0.0% to 83.3%** at **3.8x fewer tokens** than search. What actually breaks goal-aware handoffs is **receiver-private localization (k<sub>B</sub>)**—confirmed on real SWE-bench Verified sprints, where goal-aware handoffs collapsed from **3/24** to **0/24**.
3. **Zero-LLM deterministic manifests beat LLM-authored citation handoffs on structured traces, but pay a heavy multi-turn prompt tax on real 22-turn software repair.** On short-horizon structured JSON benchmarks, zero-LLM manifests cut search tokens by **10%–38%** (p < 10⁻⁶). On real 22-turn SWE-bench debugging over noisy shell traces, raw trajectory search and manifests cost **+34% to +61% more end-to-end tokens** (p < 10⁻⁴) than interactive follow-up Q&A.
4. **Combining a short handoff with both "ask Peer A" and "search raw trace" under a fair shared call budget (`K=4`) lost on `Qwen3.5-9B`.** Across 12 paired Track 1 + Track 2 rollouts on 6 discriminative Handoff Debt tasks, always-asking solved **6/12** (`256k` total A+B tokens) and always-searching solved **6/12** (`301k`), whereas our first hybrid solved **3/12** (`321k`, Wilcoxon p = 0.0010 vs. always-asking) and a stripped ask-first ablation solved **4/12** (`320k`, p = 0.0010). Across **all 24 hybrid rollouts**, the receiver chose `ask_peer_a` **0 times**. *(This final round is single-model and small-sample; binary accuracy differences are statistically weak, p = 0.125–1.0, so we treat it as an observed failure mode rather than a universal law.)*

> **Companion record:** Every round's experimental protocol, arm definitions, self-constructed vs. external benchmark split, task vs. rollout counts, token accounting definitions, paired statistical tests, and verbatim failure traces live in the standalone **[Experiments Record](/exps/peer-trajectory-handoffs/)**.

---

## A Running Example: One Real Bug Across Six Handoff Designs

To keep the tradeoffs concrete, follow a single public, benign software repair task from [SWE-bench Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified) and [Handoff Debt](https://github.com/anjilab/agent-handoff-debt): **`sphinx-doc__sphinx-9673`**.

In Sphinx's `autodoc` extension, setting `autodoc_typehints_description_target = "documented"` is supposed to add a return-type annotation only when the docstring already documents the return value. When a user writes a Google-style docstring via `sphinx.ext.napoleon`, Napoleon emits `:returns:`—a plural field name—while `sphinx/ext/autodoc/typehints.py` only checks for `"return"`. At the published Handoff Debt checkpoint (`gemma`, step 43, 40 recorded tool events, 42k raw characters), Peer A has already inspected `typehints.py` and made a partial edit, yet the official test still fails (`0/1` `FAIL_TO_PASS`).

Watch what happens when Receiver B takes over that exact frozen repository under different evidence-access protocols:

- **Static upstream notes (`upstream_structured_notes`):** Peer A's generic summary omits the exact observed `field_name` string and subtly anchors Receiver B on Peer A's incomplete edit. Both `Qwen3.5-35B-A3B` and `Qwen3.5-9B` fail (`0/24` across all 12 tasks on Track 1).
- **Targeted live Q&A (`live_qa_peer_a`):** Receiver B inspects `git diff` first, sees the ambiguity in `typehints.py`, and asks one focused question: *what actual `field_name` value did you observe for the Returns section?* Peer A searches its own recorded trace and answers `"returns"` (not `"return"`) in 3.5k peer tokens. Both `35B-A3B` and `9B` pass all official tests (`1/1` `FAIL_TO_PASS`, `24/24` `PASS_TO_PASS`).
- **Multi-issue sprint with a private ticket (`Track 2`):** Now place Peer A's `sphinx-9673` trace in the middle of a 3-ticket Sphinx sprint log (199k raw characters). Peer A sees Receiver B's exact instructions (*read local `ASSIGNED_TICKET.md` and fix that ticket*), but never sees `ASSIGNED_TICKET.md`. An upfront goal-aware handoff splits its 1,024-token budget across three bugs and fails (`0/24` across all 12 tasks). Even single-shot BM25 Q&A failed once on `35B-A3B`: Peer A's retrieval pulled steps from the longer distractor ticket (`sphinx-8548`, 88 steps vs. 40) and Peer A falsely replied, *"I did not investigate `sphinx-doc__sphinx-9673`."* On that exact run, a deterministic per-ticket manifest pointing to `steps 89..128` let `35B-A3B` open the right steps directly and pass.
- **Shared-budget short handoff + hybrid (`Round 6`):** Give `Qwen3.5-9B` a brief upfront handoff plus both `ask_peer_a` and raw trace search under the same 4-call cap. Instead of asking one clean question, the receiver treats the upfront summary as "Peer A already spoke," spends its shared calls opening noisy raw shell dumps, pays both the upfront summary cost and repeated multi-turn prefill, and underperforms simple `always_ask_qa`.

The six rounds below explain how we arrived at this picture—and where our own hypotheses broke along the way.

---

## 1. Rounds 1–4: Four Reversals on Self-Constructed Tool Benchmarks

Before touching external SWE-bench repositories, we built controlled stateful multi-agent benchmarks over Python workspaces (`CodeCollabBench`, `LiveCodeCollab`, `GoalVisBench`, `NavFailBench`) and unmodified MIT-licensed [WorkBench](https://github.com/olly-styles/WorkBench) (`WorkBenchCollab`, `LiveWorkBenchCollab`). Across **6,818 paired rollouts** on `Qwen3.5-4B`, `Qwen3.5-9B`, `Qwen2.5-7B-Instruct`, and heterogeneous `4B -> 9B` teams, four clean regime shifts emerged.

![Rounds 1 to 4 self-constructed benchmark reversals](/assets/img/peer-trajectory/fig1_r1_r4_reversals.svg)

### Round 1 — Initial Hypothesis: Raw Trace Search Should Beat Written Handoffs

- **Initial hypothesis:** Written handoffs compress away raw tool observations, so giving Receiver B BM25 search over Peer A's frozen execution trace (`traj_search_only`) should broadly outperform written handoffs and frozen interactive Q&A.
- **What actually happened (`2,004` rollouts, `84` tasks):** The hypothesis held sharply in two regimes and **failed** in a third. On unanticipated verbatim fields over dense WorkBench tables (`n=72` pooled `4B+9B`), `traj_search_only` beat structured handoffs by **+30.6 pp** strict (`79.2%` vs. `48.6%`, McNemar p = 3 × 10⁻⁶), and verified hybrid beat frozen interactive Q&A by **+12.5 pp** (p = 0.049) because frozen Q&A suffered peer recall confabulation and zero-call anchoring (`32%–46%` never asked). On peer misdiagnosis audits (`epistemic_error_audit`), unanchored raw search (`9B` `75.0%`) beat structured handoffs (`66.7%`) and unverified hybrid (`58.3%`), which anchored on Peer A's red herring. **Reversal #1:** on short, aligned handoffs, direct search was **null on accuracy and 1.5x–2.5x costlier**.
- **How it changed Round 2:** Round 1 used *frozen* trajectories where Peer A finished before Receiver B started. Real teammates work concurrently and revise files mid-flight.

### Round 2 — Active Evolving Work Reverses Naive Search

- **Hypothesis entering Round 2:** If direct raw search won on dense unanticipated frozen traces, it should still beat active messaging when both agents run across two evolving waves (Wave 1 -> Wave 2).
- **Reversal #2 (`1,670` rollouts, `95` tasks, 3 models):** On active evolving code (`LiveCodeCollab`, `n=110`), strong live bidirectional communication (**`73.6%`**, `39.2k` tokens) decisively **beat** naive raw trajectory search (**`55.5%`**, `50.0k` tokens; **+18.2 pp**, p = 5.3 × 10⁻⁴ at 22% fewer tokens). On `code_dual_evolution`, naive search collapsed to **13.3%** because unindexed BM25 mixed Wave-1 and Wave-2 edits and committed stale Wave-1 values in **50.0%** of rollouts. Yet on long evolving WorkBench traces (`27k–40k` chars, `n=25`), the curve crossed back: live bidirectional communication dropped to **64.0%** (`102.6k` tokens, `36%` side effects) as repeated clarifications re-processed Peer A's growing context, while `live_traj_search` held **92.0%** (`74.2k` tokens; **+28.0 pp**, p = 0.039).
- **How it changed Round 3:** A fair critic could still object that in Rounds 1–2, Peer A wrote its handoff *without knowing Receiver B's downstream goal*. Was raw trajectory search merely compensating for an artificially goal-blind sender?

### Round 3 — Goal Visibility Refutes Our Long-Trace Hypothesis and Isolates Private Keys (k<sub>B</sub>)

- **Hypothesis entering Round 3:** Revealing Receiver B's verbatim goal G<sub>B</sub> to Peer A (`comm_handoff_goal_aware`, with zero extra environment calls) will close short-trace gaps, *but* will still fail on 24k-character traces with three buried entities due to sender recall failure.
- **Reversal #3 (`1,548` rollouts, `84` tasks, fixed (T<sub>A</sub>, G<sub>B</sub>) bundles):** Our long-trace prediction was **refuted** on symmetric `Qwen3.5 (4B+9B)` (`n=24`): revealing G<sub>B</sub> lifted `wb_long_multi_entity` from **0.0% (`H_blind`) to 83.3% (`H_aware`, +83.3 pp, p = 2 × 10⁻⁶)**, beating `traj_search_only` (**75.0%**) at **3.8x fewer tokens** (`20.7k` vs. `78.8k`).
- **What actually broke `H_aware`:** Four structural boundaries, led by **receiver-private localization (k<sub>B</sub>)**. When G<sub>B</sub> is shown verbatim to Peer A, but *which* record matters lives in Receiver B's private Calendar, PM tracker, or `INCIDENT_TICKET.md`, `H_aware` gave **0.0 pp gain** over `H_blind` on symmetric `Qwen3.5` (`25.0%` vs. `25.0%`, `n=24`, p = 1.0) while `traj_search_only` reached **100.0%** (**+75.0 pp**, p = 8 × 10⁻⁶). Giving Peer A BM25 search over its *own* trace (`comm_aware_self_search`) produced a clean **100% vs. 0%** double dissociation on `Qwen3.5-9B`: `12/12` on named long traces vs. `0/12` (`0/36` across all 3 models) on receiver-private keys. Scaling a staging snapshot from 6 to 24 subsystems caused `12/12` goal-aware handoffs to truncate mid-enumeration at the 1,024-token cap, crashing pass rate from **75.0% (`H_blind`) to 8.3% (`H_aware`, p = 0.0078)** while search held **100.0%**. Weak-sender asymmetry (`4B -> 9B`) also flipped named long traces back in favor of `9B` searching `4B`'s raw trace (`91.7%` vs. `75.0%`).
- **How it changed Round 4:** If raw search is necessary whenever k<sub>B</sub> is private or the candidate space overflows a summary cap, can a *concise navigable index* cut search's multi-turn token cost without leaking oracle answers?

### Round 4 — Zero-LLM Manifests Slash Cost, While LLM Citations Trigger Lazy Skipping

- **Hypothesis entering Round 4:** A concise handoff with `[ref:step_k]` pointers should preserve search accuracy at much lower cost.
- **Finding (`1,596` rollouts, `72` tasks, 6 regimes):** Splitting **LLM-authored reference prose** (`ref_llm_only`) from a **zero-LLM deterministic runtime manifest** (`ref_manifest_only`: `step_id`, `tool(args)`, top-level dict keys—zero interior values) exposed a sharp divide. On keyed/partitioned regimes, `ref_manifest_only` reached **100.0%** on the 24-subsystem cliff at **11.9k tokens** (**-37.5%** vs. `traj_search_only` `19.1k`, Wilcoxon p < 10⁻⁶), while `ref_llm_only` dropped **-33.3 pp** on unpartitioned bulk (`37.5%` vs. `70.8%`, p = 0.0078) because prose summaries induced **summary-trust lazy skipping** (`37.5%–58.3%` zero-call rate) despite 100% valid pointers.
- **Boundary of manifests (`NavFailBench`):** When B's private key is an *unindexed interior value* (`CORR-xxxxx`) buried across 10 opaque log shards, open-only manifests degraded into blind linear scanning (**7.38 opens/task**, **`114.6k` tokens — 2.66x costlier** than search `43.2k`, p < 10⁻⁶). Adding fallback BM25 (`ref_manifest_plus_search`) restored **100.0% at `43.4k` tokens**. Meanwhile, on legacy `Qwen2.5-7B-Instruct`, bare manifests triggered malformed tool calls (`0%` solve rate), showing manifests require reliable function-calling receivers.
- **How it changed Round 5:** Everything in Rounds 1–4 used self-constructed short-horizon tool benchmarks (`2–7` receiver turns over clean JSON). We needed an independent external benchmark with real codebases, noisy traces, and official tests.

---

## 2. Round 5: External Validation on Handoff Debt (SWE-bench Verified)

We validated our Rounds 1–4 claims on the external EMNLP 2026 **Handoff Debt** benchmark ([anjilab/agent-handoff-debt](https://github.com/anjilab/agent-handoff-debt) @ `7ae51d0b`, [kc-academy/handoff-debt](https://huggingface.co/datasets/kc-academy/handoff-debt) @ `79244eed`), using real published Peer A trajectories, exact frozen checkpoint `git diff` snapshots, and official [SWE-bench Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified) `FAIL_TO_PASS` and `PASS_TO_PASS` test suites.

All security/CVE/authentication instances were excluded (benign software repair only), and every task passed a dual self-verification gate in isolated Python virtualenvs: the frozen checkpoint **must fail** official tests, and the official gold patch **must pass 100%** (this gate caught and rejected 3 already-resolved published checkpoints). Following a **6-task pilot** (`132` rollouts) to confirm discriminability, we scaled to **12 verified tasks across 5 repositories** (`django`, `pytest`, `sphinx`, `sympy`, `pylint`) on `Qwen3.5-35B-A3B` and `Qwen3.5-9B` (**264 rollouts total**), keeping two tracks strictly separate:

- **Track 1 (Unmodified External Handoff Debt, `144` rollouts):** Single-ticket published checkpoints (G<sub>B</sub> and k<sub>B</sub> both public).
- **Track 2 (Controlled Multi-Issue Private Ticket, `120` rollouts):** Concatenates 3 real published traces (target in the middle, `185k–380k` raw chars); Peer A sees verbatim G<sub>B</sub> but not Receiver B's local `ASSIGNED_TICKET.md` (which contains only the unmodified SWE-bench problem statement—zero answer leakage).

![Round 5 external Handoff Debt Track 1 versus Track 2 results](/assets/img/peer-trajectory/fig2_r5_handoff_debt.svg)

Round 5 delivered two confirmations and one major real-world refinement:

1. **Static Handoff Debt is real on Track 1 (Unmodified):** Published `upstream_structured_notes` resolved **`0/24 (0.0%)`** across both models—worse than `repo_only` (`2/24 = 8.3%`). Interactive **`live_qa_peer_a`** led both models (**`5/24 = 20.8%`**, exact McNemar p = 0.0625 vs. `upstream_structured_notes`) while cutting Peer A token overhead by **63.7%** relative to `strong_goal_aware_handoff` (`3.5k` vs. `9.5k` peer tokens).
2. **The G<sub>B</sub> vs. k<sub>B</sub> dissociation holds causally on Track 2 (Controlled):** Hiding `ASSIGNED_TICKET.md` collapsed `strong_goal_aware_handoff` from `3/24` (Track 1) to **`0/24 (0.0%)`** across both models while costing **`+28.3k` more end-to-end tokens than `repo_only`** (Wilcoxon p = 0.0006). All three receiver-driven pull mechanisms recovered (`8/72 = 11.1%` combined: `live_qa_peer_a` `3/24`, `traj_search_only` `3/24`, `ref_manifest_plus_search` `2/24`), with raw-trace peer opens jumping **3.5x** (`1.1 -> 3.8` and `0.9 -> 3.2`).
3. **Reversal #4 — Multi-turn prefill tax flips raw-trace economics on real SWE loops:** Unlike Rounds 1–4 (`2–7` turns over clean JSON), on 22-turn SWE-bench debugging over noisy shell logs, `traj_search_only` (`232k` T1 / `213k` T2) and `ref_manifest_plus_search` (`215k` T1 / `245k` T2) paid a **`+34%` to `+61%` end-to-end token penalty** (Wilcoxon p < 10⁻⁴) over `repo_only` and `live_qa_peer_a` (`156k` on T2, `-36.2%` vs. manifest, p < 10⁻⁴). Still, as the `sphinx-9673` Track 2 trace showed, deterministic per-ticket manifests rescued single-shot BM25 Q&A recall failures.

---

## 3. Round 6: Why Short Handoff + Hybrid Pull Lost Under a Shared Budget

Round 5 left two open problems: **(a)** overall solve rates were low (`0%–21%`, with 9/12 tasks at `0%`), and **(b)** `live_qa_peer_a` and `ref_manifest_plus_search` looked complementary—raising the natural question of whether a **short handoff plus receiver choice between asking Peer A or inspecting raw evidence** could beat always-asking or always-searching without adding extra peer-call budget.

### Phase 1 Diagnostic: Separating Evidence Failure from Repair Ceiling

Inspecting Round 5 rollouts showed that `10/12` failed tasks had `edit_file = 0`, largely because `max_tokens = 1024` truncated Qwen3.5 mid-reasoning right after diagnosing the bug (e.g., `pytest-10051` step 10) and `/testbed/` paths confused `run_bash`. Fixing both (`max_tokens = 2560`, `max_steps = 28`, `.` working-directory clarity), we ran an 8-task Track 1 diagnostic probe on `Qwen3.5-9B` comparing `repo_only` against a quarantined diagnostic upper bound (`diag_observed_evidence_ub`: verbatim observed Peer A edit/traceback steps upfront, zero gold patch, excluded from fair rankings).

Surprisingly, **both `repo_only` and `diag_observed_evidence_ub` resolved only `1/8 (12.5%)`**, even though **`5/8 (62.5% union)` edited the true target source file** (`sphinx-11445` made 11 edits to `sphinx/util/rst.py` under `diag_observed_evidence_ub` and still failed `0/2` `FAIL_TO_PASS`). Round 5's low solve rate therefore reflected **both a genuine repair-capability ceiling ("even with evidence, `9B` cannot patch some hard bugs") and upfront raw-log anchoring**: dumping 4k–5k characters of Peer A's failed logs at step 0 anchored the receiver compared to inspecting the repo first and pulling evidence on demand.

### Phase 2 Controlled Test Under Strict Shared Budget (`K = 4`)

Dropping the two 0-edit floor tasks (`sphinx-8548`, `sympy-21930`), we evaluated all fair arms on the **6 discriminative verified tasks** across **both Track 1 (Original) and Track 2 (Controlled Multi-Issue)** on `Qwen3.5-9B` (`76` rollouts total including Phase 1). Every pull arm shared an identical hard cap of **`K = 4` total peer calls** (`n_qa_calls + n_raw_peer_calls <= 4`), and every token count included Receiver B + Peer A short-handoff generation + Peer A Q&A.

![Round 6 shared-budget hybrid comparison on Qwen3.5-9B](/assets/img/peer-trajectory/fig3_r6_hybrid.svg)

| Fair Arm (`n=12`) | Solved | Tgt Edit | Avg A+B Tok |
| --- | --- | --- | --- |
| Always-Ask (Peer A) | **6/12** (`3/6`, `3/6`) | **10/12** | **256k** (ref) |
| Always-Search (Raw) | **6/12** (`3/6`, `3/6`) | 8/12 | 301k (`+17.2%`, p = 0.016) |
| Short + Ask/Search | 4/12 (`3/6`, `1/6`) | 7/12 | 320k (`+24.6%`, p = 0.001) |
| Short + Ref Hybrid | 3/12 (`2/6`, `1/6`) | 6/12 | 321k (`+25.2%`, p = 0.001) |
| Repo Only | 2/12 (`1/6`, `1/6`) | 6/12 | 221k (`-13.7%`, p = 0.009) |

*(Quarantined diagnostic upper bound `diag_observed_evidence_ub`, excluded from fair ranking: `2/12` resolved [`1/6`, `1/6`], `7/12` target-file edits, `274k` tokens.)*

**What stood out in Round 6:**

- Under the strict shared budget, **`always_ask_qa` (`6/12`) and `always_search_raw` (`6/12`) tied on official solves**, with `always_ask_qa` costing **14.7% fewer total A+B tokens** (paired Wilcoxon p = 0.0161) and editing the target file more often (`10/12` vs. `8/12`).
- **Both hybrid designs underperformed on cost (`+24.6%` to `+25.2%` vs. `always_ask_qa`, p = 0.0010) and solved fewer tasks (`3/12` for v1 `short_handoff_plus_hybrid`; `4/12` for the ask-first ablation `short_handoff_ask_or_search`).**
- **Observed routing collapse (`0/24` Q&A calls):** Across all 12 rollouts of `short_handoff_plus_hybrid`—and even across all 12 rollouts of `short_handoff_ask_or_search`, where we removed step-ID pointers and explicitly wrote *"prefer `ask_peer_a(question)` first"*—`Qwen3.5-9B` called `ask_peer_a` **zero times (`0/24`)**, routing every peer call to raw trace inspection while still paying `6.9k–7.8k` upfront short-handoff tokens and multi-turn raw-dump prefill.
- **Important epistemic caveats:** Round 6 tested **one 9B model** on **6 discriminative tasks x 2 tracks (`n=12` paired rollouts)**. While end-to-end token-cost differences are statistically strong (p = 0.0010–0.0161), binary solve-rate differences have **weak statistical evidence** (exact McNemar p = 0.25 for `6/12` vs. `3/12`; p = 0.50 for `6/12` vs. `4/12`; p = 0.125 vs. `repo_only`). We therefore **do not** claim that always-asking is universally optimal or that we have definitively proven a model-general causal mechanism for the `0/24` routing collapse—only that naive short-handoff + hybrid tool menus failed to yield the hoped-for synergy on `Qwen3.5-9B` under strict budget parity.

---

## 4. Related Work

Four closely related primary studies frame where our six-round empirical map fits:

- **Handoff Debt** — Dipesh KC and Anjila Budathoki, *"Handoff Debt: The Rediscovery Cost When Coding Agents Take Over Interrupted Tasks"* (EMNLP 2026, [ACL Anthology](https://aclanthology.org/2026.emnlp-main.738/), [GitHub](https://github.com/anjilab/agent-handoff-debt), [Dataset](https://huggingface.co/datasets/kc-academy/handoff-debt)). Introduces the interrupted-takeover SWE-bench protocol and shows that context-bearing handoffs cut rediscovery tokens substantially even when solve-rate gains are model-dependent. Our Rounds 5–6 reuse their pinned frozen checkpoints directly, confirm static `structured_notes` debt on smaller open models (`0/24`), and extend their four static views with live Q&A, raw BM25 search, deterministic manifests, and receiver-private multi-ticket controls.
- **SCH** — Guolong Zheng, Chen Hou, Xu Yang, Jianshan Zhang, and Tao Huang, *"Semantic Context Handoff with On-Demand Evidence for Long-Horizon Agents"* ([arXiv:2611.24357](https://arxiv.org/abs/2611.24357)). Proposes separating compact semantic state from separately addressable raw action–observation evidence so earlier evidence can re-enter on demand (`86.9%` Pass@1 at 43% fewer tokens on their 150-task SWE-bench setup). Our Rounds 4–6 directly stress-test that state–evidence separation across cross-agent handoffs—confirming huge gains for zero-LLM deterministic manifests on short-horizon structured tool traces (R4), while surfacing multi-turn prefill inflation (R5) and hybrid tool-routing collapse on a 9B receiver (R6).
- **HSC-Bench** — Wenyuan Li, Guang Li, Dongyuan Li, Keisuke Maeda, Takahiro Ogawa, and Miki Haseyama, *"Benchmarking Task Takeover Across Agent Handoffs"* ([arXiv:2610.36523](https://arxiv.org/abs/2610.36523)). Evaluates 1,039 takeover tasks along two separate axes: *repository evidence recovery* and *state continuation*, finding that the best evidence-recovery models are not always the best continuation models. Our Round 6 Phase 1 diagnostic independently mirrors that decoupling on Handoff Debt (`5/8` target-file edits vs. `1/8` official passes under upfront raw evidence).
- **AgentWebBench** — Shanshan Zhong, Kate Shen, and Chenyan Xiong, *"AgentWebBench: Benchmarking Multi-Agent Coordination in Agentic Web"* ([arXiv:2604.10938](https://arxiv.org/abs/2604.10938)). Studies decentralized coordination where user agents query content-owning agents through controlled interfaces rather than direct raw corpus access. Our comparison between interactive Peer A Q&A (`ask_peer_a`) and direct raw trajectory retrieval (`traj_search_only` / `ref_manifest_plus_search`) tests the analogous interface-vs.-raw-corpus boundary inside multi-agent coding and workplace handoffs.

---

## 5. Practical Guidance & Open Questions

Rather than a single winning handoff recipe, our six rounds point to a **regime-dependent decision map**:

- **Short, aligned tasks where G<sub>B</sub> names all targets and Peer A is strong:** Use a concise goal-aware handoff. Adding raw trajectory search adds token overhead without improving accuracy (R1, R3).
- **Short-horizon structured-JSON traces with receiver-private keys (k<sub>B</sub>):** Use a **zero-LLM deterministic structural manifest + fallback search** (`ref_manifest_plus_search`). Avoid LLM-authored citation prose around pointers, which encourages lazy skipping (R4).
- **Active concurrent work with evolving state:** Do not rely on naive static-index search over raw logs; use live change alerts / bidirectional coordination unless traces grow large enough (`>25k` chars) to bloat repeated Q&A prefills (R2).
- **Long-horizon noisy software repair takeovers:** Inspect the frozen repository first, then use targeted on-demand **interactive Q&A (`live_qa_peer_a` / `always_ask_qa`)** before dumping raw shell logs into a multi-turn prompt—and be wary of offering an upfront summary alongside a wide hybrid tool menu without verifying that your receiver actually routes across both channels (R5, R6).

### Open Questions We Did Not Resolve

1. **Cross-model generality of Round 6's `0/24` routing collapse:** Does a frontier coding model or a 35B+ receiver dynamically mix `ask_peer_a` and `open_peer_ref` under a shared budget, or does the presence of an upfront prose handoff suppress follow-up Q&A across scales?
2. **Programmatic routing vs. prompt-level tool menus:** What if the *harness* routes by default (e.g., deterministic ticket-ID filtering inside `ask_peer_a` to prevent R5's BM25 false denial on `sphinx-9673`, escalating to `open_peer_ref` only on low-confidence retrieval) instead of asking the LLM to juggle 4 peer tools?
3. **Prefix-caching economics:** `Qwen3.5` uses a hybrid Gated DeltaNet architecture with 0% KV prefix-cache hit rate in vLLM, maximizing the wall-clock penalty of static manifests across 22–28 turns. Standard Transformer models with KV prefix caching would alter latency (though not total input-token billing).
4. **Statistical power on real SWE-bench Verified:** Larger samples (`50+` solvable checkpoints) and stronger coding backbones are needed to confirm binary resolve-rate differences alongside our statistically significant token-cost findings.

---

*Transparency note: All external benchmarks used in this study ([Handoff Debt](https://github.com/anjilab/agent-handoff-debt), [kc-academy/handoff-debt](https://huggingface.co/datasets/kc-academy/handoff-debt), [SWE-bench Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified), and [WorkBench](https://github.com/olly-styles/WorkBench)) are publicly linked above. The internal experiment harness and raw rollout logs reside in a private research repository; full aggregate statistics, paired matrices, prompts, and reproduction recipes are published openly in the **[Companion Experiments Record](/exps/peer-trajectory-handoffs/)**.*
