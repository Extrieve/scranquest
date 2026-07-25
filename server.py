from __future__ import annotations

import base64
import binascii
import json
import mimetypes
import random
import sqlite3
import uuid
from contextlib import contextmanager
from datetime import date, datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlparse


ROOT = Path(__file__).resolve().parent
DB_PATH = ROOT / "data" / "scranquest.db"
STATIC_DIR = ROOT / "static"
UPLOAD_DIR = ROOT / "uploads"
WORLD_PATH = STATIC_DIR / "countries.geojson"
NATIONAL_DISHES_PATH = ROOT / "data" / "country-national-dishes.json"
MAX_REQUEST_BYTES = 32 * 1024 * 1024
MAX_PHOTO_BYTES = 5 * 1024 * 1024
MAX_PHOTOS = 6
MAX_TEXT_LENGTHS = {"restaurant": 160, "notes": 4000}

COUNTRIES = [
    ("ET", "Ethiopia", "Africa", 9.1, 40.5, "injera", [("Doro wat", "Spiced chicken stew with egg, served on injera."), ("Tibs", "Sautéed meat with aromatics, often served sizzling."), ("Shiro", "Silky chickpea stew seasoned with berbere.")]),
    ("GE", "Georgia", "Asia", 42.3, 43.4, "khachapuri", [("Khachapuri", "Cheese-filled bread; the Adjarian version comes with egg and butter."), ("Khinkali", "Juicy soup dumplings traditionally eaten by hand."), ("Lobio", "Slow-cooked, warmly spiced beans often served in a clay pot.")]),
    ("PE", "Peru", "South America", -9.2, -75.0, "ceviche", [("Ceviche", "Fresh fish cured in citrus with chile and red onion."), ("Lomo saltado", "A Chinese-Peruvian stir-fry of beef, tomato, onion, and fries."), ("Ají de gallina", "Creamy chile chicken stew served with rice and potato.")]),
    ("VN", "Vietnam", "Asia", 15.9, 107.8, "pho", [("Phở", "Aromatic noodle soup with herbs and a long-simmered broth."), ("Bánh xèo", "Crisp turmeric rice crêpe filled with savory ingredients."), ("Bún chả", "Chargrilled pork with noodles, herbs, and dipping sauce.")]),
    ("LB", "Lebanon", "Asia", 33.9, 35.9, "mezze", [("Kibbeh", "Bulgur and seasoned meat shaped, baked, or fried."), ("Manakish", "Flatbread topped with za’atar, cheese, or minced meat."), ("Fattoush", "Bright bread salad with herbs, vegetables, and sumac.")]),
    ("JM", "Jamaica", "North America", 18.1, -77.3, "jerk", [("Jerk chicken", "Smoke-grilled chicken with allspice, thyme, and Scotch bonnet."), ("Ackee and saltfish", "Jamaica’s national dish, savory and gently spiced."), ("Curry goat", "Tender goat in a deeply aromatic curry gravy.")]),
    ("TH", "Thailand", "Asia", 15.9, 100.9, "tom yum", [("Tom yum goong", "Hot-and-sour prawn soup fragrant with lemongrass and lime."), ("Khao soi", "Northern coconut curry noodle soup with crisp noodles."), ("Som tam", "Pounded green papaya salad balancing heat, sourness, and sweetness.")]),
    ("MA", "Morocco", "Africa", 31.8, -7.1, "tagine", [("Lamb tagine", "Slow-cooked meat with fruit, spices, and preserved flavors."), ("Pastilla", "Crisp pastry layering savory filling, almonds, and warm spice."), ("Harira", "Tomato, lentil, and chickpea soup rich with herbs.")]),
    ("KR", "South Korea", "Asia", 36.4, 127.9, "bibimbap", [("Bibimbap", "Rice topped with vegetables, meat, egg, and gochujang."), ("Samgyeopsal", "Grilled pork belly wrapped with greens and condiments."), ("Tteokbokki", "Chewy rice cakes in a sweet-spicy chile sauce.")]),
    ("NG", "Nigeria", "Africa", 9.1, 8.7, "jollof", [("Jollof rice", "Celebratory tomato-pepper rice with deep savory flavor."), ("Egusi soup", "Rich melon-seed soup eaten with a swallow such as pounded yam."), ("Suya", "Smoky skewered meat coated in a spicy peanut seasoning.")]),
    ("TR", "Türkiye", "Asia", 39.0, 35.2, "mantı", [("Mantı", "Tiny dumplings served with garlicky yogurt and chile butter."), ("İskender kebap", "Sliced döner over bread with tomato sauce, yogurt, and butter."), ("Künefe", "Crisp shredded pastry with stretchy cheese and syrup.")]),
    ("PH", "Philippines", "Asia", 12.9, 121.8, "adobo", [("Chicken adobo", "Chicken braised in vinegar, soy, garlic, and bay."), ("Sinigang", "A deeply sour tamarind soup with meat or seafood."), ("Lechon kawali", "Crisp pork belly served with a punchy dipping sauce.")]),
    ("PL", "Poland", "Europe", 52.0, 19.1, "pierogi", [("Pierogi", "Filled dumplings boiled and often pan-fried with butter."), ("Żurek", "Tangy rye soup with sausage and egg."), ("Bigos", "Slow-cooked hunter’s stew with cabbage and meats.")]),
    ("SN", "Senegal", "Africa", 14.5, -14.5, "thieboudienne", [("Thieboudienne", "Fish and broken rice cooked with tomato and vegetables."), ("Chicken yassa", "Charred chicken with a bright, abundant onion-lemon sauce."), ("Mafé", "Comforting peanut stew with meat and vegetables.")]),
    ("MY", "Malaysia", "Asia", 4.2, 102.0, "laksa", [("Nasi lemak", "Coconut rice with sambal, anchovies, peanuts, and accompaniments."), ("Laksa", "A bold noodle soup, commonly coconut-rich or tamarind-sour."), ("Beef rendang", "Slow-cooked dry curry layered with coconut and aromatics.")]),
    ("BR", "Brazil", "South America", -10.8, -52.9, "feijoada", [("Feijoada", "Black-bean stew with pork, served with rice and greens."), ("Moqueca", "Fragrant seafood stew with coconut, peppers, and dendê oil."), ("Pão de queijo", "Warm, chewy cassava-flour cheese breads.")]),
    ("ID", "Indonesia", "Asia", -2.2, 117.3, "rendang", [("Nasi goreng", "Caramelized fried rice with sweet soy and savory toppings."), ("Rendang", "Beef slowly cooked with coconut and spices until intensely flavored."), ("Gado-gado", "Vegetables, tofu, and egg dressed in peanut sauce.")]),
    ("MX", "Mexico", "North America", 23.6, -102.5, "mole", [("Mole poblano", "Complex chile sauce balancing fruit, spice, nuts, and cacao."), ("Tacos al pastor", "Chile-marinated pork with pineapple on small tortillas."), ("Pozole", "Celebratory hominy soup with meat and fresh garnishes.")]),
    ("IN", "India", "Asia", 22.9, 79.6, "thali", [("Masala dosa", "Crisp fermented crêpe filled with spiced potato."), ("Hyderabadi biryani", "Layered aromatic rice and marinated meat cooked together."), ("Chole bhature", "Spiced chickpeas with pillowy fried bread.")]),
    ("JP", "Japan", "Asia", 36.2, 138.3, "ramen", [("Ramen", "Noodles in a carefully built broth with regional variations."), ("Okonomiyaki", "Savory griddled cabbage pancake with layered toppings."), ("Katsu curry", "Crisp cutlet with rice and silky Japanese curry.")]),
    ("ES", "Spain", "Europe", 40.2, -3.7, "paella", [("Paella", "Saffron rice cooked in a wide pan with regional ingredients."), ("Tortilla española", "Tender potato-and-egg omelet, served by the slice."), ("Gambas al ajillo", "Prawns sizzling in olive oil, garlic, and chile.")]),
    ("GR", "Greece", "Europe", 39.0, 22.0, "moussaka", [("Moussaka", "Layered eggplant, seasoned meat, and béchamel."), ("Souvlaki", "Chargrilled skewers with pita, vegetables, and sauce."), ("Spanakopita", "Flaky filo pie filled with greens and feta.")]),
    ("UZ", "Uzbekistan", "Asia", 41.4, 64.6, "plov", [("Plov", "Celebratory rice pilaf with carrots, spices, and meat."), ("Manti", "Steamed dumplings filled with seasoned meat or squash."), ("Lagman", "Hand-pulled noodles with a robust meat-and-vegetable sauce.")]),
    ("LK", "Sri Lanka", "Asia", 7.9, 80.7, "kottu", [("Kottu roti", "Chopped flatbread stir-fried rhythmically with curry and vegetables."), ("Hoppers", "Bowl-shaped fermented rice crêpes with lacy edges."), ("Fish ambul thiyal", "Dry, sour fish curry with goraka and black pepper.")]),
    ("HU", "Hungary", "Europe", 47.2, 19.5, "goulash", [("Gulyás", "Paprika-rich beef and vegetable soup."), ("Chicken paprikash", "Tender chicken in a creamy paprika sauce with dumplings."), ("Lángos", "Fried flatbread commonly topped with garlic, sour cream, and cheese.")]),
]

