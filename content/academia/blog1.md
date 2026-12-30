---
title : Anomaly Detection using Isolation Forest
date: 2026-11-26
author: Madhu Satyakumar
draft: False
---

# Finding the Odd One Out: A Friendly Guide to Isolation Forest (and Its Deep Cousin)

Picture a crowded wedding reception. Hundreds of guests in suits and dresses are dancing, eating, and chatting. Then someone walks in wearing a full scuba diving suit.

You don't need a statistics degree to spot that person. You don't have to measure the average distance between every pair of guests or calculate the "density" of the crowd. They just *stand out*. If you had to describe them in one sentence, you could do it immediately: "the one in the wetsuit."

That intuition is the whole idea behind **Isolation Forest**, one of the most popular anomaly detection algorithms in use today. In this post I'll walk through how it works, why people love it, where it quietly fails, and how a newer idea called **Deep Isolation Forest** fixes some of those failures in a surprisingly clever way.

---

## Why Anomaly Detection Matters

Anomalies, also called outliers, are the data points that don't fit. They're often the most important points in a dataset:

- A credit card transaction that doesn't match your spending habits might be **fraud**.
- A spike in network traffic at 3 a.m. might be a **cyberattack**.
- A strange reading from a spacecraft sensor might be an **early sign of failure**.
- An irregular heartbeat in ECG data might be a **medical emergency**.

The tricky part is that anomalies are rare, and we usually don't have labels telling us which points are weird. So we need methods that can find the odd ones out without being told what "odd" looks like.


## The Big Idea: Don't Profile Normal, Isolate Weird

Most traditional anomaly detectors try to model what *normal* looks like first. Distance-based methods ask how far a point is from its neighbours. Density-based methods ask how crowded a point's region is. Anything that doesn't fit the model gets flagged.

Isolation Forest, introduced by Liu, Ting, and Zhou in 2008, flips that around. It doesn't try to understand normal data at all. Instead, it relies on a simple observation:

> **Anomalies are "few and different." Because of that, they're easier to separate from everything else.**

Think about playing a game of "Guess Who?" If your mystery person is the only one with a red hat, you'll find them in one or two questions. If they look like everybody else, you'll need many more questions to narrow it down.

Isolation Forest plays that game with your data, using random questions.


## How It Works (No Heavy Math)

### Step 1: Build a random tree

Take a small random sample of your data. 256 points is the classic default. Then:

1. Pick a **random feature**, such as "transaction amount."
2. Pick a **random split value** somewhere between that feature's minimum and maximum.
3. Divide the data into two groups: points below the split and points above it.
4. Repeat inside each group until every point is alone, or until you hit a depth limit.

The result is called an **isolation tree** (iTree).

### Step 2: Measure how quickly each point got isolated

Count how many splits it took to isolate each point. That count is its **path length**.

- **Normal points** sit in dense clusters, so you need many cuts to separate one from its neighbours. They end up deep in the tree.
- **Anomalies** sit out on their own, so a few random cuts usually isolate them. They end up near the top.

### Step 3: Build a whole forest and average

One random tree is noisy. Maybe it got lucky, or unlucky, with its cuts. So we build a **forest** of hundreds of trees and average each point's path length across all of them.

The final anomaly score is based on that average:

$$
s(x) = 2^{-\frac{E[h(x)]}{c(n)}}
$$

Here, $E[h(x)]$ is the average path length and $c(n)$ is a normalising factor. In plain English:

- A score **close to 1** means the point gets isolated very quickly, so it's probably an anomaly.
- A score **well below 0.5** means the point is buried deep in the trees, so it's probably normal.

That's the entire algorithm: random questions, count the steps, and average.

---

## Why Everyone Loves It

Isolation Forest has become arguably *the* go-to anomaly detector, and it earns that reputation for several reasons:

1. **It's fast.** It has linear time complexity and works on small subsamples, so it scales to huge datasets easily.
2. **It makes few assumptions.** It doesn't assume your data is Gaussian, clustered, or anything else in particular. It just looks for things that are easy to separate.
3. **It needs no labels.** It's fully unsupervised.
4. **It works well out of the box.** It performs consistently across many different benchmarks without much tuning.
5. **It's easy to use.** It's a few lines of code in scikit-learn.

Here's what that looks like:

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

So far, so good. But every algorithm has a blind spot, and Isolation Forest has two important ones.



## Where Isolation Forest Struggles

A 2023 paper in *IEEE Transactions on Knowledge and Data Engineering*, **"Deep Isolation Forest for Anomaly Detection"** by Hongzuo Xu, Guansong Pang, Yijie Wang, and Yongjun Wang, explains these weaknesses clearly. Both come from the same root cause: **Isolation Forest can only make straight cuts, parallel to the axes.**

