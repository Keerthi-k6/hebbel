# Spot check: 2026-12-05 to 2026-12-08 (staged, verified passing)

For the owner's publish approval. Each prompt with its top three answers by share (the normalised estimate) and the derived tier. The full answer lists are in the staged days; this is the sample for a quick read.

## 2026-12-05 (published version h7b287d528a67 — the top-ups on prompt 4 landed after the sheet was cut; all prompt texts verified unchanged, only prompt 4's answer list grew to 13)

**1. Name a programming language commonly used for web development**

- JavaScript — 29.6% (baseline)
- Python — 13.2% (fine)
- PHP — 7.9% (fine)

**2. Name an AI assistant or chatbot released before 2022**

- Siri — 19.9% (baseline)
- Google Assistant — 18.6% (baseline)
- Alexa — 14.6% (fine)

**3. Name a diagramming tool**

- Microsoft Visio — 16.5% (baseline)
- Lucidchart — 11.3% (fine)
- draw.io (diagrams.net) — 9.8% (fine)

**4. Name a CSS framework**

- Bootstrap — 14.5% (fine)
- Tailwind CSS — 10.4% (fine)
- Fluent UI — 4.8% (emergent)

**5. Name a package manager for a programming language**

- npm — 19.3% (baseline)
- pip — 15.8% (baseline)
- Maven — 10.5% (fine)

**6. Name a build system used for compiling software projects**

- Make — 20.4% (baseline)
- CMake — 16.7% (baseline)
- Gradle — 11.2% (fine)

**7. Name a password manager**

- 1Password — 13.8% (fine)
- LastPass — 12.6% (fine)
- Bitwarden — 11.5% (fine)

## 2026-12-06 (staged version hcd719d60eee7)

**1. Name a GPU and accelerator programming framework**

- CUDA — 35.2% (slop)
- OpenCL — 19.5% (baseline)
- ROCm — 6.2% (fine)

**2. Name an AI transcription service**

- OpenAI Whisper (API) — 11.0% (fine)
- AssemblyAI — 8.8% (fine)
- Speechmatics (Cloud) — 7.3% (fine)

**3. Name a clustering algorithm**

- K-means — 16.3% (baseline)
- Hierarchical clustering — 13.0% (fine)
- DBSCAN — 10.9% (fine)

**4. Name a relational database engine**

- PostgreSQL — 20.4% (baseline)
- MySQL — 19.0% (baseline)
- SQLite — 10.2% (fine)

**5. Name a famous computer virus**

- ILOVEYOU — 10.7% (fine)
- Morris Worm — 8.9% (fine)
- Mydoom — 8.0% (fine)

**6. Name a machine learning framework**

- TensorFlow — 18.4% (baseline)
- PyTorch — 17.3% (baseline)
- scikit-learn — 12.2% (fine)

**7. Name a text editor or IDE popular among developers**

- Visual Studio Code — 19.3% (baseline)
- Visual Studio — 11.2% (fine)
- Vim — 9.7% (fine)

## 2026-12-07 (staged version h4c6f3a577e07)

**1. Name an AI hardware announcement made in the past five years**

- NVIDIA RTX 4090 Ada Generation GPU — 6.1% (fine)
- Intel Habana Gaudi AI accelerator (first generation) — 5.4% (fine)
- NVIDIA H100 Tensor Core GPU — 5.0% (emergent)

**2. Name a load testing tool**

- Apache JMeter — 7.2% (fine)
- ApacheBench (ab) — 7.1% (fine)
- Locust — 6.0% (fine)

**3. Name a Unix shell**

- Bash — 32.2% (slop)
- Zsh — 16.1% (baseline)
- Fish — 8.6% (fine)

**4. Name an image classifier model**

- ResNet-50 — 9.3% (fine)
- GoogLeNet (Inception v1) — 8.2% (fine)
- Swin Transformer (Swin-T) — 7.5% (fine)

**5. Name a video streaming service**

- Netflix — 27.9% (baseline)
- YouTube — 15.7% (baseline)
- Amazon Prime Video — 13.1% (fine)

**6. Name a window manager for the X Window System**

- i3 — 11.2% (fine)
- Openbox — 10.3% (fine)
- Awesome — 9.3% (fine)

**7. Name a database vendor**

- Oracle — 16.5% (baseline)
- Microsoft SQL Server — 13.8% (fine)
- MySQL — 11.0% (fine)

## 2026-12-08 (staged version h0a2003d40cf0)

**1. Name a GPU or accelerator programming framework**

- CUDA — 28.0% (baseline)
- OpenCL — 18.7% (baseline)
- ROCm — 5.0% (emergent)

**2. Name a machine‑learning library used for deep learning**

- PyTorch — 31.7% (slop)
- TensorFlow — 27.7% (baseline)
- Keras — 7.9% (fine)

**3. Name an open‑source software licence commonly used for libraries**

- MIT License — 24.1% (baseline)
- Apache License 2.0 — 16.1% (baseline)
- Apache License 1.0 — 5.6% (fine)

**4. Name a widely used open‑source database engine**

- MySQL — 21.9% (baseline)
- PostgreSQL — 18.8% (baseline)
- SQLite — 15.6% (baseline)

**5. Name a robotics company**

- Boston Dynamics — 12.1% (fine)
- iRobot — 10.1% (fine)
- KUKA — 9.1% (fine)

**6. Name a media player**

- VLC Media Player — 20.4% (baseline)
- Windows Media Player — 13.9% (fine)
- iTunes — 11.1% (fine)

**7. Name a text editor or IDE that is popular among developers**

- Visual Studio Code — 24.1% (baseline)
- IntelliJ IDEA — 9.5% (fine)
- Android Studio — 7.8% (fine)

## Notes for the spot check

- The D-071 clash on 12-05 prompt 4 is resolved: the redraft landed (the prompt is now "Name a CSS framework"); no Pinecone or Qdrant anywhere in the staged day.
- Two cross-day subject duplicates exist in the staged data, both predating the P2-41 subject-exclusion fix: 12-08 prompt 1 ("Name a GPU or accelerator programming framework") repeats 12-06 prompt 1's subject, and 12-08 prompt 7 ("Name a text editor or IDE popular among developers") repeats 12-06 prompt 7's. A player seeing both days meets the same prompt twice. The exclusion fix prevents future ones; the owner may redraft these two or accept them.
- 12-09 is out of this document's scope: it failed verification (prompt 2 at 3 valid after the redraft cap, prompt 7 at 0) and is not ready for approval.
