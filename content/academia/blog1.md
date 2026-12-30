---
title: Anomaly Detection using Isolation Forest (and Deep Isolation Forest)
date: 2026-11-26
author: Madhu Satyakumar
draft: false
---

The 2008 paper by Liu, Ting, and Zhou is, as far as I can tell, one of the cleanest algorithmic flips in applied ML: instead of modeling what *normal* data looks like and flagging everything far away, **Isolation Forest** just makes random cuts and counts how fast a point ends up alone. Fifteen years later, Xu, Pang, Wang, and Wang (IEEE TKDE 2023) published **Deep Isolation Forest (DIF)**, which keeps that exact random-cut core and pairs it with something slightly absurd — *untrained* random neural networks — to fix the blind spots of axis-parallel slicing. I haven't reproduced their full 18-dataset benchmark suite locally, so what follows is a walkthrough of the mechanics, the minimal `scikit-learn` baseline, and the numbers and ablations reported in the 2023 paper.

**Why random cuts work at all.**

Traditional unsupervised anomaly detectors spend most of their compute budget profiling the majority class — distances to neighbors, local density estimates, generative likelihoods. Isolation Forest skips all of that on a two-word bet: anomalies are *few and different*, so random partitions isolate them near the root of a tree while dense normal clusters force many cuts.

To build one isolation tree (iTree), we take a small random subsample (256 points is the classic default) and recurse:

1. Pick a random feature.
2. Pick a random threshold between that feature's min and max.
3. Split points below and above it, repeating until each point sits alone or we hit a depth cap.

A single tree is noisy — maybe it got lucky, maybe not — so we average path length $E[h(x)]$ across hundreds of trees and normalize it against the expected path length of an unsuccessful BST search $c(n)$:

$$
s(x) = 2^{-\frac{E[h(x)]}{c(n)}}
$$

Scores near `1` get isolated almost immediately (likely anomalous). Scores well below `0.5` live buried inside crowded regions (likely normal). Linear time complexity, small subsamples, no labels, no Gaussian assumptions — and in `scikit-learn` it's basically a toy-sized script:

```python
import numpy as np
from sklearn.ensemble import IsolationForest

rng = np.random.RandomState(42)

# 1,000 "normal" points clustered around the origin
normal = rng.normal(0, 1, size=(1000, 2))

# 20 "weird" points scattered far and wide
weird = rng.uniform(-6, 6, size=(20, 2))

X = np.vstack([normal, weird])

model = IsolationForest(
    n_estimators=300,     # number of trees
    max_samples=256,      # subsample size per tree
    contamination=0.02,   # expected fraction of anomalies
    random_state=42
)
model.fit(X)

labels = model.predict(X)        # -1 = anomaly, 1 = normal
scores = model.score_samples(X)  # lower = more anomalous

print(f"Flagged {np.sum(labels == -1)} points as anomalies")
```

**Where axis-parallel slicing quietly breaks.**

Every split in classic Isolation Forest asks a single-axis question (`x < 5` or `y > 2`). Try cutting a ring of normal points with an anomaly sitting in the middle — every horizontal or vertical slice through the hole also slices straight through the ring. That leaves two distinct failure modes highlighted in Xu et al. (2023):

- **Hard anomalies (false negatives).** Points that are only unusual in *combinations* of features take just as many axis-aligned splits to isolate as normal points, so their path lengths blend in.
- **Ghost regions.** Plot the 2D anomaly score field and instead of smooth contours around the cluster, you get boxy, cross-shaped low-score artifacts extending into empty space. Those are artifacts of the cutting geometry, not the data — any real anomaly landing in a ghost zone gets under-scored.

Earlier patches like **Extended Isolation Forest (EIF)**, **SCiForest**, and **PIDForest** improved things by tilting hyperplanes or picking splits using variance/sparsity. EIF smooths the ghost regions considerably. Still, tilted planes are *straight* planes — you're still slicing a doughnut with a chef's knife and wishing it were curved.

**The DIF trick: bend the space, keep the knife.**

Instead of inventing a complicated non-linear splitting rule, DIF leaves the dumb axis-parallel cuts alone and feeds the data through an **untrained random neural network** first. No loss function, no gradient descent, no backprop. Just random weights and non-linear activations that fold and twist the coordinate grid — basically running your data through a sheet of origami before making straight cuts along the creases. Map those straight cuts back into the original space and you get curved, non-linear partitions for free.

One random projection could easily mangle a useful view, so DIF builds an ensemble of them — **50 random networks** by default, with **6 iTrees per view** (300 trees total). Across 50 warped views, some foldings will happen to push a trapped interior anomaly out into the open where two axis-aligned cuts isolate it. Because scores average across all trees, the anomaly only needs to be exposed in *some* views to float to the top.