Every split looks at just one feature: "Is X less than 5?" or "Is Y greater than 2?" It's like trying to carve a sculpture using only horizontal and vertical slices.

### Problem 1: "Hard" anomalies

Imagine your normal data forms a **ring**, like a doughnut, and the anomalies sit in the **hole in the middle**.

Try isolating those middle points with only vertical and horizontal cuts. You can't do it cleanly. Every straight line through the centre also slices through the ring of normal points. Eventually you *will* isolate the anomalies, but it takes so many cuts that their path lengths look just like normal points.

The anomaly can only be identified by looking at the *combination* of features, not each one separately. Isolation Forest looks at one feature at a time, so it misses these cases. These misses are **false negatives**, and in fraud detection or medical monitoring, a missed anomaly can be the most expensive kind of mistake.

### Problem 2: "Ghost regions"

The second issue is subtler. If you plot Isolation Forest's anomaly scores across a whole 2D space, you'd expect smooth, roughly circular contours around your data: the further from the cluster, the higher the score.

Instead, you get strange **rectangular artefacts**. These are cross-shaped or boxy regions where the scores are unexpectedly low, even though there's no data there. The researchers call these **ghost regions**. They're a side effect of axis-parallel cutting, and they're a property of the algorithm, not the data.

So if a real anomaly happens to land in one of these ghost zones, Isolation Forest may score it as normal.

### "Didn't someone already fix this?"

People have tried. Several extensions exist:

- **Extended Isolation Forest (EIF)** uses randomly tilted hyperplanes instead of axis-parallel cuts.
- **SCiForest** looks for optimal slicing hyperplanes.
- **PIDForest** chooses splits more intelligently based on variance and sparsity.

These help. EIF in particular produces much smoother score maps. But as the paper points out, they're all still drawing **straight lines**. Tilted straight lines are better than axis-aligned ones, but you still can't carve a circle out of a doughnut with any number of straight cuts without a lot of effort.

What we really want is **curved, non-linear cuts**.



## Enter Deep Isolation Forest (DIF)

This is where the paper gets clever. Instead of inventing a complicated new way to make curved cuts, the authors asked a different question:

> *What if we keep the simple straight cuts, but bend the space the data lives in?*

### The core trick: random neural networks, untrained

DIF passes the data through a **neural network that has never been trained**. Its weights are just randomly initialised, and there's no optimisation, no loss function, and no backpropagation.

That sounds odd. What good is an untrained network?

Even a random neural network, with its non-linear activation functions, **twists, stretches, and folds** the data into a new shape. The paper shows a neat grid of points being warped into wavy, curled, almost origami-like forms by random networks.

Now apply ordinary axis-parallel cuts in that **warped space**. When you map those cuts back to the original space, they're no longer straight lines. They're **curves**. You get non-linear partitioning without ever designing a non-linear splitting rule.

### The magic of many random views

DIF doesn't use just one random network. It uses **an ensemble of them**, 50 by default, and each one produces a different random view of the data. Then it builds a few isolation trees on each view. The default is 6 trees per view, for 300 trees in total.

Here's why that works so well. Remember the doughnut. In the original space, those middle anomalies are hard to isolate. But across 50 randomly warped views, **some of those views will happen to unfold the doughnut** in a way that pushes the anomalies out into the open, where a couple of simple cuts can isolate them.

Since the final score is an **average** across all trees, an anomaly only needs to be clearly exposed in *some* of the views to stand out in the final result. The authors call this the **synergy between random representations and random partitioning**. Randomness in the views and randomness in the cuts reinforce each other.

It's like trying to find a hidden object in a sculpture by looking at it from 50 different angles. From most angles it's hidden. From a few, it's obvious.

### Wait, why not *train* the networks?

This is one of the most interesting findings in the paper. You might assume a network trained specifically for anomaly detection would produce better representations. The authors tested that by swapping in representations from trained deep anomaly detectors such as Deep SVDD, RDP, REPEN, and autoencoders.

**The random networks won on average**, by 5% to 15% in AUC-ROC depending on the method. Two reasons stand out:

1. **Training kills diversity.** Optimised networks tend to converge on similar representations, and ensembles depend on members being *different*.
2. **Training objectives make assumptions.** A loss function built around, say, a "one-class" assumption works brilliantly when the assumption holds and poorly when it doesn't. On some datasets, the trained representations were actually *worse* than random ones.

Sometimes a bit of chaos beats careful planning.



## Two Practical Upgrades Under the Hood

The paper adds two engineering improvements that make DIF practical.

### CERE: running 50 networks for roughly the price of one

