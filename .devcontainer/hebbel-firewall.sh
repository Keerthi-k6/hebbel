#!/usr/bin/env bash
# Egress firewall for the Hebbel dev container. Default deny.
# Allowed: npm registry, GitHub, Groq API, Cloudflare APIs and docs, Anthropic API
# (Claude Code needs it), and the doc/download hosts the tooling uses.
# Refused traffic is logged with the prefix "HEBBEL-FW-DROP" and rejected at once.
# View refusals: sudo dmesg | grep HEBBEL-FW-DROP
set -euo pipefail
IFS=$'\n\t'

ALLOWED_DOMAINS=(
  registry.npmjs.org
  api.github.com
  api.groq.com
  api.cloudflare.com
  dash.cloudflare.com
  developers.cloudflare.com
  workers.cloudflare.com
  docs.astro.build
  react.dev
  developer.mozilla.org
  playwright.dev
  cdn.playwright.dev
  playwright.download.prss.microsoft.com
  pypi.org
  files.pythonhosted.org
  api.anthropic.com
  statsig.anthropic.com
  sentry.io
  alf.aac.adskeng.net
)

# Keep Docker's internal DNS NAT rules, then start clean.
DOCKER_DNS_RULES=$(iptables-save -t nat | grep "127\.0\.0\.11" || true)
iptables -F; iptables -X
iptables -t nat -F; iptables -t nat -X
iptables -t mangle -F; iptables -t mangle -X
ipset destroy hebbel-allowed 2>/dev/null || true
# A re-run on a live container starts from the default-drop policy below. Open it first, or the GitHub
# fetch further down hangs with no route. The drop policy is set again before the self-test.
iptables -P INPUT ACCEPT; iptables -P FORWARD ACCEPT; iptables -P OUTPUT ACCEPT
if [ -n "$DOCKER_DNS_RULES" ]; then
  iptables -t nat -N DOCKER_OUTPUT 2>/dev/null || true
  iptables -t nat -N DOCKER_POSTROUTING 2>/dev/null || true
  echo "$DOCKER_DNS_RULES" | xargs -L 1 iptables -t nat
fi

# DNS and loopback before the default drop.
iptables -A OUTPUT -p udp --dport 53 -j ACCEPT
iptables -A INPUT -p udp --sport 53 -j ACCEPT
iptables -A INPUT -i lo -j ACCEPT
iptables -A OUTPUT -o lo -j ACCEPT

ipset create hebbel-allowed hash:net

# GitHub: published ranges (web, api, git), IPv4 only.
gh_ranges=$(curl -fsS --connect-timeout 10 --max-time 30 https://api.github.com/meta)
echo "$gh_ranges" | jq -e '.web and .api and .git' >/dev/null
while read -r cidr; do
  ipset add -exist hebbel-allowed "$cidr"
done < <(echo "$gh_ranges" | jq -r '(.web + .api + .git)[]' | grep -v ':' | aggregate -q)

# Other domains: resolve to IPv4 and add.
for domain in "${ALLOWED_DOMAINS[@]}"; do
  ips=$(dig +short A "$domain" | grep -E '^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$' || true)
  if [ -z "$ips" ]; then
    echo "WARN: could not resolve $domain; it stays blocked" >&2
    continue
  fi
  while read -r ip; do ipset add -exist hebbel-allowed "$ip"; done <<<"$ips"
done

# Host network, so forwarded ports can reach the Mac (IPv4 /24 of the default gateway).
HOST_IP=$(ip route | awk '/default/ {print $3; exit}')
HOST_NET=$(echo "$HOST_IP" | sed 's/\.[0-9]*$/.0\/24/')
iptables -A INPUT -s "$HOST_NET" -j ACCEPT
iptables -A OUTPUT -d "$HOST_NET" -j ACCEPT

iptables -P INPUT DROP
iptables -P FORWARD DROP
iptables -P OUTPUT DROP
iptables -A INPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
iptables -A OUTPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
iptables -A OUTPUT -m set --match-set hebbel-allowed dst -j ACCEPT

# Everything else: log (rate limited), then refuse fast so tools fail loudly.
iptables -A OUTPUT -m limit --limit 10/min --limit-burst 20 -j LOG --log-prefix "HEBBEL-FW-DROP " --log-level 4
iptables -A OUTPUT -j REJECT --reject-with icmp-admin-prohibited

# IPv6: loopback only, so there is no side door.
if command -v ip6tables >/dev/null; then
  ip6tables -F 2>/dev/null || true
  ip6tables -A INPUT -i lo -j ACCEPT 2>/dev/null || true
  ip6tables -A OUTPUT -o lo -j ACCEPT 2>/dev/null || true
  ip6tables -P INPUT DROP 2>/dev/null || true
  ip6tables -P OUTPUT DROP 2>/dev/null || true
  ip6tables -P FORWARD DROP 2>/dev/null || true
fi

# Self-test: a blocked host must fail, an allowed host must work.
if curl --connect-timeout 5 -fsS https://example.com >/dev/null 2>&1; then
  echo "FIREWALL FAILED: example.com is reachable" >&2
  exit 1
fi
curl --connect-timeout 5 -fsS https://registry.npmjs.org/ >/dev/null \
  || { echo "FIREWALL FAILED: npm registry unreachable" >&2; exit 1; }
echo "Firewall active: default deny, ${#ALLOWED_DOMAINS[@]} domains plus GitHub ranges allowed."
