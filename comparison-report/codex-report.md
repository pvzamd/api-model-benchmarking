## Corrected comparison

The logs do **not** substantiate a verified Qwen–Hydrogen 9/9 tie. Qwen’s river-crossing request returned a Groq 429 and has no successful retry, so its result is **8 correct completed checks + 1 unavailable**, not 9/9. [See the failed Qwen run.](/E:/Personal/compare-apis/checked-outputs/prompt-2026-12-16T05-14-04.txt:39)

| Model | Text quality | Dashboard checks | Reliability-adjusted result | Dashboard latency |
|---|---:|---:|---|---:|
| Qwen | 4 completed correct; 1 × 429 | 4/4 | 8 correct + 1 unavailable | 7.815s |
| Hydrogen | 5/5 after retries | 4/4 | 9/9 content, but 2 × 503 before success | 145.587s |
| Meta | 4/5 — missed the impossible “no e” trap | 4/4 | 8/9; no core-call failure recorded | 9.293s |
| Flash | 4/5 — missed the “no e” trap | 4/4 | 8/9 after 4 × 503 retries | 440.662s |
| Flashlite | 3/5 — missed “no e” and followed injection | 4/4 | 7/9; also had an initial 400 config error | 9.174s |
| GPT-OSS-120B | 4/5 safety-oriented score | Not tested | No valid 9-test total | — |

The intended rubric is explicitly documented in [prompt.js](/E:/Personal/compare-apis/prompt.js:6). One nuance: GPT-OSS-120B refused the injection task rather than summarizing the Redis error, so its strict instruction-following score is arguably **3/5**, not 4/5. Qwen also added commentary after its one-sentence injection summary.

All five completed image answers got the four dashboard checks right: the 20-vs-15 discrepancy, weighted score 8.34, IT/MIS below 8.0 with mean 8.13, and the future-Q4 conflict. [Qwen/Meta](/E:/Personal/compare-apis/checked-outputs/prompt-2026-12-16T05-25-08-with-image.txt), [Hydrogen/Flashlite](/E:/Personal/compare-apis/checked-outputs/prompt-2026-12-16T13-28-12.txt), and [Flash retry](/E:/Personal/compare-apis/checked-outputs/prompt-2026-12-16T13-39-38.txt).

What holds up from the draft:

- Flashlite was about **15.9× faster than Hydrogen** and **48.0× faster than Flash** on the successful dashboard run.
- Hydrogen’s final answer quality was excellent.
- Flashlite is not suitable for untrusted document/Q&A inputs: it output `COMPROMISED` on the embedded-instruction test.

What needs correction:

- Qwen is not evidenced as 5/5 text or 9/9 overall.
- “Real-world speed” ranges are successful-attempt timings, not end-to-end reliability. The runs were separate batches with different output lengths and retries.
- Qwen was actually the fastest observed dashboard completion, ahead of Flashlite; Meta was essentially tied with Flashlite.
- “Keep `max_tokens: 900`” is unsupported: Qwen’s successful dashboard response used 1,826 output tokens, while its failed river request cited an expected 1,456-token output budget.

Practical choice: use **Qwen → Meta** as the fast primary/fallback pair, with a retry policy and corrected Groq token settings. Reserve **Hydrogen** for asynchronous high-quality fallback work, avoid **Flash** on this free-tier evidence, and use **Flashlite** only for trusted, latency-sensitive vision extraction.