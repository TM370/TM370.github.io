# Branch & Bound Lab

A static, interactive teaching app that demonstrates how branch-and-bound solves a two-variable integer linear program.

## Run locally

Serve this directory with any static HTTP server, then open its local URL (for example, run `python3 -m http.server 8000` here and visit `http://localhost:8000`). The app has no build step or runtime dependencies.

## Use the demo

Edit the objective and add, remove, or change constraints. Constraints may use `≤` or `≥`; variables are restricted to nonnegative integers. Select **Solve with Branch & Bound**, then step through the search or run it to completion. Click a tree node to inspect its LP bound and branch decision.

The LP relaxation is solved by enumerating feasible intersections of constraint boundaries. This implementation is intended for small, bounded, two-variable teaching examples and stops with an explicit message if a search exceeds 200 nodes.
