# Company deployment on a private network

Run TARS on a company-owned server. Employees open their team’s HTTPS address on the office network or company VPN. TARS stores records on the server and runs chat and voice inference there. Provision the Python dependencies and local model weights before taking the server offline.

## Set up a team

1. Build `apps/web` with `npm ci` and `npm run build`. On Linux with Python 3.12, install `requirements.txt` using `constraints-linux-py312.txt`. Install Ollama with a supported local model. Keep it listening on loopback and point `WHISPER_MODEL_PATH` at the downloaded local model directory.
2. Give each team a distinct internal hostname such as `tars-alpha.corp.example` and `tars-beta.corp.example`. Use the company’s internal DNS and a certificate trusted by employee devices. Certificates must cover the hostname. Use the company firewall to restrict the listener to the office network and VPN. Keep each team’s listener on a different port when the teams share one server IP.
3. Start each gateway from the same application files with a different data directory. Give each instance a dedicated OS service account with read access to its own certificate and write access to its own data directory. Example for the first team on Linux:

```sh
export TARS_HOST=192.168.10.20
export OLLAMA_BASE_URL=http://127.0.0.1:11434
export WHISPER_MODEL_PATH=/opt/models/faster-whisper-base.en
.venv/bin/python run.py --data /var/lib/tars/alpha --port 7781 \
  --lan-origin https://tars-alpha.corp.example:7781 \
  --tls-cert /etc/tars/alpha.crt --tls-key /etc/tars/alpha.key
```

4. On the server, create individual accounts in the team directory. The command prompts for a password without echoing it. Use `--admin` for accounts that manage that installation and `--remove` to revoke a departing account. Running the command again replaces the password and account privileges. Password changes and account removal invalidate existing sessions. Staff can sign in at the team’s HTTPS address as soon as their account exists.

```sh
.venv/bin/python -m apps.api.lan_accounts --data /var/lib/tars/alpha admin@corp.example --admin
.venv/bin/python -m apps.api.lan_accounts --data /var/lib/tars/alpha colleague@corp.example
```

5. Verify sign-in, sign-out, document upload, cited chat, audio transcription and record access with one account from each team. Confirm that a team-only account cannot authenticate on the other team and that neither team can see the other team’s records. Run each gateway under the host’s service manager and back up each stopped team’s complete data directory to company-controlled storage.

People in one team share that team’s work records. Workspace profiles choose how someone works with those records. Create separate team instances for groups that need independent data access. Browser sessions expire after eight hours and are cleared when their gateway restarts. Use the single-machine launcher for personal installations.

For a disposable team, set `TARS_TEST_URL` to the team’s HTTPS address and `TARS_TEST_LAN_EMAIL` to a disposable team administrator’s email, then run `python scripts/browser_smoke.py`. The script prompts for the password, exercises the browser workflows, and verifies sign-out. It creates and deletes test records, so use an empty team instance. Keep certificate verification enabled on the office network.

On Linux with systemd, install [the private-network service template](../deploy/tars-lan@.service) as `/etc/systemd/system/tars-lan@.service`. For team `alpha`, use an OS account named `tars-alpha` and copy [the example environment file](../deploy/tars-lan.env.example) to `/etc/tars/alpha.env`. Replace the example IP, hostname and model directory with values from the server. Place the team certificate and private key at `/etc/tars/alpha.crt` and `/etc/tars/alpha.key`, readable by the service account. Start the service with `systemctl enable --now tars-lan@alpha`. Run account management as the same service account so the gateway can read the local account file.
