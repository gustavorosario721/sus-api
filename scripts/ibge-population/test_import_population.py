import importlib.util
import unittest
from urllib.parse import unquote
from pathlib import Path

MODULE_PATH = Path(__file__).with_name("import_population.py")
SPEC = importlib.util.spec_from_file_location("acolhesus_ibge_population", MODULE_PATH)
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
    def test_sidra_url_uses_official_table_variable_and_geography(self):
        url = IMPORTER.sidra_url("municipality", (2019, 2020))
        self.assertIn("/t/6579/n6/all/v/9324/p/2019,2020", url)
        self.assertIn("/t/6579/n3/all/", IMPORTER.sidra_url("state", (2025,)))
        self.assertIn("/t/6579/n1/all/", IMPORTER.sidra_url("country", (2026,)))

    def test_aggregates_v3_url_uses_official_table_variable_period_and_locality(self):
        url = IMPORTER.aggregates_v3_url("municipality", 2025)
        self.assertIn("/api/v3/agregados/6579/periodos/2025/variaveis/9324", url)
        self.assertIn("localidades=N6%5Ball%5D", url)
        self.assertIn("view=flat", url)
        self.assertIn("localidades=N3%5Ball%5D", IMPORTER.aggregates_v3_url("state", 2025))
        self.assertIn("localidades=N1%5Ball%5D", IMPORTER.aggregates_v3_url("country", 2025))

    def test_2022_and_2023_are_not_fabricated(self):
        self.assertEqual(IMPORTER.YEARS, (2019, 2020, 2021, 2024, 2025, 2026))
        for year in (2022, 2023):
            with self.assertRaisesRegex(ValueError, "não contém estimativas"):
                IMPORTER.sidra_url("municipality", (year,))

    def test_parses_all_municipal_population_rows_by_seven_digit_ibge_code(self):
        rows = [{
            "D1C": "2927408", "D1N": "Salvador", "D2C": "2025",
            "D2N": "2025", "D3C": "9324", "D3N": "População residente estimada",
            "V": "2568928",
        }]
        rows.extend({
            "D1C": f"{code:07d}", "D1N": f"Município {code}",
            "D2C": "2025", "D2N": "2025", "D3C": "9324", "V": "10000",
        } for code in range(1100001, 1105570))
        parsed = IMPORTER.parse_sidra_rows(sidra_payload(rows), "municipality", (2025,))
        self.assertEqual(len(parsed), 5570)
        salvador = next(item for item in parsed if item["territory_code"] == "2927408")
        self.assertEqual(salvador["population"], 2568928)
        self.assertEqual(salvador["territory_level"], "municipality")
        self.assertEqual(salvador["source_key"], "ibge_sidra_6579")
        self.assertEqual(salvador["source_reference"], IMPORTER.sidra_url("municipality", (2025,)))

    def test_parses_state_population_and_requires_all_27_ufs(self):
        rows = [{
            "D1C": code, "D1N": code, "D2C": "2025", "D3C": "9324", "V": "1000000"
        } for code in sorted(IMPORTER.UF_CODES)]
        parsed = IMPORTER.parse_sidra_rows(sidra_payload(rows), "state", (2025,))
        self.assertEqual(len(parsed), 27)
        self.assertEqual({item["territory_code"] for item in parsed}, IMPORTER.UF_CODES)

    def test_parses_national_population(self):
        rows = [{
            "D1C": "1", "D1N": "Brasil", "D2C": "2026",
            "D3C": "9324", "V": "214200000",
        }]
        parsed = IMPORTER.parse_sidra_rows(sidra_payload(rows), "country", (2026,))
        self.assertEqual(parsed[0]["territory_code"], "1")
        self.assertEqual(parsed[0]["population"], 214200000)

    def test_rejects_incomplete_municipal_coverage(self):
        rows = [{
            "D1C": "2927408", "D2C": "2025", "D3C": "9324", "V": "2568928",
        }]
        with self.assertRaisesRegex(RuntimeError, "Cobertura SIDRA insuficiente"):
            IMPORTER.parse_sidra_rows(sidra_payload(rows), "municipality", (2025,))

    def test_skips_sidra_unavailable_municipal_estimate_without_fabricating_population(self):
        rows = [{
            "D1C": f"{code:07d}", "D2C": "2025", "D3C": "9324",
            "V": "..." if code == 1100001 else "10000",
        } for code in range(1100001, 1105572)]
        missing = []
        parsed = IMPORTER.parse_sidra_rows(
            sidra_payload(rows), "municipality", (2025,), missing_rows=missing
        )
        self.assertEqual(len(parsed), 5570)
        self.assertEqual(missing, [{
            "territory_code": "1100001", "reference_year": 2025, "value": "..."
        }])
        self.assertNotIn("1100001", {row["territory_code"] for row in parsed})

    def test_rejects_malformed_population_values(self):
        rows = [{"D1C": "2927408", "D2C": "2025", "D3C": "9324", "V": "invalid"}]
        with self.assertRaisesRegex(RuntimeError, "População ausente ou inválida"):
            IMPORTER.parse_sidra_rows(sidra_payload(rows), "municipality", (2025,))

    def test_rejects_duplicate_territorial_keys(self):
        rows = [
            {"D1C": "2927408", "D2C": "2025", "D3C": "9324", "V": "100"},
            {"D1C": "2927408", "D2C": "2025", "D3C": "9324", "V": "101"},
        ]
        with self.assertRaisesRegex(RuntimeError, "duplicado"):
            IMPORTER.parse_sidra_rows(sidra_payload(rows), "municipality", (2025,))

    def test_parses_sidra_thousands_separators(self):
        rows = [{"D1C": "1", "D2C": "2026", "D3C": "9324", "V": "214.200.000"}]
        parsed = IMPORTER.parse_sidra_rows(sidra_payload(rows), "country", (2026,))
        self.assertEqual(parsed[0]["population"], 214200000)

    def test_collects_country_states_and_municipalities(self):
        years = (2025,)
        country = sidra_payload([{
            "D1C": "1", "D2C": "2025", "D3C": "9324", "V": "200000000",
        }])
        states = sidra_payload([{
            "D1C": code, "D2C": "2025", "D3C": "9324", "V": "1000000",
        } for code in sorted(IMPORTER.UF_CODES)])
        municipalities = sidra_payload([{
            "D1C": f"{code:07d}", "D2C": "2025", "D3C": "9324", "V": "10000",
        } for code in range(1100001, 1105571)])

        def fetcher(url):
            decoded = unquote(url)
            if "localidades=N1[all]" in decoded:
                return country
            if "localidades=N3[all]" in decoded:
                return states
            if "localidades=N6[all]" in decoded:
                return municipalities
            raise AssertionError(f"URL inesperada: {url}")

        records, provenance = IMPORTER.fetch_population(years, fetcher)
        self.assertEqual(provenance["country"]["records"], 1)
        self.assertEqual(provenance["state"]["records"], 27)
        self.assertEqual(provenance["municipality"]["records"], 5570)
        self.assertIn("Agregados v3", provenance["municipality"]["api"])
        self.assertIn("periodos/2025", provenance["municipality"]["url"])
        self.assertEqual(len(records), 5598)


if __name__ == "__main__":
    unittest.main()
