---
title: Building Reliable AI Agents
description: How context budgets, explicit tool contracts, and careful retries keep small failures from cascading through an agent loop.
publishedAt: 2026-12-16
updatedAt: 2026-12-19
category: AI Agents
tags: [Reliability, Tool Use, LLMs]
featured: true
sample: true
---

An agent opens an issue. The tracker accepts the request, but the connection closes before the agent receives the issue number. The next model call sees a timeout and tries again. Now the team has two issues and the agent reports success.

The model made a plausible decision from incomplete evidence. To prevent a duplicate, the system needs to remember what it tried, what it learned, and which effects are still uncertain.

## Budget for the next decision

Suppose a deployment allows 32,768 tokens for input and output together. Reserve 4,096 for generation, 3,072 for instructions and tool definitions, and 2,048 for the user request and working state. That leaves **23,552 tokens** for retrieved documents, tool results, and conversation history.

A single stack trace can consume most of that allowance. Before handing a tool result to the model, extract the error class, the first relevant frame, and a reference to the full trace. Keep the original available for follow-up reads. Count the serialized request with the deployed tokenizer, including tool schemas and message framing.

> A useful summary preserves the evidence that could change the next action.

For the issue tracker, preserve the repository, a stable operation identifier, the proposed title, and the last confirmed state. Losing the identifier during summarization breaks the retry protocol even when the summary sounds accurate.

## Give uncertainty a type

A tool contract should distinguish a rejected request from a request with an unknown outcome. In Python, a small result type makes the distinction visible at the call site.

```python
from dataclasses import dataclass
from typing import Literal

@dataclass(frozen=True)
class WriteResult:
    operation_id: str
    state: Literal["confirmed", "rejected", "unknown"]
    issue_number: int | None = None
```

Only return `confirmed` when the tracker supplies a durable receipt. A validation error can be classified as `rejected` if the service guarantees that it did not perform the write. A timeout after dispatch belongs in `unknown`.

## Recover without duplicating work

Persist the operation identifier **before** dispatch. If the service supports idempotent writes, reuse that identifier with the same payload inside the service's retention window. Generating a new key per attempt defeats deduplication.

| Observation | Safe next action |
| --- | --- |
| Confirmed receipt | Record the issue number and stop |
| Invalid repository | Correct the target before submitting again |
| Timeout after dispatch | Reconcile against the tracker using the operation identifier |

If the tracker offers neither deduplication nor a reliable lookup, stop and ask for confirmation. A stale search result showing zero issues cannot prove that the first write failed.

## Test the failure boundary

Put a proxy between the agent and a test tracker. Forward the first write, wait for the tracker to commit it, then drop the response. Restart the agent with only its persisted state. Count issues in the tracker independently of the agent's final message.

A passing run leaves one issue and either recovers its number or explicitly reports uncertainty. Repeat with a dropped request **before** dispatch. The two runs can produce identical client errors while requiring different recovery actions.
