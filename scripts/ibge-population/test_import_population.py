import importlib.util
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).with_name("import_population.py")
SPEC = importlib.util.spec_from_file_location("acolhesus_ibge_population", MODULE_PATH)
IMPORTER = importlib.util.module_from_spec(SPEC)
import sys
sys.modules[SPEC.name] = IMPORTER
SPEC.loader.exec_module(IMPORTER)


class IbgePopulationTests(unittest.TestCase):
    def test_sidra_url_uses_official_table_variable_and_geography(self):
        url = IMPORTER.sidra_url(2025, "N6")
        self.assertIn("/6579/periodos/2025/variaveis/9324?", url)
        self.assertIn("N6%5Ball%5D", url)

    def test_available_years_do_not_invent_2022_or_2023(self):
        self.assertEqual(IMPORTER.YEARS, (2019, 2020, 2021, 2024, 2025, 2026))
        with self.assertRaisesRegex(ValueError, "não contém estimativas"):
            IMPORTER.sidra_url(2022, "N6")
        with self.assertRaisesRegex(ValueError, "não contém estimativas"):
            IMPORTER.sidra_url(2023, "N6")

    def test_parses_municipal_population_by_seven_digit_ibge_code(self):
        payload = [
            {"D1C": "2927408", "D1N": "Salvador", "V": "2568928"},
            *[
                {"D1C": f"{code:07d}", "D1N": f"Município {code}", "V": "10000"}
                for code in range(1100001, 1105570)
            ],
        ]
        rows = IMPORTER.parse_sidra_rows(
            payload, "N6", 2025, "https://sidra.example/2025",
        )
        self.assertEqual(len(rows), 5570)
        salvador = next(row for row in rows if row["territory_code"] == "2927408")
        self.assertEqual(salvador["territory_level"], "municipality")
        self.assertEqual(salvador["population"], 2568928)
        self.assertEqual(salvador["reference_year"], 2025)
        self.assertEqual(salvador["source_key"], "ibge_sidra_6579")
        self.assertEqual(salvador["source_reference"], "https://sidra.example/2025")

    def test_parses_state_population_by_two_digit_ibge_code(self):
        payload = [
            {"D1C": code, "D1N": uf, "V": "1000000"}
            for code, uf in IMPORTER.UF_CODES.items()
        ]
        rows = IMPORTER.parse_sidra_rows(payload, "N3", 2025, "https://sidra.example/2025")
        self.assertEqual(len(rows), 27)
        self.assertEqual(rows[0]["territory_level"], "state")

    def test_rejects_incomplete_municipal_population_coverage(self):
        with self.assertRaisesRegex(RuntimeError, "Cobertura SIDRA incompleta"):
            IMPORTER.parse_sidra_rows(
                [{"D1C": "2927408", "V": "2568928"}],
                "N6", 2025, "https://sidra.example/2025",
            )

    def test_rejects_invalid_population_instead_of_turning_it_into_zero(self):
        payload = [{"D1C": "2927408", "V": "..."}]
        with self.assertRaisesRegex(RuntimeError, "População ausente ou inválida"):
            IMPORTER.parse_sidra_rows(payload, "N6", 2025, "https://sidra.example/2025")

    def test_rejects_duplicate_territory_codes(self):
        payload = [
            {"D1C": "2927408", "V": "100"},
            {"D1C": "2927408", "V": "101"},
        ]
        with self.assertRaisesRegex(RuntimeError, "duplicado"):
            IMPORTER.parse_sidra_rows(payload, "N6", 2025, "https://sidra.example/2025")

    def test_collects_both_state_and_municipality_denominators(self):
        state_payload = [
            {"D1C": code, "D1N": uf, "V": "1000000"}
            for code, uf in IMPORTER.UF_CODES.items()
        ]
        municipality_payload = [
            {"D1C": f"{code:07d}", "D1N": f"Município {code}", "V": "10000"}
            for code in range(1100001, 1105571)
        ]

        def fetcher(url):
            return state_payload if "N3%5Ball%5D" in url else municipality_payload

        rows, sources = IMPORTER.collect_year(2025, fetcher)
        self.assertEqual(sources["N3"]["records"], 27)
        self.assertEqual(sources["N6"]["records"], 5570)
        self.assertEqual(len(rows), 5597)


if __name__ == "__main__":
    unittest.main()
