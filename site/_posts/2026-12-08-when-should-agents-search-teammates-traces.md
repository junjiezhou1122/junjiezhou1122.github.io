---
layout: post
title: "When Should Agents Search Their Teammates' Traces? Evidence Access in Multi-Agent Handoffs"
description: "An empirical investigation across six rounds and 7,158 rollouts—from controlled tool workspaces to real SWE-bench Verified takeovers—tracing why neither written handoffs, raw trace search, nor naïve hybrids win everywhere."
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

Consider a real handoff in a Python repository. On `sphinx-doc__sphinx-9673`—a benign documentation bug from [SWE-bench Verified](https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified) and [Handoff Debt](https://aclanthology.org/2026.emnlp-main.738/)—Peer A has already spent 43 tool calls inspecting Sphinx's `autodoc` extension, edited `sphinx/ext/autodoc/typehints.py`, and stopped while the test still fails. Now Receiver B inherits the frozen repository.

Why can't Peer A simply write down what Receiver B needs? In this particular bug, Google-style docstrings parsed by Napoleon produce a field named `"returns"` (plural), whereas `typehints.py` only checks for `"return"`. Peer A saw that exact string forty steps ago—alongside 42,000 characters of file dumps, greps, and failed test runs. If Peer A summarizes the session without knowing which detail will trip Receiver B up, the exact field name gets smoothed away. Even worse, when Peer A has been working across three tickets in a sprint and does not know which ticket Receiver B just pulled from a local queue, Peer A *literally cannot know* which 30 lines out of 199,000 characters to copy into a handoff note.

That observation gave us a clean starting bet: **stop relying on lossy handoff summaries and let Receiver B search Peer A's raw execution trace directly.**

Over six rounds of experiments (**7,158 receiver rollouts** across self-constructed stateful tool benchmarks in Rounds 1–4 and real frozen-repository software repair from Handoff Debt in Rounds 5–6), that simple bet broke four separate times—and each failure forced us to redesign the next experiment. Every detailed control, denominator, failure trace, and reproduction note lives in the **[Companion Experiments Record](/exps/peer-trajectory-handoffs/)**.

---

## 1. Raw trace search beats summaries on dense frozen logs—until both agents move at once

Our first test (Round 1; `2,004` rollouts across `84` self-constructed stateful tasks on `Qwen3.5-4B`, `Qwen3.5-9B`, and heterogeneous `4B -> 9B` teams) seemed to confirm the starting bet—with one immediate caveat.

Whenever Receiver B needed an unanticipated verbatim field buried inside Peer A's dense multi-row WorkBench outputs (`n = 72` pooled `4B+9B`), giving Receiver B BM25 search over Peer A's raw trace (`traj_search_only`) solved **79.2%** of tasks against **48.6%** for structured five-section handoffs (**+30.6 pp**, exact McNemar p = 3 × 10⁻⁶). Even frozen interactive Q&A lagged behind verified raw search (**-12.5 pp**, p = 0.049) because Peer A occasionally confabulated missing fields (`customer_phone=NaN` when the exact phone number sat verbatim in its own log) and receivers skipped asking in `32%–46%` of runs. When Peer A had misdiagnosed a code bug (`epistemic_error_audit`), unanchored raw search (`75.0%` on `9B`) beat both structured handoffs (`66.7%`) and an unverified hybrid (`58.3%`), where reading Peer A's written red herring anchored Receiver B into editing the wrong file.

Yet on short, aligned handoffs where Peer A already knew what mattered, raw search added zero accuracy while costing **1.5×–2.5× more tokens**. Already, "always search" was not free.

The real surprise arrived when we dropped the frozen-handoff assumption. In Round 2 (`1,670` rollouts across `95` two-wave tasks on `Qwen3.5-4B`, `Qwen3.5-9B`, and `Qwen2.5-7B-Instruct`), both agents worked concurrently across Wave 1 and Wave 2 while files and requirements evolved mid-flight. We expected raw trace search to hold its lead. Instead, on active evolving code (`LiveCodeCollab`, `n = 110`), **the ranking flipped completely**: live bidirectional communication solved **73.6%** at `39.2k` tokens, beating naive raw trace search (**55.5%** at `50.0k` tokens; **+18.2 pp**, p = 5.3 × 10⁻⁴). On dual-evolution tasks (`n = 30`), naive BM25 search collapsed to **13.3%** because unindexed retrieval mixed Wave-1 and Wave-2 edits and left stale Wave-1 values on disk in half the runs.

Only when evolving WorkBench traces grew long (`27k–40k` characters, `n = 25`) did raw search cross back ahead (**92.0%** at `74.2k` tokens vs. **64.0%** at `102.6k` tokens for live bidirectional messaging, p = 0.039), because repeated live clarifications forced Peer A to re-process its entire growing multi-wave history on every turn.

![Rounds 1 to 4 self-constructed benchmark reversals](/assets/img/peer-trajectory/fig1_r1_r4_reversals.svg)

---

## 2. Showing Peer A the exact goal refuted our long-trace hypothesis—and isolated the private-key wall

After Round 2, an obvious objection remained: in both earlier rounds, Peer A wrote its upfront handoff *without knowing Receiver B's downstream goal*. Perhaps raw trace search was only winning because we had blinded the sender.

In Round 3 (`1,548` rollouts across `84` tasks, holding the exact frozen trace T<sub>A</sub> and verbatim receiver goal G<sub>B</sub> identical across every arm), we tested that objection directly. Before running, we predicted that even with verbatim G<sub>B</sub>, a single-pass goal-aware handoff (`H_aware`) would still break on long `24k`-character traces with three buried entities because Peer A would miss details in context.

**The data refuted our own prediction.** On symmetric `Qwen3.5 (4B+9B)` (`n = 24`), revealing G<sub>B</sub> lifted `wb_long_multi_entity` from **0.0%** (`H_blind`) to **83.3%** (`H_aware`, p = 2 × 10⁻⁶)—actually **beating** `traj_search_only` (**75.0%**) at **3.8× fewer tokens** (`20.7k` vs. `78.8k`). Length alone does not break a capable goal-aware sender when G<sub>B</sub> explicitly names what to extract.

So why *did* `H_aware` still fail? Round 3 isolated a sharper information-theoretic boundary: **knowing Receiver B's goal (G<sub>B</sub>) is not the same as knowing Receiver B's lookup key (k<sub>B</sub>).**

When G<sub>B</sub> told Peer A *"look up the customer named in Receiver B's private Calendar/ticket file"*, Peer A saw the exact goal string—yet could not see the private file. On `wb_receiver_private_context` (16–22 candidate records, `n = 24` symmetric `Qwen3.5`), revealing G<sub>B</sub> produced **0.0 pp of gain** over a goal-blind handoff (**25.0%** vs. **25.0%**, p = 1.0), while `traj_search_only` hit **100.0%** (**+75.0 pp**, p = 8 × 10⁻⁶). Giving Peer A BM25 search over its *own* trace (`comm_aware_self_search`) made the separation unmistakable on `Qwen3.5-9B`: **12/12 (100%)** on named long traces vs. **0/12 (0%)** (`0/36` across all three models) on receiver-private keys. Even in code workspaces, scaling a staging snapshot from 6 subsystems to 24 caused all `12/12` goal-aware handoffs on `9B` to hit the 1,024-token output cap mid-enumeration, crashing pass rate from **75.0% (`H_blind`) to 8.3% (`H_aware`, p = 0.0078)** while raw search stayed at **100.0%**. Weak-sender asymmetry (`4B` Peer A -> `9B` Receiver B) likewise flipped named long traces back to raw search (`91.7%` vs. `75.0%`).

---

## 3. Zero-LLM structural manifests cut search cost—until we moved to real 22-turn software repair

Round 3 left a clear design target: when k<sub>B</sub> is private or the candidate set overflows a summary budget, Receiver B needs on-demand access to T<sub>A</sub>, yet blind BM25 search wastes tokens. Could a concise handoff with clickable `[ref:step_k]` pointers preserve 100% accuracy while cutting search cost?

Round 4 (`1,596` rollouts across `72` self-constructed tasks, 6 regimes) taught us to distrust LLM-authored prose around pointers. Even when every `[ref:step_k]` citation was 100% valid with zero hallucinations, an LLM summary wrapped around those pointers quietly induced **summary-trust lazy skipping**: on `wb_bulk_unpartitioned_private`, `37.5%–58.3%` of receivers stopped after reading the prose and never opened a single step, dragging `ref_llm_only` down **-33.3 pp** below raw search (**37.5%** vs. **70.8%**, p = 0.0078).

Stripping the LLM out completely—generating a **zero-LLM deterministic runtime manifest** (`ref_manifest_only`: `step_id`, tool name/arguments, and bare top-level dictionary keys, never interior values)—solved that problem on structured traces. On the 24-subsystem cliff, `ref_manifest_only` reached **100.0%** at **`11.9k` tokens** (**-37.5%** vs. `traj_search_only` `19.1k`, Wilcoxon p < 10⁻⁶). It failed only when k<sub>B</sub> was an unindexed interior value (`CORR-xxxxx` buried across 10 opaque log shards), where open-only manifests degraded into blind linear scanning (**7.38 opens/task**, `114.6k` tokens = **2.66× search cost**, p < 10⁻⁶) until paired with fallback BM25 (`ref_manifest_plus_search`: **100.0%** at `43.4k` tokens).

At the end of Round 4, `ref_manifest_plus_search` looked like our clean winner. Then we took it outside our own synthetic tool benches—and real software engineering immediately pushed back.

In Round 5, we moved to the external public **Handoff Debt** benchmark on real frozen SWE-bench Verified repositories (`12` self-verified benign tasks across `django`, `pytest`, `sphinx`, `sympy`, and `pylint`, evaluated on official `FAIL_TO_PASS` + `PASS_TO_PASS` tests across `Qwen3.5-35B-A3B` and `Qwen3.5-9B`; `264` rollouts following a `6`-task pilot). We kept two tracks strictly separate:

- **Track 1 (Unmodified External Handoff Debt, `144` rollouts):** Single-ticket published checkpoints where both G<sub>B</sub> and k<sub>B</sub> are public.
- **Track 2 (Controlled Multi-Issue Private Ticket, `120` rollouts):** Concatenates three real published traces (target in the middle, `185k–380k` raw chars); Peer A sees verbatim G<sub>B</sub>, while Receiver B reads its assigned ticket from a local git-excluded `ASSIGNED_TICKET.md` containing only the unmodified SWE-bench problem statement (zero answer leakage).

![Round 5 external Handoff Debt Track 1 versus Track 2 results](/assets/img/peer-trajectory/fig2_r5_handoff_debt.svg)

Two predictions from Rounds 1–4 held on real code, and one reversed hard:

1. **Static handoff debt and the G<sub>B</sub> vs. k<sub>B</sub> cliff both replicated.** On unmodified Track 1, published `upstream_structured_notes` resolved **0/24 (0.0%)** across both models—worse than inspecting the frozen repo alone (`repo_only`, **2/24 = 8.3%**). On Track 2, hiding `ASSIGNED_TICKET.md` collapsed `strong_goal_aware_handoff` from **3/24** (Track 1) to **0/24 (0.0%)** across both models while adding **`+28.3k` tokens over `repo_only`** (Wilcoxon p = 0.0006), whereas receiver-driven pull arms recovered **8/72 (11.1%)** combined and jumped **3.5×** in peer step opens.
2. **Reversal on raw-trace cost:** Unlike Rounds 1–4 (`2–7` turns over clean JSON), on 22-turn SWE-bench debugging over noisy shell traces, `traj_search_only` (`232k` T1 / `213k` T2) and `ref_manifest_plus_search` (`215k` T1 / `245k` T2) incurred a **`+34%` to `+61%` end-to-end token penalty** (Wilcoxon p < 10⁻⁴) because static manifests and raw shell dumps were re-prefilled across twenty turns.
3. **Interactive follow-up Q&A (`live_qa_peer_a`) led both tracks** (**5/24 = 20.8%** on Track 1 at **-63.7%** lower Peer A overhead than `strong_goal_aware_handoff`; **3/24 = 12.5%** on Track 2 at **`156.5k` total A+B tokens**, **-13.4%** cheaper than goal-aware, p = 0.0053, and **-36.2%** cheaper than `ref_manifest_plus_search`, p < 10⁻⁴).

Return to `sphinx-doc__sphinx-9673` to see *why* these two mechanisms felt complementary. On Track 1, Receiver B inspected `git diff` first and asked one surgical question about the Returns `field_name`; Peer A pulled `"returns"` from its own trace in `3.5k` peer tokens, and both `35B-A3B` and `9B` passed all tests. Yet on Track 2 (`35B-A3B`), Peer A's single-shot BM25 recall over the 3-ticket sprint pulled steps from a longer distractor (`sphinx-8548`) and Peer A falsely answered: *"Based on the provided execution trace, I did not investigate `sphinx-doc__sphinx-9673`."* On that exact run, `ref_manifest_plus_search` showed the per-ticket step range (`steps 89..128`), letting `35B-A3B` open the exact steps and pass.

---

## 4. Why "short handoff + ask or search" lost on `Qwen3.5-9B` under a shared budget

Round 5 left two concrete questions: first, why were overall solve rates so low (`0%–21%`, with `9/12` tasks unsolved across all arms)? Second, if interactive Q&A is cheap and concise while deterministic step pointers rescue Q&A retrieval misses, does **a short handoff plus on-demand choice between asking Peer A or inspecting raw steps** outperform always-asking or always-searching—once we strictly hold total peer-interaction budget equal so hybrid gets no hidden extra calls?

Before running that comparison, we audited Round 5's failures. Ten of twelve failed tasks had `edit_file = 0`: `max_tokens = 1024` had been truncating `Qwen3.5` mid-reasoning right after it diagnosed the root cause (e.g., on `pytest-10051` step 10), and predecessor `/testbed/` paths were confusing `run_bash`. Fixing both (`max_tokens = 2560`, `max_steps = 28`, `.` cwd clarity), we ran an 8-task Track 1 diagnostic probe on `Qwen3.5-9B` comparing `repo_only` against a **quarantined diagnostic upper bound** (`diag_observed_evidence_ub`: verbatim observed Peer A edit and traceback steps upfront, zero gold patch, excluded from fair strategy rankings).

The diagnostic exposed something we did not expect: **both `repo_only` and `diag_observed_evidence_ub` solved only `1/8 (12.5%)`**, even though **`5/8` (`62.5%` union) located and edited the exact target file** (under `diag_observed_evidence_ub`, `sphinx-11445` made 11 edits to `sphinx/util/rst.py` and still failed `0/2` tests). Round 5's floor was therefore a mix of a **genuine repair-capability ceiling** on hard bugs and **upfront raw-log anchoring**: handing Receiver B 4k–5k characters of failed Peer A logs at step 0 anchored it more than letting it read the frozen repo first.

Dropping the two 0-edit floor tasks (`sphinx-8548`, `sympy-21930`), we ran the fair controlled comparison on the **6 discriminative tasks across both Track 1 (Original) and Track 2 (Controlled Multi-Issue)** on `Qwen3.5-9B` (`n = 12` paired rollouts per arm across both tracks; `76` rollouts total including Phase 1). Every pull arm shared a single hard budget of **`K = 4` total peer calls** (`qa_calls + raw_calls <= 4`), and every token count included Receiver B + Peer A short-handoff generation + Peer A Q&A.

![Round 6 shared-budget hybrid comparison on Qwen3.5-9B](/assets/img/peer-trajectory/fig3_r6_hybrid.svg)

| Fair Arm (`n=12`) | Solved | Tgt Edit | Avg A+B Tok |
| --- | --- | --- | --- |
| Always-Ask (Peer A) | **6/12** (`3/6`, `3/6`) | **10/12** | **256k** (ref) |
| Always-Search (Raw) | **6/12** (`3/6`, `3/6`) | 8/12 | 301k (`+17.2%`, p = 0.016) |
| Short + Ask/Search | 4/12 (`3/6`, `1/6`) | 7/12 | 320k (`+24.6%`, p = 0.001) |
| Short + Ref Hybrid | 3/12 (`2/6`, `1/6`) | 6/12 | 321k (`+25.2%`, p = 0.001) |
| Repo Only | 2/12 (`1/6`, `1/6`) | 6/12 | 221k (`-13.7%`, p = 0.009) |

*(Quarantined diagnostic upper bound `diag_observed_evidence_ub`, excluded from fair ranking: `2/12` solved [`1/6`, `1/6`], `7/12` target edits, `274k` tokens.)*

The result was a clean negative for our hybrid design on `Qwen3.5-9B`:

- **Always-Ask (`6/12`, `256k` tokens) and Always-Search (`6/12`, `301k` tokens) both tripled `repo_only` (`2/12`) and even tripled `diag_observed_evidence_ub` (`2/12`)**, with Always-Ask saving **14.7% total A+B tokens** over Always-Search (paired Wilcoxon p = 0.0161).
- **Our first hybrid (`short_handoff_plus_hybrid`: short LLM summary + deterministic step-ref index + `ask_peer_a` / `open_peer_ref` / `search_peer_trajectory`) solved only `3/12` while costing `+25.2%` more total tokens than Always-Ask (Wilcoxon p = 0.0010).** Inspecting its tool traces revealed that across all `12/12` rollouts, Receiver B called `ask_peer_a` **zero times**, spending its shared budget clicking `list_peer_trajectory` and `open_peer_ref`.
- Suspecting that printing explicit step IDs in the upfront index biased the receiver toward raw opens, we ran a second hybrid ablation (`short_handoff_ask_or_search`): exact same short prose handoff *without* step IDs, plus explicit prompt guidance to prefer `ask_peer_a` first. It solved **`4/12`** (`3/6` Track 1, `1/6` Track 2), still cost **`+24.6%` more than Always-Ask (p = 0.0010)**, and **still called `ask_peer_a` zero times (`0/12`)—`0/24` across both hybrid variants**.

**What we can and cannot conclude from Round 6:** We ran Round 6 on **one 9B model** across **6 tasks × 2 tracks (`n = 12` paired rollouts)**. Paired A+B token-cost gaps are statistically strong (Wilcoxon p = 0.0010–0.0161), but binary solve-rate gaps have **weak statistical power** (exact McNemar p = 0.25 for `6/12` vs. `3/12`; p = 0.50 for `6/12` vs. `4/12`; p = 0.125 vs. `repo_only`). We therefore do **not** claim that always-asking is universally optimal or that `0/24` proves a model-general causal mechanism. What the data do show is a concrete practical warning: on a 9B receiver under strict budget parity, handing over an upfront summary alongside a multi-tool hybrid menu added cost (`+63k–65k` tokens) without delivering hybrid routing.

---

## 5. How this connects to recent handoff work

Four primary studies anchor different faces of this same problem:

- **Handoff Debt** — Dipesh KC and Anjila Budathoki, *"Handoff Debt: The Rediscovery Cost When Coding Agents Take Over Interrupted Tasks"* (EMNLP 2026, [ACL Anthology](https://aclanthology.org/2026.emnlp-main.738/), [GitHub](https://github.com/anjilab/agent-handoff-debt), [Dataset](https://huggingface.co/datasets/kc-academy/handoff-debt)). Introduces the interrupted-takeover SWE-bench protocol and shows that context-bearing handoffs cut rediscovery tokens substantially even when solve-rate effects vary by model. Rounds 5–6 build directly on their pinned checkpoints and extend their four static views with interactive Q&A, raw trace search, manifests, and a receiver-private multi-ticket control.
- **SCH** — Guolong Zheng, Chen Hou, Xu Yang, Jianshan Zhang, and Tao Huang, *"Semantic Context Handoff with On-Demand Evidence for Long-Horizon Agents"* ([arXiv:2611.24357](https://arxiv.org/abs/2611.24357)). Separates compact semantic state from separately addressable raw action–observation evidence (`86.9%` Pass@1 at 43% fewer tokens on their 150-task SWE-bench setup). Rounds 4–6 probe that state–evidence separation across two distinct agents—confirming large savings for zero-LLM deterministic manifests on structured short-horizon traces (R4), while surfacing multi-turn prefill inflation (R5) and hybrid routing failure on a 9B model (R6).
- **HSC-Bench** — Wenyuan Li, Guang Li, Dongyuan Li, Keisuke Maeda, Takahiro Ogawa, and Miki Haseyama, *"Benchmarking Task Takeover Across Agent Handoffs"* ([arXiv:2610.36523](https://arxiv.org/abs/2610.36523)). Splits 1,039 takeover tasks into *repository evidence recovery* and *state continuation*, finding that the top evidence-recovery models are not always the top continuation models—consistent with our Round 6 diagnostic where `5/8` tasks reached target-file edits yet only `1/8` passed official tests under upfront raw evidence.
- **AgentWebBench** — Shanshan Zhong, Kate Shen, and Chenyan Xiong, *"AgentWebBench: Benchmarking Multi-Agent Coordination in Agentic Web"* ([arXiv:2604.10938](https://arxiv.org/abs/2604.10938)). Evaluates user agents querying content-owning agents through controlled interfaces rather than direct raw corpus access—the web-scale counterpart of our `ask_peer_a` vs. `traj_search_only` contrast.

---

## 6. What we would actually build—and what remains open

Across six rounds, no single evidence-access policy dominated everywhere. The policy that fits depends on three observable properties of the handoff:

1. **Does Receiver B hold a private lookup key k<sub>B</sub> that Peer A cannot see?** If *no* and Peer A is capable, a concise goal-aware handoff is hard to beat on short-horizon tasks (R1, R3). If *yes*, upfront prose summaries degrade badly once the candidate space outgrows a summary budget (R3, R5 Track 2).
2. **Are Peer A's outputs compact structured JSON (short receiver horizon) or verbose shell logs (20+ turn debugging)?** On short-horizon structured tool logs, a **zero-LLM deterministic manifest + fallback search** wins on both accuracy and token cost (R4). On 20+ turn repository debugging over noisy shell traces, inspecting the frozen repo first and using targeted **on-demand Q&A** avoided both upfront anchoring and multi-turn raw-dump prefill bloat (R5, R6).
3. **Is state actively changing across concurrent waves?** If yes, naive BM25 over unversioned raw logs risks stale commits; pair raw logs with recency/version signals or active change alerts (R2).

### Open questions we did not answer

- **Does Round 6's `0/24` hybrid Q&A avoidance disappear on larger models?** Testing `Qwen3.5-35B-A3B` or frontier coding models on the same shared `K = 4` harness is needed before generalizing from `Qwen3.5-9B`.
- **Should routing live in the harness rather than the prompt?** Keeping Receiver B's tool menu simple—for instance, exposing `ask_peer_a` backed by deterministic ticket-range filtering inside the server, and escalating to raw step inspection only when retrieval confidence is low—might prevent both R5's BM25 false denial on `sphinx-9673` and R6's hybrid tool-menu crowding, but we have not tested that design yet.
- **How much does KV prefix caching shift the cost crossover?** `Qwen3.5` uses hybrid Gated DeltaNet layers with `0%` KV prefix-cache hit rate in vLLM, magnifying wall-clock prefill penalties for static manifests; standard Transformer decoders would change latency (though not total input tokens billed).

---

## Appendix: Scope, Verification & Links

<details>
<summary>Benchmark provenance, token accounting, and data availability</summary>

<ul>
  <li><strong>Self-constructed suites (Rounds 1–4; <code>6,818</code> rollouts):</strong> Built over benign Python workspaces (<code>CodeCollabBench</code>, <code>LiveCodeCollab</code>, <code>GoalVisBench</code>, <code>NavFailBench</code>) and MIT-licensed <a href="https://github.com/olly-styles/WorkBench">WorkBench</a> (<code>WorkBenchCollab</code>, <code>LiveWorkBenchCollab</code>) across <code>Qwen3.5-4B</code>, <code>Qwen3.5-9B</code>, and <code>Qwen2.5-7B-Instruct</code>.</li>
  <li><strong>External benchmark (Rounds 5–6; <code>340</code> rollouts):</strong> Reuses pinned MIT-licensed <a href="https://github.com/anjilab/agent-handoff-debt">anjilab/agent-handoff-debt</a> (<code>7ae51d0b8e9d0d85c4326dc7eab4bcd9de560e78</code>), <a href="https://huggingface.co/datasets/kc-academy/handoff-debt">kc-academy/handoff-debt</a> (<code>79244eedc9d58349da0fcf1a2e05916e0ac5af00</code>), and <a href="https://huggingface.co/datasets/SWE-bench/SWE-bench_Verified">SWE-bench Verified</a>. Security/CVE/auth tasks were excluded; every included checkpoint passed a dual self-verification gate (<code>checkpoint = FAIL</code> and <code>gold_patch = 100% PASS</code> on official <code>FAIL_TO_PASS</code> + <code>PASS_TO_PASS</code> tests).</li>
  <li><strong>Token definitions:</strong> Rounds 3–6 include Peer A handoff/Q&amp;A generation tokens inside total end-to-end token counts (<code>total_tokens_incl_peer</code>); zero-LLM manifests incur <code>0</code> Peer A LLM tokens; published <code>upstream_structured_notes</code> are precomputed upstream and logged as <code>0</code> local peer tokens.</li>
  <li><strong>Public vs. private artifacts:</strong> All external benchmarks and papers are linked publicly above; the internal experiment harness and raw per-task rollout JSONLs remain in a private research repository. Complete round-by-round controls, paired matrices, failure traces, and replication settings are published openly in the <a href="/exps/peer-trajectory-handoffs/"><strong>Companion Experiments Record</strong></a>.</li>
</ul>

</details>
