#!/usr/bin/env python3
"""Carrega denominadores oficiais do IBGE/SIDRA; dry-run por padrão.

A tabela 6579, variável 9324, não possui estimativas para 2022 e 2023.
Esses anos são omitidos deliberadamente: não há interpolação nem substituição
por contagens de outra operação estatística.
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import tempfile
import urllib.parse
import urllib.request
from pathlib import Path

YEARS = (2019, 2020, 2021, 2024, 2025, 2026)
UNAVAILABLE_YEARS = (2022, 2023)
TABLE = "6579"
VARIABLE = "9324"
SOURCE_KEY = "ibge_sidra_6579"
SOURCE_PAGE = "https://www.ibge.gov.br/estatisticas/sociais/populacao/9103-estimativas-de-populacao.html"
SIDRA_BASE = "https://apisidra.ibge.gov.br/values"
AGGREGATES_V3_BASE = "https://servicodados.ibge.gov.br/api/v3/agregados"
LEVELS = {
    "country": {"query": "n1", "code_length": 1, "minimum": 1, "maximum": 1},
    "state": {"query": "n3", "code_length": 2, "minimum": 27, "maximum": 27},
    "municipality": {"query": "n6", "code_length": 7, "minimum": 5500, "maximum": 5571},
}
UF_CODES = {
    "11", "12", "13", "14", "15", "16", "17", "21", "22", "23", "24",
    "25", "26", "27", "28", "29", "31", "32", "33", "35", "41", "42",
    "43", "50", "51", "52", "53",
}
USER_AGENT = "AcolheSUS-IBGE-Population/1.0"


def sidra_url(level: str, years=YEARS) -> str:
    if level not in LEVELS:
        raise ValueError(f"Nível territorial inválido: {level}")
    if not years or any(year not in YEARS for year in years):
        raise ValueError("A tabela SIDRA 6579 não contém estimativas para um ou mais anos solicitados.")
    periods = ",".join(str(year) for year in years)
    return (
        f"{SIDRA_BASE}/t/{TABLE}/{LEVELS[level]['query']}/all/"
        f"v/{VARIABLE}/p/{periods}"
    )


def get_json(url: str):
    request = urllib.request.Request(
        url, headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json",
            "Accept-Encoding": "identity",
        }
    )
    with urllib.request.urlopen(request, timeout=120) as response:
        return json.load(response)


def aggregates_v3_url(level: str, years) -> str:
    """Consulta a tabela SIDRA pela API oficial de Agregados v3."""
    if level not in LEVELS:
        raise ValueError(f"Nível territorial inválido: {level}")
    if isinstance(years, int):
        years = (years,)
    years = tuple(years)
    if not years or any(year not in YEARS for year in years):
        raise ValueError("A tabela 6579 não contém estimativas para um ou mais anos solicitados.")
    locality = LEVELS[level]["query"].upper()
    periods = "%7C".join(str(year) for year in years)
    return (
        f"{AGGREGATES_V3_BASE}/{TABLE}/periodos/{periods}/variaveis/{VARIABLE}"
        f"?localidades={locality}%5Ball%5D&view=flat"
    )


def _dimension_values(row: dict) -> list[str]:
    return [
        str(value).strip()
        for key, value in row.items()
        if re.fullmatch(r"D\d+C", str(key)) and value is not None
    ]


def _parse_population(value: object, level: str, year: int, code: str) -> int:
    raw = str(value or "").strip()
    if not re.fullmatch(r"\d+(?:\.\d{3})*", raw):
        raise RuntimeError(
            f"População ausente ou inválida no SIDRA para {level}/{year}/{code}: {raw!r}."
        )
    population = int(raw.replace(".", ""))
    if population <= 0:
        raise RuntimeError(f"População não positiva no SIDRA para {level}/{year}/{code}.")
    return population


def parse_sidra_rows(payload, level: str, years=YEARS, missing_rows=None) -> list[dict]:
    """Converte a resposta values do SIDRA em registros territoriais normalizados."""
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
        if len(year_values) != 1:
            continue
        year = int(year_values[0])
        code_values = [
            value for value in dimensions
            if re.fullmatch(r"\d+", value)
            and len(value) == config["code_length"]
            and value not in requested
        ]
        if len(code_values) != 1:
            continue
        code = code_values[0]
        if level == "state" and code not in UF_CODES:
            raise RuntimeError(f"Código de UF não reconhecido pelo IBGE: {code}.")
        if level == "municipality" and code[:2] not in UF_CODES:
            raise RuntimeError(f"Código municipal IBGE com prefixo estadual inválido: {code}.")
        if level == "country" and code != "1":
            raise RuntimeError(f"Código nacional inesperado no SIDRA: {code}.")

        raw_population = str(row.get("V") or "").strip()
        if level == "municipality" and raw_population in {"...", "..", "X"}:
            if missing_rows is not None:
                missing_rows.append({"territory_code": code, "reference_year": year, "value": raw_population})
            continue
        population = _parse_population(raw_population, level, year, code)
        key = (year, code)
        if key in output:
            raise RuntimeError(f"Registro SIDRA duplicado: {level}/{year}/{code}.")
        output[key] = {
            "territory_level": level,
            "territory_code": code,
            "reference_year": year,
            "population": population,
            "source_key": SOURCE_KEY,
            "source_reference": sidra_url(level, (year,)),
        }

    counts = {year: 0 for year in years}
    for year, _code in output:
        counts[year] += 1
    for year in years:
        count = counts[year]
        if not config["minimum"] <= count <= config["maximum"]:
            raise RuntimeError(
                f"Cobertura SIDRA insuficiente para {level}/{year}: "
                f"{count} registros (esperado entre {config['minimum']} e {config['maximum']})."
            )
        if level == "state":
            codes = {code for item_year, code in output if item_year == year}
            if codes != UF_CODES:
                missing = sorted(UF_CODES - codes)
                extra = sorted(codes - UF_CODES)
                raise RuntimeError(
                    f"Cobertura estadual inválida em {year}; ausentes={missing}, extras={extra}."
                )
        if level == "country":
            codes = {code for item_year, code in output if item_year == year}
            if codes != {"1"}:
                raise RuntimeError(f"Estimativa nacional ausente ou duplicada em {year}.")

    return sorted(output.values(), key=lambda item: (
        item["reference_year"], item["territory_code"]
    ))


def fetch_population(years=YEARS, fetcher=get_json):
    rows = []
    provenance = {}
    # A tabela de destino aceita apenas níveis state e municipality.
    # A estimativa nacional não é necessária para as taxas epidemiológicas
    # e não pertence ao contrato de public.territory_population.
    for level in ("state", "municipality"):
        url = aggregates_v3_url(level, years)
        payload = fetcher(url)
        missing_rows = []
        parsed = parse_sidra_rows(payload, level, years, missing_rows)
        rows.extend(parsed)
        provenance[level] = {
            "api": "IBGE Agregados v3 (view=flat)",
            "url": url,
            "records": len(parsed),
            "records_by_year": {
                str(year): sum(item["reference_year"] == year for item in parsed)
                for year in years
            },
            "unavailable_values_by_year": {
                str(year): sum(item["reference_year"] == year for item in missing_rows)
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
            "Instale psycopg com: python -m pip install 'psycopg[binary]>=3.2,<4'"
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


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--year", type=int, choices=YEARS)
    parser.add_argument(
        "--publish", action="store_true",
        help="Grava denominadores no Supabase usando a role restrita acolhesus_collector.",
    )
    args = parser.parse_args(argv)
    years = (args.year,) if args.year else YEARS
    if args.publish and args.year:
        parser.error("--publish exige a série completa de anos disponíveis.")

    try:
        rows, provenance = fetch_population(years)
        years_summary = {}
        for year in years:
            years_summary[str(year)] = {
                "country": sum(row["territory_level"] == "country" and row["reference_year"] == year for row in rows),
                "states": sum(row["territory_level"] == "state" and row["reference_year"] == year for row in rows),
                "municipalities": sum(row["territory_level"] == "municipality" and row["reference_year"] == year for row in rows),
            }
            years_summary[str(year)]["total"] = sum(years_summary[str(year)].values())
        result = {
            "status": "dry_run",
            "supabase_writes_enabled": False,
            "source": {
                "publisher": "Instituto Brasileiro de Geografia e Estatística",
                "dataset": "SIDRA — Estimativas da População (API de Agregados v3)",
                "table": TABLE,
                "variable": VARIABLE,
                "reference_date": "1º de julho de cada ano",
                "url": SOURCE_PAGE,
            },
            "available_years": list(years),
            "unavailable_years": [year for year in UNAVAILABLE_YEARS if year in range(2019, 2027)],
            "access_method": "API oficial de Agregados v3 do IBGE com view=flat; o endpoint SIDRA legado retornou HTTP 403 para consultas automatizadas.",
            "methodology": (
                "Estimativas oficiais anuais com referência em 1º de julho. "
                "2022 e 2023 não possuem observações na tabela 6579 e permanecem sem denominador."
            ),
            "years": years_summary,
            "records": len(rows),
            "provenance": provenance,
            "publication": None,
            "missing_population_records": {
                level: detail["unavailable_values_by_year"]
                for level, detail in provenance.items()
            },
        }
        if args.publish:
            result["publication"] = publish_rows(rows)
            result["status"] = "published"
            result["supabase_writes_enabled"] = True
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0
    except Exception as error:
        print(json.dumps({
            "status": "failed",
            "supabase_writes_enabled": False,
            "error": str(error),
        }, ensure_ascii=False, indent=2), file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
