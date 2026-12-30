# A model's id says which model source answers it

With the Claude subscription there are two model sources, and every result has to say which one made it. Missing parts are read by the first model at its first source, a refresh can repeat either, and a running job keeps its source when the switch is flipped. So **the id of a model on the subscription starts with `claude-subscription/`, as in `claude-subscription/claude-haiku-5-5`, and an id without it is OpenRouter's**. The chat gateway sends a request where the id says.

The id already goes everywhere the source is needed: into the snapshots, the stored answers of the second model, the comparison that decides what a refresh takes over ([ADR 0008](0008-findings-of-unchanged-posts-are-taken-over.md)), the steps of a refresh and the numbers of a run. Nothing in the database changes, and results from before are OpenRouter's without a conversion.

The alternative was a field of its own beside each model. Snapshots are strict documents, so an app of an earlier version would refuse the new ones. Every caller of the gateway would have to pass the field on, and one that forgot it would ask the wrong source and not notice. A bare `claude-haiku-5-5` would be ambiguous, because `llm.baseUrl` can point to an endpoint that uses such names.

## Consequences

- Only the switch gives an id the prefix. One typed by a user, in the config file, a prompt, a project or a request, is refused with the reason. Otherwise single roles could go around the switch.
- The prefix is never shown. Pages, exports and messages name the model and say that it was asked on the Claude subscription.
- One model at two sources is two reader models: `anthropic/claude-haiku-5.5` at OpenRouter and Haiku on the subscription take over no findings from each other. The requests differ too: the subscription is sent no temperature.
- An app of an earlier version can open such results. When it asks for their model, OpenRouter refuses the unknown id, and nothing is paid.