NAME_ALIASES = {
    "Bahamas": "The Bahamas", "Czech Republic": "Czechia", "East Timor": "Timor-Leste",
    "Fiji Islands": "Fiji", "Ivory Coast": "Côte d'Ivoire", "Macedonia": "North Macedonia",
    "Republic of Serbia": "Serbia", "Russia": "Russian Federation", "South Korea": "Republic of Korea",
    "North Korea": "Democratic People's Republic of Korea", "Turkey": "Türkiye",
    "The Democratic Republic of Congo": "Democratic Republic of the Congo",
    "Congo": "Republic of the Congo", "United States": "United States of America",
}

SUPPLEMENTAL_DISHES = {
    "Andorra": ["Escudella", "Trinxat", "Coca masegada"],
    "Benin": ["Amiwo", "Akassa", "Wagasi"],
    "Burkina Faso": ["Riz gras", "Tô", "Babenda"],
    "Burundi": ["Boko boko harees", "Mukeke", "Isombe"],
    "Central African Republic": ["Kanda ti nyma", "Gozo", "Peanut chicken stew"],
    "Chad": ["Daraba", "Boule", "Kisra"],
    "Comoros": ["Langouste à la vanille", "Pilao", "Mkatra foutra"],
    "Djibouti": ["Skudahkharis", "Fah-fah", "Lahoh"],
    "Equatorial Guinea": ["Pepesup", "Akwadu", "Fish with peanut sauce"],
    "Eswatini": ["Sishwala", "Emasi etinkhobe", "Umncweba"],
    "Fiji": ["Kokoda", "Lovo", "Rourou"],
    "Gambia": ["Domoda", "Benachin", "Chicken yassa"],
    "Guinea": ["Poulet yassa", "Mafé", "Fou fou"],
    "Guinea-Bissau": ["Caldo de mancarra", "Jollof rice", "Cafriela"],
    "Kazakhstan": ["Beshbarmak", "Kazy", "Baursak"],
    "Lesotho": ["Papa le moroho", "Motoho", "Likhobe"],
    "Liberia": ["Dumboy", "Palm butter", "Jollof rice"],
    "Libya": ["Bazin", "Libyan couscous", "Shorba"],
    "Liechtenstein": ["Käsknöpfle", "Ribel", "Hafalaab"],
    "Malawi": ["Nsima", "Chambo", "Kondowole"],
    "Maldives": ["Mas huni", "Garudhiya", "Fihunu mas"],
    "Mali": ["Tiguadege na", "Tô", "Mafé"],
    "Marshall Islands": ["Chukuchuk", "Roasted breadfruit", "Coconut fish"],
    "Mauritius": ["Dholl puri", "Bol renversé", "Fish vindaye"],
    "Mozambique": ["Matapa", "Piri-piri chicken", "Xima"],
    "Myanmar": ["Mohinga", "Laphet thoke", "Shan noodles"],
    "Namibia": ["Kapana", "Potjiekos", "Oshifima"],
    "Nauru": ["Coconut fish", "Pandanus fruit", "Grilled reef fish"],
    "Niger": ["Dambou", "Djerma stew", "Fura"],
    "Oman": ["Shuwa", "Majboos", "Mishkak"],
    "Palau": ["Ulkoy", "Taro rösti", "Grilled reef fish"],
    "Papua New Guinea": ["Mumu", "Saksak", "Kokoda"],
    "Qatar": ["Machboos", "Thareed", "Luqaimat"],
    "Russian Federation": ["Pelmeni", "Beef stroganoff", "Blini"],
    "Rwanda": ["Isombe", "Brochettes", "Ibihaza"],
    "Samoa": ["Palusami", "Oka", "Sapasui"],
    "Serbia": ["Ćevapi", "Pljeskavica", "Sarma"],
    "Seychelles": ["Octopus curry", "Ladob", "Grilled fish"],
    "Sierra Leone": ["Cassava leaf stew", "Groundnut stew", "Jollof rice"],
    "Solomon Islands": ["Cassava pudding", "Coconut fish", "Taro root"],
    "South Sudan": ["Kisra", "Asida", "Ful medames"],
    "Togo": ["Fufu", "Djenkoume", "Akume"],
    "Tonga": ["Lu pulu", "Ota ika", "Faikakai"],
    "United Arab Emirates": ["Machboos", "Harees", "Luqaimat"],
    "Zambia": ["Nshima", "Ifisashi", "Chikanda"],
}


