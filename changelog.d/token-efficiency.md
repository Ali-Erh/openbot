### Changed

- Channels send fewer tokens to their agents. Hidden reasoning from earlier replies stays out of
  channel history, summaries, and routing prompts. A very long channel summary is shortened and keeps
  a pointer to channel history. Channel summaries and routing prefer no reasoning effort when the
  model allows it, or the lowest supported effort above it.

- Pi agents on DeepSeek no longer send earlier thinking again or repeat it in compaction requests,
  and very large tool results are shortened in the request. The saved session keeps the full result.
  Other providers keep their signed thinking.
