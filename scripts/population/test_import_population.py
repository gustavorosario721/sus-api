import importlib.util
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).with_name("import_population.py")
SPEC = importlib.util.spec_from_file_location("acolhesus_population", MODULE_PATH)
IMPORTER = importlib.util.module_from_spec(SPEC)
import sys
sys.modules[SPEC.name] = IMPORTER
SPEC.loader.exec_module(IMPORTER)


def sidra_row(code, year, population):
    return {"D1C": str(code), "D2C": "9324", "D3C": str(year), "V": str(population)}


class PopulationImporterTests(unittest.TestCase):
    def test_sidra_parser_maps_municipalities_and_keeps_year_and_code(self):
        payload = [
            {"NC": "Município", "NN": "Município", "MC": "Variável", "MN": "População",
             "D1C": "Município", "D1N": "Município", "D2C": "Variável", "D2N": "Variável",
             "D3C": "Ano", "D3N": "Ano", "V": "Valor"},
            sidra_row("2927408", 2024, 241000),
            sidra_row("2927408", 2025, 242000),
        ]
        rows = IMPORTER.parse_sidra_rows(payload, "municipality", (2024, 2025))
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["territory_code"], "2927408")
        self.assertEqual(rows[0]["population"], 241000)
        self.assertEqual(rows[1]["reference_year"], 2025)
        self.assertEqual(rows[0]["source_key"], "ibge_sidra_6579")

    def test_state_parser_rejects_non_state_geography_codes(self):
        payload = [
            {"D1C": "UF", "D2C": "Variável", "D3C": "Ano", "V": "Valor"},
            sidra_row("29", 2024, 15000000),
            sidra_row("2927408", 2024, 241000),
        ]
        rows = IMPORTER.parse_sidra_rows(payload, "state", (2024,))
        self.assertEqual([row["territory_code"] for row in rows], ["29"])

    def test_parser_fails_closed_when_sidra_coverage_is_incomplete(self):
        payload = [
            {"D1C": "Município", "D2C": "Variável", "D3C": "Ano", "V": "Valor"},
            sidra_row("2927408", 2024, 241000),
        ]
        with self.assertRaisesRegex(RuntimeError, "Cobertura SIDRA insuficiente"):
            IMPORTER.parse_sidra_rows(payload, "municipality", (2024,))

    def test_sidra_source_years_exclude_2022_and_2023(self):
        self.assertEqual(IMPORTER.YEARS, (2019, 2020, 2021, 2024, 2025, 2026))
        self.assertIn("/t/6579/", IMPORTER.sidra_url("municipality"))
        self.assertIn("/v/9324/", IMPORTER.sidra_url("municipality"))
        self.assertNotIn("2022", IMPORTER.sidra_url("municipality"))
        self.assertNotIn("2023", IMPORTER.sidra_url("municipality"))


if __name__ == "__main__":
    unittest.main()