@contextmanager
def db():
    connection = sqlite3.connect(DB_PATH)
    connection.row_factory = sqlite3.Row
    connection.execute("PRAGMA foreign_keys = ON")
    try:
        yield connection
        connection.commit()
    except Exception:
        connection.rollback()
        raise
    finally:
        connection.close()


def init_db() -> None:
    DB_PATH.parent.mkdir(exist_ok=True)
    UPLOAD_DIR.mkdir(exist_ok=True)
    with db() as conn:
        conn.executescript("""
        CREATE TABLE IF NOT EXISTS countries (
          code TEXT PRIMARY KEY, name TEXT NOT NULL, continent TEXT NOT NULL,
          latitude REAL NOT NULL, longitude REAL NOT NULL, food_word TEXT NOT NULL
        );
        CREATE TABLE IF NOT EXISTS dishes (
          id INTEGER PRIMARY KEY AUTOINCREMENT, country_code TEXT NOT NULL,
          name TEXT NOT NULL, description TEXT NOT NULL,
          FOREIGN KEY(country_code) REFERENCES countries(code)
        );
        CREATE TABLE IF NOT EXISTS quests (
          id INTEGER PRIMARY KEY AUTOINCREMENT, country_code TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'active', created_at TEXT NOT NULL,
          completed_at TEXT, FOREIGN KEY(country_code) REFERENCES countries(code)
        );
        CREATE UNIQUE INDEX IF NOT EXISTS one_active_quest ON quests(status) WHERE status = 'active';
        CREATE TABLE IF NOT EXISTS experiences (
          id INTEGER PRIMARY KEY AUTOINCREMENT, quest_id INTEGER NOT NULL UNIQUE,
          restaurant TEXT, visit_date TEXT NOT NULL, taste INTEGER NOT NULL,
          value INTEGER NOT NULL, presentation INTEGER NOT NULL, adventure INTEGER NOT NULL,
          favorite_dish_id INTEGER, notes TEXT, created_at TEXT NOT NULL,
          FOREIGN KEY(quest_id) REFERENCES quests(id), FOREIGN KEY(favorite_dish_id) REFERENCES dishes(id)
        );
        CREATE TABLE IF NOT EXISTS photos (
          id INTEGER PRIMARY KEY AUTOINCREMENT, experience_id INTEGER NOT NULL,
          path TEXT NOT NULL, FOREIGN KEY(experience_id) REFERENCES experiences(id)
        );
        """)
        count = conn.execute("SELECT COUNT(*) FROM countries").fetchone()[0]
        if not count:
            for code, name, continent, lat, lon, food_word, dishes in COUNTRIES:
                conn.execute("INSERT INTO countries VALUES (?, ?, ?, ?, ?, ?)", (code, name, continent, lat, lon, food_word))
                conn.executemany("INSERT INTO dishes(country_code, name, description) VALUES (?, ?, ?)", [(code, n, d) for n, d in dishes])
        expand_country_catalog(conn)


