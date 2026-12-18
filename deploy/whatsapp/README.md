# WhatsApp reminders: one-time server set-up

The backend sends WhatsApp reminders through `whatsapp-service/` (open-wa), which drives WhatsApp Web in a headless
Chrome linked to BECQ's phone. It listens on 127.0.0.1:3010 only. Do this once on the Lightsail server; after that
every deploy updates and restarts it.

**Before you start, know the risks:** this is not WhatsApp's official API and is against WhatsApp's terms, so the
number can be blocked. Use a dedicated BECQ number. Sending is throttled (8–15 s apart, at most 200 a day). The
phone must stay online, and the link may need scanning again now and then. The licence is "Hippocratic + Do Not
Harm" (see open-wa's LICENSE.md); check it fits BECQ.

## 1. Install Node.js 22, zstd and Chrome

```sh
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt-get install -y nodejs zstd
wget -q https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
sudo apt-get install -y ./google-chrome-stable_current_amd64.deb
```

open-wa does not start without `zstd`, and no QR code appears. Headless Chrome needs about 500 MB of memory. Check `free -m`; add swap or a larger instance if memory is short.

## 2. Token shared by the backend and the service

```sh
TOKEN=$(openssl rand -hex 24)
sudo mkdir -p /etc/becq /var/lib/becq-whatsapp
sudo chown ubuntu /var/lib/becq-whatsapp
echo "WHATSAPP_SERVICE_TOKEN=$TOKEN" | sudo tee /etc/becq/whatsapp.env >/dev/null
sudo chmod 600 /etc/becq/whatsapp.env
```

Add the same line, `WHATSAPP_SERVICE_TOKEN=<the same token>`, to the environment file the `becq` backend service
reads (see `systemctl cat becq`, the `EnvironmentFile=` line).

## 3. Mail (Gmail)

In the backend's environment file set `MAIL_HOST=smtp.gmail.com`, `MAIL_PORT=587`, `MAIL_USERNAME=<the Gmail
address>`, `MAIL_PASSWORD=<a Google app password>`, `MAIL_FROM=<the same address>`. An app password is made in the
Google account under Security → 2-Step Verification → App passwords. The SRF module already uses these settings.

## 4. Install the service

After a deploy has copied `whatsapp-service/` to `/var/www/becq/whatsapp-service`:

```sh
cd /var/www/becq/whatsapp-service && PUPPETEER_SKIP_DOWNLOAD=1 npm ci --omit=dev
sudo cp /var/www/becq/deploy/whatsapp/becq-whatsapp.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now becq-whatsapp
sudo systemctl restart becq
```

## 5. Link BECQ's phone

Sign in as an administrator → **Settings → Messaging**. Scan the QR code from the phone (WhatsApp → Settings →
Linked devices → Link a device), then use **Send test**.

## Checking it

```sh
systemctl status becq-whatsapp
sudo journalctl -u becq-whatsapp -n 50 --no-pager
```
