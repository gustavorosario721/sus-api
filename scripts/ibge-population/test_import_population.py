import importlib.util
import unittest
from pathlib import Path

MODULE_PATH = Path(__file__).with_name("import_population.py")
SPEC = importlib.util.spec_from_file_location("acolhesus_population", MODULE_PATH)
IMPORTER = importlib.util.module_from_spec(SPEC)
import sys
sys.modules[SPEC.name] = IMPORTER
SPEC.loader.exec_module(IMPORTER)


def sidra_payload(rows):
    header = {
        "D1C": "Território (Código)",
        "D1N": "Território",
        "D2C": "Ano (Código)",
        "D2N": "Ano",
        "D3C": "Variável (Código)",
        "D3N": "Variável",
        "V": "Valor",
    }
    return [header, *rows]


class IbgePopulationTests(unittest.TestCase):
    def test_sidra_url_uses_official_table_variable_and_levels(self):
        self.assertIn("/t/6579/n6/all/v/9324/p/2019,2020", IMPORTER.sidra_url("municipality", (2019, 2020)))
        self.assertIn("/t/6579/n3/all/", IMPORTER.sidra_url("state", (2025,)))
        self.assertIn("/t/6579/n1/all/", IMPORTER.sidra_url("country", (2026,)))

    def test_rejects_years_without_official_estimates(self):
        with self.assertRaisesRegex(ValueError, "Ano sem estimativa"):
            IMPORTER.sidra_url("municipality", (2022,))

    def test_parses_municipality_population_by_seven_digit_ibge_code(self):
        payload = sidra_payload([{
            "D1C": "2927408", "D1N": "Salvador", "D2C": "2025",
            "D2N": "2025", "D3C": "9324", "D3N": "População residente estimada",
            "V": "2568928",
        }])
        rows = IMPORTER.parse_sidra_rows(payload, "municipality", (2025,))
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["territory_code"], "2927408")
        self.assertEqual(rows[0]["population"], 2568928)
        self.assertEqual(rows[0]["territory_level"], "municipality")
        self.assertEqual(rows[0]["source_key"], "ibge_sidra_6579")
        self.assertIn("/n6/all/v/9324/p/2025", rows[0]["source_reference"])

    def test_parses_state_population_and_requires_all_27_ufs(self):
        rows = [{
            "D1C": code, "D1N": code, "D2C": "2025", "D3C": "9324", "V": "1000000"
        } for code in sorted(IMPORTER.UF_CODES)]
        parsed = IMPORTER.parse_sidra_rows(sidra_payload(rows), "state", (2025,))
        self.assertEqual(len(parsed), 27)
        self.assertEqual({row["territory_code"] for row in parsed}, IMPORTER.UF_CODES)

    def test_parses_national_population(self):
        payload = sidra_payload([{
            "D1C": "1", "D1N": "Brasil", "D2C": "2026", "D3C": "9324", "V": "214200000"
        }])
        rows = IMPORTER.parse_sidra_rows(payload, "country", (2026,))
        self.assertEqual(rows[0]["territory_code"], "1")
        self.assertEqual(rows[0]["population"], 214200000)

    def test_rejects_incomplete_municipal_coverage(self):
        payload = sidra_payload([{
            "D1C": "2927408", "D2C": "2025", "D3C": "9324", "V": "2568928"
        }])
        with self.assertRaisesRegex(RuntimeError, "Cobertura SIDRA insuficiente"):
            IMPORTER.parse_sidra_rows(payload, "municipality", (2025,))

    def test_rejects_missing_population_instead_of_converting_it_to_zero(self):
        payload = sidra_payload([{
            "D1C": "2927408", "D2C": "2025", "D3C": "9324", "V": "..."
        }])
        with self.assertRaisesRegex(RuntimeError, "População ausente ou inválida"):
            IMPORTER.parse_sidra_rows(payload, "municipality", (2025,))

    def test_rejects_duplicate_territorial_keys(self):
        rows = [
            {"D1C": "2927408", "D2C": "2025", "D3C": "9324", "V": "100"},
            {"D1C": "2927408", "D2C": "2025", "D3C": "9324", "V": "101"},
        ]
        with self.assertRaisesRegex(RuntimeError, "duplicado"):
            IMPORTER.parse_sidra_rows(sidra_payload(rows), "municipality", (2025,))

    def test_parses_thousands_separators(self):
        payload = sidra_payload([{
            "D1C": "1", "D2C": "2026", "D3C": "9324", "V": "214.200.000"
        }])
        rows = IMPORTER.parse_sidra_rows(payload, "country", (2026,))
        self.assertEqual(rows[0]["population"], 214200000)

    def test_collects_all_levels_and_available_years(self):
        state_rows = [
            {"D1C": code, "D2C": str(year), "D3C": "9324", "V": "1000000"}
            for year in IMPORTER.YEARS for code in IMPORTER.UF_CODES
        ]
        municipality_rows = [
            {"D1C": f"{code:07d}", "D2C": str(year), "D3C": "9324", "V": "10000"}
            for year in IMPORTER.YEARS for code in range(1100001, 1105501)
        ]
        country_rows = [
            {"D1C": "1", "D2C": str(year), "D3C": "9324", "V": "200000000"}
            for year in IMPORTER.YEARS
        ]
        def fetcher(url):
            if "/n1/" in url:
                return sidra_payload(country_rows)
            if "/n3/" in url:
                return sidra_payload(state_rows)
            return sidra_payload(municipality_rows)
        records, provenance = IMPORTER.fetch_population(fetcher=fetcher)
        self.assertEqual(provenance["country"]["records"], 6)
        self.assertEqual(provenance["state"]["records"], 162)
        self.assertEqual(provenance["municipality"]["records"], 33000)
        self.assertEqual(len(records), 33168)


if __name__ == "__main__":
    unittest.main()
