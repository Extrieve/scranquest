import json
import tempfile
import threading
import unittest
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

import server


class ScranQuestApiTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp_dir = tempfile.TemporaryDirectory()
        cls.original_db_path = server.DB_PATH
        cls.original_upload_dir = server.UPLOAD_DIR
        server.DB_PATH = Path(cls.temp_dir.name) / "scranquest.db"
        server.UPLOAD_DIR = Path(cls.temp_dir.name) / "uploads"
        server.init_db()
        cls.httpd = server.ThreadingHTTPServer(("127.0.0.1", 0), server.Handler)
        cls.base_url = f"http://127.0.0.1:{cls.httpd.server_address[1]}"
        cls.thread = threading.Thread(target=cls.httpd.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        cls.thread.join(timeout=2)
        server.DB_PATH = cls.original_db_path
        server.UPLOAD_DIR = cls.original_upload_dir
        cls.temp_dir.cleanup()

    def request_json(self, path, payload=None):
        data = None if payload is None else json.dumps(payload).encode("utf-8")
        request = Request(
            self.base_url + path,
            data=data,
            headers={"Content-Type": "application/json"},
            method="POST" if payload is not None else "GET",
        )
        try:
            with urlopen(request, timeout=5) as response:
                return response.status, json.load(response)
        except HTTPError as error:
            return error.code, json.load(error)

    def meal_payload(self, country_code="ET", dish_id=None):
        return {
            "countryCode": country_code,
            "restaurant": "Neighborhood Cafe",
            "visitDate": "2026-07-12",
            "taste": 5,
            "value": 4,
            "presentation": 4,
            "adventure": 5,
            "favoriteDishId": dish_id or "",
            "notes": "Excellent meal.",
            "photos": [],
        }

    def test_manual_meals_support_repeat_visits_without_active_quest(self):
        first_status, _ = self.request_json("/api/experiences", self.meal_payload())
        second_status, _ = self.request_json("/api/experiences", self.meal_payload())
        state_status, state = self.request_json("/api/state")

        self.assertEqual((first_status, second_status, state_status), (201, 201, 200))
        self.assertIsNone(state["activeQuest"])
        ethiopia_visits = [entry for entry in state["experiences"] if entry["code"] == "ET"]
        self.assertEqual(len(ethiopia_visits), 2)
        ethiopia = next(country for country in state["countries"] if country["code"] == "ET")
        self.assertEqual(ethiopia["tried"], 1)
        self.assertEqual(ethiopia["rating"], 4.5)

    def test_favorite_dish_must_belong_to_selected_country(self):
        with server.db() as connection:
            georgia_dish = connection.execute(
                "SELECT id FROM dishes WHERE country_code='GE' LIMIT 1"
            ).fetchone()[0]
        status, payload = self.request_json(
            "/api/experiences", self.meal_payload(country_code="ET", dish_id=georgia_dish)
        )
        self.assertEqual(status, 400)
        self.assertIn("selected country", payload["error"])

    def test_invalid_photo_data_is_rejected(self):
        payload = self.meal_payload()
        payload["photos"] = ["data:image/png;base64,bm90IGEgcG5n"]
        status, response = self.request_json("/api/experiences", payload)
        self.assertEqual(status, 400)
        self.assertIn("valid PNG", response["error"])


if __name__ == "__main__":
    unittest.main()
