#!/bin/sh
# Jarvis's core: a separate brain with every tool that does real work in the background, so the talking
# brain never waits. Returns at once; the report comes back to Jarvis by itself as a [JOB REPORT] turn.
#   core.sh "<short -ing description>" "<the complete, self-contained task>"
#   core.sh stop <job id>
NODE="${JARVIS_NODE:-node}"
exec "$NODE" "$(dirname "$0")/core-cli.mjs" "$@"
