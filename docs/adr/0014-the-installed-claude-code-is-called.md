# The subscription is asked through the Claude Code that the user installed

A Claude subscription is used through a login, not through an API key that is paid by the token. Anthropic doesn't let third-party products offer a claude.ai login; a person may use the unmodified Claude Code with their own subscription; no explicit ruling was found for an app that calls it. So **Digestgram starts the unmodified `claude` program, which the user installed and logged in to**, once for each request. In Docker it is the one in the image, with the user's token from `claude setup-token` in the container's environment. The app passes that variable on and neither stores, logs nor shows it.

## Considered Options

- **A login of the app's own.** It would be a claude.ai login offered by a third-party product, and the app would have to keep the user's token.
- **The Agent SDK.** It runs Claude Code as well, but as a package of the app, in a version that the app chooses and not the program the user installed. A request needs one command, with the prompt on its input and a stream of events on its output, so the package would save little.

## Consequences

- Every request is a process of its own. With the shipped settings at most eight run at once for all jobs together, and all are ended when the app stops.
- The program gets no tools, settings, MCP servers or saved session, so a Telegram post can't make it do anything. The one exception is the web search in the planner's lookup, whose request holds no post. Of the app's environment it gets an allow-list, because a key or an address in `.env` could redirect or bill a request.
- The app reads the program's output, and Anthropic can change it. Versions older than the oldest one tried are refused, and the Docker image holds one exact version. A newer version on the user's computer can still break requests, or hide a sign that the app relies on, such as that of a cut-off answer.
- Claude Code would repeat a failed request by itself. That is turned off, so that waiting, cancelling and time limits work as they do for OpenRouter.
- There is no option for the temperature, so none is sent, and a snapshot says so.
