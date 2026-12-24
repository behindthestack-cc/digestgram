# Comments are fetched late, on request, and without identities

The comments under a post show how people react to it, which can be the opposite of what the post says. They differ from posts in two ways: there can be thousands under a single post, and private people write them. So comments are never read during a walk. They are fetched for the posts of a finished selection, when the user asks for it, with a limit per post and for the whole fetch, and with a stated way of choosing them. Fetching them during the walk would have been simpler, but it would spend hours of requests on posts that no selection keeps.

**A commenter is a number within one collection.** The app stores no name, username, account number or picture. It keeps a keyed hash of the account number, with a random key for each collection, so that one account that writes many comments stays visible. The app has no page, filter, route or prompt that lists what one commenter wrote under different posts, and it doesn't connect commenters of different collections. The alternative was to store the usernames, which are public on Telegram. That would turn a tool for studying reactions into one for following people.

## Consequences

- Every number about comments is shown with how many were read, how many exist and how they were chosen. The app speaks of the commenters under these posts and never of public opinion.
- Pseudonyms protect screens, exports and analyses. They don't protect against someone who holds the database with its keys and a list of account numbers, and every comment links to its original on Telegram, where the author is visible. The docs say so.
- The text of a comment is stored as it was written, also when it names someone, because quotes are checked against it.
- Merging two collections doesn't merge their commenters.
- The app never joins a discussion group to read comments. Where reading needs that, the post is skipped with the reason.
