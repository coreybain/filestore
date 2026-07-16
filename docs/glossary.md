# FileStore glossary

- **Artifact**: One immutable uploaded file plus editable descriptive and grouping metadata.
- **Artifact event**: Append-only record of a create, edit, regroup, archive, restore, reject, or purge action.
- **Agent key**: Named, revocable bearer credential used by the CLI or another agent client.
- **Archive**: Reversible removal from active portal views. It does not disable the public link.
- **Group**: The single organizational context assigned to an artifact.
- **Inbox**: The portal view for ready artifacts that have no group.
- **PR group**: A group uniquely identified by repository owner, repository name, and pull-request number.
- **Purge**: Owner-only permanent deletion of stored bytes; the public artifact URL becomes a `410 Gone` tombstone.
- **Task group**: A named project/task collection with an optional external URL.
- **Upload intent**: A pending artifact reservation with an expiring presigned upload grant.
