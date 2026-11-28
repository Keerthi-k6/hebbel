# Hebbel dev container. Based on Anthropic's reference Claude Code container
# (node base image, git, GitHub CLI, iptables/ipset firewall tooling).
# Claude Code itself comes from the Dev Container Feature in devcontainer.json.
FROM node:22-bookworm

ARG TZ=UTC
ENV TZ=$TZ DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
      aggregate ca-certificates curl dnsutils fzf gh git gnupg2 iproute2 ipset iptables \
      jq less man-db nano procps python3 python3-pip python3-venv pipx \
      sudo unzip zsh \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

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

ENV npm_config_cache=/home/node/.cache/npm \
    PLAYWRIGHT_BROWSERS_PATH=/home/node/.cache/ms-playwright \
    WRANGLER_LOG_PATH=/home/node/.cache/wrangler/logs \
    XDG_CONFIG_HOME=/home/node/.cache/wrangler/xdg \
    WRANGLER_SEND_METRICS=false \
    PIPX_HOME=/home/node/.audit-tools/pipx \
    PIPX_BIN_DIR=/home/node/.audit-tools/bin \
    PATH=/home/node/.audit-tools/bin:$PATH \
    DEVCONTAINER=true

USER node
WORKDIR /workspace