def expand_country_catalog(conn: sqlite3.Connection) -> None:
    if not WORLD_PATH.exists():
        return
    world = json.loads(WORLD_PATH.read_text(encoding="utf-8"))
    source_entries = json.loads(NATIONAL_DISHES_PATH.read_text(encoding="utf-8")) if NATIONAL_DISHES_PATH.exists() else []
    source_by_name = {}
    for entry in source_entries:
        name = NAME_ALIASES.get(entry["country"], entry["country"])
        if entry.get("dish"):
            source_by_name[name.casefold()] = entry["dish"]

    for feature in world["features"]:
        props = feature["properties"]
        name = props.get("ADMIN") or props.get("NAME_EN") or props.get("NAME")
        if name == "Antarctica":
            continue
        raw_code = props.get("ISO_A2_EH") or props.get("ISO_A2")
        code = raw_code if raw_code and raw_code != "-99" else props.get("ADM0_A3")
        if not code or code == "-99":
            continue
        lat = props.get("LABEL_Y")
        lon = props.get("LABEL_X")
        if lat is None or lon is None:
            bbox = feature.get("bbox") or [0, 0, 0, 0]
            lon, lat = (bbox[0] + bbox[2]) / 2, (bbox[1] + bbox[3]) / 2
        continent = props.get("CONTINENT") or "World"
        conn.execute("""INSERT OR IGNORE INTO countries(code, name, continent, latitude, longitude, food_word)
            VALUES (?, ?, ?, ?, ?, ?)""", (code, name, continent, lat, lon, "local specialty"))

        if conn.execute("SELECT COUNT(*) FROM dishes WHERE country_code=?", (code,)).fetchone()[0]:
            continue
        raw_dishes = source_by_name.get(name.casefold(), "")
        dish_names = [part.strip(" .") for part in raw_dishes.replace(";", ",").split(",") if part.strip(" .")]
        for supplemental in SUPPLEMENTAL_DISHES.get(name, []):
            if supplemental.casefold() not in {dish.casefold() for dish in dish_names}:
                dish_names.append(supplemental)
        prompts = ["A regional house specialty", "A traditional street-food favorite", "A classic local sweet"]
        for prompt in prompts:
            if len(dish_names) >= 3:
                break
            dish_names.append(prompt)
        for dish_name in dish_names[:3]:
            if dish_name.startswith("A "):
                description = f"A discovery prompt: ask a {name} restaurant what locals would choose in this category."
            else:
                description = f"A widely recognized part of {name}'s food tradition and a strong first-quest candidate."
            conn.execute("INSERT INTO dishes(country_code, name, description) VALUES (?, ?, ?)", (code, dish_name, description))


