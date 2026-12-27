# Web version

The same modules in a browser, without installing anything. Prepared on 2026-12-27. **Not published yet.**

## Two parts

| Part | What it is | Where it comes from |
|---|---|---|
| The site | Ready-made pages, pictures and maps. No program runs for them. | `frontend`, exported with `npm run build:site` |
| The calculation server | The scientific core behind the API, in a container | `backend/Dockerfile` with `PUBLIC_SERVICE=1` |

The browser asks the calculation server directly. The pages contain no formulas. The desktop application and a local start do not
change: they have one user and need none of the limits below.

## What `PUBLIC_SERVICE=1` adds

The rules are in `backend/src/api/public_service.py`, with the numbers in `Limits`:

- **Two calculations at a time.** Sixteen more may wait, for up to 45 seconds. After that the answer is 503 with a sentence that
  says why.
- **A time allowance for each visitor.** 60 seconds of calculation at once, and a quarter of a second back every second. After
  that the answer is 429 with the time to wait. An IPv6 visitor is counted by the first 64 bits of the address.
- **Remembered answers.** Equal requests get the same answer again, from up to 24 MB of memory. Satellite passes depend on the
  present moment and are never remembered.
- **Small requests only.** Up to 100 kB.
- **Nothing is stored.** No accounts, no database, no visitor statistics, no log of requests. Addresses and answers are only in
  memory and are gone after a restart.
- Large answers are compressed, and Astropy may not download anything.

The site has its own part: when the server is asleep, it asks again for up to about 47 seconds and says that it is waiting.

`VISITOR_ADDRESS_HEADER` names the header in which the hosting service reports the visitor's address (`x-real-ip` on Railway). Set
it only to a header that the hosting service itself writes. Otherwise a visitor could invent an address. Without the header, the
address of the connection counts. Behind the proxy of `docker-compose.production.yml` that is one address for everybody, so
`PUBLIC_SERVICE` is off there.

## Railway, step by step

The free plan was read in Railway's documentation on 2026-12-27: 5 dollars of use each month, up to 1 processor and 0.5 GB for
each service, no card. When the 5 dollars are used up, the server stops until the next month and no bill follows. The site does not
use them. **These steps have not been tried on Railway yet.** The names of buttons may differ.

1. **Calculation server.** New project → this GitHub repository. In *Settings*:
   - Root directory `/backend`. Railway then finds the Dockerfile.
   - Health check path `/health`.
   - Networking → *Generate Domain*. This gives the address of the server.
   - Serverless (sleep when idle): on. Limits: 1 processor, 0.5 GB.
   - Variables: `PUBLIC_SERVICE=1`.
2. **Site.** Same project → new service → the same repository, as a static site (*Website*). In *Settings*:
   - Root directory `/frontend`, build command `npm run build:site`, output directory `out`.
   - Variables: `NEXT_PUBLIC_API_URL=https://` + address of the server, `SITE_URL=https://` + address of the site. Both are written
     into the pages, so the site must be built again after a change.
3. **Let the site ask the server.** On the server, set `CORS_ORIGINS=https://` + address of the site. No slash at the end. Several
   addresses are separated by commas.
4. **Check it** from any computer, in about a minute:

   ```bash
   python3 scripts/check_web_server.py https://address-of-the-server https://address-of-the-site
   ```

5. **Own address, at the end.** Add the domain to the site in Railway and enter the shown records where the domain was bought. Then
   change `SITE_URL` and build the site again, and add the new address to `CORS_ORIGINS`.

If step 2 cannot build from a folder of the repository, export the pages on a computer and upload the folder `out` instead.

## What was tried, and what was not

Tried on a Mac on 2026-12-27, with the site and the server at two addresses:

- All 35 modules opened without a refused or failed calculation.
- Eight visitors at once: every answer arrived within 8.8 seconds. The server used 200 MB.
- A server that starts 12 seconds late: the page waited, said so, and showed the result by itself.
- 300 milliseconds of travel time added: the landing simulator kept moving.
- A used-up allowance: the page shows the reason and keeps the results it already has.

Not tried: the container itself, because there is no Docker on that computer. `.github/workflows/web.yml` builds it on GitHub and
runs it with one processor and 512 MB after every change on `main`. Railway itself is also not tried.

## Heaviest calculations

Measured with four at the same time on a Mac: date scan for the Moon 28 s, low-energy transfer 15 s, station-keeping 12 s,
low-thrust transfer 8 s, gravity assist 6 s, everything else 3 s or less. A small shared processor will be slower.
