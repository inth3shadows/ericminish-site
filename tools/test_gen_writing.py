"""Tests for tools/gen-writing.py. Run: python3 -m unittest tools/test_gen_writing.py"""
import importlib.util, json, pathlib, re, unittest

spec = importlib.util.spec_from_file_location("gen_writing", pathlib.Path(__file__).with_name("gen-writing.py"))
g = importlib.util.module_from_spec(spec)
spec.loader.exec_module(g)

POST = {"title": "A </script> title", "summary": "Café — summary", "published": "2026-11-03",
        "modified": "2026-11-05", "url": "https://www.ericminish.com/writing/x/"}


class LdJson(unittest.TestCase):
    def parse(self, block):
        m = re.fullmatch(r'\s*<script type="application/ld\+json">(.*)</script>\s*', block, re.S)
        self.assertIsNotNone(m)
        return m.group(1)

    def test_valid_blogposting(self):
        data = json.loads(self.parse(g.ldjson(POST)))
        self.assertEqual(data["@type"], "BlogPosting")
        self.assertEqual(data["headline"], POST["title"])
        self.assertEqual(data["datePublished"], "2026-11-03")
        self.assertEqual(data["dateModified"], "2026-11-05")
        self.assertEqual(data["author"]["name"], "Eric Minish")

    def test_cannot_close_its_script_tag(self):
        body = self.parse(g.ldjson(POST))
        self.assertNotIn("</", body)

    def test_every_post_carries_current_block(self):
        for p in g.posts():
            self.assertIn(g.ldjson(p), g.build([p])[p["page"]])


if __name__ == "__main__":
    unittest.main()
