# Web version

The same modules in a browser, without installing anything. Open since 2026-12-27:

- Site: <https://trajectarium.app>. The first address, `https://trajectarium-production.up.railway.app`, stays open.
- Calculation server: `https://trajectarium-api-production.up.railway.app`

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
  says why. At most six of them may belong to one visitor, so nobody fills the queue alone. The seventh gets 429.
- **A time allowance for each visitor.** 120 seconds of calculation at once, and a quarter of a second back every second. After
  that the answer is 429 with the time to wait. When two calculations run together, each is charged half of the time. Remembered answers still arrive, until the visitor is another 120 seconds behind.
  An IPv6 visitor is counted by the first 64 bits of the address. People behind one address, such as a class, share one allowance.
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

This is how the project on Railway is set up. Both services take the public repository by its address
(`https://github.com/Alpy00/astrodynamics-workbench`, branch `main`), so Railway needs no access to the GitHub account. The price:
a push to `main` does not start anything. Both services have to be deployed again by hand, unless Railway's GitHub application may
see the repository. Railway collects changes as *Staged*; nothing happens before **Deploy**.

1. **Calculation server**, service `trajectarium-api`. *Add* → *GitHub Repository* → paste the address. *Settings*:
   - Root directory `/backend`. Railway then uses the Dockerfile there.
   - Health check path `/health`. *Serverless* on, so it sleeps when nobody asks.
   - *Generate Domain* gives the address of the server.
   - Variables: `PUBLIC_SERVICE=1` and `CORS_ORIGINS=https://` + address of the site, without a slash at the end. Several
     addresses are separated by commas.
2. **Site**, service `trajectarium`. *Add* → *Website* → *From GitHub* → paste the address. *Settings*:
   - *Serve as a Website* on, *Website type* **Static site**. Without it the pages run in a container and use up the credit.
   - Root directory `/`, output directory `frontend/out`. Not `/frontend`: Railway would find `frontend/Dockerfile`, ignore the
     build command and build the local web server instead.
   - Build command, without quotation marks, because Railway drops them:
     `cd frontend && mise exec node@22 -- npm ci && mise exec node@22 -- npm run build:site`
   - Variables: `NEXT_PUBLIC_API_URL=https://` + address of the server, `SITE_URL=https://trajectarium.app`,
     `RAILPACK_STATIC_FILE_ROOT=frontend/out`, `NEXT_TELEMETRY_DISABLED=1`. The first two are written into the pages, so the site
     must be built again after a change.
3. **Check it** from any computer, in about a minute:

   ```bash
   python3 scripts/check_web_server.py https://trajectarium-api-production.up.railway.app https://trajectarium.app
   ```

   For about a minute after a deployment some pages can still answer 404, until every part of the network has the new files.
4. **Own address.** `trajectarium.app` belongs to the owner's account at Name.com, free for the first year with the GitHub Student
   Developer Pack. It ends on 2027-12-27 unless it is renewed, at the normal yearly price. *Networking* → *Custom Domain* in the
   site's settings shows the two records to enter there:
   - `ANAME`, host empty, answer: the name that ends in `.up.railway.app`. Railway calls it CNAME, which a root address cannot
     have.
   - `TXT`, host `_railway-verify`, answer: the whole line that begins with `railway-verify=`.

   Railway then issues the certificate itself. `SITE_URL` and `CORS_ORIGINS` need the new address too. The trial and the free
   plan allow one own address, so `www.trajectarium.app` does not open.

## What it costs

Read in Railway's documentation and on the account's own page on 2026-12-27. A new account starts with a **trial**: 5 dollars once,
for up to 30 days, no card. When either is used up, the services stop. The owner then chooses the **free plan** on the *Plans* page
and deploys again: 5 dollars of use every month, up to 1 processor and 0.5 GB for each service. When a month's 5 dollars are used
up, the server stops until the next month. Without a card no bill can follow. The static site uses none of the credit.

## What was tried

On Railway on 2026-12-27, first at the Railway address:

- All 40 pages and the 59 files they need arrive. All 35 modules opened and showed a result.
- `scripts/check_web_server.py`: Mars search 10.0 s, the same search again 0.7 s, eight calculations at once 30 s, none refused.
  Repeated right after the server woke, with modules open at the same time: slower, and one of the eight was refused with 503
  after the 45 seconds in the queue. The same eight from memory: 1.3 s. So about eight heavy new calculations at once are the limit.
- Asleep after 13 quiet minutes: the page itself shows after less than a second, the first result after 8.8 seconds.
- At `trajectarium.app`: all pages and files again, the certificate, the change from `http` to `https`, the picture for shared
  links, and three modules with results.
- Landing simulator: 78 steps in 30 seconds without a pause, each answered after 0.16 s (median).
- Invented addresses in `X-Real-IP` and `X-Forwarded-For` do not give a second allowance. Railway writes the header itself.
- Memory after all modules: 257 MB for the program and 323 MB of file cache, which the system frees when needed. The workflow
  *Web version* on GitHub runs the same container with one processor and 512 MB, the size of the free plan.

On a Mac, with the site and the server at two addresses: a server that starts 12 seconds late, 300 milliseconds of travel time
added, and a used-up allowance. The page waits, says why, and keeps the results it already has.

## Heaviest calculations

One at a time on Railway, measured on 2026-12-27. The gravity assist search was rewritten after that. Low-thrust transfer 10.5 s, station-keeping 10.2 s, gravity assist 9 s, Mars search 6 to 10 s, Moon
mission budget 6.5 s, delivery accuracy 6 s, everything else about 4 s or less. The date scan for the Moon takes the longest. Opening every module once adds up to about 90 seconds of calculation.
