# tv-admin — TV Stack Status & Restart Console

A tiny web console for a home TV stack made of
dt295-serve (PIX-DT295 tuner server), Mirakurun, and
[tv-web](https://github.com/koichi400/tv-web) (web player).
It shows the health of each component and offers one-tap restart buttons,
so a wedged tuner can be recovered from a phone browser instead of an
admin shell.

## Why

The stack runs as Windows SYSTEM scheduled tasks, so restarting it normally
requires an administrator PowerShell session. tv-admin runs as a SYSTEM task
itself, which means its `schtasks` calls are allowed to stop and start the
other tasks. The restart follows the only order that works:

1. Stop Mirakurun
2. Stop dt295-serve
3. Start dt295-serve
4. Start Mirakurun, then poll until it answers (up to ~90 seconds)

A second, lighter button restarts only the tv-web player.

## Files

| File | Role |
|---|---|
| `server.js` | The server itself (Node.js built-in modules only, no dependencies). Port 40774 |
| `tv-admin-start.cmd` | Wrapper for running as a resident service (with log append) |

## Prerequisites

- Windows with the stack installed as scheduled tasks named exactly
  `dt295-serve`, `mirakurun`, and `tv-web`
- Node.js available on the SYSTEM PATH
- Health checks assume the default ports: dt295-serve on 41200 (TCP),
  Mirakurun API on 40772, tv-web on 40773

## Running as a service on Windows (example)

```powershell
schtasks /Create /TN tv-admin /SC ONSTART /RU SYSTEM /TR "C:\DTV\tv-admin\tv-admin-start.cmd" /F
schtasks /Run /TN tv-admin
netsh advfirewall firewall add rule name="TV Admin 40774" dir=in action=allow protocol=TCP localport=40774 remoteip=100.64.0.0/10,192.168.0.0/24
```

(The firewall scope above covers the Tailscale CGNAT range and a home LAN as an example. Adjust to your environment.)

## Access

- Same LAN: `http://<server LAN IP>:40774`
- Over Tailscale: `http://<server Tailscale IP>:40774`
- `GET /api/status` returns the health checks as JSON.

## Security note

**This app has no authentication, and its buttons restart services.**
Never expose it to the internet as-is. Put authentication in front of it
(reverse proxy, Cloudflare Tunnel + Access, etc.) or keep it reachable only
from your LAN / tailnet.
