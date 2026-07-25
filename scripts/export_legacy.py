"""Export the original local SQLite journal into a private migration bundle.

The generated directory is ignored by Git. It contains personal notes and photo
paths, so keep it private and delete it after importing into the hosted app.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import mimetypes
import shutil
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from pathlib import PurePosixPath


ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DB = ROOT / "data" / "scranquest.db"
DEFAULT_OUTPUT = ROOT / "legacy-export"


def sql_text(value: object) -> str:
    if value is None:
        return "NULL"
    return "'" + str(value).replace("'", "''") + "'"


def main() -> None:
    parser = argparse.ArgumentParser(description="Export ScranQuest's original SQLite journal.")
    parser.add_argument("--user-id", required=True, help="Cloudflare Access JWT subject for the destination user")
    parser.add_argument("--email", required=True)
    parser.add_argument("--display-name", default="Explorer")
    parser.add_argument("--database", type=Path, default=DEFAULT_DB)
    parser.add_argument("--output", type=Path, default=DEFAULT_OUTPUT)
    args = parser.parse_args()

    database = args.database.resolve()
    output = args.output.resolve()
    if not database.is_file():
        raise SystemExit(f"Legacy database not found: {database}")
    if output.exists() and any(output.iterdir()):
        raise SystemExit(f"Output directory must be empty: {output}")
    output.mkdir(parents=True, exist_ok=True)
    photos_output = output / "photos"
    photos_output.mkdir()

    connection = sqlite3.connect(database)
    connection.row_factory = sqlite3.Row
    quests = list(connection.execute("SELECT * FROM quests ORDER BY id"))
    experiences = list(
        connection.execute(
            """
            SELECT e.*, q.country_code, d.name AS favorite_dish
            FROM experiences e
            JOIN quests q ON q.id = e.quest_id
            LEFT JOIN dishes d ON d.id = e.favorite_dish_id
            ORDER BY e.id
            """
        )
    )
    photo_rows = list(connection.execute("SELECT * FROM photos ORDER BY id"))
    connection.close()

    now = datetime.now(timezone.utc).isoformat()
    statements = [
        "PRAGMA foreign_keys = ON;",
        (
            "INSERT INTO profiles(id, email, display_name, created_at, updated_at) VALUES "
            f"({sql_text(args.user_id)}, {sql_text(args.email.lower())}, "
            f"{sql_text(args.display_name)}, {sql_text(now)}, {sql_text(now)}) "
            "ON CONFLICT(id) DO UPDATE SET "
            "email=excluded.email, display_name=excluded.display_name, updated_at=excluded.updated_at;"
        ),
    ]
    experience_ids: dict[int, str] = {}
    quest_ids: dict[int, str] = {}

    for quest in quests:
        quest_id = f"legacy-quest-{quest['id']}"
        quest_ids[quest["id"]] = quest_id
        statements.append(
            "INSERT OR IGNORE INTO quests"
            "(id,user_id,country_code,status,chosen_at,completed_at,abandoned_at) VALUES "
            f"({sql_text(quest_id)},{sql_text(args.user_id)},{sql_text(quest['country_code'])},"
            f"{sql_text(quest['status'])},{sql_text(quest['created_at'])},"
            f"{sql_text(quest['completed_at'])},NULL);"
        )

    for experience in experiences:
        experience_id = f"legacy-experience-{experience['id']}"
        experience_ids[experience["id"]] = experience_id
        details = json.dumps(
            {
                "taste": experience["taste"],
                "value": experience["value"],
                "presentation": experience["presentation"],
                "adventure": experience["adventure"],
            },
            separators=(",", ":"),
        )
        rating = round(
            (
                experience["taste"]
                + experience["value"]
                + experience["presentation"]
                + experience["adventure"]
            )
            / 4
        )
        dish_name = experience["favorite_dish"] or "Meal not recorded"
        statements.append(
            "INSERT OR IGNORE INTO experiences"
            "(id,user_id,quest_id,country_code,dish_name,restaurant,visited_on,rating,"
            "rating_details,notes,created_at,updated_at) VALUES "
            f"({sql_text(experience_id)},{sql_text(args.user_id)},"
            f"{sql_text(quest_ids[experience['quest_id']])},{sql_text(experience['country_code'])},"
            f"{sql_text(dish_name)},{sql_text(experience['restaurant'] or '')},"
            f"{sql_text(experience['visit_date'])},{rating},{sql_text(details)},"
            f"{sql_text(experience['notes'] or '')},{sql_text(experience['created_at'])},"
            f"{sql_text(experience['created_at'])});"
        )

    owner_hash = hashlib.sha256(args.user_id.encode()).hexdigest()[:24]
    photo_manifest = []
    for photo in photo_rows:
        experience_id = experience_ids.get(photo["experience_id"])
        if not experience_id:
            continue
        source = ROOT.joinpath(*PurePosixPath(str(photo["path"])).parts[1:])
        if not source.is_file():
            continue
        extension = source.suffix.lower() if source.suffix.lower() in {".jpg", ".jpeg", ".png", ".webp"} else ".jpg"
        photo_id = f"legacy-photo-{photo['id']}"
        object_key = f"{owner_hash}/{experience_id}/{photo_id}{extension}"
        destination = photos_output / f"{photo_id}{extension}"
        shutil.copy2(source, destination)
        mime_type = mimetypes.guess_type(destination.name)[0] or "image/jpeg"
        statements.append(
            "INSERT OR IGNORE INTO experience_photos"
            "(id,experience_id,user_id,object_key,mime_type,size_bytes,created_at) VALUES "
            f"({sql_text(photo_id)},{sql_text(experience_id)},{sql_text(args.user_id)},"
            f"{sql_text(object_key)},{sql_text(mime_type)},{destination.stat().st_size},{sql_text(now)});"
        )
        photo_manifest.append(
            {"file": str(destination.relative_to(output)), "objectKey": object_key}
        )

    (output / "import.sql").write_text("\n".join(statements) + "\n", encoding="utf-8")
    (output / "photos.json").write_text(
        json.dumps(photo_manifest, indent=2) + "\n", encoding="utf-8"
    )
    (output / "README.txt").write_text(
        "Private migration bundle. Apply import.sql to D1, then upload each file in "
        "photos.json to the listed R2 object key. Delete this directory afterward.\n",
        encoding="utf-8",
    )
    print(
        f"Exported {len(quests)} quests, {len(experiences)} experiences, "
        f"and {len(photo_manifest)} photos to {output}"
    )


if __name__ == "__main__":
    main()
