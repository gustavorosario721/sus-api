#!/usr/bin/env python3
"""Carrega estimativas oficiais de população do IBGE/SIDRA (2019-2026).

Dry-run por padrão. A escrita em public.territory_population exige --publish.
Fonte: SIDRA, tabela 6579, variável 9324 (População residente estimada).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone

YEARS = tuple(range(2019, 2027))
SIDRA_BASE = "https://servicodados.ibge.gov.br/api/v3/agregados"
TABLE = "6579"
VARIABLE = "9324"
SOURCE_KEY = "ibge_sidra_6579_9324"
SOURCE_PAGE = "https://www.ibge.gov.br/estatisticas/sociais/populacao/9103-estimativas-de-populacao.html"
UF_CODES = {
    "11": "RO", "12": "AC", "13": "AM", "14": "RR", "15": "PA",
    "16": "AP", "17": "TO", "21": "MA", "22": "PI", "23": "CE",
    "24": "RN", "25": "PB", "26": "PE", "27": "AL", "28": "SE",
    "29": "BA", "31": "MG", "32": "ES", "33": "RJ", "35": "SP",
    "41": "PR", "42": "SC", "43": "RS", "50": "MS", "51": "MT",
    "52": "GO", "53": "DF",
}
USER_AGENT = "AcolheSUS-IBGE-Population/1.0"


def sidra_url(year: int, geography: str) -> str:
    if geography not in {"N3", "N6"}:
        raise ValueError("Nível geográfico SIDRA inválido.")
    query = urllib.parse.urlencode({"localidades": f"{geography}[all]"})
    return f"{SIDRA_BASE}/{TABLE}/periodos/{year}/variaveis/{VARIABLE}?{query}"


def fetch_json(url: str):
    request = urllib.request.Request(
        url,
        headers={"User-Agent": USER_AGENT, "Accept": "application/json"},
    )
    with urllib.request.urlopen(request, timeout=90) as response:
        return json.load(response)


def parse_sidra_rows(payload, geography: str, year: int, source_url: str):
    """Converte o retorno SIDRA em linhas de população com códigos IBGE."""
    if not isinstance(payload, list):
        raise RuntimeError(f"Resposta SIDRA inválida para {geography}/{year}.")
    expected_length = 2 if geography == "N3" else 7
    seen = set()
    rows = []
    for item in payload:
        if not isinstance(item, dict):
            continue
        code = None
        for index in range(1, 8):
            candidate = str(item.get(f"D{index}C") or "").strip()
            if re.fullmatch(r"\d{" + str(expected_length) + r"}", candidate):
                code = candidate
                break
        if code is None:
            continue
        raw_population = str(item.get("V") or "").strip()
        if not re.fullmatch(r"\d+", raw_population):
            raise RuntimeError(
                f"População ausente ou inválida no SIDRA para {code}/{year}: {raw_population!r}."
            )
        population = int(raw_population)
        if population <= 0:
            raise RuntimeError(f"População não positiva no SIDRA para {code}/{year}.")
        if code in seen:
            raise RuntimeError(f"Código territorial duplicado no SIDRA: {code}/{year}.")
        if geography == "N3" and code not in UF_CODES:
            raise RuntimeError(f"Código de UF não reconhecido pelo IBGE: {code}.")
        seen.add(code)
        rows.append({
            "territory_level": "state" if geography == "N3" else "municipality",
            "territory_code": code,
            "reference_year": year,
            "population": population,
            "source_key": SOURCE_KEY,
            "source_reference": source_url,
            "source_updated_at": None,
        })
    minimum = 25 if geography == "N3" else 5500
    if len(rows) < minimum:
        raise RuntimeError(
            f"Cobertura SIDRA incompleta para {geography}/{year}: "
            f"{len(rows)} registros; mínimo esperado {minimum}."
        )
    if geography == "N3" and seen != set(UF_CODES):
        missing = sorted(set(UF_CODES) - seen)
        raise RuntimeError(f"UFs ausentes no SIDRA para {year}: {', '.join(missing)}.")
    return rows


def collect_year(year: int, fetcher=fetch_json):
    rows = []
    sources = {}
    for geography in ("N3", "N6"):
        url = sidra_url(year, geography)
        payload = fetcher(url)
        parsed = parse_sidra_rows(payload, geography, year, url)
        rows.extend(parsed)
        sources[geography] = {
            "records": len(parsed),
            "url": url,
        }
    return rows, sources


def publish(rows):
    try:
        import psycopg
    except ImportError as error:
        raise RuntimeError(
            "Instale psycopg com: python -m pip install -r scripts/sinan-annual/requirements.txt"
        ) from error
    dsn = os.environ.get("ACOLHESUS_DATABASE_URL")
    if not dsn:
        raise RuntimeError("ACOLHESUS_DATABASE_URL não configurada.")
    statement = """
        insert into public.territory_population
            (territory_level, territory_code, reference_year, population,
             source_key, source_reference, source_updated_at)
        values (%s, %s, %s, %s, %s, %s, %s)
        on conflict (territory_level, territory_code, reference_year)
        do update set
            population = excluded.population,
            source_key = excluded.source_key,
            source_reference = excluded.source_reference,
            source_updated_at = excluded.source_updated_at,
            loaded_at = now()
    """
    values = [
        (
            row["territory_level"], row["territory_code"], row["reference_year"],
            row["population"], row["source_key"], row["source_reference"],
            row["source_updated_at"],
        )
        for row in rows
    ]
    with psycopg.connect(dsn, connect_timeout=30) as connection:
        with connection.cursor() as cursor:
            for offset in range(0, len(values), 1000):
                cursor.executemany(statement, values[offset:offset + 1000])
    return len(values)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--year", type=int, choices=YEARS, action="append")
    parser.add_argument(
        "--publish", action="store_true",
        help="grava/atualiza somente public.territory_population no Supabase",
    )
    args = parser.parse_args(argv)
    years = args.year or list(YEARS)
    if args.publish and set(years) != set(YEARS):
        parser.error("--publish exige a série completa de 2019 a 2026.")
    try:
        records = []
        summary = {}
        for year in years:
            rows, sources = collect_year(year)
            records.extend(rows)
            summary[str(year)] = {
                "states": sources["N3"]["records"],
                "municipalities": sources["N6"]["records"],
                "total": len(rows),
            }
        written = publish(records) if args.publish else 0
        output = {
            "status": "published" if args.publish else "dry_run",
            "supabase_writes_enabled": bool(args.publish),
            "source": {
                "publisher": "Instituto Brasileiro de Geografia e Estatística",
                "dataset": "SIDRA — Estimativas da População",
                "table": TABLE,
                "variable": VARIABLE,
                "reference_date": "1º de julho de cada ano",
                "url": SOURCE_PAGE,
            },
            "years": summary,
            "total_rows": len(records),
            "rows_written": written,
            "incidence_formula": "casos_provaveis / population * 100000",
        }
        print(json.dumps(output, ensure_ascii=False, indent=2))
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
