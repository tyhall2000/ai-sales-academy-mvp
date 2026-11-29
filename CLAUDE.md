@AGENTS.md

## Claude Code only

- All project rules are in `AGENTS.md` above, shared with Codex and ChatGPT. Put new rules there, not here, so both tools stay in step.
- Run the local preview on port 4318 (`PORT=4318 npm start`). Never stop or overwrite the original app on port 4317.
- Run Vercel CLI commands from an empty scratch folder with `--scope entp-4332-ai-in-action-building-product`. Linking from inside the repo downloads an `.env.local` token file.
