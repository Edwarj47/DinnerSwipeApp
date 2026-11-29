#!/bin/sh
set -eu
[ "$#" -eq 0 ] || exit 64
exec /usr/bin/env -i PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin HOME=/root SSH_ORIGINAL_COMMAND="${SSH_ORIGINAL_COMMAND-}" /usr/bin/node /opt/dinner-swipe-release/release-ingress.cjs production
