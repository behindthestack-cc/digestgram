# The subscription is asked through the Claude Code that the user installed

A Claude subscription is used through a login, not through an API key that is paid by the token. Anthropic doesn't let third-party products offer a claude.ai login, and a person may use the unmodified Claude Code with their own subscription; no explicit ruling was found for an app that calls it. So **Digestgram starts the `claude` program that the user installed and logged in to**, one run for each request, and never sees a login or a token. The token of `claude setup-token` in the container's environment reaches Claude Code and nobody reads it on the way.

A login of the app's own would be a claude.ai login inside Digestgram, which Anthropic doesn't allow, and it would make the app keep the user's token.

The Agent SDK runs Claude Code too, but as a library and a package of the app. It would add a second way to start a program that the user may have installed already, with its own version, and it would not change whose login is used. The spec chose the unmodified program; the run of the program is small, one command with the prompt on its input and a stream of events on its output, so no library is needed.

## Consequences

- Every request is a process. At most eight run at once for jobs with the shipped settings, and all are ended when the app stops.
- The program gets no tools, settings, MCP servers or saved session, except the web search in the planner's lookup, so a Telegram post can't make it do anything. Of the app's environment it gets an allow-list only, because a key or an address in `.env` would redirect or bill a request.
- The app reads the program's output, which Anthropic can change. A version older than the oldest tried is asked to update, the Docker image holds one exact version, but a change in the output can break requests, or hide a sign that the app reads, such as that of a cut-off answer.
- Claude Code repeats a failed request by itself. That is turned off, so that waiting, cancelling and time limits work as they do for OpenRouter.
- What the program can't be told, the app doesn't send: a temperature.
