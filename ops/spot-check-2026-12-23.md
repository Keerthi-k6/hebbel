# Spot check: 2026-12-23 (published, verified passing)

Each prompt with its top three answers by share (the published, renormalised estimate) and the derived tier.

The second-model recheck ran on Claude (claude:haiku, decision D-123, enterprise login) because the Groq recheck quotas were spent. Sources were checked by Claude agents. Prompt 7 was hand-extended with six answers sourced from Hugging Face model cards (Kandinsky, Stable Cascade, PixArt-alpha, Playground v2.5, Wuerstchen, Kolors), and DALL·E 3 was dropped because its page does not say diffusion. Answers citing two pages flagged as carrying instructions (requests docs, smolagents) were removed by hand.

## 2026-12-23 (contentVersion h53dd9650da3b, day number 22)

**1. Name a documentation generator** (18 answers)

- Doxygen — 14.6% (fine)
- Sphinx — 13.4% (fine)
- Javadoc — 11.0% (fine)

**2. Name a screenshot tool** (15 answers)

- Snipping Tool — 16.2% (baseline)
- ShareX — 14.9% (fine)
- Greenshot — 12.2% (fine)

**3. Name a Python library** (14 answers)

- NumPy — 16.0% (baseline)
- Pandas — 14.7% (fine)
- Matplotlib — 10.7% (fine)

**4. Name a loss function** (17 answers)

- Cross‑Entropy Loss — 21.2% (baseline)
- Huber Loss — 13.5% (fine)
- Hinge Loss — 11.5% (fine)

**5. Name an agent framework** (12 answers)

- LangChain — 28.5% (baseline)
- AutoGen — 12.8% (fine)
- CrewAI — 12.8% (fine)

**6. Name a sorting algorithm** (18 answers)

- QuickSort — 19.5% (baseline)
- Merge Sort — 13.3% (fine)
- Heap Sort — 10.7% (fine)

**7. Name a diffusion model** (13 answers)

- Stable Diffusion — 45.8% (slop)
- Stable Diffusion XL — 11.0% (fine)
- Stable Diffusion 1.5 — 9.1% (fine)
