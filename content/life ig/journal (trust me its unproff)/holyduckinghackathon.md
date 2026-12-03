---
title: holyduckinghackathon
date: null
author: Madhu Satyakumar
draft: false
---
Okay, quick storytime. Imagine you're on a construction site, knee-deep in dust, and all you want to know is which standard applies to the cement or steel in front of you. Instead of getting a straight answer, you're handed a 400-page PDF codebook written in peak bureaucratic English. Fun, right? Yeah, not really.

So at this hackathon, my team and I decided to fix that exact headache.

First things first—here is my dopee team!!!!!
![dope teammmmmmm](/static/images/holyduckinghackathon.jpeg)

Meet **Niriksh**, built by **Team BYTEMINDS**—our attempt at making Indian construction standards (BIS/IS codes) actually make sense to real humans.

### Wait, why construction standards?

Most hackathon ideas start with *"wouldn't it be cool if..."* Ours started with *"why on earth is finding a single IS code still this painful?"*

Site engineers, contractors, and procurement folks don't always have exact four-digit code numbers memorized—and they definitely don't have hours to play Ctrl+F roulette across giant PDFs. We didn't want to make another generic chatbot that hallucinates numbers and calls it a day. We wanted something a real person on a real site could open, type whatever is in their head, and walk away with the exact answer they need.

### So, what does Niriksh actually do?

Think of it like a super-smart translator between **"normal human on a construction site"** and **"official BIS rulebook"**:

* **Speak your own language (literally):** Nobody on-site talks like a textbook. So Niriksh lets you search in plain English, **Hindi, Telugu, Tamil, Bengali, or full-on Hinglish**. Type something like *"sariya 16mm"* or *"chhat ki cement"* and it gets what you mean and tracks down the right standard.
* **Vibes + precision:** Whether you describe what you're doing in casual words or drop half a code number you barely remember, it connects the dots and pulls up the right match.
* **No accidental dinosaur codes:** Imagine building a whole spec around a rule that got retired five years ago. Niriksh flags whether a standard is **active, replaced, or withdrawn**, and points you straight to the latest version.
* **The "don't forget this" extras:** One code usually drags three testing codes along with it, plus rules about whether official BIS certification is mandatory. Niriksh surfaces those connected tests, key material specs, and certification requirements automatically—no rabbit holes required.
* **Side-by-side cheat sheet:** Got three similar standards and zero clue which one fits? Put them next to each other and compare what actually makes them different (like telling different cement grades apart in seconds).
* **Instant paperwork:** Finding the rule is only half the battle—you still have to put it in a tender or a site checklist. Niriksh turns what you found into ready-to-download **PDF or Word** checklists and tender clauses in one click.

### How does the magic happen? (The 10-second version)

You type whatever messy, half-Hinglish query is on your mind → Niriksh cleans it up, figures out what you're *actually* asking (and politely ignores random off-topic nonsense) → searches across meaning and exact code terms at the same time → wraps the best matches with live status, related tests, and compliance rules → hands you a clean dashboard and downloadable docs. Boom. Done.

### What we walked away with

Leading **BYTEMINDS** through this build taught me one huge thing: building a useful AI tool isn't about throwing fancy buzzwords at a screen. The real challenge is dealing with messy human inputs, outdated rulebooks, and strict real-world rules—and making the whole thing feel effortless at the end of it.

Super proud that we built something that actually solves a real-world bottleneck instead of collecting dust after demo day. Huge shoutout to **Team BYTEMINDS** for surviving the chaos and bringing this to life!

**Wanna poke around Niriksh yourself?**

* **Live App:** [https://niriksh-amrita.streamlit.app/](https://niriksh-amrita.streamlit.app/)
* **GitHub:** [https://github.com/mannank77/BYTEMINDS](https://github.com/mannank77/BYTEMINDS)