def country_payload(conn: sqlite3.Connection, code: str) -> dict:
    row = conn.execute("SELECT * FROM countries WHERE code = ?", (code,)).fetchone()
    result = dict(row)
    result["dishes"] = [dict(d) for d in conn.execute("SELECT * FROM dishes WHERE country_code = ? ORDER BY id", (code,))]
    return result


def validate_experience(conn: sqlite3.Connection, country_code: str, data: dict) -> dict:
    try:
        scores = {key: int(data[key]) for key in ("taste", "value", "presentation", "adventure")}
    except (KeyError, TypeError, ValueError) as exc:
        raise ValueError("All four ratings must be from 1 to 5.") from exc
    if any(score < 1 or score > 5 for score in scores.values()):
        raise ValueError("All four ratings must be from 1 to 5.")

    visit_date = data.get("visitDate") or date.today().isoformat()
    try:
        date.fromisoformat(visit_date)
    except (TypeError, ValueError) as exc:
        raise ValueError("Visit date must be a valid date.") from exc

    restaurant = str(data.get("restaurant") or "").strip()
    notes = str(data.get("notes") or "").strip()
    if len(restaurant) > MAX_TEXT_LENGTHS["restaurant"] or len(notes) > MAX_TEXT_LENGTHS["notes"]:
        raise ValueError("Restaurant or notes are too long.")

    favorite_dish_id = data.get("favoriteDishId") or None
    if favorite_dish_id is not None:
        try:
            favorite_dish_id = int(favorite_dish_id)
        except (TypeError, ValueError) as exc:
            raise ValueError("Favorite dish is invalid.") from exc
        belongs = conn.execute(
            "SELECT 1 FROM dishes WHERE id=? AND country_code=?", (favorite_dish_id, country_code)
        ).fetchone()
        if not belongs:
            raise ValueError("Favorite dish must belong to the selected country.")

    return {
        "restaurant": restaurant,
        "visit_date": visit_date,
        "favorite_dish_id": favorite_dish_id,
        "notes": notes,
        **scores,
    }


