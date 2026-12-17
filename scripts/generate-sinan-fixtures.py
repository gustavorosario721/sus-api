import json
import sys
import zipfile
from pathlib import Path

import pyarrow as pa
import pyarrow.parquet as pq

schema_path = Path(sys.argv[1])
output_dir = Path(sys.argv[2])
schemas = json.loads(schema_path.read_text(encoding="utf-8"))
output_dir.mkdir(parents=True, exist_ok=True)

fixtures = {
    "dengue": ("2025", "A90", "10"),
    "chikungunya": ("2025", "A92.0", "13"),
    "zika": ("2024", "A92.8", "1"),
}

for disease, (version, agravo, classification) in fixtures.items():
    fields = schemas[disease][version]
    arrow_fields = []
    columns = {}
    for field in fields:
        name = field["name"]
        kind = field["type"]
        arrow_type = {
            "string": pa.string(),
            "int64": pa.int64(),
            "date32[day]": pa.date32(),
        }[kind]
        arrow_fields.append(pa.field(name, arrow_type))
        columns[name] = [None] * 5

    values = {
        "TP_NOT": "2",
        "ID_AGRAVO": agravo,
        "NU_ANO": "2026",
        "SEM_NOT": "202601",
        "SG_UF": "29",
        "ID_MN_RESI": "292740",
        "CLASSI_FIN": classification,
        "CRITERIO": "1",
        "NDUPLIC_N": "0",
    }
    for name, value in values.items():
        if name in columns:
            columns[name] = [value] * 5

    table = pa.Table.from_pydict(columns, schema=pa.schema(arrow_fields))
    parquet_path = output_dir / f"{disease}-{version}.synthetic.parquet"
    zip_path = output_dir / f"{disease}-{version}.synthetic.parquet.zip"
    pq.write_table(table, parquet_path, compression="snappy")
    with zipfile.ZipFile(zip_path, "w", compression=zipfile.ZIP_DEFLATED) as archive:
        archive.write(parquet_path, arcname=parquet_path.name)
    parquet_path.unlink()
    print(f"{zip_path.name}: {table.num_rows} synthetic rows, {len(fields)} inspected columns")
