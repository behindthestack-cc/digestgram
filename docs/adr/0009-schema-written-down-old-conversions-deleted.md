# The current schema is written down, and old conversions are deleted

A new database used to be made by creating the tables of 0.3.x and running every conversion since on them. So a new database could not differ from a converted one, but no place in the code said what a table looks like, the code that converts could never be removed, and it grew with each release. Now **the current schema stands in the code as one text, and a new database is made from it**. The conversions of databases from before 0.9.0 are deleted. Such a database is refused, unchanged, with a message that sends its owner through 0.9.0 once: that release converts every older version and saves a backup first.

The price is one extra step for whoever comes from a version before 0.9.0, or puts back a backup from then. The alternative was to keep every conversion for ever, about 1,900 lines whose results every install already had.

## Consequences

- The machinery around a conversion stays, with an empty list: sole use of the file, enough disk space, a backup, all or nothing, a way back. The next change of the schema needs it.
- A new database no longer proves that the conversions lead to the current shape. A test does: it runs the conversions on a frozen database of version 6 and compares its shape with a new one. The order of the indexes of a table counts too, because SQLite takes the one made last when two fit equally.
- Two databases of one version can have different CREATE texts for the same shape. So a conversion that rebuilds a table writes the new table out whole and never edits the stored text.
- Conversions can be deleted again later, when a release that has them is out and can be the step between. The message and the README then name that release.