def decode_photos(raw_photos) -> list[tuple[str, bytes]]:
    if raw_photos is None:
        return []
    if not isinstance(raw_photos, list) or len(raw_photos) > MAX_PHOTOS:
        raise ValueError(f"Choose no more than {MAX_PHOTOS} photos.")

    decoded = []
    for photo in raw_photos:
        if not isinstance(photo, str) or "," not in photo:
            raise ValueError("One of the photos could not be read.")
        header, encoded = photo.split(",", 1)
        mime_to_extension = {
            "data:image/jpeg;base64": ".jpg",
            "data:image/png;base64": ".png",
        }
        extension = mime_to_extension.get(header.casefold())
        if not extension:
            raise ValueError("Photos must be JPEG or PNG images.")
        try:
            content = base64.b64decode(encoded, validate=True)
        except (binascii.Error, ValueError) as exc:
            raise ValueError("One of the photos could not be decoded.") from exc
        if not content or len(content) > MAX_PHOTO_BYTES:
            raise ValueError("Each photo must be 5 MB or smaller.")
        if extension == ".png" and not content.startswith(b"\x89PNG\r\n\x1a\n"):
            raise ValueError("A photo labeled PNG is not a valid PNG file.")
        if extension == ".jpg" and not content.startswith(b"\xff\xd8\xff"):
            raise ValueError("A photo labeled JPEG is not a valid JPEG file.")
        decoded.append((extension, content))
    return decoded


