# Spot check: 2026-12-16 and 2026-12-17 (published, verified passing)

Each prompt with its top three answers by share (the published, renormalised estimate) and the derived tier. Publishing drops unverified answers and renormalises the shares, so these numbers are the ones that ship. All shares are estimates. An earlier draft of this sheet listed the staged pre-publish shares; this version replaces it.

## 2026-12-16 (version hea1996ab320a)

**1. Name a transformer architecture model** (13 answers)

- BERT — 15.2% (baseline)
- GPT-3 — 12.7% (fine)
- GPT-4 — 11.4% (fine)

**2. Name a debugger used for software development** (13 answers)

- GDB — 14.5% (fine)
- Visual Studio Debugger — 13.4% (fine)
- LLDB — 10.9% (fine)

**3. Name a web analytics tool** (12 answers)

- Google Analytics — 43.8% (slop)
- Matomo — 10.0% (fine)
- Adobe Analytics — 8.8% (fine)

**4. Name a neural network architecture** (16 answers)

- Convolutional Neural Network (CNN) — 12.5% (fine)
- Transformer — 11.5% (fine)
- Recurrent Neural Network (RNN) — 9.4% (fine)

**5. Name a terminal emulator** (14 answers)

- GNOME Terminal — 14.6% (fine)
- Konsole — 12.2% (fine)
- xterm — 11.0% (fine)

**6. Name a fundamental data structure** (19 answers)

- Array — 13.3% (fine)
- Linked list — 10.9% (fine)
- Stack — 9.1% (fine)

**7. Name a historic programming language** (20 answers)

- FORTRAN — 10.5% (fine)
- COBOL — 9.7% (fine)
- LISP — 8.8% (fine)

## 2026-12-17 (version h70c5e2bc5dec)

**1. Name an AI writing assistant** (15 answers)

- ChatGPT — 23.0% (baseline)
- Grammarly — 12.5% (fine)
- Jasper — 9.4% (fine)

**2. Name a laptop maker** (15 answers)

- Apple — 23.3% (baseline)
- Dell — 18.6% (baseline)
- Lenovo — 14.0% (fine)

**3. Name a discontinued software product** (16 answers)

- Microsoft Windows Phone — 15.6% (baseline)
- Adobe Flash Player — 14.3% (fine)
- Google Reader — 11.7% (fine)

**4. Name a deprecated programming language** (13 answers)

- COBOL — 14.9% (fine)
- FORTRAN 77 — 12.4% (fine)
- Pascal — 11.1% (fine)

**5. Name a JavaScript runtime** (13 answers)

- Node.js — 30.7% (slop)
- Deno — 16.7% (baseline)
- Bun — 11.1% (fine)

**6. Name a pioneering website from the early web era** (13 answers)

- Project Gutenberg website (1991) — 14.8% (fine)
- Hotmail (first webmail service, 1996) — 11.1% (fine)
- Yahoo! (1994) — 10.0% (fine)

**7. Name a markup language used for structuring documents** (15 answers)

- HTML — 29.5% (baseline)
- XML — 17.8% (baseline)
- Markdown — 14.2% (fine)

## Notes for the owner

- Subject overlap inside 12-16: prompt 1 (transformer architecture model) and prompt 4 (neural network architecture). Transformer is the second answer of prompt 4, and BERT and the GPT models are in prompt 1, so a player who knows one prompt gets a hint for the other. Different questions, related subjects. Redraft prompt 4 or accept.
- Subject overlap across 12-16 and 12-17: 12-16 prompt 7 (historic programming language) and 12-17 prompt 4 (deprecated programming language) share COBOL and FORTRAN as top answers. Redraft one or accept.
- Earlier published days touch programming languages only in different framings (web development, newcomer, package registry). No exact prompt repeats found for the other subjects.
- 12-16 prompt 6 was redrafted by the pipeline (outages to fundamental data structure) after outage answers could not verify. 12-17 passed with top-ups only.
- The D-071 Pinecone and Qdrant guide-example gate runs at publish and will refuse a clash. No such subject appears in these two days.
- The approval covers publishing both days contiguously after 12-15, dev only, no deploy from this session.
