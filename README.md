# FXS PROXY

**VPS-Hostable HTTP/HTTPS CONNECT Forward Proxy for Facebook Messenger Bots & Automation**  
**Author:** SIFAT  
**GitHub:** [FX-SIF4T](https://github.com/FX-SIF4T)  
**Runtime:** Node.js 18+ / 20+ (Zero npm dependencies required for the standalone proxy)

FXS PROXY is built for **GoatBot V2**, **Mirai**, **fca-unofficial**, **ws3-fca**, **Axios**, **Puppeteer**, **Python `requests`**, and **cURL**. You can host the standalone proxy (`proxy-server.mjs`) on any Ubuntu/Debian VPS in under 1 minute—no `npm install` needed!

---

## Project Structure

```text
fxs-proxy/
├── proxy-server.mjs        # Standalone zero-dependency HTTP/HTTPS CONNECT proxy server
├── setup-vps.sh            # One-command Ubuntu/Debian VPS setup script (Node + .env + PM2 + UFW)
├── ecosystem.config.cjs    # PM2 configuration for 24/7 auto-restart on VPS
├── fxs-proxy.service       # systemd service template (alternative to PM2)
├── .env.example            # Environment variable template (no real secrets)
├── server.ts               # Optional Express backend for the web control panel
├── src/                    # Optional React web control panel UI
│   ├── App.tsx             # Dashboard layout & tab navigation
│   ├── api.ts              # Typed API client (in-memory Bearer auth)
│   ├── types.ts            # Shared TypeScript types
│   ├── utils/
│   │   └── botConfig.ts    # URL-safe proxy URI & bot config generator
│   └── components/
│       ├── AuthScreen.tsx  # Admin setup & sign-in screen
│       ├── OverviewTab.tsx # Live metrics & api.ipify.org CONNECT check
│       ├── BotConfigsTab.tsx # Ready-to-copy bot config generator
│       ├── SecurityTab.tsx # Proxy users, auth toggle, limits & domain rules
│       ├── LogsTab.tsx     # Privacy-safe connection log viewer
│       └── CopyButton.tsx  # Accessible copy-to-clipboard button
├── tests/
│   ├── proxy.test.ts       # Integration tests (407 auth, HTTP, CONNECT, SSRF 403)
│   └── botConfig.test.ts   # Unit tests (special-char URL encoding & validation)
├── package.json            # Scripts & project metadata
└── README.md               # Complete VPS hosting & bot integration guide
```

---

## Option 1: Fastest VPS Setup (1-Command Script)

On your Ubuntu / Debian VPS, upload or clone the project folder, then run:

```bash
chmod +x setup-vps.sh
sudo bash setup-vps.sh
```

The script automatically:
1. Installs Node.js 20 LTS (if not installed)
2. Creates a secure `.env` (`chmod 600`) and auto-generates a strong password if you leave it blank
3. Installs PM2 and starts `FXS PROXY` 24/7
4. Opens your proxy port in `ufw` (keeping SSH open)
5. Prints your exact **Proxy URL**, **test command**, and **GoatBot V2** config line

---

## Option 2: Manual Step-by-Step Ubuntu / Debian VPS Setup

### Step 1: Install Node.js 20 LTS
```bash
sudo apt update && sudo apt upgrade -y
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt install -y nodejs
node -v
```

### Step 2: Upload Files & Configure `.env`
Upload `proxy-server.mjs`, `.env.example`, `ecosystem.config.cjs`, and `fxs-proxy.service` to `/opt/fxs-proxy`:
```bash
sudo mkdir -p /opt/fxs-proxy
cd /opt/fxs-proxy
cp .env.example .env
nano .env
```
Set strong values inside `.env`:
```env
PORT=8080
BIND_HOST=0.0.0.0
PROXY_USER=fxsbot
PROXY_PASS=change_this_to_a_strong_password
REQUIRE_AUTH=true
ADMIN_PASSWORD=change_this_to_another_strong_password
```
Lock down `.env` file permissions:
```bash
chmod 600 .env
```

### Step 3: Quick Test (No `npm install` Needed)
```bash
node proxy-server.mjs
```
From your local PC or bot VPS, test it:
```bash
curl -x "http://fxsbot:YOUR_PASSWORD@YOUR_VPS_IP:8080" https://api.ipify.org?format=json
```
You should see your **VPS IP** printed back as JSON: `{"ip":"YOUR_VPS_IP"}`.  
Press `Ctrl + C` before starting it 24/7.

### Step 4: Open Firewall Port (`ufw`)
```bash
sudo ufw allow OpenSSH
sudo ufw allow 8080/tcp
# Optional stricter rule (allow ONLY your bot server IP):
# sudo ufw allow from YOUR_BOT_SERVER_IP to any port 8080 proto tcp
sudo ufw enable
sudo ufw status
```
*Note:* Also allow inbound TCP port `8080` in your VPS provider's cloud firewall / security group (e.g., AWS, DigitalOcean, Contabo, Oracle, Vultr).

### Step 5: Keep It Running 24/7

#### With PM2 (Recommended for Beginners)
```bash
sudo npm install -g pm2
mkdir -p /opt/fxs-proxy/logs
cd /opt/fxs-proxy
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup
```
Useful PM2 commands:
```bash
pm2 status
pm2 logs fxs-proxy
pm2 restart fxs-proxy
```

#### Alternative: With `systemd` (`fxs-proxy.service`)
```bash
sudo useradd --system --no-create-home --shell /usr/sbin/nologin fxsproxy
sudo chown -R fxsproxy:fxsproxy /opt/fxs-proxy
sudo cp /opt/fxs-proxy/fxs-proxy.service /etc/systemd/system/fxs-proxy.service
sudo systemctl daemon-reload
sudo systemctl enable --now fxs-proxy
sudo systemctl status fxs-proxy
```

---

## How to Use FXS PROXY in Your Bots (After VPS Hosting)

Your proxy URL format is:
```text
http://USERNAME:PASSWORD@YOUR_VPS_IP:8080
```

> **Important:** If your username or password contains special characters (`@`, `:`, `/`, `?`, `#`, `%`, `&`, `+`, `!`), **URL-encode** them first! For example, `p@ss:1` becomes `p%40ss%3A1`. You can also use the optional web dashboard's **Bot Configs** tab to encode and copy automatically.

### 1. First Verify With `curl`
Run this from the server/PC where your bot runs:
```bash
curl -x "http://USERNAME:PASSWORD@YOUR_VPS_IP:8080" https://api.ipify.org?format=json
```
If it returns your **proxy VPS IP**, your bot can connect to it cleanly.

### 2. GoatBot V2
Open your bot's `config.json`, find `"facebookAccount"`, and add/update `"proxy"`:
```json
{
  "facebookAccount": {
    "proxy": "http://USERNAME:PASSWORD@YOUR_VPS_IP:8080"
  }
}
```
Save `config.json` and restart your GoatBot V2 (`npm start` or `pm2 restart goatbot`).

### 3. Mirai / `fca-unofficial` / `ws3-fca`
Pass the `proxy` option into `login()`:
```js
const proxyUrl = "http://USERNAME:PASSWORD@YOUR_VPS_IP:8080";

login(
  { appState },
  {
    proxy: proxyUrl,
    listenEvents: true,
    selfListen: false,
  },
  (err, api) => {
    if (err) return console.error("Login failed:", err);
    console.log("Bot connected via FXS PROXY!");
  }
);
```
*If your Mirai fork reads proxy from `config.json`*, set:
```json
{
  "FCAOption": {
    "proxy": "http://USERNAME:PASSWORD@YOUR_VPS_IP:8080"
  }
}
```

### 4. Node.js (`axios` + `https-proxy-agent`)
```bash
npm install axios https-proxy-agent
```
```js
import axios from "axios";
import { HttpsProxyAgent } from "https-proxy-agent";

const proxyUrl = "http://USERNAME:PASSWORD@YOUR_VPS_IP:8080";
const agent = new HttpsProxyAgent(proxyUrl);

const { data } = await axios.get("https://api.ipify.org?format=json", {
  httpAgent: agent,
  httpsAgent: agent,
  proxy: false,
  timeout: 15000,
});

console.log("Outbound IP:", data.ip);
```

### 5. Python (`requests`)
```bash
pip install requests
```
```python
import requests

proxy_url = "http://USERNAME:PASSWORD@YOUR_VPS_IP:8080"
proxies = {
    "http": proxy_url,
    "https": proxy_url,
}

res = requests.get("https://api.ipify.org?format=json", proxies=proxies, timeout=15)
print("Outbound IP:", res.json()["ip"])
```

---

## Multi-User Proxy Credentials

To create separate usernames/passwords for multiple bots, either:
- Set `PROXY_USERS` in `.env`:
  ```env
  PROXY_USERS=[{"username":"goatbot1","password":"strong_password_1","enabled":true},{"username":"mirai1","password":"strong_password_2","enabled":true}]
  ```
- Or point `PROXY_USERS_FILE=./proxy-users.json` to a JSON file containing that same array (`chmod 600 proxy-users.json`).

---

## Optional Web Control Panel

If you also want the visual dashboard (live metrics, `Test Proxy` button, Bot Config Generator, User Manager, and Logs):
```bash
npm install
npm run build
npm run dev
```
Set a strong `ADMIN_PASSWORD` in `.env` before exposing port `3000` publicly. If left empty on first launch, the dashboard shows a one-time setup form to claim an admin password.

---

## Security & Privacy Highlights

- **HTTP & HTTPS `CONNECT` Tunneling** for Messenger bots, FCA libraries, Axios, Puppeteer, and cURL
- **Timing-Safe Basic Auth** using SHA-256 + `crypto.timingSafeEqual` (`407 Proxy Authentication Required` with `Basic realm="FXS PROXY"`)
- **Private IP & DNS Rebinding Protection:** Resolves DNS once, validates all IPs against localhost, private, CGNAT, link-local metadata (`169.254.169.254`), multicast, reserved, and IPv4-mapped IPv6 ranges, and pins the safe IP
- **Limits & Domain Rules:** Optional allowlist/blocklist, socket timeouts, per-IP connection cap, rate limiting, and graceful `SIGINT`/`SIGTERM` shutdown
- **Strict Privacy:** Never logs passwords, `Proxy-Authorization` headers, cookies, tokens, or request bodies—only time, method, target host, status, duration, and bytes

> **Security Reminder:** Never run an open proxy (`REQUIRE_AUTH=false`) on a public VPS, and keep both `PROXY_PASS` and `ADMIN_PASSWORD` strong.

---

## Running Tests

```bash
npm test
```

Tests verify:
- `407` auth rejection with missing/wrong credentials
- Valid HTTP forward proxying and HTTPS `CONNECT` tunneling
- Blocking of private/local/loopback/metadata IPs (`403`)
- Special-character URL encoding across generated bot configs

---

## Troubleshooting

- **`407 Proxy Authentication Required`**: Check `PROXY_USER`/`PROXY_PASS` in `.env` and make sure special characters in the bot URL are URL-encoded.
- **`403 Forbidden`**: Destination resolved to a blocked local/private IP or matched your domain blocklist.
- **Connection timed out**: Check `sudo ufw status` and your VPS provider's cloud firewall rules for TCP port `8080`.
- **Port already in use**: Change `PORT=8080` in `.env` or check with `ss -tulpn | grep 8080`.
- **Check live proxy logs**: Run `pm2 logs fxs-proxy` (PM2) or `sudo journalctl -u fxs-proxy -f` (systemd).

---

**Author:** SIFAT · **GitHub:** [https://github.com/FX-SIF4T](https://github.com/FX-SIF4T) · **FXS PROXY**