Running data through 50 separate networks sounds expensive. **CERE** (Computation-Efficient Representation Ensemble) borrows a trick from a method called BatchEnsemble. All ensemble members share one base weight matrix, and each member gets its own small pair of random vectors that tweak it. That lets all 50 networks run **together in a single batched forward pass**.

In the ablation study, CERE cut total training time across the ten datasets to roughly **one-tenth** of the naive sequential approach, with essentially the same accuracy.

### DEAS: scoring with more than just path length

Classic Isolation Forest only counts *how many* cuts it took to isolate a point. **DEAS** (Deviation-Enhanced Anomaly Scoring) also asks *how far* the point was from each cut.

If a point sits right next to the split threshold, the cut went through a crowded region, so the point was hard to separate. If the point is far from the threshold, it was easy to separate. DEAS multiplies the classic path-length score by this average deviation. That extra detail improved AUC-PR by about **11%**.



## A Nice Theoretical Bonus

DIF isn't a completely separate method. It's a **generalisation** of what came before:

- If the "neural network" is a single linear layer whose weight matrix is the **identity matrix**, DIF becomes exactly the original **Isolation Forest**.
- If it's a single linear layer with **random Gaussian weights** projecting down to one dimension, DIF becomes **Extended Isolation Forest**.

So Isolation Forest and EIF are both special cases of DIF. Add more layers and non-linearities, and you unlock the curved cuts.



## Does It Actually Work?

The authors tested DIF on 18 real-world datasets covering network intrusion, credit card fraud, text, ecology, drug discovery, molecular graphs, spacecraft telemetry, and heartbeat recordings.

**Against Isolation Forest and its extensions on tabular data:**
- Average AUC-PR of **0.351**, compared with **0.144** for the original Isolation Forest. That's roughly a **144% improvement**.
- It also beat EIF by 61% and PIDForest by 186% in average AUC-PR.
- AUC-ROC improved by 4% to 11% across competitors.
- It was the best isolation-based method on every tabular dataset, except AUC-PR on the credit card fraud dataset, where a nearest-neighbour method edged it out.

**Against ensembles of trained deep anomaly detectors:**
- DIF had the best results on 7 of 10 datasets and stayed very close on the rest.
- It ran roughly **two orders of magnitude faster**, because it needs only one forward pass instead of many training epochs.

**On graphs and time series:**
This is where DIF gets really interesting. To handle a new data type, you **swap in a different random network backbone**: a graph neural network (GIN) for molecules, or a dilated CNN for time series. You still don't train anything. DIF was the best performer on 3 of 4 graph datasets and 3 of 4 time-series datasets, beating specialised, fully trained models built specifically for those data types.

In one memorable example on heartbeat data with a drifting, wandering baseline, competing methods got distracted by the noisy fluctuations and missed the actual abnormal heartbeat. DIF gave the real anomaly a clear spike.

**On scalability:**
DIF kept Isolation Forest's signature advantage: near-linear scaling with data size and dimensionality. A dataset with 10,000 features needed only about 3 GB of memory with the default settings.



## So, Which One Should You Use?

Here's my honest take.

**Stick with classic Isolation Forest when:**
- You need a quick, reliable baseline.
- Your anomalies are probably "obviously" extreme in one or more individual features.
- You want something lightweight that's built into scikit-learn.
- Interpretability and simplicity matter more than squeezing out extra accuracy.

**Reach for Deep Isolation Forest when:**
- Your data is high-dimensional or has complex, non-linear structure.
- You suspect anomalies hide in *combinations* of features rather than in any single one.
- You're working with graphs or time series and want one unified approach.
- False negatives are costly, as in fraud, security, or health monitoring.

The authors have released their implementation at **github.com/xuhongzuo/deep-iforest**, so you can try it on your own data.


## Wrapping Up

What I love about Isolation Forest is how it reframes the problem. Instead of laboriously modelling "normal," it just asks: *how easy is this point to single out?* That small shift produced one of the most practical tools in machine learning.

What I love about Deep Isolation Forest is that it keeps that spirit. It doesn't throw away the simple random cuts that make Isolation Forest fast and robust. It changes the *lens* we look through, using untrained neural networks to bend the space so straight cuts become curved ones. And it leans into randomness instead of fighting it.

There's something almost philosophical in that. Sometimes the best way to see what's hiding in plain sight isn't to study it harder. It's to look at it from enough different angles that the truth eventually falls out.

Now go find your scuba diver. 


*Reference: H. Xu, G. Pang, Y. Wang, and Y. Wang, "Deep Isolation Forest for Anomaly Detection," IEEE Transactions on Knowledge and Data Engineering, vol. 35, no. 12, pp. 12591–12604, Dec. 2023.*