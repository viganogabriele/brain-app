---
title: Home
icon: sparkles
description: Everything at a glance
order: 0
---

```widget
type: hero
size: full
```

```widget
type: tasks
size: l
height: 2
show: open
limit: 7
```

```widget
type: agenda
size: l
height: 2
days: 60
```

## Reading and people

```widget
type: breakdown
title: Books by status
size: l
collection: books
field: status
```

```widget
type: stat
size: s
collection: contacts
```

```widget
type: countdown
size: s
collection: gatherings
field: date
```

```widget
type: collection
title: On the nightstand
size: l
height: 2
collection: books
where:
  status: reading
display: cards
```

```widget
type: stale
size: l
height: 2
limit: 5
prompt: Draft a short note to catch up with [[{slug}]]
```

## Memory

Notes resurface here once a day. **Shuffle** picks again.

```widget
type: resurface
size: m
height: 2
count: 3
```

```widget
type: graph
size: m
height: 2
```

```widget
type: note
size: m
height: 2
note: garden-plan
```

```widget
type: activity
size: xl
days: 182
```

```widget
type: ask
size: m
prompts:
  - What should I cook this week from my recipes?
  - Who have I not seen in a while?
```
