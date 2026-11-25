---
title: holyduckinghackathon
date: null
author: Madhu Satyakumar
draft: false
---
Hey everyone! It’s been a while since I shared an update on what I’ve been working on, so I wanted to share the story behind one of our recent projects.

here is my dopee team!!!!!
![dope teammmmmmm](/static/images/holyduckinghackathon.jpeg)

**Niriksh 
Making Sense of Indian Construction Standards**

Some projects start with a cool idea. Others start because you look at a daily headache and wonder why nobody has fixed it yet.

For us, Niriksh started with a very real bottleneck: finding and applying Indian construction standards shouldn't be this hard.

Leading the team at **BYTEMINDS**, I got to work with a great group of developers to build **Niriksh**, an AI-powered BIS Standards Recommendation and Compliance Engine. Our goal wasn't to build just another generic chatbot or a clunky search bar. We wanted to make a tool that actually helps site engineers, contractors, and procurement teams find the exact standards they need without spending hours digging through massive PDFs and codebooks.

Taking this from a rough idea on paper to a live app meant a lot more than just writing code. We had to really understand how construction workflows operate, figure out the right search architecture, and tie all the moving parts together as a team.

### So, what does Niriksh actually do?

At its core, it lets you search for BIS/IS standards using plain, everyday language.

Say a contractor needs the exact standard for testing cement, steel, or aggregates. They might not remember the specific IS code off the top of their head, but they know what they’re trying to do on-site. With Niriksh, they just describe what they need, and the system pulls up the right code.

From there, we built out a few features to make it genuinely useful on the job:

**1. Multilingual & Hinglish Search**
Not everyone working on a construction site is searching in textbook technical English. To make the tool accessible, we added support for **Hindi, Telugu, Tamil, and Bengali**, plus **Hinglish** transliterations. You can type in something like *"sariya 16mm"* or *"chhat ki cement"* and the system normalizes the query, maps it to the right technical terms, and finds the standard.

**2. Hybrid Search (Meaning + Exact Matches)**
This was easily one of the most fun technical hurdles to solve. Standard keyword search fails when someone phrases a problem differently than the codebook. On the flip side, pure semantic search gets the *vibe* of the query right, but often misses exact IS code numbers.
We combined both using **LanceDB**:

* **Dense Semantic Search (60% weight):** Using Sentence Transformers (`all-MiniLM-L6-v2`) to grasp the context of what the user is asking.
* **BM25 Lexical Search (40% weight):** To lock onto exact standard numbers, titles, and specific jargon.
We then fuse and re-rank the scores so you get the best of both worlds.

**3. Tracking Outdated Standards**
Pulling up a standard is great, unless it was withdrawn five years ago—which can cause massive compliance headaches. We built a lifecycle tracker that flags whether a code is **ACTIVE, SUPERSEDED, or WITHDRAWN**, points you to the newest replacement, and highlights recent amendments.

**4. Testing Dependencies & Tech Specs**
IS codes rarely exist in a vacuum; they constantly point to other codes for mandatory testing. For instance, if you're looking up cement standards, you also need to know about physical testing under IS 4031 or chemical analysis under IS 4032. Niriksh maps these dependencies automatically and pulls out key specs ,like compressive strength, setting time, and fineness , so you aren't just left staring at a code number.

**5. QCO & Regulatory Compliance**
For procurement teams, knowing whether a material requires mandatory BIS certification is huge. We integrated Quality Control Order (QCO) data and references under the BIS Act, 2016, so users can immediately see if a product falls under compulsory certification.

**6. Side-by-Side Scope Comparison**
Sometimes a search brings up three or four overlapping standards. Instead of making you guess which one applies, we added a comparison view that breaks down the differences in scope and material properties—like clearly distinguishing between OPC, PPC, and PSC cement codes.

**7. Auto-Generating Tender Clauses & Site Checklists**
We wanted to bridge the gap between finding a rule and actually using it in the field. Niriksh takes the relevant standards and generates ready-to-use tender specification clauses and site QA checklists (covering things like ISI license checks, Material Test Certificates, and cube sampling). You can export these straight to **PDF or DOCX**.

---

### How it works under the hood

When a user types a query, here is what happens in the background:

1. **Input:** Takes English, Hindi, Telugu, Tamil, Bengali, or Hinglish.
2. **Normalization:** Cleans up regional terms and maps local slang to technical synonyms.
3. **Guardrail & Expansion:** A local LLM setup (**Ollama + Phi-2.7B**) filters out irrelevant prompts, while an expansion engine adds related engineering terms.
4. **Hybrid Retrieval:** Runs BM25 (40%) and Semantic Search (60%) in parallel.
5. **Re-ranking:** Fuses the results based on weighted relevance.
6. **Enrichment:** Attaches lifecycle status, testing dependencies, tech specs, and QCO rules.
7. **Dashboard:** Displays everything cleanly with comparison tools and one-click document exports.

### The Tech Stack

* **Backend & UI:** Python, Streamlit
* **Search & ML:** LanceDB, Sentence Transformers (`all-MiniLM-L6-v2`), BM25, PyTorch
* **Local LLM Guardrail:** Ollama + Phi-2.7B
* **Doc Generation:** `python-docx`, `fpdf2`

We also put together an evaluation pipeline tracking **Hit Rate@K, Mean Reciprocal Rank (MRR), and latency** to make sure the retrieval stayed fast and accurate.

### What I Learned

Leading BYTEMINDS on this build taught me a lot. The biggest takeaway? Building a real-world AI tool isn't just about slapping an LLM onto a vector database. The hard part is designing the pipeline around messy human inputs, outdated data, and strict industry rules so the whole thing actually works reliably.

I’m really proud that we got to build something that goes beyond a typical college project and solves a genuine bottleneck for engineers on the ground.

Huge shoutout to **Team BYTEMINDS** for bringing this to life!

**Check out Niriksh here:**

* **Live App:** [https://niriksh-amrita.streamlit.app/](https://niriksh-amrita.streamlit.app/)
* **GitHub:** [https://github.com/mannank77/BYTEMINDS](https://github.com/mannank77/BYTEMINDS)