# People and organisation views

Merge these entries into the existing `collections.people` object in `.brain/schema.json`. Keep the
other field declarations and existing views. The first view remains the default. Give each saved
view a distinct label so that its URL keeps working when the list is reordered.

```json
{
  "title": "name",
  "fields": {
    "name": { "required": true },
    "closeness": {
      "type": "enum",
      "values": ["never-met", "acquaintance", "know", "friendly", "close"]
    },
    "want_to_meet": { "type": "boolean" },
    "aliases": { "type": "list" },
    "email": { "type": "text" },
    "last_contact": {
      "type": "date",
      "agenda": false,
      "stale_after_days": { "by": "closeness", "close": 30, "friendly": 45, "know": 90 }
    }
  },
  "views": [
    { "type": "table", "sort": "-last_contact" },
    { "type": "board", "group_by": "closeness" },
    {
      "type": "board",
      "group_by": "closeness",
      "label": "Network",
      "filter": [{ "field": "closeness", "op": "not", "values": ["never-met"] }]
    },
    {
      "type": "table",
      "label": "To meet",
      "sort": "name",
      "filter": [
        { "field": "want_to_meet", "op": "is", "values": ["true"] },
        { "field": "closeness", "op": "is", "values": ["never-met"] }
      ]
    }
  ]
}
```

A numeric threshold still applies to every item. With the mapping above, an unlisted level or
missing contact date produces no reminder. A contact becomes overdue after the specified number
of days. Today orders contacts by the reverse of the declared closeness order, then by age.

Filters within a view and additional URL conditions must all match. Use `is`, `not`, `any`
(one of several choices), `contains` (a complete list member) or `empty` (omit values).
A link to a saved view includes its label. Additional filter values are visible in the URL.

Use `alias: true` for alternative name fields. A filename takes precedence over an alias.
Shared aliases appear in Problems and cannot resolve a link uniquely. For links that must
work in other Markdown tools, keep using the filename.

A large never-met lane starts collapsed when more than ten cards are present and other lanes
have cards. Expand it with its count button. Bulk edit processes selected visible rows one at
a time, checking the original content hash on each write. It stops on the first failure.
Previously saved changes remain in the vault, each with its own commit.

For organisations, declare a board grouped by `status`, use a list of quoted wikilinks in
`contacts`, and declare `next_date` as a date. Set the organisation folder and any separate
map file in the top-level `private` globs if their contents should be hidden in public mode.
