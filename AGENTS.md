# Repository instructions for Codex and contributors

## Non-negotiable boundaries

- Keep scientific equations and numerical logic in `backend/src/astrodynamics`.
- FastAPI routes validate, call the scientific core, and serialize. Routes must remain thin.
- Frontend files format and visualize API results; they do not reimplement astrodynamics.
- The scientific package must never import FastAPI or frontend code.
- Do not introduce fake experience, achievements, metrics, testimonials, or production data.
- Do not add authentication, persistence, analytics, payments, or accounts without a recorded decision.

## Scientific conventions

- Position: km; velocity: km/s; elapsed time: s; angle: rad internally.
- Gravitational parameter: km³/s²; C3: km²/s².
- No hidden unit conversion. Conversions live in named helpers at boundaries.
- Every public calculation documents units, assumptions, time scales, origin, and reference axes.
- Milestone 1 uses Sun-centered states with ICRS-parallel axes, UTC civil inputs, and TDB evaluation.
- Orbital-state tools use a user-supplied central-body-centered inertial frame; never silently
  assume ECI, ICRF, ecliptic, or body-fixed axes.
- At classical-element singularities, preserve the documented zero-angle substitutions in
  `orbital_elements.py` and test any proposed convention change before adoption.
- Raise domain-specific exceptions. A failed grid cell must not abort the remaining search.
- Avoid global mutable state. Immutable constants and bounded pure-function caches are acceptable.

## Commands

```bash
# Backend
cd backend
uv sync
uv run ruff check .
uv run ruff format --check .
uv run pytest

# Frontend
cd frontend
npm install
npm run lint
npm run typecheck
npm run build

# Complete local stack
docker compose up --build
```

## Test expectations

- Add focused unit tests for every scientific formula or frame conversion.
- Add a conservation or round-trip test for new dynamics/conversion work when applicable.
- API changes require a request/response integration test.
- Do not weaken the 2033 reference test to make a scientific regression pass.
- Before handoff, run Ruff check/format, all pytest tests, ESLint, TypeScript, and the Next build.

## Documentation discipline

- Update `ARCHITECTURE.md` after boundary or data-flow changes.
- Add a dated entry to `DECISIONS.md` for a structural or scientific convention change.
- Move tasks accurately between `Now`, `Next`, `Later`, and `Completed` in `TASKS.md`.
- Keep `PROJECT_PLAN.md` completed work and next recommendations synchronized with reality.
- Never commit secrets. Add new configuration keys to `.env.example`.
