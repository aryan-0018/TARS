# Hosted TARS for multiple teams

This guide describes the optional external identity integration. Use the [private-network guide](PRIVATE_NETWORK.md) for company deployments with local sign-in.

Use a Linux server with a persistent disk for the first staging deployment. Build and run the existing app on that server with SQLite, Ollama and Whisper. Cloudflare Tunnel gives each team an HTTPS address, and Cloudflare Access limits sign-in to that team’s members. The normal local launcher stays available for development and single-machine use.

Run one TARS gateway per team. Every team has its own public hostname, Cloudflare Access application and audience, loopback port, and data directory. Each gateway checks the signed account token before serving the UI, files, API responses, or live events. Team members share the installation’s records. The profile picker switches workspaces and roles within that shared context.

## Provision a team

1. Build the frontend with `npm ci` and `npm run build` from `apps/web`. Install the Python dependencies with `python -m pip install -r requirements.txt -c constraints-linux-py312.txt` on Linux with Python 3.12. Prepare Ollama and the faster-whisper weights on the origin host. Use a loopback Ollama listener and check that `ollama list` includes a supported model such as `qwen3.5:0.8b` before starting TARS.
2. In Cloudflare Access, create one self-hosted application for the entire team hostname. Add an allow policy for the team’s identity group and use that application’s audience. Authenticate users through the identity provider. Keep membership policies separate for each team.
3. Create an empty data directory for the team on a persistent volume. Run each gateway as a dedicated OS service account with access to its own data and read-only access to the built app and local models. Give each instance its own loopback port.

```sh
export TARS_PUBLIC_HOST=alpha.example.com
export TARS_ACCESS_ISSUER=https://example.cloudflareaccess.com
export TARS_ACCESS_AUDIENCE='<alpha-application-audience>'
export TARS_ACCESS_ADMINS=owner@example.com
export OLLAMA_BASE_URL=http://127.0.0.1:11434
export WHISPER_MODEL_PATH=/opt/models/faster-whisper-base.en
python run.py --data /var/lib/tars/alpha --port 7781
```

The launcher binds the data directory to the configured hostname, issuer, and audience on first use. Keep that binding file in backups. Start the process with `run.py` so it applies the team storage paths and takes the instance lock.

4. Configure Cloudflare Tunnel to route the team hostname to the team’s loopback port. Keep the team hostname in the origin Host header and configure the tunnel to require that application’s Access token. A second team needs a separate route, audience, process, port, and data directory. Let unmatched hostnames return 404. Keep the origin ports on loopback.
5. Keep authenticated responses out of shared caches and use a supervised service with graceful restart. Back up the stopped gateway’s full data directory, including uploads, SQLite files and graph data. Restore into a separate test environment and check it before replacing a running installation.

On Linux with systemd, the repository includes [a service template](../deploy/tars@.service). Install the app under `/opt/tars`, install the template as `/etc/systemd/system/tars@.service`, and give each instance its own service user and readable model files under `/opt/models`. Put the variables above in `/etc/tars/alpha.env` as plain `KEY=value` lines, add `TARS_PORT=7781`, and use `systemctl enable --now tars@alpha`. The tunnel connector is a separate service. Its credentials belong in the host’s secret store.

The hosted gateway excludes the IDE MCP bridge and the raw orchestration event endpoint. The regular workspace APIs, media playback, and live event stream use the team’s Access session. The Access signing keys refresh over HTTPS. Ollama traffic stays on the loopback origin.

For a locally managed tunnel, copy [the two-team ingress example](../deploy/cloudflared.example.yml) to the host and substitute the tunnel ID, credentials file path, team name, hostnames and audience tags. Keep the audience tags consistent with the corresponding TARS environment files. Validate the configuration with `cloudflared tunnel --config /etc/cloudflared/config.yml ingress validate` before starting the connector. For a remotely managed tunnel, enter the corresponding rules in the dashboard. [Cloudflare Tunnel configuration](https://developers.cloudflare.com/tunnel/features/locally-managed-tunnels/configuration-file/)

`TARS_ACCESS_ADMINS` is a comma-separated list of signed-in account email addresses that can reset the installation or manage its ingestion workers. With an empty list, these controls are unavailable in hosted mode.

## Validate before routing real data

Create a uniquely titled synthetic chat under the same workspace profile ID in each disposable staging team. Using the same profile ID confirms that the team boundary still applies when the profile IDs match. Run `python scripts/hosted_smoke.py --help` for the two-team browser check. It verifies the signed-in account and the team’s chat list, then checks that the other team’s account and chat APIs remain inaccessible after you attempt sign-in there with the same identity. Complete the remaining checks below for uploads and live sessions.

- Sign in with one permitted account from each of two teams. Verify each account can open its own hostname and that an account without the other team’s policy cannot open the other hostname.
- In the first team, upload a test document and a synthetic audio recording. Ask a question, open its citation, and check the transcription and playback. Confirm those records and their files are absent from the second team.
- Check live updates, a browser reload, sign-out, token expiry and a gateway restart. Confirm the team records remain accessible only to the correct team.
- Run the local regression suite and browser smoke test before enabling the production route. Run browser checks against a disposable team because the suite creates and deletes records.

Team isolation is at the gateway and storage boundary. Workspace roles and profile labels within a team serve workflow needs. If two groups must be prevented from seeing each other’s data, give them separate hosted applications and data directories.

[Cloudflare Access token validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