**Wait — why *not* train the networks?**

This is the single result in the paper that made me double-take. Swapping in representations from *trained* deep anomaly detectors (Deep SVDD, RDP, REPEN, autoencoders) performed **5% to 15% worse** in AUC-ROC on average than plain random networks. Two plausible mechanisms explain why:

1. **Optimization collapses diversity.** Trained networks converge toward similar representations, starving the ensemble of the disagreement it needs.
2. **Loss functions smuggle in brittle assumptions.** A one-class objective shines when its geometry matches the dataset and actively hurts when it doesn't.

Sometimes unguided randomness really does beat careful optimization ¯\\\_(ツ)\_/¯ (at least when your downstream consumer is an ensemble of random trees).

**Two engineering tricks that keep it fast.**

Running 50 separate MLPs sounds wasteful until you borrow BatchEnsemble:

- **CERE (Computation-Efficient Representation Ensemble)** shares a single base weight matrix across all 50 networks and gives each member a tiny pair of random modulating vectors, executing the whole ensemble in one batched forward pass. In the paper's ablation across 10 datasets, that cut total runtime to roughly **1/10th** of the naive sequential loop with essentially unchanged accuracy.
- **DEAS (Deviation-Enhanced Anomaly Scoring)** notices that classic iForest throws away *margin* information — it counts cuts, not how far the point sat from each split threshold. Multiplying the path-length score by the point's average distance from the cut lifted AUC-PR by roughly **11%**.

And theoretically, DIF collapses cleanly back into its predecessors: set the network to a single linear layer with the **identity matrix** and you recover classic Isolation Forest; swap in a single random Gaussian linear projection to 1D and you recover Extended Isolation Forest. Add depth and non-linearities and you get curved partitions.

**What the published numbers show.**

Across the paper's 18 real-world datasets (network intrusion, credit card fraud, text, ecology, drug discovery, molecular graphs, spacecraft telemetry, ECG heartbeats):

- **Vs. isolation baselines on tabular data:** average AUC-PR jumped from **0.144** (classic iForest) to **0.351** — roughly a **144% improvement** — while also beating EIF by **61%** and PIDForest by **186%** in AUC-PR, and adding **4% to 11%** in AUC-ROC. It led every isolation method on every tabular dataset except AUC-PR on credit card fraud, where a nearest-neighbor method edged it out.
- **Vs. trained deep anomaly ensembles:** best on **7 of 10** datasets and roughly **two orders of magnitude faster** (one forward pass vs. full training epochs).
- **Graphs and time series:** swap the random MLP for an untrained GIN (molecular graphs) or an untrained dilated CNN (time series) and still train *nothing*. DIF took top spot on **3 of 4** graph datasets and **3 of 4** time-series datasets, outperforming specialized trained models. On ECG data with a drifting baseline, it still produced a sharp spike on the actual abnormal heartbeat instead of getting fooled by the drift.
- **Scaling:** near-linear with dataset size and dimensionality — a 10,000-feature dataset fit in roughly **3 GB** of RAM at default settings.

**When I'd actually pick each one.**

If I need a fast, zero-drama baseline in `scikit-learn` where outliers are obviously extreme on one or two features (and someone asks me to explain why a point got flagged), classic Isolation Forest is still hard to beat. I'd reach for DIF (`github.com/xuhongzuo/deep-iforest`) when anomalies hide in feature *interactions*, when dimensionality climbs, when I'm working on graphs or time series without wanting to maintain three different training pipelines, or when false negatives actually hurt (fraud, telemetry, medical monitoring).

**Looking forward.**

What sticks with me about DIF isn't just the 0.144 → 0.351 jump — it's the reminder that we sometimes jump straight to gradient descent out of habit. Here, an untrained random representation beat trained ones by 5%–15% AUC-ROC *and* ran ~100x faster, purely because diversity matters more to random partitioning than learned optimality. I suspect there's still a surprisingly large pocket of tabular, graph, and streaming problems where cheap, structured randomness — swapped backbones, zero training epochs, honest variance — quietly outperforms heavier end-to-end pipelines.

*Reference: H. Xu, G. Pang, Y. Wang, and Y. Wang, "Deep Isolation Forest for Anomaly Detection," IEEE Transactions on Knowledge and Data Engineering, vol. 35, no. 12, pp. 12591–12604, Dec. 2023. Code: [github.com/xuhongzuo/deep-iforest](https://github.com/xuhongzuo/deep-iforest).*
