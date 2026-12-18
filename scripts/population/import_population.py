#!/usr/bin/env python3
"""Carrega denominadores populacionais oficiais do IBGE/SIDRA; dry-run por padrão.

A tabela SIDRA 6579 não possui estimativas para 2022 e 2023. Esses anos são
deliberadamente omitidos: não interpolamos nem substituímos estimativas ausentes
por contagens de outra operação estatística.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import tempfile
import urllib.parse
import urllib.request
from collections import defaultdict
from pathlib import Path

YEARS = (2019, 2020, 2021, 2024, 2025, 2026)
TABLE = "6579"
VARIABLE = "9324"
SOURCE_KEY = "ibge_sidra_6579"
SOURCE_REFERENCE = "https://sidra.ibge.gov.br/tabela/6579"
SIDRA_BASE = "https://apisidra.ibge.gov.br/values"
LEVELS = {
    "country": {"query": "n1", "code_length": 1, "minimum": 1},
    "state": {"query": "n3", "code_length": 2, "minimum": 27},
    "municipality": {"query": "n6", "code_length": 7, "minimum": 5000},
}
UF_CODES = {
    "11", "12", "13", "14", "15", "16", "17", "21", "22", "23", "24",
    "25", "26", "27", "28", "29", "31", "32", "33", "35", "41", "42",
    "43", "50", "51", "52", "53",
}
UA = "AcolheSUS-Population/1.0"


def get_json(url: str):
    request = urllib.request.Request(
        url, headers={"User-Agent": UA, "Accept": "application/json"}
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.load(response)


def sidra_url(level: str, years=YEARS) -> str:
    if level not in LEVELS:
        raise ValueError(f"Nível territorial inválido: {level}")
    periods = ",".join(str(year) for year in years)
    return (
        f"{SIDRA_BASE}/t/{TABLE}/{LEVELS[level]['query']}/all/"
        f"v/{VARIABLE}/p/{periods}"
    )


def _dimension_values(row: dict) -> list[str]:
    return [
        str(value).strip()
        for key, value in row.items()
        if re.fullmatch(r"D\d+C", str(key)) and value is not None
    ]


def parse_sidra_rows(payload, level: str, years=YEARS) -> list[dict]:
    if level not in LEVELS or not isinstance(payload, list) or len(payload) < 2:
        raise RuntimeError(f"Resposta SIDRA inválida para o nível {level}.")
    config = LEVELS[level]
    output = {}
    requested = {str(year) for year in years}

    for row in payload[1:]:
        if not isinstance(row, dict):
            continue
        dimensions = _dimension_values(row)
        year_values = [value for value in dimensions if value in requested]
        if not year_values:
            continue
        year = int(year_values[-1])
        code_values = [
            value for value in dimensions
            if re.fullmatch(r"\d+", value)
            and len(value) == config["code_length"]
            and value not in requested
        ]
        if not code_values:
            continue
        code = code_values[0]
        if level == "state" and code not in UF_CODES:
            continue
        raw_population = str(row.get("V", "")).strip()
        if not re.fullmatch(r"\d+", raw_population):
            continue
        population = int(raw_population)
        if population <= 0:
            continue
        key = (year, code)
        if key in output:
            raise RuntimeError(f"Registro SIDRA duplicado: {level}/{year}/{code}.")
        output[key] = {
            "territory_level": level,
            "territory_code": code,
            "reference_year": year,
            "population": population,
            "source_key": SOURCE_KEY,
            "source_reference": SOURCE_REFERENCE,
        }

    counts = defaultdict(int)
    for year, _code in output:
        counts[year] += 1
    for year in years:
        if counts[year] < config["minimum"]:
            raise RuntimeError(
                f"Cobertura SIDRA insuficiente para {level}/{year}: "
                f"{counts[year]} registros (mínimo {config['minimum']})."
            )
    return sorted(output.values(), key=lambda item: (
        item["reference_year"], item["territory_code"]
    ))


def fetch_population(years=YEARS):
    rows = []
    provenance = {}
    for level in LEVELS:
        url = sidra_url(level, years)
        payload = get_json(url)
        parsed = parse_sidra_rows(payload, level, years)
        rows.extend(parsed)
        provenance[level] = {
            "url": url,
            "records": len(parsed),
            "records_by_year": {
                str(year): sum(item["reference_year"] == year for item in parsed)
                for year in years
            },
        }
    keys = {
        (row["territory_level"], row["territory_code"], row["reference_year"])
        for row in rows
    }
    if len(keys) != len(rows):
        raise RuntimeError("A carga contém chaves territoriais duplicadas.")
    return rows, provenance


def publish_rows(rows):
    try:
        import psycopg
        from psycopg.types.json import Jsonb
    except ImportError as error:
        raise RuntimeError(
            "Instale as dependências: pip install -r scripts/sinan-annual/requirements.txt"
        ) from error

    dsn = os.environ.get("ACOLHESUS_DATABASE_URL")
    if not dsn:
        raise RuntimeError("ACOLHESUS_DATABASE_URL não configurada.")
    ca = os.environ.get("ACOLHESUS_DB_CA_CERT")
    cert = None
    if ca:
        if "BEGIN CERTIFICATE" in ca:
            fd, name = tempfile.mkstemp(suffix=".pem")
            os.close(fd)
            cert = Path(name)
            cert.write_text(ca, encoding="utf-8")
            ca = str(cert)
        dsn += ("&" if "?" in dsn else "?") + urllib.parse.urlencode(
            {"sslrootcert": ca}
        )

    published = 0
    try:
        with psycopg.connect(dsn, connect_timeout=30) as connection:
            with connection.cursor() as cursor:
                for offset in range(0, len(rows), 500):
                    batch = rows[offset:offset + 500]
                    cursor.execute(
                        "select private.upsert_territory_population(%s)",
                        (Jsonb(batch),),
                    )
                    result = cursor.fetchone()[0]
                    if result.get("status") != "ok":
                        raise RuntimeError("Supabase não confirmou o lote populacional.")
                    published += int(result.get("rows_upserted", 0))
        return {"status": "published", "rows_upserted": published}
    finally:
        if cert:
            cert.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--year", type=int, choices=YEARS)
    parser.add_argument(
        "--publish", action="store_true",
        help="Grava denominadores no Supabase usando a role restrita acolhesus_collector."
    )
    args = parser.parse_args()
    years = (args.year,) if args.year else YEARS
    if args.publish and args.year:
        parser.error("--publish exige a série completa de anos disponíveis.")

    try:
        rows, provenance = fetch_population(years)
        digest = hashlib.sha256(
            json.dumps(rows, sort_keys=True, separators=(",", ":")).encode()
        ).hexdigest()
        result = {
            "mode": "publish" if args.publish else "dry-run",
            "supabase_writes_enabled": bool(args.publish),
            "source": "IBGE — SIDRA, tabela 6579, variável 9324",
            "source_reference": SOURCE_REFERENCE,
            "available_years": list(years),
            "unavailable_years": [year for year in (2022, 2023) if year in range(2019, 2027)],
            "methodology": (
                "Estimativas anuais com referência em 1º de julho. "
                "2022 e 2023 não possuem observações na tabela 6579 e permanecem sem denominador."
            ),
            "records": len(rows),
            "records_by_level_year": {
                level: {
                    str(year): sum(
                        row["territory_level"] == level and row["reference_year"] == year
                        for row in rows
                    )
                    for year in years
                }
                for level in LEVELS
            },
            "provenance": provenance,
            "sha256": digest,
        }
        if args.publish:
            result["publication"] = publish_rows(rows)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except Exception as error:
        print(json.dumps({
            "status": "failed",
            "supabase_writes_enabled": False,
            "error": str(error),
        }, ensure_ascii=False, indent=2))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
