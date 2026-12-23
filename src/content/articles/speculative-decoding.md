---
title: Speculative Decoding Working Notes
description: Distinguishing draft model acceptance from end-to-end throughput.
publishedAt: 2026-12-20
category: Inference Experiments
tags: [Proposalverification]
sample: true
draft: true
featured: true
---

## Acceptance and latency

Measure time per accepted token including the cost of generating rejected proposals. A higher acceptance rate can still lose time if the proposal model is too expensive.
