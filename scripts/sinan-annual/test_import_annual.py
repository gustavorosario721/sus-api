import csv
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import xml.etree.ElementTree as ET

MODULE_PATH = Path(__file__).with_name("import_annual.py")
SPEC = importlib.util.spec_from_file_location("acolhesus_sinan_annual", MODULE_PATH)
IMPORTER = importlib.util.module_from_spec(SPEC)
import sys
sys.modules[SPEC.name] = IMPORTER
SPEC.loader.exec_module(IMPORTER)


def make_row(**overrides):
    row = {
        "TP_NOT": "2", "ID_AGRAVO": "A90", "DT_NOTIFIC": "2019-06-12",
        "NU_ANO": "2019", "SG_UF": "BA", "ID_MN_RESI": "292740",
        "CLASSI_FIN": "10", "CRITERIO": "1", "NDUPLIC_N": "1",
    }
    return {**row, **overrides}


def csv_write(path, rows):
    with path.open("w", newline="", encoding="utf-8") as stream:
        writer = csv.DictWriter(stream, fieldnames=sorted(IMPORTER.FIELDS))
        writer.writeheader()
        writer.writerows(rows)


class AnnualImporterTests(unittest.TestCase):
    def test_discover_selects_exact_2019_to_2026_catalog_resources(self):
        resources = []
        for disease, config in IMPORTER.SOURCES.items():
            for year in IMPORTER.YEARS:
                fmt = "csv"
                if disease == "chikungunya" and year == 2019:
                    fmt = "xml"
                if disease == "zika" and year == 2019:
                    fmt = "json"
                if year == 2025:
                    fmt = "parquet"
                resources.append({
                    "name": f"{config['title']} - {year}",
                    "url": f"https://s3.example/{fmt}/{config['prefix']}{str(year)[-2:]}.{fmt}.zip",
                    "format": fmt,
                    "last_modified": f"{year}-11-28T00:00:00Z",
                })
        payloads = {
            config["package"]: {"success": True, "result": {"resources": [
                item for item in resources if config["prefix"] in item["url"]
            ]}}
            for config in IMPORTER.SOURCES.values()
        }
        with patch.object(IMPORTER, "get_json", side_effect=lambda url: next(
            value for package, value in payloads.items() if package in url
        )):
            discovered = IMPORTER.discover()
        self.assertEqual(set(discovered), set(IMPORTER.SOURCES))
        for disease in IMPORTER.SOURCES:
            self.assertEqual(set(discovered[disease]), set(IMPORTER.YEARS))
        self.assertEqual(discovered["chikungunya"][2019][1], "xml")
        self.assertEqual(discovered["zika"][2019][1], "json")
        self.assertEqual(discovered["dengue"][2025][1], "parquet")

    def test_ibge_reference_falls_back_when_official_api_is_blocked(self):
        mirror_rows = [{"id": 1100015}] * 5000
        with patch.object(IMPORTER, "get_json", side_effect=[
            RuntimeError("HTTP Error 403: Forbidden"), mirror_rows
        ]) as fetch:
            rows, endpoint = IMPORTER.municipality_reference()
        self.assertEqual(len(rows), 5000)
        self.assertIn("espelho público", endpoint)
        self.assertEqual(fetch.call_count, 2)

    def test_csv_aggregation_uses_residence_and_official_case_rules(self):
        rows = (
            [make_row() for _ in range(5)]
            + [make_row(CLASSI_FIN="10", CRITERIO="3")]
            + [make_row(CLASSI_FIN="5")]
            + [make_row(CLASSI_FIN="", CRITERIO="")]
            + [make_row(TP_NOT="3")]
            + [make_row(NU_ANO="2018", DT_NOTIFIC="2018-12-31")]
            + [make_row(NDUPLIC_N="2")]
            + [make_row(ID_AGRAVO="A92.0")]
            + [make_row(NU_ANO="2019", DT_NOTIFIC="2018-12-31")]
        )
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "dengue.csv"
            csv_write(path, rows)
            records, report = IMPORTER.process_csv(
                "dengue", 2019, path, "https://example.test/DENGBR19.csv.zip",
                None, {"292740": ("2927408", "29")}
            )
        self.assertEqual(report["rows_read"], len(rows))
        self.assertEqual(report["valid_notifications"], 8)
        self.assertEqual(report["diagnostics"]["not_individual"], 1)
        self.assertEqual(report["diagnostics"]["outside_file_year"], 1)
        self.assertEqual(report["diagnostics"]["duplicates"], 1)
        self.assertEqual(report["diagnostics"]["wrong_disease_code"], 1)
        self.assertEqual(report["diagnostics"]["notification_year_mismatch"], 1)
        self.assertEqual(report["diagnostics"]["confirmed_classification_without_valid_criterion"], 1)
        municipality = next(row for row in records if row["territory_level"] == "municipality")
        self.assertEqual(municipality["territory_code"], "2927408")
        self.assertEqual(municipality["measures"]["notification_count"], 8)
        self.assertEqual(municipality["measures"]["probable_cases"], 7)
        self.assertEqual(municipality["measures"]["confirmed_cases"], 5)
        self.assertEqual(municipality["measures"]["discarded_cases"], 1)

    def test_csv_aggregation_accepts_seven_digit_ibge_residence_codes(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "dengue.csv"
            csv_write(path, [make_row(ID_MN_RESI="2927408") for _ in range(5)])
            records, report = IMPORTER.process_csv(
                "dengue", 2019, path, "https://example.test/DENGBR19.csv.zip",
                None, {"2927408": ("2927408", "29")}
            )
        municipality = next(row for row in records if row["territory_level"] == "municipality")
        self.assertEqual(municipality["territory_code"], "2927408")
        self.assertEqual(report["municipality_mapped_notifications"], 5)
        self.assertEqual(report["diagnostics"].get("municipality_unmapped", 0), 0)

    def test_json_parser_finds_records_array_after_metadata_arrays(self):
        try:
            import ijson  # noqa: F401
        except ImportError:
            self.skipTest("ijson not installed in this test environment")
        payload = {
            "fields": [{"name": "id"}, {"name": "label"}],
            "data": [make_row() for _ in range(5)]
        }
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "zika.json"
            path.write_text(json.dumps(payload), encoding="utf-8")
            rows = list(IMPORTER.rows_other(path, "json"))
        self.assertEqual(len(rows), 5)
        self.assertEqual(rows[0]["ID_AGRAVO"], "A90")

    def test_xml_parser_streams_flat_record_nodes(self):
        row = make_row()
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "chik.xml"
            root = ET.Element("dataset")
            for _ in range(5):
                record = ET.SubElement(root, "record")
                for key, value in row.items():
                    ET.SubElement(record, key).text = value
            ET.ElementTree(root).write(path, encoding="utf-8", xml_declaration=True)
            rows = list(IMPORTER.rows_other(path, "xml"))
        self.assertEqual(len(rows), 5)
        self.assertEqual(rows[0]["ID_MN_RESI"], "292740")

    def test_small_groups_are_suppressed_without_reconstructing_zeros(self):
        aggregates = {
            ("state", "29"): IMPORTER.empty() | {
                "notification_count": 4, "probable_cases": 4,
                "confirmed_cases": 4, "discarded_cases": 0,
            },
            ("state", "35"): IMPORTER.empty() | {
                "notification_count": 5, "probable_cases": 5,
                "confirmed_cases": 5, "discarded_cases": 0,
            },
        }
        records, report = IMPORTER.finish("dengue", 2019, aggregates, {})
        self.assertEqual(report["suppressed_groups"], 1)
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0]["territory_code"], "35")
    
    def test_small_confirmed_count_is_not_suppressed_when_group_has_five_notifications(self):
        aggregates = {
            ("state", "29"): IMPORTER.empty() | {
                "notification_count": 8, "probable_cases": 8,
                "confirmed_cases": 2, "discarded_cases": 0,
            },
        }
        records, report = IMPORTER.finish("dengue", 2019, aggregates, {})
        self.assertEqual(report["suppressed_groups"], 0)
        self.assertEqual(len(records), 1)
        self.assertEqual(records[0]["measures"]["confirmed_cases"], 2)



if __name__ == "__main__":
    unittest.main()
