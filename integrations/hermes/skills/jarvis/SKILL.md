---
name: jarvis
description: Work with the user's JARVIS voice assistant on their Mac. Hand a task to one of their other agents (Claude Code, Codex, Gemini CLI, OpenCode…), ask the user a yes/no question out loud, tell them something, or save a fact to their memory. Use when the user mentions JARVIS or their other agents, or before anything that sends, posts, deletes or pays.
---

# JARVIS

The user runs JARVIS, a voice assistant with a screen on their Mac, and several agents on different
harnesses. JARVIS's MCP server (`jarvis`) gives you five tools:

- `delegate` `{ task, agent?, work? }`: hand a whole task to another agent and get its result. Name the agent
  (`friday`, `vision`…) or the kind of work (`coding`, `research`, `email`, `writing`). Write one complete,
  self-contained instruction; the other agent doesn't see this conversation.
- `jobs`: what each agent is doing now.
- `ask_person` `{ question }`: a yes/no question that JARVIS shows and says aloud. No answer within five
  minutes counts as no. Ask before anything that sends, posts, deletes, pays or can't be undone.
- `notify` `{ text }`: tell the user something right away, out loud.
- `remember` `{ fact }`: save a lasting fact about the user to the memory all their agents share.

Don't delegate a task to yourself. If `ask_person` says JARVIS isn't running, ask in this chat instead.
