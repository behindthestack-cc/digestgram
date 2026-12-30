# What Claude Code printed

Outputs of Claude Code 2.1.356 in print mode with `--output-format stream-json --verbose`, one event per line, for the stand-in program of the tests. Identifiers and paths were taken out. The used share, every reset time and the plan are invented, so a reset time inside a text doesn't match the one in the event beside it.

| File | What it shows |
|---|---|
| `haiku`, `sonnet55`, `sonnet56`, `token`, `T3-allowlist`, `T6-nonessential` | A short answer. `token`: with a token from `claude setup-token` |
| `warning` | A short answer from 75% of the week on: `allowed_warning`, which is no limit. The event was seen for real and put into the `haiku` recording by hand, with invented numbers |
| `json-turn1` | An answer in JSON |
| `ok-turn1` | A longer answer that fits |
| `resume-default`, `resume-turn1`, `sonnet-turn1` | Cut off, gone on by itself and ended as a success: `result` holds only the last piece |
| `cutoff` | Cut off to the end: `max_output_tokens` |
| `cutoff-thinking` | `cutoff` with the first piece cut off while thinking, so that it has no text. Changed by hand |
| `search` | A web search: the tool's result with its links, and the helper model in `modelUsage` |
| `search-strangers` | `search` with four results of the tool: links a page may not have, one address twice, no links found, no list, and lines of the summary that look like the links. Changed by hand; the words for no links are in the program, but weren't recorded |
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

## How they were made

The prompt on standard input, an empty folder as working directory, and only the variables of an allow-list:

```
claude -p --tools "" --system-prompt "<system>" --restricted --strict-mcp-config --disable-slash-commands --no-session-persistence --effort low --model claude-haiku-5-5 --output-format stream-json --verbose
```

- `sonnet55`, `sonnet56`, `badmodel`: the same with that model; `badmodel` asked for `claude-nonsense-9`.
- `search`: `--tools WebSearch`, `--allowedTools WebSearch` at the end, and `claude-sonnet-5-5`. It wasn't tried without `--allowedTools`.
- `cutoff`: `CLAUDE_CODE_MAX_OUTPUT_TOKENS=20`. `resume-default`: 250. `resume-turn1`, `sonnet-turn1`: 250 and `--max-turns 1`. `ok-turn1`, `json-turn1`: `--max-turns 1`. That option made no difference, so the app doesn't use it.
- `badtoken`: an invented `CLAUDE_CODE_OAUTH_TOKEN` and an empty `CLAUDE_CONFIG_DIR`. `nologin`: only the empty folder. `token`: a real token and the empty folder.
- Simulated: `ANTHROPIC_BASE_URL` to a local server and an invented token. `-0` and `-2` are the value of `CLAUDE_CODE_MAX_RETRIES`, with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`.

The app hands over the system prompt with `--system-prompt-file` and not, as here, with `--system-prompt`: both were tried and gave the same answer with the same number of tokens.

The app also differs in this: it always sets `CLAUDE_CODE_MAX_RETRIES=0`, because the chat gateway repeats by itself, together with `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` and `DISABLE_AUTOUPDATER=1` (this last one wasn't tried). It sets `CLAUDE_CODE_MAX_OUTPUT_TOKENS` where a request has a length limit, and it ends the program at the first "Output token limit hit". So `resume-*` and `sonnet-turn1` show what would follow, and `e500-2`, `e529-2` and `refused-2` hold two `api_retry` events that the app wouldn't get.
