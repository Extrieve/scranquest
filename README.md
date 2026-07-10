# ScranQuest

A personal culinary atlas for turning international food experiences into real-life quests.

## Run it

Requires Python 3.10+ and no third-party packages.

```powershell
cd ScranQuest
python server.py
```

Open <http://127.0.0.1:8765>.

The first run creates a local SQLite database at `data/scranquest.db`.
That database, uploaded food photos, and Python cache files are intentionally ignored by Git so your personal quest history stays local.

## Included in the MVP

- Two-axis draggable globe with real country boundaries, quest-state coloring, polar rotation, and 70–280% zoom
- Random selection from 176 countries you have not tried
- Hoverable and clickable country shapes with previews, dish leads, quest state, and visit history
- Three representative dish suggestions for every seeded country
- Active quest reroll and completion flow
- Ratings for taste, value, presentation, and adventure
- Restaurant, date, notes, favorite dish, and photo uploads
- Personal journal and progress dashboard
- Relational SQLite persistence in `data/scranquest.db`

The schema is already organized around countries, dishes, quests, experiences, and photos, so authentication and multiple user profiles can be layered in later without rebuilding the product model.

Country boundaries come from the public-domain Natural Earth dataset. Geographic projection is rendered locally with D3; the app does not depend on a hosted map or tile service at runtime. Initial national-dish leads use the MIT-licensed `samayo/country-json` dataset, augmented by ScranQuest's curated country profiles and clearly labeled discovery prompts where the source has gaps.
