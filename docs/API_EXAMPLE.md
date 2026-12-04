# Earth–Mars API example

```bash
curl -X POST http://localhost:8000/api/v1/missions/earth-mars/search \
  -H 'Content-Type: application/json' \
  -d '{
    "departure_start_date": "2033-01-01",
    "departure_end_date": "2033-12-31",
    "minimum_tof_days": 150,
    "maximum_tof_days": 400,
    "departure_step_days": 5,
    "tof_step_days": 5,
    "optimization_metric": "c3"
  }'
```

The response includes counts, every successful candidate, plot-ready grid matrices, the best
candidate, warnings, and diagnostics. Failed Lambert cells are `null` in metric matrices and do not
abort the request. See the live OpenAPI schema at `/docs` for exact contracts.

