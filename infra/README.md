# Deployment on an own server

The chosen way for the web version is a hosting service: see [docs/WEB_VERSION.md](../docs/WEB_VERSION.md). A low-cost Linux VPS
stays possible with this path:

1. Build immutable production frontend and backend images in GitHub Actions.
2. Push versioned images to a container registry; avoid mutable `latest` in releases.
3. Provision a non-root deploy user, firewall, Docker Engine, and a small Compose project on the VPS.
4. Put Caddy, Traefik, or Nginx in front of the services. Expose only ports 80/443 publicly.
5. Point the custom domain to the VPS and automate HTTPS certificates.
6. Store runtime configuration in VPS-managed environment files outside the repository.
7. Run database-free containers with memory/CPU limits, health checks, restart policies, and logs.
8. Deploy by pulling a signed/tagged release, starting it, checking health, and retaining the prior tag
   for rollback.

Before production, add CI tests and Docker builds, dependency/security review, structured request
logs, a privacy-conscious error-monitoring decision, rate limits for compute-heavy endpoints, and a
documented backup/restore plan for configuration. No credentials, domain purchase, or live server
configuration belongs in this milestone.

