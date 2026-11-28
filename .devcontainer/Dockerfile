# Hebbel dev container. Based on Anthropic's reference Claude Code container
# (node base image, git, GitHub CLI, iptables/ipset firewall tooling).
# Claude Code itself comes from the Dev Container Feature in devcontainer.json.
FROM node:22-bookworm

ARG TZ=UTC
ENV TZ=$TZ DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
      aggregate ca-certificates curl dnsutils fzf gh git gnupg2 iproute2 ipset iptables \
      jq less man-db nano procps python3 python3-pip python3-venv pipx \
      sudo unzip zsh openjdk-17-jre-headless \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# OWASP ZAP (task P0-12), pinned. Installed as root at build time, before the egress firewall
# exists, so the firewall needs no extra host. Runs offline afterwards: the audit script uses
# the automation framework (spider, passive scan, JSON report) with add-on updates off.
# Source: https://github.com/zaproxy/zaproxy/releases/tag/v2.17.0 (the download redirects to
# GitHub's release asset host). The checksum is the sha256 GitHub publishes for that asset.
ARG ZAP_VERSION=2.17.0
ARG ZAP_SHA256=efe799aaa3627db683b43f00c9c210aea0b75c00cc8f0a0f0434d12bb3ddde5a
RUN curl -fsSL --retry 3 -o /tmp/zap.tar.gz \
      "https://github.com/zaproxy/zaproxy/releases/download/v${ZAP_VERSION}/ZAP_${ZAP_VERSION}_Linux.tar.gz" \
    && echo "${ZAP_SHA256}  /tmp/zap.tar.gz" | sha256sum -c - \
    && mkdir -p /opt/zap \
    && tar -xzf /tmp/zap.tar.gz -C /opt/zap --strip-components=1 \
    && rm /tmp/zap.tar.gz \
    && test -x /opt/zap/zap.sh

# Pre-create mount points so named volumes are owned by the node user.
RUN mkdir -p /home/node/.cache/npm /home/node/.cache/ms-playwright \
      /home/node/.cache/wrangler /home/node/.audit-tools /home/node/.claude /commandhistory \
    && touch /commandhistory/.bash_history \
    && chown -R node:node /home/node /commandhistory

# Firewall script: root-owned, runnable by node through sudo with no password, and nothing else.
COPY hebbel-firewall.sh hebbel-fix-perms.sh /usr/local/bin/
RUN chmod 755 /usr/local/bin/hebbel-firewall.sh /usr/local/bin/hebbel-fix-perms.sh \
    && printf '%s\n' \
      "node ALL=(root) NOPASSWD: /usr/local/bin/hebbel-firewall.sh" \
      "node ALL=(root) NOPASSWD: /usr/local/bin/hebbel-fix-perms.sh" \
      > /etc/sudoers.d/node-firewall \
    && chmod 0440 /etc/sudoers.d/node-firewall

# Claude Code's own Bash sandbox is on in the project settings, for sessions on the Mac, and
# it refuses to start without its Linux tools (bubblewrap needs namespace rights that Docker
# does not grant by default). Inside this container the isolation is the container itself,
# the default-deny egress firewall, the non-root user, the guard hook and the permission
# rules (ADR-015). A managed settings file, which outranks project settings and exists only
# in the image, switches the inner sandbox off here and leaves the Mac untouched.
RUN mkdir -p /etc/claude-code \
    && printf '%s\n' '{' '  "sandbox": { "enabled": false }' '}' > /etc/claude-code/managed-settings.json \
    && chmod 644 /etc/claude-code/managed-settings.json

ENV npm_config_cache=/home/node/.cache/npm \
    PLAYWRIGHT_BROWSERS_PATH=/home/node/.cache/ms-playwright \
    WRANGLER_LOG_PATH=/home/node/.cache/wrangler/logs \
    XDG_CONFIG_HOME=/home/node/.cache/wrangler/xdg \
    WRANGLER_SEND_METRICS=false \
    PIPX_HOME=/home/node/.audit-tools/pipx \
    PIPX_BIN_DIR=/home/node/.audit-tools/bin \
    PATH=/home/node/.audit-tools/bin:$PATH \
    ZAP_SH=/opt/zap/zap.sh \
    DEVCONTAINER=true

USER node
WORKDIR /workspace
