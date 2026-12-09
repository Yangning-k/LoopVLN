# LoopVLN: A Dual-Brain Harness Coupling Reasoning and VLA Execution Loops for Agentic Vision-and-Language Navigation

Agentic vision-and-language navigation lets a vision-language model interpret observations, choose actions, and revise routes. When the same reasoner also controls every primitive move, each small heading correction costs a full model call. LoopVLN separates the two time scales: an outer System 2 loop, driven by a frozen VLM, reasons over subgoals and chooses navigation tools, while an inner System 1 loop, driven by a fine-tuned Qwen3.5-4B VLA, executes each delegated subgoal in closed loop from fresh camera views. A harness monitors every step and reports back when the subgoal is completed, interrupted, or out of budget.

Against the strongest agent using the same reasoner, LoopVLN raises OpenNav-100 success by 6.0 points with 3.2× fewer high-level calls and 8.9× faster median episodes. It reaches 74.3% success on R2R-CE and 72.1% on RxR-CE English-1,000 without RxR training, and completes 30 of 30 real-world trials on a Unitree G1.

Project page: <https://yangning-k.github.io/LoopVLN/>

Licensed under [CC BY-NC 4.0](LICENSE); the bundled fonts are under the SIL Open Font License 1.1 (see [`assets/fonts/LICENSES.md`](assets/fonts/LICENSES.md)).