def create_experience(conn: sqlite3.Connection, quest_id: int, values: dict, photos: list[tuple[str, bytes]]) -> int:
    cursor = conn.execute("""INSERT INTO experiences
        (quest_id, restaurant, visit_date, taste, value, presentation, adventure, favorite_dish_id, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (quest_id, values["restaurant"], values["visit_date"], values["taste"], values["value"],
         values["presentation"], values["adventure"], values["favorite_dish_id"], values["notes"],
         datetime.now(timezone.utc).isoformat()))
    experience_id = cursor.lastrowid
    written_files = []
    try:
        for extension, content in photos:
            name = f"{uuid.uuid4().hex}{extension}"
            destination = UPLOAD_DIR / name
            destination.write_bytes(content)
            written_files.append(destination)
            conn.execute("INSERT INTO photos(experience_id, path) VALUES (?, ?)", (experience_id, f"/uploads/{name}"))
    except Exception:
        for file in written_files:
            file.unlink(missing_ok=True)
        raise
    return experience_id


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(STATIC_DIR), **kwargs)

    def log_message(self, fmt: str, *args) -> None:
        print(f"[{self.log_date_time_string()}] {fmt % args}")

    def json_response(self, payload, status=200):
        body = json.dumps(payload).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if length < 0 or length > MAX_REQUEST_BYTES:
                self.json_response({"error": "Request is too large."}, 413)
                return None
            payload = json.loads(self.rfile.read(length) or b"{}")
            if not isinstance(payload, dict):
                raise ValueError
            return payload
        except (TypeError, ValueError, json.JSONDecodeError):
            self.json_response({"error": "Request body must be valid JSON."}, 400)
            return None

    def do_GET(self):
        path = urlparse(self.path).path
        if path == "/api/state":
            with db() as conn:
                countries = [dict(r) for r in conn.execute("""
                    SELECT c.*, CASE WHEN COUNT(e.id) = 0 THEN 0 ELSE 1 END AS tried,
                           COALESCE(ROUND(AVG((e.taste + e.value + e.presentation + e.adventure) / 4.0), 1), 0) AS rating
                    FROM countries c
                    LEFT JOIN quests q ON q.country_code = c.code AND q.status = 'completed'
                    LEFT JOIN experiences e ON e.quest_id = q.id
                    GROUP BY c.code ORDER BY c.name
                """)]
                active = conn.execute("SELECT * FROM quests WHERE status = 'active' LIMIT 1").fetchone()
                active_payload = None
                if active:
                    active_payload = dict(active)
                    active_payload["country"] = country_payload(conn, active["country_code"])
                experiences = [dict(r) for r in conn.execute("""
                    SELECT e.*, c.name AS country, c.code, d.name AS favorite_dish,
                           ROUND((e.taste + e.value + e.presentation + e.adventure) / 4.0, 1) AS rating,
                           (SELECT path FROM photos WHERE experience_id = e.id LIMIT 1) AS photo
                    FROM experiences e JOIN quests q ON q.id=e.quest_id JOIN countries c ON c.code=q.country_code
                    LEFT JOIN dishes d ON d.id=e.favorite_dish_id ORDER BY e.created_at DESC
                """)]
                self.json_response({"countries": countries, "activeQuest": active_payload, "experiences": experiences})
            return
        if path.startswith("/api/countries/"):
            code = path.rsplit("/", 1)[-1]
            with db() as conn:
                country = conn.execute("SELECT * FROM countries WHERE code=?", (code,)).fetchone()
                if not country:
                    self.json_response({"error": "Country not found."}, 404)
                    return
                payload = country_payload(conn, code)
                payload["experiences"] = [dict(row) for row in conn.execute("""
                    SELECT e.*, d.name AS favorite_dish,
                           ROUND((e.taste + e.value + e.presentation + e.adventure) / 4.0, 1) AS rating,
                           (SELECT path FROM photos WHERE experience_id=e.id LIMIT 1) AS photo
                    FROM experiences e JOIN quests q ON q.id=e.quest_id
                    LEFT JOIN dishes d ON d.id=e.favorite_dish_id
                    WHERE q.country_code=? ORDER BY e.visit_date DESC
                """, (code,))]
                active = conn.execute("SELECT country_code FROM quests WHERE status='active' LIMIT 1").fetchone()
                payload["questStatus"] = "active" if active and active["country_code"] == code else "tried" if payload["experiences"] else "untried"
                payload["canStartQuest"] = not active and not payload["experiences"]
                self.json_response(payload)
            return
        if path.startswith("/uploads/"):
            file = UPLOAD_DIR / Path(path).name
            if file.exists():
                body = file.read_bytes()
                self.send_response(200)
                self.send_header("Content-Type", mimetypes.guess_type(file.name)[0] or "application/octet-stream")
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
            else:
                self.send_error(404)
            return
        super().do_GET()

    def do_POST(self):
        path = urlparse(self.path).path
        if path == "/api/quest":
            data = self.read_json()
            if data is None:
                return
            with db() as conn:
                conn.execute("BEGIN IMMEDIATE")
                active = conn.execute("SELECT id FROM quests WHERE status='active'").fetchone()
                if active:
                    self.json_response({"error": "Finish your active quest before starting another."}, 409)
                    return
                options = conn.execute("""
                    SELECT c.code FROM countries c WHERE NOT EXISTS (
                      SELECT 1 FROM quests q WHERE q.country_code=c.code AND q.status='completed'
                    )
                """).fetchall()
                if not options:
                    self.json_response({"error": "You explored every seeded country!"}, 409)
                    return
                requested_code = data.get("countryCode")
                available_codes = {option["code"] for option in options}
                if requested_code and requested_code not in available_codes:
                    self.json_response({"error": "That country is not available for a new quest."}, 409)
                    return
                code = requested_code or random.choice(options)["code"]
                cursor = conn.execute("INSERT INTO quests(country_code, created_at) VALUES (?, ?)", (code, datetime.now(timezone.utc).isoformat()))
                self.json_response({"id": cursor.lastrowid, "country": country_payload(conn, code)}, 201)
            return
        if path == "/api/quest/reroll":
            with db() as conn:
                active = conn.execute("SELECT * FROM quests WHERE status='active'").fetchone()
                if not active:
                    self.json_response({"error": "There is no active quest."}, 404)
                    return
                options = conn.execute("""SELECT code FROM countries WHERE code != ? AND code NOT IN
                    (SELECT country_code FROM quests WHERE status='completed')""", (active["country_code"],)).fetchall()
                if not options:
                    self.json_response({"error": "No other countries remain."}, 409)
                    return
                code = random.choice(options)["code"]
                conn.execute("UPDATE quests SET country_code=? WHERE id=?", (code, active["id"]))
                self.json_response({"id": active["id"], "country": country_payload(conn, code)})
            return
        if path == "/api/quest/complete":
            data = self.read_json()
            if data is None:
                return
            with db() as conn:
                active = conn.execute("SELECT * FROM quests WHERE status='active'").fetchone()
                if not active:
                    self.json_response({"error": "There is no active quest."}, 404)
                    return
                try:
                    values = validate_experience(conn, active["country_code"], data)
                    photos = decode_photos(data.get("photos"))
                except ValueError as exc:
                    self.json_response({"error": str(exc)}, 400)
                    return
                experience_id = create_experience(conn, active["id"], values, photos)
                conn.execute("UPDATE quests SET status='completed', completed_at=? WHERE id=?", (datetime.now(timezone.utc).isoformat(), active["id"]))
                self.json_response({"ok": True, "experienceId": experience_id}, 201)
            return
        if path == "/api/experiences":
            data = self.read_json()
            if data is None:
                return
            country_code = data.get("countryCode")
            with db() as conn:
                country = conn.execute("SELECT code FROM countries WHERE code=?", (country_code,)).fetchone()
                if not country:
                    self.json_response({"error": "Choose a valid country."}, 400)
                    return
                try:
                    values = validate_experience(conn, country_code, data)
                    photos = decode_photos(data.get("photos"))
                except ValueError as exc:
                    self.json_response({"error": str(exc)}, 400)
                    return
                now = datetime.now(timezone.utc).isoformat()
                cursor = conn.execute(
                    "INSERT INTO quests(country_code, status, created_at, completed_at) VALUES (?, 'completed', ?, ?)",
                    (country_code, now, now),
                )
                experience_id = create_experience(conn, cursor.lastrowid, values, photos)
                self.json_response({"ok": True, "experienceId": experience_id}, 201)
            return
        self.json_response({"error": "Not found"}, 404)


if __name__ == "__main__":
    init_db()
    server = ThreadingHTTPServer(("127.0.0.1", 8765), Handler)
    print("ScranQuest is serving at http://127.0.0.1:8765")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
