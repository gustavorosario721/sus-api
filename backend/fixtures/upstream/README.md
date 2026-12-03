# Upstream structural fixtures

These fixtures encode the container conventions the backend already relies on
(top-level arrays, `data`/`records` wrappers, Elasticsearch-style `hits.hits`,
IBGE GeoJSON collections). They are STRUCTURAL fixtures written from the existing
implementation and tests. They are NOT captured responses from DEMAS or IBGE.
Real captures should be added once they can be obtained from an authorized
environment; until then, schema uncertainty is documented rather than invented.
