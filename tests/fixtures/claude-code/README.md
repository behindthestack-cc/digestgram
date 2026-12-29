# What Claude Code printed

Outputs of Claude Code 2.1.356 in print mode with `--output-format stream-json --verbose`, one event per line, for the stand-in program of the tests. Identifiers and paths were taken out. The used share, every reset time and the plan are invented, so a reset time inside a text doesn't match the one in the event beside it.

| File | What it shows |
|---|---|
| `haiku`, `sonnet55`, `sonnet56`, `token`, `T3-allowlist`, `T6-nonessential` | A short answer. `token`: with a token from `claude setup-token` |
| `json-turn1` | An answer in JSON |
| `ok-turn1` | A longer answer that fits |
| `resume-default`, `resume-turn1`, `sonnet-turn1` | Cut off, gone on by itself and ended as a success: `result` holds only the last piece |
| `cutoff` | Cut off to the end: `max_output_tokens` |
| `search` | A web search: the tool's result with its links, and the helper model in `modelUsage` |
| `badtoken`, `T2-env`, `T2-helper` | The token is refused (401) |
| `nologin` | Nobody is logged in: `no_credential`, without a status |
| `badmodel` | An unknown model (404) |
| `weekly`, `fivehour` | The usage limit is reached: `usage_limit_reached`. Simulated by a local server |
| `overage` | Answered as paid extra usage: `isUsingOverage`. Simulated |
| `plain429-0`, `plain429-2` | Too many requests for a moment. It says `rejected` too, but without a type, a time or windows. Simulated |
| `e500-2`, `e529-2` | The service failed or was overloaded, after two repeats. Simulated |
| `refused-2` | No connection: `connection_failed`, after two repeats. Simulated |
| `refused` | The program was ended from outside while it repeated, so there is no `result` event |
| `version-and-auth.json` | What `claude --version` and `claude auth status` say, and an unknown option |
